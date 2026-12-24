import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { Kysely, PostgresDialect } from "kysely";
import type { Database } from "@sellerorder/db";
import { tokenHash } from "../src/auth.ts";

function trackPoolConnections(pool: pg.Pool) {
  const pending = new Set<Promise<void>>();
  pool.on("connect", client => {
    const ended = new Promise<void>(resolve => client.once("end", resolve));
    pending.add(ended);
    void ended.then(() => pending.delete(ended));
  });
  return async () => { await Promise.all(pending); };
}

async function waitForDatabaseConnections(admin: pg.Client, name: string) {
  // Other test-owned pools can already have resolved end() while their sockets
  // are closing. Observe PostgreSQL, not pool membership, before forced DROP.
  const deadline = Date.now() + 5_000;
  for (;;) {
    const result = await admin.query<{ count: number }>("SELECT count(*)::int count FROM pg_stat_activity WHERE datname=$1", [name]);
    if (result.rows[0]!.count === 0) return;
    const remaining = deadline - Date.now();
    assert(remaining > 0, `격리 DB 연결 ${result.rows[0]!.count}개가 종료되지 않았습니다: ${name}`);
    await delay(Math.min(20, remaining));
    assert(Date.now() < deadline, `격리 DB 연결 ${result.rows[0]!.count}개가 종료되지 않았습니다: ${name}`);
  }
}

async function withAdminClose(admin: pg.Client, action: () => Promise<void>) {
  let failed = false, primary: unknown, endFailed = false, endError: unknown;
  try {
    await action();
  } catch (error) {
    failed = true;
    primary = error;
  } finally {
    try { await admin.end(); }
    catch (error) { endFailed = true; endError = error; }
  }
  if (failed && endFailed) throw new AggregateError([primary, endError], "정리와 관리 연결 종료가 모두 실패했습니다.", { cause: primary });
  if (failed) throw primary;
  if (endFailed) throw endError;
}

