import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { id } from "./g11-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { ground, INDEXES, MIGRATION, plans, statements } from "./home-history-fixture.ts";

// T277-385 앞 판에서 자료가 있는 upgrade, 되돌리기와 다시 올리기, 저장 중인 transaction과 겹친 적용. 격리 PG17 전용.
const execute = promisify(execFile), ok = (label: string) => process.stdout.write(`통과 ${label}\n`);
const e = await environment("homehistoryup"), empty = await environment("homehistoryempty"), work = await mkdtemp(join(tmpdir(), "sellerorder-home-history-"));
const upto = async (last: boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir("migrations")).filter(f => f.endsWith(".sql") && (f < MIGRATION || last && f === MIGRATION))) await copyFile(`migrations/${f}`, join(dir, f)); return dir; };
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
try {
  const [before, through] = await Promise.all([upto(false), upto(true)]); await Promise.all([e.migrate(before), empty.migrate(through)]);
  const db = await e.client(), app = await e.client("sellerorder_app"), writer = await e.client(), a = await ground(db); await a.history(2_000);
  await a.delivered([[id(), "TRN-PO-06", "2026-12-30T01:00:00Z"]]); await a.canceled([[id(), "2026-12-30T01:00:00Z"], [id(), "infinity"]]); await a.claims([[id(), id(), null]]); await a.sold([[a.options[0]!, a.manual]]); await db.query("VACUUM ANALYZE");
  const tables = [...new Set(Object.values(INDEXES))], facts = async () => { const out: Record<string, string> = {}; for (const t of tables) out[t] = (await db.query(`SELECT md5(string_agg(x.xmin::text||x::text,'' ORDER BY id)) h FROM ${t} x`)).rows[0].h; return out; };
  const s = await statements(app, a), answers = async () => Object.values(await plans(app, a, s)), total = (p: Awaited<ReturnType<typeof answers>>) => p.map(x => Object.values(x.read).reduce((n, m) => n + m, 0));
  const original = await dump(e.target), built = await dump(empty.target), rows = await facts(), old = await answers(); assert.notEqual(original, built); assert.deepEqual(old.map(x => x.rows.length), [1, 4, 2]);
  const down = () => execute("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: e.env });

  await e.migrate(through); const now = await answers(); assert.equal(await dump(e.target), built); assert.deepEqual(await facts(), rows); assert.deepEqual(now.map(x => x.rows), old.map(x => x.rows)); assert.deepEqual(Object.keys(INDEXES).filter(n => !now.some(x => x.indexes.includes(n)) && n !== "po_lines_open"), []);
  ok(`HU01 자료가 있는 앞 판에서 올린 구조가 빈 DB와 같고 기존 행과 답이 그대로임. 읽은 행 ${total(old).join("·")} → ${total(now).join("·")}`);
  await down(); assert.equal(await dump(e.target), original); assert.deepEqual(await facts(), rows); assert.deepEqual((await answers()).map(x => x.rows), old.map(x => x.rows)); await e.migrate(through); assert.equal(await dump(e.target), built);
  ok("HU02 언제나 되돌려지고 구조와 행이 앞 판과 같으며 다시 올리면 처음과 같음"); await down();

  // 저장 중인 transaction이 있으면 5초까지 기다리고, 넘으면 아무것도 바꾸지 않는다.
  await writer.query("BEGIN; UPDATE order_items SET name_snapshot=name_snapshot WHERE false"); const late = await outcome(e.migrate(through)); assert(late.error, "적용이 기다리지 않음"); assert.match(String((late.error as Error & { stderr?: string }).stderr), /55P03|lock timeout/);
  await writer.query("ROLLBACK"); assert.equal(await dump(e.target), original); await e.migrate(through); assert.equal(await dump(e.target), built);
  ok("HU03 order_items를 저장 중인 transaction이 5초 넘게 열려 있으면 55P03으로 끝나고 색인이 하나도 남지 않음. 끝난 뒤 다시 적용됨"); await down();

  // 색인을 만드는 동안 표의 읽기는 되고 저장은 commit까지 기다린다.
  const maker = await e.client(), pid = (await writer.query("SELECT pg_backend_pid() p")).rows[0].p as number, mine = (await maker.query("SELECT pg_backend_pid() p")).rows[0].p as number;
  await maker.query("BEGIN"); await maker.query((await readFile(`migrations/${MIGRATION}`, "utf8")).split("-- migrate:down")[0]!);
  assert.deepEqual((await answers()).map(x => x.rows), old.map(x => x.rows), "만드는 동안의 읽기");
  const saves = tables.map(t => `UPDATE ${t} SET id=id WHERE false`);
  for (const save of saves) { await writer.query("BEGIN; SET LOCAL lock_timeout='200ms'"); assert.equal((await outcome(writer.query(save))).error?.code, "55P03", save); await writer.query("ROLLBACK"); }
  const save = writer.query(saves[0]!); await blocked(db, pid, mine); await maker.query("ROLLBACK"); await save;
  ok("HU04 만드는 동안 읽기는 되고 저장은 commit까지 기다림");
} finally { await e.close(); await empty.close(); await rm(work, { recursive: true }); }
