import { loadavg } from "node:os";
import type pg from "pg";
import { one } from "./dispatch-calendar-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { finished, install, spread } from "./state-event-fixture.ts";
import { ground } from "./supplier-switch-fixture.ts";

// 한 판매자의 옛 사건이 쌓인 때 주문 하나의 상태를 바꾸는 저장의 시간과 실행 계획(DB.md §27.11, T277-245). db:verify에 넣지 않는다. 격리 PG17 전용.
//   node scripts/measure-state-event.ts [옛 사건 수=100000,500000] [방법마다 새 연결의 수=3] [연결마다 저장 수=11]
// 전(고치기 전의 함수)과 뒤(지금)를 번갈아 새 연결로 잰다. 연결마다 첫 저장과 이어지는 저장을 나눠 적는다. 다 재면 DB를 지운다.
const SIZES = (process.argv[2] ?? "100000,500000").split(",").map(Number), RUNS = Number(process.argv[3] ?? 3), EACH = Number(process.argv[4] ?? 11);
const load = () => loadavg()[0]!.toFixed(1), show = (x: number[]) => { const s = [...x].sort((p, q) => p - q); return `${s[Math.floor(s.length / 2)]!.toFixed(1)}(${s[0]!.toFixed(1)}~${s.at(-1)!.toFixed(1)})ms`; };
for (const size of SIZES) {
  const t = await ground("eventmeasure"), { db, app } = t, name = t.e.target.pathname.slice(1);
  try {
    const made = await finished(t, size); await t.begin(app); const g = await t.shop(app); await app.query("COMMIT");
    const fresh = async (c: pg.Client) => { const item = await insert(c, "order_items", { seller_id: t.a.seller, order_id: t.a.order, sales_source_id: t.a.source, external_order_item_id: id(), sale_option_id: g.option, quantity: 1, name_snapshot: "합성", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() }); return insert(c, "fulfillment_runs", { seller_id: t.a.seller, order_item_id: item, supplier_id: g.s, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" }); };
    await db.query("VACUUM ANALYZE");
    process.stdout.write(`옛 사건 ${size}건: 끝난 주문 ${made.runs}건에 ${made.per}건씩(이행 domain에 몰림), 사건 ${await spread(db)}. ANALYZE 함, DB ${await one(db, "SELECT pg_size_pretty(pg_database_size(current_database()))")}, fsync=${await one(db, "SHOW fsync")}, shared_buffers=${await one(db, "SHOW shared_buffers")}, 1분 부하 ${load()}\n`);
    const took = { 전: { 첫문장: [], 첫커밋: [], 문장: [], 커밋: [] }, 뒤: { 첫문장: [], 첫커밋: [], 문장: [], 커밋: [] } } as Record<"전" | "뒤", Record<"첫문장" | "첫커밋" | "문장" | "커밋", number[]>>;
    for (let n = 0; n < RUNS; n++) for (const way of n % 2 ? ["뒤", "전"] as const : ["전", "뒤"] as const) {
      await install(db, way); await t.begin(app); const runs: string[] = []; for (let k = 0; k < EACH; k++) runs.push(await fresh(app)); await app.query("COMMIT");
      const c = await t.e.client("sellerorder_app"); for (const [k, run] of runs.entries()) { await t.begin(c); const from = performance.now(); await t.move(c, run, "ORD-01"); const at = performance.now(); await c.query("COMMIT"); const end = performance.now(); took[way][k ? "문장" : "첫문장"].push(at - from); took[way][k ? "커밋" : "첫커밋"].push(end - at); } await c.end();
    }
    for (const way of ["전", "뒤"] as const) process.stdout.write(`${size}건 ${way}: 첫 저장 문장 ${show(took[way].첫문장)} COMMIT ${show(took[way].첫커밋)} · 이어지는 저장 문장 ${show(took[way].문장)} COMMIT ${show(took[way].커밋)} (연결 ${RUNS}, 이어지는 ${took[way].커밋.length}번)\n`);
    for (const way of ["전", "뒤"] as const) {
      await install(db, way); await t.begin(app); const run = await fresh(app); await app.query("COMMIT"); const c = await t.e.client(), plans: string[] = []; await c.query("LOAD 'auto_explain'; SET auto_explain.log_min_duration=0; SET auto_explain.log_nested_statements=on; SET auto_explain.log_analyze=on; SET auto_explain.log_buffers=on; SET client_min_messages=log");
      c.on("notice", n => { if (/function (public\.)?so_state_event_required\(/.test(n.where ?? "") && /state_events/.test(n.message ?? "")) plans.push(n.message!); }); await t.begin(c); await t.move(c, run, "ORD-01"); await c.query("COMMIT"); await c.end(); process.stdout.write(`-- ${size}건 ${way}의 실행 계획\n${plans.join("\n")}\n`);
    }
    process.stdout.write(`1분 부하 ${load()}\n`); for (const c of [t.app, t.rival, t.db]) await c.end(); await t.e.control.query(`DROP DATABASE ${name} WITH (FORCE)`);
  } finally { await t.e.close(); }
}
