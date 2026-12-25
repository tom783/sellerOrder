import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type pg from "pg";
import { id } from "./g11-fixture.ts";
import { ALL, one, stage, type Placed, type Who } from "./dispatch-calendar-fixture.ts";

// T277-255 "발주 준비 안 됨"과 "발주 시각이 없어 기다리는 주문"을 상품마다 한 번만 세는지(DB.md §22.6·§27.14, R373·R429). 격리 PG17 전용.
// 식은 문서에서 읽어 그대로 돌린다. 기대값은 모두 여기에 적고 식이나 대역에서 가져오지 않는다.
const t = await stage("schedulecount"), { db, app, a, b, same, insert, flush } = t;
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
const parts = contract.split("<!-- sql:preparation -->\n```sql\n"); assert.equal(parts.length, 2);
const written = parts[1]!.split("\n```")[0]!;
type Verdict = { missing: boolean; elsewhere: boolean; counted: boolean };
async function judge(options: string[], waiting: string[], source = written, c: pg.Client = db, seller = a.seller) {
  const values: Record<string, unknown> = { seller, on_sale_options: options, waiting_items: waiting }, used: string[] = [];
  const { rows } = await c.query(source.replace(/(?<!:):([a-z_]+)/g, (_, key: string) => { assert(key in values, key); if (!used.includes(key)) used.push(key); return `$${used.indexOf(key) + 1}`; }), used.map(k => values[k]));
  // 시험의 상품은 구성 SKU가 없다. 여기서는 발주 시각 칸만으로 한 건이 되는지 본다.
  return new Map(rows.map(r => [r.option_id as string, { missing: r.schedule_missing, elsewhere: r.schedule_counted_elsewhere, counted: !r.excluded && r.schedule_missing && !r.schedule_counted_elsewhere } as Verdict]));
}
/** 서버의 대역: 열린 할 일마다 지금의 대상 주문을 구해 합친다. 조건은 dispatch-calendar-ref.sql의 so_missing_dispatch_items 하나로 정한다. */
const waitingItems = async (c: pg.Client = db) => (await c.query("SELECT DISTINCT i.order_item_id FROM exceptions e CROSS JOIN LATERAL so_missing_dispatch_items(e.cause_id,clock_timestamp()) i WHERE e.seller_id=so_seller_id() AND e.kind='dispatch_time_missing' AND e.state NOT IN ('해결됨','자동해소됨')")).rows.map(r => r.order_item_id as string);
const seller = { seller_id: a.seller! }, OFF: [string, number, boolean] = ["17:00", ALL, false], ON: [string, number] = ["16:00", ALL];
type Goods = { product: string; option: string };
/** 공급처. on은 켜진 16:00, off는 정했다가 모두 끔, never는 정한 적 없음. */
async function vendor(state: "on" | "off" | "never", who: Who = a) { const s = await t.supplier(db, "supplier", who); if (state !== "never") await t.hours(db, { supplier_id: s }, [state === "on" ? ON : ["16:00", ALL, false]], who); return s; }
/** 상품. off는 따로 정한 시각을 모두 끔, on은 따로 정한 시각이 켜짐, same은 공급처와 같게. */
async function goods(s: string, own: "off" | "on" | "same", who: Who = a): Promise<Goods> {
  const g = await t.option(db, s, who); if (own !== "same") { const h = await t.hours(db, { product_id: g.product }, [own === "off" ? OFF : ["15:00", ALL]], who); await db.query("UPDATE products SET default_schedule_id=$1 WHERE id=$2", [h, g.product]); } return g;
}
const task = async (s: string, items: Placed[], who: Who = a) => { const e = await insert(db, "exceptions", { seller_id: who.seller, kind: "dispatch_time_missing", cause_domain: "supplier", cause_id: s, category: "발주", immediate_action: false, state: "열림" }); for (const i of items) await target(e, i, who); return e; };
const target = (e: string, i: Placed, who: Who = a) => insert(db, "exception_targets", { seller_id: who.seller, exception_id: e, order_item_id: i.item });
const order = (s: string, g: Goods, who: Who = a) => t.order(db, s, null, g.option, null, who);
/** 정상 문장으로 만들기 긴 모습은 trigger를 끄고 결과만 넣는다. */
async function forced(run: () => Promise<unknown>) { await flush(db); await db.query("RESET ROLE; SET LOCAL session_replication_role=replica"); await run(); await db.query("SET LOCAL session_replication_role=origin"); await t.as("app"); }
const close = async (e: string) => { const at = await one(db, "SELECT clock_timestamp()::text"); await t.move(db, e, "EXC-04", `,resolved_at='${at}'`, { occurred_at: at }); };

