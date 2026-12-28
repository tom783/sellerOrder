import assert from "node:assert/strict";
import { loadavg } from "node:os";
import pg from "pg";
import type { Placed } from "./dispatch-calendar-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { lineGround, type Goods, type Line } from "./mapping-line-fixture.ts";

// T277-174 연결을 바꾸거나 해제하는 저장의 검사가 대기 주문 수의 곱으로 느려지지 않는지(DB.md §34.9). 표에 통계가 없을 때(복원 직후 등)와 있을 때를 모두 본다. 격리 PG17 전용.
// 인자가 없으면 상한만 본다. 재기: node scripts/verify-mapping-transitions-load.ts 대기:과거[:다른 줄 대기[:두는 주문[:줄의 행]]],… [횟수]
// 비교할 판은 MAPPING_LOAD_MIGRATIONS에 그 판의 migrations 폴더를 준다. TRN-MAP-08이 없는 판이면 그 사건을 빼고 저장한다.
type Size = { wait: number; past: number; other: number; kept: number; rows: number };
type Scene = Size & { line: Line; to: Goods };
const sizes = (process.argv[2] ?? "50:500:200,200:2000:200:200").split(",").map((x): Size => { const [wait = 0, past = 0, other = 0, kept = 0, rows = 1] = x.split(":").map(Number); return { wait, past, other, kept, rows }; });
const measure = !!process.argv[2], times = Number(process.argv[3] ?? (measure ? 3 : 1)), t = await lineGround("mapload", process.env.MAPPING_LOAD_MIGRATIONS), { app, db, a } = t;
const base = t.e.target.pathname.slice(1), user = app.user!, made: string[] = [];

