import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { environment } from "./g11-test-env.ts";
import { fixture, snapshot, templateContext } from "./supplier-template-test.ts";
import { id, insert } from "./g11-fixture.ts";
const input = JSON.parse(await readFile(new URL("../../../docs/db/evidence/T277-46-implementation-inputs.json", import.meta.url), "utf8")) as { files: { path: string; sha256: string }[] };
const work = await mkdtemp(join(tmpdir(), "sellerorder-template-ten-"));
const e = await environment("templateupgrade");
try {
  const files = input.files.filter(x => x.path.startsWith("packages/db/migrations/")); assert.equal(files.length, 10);
  for (const f of files) { const data = await readFile(new URL("../../../" + f.path, import.meta.url)); assert.equal(createHash("sha256").update(data).digest("hex"), f.sha256); await copyFile(new URL("../../../" + f.path, import.meta.url), join(work, f.path.split("/").at(-1)!)); }
  await e.migrate(work); const db = await e.client(); await db.query("BEGIN"); const a = await fixture(db); await templateContext(db, a, "sellerorder_owner");
  const legacyFile = await insert(db, "file_assets", { seller_id: a.seller, purpose: "supplier_template", object_key: id(), contains_pii: false, content_hash: "과거 원 값", inspection_state: "사용가능", verified_media_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", verified_byte_size: 1, checked_at: new Date() });
  await db.query("UPDATE suppliers SET template_asset_id=$1 WHERE id=$2", [legacyFile, a.supplier]);
  await db.query("UPDATE purchase_orders SET template_revision=74,frozen_at=clock_timestamp() WHERE id=$1", [a.batch]); await db.query("COMMIT");
  const before = (await db.query("SELECT (SELECT to_jsonb(s) FROM suppliers s WHERE id=$1) supplier,(SELECT to_jsonb(b) FROM purchase_orders b WHERE id=$2) batch", [a.supplier, a.batch])).rows[0];
  const functions = (await db.query("SELECT oid,proname,prosrc,proacl,proowner,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid")).rows;
  await e.migrate(); await e.migrate();
  const after = (await db.query("SELECT (SELECT to_jsonb(s)-'current_template_version_id' FROM suppliers s WHERE id=$1) supplier,(SELECT to_jsonb(b)-'template_snapshot_id'-'slot_released'-'advanced_from_at' FROM purchase_orders b WHERE id=$2) batch", [a.supplier, a.batch])).rows[0]; assert.deepEqual(after, before);
  assert.deepEqual((await db.query("SELECT current_template_version_id FROM suppliers WHERE id=$1", [a.supplier])).rows[0], { current_template_version_id: null });
  assert.deepEqual((await db.query("SELECT template_snapshot_id FROM purchase_orders WHERE id=$1", [a.batch])).rows[0], { template_snapshot_id: null });
  const current = (await db.query("SELECT oid,proname,prosrc,proacl,proowner,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid")).rows;
  // T277-140(DB.md §24), T277-142(§25), T277-157(§23), T277-163(§26), T277-205(§16), T277-184(§27)가 본문만 바꾼 함수
  const rewritten = new Set(["so_mutation_targets", "so_relational_guard", "so_snapshot_immutable", "so_transition_rules", "so_unmatched_cancel_event", "so_finish_asset_purge", "so_refresh_order_retention", "so_retention_source_evidence", "so_purge_pii", "so_terminal_integrity", "so_terminal_integrity_trigger", "so_batch_facts", "so_read_deadline_event", "so_template_binding_guard", "so_create_batch_template_snapshot", "so_set_supplier_item_name", "so_template_exclusion_identity", "so_template_exclusion_guard", "so_template_snapshot_complete", "so_state_event_required", "so_recipient_retention_guard", "so_purge_record_primitive"]);
  for (const f of functions) {
    const actual = current.find(x => x.oid === f.oid); assert(actual);
    // T277-317(§35)은 인증의 users 잠금 한 낱말만 바꿨다. 그 문장만 바꿔 견줘 나머지 본문도 계속 본다.
    const expected = f.proname === "so_auth_lock_user" ? { ...f, prosrc: f.prosrc.replace("WHERE id=p_user FOR UPDATE;", "WHERE id=p_user FOR NO KEY UPDATE;") } : f;
    assert.deepEqual(rewritten.has(f.proname) ? { ...actual, prosrc: f.prosrc } : actual, expected, f.proname);
  }
  const versions = (await readdir(new URL("../migrations/", import.meta.url))).filter(file => file.endsWith(".sql")).sort().map(file => file.split("_")[0]);
  assert.deepEqual((await db.query("SELECT version FROM schema_migrations ORDER BY version")).rows.map(row => row.version), versions);
  // 기존 frozen 자료는 변경하지 않고, 새 생성은 예전 자산을 사용하지 않는 기본 열 경로다.
  await db.query("BEGIN"); const open = await fixture(db); await templateContext(db, open, "sellerorder_owner");
  const asset = await insert(db, "file_assets", { seller_id: open.seller, purpose: "supplier_template", object_key: id(), contains_pii: false, content_hash: "과거", inspection_state: "사용가능", verified_media_type: "application/pdf", verified_byte_size: 1, checked_at: new Date() });
  await db.query("UPDATE suppliers SET template_asset_id=$1 WHERE id=$2", [asset, open.supplier]);
  const defaultSnapshot = await snapshot(db, open);
  assert.deepEqual((await db.query("SELECT template_version_id,template_revision,rule_format_version FROM batch_template_snapshots WHERE id=$1", [defaultSnapshot])).rows[0], { template_version_id: null, template_revision: null, rule_format_version: null });
  await db.query("COMMIT");
  process.stdout.write("통과 FORM-UPGRADE 10→11·재실행·기존 자산/동결판/함수 OID/ACL/인가 그대로·새 판 출처 추정0·legacy 기본 열 생성\n");
} finally { await e.close(); await rm(work, { recursive: true }); }