try {
  await t.begin(db, a, "REPEATABLE READ");
  // SN01: 사례를 모두 함께 두고 한 번에 판정한다. 값은 schedule_counted_elsewhere다.
  type Cell = [elsewhere: boolean, counted: boolean];
  const cases = new Map<string, { option: string; expected: boolean; counted?: boolean }>(), put = (name: string, g: Goods | string, expected: boolean, counted?: boolean) => { assert(!cases.has(name)); cases.set(name, { option: typeof g === "string" ? g : g.option, expected, counted }); };
  {
    const s = await vendor("on"), p = await goods(s, "off"), q = await goods(s, "off"), own = await goods(s, "on"), follow = await goods(s, "same");
    const twin = await insert(db, "sale_options", { ...seller, product_id: p.product, name: "P의 다른 옵션" }); await task(s, [await order(s, p)]);
    put("사례의 P", p, true, false); put("사례의 Q", q, false, true); put("P의 다른 옵션", twin, true, false); put("따로 정한 시각이 켜진 상품", own, false, false); put("공급처와 같게", follow, false, false);
  }
  // R429의 표. P와 Q는 따로 정한 시각을 모두 끔, R과 S는 "공급처와 같게". 값은 [열의 값, 발주 준비 안 됨으로 셈]이다. 공급처가 켜져 있을 때 R의 주문은 "1년 안에 없음"으로 기다린다.
  const X: Cell = [true, false], O: Cell = [false, true], idle: Cell = [false, false];
  const table: ["on" | "never" | "off", string, "P" | "R" | "PR", [P: Cell, Q: Cell, R: Cell, S: Cell]][] = [
    ["never", "정한 적 없음", "P", [X, O, O, O]], ["never", "정한 적 없음", "R", [O, O, X, X]], ["never", "정한 적 없음", "PR", [X, O, X, X]],
    ["on", "켜짐", "P", [X, O, idle, idle]], ["on", "켜짐", "R", [O, O, X, X]], ["on", "켜짐", "PR", [X, O, X, X]],
    ["off", "모두 끔", "P", [X, X, X, X]], ["off", "모두 끔", "R", [X, X, X, X]], ["off", "모두 끔", "PR", [X, X, X, X]],
  ];
  for (const [state, label, waits, wanted] of table) {
    const s = await vendor(state), four = [await goods(s, "off"), await goods(s, "off"), await goods(s, "same"), await goods(s, "same")] as const; if (state === "on" && waits !== "P") await t.rest(db, s, 0, 400);
    await task(s, [...(waits.includes("P") ? [await order(s, four[0])] : []), ...(waits.includes("R") ? [await order(s, four[2])] : [])]); for (const [n, k] of ["P", "Q", "R", "S"].entries()) put(`${label}, ${waits} 대기: ${k}`, four[n]!, ...wanted[n]!);
  }
  { // 정한 적 없음: 한 상품의 "공급처와 같게" 옵션은 같은 상품의 모두 끈 옵션이 기다려도 상품으로 본다
    const s = await vendor("never"), g = await goods(s, "same"), h = await t.hours(db, { product_id: g.product }, [OFF]), second = await insert(db, "sale_options", { ...seller, product_id: g.product, name: "모두 끈 옵션", schedule_override_id: h });
    await task(s, [await order(s, { ...g, option: second })]); put("정한 적 없음, 같은 상품의 다른 옵션이 대기: 공급처와 같게", g, true);
  }
  { // 한 상품의 두 옵션이 서로 다른 시각을 모두 껐다. 할 일의 줄은 상품을 가리키므로 상품으로 본다
    const s = await vendor("on"), g = await goods(s, "off"), h = await t.hours(db, { product_id: g.product }, [["18:00", ALL, false]]), second = await insert(db, "sale_options", { ...seller, product_id: g.product, name: "따로 끈 옵션", schedule_override_id: h });
    await task(s, [await order(s, g)]); put("두 옵션: 기다리는 옵션", g, true); put("두 옵션: 다른 시각을 끈 옵션", second, true);
  }
  { // 끝난 줄만 켜져 있으면 모두 끈 것과 같다
    const s = await t.supplier(), h = await t.hours(db, { supplier_id: s }, [ON]), p = await goods(s, "off"), q = await goods(s, "off"); await task(s, [await order(s, p)]); await t.retire(db, "schedule_slots", "schedule_id=$1", [h]); put("지운 줄만 켜짐: Q", q, true);
  }
  { // 자체 출고는 내 발주 시각을 쓴다
    const s = await t.supplier(db, "self"); await t.hours(db, { workplace: true }, [ON]); const p = await goods(s, "off"), q = await goods(s, "off"); await task(s, [await order(s, p)]); put("자체 출고: P", p, true); put("자체 출고: Q", q, false);
  }
  { // 긴급이 된 할 일도 열린 것이다
    const s = await vendor("on"), p = await goods(s, "off"); await t.move(db, await task(s, [await order(s, p)]), "EXC-05"); put("긴급인 할 일: P", p, true);
  }
  // 모두 끈 공급처의 할 일을 판매자가 보고 있거나 미뤘어도 열린 것이다. 기다리는 주문이 없는 Q로 보아, 할 일이 열렸는지만으로 값이 정해지게 한다
  for (const [state, name, set] of [["담당중", "EXC-01", ""], ["미룸", "EXC-08", ",snoozed_until=clock_timestamp()+interval '1 hour'"]] as const) {
    const s = await vendor("off"), p = await goods(s, "off"), q = await goods(s, "off"), e = await task(s, [await order(s, p)]); await t.move(db, e, name, set);
    assert.equal(await one(db, "SELECT state FROM exceptions WHERE id=$1", [e]), state); put(`모두 끔, 할 일이 ${state}: Q`, q, true, false);
  }
  { // 공급처가 없는 "공급처와 같게" 옵션. 다른 공급처에서 "공급처와 같게"인 주문이 기다려도 여기서 세지 않는다. 견줄 공급처가 NULL이라 바깥 coalesce가 없으면 값도 NULL이다
    const s = await vendor("never"), g = await goods(s, "same"), lone = await goods(s, "same"); await task(s, [await order(s, g)]); await db.query("UPDATE products SET default_supplier_id=NULL WHERE id=$1", [lone.product]);
    put("공급처가 없는 옵션", lone, false, true);
  }
  { // 할 일은 Z 때문에 열려 있다. 대상 행에는 남았지만 지금은 기다리지 않는 주문의 상품은 빼지 않는다
    const s = await vendor("on"), z = await goods(s, "off"), e = await task(s, [await order(s, z)]); put("Z", z, true);
    const left = async (name: string, expected: boolean, change: (i: Placed, g: Goods) => Promise<unknown>) => { const g = await goods(s, "off"), i = await order(s, g); await target(e, i); await change(i, g); put(name, g, expected); };
    const cancel = (state: string) => (i: Placed) => forced(() => insert(db, "claims", { ...seller, order_item_id: i.item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind: "cancel", external_status_raw: "합성", observed_at: new Date(), cancel_state: state }));
    await left("보류", false, i => t.move(db, i.run, "ORD-05")); await left("연결 안 됨", false, i => forced(() => db.query("UPDATE fulfillment_runs SET state='매칭필요' WHERE id=$1", [i.run]))); await left("끝난 이행", false, i => forced(() => db.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [i.run])));
    for (const state of ["감지됨", "출고확인중", "판매자전달대기"]) await left(`취소 ${state}`, false, cancel(state)); for (const state of ["취소거부됨", "고객철회됨"]) await left(`취소 ${state}`, true, cancel(state));
    await left("발주서에 실림", false, async i => { await t.assign(db, s, await t.open(db, s, t.kst(3, "03:00")), i); });
    const batch = await t.open(db, s, t.kst(3, "04:00")); await left("빈 칸", false, i => forced(() => insert(db, "po_exclusions", { ...seller, batch_id: batch, order_item_id: i.item, reason: "양식 필수 칸 비어 있음", checked_at: new Date() })));
    for (const kind of ["supply_out_of_stock", "supply_reconfirm", "supply_unlinked"]) await left(`거래처 상품 ${kind}`, false, (_, g) => forced(() => insert(db, "exceptions", { ...seller, kind, cause_domain: "sale_option", cause_id: g.option, category: "발주", immediate_action: false, state: "담당중" })));
  }
  { // 모두 끈 공급처의 할 일이 닫혔다
    const s = await vendor("off"), p = await goods(s, "off"), i = await order(s, p), e = await task(s, [i]); await t.move(db, i.run, "ORD-05"); await close(e); put("모두 끔, 할 일이 닫힘", p, false);
  }
  // 상품의 지금 공급처와 기다리는 주문의 공급처가 다르다(대체 공급처를 고른 주문, 옛 공급처에 두는 주문).
  for (const [from, to, expected] of [["on", "on", true], ["off", "on", true], ["never", "never", true], ["on", "off", false]] as const) {
    const at = await vendor(from), now = await vendor(to), p = await goods(at, "off"), q = await goods(now, "off"); await task(at, [await order(at, p)]); await db.query("UPDATE products SET default_supplier_id=$2 WHERE id=$1", [p.product, now]);
    put(`주문은 다른 공급처(${from}), 지금 공급처(${to}): P`, p, expected); put(`주문은 다른 공급처(${from}), 지금 공급처(${to}): Q`, q, false);
  }
  for (const to of ["never", "on"] as const) { // "공급처와 같게"인 상품의 주문이 정한 적 없는 옛 공급처에 남았다
    const at = await vendor("never"), now = await vendor(to), g = await goods(at, "same"), mate = await goods(at, "same"); await task(at, [await order(at, g)]); await db.query("UPDATE products SET default_supplier_id=$2 WHERE id=$1", [g.product, now]);
    put(`같게인 상품의 주문이 옛 공급처에, 지금 공급처(${to})`, g, false, to === "never"); put(`옛 공급처의 다른 같게인 상품(${to})`, mate, true, false);
  }
  { // 같은 상품주문의 앞 이행은 끝났고 새 이행이 다른 공급처에서 기다린다. 끝난 이행의 공급처는 보지 않는다
    const past = await vendor("never"), s = await vendor("never"), mate = await goods(past, "same"), g = await goods(s, "same"), i = await order(s, g); await task(s, [i]);
    await forced(() => insert(db, "fulfillment_runs", { ...seller, order_item_id: i.item, supplier_id: past, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "이행중단", ended_at: new Date() })); put("끝난 앞 이행의 공급처: 공급처와 같게", mate, false, true);
  }
  { // 한 주문에 상품이 여럿: 상품주문마다 본다. 시각이 있는 상품의 상품주문은 발주서에 실린다
    const s = await vendor("on"), p = await goods(s, "off"), q = await goods(s, "off"), own = await goods(s, "on"), lines = [await order(s, p), await order(s, q)], placed = await order(s, own); await t.assign(db, s, await t.open(db, s, t.kst(3, "15:00")), placed);
    assert.equal(await one(db, "SELECT count(DISTINCT order_id)::int FROM order_items WHERE id=ANY($1)", [[...lines, placed].map(x => x.item)]), 1); await task(s, lines); put("한 주문의 P", p, true); put("한 주문의 Q", q, true); put("한 주문의 실린 상품", own, false);
  }
  { // 1년 안에 없음: 공급처와 같게인 상품이 쉬는 날 때문에 기다린다. 따로 정한 시각을 모두 끈 Q는 따로 센다
    const s = await vendor("on"), follow = await goods(s, "same"), h = await t.hours(db, { product_id: follow.product }, [OFF]), second = await insert(db, "sale_options", { ...seller, product_id: follow.product, name: "모두 끈 옵션", schedule_override_id: h });
    await t.rest(db, s, 0, 400); await task(s, [await order(s, follow)]); put("1년 안에 없음: 같은 상품의 모두 끈 옵션", second, true);
  }
  { // 다른 판매자의 할 일이 이 공급처를 가리키는, 정상 문장으로는 생기지 않는 자료
    const s = await vendor("off"), p = await goods(s, "off"); await forced(() => insert(db, "exceptions", { seller_id: b.seller, kind: "dispatch_time_missing", cause_domain: "supplier", cause_id: s, category: "발주", immediate_action: false, state: "열림" })); put("다른 판매자의 할 일", p, false);
  }
  const options = [...cases.values()].map(x => x.option), listed0 = await waitingItems();
  const differs = async (source = written, waiting = listed0) => { const got = await judge(options, waiting, source); assert.equal(got.size, options.length); return [...cases].filter(([, x]) => got.get(x.option)!.elsewhere !== x.expected).map(([name]) => name); };
  const verdicts = await judge(options, listed0); same("SN01 발주 준비 안 됨으로 세는지", [], [...cases].filter(([, x]) => x.counted !== undefined && verdicts.get(x.option)!.counted !== x.counted).map(([name]) => name));
  same("SN01 앱 역할의 판정", [], await differs()); await db.query("RESET ROLE"); same("SN01 superuser의 판정(RLS 없이도 같음)", [], await differs());
  process.stdout.write(`통과 SN01 공급처의 세 모습, 상품의 세 모습, 기다리지 않게 된 까닭마다의 판정 ${cases.size}칸\n`);

  // SN02: 조건을 하나씩 빼거나 바꾼다. 바뀌는 사례가 적은 것과 꼭 같아야 한다. superuser로 돌려 RLS가 대신 막지 않게 한다.
  const cancels = ["취소 감지됨", "취소 출고확인중", "취소 판매자전달대기"], supplies = ["거래처 상품 supply_out_of_stock", "거래처 상품 supply_reconfirm", "거래처 상품 supply_unlinked"];
  const gone = ["보류", "연결 안 됨", "끝난 이행", ...cancels, "발주서에 실림", "빈 칸", ...supplies], other = (from: string, to: string, who: string) => `주문은 다른 공급처(${from}), 지금 공급처(${to}): ${who}`;
  // 따로 끈 상품이 상품마다 참인 사례와 거짓인 사례, "공급처와 같게"가 참인 사례와 거짓인 사례
  const ownTrue = ["사례의 P", "P의 다른 옵션", "두 옵션: 기다리는 옵션", "두 옵션: 다른 시각을 끈 옵션", "자체 출고: P", "긴급인 할 일: P", "Z", "취소 취소거부됨", "취소 고객철회됨", other("on", "on", "P"), other("off", "on", "P"), other("never", "never", "P"), "한 주문의 P", "한 주문의 Q", "1년 안에 없음: 같은 상품의 모두 끈 옵션", "정한 적 없음, P 대기: P", "정한 적 없음, PR 대기: P", "켜짐, P 대기: P", "켜짐, PR 대기: P"];
  const ownQ = ["정한 적 없음, P 대기: Q", "정한 적 없음, R 대기: P", "정한 적 없음, R 대기: Q", "정한 적 없음, PR 대기: Q", "켜짐, P 대기: Q", "켜짐, R 대기: P", "켜짐, R 대기: Q", "켜짐, PR 대기: Q"];
  const ownFalse = ["사례의 Q", "따로 정한 시각이 켜진 상품", "자체 출고: Q", "한 주문의 실린 상품", ...gone, ...ownQ], rest = [other("on", "on", "Q"), other("off", "on", "Q"), other("never", "never", "Q")];
  const mates = ["정한 적 없음, R 대기: S", "정한 적 없음, PR 대기: S", "켜짐, R 대기: S", "켜짐, PR 대기: S", "옛 공급처의 다른 같게인 상품(never)", "옛 공급처의 다른 같게인 상품(on)"], followAlone = ["공급처와 같게", "정한 적 없음, P 대기: R", "정한 적 없음, P 대기: S", "켜짐, P 대기: R", "켜짐, P 대기: S"];
  const moved = ["같게인 상품의 주문이 옛 공급처에, 지금 공급처(never)", "같게인 상품의 주문이 옛 공급처에, 지금 공급처(on)"], sameProduct = "정한 적 없음, 같은 상품의 다른 옵션이 대기: 공급처와 같게";
  const retired = "지운 줄만 켜짐: Q", back = other("on", "off", "P");
  const offOther = ["모두 끔, P 대기: Q", "모두 끔, P 대기: R", "모두 끔, P 대기: S", "모두 끔, R 대기: P", "모두 끔, R 대기: Q", "모두 끔, PR 대기: Q", "모두 끔, 할 일이 담당중: Q", "모두 끔, 할 일이 미룸: Q"];
  const allOff = "WHEN d.schedule_id IS NOT NULL\n              AND NOT EXISTS", one1 = "(t.supplier_id, t.product_id) IN (SELECT supplier_id, product_id FROM waiting)", two = "\n              OR t.supplier_id IN (SELECT supplier_id FROM waiting WHERE follows)", product = "t.product_id IN (SELECT product_id FROM waiting)";
  const closed = " AND w.state NOT IN ('해결됨', '자동해소됨')", guarded = written.slice(written.indexOf("coalesce(CASE"), written.indexOf(" AS schedule_counted_elsewhere")); assert(guarded.startsWith("coalesce(CASE") && guarded.endsWith("END, false)"), "바깥 coalesce의 위치");
  const byOption = "\n         WHEN t.schedule_id IS NOT NULL THEN t.product_id IN (SELECT product_id FROM waiting)";
  const mutants: [label: string, from: string, to: string, changed: string[]][] = [
    ["언제나 공급처마다 봄(고치기 전의 식)", allOff, "WHEN true OR NOT EXISTS", [...ownFalse, ...followAlone, other("on", "on", "P"), other("off", "on", "P"), other("never", "never", "P")]],
    ["정한 적 없음을 모두 끔으로 봄", "d.schedule_id IS NOT NULL\n              AND ", "", [...ownQ.filter(x => x.startsWith("정한")), "정한 적 없음, P 대기: R", "정한 적 없음, P 대기: S", other("never", "never", "P")]],
    ["모두 끔을 따로 보지 않음", allOff, "WHEN false AND NOT EXISTS", [...offOther, retired, back]],
    ["공급처의 꺼진 줄도 켜진 것으로 봄", "z.enabled AND ", "", [...offOther, back]],
    ["공급처의 지운 줄도 켜진 것으로 봄", " AND z.retired_at IS NULL", "", [retired]],
    ["다른 공급처의 켜진 줄까지 봄", " AND z.schedule_id = d.schedule_id", "", [...offOther, retired, back]],
    ["따로 끈 상품을 상품으로 좁히지 않음", product, "true", [...ownFalse, ...rest]],
    ["(1)을 뺌: 따로 끈 상품", product, "false", ownTrue],
    ["(1)을 뺌: 공급처와 같게", `${one1}\n              OR `, "", [sameProduct]],
    ["(1)의 공급처와 같게에서 공급처를 견주지 않음", one1, product, moved],
    ["(2)를 뺌", two, "", mates],
    ["(2)에서 대상 주문의 '공급처와 같게'를 뺌", " WHERE follows", "", followAlone],
    ["(2)에서 옵션의 '공급처와 같게'를 뺌", byOption, "", [...ownQ.filter(x => x.includes("R 대기")), other("on", "on", "P"), other("off", "on", "P"), other("never", "never", "P")]],
    ["기다리는 주문의 끝난 이행까지 봄", " AND r.ended_at IS NULL", "", ["끝난 앞 이행의 공급처: 공급처와 같게"]],
    ["공급처의 할 일이 끝났는지 보지 않음", closed, "", ["모두 끔, 할 일이 닫힘"]],
    ["담당중인 할 일을 닫힌 것으로 봄", closed, " AND w.state NOT IN ('해결됨', '자동해소됨', '담당중')", ["모두 끔, 할 일이 담당중: Q"]],
    ["미룬 할 일을 닫힌 것으로 봄", closed, " AND w.state NOT IN ('해결됨', '자동해소됨', '미룸')", ["모두 끔, 할 일이 미룸: Q"]],
    ["바깥 coalesce를 뺌(NULL이 그대로 나옴)", guarded, guarded.slice("coalesce(".length, -", false)".length), ["공급처가 없는 옵션"]],
    ["할 일의 공급처", "\n                 AND w.cause_id = t.supplier_id", "", ["모두 끔, 할 일이 닫힘", back, other("on", "off", "Q"), "다른 판매자의 할 일"]],
    ["할 일의 판매자", "w.seller_id = :seller AND ", "", ["다른 판매자의 할 일"]],
  ];
  const report = (label: string, got: string[], changed: string[]) => { assert.deepEqual(got.toSorted(), changed.toSorted(), `변이 ${label}`); assert(got.length > 0); process.stdout.write(`변이 ${label}: ${got.length}칸이 바뀜\n`); };
  // 바꿀 곳이 본문에 꼭 하나 있고 바꾼 식이 정말 다른지 먼저 모두 본다. 맞지 않은 변이는 식을 그대로 두고 통과한 척한다.
  for (const [label, from, to] of mutants) { assert.equal(written.split(from).length, 2, `변이 위치 하나 필요: ${label}`); assert.notEqual(written.replace(from, () => to), written, `변이가 식을 바꾸지 않음: ${label}`); }
  for (const [label, from, to, changed] of mutants) report(label, await differs(written.replace(from, () => to)), changed);
  // 목록을 잘못 구한 서버. 대상 행을 그대로 쓰거나 실을 수 있는 주문의 조건(§27.6)을 하나 빠뜨리면 기다리지 않는 상품까지 빠진다. 끝난 이행은 식의 ended_at 조건이 한 번 더 거른다.
  const targets = (await db.query("SELECT DISTINCT g.order_item_id FROM exceptions e JOIN exception_targets g ON g.exception_id=e.id WHERE e.seller_id=$1 AND e.kind='dispatch_time_missing' AND e.state NOT IN ('해결됨','자동해소됨')", [a.seller])).rows.map(r => r.order_item_id as string);
  report("대상 행의 주문을 그대로 넣음", await differs(written, targets), gone.filter(x => x !== "끝난 이행"));
  const conditions: [label: string, name: string, from: string, to: string, changed: string[]][] = [
    ["이행의 상태", "so_unplaced_orders", " AND f.state='발주대기'", "", ["보류", "연결 안 됨"]], 
    ["배정", "so_unplaced_orders", "a.order_item_id=f.order_item_id", "false", ["발주서에 실림"]], ["취소", "so_unplaced_orders", "c.order_item_id=f.order_item_id", "false", cancels],
    ["빈 칸", "so_unplaced_orders", "e.order_item_id=f.order_item_id", "false", ["빈 칸"]], ["거래처 상품", "so_unplaced_orders", "AND NOT so_supply_stopped(f.order_item_id)", "", supplies],
  ];
  for (const [label, name, from, to, changed] of conditions) report(`대상 주문의 ${label}`, await differs(written, await t.mutant(name, from, to, () => waitingItems())), changed);
  await t.as("app"); process.stdout.write(`통과 SN02 변이 ${mutants.length + 1 + conditions.length}종은 적은 사례만 바꿈\n`);

  // SN03: 때가 바뀌면 다시 센다. 할 일은 서버의 대역이 §27.14대로 다시 센다. 기다리는 주문이 있는 상품은 할 일의 줄에만 있다. 시각 하나로 함께 풀려 뺀 다른 상품은 어느 줄에도 나오지 않는다.
  const s = await vendor("on"), P = await goods(s, "off"), Q = await goods(s, "off"), openTask = () => one(db, "SELECT id FROM exceptions WHERE kind='dispatch_time_missing' AND cause_id=$1 AND state NOT IN ('해결됨','자동해소됨')", [s]) as Promise<string | null>;
  const listed = async () => (await db.query("SELECT order_item_id,product_id FROM so_missing_dispatch_items($1,clock_timestamp())", [s])).rows as { order_item_id: string; product_id: string }[];
  async function recount() {
    const items = await listed(); let e = await openTask(); if (items.length === 0) { if (e) await close(e); return; } e ??= await task(s, []);
    await db.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) SELECT so_seller_id(),$1,x FROM unnest($2::uuid[]) x WHERE NOT EXISTS(SELECT 1 FROM exception_targets g WHERE g.exception_id=$1 AND g.order_item_id=x)", [e, items.map(x => x.order_item_id)]);
  }
  const scheduleOf = (g: Goods) => one(db, "SELECT default_schedule_id FROM products WHERE id=$1", [g.product]) as Promise<string>;
  /** [P가 할 일의 줄에 있음, Q가 할 일의 줄에 있음, P를 발주 준비 안 됨으로 셈, Q를 발주 준비 안 됨으로 셈] */
  async function seen(name: string, expected: [boolean, boolean, boolean, boolean]) {
    await recount(); await flush(db); const line = (await openTask()) ? (await listed()).map(x => x.product_id) : [], v = await judge([P.option, Q.option], await waitingItems()); same(`SN03 ${name}`, expected, [line.includes(P.product), line.includes(Q.product), v.get(P.option)!.counted, v.get(Q.option)!.counted]); return v;
  }
  const trial = async (run: () => Promise<unknown>) => { await db.query("SAVEPOINT step"); await run(); await db.query("ROLLBACK TO SAVEPOINT step; RELEASE SAVEPOINT step"); };
  await seen("기다리는 주문이 없음", [false, false, true, true]); const waits = await order(s, P);
  const first = await seen("P에만 기다리는 주문", [true, false, false, true]); same("SN03 값 그대로", [true, true, true, false], [first.get(P.option)!.missing, first.get(P.option)!.elsewhere, first.get(Q.option)!.missing, first.get(Q.option)!.elsewhere]);
  await trial(async () => { await t.save(db, s, () => scheduleOf(P).then(h => t.enable(db, h, true))); await seen("P의 시각을 켬: 주문이 실리고 할 일이 닫힘", [false, false, false, true]); });
  await trial(async () => { await t.save(db, s, () => scheduleOf(Q).then(h => t.enable(db, h, true))); await seen("Q의 시각을 켬", [true, false, false, false]); });
  await trial(async () => { await t.move(db, waits.run, "ORD-05"); await seen("P의 주문이 보류되어 할 일이 닫힘", [false, false, true, true]); await t.move(db, waits.run, "ORD-06"); await seen("보류가 풀려 다시 열림", [true, false, false, true]); });
  await trial(async () => { await order(s, Q); await seen("Q에도 주문이 옴", [true, true, false, false]); await t.move(db, waits.run, "ORD-05"); await seen("기다리는 주문이 P에서 Q로 바뀜. P는 대상 행에만 남음", [false, true, true, false]); });
  await trial(async () => {
    const h = await one(db, "SELECT id FROM product_schedules WHERE supplier_id=$1", [s]) as string; await t.save(db, s, () => t.enable(db, h, false)); const v = await seen("공급처의 시각을 모두 끔: 공급처 단위", [true, false, false, false]); same("SN03 공급처가 모두 끔이면 둘 다 참", [true, true], [v.get(P.option)!.elsewhere, v.get(Q.option)!.elsewhere]);
    await t.save(db, s, () => t.enable(db, h, true)); await seen("공급처의 시각을 다시 켬", [true, false, false, true]);
  });
  process.stdout.write("통과 SN03 P와 Q의 시각, 보류와 해제, 주문이 P에서 Q로, 공급처를 끄고 켬: 두 곳에서 함께 세지 않고, 기다리는 주문이 있는 상품은 할 일의 줄에 있음\n");

  // SN04: 스냅샷에는 판정한 결과만 남는다. 앞의 식으로 만든 스냅샷은 그대로이고 새로 만든 것만 새 식을 쓴다.
  const before = written.replace(allOff, () => "WHEN true OR NOT EXISTS"), pair = [P, Q].toSorted((x, y) => x.product.localeCompare(y.product));
  async function shot(source: string) {
    const root = await t.home(db), v = await judge(pair.map(x => x.option), await waitingItems(), source); let position = 0;
    for (const [n, g] of pair.entries()) await insert(db, "read_snapshot_products", { ...seller, snapshot_id: root, product_id: g.product, product_name: "합성", normalized_name: "합성", registered_position: n + 1, urgent_position: n + 1, work_position: n + 1, on_sale: true });
    const row = { ...seller, snapshot_id: root, category: "발주·상품", relation: "product", urgent: false };
    await insert(db, "read_snapshot_tasks", { ...row, position: ++position, action_key: "dispatch_time_missing", target_kind: "supplier", target_id: s, product_ids: [P.product], exception_ids: [await openTask()] });
    for (const g of pair) if (v.get(g.option)!.counted) await insert(db, "read_snapshot_tasks", { ...row, position: ++position, action_key: "order_preparation", target_kind: "product", target_id: g.product, product_ids: [g.product], derived_on_read: true });
    await flush(db); return root;
  }
  const read = async (root: string) => (await db.query("SELECT action_key,target_id FROM read_snapshot_tasks WHERE snapshot_id=$1 ORDER BY position", [root])).rows.map(x => `${x.action_key}:${x.target_id === s ? "공급처" : x.target_id === P.product ? "P" : x.target_id === Q.product ? "Q" : "?"}`);
  const old = await shot(before); same("SN04 앞의 식", ["dispatch_time_missing:공급처"], await read(old)); const fresh = await shot(written);
  same("SN04 새 식과, 그대로인 옛 스냅샷", [["dispatch_time_missing:공급처", "order_preparation:Q"], ["dispatch_time_missing:공급처"]], [await read(fresh), await read(old)]);
  process.stdout.write("통과 SN04 앞의 식으로 만든 스냅샷은 그대로 읽히고 새 스냅샷에만 Q의 줄이 생김\n");
  await db.query("COMMIT");

  // SN05: 다른 판매자가 같은 모습을 가져도 서로 섞이지 않는다.
  await t.begin(db, b); const theirs = await vendor("on", b), bp = await goods(theirs, "off", b), bq = await goods(theirs, "off", b); await db.query("COMMIT");
  await t.begin(app); const mine = await judge([P.option, Q.option, bp.option, bq.option], await waitingItems(app), written, app); same("SN05 내 옵션만", [[P.option, Q.option].toSorted(), true, false], [[...mine.keys()].toSorted(), mine.get(P.option)!.elsewhere, mine.get(Q.option)!.elsewhere]); await app.query("ROLLBACK");
  await t.begin(app, b); const them = await judge([P.option, bp.option, bq.option], await waitingItems(app), written, app, b.seller); same("SN05 상대는 기다리는 주문이 없음", [[bp.option, true], [bq.option, true]].toSorted(), [...them].map(([k, v]) => [k, v.counted]).toSorted()); await app.query("ROLLBACK");
  await t.begin(db, b); await task(theirs, [await order(theirs, bp, b)], b); await db.query("COMMIT");
  await t.begin(app, b); const later = await judge([bp.option, bq.option], await waitingItems(app), written, app, b.seller); same("SN05 상대의 P와 Q", [true, false], [later.get(bp.option)!.elsewhere, later.get(bq.option)!.elsewhere]); await app.query("ROLLBACK");
  await t.begin(app); same("SN05 내 판정은 그대로", [...mine], [...await judge([P.option, Q.option], await waitingItems(app), written, app)]); await app.query("ROLLBACK");
  process.stdout.write(`통과 SN05 다른 판매자의 옵션 0행, 상대의 할 일이 생겨도 내 판정 불변\n상품마다 한 번 세기 ${t.total()}건 통과\n`);
} finally { await t.e.close(); }
