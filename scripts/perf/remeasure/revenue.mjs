import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { cpus } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { createDb } from "../../../packages/db/src/index.ts";
import { ReadSourceRepository } from "../../../packages/server/src/read-source.ts";
import { kstPeriod } from "../../../packages/server/src/read-request.ts";
import { inTenant } from "../../../packages/server/src/transaction.ts";
import { withDataset } from "./data.mjs";

const { Pool } = createRequire(new URL("../../../packages/server/package.json", import.meta.url))("pg");
const artifact = join(process.env.RUNNER_TEMP, "t277383-raw");
const label = process.env.PERF_DATASET;
const summary = { label, cpu: cpus()[0].model, trials: [], plans: [] };

function directAndToss(statement) {
  const original = /with period_orders as materialized \(\s*select o\.seller_id, o\.id, sale\.sold_at\s+from orders o\s+join sales_sources src on src\.seller_id=o\.seller_id and src\.id=o\.sales_source_id\s+cross join lateral \(values \(case when src\.kind='toss' then o\.ordered_at else o\.paid_at end\)\) sale\(sold_at\)\s+where o\.seller_id=(\$\d+::uuid) and o\.paid_at is not null\s+and sale\.sold_at>=(\$\d+::timestamptz) and sale\.sold_at<(\$\d+::timestamptz)([\s\S]*?)\), facts as materialized/;
  assert.match(statement, original);
  return statement.replace(original, (_old, seller, from, to, filters) => {
    const arm = (date, source) => `select o.seller_id, o.id, o.${date} as sold_at
        from orders o
        join sales_sources src on src.seller_id=o.seller_id and src.id=o.sales_source_id
        where o.seller_id=${seller} and o.paid_at is not null and ${source}
          and o.${date}>=${from} and o.${date}<${to}${filters}`;
    return `with period_orders as materialized (
        ${arm("paid_at", "src.kind is distinct from 'toss'")}
        union all
        ${arm("ordered_at", "src.kind='toss'")}
      ), facts as materialized`;
  });
}

function backendCpu(pid) {
  return Number(readFileSync(`/proc/${pid}/schedstat`, "utf8").split(" ", 1)[0]) / 1e6;
}

function nodes(plan) {
  return [{ kind: plan["Node Type"], relation: plan["Relation Name"], index: plan["Index Name"],
    matched: plan["Actual Rows"], loops: plan["Actual Loops"], removed: plan["Rows Removed by Filter"],
    hit: plan["Shared Hit Blocks"], read: plan["Shared Read Blocks"] },
  ...(plan.Plans ?? []).flatMap(nodes)];
}

await mkdir(artifact, { recursive: true });
await withDataset(label, async (dataset, owners, _manifest, pgVersion) => {
  summary.pgVersion = pgVersion;
  const owner = owners[0];
  const source = new ReadSourceRepository();
  const pool = new Pool({ connectionString: dataset.appUrl, max: 1 });
  const db = createDb(pool);
  let method, explain, name, seq;
  pool.on("connect", client => {
    const query = client.query.bind(client);
    client.query = async (statement, ...args) => {
      if (typeof statement !== "string" || !/^\s*with period_orders as materialized/i.test(statement)) return query(statement, ...args);
      const sql = method === "split" ? directAndToss(statement) : statement;
      const at = performance.now();
      const cpuBefore = backendCpu(client.processID);
      const result = await query(explain ? "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + sql : sql, ...args);
      const pgCpuMs = backendCpu(client.processID) - cpuBefore;
      if (!explain) summary.trials.push({ name, method, seq, ms: performance.now() - at, pgCpuMs, rows: result.rowCount });
      else {
        const [report] = result.rows[0]["QUERY PLAN"];
        summary.plans.push({ name, method, plannerMs: report["Planning Time"],
          executorMs: report["Execution Time"], nodes: nodes(report.Plan) });
      }
      return explain ? { command: "SELECT", rowCount: 0, rows: [] } : result;
    };
  });
  try {
    await db.transaction().setIsolationLevel("repeatable read").execute(tx =>
      inTenant(tx, owner.sellerId, { type: "owner", id: owner.userId }, async context => {
        const facts = await source.load(context);
        const period = kstPeriod(facts.asOf);
        const paths = [
          { name: "default-seller", period },
          { name: "default-products", period, ids: facts.products.map(p => p.id) },
          { name: "single-product", period, ids: [facts.products[0].id] },
          { name: "direct-channel", period, channel: "직접 판매" },
          { name: "wide-seller", period: { ...period, from: new Date(Date.parse(period.to) - 365 * 86_400_000).toISOString() } },
        ];
        for (const entry of paths) {
          name = entry.name;
          for (seq = 0; seq < 6; seq++) {
            const results = new Map();
            for (method of seq % 2 ? ["split", "case"] : ["case", "split"]) {
              results.set(method, await source.revenue(context, facts, entry.period, entry.ids, entry.channel));
            }
            assert.deepEqual(results.get("case"), results.get("split"), name);
          }
          explain = true;
          for (method of ["case", "split"]) await source.revenue(context, facts, entry.period, entry.ids, entry.channel);
          explain = false;
        }
      }));
  } finally { await db.destroy(); }
});
await writeFile(join(artifact, "revenue.json"), JSON.stringify(summary, null, 1) + "\n");
