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

// T277-359 연결을 풀며 다시 쓴 제외의 사유를 보는 판의 올리기와 되돌리기(DB.md §34.3). 이 판까지만 본다. 격리 PG17 전용.
const MINE = "20261231020000_unlink_exclusion_reason.sql", execute = promisify(execFile), work = await mkdtemp(join(tmpdir(), "sellerorder-unlink-")), before = join(work, "before"), through = join(work, "through");
await mkdir(before); await mkdir(through); for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= MINE)) { await copyFile(join("migrations", file), join(through, file)); if (file < MINE) await copyFile(join("migrations", file), join(before, file)); }
const t = await lineGround("unlinkup", before), empty = await environment("unlinkempty"), { db, a, e, step } = t, dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
try {
  // lineGround가 함수 하나를 시험용으로 바꿔 두므로 구조는 빈 DB끼리 견준다.
  await empty.migrate(before); const old = await dump(empty.target); await empty.migrate(through); const fresh = await dump(empty.target), back = (env: NodeJS.ProcessEnv) => execute("dbmate", ["--migrations-dir", through, "--no-dump-schema", "rollback"], { env });
  await back(empty.env); assert.equal(await dump(empty.target), old, "되돌린 구조"); await empty.migrate(through); assert.equal(await dump(empty.target), fresh, "다시 올린 구조");
  const wrong = async () => { const g = await t.goods(), l = await t.line(db, g), i = await t.sale(db, l), batch = await t.batch(db, g.s, [i]); await step(); const line = (await db.query("SELECT id FROM po_lines WHERE fulfillment_id=$1", [i.run])).rows[0].id, key = await insert(db, "po_exclusions", { seller_id: a.seller, batch_id: batch, order_item_id: i.item, line_id: line, reason: "재조회 실패", checked_at: new Date() }); await step(); await db.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE id=$1", [key, a.user]); await step();
    return async () => t.relink(db, l, null, { bend: { locked: () => db.query("UPDATE po_exclusions SET override_by=NULL,override_at=NULL WHERE id=$1", [key]) } }); };
  const rows = async () => (await db.query("SELECT to_jsonb(e) j,xmin::text x FROM po_exclusions e ORDER BY id")).rows;
  await t.begin(); const first = await wrong(), second = await wrong(); await first(); await step(); await db.query("COMMIT"); const was = await rows();
  await e.migrate(through); assert.deepEqual(await rows(), was, "앞 판에서 잘못 적은 행도 다시 쓰지 않음"); await t.begin(); h.rejected((await t.attempt(db, second)).error, "올린 판", { constraint: "po_exclusions_unlink_reason" }); await db.query("ROLLBACK");
  await back(e.env); await t.begin(); assert.equal((await t.attempt(db, second)).error, undefined, "되돌린 판은 전처럼 받음"); await db.query("ROLLBACK"); assert.deepEqual(await rows(), was);
  process.stdout.write("통과 UU01 되돌리면 직전 판과 글자까지 같고 다시 올릴 수 있음. 있던 행은 다시 쓰지 않고, 올린 뒤의 해제부터 거부하며 되돌리면 전처럼 저장됨\n");
} finally {
  await e.close(); await empty.close(); const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL }); await control.connect();
  try { for (const x of [e, empty]) await control.query(`DROP DATABASE ${x.target.pathname.slice(1)}`); } finally { await control.end(); await rm(work, { recursive: true }); }
}
