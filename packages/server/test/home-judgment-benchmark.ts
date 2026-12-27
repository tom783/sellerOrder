import { randomUUID } from "node:crypto";
import { loadavg, cpus, totalmem } from "node:os";
import { fixture } from "./pg-fixture.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { ReadProvider } from "../src/read-provider.ts";
import { OwnerSessions, ownerCredential } from "../src/auth.ts";
import { inTenant } from "../src/transaction.ts";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { sql } from "kysely";
import { kstPeriod } from "../src/read-request.ts";

// Test-only synthetic data. Run each scenario against a fresh isolated PG17 database.
const scenario = process.argv[2] ?? "a";
const cases: Record<string, { products: number; listings: number; tasks: number; waiting: boolean; batches: number }> = {
  a: { products: 500, listings: 1000, tasks: 1000, waiting: false, batches: 0 },
  b: { products: 1, listings: 10000, tasks: 10000, waiting: false, batches: 0 },
  c: { products: 1, listings: 10000, tasks: 0, waiting: true, batches: 0 },
  d: { products: 1, listings: 0, tasks: 10000, waiting: false, batches: 50 },
  e: { products: 5000, listings: 5000, tasks: 10000, waiting: false, batches: 0 },
  f: { products: 10, listings: 50, tasks: 600, waiting: false, batches: 1 },
  g: { products: 5000, listings: 5000, tasks: 10000, waiting: false, batches: 0 },
  h: { products: 100, listings: 100, tasks: 300, waiting: false, batches: 0 },
  i: { products: 1000, listings: 1000, tasks: 2000, waiting: false, batches: 0 },
  j: { products: 5000, listings: 5000, tasks: 2000, waiting: false, batches: 0 },
  k: { products: 100, listings: 100, tasks: 299, waiting: false, batches: 1 },
  l: { products: 1000, listings: 1000, tasks: 1999, waiting: false, batches: 1 },
  m: { products: 5000, listings: 5000, tasks: 1999, waiting: false, batches: 1 },
  n: { products: 5000, listings: 5000, tasks: 9999, waiting: false, batches: 1 },
};
const spec = cases[scenario];
if (!spec) throw new Error("시나리오는 a~n여야 합니다");
const twoOptions = ["g", "j", "m", "n"].includes(scenario);
const pg = await fixture();
try {
  const owner = await pg.owner("성능 합성 판매자"), source = randomUUID(), order = randomUUID(), supplier = randomUUID();
  const itemCount = Math.max(spec.tasks, spec.waiting ? spec.listings : 0);
  await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
  try {
    await pg.setup.query("UPDATE sales_sources SET retired_at=now() WHERE seller_id=$1", [owner.sellerId]);
    await pg.setup.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'manual','합성 판매')", [source, owner.sellerId]);
    await pg.setup.query("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at) VALUES($1,$2,$3,'성능','manual',now())", [order, owner.sellerId, source]);
    await pg.setup.query("CREATE TEMP TABLE bench_products AS SELECT n,gen_random_uuid() id,gen_random_uuid() opt FROM generate_series(1,$1::int) n", [spec.products]);
    await pg.setup.query("CREATE TEMP TABLE bench_listings AS SELECT n,gen_random_uuid() id FROM generate_series(1,$1::int) n", [spec.listings]);
    await pg.setup.query("CREATE TEMP TABLE bench_items AS SELECT n,gen_random_uuid() id,gen_random_uuid() exc,gen_random_uuid() run,gen_random_uuid() line FROM generate_series(1,$1::int) n", [itemCount]);
    await pg.setup.query("INSERT INTO products(id,seller_id,name) SELECT id,$1,'상품 '||n FROM bench_products", [owner.sellerId]);
    await pg.setup.query("INSERT INTO sale_options(id,seller_id,product_id,name) SELECT opt,$1,id,'옵션' FROM bench_products", [owner.sellerId]);
    if (twoOptions) await pg.setup.query("INSERT INTO sale_options(id,seller_id,product_id,name) SELECT gen_random_uuid(),$1,id,'두 번째 옵션' FROM bench_products", [owner.sellerId]);
    await pg.setup.query("INSERT INTO sales_listings(id,seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) SELECT id,$1,$2,n::text,n::text,'판매 '||n,'',CASE WHEN $4::boolean AND n%10=0 THEN '발견됨' ELSE $3 END FROM bench_listings", [owner.sellerId, source, spec.waiting ? "발견됨" : "연결됨", scenario === "f"]);
    if (!spec.waiting) await pg.setup.query("INSERT INTO mapping_rules(seller_id,listing_id,sales_source_id,external_product_id,option_text_exact,sale_option_id,quantity_multiplier,revision,approved_by,approved_at) SELECT $1,l.id,$2,l.n::text,'',p.opt,1,1,$3,now() FROM bench_listings l JOIN bench_products p ON p.n=1+(l.n-1)%$4 WHERE NOT $5::boolean OR l.n%10<>0", [owner.sellerId, source, owner.userId, spec.products, scenario === "f"]);
    await pg.setup.query("INSERT INTO order_items(id,seller_id,order_id,sales_source_id,listing_id,external_order_item_id,sale_option_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) SELECT i.id,$1,$2,$3,l.id,i.n::text,p.opt,1,'listing','합성','옵션','합성','SALE',now() FROM bench_items i JOIN bench_products p ON p.n=1+(i.n-1)%$4 LEFT JOIN bench_listings l ON l.n=1+(i.n-1)%greatest($5::int,1)", [owner.sellerId, order, source, spec.products, spec.listings]);
    if (spec.waiting || spec.batches) await pg.setup.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,option_snapshot,components_snapshot,state) SELECT run,$1,id,'primary','{}','[]',$2 FROM bench_items", [owner.sellerId, spec.waiting ? "매칭필요" : "신규"]);
    if (spec.tasks) {
      await pg.setup.query("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state,due_at) SELECT exc,$1,'template_required_missing','order_item',id,'발주',false,'열림',date_trunc('second',now())+n*interval '1 second' FROM bench_items WHERE n<=$2", [owner.sellerId, spec.tasks]);
      await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) SELECT $1,exc,id FROM bench_items WHERE n<=$2", [owner.sellerId, spec.tasks]);
    }
    if (spec.batches) {
      await pg.setup.query("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) VALUES($1,$2,'합성','supplier','참조','manual','manual','규칙')", [supplier, owner.sellerId]);
      await pg.setup.query("CREATE TEMP TABLE bench_batches AS SELECT n,gen_random_uuid() id,gen_random_uuid() key FROM generate_series(1,$1::int) n", [spec.batches]);
      await pg.setup.query("INSERT INTO purchase_orders(id,seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,send_idempotency_key,state) SELECT id,$1,$2,date_trunc('day',now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'+n*interval '1 second','manual','manual',0,key,'차수열림' FROM bench_batches", [owner.sellerId, supplier]);
      await pg.setup.query("INSERT INTO po_lines(id,seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) SELECT i.line,$1,b.id,i.run,i.id,'합성','옵션','[]',1,$2 FROM bench_items i JOIN bench_batches b ON b.n=1+(i.n-1)%$3", [owner.sellerId, supplier, spec.batches]);
      await pg.setup.query("INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) SELECT $1,i.id,i.run,b.id,i.line FROM bench_items i JOIN bench_batches b ON b.n=1+(i.n-1)%$2", [owner.sellerId, spec.batches]);
    }
    if (scenario === "f") {
      const claim = randomUUID();
      await pg.setup.query("UPDATE sale_options SET retired_at=now() WHERE id=(SELECT opt FROM bench_products WHERE n=10)");
      await pg.setup.query("UPDATE exceptions SET state=CASE WHEN b.n%7=0 THEN '미룸' WHEN b.n%7=1 THEN '담당중' ELSE '열림' END FROM bench_items b WHERE exceptions.id=b.exc");
      await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) SELECT $1,a.exc,b.id FROM bench_items a JOIN bench_items b ON b.n=2 WHERE a.n=1", [owner.sellerId]);
      await pg.setup.query("INSERT INTO fulfillment_runs(seller_id,order_item_id,kind,option_snapshot,components_snapshot,state,ended_at) SELECT $1,id,'primary','{}','[]','송장오류',now()-interval '1 minute' FROM bench_items WHERE n=2", [owner.sellerId]);
      await pg.setup.query("INSERT INTO claims(id,seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,cancel_state) SELECT $1,$2,id,$3,'합성','manual','cancel','합성',now(),'감지됨' FROM bench_items WHERE n=3", [claim, owner.sellerId, source]);
      await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,immediate_action,state,due_at) VALUES($1,'synthetic','claim',$2,'클레임',false,'담당중',now()+interval '2 hours')", [owner.sellerId, claim]);
    }
    await pg.setup.query("COMMIT; ANALYZE");
  } catch (e) { await pg.setup.query("ROLLBACK"); throw e; }
  if (process.env.BENCH_BASELINE) {
    const baselinePath = resolve(process.env.BENCH_BASELINE, "packages/server/src/read-home.ts");
    // This benchmark explicitly loads a local, operator-selected git worktree.
    // eslint-disable-next-line no-restricted-syntax
    const { HomeReadRepository: BaselineHome } = await import(pathToFileURL(baselinePath).href);
    // eslint-disable-next-line no-restricted-syntax
    const { ReadSnapshotRepository: BaselineSnapshot } = await import(pathToFileURL(resolve(process.env.BENCH_BASELINE, "packages/server/src/read-snapshot.ts")).href);
    // eslint-disable-next-line no-restricted-syntax
    const { HomeReader: BaselineReader } = await import(pathToFileURL(resolve(process.env.BENCH_BASELINE, "packages/server/src/home-reader.ts")).href);
    // eslint-disable-next-line no-restricted-syntax
    const { DashboardReader: BaselineDashboard } = await import(pathToFileURL(resolve(process.env.BENCH_BASELINE, "packages/server/src/read-dashboard.ts")).href);
    const current = new ReadProvider(), baseline = new BaselineHome();
    await pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
      const request = new Request("https://seller.invalid/home", { headers: { cookie: `so_session=${owner.token}` } });
      const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(request));
      await inTenant(tx, principal.sellerId, principal.actor, async context => {
        const facts = await current.source.load(context);
        const before = await baseline.load(context, facts), after = await current.home.load(context, facts);
        assert.deepStrictEqual(after, before);
        const oldSnapshots = new BaselineSnapshot();
        const oldRoot = await oldSnapshots.newHome(context, facts, before);
        const newRoot = await current.snapshots.newHome(context, facts, after);
        for (const [table, fields, order] of [
          ["read_snapshot_tasks", "action_key,target_kind,target_id,operation_kind,category,relation,urgent,due_at,product_ids,exception_ids,listing_ids,job_ids", "position"],
          ["read_snapshot_products", "product_id,product_name,normalized_name,last_checked_at,registered_position,urgent_position,work_position,work_revenue,display_revenue", "product_id"],
          ["read_snapshot_dispatches", "batch_id,scheduled_at,batch_state,sent,delivered_at,delivery_attempt_id,delivery_event_id", "batch_id"],
          ["read_snapshot_dispatch_items", "batch_id,order_item_id,product_id,sale_option_id", "batch_id,order_item_id"],
          ["read_snapshot_coverage", "dataset,state,observed_as_of,stale", "dataset"],
        ] as const) {
          const select = (id: string) => sql`SELECT ${sql.raw(fields)} FROM ${sql.raw(table)} WHERE snapshot_id=${id}::uuid ORDER BY ${sql.raw(order)}`.execute(context.tx);
          const a = (await select(oldRoot.root.id)).rows, b = (await select(newRoot.root.id)).rows;
          if (table === "read_snapshot_tasks") {
            // UUID is the existing final tie-breaker; new roots generate new UUIDs.
            const canonical = (rows: unknown[]) => rows.map(row => JSON.stringify(row)).sort();
            assert.deepStrictEqual(canonical(a), canonical(b));
            const state = new Map(facts.exceptions.map(e => [e.id, e.state]));
            const rank = (row: typeof a[number]) => {
              const r = row as { urgent: boolean; exception_ids: string[]; due_at: Date | null };
              return [r.urgent ? 0 : r.exception_ids.length && r.exception_ids.every(id => state.get(id) === "미룸") ? 2 : 1, r.due_at?.getTime() ?? Infinity];
            };
            assert.deepStrictEqual(a.map(rank), b.map(rank));
          } else assert.deepStrictEqual(a, b);
        }
        const connectionRows = (token: string) => sql`SELECT sales_source_id,key_domain,external_product_id,representative_listing_id,display_product_name,option_text,position,waiting_order_count,members
          FROM read_snapshot_connection_rows WHERE snapshot_id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=${token}::uuid) ORDER BY position`.execute(context.tx);
        assert.deepStrictEqual((await connectionRows(oldRoot.root.connection_token_id!)).rows, (await connectionRows(newRoot.root.connection_token_id!)).rows);
        const select = (root: typeof newRoot) => ({ ...root, after: 0, period: kstPeriod(facts.asOf), sort: "urgent_first" as const });
        const oldModel = await new BaselineReader(oldSnapshots, new BaselineDashboard()).model(context, facts, select(oldRoot));
        const newModel = await current.homePages.model(context, facts, select(newRoot));
        const tasks = (rows: typeof newModel.tasks) => rows.map(({ task }) => JSON.stringify({ ...task, id: null })).sort();
        assert.deepStrictEqual(tasks(oldModel.tasks), tasks(newModel.tasks));
        console.log(JSON.stringify({ compare: "equal", tasks: after.tasks.length, gaps: after.gaps.length, dispatches: after.dispatches.length, items: after.items.length }));
      });
    });
  }
  const reads = new ReadProvider();
  if (process.env.BENCH_PLAN === "1") {
    await pg.db.transaction().execute(async tx => {
      const request = new Request("https://seller.invalid/home", { headers: { cookie: `so_session=${owner.token}` } });
      const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(request));
      await inTenant(tx, principal.sellerId, principal.actor, async context => {
        for (const [name, query] of [
          ["order_items", "select id,listing_id,sale_option_id,cancel_confirmed_at from order_items"],
          ["claims", "select id,order_item_id,closed_at,cancel_state,return_state from claims"],
          ["projection_order_items_50_listings", "select id,listing_id from order_items where listing_id = any(array(select id from sales_listings order by id limit 50))"],
          ["projection_claims_50", "select id,order_item_id from claims where id = any(array(select id from claims order by id limit 50))"],
          ["exceptions", "select * from exceptions where resolved_at is null and state in ('열림','긴급','담당중','미룸') order by id"],
          ["template_evidence", "select c.exception_id,bool_or(spec->>'binding'='supplier_item_name'),bool_or(spec->>'binding'<>'supplier_item_name') from po_exclusion_template_columns c join exceptions e on e.seller_id=c.seller_id and e.id=c.exception_id join supplier_template_versions v on v.seller_id=c.seller_id and v.id=c.template_version_id cross join lateral jsonb_array_elements(v.column_specs) spec where c.seller_id=so_seller_id() and e.kind='template_required_missing' and e.cause_domain='order_item' and e.resolved_at is null and e.state in ('열림','긴급','담당중','미룸') and (spec->>'position')::int=c.column_position group by c.exception_id"],
        ] as const) {
          const plan = await sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql.raw(query)}`.execute(context.tx);
          console.log(JSON.stringify({ plan: name, result: plan.rows }));
        }
      });
    });
  }
  const profile = (provider: ReadProvider, version: string) => {
    const load = provider.home.load.bind(provider.home);
    provider.home.load = async (...args) => { const start = performance.now(); try { return await load(...args); } finally { console.log(JSON.stringify({ version, stage: "home.load", ms: performance.now() - start })); } };
    const save = provider.snapshots.newHome.bind(provider.snapshots);
    provider.snapshots.newHome = async (...args) => { const start = performance.now(); try { return await save(...args); } finally { console.log(JSON.stringify({ version, stage: "newHome", ms: performance.now() - start })); } };
    const model = provider.homePages.model.bind(provider.homePages);
    provider.homePages.model = async (...args) => { const start = performance.now(); try { return await model(...args); } finally { console.log(JSON.stringify({ version, stage: "model", ms: performance.now() - start })); } };
  };
  if (process.env.BENCH_PROFILE === "1") profile(reads, "pr");
  const http = await readProviderHttp(pg, reads);
  let baselineHttp: Awaited<ReturnType<typeof readProviderHttp>> | undefined;
  if (process.env.BENCH_COMPARE) {
    // The baseline is a separate, explicitly selected local worktree.
    // eslint-disable-next-line no-restricted-syntax
    const { ReadProvider: BaselineProvider } = await import(pathToFileURL(resolve(process.env.BENCH_COMPARE, "packages/server/src/read-provider.ts")).href);
    const baseline = new BaselineProvider();
    if (process.env.BENCH_PROFILE === "1") profile(baseline, "main");
    baselineHttp = await readProviderHttp(pg, baseline);
  }
  try {
    console.log(JSON.stringify({ scenario, spec, options: twoOptions ? spec.products * 2 : spec.products, items: itemCount, postgres: (await pg.setup.query("SHOW server_version")).rows[0].server_version, node: process.version, cpu: cpus()[0]?.model, memory: totalmem(), load: loadavg() }));
    for (let i = 1; i <= 5; i++) {
      const mainFirst = (i % 2 === 1) !== (process.env.BENCH_PR_FIRST === "1");
      const targets = baselineHttp ? (mainFirst ? [["main", baselineHttp], ["pr", http]] as const : [["pr", http], ["main", baselineHttp]] as const) : [["pr", http]] as const;
      for (const [version, endpoint] of targets) {
        const start = performance.now();
        try {
          const response = await endpoint.get("/home/summary", owner.token), body = await response.text();
          const summary = response.ok ? JSON.parse(body) : null;
          console.log(JSON.stringify({ version, repeat: i, status: response.status, ms: Math.round((performance.now() - start) * 10) / 10, load: loadavg(),
            taskCoverage: summary?.taskCoverage, urgent: summary?.urgent?.value, remaining: summary?.remainingTodos?.value, pendingBatches: summary?.pendingDispatch?.pendingBatchCount,
            body: response.ok ? undefined : body.slice(0, 300) }));
        } catch (e) { console.log(JSON.stringify({ version, repeat: i, error: String(e), ms: Math.round((performance.now() - start) * 10) / 10, load: loadavg() })); }
      }
    }
  } finally { await baselineHttp?.close(); await http.close(); }
} finally { await pg.close(); }
