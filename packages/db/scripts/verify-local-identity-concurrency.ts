import assert from "node:assert/strict";
import { activate, closeAccount, context, flush, insert, submit } from "./g11-fixture.ts";
import { blocked, environment, guard, outcome } from "./g11-test-env.ts";
import { localLogin, localSubject, localUser, provider, sessionFrom, verification } from "./local-identity-test.ts";

const e=await environment("localrace");
try {
  await e.migrate(); const admin=await e.client(), left=await e.client("sellerorder_auth"), right=await e.client("sellerorder_auth");
  const pid=async(c: typeof admin)=>(await c.query("SELECT pg_backend_pid() pid")).rows[0].pid;
  const ap=await pid(admin), lp=await pid(left), rp=await pid(right);
  await admin.query("BEGIN"); const p=await activate(admin,"시험용-race"); await admin.query("SELECT so_register_local_identity_database(current_database()::name)"); await admin.query("COMMIT");
  await left.query("BEGIN"); const who=await localUser(left,p), signup=await localLogin(left,who,p,"signup"); const signed=await submit(left,signup,p); who.seller=signup.seller; await flush(left); await left.query("COMMIT"); assert(signed.result);
  await left.query("BEGIN"); await context(left,who,p); await left.query("SELECT so_assert_auth_access($1,'owner')",[signed.result]);
  await admin.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); const disable=outcome(admin.query("SELECT so_unregister_local_identity_database(current_database()::name)"));
  await blocked(e.control,ap,lp); await left.query("COMMIT"); assert.ifError((await disable).error); await admin.query("COMMIT");
  await right.query("BEGIN"); await context(right,who,p); const disabled=await outcome(right.query("SELECT so_assert_auth_access($1,'owner')",[signed.result])); guard(disabled.error,"42501","so_lock_local_identity_gate",""); await right.query("ROLLBACK");
  await admin.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); await admin.query("SELECT so_register_local_identity_database(current_database()::name)"); await admin.query("COMMIT");
  process.stdout.write("통과 L08 gate 공유→해제 배타 실제 대기·해제 뒤 기존 owner 거부\n");
  // 동일 확인 ID 경합은 user 잠금 뒤 UNIQUE로 단일 결과만 남긴다.
  await left.query("BEGIN"); await context(left,who,p); const v=await verification(left,who); await sessionFrom(left,who,p,"owner",v.proof,v.target); await flush(left);
  await right.query("BEGIN"); await context(right,who,p);
  const duplicate=outcome(insert(right,"local_identity_verifications",{ id:v.proof,user_id:who.user,provider_app_ref:provider,auth_subject:localSubject(who.user),connection_id:who.connection,connection_generation:1,result_session_id:v.target }));
  await blocked(e.control,rp,lp); await left.query("COMMIT"); assert.equal((await duplicate).error?.code,"23505"); await right.query("ROLLBACK");
  assert.equal((await admin.query("SELECT count(*)::int n FROM local_identity_verifications WHERE id=$1",[v.proof])).rows[0].n,1);
  process.stdout.write("통과 L08 두 제한 LOGIN의 동일 확인 ID 경합·결과1개\n");
  // 활성화가 먼저 fence를 잠그면 신규 발급 전체를 rollback한다.
  await admin.query("BEGIN"); const next=await activate(admin,"시험용-race-next");
  await right.query("BEGIN"); const issue=outcome(localLogin(right,who,p,"owner")); await blocked(e.control,rp,ap); await admin.query("COMMIT");
  guard((await issue).error,"55000","so_lock_consent_fence",""); await right.query("ROLLBACK");
  await left.query("BEGIN"); const reconsent=await localLogin(left,who,next,"reconsent"); const agreed=await submit(left,reconsent,next); await flush(left); await left.query("COMMIT"); assert(agreed.result);
  process.stdout.write("통과 L08 fence 활성화→발급 실제 대기·낡은 manifest 거부·공통 재동의 성공\n");
  await admin.query("BEGIN"); await activate(admin,next.revision);
  await right.query("BEGIN"); const expires=outcome(localLogin(right,who,next,"owner","0.1 seconds")); await blocked(e.control,rp,ap);
  await e.control.query("SELECT pg_sleep(0.15)"); await admin.query("COMMIT"); guard((await expires).error,"23514","so_auth_session_snapshot","잠금 후 TTL 만료"); await right.query("ROLLBACK");
  process.stdout.write("통과 L07 마지막 fence 잠금 대기 후 local 발급 만료 거부\n");
  // 첫 종료가 user를 먼저 선점하면 그 뒤 시험용 신원도 새 세션을 만들 수 없다.
  await left.query("BEGIN"); await context(left,who,next); await left.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[who.user]);
  await right.query("BEGIN"); const closing=outcome(localLogin(right,who,next,"owner")); await blocked(e.control,rp,lp);
  await closeAccount(left,{...who,session:agreed.result,kind:"owner",policy:next}); await flush(left); await left.query("COMMIT");
  guard((await closing).error,"23514","so_auth_current_connection",""); await right.query("ROLLBACK");
  process.stdout.write("통과 L08 최초 종료→local 발급 실제 user 잠금 직렬화·신규 효과0\n");
} finally { await e.close(); }
