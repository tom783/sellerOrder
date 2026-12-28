import assert from "node:assert/strict";
import type pg from "pg";
import { one, stage, type Who } from "./dispatch-calendar-fixture.ts";
import { id } from "./g11-fixture.ts";
import { outcome } from "./g11-test-env.ts";
import { bound, changed, readyKnown, readyOnly, shelf, written, type Goods } from "./schedule-count-fixture.ts";
import { columns, publish } from "./supplier-template-test.ts";

// T277-301 "정상 자동 처리 중"은 발주 준비가 된 상품만 센다(DB.md §22.2·§22.6·§22.7, R437). 격리 PG17 전용.
// 식은 문서에서 읽어 그대로 돌린다. 어느 상품이 준비됐고 N에 드는지는 모두 여기에 적고 식에서 가져오지 않는다.
const t = await stage("readycount"), { db, app, a, b, same, insert } = t;
const { waitingItems, seller, vendor, goods, task, order, forced, OFF, ON } = shelf(t);
type Row = Record<string, unknown>;
type Edit = [from: string, to: string];
const onSaleSql = written("on-sale"), preparationSql = written("preparation"), readySql = written("ready-products"), remainingSql = written("remaining");
const CELLS = ["sku_missing", "supplier_missing", "schedule_missing", "supplier_item_name_missing"] as const, [SKU, SUPPLIER, TIME, NAME] = CELLS;
/** :preparation 자리에 네 칸의 식을 넣는다. 인자의 이름이 같아 한 번에 묶인다. */
const gather = (source: string) => source.replace(":preparation", () => preparationSql);
const members = changed(remainingSql, ["(SELECT count(*) FROM (", "(SELECT array_agg(free.product_id) FROM ("]);

type Case = { product: string; options: string[]; missing: string[]; ready: boolean | null; work: string[]; counted: boolean };
const cases = new Map<string, Case>();
/** 이름, 상품, 판매 중 옵션 어딘가에 빠진 칸, 준비됨(판매 중이 아니면 null), 실제 할 일이 있는 홈에서 걸린 할 일. N에 드는지는 뒤의 둘로 정해지지 않게 따로 적는다. */
const put = (name: string, g: Goods, missing: string[], ready: boolean | null, work: string[], counted: boolean, more: string[] = []) => { assert(!cases.has(name)); cases.set(name, { product: g.product, options: [g.option, ...more], missing, ready, work, counted }); };
const named = (pick: (x: Case) => unknown) => [...cases].filter(([, x]) => pick(x)).map(([n]) => n).toSorted();
const nameOf = (product: string) => [...cases].find(([, x]) => x.product === product)?.[0] ?? product;

const market = new Map<string, string>();
/** 판매처에서 파는 옵션. 상태 전이 없이 연결된 결과만 넣는다. */
async function sell(option: string, who: Who = a) {
  await forced(async () => {
    const owner = { seller_id: who.seller! }, shop = market.get(who.seller!) ?? await insert(db, "sales_sources", { ...owner, kind: "toss", label: "합성 판매처" }), external = id(); market.set(who.seller!, shop);
    const listing = await insert(db, "sales_listings", { ...owner, sales_source_id: shop, source_listing_key: id(), external_product_id: external, product_name_raw: "합성", option_text_raw: "합성", mapping_state: "연결됨" });
    await insert(db, "mapping_rules", { ...owner, listing_id: listing, sales_source_id: shop, external_product_id: external, option_text_exact: "합성", sale_option_id: option, quantity_multiplier: 1, revision: 1, approved_by: who.user, approved_at: new Date() });
  });
}
const sku = async (option: string, s: string | null, who: Who = a) => insert(db, "option_components", { seller_id: who.seller, sale_option_id: option, sku_id: await insert(db, "skus", { seller_id: who.seller, code: id(), name: "합성", supplier_id: s }), units: 1 });
/** 판매 중이고 SKU가 있는 상품. 발주 시각은 공급처와 own이 정한다. */
async function stocked(s: string, own: "off" | "on" | "same" = "same", who: Who = a) { const g = await goods(s, own, who); await sku(g.option, s, who); await sell(g.option, who); return g; }
async function second(g: Goods) { return insert(db, "sale_options", { ...seller, product_id: g.product, name: "둘째 옵션" }); }
/** 공급처의 양식. 공급처 품목명 칸이 필수인지만 다르다. */
const form = (s: string, required: boolean) => publish(db, s, undefined, columns().map(c => ({ ...c, required: c.position === 1 ? required : c.required })));
const itemName = async (g: Goods, s: string) => db.query("SELECT so_set_supplier_item_name($1,$2,$3,'합성 품목명')", [g.option, s, await one(db, "SELECT mutation_revision FROM sale_options WHERE id=$1", [g.option])]);
/** 연결은 정해졌고 칸이 비어 매칭 필요로 남은 직접 주문. */
const unmatched = async (s: string, option: string) => { const i = await order(s, { product: "", option }); await forced(() => db.query("UPDATE fulfillment_runs SET state='매칭필요' WHERE id=$1", [i.run])); };

