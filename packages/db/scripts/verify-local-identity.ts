import assert from "node:assert/strict";
import { activate, context, flush, id, insert, login, subject, submit } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { localLogin, localSubject, localUser, negative, provider, sessionFrom, verification } from "./local-identity-test.ts";

const e = await environment("localidentity");
try {
  await e.migrate(); const admin = await e.client(), auth = await e.client("sellerorder_auth");
  await admin.query("BEGIN"); const p = await activate(admin, "시험용-L01"); await admin.query("COMMIT");
  await auth.query("BEGIN");
  const pending = { user: id(), connection: id(), seller: null };
  await context(auth, pending, p);
  await negative(auth, "L02 기본 비활성 user 생성", "42501", () => insert(auth, "users", { id: pending.user, auth_subject: localSubject(pending.user), display_name: "차단 검증" }), "so_lock_local_identity_gate");
  await auth.query("SELECT set_config('app.local_test_enabled','true',true)");
  await auth.query("CREATE TEMP TABLE auth_local_test_gate(singleton boolean,database_name name,database_oid oid)");
  await auth.query("INSERT INTO pg_temp.auth_local_test_gate VALUES(true,current_database()::name,(SELECT oid FROM pg_database WHERE datname=current_database()))");
  await negative(auth, "L02 GUC·임시 gate 위장", "42501", () => insert(auth, "users", { id: pending.user, auth_subject: localSubject(pending.user), display_name: "차단 검증" }), "so_lock_local_identity_gate");
  await negative(auth, "L01 runtime 등록 함수", "42501", () => auth.query("SELECT so_register_local_identity_database(current_database()::name)"));
  await negative(auth, "L01 runtime gate 쓰기", "42501", () => auth.query("INSERT INTO public.auth_local_test_gate(database_name,database_oid) VALUES(current_database()::name,0)"));
  await auth.query("ROLLBACK");
  await admin.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
  await negative(admin, "L02 다른 이름의 등록", "42501", () => admin.query("SELECT so_register_local_identity_database('다른DB'::name)"), "so_register_local_identity_database");
  await admin.query("SELECT so_register_local_identity_database(current_database()::name)"); await admin.query("COMMIT");

  await auth.query("BEGIN"); const who = await localUser(auth, p); const signup = await localLogin(auth, who, p, "signup"); await flush(auth);
  await auth.query("SELECT so_assert_auth_access($1,'documents')", [signup.session]);
  await negative(auth, "L05 동의 전 업무 접근", "42501", () => auth.query("SELECT so_assert_auth_access($1,'owner')", [signup.session]), "so_assert_auth_access");
  await negative(auth, "L05 제한 세션 로그아웃", "42501", () => auth.query("SELECT so_logout_owner_session($1)", [signup.session]), "so_assert_auth_access");
  await negative(auth, "L04 원인 없음", "23514", () => auth.query("INSERT INTO seller_sessions(user_id,session_kind,token_hash,csrf_secret_hash,issued_at,expires_at) VALUES($1,'signup',$2,$3,clock_timestamp(),clock_timestamp()+interval '1 minute')", [who.user, id(), id()]));
  await negative(auth, "L04 사건만 commit", "23503", () => verification(auth, who));
  const proof = (await auth.query("SELECT id FROM local_identity_verifications WHERE result_session_id=$1", [signup.session])).rows[0].id;
  await negative(auth, "L01 서버 시각 직접 입력", "42501", () => auth.query("INSERT INTO local_identity_verifications(user_id,verified_at) VALUES($1,clock_timestamp())", [who.user]));
  await negative(auth, "L04 확인 사건 UPDATE", "42501", () => auth.query("UPDATE local_identity_verifications SET result_session_id=$1 WHERE id=$2", [id(), proof]));
  await negative(auth, "L04 세션 원인 변경", "23514", () => auth.query("UPDATE seller_sessions SET local_identity_verification_id=NULL WHERE id=$1", [signup.session]), "so_local_identity_session_guard");
  for (const prefix of ["LOCAL-TEST:auth-1:", "local-test:AUTH-1:", "local-test", " local-test:auth-1:", "local_test:auth-1:", "localtest:"]) {
    await negative(auth, "L03 비정규 접두 "+prefix, "23514", async () => {
      const u = id(); await auth.query("SELECT set_config('app.user_id',$1,true)", [u]);
      await insert(auth, "users", { id: u, auth_subject: prefix+u, display_name: "비정규 검증" });
    }, "so_local_identity_namespace_guard");
  }
  await context(auth, who, p);
  await negative(auth, "L03 local user 일반 provider", "23514", () => insert(auth, "kakao_connections", { user_id: who.user, provider_app_ref: "일반앱", generation: 2, state: "linked", linked_at: new Date() }), "so_local_identity_namespace_guard");
  await negative(auth, "L03 local app OIDC", "23514", () => insert(auth, "oidc_login_transactions", { provider_app_ref: provider, state_hash: id(), nonce_hash: id(), login_cookie_hash: id(), issued_at: new Date(), expires_at: new Date(Date.now()+60000), state: "pending" }), "so_local_identity_oidc_guard");
  await negative(auth, "L03 일반 OIDC의 local verified user", "23514", async () => {
    const state = id(), cookie = id(); await auth.query("SELECT set_config('app.oidc_state_hash',$1,true),set_config('app.oidc_cookie_hash',$2,true)", [state,cookie]);
    const tx = await insert(auth, "oidc_login_transactions", { provider_app_ref: "일반앱", state_hash: state, nonce_hash: id(), login_cookie_hash: cookie, issued_at: new Date(), expires_at: new Date(Date.now()+60000), state: "pending" });
    await auth.query("UPDATE oidc_login_transactions SET state='exchanging',consumed_at=clock_timestamp(),verified_user_id=$1 WHERE id=$2", [who.user, tx]);
  }, "so_local_identity_oidc_guard");
  await negative(auth, "L04 다른 user 확인 사건", "42501", () => insert(auth, "local_identity_verifications", { user_id: id(), provider_app_ref: provider, auth_subject: localSubject(who.user), connection_id: who.connection, connection_generation: 1, result_session_id: id() }), "so_auth_lock_user");
  await negative(auth, "L04 연결판 snapshot 혼용", "23514", () => insert(auth, "local_identity_verifications", { user_id: who.user, provider_app_ref: provider, auth_subject: localSubject(who.user), connection_id: who.connection, connection_generation: 2, result_session_id: id() }), "so_local_identity_verification_guard");
  await negative(auth, "L04 다른 결과 세션 및 회수 위장", "23514", async () => {
    const v = await verification(auth, who); const s = await sessionFrom(auth, who, p, "signup", v.proof, id());
    await auth.query("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", [s.session]);
  }, "so_local_identity_session_guard");
  await negative(auth, "L07 제한 세션 상한", "23514", () => localLogin(auth, who, p, "signup", "15 minutes 1 second"), "so_auth_session_snapshot");
  await negative(auth, "L07 정각 만료 새 세션", "23514", () => localLogin(auth, who, p, "signup", "0 seconds"), "so_auth_session_snapshot");
  const denied = await submit(auth, signup, p, false, true); assert.equal(denied.result, null); await flush(auth);
  const mismatch = await submit(auth, signup, p, true, true, { ...p, terms: "낡은판" }); assert.equal(mismatch.result, null); await flush(auth);
  const result = await submit(auth, signup, p); assert(result.result); who.seller=signup.seller; await flush(auth); await auth.query("COMMIT");
  await auth.query("BEGIN"); await context(auth, who, p);
  assert.equal((await auth.query("SELECT local_identity_verification_id IS NULL local_null,signup_receipt_id=$2 source FROM seller_sessions WHERE id=$1", [result.result,result.receipt])).rows[0].source, true);
  await negative(auth, "L05  교체된 signup 접근", "42501", () => auth.query("SELECT so_assert_auth_access($1,'documents')", [signup.session]), "so_assert_auth_access");
  const replay = (await auth.query("SELECT * FROM so_confirm_consent_receipt($1,'signup',$2,$3)", [signup.session,result.key,result.requestDigest])).rows[0]; assert.equal(replay.auth_action,"loginRequired");
  await negative(auth, "L05 같은 키 다른 digest", "23514", () => auth.query("SELECT * FROM so_confirm_consent_receipt($1,'signup',$2,'다른지문')", [signup.session,result.key]), "so_confirm_consent_receipt");
  await negative(auth, "L04 다음 transaction proof 재사용", "23514", () => sessionFrom(auth, who, p, "signup", proof, signup.session), "so_local_identity_session_guard");
  const owner = await localLogin(auth, who, p, "owner"); await flush(auth); await auth.query("COMMIT");
  await admin.query("BEGIN"); const next = await activate(admin,"시험용-L06"); await admin.query("COMMIT");
  await auth.query("BEGIN"); await context(auth,who,next);
  await negative(auth,"L06 판 교체 뒤 기존 owner", "42501", () => auth.query("SELECT so_assert_auth_access($1,'owner')",[owner.session]),"so_assert_auth_access");
  await negative(auth,"L06 동의 없는 새 owner", "23514", () => localLogin(auth,who,next,"owner"),"so_session_guard");
  const limited = await localLogin(auth,who,next,"reconsent"); await flush(auth);
  await negative(auth,"L06 reconsent 업무 거부", "42501", () => auth.query("SELECT so_assert_auth_access($1,'owner')",[limited.session]),"so_assert_auth_access");
  const mixed = await submit(auth,limited,next,true,false); assert.equal(mixed.result,null); await flush(auth);
  const consented = await submit(auth,limited,next); assert(consented.result); await flush(auth); await auth.query("COMMIT");
  await auth.query("BEGIN"); await context(auth,who,next); await auth.query("SELECT so_assert_auth_access($1,'owner')",[consented.result]);
  const foreign = await localUser(auth,next); await context(auth,foreign,next);
  assert.equal((await auth.query("SELECT count(*)::int n FROM local_identity_verifications WHERE user_id=$1",[who.user])).rows[0].n,0);
  await auth.query("ROLLBACK");
  await admin.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); await admin.query("SELECT so_unregister_local_identity_database(current_database()::name)"); await admin.query("COMMIT");
  await auth.query("BEGIN"); await context(auth,who,next);
  await negative(auth,"L02 해제 뒤 기존 local owner", "42501", () => auth.query("SELECT so_assert_auth_access($1,'owner')",[consented.result]),"so_lock_local_identity_gate");
  await negative(auth,"L02 해제 뒤 local 발급", "42501", () => localLogin(auth,who,next,"owner"),"so_lock_local_identity_gate"); await auth.query("ROLLBACK");
  // 비local OIDC는 gate 없이 기존 SQL/함수 경로 그대로 성공한다.
  await admin.query("BEGIN"); const real = await subject(admin,next); const realSession = await login(admin,real,next,"owner"); await flush(admin); await admin.query("COMMIT");
  await auth.query("BEGIN"); await context(auth,real,next); await auth.query("SELECT so_assert_auth_access($1,'owner')",[realSession.session]); await auth.query("ROLLBACK");
  await admin.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); await admin.query("SELECT so_register_local_identity_database(current_database()::name)"); await admin.query("COMMIT");
  await auth.query("BEGIN"); await context(auth,real,next);
  await negative(auth,"L03 일반 user local provider","23514",()=>insert(auth,"kakao_connections",{user_id:real.user,provider_app_ref:provider,generation:2,state:"linked",linked_at:new Date()}),"so_local_identity_namespace_guard");
  await negative(auth,"L03 일반 user local 확인 사건","23514",()=>verification(auth,real),"so_local_identity_verification_guard");
  await context(auth,who,next);
  await negative(auth,"L04 두 발급 원인","23514",async()=>{
    const v=await verification(auth,who);
    await auth.query("INSERT INTO seller_sessions(id,user_id,seller_id,session_kind,token_hash,csrf_secret_hash,issued_at,expires_at,local_identity_verification_id,signup_receipt_id) SELECT $1,$2,$3,'owner',$4,$5,verified_at,verified_at+interval '1 hour',id,$6 FROM local_identity_verifications WHERE id=$7",[v.target,who.user,who.seller,id(),id(),result.receipt,v.proof]);
  });
  await negative(auth,"L04 확인 시각과 발급 시각 분리","23514",async()=>{
    const v=await verification(auth,who);
    await auth.query("INSERT INTO seller_sessions(id,user_id,seller_id,session_kind,token_hash,csrf_secret_hash,issued_at,expires_at,local_identity_verification_id) SELECT $1,$2,$3,'owner',$4,$5,verified_at-interval '1 microsecond',verified_at+interval '1 hour',id FROM local_identity_verifications WHERE id=$6",[v.target,who.user,who.seller,id(),id(),v.proof]);
  },"so_local_identity_session_guard");
  const loggedOut=await localLogin(auth,who,next,"owner"); await flush(auth); await auth.query("SELECT so_logout_owner_session($1)",[loggedOut.session]);
  await negative(auth,"L07 로그아웃 뒤 local owner","42501",()=>auth.query("SELECT so_assert_auth_access($1,'owner')",[loggedOut.session]),"so_assert_auth_access");await auth.query("COMMIT");
  assert.equal((await auth.query("SELECT current_setting('role') role,nullif(current_setting('app.user_id',true),'') uid")).rows[0].role,"none");
  assert.equal((await auth.query("SELECT nullif(current_setting('app.user_id',true),'') uid")).rows[0].uid,null);
  for(const role of ["sellerorder_app","sellerorder_cleanup","sellerorder_connector","sellerorder_delivery"] as const){
    const c=await e.client(role);await c.query("BEGIN");await c.query(`SET LOCAL ROLE ${role}`);await c.query("SELECT set_config('app.user_id',$1,true)",[who.user]);
    await negative(c,`L01 ${role} 확인 사건 조회 거부`,"42501",()=>c.query("SELECT * FROM local_identity_verifications"));
    await negative(c,`L01 ${role} 등록 거부`,"42501",()=>c.query("SELECT so_register_local_identity_database(current_database()::name)"));
    await negative(c,`L01 ${role} owner 역할 상승 거부`,"42501",()=>c.query("SET LOCAL ROLE sellerorder_owner"));await c.query("ROLLBACK");
  }
  process.stdout.write("L01~L07 실제 제한 LOGIN·가입/owner/재동의 공통 경로·gate 없는 기존 OIDC 성공\n");
} finally { await e.close(); }
if(process.argv.includes("--mutations")) await import("./verify-local-identity-mutations.ts");