/** 정상 문장으로 만든 주문 하나를 검사 없이 베낀다. */
async function clone(i: Placed, count: number, sent: boolean, filed = false) {
  if (count < 2) return; await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("CREATE TEMP TABLE made ON COMMIT DROP AS SELECT gen_random_uuid() item,gen_random_uuid() run,gen_random_uuid() line FROM generate_series(2,$1)", [count]);
  const own: [table: string, own: Record<string, string>, where: string][] = [["order_items", { id: "m.item", external_order_item_id: "m.item::text" }, `id='${i.item}'`], ["fulfillment_runs", { id: "m.run", order_item_id: "m.item" }, `id='${i.run}'`], ["po_lines", { id: "m.line", order_item_id: "m.item", fulfillment_id: "m.run" }, `fulfillment_id='${i.run}'`],
    ["state_events", { id: "gen_random_uuid()", fulfillment_id: "m.run", transaction_id: "pg_current_xact_id()" }, `fulfillment_id='${i.run}'`], sent ? ["shipments", { id: "gen_random_uuid()", fulfillment_id: "m.run", tracking_number_key: "m.run::text" }, `fulfillment_id='${i.run}'`] : ["po_assignments", { order_item_id: "m.item", fulfillment_id: "m.run", line_id: "m.line" }, `fulfillment_id='${i.run}'`]];
  if (filed) own.push(["asset_order_items", { id: "gen_random_uuid()", order_item_id: "m.item" }, `order_item_id='${i.item}'`]);
  for (const [table, set, where] of own) {
    const rest = (await db.query("SELECT quote_ident(attname) c FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped AND attgenerated='' AND attname<>ALL($2)", [table, [...Object.keys(set), ...(table === "po_assignments" ? ["id"] : [])]])).rows.map(r => r.c as string);
    await db.query(`INSERT INTO ${table}(${[...Object.keys(set), ...rest].join()}) SELECT ${[...Object.values(set), ...rest.map(c => `s.${c}`)].join()} FROM made m,${table} s WHERE s.${where}`);
  }
  await db.query("COMMIT");
}
async function scene(z: Size): Promise<Scene> {
  await t.begin(app); const x = await t.goods(app), to = await t.goods(app), line = await t.line(app, x, Array.from({ length: z.rows }, () => "연결됨" as const)), w = await t.sale(app, line); await t.batch(app, x.s, [w]); const p = await t.sale(app, line), b = await t.batch(app, x.s, [p], "전달됨"), sheet = await t.sheet(app, x.s, b), only = sheet.items[0]!;
  await h.ship(app, sheet, only); for (const n of ["ORD-10", "ORD-20"]) await h.move(app, a.seller, n, p.run); const at = await h.now(app); await h.move(app, a.seller, "ORD-24", p.run, { at, set: { dispatched_confirmed_at: at }, event: { terminal_time_source: "shipment_confirmation" } }); await h.release(app, sheet, only); await app.query("COMMIT");
  await clone(w, z.wait, false); await clone(p, z.past, true);
  if (z.other) { await t.begin(app); const l = await t.line(app, x), o = await t.sale(app, l); await t.batch(app, x.s, [o]); await app.query("COMMIT"); await clone(o, z.other, false); }
  // 두는 주문: 파일을 받아 이미 나갔을 수 있다. 검사가 하나씩 본다.
  if (z.kept) { await t.begin(app); const k = await t.sale(app, line); await t.batch(app, x.s, [k], "파일"); await app.query("COMMIT"); await clone(k, z.kept, false, true); }
  return { ...z, line, to };
}
const stats = async (c: pg.Client) => (await c.query("SELECT count(*)::int n FROM pg_stats WHERE schemaname='public'")).rows[0].n as number;
/** 새 사본 DB에서 한 번 저장한다. 함수가 불린 횟수를 셀 때는 시간을 재지 않는다. */
async function save(s: Scene, to: Goods | null, count: boolean, analyzed: boolean) {
  const name = `${base}_${made.length}`; made.push(name); await t.e.control.query(`CREATE DATABASE ${name} TEMPLATE ${base} OWNER sellerorder_owner`); if (count) await t.e.control.query(`ALTER DATABASE ${name} SET track_functions='all'`);
  const connect = async (who?: string) => { const u = new URL(t.e.target); u.pathname = `/${name}`; if (who) u.searchParams.set("user", who); const c = new pg.Client({ connectionString: u.toString() }); await c.connect(); return c; }, c = await connect(user);
  try {
    await c.query("SET statement_timeout='300s'"); const from = performance.now(); await t.begin(c); const r = await t.relink(c, s.line, to, turned || !to ? {} : { twist: { events: { 연결됨: "" } } }), at = performance.now(); await c.query("COMMIT"); const end = performance.now(); assert.equal(r.moved, s.wait, "옮긴 주문 수");
    if (count) await c.query("SELECT pg_stat_force_next_flush()"); await c.end(); if (!count) return { all: (end - from) / 1000, commit: (end - at) / 1000, calls: {} as Record<string, number>, read: 0 };
    const q = await connect(); try { assert.equal(await stats(q) > 0, analyzed, "사본의 통계가 있는지"); return { all: 0, commit: 0, read: (await q.query("SELECT (sum(seq_tup_read)+(SELECT sum(idx_tup_read) FROM pg_stat_user_indexes WHERE relname='fulfillment_runs'))::int n FROM pg_stat_user_tables WHERE relname='fulfillment_runs'")).rows[0].n as number, calls: Object.fromEntries((await q.query("SELECT funcname f,calls::int n FROM pg_stat_user_functions")).rows.map(o => [o.f as string, o.n as number])) }; } finally { await q.end(); }
  } finally { await c.end().catch(() => undefined); await t.e.control.query(`DROP DATABASE ${name} WITH (FORCE)`); }
}
const show = (v: number[]) => { const o = [...v].sort((p, q) => p - q); return `${o[Math.floor(o.length / 2)]!.toFixed(2)}(${o[0]!.toFixed(2)}~${o.at(-1)!.toFixed(2)})`; };
let turned = true;
// 자료를 만들다 실패하면 아래에서 DB를 지우며 이 연결이 끊긴다. 그 오류가 까닭을 가리지 않게 한다.
for (const c of [t.app, t.rival, t.db]) c.on("error", () => undefined);
try {
  turned = !!(await db.query("SELECT 1 FROM so_transition_rules() WHERE transition_id='TRN-MAP-08'")).rowCount;
  // 자료를 넣거나 재는 사이에 autovacuum이 통계를 만들면 통계 없는 경우가 우연히 통과한다. 사본도 이 설정을 물려받는다.
  await db.query("DO $$ DECLARE r record; BEGIN FOR r IN SELECT c.oid::regclass c FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' LOOP EXECUTE format('ALTER TABLE %s SET (autovacuum_enabled=false)',r.c); END LOOP; END $$");
  const scenes: Scene[] = []; for (const z of sizes) scenes.push(await scene(z)); assert.equal(await stats(db), 0, "통계 없이 시작"); for (const c of [t.app, t.rival, t.db]) await c.end();
  for (const analyzed of [false, true]) {
    if (analyzed) { const c = new pg.Client({ connectionString: t.e.target.toString() }); await c.connect(); await c.query("VACUUM ANALYZE"); await c.end(); }
    for (const s of scenes) for (const [what, to] of [["변경", s.to], ["해제", null]] as const) {
      const { calls, read } = await save(s, to, true, analyzed), v = []; for (let n = 0; n < times; n++) v.push(await save(s, to, false, analyzed));
      const seen = { 나갔는지: calls.so_run_left_sent ?? 0, "줄 전체": calls.so_line_left_order ?? 0, "주문 하나": calls.so_left_order_guard ?? 0, "읽은 이행": read }, title = `통계 ${analyzed ? "있음" : "없음"} 대기 ${s.wait} 과거 ${s.past} 다른 줄 ${s.other} 두는 주문 ${s.kept} 행 ${s.rows} ${what}`;
      process.stdout.write(`${title}: 전체 ${show(v.map(x => x.all))}초 COMMIT ${show(v.map(x => x.commit))}초 · 횟수 ${JSON.stringify(seen)} · 부하 ${loadavg()[0]!.toFixed(1)}\n`);
      if (measure) continue;
      // 주문 하나에 정해진 횟수만 부른다. 두는 주문은 줄 전체 검사마다 한 번씩 본다. 줄 전체 검사는 행마다의 사건과 규칙 둘만큼이다. 시간은 느린 CI에서도 넘지 않을 만큼 넉넉하다.
      assert(seen.나갔는지 <= 6 * s.wait + (s.rows + 6) * s.kept + 20, `${title}: 나갔는지 ${seen.나갔는지}번. 주문 수에 비례해야 한다`); assert(seen["줄 전체"] <= s.rows + 2, `${title}: 줄 전체 ${seen["줄 전체"]}번`); assert(read <= 100 * (s.wait + s.past + s.other + s.kept), `${title}: 이행을 ${read}번 읽음. 줄의 주문마다 판매자의 이행을 다시 읽지 않아야 한다`); assert(v[0]!.commit < 5, `${title}: COMMIT ${v[0]!.commit}초`);
    }
  }
  if (!measure) process.stdout.write("통과 MTL01 연결 변경과 해제의 검사는 통계가 없을 때도 대기 주문 수에 비례하고 줄 전체는 정해진 횟수만 봄\n");
} finally { for (const n of made) await t.e.control.query(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`); await t.e.control.query(`DROP DATABASE IF EXISTS ${base} WITH (FORCE)`); await t.e.close().catch(() => undefined); }