/** 서버의 대역: 같은 transaction에서 판매 중, 준비됨, 발주 준비 안 됨을 구한다. */
async function look(c: pg.Client, who: Who = a, source = readySql, waiting?: string[]) {
  const sale = (await c.query(bound(onSaleSql, { seller: who.seller, stopped: [] }))).rows as { product_id: string; option_id: string | null; on_sale: boolean }[];
  const values = { seller: who.seller, on_sale_options: sale.filter(r => r.option_id && r.on_sale).map(r => r.option_id), waiting_items: waiting ?? await waitingItems(c) };
  const ready = new Map((await c.query(bound(gather(source), values))).rows.map(r => [r.product_id as string, r.dispatch_ready as boolean]));
  return { onSale: new Map(sale.filter(r => !r.option_id).map(r => [r.product_id, r.on_sale])), ready, cells: (await c.query(bound(preparationSql, values))).rows as Record<string, unknown>[], values };
}
type Look = Awaited<ReturnType<typeof look>>;
type Save = { work?: boolean; tasks?: Row[]; ready?: (product: string, value: boolean | null) => boolean | null | undefined; coverage?: string };
/** 할 일의 대역. 발주 준비 안 됨과 기다리는 주문(§27.14), 매칭 필요를 실제 규칙대로 만들고 그 밖의 할 일은 부르는 쪽이 준다. */
async function duties(c: pg.Client, seen: Look): Promise<Row[]> {
  const rows: Row[] = [], lack = new Set(seen.cells.filter(r => !r.excluded && (r[SKU] || r[SUPPLIER] || r[NAME] || r[TIME] && !r.schedule_counted_elsewhere)).map(r => r.product_id as string));
  for (const product of lack) rows.push({ action_key: "order_preparation", target_kind: "product", target_id: product, product_ids: [product], derived_on_read: true });
  for (const e of (await c.query("SELECT e.id,e.cause_id s,array_agg(DISTINCT i.product_id) p FROM exceptions e CROSS JOIN LATERAL so_missing_dispatch_items(e.cause_id,clock_timestamp()) i WHERE e.kind='dispatch_time_missing' AND e.state NOT IN ('해결됨','자동해소됨') GROUP BY 1,2")).rows) rows.push({ action_key: "dispatch_time_missing", target_kind: "supplier", target_id: e.s, product_ids: e.p, exception_ids: [e.id] });
  for (const r of seen.cells) if (r.excluded) rows.push({ action_key: "mapping_missing_fields", target_kind: "sale_option", target_id: r.option_id, product_ids: [r.product_id], listing_ids: (await c.query("SELECT r.listing_id FROM mapping_rules r JOIN sales_listings l ON l.id=r.listing_id WHERE r.sale_option_id=$1 AND r.retired_at IS NULL AND l.mapping_state='연결됨'", [r.option_id])).rows.map(x => x.listing_id) });
  return rows;
}
/** 홈 스냅샷 하나를 저장한다. transaction은 부르는 쪽이 연다. */
async function home(c: pg.Client, seen: Look, o: Save = {}, who: Who = a) {
  const root = await t.home(c, who), owner = { seller_id: who.seller, snapshot_id: root }; let n = 0, position = 0;
  for (const [product, on_sale] of [...seen.onSale].toSorted(([x], [y]) => x.localeCompare(y))) {
    const value = on_sale ? seen.ready.get(product) ?? null : null, ready = o.ready ? o.ready(product, value) : value; n++;
    await insert(c, "read_snapshot_products", { ...owner, product_id: product, product_name: "합성", normalized_name: "합성", registered_position: n, urgent_position: n, work_position: n, on_sale, ...(ready === undefined ? {} : { dispatch_ready: ready }) });
  }
  for (const row of [...(o.work ? await duties(c, seen) : []), ...(o.tasks ?? [])]) await insert(c, "read_snapshot_tasks", { ...owner, category: "발주·상품", relation: "product", urgent: false, position: ++position, ...row });
  if (o.coverage) await insert(c, "read_snapshot_coverage", { ...owner, dataset: o.coverage, state: "partial", observed_as_of: new Date(), stale: true });
  return root;
}
const count = async (c: pg.Client, root: string, edits: Edit[] = [], who: Who = a) => (await c.query(bound(changed(remainingSql, ...edits), { seller: who.seller, snapshot: root }))).rows[0].remaining as string | null;
/** N에 든 상품의 이름. 수와 이름의 개수가 다르면 멈춘다. */
async function counted(c: pg.Client, root: string, edits: Edit[] = []) {
  const n = await count(c, root, edits), ids = (await c.query(bound(changed(members, ...edits), { seller: a.seller, snapshot: root }))).rows[0].remaining as string[] | null;
  if (n === null) { assert.equal(ids, null); return null; } assert.equal(String(ids?.length ?? 0), n); return (ids ?? []).map(nameOf).toSorted();
}
const read = async <T>(run: (c: pg.Client) => Promise<T>, who: Who = a, keep = false) => { await t.begin(app, who, "REPEATABLE READ"); try { const v = await run(app); await app.query(keep ? "COMMIT" : "ROLLBACK"); return v; } catch (x) { await app.query("ROLLBACK"); throw x; } };
const write = async (run: () => Promise<unknown>, who: Who = a) => { await t.begin(db, who); await run(); await db.query("COMMIT"); };
const diff = (x: string[], y: string[]) => [...x.filter(n => !y.includes(n)), ...y.filter(n => !x.includes(n))].toSorted();
const ok = (text: string) => process.stdout.write(`통과 ${text}\n`);

