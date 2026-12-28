import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type pg from "pg";
import { flush, id, insert } from "./g11-fixture.ts";
import { outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";
import * as t from "./template-supplier-fixture.ts";
import { usableFile } from "./file-asset-test.ts";
import { linked } from "./order-link-fixture.ts";

// T277-205 양식 저장의 공급처, 끝난 줄과 제외, 구성 SKU, 품목명과 할 일의 짝(DB.md §16.2·§22.4·§22.6). 격리 PG17 전용.
const b = await h.bench("templatesupplier"), { root, app, make, run, deny, mutant, ok, e } = b;
const create = "so_create_batch_template_snapshot", closed = { upto: "차수열림" } as const;
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
/** 계약 문서의 SQL을 그대로 실행한다. 변이는 그 글의 한 곳만 바꾼다. */
function documented(label: string, names: string[], change?: [string, string]) {
  const found = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(found.length, 2, label); let source = found[1]!.split("\n```")[0]!;
  if (change) { assert.equal(source.split(change[0]).length, 2, `변이 위치 하나 필요: ${change[0]}`); source = source.replace(change[0], () => change[1]); }
  const text = source.replace(/(?<!:):([a-z_]+)/g, (_, key: string) => { assert(names.includes(key), key); return `$${names.indexOf(key) + 1}`; });
  return (db: pg.Client, ...values: unknown[]) => db.query(text, values);
}
const lines = async (a: h.Batch, batch: string) => { const s = await run(a, db => t.save(db, batch)); return t.saved(root, s); };
const next = (a: h.Batch, supplier = a.secondSupplier, hour = 1) => t.owner(root, a, () => h.another(root, a, supplier, hour));
const def = async (name: string) => (await h.one(root, "SELECT pg_get_functiondef(oid) d FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [name])).d as string;
/** 함수의 한 곳을 바꾼 채 act의 값을 본다. 되돌린다. */
async function changed<R>(a: h.Batch, name: string, from: string, to: string, act: (db: pg.Client) => Promise<R>) {
  await root.query("BEGIN");
  try { const d = await def(name); assert.equal(d.split(from).length, 2, `변이 위치 하나 필요: ${from}`); await root.query(d.replace(from, () => to)); await templateContext(root, a); return await act(root); } finally { await root.query("ROLLBACK"); }
}
try {
  // TS01 어느 공급처에 보낼지는 이행이 정한다.
  { const x = await make(1, { upto: "전달됨" }), to = await next(x), i = await run(x, db => t.substitute(db, x, x.items[0]!, to, x.secondSupplier));
    assert.equal(await b.count("state_events WHERE fulfillment_id=$1 AND transition_id='TRN-ORD-18'", [i.run]), 1); assert.deepEqual(await lines(x, to), [i.line], "대체 공급처"); }
  { const x = await make(2, closed); await t.owner(root, x, () => root.query("UPDATE products SET default_supplier_id=$1 WHERE id=$2", [x.secondSupplier, x.product])); assert.deepEqual(await lines(x, x.batch), x.items.map(i => i.line).sort(), "옛 공급처에 남긴 주문"); }
  { const x = await make(1, closed); await t.owner(root, x, () => root.query("UPDATE sale_options SET supplier_override_id=$1 WHERE id=$2", [x.secondSupplier, x.option])); assert.deepEqual(await lines(x, x.batch), [x.items[0]!.line], "옵션의 공급처를 바꿈"); }
  const mixed: h.Rule = { by: create, message: "생성 행의 이행 공급처 불일치" };
  { const x = await make(2, closed), i = x.items[1]!, stray = async (db: pg.Client) => { await db.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [i.run, x.secondSupplier]); await t.save(db, x.batch); };
    await deny("줄은 두고 이행의 공급처만 바뀜", x, mixed, stray); // 양식 검사를 지워도 commit 검사(T277-206)가 막는다.
    h.rejected(await mutant(x, create, " OR line_fact.run_supplier IS DISTINCT FROM b.supplier_id", "", stray), "양식 검사를 뺀 변이", { by: "so_line_supplier_guard" });
    const other = async (db: pg.Client) => { await t.leave(db, i, x.batch); await h.assign(db, x, i, x.batch, x.secondSupplier); await t.save(db, x.batch); };
    await deny("다른 공급처의 줄이 섞임", x, mixed, other); h.rejected(await mutant(x, create, "line_fact.line_supplier IS DISTINCT FROM b.supplier_id OR ", "", other), "차수와 줄의 공급처 FK", { code: "23503" }); }
  ok("TS01 대체 공급처(TRN-ORD-18), 상품·옵션의 공급처를 바꾼 뒤 남긴 주문은 저장. 다른 공급처의 줄이나 이행이 섞이면 23514");

  // TS02 끝난 줄은 싣지 않고, 제외는 줄마다다.
  const round = async (excluded?: Record<string, unknown>) => { const a = await make(1, closed), other = await next(a), first = a.items[0]!; if (excluded) await run(a, db => t.exclude(db, a, first, a.batch, excluded));
    const away = await run(a, db => t.carry(db, a, first, a.batch, other, a.secondSupplier)), item = await run(a, db => t.carry(db, a, away, other, a.batch, a.supplier)); return { a, other, first, item }; };
  const revive = (db: pg.Client, a: h.Batch, line: string) => db.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE line_id=$1", [line, a.user]);
  { const x = await round(); assert.deepEqual(await lines(x.a, x.a.batch), [x.item.line]); assert.deepEqual(await lines(x.a, x.other), [], "다 떠난 차수는 0줄");
    // 줄을 고르는 자리만 옛 조건으로 되돌리면 두 줄이 실린다.
    assert.equal(await changed(x.a, create, "WHERE x.seller_id=sid AND x.batch_id=b.id AND x.ended_at IS NULL AND", "WHERE x.seller_id=sid AND x.batch_id=b.id AND", async db => (await t.saved(db, await t.save(db, x.a.batch))).length), 2);
    h.rejected(await changed(x.a, "so_template_snapshot_complete", " AND l.ended_at IS NULL", "", async db => (await outcome((async () => { await t.save(db, x.a.batch); await flush(db); })())).error), "완료 검사가 끝난 줄까지 셈", { by: "so_template_snapshot_complete" }); }
  { const x = await round({}); assert.deepEqual(await lines(x.a, x.a.batch), [x.item.line], "옛 제외가 있는 A→B→A");
    assert.deepEqual(await changed(x.a, create, " AND e.line_id=x.id", "", async db => t.saved(db, await t.save(db, x.a.batch))), [], "주문으로 견주면 0줄");
    await run(x.a, db => t.exclude(db, x.a, x.item, x.a.batch)); assert.deepEqual(await lines(x.a, x.a.batch), [], "돌아온 줄을 다시 제외");
    await deny("같은 줄의 두 번째 제외", x.a, { code: "23505", constraint: "po_exclusions_line_once" }, db => t.exclude(db, x.a, x.item, x.a.batch));
    await run(x.a, db => revive(db, x.a, x.first.line)); assert.deepEqual(await lines(x.a, x.a.batch), [], "옛 줄을 되살려도 새 줄은 제외"); await run(x.a, db => revive(db, x.a, x.item.line)); assert.deepEqual(await lines(x.a, x.a.batch), [x.item.line], "돌아온 줄을 되살림"); }
  { const x = await round({}); await run(x.a, db => revive(db, x.a, x.first.line)); await run(x.a, db => t.exclude(db, x.a, x.item, x.a.batch)); assert.deepEqual(await lines(x.a, x.a.batch), [], "옛 줄은 되살렸고 새 줄은 제외"); }
  { // 줄을 끝낸 뒤 제외를 적는 순서(TRN-ORD-35). 끝난 줄에 붙고, 돌아온 줄은 빼지 않는다.
    const a = await make(1, closed), i = a.items[0]!; await run(a, async db => { await t.leave(db, i, a.batch); await t.exclude(db, a, i, a.batch, { reason: "매칭 필요" }); }); assert.equal((await h.one(root, "SELECT line_id l FROM po_exclusions WHERE batch_id=$1", [a.batch])).l, i.line);
    const line = await run(a, db => h.assign(db, a, i, a.batch, a.supplier)); assert.deepEqual(await lines(a, a.batch), [line]);
    const identity = "so_template_exclusion_identity", other = await next(a), many = await make(2, closed);
    await deny("줄이 없는 제외", a, { by: identity, message: "제외할 발주 줄이 먼저 있어야 함" }, db => t.exclude(db, a, i, other)); await deny("제외한 줄 변경", a, { by: identity, message: "제외한 줄 변경 금지" }, db => db.query("UPDATE po_exclusions SET line_id=$2 WHERE batch_id=$1", [a.batch, line]));
    await deny("다른 주문의 줄", many, { code: "23503", constraint: "po_exclusions_line" }, async db => { await t.exclude(db, many, many.items[0]!, many.batch, { line_id: many.items[1]!.line }); await flush(db); }); }
  ok("TS02 A→B→A는 한 줄(제외 없음·옛 제외·되살림), 돌아온 줄을 다시 제외하고 되살림, 줄을 끝낸 뒤의 제외. 조건을 빼면 두 줄·0줄");

  // TS03 남은 발주 줄을 읽는 다른 함수도 같은 줄을 본다.
  { const x = await round({}), a = x.a, items = [x.item.item];
    const reads: [string, (db: pg.Client) => Promise<unknown>, unknown, unknown][] = [
      ["so_handoff_open_items", async db => (await h.one(db, "SELECT so_handoff_open_items($1,$2) r", [a.seller, a.batch])).r, items, []],
      ["so_self_line_kept", async db => (await h.one(db, "SELECT so_self_line_kept($1,$2) r", [a.seller, x.item.line])).r, true, false]];
    for (const [name, read, want, without] of reads) { assert.deepEqual(await read(root), want, name); assert.deepEqual(await changed(a, name, " AND x.line_id=l.id", "", async db => { await db.query("RESET ROLE"); return read(db); }), without, `${name} 변이`); }
    // 확인완료의 셈: 보낸 뒤에만 센다. 양식 snapshot 없이 확정한 차수에서 본다.
    const sent = async (db: pg.Client) => { await db.query("RESET ROLE; SET LOCAL session_replication_role=replica"); await db.query("UPDATE fulfillment_runs SET state='발주전송됨' WHERE id=$1", [x.item.run]); return (await h.one(db, "SELECT waiting w FROM so_batch_answer_counts($1,$2)", [a.seller, a.batch])).w; };
    assert.equal(await changed(a, "so_batch_answer_counts", " AND x.line_id=l.id", " AND x.line_id=l.id ", sent), 1); assert.equal(await changed(a, "so_batch_answer_counts", " AND x.line_id=l.id", "", sent), 0);
    // 홈의 보낼 발주: 돌아온 줄의 상품을 빼먹으면 거부한다.
    const elsewhere = await t.owner(root, a, () => insert(root, "products", { seller_id: a.seller, name: "다른 상품" }));
    const due = async (db: pg.Client, products: string[]) => { const s = await t.home(db, a); return insert(db, "read_snapshot_tasks", { seller_id: a.seller, snapshot_id: s, action_key: "send_batch", target_kind: "batch", target_id: a.batch, category: "발주·상품", relation: "product", urgent: false, position: 1, product_ids: products, derived_on_read: true }); };
    const good = await outcome(due(app, [a.product])); await app.query("ROLLBACK"); assert.ifError(good.error); const bad = await outcome(due(app, [elsewhere])); await app.query("ROLLBACK"); h.rejected(bad.error, "보낼 발주의 상품 누락", { by: "so_read_snapshot_guard", message: "보낼 발주에 든 상품 누락" });
    const guard = await def("so_read_snapshot_guard"); assert.equal(guard.split(" AND e.line_id=x.id").length, 2); await root.query(guard.replace(" AND e.line_id=x.id", "")); const loose = await outcome(due(app, [elsewhere])); await app.query("ROLLBACK"); await root.query(guard); assert.ifError(loose.error); }
  for (const name of ["so_batch_facts", "so_template_binding_guard", "so_freeze_guard"]) assert(!(await def(name)).includes("po_exclusions"), `${name}은 제외 기록을 읽지 않음`);
  { const readers = (await root.query("SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosrc ~ 'NOT EXISTS\\(SELECT 1 FROM public\\.po_exclusions' ORDER BY 1")).rows.map(r => r.proname as string);
    assert.deepEqual(readers, ["so_batch_answer_counts", create, "so_exclusion_revive_guard", "so_freeze_multiplier", "so_handoff_open_items", "so_order_link_guard", "so_read_snapshot_guard", "so_self_line_kept", "so_template_snapshot_complete"]); for (const name of readers) assert(/order_item_id=(\w)\.order_item_id AND [ex]\.line_id=\1\.id AND /.test(await def(name)), name); }
  ok("TS03 파일 판·확인완료의 셈·자체 출고 목록·홈의 보낼 발주도 줄로 읽음. 제외를 읽는 함수는 아홉뿐이고 모두 줄로 읽음");

  // TS04 구성 SKU의 공급처. 두 경로(대체 공급처, 상품 공급처 변경) 모두에서 본다.
  const split: h.Rule = { by: create, message: "구성 SKU의 다른 공급처로 분할 발주 불가" };
  const kit = async (extra: ("old" | "new" | null)[], how: "대체" | "변경") => { const a = await make(1, how === "대체" ? { upto: "전달됨" } : closed), to = await next(a);
    await t.owner(root, a, async () => { for (const s of extra) { const sku = await insert(root, "skus", { seller_id: a.seller, code: id(), name: "세트 구성", supplier_id: s === null ? null : s === "old" ? a.supplier : a.secondSupplier }); await insert(root, "option_components", { seller_id: a.seller, sale_option_id: a.option, sku_id: sku, units: 1 }); }
      if (how === "변경") await root.query("UPDATE products SET default_supplier_id=$1 WHERE id=$2", [a.secondSupplier, a.product]); });
    const i = await run(a, db => how === "대체" ? t.substitute(db, a, a.items[0]!, to, a.secondSupplier) : t.carry(db, a, a.items[0]!, a.batch, to, a.secondSupplier)); return { a, to, i }; };
  for (const how of ["대체", "변경"] as const) {
    for (const extra of [[], ["old"], [null]] as ("old" | null)[][]) { const x = await kit(extra, how); assert.deepEqual(await lines(x.a, x.to), [x.i.line], `${how} ${extra.join()}`); }
    const x = await kit(["new"], how); await deny(`${how} 갈린 구성`, x.a, split, db => t.save(db, x.to)); assert.equal(await mutant(x.a, create, "IF sku_suppliers>1 THEN", "IF false THEN", db => t.save(db, x.to)), undefined);
  }
  // NULL과 다른 한 곳: 차수와도 상품과도 다른 셋째 공급처 하나뿐이면 갈린 것이 아니다.
  for (const how of ["대체", "변경"] as const) { const x = await kit([null], how), third = await t.owner(root, x.a, async () => { const key = await insert(root, "suppliers", { seller_id: x.a.seller, name: "셋째", kind: "supplier", contact_ref: "합성", delivery_channel: "manual", send_mode: "manual", confirmation_due_rule: "합성" }); await root.query("UPDATE skus SET supplier_id=$2 WHERE id=$1", [x.a.sku, key]); return key; });
    assert.deepEqual((await root.query("SELECT k.supplier_id s FROM option_components c JOIN skus k ON k.id=c.sku_id WHERE c.sale_option_id=$1 ORDER BY k.supplier_id NULLS LAST", [x.a.option])).rows.map(r => r.s), [third, null]); assert(![x.a.supplier, x.a.secondSupplier].includes(third)); assert.deepEqual(await lines(x.a, x.to), [x.i.line], `${how} NULL과 다른 한 곳`); }
  // 상품의 공급처를 바꿀 때 SKU를 고치는 문장(§16.2). 묶음 전체를 바꾸거나 전체를 둔다.
  { const names = ["seller", "options", "old", "new"], change = documented("sku-supplier-change", names);
    const scene = async (shared: "new" | "old" | "none", query = change) => { const a = await make(1, closed), s = { seller_id: a.seller };
      return t.owner(root, a, async () => { const sku = (supplier: string | null) => insert(root, "skus", { ...s, code: id(), name: "묶음", supplier_id: supplier }), part = (option: string, key: string) => insert(root, "option_components", { ...s, sale_option_id: option, sku_id: key, units: 1 });
        const second = await sku(a.supplier), third = await insert(root, "suppliers", { ...s, name: "셋째", kind: "supplier", contact_ref: "합성", delivery_channel: "manual", send_mode: "manual", confirmation_due_rule: "합성" }), nothing = await sku(null), foreign = await sku(third); await part(a.option, second);
        const mate = await insert(root, "sale_options", { ...s, product_id: a.product, name: "비교 옵션" }); await part(mate, nothing); await part(mate, foreign);
        if (shared !== "none") { const other = await insert(root, "products", { ...s, name: "SKU를 함께 쓰는 상품", default_supplier_id: shared === "new" ? a.secondSupplier : a.supplier }), o = await insert(root, "sale_options", { ...s, product_id: other, name: "함께" }); await part(o, second); await part(o, await sku(a.supplier)); }
        await root.query("UPDATE products SET default_supplier_id=$1 WHERE id=$2", [a.secondSupplier, a.product]); const done = (await query(root, a.seller, [a.option, mate], a.supplier, a.secondSupplier)).rowCount;
        const of = async (option: string) => (await root.query("SELECT k.supplier_id s FROM option_components c JOIN skus k ON k.id=c.sku_id WHERE c.sale_option_id=$1", [option])).rows.map(r => r.s as string | null);
        assert.deepEqual(new Set(await of(mate)), new Set([null, third]), "NULL과 셋째 공급처는 그대로"); return { done, kinds: new Set(await of(a.option)).size, moved: (await of(a.option)).every(k => k === a.secondSupplier) }; }); };
    assert.deepEqual(await scene("none"), { done: 2, kinds: 1, moved: true }); assert.deepEqual(await scene("new"), { done: 3, kinds: 1, moved: true }, "함께 쓰는 상품도 새 공급처"); assert.deepEqual(await scene("old"), { done: 0, kinds: 1, moved: false }, "함께 쓰는 상품이 옛 공급처에 남음");
    // 묶음을 보지 않고 한 SKU씩 고르면 멀쩡한 세트가 갈리거나, 남아야 할 SKU가 바뀐다.
    const loose = await scene("old", documented("sku-supplier-change", names, ["\n                AND NOT EXISTS (SELECT 1 FROM staying s WHERE s.start_id = l.start_id)", ""])); assert(loose.done! > 0); }
  ok("TS04 구성 SKU: 하나·모두 옛 공급처·NULL 섞임(차수·상품과 다른 한 곳 포함)은 저장, 갈린 세트만 23514(대체 공급처와 상품 공급처 변경 모두). SKU를 고치는 문장은 묶음 전체를 바꾸거나 둠");

  // TS05 품목명은 공급처와 판매 옵션의 짝이다. 비워 둔 대체 공급처 주문만 빠지고 나머지는 저장된다.
  { const x = await make(1, { upto: "전달됨" }), to = await next(x), version = await run(x, db => t.template(db, x.secondSupplier)), i = await run(x, db => t.substitute(db, x, x.items[0]!, to, x.secondSupplier));
    const fine = await t.owner(root, x, () => insert(root, "sale_options", { seller_id: x.seller, product_id: x.product, name: "이름 있는 옵션" })); await t.owner(root, x, () => insert(root, "option_components", { seller_id: x.seller, sale_option_id: fine, sku_id: x.sku, units: 1 }));
    await run(x, db => t.itemName(db, fine, x.secondSupplier, "대체 품목")); const mate = await run(x, db => t.order(db, x, to, x.secondSupplier, fine));
    await deny("이름이 빈 줄을 제외하지 않음", x, { by: create, message: "양식 필수 공급처 품목명 누락" }, db => t.save(db, to));
    const snap = await run(x, async db => { await t.missing(db, x, i, to, x.secondSupplier, version); return t.save(db, to); }); assert.deepEqual((await root.query("SELECT line_id,supplier_item_name_text n FROM batch_template_line_snapshots WHERE snapshot_id=$1", [snap])).rows, [{ line_id: mate.line, n: "대체 품목" }]);
    const names = async () => (await root.query("SELECT supplier_id s,item_name n FROM sale_option_supplier_items WHERE sale_option_id=$1 ORDER BY n", [x.option])).rows;
    await run(x, db => t.itemName(db, x.option, x.supplier, "가 옛 이름")); await run(x, db => t.itemName(db, x.option, x.secondSupplier, "나 새 이름")); await t.owner(root, x, () => root.query("UPDATE products SET default_supplier_id=$1 WHERE id=$2", [x.secondSupplier, x.product]));
    assert.deepEqual(await names(), [{ s: x.supplier, n: "가 옛 이름" }, { s: x.secondSupplier, n: "나 새 이름" }], "상품의 공급처를 바꿔도 옛 이름이 남음");
    const stranger = await make(1, closed); await deny("다른 판매자의 공급처", x, { code: "42501", by: "so_set_supplier_item_name", message: "옵션/공급처 범위 밖" }, db => t.itemName(db, x.option, stranger.supplier, "남의 공급처")); }
  { // 이름을 적으면 옵션의 판이 올라, 파일을 아직 연결하지 않은 다른 발주서의 snapshot은 다시 저장해야 한다.
    const x = await make(1, closed), link = async (db: pg.Client, snap: string) => { const file = await usableFile(db); await insert(db, "batch_preview_assets", { seller_id: x.seller, batch_id: x.batch, batch_revision: (await h.one(db, "SELECT batch_revision r FROM batch_template_snapshots WHERE id=$1", [snap])).r, asset_id: file, template_snapshot_id: snap }); };
    await run(x, async db => { await t.template(db, x.supplier); await t.itemName(db, x.option, x.supplier, "원래 이름"); }); const early = await run(x, db => t.save(db, x.batch)), linked = await run(x, async db => { const s = await t.save(db, x.batch); await link(db, s); return s; });
    const text = async (snap: string) => (await h.one(root, "SELECT supplier_item_name_text n FROM batch_template_line_snapshots WHERE snapshot_id=$1", [snap])).n;
    await run(x, db => t.itemName(db, x.option, x.secondSupplier, "대체 이름")); await deny("이름을 적기 전 snapshot의 파일 연결", x, { code: "40001", by: "so_template_binding_guard" }, db => link(db, early));
    assert.deepEqual([await text(early), await text(linked)], ["원래 이름", "원래 이름"]); await run(x, async db => link(db, await t.save(db, x.batch))); await run(x, db => t.save(db, x.batch)); }
  ok("TS05 이름을 비운 대체 공급처 주문만 빠지고 나머지는 저장. 옛 짝의 이름이 남고 남의 공급처는 42501. 다른 발주서의 연결 전 snapshot은 40001 뒤 다시 저장");

  // TS06 예외의 짝. 다른 종류의 유일 조건은 그대로다.
  const x = await make(1, closed), other = await next(x), [v1, v2] = await run(x, async db => [await t.template(db, x.supplier), await t.template(db, x.secondSupplier)] as const), first = x.items[0]!;
  const one = await run(x, db => t.missing(db, x, first, x.batch, x.supplier, v1)), away = await run(x, db => t.carry(db, x, first, x.batch, other, x.secondSupplier)), two = await run(x, db => t.missing(db, x, away, other, x.secondSupplier, v2));
  const supplierOf = async (key: string) => (await h.one(root, "SELECT supplier_id s FROM exceptions WHERE id=$1", [key])).s; assert.deepEqual([await supplierOf(one.exception), await supplierOf(two.exception)], [x.supplier, x.secondSupplier]);
  await deny("같은 짝의 열린 예외 둘", x, { code: "23505", constraint: "exception_open_template" }, db => t.exception(db, x, first.item)); await deny("다른 종류의 둘째", x, { code: "23505", constraint: "exception_open_cause" }, async db => { for (let n = 0; n < 2; n++) await t.exception(db, x, first.item, { kind: "supplier_unavailable" }); });
  await deny("다른 종류에 공급처", x, { constraint: "exceptions_supplier_scope" }, db => t.exception(db, x, first.item, { kind: "supplier_unavailable", supplier_id: x.supplier })); await deny("예외의 공급처 변경", x, { by: "so_exception_supplier" }, db => db.query("UPDATE exceptions SET supplier_id=$2 WHERE id=$1", [one.exception, x.secondSupplier]));
  { const y = await make(1, closed), v = await run(y, db => t.template(db, y.supplier)), wrong = (db: pg.Client) => t.missing(db, y, y.items[0]!, y.batch, y.supplier, v, { exception: { supplier_id: y.secondSupplier } });
    await deny("근거와 예외의 공급처가 다름", y, { by: "so_template_exclusion_guard", message: "양식 누락 예외의 공급처 불일치" }, wrong); assert.equal(await mutant(y, "so_template_exclusion_guard", "x.supplier_id IS DISTINCT FROM NEW.supplier_id", "false", wrong), undefined);
    await deny("다른 판매자의 공급처", y, { code: "23503", constraint: "exceptions_supplier" }, async db => { await t.exception(db, y, y.items[0]!.item, { supplier_id: x.supplier }); await flush(db); }); }
  { // 공급처를 알 수 없는 예외도 같은 원인에 하나다. 이행이 없는 주문이라 채울 공급처가 없다.
    const [bare, spare] = await t.owner(root, x, async () => { const add = async () => insert(root, "order_items", { seller_id: x.seller, order_id: x.order, sales_source_id: x.source, external_order_item_id: id(), sale_option_id: x.option, ...await linked(root, x.seller, x.source, x.option), quantity: 1, name_snapshot: "상품", option_snapshot: "옵션", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() }); return [await add(), await add()] as const; });
    const blank = await run(x, db => t.exception(db, x, bare)); assert.equal(await supplierOf(blank), null);
    await deny("공급처가 빈 같은 원인의 열린 예외 둘", x, { code: "23505", constraint: "exception_open_template" }, db => t.exception(db, x, bare));
    // 종류를 바꿔 양식 누락이 되거나 벗어나면 공급처를 알 근거가 없다.
    const kinds: h.Rule = { by: "so_exception_supplier", message: "양식 누락 예외의 종류 변경 금지" }, to = (key: string, kind: string) => (db: pg.Client) => db.query("UPDATE exceptions SET kind=$2 WHERE id=$1", [key, kind]), plain = await run(x, db => t.exception(db, x, spare, { kind: "supplier_unavailable" }));
    await deny("다른 종류에서 양식 누락으로", x, kinds, to(plain, "template_required_missing")); await deny("공급처가 빈 양식 누락에서 다른 종류로", x, kinds, to(blank, "claim_check")); await deny("공급처가 있는 양식 누락에서 다른 종류로", x, kinds, to(one.exception, "claim_check"));
    const known = await run(x, db => t.exception(db, x, spare, { supplier_id: x.supplier }));
    await run(x, to(plain, "claim_check")); await run(x, to(blank, "template_required_missing")); for (const key of [plain, blank, known]) await run(x, db => h.move(db, x.seller, "EXC-01", key, { owner: x.user }));
    assert.deepEqual((await root.query("SELECT kind k,state s,supplier_id p FROM exceptions WHERE id=ANY($1) ORDER BY array_position($1,id)", [[plain, blank, known]])).rows, [{ k: "claim_check", s: "담당중", p: null }, { k: "template_required_missing", s: "담당중", p: null }, { k: "template_required_missing", s: "담당중", p: x.supplier }]); }
  ok("TS06 같은 주문이라도 공급처가 다르면 예외 두 건. 같은 짝은 공급처가 비어도 23505, 다른 종류는 전과 같이 23505, 공급처를 비우면 이행에서 채움. 양식 누락으로 들어오거나 나가는 종류 변경은 23514");

  // TS07 홈 할 일. 짝마다 한 줄이고, 지금 열만 쓰는 서버의 행은 그대로 들어간다.
  const task = async (rows: [string[], Record<string, unknown>?][]) => { const s = await t.home(app, x); let n = 0; for (const [keys, more] of rows) await t.nameTask(app, x, s, ++n, keys, more); return s; };
  const stored = async (rows: [string[], Record<string, unknown>?][]) => { const s = await task(rows); await app.query("COMMIT"); return (await root.query("SELECT supplier_id s FROM read_snapshot_tasks WHERE snapshot_id=$1 ORDER BY position", [s])).rows.map(r => r.s as string | null); };
  const refuse = async (label: string, rule: h.Rule, rows: [string[], Record<string, unknown>?][]) => { const r = await outcome(task(rows)); await app.query("ROLLBACK"); h.rejected(r.error, label, rule); };
  const A = one.exception, B = two.exception, guard = "so_read_snapshot_guard", once = "read_snapshot_tasks_target_once";
  assert.deepEqual(await stored([[[A], { supplier_id: x.supplier }], [[B], { supplier_id: x.secondSupplier }]]), [x.supplier, x.secondSupplier]); assert.deepEqual(await stored([[[A]], [[B]]]), [x.supplier, x.secondSupplier], "비우면 근거에서 채움");
  assert.deepEqual(await stored([[[A, B]]]), [null], "두 공급처를 한 줄에 합친 지금 서버의 행"); assert.deepEqual(await stored([[[A]], [[A], { action_key: "mapping_missing_fields" }]]), [x.supplier, null]);
  await refuse("같은 짝 두 번", { code: "23505", constraint: once }, [[[A]], [[A], { supplier_id: x.supplier }]]); await refuse("같은 다른 종류 두 번", { code: "23505", constraint: once }, [[[A], { action_key: "mapping_missing_fields" }], [[B], { action_key: "mapping_missing_fields" }]]);
  await refuse("근거와 다른 공급처", { by: guard, message: "품목명 할 일의 공급처와 예외 근거 불일치" }, [[[A], { supplier_id: x.secondSupplier }]]); await refuse("두 공급처의 근거에 한 공급처", { by: guard, message: "품목명 할 일의 공급처와 예외 근거 불일치" }, [[[A, B], { supplier_id: x.supplier }]]); await refuse("다른 할 일에 공급처", { constraint: "read_snapshot_tasks_supplier" }, [[[A], { action_key: "mapping_missing_fields", supplier_id: x.supplier }]]);
  ok("TS07 같은 옵션 두 공급처의 할 일 두 줄. 같은 짝과 같은 종류 두 번은 23505, 지금 열만 쓰는 INSERT는 통과");

  // TS08 발주 준비(§22.6): 다른 공급처의 품목명 할 일이 열려 있어도 옵션을 빼지 않는다.
  { const names = ["seller", "on_sale_options", "waiting_items"], read = async (query: ReturnType<typeof documented>) => (await query(root, x.seller, [x.option], [])).rows[0], sql = documented("preparation", names);
    const resolve = (key: string) => run(x, async db => { const at = await h.now(db); await db.query("UPDATE exceptions SET state='자동해소됨',version=version+1,resolved_at=$2 WHERE id=$1", [key, at]); const rule = await h.one(db, "SELECT transition_id t FROM so_transition_rules() WHERE domain='exception' AND from_state='열림' AND to_state='자동해소됨'"); await insert(db, "state_events", { seller_id: x.seller, domain: "exception", exception_id: key, transition_id: rule.t, from_state: "열림", to_state: "자동해소됨", actor_type: "system", occurred_at: at, policy_revision: "T277-205", correlation_id: id(), aggregate_version: 1 }); });
    assert.deepEqual([(await read(sql)).excluded, (await read(sql)).supplier_item_name_missing], [true, true], "지금 공급처의 할 일"); await resolve(A);
    assert.deepEqual([(await read(sql)).excluded, (await read(sql)).supplier_item_name_missing], [false, true], "대체 공급처의 할 일만 열림"); assert.equal((await read(documented("preparation", names, [" AND t.supplier_id = c.supplier_id", ""]))).excluded, true);
    await run(x, db => t.exception(db, x, first.item, { supplier_id: x.supplier })); }
  ok("TS08 대체 공급처의 할 일이 열려 있어도 발주 준비 안 됨에 남음. 풀린 짝은 다시 열 수 있음");
  // TS09 옛 제외가 남은 채 돌아온 주문은 닫기(§24.11)에서도 남은 줄이다. 줄로 견주지 않으면 배정 검사로 넘어가거나, 배정이 없으면 그대로 닫힌다.
  const linesLeft: h.Rule = { by: "so_closed_batch_guard", message: "남은 발주 줄이 있는 차수는 취소할 수 없음" }, left = async (a: h.Batch, batch: string) => [(await h.one(root, "SELECT cardinality(so_handoff_open_items($1,$2)) n", [a.seller, batch])).n, await b.count("po_assignments WHERE batch_id=$1", [batch])];
  const stateOf = async (batch: string) => (await h.one(root, "SELECT state s FROM purchase_orders WHERE id=$1", [batch])).s;
  for (const name of t.closings) for (const assigned of [true, false]) {
    const a = await make(1, closed), label = `${name} 돌아온 줄${assigned ? "" : "(배정 없음)"}`, other = await next(a), onward = await next(a, a.supplier, 9), home = await run(a, db => t.returned(db, a, other, assigned)), i = assigned ? home : await run(a, db => t.bare(db, a, home)), shut = (db: pg.Client) => t.close(db, a, a.batch, name); await run(a, db => t.ready(db, a, a.batch, name));
    await deny(label, a, linesLeft, shut); assert.deepEqual(await left(a, a.batch), [1, assigned ? 1 : 0]); const before = await mutant(a, "so_handoff_open_items", " AND x.line_id=l.id", "", shut);
    if (assigned) h.rejected(before, `${label} 변이`, { by: "so_closed_batch_guard", message: "배정이 남은 차수는 취소할 수 없음" }); else assert.equal(before, undefined, `${label} 변이는 닫힘`);
    await run(a, async db => { await t.relocate(db, a, i, a.batch, onward, a.supplier); await shut(db); }); assert.deepEqual([await stateOf(a.batch), await left(a, a.batch)], ["취소됨", [0, 0]], label); assert.equal((await left(a, onward))[0], 1);
  }
  ok("TS09 옛 제외가 남은 채 돌아온 주문이 있으면 TRN-PO-05·38·39가 23514(남은 발주 줄). 옮긴 뒤에는 닫힘");

  // TS10 대체 공급처(TRN-ORD-18)로 온 주문이 든 차수를 닫는다. 옮긴 주문은 새 공급처의 차수에서 양식이 저장된다.
  for (const name of t.closings) {
    const a = await make(2, { upto: "전달됨" }), to = await next(a), items = await run(a, async db => { const all: h.Item[] = []; for (const i of a.items) { await h.move(db, a.seller, "ORD-16", i.run); all.push(await t.relocate(db, a, i, a.batch, to, a.secondSupplier, { order18: true })); } await t.ready(db, a, to, name); return all; }), [i, j] = items as [h.Item, h.Item];
    assert.equal(await b.count("state_events WHERE seller_id=$1 AND transition_id='TRN-ORD-18'", [a.seller]), 2); const back = await next(a, a.supplier, 9), later = await next(a, a.secondSupplier, 9), shut = (db: pg.Client) => t.close(db, a, to, name);
    await deny(`${name} 한 건도 옮기지 않음`, a, linesLeft, shut); await deny(`${name} 한 건만 옮김`, a, linesLeft, async db => { await t.relocate(db, a, i, to, back, a.supplier); await shut(db); });
    // 하나는 다른 공급처로, 하나는 같은 공급처의 다음 차수로 옮긴다.
    const [one, two] = await run(a, async db => { const moved = [await t.relocate(db, a, i, to, back, a.supplier), await t.relocate(db, a, j, to, later, a.secondSupplier)]; await shut(db); return moved; }) as [h.Item, h.Item];
    assert.deepEqual([await stateOf(to), await left(a, to)], ["취소됨", [0, 0]], name); assert.deepEqual([await lines(a, back), await lines(a, later)], [[one.line], [two.line]], `${name} 뒤 새 차수의 양식`);
    // 확정했던 차수(PO-39)는 so_freeze_guard가 먼저 거부한다.
    await deny(`${name} 옛 차수로 다시 넣기`, a, name === "PO-39" ? { by: "so_freeze_guard", message: "전송 확정 차수의 포함 목록 수정 금지" } : { by: "so_self_list_guard", message: "취소된 차수에 발주 줄을 넣을 수 없음" }, db => t.relocate(db, a, two, later, to, a.secondSupplier));
  }
  { // 대체 공급처를 정한 주문이 떠난 옛 차수는 이미 보낸 차수라 "빼기"의 대상이 아니다. 다 떠났으면 시스템이 닫는다.
    const a = await make(1, { upto: "전달됨" }), to = await next(a); await run(a, async db => { await h.move(db, a.seller, "ORD-16", a.items[0]!.run); await t.relocate(db, a, a.items[0]!, a.batch, to, a.secondSupplier, { order18: true }); await h.move(db, a.seller, "PO-12", a.batch); await h.move(db, a.seller, "PO-14", a.batch); await h.fail(db, a); });
    await deny("보낸 옛 차수의 빼기", a, { by: "so_handoff_event_guard" }, db => t.close(db, a, a.batch, "PO-39")); await run(a, db => h.move(db, a.seller, "PO-36", a.batch)); assert.equal(await stateOf(a.batch), "취소됨"); }
  ok("TS10 대체 공급처로 온 주문을 모두 옮기면 닫히고 하나라도 남으면 23514. 새 공급처의 차수에 양식이 저장되고 닫힌 차수로는 돌아가지 못함");

  // TS11 §24.11의 한 방법. 열린 차수, 확정한 차수, 취소된 차수에서 같은 차례로 옮기고 제외는 줄마다 남는다.
  const excludedLine = async (batch: string) => (await root.query("SELECT line_id l FROM po_exclusions WHERE batch_id=$1", [batch])).rows.map(r => r.l);
  for (const from of ["차수열림", "전달실패", "취소됨"]) {
    const a = await make(2, closed), [i, j] = a.items as [h.Item, h.Item], to = await next(a), open = from === "차수열림"; await run(a, async db => { if (from === "전달실패") await t.ready(db, a, a.batch, "PO-39"); if (from === "취소됨") { await h.move(db, a.seller, "PO-01", a.batch); await h.move(db, a.seller, "PO-15", a.batch); } });
    const [p, q] = await run(a, async db => [await t.relocate(db, a, i, a.batch, to, a.secondSupplier, open ? { left: { reason: "매칭 필요" } } : {}), await t.relocate(db, a, j, a.batch, to, a.secondSupplier, { excluded: {} })]) as [h.Item, h.Item];
    assert.deepEqual([await left(a, a.batch), await excludedLine(a.batch), await excludedLine(to), await lines(a, to)], [[0, 0], open ? [i.line] : [], [q.line], [p.line]], `${from}에서 옮김`);
  }
  { // 줄과 배정의 batch_id를 함께 UPDATE하는 방법은 제외한 줄에서 commit 때 거부된다. 제외가 없으면 저장되고, 위의 한 방법은 제외한 줄도 옮긴다.
    const a = await make(2, closed), [i, j] = a.items as [h.Item, h.Item], to = await next(a, a.supplier, 9); await run(a, db => t.exclude(db, a, i, a.batch)); let statements = 0;
    const shift = (k: h.Item, more: (db: pg.Client) => Promise<unknown> = async () => {}) => async (db: pg.Client) => { statements = 0; await db.query("UPDATE po_lines SET batch_id=$2 WHERE id=$1", [k.line, to]); await db.query("UPDATE po_assignments SET batch_id=$2 WHERE order_item_id=$1", [k.item, to]); await more(db); statements = 1; };
    await deny("제외한 줄의 batch_id UPDATE", a, { code: "23503", constraint: "po_exclusions_line" }, shift(i)); assert.equal(statements, 1, "문장이 아니라 commit에서 거부");
    const tried = async (act: (db: pg.Client) => Promise<unknown>) => { await app.query("BEGIN"); await templateContext(app, a); const r = await outcome((async () => { await act(app); await flush(app); })()); await app.query("ROLLBACK"); return r.error; };
    assert.equal(await tried(shift(j)), undefined, "제외하지 않은 줄은 저장됨"); assert.equal(await tried(shift(i, db => db.query("UPDATE po_exclusions SET batch_id=$2 WHERE line_id=$1", [i.line, to]))), undefined, "제외까지 함께 옮기면 저장됨");
    const moved = await run(a, db => t.relocate(db, a, i, a.batch, to, a.supplier)); assert.deepEqual([await excludedLine(a.batch), await excludedLine(to), await lines(a, to), await lines(a, a.batch)], [[i.line], [], [moved.line], [j.line]], "제외한 줄도 한 방법으로 옮겨짐"); }
  { // 이행의 공급처를 바꾸지 않고 다른 공급처의 줄에 넣으면 저장되지 않는다(T277-206). 같은 transaction의 양식 저장은 그보다 먼저 거부한다.
    const a = await make(1, closed), to = await next(a), stray = async (db: pg.Client) => { await t.leave(db, a.items[0]!, a.batch); await h.assign(db, a, a.items[0]!, to, a.secondSupplier); };
    await deny("이행의 공급처를 바꾸지 않고 옮김", a, { by: "so_line_supplier_guard", message: "끝나지 않은 발주 줄과 이행의 공급처가 다름" }, stray); await deny("그 줄의 양식 저장", a, mixed, async db => { await stray(db); await t.save(db, to); }); }
  ok("TS11 §24.11의 차례로 열린·확정한·취소된 차수에서 옮김. 떠난 차수의 제외는 옛 줄, 새 차수의 제외는 새 줄. 이행의 공급처를 빠뜨리면 commit과 양식 저장이 23514. 제외한 줄을 UPDATE로 옮기면 commit에서 23503");

  // TS12 취소된 외부 차수의 제외 기록. 되돌리기만 저장된다.
  { const a = await make(1, closed), i = a.items[0]!, to = await next(a, a.supplier, 9); await run(a, async db => { await t.exclude(db, a, i, a.batch); await h.move(db, a.seller, "PO-01", a.batch); await h.move(db, a.seller, "PO-15", a.batch); }); assert.deepEqual(await left(a, a.batch), [0, 1]);
    const shift = (more = "") => (db: pg.Client, ...values: unknown[]) => db.query(`UPDATE po_exclusions SET batch_id=$2${more} WHERE batch_id=$1`, [a.batch, to, ...values]);
    await deny("지우기", a, { code: "42501", message: "permission denied for table po_exclusions" }, db => db.query("DELETE FROM po_exclusions WHERE batch_id=$1", [a.batch]));
    await deny("다른 차수로 옮기기", a, { code: "23503", constraint: "po_exclusions_line" }, shift()); await deny("줄까지 바꿔 옮기기", a, { by: "so_template_exclusion_identity", message: "제외한 줄 변경 금지" }, async db => { const moved = await t.relocate(db, a, i, a.batch, to, a.supplier); await shift(",line_id=$3")(db, moved.line); });
    // 소유자는 지울 수 있다. 앱의 길이 아니다.
    await root.query("BEGIN"); await templateContext(root, a, "sellerorder_owner"); await root.query("DELETE FROM po_exclusions WHERE batch_id=$1", [a.batch]); await flush(root); assert.equal((await h.one(root, "SELECT cardinality(so_handoff_open_items($1,$2)) n", [a.seller, a.batch])).n, 1); await root.query("ROLLBACK");
    await run(a, db => revive(db, a, i.line)); assert.deepEqual(await left(a, a.batch), [1, 1], "되돌리면 남은 줄이 다시 생김"); }
  ok("TS12 취소된 차수의 제외 기록: 되돌리기는 저장되고, 지우기는 42501, 옮기기는 23503과 23514");
  process.stdout.write(`통과 T277-205 ${b.total()}항목\n`);
} finally { await e.close(); }
