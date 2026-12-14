import assert from "node:assert/strict";
import type pg from "pg";
import { activate, context, flush, id, insert, submit, type Context, type Policy, type Subject } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { localLogin, localUser, negative, provider, sessionFrom, verification } from "./local-identity-test.ts";

type Probe = { auth: pg.Client; admin: pg.Client; who: Subject; p: Policy; signup: Context; owner: string; proof: string };
const cases: { name: string; signature: string; mutate: (s:string)=>string; probe: (x:Probe)=>Promise<unknown> }[] = [
  {name:"LOCAL-GATE",signature:"so_lock_local_identity_gate()",mutate:s=>s.replace("IF g.singleton IS NULL", "IF false AND (g.singleton IS NULL").replace("THEN\n  RAISE EXCEPTION", ") THEN\n  RAISE EXCEPTION"),probe:async({auth,admin,who,p,owner})=>{
    await admin.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); await admin.query("SELECT so_unregister_local_identity_database(current_database()::name)"); await admin.query("COMMIT");
    await auth.query("BEGIN"); await context(auth,who,p); await negative(auth,"변이 gate 비활성 접근","42501",()=>auth.query("SELECT so_assert_auth_access($1,'owner')",[owner]),"so_lock_local_identity_gate"); await auth.query("ROLLBACK");
  }},
  {name:"LOCAL-NAMESPACE",signature:"so_local_identity_namespace_guard()",mutate:s=>s.replace("NEW.provider_app_ref IS DISTINCT FROM 'local-test:auth-1'", "false"),probe:async({auth,who,p})=>{
    await auth.query("BEGIN");await context(auth,who,p);await negative(auth,"변이 namespace 교차","23514",()=>insert(auth,"kakao_connections",{user_id:who.user,provider_app_ref:"일반앱",generation:2,state:"linked",linked_at:new Date()}),"so_local_identity_namespace_guard");await auth.query("ROLLBACK");
  }},
  {name:"LOCAL-OIDC",signature:"so_local_identity_oidc_guard()",mutate:s=>s.replace("public.so_is_local_identity(NEW.provider_app_ref)","false"),probe:async({auth,who,p})=>{
    await auth.query("BEGIN");await context(auth,who,p); const state=id(),cookie=id();await auth.query("SELECT set_config('app.oidc_state_hash',$1,true),set_config('app.oidc_cookie_hash',$2,true)",[state,cookie]);
    await negative(auth,"변이 OIDC local app","23514",()=>insert(auth,"oidc_login_transactions",{provider_app_ref:provider,state_hash:state,nonce_hash:id(),login_cookie_hash:cookie,issued_at:new Date(),expires_at:new Date(Date.now()+60000),state:"pending"}),"so_local_identity_oidc_guard");await auth.query("ROLLBACK");
  }},
  {name:"LOCAL-XID",signature:"so_local_identity_session_guard()",mutate:s=>s.replace("v.transaction_id IS DISTINCT FROM pg_current_xact_id()", "false"),probe:async({auth,who,p,signup,proof})=>{
    await auth.query("BEGIN");await context(auth,who,p);await negative(auth,"변이 다음 transaction 재사용","23514",()=>sessionFrom(auth,who,p,"signup",proof,signup.session),"so_local_identity_session_guard");await auth.query("ROLLBACK");
  }},
  {name:"LOCAL-RESULT",signature:"so_local_identity_result_guard()",mutate:s=>s.replace("IF NOT EXISTS", "IF false AND NOT EXISTS"),probe:async({auth,who,p,owner})=>{
    await auth.query("BEGIN");await context(auth,who,p);await negative(auth,"변이 결과 역참조","23514",()=>verification(auth,who,owner),"so_local_identity_result_guard");await auth.query("ROLLBACK");
  }},
  {name:"LOCAL-CURRENT-GATE",signature:"so_auth_current_connection(uuid)",mutate:s=>s.replace("IF public.so_is_local_identity(u.auth_subject) THEN", "IF false THEN"),probe:async({auth,admin,who,p,owner})=>{
    await admin.query("BEGIN; SET LOCAL ROLE sellerorder_owner");await admin.query("SELECT so_unregister_local_identity_database(current_database()::name)");await admin.query("COMMIT");
    await auth.query("BEGIN");await context(auth,who,p);await negative(auth,"변이 현재 접근 gate","42501",()=>auth.query("SELECT so_assert_auth_access($1,'owner')",[owner]),"so_lock_local_identity_gate");await auth.query("ROLLBACK");
  }},
];
for(const [i,test] of cases.entries()){
  const e=await environment(`localmutation${String.fromCharCode(97+i)}`);
  try{
    await e.migrate();const admin=await e.client(),auth=await e.client("sellerorder_auth");
    await admin.query("BEGIN");const p=await activate(admin,`시험용-변이-${i}`);await admin.query("SELECT so_register_local_identity_database(current_database()::name)");await admin.query("COMMIT");
    await auth.query("BEGIN");const who=await localUser(auth,p),signup=await localLogin(auth,who,p,"signup");await flush(auth);
    const proof=(await auth.query("SELECT id FROM local_identity_verifications WHERE result_session_id=$1",[signup.session])).rows[0].id;
    const receipt=await submit(auth,signup,p);who.seller=signup.seller;await flush(auth);await auth.query("COMMIT");assert(receipt.result);
    const probe={admin,auth,who,p,signup,owner:receipt.result,proof};
    const catalog=async()=>(await admin.query("SELECT pg_get_functiondef(oid) definition,to_jsonb(p)-'prosrc' metadata FROM pg_proc p WHERE oid=$1::regprocedure",[test.signature])).rows[0];
    const original=await catalog();await test.probe(probe);
    await admin.query("BEGIN; SET LOCAL ROLE sellerorder_owner");await admin.query("SELECT so_register_local_identity_database(current_database()::name)");await admin.query("COMMIT");
    const changed=test.mutate(original.definition);assert.notEqual(changed,original.definition);
    await admin.query("SET ROLE sellerorder_owner");await admin.query(changed);await admin.query("RESET ROLE");
    let detected=false;
    try{await test.probe(probe);}catch(error){detected=true;process.stdout.write(`변이 검출 ${test.name}: ${(error as Error).message.split("\n")[0]}\n`);}
    finally{
      await auth.query("ROLLBACK");await admin.query("SET ROLE sellerorder_owner");await admin.query(original.definition);await admin.query("RESET ROLE");assert.deepEqual(await catalog(),original);
    }
    assert(detected,`${test.name}: 변이를 검출하지 못함`);
    await admin.query("BEGIN; SET LOCAL ROLE sellerorder_owner");await admin.query("SELECT so_register_local_identity_database(current_database()::name)");await admin.query("COMMIT");await test.probe(probe);
  }finally{await e.close();}
}
process.stdout.write(`통과 L01~L04 회귀 변이 ${cases.length}/${cases.length} 검출·함수 OID/ACL 복원\n`);
