import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { activate, flush, login, subject } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
const migration="20261214140000_local_identity.sql";
const baseline=JSON.parse(await readFile(new URL("../../../docs/db/evidence/T277-44-inputs.json",import.meta.url),"utf8")) as {migrationChecksums:{file:string;sha256:string}[]};
const old=baseline.migrationChecksums;
const work=await mkdtemp(join(tmpdir(),"sellerorder-local-nine-"));
const target=await mkdtemp(join(tmpdir(),"sellerorder-local-ten-"));
try {
  assert.equal(old.length,9);
  for(const row of old){assert.equal(createHash("sha256").update(await readFile(`./migrations/${row.file}`)).digest("hex"),row.sha256); await copyFile(`./migrations/${row.file}`,join(work,row.file));}
  for(const row of old) await copyFile(join(work,row.file),join(target,row.file));
  await copyFile("./migrations/"+migration,join(target,migration));
  for(const mode of ["normal","polluted"]){
    const e=await environment(`localupgrade${mode}`);
    try {
      await e.migrate(work); const db=await e.client();
      await db.query("BEGIN"); const p=await activate(db,"시험용-upgrade"); const real=await subject(db,p); await login(db,real,p,"owner"); await flush(db); await db.query("COMMIT");
      if(mode==="polluted") await db.query("INSERT INTO users(auth_subject,display_name) VALUES('LOCAL-TEST:기존오염','과거 오염 사전점검')");
      const facts=()=>db.query("SELECT (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM users x) users,(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM seller_sessions x) sessions,(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM user_consent_events x) consents");
      const metadata=()=>db.query("SELECT oid,proname,prosrc,proacl,proowner,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid");
      const before=(await facts()).rows[0], functions=(await metadata()).rows;
      if(mode==="polluted"){
        await assert.rejects(e.migrate(target),(error:unknown)=>{const x=error as {stdout?:string;stderr?:string};return `${x.stdout}${x.stderr}`.includes("예약 namespace의 기존 자료 조사 필요");});
        assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n,9);
        assert.equal((await db.query("SELECT to_regclass('local_identity_verifications') t")).rows[0].t,null);
        assert.deepEqual((await facts()).rows[0],before); assert.deepEqual((await metadata()).rows,functions);
      }else{
        await e.migrate(target); await e.migrate(target);
        assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n,10);
        const after=(await facts()).rows[0]; after.sessions=after.sessions.map((row:Record<string,unknown>)=>{assert.equal(row.local_identity_verification_id,null); const {local_identity_verification_id:_,...rest}=row;void _;return rest;}); assert.deepEqual(after,before);
        const current=(await metadata()).rows;
        for(const original of functions){const actual=current.find(row=>row.oid===original.oid);assert(actual);if(original.proname==="so_auth_current_connection")actual.prosrc=actual.prosrc.replace(" IF public.so_is_local_identity(u.auth_subject) THEN PERFORM public.so_lock_local_identity_gate(); END IF;\n","");assert.deepEqual(actual,original,`기존 함수 바이트·OID·ACL ${original.proname}`);}
        assert.equal((await db.query("SELECT count(*)::int n FROM auth_local_test_gate")).rows[0].n,0);
      }
      process.stdout.write(`통과 L10 직전9→10 ${mode}: 과거 사실·함수 OID/ACL/비local 본문·실패 전체 rollback\n`);
    }finally{await e.close();}
  }
  assert.equal((await readdir(target)).filter(x=>x.endsWith(".sql")).at(-1),migration);
}finally{await rm(work,{recursive:true});await rm(target,{recursive:true});}
