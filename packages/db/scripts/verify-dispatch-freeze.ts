import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type pg from "pg";
import { preflight } from "./dispatch-freeze-preflight.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { additionalLine, templateContext } from "./supplier-template-test.ts";

// T277-176 발송 확정 없는 전송중, 확정한 차수의 줄 옮기기, 취소된 차수에 남는 주문의 거부(DB.md §23.7·§24.4)와 다시 보내기의 업무 키(§6.7). 격리 PG17 전용.
const t = await h.bench("dispatchfreeze"), { root, make, run, state, count, deny, ok } = t;
type Act = (db: pg.Client) => Promise<unknown>;
const list = "so_self_list_guard", assigned = "so_self_assignment_guard", closed = "so_closed_batch_guard", sending = { constraint: "purchase_orders_sending_frozen" };
const movedOut = { by: list, message: "전송 확정 차수의 발주 줄을 다른 차수로 옮길 수 없음" }, lineIn = { by: list, message: "취소된 차수에 발주 줄을 넣을 수 없음" }, assignIn = { by: assigned, message: "취소된 차수에 배정을 넣을 수 없음" };
const linesLeft = { by: closed, message: "남은 발주 줄이 있는 차수는 취소할 수 없음" }, assignLeft = { by: closed, message: "배정이 남은 차수는 취소할 수 없음" }, stateFirst = { by: closed, message: "차수를 닫은 사건은 취소됨으로 바꾼 뒤에 기록" }, frozenList = { by: "so_freeze_guard", message: "전송 확정 차수의 포함 목록 수정 금지" };
const act = (x: h.Batch, name: string, more: Parameters<typeof h.move>[4] = {}) => (db: pg.Client) => h.move(db, x.seller, name, x.batch, more);
const fresh = async (db: pg.Client) => ({ frozen_at: await h.now(db) }), owner = (x: h.Batch) => ({ owner: x.user, event: { reason_code: "removed_from_home" } });
/** 규칙이 없던 때에 저장된 상태를 심는다. */
const plant = async (x: h.Batch, sql: string) => { await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query(`UPDATE purchase_orders SET ${sql} WHERE id=$1`, [x.batch]); await root.query("COMMIT"); };
const moveLine = (db: pg.Client, line: string, target: string) => db.query("UPDATE po_lines SET batch_id=$2 WHERE id=$1", [line, target]);
const newLine = (db: pg.Client, x: h.Batch, i: h.Item, target: string) => insert(db, "po_lines", { seller_id: x.seller, batch_id: target, fulfillment_id: i.run, order_item_id: i.item, product_snapshot: "상품", option_snapshot: "옵션", sku_snapshot: [], quantity: 1, supplier_id: x.supplier });
const newAssignment = (db: pg.Client, x: h.Batch, i: h.Item, target: string, line: string) => insert(db, "po_assignments", { seller_id: x.seller, order_item_id: i.item, fulfillment_id: i.run, batch_id: target, line_id: line });
const moveAssignment = (db: pg.Client, i: h.Item, target: string, line: string) => db.query("UPDATE po_assignments SET batch_id=$2,line_id=$3 WHERE order_item_id=$1", [i.item, target, line]);
const exclude = (db: pg.Client, x: h.Batch, i: h.Item) => insert(db, "po_exclusions", { seller_id: x.seller, batch_id: x.batch, order_item_id: i.item, reason: "클레임 보류", checked_at: new Date() });
const left = async (x: h.Batch) => ({ lines: (await h.one(root, "SELECT cardinality(so_handoff_open_items($1,$2)) n", [x.seller, x.batch])).n as number, assigned: await count("po_assignments WHERE batch_id=$1", [x.batch]) });
/** 닫기 검사를 당겨 놓고 사건, between, 상태의 차례로 쓴다. */
const eventFirst = (x: h.Batch, name: string, between: Act) => async (db: pg.Client) => {
  await db.query("SET CONSTRAINTS handoff_left_empty IMMEDIATE"); const b = await h.one(db, "SELECT state,(version+1)::text v FROM purchase_orders WHERE id=$1", [x.batch]), by = name === "PO-05" ? { actor_type: "system" } : { actor_type: "owner", actor_id: x.user };
  await insert(db, "state_events", { seller_id: x.seller, domain: "batch", batch_id: x.batch, transition_id: `TRN-${name}`, from_state: b.state, to_state: "취소됨", ...by, occurred_at: await h.now(db), policy_revision: "T277-176", correlation_id: id(), aggregate_version: b.v });
  await between(db); await db.query("UPDATE purchase_orders SET state='취소됨',version=version+1 WHERE id=$1", [x.batch]);
};
/** 비운 차수에 주문을 되돌려 놓는다. 확정한 차수에는 줄을 새로 넣지도 되살리지도 못하므로(T277-194) 끝난 줄을 가리키는 배정만 되돌린다. */
const refill = (x: h.Batch, name: string, i: h.Item): Act => async db => { const line = name === "PO-39" ? i.line : await newLine(db, x, i, x.batch); await newAssignment(db, x, i, x.batch, line); };
/** 자체 출고 차수를 확인완료까지 민다. */
const self = async (n: number) => { const x = await make(n, { channel: "self", upto: "차수열림" }); await run(x, async db => { await act(x, "PO-01")(db); await act(x, "PO-30", { set: await fresh(db) })(db); }); return x; };
/** 차수를 한 전이로 닫는다. 남은 주문은 먼저 다음 차수로 넘긴다. 1·2번째 주문은 넘기고 줄만 남는다. */
async function closedBy(name: string) {
  const early = name === "PO-38" ? "차수열림" : ["PO-05", "PO-15", "PO-35"].includes(name) ? "검토대기" : "전달실패";
  const x = await make(2, { upto: name === "PO-15" ? "차수열림" : early, bare: true }); let next = "";
  if (name === "PO-15") await run(x, act(x, "PO-01"));
  if (name === "PO-34") { await run(x, db => h.download(db, x)); for (const i of x.items) await run(x, db => h.detect(db, x, i.item)); await run(x, db => h.notYet(db, x)); }
  else await run(x, async db => { next = await h.carry(db, x); await act(x, name, ["PO-38", "PO-39"].includes(name) ? owner(x) : {})(db); });
  assert.equal(await state(x), "취소됨", name); assert.deepEqual(await left(x), { lines: 0, assigned: 0 }, name); return { x, next };
}
try {
  // DF01 ①②
  for (const channel of ["manual", "trade_link", "portal"]) {
    const x = await make(1, { channel, upto: "차수열림" }); await run(x, act(x, "PO-01"));
    await deny(`${channel} PO-03`, x, sending, act(x, "PO-03"));
    await deny(`${channel} 전송중 뒤에 확정`, x, sending, async db => { await act(x, "PO-03")(db); await db.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [x.batch]); });
    await run(x, act(x, "PO-02")); await deny(`${channel} PO-04`, x, sending, act(x, "PO-04"));
    await run(x, async db => act(x, "PO-04", { set: await fresh(db) })(db)); await run(x, db => h.fail(db, x)); await run(x, act(x, "PO-08")); assert.equal(await state(x), "전송중");
    await run(x, db => h.delivered(db, x)); await run(x, act(x, "PO-12")); await run(x, act(x, "PO-14")); assert.equal(await state(x), "전송중", `${channel} PO-14`);
  }
  { const x = await make(1, { channel: "trade_link", mode: "automatic", upto: "차수열림" }); await run(x, act(x, "PO-01")); await run(x, async db => { await db.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [x.batch]); await act(x, "PO-03")(db); }); assert.equal(await state(x), "전송중", "확정을 먼저 쓴 자동 발주"); }
  for (const [name, from] of [["PO-08", "전달실패"], ["PO-14", "무응답"], ["PO-10", "사람확인대기"]] as const) {
    const x = await make(1, { upto: "차수열림" }); await plant(x, `state='${from}'`); await deny(`확정 없이 저장돼 있던 ${from}의 ${name}`, x, sending, act(x, name));
    await run(x, async db => act(x, name, { set: await fresh(db) })(db)); assert.equal(await state(x), "전송중", `${name}와 함께 확정`);
  }
  { const x = await make(1, { upto: "전송중" }), gone = { message: "발송 확정 차수 snapshot 변경 금지" };
    for (const to of ["NULL", "clock_timestamp()"]) await deny(`전송중의 확정 시각을 ${to}로`, x, gone, db => db.query(`UPDATE purchase_orders SET frozen_at=${to} WHERE id=$1`, [x.batch]));
    await run(x, db => h.fail(db, x)); await deny("전달실패의 확정 시각 비우기", x, gone, db => db.query("UPDATE purchase_orders SET frozen_at=NULL WHERE id=$1", [x.batch])); await deny("비우면서 다시 보내기", x, gone, act(x, "PO-08", { set: { frozen_at: null } })); }
  ok("DF01 확정 없는 전송중은 PO-03·04·08·10·14 모두 거부. 상태와 확정을 한 UPDATE로 쓰는 보내기와 확정한 차수의 재전송은 통과, 확정 시각은 비울 수 없음");

  // DF02 ⑤. 배정을 이월한 뒤 줄까지 옮기면 보낸 목록이 바뀐다.
  for (const [label, build] of [["전달실패 manual", () => make(2, { bare: true })], ["전송중 manual", () => make(2, { upto: "전송중", bare: true })], ["전달됨 trade_link", () => make(2, { channel: "trade_link", upto: "전달됨", bare: true })], ["self", () => self(2)]] as [string, () => Promise<h.Batch>][]) {
    const x = await build(), i = x.items[0]!, next = await run(x, db => h.another(db, x, x.supplier, 9));
    await deny(`${label} 이월하며 줄도 옮기기`, x, movedOut, async db => { await moveLine(db, i.line, next); await db.query("UPDATE po_assignments SET batch_id=$2 WHERE order_item_id=$1", [i.item, next]); });
    if (label === "전송중 manual") { // 보내는 중에는 뺄 수 없다(DB.md §30). 전에 빠진 자료를 심어 이어서 본다.
      await deny(`${label} 줄 끝내기`, x, { by: "so_send_result_guard" }, db => h.release(db, x, i)); await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [i.line]); await root.query("DELETE FROM po_assignments WHERE order_item_id=$1", [i.item]); await root.query("COMMIT"); }
    if (label !== "전달됨 trade_link") { if (label !== "전송중 manual") await run(x, db => h.release(db, x, i)); assert((await h.one(root, "SELECT ended_at e FROM po_lines WHERE id=$1", [i.line])).e, `${label} 줄 종료`);
      await deny(`${label} 끝난 줄 옮기기`, x, movedOut, db => moveLine(db, i.line, next));
      await run(x, db => h.assign(db, x, i, next, x.supplier)); await deny(`${label} 이월한 뒤 옛 줄 옮기기`, x, movedOut, db => moveLine(db, i.line, next)); }
    assert.equal(await count("po_lines WHERE batch_id=$1", [x.batch]), 2, `${label} 줄이 그대로`);
  }
  // 양식 고정본이 있는 차수는 전부터 고정본의 FK가 막았다. 여기서도 그 FK가 먼저 거부한다.
  { const x = await make(1), next = await run(x, db => h.another(db, x, x.supplier, 9)); await deny("양식 고정본이 있는 줄 옮기기", x, { code: "23503", constraint: "batch_template_line_snapshots_seller_id_batch_id_line_id_o_fkey" }, db => moveLine(db, x.items[0]!.line, next)); }
  { const x = await make(2, { upto: "차수열림" }), i = x.items[0]!, next = await run(x, db => h.another(db, x, x.supplier, 9));
    await run(x, async db => { await moveLine(db, i.line, next); await db.query("UPDATE po_assignments SET batch_id=$2 WHERE order_item_id=$1", [i.item, next]); }); assert.equal(await count("po_lines WHERE batch_id=$1", [next]), 1, "열린 차수끼리는 옮길 수 있음");
    const sent = async (db: pg.Client) => { await act(x, "PO-01")(db); await act(x, "PO-03", { set: await fresh(db) })(db); }, j = x.items[1]!, over = async (db: pg.Client) => { await moveLine(db, j.line, next); await db.query("UPDATE po_assignments SET batch_id=$2 WHERE order_item_id=$1", [j.item, next]); };
    await deny("확정하고 같은 transaction에서 옮기기", x, movedOut, async db => { await sent(db); await over(db); });
    await run(x, async db => { await over(db); await sent(db); }); assert.equal(await count("po_lines WHERE batch_id=$1", [x.batch]), 0, "옮기고 확정은 통과");
    await deny("확정한 차수로 옮겨 넣기", x, frozenList, db => moveLine(db, j.line, x.batch)); }
  ok("DF02 확정한 차수의 줄은 끝났든 이월했든 다른 차수로 못 옮김(self·manual·trade_link). 줄 종료와 정상 이월, 확정 전 옮기기는 통과");

  // DF03 ⑥ 앞: 어느 전이로 닫혔든 새로 들어오지 못한다.
  for (const name of ["PO-05", "PO-15", "PO-34", "PO-35", "PO-36", "PO-38", "PO-39"]) {
    const { x, next } = await closedBy(name), frozen = ["PO-34", "PO-36", "PO-39"].includes(name), i = x.items[0]!;
    // 넣을 다른 주문. 같은 판매자, 같은 공급처의 열린 차수에 있다.
    const y = await run(x, async db => { const b = await h.another(db, x, x.supplier, 13), n = await additionalLine(db, { ...x, batch: b }), other: h.Item = { item: n.item, run: n.fulfillment, line: n.line }; await h.move(db, x.seller, "ORD-01", other.run); await newAssignment(db, x, other, b, other.line); return other; });
    // 확정했던 차수의 줄은 so_freeze_guard가 먼저 거부한다.
    await deny(`${name} 줄 넣기`, x, frozen ? frozenList : lineIn, db => newLine(db, x, y, x.batch)); await deny(`${name} 줄 옮겨 넣기`, x, frozen ? frozenList : lineIn, async db => { await moveLine(db, y.line, x.batch); await moveAssignment(db, y, x.batch, y.line); });
    await deny(`${name} 배정 옮겨 넣기`, x, assignIn, db => moveAssignment(db, y, x.batch, i.line));
    await deny(`${name} 배정 새로 넣기`, x, assignIn, async db => { if (next) { await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE batch_id=$1 AND order_item_id=$2", [next, i.item]); await db.query("SELECT so_release_ended_assignment($1,$2)", [next, i.item]); } await newAssignment(db, x, i, x.batch, i.line); });
    assert.deepEqual(await left(x), { lines: 0, assigned: 0 }, name);
  }
  ok("DF03 취소된 차수에는 닫은 전이 일곱 가지 모두 줄과 배정이 새로도 옮겨서도 들어가지 못함");

  // DF04 ⑥ 뒤: 판매자가 닫을 때 남은 줄과 배정이 없어야 한다.
  for (const [name, upto] of [["PO-05", "검토대기"], ["PO-38", "차수열림"], ["PO-39", "전달실패"]] as [string, h.Stage][]) {
    const more = name === "PO-05" ? {} : null, x = await make(2, { upto, bare: true }), o = more ?? owner(x), close = act(x, name, o), [i, j] = x.items as [h.Item, h.Item];
    await deny(`${name} 줄을 남긴 채`, x, linesLeft, close); await deny(`${name} 한 주문만 넘긴 채`, x, linesLeft, async db => { await h.release(db, x, i); await close(db); });
    await deny(`${name} 줄만 끝내고 배정은 남긴 채`, x, assignLeft, async db => { await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE batch_id=$1", [x.batch]); await close(db); });
    await deny(`${name} 닫은 뒤 같은 transaction에서 배정 되돌리기`, x, assignIn, async db => { await h.carry(db, x); await close(db); await moveAssignment(db, j, x.batch, j.line); });
    if (name !== "PO-39") { await deny(`${name} 닫은 뒤 같은 transaction에서 줄 넣기`, x, lineIn, async db => { await h.carry(db, x); await close(db); await newLine(db, x, i, x.batch); });
      await deny(`${name} 같은 transaction에서 넣고 닫기`, x, linesLeft, async db => { await h.carry(db, x); await newLine(db, x, i, x.batch); await close(db); }); }
    await run(x, async db => { await close(db); await h.carry(db, x); }); assert.deepEqual([await state(x), await left(x)], ["취소됨", { lines: 0, assigned: 0 }], `${name} 닫은 뒤 같은 transaction에서 비우기`);
    // 확정 때 제외한 주문은 남은 줄이 아니다. 배정은 따로 센다.
    const y = await make(1, { upto, bare: true, prepare: async a => { await exclude(root, a, a.items[0]!); } }); if (upto === "차수열림") await run(y, db => exclude(db, y, y.items[0]!)); assert.deepEqual(await left(y), { lines: 0, assigned: 1 }, `${name} 제외한 주문`);
    const shut = act(y, name, more ?? owner(y)); await deny(`${name} 제외한 주문의 배정이 남음`, y, assignLeft, shut); await run(y, async db => { await h.carry(db, y); await shut(db); }); assert.equal(await state(y), "취소됨", `${name} 제외한 주문도 이월한 뒤`);
    // 검사를 commit 전으로 당겨도 같다. 상태를 바꾸기 전에는 닫은 사건을 쓰지 못하고, 바꾼 뒤에는 넣지 못한다.
    const w = await make(1, { upto, bare: true }), k = w.items[0]!, now = "SET CONSTRAINTS handoff_left_empty IMMEDIATE"; await run(w, db => h.release(db, w, k));
    await deny(`${name} 당긴 검사에서 사건을 먼저 쓰고 되돌려 넣기`, w, stateFirst, eventFirst(w, name, refill(w, name, k))); await deny(`${name} 당긴 검사에서 사건을 먼저`, w, stateFirst, eventFirst(w, name, async () => {}));
    assert.deepEqual([await state(w), await left(w)], [upto, { lines: 0, assigned: 0 }], `${name} 거부 뒤`);
    await deny(`${name} 당긴 검사에서 닫은 뒤 배정 넣기`, w, assignIn, async db => { await db.query(now); await act(w, name, more ?? owner(w))(db); await newAssignment(db, w, k, w.batch, k.line); });
    await run(w, async db => { await db.query(now); await act(w, name, more ?? owner(w))(db); }); assert.deepEqual([await state(w), await left(w)], ["취소됨", { lines: 0, assigned: 0 }], `${name} 당긴 검사에서 정상 닫기`);
    // 넘긴 주문은 다음 차수로 나간다.
    const z = await make(2, { upto, bare: true }), next = await run(z, async db => { const n = await h.carry(db, z); await act(z, name, more ?? owner(z))(db); return n; });
    await run(z, async db => { const n = { ...z, batch: next }; await act(n, "PO-01")(db); await act(n, "PO-03", { set: await fresh(db) })(db); await h.delivered(db, n); }); assert.equal(await count("fulfillment_runs f JOIN po_assignments a ON a.fulfillment_id=f.id WHERE a.batch_id=$1 AND f.state='발주전송됨'", [next]), 2, `${name} 뒤 다음 차수로 발주`);
  }
  ok("DF04 PO-05·38·39는 남은 줄이나 배정이 있으면 commit에서 거부. 닫기와 비우기의 순서는 같은 transaction 안에서 자유, 검사를 당겨 사건을 먼저 쓰는 길도 거부, 이월한 주문은 다음 차수로 나감");

  // DF05 그대로인 것: 시스템이 닫는 PO-35·36과 "아직"의 PO-34, 이 카드가 바꾸지 않은 PO-15.
  { const system = { by: "so_handoff_event_guard", message: "보낼 상품주문이 하나도 없는 차수만 시스템이 취소" };
    for (const [name, upto] of [["PO-35", "검토대기"], ["PO-36", "전달실패"]] as [string, h.Stage][]) { const x = await make(1, { upto }); await deny(`${name} 남은 줄`, x, system, act(x, name)); await run(x, async db => { await h.release(db, x, x.items[0]!); await act(x, name)(db); }); assert.equal(await state(x), "취소됨");
      // 배정만 남은 것도 거부한다(T277-206). 넘긴 뒤에는 닫힌다.
      for (const kind of ["제외한 주문", "끝난 줄"]) { const z = await make(1, { upto, bare: true, prepare: async a => { if (kind === "제외한 주문") await exclude(root, a, a.items[0]!); } }), k = z.items[0]!; if (kind === "끝난 줄") await run(z, db => db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [k.line]));
        await deny(`${name} ${kind}의 배정만 남음`, z, assignLeft, act(z, name)); assert.deepEqual([await state(z), await left(z)], [upto, { lines: 0, assigned: 1 }], `${name} ${kind} 거부 뒤`);
        await run(z, async db => { const next = await h.another(db, z, z.supplier, 9); await h.release(db, z, k); await h.assign(db, z, k, next, z.supplier); await act(z, name)(db); }); assert.deepEqual([await state(z), await left(z)], ["취소됨", { lines: 0, assigned: 0 }], `${name} ${kind}을 옮기고 닫음`); } }
    const y = await make(1, { upto: "차수열림" }); await run(y, act(y, "PO-01")); await run(y, act(y, "PO-15")); assert.deepEqual(await left(y), { lines: 1, assigned: 1 }, "PO-15는 이 규칙의 대상이 아님"); await run(y, db => h.carry(db, y)); assert.deepEqual(await left(y), { lines: 0, assigned: 0 }, "취소된 차수에서 나가기는 됨"); }
  ok("DF05 PO-34·35·36의 거부와 앞 정리, 배정만 남은 PO-35·36의 거부, PO-15, 취소된 차수에서 옮겨 나가기는 그대로");

  // DF06 ⑧ 다시 보내기의 업무 키는 고정한 send_idempotency_key와 전송중이 된 version으로 만든다.
  { const x = await make(1, { channel: "trade_link", mode: "automatic", upto: "전송중" }), versions: string[] = [];
    const now = () => h.one(root, "SELECT version::text v,send_idempotency_key k,state s FROM purchase_orders WHERE id=$1", [x.batch]), seen = async () => { const b = await now(); assert.equal(b.s, "전송중"); versions.push(b.v); return `${b.k}:${b.v}`; };
    const job = (key: string) => (db: pg.Client) => { const at = new Date(); return insert(db, "jobs", { seller_id: x.seller, kind: "batch.send", read_write: "write", method: "api", execution_location: "server", scheduled_at: at, available_at: at, state: "예약됨", idempotency_key: key, policy_revision: "T277-176" }); };
    // 그 시도의 결과는 sendVersion 바로 다음 판의 사건뿐이다.
    const result = async (v: string) => { const e = await h.one(root, "SELECT transition_id t FROM state_events WHERE batch_id=$1 AND aggregate_version=$2::bigint+1", [x.batch, v]); if (e) return e.t as string; const b = await now(); return b.s === "전송중" && b.v === v ? "결과 미확정" : "없음"; };
    const first = await seen(); await run(x, job(first)); assert.equal(await result(versions[0]!), "결과 미확정");
    await deny("같은 시도의 두 번째 Job", x, { code: "23505", constraint: "jobs_seller_id_kind_idempotency_key_key" }, job(first));
    await run(x, db => h.fail(db, x, "send_failed")); assert.equal(await result(versions[0]!), "TRN-PO-07"); await run(x, act(x, "PO-08"));
    const second = await seen(); assert.notEqual(first, second); assert.equal(first.split(":")[0], second.split(":")[0], "고정 키는 그대로"); await run(x, job(second));
    assert.deepEqual([await result(versions[0]!), await result(versions[1]!)], ["TRN-PO-07", "결과 미확정"], "뒤의 시도를 앞 시도에 붙이지 않음");
    await run(x, db => h.delivered(db, x)); assert.deepEqual([await result(versions[0]!), await result(versions[1]!)], ["TRN-PO-07", "TRN-PO-06"]); assert.equal(Number(versions[1]) - Number(versions[0]), 2);
    assert.equal(await count("jobs WHERE seller_id=$1 AND kind='batch.send'", [x.seller]), 2); assert.equal(await count("jobs WHERE seller_id=$1 AND state='예약됨'", [x.seller]), 2);
    // 전송중을 벗어나는 전이. 09·18·28은 1단계에서 쓰지 않는다.
    assert.deepEqual((await root.query("SELECT transition_id t FROM so_transition_rules() WHERE domain='batch' AND from_state='전송중' ORDER BY 1")).rows.map(r => r.t), ["TRN-PO-06", "TRN-PO-07", "TRN-PO-09", "TRN-PO-18", "TRN-PO-28"]); }
  ok("DF06 두 시도의 업무 키가 다르고 각 전송 version의 다음 판이 PO-07과 PO-06. 같은 시도는 23505, 결과 전은 미확정");

  // DF07 보존: 확정한 차수와 취소된 차수의 5년 기록 파기
  for (const name of ["전달됨", "취소됨"]) { const x = name === "전달됨" ? await make(2, { bare: true, upto: "전달됨" }) : await make(2, { bare: true });
    if (name === "취소됨") await run(x, async db => { for (const i of x.items) await h.release(db, x, i); await act(x, "PO-39", owner(x))(db); });
    await root.query("BEGIN; SET LOCAL session_replication_role=replica"); for (const i of x.items) await root.query("UPDATE order_items SET retention_base_at=now()-interval '6 years',record_purge_due_at=so_retention_five_years(now()-interval '6 years'),retention_basis='[]' WHERE id=$1", [i.item]); await root.query("COMMIT");
    await root.query("BEGIN"); await templateContext(root, x, "sellerorder_owner"); for (const i of x.items) await root.query("SELECT so_purge_record_primitive('order_item',$1)", [i.item]); await flush(root); await root.query("COMMIT"); assert.equal(await count("purchase_orders WHERE id=$1", [x.batch]), 0, `${name} 차수 파기`); assert.equal(await count("po_lines WHERE batch_id=$1", [x.batch]), 0, `${name} 줄 파기`); }
  ok("DF07 확정한 차수와 취소된 차수의 5년 기록 파기는 그대로 통과");

  // DF08 판매자 범위와 권한
  { const x = await make(1), y = await make(1, { upto: "차수열림" }), { x: shut } = await closedBy("PO-38");
    await run(y, async db => { assert.equal((await moveLine(db, x.items[0]!.line, y.batch)).rowCount, 0); assert.equal((await db.query("UPDATE purchase_orders SET frozen_at=NULL WHERE id=$1", [x.batch])).rowCount, 0); });
    await deny("남의 취소된 차수에 줄 넣기", y, { by: list, message: "줄과 제외 기록을 넣을 차수가 먼저 있어야 함" }, db => newLine(db, y, y.items[0]!, shut.batch)); await deny("남의 취소된 차수에 배정", y, { by: assigned, message: "배정할 차수가 먼저 있어야 함" }, db => moveAssignment(db, y.items[0]!, shut.batch, y.items[0]!.line));
    for (const name of [list, assigned, closed]) assert.deepEqual(await h.one(root, "SELECT prosecdef d,proconfig::text c,pg_get_userbyid(proowner) o,has_function_privilege('sellerorder_app',oid,'EXECUTE') app FROM pg_proc WHERE proname=$1", [name]), { d: true, c: '{"search_path=pg_catalog, public, pg_temp"}', o: "sellerorder_owner", app: false }, name);
    assert.deepEqual(await h.one(root, "SELECT convalidated v,pg_get_constraintdef(oid) d FROM pg_constraint WHERE conname='purchase_orders_sending_frozen'"), { v: true, d: "CHECK (((state <> '전송중'::text) OR (frozen_at IS NOT NULL)))" }); }
  ok("DF08 다른 판매자의 차수는 있는지도 알려 주지 않고, 함수 권한과 search_path는 그대로");

  // DF09 규칙을 하나씩 뺀 함수에서는 저장된다. 거부가 정말 그 줄에서 났는지 본다.
  { const saved = (e: h.Failure | undefined, label: string) => assert.equal(e, undefined, `${label}: 규칙을 뺐는데도 거부 ${e?.message}`);
    const frozenOne = await make(1, { bare: true }); await run(frozenOne, db => h.release(db, frozenOne, frozenOne.items[0]!)); const next = await run(frozenOne, db => h.another(db, frozenOne, frozenOne.supplier, 9)), i = frozenOne.items[0]!;
    saved(await t.mutant(frozenOne, list, "IF TG_OP='UPDATE' AND EXISTS(", "IF false AND EXISTS(", db => moveLine(db, i.line, next)), "떠나는 차수");
    const { x } = await closedBy("PO-05"), k = x.items[0]!; saved(await t.mutant(x, list, "IF into_state='취소됨'", "IF false", db => newLine(db, x, k, x.batch)), "줄 넣기"); saved(await t.mutant(x, assigned, "IF into_state='취소됨'", "IF false", db => moveAssignment(db, k, x.batch, k.line)), "배정 넣기");
    const y = await make(1, { upto: "차수열림" }); await run(y, db => exclude(db, y, y.items[0]!)); saved(await t.mutant(y, closed, "IF EXISTS(SELECT 1 FROM public.po_assignments", "IF false AND EXISTS(SELECT 1 FROM public.po_assignments", act(y, "PO-38", owner(y))), "남은 배정");
    const z = await make(1, { upto: "차수열림" }), loose = async (db: pg.Client) => { await h.carry(db, z); await newLine(db, z, z.items[0]!, z.batch); await act(z, "PO-38", owner(z))(db); }; await deny("배정 없이 줄만 남음", z, linesLeft, loose); saved(await t.mutant(z, closed, "IF cardinality(", "IF false AND cardinality(", loose), "남은 줄");
    for (const [name, upto] of [["PO-05", "검토대기"], ["PO-38", "차수열림"], ["PO-39", "전달실패"]] as [string, h.Stage][]) { const w = await make(1, { upto, bare: true }), k = w.items[0]!; await run(w, db => h.release(db, w, k)); saved(await t.mutant(w, closed, "IS DISTINCT FROM '취소됨'", "IS NULL", eventFirst(w, name, refill(w, name, k))), `${name} 닫은 뒤의 사건`); }
    // 제약과 트리거는 정의에서 뺀다.
    const without = async (x: h.Batch, sql: string, go: Act) => { await root.query("BEGIN"); await root.query(sql); await templateContext(root, x); const r = await outcome((async () => { await go(root); await flush(root); })()); await root.query("ROLLBACK"); return r.error as h.Failure | undefined; };
    const s = await make(1, { upto: "차수열림" }); await run(s, act(s, "PO-01")); saved(await without(s, "ALTER TABLE purchase_orders DROP CONSTRAINT purchase_orders_sending_frozen", act(s, "PO-03")), "확정 없는 전송중"); saved(await without(z, "DROP TRIGGER handoff_left_empty ON state_events", act(z, "PO-38", owner(z))), "닫기 검사"); }
  const doc = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"); assert.equal(/<!-- sql:dispatch-freeze-preflight -->\n```sql\n([\s\S]*?)```/.exec(doc)?.[1], preflight, "DB.md §24.11의 조회와 다름");
  ok("DF09 규칙 여덟 곳을 하나씩 빼면 저장됨. 문서의 적용 전 조회는 upgrade 시험의 것과 같음");
  process.stdout.write(`통과 발송 확정 빈틈 ${t.total()}건\n`);
} finally { await t.e.close(); }
