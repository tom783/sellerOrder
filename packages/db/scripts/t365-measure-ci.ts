import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import pg from "pg";
import { one } from "./dispatch-calendar-fixture.ts";
import { ground } from "./supplier-switch-fixture.ts";

// T277-365 재기 전용. 주문 N건의 발주를 확정하는 저장 하나: 차수를 열고, 줄과 배정을 한 문장으로 넣고, 차수를 확정까지 민다. 넣는 문장·COMMIT·저장 전체를 따로 찍는다. 격리 PG17 전용.
//   node scripts/t365-measure-ci.ts [주문 수=1500] [횟수=5]. 자료를 한 번 만들고, 잴 때마다 그 DB의 새 사본에서 저장 하나만 돌린다. TURN=main|new이면 두 판이 한 번씩 번갈아 잰다.
const SIZE = Number(process.argv[2] ?? 1500), RUNS = Number(process.argv[3] ?? 5), ME = process.env.TURN ?? "혼자", turn = "/tmp/t365-ci-turn", other = ME === "main" ? "new" : "main";
const t = await ground("linemeasure"), { app, db } = t, base = t.e.target.pathname.slice(1), user = app.user!, out = (s: string) => process.stdout.write(`${ME} ${s}\n`);
const load = () => loadavg().map(x => x.toFixed(1)).join(" "), sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const middle = (x: number[]) => { const s = [...x].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; }, show = (x: number[]) => `${middle(x).toFixed(1)}ms(${Math.min(...x).toFixed(1)}~${Math.max(...x).toFixed(1)})`;
const flag = (who: string, what: string) => `/tmp/t365-ci-${what}-${who}`, paired = ME !== "혼자";
const both = async (what: string) => { if (!paired) return; writeFileSync(flag(ME, what), "1"); while (!existsSync(flag(other, what))) await sleep(100); };
const mine = async () => { if (!paired) return; await both("ready"); while (readFileSync(turn, "utf8") !== ME) await sleep(50); }, pass = () => { if (paired) writeFileSync(turn, ME === "main" ? "new" : "main"); };
type Took = { insert: number; commit: number; save: number; cpuInsert: number; cpuCommit: number; cpuSave: number };
const KEYS = [["insert", "넣는 문장"], ["commit", "COMMIT"], ["save", "저장 전체"], ["cpuInsert", "CPU 넣는 문장"], ["cpuCommit", "CPU COMMIT"], ["cpuSave", "CPU 저장 전체"]] as const;
/** 아직 싣지 않은 주문을 본보기 하나와 같은 모양으로 표마다 한 문장으로 채운다. */
async function fill(g: Awaited<ReturnType<typeof t.shop>>) {
  await t.begin(app); const i = await t.order(app, g.s, null, g.option); await app.query("COMMIT");
  const cols = async (table: string, skip: string[]) => (await db.query("SELECT quote_ident(attname) c FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped AND attgenerated='' AND attname<>ALL($2)", [table, skip])).rows.map(r => r.c as string).join(",");
  const items = await cols("order_items", ["id", "external_order_item_id"]), runs = await cols("fulfillment_runs", ["id", "order_item_id"]), events = await cols("state_events", ["id", "fulfillment_id", "transaction_id"]);
  await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("CREATE TEMP TABLE made ON COMMIT DROP AS SELECT gen_random_uuid() item,gen_random_uuid() run FROM generate_series(1,$1)", [SIZE - 1]);
  await db.query(`INSERT INTO order_items(id,external_order_item_id,${items}) SELECT m.item,m.item::text,${items} FROM made m,order_items WHERE id=$1`, [i.item]); await db.query(`INSERT INTO fulfillment_runs(id,order_item_id,${runs}) SELECT m.run,m.item,${runs} FROM made m,fulfillment_runs WHERE id=$1`, [i.run]);
  await db.query(`INSERT INTO state_events(id,fulfillment_id,transaction_id,${events}) SELECT gen_random_uuid(),m.run,pg_current_xact_id(),${events} FROM made m,state_events WHERE fulfillment_id=$1`, [i.run]); await db.query("COMMIT");
}
let copies = 0;
async function copy(supplier: string, functions = false): Promise<Took> {
  const name = `${base}_${"abcdefghijklmnopqrstuvwxyz"[copies++ % 26]}`; await t.e.control.query(`CREATE DATABASE ${name} TEMPLATE ${base} OWNER sellerorder_owner`); for (const s of ["log_statement_stats=on", "client_min_messages=log", ...functions ? ["track_functions='all'"] : []]) await t.e.control.query(`ALTER DATABASE ${name} SET ${s}`);
  const clients: pg.Client[] = [], connect = async (who?: string) => { const url = new URL(t.e.target); url.pathname = `/${name}`; if (who) url.searchParams.set("user", who); const c = new pg.Client({ connectionString: url.toString() }); await c.connect(); clients.push(c); return c; };
  try {
    const root = await connect(), c = await connect(user), used: number[] = []; c.on("notice", n => { const m = /([\d.]+) s user, ([\d.]+) s system/.exec(n.detail ?? ""); if (m) used.push((Number(m[1]) + Number(m[2])) * 1000); });
    const from = performance.now(); await t.begin(c);
    await c.query("SELECT so_lock_mutation_roots(array_agg(k),array_agg(i)) FROM (SELECT 'suppliers' k,$1::uuid i UNION ALL SELECT 'order_items',order_item_id FROM fulfillment_runs WHERE supplier_id=$1) r", [supplier]);
    const x = await t.open(c, supplier, t.kst(-1, "16:00")), at = performance.now(), was = used.length;
    const placed = await c.query(`WITH line AS (INSERT INTO po_lines(seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) SELECT seller_id,$1,id,order_item_id,'합성','합성','[]',1,$2 FROM fulfillment_runs WHERE supplier_id=$2 AND state='발주대기' RETURNING seller_id,order_item_id,fulfillment_id,batch_id,id)
      INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) SELECT * FROM line`, [x, supplier]);
    const insert = performance.now() - at, cpuInsert = used.slice(was).reduce((p, q) => p + q, 0); assert.equal(placed.rowCount, SIZE);
    await t.move(c, x, "PO-01"); await t.move(c, x, "PO-02"); await c.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [x]);
    const end = performance.now(); await c.query("COMMIT"); const done = performance.now(), took = { insert, commit: done - end, save: done - from, cpuInsert, cpuCommit: used.at(-1)!, cpuSave: used.reduce((p, q) => p + q, 0) };
    assert.equal(await one(root, "SELECT count(*)::int FROM po_lines l JOIN purchase_orders p ON p.id=l.batch_id WHERE p.state='검토대기' AND p.frozen_at IS NOT NULL"), SIZE); if (ME === "new") assert.equal(await one(root, "SELECT count(DISTINCT line_number)::int FROM po_lines WHERE batch_id=$1 AND line_number ~ '^.{8}$'", [x]), SIZE);
    if (functions) { await c.end(); await root.query("SELECT pg_sleep(0.3)"); out(`함수마다 돈 횟수와 시간(ms, 자체 시간의 위 10)`); for (const f of (await root.query("SELECT funcname f,calls,round(total_time::numeric,1) total,round(self_time::numeric,1) self FROM pg_stat_user_functions ORDER BY self_time DESC LIMIT 10")).rows) out(`  ${f.f} ${f.calls}번 전체 ${f.total} 자체 ${f.self}`); }
    return took;
  } finally { for (const c of clients) await c.end(); await t.e.control.query(`DROP DATABASE ${name} WITH (FORCE)`); }
}
try {
  await t.begin(app); const g = await t.shop(app); await app.query("COMMIT"); await fill(g); if (!process.env.NOSTAT) await db.query("VACUUM ANALYZE");
  out(`판: 마지막 migration ${await one(db, "SELECT max(version) FROM schema_migrations")}, line_number 열 ${await one(db, "SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='po_lines' AND column_name='line_number'")}개, PostgreSQL ${await one(db, "SHOW server_version")}, 통계 ${await one(db, "SELECT count(DISTINCT tablename)::int FROM pg_stats WHERE schemaname='public'")}표, fsync ${await one(db, "SHOW fsync")}, autovacuum ${await one(db, "SHOW autovacuum")}, 주문 ${SIZE}건, 부하 ${load()}`);
  for (const c of [t.app, t.rival, t.db]) await c.end();
  await both("ready"); const all: Took[] = [];
  for (let n = 0; n <= RUNS; n++) { await mine(); const k = await copy(g.s); if (n) all.push(k); out(`${n || "준비"} 넣는 문장 ${k.insert.toFixed(1)} COMMIT ${k.commit.toFixed(1)} 저장 전체 ${k.save.toFixed(1)} CPU ${k.cpuInsert.toFixed(1)} ${k.cpuCommit.toFixed(1)} ${k.cpuSave.toFixed(1)} 부하 ${load()}`); pass(); }
  for (const [k, name] of KEYS) out(`중앙값 ${name} ${show(all.map(x => x[k]))}`); await mine(); await copy(g.s, true); pass(); await both("done"); await t.e.control.query(`DROP DATABASE ${base} WITH (FORCE)`);
} finally { await t.e.close(); }
