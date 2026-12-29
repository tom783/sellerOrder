import assert from "node:assert/strict";
import type pg from "pg";
import { workbench } from "./cancel-stop-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";
import { relink, unlinkedOut } from "./order-link-fixture.ts";

// T277-157 묻는 중, 다시 보내기, 보내는 중의 취소, 취소로 끝나는 차수, 취소 거부 확정(DB.md §23.3·§23.5). 격리 PG17 전용.
const t = await h.bench("handoffcancel"), { root, app, make, run, deny, state, count, ok } = t;
// 글은 같고 거부하는 함수가 셋이다. 아직 보내지 않은 주문의 묻기는 so_cancel_fulfillment_guard가, 다시 보내는 중의 저장은 so_send_result_guard가 쓰는 순간에 먼저 거부한다(DB.md §31).
const by = "so_handoff_event_guard", unanswered = { by, message: "답하기 전에는 취소를 진행할 수 없음" }, unasked = { ...unanswered, by: "so_cancel_fulfillment_guard" }, waiting = { ...unanswered, by: "so_send_result_guard" }, resend = { by, message: "답하기 전에는 다시 보낼 수 없음" };
const go = (x: h.Batch, ...names: [string, string, Parameters<typeof h.move>[4]?][]) => run(x, async db => { for (const [name, key, more] of names) await h.move(db, x.seller, name, key, more); });
const asked = async (n = 2, o?: Parameters<typeof make>[1]) => { const x = await make(n, o); await run(x, db => h.download(db, x)); const c = await run(x, db => h.detect(db, x, x.items[0]!.item)); return { x, c, run0: x.items[0]!.run, item: x.items[0]!.item }; };
const closed = async (db: pg.Client, x: h.Batch, name: string, key: string, event: h.Row = {}) => { const at = await h.now(db); await h.move(db, x.seller, name, key, { at, set: { closed_at: at }, event }); };
const cancelState = async (key: string) => (await h.one(root, "SELECT cancel_state s FROM claims WHERE id=$1", [key])).s, runState = async (key: string) => (await h.one(root, "SELECT state s FROM fulfillment_runs WHERE id=$1", [key])).s;
try {
  // MC01 묻는 중에는 취소도 다시 보내기도 막힌다
  { const { x, c, run0 } = await asked(); assert.equal(await h.asking(root, x), 1); assert.equal(await cancelState(c), "감지됨");
    for (const name of ["CAN-02", "CAN-03", "CAN-20", "CAN-23"]) await deny(`답 없이 ${name}`, x, name === "CAN-02" ? unanswered : unasked, db => h.move(db, x.seller, name, c));
    await deny("답 없이 ORD-05·CAN-01·ORD-07", x, unanswered, async db => h.drop(db, x, { ...(await h.waiting(db, x))[0]!, raw: "취소완료" })); await deny("답 없이 ORD-05", x, unanswered, db => h.move(db, x.seller, "ORD-05", run0)); await deny("받은 파일에 든 다른 주문의 ORD-05", x, unanswered, db => h.move(db, x.seller, "ORD-05", x.items[1]!.run));
    await deny("묻는 중 다시 보내기", x, resend, db => h.move(db, x.seller, "PO-08", x.batch));
    await deny("취소를 무시한 전달함", x, { by, message: "출고 중지 요청 필요" }, db => h.mark(db, x, { follow: false }));
    // 한 transaction의 뒤 단계가 조건을 지워도 앞의 상태로 본다.
    await deny("PO-08과 취소 진행을 함께", x, waiting, async db => { await h.move(db, x.seller, "PO-08", x.batch); await h.drop(db, x, (await h.waiting(db, x))[0]!); });
    await deny("PO-08, 보내기 성공, 취소 진행을 함께", x, resend, async db => { const w = (await h.waiting(db, x))[0]!; await h.move(db, x.seller, "PO-08", x.batch); await h.delivered(db, x); await h.move(db, x.seller, "ORD-12", run0); await h.move(db, x.seller, "CAN-03", w.id); });
    await deny("전달함 없이 ORD-08과 CAN-23", x, unanswered, async db => { await h.move(db, x.seller, "ORD-08", run0); await h.move(db, x.seller, "ORD-12", run0); await h.move(db, x.seller, "CAN-23", c); });
    await deny("ORD-05 뒤 이행을 되돌리고 CAN-02", x, unanswered, async db => { await h.move(db, x.seller, "ORD-05", run0); await h.move(db, x.seller, "CAN-02", c); await h.move(db, x.seller, "ORD-06", run0); });
    // ORD-08만 먼저 저장해 두고 나중 transaction에서 취소를 진행하는 두 단계 회피.
    await go(x, ["ORD-08", run0]); await deny("앞 transaction의 ORD-08 뒤 CAN-23", x, unanswered, async db => { await h.move(db, x.seller, "ORD-12", run0); await h.move(db, x.seller, "CAN-23", c); }); await deny("앞 transaction의 ORD-08 뒤 PO-08", x, resend, db => h.move(db, x.seller, "PO-08", x.batch)); }
  { const { x } = await asked(); assert.equal(await run(x, db => h.notYet(db, x)), 1); await go(x, ["PO-08", x.batch]); assert.equal(await state(x), "전송중", "답한 뒤에는 다시 보냄"); }
  { const { x, c } = await asked(); await run(x, db => h.withdraw(db, x, c)); assert.equal(await h.asking(root, x), 0); await go(x, ["PO-08", x.batch]); }
  { const x = await make(2); await run(x, db => h.download(db, x)); await go(x, ["PO-08", x.batch]); assert.equal(await state(x), "전송중", "묻지 않으면 통과"); }
  { const x = await make(2), c = await run(x, db => h.detect(db, x, x.items[0]!.item)); assert.equal(await cancelState(c), "판매처처리가능", "받은 파일이 없으면 묻지 않고 뺌"); await go(x, ["PO-08", x.batch]); }
  { const { x, c, run0 } = await asked(); await run(x, db => h.mark(db, x)); assert.deepEqual([await state(x), await cancelState(c), await runState(run0), await runState(x.items[1]!.run)], ["전달됨", "판매자전달대기", "출고중지요청", "발주전송됨"]); }
  ok("MC01 묻는 중에는 취소 진행·ORD-05·PO-08을 거부. 여러 단계를 한 transaction이나 두 transaction에 나눠 넣어도 같음. 답하거나 철회하거나 받은 파일이 없으면 통과");

  // MC02 전달된 적이 있으면 묻지 않는다
  { const x = await make(2, { channel: "trade_link", upto: "전달됨" }); await go(x, ["PO-12", x.batch], ["PO-14", x.batch]); await run(x, db => h.fail(db, x, "post_failed")); assert.equal(await state(x), "전달실패");
    const c = await run(x, db => h.detect(db, x, x.items[0]!.item)); assert.equal(await cancelState(c), "판매자전달대기"); assert.equal(await h.asking(root, x), 0); await go(x, ["PO-08", x.batch]); }
  { // 파일로 전한 뒤 한 주문이 대체 공급처를 기다리며 발주대기로 돌아간 차수. 예전 판에는 그 주문이 아직 들어 있다.
    const x = await make(2), [i, j] = x.items as [h.Item, h.Item]; await run(x, db => h.download(db, x)); await run(x, db => h.mark(db, x));
    await run(x, async db => { await h.move(db, x.seller, "ORD-16", i.run); await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [i.line]); await db.query("SELECT so_release_ended_assignment($1,$2)", [x.batch, i.item]); await h.move(db, x.seller, "ORD-18", i.run, { set: { supplier_id: x.secondSupplier } }); });
    await go(x, ["PO-12", x.batch], ["PO-14", x.batch]); await run(x, db => h.fail(db, x, "link_inactive"));
    const c = await run(x, db => h.claim(db, x, i.item)); assert.equal((await h.waiting(root, x)).length, 0, "전달된 차수에는 물을 것이 없음");
    await go(x, ["PO-08", x.batch]); await run(x, db => h.fail(db, x, "link_inactive")); await go(x, ["ORD-05", i.run], ["CAN-02", c]); assert.equal(await cancelState(c), "판매처처리가능");
    await run(x, db => h.mark(db, x)); assert.equal(await state(x), "전달됨", "보낸 뒤 대체 공급처로 넘어간 주문은 전달함을 막지 않음"); assert.equal(await runState(j.run), "발주전송됨"); }
  ok("MC02 전달됨 → 무응답 → 다시 보내기 실패 뒤의 취소는 CAN-23, 대체 공급처를 기다리는 주문의 취소는 묻지 않고 PO-08도 막지 않음");

  // MC03 다시 보내는 중에 감지된 취소
  const sending = async (raw = "취소요청") => { const x = await make(3); await run(x, db => h.download(db, x)); await go(x, ["PO-08", x.batch]); const c = await run(x, db => h.detect(db, x, x.items[0]!.item, raw)); assert.equal(await cancelState(c), "감지됨"); return { x, c, run0: x.items[0]!.run }; };
  { const { x, c, run0 } = await sending(); assert.equal(await h.asking(root, x), 0, "전송중에는 물음을 보이지 않음"); assert.equal((await h.waiting(root, x)).length, 1);
    await deny("전송중 ORD-05", x, waiting, db => h.move(db, x.seller, "ORD-05", run0)); await deny("전송중 CAN-02", x, waiting, db => h.move(db, x.seller, "CAN-02", c)); await deny("전송중 ORD-05·CAN-01·ORD-07", x, waiting, async db => h.drop(db, x, { ...(await h.waiting(db, x))[0]!, raw: "취소완료" })); await deny("전송중 ORD-05와 CAN-02", x, waiting, async db => h.drop(db, x, (await h.waiting(db, x))[0]!));
    const other = await run(x, db => h.detect(db, x, x.items[1]!.item)), third = await run(x, db => h.detect(db, x, x.items[2]!.item)); await run(x, db => closed(db, x, "CAN-17", other)); await run(x, db => closed(db, x, "CAN-32", third)); assert.equal(await cancelState(other), "고객철회됨");
    await run(x, async db => { await h.delivered(db, x); await h.move(db, x.seller, "ORD-12", run0); await h.move(db, x.seller, "CAN-03", c); }); assert.equal(await cancelState(c), "출고확인중"); }
  { const { x, c, run0 } = await sending("취소완료"); await run(x, db => h.delivered(db, x)); await run(x, async db => { await h.move(db, x.seller, "ORD-12", run0); await h.move(db, x.seller, "CAN-20", c); }); assert.equal(await cancelState(c), "출고확인중", "성공 뒤 다음 transaction"); }
  { const { x, c, run0 } = await sending(); await run(x, db => h.fail(db, x, "post_failed")); assert.equal(await h.asking(root, x), 1);
    // 확실한 실패여도 받은 파일을 전했는지가 먼저다. 보류와 발주 전 취소는 전부터 있던 검사가, 묻기는 so_cancel_fulfillment_guard가 같은 글로 거부한다.
    await deny("확실한 실패 뒤 ORD-05", x, unanswered, db => h.move(db, x.seller, "ORD-05", run0)); await deny("확실한 실패 뒤 CAN-02", x, unanswered, db => h.move(db, x.seller, "CAN-02", c)); await deny("확실한 실패 뒤 CAN-03", x, unasked, db => h.move(db, x.seller, "CAN-03", c)); await deny("확실한 실패 뒤 ORD-05와 CAN-02", x, unanswered, async db => h.drop(db, x, (await h.waiting(db, x))[0]!));
    await deny("실패 뒤 다시 보내기", x, resend, db => h.move(db, x.seller, "PO-08", x.batch)); assert.equal(await run(x, db => h.notYet(db, x)), 2); }
  ok("MC03 전송중에 감지된 취소는 감지됨에 남고 ORD-05·CAN-01·CAN-02 거부, 철회와 거부 확정은 통과. 성공 뒤 CAN-03·CAN-20, 실패 뒤 묻는 중");

  // MC04 전달함 전에 온 반품·교환은 저장만 한다
  { const x = await make(2); await run(x, db => h.download(db, x)); for (const kind of ["return", "exchange"]) await run(x, db => h.claim(db, x, x.items[0]!.item, "합성", kind)); assert.equal(await h.asking(root, x), 0); assert.equal((await h.open(root, x)).length, 2); await go(x, ["PO-08", x.batch]); await run(x, db => h.fail(db, x)); await run(x, db => h.mark(db, x)); assert.equal(await state(x), "전달됨"); assert.equal(await count("claims WHERE order_item_id=$1 AND return_state='접수감지'", [x.items[0]!.item]), 2); }
  ok("MC04 전달함 전에 온 반품·교환은 저장되고 발주서에서 빠지지 않으며 묻는 중이 아님");

  // MC05 보낼 주문이 하나도 남지 않은 차수(PO-35·36)
  const empty = { by, message: "하나도 없는 차수만 시스템이 취소" }, wait = { by, message: "판매자가 답해야 끝나는 차수" };
  const leave: Record<string, (db: pg.Client, x: h.Batch, i: h.Item) => Promise<unknown>> = {
    "취소": async (db, x, i) => { const key = await h.claim(db, x, i.item); await h.drop(db, x, await h.one(db, "SELECT id,order_item_id item,external_status_raw raw,observed_at::text at FROM claims WHERE id=$1", [key]) as h.Cancel); },
    "상품 연결 해제": async (db, x, i) => { await h.release(db, x, i); await relink(db, [i.item], null); await unlinkedOut(db, [i.run]); await h.move(db, x.seller, "ORD-35", i.run, { owner: x.user, set: { supplier_id: null } }); },
    "품절": async (db, x, i) => { await h.release(db, x, i); },
    "공급처 변경": async (db, x, i) => { await h.release(db, x, i); await h.switched(db, x, i.run, x.secondSupplier); await h.assign(db, x, i, await h.another(db, x, x.secondSupplier, 2 + x.items.indexOf(i)), x.secondSupplier); },
  };
  for (const [name, upto] of [["PO-35", "검토대기"], ["PO-36", "전달실패"]] as const) for (const [why, act] of Object.entries(leave)) {
    const x = await make(2, { upto }); await run(x, db => act(db, x, x.items[0]!)); await deny(`${name} ${why}: 남은 주문이 있음`, x, empty, db => h.move(db, x.seller, name, x.batch));
    await deny(`${name} ${why}: 대표가 누름`, x, empty, async db => { await act(db, x, x.items[1]!); await h.move(db, x.seller, name, x.batch, { owner: x.user }); });
    const alerts = await count("notifications WHERE seller_id=$1", [x.seller]); await run(x, async db => { await act(db, x, x.items[1]!); await h.move(db, x.seller, name, x.batch); }); assert.equal(await state(x), "취소됨"); assert.equal(await count("notifications WHERE seller_id=$1", [x.seller]), alerts); }
  { const { x } = await asked(1); await deny("묻는 중 PO-36", x, empty, db => h.move(db, x.seller, "PO-36", x.batch)); await deny("답 없이 줄만 끝내고 PO-36", x, wait, async db => { await h.release(db, x, x.items[0]!); await h.move(db, x.seller, "PO-36", x.batch); }); await deny("ORD-05와 함께 PO-36", x, { by }, async db => { await h.drop(db, x, (await h.waiting(db, x))[0]!); await h.move(db, x.seller, "PO-36", x.batch); }); }
  { const { x } = await asked(3); await run(x, db => h.notYet(db, x)); await run(x, async db => { await leave["취소"]!(db, x, x.items[1]!); await leave["공급처 변경"]!(db, x, x.items[2]!); await h.move(db, x.seller, "PO-36", x.batch); }); assert.equal(await state(x), "취소됨", "아직 안 전했어요 뒤 새 파일을 받기 전"); }
  { const x = await make(1, { channel: "trade_link", upto: "전달됨" }); await go(x, ["PO-12", x.batch], ["PO-14", x.batch]); await run(x, db => h.fail(db, x, "post_failed")); await run(x, async db => { await h.move(db, x.seller, "ORD-16", x.items[0]!.run); await h.release(db, x, x.items[0]!); await h.move(db, x.seller, "ORD-18", x.items[0]!.run, { set: { supplier_id: x.secondSupplier } }); await h.move(db, x.seller, "PO-36", x.batch); }); assert.equal(await state(x), "취소됨", "전달된 뒤 다시 보내기가 실패하고 모두 빠짐"); }
  ok("MC05 PO-35·36은 취소·연결 해제·품절·공급처 변경으로 남은 줄이 0건일 때만, 시스템만. 묻는 중에는 답이 먼저이고 알림은 없음");

  // MC06 빼기(PO-38·39)
  const pulled = { by, message: "대표가 뺄 수 있음" }, received = { by, message: "발주 파일을 받은 차수는 뺄 수 없음" };
  const pull = (x: h.Batch, name: string, owner: string | undefined = x.user) => (db: pg.Client) => h.move(db, x.seller, name, x.batch, { ...(owner ? { owner } : {}), event: { reason_code: "removed_from_home" } });
  // 빠진 주문은 배정을 풀어 다음 차수에 넣는다. 같은 예정 시각의 차수는 다시 만들지 못한다.
  { const x = await make(2, { upto: "차수열림" }); await deny("PO-38 시스템", x, pulled, pull(x, "PO-38", "")); const next = await run(x, async db => { const n = await h.carry(db, x); await pull(x, "PO-38")(db); return n; }); assert.equal(await state(x), "취소됨"); assert.equal(await count("po_assignments WHERE batch_id=$1", [next]), 2);
    await deny("같은 시각의 차수를 다시 열기", x, { code: "23505" }, db => db.query("INSERT INTO purchase_orders(seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,send_idempotency_key,state) SELECT seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,gen_random_uuid(),'차수열림' FROM purchase_orders WHERE id=$1", [x.batch])); }
  { const x = await make(1, { mode: "automatic", upto: "차수열림" }); await deny("자동 발주의 PO-38", x, pulled, pull(x, "PO-38")); }
  for (const mode of ["manual", "review", "automatic"]) { const x = await make(2, { mode, ...(mode === "automatic" ? { channel: "trade_link", reason: "link_inactive" } : {}) }); await deny(`${mode} PO-39 시스템`, x, pulled, pull(x, "PO-39", "")); await run(x, async db => { await h.carry(db, x); await pull(x, "PO-39")(db); }); assert.equal(await state(x), "취소됨"); }
  { const x = await make(1, { mode: "automatic", channel: "trade_link", reason: "link_inactive" }); await run(x, db => h.download(db, x)); await deny("자동 발주에서 파일을 받은 뒤 PO-39", x, received, pull(x, "PO-39")); }
  { const { x } = await asked(2); await deny("묻는 중 PO-39", x, received, pull(x, "PO-39")); await run(x, db => h.notYet(db, x)); await deny("대체된 판만 받은 차수의 PO-39", x, received, pull(x, "PO-39")); }
  { const x = await make(1, { channel: "trade_link", upto: "전달됨" }); await go(x, ["PO-12", x.batch], ["PO-14", x.batch]); await run(x, db => h.fail(db, x, "link_inactive")); await deny("전달된 적이 있는 차수의 PO-39", x, received, pull(x, "PO-39")); }
  { const x = await make(1); await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE purchase_orders SET channel_snapshot='self' WHERE id=$1", [x.batch]); await root.query("SET LOCAL session_replication_role=origin; ALTER TABLE purchase_orders DISABLE TRIGGER z_self_dispatch"); await templateContext(root, x); await pull(x, "PO-39")(root); const e = await flush(root).then(() => undefined, (error: unknown) => error); await root.query("ROLLBACK"); h.rejected(e, "자체 출고의 PO-39(자체 출고 검사를 끔)", pulled); }
  // 자체 출고 차수에는 새 전이가 하나도 없다. so_self_dispatch_guard의 허용 목록이 먼저 거부한다.
  for (const [name, from] of [["PO-33", "전달실패"], ["PO-34", "전달실패"], ["PO-35", "검토대기"], ["PO-36", "전달실패"], ["PO-37", "무응답"], ["PO-38", "차수열림"], ["PO-39", "전달실패"], ["PO-40", "확인완료"]] as const) { if (name === "PO-33") continue; const x = await make(1, { upto: "차수열림" }); await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE purchase_orders SET channel_snapshot='self',state=$2 WHERE id=$1", [x.batch, from]); await root.query("SET LOCAL session_replication_role=origin"); await templateContext(root, x); const e = await h.move(root, x.seller, name, x.batch).then(() => undefined, (error: unknown) => error); await root.query("ROLLBACK"); h.rejected(e, `자체 출고의 ${name}`, { by: "so_self_dispatch_guard", message: "자체 출고 차수에 없는 전이" }); }
  ok("MC06 빼기: 38은 자동 발주와 자체 출고를, 39는 자체 출고와 받은 기록이 있는 차수를 거부. 빠진 주문은 다음 차수로 가고 같은 시각의 차수는 다시 열리지 않음");

  // MC07 판매처 거부 확정과 철회(CAN-32~37)와 이행의 되돌림
  { const { x, c } = await asked(); await run(x, db => closed(db, x, "CAN-32", c)); assert.equal(await h.asking(root, x), 0); const f = (await h.current(root, x)).id; await run(x, db => h.mark(db, x)); assert.equal(await count("delivery_attempts WHERE handoff_file_id=$1", [f]), 1, "물음이 사라지고 같은 파일로 전달함"); assert.equal(await runState(x.items[0]!.run), "발주전송됨"); }
  { const { x, c, run0 } = await asked(); await run(x, db => h.notYet(db, x)); await run(x, async db => { await closed(db, x, "CAN-33", c); await h.move(db, x.seller, "ORD-06", run0); }); assert.equal(await runState(run0), "발주대기", "발주 전의 거부 확정"); }
  const sent = async (name: string) => { const x = await make(1, { upto: "전달됨" }), i = x.items[0]!, c = await run(x, async db => { const k = await h.claim(db, x, i.item); await h.move(db, x.seller, "ORD-12", i.run); await h.move(db, x.seller, name, k); return k; }); return { x, i, c }; };
  const back = async (x: h.Batch, i: h.Item, c: string, end: string, name: string, to: string) => { await run(x, async db => { await closed(db, x, end, c); await h.move(db, x.seller, name, i.run); }); assert.equal(await runState(i.run), to, `${end} ${name}`); };
  for (const end of ["CAN-34", "CAN-19"]) { const { x, i, c } = await sent("CAN-03"); await back(x, i, c, end, "ORD-30", "발주전송됨"); }
  for (const end of ["CAN-35", "CAN-37"]) { const { x, i, c } = await sent("CAN-23"); await back(x, i, c, end, "ORD-30", "발주전송됨"); }
  for (const end of ["CAN-36", "CAN-30"]) { const { x, i, c } = await sent("CAN-03"); await go(x, ["CAN-06", c]); await back(x, i, c, end, "ORD-30", "발주전송됨"); }
  for (const end of ["CAN-33", "CAN-18"]) { const { x, i, c } = await sent("CAN-03"); await go(x, ["ORD-14", i.run], ["CAN-04", c]); await back(x, i, c, end, "ORD-29", "발주전송됨"); }
  { const w = workbench(root, app); await w.load(); const who = await make(1); for (const [end, late, name] of [["CAN-36", false, "ORD-38"], ["CAN-30", false, "ORD-38"], ["CAN-33", true, "ORD-39"], ["CAN-18", true, "ORD-39"]] as const) { const o = await run(who, db => w.order(db, who, ["TRN-ORD-01", "TRN-ORD-37"], true)), c = await run(who, async db => { const k = await h.claim(db, who, o.item); await h.move(db, who.seller, "ORD-13", o.run); await h.move(db, who.seller, "CAN-28", k); return k; }); if (late) await go(who, ["ORD-14", o.run], ["CAN-07", c]); await back(who, { item: o.item, run: o.run, line: "" }, c, end, name, "공급사확인"); } }
  { const { x, c } = await sent("CAN-23"); await deny("closed_at 없는 거부 확정", x, { by: "so_retention_source_evidence" }, db => h.move(db, x.seller, "CAN-35", c)); }
  ok("MC07 CAN-32는 물음을 없애고 같은 파일로 전달함, CAN-33~37과 ORD-06·29·30·38·39가 고객 철회와 판매처 거부 확정을 모두 받음");
  // MC08 새 전이 열넷은 그 일을 시작한 쪽만 적는다(§23.2의 표). 다른 행위자는 같은 자료에서 거부되고, 맞는 행위자는 통과한다
  { type Act = (db: pg.Client, event: h.Row) => Promise<unknown>; const kinds = ["system", "owner", "portal_grant", "runner_device", "public_form"] as const, reads = "so_read_deadline_event";
    const only = async (name: string, right: "system" | "owner", x: h.Batch, rule: h.Rule, act: Act, end: () => Promise<unknown>, want: string) => {
      const who = (kind: string) => ({ actor_type: kind, actor_id: kind === "system" ? null : kind === "owner" ? x.user : id() });
      for (const kind of kinds) if (kind !== right) await deny(`${name}을 ${kind}이 적음`, x, rule, db => act(db, who(kind)));
      await run(x, db => act(db, who(right))); assert.equal(await end(), want, name); names.push(name); };
    const names: string[] = [], answer = { by, message: "대표가 받은 파일 하나에만" }, market = { by, message: "조회한 시스템만 기록" }, returned = { by: reads, message: "system/실제 시각 필요" };
    for (const [name, n, want] of [["PO-33", 2, "전달실패"], ["PO-34", 1, "취소됨"]] as const) { const { x } = await asked(n); await only(name, "owner", x, answer, (db, event) => h.notYet(db, x, { event }), () => state(x), want); }
    for (const [name, upto] of [["PO-35", "검토대기"], ["PO-36", "전달실패"]] as const) { const x = await make(1, { upto }); await only(name, "system", x, empty, async (db, event) => { await leave["취소"]!(db, x, x.items[0]!); await h.move(db, x.seller, name, x.batch, { event }); }, () => state(x), "취소됨"); }
    for (const [name, upto] of [["PO-38", "차수열림"], ["PO-39", "전달실패"]] as const) { const x = await make(1, { upto }); await only(name, "owner", x, pulled, async (db, event) => { await h.carry(db, x); await h.move(db, x.seller, name, x.batch, { event }); }, () => state(x), "취소됨"); }
    { const x = await make(1, { upto: "전달됨" }); await go(x, ["PO-12", x.batch]); await only("PO-37", "system", x, returned, async (db, event) => { await h.move(db, x.seller, "ORD-16", x.items[0]!.run); await h.move(db, x.seller, "PO-37", x.batch, { event }); }, () => state(x), "전달됨"); }
    { const x = await make(2, { upto: "전달됨" }), [a, b] = x.items as [h.Item, h.Item]; const c = await run(x, async db => { await h.confirm(db, x, a); const k = await h.claim(db, x, b.item), at = await h.now(db); await h.move(db, x.seller, "ORD-12", b.run); await h.move(db, x.seller, "CAN-03", k); await h.move(db, x.seller, "PO-11", x.batch, { at, set: { confirmed_at: at } }); return k; });
      await only("PO-40", "system", x, returned, async (db, event) => { await closed(db, x, "CAN-19", c); await h.move(db, x.seller, "ORD-30", b.run); await h.move(db, x.seller, "PO-40", x.batch, { event }); }, () => state(x), "전달됨"); }
    { const { x, c } = await asked(); await only("CAN-32", "system", x, market, (db, event) => closed(db, x, "CAN-32", c, event), () => cancelState(c), "취소거부됨"); }
    { const x = await make(2), c = await run(x, db => h.detect(db, x, x.items[0]!.item)); await only("CAN-33", "system", x, market, async (db, event) => { await closed(db, x, "CAN-33", c, event); await h.move(db, x.seller, "ORD-06", x.items[0]!.run); }, () => cancelState(c), "취소거부됨"); }
    for (const [name, from, want] of [["CAN-34", "CAN-03", "취소거부됨"], ["CAN-35", "CAN-23", "취소거부됨"], ["CAN-36", "CAN-03", "취소거부됨"], ["CAN-37", "CAN-23", "고객철회됨"]] as const) { const { x, i, c } = await sent(from); if (name === "CAN-36") await go(x, ["CAN-06", c]); await only(name, "system", x, market, async (db, event) => { await closed(db, x, name, c, event); await h.move(db, x.seller, "ORD-30", i.run); }, () => cancelState(c), want); }
    assert.equal(names.length, 14); assert.equal((await root.query("SELECT 1 FROM so_transition_rules() WHERE transition_id=ANY($1)", [names.map(n => `TRN-${n}`)])).rowCount, 14); }
  ok("MC08 새 전이 열넷은 대표(PO-33·34·38·39)나 시스템(나머지 열)만 적음. 나머지 네 행위자는 모두 거부");

  const answerOne = { by, message: "대표가 받은 파일 하나에만" };
  // MC09 상태가 그대로인 전이(PO-33). 판만 오르고 사건이 남으므로 판이 어긋나면 막혀야 한다
  { const { x } = await asked(4), row = () => h.one(root, "SELECT state,version::int v FROM purchase_orders WHERE id=$1", [x.batch]), before = await row();
    await deny("판을 올리지 않은 PO-33", x, { code: "23505", constraint: "state_event_version_once" }, db => h.notYet(db, x, { event: { aggregate_version: before.v } }));
    await deny("아직 오지 않은 판의 PO-33", x, { by: "so_state_event_required" }, db => h.notYet(db, x, { event: { aggregate_version: before.v + 2 } }));
    await deny("상태 이름이 다른 PO-33", x, { by: "so_state_event_required" }, db => h.notYet(db, x, { event: { to_state: "취소됨" } }));
    await deny("사건 없이 판만 올림", x, { by: "so_state_event_required" }, db => db.query("UPDATE purchase_orders SET version=version+1 WHERE id=$1", [x.batch]));
    await deny("파일을 대체하지 않은 PO-33", x, answerOne, db => h.move(db, x.seller, "PO-33", x.batch, { owner: x.user }));
    await run(x, db => h.notYet(db, x)); assert.deepEqual(await row(), { state: "전달실패", v: before.v + 1 }); await deny("이미 답한 파일에 다시 PO-33", x, { by: "so_handoff_file_write" }, async db => { const ev = id(); await db.query("UPDATE batch_handoff_files SET superseded_event_id=$2 WHERE batch_id=$1", [x.batch, ev]); await h.move(db, x.seller, "PO-33", x.batch, { owner: x.user, eventId: ev }); });
    await run(x, db => h.download(db, x)); await run(x, db => h.detect(db, x, x.items[1]!.item)); await run(x, db => h.notYet(db, x)); assert.deepEqual(await row(), { state: "전달실패", v: before.v + 2 }, "새 파일마다 한 번씩"); assert.equal(await count("state_events WHERE batch_id=$1 AND transition_id='TRN-PO-33'", [x.batch]), 2); }
  ok("MC09 PO-33은 상태가 같아도 판이 1 오르고, 판이 어긋나거나 대체한 파일이 없거나 같은 파일에 두 번 적으면 거부");
  void insert; process.stdout.write(`통과 묻는 중과 취소 ${t.total()}건\n`);
} finally { await t.e.close(); }
