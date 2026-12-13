import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";

// V2를 명시적으로 한 번 실행하는 격리 하네스. 기존 DB를 지우거나 재사용하지 않는다.
const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/);
assert(parsed.searchParams.get("host")?.startsWith("/tmp/sellerorder-t27726-"));
const control = new pg.Client({ connectionString: url });
const execute = promisify(execFile);
async function command(args: string[], target: string) {
  const result = await execute(process.execPath, args, { env: { ...process.env, DATABASE_URL: target, DB_VERIFY_DATABASE_URL: target }, maxBuffer: 16 * 1024 * 1024 });
  process.stdout.write(result.stdout);
}
try {
  await control.connect();
  const state = (await control.query("SELECT current_database() name,current_setting('server_version') version,current_setting('listen_addresses') listener")).rows[0];
  assert.match(state.version, /^17\./); assert.equal(state.listener, "");
  assert.equal((await control.query("SELECT count(*)::integer n FROM pg_tables WHERE schemaname='public' AND tablename<>'schema_migrations'")).rows[0].n, 0);
  process.stdout.write(`V2 시작: PostgreSQL ${state.version}, TCP 없음, 기존 DB 재사용/삭제 없음\n`);
  for (const kind of ["clean", "initial", "upgrade", "ambiguous"] as const) {
    const name = `${state.name}_${kind}`;
    assert.match(name, /^sellerorder_verify[a-z_]*$/);
    assert.equal((await control.query("SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname=$1) present", [name])).rows[0].present, false, "기존 대상은 재사용하지 않습니다.");
    await control.query(`CREATE DATABASE ${name} OWNER sellerorder_owner`);
    const target = new URL(url); target.pathname = `/${name}`;
    const started = performance.now();
    process.stdout.write(`\n검증 경로 ${kind}\n`);
    await command(["scripts/prepare-isolated.ts"], target.toString());
    if (kind === "clean" || kind === "initial") {
      await command(["scripts/verify-migrations.ts", ...(kind === "initial" ? ["--from-initial"] : [])], target.toString());
      if (kind === "clean") {
        await command(["scripts/verify-retention.ts"], target.toString());
        await command(["scripts/verify-retention-concurrency.ts"], target.toString());
        await command(["scripts/verify-retention-plans.ts"], target.toString());
      }
    } else {
      await command(["scripts/verify-retention-upgrade.ts", ...(kind === "ambiguous" ? ["--ambiguous"] : [])], target.toString());
      if (kind === "upgrade") await command(["scripts/verify-retention-restore.ts"], target.toString());
    }
    process.stdout.write(`경로 ${kind} 완료 ${Math.round(performance.now() - started)}ms\n`);
  }
  process.stdout.write("V2 완료: clean·initial up/down/up·직전 보안판 upgrade·부적합 원 사건 원자 차단·새 보관/경합/실행계획 및 기존 보안 회귀\n");
} finally { await control.end(); }
