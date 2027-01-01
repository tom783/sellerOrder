import assert from "node:assert/strict";
import { templateContext } from "./supplier-template-test.ts";
import { id, insert } from "./g11-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { CLAIM, name, R, RULE, to, unlinkGround, type Scene } from "./unlink-exclusion-fixture.ts";

// T277-358 연결을 풀며 쓴 제외를 DB가 적은 transaction 번호로 가르고(write_transaction_id), 검사를 당긴 뒤 INSERT로 넣는 길도 막는다(DB.md §34.3). 격리 PG17 전용.
const t = await unlinkGround("unlinkwrite"), { db, a, ok, step, killed, needed, tally, scene, admin, drop, unlink, refuse, save, put, rewire, system } = t;
const other = await t.e.client("sellerorder_app"), burner = await t.e.client(), NEED = [{ r: "매칭 필요", o: null }], INSERT = "unlink_exclusion_insert", UPDATE = "unlink_exclusion_reason", EVENT = "unlink_exclusion_event", OLD = { created_at: "2020-01-01" };
/** 다른 연결이 transaction 번호를 n개 쓴다. */
const burn = async (n: number) => { for (let k = 0; k < n; k++) await burner.query("SELECT pg_current_xact_id()"); };
/** 다른 연결이 앞선 제외를 commit한다. created_at이 앞서 이번에 쓴 것인지는 번호로만 갈린다. */
const foreign = async (v: Scene) => { await other.query("BEGIN"); await templateContext(other, a as unknown as Parameters<typeof templateContext>[1]); await insert(other, "po_exclusions", { seller_id: a.seller, batch_id: v.batch, order_item_id: v.i.item, line_id: v.line, reason: CLAIM, checked_at: new Date(), ...OLD }); await other.query("COMMIT"); };
const good = async (label: string, run: () => Promise<unknown>) => { const r = await t.attempt(db, run); assert.equal(r.error, undefined, `${label}: ${r.error?.message}`); process.stdout.write(`저장 ${label}\n`); return r.value; };
const bad = async (label: string, run: () => Promise<unknown>) => { h.rejected((await t.attempt(db, run)).error, label, RULE); process.stdout.write(`거부 ${label}\n`); };
/** 해제하고 다시 연결한 주문을 다음 차수에 싣는다. 새 줄을 돌려준다. */
async function again(v: Scene, u: { line: Scene["l"] }) { await t.connect(db, u.line, v.g as Parameters<typeof t.connect>[2]); await step(); return aboard(v); }
async function aboard(v: Scene) { const batch = await t.batch(db, v.g.s, [v.i]); return { batch, line: (await db.query("SELECT id FROM po_lines WHERE batch_id=$1", [batch])).rows[0].id as string }; }
let drops = 0; const fell = (label: string) => { drops++; process.stdout.write(`변이 ${label}: 떨어짐\n`); };
/** trigger를 바꾼 채 저장되면 그 trigger가 막던 것이다. */
const loose = async (label: string, change: () => Promise<unknown>, run: () => Promise<unknown>) => { await bad(`변이 전 ${label}`, run); const r = await t.attempt(db, async () => { await change(); return run(); }); assert.equal(r.error, undefined, `변이 ${label}: 여전히 거부 ${r.error?.message}`); fell(label); };
/** trigger를 바꾼 채 맞는 저장이 거부되면 그 조건이 통과시키던 것이다. */
const strict = async (label: string, change: () => Promise<unknown>, run: () => Promise<unknown>) => { await good(`변이 전 ${label}`, run); h.rejected((await t.attempt(db, async () => { await change(); return run(); })).error, `변이 ${label}`, RULE); fell(label); };
try {
  await t.begin();
  { // 번호는 DB만 적는다. 넣기와 고치기마다 지금 transaction의 것이다.
    const v = await scene({ revived: false }), now = async () => (await db.query("SELECT write_transaction_id::text w,pg_current_xact_id()::text x FROM po_exclusions WHERE line_id=$1", [v.line])).rows[0] as { w: string | null; x: string }, mine = async (label: string) => { const n = await now(); assert.equal(n.w, n.x, label); };
    const key = await put(v.i, v.line, v.batch, R, { write_transaction_id: "3" }); await mine("넣으며 적은 값은 버림"); await step(); const was = await now(); assert.notEqual(was.w, was.x, "지난 저장의 번호");
    await db.query("SELECT 1 FROM po_exclusions WHERE id=$1 FOR UPDATE", [key]); assert.equal((await now()).w, was.w, "잠그기만 하면 그대로");
    for (const [label, sql] of [["checked_at만 고침", "checked_at=clock_timestamp()"], ["앱이 적은 값은 버림", "write_transaction_id='3'"], ["비우려는 값도 버림", "write_transaction_id=NULL"]] as const) { await db.query(`UPDATE po_exclusions SET ${sql} WHERE id=$1`, [key]); await mine(label); await step(); }
    const before = (await now()).w; await db.query("SAVEPOINT s1"); await db.query("UPDATE po_exclusions SET checked_at=clock_timestamp() WHERE id=$1", [key]); await mine("savepoint 안에서도 바깥 번호"); await db.query("ROLLBACK TO SAVEPOINT s1; RELEASE SAVEPOINT s1"); assert.equal((await now()).w, before, "savepoint를 되돌리면 값도 돌아옴"); await step(); }
  ok("UW01 write_transaction_id는 넣고 고칠 때마다 DB가 적고 앱이 적은 값은 버림");

  { // age()를 먼저 부르면 xmin 계산의 기준이 어긋났다. 번호끼리 견주므로 상관없다(PR #452 검수의 개선 1).
    const fresh = async () => { await step(); await db.query("SELECT age('3'::xid)"); };
    for (const n of [0, 5]) { const v = await scene(); await fresh(); await burn(n); await refuse(`번호 받기 전 age(), 남의 번호 ${n}개, 틀린 사유`, v, { rewrite: to(R) }); await save(`번호 받기 전 age(), 남의 번호 ${n}개, 매칭 필요`, v, { rewrite: to("매칭 필요") }, NEED); }
    { const v = await scene(); await fresh(); await burn(3); await db.query("SELECT pg_current_xact_id()"); await burn(8); await refuse("age() → 남 3개 → 내 번호 → 남 8개, 틀린 사유", v, { rewrite: to(R) }); }
    { const v = await scene({ revived: false }); await fresh(); await burn(2); await foreign(v); await save("age() 뒤 남이 commit한 앞선 제외, 정상 해제", v, {}, [{ r: CLAIM, o: null }]); }
    { const v = await scene({ revived: false }); await foreign(v); await burn(1); await save("남이 앞 번호로 commit한 앞선 제외", v, {}, [{ r: CLAIM, o: null }]); } }
  const late = await scene({ revived: false }); await db.query("SELECT pg_current_xact_id()"); await burn(3); await foreign(late); await burn(3);
  await save("남이 뒤 번호로 commit한 앞선 제외", late, {}, [{ r: CLAIM, o: null }]); await needed("같은 번호가 아니라 뒤 번호까지 이번 것으로 봄", [[name, "e.write_transaction_id=x", "e.write_transaction_id>=x"]], unlink(late));
  await refuse("앞선 다른 사유의 제외에서 checked_at만 고침", late, { rewrite: "UPDATE po_exclusions SET checked_at=clock_timestamp() WHERE line_id=$1" });
  { // 이 열이 생기기 전의 행은 비어 있다. 다른 서버로 복원하면 옛 번호가 지금 번호와 겹칠 수 있다.
    const v = await scene({ revived: false }); await put(v.i, v.line, v.batch, CLAIM, OLD); await step(); const plant = (value: string) => admin("SET LOCAL session_replication_role=replica", `UPDATE po_exclusions SET write_transaction_id=${value} WHERE line_id='${v.line}'`, "SET LOCAL session_replication_role=origin");
    await good("번호가 빈 옛 행은 이번 것이 아님", async () => { await plant("NULL"); return unlink(v)(); }); await bad("복원한 행의 번호가 지금 번호와 겹치면 맞는 해제도 거부", async () => { await plant("pg_current_xact_id()"); return unlink(v)(); });
    await plant("pg_current_xact_id()"); await step(); await save("다음 transaction에서 다시 하면 저장", v, {}, [{ r: CLAIM, o: null }]); }
  ok("UW02 age()를 먼저 부른 경우, 남이 앞뒤 번호로 commit한 제외, 빈 번호, 복원 뒤 겹친 번호");

  // 제외를 넣지 않고 해제한 뒤 INSERT로 넣는 길. 앞선 검사는 created_at을 보므로 옛 시각을 적으면 지나간다.
  const n = await scene({ revived: false, alone: true }), insertion = (reason: string, more = {}) => () => put(n.i, n.line, n.batch, reason, more), LINK: h.Rule = { by: "so_order_link_guard", message: "제외 사유는 매칭 필요" };
  await refuse("제외 없이 해제", n, { bare: true }, LINK); await refuse("해제 뒤 다른 사유를 넣음", n, { bare: true, more: insertion(CLAIM) }, LINK);
  await refuse("해제 뒤 다른 사유를 옛 시각으로 넣음", n, { bare: true, more: insertion(CLAIM, OLD) }); await refuse("사건 검사를 당긴 뒤 다른 사유를 넣음", n, { bare: true, more: insertion(CLAIM), immediate: EVENT }, LINK);
  const leak = unlink(n, { bare: true, more: insertion(CLAIM, OLD), immediate: EVENT }); await bad("사건 검사를 당긴 뒤 다른 사유를 옛 시각으로 넣음", leak);
  await save("사건 검사를 당긴 뒤 매칭 필요로 넣음", n, { bare: true, more: insertion("매칭 필요"), immediate: EVENT }, NEED);
  await loose("넣기 trigger를 뺌", () => drop(INSERT), leak); await loose("넣기 trigger가 사유를 보지 않음", () => rewire(INSERT, "(new.reason <> '매칭 필요'::text) OR ", ""), leak);
  { // 이월로 먼저 떠난 줄에 되살린 채의 제외를 넣는다. 지금 줄의 제외는 맞다.
    const v = await scene({ revived: false }); await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [v.line]); await db.query("SELECT so_release_ended_assignment($1,$2)", [v.batch, v.i.item]); await step(); await aboard(v); await step();
    await loose("넣기 trigger가 되살림을 보지 않음", () => rewire(INSERT, " OR (new.override_by IS NOT NULL)", ""), unlink(v, { immediate: EVENT, more: () => put(v.i, v.line, v.batch, "매칭 필요", { ...OLD, override_by: a.user, override_at: new Date() }) })); }
  ok("UW03 검사를 먼저 당기고 created_at을 옛 시각으로 적어도 다른 사유의 INSERT는 거부");

  // 맞는 저장은 넣기 trigger가 없는 판과 결과가 같다.
  const same = async (label: string, run: () => Promise<unknown>) => { const old = await t.attempt(db, async () => { await drop(INSERT); return run(); }), now = await t.attempt(db, run); assert.equal(old.error, undefined, `${label} 앞 판: ${old.error?.message}`); assert.equal(now.error, undefined, `${label}: ${now.error?.message}`); assert.deepEqual(now.value, old.value, label); process.stdout.write(`저장 ${label}: 넣기 trigger가 없는 판과 같음\n`); };
  const unlinked = await scene({ revived: false }), beside = await scene({ revived: false }), blank = await scene({ revived: false }), both = (reason: string) => async () => { await put(beside.i, beside.line, beside.batch, reason); const r = await unlink(unlinked)(); return [r, (await db.query("SELECT reason FROM po_exclusions WHERE line_id=$1", [beside.line])).rows]; };
  await same("매칭 필요로 넣으며 해제", unlink(unlinked)); await same("시스템의 배수 미상", system(blank)); for (const reason of [CLAIM, R]) await same(`같은 저장에서 다른 주문을 ${reason}로 뺌`, both(reason));
  const last = await scene({ revived: false }), gone = await t.relink(db, last.l, null); await step(); const next = await again(last, gone); await step(); const back = { ...last, line: next.line, batch: next.batch };
  const exclude = async () => { await put(back.i, back.line, back.batch, CLAIM); return (await db.query("SELECT reason FROM po_exclusions WHERE line_id=$1", [back.line])).rows; }; await same("지난 해제 뒤 다시 연결한 주문을 다음 차수에서 뺌", exclude);
  { // 같은 저장에서 풀고 다시 연결한 주문을 다른 사유로 빼는 것은 앞 판도 사건 검사가 거부한다.
    const v = await scene({ revived: false }), run = async () => { const u = await t.relink(db, v.l, null); await t.connect(db, u.line, v.g as Parameters<typeof t.connect>[2]); const x = await aboard(v); await put(v.i, x.line, x.batch, CLAIM); };
    await bad("같은 저장에서 풀고 다시 연결한 주문을 다른 사유로 뺌, 앞 판", async () => { await drop(INSERT); await run(); }); await bad("같은 저장에서 풀고 다시 연결한 주문을 다른 사유로 뺌", run); }
  ok("UW04 맞는 저장은 넣기 trigger가 없는 판과 결과가 같음");

  // 검수의 변이 v1~v4와 조건마다 하나씩 뺀 변이. 통과시키는 조건은 맞는 저장이, 막는 조건은 틀린 저장이 잡는다.
  await needed("지난 transaction의 해제까지 봄(v4)", [[name, "e.transaction_id=x AND ", ""]], exclude);
  { const x = { ...back, exclusion: await put(back.i, back.line, back.batch, R) }; await step(); await db.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE id=$1", [x.exclusion, a.user]); await step(); const redo = () => db.query(to(CLAIM), [x.line]); await good("지난 해제 뒤 다음 차수의 되살린 줄을 다른 사유로", redo); await needed("지난 transaction의 해제까지 봄, 되살린 줄(v4)", [[name, "e.transaction_id=x AND ", ""]], redo); }
  await needed("다른 주문의 해제까지 봄", [[name, "e.fulfillment_id=run AND ", ""]], both(CLAIM)); await needed("판매자의 모든 주문의 제외를 봄", [[name, "AND l.fulfillment_id=run AND", "AND"]], both(CLAIM));
  const held = await scene({ held: true }), plain = await scene(), pulled = (v: Scene) => unlink(v, { rewrite: to("매칭 필요"), immediate: true, after: to(R) });
  await bad("보류된 주문, 검사를 당겨 통과한 뒤 틀린 사유", pulled(held)); await killed("보류된 주문의 해제를 보지 않음(v3)", [[name, "'TRN-ORD-35','TRN-ORD-36'", "'TRN-ORD-35'"]], pulled(held)); await killed("발주대기 주문의 해제를 보지 않음", [[name, "'TRN-ORD-35','TRN-ORD-36'", "'TRN-ORD-36'"]], pulled(plain));
  await needed("시스템의 해제까지 봄", [[name, "e.actor_type='owner' AND ", ""]], system(blank, { after: to(CLAIM) }));
  // 사건 trigger와 고치기 trigger의 조건. 제외를 먼저 고치고 제 검사를 당겨 통과한 뒤 사건을 적는 길은 사건 trigger만 잡는다.
  const first = (v: Scene) => async () => { await t.relink(db, v.l, null, { bend: { locked: async () => { await db.query(to(R), [v.line]); await db.query(`SET CONSTRAINTS ${UPDATE} IMMEDIATE`); } } }); }, list = "ARRAY['TRN-ORD-35'::text, 'TRN-ORD-36'::text]";
  await loose("사건 trigger가 보류된 주문을 보지 않음", () => rewire(EVENT, list, "ARRAY['TRN-ORD-35'::text]"), first(held)); await loose("사건 trigger가 발주대기 주문을 보지 않음", () => rewire(EVENT, list, "ARRAY['TRN-ORD-36'::text]"), first(plain));
  await strict("사건 trigger가 시스템의 해제까지 봄", () => rewire(EVENT, " AND (new.actor_type = 'owner'::text)", ""), system(blank));
  await loose("고치기 trigger가 사유를 보지 않음", () => rewire(UPDATE, "(old.reason IS DISTINCT FROM new.reason) OR ", ""), unlink(unlinked, { immediate: true, after: to(R) }));
  await loose("고치기 trigger가 되살림을 보지 않음", () => rewire(UPDATE, " OR (old.override_by IS DISTINCT FROM new.override_by)", ""), unlink(plain, { rewrite: to("매칭 필요"), immediate: true, after: `UPDATE po_exclusions SET override_by='${a.user}',override_at=clock_timestamp() WHERE line_id=$1` }));
  { // 확정한 차수에서 빠져 나가지 않은 주문을 다음 차수에서 푼다. 확정한 차수의 제외는 지난 기록이라 사유가 달라도 된다.
    const g = await t.goods(), l = await t.line(db, g), i = await t.sale(db, l), k = await t.sale(db, l), batch = await t.batch(db, g.s, [i, k], "검토대기"), line = (await db.query("SELECT id FROM po_lines WHERE fulfillment_id=$1", [i.run])).rows[0].id as string; await put(i, line, batch, R); await step(); await t.move(db, batch, "PO-04", ",frozen_at=clock_timestamp()");
    { const at = await h.now(db), ev = id(), attempt = await insert(db, "delivery_attempts", { seller_id: a.seller, batch_id: batch, channel: "portal", provider_app_ref: "합성", provider_event_id: id(), confirmation_kind: "webhook", confirmed_at: at }); await h.move(db, a.seller, "PO-06", batch, { at, eventId: ev, set: { delivered_at: at, delivery_evidence_event_id: ev, delivery_attempt_id: attempt } }); await h.move(db, a.seller, "ORD-08", k.run, { at, set: { confirmation_wait_until: null } }); }
    await step(); const v: Scene = { g, l, i, exclusion: "", line, batch }, touch = unlink(v, { rewrite: "UPDATE po_exclusions SET checked_at=clock_timestamp() WHERE line_id=$1" }); await good("확정한 차수의 제외에서 checked_at만 고치며 해제", touch); await needed("확정한 차수까지 봄(v2)", [[name, " AND p.frozen_at IS NULL", ""]], touch); }
  assert.equal(tally() + drops, 17); ok(`UW05 검수의 v1~v4와 조건마다 하나씩 뺀 변이 ${tally() + drops}개를 모두 잡음`);
} finally { await t.e.close(); }
