import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { environment } from "./g11-test-env.ts";
import { GONE, unsentGround, type Scene } from "./line-left-unsent-fixture.ts";
import { rejected } from "./manual-handoff-fixture.ts";

// T277-295 보내기 전에 빠진 줄의 근거를 적는 판의 올리기와 되돌리기(DB.md §27.6.1). 이 판까지만 본다. 격리 PG17 전용.
const MINE = "20270102010000_line_left_unsent.sql", execute = promisify(execFile), work = await mkdtemp(join(tmpdir(), "sellerorder-line-left-unsent-")), before = join(work, "before"), through = join(work, "through");
await mkdir(before); await mkdir(through); for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= MINE)) { await copyFile(join("migrations", file), join(through, file)); if (file < MINE) await copyFile(join("migrations", file), join(before, file)); }
const t = await unsentGround("leftup", before), empty = await environment("leftempty"), { db, e, step, make, ended, sent, failed, late, go } = t, dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
try {
  // 시험 자료가 함수 하나를 시험용으로 바꿔 두므로 구조는 빈 DB끼리 견준다. 함수 본문도 글자까지 든다.
  await empty.migrate(before); const old = await dump(empty.target); await empty.migrate(through); const fresh = await dump(empty.target), back = (env: NodeJS.ProcessEnv) => execute("dbmate", ["--migrations-dir", through, "--no-dump-schema", "rollback"], { env });
  assert(!old.includes("left_unsent") && fresh.includes("left_unsent"), "새 판에만 근거가 있음"); await back(empty.env); assert.equal(await dump(empty.target), old, "되돌린 구조"); await empty.migrate(through); assert.equal(await dump(empty.target), fresh, "다시 올린 구조"); process.stdout.write("통과 LG01 되돌린 구조는 직전 판과 글자까지 같고 다시 올린 구조도 같음\n");
  const moves = async (label: string, v: Scene, expected: boolean) => { await t.begin(); const r = await t.attempt(db, () => go(v)); if (expected) assert.equal(r.error, undefined, `${label}: ${r.error?.message}`); else rejected(r.error, label, GONE); await db.query("ROLLBACK"); }, marks = async () => (await db.query("SELECT count(*)::int n,count(*) FILTER (WHERE ended_at IS NOT NULL)::int ended,count(left_unsent)::int marked FROM po_lines")).rows[0] as { n: number; ended: number; marked: number };
  const rows = async () => (await db.query("SELECT to_jsonb(l)-'left_unsent' j,xmin::text x FROM po_lines l ORDER BY id")).rows, file = async () => (await db.query("SELECT pg_relation_filenode('po_lines') f")).rows[0].f as number;
  // 앞 판에서 끝난 줄: 보내기 전에 뺀 것, 보내는 중에 뺀 것, 아직 나머지를 보내지 않은 것. 살아 있는 줄도 둔다
  await t.begin(); const past = await sent(await ended(await make())), gone = await late(await make()); await t.arrive(gone); const waiting = await ended(await make()), alive = await make(), retry = await failed(); await db.query("COMMIT"); const all: [string, Scene, boolean][] = [["앞 판에서 보내기 전에 뺀 주문", past, false], ["앞 판에서 보내는 중에 뺀 주문", gone, false], ["앞 판에서 빼고 나머지를 아직 보내지 않은 주문", waiting, true]], cases = async (label: string) => { for (const [name, v, expected] of all) await moves(`${label}: ${name}`, v, expected); };
  await cases("앞 판"); const was = await rows(), at = await file(); await e.migrate(through); assert.deepEqual([await rows(), await file()], [was, at], "있던 행과 표를 다시 쓰지 않음"); const first = await marks(); assert.deepEqual([first.n, first.ended, first.marked], [was.length, 3, 0], "있던 줄의 근거는 모두 모름"); await cases("올린 판");
  process.stdout.write(`통과 LG02 줄 ${first.n}개가 있는 직전 판을 올려도 행과 표를 다시 쓰지 않고 근거는 모두 모름, 옮긴 결과는 전과 같음\n`);
  await t.begin(); await sent(await ended(alive)); await sent(await ended(retry), "PO-08"); await sent(waiting); await db.query("COMMIT"); assert.equal((await marks()).marked, 2, "올린 뒤에 끝낸 줄만 적힘"); await moves("올린 뒤에 뺀 주문", alive, true); await moves("올린 뒤 확실한 실패에서 뺀 주문", retry, true); await moves("올리기 전에 빼고 올린 뒤에 나머지를 보낸 주문", waiting, false);
  process.stdout.write("통과 LG03 올린 뒤에 끝낸 줄만 근거가 적혀 옮겨짐\n");
  const written = await rows(); await back(e.env); assert.deepEqual([await rows(), await file()], [written, at], "되돌려도 행은 그대로"); await moves("되돌린 판: 올린 뒤에 뺀 주문", alive, false); await moves("되돌린 판: 아무 데도 보내지 않은 주문", retry, false); await e.migrate(through); assert.equal((await marks()).marked, 0, "지워진 근거는 돌아오지 않음"); await moves("다시 올린 판: 되돌리기 전에 뺀 주문", alive, false);
  await t.begin(); const later = await sent(await ended(await make())); await db.query("COMMIT"); await moves("다시 올린 뒤에 뺀 주문", later, true); process.stdout.write("통과 LG04 근거가 적힌 줄이 있어도 되돌릴 수 있고, 되돌리면 근거가 지워져 전처럼 막힘. 다시 올린 뒤에 뺀 주문은 옮겨짐\n"); void step;
} finally {
  await e.close(); await empty.close(); const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL }); await control.connect();
  try { for (const x of [e, empty]) await control.query(`DROP DATABASE ${x.target.pathname.slice(1)}`); } finally { await control.end(); await rm(work, { recursive: true }); }
}
