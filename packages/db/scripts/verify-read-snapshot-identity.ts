import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import { environment, outcome } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";
import { id, insert } from "./g11-fixture.ts";

// DB 전용 합성 자료다. 실제 repository/HTTP 소비 검증은 BE 소유다.
const e = await environment("readidentity");
const directory = await mkdtemp(join(tmpdir(), "sellerorder-read-identity-"));
const hash = (value: string) => createHash("sha256").update(value).digest();
const visibility = hash("identity 합성 가시성");
const original = " IDENTITY-원문-검증 Aa e\u0301 ";
const errors: { code: string; detail: boolean }[] = [];
try {
  const input = JSON.parse(await readFile(new URL("../../../docs/db/evidence/T277-96-inputs.json", import.meta.url), "utf8")) as { migrations: { file: string; sha256: string }[] };
  assert.equal(input.migrations.length, 13);
  for (const row of input.migrations) {
    const file = new URL("../migrations/" + row.file, import.meta.url);
    assert.equal(createHash("sha256").update(await readFile(file)).digest("hex"), row.sha256);
    if (row.file < "20261219030000") await copyFile(file, join(directory, row.file));
  }
  await e.migrate(directory);
  const db = await e.client(); await db.query("BEGIN"); const a = await fixture(db), b = await fixture(db); await db.query("COMMIT");
  const app = await e.client("sellerorder_app"), cleanup = await e.client("sellerorder_cleanup");
  async function begin(client: pg.Client, role = "sellerorder_app", who = a) {
    assert(["sellerorder_owner", "sellerorder_app", "sellerorder_cleanup"].includes(role));
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ"); await client.query(`SET LOCAL ROLE ${role}`);
    await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]);
  }
  async function refused(client: pg.Client, code: string, run: () => Promise<unknown>) {
    await client.query("SAVEPOINT identity_negative"); const r = await outcome(run());
    await client.query("ROLLBACK TO SAVEPOINT identity_negative");
    assert.equal(r.error?.code, code, "예상한 SQLSTATE 거부 필요");
    const error = r.error as Error & { detail?: string };
    const fields = [error.message, ...Object.values(error).filter(x => typeof x === "string")].join("\n");
    assert(!fields.includes(original), "PostgreSQL 오류 필드에 payload 원문이 노출됨");
    errors.push({ code, detail: Boolean(error.detail) });
  }
  async function listing(external: string | null, option = "", name = "합성 상품", who = a) {
    return insert(db, "sales_listings", { seller_id: who.seller, sales_source_id: who.source, source_listing_key: id(), external_product_id: external, product_name_raw: name, option_text_raw: option, mapping_state: "발견됨" });
  }
  async function root(salt = true, client = app) {
    const snapshot = await insert(client, "read_snapshots", { seller_id: a.seller, actor_user_id: a.user, kind: "connection_rows", visibility_digest: visibility, ...(salt ? { request_fingerprint_salt: randomBytes(32) } : {}) });
    const token = await insert(client, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: snapshot, kind: "listing_connection_rows" });
    await insert(client, "read_snapshot_coverage", { seller_id: a.seller, snapshot_id: snapshot, dataset: "connection_rows", state: "uncollected", stale: true });
    return { snapshot, token };
  }
  const row = (snapshot: string, sourceListing: string, external: string | null, option = "", name = "합성 상품", position = 1) => ({
    seller_id: a.seller, snapshot_id: snapshot, sales_source_id: a.source, key_domain: external === null ? "raw_name" : "external_id", key_digest: hash("DB가 재계산"), representative_listing_id: sourceListing,
    display_product_name: name, option_text: option, position, waiting_order_count: 0, members: JSON.stringify([{ listing_id: sourceListing, mapping_state: "발견됨" }]),
  });
  await db.query("BEGIN"); const source = await listing(original, "  옵션 e\u0301  "), raw = await listing(null); await db.query("COMMIT");
  await begin(app); const legacy12 = await root(false); await insert(app, "read_snapshot_connection_rows", row(legacy12.snapshot, source, original, "  옵션 e\u0301  ")); await app.query("COMMIT");
  await copyFile(new URL("../migrations/20261219030000_read_snapshot_fingerprint_salt.sql", import.meta.url), join(directory, "20261219030000_read_snapshot_fingerprint_salt.sql"));
  await e.migrate(directory);
  await begin(app); const legacy13 = await root(); await insert(app, "read_snapshot_connection_rows", row(legacy13.snapshot, source, original, "  옵션 e\u0301  ")); await app.query("COMMIT");
  const facts = (await db.query("SELECT to_jsonb(r) v FROM read_snapshot_connection_rows r ORDER BY id")).rows.map(x => x.v);
  const functionsSql = "SELECT oid,proname,prosrc,proacl,proowner,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid";
  const functions = (await db.query(functionsSql)).rows;
  await e.migrate(); await e.migrate();
  const after = (await db.query(functionsSql)).rows;
  // 050000판은 일반 root의 완결/정리만 확장한다. 나머지 함수와 교체 함수의 보안 메타데이터는 보존한다.
  for (const f of functions) {
    const current = after.find(x => x.oid === f.oid);
    assert(current);
    // 뒤 여덟은 T277-140(DB.md §24), T277-142(§25), T277-157(§23), T277-163(§26), T277-205(§16), T277-184(§27), T277-171(§29), T277-321(§16.5)이 본문만 바꿨다.
    // T277-332(§30.9)도 so_read_ids_valid의 본문만 바꾼다.
    // T277-317(§35)은 인증의 users 잠금 한 낱말만 바꿨다. 그 문장만 바꿔 견줘 나머지 본문도 계속 본다.
    const expected = f.proname === "so_auth_lock_user" ? { ...f, prosrc: f.prosrc.replace("WHERE id=p_user FOR UPDATE;", "WHERE id=p_user FOR NO KEY UPDATE;") } : f;
    assert.deepEqual(["so_read_ids_valid", "so_mutation_targets", "so_relational_guard", "so_read_snapshot_guard", "so_read_snapshot_complete", "so_cleanup_read_snapshots", "so_snapshot_immutable", "so_transition_rules", "so_unmatched_cancel_event", "so_finish_asset_purge", "so_refresh_order_retention", "so_retention_source_evidence", "so_purge_pii", "so_terminal_integrity", "so_terminal_integrity_trigger", "so_batch_facts", "so_read_deadline_event", "so_template_binding_guard", "so_create_batch_template_snapshot", "so_template_snapshot_guard", "so_set_supplier_item_name", "so_template_exclusion_identity", "so_template_exclusion_guard", "so_template_snapshot_complete", "so_state_event_required", "so_recipient_retention_guard", "so_purge_record_primitive"].includes(f.proname) ? { ...current, prosrc: f.prosrc } : current, expected, f.proname);
  }
  const previousGuard = functions.find(x => x.proname === "so_read_snapshot_guard")!;
  const nextGuard = after.find(x => x.oid === previousGuard.oid)!;
  assert.deepEqual({ ...nextGuard, prosrc: previousGuard.prosrc }, previousGuard);
  assert.deepEqual((await db.query("SELECT to_jsonb(r)-'external_product_id' v FROM read_snapshot_connection_rows r ORDER BY id")).rows.map(x => x.v), facts);
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_connection_rows WHERE external_product_id IS NOT NULL")).rows[0].n, 0);
  assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, (await readdir(new URL("../migrations/", import.meta.url))).filter(x => x.endsWith(".sql")).length);
  process.stdout.write("통과 ID01 기존13판 checksum 불변·12판/13판 기존 snapshot 단계 upgrade·원문 backfill0·기존 값/비변경 함수 OID/본문/ACL 불변·14판 반복 적용\n");

  await begin(app); const current = await root();
  const good = { ...row(current.snapshot, source, original, "  옵션 e\u0301  "), external_product_id: original };
  for (const external of [null, "가짜 식별자", original.trim(), original.normalize("NFC"), original.toLowerCase()]) await refused(app, "23514", () => insert(app, "read_snapshot_connection_rows", { ...good, external_product_id: external }));
  await refused(app, "23514", () => insert(app, "read_snapshot_connection_rows", row(current.snapshot, source, original, "  옵션 e\u0301  ")));
  await refused(app, "23514", () => insert(app, "read_snapshot_connection_rows", { ...row(current.snapshot, raw, null), external_product_id: original }));
  await refused(app, "23514", () => insert(app, "read_snapshot_connection_rows", { ...good, option_text: "옵션 é" }));
  await insert(app, "read_snapshot_connection_rows", good);
  await refused(app, "23505", () => insert(app, "read_snapshot_connection_rows", { ...good, position: 2 }));
  for (const bad of [{ id: null }, { position: null }, { position: 0 }, { waiting_order_count: null }, { waiting_order_count: -1 }, { key_domain: null }, { key_domain: "기타" }, { option_text: null }, { display_product_name: null }, { members: null }, { members: "{}" }]) {
    await refused(app, "23514", () => insert(app, "read_snapshot_connection_rows", { ...good, ...bad }));
  }
  await refused(app, "22P02", () => insert(app, "read_snapshot_connection_rows", { ...good, members: JSON.stringify([{ listing_id: original, mapping_state: "발견됨" }]) }));
  await refused(app, "23514", () => insert(app, "read_snapshot_connection_rows", { ...good, members: JSON.stringify([{ listing_id: source, mapping_state: "발견됨", external_product_id: original }]) }));
  await refused(app, "42501", () => insert(app, "read_snapshot_connection_rows", { ...good, seller_id: b.seller }));
  await app.query("COMMIT");
  // RLS가 앱 상세를 생략하는 경우와 달리, 격리 superuser의 실제 제약 상세도 확인한다.
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
  await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]);
  const diagnostic = await root(true, db), diagnosticRow = { ...good, snapshot_id: diagnostic.snapshot };
  await insert(db, "read_snapshot_connection_rows", diagnosticRow);
  await refused(db, "23505", () => insert(db, "read_snapshot_connection_rows", { ...diagnosticRow, position: 2 }));
  for (const bad of [{ id: null }, { position: 0 }, { waiting_order_count: -1 }]) await refused(db, "23514", () => insert(db, "read_snapshot_connection_rows", { ...diagnosticRow, ...bad }));
  await db.query("ROLLBACK");
  const frozen = (await db.query("SELECT external_product_id,option_text,display_product_name,key_domain,key_digest FROM read_snapshot_connection_rows WHERE snapshot_id=$1", [current.snapshot])).rows[0];
  assert.equal(frozen.external_product_id, original); assert.equal(frozen.option_text, "  옵션 e\u0301  ");
  await begin(db, "sellerorder_owner");
  await refused(db, "23514", () => db.query("UPDATE read_snapshot_connection_rows SET external_product_id=$2 WHERE snapshot_id=$1", [current.snapshot, "수정"]));
  await refused(db, "23514", () => db.query("UPDATE read_snapshot_connection_rows SET option_text=$2 WHERE snapshot_id=$1", [current.snapshot, "수정"]));
  await db.query("UPDATE sales_listings SET external_product_id=$2,option_text_raw=$3,product_name_raw=$4 WHERE id=$1", [source, "바뀐 식별자", "바뀐 옵션", "바뀐 상품명"]); await db.query("COMMIT");
  await begin(app);
  assert.equal((await app.query("SELECT * FROM so_lock_read_snapshot($1,'listing_connection_rows',$2,NULL)", [current.token, visibility])).rows[0].snapshot_id, current.snapshot);
  assert.deepEqual((await app.query("SELECT external_product_id,option_text,display_product_name,key_domain,key_digest FROM read_snapshot_connection_rows WHERE snapshot_id=$1", [current.snapshot])).rows[0], frozen);
  await refused(app, "42501", () => app.query("UPDATE read_snapshot_connection_rows SET external_product_id=$2 WHERE snapshot_id=$1", [current.snapshot, original]));
  await refused(app, "22023", () => app.query("SELECT * FROM so_lock_read_snapshot($1,'listing_connection_rows',$2,NULL)", [current.token, hash("바뀐 가시성")])); await app.query("ROLLBACK");
  await begin(app, "sellerorder_app", b);
  assert.equal((await app.query("SELECT count(*)::int n FROM read_snapshot_connection_rows WHERE snapshot_id=$1", [current.snapshot])).rows[0].n, 0);
  await refused(app, "22023", () => app.query("SELECT * FROM so_lock_read_snapshot($1,'listing_connection_rows',$2,NULL)", [current.token, visibility])); await app.query("ROLLBACK");
  await begin(app); await app.query("SELECT set_config('app.user_id',$1,true)", [b.user]);
  assert.equal((await app.query("SELECT count(*)::int n FROM read_snapshot_connection_rows WHERE snapshot_id=$1", [current.snapshot])).rows[0].n, 0); await app.query("ROLLBACK");
  process.stdout.write("통과 ID02 최초 원천 대조·누락/가짜/정규화/영역 불일치 거부·원천 ID/옵션/이름 변경 뒤 같은 snapshot 고정·owner/app 수정 거부·다른 seller/actor RLS와 가시성 거부\n");

  const options = ["", " ", "  ", "옵션", " 옵션 ", "é", "e\u0301", "A", "a"];
  await db.query("BEGIN"); const listings = [];
  for (const option of options) listings.push(await listing("동일 외부 ID", option));
  const domains = [await listing("", "", "빈 외부 ID"), await listing(" ", "", "공백 외부 ID"), await listing("동일명", "", "동일명"), await listing(null, "", "동일명")];
  const foreign = await listing(original, "", "합성 상품", b); await db.query("COMMIT");
  await begin(app); const exact = await root();
  for (const [i, option] of options.entries()) await insert(app, "read_snapshot_connection_rows", { ...row(exact.snapshot, listings[i]!, "동일 외부 ID", option, "합성 상품", i + 1), external_product_id: "동일 외부 ID" });
  const externalValues = ["", " ", "동일명", null], names = ["빈 외부 ID", "공백 외부 ID", "동일명", "동일명"];
  for (const [i, external] of externalValues.entries()) await insert(app, "read_snapshot_connection_rows", { ...row(exact.snapshot, domains[i]!, external, "", names[i]!, options.length + i + 1), external_product_id: external });
  await refused(app, "P0002", () => insert(app, "read_snapshot_connection_rows", { ...row(exact.snapshot, foreign, original), external_product_id: original }));
  await app.query("COMMIT");
  assert.deepEqual((await db.query("SELECT option_text FROM read_snapshot_connection_rows WHERE snapshot_id=$1 AND position<=$2 ORDER BY position", [exact.snapshot, options.length])).rows.map(x => x.option_text), options);
  assert.equal((await db.query("SELECT count(DISTINCT key_digest)::int n FROM read_snapshot_connection_rows WHERE snapshot_id=$1", [exact.snapshot])).rows[0].n, options.length + domains.length);
  assert.deepEqual((await db.query("SELECT external_product_id FROM read_snapshot_connection_rows WHERE snapshot_id=$1 AND position>$2 ORDER BY position", [exact.snapshot, options.length])).rows.map(x => x.external_product_id), externalValues);
  await db.query("UPDATE sales_listings SET product_name_raw=$2,option_text_raw=$3 WHERE id=$1", [domains[3], "변경된 이름", "변경된 옵션"]);
  assert.deepEqual((await db.query("SELECT key_domain,external_product_id,display_product_name,option_text FROM read_snapshot_connection_rows WHERE snapshot_id=$1 AND position=$2", [exact.snapshot, options.length + 4])).rows[0], { key_domain: "raw_name", external_product_id: null, display_product_name: "동일명", option_text: "" });
  process.stdout.write("통과 ID03 옵션 빈값/공백/전후공백/NFC·NFD/대소문자 원문 분리·외부ID NULL/빈값/공백/상품명 영역 분리·옵션 새 열 불필요\n");

  assert.equal((await db.query("SHOW log_parameter_max_length_on_error")).rows[0].log_parameter_max_length_on_error, "0");
  assert(errors.some(x => x.code === "23505" && x.detail));
  process.stdout.write(`통과 ID04 실제 PG 오류 ${errors.length}건 message/detail/where 등 원문 노출0·CHECK/NOT NULL 사전 거부·잘못된 구성 UUID 오류 정제·UNIQUE 상세는 비민감 키뿐\n`);

  const roots = [legacy12.snapshot, legacy13.snapshot, current.snapshot];
  await db.query("BEGIN; ALTER TABLE read_snapshots DISABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens DISABLE TRIGGER read_snapshot_guard");
  await db.query("WITH t AS MATERIALIZED(SELECT clock_timestamp()-interval '1 second' v) UPDATE read_snapshots SET as_of=t.v-interval '900 seconds',expires_at=t.v,forget_at=t.v+interval '86400 seconds' FROM t WHERE id=ANY($1::uuid[])", [roots]);
  await db.query("UPDATE read_snapshot_tokens t SET expires_at=s.expires_at,forget_at=s.forget_at FROM read_snapshots s WHERE s.id=ANY($1::uuid[]) AND t.snapshot_id=s.id", [roots]);
  await db.query("ALTER TABLE read_snapshots ENABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens ENABLE TRIGGER read_snapshot_guard; COMMIT");
  await begin(cleanup, "sellerorder_cleanup"); await cleanup.query("SELECT so_cleanup_read_snapshots(10)"); await cleanup.query("COMMIT");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_connection_rows WHERE snapshot_id=ANY($1::uuid[])", [roots])).rows[0].n, 0);
  const tombstones = (await db.query("SELECT to_jsonb(r) v FROM read_snapshots r WHERE id=ANY($1::uuid[]) UNION ALL SELECT to_jsonb(t) v FROM read_snapshot_tokens t WHERE snapshot_id=ANY($1::uuid[])", [roots])).rows;
  assert.equal(tombstones.length, 6); assert(!JSON.stringify(tombstones).includes(original), "tombstone 원문 금지");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshots WHERE id=ANY($1::uuid[]) AND payload_purged_at IS NOT NULL AND actor_user_id IS NULL AND visibility_digest IS NULL AND expires_at=as_of+interval '900 seconds' AND forget_at=expires_at+interval '86400 seconds'", [roots])).rows[0].n, 3);
  await begin(app); await refused(app, "P0002", () => app.query("SELECT * FROM so_lock_read_snapshot($1,'listing_connection_rows',$2,NULL)", [current.token, visibility]));
  assert.equal((await app.query("SELECT * FROM so_read_cursor_binding($1,'listing_connection_rows',$2)", [current.token, visibility])).fields.length, 6); await app.query("ROLLBACK");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_connection_rows WHERE snapshot_id=$1", [exact.snapshot])).rows[0].n, options.length + domains.length);
  process.stdout.write("통과 ID05 신규/기존12·13판 payload 같은 만료 규칙 정리·원문 제거·tombstone 무원문·최초900초/+24h 유지·binding6열/솔트 보존·다른 live snapshot 보존\n");
} finally { await e.close(); await rm(directory, { recursive: true }); }
