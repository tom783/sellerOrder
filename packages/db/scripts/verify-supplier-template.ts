import assert from "node:assert/strict";
import { environment } from "./g11-test-env.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { columns, components, fixture, layout, name, preview, publish, reject, revision, snapshot, templateContext, upload } from "./supplier-template-test.ts";
import { linked } from "./order-link-fixture.ts";

const e = await environment("templates");
try {
  await e.migrate(); const root = await e.client(); await root.query("BEGIN");
  const a = await fixture(root), b = await fixture(root); await root.query("COMMIT");
  const db = await e.client("sellerorder_app"); await db.query("BEGIN"); await templateContext(db, a);
  const before = await revision(db, "suppliers", a.supplier), v1 = await publish(db, a.supplier); await flush(db);
  assert.equal(await revision(db, "suppliers", a.supplier), String(BigInt(before) + 1n));
  assert.deepEqual((await db.query("SELECT layout_spec,column_specs,revision,created_by_user_id FROM supplier_template_versions WHERE id=$1", [v1])).rows[0], { layout_spec: layout, column_specs: columns(), revision: "1", created_by_user_id: a.user });
  await reject(db, "FORM01 오래된 supplier CAS", "40001", () => publish(db, a.supplier, before));
  await reject(db, "FORM02 app 판 직접 INSERT", "42501", () => db.query("INSERT INTO supplier_template_versions DEFAULT VALUES"));
  await reject(db, "FORM02 app 과거 판 변경", "42501", () => db.query("UPDATE supplier_template_versions SET revision=2 WHERE id=$1", [v1]));
  await reject(db, "FORM02 현재 참조 제거", "23514", () => db.query("UPDATE suppliers SET current_template_version_id=NULL WHERE id=$1", [a.supplier]));
  await reject(db, "FORM03 다른 공급처 현재 참조", "23514", () => db.query("UPDATE suppliers SET current_template_version_id=$1 WHERE id=$2", [v1, a.secondSupplier]));
  const invalid: [string, (x: ReturnType<typeof columns>) => void][] = [
    ["빈 필수", x => { x[0]!.binding = "blank"; }], ["빈 고정값", x => { x[4]!.constant_value = "  "; }],
    ["탭/줄바꿈만인 고정값", x => { x[4]!.constant_value = " \t\n"; }], ["공백뿐인 전체 머리글", x => { for (const c of x) c.header = " \t\n"; }],
    ["다른 연결 고정값", x => { x[0]!.constant_value = "원문 은닉"; }], ["알 수 없는 연결", x => { x[0]!.binding = "script"; }],
    ["열 순서 구멍", x => { x[0]!.position = 2; }], ["숨김 문자열", x => { (x[0] as unknown as Record<string, unknown>).hidden = "true"; }],
    ["중첩 payload", x => { Object.assign(x[0]!.style.body, { raw_xml: "<원본/>" }); }],
    ["숫자 글꼴", x => { (x[0]!.style.body.font as unknown as Record<string, unknown>).size_pt = "11"; }],
    ["NULL 밑줄", x => { (x[0]!.style.body.font as unknown as Record<string, unknown>).underline = null; }],
    ["CSS 색", x => { x[0]!.style.header.fill.foreground_argb = "#FFFF00"; }],
    ["위험 폰트 참조", x => { x[0]!.style.body.font.name = "https://원본"; }],
    ["날짜 null", x => { x[5]!.date_display = null; }], ["날짜 시각", x => { x[5]!.date_display = "yyyy-MM-dd HH:mm"; }],
    ["날짜 대소문자", x => { x[5]!.date_display = "YYYY-MM-DD"; }], ["날짜 개행", x => { x[5]!.date_display = "yyyy-MM-dd\n"; }],
    ["다른 binding 날짜", x => { x[0]!.date_display = "yyyyMMdd"; }],
  ];
  for (const [label, mutate] of invalid) { const value = columns(); mutate(value); await reject(db, `CODEC ${label}`, "23514", () => publish(db, a.supplier, undefined, value)); }
  await reject(db, "CODEC 미지원 판", "23514", () => publish(db, a.supplier, undefined, columns(), 2));
  assert.equal((await db.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [a.supplier])).rows[0].n, 1);
  await reject(db, "FORM04 필수 품목명 미입력", "23514", () => snapshot(db, a));
  const optionBefore = await revision(db, "sale_options", a.option); await name(db, a, "000품목 x 2");
  await reject(db, "FORM04 공백뿐인 품목명", "23514", () => name(db, a, " \t\n"));
  assert(BigInt(await revision(db, "sale_options", a.option)) > BigInt(optionBefore));
  const noOp = await revision(db, "sale_options", a.option); await name(db, a, "000품목 x 2"); assert.equal(await revision(db, "sale_options", a.option), noOp);
  await reject(db, "FORM04 다른 seller 공급처 이름", "42501", () => db.query("SELECT so_set_supplier_item_name($1,$2,$3,'잘못된 이름')", [a.option, b.supplier, noOp]));
  const batchBefore = await revision(db, "purchase_orders", a.batch), snap = await snapshot(db, a), file = await preview(db, a, snap); await flush(db);
  assert.equal(await revision(db, "purchase_orders", a.batch), batchBefore);
  assert.deepEqual((await db.query("SELECT batch_date::text,template_revision,rule_format_version FROM batch_template_snapshots WHERE id=$1", [snap])).rows[0], { batch_date: "2026-12-15", template_revision: "1", rule_format_version: 1 });
  assert.deepEqual((await db.query("SELECT supplier_item_name_text,order_quantity_text,unit_quantity_text FROM batch_template_line_snapshots WHERE snapshot_id=$1", [snap])).rows[0], { supplier_item_name_text: "000품목 x 2", order_quantity_text: "1", unit_quantity_text: "2" });
  const twentyTwo = columns(22); twentyTwo[6]!.binding = "supplier_item_name";
  const v2 = await publish(db, a.supplier, undefined, twentyTwo); await flush(db);
  assert.equal((await db.query("SELECT template_version_id FROM batch_template_snapshots WHERE id=$1", [snap])).rows[0].template_version_id, v1);
  const dates = ["yyyy-MM-dd", "yyyy.MM.dd", "yyyyMMdd", "yyyy/MM/dd"];
  for (const [i, date] of dates.entries()) {
    const c = columns(); c[5]!.date_display = date; await publish(db, a.supplier, undefined, c);
    assert.equal((await db.query("SELECT so_template_date_text('2026-12-15',$1) v", [date])).rows[0].v, ["2026-12-15", "2026.12.15", "20261215", "2026/12/15"][i]);
  }
  const literal = columns(); literal[4]!.constant_value = "=1+1"; const literalVersion = await publish(db, a.supplier, undefined, literal);
  assert.equal((await db.query("SELECT column_specs->4->>'constant_value' v FROM supplier_template_versions WHERE id=$1", [literalVersion])).rows[0].v, "=1+1");
  await db.query("UPDATE purchase_orders SET template_snapshot_id=$1,template_revision=1,frozen_at=clock_timestamp() WHERE id=$2", [snap, a.batch]); await flush(db);
  assert.equal((await db.query("SELECT asset_id FROM batch_preview_assets WHERE template_snapshot_id=$1", [snap])).rows[0].asset_id, file);
  await reject(db, "FORM05 동결 snapshot 교체", "23514", () => db.query("UPDATE purchase_orders SET template_snapshot_id=NULL WHERE id=$1", [a.batch]));
  await reject(db, "FORM05 동결 포함 줄 변경", "23514", () => db.query("UPDATE po_lines SET quantity=2 WHERE id=$1", [a.line]));
  await reject(db, "FORM05 생성 자식 직접 추가", "42501", () => db.query("INSERT INTO batch_template_line_snapshots DEFAULT VALUES"));
  await reject(db, "FORM05 Job 동결 snapshot 누락", "23514", () => upload(db, a, snap, file, "1", { template_snapshot_id: null }));
  await reject(db, "FORM05 Job 다른 파일 자산", "23514", () => upload(db, a, snap, id(), "1"));
  await upload(db, a, snap, file, "1"); await flush(db);
  await name(db, a, "새 현재 품목명"); assert.equal((await db.query("SELECT supplier_item_name_text FROM batch_template_line_snapshots WHERE snapshot_id=$1", [snap])).rows[0].supplier_item_name_text, "000품목 x 2");
  await db.query("COMMIT");
  await root.query("BEGIN"); await templateContext(root, a, "sellerorder_owner");
  for (const table of ["supplier_template_versions", "batch_template_snapshots", "batch_template_line_snapshots"]) {
    await reject(root, `FORM06 owner도 ${table} 불변`, "23514", () => root.query(`DELETE FROM ${table} WHERE seller_id=$1`, [a.seller]));
  }
  await reject(root, "FORM06 guard 독립 supplier 복합 FK", "23503", async () => {
    await root.query("ALTER TABLE suppliers DISABLE TRIGGER template_current");
    await root.query("UPDATE suppliers SET current_template_version_id=$1 WHERE id=$2", [v1, a.secondSupplier]); await root.query("SET CONSTRAINTS supplier_current_template IMMEDIATE");
  });
  await root.query("ROLLBACK");
  await db.query("BEGIN"); await templateContext(db, b);
  assert.equal((await db.query("SELECT * FROM supplier_template_versions WHERE id=$1", [v1])).rowCount, 0);
  await reject(db, "FORM07 타 seller publish", "42501", () => publish(db, a.supplier, "0"));
  await templateContext(db, { ...a, user: b.user }); await reject(db, "FORM07 다른 user 가장", "42501", () => publish(db, a.supplier, "0"));
  await db.query("ROLLBACK");
  for (const role of ["sellerorder_auth", "sellerorder_connector", "sellerorder_cleanup", "sellerorder_delivery"] as const) {
    const denied = await e.client(role); await denied.query("BEGIN"); await denied.query(`SET LOCAL ROLE ${role}`);
    await reject(denied, `FORM07 ${role} 고정값 읽기 금지`, "42501", () => denied.query("SELECT * FROM supplier_template_versions")); await denied.query("ROLLBACK");
  }
  await root.query("BEGIN"); const c = await fixture(root); await templateContext(root, c, "sellerorder_owner");
  // 예정 시각은 뒤 날짜의 발주를 미리 보낼 때만 바뀐다(DB.md §27.5). KST 하루의 끝인 차수를 새로 만든다.
  c.batch = await insert(root, "purchase_orders", { seller_id: c.seller, supplier_id: c.supplier, scheduled_at: "2026-12-14T14:59:59Z", channel_snapshot: "manual", mode_snapshot: "manual", template_revision: 0, send_idempotency_key: id(), state: "차수열림" });
  c.line = await insert(root, "po_lines", { seller_id: c.seller, batch_id: c.batch, fulfillment_id: c.fulfillment, order_item_id: c.item, product_snapshot: "상품", option_snapshot: "옵션", sku_snapshot: [], quantity: 1, supplier_id: c.supplier });
  const defaultSnap = await snapshot(root, c);
  assert.deepEqual((await root.query("SELECT template_version_id,batch_date::text FROM batch_template_snapshots WHERE id=$1", [defaultSnap])).rows[0], { template_version_id: null, batch_date: "2026-12-14" });
  await root.query("COMMIT"); await root.query("BEGIN"); await templateContext(root, c, "sellerorder_owner");
  const exclusionVersion = await publish(root, c.supplier); await name(root, c, "제외 검증 품목");
  await reject(root, "FORM08 구성 SKU 공급처 교차", "23514", async () => { await components(root, c, 2); await root.query("UPDATE skus SET supplier_id=$1 WHERE id=$2", [c.secondSupplier, c.sku]); await snapshot(root, c); }, "구성 SKU의 다른 공급처로 분할 발주 불가");
  const normalOption = await insert(root, "sale_options", { seller_id: c.seller, product_id: c.product, name: "보낼 정상 옵션" });
  await insert(root, "option_components", { seller_id: c.seller, sale_option_id: normalOption, sku_id: c.sku, units: 1 });
  await root.query("SELECT so_set_supplier_item_name($1,$2,$3,'정상 품목')", [normalOption, c.supplier, await revision(root, "sale_options", normalOption)]);
  const normalItem = await insert(root, "order_items", { seller_id: c.seller, order_id: c.order, sales_source_id: c.source, external_order_item_id: id(), sale_option_id: normalOption, ...await linked(root, c.seller, c.source, normalOption), quantity: 1, name_snapshot: "정상", option_snapshot: "옵션", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
  const normalFulfillment = await insert(root, "fulfillment_runs", { seller_id: c.seller, order_item_id: normalItem, supplier_id: c.supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" });
  const normalLine = await insert(root, "po_lines", { seller_id: c.seller, batch_id: c.batch, fulfillment_id: normalFulfillment, order_item_id: normalItem, product_snapshot: "정상", option_snapshot: "옵션", sku_snapshot: [], quantity: 1, supplier_id: c.supplier });
  await root.query("COMMIT"); await root.query("BEGIN"); await templateContext(root, c, "sellerorder_owner");
  await name(root, c, null);
  const exclude = await insert(root, "po_exclusions", { seller_id: c.seller, batch_id: c.batch, order_item_id: c.item, reason: "양식 필수 칸 비어 있음", checked_at: new Date() });
  await reject(root, "FORM08 칸/예외 없는 제외 commit", "23514", () => flush(root));
  const exc = await insert(root, "exceptions", { seller_id: c.seller, kind: "template_required_missing", cause_domain: "order_item", cause_id: c.item, category: "발주", due_at: "2026-12-14T14:59:59Z", immediate_action: false, state: "열림" });
  await insert(root, "exception_targets", { seller_id: c.seller, exception_id: exc, order_item_id: c.item });
  const detail = { seller_id: c.seller, exclusion_id: exclude, batch_id: c.batch, supplier_id: c.supplier, template_version_id: exclusionVersion, exception_id: exc, column_position: 1 };
  await reject(root, "FORM08 배송메모는 제외 근거 불가", "23514", () => insert(root, "po_exclusion_template_columns", { ...detail, column_position: 4 }));
  await reject(root, "FORM08 비필수 칸 제외 근거 불가", "23514", () => insert(root, "po_exclusion_template_columns", { ...detail, column_position: 2 }));
  await insert(root, "po_exclusion_template_columns", detail);
  await flush(root);
  await reject(root, "FORM08 제외 원본 변경", "23514", () => root.query("UPDATE po_exclusions SET reason='클레임 보류' WHERE id=$1", [exclude]), "양식 제외 근거의 원 제외 사실 불변");
  await reject(root, "FORM08 필수 누락 강제 포함 금지", "23514", () => root.query("UPDATE po_exclusions SET override_by=$1,override_at=clock_timestamp() WHERE id=$2", [c.user, exclude]));
  const partial = await snapshot(root, c); await preview(root, c, partial);
  assert.deepEqual((await root.query("SELECT line_id,supplier_item_name_text FROM batch_template_line_snapshots WHERE snapshot_id=$1", [partial])).rows, [{ line_id: normalLine, supplier_item_name_text: "정상 품목" }]);
  await root.query("COMMIT"); await root.query("BEGIN"); await templateContext(root, c, "sellerorder_owner");
  await reject(root, "FORM08 뒤늦은 제외 근거 추가 금지", "23514", () => insert(root, "po_exclusion_template_columns", detail));
  await root.query("SELECT so_set_supplier_item_name($1,$2,$3,NULL)", [normalOption, c.supplier, await revision(root, "sale_options", normalOption)]);
  const rest = await insert(root, "po_exclusions", { seller_id: c.seller, batch_id: c.batch, order_item_id: normalItem, reason: "양식 필수 칸 비어 있음", checked_at: new Date() });
  const restException = await insert(root, "exceptions", { seller_id: c.seller, kind: "template_required_missing", cause_domain: "order_item", cause_id: normalItem, category: "발주", due_at: "2026-12-14T14:59:59Z", immediate_action: false, state: "열림" });
  await insert(root, "exception_targets", { seller_id: c.seller, exception_id: restException, order_item_id: normalItem });
  await insert(root, "po_exclusion_template_columns", { ...detail, exclusion_id: rest, exception_id: restException });
  const empty = await snapshot(root, c); assert.equal((await root.query("SELECT count(*)::int n FROM batch_template_line_snapshots WHERE snapshot_id=$1", [empty])).rows[0].n, 0);
  await reject(root, "FORM08 전부 제외 빈 파일 금지", "23514", () => preview(root, c, empty));
  await reject(root, "FORM08 전부 제외 동결 금지", "23514", () => root.query("UPDATE purchase_orders SET template_snapshot_id=$1,template_revision=1,frozen_at=clock_timestamp() WHERE id=$2", [empty, c.batch]));
  await root.query("COMMIT");
  process.stdout.write(`통과 FORM01~08·CODEC 타입/키18음성·날짜4종·KST·제한 LOGIN/RLS·불변판/현재참조/문자 snapshot, 진단 미구현·실제 writer 미검증\n`);
  assert(v2);
} finally { await e.close(); }
