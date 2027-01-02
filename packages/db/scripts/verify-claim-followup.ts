import assert from "node:assert/strict";
import type pg from "pg";
import { bench, begin, day, judge, said, without, type C, type Change, type Order, type Refused, type Run } from "./cancel-close-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { attempt, begin as open, home, orderTask, shop, type Row } from "./home-snapshot-facts-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-286 기한이 지난 뒤의 "전달함"(DB.md §23.13)과 클레임이 끝난 뒤의 할 일 두 종류의 홈 snapshot 값(§30.11). 격리 PG17 전용.
const e = await environment("claimfollowup"), ok = (label: string) => process.stdout.write(`통과 ${label}\n`);
try {
  await e.migrate(); const db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db), z = await fixture(db); await db.query("COMMIT");
  const b = bench(db, app); await b.load(); const { yes, no, killed } = judge(db, b, a);
  const late = "늦은 전달함은 전달함 없이 기한이 지난 취소에 한 번만 가능", mark = "전달함 사건과 판매자 표시 기록 불일치", early = "사건은 상태를 바꾼 뒤에 기록", G = "so_late_delivery_guard";
  /** 늦은 "전달함" 한 번. shape는 표시 기록, event는 사건을 바꾼다. "없음"이면 표시를 남기지 않는다. */
  const press = (o: { claim: string }, shape: Row | "없음" = {}, event: Row = {}, at: Date | string = day(5)): Run => async c => {
    const ev = id(); if (shape !== "없음") await insert(c, "delivery_attempts", { seller_id: a.seller, claim_id: o.claim, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: a.user, confirmed_at: at, mark_event_id: ev, ...shape });
    return b.move(c, a, o.claim, "CAN-47", at, {}, { id: ev, actor_type: "owner", actor_id: a.user, ...event });
  };
  const handed = (o: { claim: string }): Run => async c => { const ev = id(); await insert(c, "delivery_attempts", { seller_id: a.seller, claim_id: o.claim, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: a.user, confirmed_at: day(3), mark_event_id: ev }); return b.move(c, a, o.claim, "CAN-24", day(3), {}, { id: ev, actor_type: "owner", actor_id: a.user }); };
  /** 보낸 주문에 취소를 열고 판매자확인필요까지 간다. */
  async function waiting(how: "27" | "06 연결" | "06 전달함" | "28"): Promise<Order> {
    const o = await b.make(a, how === "28" ? "self" : how === "06 연결" ? "trade_link" : "manual", "발주전송됨"); o.claim = await b.save(a, c => b.claim(c, a, o, day(2)));
    const go = (...names: string[]) => b.save(a, async c => { for (const n of names) if (n === "전달함") await handed(o)(c); else await b.move(c, a, n.startsWith("ORD") ? o.run : o.claim, n, day(n.startsWith("CAN-2") && n !== "CAN-27" ? 2 : 4)); });
    if (how === "28") await go("ORD-13", "CAN-28"); else { await go("ORD-12", how === "06 연결" ? "CAN-03" : "CAN-23"); if (how === "06 전달함") await go("전달함"); await go(how === "27" ? "CAN-27" : "CAN-06"); }
    return o;
  }
  const facts = async (o: Order) => (await db.query("SELECT c.cancel_state state,c.version::int version,i.mutation_revision::int revision,(SELECT jsonb_agg(jsonb_build_object('by',d.confirmed_by,'at',d.confirmed_at,'kind',d.confirmation_kind) ORDER BY d.created_at) FROM delivery_attempts d WHERE d.claim_id=c.id) marks FROM claims c JOIN order_items i ON i.id=c.order_item_id WHERE c.id=$1", [o.claim])).rows[0] as { state: string; version: number; revision: number; marks: { by: string; at: string; kind: string }[] | null };

  // LD01 한 번 받는다. 상태는 그대로이고 판만 오른다.
  const one = await waiting("27"), was = await facts(one); await b.save(a, press(one)); const now = await facts(one);
  assert.deepEqual([now.state, now.version - was.version, now.revision > was.revision], ["판매자확인필요", 1, true]); assert.equal(was.marks, null);
  assert.deepEqual(now.marks!.map(m => [m.by, new Date(m.at).toISOString(), m.kind]), [[a.user, day(5).toISOString(), "seller_mark"]]);
  assert.deepEqual((await db.query("SELECT from_state,to_state,actor_type,actor_id FROM state_events WHERE claim_id=$1 AND transition_id='TRN-CAN-47'", [one.claim])).rows, [{ from_state: "판매자확인필요", to_state: "판매자확인필요", actor_type: "owner", actor_id: a.user }]);
  ok("LD01 기한이 지난 취소에서 전달함: 상태는 판매자확인필요 그대로, 클레임의 판이 하나 오르고 상품주문의 판도 오름, 누른 사람과 시각이 남음");

  // LD02 두 번째 누름, 다른 길로 온 판매자확인필요
  const only = "e.transition_id='TRN-CAN-27'", prior = "e.aggregate_version=NEW.aggregate_version-1";
  await no("두 번째 전달함", press(one, {}, {}, day(6)), late, [[G, only, "e.transition_id IN ('TRN-CAN-27','TRN-CAN-47')"]]);
  await no("두 번째 전달함: 앞 어딘가의 CAN-27만 보면", press(one, {}, {}, day(6)), late, [[G, prior, "e.aggregate_version<NEW.aggregate_version"]]);
  const twice = await waiting("27"); await no("한 transaction에서 두 번", async c => { await press(twice)(c); await press(twice, {}, {}, day(6))(c); }, late, [[G, only, "true"]]);
  for (const how of ["06 연결", "06 전달함", "28"] as const) await no(`TRN-CAN-${how}`, press(await waiting(how)), late, [[G, only, "true"]]);
  ok("LD02 두 번째 누름(다른 transaction, 같은 transaction)과 TRN-CAN-06(앱이 알린 것, 전달함을 누른 것), TRN-CAN-28(자체 출고)로 온 취소는 거부. 조건을 뒤집으면 저장됨");

  // LD03 사람, 시각, 클레임, 판
  const two = await waiting("27"), other = await waiting("27"), lone = "전달함 기록에 같은 transaction의 전달함 사건 필요";
  await no("표시 없음", press(two, "없음"), mark, [[G, "d.id IS NULL OR ", ""], [G, "(d.confirmed_by,d.confirmed_at,d.batch_id,d.claim_id) IS DISTINCT FROM (NEW.actor_id,NEW.occurred_at,NEW.batch_id,NEW.claim_id)", "false"]]);
  await no("시각이 다름", press(two, { confirmed_at: day(4) }), mark, [[G, "d.confirmed_at,", ""], [G, "NEW.occurred_at,NEW.batch_id", "NEW.batch_id"]]);
  const mate = (await db.query("INSERT INTO users(auth_subject,display_name) VALUES($1,'합성') RETURNING id", [id()])).rows[0].id as string; await insert(db, "memberships", { seller_id: a.seller, user_id: mate, role: "owner" }).catch(() => undefined);
  await no("누른 사람이 다름", press(two, {}, { actor_id: mate }), mark, [[G, "(d.confirmed_by,", "("], [G, "(NEW.actor_id,", "("]]);
  await no("시스템이 누름", press(two, {}, { actor_type: "system", actor_id: null }), mark); await no("실행기가 누름", press(two, {}, { actor_type: "runner_device" }), mark, [[G, "NEW.actor_type<>'owner' OR ", ""]]);
  // 저장한 때보다 뒤의 시각은 사건 표의 검사가 전부터 막는다. 새 검사는 -infinity를 막는다.
  await no("시각이 infinity", press(two, {}, {}, "infinity"), 'new row for relation "state_events" violates check constraint "state_events_check1"'); await no("시각이 -infinity", press(two, {}, {}, "-infinity"), mark, [[G, "NOT isfinite(NEW.occurred_at) OR ", ""]]);
  // 표시 쪽과 사건 쪽의 검사가 같은 것을 양쪽에서 본다. 하나만 빼면 다른 쪽이 막고 둘 다 빼면 저장된다.
  const pair: Change = ["so_handoff_mark_guard", "(e.batch_id,e.claim_id) IS NOT DISTINCT FROM (NEW.batch_id,NEW.claim_id)", "true"], ours: Change[] = [[G, "d.batch_id,d.claim_id", "d.batch_id"], [G, "NEW.batch_id,NEW.claim_id", "NEW.batch_id"]];
  await no("다른 취소의 표시", press(two, { claim_id: other.claim }), lone, [pair], mark); await no("다른 취소의 표시", press(two, { claim_id: other.claim }), lone, [pair, ...ours]);
  await no("표시만 있고 사건이 없음", c => insert(c, "delivery_attempts", { seller_id: a.seller, claim_id: two.claim, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: a.user, confirmed_at: day(5), mark_event_id: id() }), 'insert or update on table "delivery_attempts" violates foreign key constraint "delivery_mark_event"', [], "", "23503");
  const cut = said(await b.attempt(a, press(two), async () => { await without(db, "so_handoff_mark_guard", "'TRN-CAN-47',", ""); })); assert.equal(cut, `23514 ${lone}`); killed(1);
  const bump = (by: number, event: Row = {}): Run => async c => { const ev = id(); await insert(c, "delivery_attempts", { seller_id: a.seller, claim_id: two.claim, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: a.user, confirmed_at: day(5), mark_event_id: ev }); const v = (await c.query("UPDATE claims SET version=version+$2 WHERE id=$1 RETURNING version::int v", [two.claim, by])).rows[0].v as number; return insert(c, "state_events", { id: ev, seller_id: a.seller, domain: "cancel", claim_id: two.claim, transition_id: "TRN-CAN-47", from_state: "판매자확인필요", to_state: "판매자확인필요", aggregate_version: v, actor_type: "owner", actor_id: a.user, occurred_at: day(5), policy_revision: "T277-286", correlation_id: id(), ...event }); };
  await yes("판을 하나 올림", bump(1)); await no("판을 둘 올림", bump(2), "허용 전이/버전 증분 위반"); await no("판을 올리지 않음", bump(0), 'duplicate key value violates unique constraint "state_event_version_once"', [], "", "23505");
  await b.save(a, press(two)); const kept = said(await b.attempt(a, c => c.query("UPDATE delivery_attempts SET confirmed_at=$2 WHERE claim_id=$1", [two.claim, day(6)]))); assert(kept.includes("전달함 기록 수정 금지"), kept);
  ok("LD03 표시가 없거나 사람·시각·취소·판이 다르거나 시스템이 누르거나 시각이 무한이면 거부, 표시는 뒤에 고치지 못함. 조건을 하나씩 뒤집으면 저장됨");

  // LD04 미룬 검사를 당겨도 사건을 먼저 쓸 수 없다.
  const pulled = (o: Order): Run => async c => {
    await c.query("SET CONSTRAINTS late_delivery IMMEDIATE"); const v = (await c.query("SELECT version::int v FROM claims WHERE id=$1", [o.claim])).rows[0].v as number, ev = id();
    await insert(c, "delivery_attempts", { seller_id: a.seller, claim_id: o.claim, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: a.user, confirmed_at: day(5), mark_event_id: ev });
    await insert(c, "state_events", { id: ev, seller_id: a.seller, domain: "cancel", claim_id: o.claim, transition_id: "TRN-CAN-47", from_state: "판매자확인필요", to_state: "판매자확인필요", aggregate_version: v + 1, actor_type: "owner", actor_id: a.user, occurred_at: day(5), policy_revision: "T277-286", correlation_id: id() });
    return c.query("UPDATE claims SET version=version+1 WHERE id=$1", [o.claim]);
  };
  const reached: Change = [G, "c.version>=NEW.aggregate_version", "true"]; await no("당기고 사건을 먼저 씀", pulled(other), early, [reached]);
  await no("모두 당김", async c => { await c.query("SET CONSTRAINTS ALL IMMEDIATE"); await press(other)(c); }, 'insert or update on table "delivery_attempts" violates foreign key constraint "delivery_mark_event"', [], "", "23503");
  await no("당기고 두 번째", async c => { await c.query("SET CONSTRAINTS late_delivery IMMEDIATE"); await press(one)(c); }, late);
  ok("LD04 SET CONSTRAINTS IMMEDIATE로 당기고 사건을 먼저 쓰면 거부, 당긴 채 두 번째 누름도 거부");

  // LD05 누른 뒤와 누르지 않은 때의 다음 전이가 같다.
  const next: [string, (o: Order) => Run][] = [
    ["멈췄대요(CAN-07)", o => async c => { await b.move(c, a, o.run, "ORD-14", day(7)); await b.move(c, a, o.claim, "CAN-07", day(7)); }],
    ["이미 보냈대요(CAN-08)", o => async c => { await b.ship(c, a, o.run, day(7)); await b.move(c, a, o.run, "ORD-15", day(7)); await b.move(c, a, o.claim, "CAN-08", day(7)); }],
    ["취소 완료 수집과 멈췄대요(CAN-29)", o => async c => { await b.collect(c, o.item, day(7), true); await b.move(c, a, o.run, "ORD-14", day(7)); await b.move(c, a, o.claim, "CAN-29", day(7)); await b.move(c, a, o.run, "ORD-28", day(7)); }],
    ["고객 철회(CAN-30)", o => async c => { await b.move(c, a, o.run, "ORD-30", day(7)); await b.move(c, a, o.claim, "CAN-30", day(7)); }],
    ["판매처 거부(CAN-36)", o => async c => { await b.move(c, a, o.run, "ORD-30", day(7)); await b.move(c, a, o.claim, "CAN-36", day(7)); }],
  ];
  for (const [label, run] of next) { await yes(`누른 뒤 ${label}`, run(one)); await yes(`누르지 않고 ${label}`, run(other)); await no(`${label} 뒤에 누름`, async c => { await run(other)(c); await c.query("UPDATE claims SET version=version WHERE id=$1", [other.claim]); await bumpClosed(c, other); }, "허용 전이/버전 증분 위반"); }
  async function bumpClosed(c: C, o: Order) { const r = (await c.query("UPDATE claims SET version=version+1 WHERE id=$1 RETURNING version::int v,cancel_state s", [o.claim])).rows[0]; await insert(c, "state_events", { seller_id: a.seller, domain: "cancel", claim_id: o.claim, transition_id: "TRN-CAN-47", from_state: r.s, to_state: r.s, aggregate_version: r.v, actor_type: "owner", actor_id: a.user, occurred_at: day(8), policy_revision: "T277-286", correlation_id: id() }); }
  await b.save(a, next[3]![1](one)); assert.equal((await facts(one)).state, "고객철회됨");
  ok("LD05 누른 뒤에도 누르지 않은 때와 같이 TRN-CAN-07·08·29·30·36이 됨, 그 뒤의 전달함은 거부");

  // LD06 다른 판매자와 5년 파기
  await begin(app, z); assert.equal((await app.query("UPDATE claims SET version=version+1 WHERE id=$1", [other.claim])).rowCount, 0); await app.query("ROLLBACK");
  const foreign = await b.attempt(z, async c => { const ev = id(); await insert(c, "delivery_attempts", { seller_id: z.seller, claim_id: other.claim, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: z.user, confirmed_at: day(5), mark_event_id: ev }); }); assert.equal(foreign?.code, "23503", said(foreign));
  const smuggled = await b.attempt(z, c => insert(c, "state_events", { seller_id: a.seller, domain: "cancel", claim_id: other.claim, transition_id: "TRN-CAN-47", from_state: "판매자확인필요", to_state: "판매자확인필요", aggregate_version: 9, actor_type: "owner", actor_id: z.user, occurred_at: day(5), policy_revision: "T277-286", correlation_id: id() })); assert.equal(smuggled?.code, "42501", said(smuggled));
  const gone = await waiting("27"); await b.save(a, press(gone)); await b.save(a, next[2]![1](gone)); assert.equal(said(await b.purge(a, gone.item)), "저장됨");
  assert.deepEqual((await db.query("SELECT proowner::regrole::text owner,prosecdef,proconfig,has_function_privilege('sellerorder_app',oid,'EXECUTE') app FROM pg_proc WHERE proname=$1", [G])).rows, [{ owner: "sellerorder_owner", prosecdef: true, proconfig: ["search_path=pg_catalog, public, pg_temp"], app: false }]);
  ok("LD06 다른 판매자는 취소를 보지 못하고 표시도 사건도 남기지 못함, 늦은 전달함이 있는 주문도 5년 파기가 됨");

  // 여기부터 홈 snapshot. 끝난 클레임과 열린 클레임을 판매자 둘에 둔다.
  const s = await shop(db), t = await shop(db); await db.query("BEGIN; SET LOCAL session_replication_role=replica");
  const claim = (kind: string, state: string) => insert(db, "claims", { ...s.s, order_item_id: s.linked, sales_source_id: s.toss, external_claim_key: id(), origin: "channel", kind, external_status_raw: "합성", observed_at: new Date(), ...(kind === "cancel" ? { cancel_state: state } : { return_state: state }) });
  const withdrawn = await claim("cancel", "고객철회됨"), denied = await claim("cancel", "취소거부됨"), stopping = await claim("cancel", "출고확인중"), canceled = await claim("cancel", "취소완료"), handled = await claim("return", "처리완료"), back = await claim("return", "고객철회됨"), swapDenied = await claim("exchange", "거부완료"), again = await claim("return", "접수감지");
  const cause = await insert(db, "exceptions", { ...s.s, kind: "send_back_to_customer", cause_domain: "claim", cause_id: back, category: "클레임", immediate_action: false, state: "열림" }); await insert(db, "exception_targets", { ...s.s, exception_id: cause, order_item_id: s.linked }); await db.query("COMMIT");
  const task = (kind: string, claim_id: string, claim_type: string, claim_state: string | null, more: Row = {}) => ({ category: "클레임", action_key: kind, claim_task: kind, claim_id, claim_type, claim_state, ...more });
  const resume = (more: Row = {}) => task("shipment_resume_notice", withdrawn, "cancel", "고객철회됨", { claim_shipped: false, detail_supplier_id: s.supplier, sent_outside_connection: true, ...more });
  const send = (more: Row = {}) => task("send_back_to_customer", back, "return", "고객철회됨", { claim_shipped: true, detail_supplier_id: s.supplier, recipient_masked: true, ...more });
  const mine = (more: Row = {}) => send({ detail_supplier_id: null, send_back_self_ship: true, ...more });
  const stop = (more: Row = {}) => task("cancel_before_shipping", stopping, "cancel", "출고확인중", { claim_shipped: false, detail_supplier_id: s.supplier, supplier_answer_state: "needs_delivery", ...more });
  const notice = (more: Row = {}) => task("collection_notice", again, "return", "접수감지", { claim_shipped: true, detail_supplier_id: s.supplier, supplier_answer_state: "needs_delivery", ...more });
  const processing = (more: Row = {}) => ({ ...notice(more), action_key: "marketplace_processing", claim_task: "marketplace_processing" }), shipped = (more: Row = {}) => ({ ...stop({ claim_shipped: true, supplier_answer_state: "waiting", ...more }), action_key: "already_shipped", claim_task: "already_shipped" });
  const delayed = (more: Row = {}) => ({ ...notice(more), action_key: "collection_delayed", claim_task: "collection_delayed" });

  // CF01 저장되는 값
  const good: [string, Row][] = [
    ["다시 보내 달라고 알리기: 철회", resume()], ["다시 보내 달라고 알리기: 거부", resume({ claim_id: denied, claim_state: "취소거부됨", sent_outside_connection: false })], ["다시 보내 달라고 알리기: 모두 모름", resume({ claim_state: null, claim_shipped: null, detail_supplier_id: null, sent_outside_connection: null })],
    ["돌려보내기: 반품 철회, 가림", send()], ["돌려보내기: 교환 거부, 가리지 않음", send({ claim_id: swapDenied, claim_type: "exchange", claim_state: "거부완료", recipient_masked: false })], ["돌려보내기: 모두 모름", send({ claim_state: null, claim_shipped: null, detail_supplier_id: null, recipient_masked: null })],
    ["돌려보내기의 원인이 끝난 클레임의 예외", send({ exception_ids: [cause] })],
    ["취소 차단: 연결로 보낸 발주가 아님", stop({ sent_outside_connection: true })], ["취소 차단: 옛 서버", stop()], ["취소 차단: 직접 출고", stop({ supplier_answer_state: "self_ship", detail_supplier_id: null, sent_outside_connection: false })],
    ["회수 안내: 앞 반품, 공급처", notice({ sent_outside_connection: true, prior_return_type: "return", prior_return_supplier_id: s.supplier })], ["회수 안내: 앞 교환, 직접 출고", notice({ prior_return_type: "exchange", prior_return_self_ship: true })], ["회수 안내: 보일 줄이 없음", notice({ prior_return_type: "none" })], ["회수 지연: 앞 교환", delayed({ prior_return_type: "exchange", prior_return_supplier_id: s.supplier })],
    ["이미 출고됨: 새 값 없음", shipped()], ["판매처 처리 확인: 새 값 없음", processing()],
  ];
  await open(app, s); const root = (await home(app, s, {}, [s.product])).root;
  for (const [label, row] of good) assert.equal(await attempt(app, () => orderTask(app, s, root, row)), undefined, label);
  // 두 종류가 한 홈에 함께 있고 읽으면 넣은 그대로다.
  await orderTask(app, s, root, resume()); await orderTask(app, s, root, send()); await orderTask(app, s, root, notice({ sent_outside_connection: false, prior_return_type: "return", prior_return_self_ship: true })); await app.query("COMMIT");
  assert.deepEqual((await db.query("SELECT action_key k,recipient_masked m,sent_outside_connection o,prior_return_type p,prior_return_supplier_id ps,prior_return_self_ship pp FROM read_snapshot_tasks WHERE snapshot_id=$1 ORDER BY position", [root])).rows, [
    { k: "shipment_resume_notice", m: null, o: true, p: null, ps: null, pp: null }, { k: "send_back_to_customer", m: true, o: null, p: null, ps: null, pp: null }, { k: "collection_notice", m: null, o: false, p: "return", ps: null, pp: true }]);
  ok(`CF01 두 종류와 새 값의 저장 ${good.length}가지. 모르면 NULL이고 보일 줄이 없음(none)과 다름`);

  // CF06 돌려보낼 물건이 있는 곳(detail.supplier)과 이 상품주문의 지금 유효한 답(supplier_answer_state)은 다른 것을 가리킨다. 어긋나도 그대로 저장되고 갈라 읽힌다.
  const places: [string, Row, supplier: "필드 없음" | "모름" | "공급처", answer: string | null][] = [
    ["직접 출고한 물건, 재발송을 맡은 다른 공급처가 품절로 답함", mine({ supplier_answer_state: "answered", supplier_answer_result: "out_of_stock" }), "필드 없음", "answered"], ["공급처에 있는 물건, 지금 이행은 직접 출고", send({ supplier_answer_state: "self_ship" }), "공급처", "self_ship"],
    ["어느 공급처인지 모르는 물건, 지금 이행은 직접 출고", send({ detail_supplier_id: null, supplier_answer_state: "self_ship" }), "모름", "self_ship"], ["직접 출고한 물건, 답을 모름", mine(), "필드 없음", null], ["공급처도 답도 모름", send({ detail_supplier_id: null }), "모름", null], ["직접 출고", mine({ supplier_answer_state: "self_ship" }), "필드 없음", "self_ship"],
  ];
  await open(app, s); const spots = (await home(app, s, {}, [s.product])).root;
  for (const [label, row, supplier, answer] of places) {
    await app.query("SAVEPOINT place"); await orderTask(app, s, spots, row); await app.query("SET CONSTRAINTS ALL IMMEDIATE");
    const got = (await app.query("SELECT CASE WHEN send_back_self_ship THEN '필드 없음' WHEN detail_supplier_id=$2 THEN '공급처' WHEN detail_supplier_id IS NULL THEN '모름' END supplier,supplier_answer_state answer FROM read_snapshot_tasks WHERE snapshot_id=$1", [spots, s.supplier])).rows; assert.deepEqual(got, [{ supplier, answer }], label); await app.query("ROLLBACK TO SAVEPOINT place; RELEASE SAVEPOINT place");
  }
  await app.query("ROLLBACK"); ok(`CF06 돌려보낼 물건이 있는 곳 ${places.length}가지. 직접 출고(필드 없음), 공급처, 모름(null)이 지금의 답과 상관없이 갈림`);

  // CF02 거부. 검사마다 그 조건을 뒤집은 변이에서 저장되는지 함께 본다.
  type Turn = [from: string, to: string] | "모두";
  const F = "read_snapshot_task_followup", M = "read_snapshot_task_recipient_masked", O = "read_snapshot_task_sent_outside", P = "read_snapshot_task_prior_return", S = "read_snapshot_task_send_back_self_ship", K = "read_snapshot_tasks_claim_task_check";
  const where = (e: Refused | (Error & { constraint?: string; code?: string }) | undefined) => { const x = e as { code?: string; constraint?: string; message?: string } | undefined; return x ? `${x.code} ${x.constraint ?? x.message}` : "저장됨"; };
  /** 제약의 조각을 바꾼 채 한 줄을 넣어 본다. */
  async function mutant(client: pg.Client, name: string, turn: Turn, row: Row) {
    // 다른 표의 행을 가리키는 열은 외래 키가 아니라 trigger가 본다(DB.md §39).
    const sources = name === "read_snapshot_sources", def = sources ? "" : (await client.query("SELECT pg_get_constraintdef(oid) d FROM pg_constraint WHERE conname=$1", [name])).rows[0].d as string; let body = "";
    if (turn !== "모두") { assert.equal(def.split(turn[0]).length, 2, `${name}: ${turn[0]}`); body = def.replace(turn[0], () => turn[1]); }
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ"); try { await client.query(sources ? `ALTER TABLE read_snapshot_tasks DISABLE TRIGGER ${name}` : `ALTER TABLE read_snapshot_tasks DROP CONSTRAINT ${name}${body && `,ADD CONSTRAINT ${name} ${body} NOT VALID`}`); await client.query("SET LOCAL ROLE sellerorder_app"); await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [s.seller, s.user]); const made = await home(client, s, {}, [s.product]); return where((await outcome(orderTask(client, s, made.root, row).then(() => client.query("SET CONSTRAINTS ALL IMMEDIATE")))).error); } finally { await client.query("ROLLBACK"); }
  }
  const bad: [string, Row, string, Turn][] = [
    ["모르는 종류", stop({ claim_task: "shipment_resume" }), K, "모두"],
    ["다시 보내 달라고 알리기: 클레임이 없음", resume({ claim_id: null, claim_state: null }), F, ["(claim_id IS NOT NULL)", "true"]], ["돌려보내기: 클레임이 없음", send({ claim_id: null }), F, ["(claim_id IS NOT NULL)", "true"]],
    ["다시 보내 달라고 알리기: 반품", resume({ claim_id: back, claim_type: "return" }), F, ["(claim_type = 'cancel'::text)", "true"]], ["돌려보내기: 취소", send({ claim_id: withdrawn, claim_type: "cancel" }), F, ["(claim_type = ANY (ARRAY['return'::text, 'exchange'::text]))", "true"]],
    ["다시 보내 달라고 알리기: 끝나지 않은 취소", resume({ claim_id: stopping, claim_state: "출고확인중" }), F, ["'고객철회됨'::text, '취소거부됨'::text", "'고객철회됨'::text, '출고확인중'::text"]], ["돌려보내기: 끝나지 않은 반품", send({ claim_id: again, claim_state: "접수감지" }), F, ["'고객철회됨'::text, '거부완료'::text", "'고객철회됨'::text, '접수감지'::text"]],
    // 있는 목록에 값 하나를 더 받게 하는 변이다. 끝났어도 할 일이 남지 않는 상태와, 그 값을 쓰지 않는 종류로 본다.
    ["다시 보내 달라고 알리기: 취소가 완료됨", resume({ claim_id: canceled, claim_state: "취소완료" }), F, ["'고객철회됨'::text, '취소거부됨'::text", "'고객철회됨'::text, '취소거부됨'::text, '취소완료'::text"]], ["돌려보내기: 처리완료로 끝난 반품", send({ claim_id: handled, claim_state: "처리완료" }), F, ["'고객철회됨'::text, '거부완료'::text", "'고객철회됨'::text, '거부완료'::text, '처리완료'::text"]],
    ["가렸는지: 이미 출고됨", shipped({ recipient_masked: true }), M, ["(recipient_masked IS NULL)", "(recipient_masked IS NULL) OR (claim_task = 'already_shipped'::text)"]],
    ["보낸 길: 판매처 처리 확인", processing({ sent_outside_connection: false }), O, ["'collection_notice'::text, ", "'collection_notice'::text, 'marketplace_processing'::text, "]], ["앞 물건: 판매처 처리 확인", processing({ prior_return_type: "none" }), P, ["'collection_notice'::text, ", "'collection_notice'::text, 'marketplace_processing'::text, "]],
    ["다시 보내 달라고 알리기: 이미 보냄", resume({ claim_shipped: true }), F, ["(claim_shipped IS DISTINCT FROM true)", "true"]], ["돌려보내기: 보내지 않음", send({ claim_shipped: false }), F, ["(claim_shipped IS DISTINCT FROM false)", "true"]],
    ["다시 보내 달라고 알리기: 공급처의 답", resume({ supplier_answer_state: "waiting" }), F, ["(supplier_answer_state IS NULL)", "true"]],
    ["가렸는지: 다시 보내 달라고 알리기", resume({ recipient_masked: false }), M, "모두"], ["가렸는지: 회수 안내", notice({ recipient_masked: true }), M, "모두"], ["가렸는지: 종류를 모름", { recipient_masked: false }, M, ["IS DISTINCT FROM 'send_back_to_customer'::text", "<> 'send_back_to_customer'::text"]],
    ["물건이 있는 곳: 거짓", mine({ send_back_self_ship: false }), S, ["OR (send_back_self_ship AND", "OR (true AND"]], ["물건이 있는 곳: 직접 출고인데 공급처", mine({ detail_supplier_id: s.supplier }), S, ["(detail_supplier_id IS NULL)", "true"]],
    ["물건이 있는 곳: 다시 보내 달라고 알리기", resume({ detail_supplier_id: null, sent_outside_connection: null, send_back_self_ship: true }), S, ["(claim_task = 'send_back_to_customer'::text)", "true"]], ["물건이 있는 곳: 회수 안내", notice({ detail_supplier_id: null, send_back_self_ship: true }), S, ["(claim_task = 'send_back_to_customer'::text)", "true"]], ["물건이 있는 곳: 종류를 모름", { send_back_self_ship: true }, S, ["IS TRUE", "IS NOT FALSE"]],
    ["보낸 길: 돌려보내기", send({ sent_outside_connection: false }), O, "모두"], ["보낸 길: 회수 지연", delayed({ sent_outside_connection: false }), O, "모두"], ["보낸 길: 종류를 모름", { sent_outside_connection: false }, O, ["IS TRUE", "IS NOT FALSE"]],
    ["보낸 길: 공급처를 모름", resume({ detail_supplier_id: null }), O, ["(detail_supplier_id IS NOT NULL)", "true"]], ["보낸 길: 보내기 전", stop({ sent_outside_connection: true, supplier_answer_state: "before_order" }), O, ["'before_order'::text, ", ""]], ["보낸 길: 직접 출고", stop({ sent_outside_connection: true, supplier_answer_state: "self_ship" }), O, [", 'self_ship'::text", ""]],
    ["앞 물건: 취소 차단", stop({ prior_return_type: "none" }), P, "모두"], ["앞 물건: 돌려보내기", send({ prior_return_type: "return", prior_return_self_ship: true }), P, "모두"], ["앞 물건: 종류를 모름", { prior_return_type: "none" }, P, ["IS TRUE", "IS NOT FALSE"]],
    ["앞 물건: 받은 쪽이 없음", notice({ prior_return_type: "return" }), P, ["THEN 1", "THEN 0"]], ["앞 물건: 받은 쪽이 둘", notice({ prior_return_type: "return", prior_return_supplier_id: s.supplier, prior_return_self_ship: true }), P, ["THEN 1", "THEN 2"]],
    ["앞 물건: 보일 줄이 없는데 공급처", notice({ prior_return_type: "none", prior_return_supplier_id: s.supplier }), P, ["ELSE 0", "ELSE 1"]], ["앞 물건: 모르는데 공급처", notice({ prior_return_supplier_id: s.supplier }), P, ["ELSE 0", "ELSE 1"]], ["앞 물건: 직접 출고가 아니라고만 적음", notice({ prior_return_type: "return", prior_return_self_ship: false }), P, ["(prior_return_self_ship IS DISTINCT FROM false)", "true"]],
    ["앞 물건: 취소", notice({ prior_return_type: "cancel", prior_return_self_ship: true }), P, ["ARRAY['return'::text, 'exchange'::text]", "ARRAY['cancel'::text]"]],
  ];
  const listed = "read_snapshot_tasks_prior_return_type_check"; await open(app, s); const made = await home(app, s, {}, [s.product]);
  for (const [label, row, name] of bad) assert.equal(where(await attempt(app, () => orderTask(app, s, made.root, row))), `23514 ${name}`, label);
  await app.query("ROLLBACK"); for (const [label, row, name, turn] of bad) { const r = await mutant(db, name, turn, row); assert.equal(r, label === "앞 물건: 취소" ? `23514 ${listed}` : "저장됨", `${label}: 변이에서 ${r}`); killed(1); }
  // 클레임이 아닌 자리의 두 종류. 대상이 클레임인 할 일은 claim_id를 쓰지 않는 앞 판의 규칙이 먼저 막는다.
  await open(app, s); const third = (await home(app, s, {}, [s.product])).root; const onClaim = where(await attempt(app, () => orderTask(app, s, third, send({ target_kind: "claim", target_id: back, claim_id: null })))); assert.equal(onClaim, `23514 ${F}`);
  // 원천과 다른 상태는 앞 판의 trigger가 막는다.
  assert.equal(where(await attempt(app, () => orderTask(app, s, third, resume({ claim_state: "취소거부됨" })))), "23514 할 일의 클레임 값과 원천 불일치"); assert.equal(where(await attempt(app, () => orderTask(app, s, third, resume({ claim_id: t.cancel, claim_state: null })))), "23503 할 일의 클레임 없음"); await app.query("ROLLBACK");
  ok(`CF02 거부 ${bad.length}가지. 새 조건을 하나씩 뒤집으면 저장됨`);

  // CF03 값을 넣었으면 facts_version이 있어야 한다. 열마다 앞의 검사들을 빼고 본다.
  const alone: Row[] = [{ recipient_masked: false }, { sent_outside_connection: false }, { prior_return_type: "none" }, { prior_return_supplier_id: s.supplier }, { prior_return_self_ship: true }, { send_back_self_ship: true }];
  for (const row of alone) { await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ"); await db.query(`ALTER TABLE read_snapshot_tasks DROP CONSTRAINT ${M},DROP CONSTRAINT ${O},DROP CONSTRAINT ${P},DROP CONSTRAINT ${S}`); await db.query("SET LOCAL ROLE sellerorder_app"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [s.seller, s.user]); const h = await home(db, s, {}, [s.product]); assert.equal(where(await attempt(db, () => orderTask(db, s, h.root, { ...row, facts_version: null }))), "23514 read_snapshot_task_facts_known", JSON.stringify(row)); assert.equal(await attempt(db, () => orderTask(db, s, h.root, row)), undefined); await db.query("ROLLBACK"); }
  // 목록에서 그 열을 빼면 facts_version 없이도 저장된다.
  for (const row of alone) {
    const [column] = Object.keys(row) as [string]; await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ"); const def = (await db.query("SELECT pg_get_constraintdef(oid) d FROM pg_constraint WHERE conname='read_snapshot_task_facts_known'")).rows[0].d as string; assert.equal(def.split(`, ${column}`).length, 2, column);
    await db.query(`ALTER TABLE read_snapshot_tasks DROP CONSTRAINT ${M},DROP CONSTRAINT ${O},DROP CONSTRAINT ${P},DROP CONSTRAINT ${S},DROP CONSTRAINT read_snapshot_task_facts_known,ADD CONSTRAINT read_snapshot_task_facts_known ${def.replace(`, ${column}`, "")}`); await db.query("SET LOCAL ROLE sellerorder_app"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [s.seller, s.user]);
    const h = await home(db, s, {}, [s.product]); assert.equal(await attempt(db, () => orderTask(db, s, h.root, { ...row, facts_version: null })), undefined, `${column}: 목록에서 빼면 저장됨`); await db.query("ROLLBACK"); killed(1);
  }
  ok("CF03 새 열 6개는 하나라도 있으면 facts_version이 있어야 함. 목록에서 열을 하나씩 빼면 저장됨");

  // CF04 다른 판매자의 공급처, 다른 판매자가 읽는 것, 공급처의 삭제
  const foreignSupplier = async (now: boolean) => { await open(app, s); const h = await home(app, s, {}, [s.product]); const r = await outcome(orderTask(app, s, h.root, notice({ prior_return_type: "return", prior_return_supplier_id: t.supplier })).then(() => now ? app.query("SET CONSTRAINTS ALL IMMEDIATE") : app.query("SELECT 1"))); await app.query("ROLLBACK"); return where(r.error); };
  assert.equal(await foreignSupplier(false), "23503 read_snapshot_task_prior_supplier"); assert.equal(await mutant(db, "read_snapshot_sources", "모두", notice({ prior_return_type: "return", prior_return_supplier_id: t.supplier })), "저장됨"); killed(1);
  await open(app, t); assert.equal((await app.query("SELECT count(*)::int n FROM read_snapshot_tasks WHERE snapshot_id=$1", [root])).rows[0].n, 0); await app.query("ROLLBACK");
  ok("CF04 다른 판매자의 공급처는 앞 물건의 공급처로 저장되지 않음, 다른 판매자는 이 홈을 읽지 못함");

  // CF05 앞 판까지의 열 목록은 verify-home-snapshot-facts.ts HF08이 본다. 여기는 이 판과 그 뒤에 더한 열이다. 받는 사람, 시각, 이름은 넣지 않는다. 열을 더하면 개인정보인지 다시 보고 이 목록도 고친다.
  assert.deepEqual((await db.query("SELECT attname::text n,format_type(atttypid,atttypmod) t FROM pg_attribute WHERE attrelid='read_snapshot_tasks'::regclass AND NOT attisdropped AND attnum>(SELECT attnum FROM pg_attribute WHERE attrelid='read_snapshot_tasks'::regclass AND attname='stock_causes') ORDER BY attnum")).rows.map(r => `${r.n} ${r.t}`), ["recipient_masked boolean", "sent_outside_connection boolean", "prior_return_type text", "prior_return_supplier_id uuid", "prior_return_self_ship boolean", "send_back_self_ship boolean", "unfinished_order_count bigint"]);
  ok("CF05 할 일에 더한 열 7개(T277-286의 여섯, T277-393의 하나)가 적어 둔 목록과 같음");
  ok(`변이 ${killed()}개를 모두 잡음`);
} finally { await e.close(); }
