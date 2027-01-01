import assert from "node:assert/strict";
import * as h from "./manual-handoff-fixture.ts";
import { name, R, RULE, to, unlinkGround } from "./unlink-exclusion-fixture.ts";

// T277-359 연결을 풀며 다시 쓴 제외의 사유는 "매칭 필요"다(DB.md §34.3). 되살린 줄을 UPDATE로 다시 쓰는 길과 검사를 먼저 당긴 길을 본다. INSERT와 번호는 verify-unlink-exclusion-write.ts가 본다. 격리 PG17 전용.
const t = await unlinkGround("unlinkexclusion"), { db, a, ok, step, killed, needed, tally, scene, drop, unlink, refuse, save, put, system } = t;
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
    const k = await scene({ revived: false }); await put(k.i, k.line, k.batch, "클레임 보류"); await step(); await save("먼저 다른 까닭으로 뺀 줄", k, {}, [{ r: "클레임 보류", o: null }]);
    await needed("이번에 쓴 행인지 보지 않음", [[name, " AND e.write_transaction_id=x", ""]], unlink(k));
    // 해제가 아닌 저장은 사유를 자유롭게 바꾼다.
    const r = await t.attempt(db, () => db.query(to("클레임 보류"), [v.line])); assert.equal(r.error, undefined, "해제가 아닌 저장"); }
  ok("UX03 먼저 다른 까닭으로 뺀 기록과, 해제가 아닌 저장의 사유 변경은 그대로");

  { // 판매자가 아닌 쪽의 해제는 이 검사가 없는 판(main)과 결과가 같다. 배수 미상으로 푸는 함수를 그대로 부르고, trigger 셋을 뺀 채 한 번 더 돌려 견준다.
    const s = await scene(), f = await scene({ revived: false }), want = { got: 1, rows: [{ reason: "quantity_unknown", override_by: null, state: "매칭필요", transition_id: "TRN-ORD-35", actor_type: "system" }] };
    for (const [label, x, after, reason] of [["되살린 줄", s, "", "quantity_unknown"], ["뺀 적 없는 줄", f, "", "quantity_unknown"], ["되살린 줄의 사유를 또 바꿈", s, to("클레임 보류"), "클레임 보류"]] as const) { const expected = { ...want, rows: [{ ...want.rows[0], reason }] };
      for (const without of [true, false]) { const r = await t.attempt(db, system(x, { ...(without ? { without: ["unlink_exclusion_reason", "unlink_exclusion_event", "unlink_exclusion_insert"] } : {}), after })); assert.equal(r.error, undefined, `시스템 ${label} ${without}: ${r.error?.message}`); assert.deepEqual(r.value, expected, `시스템 ${label} ${without}`); } process.stdout.write(`저장 시스템의 해제, ${label}: 검사가 없는 판과 같음\n`); } }
  ok("UX04 시스템이 배수 미상으로 푸는 저장은 검사가 없는 판과 결과가 같음");

  // trigger를 하나씩 뺀 변이. 제외를 먼저 고치고 제 검사를 당겨 통과한 뒤 사건을 적는 길은 사건 trigger만, 사건 뒤에 제외를 고치는 길은 제외 trigger만 잡는다.
  const dropped = async (label: string, trigger: string, run: () => Promise<unknown>) => { h.rejected((await t.attempt(db, run)).error, `변이 전 ${label}`, RULE); const r = await t.attempt(db, async () => { await drop(trigger); return run(); }); assert.equal(r.error, undefined, `변이 ${label}: 여전히 거부 ${r.error?.message}`); drops++; process.stdout.write(`변이 ${label}: 저장됨\n`); }; let drops = 0;
  await dropped("사건 trigger를 뺌", "unlink_exclusion_event", async () => { await t.relink(db, v.l, null, { bend: { locked: async () => { await db.query(to(R), [v.line]); await db.query("SET CONSTRAINTS unlink_exclusion_reason IMMEDIATE"); } } }); });
  await dropped("제외 trigger를 뺌", "unlink_exclusion_reason", unlink(v, { rewrite: to("매칭 필요"), immediate: true, after: to(R) }));
  await killed("되살린 줄의 사유", [[name, "e.reason<>'매칭 필요' OR ", ""]], unlink(v, { rewrite: to(R) }));
  await killed("번호 대신 행의 xmin을 봄", [[name, "e.write_transaction_id=x", "e.xmin=x::xid"]], unlink(v, { rewrite: to(R), inner: true }));
  await killed("제외가 바뀔 때 보지 않음", [[name, " IF TG_TABLE_NAME='state_events' THEN run:=NEW.fulfillment_id;", " IF TG_TABLE_NAME<>'state_events' THEN RETURN NULL; ELSIF true THEN run:=NEW.fulfillment_id;"]], unlink(v, { rewrite: to("매칭 필요"), immediate: true, after: to(R) }));
  await killed("되살린 채인지 보지 않음", [[name, "(e.reason<>'매칭 필요' OR e.override_by IS NOT NULL)", "e.reason<>'매칭 필요'"]], unlink(v, { rewrite: to("매칭 필요"), immediate: true, after: `UPDATE po_exclusions SET override_by='${a.user}',override_at=clock_timestamp() WHERE line_id=$1` }));
  await needed("해제가 아닌 저장까지 봄", [[name, "THEN RETURN NULL; END IF;", "THEN NULL; END IF;"]], () => db.query(to("클레임 보류"), [v.line]));
  assert.equal(tally() + drops, 8); ok("UX05 trigger를 하나씩, 조건을 하나씩 뺀 변이 8개를 모두 잡음");
} finally { await t.e.close(); }
