import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { definition, person, policyOf, sign } from "./auth-user-lock-fixture.ts";
import { activate } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";

// T277-317 인증 잠금 판의 올리기와 되돌리기(DB.md §35.7). 격리 PG17 전용.
const migration = "20261229010000_auth_user_lock.sql", execute = promisify(execFile), work = await mkdtemp(join(tmpdir(), "sellerorder-auth-user-lock-"));
const before = join(work, "before"), through = join(work, "through"), e = await environment("authuserlockup"), empty = await environment("authuserlockempty");
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 16e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
try {
  await mkdir(before); await mkdir(through);
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= migration)) { await copyFile(join("migrations", file), join(through, file)); if (file < migration) await copyFile(join("migrations", file), join(before, file)); }
  await e.migrate(before); await empty.migrate(through); const original = await dump(e.target), fresh = await dump(empty.target), db = await e.client(), open = await e.client("sellerorder_auth");
  await db.query("BEGIN"); await activate(db, "합성-auth-user-lock"); await db.query("COMMIT"); const policy = await policyOf(db), p = await person(db, policy);
  const meta = async () => (await db.query("SELECT oid::text,pg_get_userbyid(proowner) owner,prosecdef,proconfig,proacl::text FROM pg_proc WHERE oid IN ('so_auth_lock_user(uuid)'::regprocedure,'so_signup_guard()'::regprocedure) ORDER BY oid")).rows;
  const both = async () => [await definition(db), await definition(db, "so_signup_guard()")];
  const rows = async () => (await db.query("SELECT u.xmin::text u,s.xmin::text s,k.xmin::text k FROM users u JOIN seller_sessions s ON s.user_id=u.id JOIN kakao_connections k ON k.user_id=u.id WHERE u.id=$1", [p.u.user])).rows;
  const old = await both(), kept = await meta(), facts = await rows();

  // 인증한 요청이 users를 쥔 채 올린다. 표를 잠그지 않아 기다리지 않는다.
  await open.query("BEGIN"); await sign(open, p.session); await e.migrate(through); await open.query("COMMIT");
  assert.equal(await dump(e.target), fresh); assert.deepEqual(await meta(), kept); assert.deepEqual(await rows(), facts);
  const now = await both(); assert.deepEqual(now, [old[0]!.replace("WHERE id=p_user FOR UPDATE;", "WHERE id=p_user FOR NO KEY UPDATE;"), old[1]!.replace("WHERE id=NEW.id FOR UPDATE;", "WHERE id=NEW.id FOR NO KEY UPDATE;")]); assert.notEqual(now[0], old[0]); assert.notEqual(now[1], old[1]);
  process.stdout.write("통과 AU01 빈 DB와 직전 판 upgrade 구조·ACL 일치, 두 함수의 바뀐 글은 잠금 하나씩, 소유자·권한·SECURITY·search_path와 행 그대로, 열린 인증을 기다리지 않음\n");

  await execute("dbmate", ["--migrations-dir", through, "--no-dump-schema", "rollback"], { env: e.env });
  assert.equal(await dump(e.target), original); assert.deepEqual(await both(), old); assert.deepEqual(await meta(), kept); assert.deepEqual(await rows(), facts);
  await e.migrate(through); assert.equal(await dump(e.target), fresh); assert.deepEqual(await both(), now); assert.deepEqual(await rows(), facts);
  await open.query("BEGIN"); await sign(open, p.session); await open.query("COMMIT");
  process.stdout.write("통과 AU02 되돌리기와 다시 올리기: 함수·구조·ACL이 직전 판과 새 판에 글자까지 같고 행과 로그인 세션 보존\n");
} finally {
  await e.close(); await empty.close(); const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL }); await control.connect();
  try { for (const x of [e, empty]) await control.query(`DROP DATABASE ${x.target.pathname.slice(1)}`); } finally { await control.end(); await rm(work, { recursive: true }); }
}
