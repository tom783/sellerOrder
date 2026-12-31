import assert from "node:assert/strict";
import { insert } from "./g11-fixture.ts";
import { lineGround } from "./mapping-line-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { tools } from "./supplier-switch-fixture.ts";

// T277-359 연결을 풀며 다시 쓴 제외의 사유는 "매칭 필요"다(DB.md §34.3). 되살린 줄을 UPDATE로 다시 쓰는 길과 검사를 먼저 당긴 길을 본다. 격리 PG17 전용.
const t = await lineGround("unlinkexclusion"), { db, a, ok, step } = t, { killed, needed, tally } = tools(t), R = "재조회 실패", name = "so_unlink_exclusion_guard";
const RULE: h.Rule = { constraint: "po_exclusions_unlink_reason", message: "연결을 풀며 다시 쓴 제외의 사유는 매칭 필요" };
type Scene = { l: Awaited<ReturnType<typeof t.line>>; i: { item: string; run: string }; exclusion: string; line: string; batch: string };
/** revived면 재조회 실패로 뺐다가 되살린 주문, 아니면 뺀 적 없는 주문이 든 확정 전 차수. held면 취소로 보류했다. */
async function scene(o: { revived?: boolean; upto?: "차수열림" | "검토대기"; held?: boolean } = {}): Promise<Scene> {
  const g = await t.goods(), l = await t.line(db, g), i = await t.sale(db, l), batch = await t.batch(db, g.s, [i, await t.sale(db, l)]); await step(); const line = (await db.query("SELECT id FROM po_lines WHERE fulfillment_id=$1", [i.run])).rows[0].id as string; let exclusion = "";
  if (o.revived !== false) { exclusion = await insert(db, "po_exclusions", { seller_id: a.seller, batch_id: batch, order_item_id: i.item, line_id: line, reason: R, checked_at: new Date() }); await step(); await db.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE id=$1", [exclusion, a.user]); await step(); }
  if (o.upto === "검토대기") { await t.move(db, batch, "PO-01"); await t.move(db, batch, "PO-02"); await step(); } if (o.held) { await t.claim(db, i.item); await t.move(db, i.run, "ORD-05"); await step(); } return { l, i, exclusion, line, batch };
}
/** 앱 역할로 할 수 없는 준비를 관리 역할로 하고 돌아온다. */
const admin = async (...sql: string[]) => { const role = (await db.query("SELECT current_user u")).rows[0].u as string; await db.query("RESET ROLE"); for (const x of sql) await db.query(x); await db.query(`SET LOCAL ROLE ${role}`); };
const drop = (...names: string[]) => admin(...names.map(x => `DROP TRIGGER ${x} ON ${x === "unlink_exclusion_event" ? "state_events" : "po_exclusions"}`));
const to = (reason: string, more = "") => `UPDATE po_exclusions SET reason='${reason}',override_by=NULL,override_at=NULL${more} WHERE line_id=$1`;
/** 해제한다. rewrite는 되살린 행을 다시 쓰는 문장, after는 다 적은 뒤의 문장이다. immediate면 그 앞에서 검사를 당겨 통과시킨다. */
const unlink = (v: Scene, o: { rewrite?: string; after?: string; immediate?: boolean; inner?: boolean } = {}) => async () => {
  const put = async (sql: string) => { if (o.inner) await db.query("SAVEPOINT inner_step"); await db.query(sql, [v.line]); if (o.inner) await db.query("RELEASE SAVEPOINT inner_step"); };
  await t.relink(db, v.l, null, { ...(o.rewrite ? { bend: { locked: () => put(o.rewrite!) } } : {}), twist: { after: async () => { if (o.immediate) await db.query("SET CONSTRAINTS ALL IMMEDIATE"); if (o.after) await put(o.after); } } }); return (await db.query("SELECT reason r,override_by o FROM po_exclusions WHERE line_id=$1", [v.line])).rows;
};
const refuse = async (label: string, v: Scene, o: Parameters<typeof unlink>[1], rule = RULE) => { h.rejected((await t.attempt(db, unlink(v, o))).error, label, rule); process.stdout.write(`거부 ${label}\n`); };
const save = async (label: string, v: Scene, o: Parameters<typeof unlink>[1], want: unknown) => { const r = await t.attempt(db, unlink(v, o)); assert.equal(r.error, undefined, `${label}: ${r.error?.message}`); assert.deepEqual(r.value, want, label); process.stdout.write(`저장 ${label}\n`); };
try {
  await t.begin(); const NEED = [{ r: "매칭 필요", o: null }];
  for (const upto of ["차수열림", "검토대기"] as const) { const v = await scene({ upto }); await save(`${upto}: 되살린 줄을 매칭 필요로`, v, { rewrite: to("매칭 필요") }, NEED);
    for (const reason of [R, "클레임 보류", "quantity_unknown"]) await refuse(`${upto}: 되살린 줄을 ${reason}로`, v, { rewrite: to(reason) }); await refuse(`${upto}: 되살린 행을 두고 새 행을 넣음`, v, {}, { code: "23505", constraint: "po_exclusions_line_once" }); }
  { const v = await scene({ held: true }); await save("보류된 주문(TRN-ORD-36)을 매칭 필요로", v, { rewrite: to("매칭 필요") }, NEED); await refuse("보류된 주문을 되살림만 비움", v, { rewrite: to(R) }); }
  ok("UX01 연결을 풀며 되살린 제외를 고쳐 쓰면 사유는 매칭 필요만 저장됨. 차수열림·검토대기, 발주대기·발주보류 모두");

  const v = await scene(), n = await scene({ revived: false });
  await refuse("savepoint 안에서 되살림만 비움", v, { rewrite: to(R), inner: true }); await refuse("검사를 당겨 통과한 뒤 되돌려 씀", v, { rewrite: to("매칭 필요"), immediate: true, after: to(R) }); await refuse("검사를 당겨 통과한 뒤 되살림", v, { rewrite: to("매칭 필요"), immediate: true, after: `UPDATE po_exclusions SET override_by='${a.user}',override_at=clock_timestamp() WHERE line_id=$1` });
  await save("되살린 적 없는 줄", n, {}, NEED); await refuse("되살린 적 없는 줄, 검사를 당겨 통과한 뒤 고침", n, { immediate: true, after: to(R) }); await refuse("되살린 적 없는 줄, created_at을 옛 시각으로", n, { after: to(R, ",created_at='2020-01-01'") });
  ok("UX02 savepoint, 검사를 먼저 당긴 길, created_at을 옛 시각으로 적은 길도 거부");

  { // 먼저 다른 까닭으로 뺀 기록은 그대로다. 이번에 건드리지 않았으면 해제를 막지 않는다.
    const k = await scene({ revived: false }); await insert(db, "po_exclusions", { seller_id: a.seller, batch_id: k.batch, order_item_id: k.i.item, line_id: k.line, reason: "클레임 보류", checked_at: new Date() }); await step(); await save("먼저 다른 까닭으로 뺀 줄", k, {}, [{ r: "클레임 보류", o: null }]);
    await needed("이번에 쓴 행인지 보지 않음", [[name, "\n    AND age(e.xmin)<=0 AND pg_xact_status((x::text::bigint-age(e.xmin))::text::xid8)='in progress'", ""]], unlink(k));
    // 해제가 아닌 저장은 사유를 자유롭게 바꾼다.
    const r = await t.attempt(db, () => db.query(to("클레임 보류"), [v.line])); assert.equal(r.error, undefined, "해제가 아닌 저장"); }
  ok("UX03 먼저 다른 까닭으로 뺀 기록과, 해제가 아닌 저장의 사유 변경은 그대로");

  { // 판매자가 아닌 쪽의 해제는 이 검사가 없는 판(main)과 결과가 같다. 배수 미상으로 푸는 함수를 그대로 부르고, trigger 둘을 뺀 채 한 번 더 돌려 견준다.
    const system = (x: Scene, without: boolean, after = "") => async () => { if (without) await drop("unlink_exclusion_reason", "unlink_exclusion_event");
      await admin("SET LOCAL session_replication_role=replica", `UPDATE order_items SET mapping_rule_id=NULL WHERE id='${x.i.item}'`, "SET LOCAL session_replication_role=origin");
      const got = (await db.query("SELECT cardinality(p.excluded_order_item_ids) n FROM purchase_orders b CROSS JOIN LATERAL so_exclude_unknown_order_quantities(b.id,b.mutation_revision,'T277-359',gen_random_uuid()) p WHERE b.id=$1", [x.batch])).rows[0].n; if (after) await db.query(after, [x.line]);
      return { got, rows: (await db.query("SELECT e.reason,e.override_by,f.state,v.transition_id,v.actor_type FROM po_exclusions e JOIN po_lines l ON l.id=e.line_id JOIN fulfillment_runs f ON f.id=l.fulfillment_id JOIN state_events v ON v.fulfillment_id=f.id AND v.transition_id='TRN-ORD-35' WHERE e.line_id=$1", [x.line])).rows }; };
    const s = await scene(), f = await scene({ revived: false }), want = { got: 1, rows: [{ reason: "quantity_unknown", override_by: null, state: "매칭필요", transition_id: "TRN-ORD-35", actor_type: "system" }] };
    for (const [label, x, after, reason] of [["되살린 줄", s, "", "quantity_unknown"], ["뺀 적 없는 줄", f, "", "quantity_unknown"], ["되살린 줄의 사유를 또 바꿈", s, to("클레임 보류"), "클레임 보류"]] as const) { const expected = { ...want, rows: [{ ...want.rows[0], reason }] };
      for (const without of [true, false]) { const r = await t.attempt(db, system(x, without, after)); assert.equal(r.error, undefined, `시스템 ${label} ${without}: ${r.error?.message}`); assert.deepEqual(r.value, expected, `시스템 ${label} ${without}`); } process.stdout.write(`저장 시스템의 해제, ${label}: 검사가 없는 판과 같음\n`); } }
  ok("UX04 시스템이 배수 미상으로 푸는 저장은 검사가 없는 판과 결과가 같음");

  // trigger를 하나씩 뺀 변이. 제외를 먼저 고치고 제 검사를 당겨 통과한 뒤 사건을 적는 길은 사건 trigger만, 사건 뒤에 제외를 고치는 길은 제외 trigger만 잡는다.
  const dropped = async (label: string, trigger: string, run: () => Promise<unknown>) => { h.rejected((await t.attempt(db, run)).error, `변이 전 ${label}`, RULE); const r = await t.attempt(db, async () => { await drop(trigger); return run(); }); assert.equal(r.error, undefined, `변이 ${label}: 여전히 거부 ${r.error?.message}`); drops++; process.stdout.write(`변이 ${label}: 저장됨\n`); }; let drops = 0;
  await dropped("사건 trigger를 뺌", "unlink_exclusion_event", async () => { await t.relink(db, v.l, null, { bend: { locked: async () => { await db.query(to(R), [v.line]); await db.query("SET CONSTRAINTS unlink_exclusion_reason IMMEDIATE"); } } }); });
  await dropped("제외 trigger를 뺌", "unlink_exclusion_reason", unlink(v, { rewrite: to("매칭 필요"), immediate: true, after: to(R) }));
  await killed("되살린 줄의 사유", [[name, "e.reason<>'매칭 필요' OR ", ""]], unlink(v, { rewrite: to(R) }));
  await killed("이번에 쓴 행을 최상위 transaction만 봄", [[name, "age(e.xmin)<=0 AND pg_xact_status((x::text::bigint-age(e.xmin))::text::xid8)='in progress'", "e.xmin=x::xid"]], unlink(v, { rewrite: to(R), inner: true }));
  await killed("제외가 바뀔 때 보지 않음", [[name, " IF TG_TABLE_NAME='state_events' THEN run:=NEW.fulfillment_id;", " IF TG_TABLE_NAME<>'state_events' THEN RETURN NULL; ELSIF true THEN run:=NEW.fulfillment_id;"]], unlink(v, { rewrite: to("매칭 필요"), immediate: true, after: to(R) }));
  await killed("되살린 채인지 보지 않음", [[name, "(e.reason<>'매칭 필요' OR e.override_by IS NOT NULL)", "e.reason<>'매칭 필요'"]], unlink(v, { rewrite: to("매칭 필요"), immediate: true, after: `UPDATE po_exclusions SET override_by='${a.user}',override_at=clock_timestamp() WHERE line_id=$1` }));
  await needed("해제가 아닌 저장까지 봄", [[name, "THEN RETURN NULL; END IF;", "THEN NULL; END IF;"]], () => db.query(to("클레임 보류"), [v.line]));
  assert.equal(tally() + drops, 8); ok("UX05 trigger를 하나씩, 조건을 하나씩 뺀 변이 8개를 모두 잡음");
} finally { await t.e.close(); }
