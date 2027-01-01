import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { environment, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import * as r from "./revived-exclusion-fixture.ts";
import * as t from "./template-supplier-fixture.ts";

// T277-359 되살린 줄을 다시 빼는 판의 올리기와 되돌리기(DB.md §16.3.1). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const MINE = "20261231010000_revived_exclusion.sql", execute = promisify(execFile), work = await mkdtemp(join(tmpdir(), "sellerorder-revived-")), before = join(work, "before"), through = join(work, "through");
const e = await environment("revivedup"), empty = await environment("revivedempty"), dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
try {
  await mkdir(before); await mkdir(through); for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= MINE)) { await copyFile(join("migrations", file), join(through, file)); if (file < MINE) await copyFile(join("migrations", file), join(before, file)); }
  await Promise.all([e.migrate(before), empty.migrate(through)]); const old = await dump(e.target), fresh = await dump(empty.target), root = await e.client(), app = await e.client("sellerorder_app"), contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
  const run = <R>(a: h.Batch, act: (db: pg.Client) => Promise<R>) => h.tx(app, a, () => act(app)), back = () => execute("dbmate", ["--migrations-dir", through, "--no-dump-schema", "rollback"], { env: e.env });
  /** 되돌리기 전에 돌리는 문서의 조회를 그대로 읽는다. */
  const documented = async (mark: string) => { const found = contract.split(`<!-- sql:${mark} -->\n\`\`\`sql\n`); assert.equal(found.length, 2); return (await root.query(found[1]!.split("\n```")[0]!)).rows; };
  const count = () => documented("revived-exclusion-before-down"), keep = () => documented("revived-exclusion-keep");
  // 앞 판에서 만든 세 줄: 되살린 줄, 되살리지 않은 줄, 칸 근거가 있는 줄
  const a = await h.batch(root, 3, { upto: "차수열림" }), version = await run(a, db => t.template(db, a.supplier)), revived: r.Revived = { a, i: a.items[0]!, version, exclusion: await run(a, db => t.exclude(db, a, a.items[0]!, a.batch, { reason: r.RECHECK })) }; await run(a, db => r.revive(db, revived)); await run(a, db => t.exclude(db, a, a.items[1]!, a.batch)); await run(a, db => t.missing(db, a, a.items[2]!, a.batch, a.supplier, version));
  const rows = async () => (await root.query("SELECT to_jsonb(e)-'last_override_by'-'last_override_at' j,xmin::text x FROM po_exclusions e ORDER BY id")).rows, was = await rows(), again = async () => (await outcome(run(a, db => r.again(db, revived)))).error;
  h.rejected(await again(), "앞 판", { by: "so_template_exclusion_identity", message: "양식 제외 최초 transaction/종류 변경 금지" });

  await e.migrate(through); assert.equal(await dump(e.target), fresh, "빈 DB와 올린 DB의 구조"); assert.deepEqual(await rows(), was); assert.deepEqual(await count(), []); assert.deepEqual(await keep(), []);
  process.stdout.write("통과 RU01 빈 DB와 직전 판 upgrade의 구조·ACL이 같고 있던 제외 행을 다시 쓰지 않음\n");
  await back(); assert.equal(await dump(e.target), old, "되돌린 구조"); assert.deepEqual(await rows(), was); h.rejected(await again(), "되돌린 판", { by: "so_template_exclusion_identity" }); await e.migrate(through);
  process.stdout.write("통과 RU02 새 길로 저장한 것이 없으면 되돌린 구조가 직전 판과 글자까지 같고 행도 그대로임\n");
  // 새 길로 저장한 행이 있어도 되돌아간다. 행은 남고 되살린 기록만 사라진다.
  assert.equal(await again(), undefined); const saved = await rows(), columns = async () => (await root.query("SELECT to_jsonb(c) j FROM po_exclusion_template_columns c ORDER BY id")).rows, ground = await columns(); assert.deepEqual(await count(), [{ seller_id: a.seller, only_here: "1", excluded_again: "1" }]); const kept = await keep(); assert.equal((await r.fact(root, revived.exclusion)).last_override_by, a.user);
  assert.deepEqual(kept.map(({ last_override_at: at, ...x }) => [x, at instanceof Date]), [[{ seller_id: a.seller, id: revived.exclusion, last_override_by: a.user, batch_id: a.batch, order_item_id: revived.i.item, reason: "양식 필수 칸 비어 있음", override_by: null, override_at: null }, true]], "문서의 내려받는 문장이 사라질 기록을 줄마다 냄");
  await back(); assert.equal(await dump(e.target), old); assert.deepEqual([await rows(), await columns()], [saved, ground], "다시 뺀 줄은 그대로 빠져 있음"); h.rejected((await outcome(run(a, db => r.revive(db, revived)))).error, "되돌린 판에서 되살리기", { by: "so_template_exclusion_identity", message: "필수 칸 누락을 강제 포함할 수 없음" });
  await e.migrate(through); assert.equal(await dump(e.target), fresh); assert.equal((await r.fact(root, revived.exclusion)).last_override_by, null, "다시 올려도 기록은 돌아오지 않음");
  process.stdout.write("통과 RU03 다시 뺀 줄이 있어도 되돌아가고 그 줄은 빠진 채 남음. 되살린 기록은 사라지며 다시 올려도 돌아오지 않음. 문서의 조회가 그 수를 세고 내려받는 문장이 그 줄을 냄\n");
} finally {
  await e.close(); await empty.close(); const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL }); await control.connect();
  try { for (const x of [e, empty]) await control.query(`DROP DATABASE ${x.target.pathname.slice(1)}`); } finally { await control.end(); await rm(work, { recursive: true }); }
}
