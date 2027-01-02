import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type pg from "pg";
import { flush, insert } from "./g11-fixture.ts";
import { blocked, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import * as r from "./snapshot-remaining-fixture.ts";
import { documented, futureTimes } from "./snapshot-remaining-query.ts";
import { publish, requiredExclusion, snapshot, templateContext } from "./supplier-template-test.ts";

// T277-194 홈 스냅샷의 남은 주문 표시와 두 수(DB.md §24.12), 끝난 발주 줄의 고정(§23.6). 격리 PG17 전용.
const t = await h.bench("remaining"), { e, root, app, make, run, state, count, deny, ok } = t;
type Act = (db: pg.Client) => Promise<unknown>;
/** 스냅샷의 차수 한 상품주문. 상품과 옵션은 원본의 것이라야 저장된다. */
const member = async (db: pg.Client, x: h.Batch, home: string, item: string, more: h.Row = {}) => insert(db, "read_snapshot_dispatch_items", { seller_id: x.seller, snapshot_id: home, batch_id: x.batch, order_item_id: item, ...await h.one(db, "SELECT o.product_id,o.id sale_option_id FROM order_items i JOIN sale_options o ON o.id=i.sale_option_id WHERE i.id=$1", [item]), ...more });
const ended = { by: "so_line_end_guard", message: "끝난 발주 줄의 종료 시각은 고치거나 비울 수 없음" }, late = { by: "so_line_end_time", message: "지금보다 뒤일 수 없음" }, early = { by: "so_line_end_time", message: "전달보다 늦은 시각으로만" }, coming = { by: "so_batch_delivery_time", message: "발주서의 전달 시각은 지금보다 뒤일 수 없음" }, differs = { by: "so_read_snapshot_remaining", message: "남은 주문 표시와 발주 줄 불일치" };
const time = await r.clock(root), at = time.at, before = (by: string) => time.shift(time.from, `-${by}`);
const act = (x: h.Batch, name: string, more: Parameters<typeof h.move>[4] = {}): Act => db => h.move(db, x.seller, name, x.batch, more);
const owner = (x: h.Batch) => ({ owner: x.user, event: { reason_code: "removed_from_home" } });
const open = (n: number, channel = "manual") => make(n, { upto: "차수열림", channel });
const exclude = (db: pg.Client, x: h.Batch, i: h.Item, more: h.Row = {}) => insert(db, "po_exclusions", { seller_id: x.seller, batch_id: x.batch, order_item_id: i.item, reason: "클레임 보류", checked_at: new Date(), ...more });
/** 확정해 전달까지. 확정은 전달보다 1시간 앞이거나, 오늘이면 0시 직전이다. */
const deliver = async (x: h.Batch, when: string, frozen: string) => run(x, async db => { await r.freeze(db, x, frozen); await h.delivered(db, x, null, when); });
const again = (x: h.Batch, when: string, result: "성공" | "실패") => run(x, async db => { await r.resend(db, x, when); if (result === "성공") await h.delivered(db, x, null, when); else await h.fail(db, x, "post_failed"); });
/** 저장한 스냅샷에서 낸 두 수, 원본 표에서 구한 두 수, 손으로 적은 기대값이 모두 같은지 본다. 기대값에 없는 차수는 조회에 나오지 않아야 한다. */
async function check(label: string, x: h.Batch, expected: r.Counts, all = false) {
  const s = await run2(x, all); assert.deepEqual(s.stored, expected, `${label}: 스냅샷`); assert.deepEqual(s.source, expected, `${label}: 원본`); await agrees(label, s.home); return s.home;
}
const run2 = (x: h.Batch, all = false) => r.save(root, x, { all });
/** 저장한 모든 행의 표시가 so_handoff_open_items에 드는지와 같다. 원본을 바꾸기 전에 부른다. */
async function agrees(label: string, home: string) { const rows = (await root.query("SELECT i.remaining a,i.order_item_id=ANY(so_handoff_open_items(i.seller_id,i.batch_id)) b FROM read_snapshot_dispatch_items i WHERE i.snapshot_id=$1", [home])).rows; for (const row of rows) assert.equal(row.a, row.b, `${label}: so_handoff_open_items와 다름`); return rows.length; }
const flags = async (home: string, batch: string) => (await root.query("SELECT remaining v FROM read_snapshot_dispatch_items WHERE snapshot_id=$1 AND batch_id=$2 ORDER BY order_item_id", [home, batch])).rows.map(v => v.v as boolean | null);
const only = (x: h.Batch, left: number, sent: number): r.Counts => ({ [x.batch]: [left, sent], "합계": [left, sent] }), nothing: r.Counts = { "합계": [0, 0] };
/** 같은 공급처의 다음 차수로 한 주문을 다시 보낸다: 품절 → 줄 종료와 배정 해제 → 대체 공급처 → 새 차수. */
const replaced = (x: h.Batch, i: h.Item, when: string, hour = 5) => run(x, async db => { await h.move(db, x.seller, "ORD-16", i.run, { at: when }); await r.end(db, i, when); await db.query("SELECT so_release_ended_assignment($1,$2)", [x.batch, i.item]); await h.move(db, x.seller, "ORD-18", i.run, { at: when, set: { supplier_id: x.secondSupplier } });
  const batch = await h.another(db, x, x.secondSupplier, hour), line = await h.assign(db, x, i, batch, x.secondSupplier); return { ...x, supplier: x.secondSupplier, batch, items: [{ ...i, line }] } as h.Batch; });
try {
  const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"); assert.equal(/<!-- sql:home-dispatch-counts -->\n```sql\n([\s\S]*?)```/.exec(contract)?.[1], documented, "DB.md §24.12의 조회와 다름"); assert.equal(/<!-- sql:future-times -->\n```sql\n([\s\S]*?)```/.exec(contract)?.[1], futureTimes, "DB.md §24.12의 적용 전 조회와 다름");
  const yesterday = await before("10 hours"), eve = await before("11 hours"), night = await before("1 hour");
  // SR01 R297의 다섯 경우와 여러 번 전달
  { const x = await make(3); await check("전달된 적 없음", x, only(x, 3, 0)); await run(x, async db => r.end(db, x.items[0]!, await h.now(db))); await check("전달된 적 없고 전달 전에 한 줄이 끝남", x, only(x, 2, 0)); }
  { const x = await open(3); await deliver(x, await at(0.3), night); await check("오늘 전달", x, only(x, 0, 3)); await run(x, async db => r.end(db, x.items[0]!, await at(0.4))); assert.deepEqual(await flags(await check("오늘 전달한 뒤 한 줄이 끝남", x, only(x, 0, 3)), x.batch).then(v => v.sort()), [false, true, true]); }
  { const x = await open(3); await deliver(x, yesterday, eve); await run(x, async db => r.end(db, x.items[0]!, await at(0.1))); await check("어제 전달, 보낼 것 없음", x, nothing); await again(x, await at(0.2), "실패"); await check("어제 전달, 지금 전달실패", x, only(x, 2, 0));
    // 서버가 어제 전달분의 끝난 줄까지 잘못 넣어도 남은 수는 커지지 않는다.
    const s = await run2(x, true); assert.deepEqual(s.stored, only(x, 2, 0)); assert.equal((await flags(s.home, x.batch)).length, 3); await agrees("끝난 줄까지 넣음", s.home); }
  { const x = await open(3); await deliver(x, await at(0.2), night); await again(x, await at(0.5), "실패"); await check("오늘 전달, 지금 전달실패, 두 집합이 같음", x, only(x, 3, 3));
    await run(x, async db => r.end(db, x.items[1]!, await at(0.6))); await check("오늘 전달, 지금 전달실패, 두 집합이 다름", x, only(x, 2, 3)); }
  { const x = await open(3); await deliver(x, await at(0.2), night); await run(x, async db => r.end(db, x.items[0]!, await at(0.3))); await again(x, await at(0.5), "성공"); await check("오늘 두 번 전달, 사이에 끝난 줄도 오늘 보냄", x, only(x, 0, 3)); await again(x, await at(0.7), "실패"); await check("오늘 두 번 전달한 뒤 실패", x, only(x, 2, 3)); }
  { const x = await open(3); await deliver(x, yesterday, eve); await run(x, async db => r.end(db, x.items[0]!, await at(0.1))); await again(x, await at(0.5), "성공"); await check("어제와 오늘 전달, 오늘 전달 전에 끝난 줄은 오늘 보낸 것이 아님", x, only(x, 0, 2)); }
  { const x = await open(2), later = await run(x, db => insert(db, "purchase_orders", { seller_id: x.seller, supplier_id: x.supplier, scheduled_at: new Date(Date.now() + 3 * 86_400_000), channel_snapshot: "manual", mode_snapshot: "manual", template_revision: 0, send_idempotency_key: crypto.randomUUID(), state: "차수열림" })), i = x.items[0]!;
    await run(x, async db => { await h.release(db, x, i); await h.assign(db, x, i, later, x.supplier); }); await check("예정일이 뒤인 차수는 합계에 넣지 않음", x, { [x.batch]: [1, 0], [later]: [1, 0], "합계": [1, 0] }); }
  { const x = await open(1, "self"); await run(x, async db => { await act(x, "PO-01")(db); await act(x, "PO-30", { set: { frozen_at: await h.now(db) } })(db); }); await check("자체 출고", x, nothing); }
  { const x = await make(1); await run(x, async db => r.end(db, x.items[0]!, await h.now(db))); await check("모든 줄이 끝남", x, only(x, 0, 0)); }
  ok("SR01 R297의 다섯 경우, 같은 날 두 번 전달, 어제와 오늘 전달, 미래 차수와 자체 출고: 원본 표와 스냅샷의 두 수가 같음");

  // SR02 한국 시간 자정과 경계
  { const last = await time.shift(time.from, "-1 microsecond"), x = await open(2); await deliver(x, last, eve); assert.equal((await h.one(root, "SELECT to_char(delivered_at AT TIME ZONE 'Asia/Seoul','HH24:MI:SS.US') t FROM purchase_orders WHERE id=$1", [x.batch])).t, "23:59:59.999999"); await again(x, await at(0.1), "실패"); await check("어제 23:59:59.999999", x, only(x, 2, 0)); }
  { const x = await open(3), [i, j] = x.items as [h.Item, h.Item]; await run(x, async db => { await r.end(db, i, time.from); await db.query("SELECT so_release_ended_assignment($1,$2)", [x.batch, i.item]); await r.freeze(db, x, eve); }); await run(x, db => h.delivered(db, x, null, time.from)); await run(x, async db => r.end(db, j, await time.shift(time.from, "1 microsecond"))); await check("오늘 00:00:00에 전달. 같은 시각에 끝난 줄은 빼고 1마이크로초 뒤에 끝난 줄은 넣음", x, only(x, 0, 2)); }
  ok("SR02 23:59:59.999999는 어제, 00:00:00은 오늘. 전달과 같은 시각에 끝난 줄은 전달된 줄이 아님");

  // SR03 남은 줄의 조건. 양식 고정본이 있는 차수와 없는 차수, 확정 전과 뒤
  let compared = 0;
  for (const template of [true, false]) for (const frozen of [true, false]) {
    if (template && !frozen) continue; // 고정본은 확정할 때 생긴다.
    const label = `${template ? "양식 있음" : "양식 없음"}·${frozen ? "확정" : "확정 전"}`, x = await open(8), [plain, held, revived, gone, twice, blank, back, after] = x.items as [h.Item, h.Item, h.Item, h.Item, h.Item, h.Item, h.Item, h.Item];
    let version = ""; if (template || !frozen) await run(x, async db => { version = await publish(db, x.supplier); for (const i of x.items) await db.query("SELECT so_set_supplier_item_name(sale_option_id,$2,(SELECT mutation_revision FROM sale_options o WHERE o.id=sale_option_id),'품목') FROM order_items WHERE id=$1", [i.item, x.supplier]); });
    await run(x, async db => { await exclude(db, x, held); await exclude(db, x, after); await exclude(db, x, revived, { override_by: x.user, override_at: new Date() }); await r.end(db, gone, await h.now(db)); if (version) await requiredExclusion(db, { ...x, item: blank.item }, version, 1); });
    // 양식 없이 되살린 필수 칸 누락은 지금 trigger가 막는다. 그 전의 자료로만 있을 수 있어 trigger를 끄고 만든다.
    if (!version) { await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await exclude(root, x, blank, { reason: "양식 필수 칸 비어 있음", override_by: x.user, override_at: new Date(), line_id: blank.line }); await root.query("COMMIT"); }
    // 한 차수에 같은 주문의 끝난 줄과 새 줄이 함께 있다.
    await run(x, async db => { await h.release(db, x, twice); await h.assign(db, x, twice, x.batch, x.supplier); });
    // 제외한 줄이 떠났다가 새 줄로 돌아온 주문. 제외는 줄마다라(T277-205, §16.2) 새 줄은 남은 줄이다.
    await run(x, async db => { await exclude(db, x, back); await h.release(db, x, back); await h.assign(db, x, back, x.batch, x.supplier); });
    if (frozen) await h.tx(root, x, async () => { await templateContext(root, x, "sellerorder_owner"); const now = await h.now(root); await h.move(root, x.seller, "PO-01", x.batch); await h.move(root, x.seller, "PO-03", x.batch, { set: { frozen_at: now, ...(template ? { template_snapshot_id: await snapshot(root, x), template_revision: 1 } : {}) } }); await h.fail(root, x); });
    // 확정한 뒤 제외를 되살린 주문. 양식 고정본이 있으면 확정할 때 빠진 그대로 남지 않은 주문이다. 고정본 없이 확정했으면 되살리지 못하고(T277-321, §16.5), 확정 전이면 남은 주문이 된다.
    const stuck = !template && frozen, revival = await outcome(run(x, async db => assert.equal((await db.query("UPDATE po_exclusions SET override_by=$3,override_at=clock_timestamp() WHERE batch_id=$1 AND order_item_id=$2", [x.batch, after.item, x.user])).rowCount, 1, label)));
    assert.equal((revival.error as { constraint?: string } | undefined)?.constraint, stuck ? "po_exclusions_revive_frozen" : undefined, `${label}: ${revival.error?.message}`);
    assert.equal(await count("po_lines WHERE batch_id=$1 AND order_item_id=$2", [x.batch, twice.item]), 2, label);
    const s = await run2(x, true); compared += await agrees(label, s.home); assert.deepEqual(s.stored, s.source, label);
    const kept = (await root.query("SELECT order_item_id i FROM read_snapshot_dispatch_items WHERE snapshot_id=$1 AND remaining", [s.home])).rows.map(v => v.i); assert.deepEqual(kept.sort(), [plain, revived, twice, back, ...(template || stuck ? [] : [after])].map(i => i.item).sort(), `${label}: 남은 주문`);
  }
  assert.equal(compared, 24);
  ok("SR03 제외한 줄·필수 칸이 빈 줄·끝난 줄은 false, 되살린 주문, 끝난 줄 옆의 새 줄, 제외한 줄이 떠난 뒤 돌아온 새 줄은 true. 확정한 뒤 되살린 주문은 양식 고정본이 있으면 false, 없으면 되살리기를 거부. 양식 고정본이 있든 없든 so_handoff_open_items와 같음");

  // SR04 취소된 차수
  { const x = await open(3); await deliver(x, await at(0.2), night); await run(x, async db => r.end(db, x.items[0]!, await at(0.3))); await again(x, await at(0.4), "실패"); await run(x, async db => { for (const i of x.items) await h.release(db, x, i); await act(x, "PO-36")(db); }); assert.equal(await state(x), "취소됨"); await check("오늘 전달된 뒤 PO-36", x, only(x, 0, 3)); }
  { const x = await open(2); await deliver(x, yesterday, eve); await again(x, await at(0.4), "실패"); await run(x, async db => { for (const i of x.items) await h.release(db, x, i); await act(x, "PO-36")(db); }); await check("어제 전달된 뒤 PO-36", x, nothing); }
  for (const [name, upto] of [["PO-05", "검토대기"], ["PO-15", "차수열림"], ["PO-35", "검토대기"], ["PO-38", "차수열림"], ["PO-39", "전달실패"]] as [string, h.Stage][]) {
    const x = await make(2, { upto }); if (name === "PO-15") await run(x, async db => { await act(x, "PO-01")(db); await act(x, name)(db); }); else await run(x, async db => { for (const i of x.items) await h.release(db, x, i); await act(x, name, ["PO-38", "PO-39"].includes(name) ? owner(x) : {})(db); });
    assert.equal(await state(x), "취소됨"); await check(`전달 없이 ${name}`, x, nothing);
    // PO-15로 닫은 차수에는 끝나지 않은 줄이 남는다. 표시는 true이고 두 수는 상태로 뺀다.
    const s = await run2(x, true); assert.deepEqual(s.stored, nothing, name); assert.deepEqual(await flags(s.home, x.batch), name === "PO-15" ? [true, true] : [false, false], name); await agrees(name, s.home); }
  ok("SR04 오늘 전달된 뒤 취소됨이면 남은 0, 보낸 수는 전달 당시. 전달 없이 취소된 차수(05·15·35·38·39)는 둘 다 0");

  // SR05 같은 주문을 두 공급처로 보냄
  for (const [label, first, frozen, total] of [["오늘 A·오늘 B", await at(0.2), night, 1], ["어제 A·오늘 B", yesterday, eve, 1]] as [string, string, string, number][]) {
    const x = await open(1); await deliver(x, first, frozen); const y = await replaced(x, x.items[0]!, await at(0.3)); await deliver(y, await at(0.5), await at(0.4));
    await check(label, x, label.startsWith("오늘") ? { [x.batch]: [0, 1], [y.batch]: [0, 1], "합계": [0, total] } : { [y.batch]: [0, 1], "합계": [0, total] }); }
  { const x = await open(3); await deliver(x, await at(0.2), night); const y = await replaced(x, x.items[0]!, await at(0.3)); await again(x, await at(0.4), "실패"); await check("A는 다시 보내다 실패, B는 아직 안 보냄", x, { [x.batch]: [2, 3], [y.batch]: [1, 0], "합계": [3, 3] }); }
  ok("SR05 같은 주문을 오늘 A와 B로 보내면 합계 1, 발주서는 각각 1. 어제 A·오늘 B면 오늘 1");

  // SR06 저장: 옛 서버, 틀린 값, 뒤 페이지, 모름
  { const x = await open(3), i = x.items[0]!; await deliver(x, await at(0.2), night); await run(x, async db => r.end(db, i, await at(0.3))); await again(x, await at(0.4), "실패");
    const put = (home: string, item: string, more: h.Row): Act => db => member(db, x, home, item, more);
    const begin = async (db: pg.Client) => { const home = await r.root(db, x); await db.query("INSERT INTO read_snapshot_dispatches(seller_id,snapshot_id,batch_id,scheduled_at,batch_state,sent,delivered_at,delivery_attempt_id,delivery_event_id) SELECT seller_id,$2,id,scheduled_at,state,true,delivered_at,delivery_attempt_id,delivery_evidence_event_id FROM purchase_orders WHERE id=$1", [x.batch, home]); return home; };
    const tryIn = (go: (db: pg.Client, home: string) => Promise<unknown>) => outcome(h.tx(app, x, async () => go(app, await begin(app)), "REPEATABLE READ"));
    for (const [label, item, value] of [["끝난 줄을 true로", i.item, true], ["남은 줄을 false로", x.items[1]!.item, false]] as const) h.rejected((await tryIn((db, home) => put(home, item, { remaining: value })(db))).error, label, differs);
    for (const value of [null, false]) assert.ifError((await tryIn(async (db, home) => { await put(home, i.item, { remaining: value })(db); assert.equal((await h.one(db, "SELECT remaining v FROM read_snapshot_dispatch_items WHERE snapshot_id=$1", [home])).v, false, "NULL을 넣어도 채움"); })).error);
    assert.ifError((await tryIn((db, home) => put(home, x.items[1]!.item, { remaining: true })(db))).error);
    // 뒤 페이지를 읽는 사이에 원본이 모두 바뀌어도 저장한 값은 같다.
    const home = await check("원본을 바꾸기 전", x, only(x, 2, 3)); await run(x, async db => { for (const j of x.items) await h.release(db, x, j); await act(x, "PO-36")(db); });
    assert.deepEqual(await run(x, db => r.counts(db, x.seller, home)), only(x, 2, 3), "저장한 스냅샷"); assert.deepEqual((await run2(x)).stored, only(x, 0, 3), "새 스냅샷");
    // 저장한 행은 고칠 수 없다. 앱에는 권한이 없고 owner는 trigger가 막는다.
    for (const to of ["NULL", "NOT remaining"]) { await deny(`앱이 ${to}로`, x, { code: "42501" }, db => db.query(`UPDATE read_snapshot_dispatch_items SET remaining=${to} WHERE snapshot_id=$1`, [home]));
      await root.query("BEGIN"); await templateContext(root, x, "sellerorder_owner"); const refused = await outcome(root.query(`UPDATE read_snapshot_dispatch_items SET remaining=${to} WHERE snapshot_id=$1`, [home])); await root.query("ROLLBACK"); h.rejected(refused.error, `owner가 ${to}로`, { by: "so_read_snapshot_guard", message: "읽기 snapshot 변경 금지" }); }
    // 열이 생기기 전의 행처럼 NULL이면 남은 수는 모름이다. 오늘 보낸 수는 안다.
    const y = await make(2), old = (await run2(y)).home; await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE read_snapshot_dispatch_items SET remaining=NULL WHERE snapshot_id=$1 AND order_item_id=$2", [old, y.items[0]!.item]); await root.query("COMMIT");
    assert.deepEqual(await run(y, db => r.counts(db, y.seller, old)), { [y.batch]: [null, 0], "합계": [null, 0] }, "모름을 0으로 읽지 않음"); assert.deepEqual((await r.save(root, y, { state: "partial" })).stored, { [y.batch]: [null, null], "합계": [null, null] }, "다 확인하지 못함"); }
  ok("SR06 열을 모르는 서버의 행은 DB가 채우고 다른 값은 23514. 저장한 뒤 원본이 바뀌어도 같은 값, 모름은 NULL");

  // SR07 끝난 줄의 고정
  const change: [string, string][] = [["비우기", "NULL"], ["앞당기기", "ended_at-interval '1 microsecond'"], ["늦추기", "ended_at+interval '1 microsecond'"]];
  /** 끝난 줄을 바꾸는 세 방법: 그 열만, 다른 열과 함께, 같은 id를 넣는 upsert. */
  const ways = (to: string): [string, string][] => [["", `UPDATE po_lines SET ended_at=${to} WHERE id=$1`], ["(updated_at과 함께)", `UPDATE po_lines SET ended_at=${to},updated_at=clock_timestamp() WHERE id=$1`],
    ["(upsert)", `INSERT INTO po_lines SELECT (jsonb_populate_record(l,'{"line_number":null}')).* FROM po_lines l WHERE id=$1 ON CONFLICT(id) DO UPDATE SET ended_at=${to.replace("ended_at", "po_lines.ended_at")},updated_at=clock_timestamp()`]];
  const frozenLine = async (label: string, x: h.Batch) => { const i = x.items[0]!; if (!(await h.one(root, "SELECT ended_at e FROM po_lines WHERE id=$1", [i.line])).e) await run(x, async db => r.end(db, i, await h.now(db)));
    // 확정한 차수의 upsert는 INSERT에서 먼저 거부된다.
    const b = await h.one(root, "SELECT frozen_at f FROM purchase_orders WHERE id=$1", [x.batch]);
    for (const [name, to] of change) for (const [way, sql] of ways(to)) await deny(`${label} ${name}${way}`, x, way === "(upsert)" && b.f ? { by: "so_freeze_guard" } : ended, db => db.query(sql, [i.line]));
    await run(x, db => db.query("UPDATE po_lines SET ended_at=ended_at,updated_at=clock_timestamp() WHERE id=$1", [i.line])); };
  for (const channel of ["self", "manual", "trade_link", "portal"]) {
    await frozenLine(`${channel} 확정 전`, await open(2, channel));
    if (channel === "self") { const x = await open(2, channel); await run(x, async db => { await act(x, "PO-01")(db); await act(x, "PO-30", { set: { frozen_at: await h.now(db) } })(db); }); await deny("자체 출고 확정보다 이른 종료", x, { by: "so_self_list_guard" }, async db => r.end(db, x.items[1]!, eve)); await frozenLine("self 확정 뒤", x);
      const y = await open(1, channel); await run(y, async db => { await act(y, "PO-01")(db); await act(y, "PO-15")(db); }); await frozenLine("self 취소됨", y); continue; }
    // 보내는 중에는 줄을 끝낼 수 없다(DB.md §31). 보내기 전에 끝낸 줄이 전송중에도 고정돼 있는지 본다.
    { const x = await open(2, channel); await run(x, db => h.release(db, x, x.items[0]!)); await run(x, async db => r.freeze(db, x, await h.now(db))); assert.equal(await state(x), "전송중"); await frozenLine(`${channel} 전송중`, x); }
    for (const upto of ["전달됨", "전달실패"] as const) await frozenLine(`${channel} ${upto}`, await make(2, { channel, upto }));
    for (const [name, upto] of [["PO-05", "검토대기"], ["PO-38", "차수열림"], ["PO-39", "전달실패"], ["PO-36", "전달실패"]] as [string, h.Stage][]) { const x = await make(1, { channel, upto }); await run(x, async db => { await h.release(db, x, x.items[0]!); await act(x, name, ["PO-38", "PO-39"].includes(name) ? owner(x) : {})(db); }); assert.equal(await state(x), "취소됨"); await frozenLine(`${channel} ${name}로 취소됨`, x); assert.equal((await h.one(root, "SELECT cardinality(so_handoff_open_items($1,$2)) n", [x.seller, x.batch])).n, 0, "취소된 차수에 남은 줄이 다시 생기지 않음"); } }
  { const x = await open(1), i = x.items[0]!; await run(x, async db => r.end(db, i, await h.now(db))); await run(x, db => db.query("UPDATE po_lines SET quantity=2 WHERE id=$1", [i.line])); assert.equal((await h.one(root, "SELECT quantity q FROM po_lines WHERE id=$1", [i.line])).q, 2, "확정 전의 다른 열"); await run(x, db => db.query("SELECT so_release_ended_assignment($1,$2)", [x.batch, i.item])); assert.equal(await count("po_assignments WHERE batch_id=$1", [x.batch]), 0, "배정 해제"); }
  { // 두 세션이 같은 줄을 끝낸다. 뒤쪽은 앞쪽을 기다린 뒤 갈린다.
    const second = await e.client("sellerorder_app"), pid = async (db: pg.Client) => (await h.one(db, "SELECT pg_backend_pid() p")).p as number, p1 = await pid(app), p2 = await pid(second);
    for (const [label, sql, isolation, want] of [["조건 없음", "", "READ COMMITTED", "23514"], ["ended_at IS NULL 조건", " AND ended_at IS NULL", "READ COMMITTED", "0건"], ["조건 있음, RR", " AND ended_at IS NULL", "REPEATABLE READ", "40001"]] as const) {
      const x = await open(1), close = (db: pg.Client) => db.query(`UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1${sql}`, [x.items[0]!.line]); await app.query("BEGIN"); await templateContext(app, x); await close(app); const waits = outcome(h.tx(second, x, () => close(second), isolation)); await blocked(e.control, p2, p1); await app.query("COMMIT"); const got = await waits;
      if (want === "0건") assert.equal(got.value?.rowCount, 0, label); else if (want === "23514") h.rejected(got.error, label, ended); else assert.equal(got.error?.code, want, `${label}: ${got.error?.message}`); } }
  ok("SR07 끝난 줄은 네 경로의 확정 전·전송중·전달됨·전달실패·취소됨에서 비우기·앞당기기·늦추기가 모두 23514. updated_at과 함께 바꾸거나 upsert로 바꿔도 같음. 줄 종료, 같은 값, 다른 열, 배정 해제는 통과");

  // SR07 처음 끝내는 시각. 지금보다 뒤가 아니고, 그 차수의 마지막 전달보다 늦어야 한다.
  const far: [string, string][] = [["2099년", "2099-01-01T00:00:00Z"], ["infinity", "infinity"], ["1초 뒤", "now"]], sentAt = async (x: h.Batch) => (await h.one(root, "SELECT delivered_at::text t FROM purchase_orders WHERE id=$1", [x.batch])).t as string;
  const ahead = async (db: pg.Client, when: string) => when === "now" ? time.shift(await h.now(db), "1 second") : when;
  for (const upto of ["차수열림", "전송중", "전달됨", "전달실패"] as const) { const x = await make(1, { upto }); for (const [name, when] of far) await deny(`${upto} ${name}`, x, late, async db => r.end(db, x.items[0]!, await ahead(db, when))); const end = async (db: pg.Client) => r.end(db, x.items[0]!, await h.now(db)); if (upto === "전송중") await deny("전송중에는 맞는 시각도", x, { by: "so_send_result_guard" }, end); else await run(x, end); }
  { const x = await make(1, { upto: "전달됨" }); await run(x, db => db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1 AND ended_at IS NULL", [x.items[0]!.line])); }
  { const x = await open(2), [i, j] = x.items as [h.Item, h.Item]; await deliver(x, await at(0.5), night); const sent = await sentAt(x);
    for (const [name, when] of [["-infinity", "-infinity"], ["전달보다 앞", await at(0.4)], ["1마이크로초 앞", await time.shift(sent, "-1 microsecond")], ["전달과 같은 시각", sent]] as const) await deny(name, x, early, db => r.end(db, i, when));
    await run(x, async db => r.end(db, i, await time.shift(sent, "1 microsecond"))); await check("전달보다 1마이크로초 뒤에 끝남", x, only(x, 0, 2));
    await again(x, await at(0.8), "성공"); await deny("앞선 전달과 마지막 전달 사이", x, early, async db => r.end(db, j, await at(0.6))); await run(x, async db => r.end(db, j, await at(0.9))); await check("다시 전달한 차수", x, only(x, 0, 2)); }
  { const second = await e.client("sellerorder_app"); for (const [label, o, code] of [["시각이 기다리기 전에 정해짐", {}, "23514"], ["차수를 먼저 잠금", { first: true }, ""], ["REPEATABLE READ", { isolation: "REPEATABLE READ" }, "40001"]] as const) {
      const x = await make(2, { upto: "전송중" }), got = await r.overlap(e.control, app, second, x, o); if (code === "23514") h.rejected(got.error, label, early); else if (code) assert.equal(got.error?.code, code, label); else { assert.ifError(got.error); assert.equal(got.value?.rowCount, 1, label); } await check(label, x, only(x, 0, 2)); } }
  { // 처음부터 끝난 줄. 미래면 거부하고, 지금이거나 지난 시각이면 받는다. 받은 줄은 전달해도 보낸 주문이 아니다.
    const x = await open(2), [, j] = x.items as [h.Item, h.Item]; await run(x, db => h.release(db, x, j));
    for (const [name, when] of [["1시간 뒤", "hour"], ...far]) await deny(`처음부터 끝난 줄 ${name}`, x, late, async db => r.endedLine(db, x, j, when === "hour" ? await time.shift(await h.now(db), "1 hour") : await ahead(db, when!)));
    for (const when of ["clock_timestamp()", "transaction_timestamp()", "clock_timestamp()-interval '1 day'", "'-infinity'::timestamptz"]) await run(x, async db => r.endedLine(db, x, j, (await h.one(db, `SELECT (${when})::text t`)).t as string));
    await run(x, async db => r.freeze(db, x, await h.now(db))); await run(x, db => h.delivered(db, x)); await check("처음부터 끝난 줄이 든 차수를 전달", x, only(x, 0, 1)); }
  ok("SR07 처음 끝내는 시각이 미래·infinity이거나 마지막 전달과 같거나 앞이면 23514, 1마이크로초 뒤면 통과. 처음부터 끝난 줄도 미래면 23514. 보내는 중에 겹친 종료도 전달보다 앞선 시각으로 저장되지 않음");

  // SR07 전달 시각. 지금보다 뒤이면 그 차수의 줄을 전혀 끝낼 수 없게 되므로 commit 때 거부한다.
  /** 전달이 이미 적힌 차수를 넣는다. 외래키가 맞도록 전달 시도와 사건도 함께 넣는다. */
  const planned = async (db: pg.Client, x: h.Batch, when: string) => { const batch = crypto.randomUUID(), event = crypto.randomUUID(), attempt = crypto.randomUUID();
    await insert(db, "purchase_orders", { id: batch, seller_id: x.seller, supplier_id: x.supplier, scheduled_at: new Date(Date.UTC(2026, 11, 20, 7)), channel_snapshot: "manual", mode_snapshot: "manual", template_revision: 0, send_idempotency_key: crypto.randomUUID(), state: "차수열림", delivered_at: when, delivery_evidence_event_id: event, delivery_attempt_id: attempt });
    await insert(db, "delivery_attempts", { id: attempt, seller_id: x.seller, batch_id: batch, channel: "portal", provider_app_ref: "합성", provider_event_id: crypto.randomUUID(), confirmation_kind: "webhook", confirmed_at: when });
    await insert(db, "state_events", { id: event, seller_id: x.seller, domain: "batch", batch_id: batch, transition_id: "TRN-PO-06", from_state: "전송중", to_state: "전달됨", actor_type: "system", occurred_at: when, recorded_at: when, policy_revision: "T277-194", correlation_id: crypto.randomUUID(), aggregate_version: 1 }); };
  { const x = await make(2, { upto: "전송중" }), fresh = await open(1);
    for (const [name, when] of far) { await deny(`전달 ${name}`, x, coming, async db => r.forced(db, x, await ahead(db, when))); await deny(`전달이 적힌 차수 넣기 ${name}`, fresh, coming, async db => planned(db, fresh, await ahead(db, when)));
      await deny(`recorded_at을 비운 전달 ${name}`, x, { constraint: "state_events_check1" }, async db => h.delivered(db, x, null, await ahead(db, when))); }
    // 정상 전달과 다시 전달. 시각은 같은 transaction의 DB 시각이고, transaction이 시작한 시각도 된다.
    await run(x, db => h.delivered(db, x)); for (const when of ["clock_timestamp()", "transaction_timestamp()"]) await run(x, async db => { const now = (await h.one(db, `SELECT ${when}::text t`)).t as string; await r.resend(db, x, now); await h.delivered(db, x, null, now); }); assert.equal(await state(x), "전달됨");
    await run(x, async db => { const now = await h.now(db); await r.resend(db, x, now); await h.fail(db, x, "post_failed"); }); await run(x, db => db.query("UPDATE purchase_orders SET delivered_at=delivered_at,updated_at=clock_timestamp() WHERE id=$1", [x.batch])); }
  { // 앱 시계가 조금 빨라 차수를 고칠 때는 미래이고 사건을 적을 때는 지난 전달. 바로 보면 새 규칙에만 걸리므로 commit 때 본다.
    const x = await make(1, { upto: "전송중" }), event = crypto.randomUUID();
    await run(x, async db => { const when = await time.shift(await h.now(db), "300 milliseconds"), attempt = await insert(db, "delivery_attempts", { seller_id: x.seller, batch_id: x.batch, channel: "portal", provider_app_ref: "합성", provider_event_id: crypto.randomUUID(), confirmation_kind: "webhook", confirmed_at: when });
      const b = await h.one(db, "UPDATE purchase_orders SET state='전달됨',version=version+1,delivered_at=$2,delivery_evidence_event_id=$3,delivery_attempt_id=$4 WHERE id=$1 RETURNING version,delivered_at>clock_timestamp() ahead", [x.batch, when, event, attempt]); assert.equal(b.ahead, true); await db.query("SELECT pg_sleep(0.35)");
      await insert(db, "state_events", { id: event, seller_id: x.seller, domain: "batch", batch_id: x.batch, transition_id: "TRN-PO-06", from_state: "전송중", to_state: "전달됨", actor_type: "system", occurred_at: when, policy_revision: "T277-194", correlation_id: crypto.randomUUID(), aggregate_version: b.version }); }); }
  { // 이미 저장된 미래 값. 같은 값을 둔 채 상태를 옮기는 것은 통과하고, 줄은 다시 전달해 시각을 바로잡은 뒤에 끝난다.
    const x = await make(2, { upto: "전달됨" }); await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE purchase_orders SET delivered_at='infinity' WHERE id=$1", [x.batch]); await root.query("UPDATE state_events SET occurred_at='infinity',recorded_at='infinity' WHERE id=(SELECT delivery_evidence_event_id FROM purchase_orders WHERE id=$1)", [x.batch]); await root.query("UPDATE delivery_attempts SET confirmed_at='infinity' WHERE id=(SELECT delivery_attempt_id FROM purchase_orders WHERE id=$1)", [x.batch]); await root.query("COMMIT");
    await deny("미래 전달의 줄을 지금 끝내기", x, early, async db => r.end(db, x.items[0]!, await h.now(db))); await run(x, async db => r.resend(db, x, await h.now(db))); await run(x, db => h.delivered(db, x)); await run(x, async db => r.end(db, x.items[0]!, await h.now(db))); }
  ok("SR07 전달 시각이 1초 뒤·2099년·infinity이면 UPDATE와 INSERT 모두 23514. 정상 전달, 다시 전달, 앱 시계가 조금 빠른 전달, 같은 값을 둔 상태 전이는 통과");

  // SR08 파기, 판매자 격리, 권한
  { const x = await make(2, { bare: true, upto: "전달됨" }); await run(x, async db => r.end(db, x.items[0]!, await h.now(db)));
    await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE order_items SET retention_base_at=now()-interval '6 years',record_purge_due_at=so_retention_five_years(now()-interval '6 years'),retention_basis='[]' WHERE id=ANY($1)", [x.items.map(i => i.item)]); await root.query("COMMIT");
    await root.query("BEGIN"); await templateContext(root, x, "sellerorder_owner"); for (const i of x.items) await root.query("SELECT so_purge_record_primitive('order_item',$1)", [i.item]); await flush(root); await root.query("COMMIT"); assert.equal(await count("po_lines WHERE batch_id=$1", [x.batch]), 0, "끝난 줄과 살아 있는 줄의 5년 파기"); }
  { const x = await make(1), y = await make(1), home = (await run2(x)).home; assert.deepEqual(await run(y, db => r.counts(db, x.seller, home)), {}, "남의 스냅샷은 보이지 않음");
    const mixed = await outcome(h.tx(app, y, async () => { const mine = await r.root(app, y); await insert(app, "read_snapshot_dispatch_items", { seller_id: y.seller, snapshot_id: mine, batch_id: x.batch, order_item_id: x.items[0]!.item }); }, "REPEATABLE READ")); h.rejected(mixed.error, "남의 차수를 내 스냅샷에", { code: "23503", message: "포함 상품주문 tenant 불일치" });
    const posing = await outcome(h.tx(app, y, () => insert(app, "read_snapshot_dispatch_items", { seller_id: x.seller, snapshot_id: home, batch_id: x.batch, order_item_id: x.items[0]!.item }), "REPEATABLE READ")); h.rejected(posing.error, "남의 판매자로", { code: "42501" });
    await run(y, async db => assert.equal((await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [x.items[0]!.line])).rowCount, 0));
    for (const [name, definer] of [["so_line_end_guard", false], ["so_line_end_time", true], ["so_batch_delivery_time", false], ["so_read_snapshot_remaining", true]]) assert.deepEqual(await h.one(root, "SELECT prosecdef d,proconfig::text c,pg_get_userbyid(proowner) o,has_function_privilege('sellerorder_app',oid,'EXECUTE') app FROM pg_proc WHERE proname=$1", [name]), { d: definer, c: '{"search_path=pg_catalog, public, pg_temp"}', o: "sellerorder_owner", app: false }, String(name)); }
  ok("SR08 5년 파기는 통과하고, 다른 판매자의 스냅샷과 줄은 보이지도 바뀌지도 않으며, 새 함수의 권한과 search_path가 정해진 대로임");

  // SR09 규칙을 하나씩 빼면 위 시험이 잡는 잘못이 저장된다.
  { const without = async (x: h.Batch, sql: string, go: Act, isolation = "READ COMMITTED") => { await root.query(`BEGIN ISOLATION LEVEL ${isolation}`); await root.query(sql); await templateContext(root, x); const got = await outcome((async () => { const v = await go(root); await flush(root); return v; })()); await root.query("ROLLBACK"); assert.ifError(got.error); return got.value; };
    const x = await make(1), x0 = await open(1); for (const a of [x, x0]) await run(a, async db => r.end(db, a.items[0]!, await h.now(db))); for (const [name, to] of change) await without(x, "DROP TRIGGER po_line_ended_once ON po_lines", db => db.query(`UPDATE po_lines SET ended_at=${to} WHERE id=$1`, [x.items[0]!.line])).catch(error => assert.fail(`고정을 뺐는데도 ${name} 거부: ${error}`));
    // 고정이 다른 열을 함께 바꾸는 UPDATE를 놓치는 변이. 위 SR07의 두 방법이 이것을 잡는다.
    const narrow = "DROP TRIGGER po_line_ended_once ON po_lines; CREATE TRIGGER po_line_ended_once BEFORE UPDATE ON po_lines FOR EACH ROW WHEN (OLD.ended_at IS NOT NULL AND NEW.ended_at IS DISTINCT FROM OLD.ended_at AND NEW.updated_at=OLD.updated_at) EXECUTE FUNCTION so_line_end_guard()";
    for (const [name, to] of change) for (const [way, sql] of ways(to).slice(1)) assert.equal(await without(x0, narrow, async db => (await db.query(sql, [x0.items[0]!.line])).rowCount), 1, `${name}${way}`);
    // 처음 끝내는 시각의 조건을 하나씩 뺀다.
    const source = (await h.one(root, "SELECT pg_get_functiondef('so_line_end_time()'::regprocedure) d")).d as string, part = (a: string, b: string) => { assert.equal(source.split(a).length, 2, a); return source.replace(a, () => b); };
    const v = await open(1); await deliver(v, await at(0.5), night); const sentV = await sentAt(v), earlier = await at(0.4), first = v.items[0]!;
    for (const [name, when] of far) await without(v, part("NEW.ended_at>clock_timestamp()", "false"), async db => r.end(db, first, await ahead(db, when))).catch(error => assert.fail(`미래 조건을 뺐는데도 ${name} 거부: ${error}`));
    for (const [label, sql, when] of [["전달 조건을 뺌", part("p.delivered_at>=NEW.ended_at", "false"), earlier], ["같은 시각을 받아 줌", part("p.delivered_at>=NEW.ended_at", "p.delivered_at>NEW.ended_at"), sentV], ["트리거를 뺌", "DROP TRIGGER zz_po_line_end_time ON po_lines", earlier]] as const) await without(v, sql, db => r.end(db, first, when)).catch(error => assert.fail(`${label}: ${error}`));
    // 차수를 잠그기 전에 보면(po_line_freeze보다 먼저 도는 BEFORE) 기다리는 사이 commit된 전달을 놓쳐 보낸 2건이 1건이 된다. 두 세션이라 잠시 바꿔 commit하고 되돌린다.
    { const second = await e.client("sellerorder_app"), q = await make(2, { upto: "전송중" }), trigger = (await h.one(root, "SELECT pg_get_triggerdef(oid) d FROM pg_trigger WHERE tgname='zz_po_line_end_time'")).d as string;
      await root.query(`${part("RETURN NULL", "RETURN NEW")}; DROP TRIGGER zz_po_line_end_time ON po_lines; ${trigger.replace("zz_po_line_end_time AFTER", "a_line_end_time BEFORE")}`);
      try { const got = await r.overlap(e.control, app, second, q); assert.ifError(got.error); await check("잠그기 전에 봄", q, only(q, 0, 1)); } finally { await root.query(`DROP TRIGGER a_line_end_time ON po_lines; ${source}; ${trigger}`); } }
    // INSERT의 트리거를 빼면 미래에 끝난 줄이 저장되고, 확정해 전달하면 보내지 않은 줄까지 보낸 주문으로 센다.
    { const q = await open(2), k = q.items[1]!; await run(q, db => h.release(db, q, k));
      for (const [name, when] of far) { const sent = await without(q, "DROP TRIGGER zz_po_line_end_time_insert ON po_lines", async db => { await r.endedLine(db, q, k, await ahead(db, when)); await r.freeze(db, q, await h.now(db)); await h.delivered(db, q); await db.query("SET LOCAL ROLE sellerorder_owner"); return (await r.original(db, q.seller))["합계"]![1]; }); assert.equal(sent, 2, `INSERT의 트리거를 뺌: ${name}`); } }
    // 전달 시각의 규칙을 뺀다. INSERT 쪽은 빼도 전달됨 사건의 검사가 거부하므로 거부하는 규칙만 달라진다.
    { const q = await make(1, { upto: "전송중" }); for (const [name, when] of far) await without(q, "DROP TRIGGER batch_delivery_time ON purchase_orders", async db => r.forced(db, q, await ahead(db, when))).catch(error => assert.fail(`전달 시각의 규칙을 뺐는데도 ${name} 거부: ${error}`));
      await assert.rejects(without(q, "DROP TRIGGER batch_delivery_time_insert ON purchase_orders", db => planned(db, q, "infinity")), /사건 대상\/버전 불일치/); }
    const y = await open(3), [i, j] = y.items as [h.Item, h.Item]; await run(y, db => exclude(db, y, j)); await deliver(y, await at(0.2), night); await run(y, async db => r.end(db, i, await at(0.3))); await again(y, await at(0.4), "실패");
    const stored = async (sql: string) => without(y, sql, async db => { const home = await r.root(db, y); await r.fill(db, y, home, true); return (await db.query("SELECT remaining v FROM read_snapshot_dispatch_items WHERE snapshot_id=$1 AND remaining IS NOT FALSE", [home])).rowCount; }, "REPEATABLE READ");
    const def = (await h.one(root, "SELECT pg_get_functiondef('so_read_snapshot_remaining()'::regprocedure) d")).d as string, swap = (from: string, to: string) => { assert.equal(def.split(from).length, 2, from); return def.replace(from, () => to); };
    assert.equal(await stored("SELECT 1"), 1, "그대로면 남은 주문 하나"); assert.equal(await stored(swap(" AND l.ended_at IS NULL", "")), 2, "끝난 줄 조건을 뺌"); assert.equal(await stored(swap("public.so_self_line_kept(NEW.seller_id,line)", "true")), 2, "제외 조건을 뺌"); assert.equal(await stored("DROP TRIGGER read_snapshot_remaining ON read_snapshot_dispatch_items"), 3, "모두 모름으로 남음");
    const wrong = async (db: pg.Client) => { const home = await r.root(db, y); await db.query("INSERT INTO read_snapshot_dispatches(seller_id,snapshot_id,batch_id,scheduled_at,batch_state,sent,delivered_at,delivery_attempt_id,delivery_event_id) SELECT seller_id,$2,id,scheduled_at,state,true,delivered_at,delivery_attempt_id,delivery_evidence_event_id FROM purchase_orders WHERE id=$1", [y.batch, home]); await member(db, y, home, i.item, { remaining: true }); };
    await without(y, swap("IF NEW.remaining<>kept THEN", "IF false THEN"), wrong, "REPEATABLE READ");
    // 조회에서 취소된 차수나 하루의 시작을 빼면 답이 달라진다.
    const z = await open(2); await run(z, async db => { await act(z, "PO-01")(db); await act(z, "PO-15")(db); }); const home = (await run2(z, true)).home, clause = " AND d.batch_state <> '취소됨' AS to_send"; assert.equal(r.counting.split(clause).length, 2);
    const loose = await run(z, db => db.query(r.counting.replace(clause, " AS to_send"), [z.seller, home])); assert.equal(Number(loose.rows.at(-1).remaining_orders), 2, "취소된 차수를 빼지 않으면 남은 주문이 생김");
    const w = await open(2); await deliver(w, yesterday, eve); await again(w, await at(0.2), "실패"); const kept = (await run2(w)).home, from = "d.delivered_at >= b.day_from AND "; assert.equal(r.counting.split(from).length, 2); assert.equal(Number((await run(w, db => db.query(r.counting.replace(from, ""), [w.seller, kept]))).rows.at(-1).sent_today_orders), 2, "하루의 시작을 보지 않으면 어제 것도 셈"); }
  ok("SR09 규칙 열다섯 곳을 하나씩 빼거나 바꾸면 잘못이 저장되거나 수가 달라짐");

  // SR10 DB가 막지 않는 것(DB.md §24.12의 표). 바뀌면 문서도 고친다.
  { // 전달 뒤와 지금 사이의 틀린 시각, 전달되지 않은 차수의 지난 시각은 가리지 못한다.
    const x = await open(2); await deliver(x, await at(0.3), night); await run(x, async db => r.end(db, x.items[0]!, await at(0.4))); await check("전달 뒤의 아무 시각", x, only(x, 0, 2));
    for (const when of ["-infinity", yesterday]) { const w = await open(2); await run(w, db => r.end(db, w.items[0]!, when)); await check(`전달되지 않은 차수 ${when}`, w, only(w, 1, 0)); }
    // 전달한 뒤 제외 기록을 더하면 원본에서 세는 오늘 보낸 수가 준다. 이미 저장한 스냅샷은 그대로다.
    const z = await open(2); await deliver(z, await at(0.5), night); const home = await check("제외를 더하기 전", z, only(z, 0, 2)); await run(z, db => exclude(db, z, z.items[0]!)); assert.deepEqual((await run2(z)).source, only(z, 0, 1), "전달 뒤의 제외"); assert.deepEqual(await run(z, db => r.counts(db, z.seller, home)), only(z, 0, 2), "이미 저장한 스냅샷은 그대로");
    // 오늘 전달한 뒤 어제 시각의 성공을 다시 적으면 사건으로는 오늘 2건, delivered_at을 보는 조회로는 0건이다.
    const v = await open(2); await deliver(v, await at(0.5), night); await again(v, yesterday, "성공"); const s = await run2(v); assert.deepEqual([s.source[v.batch], s.source["합계"]], [[0, 2], [0, 2]], "사건으로 센 수"); assert.deepEqual(s.stored["합계"], [0, 0], "스냅샷 조회");
    const y = await open(1), i = y.items[0]!; await run(y, async db => { await h.release(db, y, i); await h.assign(db, y, i, y.batch, y.supplier); }); await run(y, async db => insert(db, "po_lines", { seller_id: y.seller, batch_id: y.batch, fulfillment_id: i.run, order_item_id: i.item, product_snapshot: "상품", option_snapshot: "옵션", sku_snapshot: [], quantity: 1, supplier_id: y.supplier, ended_at: await h.now(db) })); assert.equal(await count("po_lines WHERE batch_id=$1", [y.batch]), 3); await check("처음부터 끝난 줄은 남은 줄이 아님", y, only(y, 1, 0));
    await deny("앱의 줄 삭제", y, { code: "42501" }, db => db.query("DELETE FROM po_lines WHERE id=$1", [i.line])); await deny("확정한 차수에 끝난 줄 넣기", x, { by: "so_freeze_guard" }, async db => insert(db, "po_lines", { seller_id: x.seller, batch_id: x.batch, fulfillment_id: x.items[0]!.run, order_item_id: x.items[0]!.item, product_snapshot: "상품", option_snapshot: "옵션", sku_snapshot: [], quantity: 1, supplier_id: x.supplier, ended_at: await h.now(db) })); }
  ok("SR10 막지 않는 것: 전달 뒤와 지금 사이의 틀린 종료 시각, 전달 뒤의 제외 기록, 오늘 전달한 뒤 적은 어제의 성공, 확정 전 차수의 처음부터 끝난 줄. 줄 삭제는 42501");
  process.stdout.write(`통과 남은 주문과 끝난 줄 ${t.total()}건\n`);
} finally { await t.e.close(); }
