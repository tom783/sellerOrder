import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";

// 사전 준비를 마친 빈 격리 DB에만 실행한다. 공유/운영 DB의 실행 도구가 아니다.
const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1", "격리 DB URL/명시가 필요합니다.");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/);
assert(parsed.searchParams.get("host")?.startsWith("/tmp/"), "/tmp Unix socket만 허용합니다.");
const env = { ...process.env, DATABASE_URL: url };
const client = new pg.Client({ connectionString: url });
const execute = promisify(execFile);
const base = ["--migrations-dir", "./migrations", "--no-dump-schema", "--migration-lock"];
async function run(command: string, args: string[]) {
  const result = await execute(command, args, { env, maxBuffer: 4 * 1024 * 1024 });
  process.stdout.write(result.stdout);
  return result;
}
async function blocked(label: string, command: string, args: string[], expected: string) {
  try { await execute(command, args, { env, maxBuffer: 4 * 1024 * 1024 }); }
  catch (error) {
    const failed = error as Error & { stdout?: string; stderr?: string; code?: number };
    assert.notEqual(failed.code, 0);
    assert((failed.stdout + "\n" + failed.stderr).includes(expected), failed.message);
    process.stdout.write(`차단 확인: ${label}\n`);
    return;
  }
  throw new Error(`차단되지 않음: ${label}`);
}
async function tableCount() { return Number((await client.query("SELECT count(*) n FROM pg_tables WHERE schemaname='public' AND tablename<>'schema_migrations'")).rows[0].n); }
try {
  await client.connect();
  const settings = (await client.query("SELECT current_database() name,current_setting('server_version') version,current_setting('listen_addresses') listener")).rows[0];
  assert.match(settings.version, /^17\./);
  assert.equal(settings.listener, "");
  assert.equal(await tableCount(), 0, "빈 DB만 허용합니다.");
  process.stdout.write(`M05 대상 ${settings.name}, PostgreSQL ${settings.version}, TCP 수신 없음\n`);
  await run("dbmate", [...base, "migrate", "--strict"]);
  assert.equal(await tableCount(), 76);
  assert.equal(Number((await client.query("SELECT count(*) n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname<>'schema_migrations' AND c.relrowsecurity AND c.relforcerowsecurity")).rows[0].n), 76);
  await run("dbmate", ["--migrations-dir", "./migrations", "status", "--strict", "--exit-code"]);
  await run(process.execPath, ["scripts/schema-snapshot.ts"]);
  await run(process.execPath, ["scripts/generate-types.ts", "--check"]);
  await run(process.execPath, ["scripts/verify-constraints.ts"]);
  await run("dbmate", [...base, "migrate", "--strict"]);
  assert.equal((await client.query("SELECT count(*)::integer n FROM schema_migrations")).rows[0].n, 1);
  process.stdout.write("migration 재실행: 적용 이력 1개 유지\n");
  await client.query("ALTER TABLE products ADD COLUMN drift_probe integer");
  await blocked("DDL drift", process.execPath, ["scripts/schema-snapshot.ts"], "schema dump drift 발견");
  await client.query("ALTER TABLE products DROP COLUMN drift_probe");
  await client.query("GRANT SELECT ON credential_secrets TO sellerorder_app");
  await blocked("민감 테이블 ACL drift", process.execPath, ["scripts/schema-snapshot.ts"], "역할/ACL/소유자/checksum drift 발견");
  await client.query("REVOKE SELECT ON credential_secrets FROM sellerorder_app");
  await run(process.execPath, ["scripts/schema-snapshot.ts"]);
  await client.query("INSERT INTO users(auth_subject,display_name) VALUES('격리-down-차단','격리 시험')");
  await blocked("데이터가 있는 DB의 down", "dbmate", [...base, "rollback", "--strict"], "데이터 있는 DB의 down 금지");
  assert.equal(await tableCount(), 76);
  await client.query("DELETE FROM users WHERE auth_subject='격리-down-차단'");
  await run("dbmate", [...base, "rollback", "--strict"]);
  assert.equal(await tableCount(), 0);
  assert.equal((await client.query("SELECT count(*)::integer n FROM schema_migrations")).rows[0].n, 0);
  process.stdout.write("빈 격리 DB down: 업무 테이블 0개·history 0개\n");
  await run("dbmate", [...base, "migrate", "--strict"]);
  await run(process.execPath, ["scripts/schema-snapshot.ts"]);
  await run(process.execPath, ["scripts/generate-types.ts", "--check"]);
  process.stdout.write("M05 clean install·history·재실행·DDL/ACL drift·down/up 완료, schema 차이 0\n");
} finally {
  await client.end();
}
