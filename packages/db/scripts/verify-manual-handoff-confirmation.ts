import assert from "node:assert/strict";
import type pg from "pg";
import { workbench } from "./cancel-stop-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";

// T277-157 확인완료의 셈, 되돌아온 전달, 확인 기한(DB.md §19.29.1·§23.12·§27.7). 격리 PG17 전용.
const t = await h.bench("handoffconfirm"), { root, make, run, deny, state, ok } = t;
type Db = pg.Client;
const facts = { by: "so_batch_facts", message: "전체 명시 발주 확인 근거 누락" }, reads = "so_read_deadline_event";
/** 확인완료. 처음이면 confirmed_at을 적고, 두 번째부터는 그대로 둔다. */
const done = async (db: Db, x: h.Batch, name: "PO-11" | "PO-13" = "PO-11", o: { owner?: string; at?: string; set?: h.Row } = {}) => { const at = o.at ?? await h.now(db), first = (await h.one(db, "SELECT confirmed_at c FROM purchase_orders WHERE id=$1", [x.batch])).c === null; await h.move(db, x.seller, name, x.batch, { at, set: o.set ?? (first ? { confirmed_at: at } : {}), ...(o.owner ? { owner: o.owner } : {}) }); return at; };
const go = (x: h.Batch, ...names: [string, string][]) => run(x, async db => { for (const [name, key] of names) await h.move(db, x.seller, name, key); });
const cancel = async (db: Db, x: h.Batch, i: h.Item, from = "ORD-12", to = "CAN-03") => { const c = await h.claim(db, x, i.item); await h.move(db, x.seller, from, i.run); await h.move(db, x.seller, to, c); return c; };
const revert = async (db: Db, x: h.Batch, i: h.Item, c: string, end = "CAN-19", name = "ORD-30") => { const at = await h.now(db); await h.move(db, x.seller, end, c, { at, set: { closed_at: at } }); await h.move(db, x.seller, name, i.run); return (await h.one(db, "SELECT max(occurred_at)::text t FROM state_events WHERE fulfillment_id=$1", [i.run])).t as string; };
const counts = async (x: h.Batch) => { const n = await h.one(root, "SELECT * FROM so_batch_answer_counts($1,$2)", [x.seller, x.batch]); return [n.waiting, n.answered, n.unproven]; };
const times = async (x: h.Batch) => h.one(root, "SELECT delivered_at::text d,confirmed_at::text c,delivery_evidence_event_id e FROM purchase_orders WHERE id=$1", [x.batch]);
try {
  // HC01 줄의 지금 상태로 센다
  for (const bare of [true, false]) {
    const x = await make(4, { bare, upto: "전달됨" }), [a, b, c, d] = x.items as [h.Item, h.Item, h.Item, h.Item]; assert.deepEqual(await counts(x), [4, 0, 0]);
    await run(x, async db => { await h.confirm(db, x, a); await h.move(db, x.seller, "ORD-16", b.run); await cancel(db, x, c); }); assert.deepEqual(await counts(x), [1, 1, 0]);
    await deny("기다리는 줄이 있음", x, facts, db => done(db, x));
    await deny("확인 회신 없는 공급사확인", x, facts, async db => { await h.move(db, x.seller, "ORD-09", d.run); await done(db, x); });
    // 마지막으로 기다리던 줄이 취소 감지로 빠지면 시스템의 확인완료다.
    await run(x, async db => { await cancel(db, x, d); await done(db, x); }); assert.equal(await state(x), "확인완료"); assert.equal((await h.one(root, "SELECT actor_type a FROM state_events WHERE batch_id=$1 AND transition_id='TRN-PO-11'", [x.batch])).a, "system");
    // 확인한 줄이 뒤에 취소돼도 차수의 다른 UPDATE는 막히지 않는다.
    await run(x, async db => { await cancel(db, x, a, "ORD-13"); await db.query("UPDATE purchase_orders SET locked_at=clock_timestamp() WHERE id=$1", [x.batch]); }); await go(x, ["PO-26", x.batch]); assert.equal(await state(x), "링크잠김");
  }
  { const x = await make(2, { upto: "전달됨" }), [a, b] = x.items as [h.Item, h.Item]; await run(x, async db => { await h.move(db, x.seller, "ORD-16", a.run); await cancel(db, x, b); }); assert.deepEqual(await counts(x), [0, 0, 0]);
    await deny("확인과 송장이 0건(시스템)", x, facts, db => done(db, x)); await go(x, ["PO-12", x.batch]); await deny("무응답에서도 0건", x, facts, db => done(db, x, "PO-13"));
    // 품절을 "보낼 수 있어요"로 고친 줄은 확인으로 센다. 그 전이(TRN-ORD-40)는 뒤 작업이 만들어 상태를 직접 놓는다.
    await run(x, db => h.reply(db, x, a)); await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE fulfillment_runs SET state='공급사확인' WHERE id=$1", [a.run]); await root.query("COMMIT"); await run(x, db => done(db, x, "PO-13")); assert.equal(await state(x), "확인완료"); }
  { // 확정할 때 제외된 줄(양식 snapshot 없음)과 전달 전에 취소로 끝난 줄은 전달된 적이 없다.
    const x = await make(3, { bare: true, prepare: async a => { await insert(root, "po_exclusions", { seller_id: a.seller, batch_id: a.batch, order_item_id: a.items[2]!.item, reason: "클레임 보류", checked_at: new Date() }); } }), [a, b] = x.items as [h.Item, h.Item];
    await run(x, db => h.detect(db, x, b.item)); await run(x, db => h.download(db, x)); await run(x, db => h.mark(db, x)); assert.deepEqual(await counts(x), [1, 0, 0]);
    await run(x, async db => { await h.confirm(db, x, a); await done(db, x, "PO-11", { owner: x.user }); }); assert.equal(await state(x), "확인완료"); }
  { // 제외된 줄이 있는 양식 snapshot 차수
    const x = await make(2, { upto: "차수열림" }); await run(x, db => insert(db, "po_exclusions", { seller_id: x.seller, batch_id: x.batch, order_item_id: x.items[1]!.item, reason: "클레임 보류", checked_at: new Date() }));
    const { snapshot } = await import("./supplier-template-test.ts"); await root.query("BEGIN"); await templateContext(root, x, "sellerorder_owner"); await h.move(root, x.seller, "PO-01", x.batch); const s = await snapshot(root, x); await h.move(root, x.seller, "PO-03", x.batch, { set: { template_snapshot_id: s, frozen_at: await h.now(root) } }); await root.query("COMMIT");
    await run(x, async db => { const at = await h.now(db), ev = id(), k = await insert(db, "delivery_attempts", { seller_id: x.seller, batch_id: x.batch, channel: "portal", provider_app_ref: "합성", provider_event_id: id(), confirmation_kind: "webhook", confirmed_at: at }); await h.move(db, x.seller, "PO-06", x.batch, { at, eventId: ev, set: { delivered_at: at, delivery_evidence_event_id: ev, delivery_attempt_id: k } }); await h.move(db, x.seller, "ORD-08", x.items[0]!.run, { at }); });
    assert.deepEqual(await counts(x), [1, 0, 0]); await run(x, async db => { await h.confirm(db, x, x.items[0]!); await done(db, x); }); }
  { // 전달 뒤 대체 공급처로 넘어가 끝난 줄은 그 이행의 상태를 보지 않는다.
    const x = await make(2, { upto: "전달됨" }), [a, b] = x.items as [h.Item, h.Item]; await run(x, async db => { await h.move(db, x.seller, "ORD-16", a.run); await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [a.line]); await db.query("SELECT so_release_ended_assignment($1,$2)", [x.batch, a.item]); await h.move(db, x.seller, "ORD-18", a.run, { set: { supplier_id: x.secondSupplier } }); });
    await run(x, db => h.move(db, x.seller, "ORD-08", a.run)); assert.deepEqual(await counts(x), [1, 0, 0]); await run(x, async db => { await h.confirm(db, x, b); await done(db, x); }); }
  { // 송장이 확인을 대신한다. 송장 뒤 취소 완료는 송장, 중지함 뒤 취소 완료는 세지 않는다.
    const x = await make(4, { upto: "전달됨" }), [a, b, c, d] = x.items as [h.Item, h.Item, h.Item, h.Item], w = workbench(root, t.app); await w.load();
    const over = async (db: Db, i: h.Item, name: string, claimEnd: string | null, key: string | null) => { const at = await h.now(db); await db.query("UPDATE order_items SET external_observed_at=$2,cancel_confirmed_at=$2 WHERE id=$1", [i.item, at]); if (claimEnd) await h.move(db, x.seller, claimEnd, key!, { at, set: { closed_at: at } }); await h.move(db, x.seller, name, i.run, { at, set: { stopped_at: at }, event: { terminal_time_source: "channel" } }); };
    await run(x, async db => { const k = await cancel(db, x, a); await h.ship(db, x, a); await h.move(db, x.seller, "ORD-15", a.run); await h.move(db, x.seller, "CAN-05", k); await over(db, a, "ORD-31", null, null); }); assert.deepEqual(await counts(x), [3, 1, 0], "송장 뒤 취소 완료");
    await run(x, async db => { const k = await cancel(db, x, b); await h.move(db, x.seller, "ORD-14", b.run); await over(db, b, "ORD-28", "CAN-21", k); }); assert.deepEqual(await counts(x), [2, 1, 0], "중지함 뒤 취소 완료");
    await run(x, async db => { await h.ship(db, x, c); await h.move(db, x.seller, "ORD-10", c.run); await h.move(db, x.seller, "ORD-22", c.run); await h.move(db, x.seller, "ORD-16", d.run); }); assert.deepEqual(await counts(x), [0, 2, 0]); await run(x, db => done(db, x)); }
  { // 철회로 되살아난 줄은 다시 답을 기다린다.
    const x = await make(2, { upto: "전달됨" }), [a, b] = x.items as [h.Item, h.Item]; const c = await run(x, async db => { await h.confirm(db, x, a); return cancel(db, x, b); }); assert.deepEqual(await counts(x), [0, 1, 0]); await run(x, db => revert(db, x, b, c)); assert.deepEqual(await counts(x), [1, 1, 0]); await deny("되살아난 줄이 답을 기다림", x, facts, db => done(db, x)); }
  assert.equal((await t.mutant(await make(1, { upto: "전달됨" }), "so_batch_facts", "n.waiting>0 OR n.answered=0 OR n.unproven>0", "false", async db => { const x = await h.one(db, "SELECT id FROM purchase_orders WHERE state='전달됨' AND seller_id=so_seller_id()"); const at = await h.now(db); await h.move(db, (await h.one(db, "SELECT so_seller_id() s")).s, "PO-11", x.id, { at, set: { confirmed_at: at } }); }))?.message, undefined, "셈을 뺀 변이는 통과해야 함");
  ok("HC01 확인완료는 기다리는 줄 0건과 확인·송장 1건 이상. 제외·취소·품절·출고 중지·대체 공급처의 줄에는 회신을 요구하지 않고, 시스템도 끝낼 수 있음");

  // HC02 되돌아온 전달(PO-37·40)과 두 번째 확인완료
  for (const [end, late] of [["PO-11", false], ["PO-13", true]] as const) {
    const x = await make(2, { upto: "전달됨" }), [a, b] = x.items as [h.Item, h.Item], c = await run(x, async db => { await h.confirm(db, x, a); const k = await cancel(db, x, b); await done(db, x); return k; }), first = await times(x);
    await deny("기다리는 줄이 없는 PO-40", x, { by: reads, message: "조건 위반" }, db => h.move(db, x.seller, "PO-40", x.batch));
    await deny("PO-40에 처음 전달 시각", x, { by: reads, message: "실제 시각 필요" }, async db => { await revert(db, x, b, c); await h.move(db, x.seller, "PO-40", x.batch, { at: first.d }); });
    await deny("PO-40에 처음 전달 시각과 새 근거 사건", x, { by: reads, message: "실제 시각 필요" }, async db => { await revert(db, x, b, c); const ev = id(); await h.move(db, x.seller, "PO-40", x.batch, { at: first.d, eventId: ev, set: { delivery_evidence_event_id: ev } }); });
    await deny("PO-40을 대표가", x, { by: reads }, async db => { await revert(db, x, b, c); await h.move(db, x.seller, "PO-40", x.batch, { owner: x.user }); });
    await run(x, async db => { await revert(db, x, b, c); await h.move(db, x.seller, "PO-40", x.batch); }); assert.equal(await state(x), "전달됨"); assert.deepEqual(await times(x), first); if (late) await go(x, ["PO-12", x.batch]);
    await deny("두 번째 확인에 처음 확인 시각", x, { by: reads, message: "다시 확인한 사건" }, async db => { await h.confirm(db, x, b); await done(db, x, end, { at: first.c }); });
    await deny("두 번째 확인이 confirmed_at을 바꿈", x, { by: "so_batch_facts", message: "최초 전체 확인 시각 불변" }, async db => { await h.confirm(db, x, b); const at = await h.now(db); await done(db, x, end, { at, set: { confirmed_at: at } }); });
    await run(x, async db => { await h.confirm(db, x, b); await done(db, x, end); }); assert.equal(await state(x), "확인완료"); assert.deepEqual(await times(x), first, "처음 전달과 처음 확인의 시각은 그대로"); }
  { const x = await make(1, { upto: "전달됨" }); await deny("처음 확인의 시각이 다름", x, { by: "so_batch_facts", message: "확인 근거 누락" }, async db => { await h.confirm(db, x, x.items[0]!); await h.move(db, x.seller, "PO-11", x.batch, { set: { confirmed_at: await h.now(db) } }); }); }
  { const x = await make(2, { upto: "전달됨" }), [a, b] = x.items as [h.Item, h.Item], first = await times(x); await go(x, ["PO-12", x.batch]); await deny("기다리는 줄이 있는 PO-37", x, { by: reads, message: "조건 위반" }, async db => { await h.move(db, x.seller, "ORD-16", a.run); await h.move(db, x.seller, "PO-37", x.batch); });
    await deny("확인이 있는 PO-37", x, { by: reads, message: "조건 위반" }, async db => { await h.move(db, x.seller, "ORD-16", a.run); await h.confirm(db, x, b); await h.move(db, x.seller, "PO-37", x.batch); });
    const out = async (db: Db) => { for (const i of [a, b]) await h.move(db, x.seller, "ORD-16", i.run); };
    await deny("PO-37에 처음 전달 시각", x, { by: reads, message: "실제 시각 필요" }, async db => { await out(db); await h.move(db, x.seller, "PO-37", x.batch, { at: first.d }); });
    await deny("PO-37이 delivered_at을 바꿈", x, { code: "23514" }, async db => { await out(db); const at = await h.now(db); await h.move(db, x.seller, "PO-37", x.batch, { at, set: { delivered_at: at } }); });
    await run(x, async db => { await out(db); await h.move(db, x.seller, "PO-37", x.batch); }); assert.equal(await state(x), "전달됨"); assert.deepEqual(await times(x), first); }
  ok("HC02 PO-37·40과 두 번째 PO-11·13은 실제 시각으로 저장되고 처음 시각과 근거 사건은 그대로. 처음 시각을 거짓으로 넣으면 거부");

  // HC03 확인 기한(§27.7). 일요일은 쉬는 날이고 월요일 00:30에 발주한다
  const sunday = "2025-06-01T14:30:00Z", monday = "2025-06-01T15:30:00Z", kst = async (key: string) => (await h.one(root, "SELECT to_char(so_confirmation_due_at($1) AT TIME ZONE 'Asia/Seoul','MM-DD HH24:MI') t", [key])).t as string | null;
  const minutes = (x: h.Batch, n: number | null) => run(x, db => db.query("UPDATE suppliers SET confirmation_due_minutes=$2 WHERE id=$1", [x.supplier, n]));
  const at = async (count: number, wait: string | null, when = sunday) => { const x = await make(count, { upto: "전송중" }); await run(x, db => h.delivered(db, x, wait, when)); return x; };
  { const x = await at(1, monday), i = x.items[0]!; assert.equal(await kst(i.run), "06-02 01:30", "분이 없으면 120분"); for (const [n, want] of [[120, "06-02 01:30"], [30, "06-02 00:30"], [60, "06-02 00:30"], [61, "06-02 00:31"], [1440, "06-02 23:30"], [120, "06-02 01:30"]] as const) { await minutes(x, n); assert.equal(await kst(i.run), want, `${n}분`); assert.equal((await h.one(root, "SELECT confirmation_wait_until=$2 same FROM fulfillment_runs WHERE id=$1", [i.run, monday])).same, true); } }
  { const x = await at(1, null); await minutes(x, 30); assert.equal(await kst(x.items[0]!.run), "06-02 00:00", "값이 없으면 분만"); }
  { // 이미 무응답이면 분을 늘려도 지난 기한이 미래로 가지 않는다(§12.3). 그 뒤 다시 기다린 줄에는 새 분이 적용된다.
    const x = await at(2, null), [a, b] = x.items as [h.Item, h.Item]; await minutes(x, 30); assert.equal(await kst(a.run), "06-02 00:00"); await run(x, db => h.move(db, x.seller, "PO-12", x.batch, { at: "2025-06-01T15:01:00Z" }));
    await minutes(x, 1440); assert.equal(await kst(a.run), "06-02 00:01", "무응답이 된 때보다 늦지 않음"); assert.equal((await h.one(root, "SELECT so_confirmation_due_at($1)<clock_timestamp() past", [a.run])).past, true);
    const c = await run(x, db => cancel(db, x, b)), again = await run(x, db => revert(db, x, b, c)); assert.equal((await h.one(root, "SELECT so_confirmation_due_at($1)=$2::timestamptz+interval '1440 minutes' same", [b.run, again])).same, true, "다시 기다린 줄은 새 분"); assert.equal(await kst(a.run), "06-02 00:01"); }
  { // 경계. 무응답이 기한과 정확히 같은 시각이면 그 기한 그대로이고, 다시 기다리기 시작한 때와 같은 시각이면 그 무응답까지가 기한이다.
    const x = await at(2, null), [a, b] = x.items as [h.Item, h.Item], same = async (i: h.Item, value: string) => (await h.one(root, "SELECT so_confirmation_due_at($1)=$2::timestamptz same", [i.run, value])).same as boolean; await minutes(x, 30);
    const c = await run(x, db => cancel(db, x, b)), again = "2025-06-01T15:00:00Z"; await run(x, async db => { const end = await h.now(db); await h.move(db, x.seller, "CAN-19", c, { at: end, set: { closed_at: end } }); await h.move(db, x.seller, "ORD-30", b.run, { at: again }); }); assert(await same(a, again) && await same(b, "2025-06-01T15:30:00Z"));
    await run(x, db => h.move(db, x.seller, "PO-12", x.batch, { at: again })); assert(await same(a, again), "기한과 같은 시각의 무응답"); await minutes(x, 1440); assert(await same(a, again) && await same(b, again), "분을 늘려도 무응답이 된 때까지"); }
  { // 무응답 1마이크로초 뒤에 다시 기다리기 시작한 줄은 그 무응답에 묶이지 않는다.
    const x = await at(2, null), b = x.items[1]!; await minutes(x, 30); const c = await run(x, db => cancel(db, x, b)); await run(x, db => h.move(db, x.seller, "PO-12", x.batch, { at: "2025-06-01T15:00:00Z" })); await run(x, async db => { const end = await h.now(db); await h.move(db, x.seller, "CAN-19", c, { at: end, set: { closed_at: end } }); await h.move(db, x.seller, "ORD-30", b.run, { at: "2025-06-01T15:00:00.000001Z" }); });
    assert.equal((await h.one(root, "SELECT so_confirmation_due_at($1)='2025-06-01T15:30:00.000001Z'::timestamptz same", [b.run])).same, true); }
  { // 되돌아온 전달은 처음 전달보다 1마이크로초라도 뒤여야 한다. 같은 시각의 거부는 HC02에 있다.
    const x = await at(1, null), step = (time: string) => async (db: Db) => { await h.move(db, x.seller, "ORD-16", x.items[0]!.run); await h.move(db, x.seller, "PO-37", x.batch, { at: time }); }; await go(x, ["PO-12", x.batch]);
    await deny("처음 전달과 같은 시각의 PO-37", x, { by: reads, message: "실제 시각 필요" }, step(sunday)); await run(x, step("2025-06-01T14:30:00.000001Z")); assert.equal(await state(x), "전달됨"); }
  { // 다음 발주 시각은 기다리기 시작한 때의 1마이크로초 뒤부터 된다.
    const x = await at(1, "2025-06-01T14:30:00.000001Z"); assert.equal(await kst(x.items[0]!.run), "06-02 01:30"); }
  { // 줄마다 다시 기다리기 시작한 때부터 센다. 쉬는 날에 넣은 옛 값은 남지 않는다.
    const x = await at(2, monday), [a, b] = x.items as [h.Item, h.Item], c = await run(x, db => cancel(db, x, b)); assert.equal((await h.one(root, "SELECT confirmation_wait_until w FROM fulfillment_runs WHERE id=$1", [b.run])).w, null, "기다림이 끝나면 비움"); assert.equal(await kst(b.run), null, "기다리지 않는 줄에는 기한이 없음");
    const again = await run(x, db => revert(db, x, b, c)); assert.equal((await h.one(root, "SELECT so_confirmation_due_at($1)=$2::timestamptz+interval '120 minutes' same", [b.run, again])).same, true); assert.equal(await kst(a.run), "06-02 01:30");
    const c2 = await run(x, async db => { const k = await cancel(db, x, b); await h.move(db, x.seller, "ORD-14", b.run); await h.move(db, x.seller, "CAN-04", k); return k; }); const at29 = await run(x, db => revert(db, x, b, c2, "CAN-18", "ORD-29")); assert.equal((await h.one(root, "SELECT so_confirmation_started_at($1)=$2::timestamptz same", [b.run, at29])).same, true);
    // 확인완료에서 되돌아온 전달(PO-40)은 새 전달이 아니다.
    const c3 = await run(x, async db => { await h.confirm(db, x, a); const k = await cancel(db, x, b); await done(db, x); return k; }), back = await run(x, async db => { const w = await revert(db, x, b, c3); await h.move(db, x.seller, "PO-40", x.batch); return w; }); assert.equal((await h.one(root, "SELECT so_confirmation_started_at($1)=$2::timestamptz same", [b.run, back])).same, true); }
  const set = (x: h.Batch, value: string | null) => (db: Db) => db.query("UPDATE fulfillment_runs SET confirmation_wait_until=$2 WHERE id=$1", [x.items[0]!.run, value]);
  { const x = await at(1, monday), wait = { by: "so_confirmation_wait_guard" }; await deny("근거 사건 없이 바꿈", x, { ...wait, message: "기다리기 시작할 때만" }, set(x, "2025-06-03T00:00:00Z")); await deny("근거 사건 없이 비움", x, { ...wait, message: "기다리기 시작할 때만" }, set(x, null));
    for (const [name, value] of [["앞섬", "2025-06-01T14:29:00Z"], ["같음", sunday]] as const) { const y = await make(1, { upto: "전송중" }); await deny(`기다리기 시작한 때와 ${name}`, y, { ...wait, message: "뒤여야 함" }, db => h.delivered(db, y, value, sunday)); }
    { const y = await make(1, { upto: "전송중" }); await deny("KST로 1년 다음 날 00:00", y, { ...wait, message: "1년 안" }, db => h.delivered(db, y, "2026-06-01T15:00:00Z", sunday)); await deny("무한대", y, { constraint: "fulfillment_runs_wait_until" }, db => h.delivered(db, y, "infinity", sunday)); await run(y, db => h.delivered(db, y, "2026-06-01T14:59:59Z", sunday)); }
    { const y = await make(1); await deny("발주대기인 줄의 값", y, { constraint: "fulfillment_runs_wait_until" }, set(y, monday)); }
    // 다시 보내 전달되면 아직 기다리는 줄에 새 값을 쓴다. PO-37·40은 근거가 아니다.
    await go(x, ["PO-12", x.batch], ["PO-14", x.batch]); const second = "2025-06-08T14:30:00Z"; await run(x, async db => { await h.delivered(db, x, null, second); await set(x, "2025-06-08T15:30:00Z")(db); }); assert.equal(await kst(x.items[0]!.run), "06-09 01:30");
    await go(x, ["PO-12", x.batch], ["PO-14", x.batch]); await run(x, async db => { await h.delivered(db, x, null, "2025-06-10T01:00:00Z"); await set(x, null)(db); }); assert.equal(await kst(x.items[0]!.run), "06-10 12:00", "발주하는 날에 다시 보내면 옛 값을 비움"); }
  { const x = await make(2, { upto: "전달됨" }), [a, b] = x.items as [h.Item, h.Item], c = await run(x, async db => { await h.confirm(db, x, a); const k = await cancel(db, x, b); await done(db, x); return k; }); await run(x, db => revert(db, x, b, c)); await deny("PO-40만 있고 줄이 새로 기다리지 않음", x, { by: "so_confirmation_wait_guard", message: "기다리기 시작할 때만" }, async db => { await h.move(db, x.seller, "PO-40", x.batch); await db.query("UPDATE fulfillment_runs SET confirmation_wait_until=clock_timestamp()+interval '1 day' WHERE id=$1", [b.run]); }); }
  ok("HC03 확인 기한은 저장한 다음 발주 시각과 시작 시각+지금의 분 가운데 늦은 쪽. 줄마다 세고, 무응답 뒤 분을 늘려도 미래로 가지 않으며, 값은 기다리기 시작할 때만 바뀜");

  // HC04 자동 발주 평가(T277-115)가 쓸 조건: 다시 기다린 줄 때문에만 생긴 무응답과 두 번째 확인완료를 사건만으로 가른다
  const contract = (await import("node:fs")).readFileSync(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"), documented = (label: string) => { const part = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(part.length, 2, label); return part[1]!.split("\n```")[0]!; };
  const late = async (x: h.Batch) => (await root.query(documented("handoff-late-answer"), [x.batch])).rows.map(r => r.error as boolean), repeated = async (x: h.Batch) => (await root.query(documented("handoff-repeated-confirmation"), [x.batch])).rows.map(r => r.repeated as boolean);
  { const x = await make(2, { upto: "전달됨" }), [a, b] = x.items as [h.Item, h.Item], c = await run(x, async db => { await h.confirm(db, x, a); return cancel(db, x, b); }); await run(x, db => revert(db, x, b, c)); await go(x, ["PO-12", x.batch]); assert.deepEqual(await late(x), [false], "다시 기다린 줄만 늦음"); await run(x, async db => { await h.confirm(db, x, b); await done(db, x, "PO-13"); }); assert.deepEqual(await repeated(x), [false]);
    const c2 = await run(x, db => cancel(db, x, b, "ORD-13")); await run(x, async db => { await revert(db, x, b, c2); await h.move(db, x.seller, "PO-40", x.batch); }); await go(x, ["PO-12", x.batch]); assert.deepEqual(await late(x), [false, false]); }
  { const x = await make(2, { upto: "전달됨" }), b = x.items[1]!, c = await run(x, db => cancel(db, x, b)); await run(x, db => revert(db, x, b, c)); await go(x, ["PO-12", x.batch]); assert.deepEqual(await late(x), [true], "처음부터 기다린 줄도 늦음"); }
  { const x = await make(2, { upto: "전달됨" }), [a, b] = x.items as [h.Item, h.Item], c = await run(x, async db => { await h.confirm(db, x, a); const k = await cancel(db, x, b); await done(db, x); return k; }); await run(x, async db => { await revert(db, x, b, c); await h.move(db, x.seller, "PO-40", x.batch); }); await run(x, async db => { await h.confirm(db, x, b); await done(db, x); }); assert.deepEqual(await repeated(x), [false, true], "두 번째 확인완료"); }
  ok("HC04 다시 기다린 줄 때문에만 생긴 무응답과 두 번째 확인완료를 DB.md의 조회로 가름");
  void flush; process.stdout.write(`통과 확인완료와 확인 기한 ${t.total()}건\n`);
} finally { await t.e.close(); }
