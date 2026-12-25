import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { bench, day, flush, judge, kinds, said, without, type C, type Change, type Order, type Refused, type Run, type State } from "./cancel-close-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-171 받는 사람 정보의 가림 기한, 이행중단 뒤의 새 취소(R293), 같은 번호의 회차, 5년 파기(DB.md §29.5~29.8). 격리 PG17 전용.
const e = await environment("cancelretention");
try {
  await e.migrate(); const db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT");
  const b = bench(db, app); await b.load(); const { yes, no, killed } = judge(db, b, a), guard = "so_cancel_fulfillment_guard";
  const late = "PII 파기 기한/원 사건 미도래", plus30 = (d: Date) => new Date(d.getTime() + 720 * 3600000), iso = (d: Date | null) => d?.toISOString() ?? null;
  const due = async (o: Order, want: Date | null, label: string) => assert.equal(iso((await b.facts(o)).mask_due_at), iso(want), label);
  const add = (o: Order, at: Date, more = {}) => b.save(a, c => b.claim(c, a, o, at, more));
  const go = (o: Order, k: string, at: Date, ...names: string[]) => b.save(a, async c => { for (const n of names) await (n === "확인" ? b.collect(c, o.item, at, true) : b.move(c, a, n.startsWith("ORD") ? o.run : k, n, at)); });
  const masking = async (o: Order) => { try { await b.mask(a, o.item); return "가림"; } catch (x) { return said(x as Refused); } };
  const personal = async (o: Order) => (await db.query("SELECT num_nonnulls(encrypted_name,encrypted_phone,encrypted_address,encrypted_postcode,encrypted_memo,phone_kind)::int n,privacy_state,masked_at,mask_due_at FROM order_recipients WHERE order_item_id=$1", [o.item])).rows[0];
  const masked = async (o: Order, want: Date, label: string) => { assert.equal(await masking(o), "가림", label); const p = await personal(o), f = await b.facts(o); assert.deepEqual([p.n, p.privacy_state, iso(p.mask_due_at), f.state], [0, "가림", iso(want), "수취인가림"], label); assert(f.retention_basis); };

  // CC06: 이행이 끝난 때와 취소가 끝난 때 가운데 늦은 때부터 30일. 기한이 비어 있는 동안에는 가리지 않는다.
  let paths = 0;
  for (const kind of kinds) {
    const sent = (d: Date) => b.make(a, kind, "발송처리완료", d);
    { const o = await sent(day(4)); await due(o, plus30(day(4)), "발송만"); const k = await add(o, day(6)); await due(o, null, "취소가 열림"); assert.equal(await masking(o), `23514 ${late}`); await go(o, k, day(9), "CAN-42", "CAN-22"); await due(o, plus30(day(9)), "이행 먼저, 취소 나중"); await masked(o, plus30(day(9)), "이행 먼저"); paths++; }
    { const o = await b.make(a, kind, "송장반영중", day(1)), k = await add(o, day(2)); await go(o, k, day(3), "CAN-42", "CAN-38"); await due(o, null, "취소만 끝나고 이행은 아직"); await go(o, k, day(8), "ORD-24"); await due(o, plus30(day(8)), "취소 먼저, 이행 나중"); await masked(o, plus30(day(8)), "취소 먼저"); paths++; }
    { const o = await b.make(a, kind, "공급사불가", day(1)), k = await add(o, day(2)); await go(o, k, day(5), "확인", "CAN-40", "ORD-19"); await due(o, plus30(day(5)), "같은 때"); await masked(o, plus30(day(5)), "같은 때"); paths++; }
    // 철회로 끝난 뒤 같은 번호로 다시 오면 기한이 비었다가, 그 취소가 끝난 때부터 다시 센다. 끝난 기록은 그대로다.
    { const o = await sent(day(4)), key = `K${o.item}`, one = await add(o, day(5), { external_claim_key: key }); await go(o, one, day(6), "CAN-42", "CAN-38"); await due(o, plus30(day(6)), "철회"); const was = (await db.query("SELECT * FROM claims WHERE id=$1", [one])).rows[0]; const two = await add(o, day(10), { external_claim_key: key, claim_round: 2 }); await due(o, null, "새 취소로 다시 열림"); await go(o, two, day(12), "CAN-42", "확인"); await due(o, null, "반송 처리를 기다림"); await go(o, two, day(13), "CAN-22"); await due(o, plus30(day(13)), "새 취소의 반송 처리(SCN-CAN-36)"); assert.deepEqual((await db.query("SELECT * FROM claims WHERE id=$1", [one])).rows[0], was); await masked(o, plus30(day(13)), "다시 열린 취소"); paths++; }
    // 송장을 받은 세 상태에서 취소 완료면 이행중단이 되고, 반송 처리를 표시한 때부터 센다.
    for (const [state, stop] of [["송장수령", "ORD-31"], ["송장오류", "ORD-44"], ["반영확인필요", "ORD-43"]] as const) { const o = await b.make(a, kind, state, day(1)), k = await add(o, day(2)); await go(o, k, day(3), "확인", "CAN-42", stop); await due(o, null, `${stop}: 반송 처리 전`); assert.equal(await masking(o), `23514 ${late}`); await go(o, k, day(9), "CAN-22"); await due(o, plus30(day(9)), stop); await masked(o, plus30(day(9)), stop); paths++; }
    // 송장반영중은 결과를 확인한 뒤에 끝난다. 성공이면 발송처리완료로 그대로 둔다.
    for (const [result, stop] of [["ORD-24", null], ["ORD-25", "ORD-43"]] as const) { const o = await b.make(a, kind, "송장반영중", day(1)), k = await add(o, day(2)); await go(o, k, day(3), "확인", "CAN-42"); await go(o, k, day(4), result); if (stop) await go(o, k, day(5), stop); await due(o, null, "반송 처리 전"); await go(o, k, day(7), "CAN-22"); await due(o, plus30(day(7)), `${result} 뒤`); await masked(o, plus30(day(7)), `${result} 뒤`); paths++; }
  }
  // 끝나는 전이마다 기한이 비지 않는다.
  for (const [last, path] of [["CAN-10", ["CAN-42"]], ["CAN-38", ["CAN-42"]], ["CAN-22", ["CAN-42"]], ["CAN-17", []], ["CAN-32", []]] as [string, string[]][]) { const o = await b.make(a, "manual", "발송처리완료", day(2)), k = await add(o, day(3)); await go(o, k, day(7), ...path, last); await due(o, plus30(day(7)), last); paths++; }
  // 판매처에서 처리하다 끝난 취소는 발주 전이거나 품절인 주문의 것이다. 이행이 끝날 때 기한이 생긴다.
  for (const last of ["CAN-18", "CAN-33"]) { const o = await b.make(a, "manual", "공급사불가", day(1)), k = await add(o, day(2)); await go(o, k, day(3), "CAN-39"); await go(o, k, day(5), last); await due(o, null, `${last}: 이행은 아직`); await go(o, k, day(7), "확인", "ORD-19"); await due(o, plus30(day(7)), last); paths++; }
  // 기한의 한 시간 앞과 뒤.
  const edge = (h: number) => new Date(Date.now() - 720 * 3600000 + h * 3600000), before = await b.make(a, "manual", "발송처리완료", edge(1)), after = await b.make(a, "manual", "발송처리완료", edge(-1));
  assert.equal(await masking(before), `23514 ${late}`); assert.equal((await personal(before)).n > 0, true); assert.equal(await masking(after), "가림"); const kept = (await db.query("SELECT i.name_snapshot,i.quantity,(SELECT count(*)::int FROM shipments s WHERE s.fulfillment_id=$2) ships,(SELECT count(*)::int FROM state_events v WHERE v.fulfillment_id=$2) events FROM order_items i WHERE i.id=$1", [after.item, after.run])).rows[0]; assert.equal(kept.name_snapshot, "감귤"); assert(kept.ships === 1 && kept.events > 4); assert.equal((await personal(after)).n, 0);
  process.stdout.write(`통과 CC06 가림 기한 ${paths}가지를 공급처 ${kinds.length}종에서 저장, 기한이 비거나 이르면 거부, 지나면 이름 등을 지우고 상품·송장·이력은 남김\n`);

  // CC07: 기한을 세는 시각에 틀린 값.
  const future = 'new row for relation "state_events" violates check constraint "state_events_check1"', early = "이행과 취소의 종결 시각은 주문한 때보다 하루 넘게 이를 수 없음", noEarly: Change = [guard, "IF NEW.occurred_at<(SELECT o.ordered_at", "IF false AND NEW.occurred_at<(SELECT o.ordered_at"];
  const outAt = await b.make(a, "manual", "발송처리완료"), soldOut = await b.make(a, "manual", "공급사불가"), sending = await b.make(a, "manual", "송장반영중"), outKey = await add(outAt, day(3)); await go(outAt, outKey, day(4), "CAN-42");
  const ends: [string, (v: Date | string) => Run][] = [["ORD-19", v => async c => { await b.move(c, a, soldOut.run, "ORD-19", v); }], ["ORD-24", v => c => b.move(c, a, sending.run, "ORD-24", v)], ...["CAN-38", "CAN-10"].map((n): [string, (v: Date | string) => Run] => [n, v => c => b.move(c, a, outKey, n, v)])];
  for (const [n, run] of ends) { for (const v of ["infinity", new Date(Date.now() + 86400000)]) await no(`${n} ${v}`, run(v), future); for (const v of ["-infinity", day(-2)]) await no(`${n} ${v}`, run(v), early, [noEarly]); }
  await yes("주문보다 하루까지 이른 시각은 받음", ends[0]![1](new Date(day(0).getTime() - 20 * 3600000)));
  await no("CAN-22 -infinity", c => b.move(c, a, outKey, "CAN-22", "-infinity"), early);
  // ⑧ 취소 완료를 확인한 시각을 적지 않고 처음 본 시각으로 끝내는 길.
  const collected = "취소 완료를 확인한 수집 시각 근거 필요", held = await b.make(a, "manual", "발주보류");
  const firstSeen: Run = async c => { const k = await b.claim(c, a, held, day(2)); await b.collect(c, held.item, day(3), false); await b.move(c, a, k, "CAN-01", day(2)); await b.move(c, a, held.run, "ORD-07", day(2), {}, { terminal_time_source: "collection_confirmation" }); };
  await no("클레임을 처음 본 시각", firstSeen, collected, [["so_stop_collection_basis", ") IS TRUE;", ") IS NOT FALSE;"]]);
  // 확인한 시각을 마지막 수집보다 늦게(회신 시각이나 서버의 지금 시각으로) 적은 저장. 그것을 막는 CHECK는 없고 이 함수의 조건뿐이다.
  const ahead: Run = async c => { const k = await b.claim(c, a, held, day(2)); await b.collect(c, held.item, day(3), false); await c.query("UPDATE order_items SET cancel_confirmed_at=$2 WHERE id=$1", [held.item, day(4)]); await b.move(c, a, k, "CAN-01", day(4)); await b.move(c, a, held.run, "ORD-07", day(4), {}, { terminal_time_source: "collection_confirmation" }); };
  await no("마지막 수집보다 늦은 확인 시각", ahead, collected, [["so_stop_collection_basis", " AND i.cancel_confirmed_at<=i.external_observed_at", ""]]);
  await yes("확인한 시각", async c => { const k = await b.claim(c, a, held, day(2)); await b.collect(c, held.item, day(3), true); await b.move(c, a, k, "CAN-01", day(3)); await b.move(c, a, held.run, "ORD-07", day(3), {}, { terminal_time_source: "collection_confirmation" }); });
  for (const [stop, state] of [["ORD-43", "반영확인필요"], ["ORD-44", "송장오류"]] as const) { const o = await b.make(a, "manual", state); const run = (when: Date): Run => async c => { const k = await b.claim(c, a, o, day(2)); await b.collect(c, o.item, day(4), true); await b.move(c, a, k, "CAN-42", day(4)); await b.move(c, a, o.run, stop, when, {}, { terminal_time_source: "collection_confirmation" }); }; await yes(`${stop} 확인한 시각`, run(day(4))); await no(`${stop} 다른 시각`, run(day(3)), collected); assert.equal(said(await b.attempt(a, run(day(4)), () => without(db, "so_stop_collection_basis", `'TRN-${stop}'`, "'없음'"))), `23514 ${collected}`); killed(1); }
  process.stdout.write("통과 CC07 무한한 시각, 주문보다 하루 넘게 이른 시각, 처음 본 시각을 거부\n");

  // CC08: 이행중단으로 끝난 뒤의 새 취소(R293). 처음 정한 기한과 5년이 그대로다.
  for (const kind of kinds) {
    const d1 = plus30(day(1)), stopped = () => b.make(a, kind, "이행중단", day(1));
    const same = async (o: Order, was: Awaited<ReturnType<typeof b.facts>>, label: string) => { const f = await b.facts(o); for (const n of ["mask_due_at", "retention_base_at", "record_purge_due_at", "retention_basis"] as const) assert.deepEqual(f[n], was[n], `${kind} ${label}: ${n}`); };
    { const o = await stopped(), was = await b.facts(o); assert.equal(iso(was.mask_due_at), iso(d1)); const k = await add(o, day(20)); await same(o, was, "감지됨"); await go(o, k, day(20), "CAN-43"); await same(o, was, "CAN-43으로 닫힘"); await masked(o, d1, "㉠"); await b.purge(a, o.item).then(r => assert.equal(said(r), "저장됨", "5년 파기")); }
    { const o = await stopped(), was = await b.facts(o), k = await add(o, day(20)); await go(o, k, day(20), "CAN-44"); await same(o, was, "CAN-44"); await masked(o, d1, "㉣ 열린 채 가림"); assert.equal((await b.facts(o)).claims[0], "감지됨"); assert.equal(said(await b.purge(a, o.item)), "저장됨", "열린 채 5년 파기"); const p = await personal(o); await go(o, k, day(25), "CAN-43"); assert.deepEqual(await personal(o), p, "가린 정보를 되살리지 않음"); await same(o, was, "가린 뒤 닫힘"); }
    { const o = await stopped(), was = await b.facts(o); await masked(o, d1, "가린 뒤"); const p = await personal(o), k = await add(o, day(40)); await go(o, k, day(41), "CAN-44"); await go(o, k, day(42), "CAN-43"); assert.deepEqual(await personal(o), p); await same(o, was, "가린 뒤의 새 취소"); assert.equal(said(await b.purge(a, o.item)), "저장됨"); }
    // ㉡ 출고된 주문의 이행중단은 그 취소의 반송 처리부터다. 그동안 다른 번호의 새 취소는 앞 기록에 잇는다.
    { const o = await b.make(a, kind, "송장수령", day(1)), k = await add(o, day(2)); await go(o, k, day(3), "확인", "CAN-42", "ORD-31"); const again = "앞의 취소가 열려 있으면 그 기록에 이어야 함";
      await no(`${kind} 다른 번호의 새 취소`, c => b.claim(c, a, o, day(5)), again, [[guard, "OR c.id=one))>1 THEN", "OR c.id=one))>9 THEN"]]); await no(`${kind} 새 취소를 CAN-43으로`, async c => { const n = await b.claim(c, a, o, day(5)); await b.move(c, a, n, "CAN-43", day(5)); }, again); await due(o, null, "㉡"); await go(o, k, day(9), "CAN-22"); await due(o, plus30(day(9)), "㉡ 종결부터"); const n = await add(o, day(20)); await due(o, plus30(day(9)), "㉡ 뒤의 새 취소"); await go(o, n, day(20), "CAN-43"); await due(o, plus30(day(9)), "㉡ 뒤 CAN-43"); await masked(o, plus30(day(9)), "㉡"); }
  }
  process.stdout.write("통과 CC08 이행중단 뒤의 새 취소: 기한과 5년이 그대로, 열린 채 가림과 파기, 가린 정보를 되살리지 않음, 앞 취소가 열려 있으면 거부(공급처 3종)\n");

  // 확인 필요를 만들지 않은 취소를 찾는 조회(DB.md §29.6). TRN-CAN-44가 있거나 닫힌 것은 나오지 않는다.
  const unread = await b.make(a, "manual", "이행중단"), told = await b.make(a, "manual", "이행중단"), unreadKey = await add(unread, day(20)), toldKey = await add(told, day(20)); await go(told, toldKey, day(20), "CAN-44");
  const sql = (await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8")).split("<!-- sql:find-unread-cancel -->\n```sql\n")[1]!.split("\n```")[0]!, listed = (await db.query(sql)).rows.map(r => r.claim_id as string); assert(listed.includes(unreadKey) && !listed.includes(toldKey)); await go(unread, unreadKey, day(21), "CAN-43"); assert(!(await db.query(sql)).rows.some(r => r.claim_id === unreadKey));

  // CC09: 5년 파기와 발송 뒤 가린 주문의 새 취소(R387).
  const openClaim = async (o: Order) => (await b.purge(a, o.item)) as Refused;
  for (const kind of kinds) for (const last of ["CAN-22", "CAN-10", "CAN-38"]) { const o = await b.make(a, kind, "발송 뒤 가림", day(1)), p = await personal(o), was = await b.facts(o), k = await add(o, day(40)); assert(await openClaim(o), "열린 취소가 있으면 파기하지 않음"); await go(o, k, day(41), "CAN-42"); const r = await openClaim(o); assert(r, "출고됨이어도 파기하지 않음"); await go(o, k, day(50), last); assert.deepEqual(await personal(o), p); const f = await b.facts(o); assert.deepEqual([f.state, iso(f.record_purge_due_at), f.retention_basis], ["수취인가림", iso(was.record_purge_due_at), was.retention_basis]); assert.equal(said(await openClaim(o)), "저장됨", `${last} 뒤 파기`); if (kind === "self" && last === "CAN-22") process.stdout.write(`  (열린 취소의 파기: ${said(r)})\n`); }
  // 이행중단 주문이라도 다른 열린 클레임이 있으면 파기하지 않는다.
  const other = await b.make(a, "manual", "중단 뒤 가림"); await add(other, day(40), { kind: "return", cancel_state: null, return_state: "접수감지" }); assert(await openClaim(other), "반품이 열려 있으면 파기하지 않음");
  process.stdout.write("통과 CC09 발송 뒤 가린 주문의 새 취소는 출고됨으로 가고 가린 정보와 5년이 그대로, 열려 있는 동안 파기하지 않음\n");

  // CC10: 기한을 읽는 함수를 하나씩만 되돌린 변이. 한쪽만 고치면 드러나야 한다.
  const AF = "public.so_cancel_after_stop", d31 = plus30(day(1)), refresh = "so_refresh_order_retention", keep = "so_recipient_retention_guard", mismatch = "23514 가림 기한은 원 이행/클레임 사건에서 계산";
  // 닫는 문장 바로 뒤에는 사건이 아직 없어 기한이 다르다. commit의 지연 검사가 다시 센 값을 본다.
  const dueIs = async (c: C, o: Order, want: Date | null) => { await flush(c); const m = (await c.query("SELECT mask_due_at m FROM order_recipients WHERE order_item_id=$1", [o.item])).rows[0].m; if (iso(m) !== iso(want)) throw Object.assign(new Error(`기한 ${iso(m)}`), { code: "기한" }); };
  const caught = async (label: string, run: Run, want: string, ...changes: Change[]) => { await yes(label, run); assert.equal(said(await b.attempt(a, run, async () => { for (const m of changes) await without(db, ...m); })), want, `${label}: 변이`); killed(1); };
  const plain = await b.make(a, "manual", "이행중단", day(1)), hidden = await b.make(a, "manual", "중단 뒤 가림", day(1));
  const arrive = (o: Order, ...names: string[]) => async (c: C) => { const k = await b.claim(c, a, o, day(20)); for (const n of names) await b.move(c, a, k, n, day(20)); };
  const then = (o: Order, ...names: string[]): Run => async c => { await arrive(o, ...names)(c); await dueIs(c, o, d31); };
  await caught("열린 새 취소", then(plain, "CAN-44"), "기한 기한 null", [refresh, `closed_at IS NULL AND NOT ${AF}(seller_id,id)`, "closed_at IS NULL"]);
  await caught("닫힌 새 취소", then(plain, "CAN-43"), `기한 기한 ${iso(plus30(day(20)))}`, [refresh, ` AND NOT ${AF}(c.seller_id,c.id)`, ""]);
  await caught("감지됨을 빼지 않는 변이", then(plain), "기한 기한 null", ["so_cancel_after_stop", "c.cancel_state='감지됨' AND f.stopped_at IS NOT NULL", "false"]);
  await caught("CAN-43을 빼지 않는 변이", then(plain, "CAN-43"), `기한 기한 ${iso(plus30(day(20)))}`, ["so_cancel_after_stop", "e.transition_id='TRN-CAN-43'", "false"]);
  // 가린 뒤 받는 사람을 다시 적으면 처음 정한 기한이 다시 붙는다.
  const refill = (...names: string[]): Run => async c => { await arrive(hidden, ...names)(c); await c.query("UPDATE order_recipients SET encrypted_name=$2,privacy_state='보관',masked_at=NULL WHERE order_item_id=$1", [hidden.item, Buffer.from("합성")]); await dueIs(c, hidden, d31); };
  await caught("가린 뒤 다시 적음, 열린 새 취소", refill("CAN-44"), mismatch, [keep, `closed_at IS NULL AND NOT ${AF}(seller_id,id)`, "closed_at IS NULL"]);
  await caught("가린 뒤 다시 적음, 닫힌 새 취소", refill("CAN-43"), mismatch, [keep, `order_item_id=NEW.order_item_id AND NOT ${AF}(seller_id,id)`, "order_item_id=NEW.order_item_id"]);
  // 가리기를 다시 돌려도 같은 단계다. 새 취소가 닫힌 것을 근거 사건으로 세면 두 번째 단계가 생긴다.
  async function steps(change?: Change) { await db.query("BEGIN"); try { if (change) await without(db, ...change); await db.query("SET LOCAL ROLE sellerorder_app"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await arrive(hidden, "CAN-43")(db); await db.query("SET LOCAL ROLE sellerorder_cleanup"); await db.query("SELECT so_purge_pii('order_item',$1)", [hidden.item]); await db.query("RESET ROLE"); return (await db.query("SELECT count(*)::int n FROM retention_steps WHERE target_id=$1 AND stage='pii_db'", [hidden.item])).rows[0].n as number; } finally { await db.query("ROLLBACK"); } }
  assert.equal(await steps(), 1); assert.equal(await steps(["so_purge_pii", ` AND NOT ${AF}(s,x.id)`, ""]), 2); killed(1);
  const kept5 = await b.make(a, "manual", "중단 뒤 가림", day(1)); await go(kept5, await add(kept5, day(20)), day(20), "CAN-44");
  assert.equal(said(await b.purge(a, kept5.item)), "저장됨"); await db.query("BEGIN"); await without(db, "so_purge_record_primitive", ` AND NOT ${AF}(s,c.id)`, ""); await db.query("SET LOCAL ROLE sellerorder_owner"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await assert.rejects(db.query("SELECT so_purge_record_primitive('order_item',$1)", [kept5.item])); await db.query("ROLLBACK"); killed(1);
  // 원 이행은 발송으로 끝났고 재발송만 이행중단인 주문. 새 취소는 원 주문의 것이므로 출고됨으로 가고 기한을 비운다. TRN-ORD-42는 시험 DB에만 더한다(T277-253).
  const base = await b.make(a, "manual", "발송처리완료", day(1)), swap = await b.save(a, c => b.reship(c, a, base, base.supplier)); await b.save(a, async c => { await b.move(c, a, swap.run, "ORD-16", day(7)); await b.move(c, a, swap.swap, "RET-15", day(8), { closed_at: day(8) }); });
  b.rules.set("TRN-ORD-42", { ...b.rules.get("TRN-ORD-19")!, transition_id: "TRN-ORD-42" }); const add42: Change = ["so_transition_rules", "('TRN-ORD-34',", "('TRN-ORD-42','fulfillment','공급사불가','이행중단','fulfillment_runs','state','fulfillment_id'),\n('TRN-ORD-34',"];
  const reshipped = (want: Date | null, ...names: string[]): Run => async c => { await b.move(c, a, swap.run, "ORD-42", day(9)); await dueIs(c, swap, plus30(day(9))); await arrive(swap, ...names)(c); await dueIs(c, swap, want); }, on42 = async (run: Run, ...more: Change[]) => said(await b.attempt(a, run, async () => { for (const m of [add42, ...more]) await without(db, ...m); }));
  const anyRun: Change = ["so_original_run", " AND r.kind='primary'", ""];
  assert.equal(await on42(reshipped(null)), "저장됨"); assert.equal(await on42(reshipped(null, "CAN-42")), "저장됨"); assert.equal(await on42(reshipped(null, "CAN-44")), "23514 이미 이행중단으로 끝난 주문의 새 취소만 가능한 전이");
  assert.equal(await on42(reshipped(null), anyRun, [guard, "IF stop.id IS NOT NULL AND EXISTS", "IF false AND EXISTS"]), `기한 기한 ${iso(plus30(day(9)))}`); assert.equal(await on42(async c => { await b.move(c, a, swap.run, "ORD-42", day(9)); await arrive(swap, "CAN-42")(c); }, anyRun), "23514 송장을 받은 주문만 바로 출고됨으로 갈 수 있음"); killed(2);
  process.stdout.write("통과 CC10 기한을 읽는 함수 넷과 판정을 하나씩 되돌린 변이, 재발송만 이행중단인 주문의 새 취소는 출고됨으로 가고 기한을 비움\n");

  // CC11: 같은 번호의 회차.
  const notYet = "같은 번호의 새 취소는 바로 앞 회차가 철회나 거부로 끝났을 때만 가능", fixed = "클레임의 판매처 번호·상품주문·종류·회차 변경 금지", round = "so_claim_round_guard";
  const lot = async (state: State, ...names: string[]) => { const o = await b.make(a, "manual", state), key = `K${o.item}`, k = await add(o, day(3), { external_claim_key: key }); if (names.length) await go(o, k, day(4), ...names); return { o, key, k }; };
  const nth = (x: { o: Order; key: string }, n: number, more = {}): Run => c => b.claim(c, a, x.o, day(9), { external_claim_key: x.key, claim_round: n, ...more });
  const states2: [string, State, string[], boolean][] = [["감지됨", "발송처리완료", [], false], ["출고됨", "발송처리완료", ["CAN-42"], false], ["취소완료", "공급사불가", ["확인", "CAN-40", "ORD-19"], false], ["출고후취소확인", "발송처리완료", ["CAN-42", "CAN-22"], false], ["고객철회됨", "발송처리완료", ["CAN-42", "CAN-38"], true], ["취소거부됨", "발송처리완료", ["CAN-42", "CAN-10"], true]];
  for (const [label, state, names, ok] of states2) { const x = await lot(state, ...names); if (ok) { await yes(`${label} 뒤 2회차`, nth(x, 2)); await no(`${label} 뒤 3회차부터`, nth(x, 3), notYet); await no(`${label} 뒤 다시 1회차`, nth(x, 1), 'duplicate key value violates unique constraint "claims_channel_round_key"', [], "", "23505"); } else { await no(`${label} 뒤 2회차`, nth(x, 2), notYet, [[round, "before_state IS NULL OR before_state NOT IN ('고객철회됨','취소거부됨')", "false"]]); if (label === "취소완료") await no("취소완료 뒤 2회차를 허용하면 저장됨", nth(x, 2), notYet, [[round, "NOT IN ('고객철회됨','취소거부됨')", "NOT IN ('고객철회됨','취소거부됨','취소완료')"]]); } }
  const x = await lot("발송처리완료", "CAN-42", "CAN-38"), y = await lot("발송처리완료"), check = 'new row for relation "claims" violates check constraint "claims_round"', back = { kind: "return", cancel_state: null, return_state: "접수감지" };
  await no("반품의 2회차", nth(x, 2, back), notYet); await no("0회차", nth(x, 0), notYet); await no("앞 회차 없는 0회차: CHECK", nth(x, 0), notYet, [[round, "before_state IS NULL OR before_state NOT IN ('고객철회됨','취소거부됨')", "false"]], check); await no("반품의 2회차: CHECK", nth(x, 2, back), notYet, [[round, "before_state IS NULL OR before_state NOT IN ('고객철회됨','취소거부됨')", "false"]], check);
  await yes("반품의 1회차", nth(x, 1, back)); await no("다른 상품주문의 앞 회차", c => b.claim(c, a, y.o, day(9), { external_claim_key: x.key, claim_round: 2 }), notYet, [[round, "AND c.order_item_id=NEW.order_item_id ", ""]]);
  for (const [column, value] of [["external_claim_key", "다른 번호"], ["claim_round", 2], ["kind", "return"]] as const) await no(`${column}를 나중에 바꿈`, c => c.query(`UPDATE claims SET ${column}=$2 WHERE id=$1`, [y.k, value]), fixed);
  assert.equal(said(await b.attempt(a, c => c.query("UPDATE claims SET external_claim_key='다른 번호' WHERE id=$1", [y.k]), () => db.query("DROP TRIGGER ab_claim_identity ON claims"))), "저장됨"); killed(1);
  await no("상품주문을 나중에 바꿈", c => c.query("UPDATE claims SET order_item_id=$2 WHERE id=$1", [y.k, x.o.item]), "보관 대상 부모 변경 금지"); await yes("그 밖의 열", c => c.query("UPDATE claims SET external_status_raw='다시 읽음' WHERE id=$1", [y.k]));
  // 셋째 회차는 둘째가 끝나야 열린다.
  const two = await b.save(a, nth(x, 2)) as string; await no("둘째가 열린 채 셋째", nth(x, 3), notYet); await go(x.o, two, day(10), "CAN-42", "CAN-10"); await yes("둘째가 거부된 뒤 셋째", nth(x, 3));
  process.stdout.write(`통과 CC11 앞 회차의 끝 ${states2.length}가지, 건너뜀·다른 주문·반품·나중에 바꾸기를 거부\n`);
  process.stdout.write(`통과 변이 ${killed()}종이 모두 드러남\n`);
} finally { await e.close(); }
