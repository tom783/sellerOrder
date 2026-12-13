import assert from "node:assert/strict";
import type pg from "pg";
import { activate, closeAccount, context, flush, id, insert, login, subject, submit } from "./g11-fixture.ts";
import { environment, guard, outcome } from "./g11-test-env.ts";

const e = await environment("authnegative");
try {
  await e.migrate(); const db = await e.client();
  async function negative(c: pg.Client, label: string, run: () => Promise<unknown>, code: string, name?: string, message?: string) {
    await c.query("SAVEPOINT invalid");
    const failed = await outcome((async () => { await run(); await flush(c); })()); await c.query("ROLLBACK TO SAVEPOINT invalid");
    assert(failed.error, `${label}: 거부되지 않음`);
    if (name) guard(failed.error, code, name, message!); else { assert.equal(failed.error.code, code, failed.error.message); if (message) assert(failed.error.message.includes(message)); }
    process.stdout.write(`통과 G11 부정 ${label}: ${failed.error.code}/${name ?? "권한/제약"}/${failed.error.message}\n`);
  }
  await db.query("BEGIN"); const p = await activate(db, "합성-negative");
  const a = await subject(db, p), s = await login(db, a, p, "owner"); await flush(db);
  const b = await subject(db, p), foreign = await login(db, b, p, "owner"); await flush(db); await db.query("COMMIT");
  // 실제 비슈퍼 auth/app/cleanup 신원에 대해 DML/함수/소속 거부를 확인한다.
  for (const role of ["sellerorder_auth", "sellerorder_app", "sellerorder_cleanup"] as const) {
    const c = await e.client(role); await c.query("BEGIN");
    await c.query(`SET LOCAL ROLE ${role}`); await c.query("SELECT set_config('app.user_id',$1,true),set_config('app.seller_id',$2,true),set_config('app.consent_manifest_digest',$3,true)", [a.user, a.seller, p.manifest]);
    for (const sql of ["SET ROLE sellerorder_owner", "SET SESSION AUTHORIZATION sellerorder_owner"]) await negative(c, `${role} 소유자 전환`, () => c.query(sql), "42501");
    for (const sql of ["UPDATE auth_consent_head SET activated_at=clock_timestamp()", "UPDATE auth_consent_snapshots SET deployment_revision='임의'", "SELECT so_activate_consent_snapshot('임의','x','x','x','x','x','x','x')", "UPDATE kakao_unlink_inbox SET assignment_state='assigned'", "DELETE FROM reconsent_command_receipts"]) await negative(c, `${role} 직접 쓰기/임의 활성화`, () => c.query(sql), "42501");
    if (role === "sellerorder_auth") {
      assert.equal((await c.query("SELECT count(*)::int n FROM seller_sessions WHERE user_id=$1", [b.user])).rows[0].n, 0);
      await negative(c, "다른 user 세션 권한", () => c.query("SELECT so_assert_auth_access($1,'owner')", [foreign.session]), "42501", "so_assert_auth_access", "TTL 무효");
      await c.query("SELECT set_config('app.user_id','',true)");
      await negative(c, "user 문맥 없음", () => c.query("SELECT so_assert_auth_access($1,'owner')", [s.session]), "42501", "so_auth_lock_user", "user 없음");
    }
    await c.query("ROLLBACK");
  }
  await db.query("BEGIN"); await context(db, a, p);
  await negative(db, "OIDC의 다른 원인 세션 결과 결합", async () => {
    const state = id(), cookie = id(), now = new Date();
    await db.query("SELECT set_config('app.oidc_state_hash',$1,true),set_config('app.oidc_cookie_hash',$2,true)", [state, cookie]);
    const tx = await insert(db, "oidc_login_transactions", { provider_app_ref: "합성", state_hash: state, nonce_hash: id(), login_cookie_hash: cookie, issued_at: now, expires_at: new Date(now.getTime() + 600000), state: "pending" });
    await db.query("UPDATE oidc_login_transactions SET state='exchanging',consumed_at=clock_timestamp(),verified_user_id=$1 WHERE id=$2", [a.user, tx]);
    await db.query("UPDATE oidc_login_transactions SET state='completed',result_session_id=$1 WHERE id=$2", [s.session, tx]);
  }, "23514", "so_auth_oidc_result", "같은 거래 원인");
  await negative(db, "원인 없는 신규 agree", () => insert(db, "user_consent_events", { user_id: a.user, sequence: 4, consent_kind: "terms", policy_version: p.terms, action: "agree", occurred_at: new Date() }), "23514", "so_auth_consent_source", "전용 접수 원인");
  await negative(db, "정각 만료값 새 세션", () => db.query("INSERT INTO seller_sessions(user_id,seller_id,session_kind,token_hash,csrf_secret_hash,issued_at,expires_at,login_transaction_id) VALUES($1,$2,'owner',$3,$4,statement_timestamp()-interval '1 minute',statement_timestamp(),$5)", [a.user, a.seller, id(), id(), id()]), "23514", "so_auth_session_snapshot", "TTL/상태");
  await db.query("ROLLBACK");
  // 부모를 갱신하지 않는 다음 transaction의 child 추가도 부분 접수여서는 안 된다.
  await db.query("BEGIN"); const incomplete = await subject(db, p, false), signup = await login(db, incomplete, p, "signup");
  const processing = await insert(db, "signup_command_receipts", { user_id: incomplete.user, operation_kind: "submitSignupConsents", source_signup_session_id: signup.session, idempotency_key: id(), request_digest: "부분 접수 합성", terms_version: p.terms, terms_accepted: true, privacy_policy_version: p.privacy, privacy_policy_accepted: true, product_updates_notice_version: p.news, product_updates_accepted: false, state: "processing", received_at: new Date() });
  await flush(db); await db.query("COMMIT");
  await db.query("BEGIN"); await context(db, incomplete, p);
  await negative(db, "최초 가입 사실의 전용 source 생략", () => db.query("UPDATE users SET signup_completed_at=clock_timestamp() WHERE id=$1", [incomplete.user]), "23514", "so_auth_user_snapshot", "전용 접수/세 제출 사건 필요");
  await db.query("CREATE TEMP TABLE signup_command_receipts(id uuid,user_id uuid,state text,terms_accepted boolean,privacy_policy_accepted boolean); CREATE TEMP TABLE user_consent_events(user_id uuid,source_signup_receipt_id uuid)");
  await db.query("INSERT INTO pg_temp.signup_command_receipts VALUES($1,$2,'processing',true,true)", [processing, incomplete.user]);
  await db.query("INSERT INTO pg_temp.user_consent_events SELECT $1::uuid,$2::uuid FROM generate_series(1,3)", [incomplete.user, processing]);
  await negative(db, "임시 표로 최초 가입 source 위장", () => db.query("UPDATE public.users SET signup_completed_at=clock_timestamp() WHERE id=$1", [incomplete.user]), "23514", "so_auth_user_snapshot", "전용 접수/세 제출 사건 필요");
  await db.query("DROP TABLE pg_temp.signup_command_receipts,pg_temp.user_consent_events");
  await negative(db, "INSERT로 가입 완료 사실 합성", async () => {
    const user = id(); await db.query("SELECT set_config('app.user_id',$1,true)", [user]);
    await insert(db, "users", { id: user, auth_subject: id(), display_name: "가입 경로 혼용", signup_completed_at: new Date() });
  }, "23514", "so_auth_user_snapshot", "신규 user의 가입/종료 사실 직접 생성 금지");
  await negative(db, "이전 processing 접수에 부모 갱신 없는 사건 추가", () => insert(db, "user_consent_events", { user_id: incomplete.user, source_signup_receipt_id: processing, sequence: 1, consent_kind: "terms", policy_version: p.terms, action: "agree", occurred_at: new Date() }), "23514", "so_auth_receipt_result", "processing 부분 성공 금지");
  await db.query("ROLLBACK");
  // 같은 user의 유효 문맥을 서로 다른 namespace/source로 혼용하지 못한다.
  await db.query("BEGIN"); const limited = await login(db, a, p, "reconsent"), r = await submit(db, limited, p, false, false); await flush(db);
  await negative(db, "접수 요청 digest 덮어쓰기", () => db.query("UPDATE reconsent_command_receipts SET request_digest='다른 값' WHERE id=$1", [r.receipt]), "23514", "so_auth_receipt_snapshot", "요청/완료 결과");
  await negative(db, "첫 가입 namespace에 재동의 키", () => db.query("SELECT * FROM so_confirm_consent_receipt($1,'signup',$2,$3)", [limited.session, r.key, r.requestDigest]), "42501", "so_confirm_consent_receipt", "proof/현재 권한");
  const another = await login(db, a, p, "reconsent"); await flush(db);
  await negative(db, "같은 user 다른 source 문맥", () => db.query("SELECT * FROM so_confirm_consent_receipt($1,'reconsent',$2,$3)", [another.session, r.key, r.requestDigest]), "42501", "so_confirm_consent_receipt", "기존 동일 source");
  await negative(db, "성공 없는 직접 원 문맥 교체", async () => {
    await db.query("UPDATE seller_sessions SET replaced_at=clock_timestamp(),replaced_by_session_id=$1 WHERE id=$2", [s.session, limited.session]);
    await db.query("UPDATE reconsent_command_receipts SET state='succeeded',http_status=204,result_session_id=$1 WHERE id=$2", [s.session, r.receipt]);
  }, "23514", "so_auth_receipt_snapshot", "요청/완료 결과");
  await db.query("ROLLBACK");
  // A07: 실패·불명은 완료가 아니며 현재 시도/기기/원장 근거만 회수 완료로 수렴한다.
  await db.query("BEGIN"); const closingUser = await subject(db, p), owner = await login(db, closingUser, p, "owner"); await flush(db);
  await context(db, closingUser, p, "sellerorder_owner");
  const device = await insert(db, "runner_devices", { seller_id: closingUser.seller, public_key: id(), key_generation: 1, device_name: "합성 기기", os: "mac", app_version: "1", min_version_seen: "1", state: "연결됨" });
  const request = await closeAccount(db, owner); await flush(db);
  const initial = (await db.query("SELECT accepted_at,purge_due_at FROM account_closure_requests WHERE id=$1", [request])).rows[0];
  await negative(db, "회수 미완료의 완료 주장", () => db.query("SELECT so_complete_account_closure($1,0)", [request]), "23514");
  const claim = async (expected: number, stage: string) => (await db.query("SELECT so_claim_closure_attempt($1,1,$2,$3) id", [request, expected, stage])).rows[0].id;
  const finish = (attempt: string, expected: number, result: string, ref: string | null = null, revision: string | null = null) => db.query("SELECT so_finish_closure_attempt($1,1,$2,$3,NULL,$4,$5,NULL) ok", [attempt, expected, result, ref, revision]);
  const deviceAttempt = await claim(0, "device");
  await negative(db, "기기 키 미회수의 성공 주장", () => finish(deviceAttempt, 1, "succeeded"), "23514", "so_finish_closure_attempt", "기기 키 회수 근거 필요");
  assert.equal((await finish(deviceAttempt, 1, "failed")).rows[0].ok, true);
  const provider = await claim(1, "provider"); assert.equal((await finish(provider, 2, "succeeded")).rows[0].ok, true);
  const ledger = await claim(2, "ledger");
  await negative(db, "원장 근거 누락", () => finish(ledger, 3, "succeeded"), "23514", "so_finish_closure_attempt", "원장 내구 근거 필요");
  await negative(db, "빈 원장 근거", () => finish(ledger, 3, "succeeded", "  ", ""), "23514", "so_finish_closure_attempt", "원장 내구 근거 필요");
  assert.equal((await finish(ledger, 3, "succeeded", "합성 원장 엔트리", "합성-r1")).rows[0].ok, true);
  await negative(db, "키 미회수의 최종 완료", () => db.query("SELECT so_complete_account_closure($1,3)", [request]), "23514");
  await context(db, closingUser, p, "sellerorder_owner"); await db.query("UPDATE runner_devices SET revoked_at=clock_timestamp() WHERE id=$1", [device]); await context(db, closingUser, p);
  const deviceRetry = await claim(3, "device"); assert.equal((await finish(deviceRetry, 4, "succeeded")).rows[0].ok, true);
  assert.equal((await db.query("SELECT so_complete_account_closure($1,3) ok", [request])).rows[0].ok, false);
  assert.equal((await db.query("SELECT so_complete_account_closure($1,4) ok", [request])).rows[0].ok, true); await flush(db);
  assert.equal((await db.query("SELECT so_complete_account_closure($1,4) ok", [request])).rows[0].ok, true);
  assert.equal((await finish(provider, 2, "uncertain")).rows[0].ok, false);
  assert.deepEqual((await db.query("SELECT accepted_at,purge_due_at FROM account_closure_requests WHERE id=$1", [request])).rows[0], initial);
  await negative(db, "completed 뒤 종료 효력/상태 이동", () => db.query("UPDATE account_closure_requests SET state='retry_wait' WHERE id=$1", [request]), "42501");
  await db.query("ROLLBACK");
  // 불명 최초 T는 새 접수 현재 시각으로 합성하거나 자격을 부활시키지 않는다.
  await db.query("BEGIN"); await context(db, a, p);
  await db.query("UPDATE users SET withdrawn_at=clock_timestamp() WHERE id=$1", [a.user]);
  await negative(db, "불명 최초T를 새 접수로 이동", () => closeAccount(db, s), "55000", "so_auth_closure_accept", "불명 최초 효력");
  await negative(db, "불명 종료 표식 해제", () => db.query("UPDATE users SET withdrawn_at=NULL WHERE id=$1", [a.user]), "23514", "so_auth_user_snapshot", "변경 금지"); await db.query("ROLLBACK");
  // A09: 실제 대조 전에는 auth 배정 경로가 없다. owner/verify DB의 명시 합성 배정만 검증한다.
  await db.query("BEGIN"); const who = await subject(db, p); await context(db, who, p, "sellerorder_owner");
  const inbox = await insert(db, "kakao_unlink_inbox", { user_id: who.user, provider_app_ref: "G11-합성", observed_connection_id: who.connection, observed_generation: 1, referrer_type: "UNLINK_FROM_APPS", first_received_at: new Date(), last_received_at: new Date(), assignment_state: "ambiguous" });
  await negative(db, "미허용 verification revision", () => db.query("UPDATE kakao_unlink_inbox SET verification_revision='payload_sub_guess' WHERE id=$1", [inbox]), "23514", undefined, "verification_revision_check");
  const assign = "UPDATE kakao_unlink_inbox SET assignment_state='assigned',assigned_connection_id=$1,closure_request_id=$2,association_evidence_ref=$3,verified_at=clock_timestamp(),verification_revision=$4 WHERE id=$5";
  await negative(db, "검증 revision 누락", () => db.query(assign, [who.connection, id(), "합성", null, inbox]), "55000", "so_auth_inbox_guard", "대조 미검증 배정");
  await negative(db, "검증 근거 누락", () => db.query(assign, [who.connection, id(), null, "synthetic_fixture_v1", inbox]), "23514", "so_auth_inbox_guard", "검증 근거 필요");
  await negative(db, "다른 user 연결 추측 배정", () => db.query(assign, [b.connection, id(), "합성", "synthetic_fixture_v1", inbox]), "23514", "so_auth_inbox_guard", "검증 근거 필요");
  const closure = await insert(db, "account_closure_requests", { user_id: who.user, seller_id: who.seller, kakao_connection_id: who.connection, connection_generation: 1, source: "webhook", state: "accepted", device_revoke_state: "not_required", provider_unlink_state: "pending", ledger_apply_state: "pending", requested_at: new Date() });
  await db.query(assign, [who.connection, closure, "검증 전용 합성 근거", "synthetic_fixture_v1", inbox]); await flush(db);
  await negative(db, "확정 배정의 근거/소속 이동", () => db.query("UPDATE kakao_unlink_inbox SET association_evidence_ref='다른 값' WHERE id=$1", [inbox]), "23514", "so_auth_inbox_guard", "확정 배정 이동");
  const fixed = (await db.query("SELECT accepted_at,purge_due_at FROM account_closure_requests WHERE id=$1", [closure])).rows[0];
  const replay = await insert(db, "kakao_unlink_inbox", { user_id: who.user, provider_app_ref: "G11-합성", observed_connection_id: who.connection, observed_generation: 1, referrer_type: "FORCED_ACCOUNT_DELETE", first_received_at: new Date(), last_received_at: new Date(), assignment_state: "ambiguous", last_error_code: "timeout" });
  assert(replay); assert.deepEqual((await db.query("SELECT accepted_at,purge_due_at FROM account_closure_requests WHERE id=$1", [closure])).rows[0], fixed);
  assert.equal((await db.query("SELECT count(*)::int n FROM account_closure_requests WHERE user_id=$1", [who.user])).rows[0].n, 1);
  await negative(db, "반복 callback의 첫T 덮어쓰기", () => db.query("UPDATE account_closure_requests SET accepted_at=clock_timestamp() WHERE id=$1", [closure]), "23514", "so_auth_closure_accept", "첫 접수");
  await negative(db, "행 삭제로 전체 파기 주장", () => db.query("SELECT so_purge_account()"), "55000");
  await negative(db, "같은 auth_subject 새 계정", async () => {
    const key = (await db.query("SELECT auth_subject FROM users WHERE id=$1", [who.user])).rows[0].auth_subject; await insert(db, "users", { auth_subject: key, display_name: "재가입 우회" });
  }, "23505");
  await db.query("ROLLBACK");
  // 전체 파기 증거 없이 일수/시도 완료만으로 부활시키는 경로는 열지 않는다.
  process.stdout.write("G11 A09/A10/A11 실제 역할·직접 쓰기·소속·배정 불명/timeout·첫 효력·재가입 차단 확인, 외부 진위 검증 미실행\n");
} finally { await e.close(); }
