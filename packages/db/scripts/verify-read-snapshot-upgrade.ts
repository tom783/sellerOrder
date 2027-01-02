import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lowered } from "./auth-user-lock-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";
const e = await environment("readupgrade");
const directory = await mkdtemp(join(tmpdir(), "sellerorder-read-eleven-"));
try {
  const baseline = JSON.parse(await readFile(new URL("../../../docs/db/evidence/T277-89-inputs.json", import.meta.url), "utf8")) as { migrations: { file: string; sha256: string }[] };
  assert.equal(baseline.migrations.length, 11);
  for (const row of baseline.migrations) {
    const file = new URL("../migrations/" + row.file, import.meta.url);
    assert.equal(createHash("sha256").update(await readFile(file)).digest("hex"), row.sha256);
    await copyFile(file, join(directory, row.file));
  }
  await e.migrate(directory);
  const db = await e.client(); await db.query("BEGIN"); const who = await fixture(db); await db.query("COMMIT");
  const sources = ["products", "sale_options", "order_items", "purchase_orders", "po_lines", "collection_checkpoints", "exceptions"];
  async function facts() {
    const result: Record<string, unknown> = {};
    for (const table of sources) result[table] = (await db.query(`SELECT * FROM ${table} ORDER BY id`)).rows;
    return result;
  }
  // T277-184(DB.md §27), T277-321(§16.5), T277-242(§36.2), T277-295(§27.6.1)가 더한 열은 옛 행에서 비어 있고, 접수 없는 옛 주문의 수량 단위는 listing이다.
  const added: Record<string, unknown> = { slot_released: false, advanced_from_at: null, dispatch_wait_chosen_at: null, quantity_unit: "listing", mapping_multiplier: null, last_unshipped_at: null, undispatched_read_at: null, recipient_not_collected: false, left_unsent: null };
  const original = await facts();
  const functionQuery = "SELECT oid,proname,prosrc,proacl,proowner,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid";
  const functions = (await db.query(functionQuery)).rows;
  await e.migrate(); await e.migrate();
  const now = await facts();
  // T277-365(DB.md §16.6)는 있던 발주 줄에도 번호를 붙인다. 값은 줄마다 달라 모양만 본다.
  for (const row of now.po_lines as Record<string, unknown>[]) { assert.match(String(row.line_number), /^[CDFGHJKMNPQRTVWXY][CDFGHJKMNPQRTVWXY2-9]{7}$/); delete row.line_number; }
  for (const rows of Object.values(now)) for (const row of rows as Record<string, unknown>[]) for (const [key, value] of Object.entries(added)) if (key in row) { assert.equal(row[key], value, key); delete row[key]; }
  assert.deepEqual(now, original);
  const current = (await db.query(functionQuery)).rows;
  // T277-140(DB.md §24), T277-142(§25), T277-157(§23), T277-163(§26), T277-205(§16), T277-184(§27), T277-321(§16.5)이 본문만 바꾼 함수
  const rewritten = new Set(["so_mutation_targets", "so_relational_guard", "so_snapshot_immutable", "so_transition_rules", "so_unmatched_cancel_event", "so_finish_asset_purge", "so_refresh_order_retention", "so_retention_source_evidence", "so_purge_pii", "so_terminal_integrity", "so_terminal_integrity_trigger", "so_batch_facts", "so_read_deadline_event", "so_template_binding_guard", "so_create_batch_template_snapshot", "so_template_snapshot_guard", "so_set_supplier_item_name", "so_template_exclusion_identity", "so_template_exclusion_guard", "so_template_snapshot_complete", "so_state_event_required", "so_recipient_retention_guard", "so_purge_record_primitive"]);
  for (const fn of functions) {
    const actual = current.find(x => x.oid === fn.oid);
    // T277-317(§35)은 두 함수가 users를 잠그는 한 낱말씩만 바꿨다. 그 문장만 바꿔 견줘 나머지 본문도 계속 본다.
    const expected = lowered(fn);
    assert.deepEqual(rewritten.has(fn.proname) ? { ...actual, prosrc: fn.prosrc } : actual, expected, fn.proname);
  }
  assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, (await readdir(new URL("../migrations/", import.meta.url))).filter(x => x.endsWith(".sql")).length);
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshots")).rows[0].n, 0);
  assert.equal((await db.query("SELECT name FROM products WHERE id=$1", [who.product])).rows[0].name, "공급가 상품");
  process.stdout.write("통과 RS-UPGRADE 직전11판 자료 보존·12판 재실행·기존 함수 OID/ACL 그대로·본문은 T277-140이 바꾼 셋만 다름·과거 snapshot/보존값 추정0\n");
} finally { await e.close(); await rm(directory, { recursive: true }); }
