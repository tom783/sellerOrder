import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { environment } from "./g11-test-env.ts";
import { insert } from "./g11-fixture.ts";
import { lineGround } from "./mapping-line-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";

// T277-358 연결을 풀며 쓴 제외를 DB가 적은 번호로 가르는 판의 올리기와 되돌리기(DB.md §34.3). 이 판까지만 본다. 격리 PG17 전용.
const MINE = "20261231040000_exclusion_write_transaction.sql", execute = promisify(execFile), work = await mkdtemp(join(tmpdir(), "sellerorder-exclusion-write-")), before = join(work, "before"), through = join(work, "through");
await mkdir(before); await mkdir(through); for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= MINE)) { await copyFile(join("migrations", file), join(through, file)); if (file < MINE) await copyFile(join("migrations", file), join(before, file)); }
const t = await lineGround("writeup", before), empty = await environment("writeempty"), { db, a, e, step } = t, dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
try {
  // lineGround가 함수 하나를 시험용으로 바꿔 두므로 구조는 빈 DB끼리 견준다. 함수 본문도 글자까지 든다.
  await empty.migrate(before); const old = await dump(empty.target); await empty.migrate(through); const fresh = await dump(empty.target), back = (env: NodeJS.ProcessEnv) => execute("dbmate", ["--migrations-dir", through, "--no-dump-schema", "rollback"], { env });
  assert(old.includes("age(e.xmin)") && !fresh.includes("age(e.xmin)"), "새 판에 age()가 없음"); await back(empty.env); assert.equal(await dump(empty.target), old, "되돌린 구조"); await empty.migrate(through); assert.equal(await dump(empty.target), fresh, "다시 올린 구조");
  const scene = async (revived: boolean) => { const g = await t.goods(), l = await t.line(db, g), i = await t.sale(db, l), batch = await t.batch(db, g.s, [i]); await step(); const line = (await db.query("SELECT id FROM po_lines WHERE fulfillment_id=$1", [i.run])).rows[0].id as string, put = (reason: string, more = {}) => insert(db, "po_exclusions", { seller_id: a.seller, batch_id: batch, order_item_id: i.item, line_id: line, reason, checked_at: new Date(), ...more }); if (revived) { await put("재조회 실패"); await step(); await db.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE line_id=$1", [line, a.user]); await step(); } return { l, line, put }; };
  await t.begin(); const wrong = await scene(true), right = await scene(true), kept = await scene(false); await kept.put("클레임 보류"); await step(); await db.query("COMMIT");
  const rows = async () => (await db.query("SELECT to_jsonb(e)-'write_transaction_id' j,xmin::text x FROM po_exclusions e ORDER BY id")).rows, file = async () => (await db.query("SELECT pg_relation_filenode('po_exclusions') f")).rows[0].f as number, was = await rows(), at = await file();
  const rewrite = (v: typeof wrong, reason: string) => () => t.relink(db, v.l, null, { bend: { locked: () => db.query("UPDATE po_exclusions SET reason=$2,override_by=NULL,override_at=NULL WHERE line_id=$1", [v.line, reason]) } }), cases = async (label: string) => { await t.begin(); h.rejected((await t.attempt(db, rewrite(wrong, "재조회 실패"))).error, `${label} 틀린 사유`, { constraint: "po_exclusions_unlink_reason" }); for (const [name, act] of [["매칭 필요", rewrite(right, "매칭 필요")], ["건드리지 않은 앞선 제외", () => t.relink(db, kept.l, null)]] as const) assert.equal((await t.attempt(db, act)).error, undefined, `${label} ${name}`); await db.query("ROLLBACK"); };
  await cases("앞 판"); await e.migrate(through); assert.deepEqual([await rows(), await file()], [was, at], "있던 행과 표를 다시 쓰지 않음"); assert.deepEqual((await db.query("SELECT count(*)::int n,count(write_transaction_id)::int w FROM po_exclusions")).rows, [{ n: 3, w: 0 }], "있던 행의 번호는 비어 있음"); await cases("올린 판");
  process.stdout.write("통과 UE01 있던 행과 표는 다시 쓰지 않고 번호가 비어 있음. 올린 뒤에도 그 행의 해제는 전처럼 저장되거나 거부됨\n");
  await t.begin(); await db.query("UPDATE po_exclusions SET checked_at=clock_timestamp() WHERE line_id=$1", [kept.line]); await db.query("COMMIT"); const written = await rows(); await back(e.env); assert.deepEqual([await rows(), await file()], [written, at], "되돌려도 행은 그대로"); await cases("되돌린 판"); await e.migrate(through); await cases("다시 올린 판");
  process.stdout.write("통과 UE02 번호가 적힌 행이 있어도 되돌릴 수 있고 직전 판과 글자까지 같음. 다시 올릴 수 있음\n");
} finally {
  await e.close(); await empty.close(); const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL }); await control.connect();
  try { for (const x of [e, empty]) await control.query(`DROP DATABASE ${x.target.pathname.slice(1)}`); } finally { await control.end(); await rm(work, { recursive: true }); }
}
