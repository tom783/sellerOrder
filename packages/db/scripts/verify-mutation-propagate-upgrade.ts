import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { environment } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";

// T277-226 직전 판에서 자료가 있는 upgrade, 적용할 때 잡는 잠금, 되돌리기와 다시 올리기(DB.md §12.1). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const mine = "20261225010000_mutation_propagate_statement.sql", source = new URL("../migrations/", import.meta.url), execute = promisify(execFile);
const e = await environment("propagateupgrade"), work = await mkdtemp(join(tmpdir(), "sellerorder-propagate-"));
const upto = async (last: boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && (f < mine || last && f === mine))) await copyFile(new URL(f, source), join(dir, f)); return dir; };
const dump = async () => (await execute("pg_dump", ["--schema-only", "-d", e.target.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const ok = (name: string) => process.stdout.write(`통과 ${name}\n`), four = ["order_items", "po_assignments", "po_lines", "purchase_orders"];
try {
  const before = await upto(false), after = await upto(true); await e.migrate(before); const root = await e.client(), app = await e.client("sellerorder_app");
  // 자료: 여러 줄이 든 차수를 상태마다, 옮긴 이력이 있는 주문, 저장해 둔 양식
  const open = await h.batch(root, 3, { upto: "차수열림" }), sent = await h.batch(root, 3, { upto: "전달됨" }), side = await h.tx(app, open, () => h.another(app, open, open.supplier, 5));
  await h.tx(app, open, async () => { await h.release(app, open, open.items[0]!); await h.assign(app, open, open.items[0]!, side, open.supplier); });
  const tables = [...four, "fulfillment_runs", "state_events", "batch_template_snapshots", "delivery_attempts"], facts = async () => { const all: Record<string, unknown[]> = {}; for (const t of tables) all[t] = (await root.query(`SELECT to_jsonb(t) r FROM ${t} t ORDER BY 1::text`)).rows; return all; };
  const revision = async () => Number((await h.one(root, "SELECT mutation_revision r FROM purchase_orders WHERE id=$1", [open.batch])).r), files = async () => (await root.query("SELECT relname,relfilenode FROM pg_class WHERE relname=ANY($1) ORDER BY 1", [four])).rows;
  /** 남은 두 줄의 수량을 한 문장으로 고쳤을 때 차수의 판이 오르는 값. 저장하지 않는다. */
  const step = async () => { const was = await revision(); await app.query("BEGIN"); try { await templateContext(app, open); assert.equal((await app.query("UPDATE po_lines SET quantity=quantity+1 WHERE batch_id=$1", [open.batch])).rowCount, 3); return Number((await h.one(app, "SELECT mutation_revision r FROM purchase_orders WHERE id=$1", [open.batch])).r) - was; } finally { await app.query("ROLLBACK"); } };
  /** 파일의 본문을 한 transaction에서 돌려 보고 표에 잡은 잠금을 읽은 뒤 되돌린다. */
  const locks = async (down: boolean) => { const body = (await readFile(new URL(mine, source), "utf8")).split("-- migrate:down")[down ? 1 : 0]!; await root.query("BEGIN"); try { await root.query(body); return (await root.query("SELECT c.relname rel,max(l.mode) FILTER (WHERE l.mode='AccessExclusiveLock') mode FROM pg_locks l JOIN pg_class c ON c.oid=l.relation WHERE l.pid=pg_backend_pid() AND l.locktype='relation' AND c.relnamespace='public'::regnamespace AND c.relkind='r' AND l.mode NOT IN ('AccessShareLock') GROUP BY 1 ORDER BY 1")).rows; } finally { await root.query("ROLLBACK"); } };
  const held = four.map(rel => ({ rel, mode: "AccessExclusiveLock" }));

  const schema = await dump(), data = await facts(), disk = await files(); assert.equal(await step(), 3, "직전 판은 줄마다 오름"); assert.deepEqual(await locks(false), held); assert.equal(await dump(), schema);
  await e.migrate(after); const upgraded = await dump(); assert.notEqual(upgraded, schema); assert.deepEqual(await facts(), data, "자료와 판이 그대로"); assert.deepEqual(await files(), disk, "표를 다시 쓰지 않음"); assert.equal(await step(), 1, "문장마다 한 번 오름");
  ok("PU01 자료가 있는 직전 판에서 올리면 자료와 이미 오른 판이 그대로이고, 잠그는 표는 넷(AccessExclusive), 표를 다시 쓰지 않으며, 한 문장에서 세 줄을 고치면 3번 오르던 판이 1번 오름");

  // 올린 뒤에 바꾼 자료가 있어도 되돌린다
  await h.tx(app, open, async () => { await h.release(app, open, open.items[1]!); await h.assign(app, open, open.items[1]!, side, open.supplier); }); await h.tx(app, sent, () => app.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE batch_id=$1", [sent.batch]));
  const changed = await facts(); assert.deepEqual(await locks(true), held); await execute("dbmate", ["--migrations-dir", after, "--no-dump-schema", "rollback"], { env: e.env }); assert.equal(await dump(), schema, "되돌린 구조가 직전 판과 다름"); assert.deepEqual(await facts(), changed); assert.equal(await step(), 3, "되돌리면 다시 줄마다");
  await e.migrate(after); assert.equal(await dump(), upgraded, "다시 올린 구조가 다름"); assert.deepEqual(await facts(), changed); assert.equal(await step(), 1); assert.deepEqual(await files(), disk);
  ok("PU02 새 판에서 바꾼 자료가 있어도 되돌려지고 구조가 직전 판과 같으며, 다시 올리면 처음 올린 구조와 같음. 자료와 판은 줄지 않음");
} finally { await e.close(); await rm(work, { recursive: true }); }