try {
  const none: string[] = [], PREP = "order_preparation", WAIT = "dispatch_time_missing", MATCH = "mapping_missing_fields";
  await t.begin(db);
  const on = await vendor("on"), other = await vendor("on");
  put("준비됨", await stocked(on), none, true, none, true);
  put("준비됨, 따로 정한 시각", await stocked(on, "on"), none, true, none, true);
  put("준비됐지만 할 일이 있음", await stocked(on), none, true, ["review_batch"], false);
  // 준비된 상태에서 한 칸씩만 뺀다.
  { const g = await goods(on, "same"); await sell(g.option); put("SKU 없음", g, [SKU], false, [PREP], false); }
  { const g = await stocked(on, "on"); await db.query("UPDATE products SET default_supplier_id=NULL WHERE id=$1", [g.product]); put("공급처 없음", g, [SUPPLIER], false, [PREP], false); }
  { const g = await stocked(on); await sku(g.option, other); put("세트의 공급처가 갈림", g, [SUPPLIER], false, [PREP], false); }
  { const g = await goods(on, "same"); await sku(g.option, other); await sku(g.option, other); await sell(g.option); put("세트의 공급처가 서로 같고 옵션과 다름", g, none, true, none, true); }
  put("발주 시각을 정한 적 없음", await stocked(await vendor("never")), [TIME], false, [PREP], false);
  put("따로 정한 시각을 모두 끔", await stocked(on, "off"), [TIME], false, [PREP], false);
  { const s = await vendor("on"), g = await stocked(s), h = await stocked(s); await form(s, true); await itemName(h, s); put("필수 품목명 없음", g, [NAME], false, [PREP], false); put("필수 품목명 있음", h, none, true, none, true); }
  { const s = await vendor("on"), g = await stocked(s); await form(s, false); put("품목명이 필수가 아님", g, none, true, none, true); }
  // 어느 할 일에도 없는데 나가지 않는 상품: R의 주문만 기다릴 때의 S, 모두 끔에서 자기 주문이 없는 Q.
  { const s = await vendor("never"), r = await stocked(s), g = await stocked(s); await task(s, [await order(s, r)]); put("정한 적 없음: 기다리는 R", r, [TIME], false, [WAIT], false); put("정한 적 없음: S", g, [TIME], false, none, false); }
  { const s = await vendor("off"), p = await stocked(s, "on"), q = await stocked(s, "on"), f = await stocked(s); await task(s, [await order(s, p)]); put("모두 끔: 기다리는 P", p, [TIME], false, [WAIT], false); put("모두 끔: Q", q, [TIME], false, none, false); put("모두 끔: 공급처와 같게인 Q", f, [TIME], false, none, false); }
  put("모두 끔, 기다리는 주문이 하나도 없음", await stocked(await vendor("off")), [TIME], false, [PREP], false);
  // 옵션이 여럿인 상품
  { const g = await stocked(on), o = await second(g); await sell(o); put("두 옵션 가운데 하나만 빠짐", g, [SKU], false, [PREP], false, [o]); }
  { const g = await stocked(on), o = await second(g); await sku(o, on); await sell(o); put("두 옵션 모두 갖춤", g, none, true, none, true, [o]); }
  { const g = await stocked(on), o = await second(g); put("빠진 옵션이 판매 중이 아님", g, none, true, none, true, [o]); }
  // 다른 할 일로 센 옵션
  { const g = await goods(on, "same"); await sell(g.option); await unmatched(on, g.option); put("매칭 필요로 뺀 옵션이 빠짐", g, [SKU], false, [MATCH], false); }
  { const g = await stocked(on), o = await second(g); await sell(o); await unmatched(on, o); put("한 옵션은 갖췄고 매칭 필요인 옵션이 빠짐", g, [SKU], false, [MATCH], false, [o]); }
  { const g = await stocked(on); await unmatched(on, g.option); put("매칭 필요인데 칸은 모두 갖춤", g, none, true, [MATCH], false); }
  // 판매 중이 아닌 상품. 하나는 갖췄고 하나는 모두 빠졌다.
  { const g = await goods(on, "same"); await sku(g.option, on); put("판매 중 아님, 갖춤", g, none, null, none, false); }
  { const g = await goods(on, "same"); await db.query("UPDATE products SET default_supplier_id=NULL WHERE id=$1", [g.product]); put("판매 중 아님, 빠짐", g, none, null, none, false); }
  put("시험 자료의 기본 상품", { product: a.product, option: a.option }, [TIME], false, [PREP], false);
  await db.query("COMMIT");
  const at = (name: string) => cases.get(name)!, batch: Row = { action_key: "review_batch", target_kind: "batch", target_id: a.batch, product_ids: [at("준비됐지만 할 일이 있음").product], exception_ids: [] };
  await write(async () => { batch.exception_ids = [await insert(db, "exceptions", { ...seller, kind: "합성", cause_domain: "batch", cause_id: a.batch, category: "발주", immediate_action: false, state: "열림" })]; });

  // RC01: 준비됨과 할 일 0건의 N. 기다리는 주문이 무엇이든 준비됨은 같다.
  const ready = named(x => x.ready === true), real = named(x => x.counted);
  await read(async c => {
    const seen = await look(c); assert.equal(seen.onSale.size, cases.size, "판매자의 상품이 모두 사례다");
    for (const [name, x] of cases) {
      const cells = seen.cells.filter(r => r.product_id === x.product); same(`RC01 판매 중: ${name}`, x.ready !== null, seen.onSale.get(x.product));
      same(`RC01 빠진 칸: ${name}`, x.missing, CELLS.filter(k => cells.some(r => r[k]))); same(`RC01 준비됨: ${name}`, x.ready ?? undefined, seen.ready.get(x.product));
    }
    const waiting = await waitingItems(c), items = (await c.query("SELECT id FROM order_items")).rows.map(r => r.id as string); assert(waiting.length === 2 && items.length > 2);
    for (const list of [[], items]) same("RC01 기다리는 주문과 상관없음", [...seen.ready].toSorted(), [...(await look(c, a, readySql, list)).ready].toSorted());
    const root = await home(c, seen); same("RC01 할 일 0건의 N", ready, await counted(c, root)); same("RC01 할 일 0건의 N은 M", String([...seen.ready.values()].filter(Boolean).length), await count(c, root)); assert(ready.length > 0);
  });
  ok(`RC01 빠진 칸 넷과 옵션·판매 중·매칭 필요의 경우 ${cases.size}가지. 할 일이 0건이면 N은 준비된 상품 수 ${ready.length}와 같음`);

  // RC02: 실제 할 일이 있는 홈. S와 Q는 어느 할 일에도 없지만 세지 않는다.
  await read(async c => {
    const seen = await look(c), root = await home(c, seen, { work: true, tasks: [batch] }), rows = (await c.query("SELECT action_key,product_ids FROM read_snapshot_tasks WHERE snapshot_id=$1", [root])).rows;
    for (const [name, x] of cases) same(`RC02 걸린 할 일: ${name}`, x.work, rows.filter(r => r.product_ids.includes(x.product)).map(r => r.action_key));
    same("RC02 N에 든 상품", real, await counted(c, root));
    same("RC02 준비됨을 보지 않던 앞의 식", ["모두 끔: Q", "모두 끔: 공급처와 같게인 Q", "정한 적 없음: S"].toSorted(), diff(real, (await counted(c, root, [readyKnown, readyOnly]))!));
  });
  ok(`RC02 실제 할 일이 있는 홈의 N은 ${real.length}. R의 주문만 기다릴 때의 S와 모두 끔의 Q는 어느 할 일에도 없지만 세지 않음`);

  // RC03: 준비됨을 구하는 식의 변이. 구한 값을 저장하고 N에 든 상품까지 견준다. 바뀐 상품이 적은 것과 꼭 같아야 한다.
  const cell = { sku: "n.sku_missing OR ", supplier: "n.supplier_missing OR ", time: "n.schedule_missing OR ", name: " OR n.supplier_item_name_missing" };
  const lacks = (k: string) => named(x => x.missing.includes(k)), mutants: [label: string, edit: Edit, wrong: string[]][] = [
    ["SKU를 보지 않음", [cell.sku, ""], ["SKU 없음", "두 옵션 가운데 하나만 빠짐", "매칭 필요로 뺀 옵션이 빠짐", "한 옵션은 갖췄고 매칭 필요인 옵션이 빠짐"]],
    ["공급처를 보지 않음", [cell.supplier, ""], ["공급처 없음", "세트의 공급처가 갈림"]],
    ["발주 시각을 보지 않음", [cell.time, ""], ["발주 시각을 정한 적 없음", "따로 정한 시각을 모두 끔", "정한 적 없음: 기다리는 R", "정한 적 없음: S", "모두 끔: 기다리는 P", "모두 끔: Q", "모두 끔: 공급처와 같게인 Q", "모두 끔, 기다리는 주문이 하나도 없음", "시험 자료의 기본 상품"]],
    ["필수 품목명을 보지 않음", [cell.name, ""], ["필수 품목명 없음"]],
    ["하나라도 갖추면 준비됨", ["bool_and(", "bool_or("], ["두 옵션 가운데 하나만 빠짐", "한 옵션은 갖췄고 매칭 필요인 옵션이 빠짐"]],
    ["다른 줄에서 센 발주 시각은 빠지지 않은 것으로 봄", ["n.schedule_missing", "(n.schedule_missing AND NOT n.schedule_counted_elsewhere)"], ["정한 적 없음: 기다리는 R", "정한 적 없음: S", "모두 끔: 기다리는 P", "모두 끔: Q", "모두 끔: 공급처와 같게인 Q"]],
    ["매칭 필요로 뺀 옵션은 갖춘 것으로 봄", ["bool_and(NOT", "bool_and(n.excluded OR NOT"], ["매칭 필요로 뺀 옵션이 빠짐", "한 옵션은 갖췄고 매칭 필요인 옵션이 빠짐"]],
    ["매칭 필요가 있으면 준비되지 않은 것으로 봄", ["NOT (n.sku_missing", "NOT (n.excluded OR n.sku_missing"], ["매칭 필요인데 칸은 모두 갖춤"]],
  ];
  same("RC03 칸마다의 사례", [SKU, SUPPLIER, TIME, NAME].map(k => lacks(k)), [0, 1, 2, 3].map(n => mutants[n]![2].toSorted()));
  for (const [, edit] of mutants) changed(readySql, edit);
  for (const [label, edit, wrong] of mutants) await read(async c => {
    const root = await home(c, await look(c, a, changed(readySql, edit))); same(`변이 ${label}`, wrong.toSorted(), diff(ready, (await counted(c, root))!)); process.stdout.write(`변이 ${label}: ${wrong.length}개 상품이 바뀜\n`);
  });
  // 판매 중이 아닌 옵션까지 넘긴 서버
  await read(async c => {
    const seen = await look(c), all = (await c.query("SELECT id FROM sale_options")).rows.map(r => r.id as string), wide = new Map((await c.query(bound(gather(readySql), { ...seen.values, on_sale_options: all }))).rows.map(r => [r.product_id as string, r.dispatch_ready as boolean]));
    const root = await home(c, { ...seen, ready: wide }); same("변이 판매 중이 아닌 옵션도 봄", ["빠진 옵션이 판매 중이 아님"], diff(ready, (await counted(c, root))!));
  });
  // N의 식
  await read(async c => {
    const root = await home(c, await look(c)); same("변이 N이 준비됨을 보지 않음", named(x => x.ready === false), diff(ready, (await counted(c, root, [readyOnly]))!));
    same("변이 판매 중이 아닌 상품의 NULL도 모름으로 봄", null, await counted(c, root, [[" OR p.on_sale AND p.dispatch_ready IS NULL", " OR p.dispatch_ready IS NULL"]]));
  });
  ok(`RC03 준비됨의 식 변이 ${mutants.length + 1}종과 N의 식 변이 2종은 적은 상품만 바꿈`);

  // RC04: 모름. 판매 중인 상품에 NULL이 한 줄이라도 있으면 N은 NULL이고 0이나 준비됨이 아니다.
  const blank = (...names: string[]): Save["ready"] => (product, value) => names.some(n => at(n).product === product) ? null : value;
  const steps: [label: string, save: Save, expected: string[] | null][] = [
    ["준비된 상품을 모름", { ready: blank("준비됨") }, null], ["빠진 상품을 모름", { ready: blank("SKU 없음") }, null], ["할 일이 있는 상품을 모름", { ready: blank("준비됐지만 할 일이 있음"), work: true, tasks: [batch] }, null],
    ["앞 서버가 만든 행: 열을 넣지 않음", { ready: () => undefined }, null], ["모두 준비되지 않음은 확인된 0", { ready: (_, v) => v === null ? null : false }, []],
    ["준비된 상품에 모두 할 일이 있으면 확인된 0", { tasks: [{ ...batch, product_ids: ready.map(n => at(n).product) }] }, []],
    ...["products", "tasks", "dispatches"].map((d): [string, Save, null] => [`${d}를 다 확인하지 못함`, { coverage: d }, null]),
  ];
  for (const [label, save, expected] of steps) await read(async c => same(`RC04 ${label}`, expected, await counted(c, await home(c, await look(c), save))));
  await read(async c => {
    const root = await home(c, await look(c), { ready: blank("준비됨") }), rest = ready.filter(n => n !== "준비됨");
    same("변이 NULL 검사를 뺌: 준비되지 않은 것이 됨", rest, await counted(c, root, [readyKnown])); same("변이 NULL을 준비됨으로 봄", ready, await counted(c, root, [readyKnown, [" AND p.on_sale AND p.dispatch_ready\n", " AND p.on_sale AND p.dispatch_ready IS NOT FALSE\n"]]));
    same("같은 자료의 지금 식", null, await counted(c, root));
  });
  // 판매 중인 상품에만 적는다. 세 값의 조합을 모두 본다.
  for (const [on_sale, dispatch_ready, stored] of [[true, true, true], [true, false, true], [true, null, true], [false, null, true], [null, null, true], [false, true, false], [false, false, false], [null, true, false], [null, false, false]] as const) await read(async c => {
    const root = await t.home(c), { error } = await outcome(insert(c, "read_snapshot_products", { ...seller, snapshot_id: root, product_id: at("준비됨").product, product_name: "합성", normalized_name: "합성", registered_position: 1, urgent_position: 1, work_position: 1, on_sale, dispatch_ready }));
    same(`RC04 판매 중 ${on_sale}, 준비됨 ${dispatch_ready}`, stored ? undefined : ["23514", "read_snapshot_products_ready_on_sale"], error && [error.code, (error as Error & { constraint?: string }).constraint]);
  });
  ok(`RC04 판매 중 상품의 NULL은 N을 모름으로, 판매 중이 아닌 상품의 NULL은 숫자 그대로, 확인된 0은 0. NULL의 변이 2종, 저장하는 값의 조합 9가지`);

  // RC05: 이미 만든 스냅샷은 그 사이 자료가 바뀌어도 같고, 빠진 칸을 채운 뒤의 새 스냅샷에서 다시 든다.
  const save = () => read(async c => home(c, await look(c), { work: true, tasks: [batch] }), a, true), show = (root: string) => read(c => counted(c, root));
  const rows = (root: string) => read(async c => (await c.query("SELECT product_id,on_sale,dispatch_ready FROM read_snapshot_products WHERE snapshot_id=$1 ORDER BY registered_position", [root])).rows);
  const first = await save(), kept = await rows(first); same("RC05 첫 홈", real, await show(first)); let now = real;
  const enable = async (name: string) => t.enable(db, await one(db, "SELECT default_schedule_id FROM products WHERE id=$1", [at(name).product]), true), owned = (name: string) => one(db, "SELECT default_supplier_id FROM products WHERE id=$1", [at(name).product]) as Promise<string>;
  const fixes: [fixed: string[], left: string[], run: () => Promise<unknown>][] = [
    [["SKU 없음"], [], async () => sku(at("SKU 없음").options[0]!, on)], [["공급처 없음"], [], () => db.query("UPDATE products SET default_supplier_id=$1 WHERE id=$2", [on, at("공급처 없음").product])],
    [["따로 정한 시각을 모두 끔"], [], () => enable("따로 정한 시각을 모두 끔")], [["필수 품목명 없음"], [], async () => itemName({ product: "", option: at("필수 품목명 없음").options[0]! }, await owned("필수 품목명 없음"))],
    // S의 공급처에 시각을 정하면 R의 주문이 실리고 R과 S가 함께 풀린다.
    [["정한 적 없음: S", "정한 적 없음: 기다리는 R"], [], async () => { const s = await owned("정한 적 없음: S"); await t.save(db, s, () => t.hours(db, { supplier_id: s }, [ON])); }],
    [["두 옵션 가운데 하나만 빠짐"], [], async () => sku(at("두 옵션 가운데 하나만 빠짐").options[1]!, on)],
    // 거꾸로 준비된 상품에서 칸이 빠지면 새 스냅샷에서 빠진다.
    [[], ["준비됨, 따로 정한 시각"], async () => t.enable(db, await one(db, "SELECT default_schedule_id FROM products WHERE id=$1", [at("준비됨, 따로 정한 시각").product]), false)],
  ];
  for (const [fixed, left, run] of fixes) {
    await write(run); const next = [...now.filter(n => !left.includes(n)), ...fixed].toSorted(), label = [...fixed, ...left].join(", ");
    same(`RC05 ${label}: 이미 만든 홈`, real, await show(first)); same(`RC05 ${label}: 새 홈`, next, await show(await save())); now = next;
  }
  same("RC05 이미 만든 홈의 행", kept, await rows(first));
  await write(() => forced(() => db.query("DELETE FROM option_components WHERE seller_id=$1", [a.seller]))); same("RC05 SKU를 모두 지운 뒤 이미 만든 홈", real, await show(first)); same("RC05 그 뒤의 새 홈은 확인된 0", [], await show(await save()));
  ok(`RC05 빠진 칸을 채우거나 비운 ${fixes.length}번 모두 이미 만든 홈의 N은 그대로이고 새 홈에만 나타남`);

  // RC06: 다른 판매자와 권한
  await t.begin(db, b); const theirs = await t.supplier(db, "supplier", b); await t.hours(db, { supplier_id: theirs }, [ON], b); const good = await stocked(theirs, "same", b), bad = await stocked(theirs, "same", b); await t.hours(db, { product_id: bad.product }, [OFF], b).then(h => db.query("UPDATE products SET default_schedule_id=$1 WHERE id=$2", [h, bad.product])); await db.query("COMMIT");
  const their = await read(async c => { const seen = await look(c, b); same("RC06 상대의 준비됨", [[good.product, true], [bad.product, false], [b.product, false]].toSorted(), [...seen.ready].toSorted()); return home(c, seen, {}, b); }, b, true);
  same("RC06 상대의 N", "1", await read(c => count(c, their, [], b), b)); same("RC06 내 홈은 그대로", real, await show(first));
  same("RC06 상대의 홈은 내게 0행이고 모름", [0, null], await read(async c => [(await c.query("SELECT count(*)::int n FROM read_snapshot_products WHERE snapshot_id=$1", [their])).rows[0].n, await count(c, their)]));
  same("RC06 내 옵션으로 상대의 준비됨을 묻지 못함", [], (await read(async c => c.query(bound(gather(readySql), { seller: a.seller, on_sale_options: [good.option, bad.option], waiting_items: [] })))).rows);
  // superuser는 RLS를 받지 않는다. 판매자 조건만으로도 같은지 본다.
  same("RC06 superuser의 N", [String(real.length), "1"], [await count(db, first), await count(db, their, [], b)]);
  const edit = await outcome(read(c => c.query("UPDATE read_snapshot_products SET dispatch_ready=true WHERE snapshot_id=$1", [first]))); same("RC06 앱 역할은 고치지 못함", "42501", edit.error?.code);
  const fixedRow = await outcome(db.query("UPDATE read_snapshot_products SET dispatch_ready=NULL WHERE snapshot_id=$1", [first])); same("RC06 저장한 뒤에는 누구도 고치지 못함", ["23514", true], [fixedRow.error?.code, fixedRow.error?.message.includes("읽기 snapshot 변경 금지")]);
  ok(`RC06 다른 판매자의 상품과 홈이 섞이지 않고, 앱 역할의 수정은 42501\n준비된 상품만 세기 ${t.total()}건 통과`);
} finally { await t.e.close(); }
