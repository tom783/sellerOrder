import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";
import { assertIsolatedVerificationDb } from "./isolated-verification.ts";
import { activate, closeAccount, context, digest, flush, id, insert, login, subject, submit, type Policy } from "./g11-fixture.ts";

const source = process.env.DB_VERIFY_DATABASE_URL;
const root = new pg.Client({ connectionString: source });
let db: pg.Client | undefined;
async function rejected(label: string, run: () => Promise<unknown>, code: string, guard: string, message: string) {
  await db!.query("SAVEPOINT negative");
  let found = false;
  try { await run(); await flush(db!); }
  catch (error) {
    const e = error as Error & { code?: string; where?: string };
    await db!.query("ROLLBACK TO SAVEPOINT negative");
    assert.equal(e.code, code, `${label}: ${e.message}`);
    assert(e.message.includes(message), `${label}: ${e.message}`);
    if (guard) assert(e.where?.includes(`function ${guard}(`), `${label}: ${e.where}`);
    process.stdout.write(`통과 G11 부정 ${label}: ${e.code} / ${guard || "SQL 권한"} / ${e.message}\n`);
    found = true;
  }
  assert(found, `${label}: 거부되지 않음`);
  await db!.query("RELEASE SAVEPOINT negative");
}
async function test(label: string, run: () => Promise<void>) {
  await db!.query("BEGIN");
  try { await run(); await flush(db!); await db!.query("COMMIT"); process.stdout.write(`통과 G11 ${label}\n`); }
  catch (e) { await db!.query("ROLLBACK"); throw e; }
}
try {
  await root.connect(); await assertIsolatedVerificationDb(root, source, process.env.DB_VERIFY_ISOLATED);
  const target = new URL(source!); target.pathname = `/sellerorder_verify_gone_${id().replace(/[^a-f]/g, "")}`;
  await root.query(`CREATE DATABASE ${target.pathname.slice(1)} OWNER sellerorder_owner`);
  const executed = await promisify(execFile)("dbmate", ["--migrations-dir", "./migrations", "--no-dump-schema", "migrate", "--strict"], { env: { ...process.env, DATABASE_URL: target.toString() } });
  process.stdout.write(executed.stdout);
  db = new pg.Client({ connectionString: target.toString() }); await db.connect();
  await assertIsolatedVerificationDb(db, target.toString(), process.env.DB_VERIFY_ISOLATED);
  process.stdout.write(`G11 실제 대상 ${target.pathname.slice(1)}, 운영/외부/실사용 미실행\n`);
  const absent: Policy = { id: id(), manifest: digest("없는 합성"), terms: "합성-old", privacy: "합성-old", news: "합성-old", revision: "합성-old" };
  await test("A01 fence 부재", async () => {
    const u = await subject(db!, absent);
    await rejected("fence 없이 owner", () => login(db!, u, absent, "owner"), "55000", "so_lock_consent_fence", "fence 불일치 또는 부재");
  });
  await db.query("BEGIN"); const p1 = await activate(db, "합성-r1"); await db.query("COMMIT");
  await test("A01 fence 권한/불변 본문", async () => {
    const u = await subject(db!, p1); await context(db!, u, p1);
    await rejected("auth head 직접 DML", () => db!.query("UPDATE auth_consent_head SET activated_at=clock_timestamp()"), "42501", "", "permission denied");
    await rejected("auth 임의 활성화", () => db!.query("SELECT so_activate_consent_snapshot('x',$1,'x','x','x',$1,$1,$1)", [digest("x")]), "42501", "", "permission denied");
    await context(db!, u, p1, "sellerorder_owner");
    await rejected("owner 함수 밖 head 변경", () => db!.query("UPDATE auth_consent_head SET activated_at=clock_timestamp()"), "42501", "so_consent_head_guard", "활성화 함수만");
    await rejected("같은 문서 판 다른 본문", () => db!.query("SELECT so_activate_consent_snapshot('변경',$1,$2,$3,$4,$1,$1,$1)", [digest("새 manifest"), p1.terms, p1.privacy, p1.news]), "23514", "so_activate_consent_snapshot", "동일 문서 판");
  });
  await test("A02 새 OIDC/세션 상한과 snapshot", async () => {
    const u = await subject(db!, p1); const s = await login(db!, u, p1, "owner"); await flush(db!);
    await rejected("owner 만료 연장", () => db!.query("UPDATE seller_sessions SET expires_at=expires_at+interval '1 second' WHERE id=$1", [s.session]), "23514", "so_auth_session_snapshot", "snapshot 변경 금지");
    await rejected("OIDC 상한 초과", () => insert(db!, "oidc_login_transactions", { provider_app_ref: "합성", state_hash: id(), nonce_hash: id(), login_cookie_hash: id(), issued_at: new Date(), expires_at: new Date(Date.now() + 660000), state: "pending" }), "23514", "so_auth_oidc_snapshot", "TTL/초기 상태");
    await rejected("owner12시간 초과", () => login(db!, u, p1, "owner", 12 * 3600000 + 1000), "23514", "so_auth_session_snapshot", "TTL/상태");
    await rejected("다른 manifest", () => login(db!, u, { ...p1, manifest: digest("잘못된 manifest") }, "owner"), "55000", "so_lock_consent_fence", "불일치 또는 부재");
  });
  await test("A04 신규 signup 원자 성공/선택 false", async () => {
    const u = await subject(db!, p1, false); const s = await login(db!, u, p1, "signup"); const r = await submit(db!, s, p1); await flush(db!);
    assert(r.result && s.seller);
    assert.equal((await db!.query("SELECT count(*)::int n FROM sellers WHERE owner_user_id=$1", [u.user])).rows[0].n, 1);
    assert.equal((await db!.query("SELECT action FROM user_consent_events WHERE user_id=$1 AND consent_kind='feature_news'", [u.user])).rows[0].action, "decline");
    const before = (await db!.query("SELECT count(*)::int n FROM seller_sessions WHERE user_id=$1", [u.user])).rows[0].n;
    const proof = (await db!.query("SELECT * FROM so_confirm_consent_receipt($1,'signup',$2,$3)", [s.session, r.key, r.requestDigest])).rows[0];
    assert.equal(proof.auth_action, "loginRequired");
    assert.equal((await db!.query("SELECT count(*)::int n FROM seller_sessions WHERE user_id=$1", [u.user])).rows[0].n, before);
    await rejected("교체 proof 새 키", () => db!.query("SELECT * FROM so_confirm_consent_receipt($1,'signup',$2,$3)", [s.session, id(), r.requestDigest]), "42501", "so_confirm_consent_receipt", "기존 동일 source");
    await rejected("같은 키 다른 digest", () => db!.query("SELECT * FROM so_confirm_consent_receipt($1,'signup',$2,'다른 digest')", [s.session, r.key]), "23514", "so_confirm_consent_receipt", "digest 불일치");
    await rejected("교체 proof 문서 조회", () => db!.query("SELECT so_assert_auth_access($1,'documents')", [s.session]), "42501", "so_assert_auth_access", "목적/현재 세션");
  });
  await test("A04 재동의 성공의 기존 사실/선택 이력 보존", async () => {
    const u = await subject(db!, absent); const original = (await db!.query("SELECT signup_completed_at FROM users WHERE id=$1", [u.user])).rows[0].signup_completed_at;
    const news = (await db!.query("SELECT to_jsonb(e) value FROM user_consent_events e WHERE user_id=$1 AND consent_kind='feature_news'", [u.user])).rows;
    const s = await login(db!, u, p1, "reconsent");
    await rejected("재동의 문맥의 owner 권한", () => db!.query("SELECT so_assert_auth_access($1,'owner')", [s.session]), "42501", "so_assert_auth_access", "목적/현재 세션");
    await rejected("재동의 문맥 로그아웃", () => db!.query("SELECT so_logout_owner_session($1)", [s.session]), "42501", "so_assert_auth_access", "목적/현재 세션");
    const r = await submit(db!, s, p1); await flush(db!);
    assert(r.result); assert.equal((await db!.query("SELECT seller_id FROM seller_sessions WHERE id=$1", [r.result])).rows[0].seller_id, u.seller);
    assert.deepEqual((await db!.query("SELECT signup_completed_at FROM users WHERE id=$1", [u.user])).rows[0].signup_completed_at, original);
    assert.deepEqual((await db!.query("SELECT to_jsonb(e) value FROM user_consent_events e WHERE user_id=$1 AND consent_kind='feature_news'", [u.user])).rows, news);
    assert.equal((await db!.query("SELECT count(*)::int n FROM user_consent_events WHERE source_reconsent_receipt_id=$1", [r.receipt])).rows[0].n, 2);
    assert.equal((await db!.query("SELECT * FROM so_confirm_consent_receipt($1,'reconsent',$2,$3)", [r.result, r.key, r.requestDigest])).rows[0].auth_action, "useCurrentSession");
  });
  await test("A04 재동의 false/낡은 판 거절", async () => {
    const u = await subject(db!, absent); const s = await login(db!, u, p1, "reconsent");
    const r = await submit(db!, s, p1, false, false); await flush(db!);
    assert.equal(r.result, null);
    assert.deepEqual((await db!.query("SELECT action,policy_version FROM user_consent_events WHERE source_reconsent_receipt_id=$1 ORDER BY consent_kind", [r.receipt])).rows, [{ action: "decline", policy_version: p1.privacy }, { action: "decline", policy_version: p1.terms }]);
    const old = await submit(db!, s, p1, true, true, absent); await flush(db!);
    assert.equal((await db!.query("SELECT count(*)::int n FROM user_consent_events WHERE source_reconsent_receipt_id=$1", [old.receipt])).rows[0].n, 0);
    await rejected("필수 미동의 owner 발급", () => login(db!, u, p1, "owner"), "23514", "so_session_guard", "현재 필수판 최신 agree");
  });
  for (const [terms, privacy] of [[true, false], [false, true]]) {
    await test(`R63 혼합 ${terms}/${privacy}의 실제 값·기존 사실·후속 성공`, async () => {
      const u = await subject(db!, p1), owner = await login(db!, u, p1, "owner"); await flush(db!);
      const facts = (await db!.query("SELECT to_jsonb(u) u,(SELECT jsonb_agg(to_jsonb(e) ORDER BY sequence) FROM user_consent_events e WHERE user_id=u.id) events FROM users u WHERE id=$1", [u.user])).rows[0];
      const policy = await activate(db!, `합성-mixed-${terms}`);
      const s = await login(db!, u, policy, "reconsent"); await flush(db!);
      const count = (await db!.query("SELECT count(*)::int n FROM seller_sessions WHERE user_id=$1", [u.user])).rows[0].n;
      const r = await submit(db!, s, policy, terms, privacy); await flush(db!);
      assert.equal(r.result, null);
      assert.deepEqual((await db!.query("SELECT consent_kind,policy_version,action,source_reconsent_receipt_id source FROM user_consent_events WHERE source_reconsent_receipt_id=$1 ORDER BY consent_kind", [r.receipt])).rows, [
        { consent_kind: "privacy_processing", policy_version: policy.privacy, action: privacy ? "agree" : "decline", source: r.receipt },
        { consent_kind: "terms", policy_version: policy.terms, action: terms ? "agree" : "decline", source: r.receipt },
      ]);
      assert.deepEqual((await db!.query("SELECT state,http_status,result_code,result_session_id FROM reconsent_command_receipts WHERE id=$1", [r.receipt])).rows[0], { state: "rejected", http_status: 422, result_code: "RECONSENT_CONSENT_REQUIRED", result_session_id: null });
      assert.equal((await db!.query("SELECT count(*)::int n FROM seller_sessions WHERE user_id=$1", [u.user])).rows[0].n, count);
      assert.deepEqual((await db!.query("SELECT replaced_at,replaced_by_session_id FROM seller_sessions WHERE id=$1", [s.session])).rows[0], { replaced_at: null, replaced_by_session_id: null });
      assert.deepEqual((await db!.query("SELECT to_jsonb(u) u,(SELECT jsonb_agg(to_jsonb(e) ORDER BY sequence) FROM user_consent_events e WHERE user_id=u.id AND source_reconsent_receipt_id IS NULL) events FROM users u WHERE id=$1", [u.user])).rows[0], facts);
      await rejected("혼합 뒤 현재 owner 재확인", () => db!.query("SELECT * FROM so_confirm_consent_receipt($1,'reconsent',$2,$3)", [owner.session, r.key, r.requestDigest]), "42501", "so_confirm_consent_receipt", "현재 owner 재동의 필요");
      await rejected("혼합 뒤 새 owner 발급", () => login(db!, u, policy, "owner"), "23514", "so_session_guard", "현재 필수판 최신 agree");
      const success = await submit(db!, s, policy); await flush(db!);
      assert(success.result); assert.notEqual(success.receipt, r.receipt);
      assert.equal((await db!.query("SELECT count(*)::int n FROM user_consent_events WHERE source_reconsent_receipt_id=$1 AND action='agree'", [success.receipt])).rows[0].n, 2);
      assert.equal((await db!.query("SELECT seller_id FROM seller_sessions WHERE id=$1", [success.result])).rows[0].seller_id, u.seller);
      await activate(db!, p1.revision);
    });
  }
  await test("A07 최초 탈퇴 효력/시도 CAS/재가입 차단", async () => {
    const u = await subject(db!, p1); const s = await login(db!, u, p1, "owner"); await flush(db!);
    const closure = await closeAccount(db!, s); await flush(db!);
    const fixed = (await db!.query("SELECT accepted_at,purge_due_at FROM account_closure_requests WHERE id=$1", [closure])).rows[0];
    assert.equal(fixed.purge_due_at.getTime() - fixed.accepted_at.getTime(), 720 * 3600000);
    assert.equal((await db!.query("SELECT count(*)::int n FROM seller_sessions WHERE user_id=$1 AND revoked_at IS NULL", [u.user])).rows[0].n, 0);
    const a = (await db!.query("SELECT so_claim_closure_attempt($1,1,0,'provider') id", [closure])).rows[0].id;
    assert(a);
    assert.equal((await db!.query("SELECT so_claim_closure_attempt($1,1,0,'provider') id", [closure])).rows[0].id, null);
    assert.equal((await db!.query("SELECT so_finish_closure_attempt($1,1,0,'succeeded',NULL,NULL,NULL,NULL) ok", [a])).rows[0].ok, false);
    assert.equal((await db!.query("SELECT so_finish_closure_attempt($1,1,1,'uncertain','응답불명',NULL,NULL,NULL) ok", [a])).rows[0].ok, true);
    assert.deepEqual((await db!.query("SELECT accepted_at,purge_due_at FROM account_closure_requests WHERE id=$1", [closure])).rows[0], fixed);
    await rejected("종료 후 세션 발급", () => login(db!, u, p1, "owner"), "23514", "so_auth_current_connection", "종료/연결 불명");
    await rejected("종료 중 연결 재생성", () => insert(db!, "kakao_connections", { user_id: u.user, provider_app_ref: "G11-합성", generation: 2, state: "linked", linked_at: new Date() }), "23514", "so_auth_connection_snapshot", "종료 중 재연결");
    await rejected("첫 효력 직접 변경", () => db!.query("UPDATE account_closure_requests SET accepted_at=clock_timestamp() WHERE id=$1", [closure]), "42501", "", "permission denied");
  });
  await test("A09 ambiguous·배정 실행 차단", async () => {
    const u = await subject(db!, p1); await context(db!, u, p1);
    const inbox = await insert(db!, "kakao_unlink_inbox", { provider_app_ref: "G11-합성", user_id: u.user, observed_connection_id: u.connection, observed_generation: 1, referrer_type: "UNLINK_FROM_APPS", first_received_at: new Date(), last_received_at: new Date() });
    await rejected("auth 직접 assigned", () => db!.query("UPDATE kakao_unlink_inbox SET assignment_state='assigned' WHERE id=$1", [inbox]), "42501", "", "permission denied");
    await rejected("불명 중 새 owner", () => login(db!, u, p1, "owner"), "23514", "so_auth_current_connection", "종료/연결 불명");
    assert.equal((await db!.query("SELECT count(*)::int n FROM account_closure_requests WHERE user_id=$1", [u.user])).rows[0].n, 0);
    await rejected("카카오 검증 전 webhook 종료", () => insert(db!, "account_closure_requests", { user_id: u.user, kakao_connection_id: u.connection, connection_generation: 1, source: "webhook", state: "accepted", device_revoke_state: "not_required", provider_unlink_state: "pending", ledger_apply_state: "pending", requested_at: new Date(), attempt_sequence: 0 }), "55000", "so_auth_closure_accept", "실제 카카오 대조");
  });
  process.stdout.write("G11 개발 직접 저장/권한/원자성 확인 완료, HTTP/외부 검증 아님\n");
} finally { await db?.query("ROLLBACK").catch(() => undefined); await db?.end(); await root.end(); }
