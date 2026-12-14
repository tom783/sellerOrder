import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import pg from "pg";
import { activate, context, flush, id, submit, type Policy, type Subject } from "./g11-fixture.ts";
import { environment, guard, outcome } from "./g11-test-env.ts";
import { localLogin, localUser, negative, sessionFrom, verification } from "./local-identity-test.ts";
import { FollowupFailure, withCiMutation } from "./local-identity-ci-mutation.ts";

type Fixture = { who: Subject; p: Policy; proof: string; session: string; receipt: string; owner: string; publicLogin?: string };
type Probe = {
  name: string; code: string; guard?: string; constraint?: string;
  isolate?: (db: pg.Client) => Promise<unknown>;
  mutate: (db: pg.Client) => Promise<unknown>;
  run: (db: pg.Client) => Promise<unknown>;
  effect: (db: pg.Client) => Promise<void>;
  role?: string;
};
const owner = (db: pg.Client) => db.query("SET LOCAL ROLE sellerorder_owner");
const drop = (table: string, constraint: string) => (db: pg.Client) => db.query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${constraint}`);
const disable = (table: string, trigger: string) => (db: pg.Client) => db.query(`ALTER TABLE ${table} DISABLE TRIGGER ${trigger}`);
async function rewrite(db: pg.Client, signature: string, before: string, after: string) {
  const source = (await db.query("SELECT pg_get_functiondef($1::regprocedure) definition", [signature])).rows[0].definition as string;
  assert.equal(source.split(before).length, 2, "변이 위치는 정확히 하나여야 함");
  await db.query(source.replace(before, after));
}
async function state(db: pg.Client) {
  return (await db.query(`SELECT
    (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.oid) FROM pg_constraint c WHERE connamespace='public'::regnamespace) constraints,
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.oid) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='public'::regnamespace) triggers,
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid) FROM pg_proc p WHERE pronamespace='public'::regnamespace) functions,
    (SELECT jsonb_agg(g) FROM auth_local_test_gate g) gate,
    (SELECT count(*)::int FROM users) users,
    (SELECT count(*)::int FROM seller_sessions) sessions,
    (SELECT count(*)::int FROM local_identity_verifications) proofs`)).rows[0];
}
// DDL/fixture 격리는 시험 transaction 안에서만 수행한다. 실패·성공 모두 전체 rollback한다.
// 변이는 예외가 났다는 이유로 검출하지 않고, 모든 지연 제약을 통과한 금지 효과로 증명한다.
async function trial(db: pg.Client, f: Fixture, test: Probe, mutated: boolean) {
  const before = await state(db);
  let stage: "prepare" | "behavior" = "prepare";
  await db.query("BEGIN");
  try {
    await owner(db);
    await test.isolate?.(db);
    if (mutated) await test.mutate(db);
    if (test.role === "none") {
      assert.match(f.publicLogin!, /^g11_[a-f0-9]+$/);
      await db.query(`SET LOCAL ROLE ${f.publicLogin}`);
    }
    else await context(db, f.who, f.p, test.role ?? "sellerorder_auth");
    await db.query("SAVEPOINT behavior");
    stage = "behavior";
    const result = await outcome((async () => { await test.run(db); await flush(db); })());
    if (mutated) {
      assert.ifError(result.error);
      await owner(db); await test.effect(db);
      process.stdout.write(`변이 검출 ${test.name}: 금지 효과 확인·지연 제약 통과\n`);
    } else {
      if (!result.error) throw new FollowupFailure({ stage, probe: test.name, reason: "allowed", expectedCode: test.code });
      if (result.error.code !== test.code) throw new FollowupFailure({ stage, probe: test.name, reason: "unexpected_sqlstate", expectedCode: test.code, actualCode: result.error.code });
      if (test.guard) guard(result.error, test.code, test.guard, "");
      if (test.constraint) assert.equal((result.error as pg.DatabaseError).constraint, test.constraint);
      if (test.name.startsWith("UNREGISTER")) assert.match(result.error.message, /permission denied for function so_unregister_local_identity_database/);
      await db.query("ROLLBACK TO SAVEPOINT behavior");
      await owner(db);
      const after = await state(db);
      assert.equal(after.sessions, before.sessions); assert.equal(after.proofs, before.proofs);
      assert.equal(after.users, before.users);
      assert.deepEqual(after.gate, before.gate);
      process.stdout.write(`통과 ${test.name}: ${test.code}/${test.guard ?? test.constraint ?? "함수 실행 권한"}·거부 효과 0\n`);
    }
  } catch (error) {
    if (error instanceof FollowupFailure) throw error;
    throw new FollowupFailure({ stage, probe: test.name, reason: "unexpected_failure", actualCode: (error as pg.DatabaseError).code });
  } finally { await db.query("ROLLBACK"); }
  assert.deepEqual(await state(db), before, `${test.name}: 함수 OID/ACL·제약·트리거·행 복원 실패`);
}
async function check(db: pg.Client, f: Fixture, test: Probe, mutations: boolean) {
  await trial(db, f, test, false);
  if (mutations) { await trial(db, f, test, true); await trial(db, f, test, false); }
}
async function fixture(db: pg.Client): Promise<Fixture> {
  await db.query("BEGIN");
  const p = await activate(db, "T277-58");
  await db.query("SELECT so_register_local_identity_database(current_database()::name)");
  const who = await localUser(db, p), signup = await localLogin(db, who, p, "signup");
  const result = await submit(db, signup, p); assert(result.result); who.seller = signup.seller;
  const session = await localLogin(db, who, p, "owner"); await flush(db);
  const proof = (await db.query("SELECT local_identity_verification_id id FROM seller_sessions WHERE id=$1", [session.session])).rows[0].id as string;
  await db.query("COMMIT");
  return { who, p, session: session.session, proof, receipt: result.receipt, owner: result.result };
}
async function rowCount(db: pg.Client, sql: string, parameters: string[], expected: number) {
  assert.equal((await db.query(sql, parameters)).rows[0].n, expected);
}

export async function layered(mutations = false) {
  const e = await environment("localfollowup");
  try {
    await e.migrate(); const db = await e.client(); const f = await fixture(db);
    const publicOnly = await e.client("sellerorder_auth");
    f.publicLogin = (await publicOnly.query("SELECT session_user login")).rows[0].login as string;
    await withCiMutation(db, "layered", async () => {
    const target = id(); assert.notEqual(target, f.session);
    const cases: Probe[] = [
      { name: "LOCAL-XID", code: "23514", guard: "so_local_identity_session_guard",
        isolate: async db => {
          // 기존 proof를 새 결과 ID로 가리키게 하고 중복 source UNIQUE만 격리한다.
          // proof ID/옛 XID는 그대로이며 기존 세션의 PK와 충돌하지 않는다.
          await drop("seller_sessions", "seller_sessions_local_identity_verification_id_key")(db);
          await disable("local_identity_verifications", "local_identity_verification")(db);
          await db.query("UPDATE local_identity_verifications SET result_session_id=$1 WHERE id=$2", [target, f.proof]);
          assert.equal((await db.query("SELECT transaction_id<>pg_current_xact_id() old FROM local_identity_verifications WHERE id=$1", [f.proof])).rows[0].old, true);
        },
        mutate: db => rewrite(db, "so_local_identity_session_guard()", "v.transaction_id IS DISTINCT FROM pg_current_xact_id()", "false"),
        run: db => sessionFrom(db, f.who, f.p, "owner", f.proof, target),
        effect: async db => { await rowCount(db, "SELECT count(*)::int n FROM seller_sessions WHERE id=$1 AND local_identity_verification_id=$2", [target, f.proof], 1); },
      },
      { name: "RESULT-SESSION-UNIQUE", code: "23505", constraint: "local_identity_verifications_result_session_id_key",
        isolate: disable("local_identity_verifications", "local_identity_result"),
        mutate: drop("local_identity_verifications", "local_identity_verifications_result_session_id_key"),
        run: db => verification(db, f.who, f.session),
        effect: db => rowCount(db, "SELECT count(*)::int n FROM local_identity_verifications WHERE result_session_id=$1", [f.session], 2),
      },
      { name: "LOCAL-PROOF-UNIQUE", code: "23505", constraint: "seller_sessions_local_identity_verification_id_key",
        isolate: disable("seller_sessions", "local_identity_session"),
        mutate: drop("seller_sessions", "seller_sessions_local_identity_verification_id_key"),
        run: db => sessionFrom(db, f.who, f.p, "owner", f.proof, target),
        effect: db => rowCount(db, "SELECT count(*)::int n FROM seller_sessions WHERE local_identity_verification_id=$1", [f.proof], 2),
      },
      { name: "RESULT-GUARD", code: "23514", guard: "so_local_identity_result_guard",
        mutate: disable("local_identity_verifications", "local_identity_result"),
        run: db => verification(db, f.who, f.owner),
        effect: db => rowCount(db, "SELECT count(*)::int n FROM local_identity_verifications v JOIN seller_sessions s ON s.id=v.result_session_id WHERE s.id=$1 AND s.local_identity_verification_id IS DISTINCT FROM v.id", [f.owner], 1),
      },
      { name: "SOURCE-XOR", code: "23514", constraint: "session_issuance_source_xor",
        isolate: drop("seller_sessions", "seller_sessions_signup_receipt_id_key"),
        mutate: drop("seller_sessions", "session_issuance_source_xor"),
        run: async db => {
          const v = await verification(db, f.who);
          await db.query(`INSERT INTO seller_sessions(id,user_id,seller_id,session_kind,token_hash,csrf_secret_hash,issued_at,expires_at,local_identity_verification_id,signup_receipt_id)
            SELECT result_session_id,user_id,$1,'owner',$2,$3,verified_at,verified_at+interval '1 hour',id,$4 FROM local_identity_verifications WHERE id=$5`, [f.who.seller, id(), id(), f.receipt, v.proof]);
        },
        effect: db => rowCount(db, "SELECT count(*)::int n FROM seller_sessions WHERE local_identity_verification_id IS NOT NULL AND signup_receipt_id=$1", [f.receipt], 1),
      },
    ];
    for (const test of cases) await check(db, f, test, mutations);
    for (const grantee of ["sellerorder_auth", "PUBLIC"]) {
      const test: Probe = { name: `UNREGISTER-GRANT-${grantee}`, code: "42501", role: grantee === "PUBLIC" ? "none" : "sellerorder_auth",
        mutate: db => db.query(`GRANT EXECUTE ON FUNCTION so_unregister_local_identity_database(name) TO ${grantee}`),
        run: db => db.query("SELECT so_unregister_local_identity_database(current_database()::name)"),
        effect: db => rowCount(db, "SELECT count(*)::int n FROM auth_local_test_gate", [], 0) };
      await check(db, f, test, mutations);
    }
    // 실제 제한 LOGIN은 NOINHERIT·비superuser·비owner다. RESET ROLE은 PUBLIC만 시험한다.
    for (const role of ["sellerorder_auth", "sellerorder_app", "sellerorder_cleanup", "sellerorder_connector", "sellerorder_delivery"] as const) {
      const limited = await e.client(role);
      await limited.query("BEGIN");
      await limited.query(`SET LOCAL ROLE ${role}`);
      const escalation = await outcome(limited.query("SET LOCAL ROLE sellerorder_owner"));
      assert.equal(escalation.error?.code, "42501"); await limited.query("ROLLBACK");
      for (const active of [role, "none"]) {
        const before = await state(db);
        await limited.query("BEGIN");
        try {
          if (active !== "none") await limited.query(`SET LOCAL ROLE ${active}`);
          await negative(limited, `UNREGISTER-${role}-${active}`, "42501", async () => {
            try { await limited.query("SELECT so_unregister_local_identity_database(current_database()::name)"); }
            catch (error) { assert.match((error as Error).message, /permission denied for function so_unregister_local_identity_database/); throw error; }
          });
        } finally { await limited.query("ROLLBACK"); }
        assert.deepEqual(await state(db), before);
      }
    }
    });
  } finally { await e.close(); }
}

export async function copiedGate(method: "template" | "restore", mutations = false) {
  const e = await environment(`localoid${method}`);
  const work = await mkdtemp(join(tmpdir(), "sellerorder-t27758-dump-"));
  try {
    await e.migrate();
    const source = new pg.Client({ connectionString: e.target.toString() }); await source.connect();
    let f: Fixture;
    try { f = await fixture(source); } finally { await source.end(); }
    const name = e.target.pathname.slice(1), archived = `${name}_source`;
    const socket = e.target.searchParams.get("host")!;
    const archive = join(work, "synthetic.dump");
    if (method === "restore") await promisify(execFile)("pg_dump", ["--host", socket, "--dbname", name, "--format=custom", "--file", archive]);
    await e.control.query(`ALTER DATABASE ${name} RENAME TO ${archived}`);
    await e.control.query(`CREATE DATABASE ${name} OWNER sellerorder_owner${method === "template" ? ` TEMPLATE ${archived}` : ""}`);
    if (method === "restore") await promisify(execFile)("pg_restore", ["--host", socket, "--dbname", name, "--exit-on-error", archive]);
    const db = await e.client();
    await withCiMutation(db, "copied", async () => {
    const identity = (await db.query("SELECT current_database() name,g.database_name registered_name,g.database_oid registered_oid,d.oid actual_oid FROM auth_local_test_gate g JOIN pg_database d ON d.datname=current_database()" )).rows[0];
    assert.equal(identity.name, identity.registered_name); assert.notEqual(identity.actual_oid, identity.registered_oid);
    process.stdout.write(`실제 ${method}: 같은 DB 이름·복사된 gate·다른 OID 확인\n`);
    const pending = { user: id(), connection: id(), seller: null };
    const cases: Probe[] = [
      { name: `OID-REGISTER-${method}`, code: "42501", guard: "so_register_local_identity_database", role: "sellerorder_owner",
        mutate: db => rewrite(db, "so_register_local_identity_database(name)", " AND database_oid=db_oid", ""),
        run: db => db.query("SELECT so_register_local_identity_database(current_database()::name)"),
        effect: async db => { const row = (await db.query("SELECT database_oid FROM auth_local_test_gate")).rows[0]; assert.equal(row.database_oid, identity.registered_oid); },
      },
      { name: `OID-LOCK-${method}`, code: "42501", guard: "so_lock_local_identity_gate",
        mutate: db => rewrite(db, "so_lock_local_identity_gate()", "g.database_oid IS DISTINCT FROM (SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database())", "false"),
        run: async db => { await context(db, pending, f.p); await db.query("INSERT INTO users(id,auth_subject,display_name) VALUES($1::uuid,'local-test:auth-1:'||($1::uuid)::text,'OID 차단')", [pending.user]); },
        effect: db => rowCount(db, "SELECT count(*)::int n FROM users WHERE id=$1", [pending.user], 1),
      },
    ];
    for (const test of cases) await check(db, f, test, mutations);
    });
  } finally { await e.close(); await rm(work, { recursive: true }); }
}
export async function followups(mutations = false) {
  await layered(mutations);
  await copiedGate("template", mutations); await copiedGate("restore", mutations);
  process.stdout.write(`T277-58 후속 1~5 정상 행동${mutations ? "·변이 11/11 검출·정상 복원 재시험" : ""} 완료\n`);
}
