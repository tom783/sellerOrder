import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import { environment, outcome } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";
import { insert } from "./g11-fixture.ts";

const e = await environment("readsalt");
const directory = await mkdtemp(join(tmpdir(), "sellerorder-read-pr101-"));
const hash = (value: string) => createHash("sha256").update(value, "utf8").digest();
const visibility = hash("솔트 검증 가림판");
const from = new Date("2026-11-01T00:00:00Z"), to = new Date("2026-12-01T00:00:00Z");
// DTO가 아닌 DB 검증용 고정 배열이다. 실제 HTTP 정규화/재해시는 BE가 인수한다.
const canonical = (scope: string | null, q: string | null = null, sort = "urgent_first") => JSON.stringify([
  "sellerOrder.read-request", 2, "listHomeProductSales", scope, q, from.toISOString(), to.toISOString(), null, null, sort, null, null, null, null,
]);
const fingerprint = (salt: Buffer, request: string) => createHash("sha256").update("sellerOrder.read-request.v2\0").update(salt).update(request, "utf8").digest();
try {
  const baseline = JSON.parse(await readFile(new URL("../../../docs/db/evidence/T277-94-inputs.json", import.meta.url), "utf8")) as { migrations: { file: string; sha256: string }[] };
  assert.equal(baseline.migrations.length, 12);
  for (const row of baseline.migrations) {
    const file = new URL("../migrations/" + row.file, import.meta.url);
    assert.equal(createHash("sha256").update(await readFile(file)).digest("hex"), row.sha256);
    await copyFile(file, join(directory, row.file));
  }
  await e.migrate(directory);
  const db = await e.client(); await db.query("BEGIN"); const a = await fixture(db), b = await fixture(db); await db.query("COMMIT");
  const app = await e.client("sellerorder_app"), cleanup = await e.client("sellerorder_cleanup");
  async function begin(client: pg.Client, role: string, who = a) {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ"); assert(["sellerorder_owner", "sellerorder_app", "sellerorder_cleanup"].includes(role));
    await client.query(`SET LOCAL ROLE ${role}`);
    await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]);
  }
  async function reject(client: pg.Client, code: string, f: () => Promise<unknown>) {
    await client.query("SAVEPOINT refused"); const result = await outcome(f());
    assert.equal(result.error?.code, code, result.error?.message ?? "거부 없음"); await client.query("ROLLBACK TO SAVEPOINT refused");
  }
  async function sales(client: pg.Client, salt?: Buffer) {
    const root = await insert(client, "read_snapshots", { seller_id: a.seller, actor_user_id: a.user, kind: "sales", visibility_digest: visibility, display_from: from, display_to: to, ...(salt ? { request_fingerprint_salt: salt } : {}) });
    // sales namespace는 scope=null로 자기 참조 순환을 피한다. 후속 cursor는 발급 namespace UUID를 넣는다.
    const digest = salt ? fingerprint(salt, canonical(null)) : hash("PR101 최초 writer의 정규 요청");
    const token = await insert(client, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: root, kind: "product_sales", request_digest: digest, sort: "urgent_first" });
    for (const dataset of ["products", "sales"]) await insert(client, "read_snapshot_coverage", { seller_id: a.seller, snapshot_id: root, dataset, state: "uncollected", stale: true });
    return { root, token, digest, salt };
  }
  async function move(root: string, seconds: number) {
    await db.query("BEGIN; ALTER TABLE read_snapshots DISABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens DISABLE TRIGGER read_snapshot_guard");
    const hasSalt = (await db.query("SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='read_snapshots' AND column_name='forget_at') v")).rows[0].v;
    await db.query(`WITH t AS MATERIALIZED(SELECT clock_timestamp()+$2*interval '1 second' v) UPDATE read_snapshots SET as_of=t.v-interval '900 seconds',expires_at=t.v${hasSalt ? ",forget_at=t.v+interval '86400 seconds'" : ""} FROM t WHERE id=$1`, [root, seconds]);
    await db.query("UPDATE read_snapshot_tokens t SET expires_at=s.expires_at,forget_at=s.expires_at+interval '86400 seconds' FROM read_snapshots s WHERE s.id=$1 AND t.snapshot_id=s.id", [root]);
    await db.query("ALTER TABLE read_snapshots ENABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens ENABLE TRIGGER read_snapshot_guard; COMMIT");
  }
  const lock = (token: string, digest: Buffer) => app.query("SELECT * FROM so_lock_read_snapshot($1,'product_sales',$2,$3)", [token, visibility, digest]);
  const binding = (token: string, currentVisibility = visibility) => app.query("SELECT * FROM so_read_cursor_binding($1,'product_sales',$2)", [token, currentVisibility]);
  await begin(app, "sellerorder_app"); const legacy = await sales(app), orphan = await sales(app); await app.query("COMMIT");
  await move(orphan.root, -1); await begin(cleanup, "sellerorder_cleanup"); await cleanup.query("SELECT so_cleanup_read_snapshots(10)"); await cleanup.query("COMMIT");
  assert.equal((await db.query("SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1", [orphan.token])).rows[0].snapshot_id, null);
  const functionsSql = "SELECT oid,proname,prosrc,proacl,proowner,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid";
  const beforeFunctions = (await db.query(functionsSql)).rows;
  const before = (await db.query("SELECT expires_at,forget_at,request_digest,scope_digest FROM read_snapshot_tokens WHERE id=ANY($1::uuid[]) ORDER BY id", [[legacy.token, orphan.token]])).rows;
  await e.migrate(); await e.migrate();
  const afterFunctions = (await db.query(functionsSql)).rows;
  // 뒤 여덟은 T277-140(DB.md §24), T277-142(§25), T277-157(§23), T277-163(§26), T277-205(§16), T277-184(§27), T277-171(§29), T277-321(§16.5)이 본문만 바꿨다.
  const changedFunctions = new Set(["so_read_snapshot_guard", "so_mutation_targets", "so_relational_guard", "so_read_cursor_binding", "so_lock_read_snapshot", "so_cleanup_read_snapshots", "so_read_snapshot_complete", "so_snapshot_immutable", "so_transition_rules", "so_unmatched_cancel_event", "so_finish_asset_purge", "so_refresh_order_retention", "so_retention_source_evidence", "so_purge_pii", "so_terminal_integrity", "so_terminal_integrity_trigger", "so_batch_facts", "so_read_deadline_event", "so_template_binding_guard", "so_create_batch_template_snapshot", "so_template_snapshot_guard", "so_set_supplier_item_name", "so_template_exclusion_identity", "so_template_exclusion_guard", "so_template_snapshot_complete", "so_state_event_required", "so_recipient_retention_guard", "so_purge_record_primitive"]);
  for (const fn of beforeFunctions) {
    if (changedFunctions.has(fn.proname)) continue;
    const current = afterFunctions.find(x => x.oid === fn.oid);
    assert(current, fn.proname);
    // T277-332(§30.9)의 조회 본문만 빼고 OID와 보안 메타데이터를 계속 비교한다.
    // T277-317(§35)은 인증의 users 잠금 한 낱말만 바꿨다. 그 문장만 바꿔 견줘 나머지 본문도 계속 본다.
    const expected = fn.proname === "so_auth_lock_user" ? { ...fn, prosrc: fn.prosrc.replace("WHERE id=p_user FOR UPDATE;", "WHERE id=p_user FOR NO KEY UPDATE;") } : fn;
    assert.deepEqual(fn.proname === "so_read_ids_valid" ? { ...current, prosrc: fn.prosrc } : current, expected, fn.proname);
  }
  assert.deepEqual((await db.query("SELECT expires_at,forget_at,request_digest,scope_digest FROM read_snapshot_tokens WHERE id=ANY($1::uuid[]) ORDER BY id", [[legacy.token, orphan.token]])).rows, before);
  await begin(app, "sellerorder_app");
  assert.deepEqual((await binding(legacy.token)).rows[0].request_fingerprint_salt, null);
  assert.equal((await binding(legacy.token)).rows[0].request_fingerprint_version, 1);
  assert.equal((await lock(legacy.token, hash("PR101 최초 writer의 정규 요청"))).rows[0].snapshot_id, legacy.root);
  await reject(app, "P0002", () => lock(orphan.token, hash("PR101 최초 writer의 정규 요청")));
  await reject(app, "22023", () => lock(orphan.token, hash("다른 요청")));
  await reject(app, "23514", () => sales(app));
  await app.query("ROLLBACK");
  await begin(cleanup, "sellerorder_cleanup");
  for (const limit of [null, 0, 1001]) await reject(cleanup, "22023", () => cleanup.query("SELECT so_cleanup_read_snapshots($1)", [limit]));
  await cleanup.query("ROLLBACK");
  process.stdout.write("통과 SALT01 PR101 12판 checksum 불변·기존 live/분리 tombstone 지문·수명 보존·판1 재검사·비변경 함수 OID/본문/ACL 보존·정리 제한·13판 반복 적용\n");

  const salts: Buffer[] = [], snapshots: Awaited<ReturnType<typeof sales>>[] = [];
  await begin(app, "sellerorder_app");
  for (let i = 0; i < 64; i++) { const salt = randomBytes(32); salts.push(salt); snapshots.push(await sales(app, salt)); }
  assert.equal(new Set(salts.map(x => x.toString("hex"))).size, salts.length);
  assert.equal(new Set(salts.map(x => fingerprint(x, canonical(null)).toString("hex"))).size, salts.length);
  const rootValues = { seller_id: a.seller, actor_user_id: a.user, kind: "sales", visibility_digest: visibility };
  for (const salt of [null, Buffer.alloc(0), randomBytes(31), randomBytes(33)]) await reject(app, "23514", () => insert(app, "read_snapshots", { ...rootValues, request_fingerprint_salt: salt }));
  await reject(app, "23514", () => insert(app, "read_snapshots", { ...rootValues, request_fingerprint_salt: randomBytes(32), request_fingerprint_version: 1 }));
  await reject(app, "23505", () => sales(app, salts[0]));
  await reject(app, "23514", () => insert(app, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: snapshots[0]!.root, kind: "listHomeProductSales", scope_token_id: snapshots[0]!.token, request_digest: snapshots[0]!.digest, period_from: from, period_to: to, sort: "urgent_first" }));
  await app.query("COMMIT");
  const current = snapshots[0]!;
  await begin(app, "sellerorder_app");
  const currentCursor = await insert(app, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: current.root, kind: "listHomeProductSales", scope_token_id: current.token,
    request_digest: fingerprint(current.salt!, canonical(current.token)), period_from: from, period_to: to, sort: "urgent_first", after_position: 1 });
  await app.query("COMMIT");
  const expected = fingerprint(current.salt!, canonical(null));
  const sqlVector = (await db.query("SELECT sha256(convert_to('sellerOrder.read-request.v2','UTF8')||decode('00','hex')||$1::bytea||convert_to($2,'UTF8')) digest", [current.salt, canonical(null)])).rows[0].digest;
  assert.deepEqual(sqlVector, expected);
  await begin(db, "sellerorder_owner");
  await reject(db, "23514", () => db.query("UPDATE read_snapshots SET request_fingerprint_salt=$2 WHERE id=$1", [current.root, randomBytes(32)]));
  await reject(db, "23514", () => db.query("UPDATE read_snapshots SET request_fingerprint_salt=NULL,request_fingerprint_version=1 WHERE id=$1", [current.root]));
  await reject(db, "23514", () => db.query("UPDATE read_snapshots SET forget_at=forget_at+interval '1 second' WHERE id=$1", [current.root]));
  await db.query("ROLLBACK");
  await begin(app, "sellerorder_app");
  const firstBinding = (await binding(current.token)).rows[0];
  assert.deepEqual(Object.keys(firstBinding).sort(), ["scope_token_id", "period_from", "period_to", "sort", "request_fingerprint_salt", "request_fingerprint_version"].sort());
  assert.deepEqual(firstBinding.request_fingerprint_salt, current.salt);
  assert.equal(firstBinding.request_fingerprint_version, 2);
  await lock(current.token, fingerprint(firstBinding.request_fingerprint_salt, canonical(null)));
  await reject(app, "22023", () => lock(current.token, hash(canonical(null))));
  await reject(app, "22023", () => lock(current.token, fingerprint(salts[1]!, canonical(null))));
  await reject(app, "22023", () => lock(current.token, fingerprint(current.salt!, canonical(null, "다른 검색"))));
  await reject(app, "42501", () => app.query("SELECT request_digest FROM read_snapshot_tokens WHERE id=$1", [current.token]));
  await reject(app, "42501", () => app.query("SELECT scope_digest FROM read_snapshot_tokens WHERE id=$1", [current.token]));
  await reject(app, "42501", () => app.query("UPDATE read_snapshots SET request_fingerprint_salt=$2 WHERE id=$1", [current.root, randomBytes(32)]));
  await app.query("ROLLBACK");
  process.stdout.write("통과 SALT02 CSPRNG 32바이트 64개 독립 root/같은 요청 다른 지문·SQL/Node 인코딩 동치·누락/NULL/0·31·33바이트/재사용/판1 신규/불변 변경 거부·저장 hash SELECT 회수\n");

  await move(current.root, -1);
  await begin(app, "sellerorder_app"); await reject(app, "P0002", () => lock(current.token, fingerprint(current.salt!, canonical(null))));
  await reject(app, "22023", () => lock(current.token, fingerprint(current.salt!, canonical(null, null, "registered")))); await app.query("ROLLBACK");
  await begin(cleanup, "sellerorder_cleanup"); await cleanup.query("SELECT so_cleanup_read_snapshots(1)"); await cleanup.query("COMMIT");
  const stripped = (await db.query("SELECT actor_user_id,visibility_digest,work_from,work_to,display_from,display_to,connection_token_id,connection_row_count,build_xid,mvcc_snapshot,payload_purged_at,request_fingerprint_salt FROM read_snapshots WHERE id=$1", [current.root])).rows[0];
  assert(stripped.payload_purged_at); assert.deepEqual(stripped.request_fingerprint_salt, current.salt);
  for (const [key, value] of Object.entries(stripped)) if (!["payload_purged_at", "request_fingerprint_salt"].includes(key)) assert.equal(value, null, key);
  for (const table of ["products", "tasks", "dispatches", "dispatch_items", "connection_rows", "coverage"]) assert.equal((await db.query(`SELECT count(*)::int n FROM read_snapshot_${table} WHERE snapshot_id=$1`, [current.root])).rows[0].n, 0);
  await begin(app, "sellerorder_app");
  assert.equal((await app.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [current.root])).rows[0].n, 0);
  const retired = (await binding(current.token)).rows[0]; assert.deepEqual(retired.request_fingerprint_salt, current.salt);
  await reject(app, "P0002", () => lock(current.token, fingerprint(retired.request_fingerprint_salt, canonical(null))));
  await reject(app, "22023", () => lock(current.token, fingerprint(retired.request_fingerprint_salt, canonical(null, "범위 변경"))));
  await reject(app, "22023", () => binding(current.token, hash("다른 가림판")));
  const retiredCursor = (await app.query("SELECT * FROM so_read_cursor_binding($1,'listHomeProductSales',$2)", [currentCursor, visibility])).rows[0];
  assert.equal(retiredCursor.scope_token_id, current.token); assert.deepEqual(retiredCursor.request_fingerprint_salt, current.salt);
  await reject(app, "P0002", () => app.query("SELECT * FROM so_lock_read_snapshot($1,'listHomeProductSales',$2,$3)", [currentCursor, visibility, fingerprint(retiredCursor.request_fingerprint_salt, canonical(retiredCursor.scope_token_id))]));
  await reject(app, "22023", () => app.query("SELECT * FROM so_lock_read_snapshot($1,'listHomeProductSales',$2,$3)", [currentCursor, visibility, fingerprint(retiredCursor.request_fingerprint_salt, canonical(snapshots[2]!.token))]));
  await app.query("SELECT set_config('app.user_id',$1,true)", [b.user]); await reject(app, "22023", () => binding(current.token)); await app.query("ROLLBACK");
  await begin(app, "sellerorder_app", b); await reject(app, "22023", () => binding(current.token)); await app.query("ROLLBACK");
  await begin(app, "sellerorder_app"); const fresh = await sales(app, randomBytes(32)); await app.query("COMMIT");
  assert.notDeepEqual(fresh.digest, current.digest);
  const blockedRoot = snapshots[1]!;
  await move(blockedRoot.root, -1);
  await begin(cleanup, "sellerorder_cleanup"); await cleanup.query("SELECT so_cleanup_read_snapshots(1)"); await cleanup.query("COMMIT");
  await move(blockedRoot.root, -86402); await move(current.root, -86401);
  await begin(db, "sellerorder_owner"); await db.query("SELECT id FROM read_snapshots WHERE id=$1 FOR UPDATE", [blockedRoot.root]);
  await begin(app, "sellerorder_app"); await reject(app, "22023", () => binding(current.token)); await reject(app, "22023", () => lock(current.token, expected)); await app.query("ROLLBACK");
  await begin(cleanup, "sellerorder_cleanup"); assert.equal((await cleanup.query("SELECT so_cleanup_read_snapshots(10) n")).rows[0].n, 1); await cleanup.query("COMMIT");
  await db.query("COMMIT");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [blockedRoot.root])).rows[0].n, 1);
  await begin(cleanup, "sellerorder_cleanup"); await cleanup.query("SELECT so_cleanup_read_snapshots(1)"); await cleanup.query("COMMIT");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [blockedRoot.root])).rows[0].n, 0);
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [current.root])).rows[0].n, 0);
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_tokens WHERE snapshot_id=$1 OR id=ANY($2::uuid[])", [current.root, [current.token, currentCursor]])).rows[0].n, 0);
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [fresh.root])).rows[0].n, 1);
  await move(legacy.root, -86401); await begin(cleanup, "sellerorder_cleanup"); await cleanup.query("SELECT so_cleanup_read_snapshots(10)"); await cleanup.query("COMMIT");
  await db.query("BEGIN; ALTER TABLE read_snapshot_tokens DISABLE TRIGGER read_snapshot_guard");
  await db.query("WITH t AS MATERIALIZED(SELECT clock_timestamp()-interval '1 second' v) UPDATE read_snapshot_tokens SET expires_at=t.v-interval '86400 seconds',forget_at=t.v FROM t WHERE id=$1", [orphan.token]);
  await db.query("ALTER TABLE read_snapshot_tokens ENABLE TRIGGER read_snapshot_guard; COMMIT");
  await begin(cleanup, "sellerorder_cleanup"); await cleanup.query("SELECT so_cleanup_read_snapshots(10)"); await cleanup.query("COMMIT");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_tokens WHERE id=ANY($1::uuid[])", [[legacy.token, orphan.token]])).rows[0].n, 0);
  process.stdout.write("통과 SALT03 만료 범위 선검사·payload/원 actor·가림·생성표식 제거·최소 root salt 보존·helper만 내부 반환·다른 actor/tenant/가림 거부·forget_at 논리400와 root salt/지문/범위 기록 공동 물리 삭제·forget 잠금 우회·여러 cursor 공동 삭제·판1 분리 이력 정리\n");
} finally { await e.close(); await rm(directory, { recursive: true }); }
