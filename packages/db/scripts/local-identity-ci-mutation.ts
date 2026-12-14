import assert from "node:assert/strict";
import type pg from "pg";

export const failurePrefix = "LOCAL_IDENTITY_FAILURE ";
type Failure = { stage: "prepare" | "behavior"; probe: string; reason: string; expectedCode?: string; actualCode?: string };
export class FollowupFailure extends Error {
  constructor(report: Failure) {
    super(`${report.probe}: ${report.stage}/${report.reason}`);
    process.stderr.write(failurePrefix + JSON.stringify(report) + "\n");
  }
}

// 실제 package 명령 경로를 검증하는 V1 전용이다. migration 파일은 고치지 않고
// 새 합성 DB에만 DDL 변이를 넣으며, 명령 실패 뒤에도 원 함수/권한/제약을 복원한다.
export async function withCiMutation(db: pg.Client, family: "layered" | "copied", run: () => Promise<void>) {
  const mutation = process.env.DB_VERIFY_LOCAL_IDENTITY_MUTATION;
  if (!mutation) return run();
  assert(["xid", "oid-register", "oid-lock", "unregister-auth", "proof-unique", "prepare-error", "unexpected-sqlstate"].includes(mutation), "알 수 없는 CI 경로 변이");
  if (mutation.startsWith("oid-") !== (family === "copied")) return run();
  const catalog = async () => (await db.query(`SELECT
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY oid) FROM pg_proc p WHERE pronamespace='public'::regnamespace) functions,
    (SELECT jsonb_agg(jsonb_build_array(conname,conrelid,pg_get_constraintdef(oid)) ORDER BY conrelid,conname) FROM pg_constraint WHERE connamespace='public'::regnamespace) constraints,
    (SELECT jsonb_agg(g) FROM auth_local_test_gate g) gate,
    (SELECT count(*)::int FROM users) users,
    (SELECT count(*)::int FROM seller_sessions) sessions,
    (SELECT count(*)::int FROM local_identity_verifications) proofs`)).rows[0];
  const before = await catalog(), restore: string[] = [];
  let applied = false;
  try {
    await db.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
    if (mutation === "unregister-auth") {
      assert.equal((await db.query("SELECT has_function_privilege('sellerorder_auth','so_unregister_local_identity_database(name)','EXECUTE') allowed")).rows[0].allowed, false);
      restore.push("REVOKE EXECUTE ON FUNCTION so_unregister_local_identity_database(name) FROM sellerorder_auth");
      await db.query("GRANT EXECUTE ON FUNCTION so_unregister_local_identity_database(name) TO sellerorder_auth");
    } else if (mutation === "proof-unique") {
      const name = "seller_sessions_local_identity_verification_id_key";
      const definition = (await db.query("SELECT pg_get_constraintdef(oid) definition FROM pg_constraint WHERE conrelid='seller_sessions'::regclass AND conname=$1", [name])).rows[0].definition as string;
      restore.push(`ALTER TABLE seller_sessions ADD CONSTRAINT ${name} ${definition}`);
      await db.query(`ALTER TABLE seller_sessions DROP CONSTRAINT ${name}`);
    } else if (mutation === "prepare-error") {
      await db.query("SELECT 1/0");
    } else {
      const signature = mutation === "oid-register" ? "so_register_local_identity_database(name)" : mutation === "oid-lock" ? "so_lock_local_identity_gate()" : "so_local_identity_session_guard()";
      const original = (await db.query("SELECT pg_get_functiondef($1::regprocedure) definition", [signature])).rows[0].definition as string;
      let changed: string;
      if (mutation === "unexpected-sqlstate") changed = original.replaceAll("'23514'", "'22023'");
      else {
        const text = mutation === "xid" ? "v.transaction_id IS DISTINCT FROM pg_current_xact_id()" : mutation === "oid-register" ? " AND database_oid=db_oid" : "g.database_oid IS DISTINCT FROM (SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database())";
        assert.equal(original.split(text).length, 2, "변이 위치는 정확히 하나여야 함");
        changed = original.replace(text, mutation === "oid-register" ? "" : "false");
      }
      assert.notEqual(changed, original); restore.push(original); await db.query(changed);
    }
    await db.query("COMMIT"); applied = true;
    process.stdout.write(`CI_MUTATION_APPLIED ${JSON.stringify({ mutation, family })}\n`);
    await run();
  } catch (error) {
    if (!applied) {
      await db.query("ROLLBACK");
      throw new FollowupFailure({ stage: "prepare", probe: mutation, reason: "mutation_setup", actualCode: (error as pg.DatabaseError).code });
    }
    throw error;
  } finally {
    if (applied) {
      await db.query("ROLLBACK; BEGIN; SET LOCAL ROLE sellerorder_owner");
      for (const sql of restore) await db.query(sql);
      await db.query("COMMIT");
      assert.deepEqual(await catalog(), before, "CI 변이의 함수 OID/ACL·제약 정의·행 복원 실패");
      process.stdout.write(`CI_MUTATION_RESTORED ${JSON.stringify({ mutation, family })}\n`);
    }
  }
}
