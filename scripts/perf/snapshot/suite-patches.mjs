// 기존 거부 시험을 시제품에서도 끝까지 돌리려고 고치는 곳. 저장소의 시험은 그대로고, 실행기의 작업 사본만 고친다.
// control: 입력만 바꾼 것이라 main에서도 그대로 통과해야 한다(main에도 적용한다). 나머지는 거부하는 함수의 이름이나 먼저 걸리는 규칙만 바꾼다.
import { readFileSync, writeFileSync } from "node:fs";
const V = "so_read_snapshot_task_verify", all = ["main", "p1", "p2"], p2 = ["p2"], p1 = ["p1"], LATEST = "20270199999999";
const late = "이미 있는 행을 다시 넣는 사례라 고유 키가 먼저 거부한다. 규칙 자체는 reject.ts가 새 행으로 본다";
const patches = [
  // 옛 판까지만 migration을 적용하던 시험. 시제품까지 모두 적용해야 대상 함수에 이른다.
  ...["home-unfinished-orders", "home-quantity-unknown", "home-self-ship-resend"].map(name => [name, all, "f.endsWith(\".sql\") && f <= migration", `f.endsWith(".sql") && f <= "${LATEST}"`, "마지막 판까지 적용"]),
  ["home-snapshot-facts", all, `process.argv[2] ?? "20261228060000"`, `"${LATEST}"`, "마지막 판까지 적용"],
  // 입력만 바꿈: 같은 열쇠의 행이 이미 있어 고유 키가 먼저 걸리지 않게 새 줄로 시험한다.
  ["read-snapshot-identity", all, `{ ...good, members: JSON.stringify([{ listing_id: original, mapping_state: "발견됨" }]) }`, `{ ...row(current.snapshot, raw, null, "", "합성 상품", 2), members: JSON.stringify([{ listing_id: original, mapping_state: "발견됨" }]) }`, "새 줄로"],
  ["read-snapshot-identity", all, `{ ...good, members: JSON.stringify([{ listing_id: source, mapping_state: "발견됨", external_product_id: original }]) }`, `{ ...row(current.snapshot, raw, null, "", "합성 상품", 2), members: JSON.stringify([{ listing_id: raw, mapping_state: "발견됨", external_product_id: original }]) }`, "새 줄로"],
  ["read-snapshots", all, `{ ...task, target_key: hash("다른키"), position: 2,`, `{ ...task, action_key: "mapping.other", target_key: hash("다른키"), position: 5,`, "새 줄로"],
  ["read-snapshots", all, `{ ...task, target_key: hash("중복키"), position: 2,`, `{ ...task, action_key: "mapping.other", target_key: hash("중복키"), position: 5,`, "새 줄로"],
  ["dispatch-slot", all, `task({ ...none, target_id: t.b.supplier, exception_ids: [] })`, `task({ ...none, target_id: t.b.supplier })`, "근거를 비우면 CHECK가 먼저 거부하므로 근거를 둔다"],
  ["read-snapshot-identity", all, `{ ...row(exact.snapshot, foreign, original), external_product_id: original }`, `{ ...row(exact.snapshot, foreign, original, "", "합성 상품", options.length + domains.length + 1), external_product_id: original }`, "겹치지 않는 차례로"],
  // 먼저 걸리는 규칙만 다름
  ["read-snapshot-identity", p2, `await refused(app, "P0002", () => insert(app, "read_snapshot_connection_rows", { ...row(exact.snapshot, foreign,`, `await refused(app, "23514", () => insert(app, "read_snapshot_connection_rows", { ...row(exact.snapshot, foreign,`, "없는 원천을 SQLSTATE P0002 대신 23514로 거부한다"],
  ["home-unfinished-orders", p2, `mapping(b, count)), "23503", "같은 seller snapshot 필요")`, `mapping(b, count)), "42501", "row-level security")`, "행 보안이 먼저 거부한다"],
  ["snapshot-remaining", p2, `h.rejected(mixed.error, "남의 차수를 내 스냅샷에", { code: "23503", message: "포함 상품주문 tenant 불일치" })`, `h.rejected(mixed.error, "남의 차수를 내 스냅샷에", { code: "23503", constraint: "read_snapshot_dispatch_items_seller_id_snapshot_id_batch_i_fkey" })`, "외래 키가 먼저 거부한다. SQLSTATE는 같다"],
  ["read-snapshots", p2, `negative("23514", () => insert(app, "read_snapshot_products", productRow(snapshot, { display_revenue: revenue(1000) })))`, `negative("23505", () => insert(app, "read_snapshot_products", productRow(snapshot, { display_revenue: revenue(1000) })))`, late],
  ["read-snapshots", p2, `negative("23514", () => insert(app, "read_snapshot_connection_rows", { ...group, key_digest: hash("잘못된 구성")`, `negative("23505", () => insert(app, "read_snapshot_connection_rows", { ...group, key_digest: hash("잘못된 구성")`, late],
  ["read-snapshots", p2, `await begin(); await negative("23514", () => insert(app, "read_snapshot_products", productRow(snapshot)));`, `await begin(); await negative("23505", () => insert(app, "read_snapshot_products", productRow(snapshot)));`, late],
  ["product-list-snapshot", p2, `await reject(app, "23514", () => insert(app, "read_snapshot_product_list_items", first.row));`, `await reject(app, "23505", () => insert(app, "read_snapshot_product_list_items", first.row));`, late],
  ["home-snapshot-facts", p2, "[\"송장만\", { shipment_id: a.shipment }, `${facts}|송장과 상품주문의 판 불일치`]", "[\"송장만\", { shipment_id: a.shipment }, `${t}_shipment`]", "행 트리거가 없어 CHECK가 먼저 거부한다. SQLSTATE는 같다"],
  ["home-snapshot-facts", p2, "[\"송장만\", { shipment_id: a.shipment }, `${facts}|판 불일치`]", "[\"송장만\", { shipment_id: a.shipment }, `${t}_shipment`]", "행 트리거가 없어 CHECK가 먼저 거부한다. SQLSTATE는 같다"],
  ["home-snapshot-facts", p2, `"23514", facts, "판 불일치"`, `"23514", "${V}", "판 불일치"`, "문장 단위 함수의 이름"],
  ["home-snapshot-facts", p2, "error.where?.includes(`function ${name}(`)", "(error.where?.includes(`function ${name}(`) || name === \"so_read_snapshot_task_facts\" && error.where?.includes(\"function " + V + "(\"))", "문장 단위 함수의 이름"],
  ["snapshot-remaining", p2, `differs = { by: "so_read_snapshot_remaining"`, `differs = { by: "so_read_snapshot_item_verify"`, "문장 단위 함수의 이름"],
  ["template-supplier", p2, `by: "so_read_snapshot_guard", message: "보낼 발주에 든 상품 누락"`, `by: "${V}", message: "보낼 발주에 든 상품 누락"`, "문장 단위 함수의 이름"],
  ["template-supplier", p2, `guard = "so_read_snapshot_guard", once`, `guard = "${V}", once`, "문장 단위 함수의 이름"],
  ["dispatch-slot", p2, `wrong = { by: "so_read_snapshot_guard"`, `wrong = { by: "${V}"`, "문장 단위 함수의 이름"],
  ["dispatch-slot", p2, `other = { by: "so_read_snapshot_guard"`, `other = { by: "${V}"`, "문장 단위 함수의 이름"],
  ["dispatch-slot", p2, `{ code: "23503", by: "so_read_snapshot_guard", message: "처리 대상 tenant 불일치" }`, `{ code: "23503", by: "${V}", message: "처리 대상 tenant 불일치" }`, "문장 단위 함수의 이름"],
  // 변이: 규칙을 뺀 함수도 시제품의 것으로 바꾼다. 빼면 저장돼야 그 규칙이 실제로 막고 있던 것이다.
  ["template-supplier", p2, `const guard = await def("so_read_snapshot_guard");`, `const guard = await def("${V}");`, "변이 대상"],
  ["template-supplier", p2, `"so_read_snapshot_guard", "so_self_line_kept", "so_template_snapshot_complete"]`, `"so_read_snapshot_guard", "${V}", "so_self_line_kept", "so_template_snapshot_complete"]`, "제외를 읽는 함수 목록"],
  ["template-supplier", p1, `"so_read_snapshot_guard", "so_self_line_kept", "so_template_snapshot_complete"]`, `"so_read_snapshot_guard", "so_read_snapshot_remaining", "so_self_line_kept", "so_template_snapshot_complete"]`, "제외를 읽는 함수 목록"],
  ["dispatch-slot", p2, `"so_read_snapshot_guard", "IF ex.kind='dispatch_after_due' AND", "IF false AND"`, `"${V}", "WHEN ex.kind='dispatch_after_due' AND", "WHEN false AND"`, "변이 대상"],
  ["dispatch-slot", p2, `"so_read_snapshot_guard", "IF ex.kind='dispatch_time_missing' AND", "IF false AND"`, `"${V}", "WHEN ex.kind='dispatch_time_missing' AND", "WHEN false AND"`, "변이 대상"],
  ["dispatch-slot", p2, `t.mutant("so_read_snapshot_guard", " WHEN 'supplier' THEN 'suppliers'", ""`, `t.mutant("${V}", "    WHEN 'supplier' THEN (SELECT x.id FROM public.suppliers x WHERE x.seller_id=a.seller_id AND x.id=a.target_id)\\n", ""`, "변이 대상"],
  ["snapshot-remaining", p1, `swap("public.so_self_line_kept(NEW.seller_id,line)", "true")`, `swap("NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음'))", "true")`, "변이 대상"],
  ["snapshot-remaining", p2, `pg_get_functiondef('so_read_snapshot_remaining()'::regprocedure)`, `pg_get_functiondef('so_read_snapshot_item_fill()'::regprocedure)`, "변이 대상"],
  ["snapshot-remaining", p2, `return def.replace(from, () => to); };`, `return def.replace(from, () => to) + "; DROP TRIGGER read_snapshot_check ON read_snapshot_dispatch_items"; };`, "채우는 함수만 틀리면 문장 단위 검사가 거부하므로, 저장되는지 보려면 둘 다 뺀다"],
  ["snapshot-remaining", p2, `stored("DROP TRIGGER read_snapshot_remaining ON read_snapshot_dispatch_items")`, `stored("DROP TRIGGER read_snapshot_remaining ON read_snapshot_dispatch_items; DROP TRIGGER read_snapshot_check ON read_snapshot_dispatch_items")`, "변이 대상"],
  ["snapshot-remaining", p2, `swap("IF NEW.remaining<>kept THEN", "IF false THEN")`, `"DROP TRIGGER read_snapshot_check ON read_snapshot_dispatch_items"`, "변이 대상"],
  ["snapshot-remaining", p2, `["so_read_snapshot_remaining", true]]`, `["so_read_snapshot_item_fill", true], ["so_read_snapshot_item_verify", true]]`, "권한과 search_path"],
];
/** 고친 곳의 목록을 돌려준다. 바꿀 글이 정확히 한 번 나오지 않으면 멈춘다. */
export function patchSuites(variant) {
  const done = [];
  for (const [name, arms, from, to, why] of patches) {
    if (!arms.includes(variant)) continue;
    const path = `packages/db/scripts/verify-${name}.ts`, text = readFileSync(path, "utf8"), count = text.split(from).length - 1;
    if (count < 1 || count > 1 && !["home-snapshot-facts"].includes(name)) throw new Error(`${name}: 바꿀 글이 ${count}번 나옴 · ${from.slice(0, 80)}`);
    writeFileSync(path, text.replaceAll(from, () => to)); done.push({ name, why, control: arms === all });
  }
  return done;
}
