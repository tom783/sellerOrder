import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { Kysely, PostgresDialect } from "kysely";
import type { Database } from "@sellerorder/db";
import { tokenHash } from "../src/auth.ts";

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
    const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
    const setup = new pg.Client({ connectionString: databaseUrl }); await setup.connect();
    async function owner(label: string) {
      const userId = randomUUID(), sellerId = randomUUID(), connectionId = randomUUID(), oidcId = randomUUID();
      const token = `${userId}.${randomBytes(32).toString("base64url")}`;
      const csrf = randomBytes(32).toString("base64url");
      await setup.query("BEGIN");
      await setup.query("INSERT INTO users(id,auth_subject,display_name) VALUES($1,$2,$2)", [userId, label]);
      for (const [index, kind] of ["terms", "privacy_processing"].entries()) {
        await setup.query("INSERT INTO user_consent_events(user_id,sequence,consent_kind,policy_version,action,occurred_at) VALUES($1,$2,$3,'시험-r7','agree',clock_timestamp())", [userId, index + 1, kind]);
      }
      await setup.query("INSERT INTO kakao_connections(id,user_id,provider_app_ref,generation,state,linked_at) VALUES($1,$2,'격리시험',1,'linked',clock_timestamp())", [connectionId, userId]);
      await setup.query("UPDATE users SET current_kakao_connection_id=$1,signup_completed_at=clock_timestamp() WHERE id=$2", [connectionId, userId]);
      await setup.query("INSERT INTO sellers(id,owner_user_id,name,registered_at) VALUES($1,$2,$3,clock_timestamp())", [sellerId, userId, label]);
      await setup.query("INSERT INTO oidc_login_transactions(id,provider_app_ref,state_hash,nonce_hash,login_cookie_hash,issued_at,expires_at,state) VALUES($1,'격리시험',$2,$2,$2,clock_timestamp(),clock_timestamp()+interval '1 hour','pending')", [oidcId, randomUUID()]);
      const sessionId = randomUUID();
      await setup.query("INSERT INTO seller_sessions(id,user_id,seller_id,session_kind,token_hash,csrf_secret_hash,issued_at,expires_at,login_transaction_id) VALUES($1,$2,$3,'owner',$4,$5,clock_timestamp(),clock_timestamp()+interval '1 hour',$6)", [sessionId, userId, sellerId, tokenHash(token), tokenHash(csrf), oidcId]);
      const sourceId = randomUUID(), channelId = randomUUID();
      await setup.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'toss','합성 경로')", [sourceId, sellerId]);
      await setup.query("INSERT INTO channel_connections(id,seller_id,sales_source_id,provider,external_account_id,credential_generation,state) VALUES($1,$2,$3,'toss',$4,1,'미연결')", [channelId, sellerId, sourceId, randomUUID()]);
      await setup.query("COMMIT");
      return { userId, sellerId, token, csrf, sessionId, channelId };
    }
    return { db, pool, setup, owner, appUrl: appUrl.toString(), login, async close() {
      await db.destroy(); await setup.end();
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await admin.query(`DROP ROLE ${login}`); await admin.end();
    } };
  } catch (error) {
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await admin.query(`DROP ROLE IF EXISTS ${login}`); await admin.end(); throw error;
  }
}
