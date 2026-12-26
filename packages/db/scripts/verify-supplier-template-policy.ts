import assert from "node:assert/strict";
import { environment } from "./g11-test-env.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { additionalLine, columns, components, fixture, name, preview, publish, reject, requiredExclusion, snapshot, templateContext } from "./supplier-template-test.ts";

const e = await environment("templatepolicy");
try {
  await e.migrate(); const root = await e.client(), db = await e.client("sellerorder_app");
  for (const count of [0, 1, 2] as const) for (const required of [false, true]) {
    await root.query("BEGIN"); const a = await fixture(root), normal = await additionalLine(root, a);
    await components(root, a, count); await root.query("UPDATE order_items SET quantity=3 WHERE id=$1", [a.item]); await root.query("UPDATE po_lines SET quantity=3 WHERE order_item_id=$1", [a.item]);
    const cols = columns(); cols[2]!.required = required;
    const version = await publish(root, a.supplier, undefined, cols);
    await name(root, a, "대상 품목"); await name(root, normal, "정상 품목"); await root.query("COMMIT");
    await db.query("BEGIN"); await templateContext(db, a);
    if (count === 0 || (count === 2 && required)) {
      if (count === 0) await name(db, a, null);
      await reject(db, `POLICY 구성${count} 누락 제외 없이 파일 생성 금지`, "23514", () => snapshot(db, a), count === 0 ? "MAPPING_INCOMPLETE" : "필수 낱개 수량 미정");
      if (count === 0) await insert(db, "po_exclusions", { seller_id: a.seller, batch_id: a.batch, order_item_id: a.item, reason: "MAPPING_INCOMPLETE", checked_at: new Date() });
      else await requiredExclusion(db, a, version, 3);
    }
    const snap = await snapshot(db, a), file = await preview(db, a, snap);
    const rows = (await db.query("SELECT order_item_id,unit_quantity_text FROM batch_template_line_snapshots WHERE snapshot_id=$1 ORDER BY order_item_id", [snap])).rows;
    assert(rows.some(x => x.order_item_id === normal.item && x.unit_quantity_text === "1"));
    if (count === 1) assert(rows.some(x => x.order_item_id === a.item && x.unit_quantity_text === "6"));
    else if (count === 2 && !required) assert(rows.some(x => x.order_item_id === a.item && x.unit_quantity_text === null));
    else assert(!rows.some(x => x.order_item_id === a.item));
    assert.equal(rows.length, count === 0 || (count === 2 && required) ? 1 : 2);
    await db.query("UPDATE purchase_orders SET template_snapshot_id=$1,template_revision=1,frozen_at=clock_timestamp() WHERE id=$2", [snap, a.batch]);
    await flush(db); await db.query("COMMIT"); assert(file);
    process.stdout.write(`통과 POLICY 구성${count}/필수${required}: 혼합 차수 정상 행 파일·freeze, 미정 행 ${count === 0 ? "MAPPING_INCOMPLETE 제외" : required && count === 2 ? "필수칸 제외/예외 원자 저장" : count === 2 ? "NULL→문자 빈칸 인수" : "3×2 문자6"}\n`);
  }
  await root.query("BEGIN"); const legacy = await fixture(root);
  const asset = await insert(root, "file_assets", { seller_id: legacy.seller, purpose: "supplier_template", object_key: id(), contains_pii: false, content_hash: "예전 양식", inspection_state: "사용가능", verified_media_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", verified_byte_size: 1, checked_at: new Date() });
  await root.query("UPDATE suppliers SET template_asset_id=$1 WHERE id=$2", [asset, legacy.supplier]); await root.query("COMMIT");
  await db.query("BEGIN"); await templateContext(db, legacy); const snap = await snapshot(db, legacy);
  assert.deepEqual((await db.query("SELECT template_version_id,template_revision,rule_format_version FROM batch_template_snapshots WHERE id=$1", [snap])).rows[0], { template_version_id: null, template_revision: null, rule_format_version: null });
  const batchRevision = (await db.query("SELECT batch_revision FROM batch_template_snapshots WHERE id=$1", [snap])).rows[0].batch_revision;
  await reject(db, "POLICY 예전 원본 자산을 출력으로 재사용 금지", "23514", () => insert(db, "batch_preview_assets", { seller_id: legacy.seller, batch_id: legacy.batch, batch_revision: batchRevision, asset_id: asset, template_snapshot_id: snap }));
  await preview(db, legacy, snap);
  await db.query("UPDATE purchase_orders SET template_snapshot_id=$1,template_revision=0,frozen_at=clock_timestamp() WHERE id=$2", [snap, legacy.batch]); await flush(db); await db.query("COMMIT");
  assert.equal((await root.query("SELECT template_asset_id FROM suppliers WHERE id=$1", [legacy.supplier])).rows[0].template_asset_id, asset);
  process.stdout.write("통과 POLICY legacy 양식 없음→기본 열 snapshot/별도 출력·freeze·예전 자산 보존/재사용 거부, 실제 writer/카카오 UI 미검증\n");
} finally { await e.close(); }
