import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { sql } from "kysely";
import { createDb } from "../src/index.ts";
import { OwnerSessions, ownerCredential, tokenHash } from "../../server/src/auth.ts";
import { inTenant, limitTransaction } from "../../server/src/transaction.ts";
import { activate, context, flush, id, submit, type Policy } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { localLogin, localUser, verification } from "./local-identity-test.ts";

// 앱 fixture/route를 바꾸지 않고 R78의 실제 공통 인증 소비자를 제한 LOGIN으로 인수한다.
const e=await environment("localconsumer");
let db: ReturnType<typeof createDb> | undefined;
try {
  await e.migrate(); const admin=await e.client(),auth=await e.client("sellerorder_auth");
  await admin.query("BEGIN"); const p=await activate(admin,"시험용-공통인증");
  await admin.query("SELECT so_register_local_identity_database(current_database()::name)"); await admin.query("COMMIT");
  await auth.query("BEGIN"); const who=await localUser(auth,p),signup=await localLogin(auth,who,p,"signup");
  await submit(auth,signup,p);who.seller=signup.seller;await flush(auth);await auth.query("COMMIT");
  async function credential(policy:Policy){
    const token=`${who.user}.${randomBytes(24).toString("base64url")}`,csrf=randomBytes(24).toString("base64url");
    await auth.query("BEGIN");await context(auth,who,policy);const v=await verification(auth,who);
    await auth.query("INSERT INTO seller_sessions(id,user_id,seller_id,session_kind,token_hash,csrf_secret_hash,issued_at,expires_at,local_identity_verification_id) SELECT $1,$2,$3,'owner',$4,$5,verified_at,verified_at+interval '1 hour',id FROM local_identity_verifications WHERE id=$6",[v.target,who.user,who.seller,tokenHash(token),tokenHash(csrf),v.proof]);
    await flush(auth);await auth.query("COMMIT");return {token,csrf};
  }
  const first=await credential(p);
  const login=(await auth.query("SELECT session_user login")).rows[0].login;
  const target=new URL(e.target);target.searchParams.set("user",login);db=createDb(target.toString());
  let effects=0;
  const access=(policy:Policy,proof:typeof first)=>db!.transaction().execute(async tx=>{
    await limitTransaction(tx);const sessions=new OwnerSessions(policy.manifest,"https://seller.invalid");
    const request=new Request("https://seller.invalid/v1/fixture",{method:"POST",headers:{cookie:`so_session=${proof.token}`,origin:"https://seller.invalid","x-csrf-token":proof.csrf}});
    const principal=await sessions.authenticate(tx,ownerCredential(request));sessions.verifyWrite(request,principal.csrfHash);
    assert.equal(principal.sellerId,who.seller);assert.equal(principal.actor.id,who.user);
    return inTenant(tx,principal.sellerId,principal.actor,async tenant=>{
      const row=(await sql<{role:string;uid:string;seller:string}>`SELECT current_user role,so_user_id() uid,so_seller_id() seller`.execute(tenant.tx)).rows[0];
      assert.deepEqual(row,{role:"sellerorder_app",uid:who.user,seller:who.seller});
      await sql`SELECT so_insert_command_receipt('owner',${who.user}::uuid,'fixtureLocalConsumer',${id()}::uuid,'합성 인수')`.execute(tenant.tx);effects++;
    });
  });
  await access(p,first);assert.equal(effects,1);
  await admin.query("BEGIN");const next=await activate(admin,"시험용-공통인증-다음판");await admin.query("COMMIT");
  await assert.rejects(access(next,first),{code:"RECONSENT_REQUIRED"});assert.equal(effects,1);
  await auth.query("BEGIN");const limited=await localLogin(auth,who,next,"reconsent");await submit(auth,limited,next);await flush(auth);await auth.query("COMMIT");
  const second=await credential(next);await access(next,second);assert.equal(effects,2);
  await admin.query("BEGIN; SET LOCAL ROLE sellerorder_owner");await admin.query("SELECT so_unregister_local_identity_database(current_database()::name)");await admin.query("COMMIT");
  await assert.rejects(access(next,second),{code:"42501"});assert.equal(effects,2);
  assert.equal((await admin.query("SELECT count(*)::int n FROM command_receipts WHERE operation_kind='fixtureLocalConsumer'")).rows[0].n,2);
  process.stdout.write("통과 R78 실제 제한 LOGIN의 local owner→OwnerSessions→G11→inTenant 성공·판 교체 RECONSENT_REQUIRED/효과0·재동의 뒤 성공·gate 해제 효과0\n");
}finally{await db?.destroy();await e.close();}
