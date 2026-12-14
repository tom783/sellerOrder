import assert from "node:assert/strict";
import { activate, closeAccount, context, flush, id, insert, login, subject } from "./g11-fixture.ts";
import { environment, guard, outcome } from "./g11-test-env.ts";
import { assertIsolatedVerificationDb } from "./isolated-verification.ts";

const e = await environment("authfollowup");
try {
  await e.migrate(); const db = await e.client(), auth = await e.client("sellerorder_auth");
  await db.query("BEGIN"); const p = await activate(db, "PR37-후속-합성"), a = await subject(db, p), b = await subject(db, p), gen = await subject(db, p, false, 2);
  const closing = await subject(db, p), session = await login(db, closing, p, "owner"); await flush(db);
  const closure = await closeAccount(db, session);
  for (const [sequence, stage] of [[0, "provider"], [1, "ledger"]] as const) {
    const attempt = (await db.query("SELECT so_claim_closure_attempt($1,1,$2,$3) id", [closure, sequence, stage])).rows[0].id;
    assert(attempt); assert.equal((await db.query("SELECT so_finish_closure_attempt($1,1,$2,'succeeded',NULL,'합성 원장','합성판',NULL) ok", [attempt, sequence + 1])).rows[0].ok, true);
  }
  assert.equal((await db.query("SELECT so_complete_account_closure($1,2) ok", [closure])).rows[0].ok, true);
  await flush(db); await db.query("COMMIT");
  const originalFacts = (await db.query("SELECT to_jsonb(u) u,to_jsonb(c) c FROM users u JOIN account_closure_requests c ON c.id=u.first_effective_closure_request_id WHERE u.id=$1", [closing.user])).rows;
  const inboxFields = (user: string, connection: string, generation: number) => ({ user_id: user, provider_app_ref: "G11-합성", observed_connection_id: connection, observed_generation: generation, referrer_type: "UNLINK_FROM_APPS", first_received_at: new Date(), last_received_at: new Date() });
  const cases = [
    { label: "G11-INBOX-GENERATION-CAS", fn: "so_auth_inbox_guard", code: "23514", message: "같은 user/연결/generation 검증 근거 필요", async run() {
      await db.query("BEGIN"); await context(db, gen, p, "sellerorder_owner");
      // Only the BEFORE guard is observed. The deliberately inconsistent deferred FK is never flushed or committed.
      const inbox = await insert(db, "kakao_unlink_inbox", inboxFields(gen.user, gen.connection, 1));
      const r = await outcome(db.query("UPDATE kakao_unlink_inbox SET assignment_state='assigned',assigned_connection_id=$1,closure_request_id=$2,association_evidence_ref='합성',verification_revision='synthetic_fixture_v1',verified_at=clock_timestamp() WHERE id=$3", [gen.connection, id(), inbox]));
      await db.query("ROLLBACK"); return r;
    } },
    { label: "G11-LOCK-OTHER-USER", fn: "so_auth_lock_user", code: "42501", message: "다른 user 문맥", async run() {
      await auth.query("BEGIN"); await context(auth, a, p);
      const r = await outcome(insert(auth, "kakao_unlink_inbox", inboxFields(b.user, b.connection, 1))); await auth.query("ROLLBACK"); return r;
    } },
    ...["first_effective_closure_request_id", "current_kakao_connection_id"].map(column => ({ label: `G11-CLOSURE-USER-IMMUTABLE/${column}`, fn: "so_auth_user_snapshot", code: "23514", message: "첫 종료 효력 변경 금지", async run() {
      assert(["first_effective_closure_request_id", "current_kakao_connection_id"].includes(column));
      await db.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
      const r = await outcome(db.query(`UPDATE users SET ${column}=NULL WHERE id=$1`, [closing.user])); await db.query("ROLLBACK"); return r;
    } })),
  ];
  async function check(index: number) {
    const c = cases[index]!, r = await c.run(); assert(r.error, `${c.label}: 지정 guard 미검출`);
    try { guard(r.error, c.code, c.fn, c.message); }
    catch (error) { throw new assert.AssertionError({ message: `${c.label}: 지정 guard 미검출 (${(error as Error).message})` }); }
    process.stdout.write(`통과 ${c.label}: ${c.code}/${c.fn}\n`);
  }
  for (let i = 0; i < cases.length; i++) await check(i);
  // A valid generation has an independent committed control, including deferred closure/inbox atomicity.
  await db.query("BEGIN"); await context(db, gen, p, "sellerorder_owner");
  const inbox = await insert(db, "kakao_unlink_inbox", inboxFields(gen.user, gen.connection, 2));
  const request = await insert(db, "account_closure_requests", { user_id: gen.user, kakao_connection_id: gen.connection, connection_generation: 2, source: "webhook", state: "accepted", device_revoke_state: "not_required", provider_unlink_state: "pending", ledger_apply_state: "pending", requested_at: new Date() });
  await db.query("UPDATE kakao_unlink_inbox SET assignment_state='assigned',assigned_connection_id=$1,closure_request_id=$2,association_evidence_ref='합성',verification_revision='synthetic_fixture_v1',verified_at=clock_timestamp() WHERE id=$3", [gen.connection, request, inbox]);
  await flush(db); await db.query("COMMIT");
  await auth.query("BEGIN"); await context(auth, a, p); await insert(auth, "kakao_unlink_inbox", inboxFields(a.user, a.connection, 1)); await flush(auth); await auth.query("COMMIT");
  process.stdout.write("통과 PR37 대조군: 일치 generation 배정 및 같은 user 실제 auth INSERT 정상 commit\n");
  const originals = new Map<string, { definition: string; metadata: unknown }>();
  for (const name of new Set(cases.map(c => c.fn))) {
    const row = (await db.query("SELECT pg_get_functiondef(oid) definition,to_jsonb(p)-'prosrc' metadata FROM pg_proc p WHERE oid=($1||'()')::regprocedure", [name === "so_auth_lock_user" ? "so_auth_inbox_guard" : name])).rows[0];
    // lock_user has an argument, unlike trigger functions.
    const real = name === "so_auth_lock_user" ? (await db.query("SELECT pg_get_functiondef(oid) definition,to_jsonb(p)-'prosrc' metadata FROM pg_proc p WHERE oid='so_auth_lock_user(uuid)'::regprocedure")).rows[0] : row;
    originals.set(name, real);
  }
  const changes = [
    [0, "so_auth_inbox_guard", "OR NEW.observed_generation IS DISTINCT FROM c.generation ", ""],
    [1, "so_auth_lock_user", "IF current_setting('role') IN ('sellerorder_auth','sellerorder_app') AND p_user IS DISTINCT FROM so_user_id() THEN", "IF false THEN"],
    [2, "so_auth_user_snapshot", "NEW.first_effective_closure_request_id,NEW.current_kakao_connection_id,NEW.withdrawn_at,NEW.disabled_at", "OLD.first_effective_closure_request_id,NEW.current_kakao_connection_id,NEW.withdrawn_at,NEW.disabled_at"],
    [3, "so_auth_user_snapshot", "NEW.first_effective_closure_request_id,NEW.current_kakao_connection_id,NEW.withdrawn_at,NEW.disabled_at", "NEW.first_effective_closure_request_id,OLD.current_kakao_connection_id,NEW.withdrawn_at,NEW.disabled_at"],
  ] as const;
  for (const [index, name, search, replace] of changes) {
    await assertIsolatedVerificationDb(db, e.target.toString(), process.env.DB_VERIFY_ISOLATED);
    const original = originals.get(name)!; const mutated = original.definition.replace(search, replace); assert.notEqual(mutated, original.definition);
    try {
      await db.query("SET ROLE sellerorder_owner"); await db.query(mutated); await db.query("RESET ROLE");
      await assert.rejects(() => check(index), error => error instanceof assert.AssertionError && error.message.includes(`${cases[index]!.label}: 지정 guard 미검출`));
      process.stdout.write(`통과 PR37 표적 변이 검출: ${cases[index]!.label}\n`);
    } finally { await db.query("ROLLBACK; SET ROLE sellerorder_owner"); await db.query(original.definition); await db.query("RESET ROLE"); }
  }
  for (const [name, original] of originals) {
    const signature = name === "so_auth_lock_user" ? `${name}(uuid)` : `${name}()`;
    assert.deepEqual((await db.query("SELECT pg_get_functiondef(oid) definition,to_jsonb(p)-'prosrc' metadata FROM pg_proc p WHERE oid=$1::regprocedure", [signature])).rows[0], original);
  }
  assert.deepEqual((await db.query("SELECT to_jsonb(u) u,to_jsonb(c) c FROM users u JOIN account_closure_requests c ON c.id=u.first_effective_closure_request_id WHERE u.id=$1", [closing.user])).rows, originalFacts);
  process.stdout.write("통과 PR37 세 명명 범주·네 독립 표적 변이, 함수/OID/ACL/search_path·첫 종료 참조/연결/T/due 원상 보존\n");
} finally { await e.close(); }
