import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { begin, check, f, NAMES, READ, source, STRONG } from "./auth-read-access-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";

// T277-381 읽기용 확인 판의 올리기와 되돌리기(DB.md §38.8). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const MINE = "20261230030000_auth_read_access.sql", execute = promisify(execFile), work = await mkdtemp(join(tmpdir(), "sellerorder-auth-read-"));
const before = join(work, "before"), through = join(work, "through"), loose = join(work, "loose"), e = await environment("authreadup"), empty = await environment("authreadempty");
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
try {
  await mkdir(before); await mkdir(through); for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= MINE)) { await copyFile(join("migrations", file), join(through, file)); if (file < MINE) await copyFile(join("migrations", file), join(before, file)); }
  await Promise.all([e.migrate(before), empty.migrate(through)]); const old = await dump(e.target), fresh = await dump(empty.target), db = await e.client(), mon = await e.client(), open = await e.client("sellerorder_auth"), late = await e.client();
  await db.query("BEGIN"); const policy = await f.activate(db, "합성-auth-read"); await db.query("COMMIT"); const p = await f.person(db, policy), q = await f.person(db, policy); await open.query("BEGIN"); await f.sign(open, q.session); await open.query("SELECT so_logout_owner_session($1)", [q.session.session]); await open.query("COMMIT");
  const functions = async () => new Map((await db.query("SELECT oid::text||' '||proname k,to_jsonb(p) v FROM pg_proc p WHERE pronamespace='public'::regnamespace ORDER BY oid")).rows.map(r => [r.k as string, r.v as object]));
  // 행이 다시 쓰이지 않았는지는 xmin으로 본다.
  const rows = async () => { const r: Record<string, unknown> = {}; for (const t of ["users", "seller_sessions", "kakao_connections", "user_consent_events", "kakao_unlink_inbox", "sellers"]) r[t] = (await db.query(`SELECT to_jsonb(x)||jsonb_build_object('xmin',x.xmin::text) j FROM ${t} x WHERE x.id::text<>ALL($1) ORDER BY x.id`, [[n]])).rows; return r; };
  const n = f.id(), had = await functions(), was = await rows(), strong = await source(db, NAMES.strong), gates = async () => (await db.query("SELECT (SELECT count(*)::int FROM users) users,(SELECT count(*)::int FROM auth_access_gates) gates,(SELECT count(*)::int FROM users u JOIN auth_access_gates g ON g.user_id=u.id) both")).rows[0];

  const back = (from = through) => execute("dbmate", ["--migrations-dir", from, "--no-dump-schema", "rollback"], { env: e.env }), has = async () => (await db.query("SELECT to_regclass('auth_access_gates') IS NOT NULL h")).rows[0].h as boolean;
  // 서버의 첫 문장(auth.ts)은 잠그지 않고 세션과 사용자를 함께 읽는다. 그 표들의 잠금은 transaction이 끝날 때까지 남는다.
  const first = (c: typeof db) => c.query("SELECT session.id FROM seller_sessions session JOIN users ON users.id=session.user_id JOIN sellers seller ON seller.id=session.seller_id WHERE session.id=$1", [p.session.session]), lock = () => late.query("SELECT 1 FROM users WHERE id=$1 FOR NO KEY UPDATE", [p.u.user]);
  /** 요청을 기다리는 migration의 pid. 기다리지 않고 다시 해 보는 되돌리기는 쉬는 것으로 본다. */
  const waiting = async (blocker: number) => { for (let i = 0; i < 400; i++) { const r = (await mon.query("SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND query LIKE '%migrate:%' AND ($1=ANY(pg_blocking_pids(pid)) OR wait_event='PgSleep')", [blocker])).rows[0]; if (r) return r.pid as number; await mon.query("SELECT pg_sleep(0.01)"); } return 0; };
  // 올리기: 요청이 첫 문장, users 잠금, 연결 고치기를 마친 뒤 세션을 고친다(로그인이 옛 세션을 끝낼 때와 같은 순서). 가입하는 중이면 끝나기를 기다렸다가 그 사람까지 채운다. users를 먼저 잡지 않는 변이는 교착한다.
  const up = async (from: string) => {
    await late.query("BEGIN"); await first(late); await lock(); if (from === through) await late.query("INSERT INTO users(id,auth_subject,display_name) VALUES($1,$2,'올리는 중 가입')", [n, f.id()]); await late.query("SAVEPOINT s"); await late.query("UPDATE kakao_connections SET state=state WHERE user_id=$1", [p.u.user]);
    const run = outcome(e.migrate(from)); assert(await waiting(await f.pid(late)), "올리기: 요청을 기다림"); const rest = await outcome(late.query("UPDATE seller_sessions SET updated_at=updated_at WHERE user_id=$1", [p.u.user])); if (from === through && !rest.error) { await late.query("ROLLBACK TO s"); await late.query("COMMIT"); } else await late.query("ROLLBACK"); return [rest, await run];
  };
  // 되돌리기: users를 쥔 요청이 있는 동안 다른 요청이 첫 문장을 부른다. users에서 기다리는 변이는, 세션 표를 얻고 users를 기다리는 그 첫 문장과 교착한다.
  const down = async (from: string) => {
    await late.query("BEGIN"); await first(late); await lock(); const run = outcome(back(from)); const pid = await waiting(await f.pid(late)); assert(pid, "되돌리기: 요청을 기다림");
    await db.query("BEGIN"); const mine = await f.pid(db), look = outcome(first(db)); if (from === loose) assert(await f.waits(mon, look, mine, pid)); else assert.ifError((await look).error); await late.query("COMMIT"); const r = await look; await db.query("ROLLBACK"); return [r, await run];
  };
  await cp(through, loose, { recursive: true }); { const text = await readFile(join(through, MINE), "utf8"), cut = text.replace(/^LOCK TABLE public\.users IN EXCLUSIVE MODE;\n/m, "").replace(/^DO \$\$ DECLARE until[^]*?^END \$\$;$/m, "LOCK TABLE public.users IN ACCESS EXCLUSIVE MODE;"); assert.equal(text.split("\n").length - cut.split("\n").length, 11); await writeFile(join(loose, MINE), cut); }
  const dead = (x: { error: Error | undefined }[]) => x.filter(y => y.error && /40P01|deadlock detected/.test(`${(y.error as { code?: string }).code} ${y.error.message}`)).length;
  assert.equal(dead(await up(loose)), 1, "변이: 올리기가 users를 먼저 잡지 않음"); if (await has()) await back();
  // 나머지 네 표에서는 2초까지만 기다린다. 넘으면 아무것도 남기지 않고 실패하고, 다시 하면 된다.
  await late.query("BEGIN; LOCK TABLE kakao_connections IN ROW EXCLUSIVE MODE"); assert.match((await outcome(e.migrate(through))).error!.message, /canceling statement due to statement timeout/); await late.query("ROLLBACK"); assert.equal(await dump(e.target), old, "실패한 올리기가 남긴 것");
  for (const x of await up(through)) assert.ifError(x.error);
  assert.equal(await dump(e.target), fresh, "빈 DB와 올린 DB의 구조"); assert.deepEqual(await rows(), was, "있던 행"); assert.deepEqual(await gates(), { users: 3, gates: 3, both: 3 });
  process.stdout.write("통과 AW01 빈 DB와 직전 판 upgrade의 구조·ACL이 같고 있던 행을 다시 쓰지 않음. 중간에 있는 요청은 기다렸다가 교착 없이 지나가고(users를 먼저 잡지 않는 변이는 40P01), 나머지 표에서 2초를 넘기면 아무것도 남기지 않고 실패함. 가입 중이던 사람까지 전용 행이 하나씩 생김\n");

  const have = await functions(); for (const [k, v] of had) assert.deepEqual(have.get(k), v, k); assert.deepEqual([...have.keys()].filter(k => !had.has(k)).map(k => k.split(" ")[1]).sort(), ["so_assert_auth_read", "so_auth_access_key", "so_auth_gate_create", "so_auth_revoke_guard"]); assert.equal(await source(db, NAMES.strong), strong);
  const answers = async () => { const r: string[] = []; for (const x of [p, q]) for (const sql of [STRONG, READ]) { await begin(open); r.push(f.told(await outcome(check(open, x, sql)))); await open.query("ROLLBACK"); } return r; }, gone = "42501 so_assert_auth_access: 목적/현재 세션/TTL 무효"; assert.deepEqual(await answers(), ["저장됨", "저장됨", gone, gone]);
  process.stdout.write(`통과 AW02 있던 함수 ${had.size}개는 저장용 확인까지 본문·oid·소유자·권한이 그대로이고 새 함수 넷만 늘어남. 올리기 전의 로그인과 로그아웃을 두 확인이 같게 봄\n`);

  await open.query("BEGIN"); await f.sign(open, p.session); await open.query("SELECT so_logout_owner_session($1)", [p.session.session]); await open.query("COMMIT"); const now = await rows();
  assert.equal(dead(await down(loose)), 1, "변이: 되돌리기가 users에서 기다림"); if (!await has()) await e.migrate(through); for (const x of await down(through)) assert.ifError(x.error);
  assert.equal(await dump(e.target), old, "되돌린 구조"); assert.deepEqual([...await functions()], [...had]); assert.deepEqual(await rows(), now); await begin(open); assert.equal(f.told(await outcome(check(open, p, STRONG))), gone); await open.query("ROLLBACK"); await begin(open); assert.match(f.told(await outcome(check(open, p, READ))), /^42883 /, "되돌린 DB에 새 서버"); await open.query("ROLLBACK");
  await e.migrate(through); assert.equal(await dump(e.target), fresh); assert.deepEqual(await rows(), now); assert.deepEqual(await gates(), { users: 3, gates: 3, both: 3 });
  process.stdout.write("통과 AW03 되돌리기는 요청의 첫 문장과 교착하지 않고(users에서 기다리는 변이는 40P01) 직전 판과 글자까지 같고 자료가 남으며, 새 확인을 부르는 서버는 42883. 다시 올리면 전용 행을 다시 채움\n");
  // autovacuum이 돌 때(DB.md §38.8). 언제 도는지에 기대지 않게 다른 연결이 같은 잠금(SHARE UPDATE EXCLUSIVE)을 쥔다. 올리기와 되돌리기는 이 잠금을 기다려야 하고(기다려야 PostgreSQL이 autovacuum을 끊는다) 그동안 요청은 멈추지 않아야 한다.
  { const FIVE = ["users", "seller_sessions", "user_consent_events", "kakao_connections", "kakao_unlink_inbox"], holds: [string, typeof db, number][] = []; for (const t of FIVE) { const c = await e.client(); holds.push([t, c, await f.pid(c)]); }
    const FRONT = /^SET LOCAL statement_timeout='30s';\nLOCK TABLE ([^;]*) IN SHARE UPDATE EXCLUSIVE MODE;\nSET LOCAL statement_timeout='60s';\n/gm, text = await readFile(join(through, MINE), "utf8"), take = (c: typeof db, t: string) => c.query(`BEGIN; LOCK TABLE ${t} IN SHARE UPDATE EXCLUSIVE MODE`);
    const variant = async (name: string, body: string) => { const dir = join(work, name); await cp(through, dir, { recursive: true }); await writeFile(join(dir, MINE), body); return dir; }, bare = await variant("bare", text.replace(FRONT, "")), brief = await variant("brief", text.replaceAll("SET LOCAL lock_timeout='5s'", "SET LOCAL lock_timeout='300ms'"));
    /** 표마다 다른 연결이 쥐고, 무엇을 기다리는지 보고 요청을 하나 보낸 뒤 그 표만 놓는다. 표를 여럿 쥐어도 migration은 한 번만 돈다. */
    const turn = async (run: () => Promise<unknown>, tables: string[]) => { let left = holds.filter(([t]) => tables.includes(t)); for (const [t, c] of left) await take(c, t); const m = outcome(run()), seen: string[] = [];
      while (left.length) { let on = left, how = "";
        for (let i = 0; i < 400 && !how; i++) { const r = (await mon.query("SELECT pg_blocking_pids(pid) b,wait_event='PgSleep' s FROM pg_stat_activity WHERE datname=current_database() AND query LIKE '%migrate:%' AND pid<>pg_backend_pid()")).rows[0] as { b: number[]; s: boolean } | undefined, mine = left.filter(([, , pid]) => r?.b.includes(pid)); if (mine.length) [on, how] = [mine, "기다림"]; else if (r?.s) how = "쉬며 다시"; else await mon.query("SELECT pg_sleep(0.01)"); }
        const asked = await request(); for (const [, c] of on) await c.query("ROLLBACK"); seen.push(`${on.map(([t]) => t).join()} ${how} ${asked}`); left = left.filter(x => !on.includes(x)); }
      assert.ifError((await m).error); return seen; };
    const request = async () => { await late.query("BEGIN; SET LOCAL lock_timeout='500ms'"); const r = await outcome((async () => { await first(late); await lock(); await late.query("UPDATE seller_sessions SET updated_at=updated_at WHERE user_id=$1", [p.u.user]); await late.query("UPDATE kakao_connections SET state=state WHERE user_id=$1", [p.u.user]); })()); await late.query("ROLLBACK"); return r.error ? (r.error as { code?: string }).code : "요청됨"; };
    // 앞 잠금을 뺀 변이: 올리기는 users를 쥔 채 기다려 요청이 멈추고, 되돌리기는 기다리지 않아 autovacuum이 비키지 않는다.
    const one = ["kakao_connections"], all = FIVE.map(t => `${t} 기다림 요청됨`); assert.deepEqual([await turn(() => back(bare), one), await turn(() => e.migrate(bare), one)], [["kakao_connections 쉬며 다시 요청됨"], ["kakao_connections 기다림 55P03"]]); assert.deepEqual([await turn(() => back(through), FIVE), await turn(() => e.migrate(through), FIVE)], [all, all]); assert.equal(await dump(e.target), fresh);
    // 앞 잠금의 표 목록은 trigger를 거는 표와 같아야 한다. 표 하나씩 뺀 변이 열은 글로 견준다. 돌려 보면 올리기마다 2초 한도(AW01) 안에 놓아야 해서 느린 러너에서 까닭 없이 떨어질 수 있다.
    const need = (await db.query("SELECT DISTINCT tgrelid::regclass::text t FROM pg_trigger WHERE tgfoid IN ('so_auth_revoke_guard()'::regprocedure,'so_auth_gate_create()'::regprocedure) ORDER BY 1")).rows.map(r => r.t as string), lists = (body: string) => [...body.matchAll(FRONT)].map(m => m[1]!.split(",").map(t => t.replace("public.", "")).sort()); assert.deepEqual([...FIVE].sort(), need); assert.deepEqual(lists(text), [need, need]);
    for (const nth of [0, 1]) for (const t of FIVE) { let i = 0; const cut = text.replace(FRONT, x => i++ === nth ? x.replace(new RegExp(`public\\.${t}(,|(?= IN))`), "").replace(", IN", " IN") : x); assert.deepEqual(lists(cut)[1 - nth], need); assert.deepEqual(lists(cut)[nth], need.filter(x => x !== t)); }
    // 비키지 않는 것(사람이 돌린 VACUUM 따위)이면 한도에서 55P03으로 끝나고 아무것도 남기지 않는다. 한도만 5초에서 0.3초로 줄인 판이다.
    const [, hold] = holds[3]!; for (const [run, left] of [[() => back(brief), fresh], [() => e.migrate(brief), old]] as const) { if (left === old) await back(through); await take(hold, "kakao_connections"); assert.match((await outcome(run())).error!.message, /canceling statement due to lock timeout/); await hold.query("ROLLBACK"); assert.equal(await dump(e.target), left, "실패가 남긴 것"); } await e.migrate(through); assert.equal(await dump(e.target), fresh); }
  process.stdout.write("통과 AW04 autovacuum과 같은 잠금을 다른 연결이 다섯 표에 하나씩 쥐고 있으면 올리기와 되돌리기가 표마다 기다렸다가 되고, 기다리는 동안 요청은 멈추지 않음. 앞 잠금을 뺀 변이는 올릴 때 요청이 55P03, 되돌릴 때 기다리지 않음. 앞 잠금의 표가 trigger를 거는 표와 같음. 한도를 넘기면 55P03으로 아무것도 남기지 않음\n");
} finally {
  await e.close(); await empty.close(); const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL }); await control.connect();
  try { for (const x of [e, empty]) await control.query(`DROP DATABASE ${x.target.pathname.slice(1)}`); } finally { await control.end(); await rm(work, { recursive: true }); }
}
