import assert from "node:assert/strict";
import type pg from "pg";
import { context, flush, id, insert, type Context, type Policy, type Subject } from "./g11-fixture.ts";
import { guard, outcome } from "./g11-test-env.ts";

export const provider = "local-test:auth-1";
export const localSubject = (user: string) => `${provider}:${user}`;
export async function negative(db: pg.Client, label: string, code: string, run: () => Promise<unknown>, name?: string, constraint?: string) {
  await db.query("SAVEPOINT local_negative");
  const result = await outcome((async () => { await run(); await flush(db); })());
  await db.query("ROLLBACK TO SAVEPOINT local_negative");
  assert(result.error, `${label}: 거부되지 않음`);
  if (name) guard(result.error, code, name, "");
  else assert.equal(result.error.code, code, result.error.message);
  if (constraint) assert.equal((result.error as pg.DatabaseError).constraint, constraint);
  process.stdout.write(`통과 ${label}: ${code}/${name ?? constraint ?? "권한·제약"}\n`);
}
export async function localUser(db: pg.Client, p: Policy): Promise<Subject> {
  const who = { user: id(), seller: null, connection: id() };
  await context(db, who, p);
  await insert(db, "users", { id: who.user, auth_subject: localSubject(who.user), display_name: "시험용 신원 검증" });
  await insert(db, "kakao_connections", { id: who.connection, user_id: who.user, provider_app_ref: provider, generation: 1, state: "linked", linked_at: new Date() });
  await db.query("UPDATE users SET current_kakao_connection_id=$1 WHERE id=$2", [who.connection, who.user]);
  return who;
}
export async function verification(db: pg.Client, who: Subject, target: string = id()) {
  const proof = await insert(db, "local_identity_verifications", { user_id: who.user, provider_app_ref: provider, auth_subject: localSubject(who.user), connection_id: who.connection, connection_generation: "1", result_session_id: target });
  return { proof, target };
}
export async function sessionFrom(db: pg.Client, who: Subject, p: Policy, kind: Context["kind"], proof: string, target: string, ttl = kind === "owner" ? "12 hours" : "15 minutes") {
  await context(db, who, p);
  await db.query(`INSERT INTO seller_sessions(id,user_id,seller_id,session_kind,token_hash,csrf_secret_hash,issued_at,expires_at,local_identity_verification_id)
    SELECT $1,$2,$3,$4,$5,$6,verified_at,verified_at+$7::interval,id FROM local_identity_verifications WHERE user_id=$2 AND id=$8`,
  [target, who.user, kind === "signup" ? null : who.seller, kind, id(), id(), ttl, proof]);
  return { ...who, session: target, kind, policy: p };
}
export async function localLogin(db: pg.Client, who: Subject, p: Policy, kind: Context["kind"], ttl?: string) {
  await context(db, who, p);
  const { proof, target } = await verification(db, who);
  return sessionFrom(db, who, p, kind, proof, target, ttl);
}
