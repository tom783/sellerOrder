import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { id } from "./g11-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { ground, INDEXES, MIGRATION, plans, statements } from "./home-history-fixture.ts";
import { move } from "./manual-handoff-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";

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
  const down = (from = through) => execute("dbmate", ["--migrations-dir", from, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: e.env });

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
  ok("HU04 만드는 동안 읽기는 되고 다섯 표의 저장은 여섯을 다 만들고 commit할 때까지 기다림");

  // 저장이 주문을 고친 뒤 적용이 시작되고, 그 저장이 이어서 사건을 쓴다. 적용이 저장을 기다리기 시작한 것을 pg_stat_activity에서 본 뒤에 잇는다.
  const run = (await db.query("SELECT id FROM fulfillment_runs WHERE order_item_id=$1", [a.item])).rows[0].id as string, state = async () => (await db.query("SELECT state FROM fulfillment_runs WHERE id=$1", [run])).rows[0].state as string;
  const waiting = async () => {
    for (let n = 0; n < 400; n++) { if ((await db.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend' AND wait_event_type='Lock' AND $1=ANY(pg_blocking_pids(pid))", [pid])).rowCount) return; await db.query("SELECT pg_sleep(0.01)"); }
    throw new Error("적용이 저장을 기다리지 않음");
  };
  const crossed = async (apply: () => Promise<unknown>) => {
    const from = await state(), next = from === "발주대기" ? "ORD-05" : "ORD-06"; await writer.query("BEGIN"); await templateContext(writer, a); await writer.query("UPDATE order_items SET updated_at=updated_at WHERE id=$1", [a.item]);
    const applied = outcome(apply()); await waiting();
    const saved = await outcome(move(writer, a.seller, next, run).then(() => writer.query("COMMIT"))); if (saved.error) await writer.query("ROLLBACK");
    const error = (await applied).error as (Error & { stderr?: string }) | undefined, stopped = error && /40P01|deadlock detected/.test(`${error.stderr}${error.message}`);
    assert.equal(await state() !== from, !saved.error, "저장의 결과"); return { save: saved.error ? saved.error.code === "40P01" ? "40P01" : `${saved.error.code} ${saved.error.message}` : "됨", migration: !error ? "됨" : stopped ? "40P01" : `${error.stderr}` };
  };
  const both = { save: "됨", migration: "됨" }, one = (r: typeof both, label: string) => { assert.deepEqual([r.save, r.migration].sort(), ["40P01", "됨"], `${label}: ${JSON.stringify(r)}`); return r.save === "됨" ? "적용" : "저장"; };
  // 잠금 줄만 뺀 사본. 이 장면이 그 줄을 시험하는지 본다.
  const bare = await upto(true), text = await readFile(join(bare, MIGRATION), "utf8"), without = text.replace(/^LOCK TABLE .*;\n/gm, ""); assert.equal(text.split("\n").length - without.split("\n").length, 2); await writeFile(join(bare, MIGRATION), without);
  const cutUp = one(await crossed(() => e.migrate(bare)), "잠금 줄을 뺀 up"); assert.equal(await dump(e.target), cutUp === "적용" ? original : built); if (cutUp === "저장") await down();
  assert.deepEqual(await crossed(() => e.migrate(through)), both, "up"); assert.equal(await dump(e.target), built);
  ok(`HU05 주문을 고친 저장이 사건을 쓰는 사이에 올려도 둘 다 성공함. 잠금 줄을 뺀 사본은 40P01로 ${cutUp} 쪽이 끊기고 그쪽이 바꾼 것은 남지 않음`);
  const cutDown = one(await crossed(() => down(bare)), "잠금 줄을 뺀 down"); assert.equal(await dump(e.target), cutDown === "적용" ? built : original); if (cutDown === "저장") await e.migrate(through);
  assert.deepEqual(await crossed(() => down()), both, "down"); assert.equal(await dump(e.target), original);
  ok(`HU06 되돌릴 때도 둘 다 성공함. 잠금 줄을 뺀 사본은 40P01로 ${cutDown} 쪽이 끊기고 그쪽이 바꾼 것은 남지 않음`);
} finally { await e.close(); await empty.close(); await rm(work, { recursive: true }); }
