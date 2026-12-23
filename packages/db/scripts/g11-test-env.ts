import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";
import { id } from "./g11-fixture.ts";
import { assertIsolatedVerificationDb } from "./isolated-verification.ts";

// DB 검증 전용이다. 앱/BE fixture와 실행 신원을 공유하지 않는다.
export async function environment(label: string) {
  assert.match(label, /^[a-z]+$/);
  const source = process.env.DB_VERIFY_DATABASE_URL; assert(source, "DB_VERIFY_DATABASE_URL이 비어 있어 접속하지 않습니다. pg 기본값은 localhost:5432입니다.");
  const control = new pg.Client({ connectionString: source }); await control.connect();
  await assertIsolatedVerificationDb(control, source, process.env.DB_VERIFY_ISOLATED);
  const target = new URL(source); target.pathname = `/sellerorder_verify_${label}_${id().replace(/[^a-f]/g, "")}`;
  await control.query(`CREATE DATABASE ${target.pathname.slice(1)} OWNER sellerorder_owner`);
  const env = { ...process.env, DATABASE_URL: target.toString(), DB_VERIFY_DATABASE_URL: target.toString() };
  const clients: pg.Client[] = [], roles: string[] = [];
  async function client(role?: "sellerorder_auth" | "sellerorder_app" | "sellerorder_cleanup" | "sellerorder_connector" | "sellerorder_delivery") {
    const url = new URL(target);
    if (role) {
      const login = `g11_${id().replaceAll("-", "")}`; roles.push(login);
      await control.query(`CREATE ROLE ${login} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`);
      await control.query(`GRANT ${role} TO ${login}`);
      // auth 검증 연결도 owner 요청의 typed receipt를 구성하는 app 역할만 추가 인수한다.
      if (role === "sellerorder_auth") await control.query(`GRANT sellerorder_app TO ${login}`);
      url.searchParams.set("user", login);
    }
    const c = new pg.Client({ connectionString: url.toString() }); await c.connect(); clients.push(c);
    await assertIsolatedVerificationDb(c, target.toString(), process.env.DB_VERIFY_ISOLATED);
    if (role) assert.deepEqual((await c.query("SELECT rolsuper,rolbypassrls,rolinherit,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname=session_user")).rows[0], { rolsuper: false, rolbypassrls: false, rolinherit: false, rolcreatedb: false, rolcreaterole: false });
    return c;
  }
  return { control, env, target, client, async migrate(directory = "./migrations") {
    const r = await promisify(execFile)("dbmate", ["--migrations-dir", directory, "--no-dump-schema", "--migration-lock", "migrate", "--strict"], { env, maxBuffer: 8 * 1024 * 1024 });
    process.stdout.write(r.stdout); return r;
  }, async close() {
    for (const c of clients) { await c.query("ROLLBACK").catch(() => undefined); await c.end(); }
    for (const role of roles) await control.query(`DROP ROLE ${role}`);
    await control.end();
  } };
}

export function outcome<T>(run: Promise<T>) { return run.then(value => ({ value, error: undefined }), (error: unknown) => ({ value: undefined, error: error as Error & { code: string; where?: string } })); }
export function guard(error: unknown, code: string, name: string, message: string) {
  const e = error as Error & { code?: string; where?: string };
  assert(e, `예상한 ${name} 거부가 없음`); assert.equal(e.code, code, e.message);
  assert(e.message.includes(message), e.message); assert(e.where?.includes(`function ${name}(`), e.where);
}
export async function blocked(control: pg.Client, pid: number, blocker: number) {
  for (let n = 0; n < 200; n++) {
    const row = (await control.query("SELECT wait_event_type wait,pg_blocking_pids(pid) blockers FROM pg_stat_activity WHERE pid=$1", [pid])).rows[0];
    if (row.wait === "Lock" && row.blockers.includes(blocker)) return;
    await control.query("SELECT pg_sleep(0.01)");
  }
  throw new Error(`실제 PG 잠금 대기/차단자 확인 실패: ${pid} ← ${blocker}`);
}