/** This module is test-only and is absent from the server's exports and runtime entry points. */
export async function fixture() {
  const source = process.env.DATABASE_URL;
  assert(source, "격리 DATABASE_URL이 필요합니다.");
  const parsed = new URL(source);
  assert.match(parsed.pathname, /^\/sellerorder_(ci|verify[a-z_]*)$/);
  assert(["127.0.0.1", "localhost"].includes(parsed.hostname) || parsed.searchParams.get("host")?.startsWith("/tmp/"), "격리 로컬 주소만 허용합니다.");
  const suffix = randomBytes(10).toString("hex").replace(/[0-9]/g, digit => String.fromCharCode(97 + Number(digit)));
  const name = `sellerorder_verify_fone_${suffix}`;
  const login = `fone_${suffix}`;
  const admin = new pg.Client({ connectionString: source });
  await admin.connect();
  assert.match((await admin.query("SHOW server_version")).rows[0].server_version, /^17\./);
  await admin.query(`CREATE DATABASE ${name}`);
  const target = new URL(source); target.pathname = `/${name}`;
  const databaseUrl = target.toString();
  const env = { ...process.env, DATABASE_URL: databaseUrl, DB_VERIFY_ISOLATED: "1" };
  try {
    execFileSync(process.execPath, [fileURLToPath(new URL("../../db/scripts/prepare-isolated.ts", import.meta.url))], { env });
    execFileSync(fileURLToPath(new URL("../../db/node_modules/.bin/dbmate", import.meta.url)), ["--migrations-dir", fileURLToPath(new URL("../../db/migrations", import.meta.url)), "--no-dump-schema", "--migration-lock", "migrate", "--strict"], { env });
    const password = randomBytes(32).toString("hex");
    const statement = (await admin.query("SELECT format('CREATE ROLE %I LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS PASSWORD %L', $1::text, $2::text) statement", [login, password])).rows[0].statement;
    await admin.query(statement);
    await admin.query(`GRANT sellerorder_app, sellerorder_auth TO ${login}`);
    await admin.query(`GRANT CONNECT ON DATABASE ${name} TO ${login}`);
    const appUrl = new URL(databaseUrl);
    // WHATWG URLs with an empty host cannot carry userinfo (Unix socket DSNs).
    appUrl.searchParams.set("user", login); appUrl.searchParams.set("password", password);
    const pool = new pg.Pool({ connectionString: appUrl.toString(), max: 3 });
    // Match the production pool: transaction_timeout can terminate a checked-out
    // client and emit an asynchronous error after its query has rejected.
    pool.on("connect", client => client.on("error", () => {}));
    pool.on("error", () => {});
    const waitForPoolConnections = trackPoolConnections(pool);
    const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
    async function closePool() {
      await db.destroy();
      // Kysely does not destroy an uninitialized driver, but callers can use pool directly.
      if (!pool.ending) await pool.end();
      await waitForPoolConnections();
    }
    const setup = new pg.Client({ connectionString: databaseUrl }); await setup.connect();
    const policyVersion = "시험-r7", deploymentRevision = "BE-G11-합성-r7";
    // Synthetic metadata/digests only; no deployed policy body or operational manifest.
    const policyDigests = ["terms", "privacy_processing", "feature_news"].map(kind => tokenHash(`${deploymentRevision}:${kind}:${policyVersion}`));
    const manifestDigest = tokenHash(JSON.stringify({ deploymentRevision, policyVersion, policyDigests }));
    try {
      await setup.query("BEGIN");
      await setup.query("SET LOCAL ROLE sellerorder_owner");
      await setup.query("SELECT so_activate_consent_snapshot($1,$2,$3,$3,$3,$4,$5,$6)", [deploymentRevision, manifestDigest, policyVersion, ...policyDigests]);
      await setup.query("COMMIT");
    } catch (error) {
      // Close clients before the outer forced drop without replacing the activation error.
      const results = await Promise.allSettled([setup.end(), closePool()]);
      const failures = results.filter(result => result.status === "rejected").map(result => result.reason);
      if (failures.length) throw new AggregateError([error, ...failures], "fixture 생성과 연결 정리가 실패했습니다.", { cause: error });
      throw error;
    }
    async function owner(label: string) {
      const userId = randomUUID(), sellerId = randomUUID(), connectionId = randomUUID(), oidcId = randomUUID();
      const token = `${userId}.${randomBytes(32).toString("base64url")}`;
      const csrf = randomBytes(32).toString("base64url");
      await setup.query("BEGIN");
      try {
        await setup.query("SET LOCAL ROLE sellerorder_owner");
        await setup.query("SELECT set_config('app.user_id',$1,true),set_config('app.seller_id',$2,true),set_config('app.consent_manifest_digest',$3,true)", [userId, sellerId, manifestDigest]);
        // Synthetic existing signup facts; the new session below uses the guarded auth flow.
        await setup.query("INSERT INTO users(id,auth_subject,display_name) VALUES($1,$2,$2)", [userId, label]);
        for (const [index, kind] of ["terms", "privacy_processing"].entries()) {
          await setup.query("INSERT INTO user_consent_events(user_id,sequence,consent_kind,policy_version,action,occurred_at) VALUES($1,$2,$3,$4,'agree',clock_timestamp())", [userId, index + 1, kind, policyVersion]);
        }
        await setup.query("INSERT INTO kakao_connections(id,user_id,provider_app_ref,generation,state,linked_at) VALUES($1,$2,'격리시험',1,'linked',clock_timestamp())", [connectionId, userId]);
        await setup.query("UPDATE users SET current_kakao_connection_id=$1,signup_completed_at=clock_timestamp() WHERE id=$2", [connectionId, userId]);
        await setup.query("INSERT INTO sellers(id,owner_user_id,name,registered_at) VALUES($1,$2,$3,clock_timestamp())", [sellerId, userId, label]);
        const sourceId = randomUUID(), channelId = randomUUID();
        await setup.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'toss','합성 경로')", [sourceId, sellerId]);
        await setup.query("INSERT INTO channel_connections(id,seller_id,sales_source_id,provider,external_account_id,credential_generation,state) VALUES($1,$2,$3,'toss',$4,1,'미연결')", [channelId, sellerId, sourceId, randomUUID()]);
        await setup.query("SET LOCAL ROLE sellerorder_auth");
        const stateHash = tokenHash(randomUUID()), cookieHash = tokenHash(randomUUID());
        await setup.query("SELECT set_config('app.oidc_state_hash',$1,true),set_config('app.oidc_cookie_hash',$2,true)", [stateHash, cookieHash]);
        // Use the database clock without a host-clock skew or microsecond round trip.
        const issuedAt = (await setup.query<{ now: string }>("SELECT clock_timestamp()::text now")).rows[0]!.now;
        await setup.query("INSERT INTO oidc_login_transactions(id,provider_app_ref,state_hash,nonce_hash,login_cookie_hash,issued_at,expires_at,state) VALUES($1,'격리시험',$2,$3,$4,$5::timestamptz,$5::timestamptz+interval '10 minutes','pending')", [oidcId, stateHash, tokenHash(randomUUID()), cookieHash, issuedAt]);
        const consumed = await setup.query("UPDATE oidc_login_transactions SET state='exchanging',consumed_at=clock_timestamp(),verified_user_id=$1 WHERE id=$2 AND state='pending' AND consumed_at IS NULL AND expires_at>clock_timestamp()", [userId, oidcId]);
        assert.equal(consumed.rowCount, 1, "OIDC 거래는 만료 전에 한 번 소비해야 합니다.");
        const sessionId = randomUUID();
        await setup.query("INSERT INTO seller_sessions(id,user_id,seller_id,session_kind,token_hash,csrf_secret_hash,issued_at,expires_at,login_transaction_id) VALUES($1,$2,$3,'owner',$4,$5,$7::timestamptz,$7::timestamptz+interval '1 hour',$6)", [sessionId, userId, sellerId, tokenHash(token), tokenHash(csrf), oidcId, issuedAt]);
        const completed = await setup.query("UPDATE oidc_login_transactions SET state='completed',result_session_id=$1 WHERE id=$2 AND state='exchanging' AND verified_user_id=$3", [sessionId, oidcId, userId]);
        assert.equal(completed.rowCount, 1, "OIDC 결과는 같은 사용자 세션으로 완결해야 합니다.");
        await setup.query("COMMIT");
        return { userId, sellerId, token, csrf, sessionId, channelId, connectionId };
      } catch (error) {
        await setup.query("ROLLBACK");
        throw error;
      }
    }
    return { db, pool, setup, owner, manifestDigest, policyVersion, adminUrl: databaseUrl, appUrl: appUrl.toString(), login, async close() {
      await withAdminClose(admin, async () => {
        await setup.end(); await closePool();
        await waitForDatabaseConnections(admin, name);
        await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
        await admin.query(`DROP ROLE ${login}`);
      });
    } };
  } catch (error) {
    let cleanupFailed = false, cleanupError: unknown;
    try {
      await withAdminClose(admin, async () => {
        await waitForDatabaseConnections(admin, name);
        await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
        await admin.query(`DROP ROLE IF EXISTS ${login}`);
      });
    } catch (failure) { cleanupFailed = true; cleanupError = failure; }
    if (cleanupFailed) throw new AggregateError([error, cleanupError], "fixture 생성과 정리가 실패했습니다.", { cause: error });
    throw error;
  }
}
