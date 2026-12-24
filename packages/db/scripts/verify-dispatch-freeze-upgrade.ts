import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { environment, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";

// T277-176 직전 판의 자료가 있는 upgrade, 이미 어긋난 행이 있을 때의 동작, 되돌리기와 다시 올리기(DB.md §24.11). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const mine = "20261224090000_dispatch_freeze_guard.sql", source = new URL("../migrations/", import.meta.url), execute = promisify(execFile);
const e = await environment("dispatchupgrade"), work = await mkdtemp(join(tmpdir(), "sellerorder-dispatch-"));
const upto = async (last: boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && (f < mine || last && f === mine))) await copyFile(new URL(f, source), join(dir, f)); return dir; };
const dump = async () => (await execute("pg_dump", ["--schema-only", "-d", e.target.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const dbmate = (dir: string, ...args: string[]) => outcome(execute("dbmate", ["--migrations-dir", dir, "--no-dump-schema", ...args], { env: e.env }));
const ok = (name: string) => process.stdout.write(`통과 ${name}\n`);
try {
  const before = await upto(false), after = await upto(true); await e.migrate(before); const root = await e.client();
  const close = (x: h.Batch, name: string) => h.tx(root, x, () => h.move(root, x.seller, name, x.batch, name === "PO-05" ? {} : { owner: x.user, event: { reason_code: "removed_from_home" } }));
  // 직전 판에서 만든 자료: 전달을 기다리는 차수, 전달된 차수, 열린 차수, 이월하고 닫은 차수.
  const failed = await h.batch(root, 2), sent = await h.batch(root, 1, { upto: "전달됨" }), opened = await h.batch(root, 1, { upto: "차수열림" }), tidy = await h.batch(root, 1, { upto: "검토대기" });
  await h.tx(root, tidy, async () => { await h.carry(root, tidy); await h.move(root, tidy.seller, "PO-05", tidy.batch); });
  const tables = ["purchase_orders", "po_lines", "po_assignments", "po_exclusions", "fulfillment_runs", "state_events", "delivery_attempts"];
  const facts = async () => { const all: Record<string, unknown[]> = {}; for (const x of tables) all[x] = (await root.query(`SELECT to_jsonb(t) r FROM ${x} t ORDER BY 1::text`)).rows; return all; };
  const functions = async () => (await root.query("SELECT proname,oid,proacl::text,proowner,proconfig::text,prosecdef,md5(prosrc) body FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid")).rows as Record<string, unknown>[];
  const schema = await dump(), first = await facts(), old = await functions();
  await e.migrate(after); assert.deepEqual(await facts(), first); const upgraded = await dump(); assert.notEqual(upgraded, schema);
  const now = await functions(); assert.deepEqual(now.filter(f => old.some(p => p.oid === f.oid && p.body !== f.body)).map(f => f.proname).sort(), ["so_self_assignment_guard", "so_self_list_guard"]); assert.deepEqual(now.filter(f => !old.some(p => p.oid === f.oid)).map(f => f.proname), ["so_closed_batch_guard"]);
  for (const f of old) assert.deepEqual({ ...now.find(p => p.oid === f.oid), body: null }, { ...f, body: null }, String(f.proname));
  ok("DU01 직전 판의 자료는 그대로이고 바뀐 함수는 두 개의 본문, 새 함수는 하나");

  assert.ifError((await dbmate(after, "rollback")).error); assert.equal(await dump(), schema, "되돌린 구조가 직전 판과 다름"); assert.deepEqual(await facts(), first); await e.migrate(after); assert.equal(await dump(), upgraded, "다시 올린 구조가 다름"); assert.deepEqual(await facts(), first);
  const app = await e.client("sellerorder_app"); await h.tx(app, failed, () => h.move(app, failed.seller, "PO-08", failed.batch)); await h.tx(app, failed, () => h.delivered(app, failed)); await h.tx(app, sent, () => h.move(app, sent.seller, "PO-12", sent.batch)); await h.tx(app, sent, () => h.move(app, sent.seller, "PO-14", sent.batch));
  h.rejected((await outcome(h.tx(app, opened, () => h.move(app, opened.seller, "PO-38", opened.batch, { owner: opened.user, event: { reason_code: "removed_from_home" } })))).error, "직전 판의 열린 차수를 남긴 채 닫기", { by: "so_closed_batch_guard" });
  ok("DU02 되돌리기와 다시 올리기의 구조와 자료가 같고, 직전 판의 차수를 이어서 보내고 다시 보냄");

  // 직전 판으로 돌아가 그때는 저장되던 어긋난 행을 만든다. 문서의 조회가 그 행을 세는지 본다.
  assert.ifError((await dbmate(after, "rollback")).error); await close(opened, "PO-38"); const kept = await h.batch(root, 2, { upto: "검토대기" }); await close(kept, "PO-05");
  const doc = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"), count = /<!-- sql:dispatch-freeze-preflight -->\n```sql\n([\s\S]*?)```/.exec(doc)?.[1]; assert(count, "DB.md §24.11의 조회를 찾지 못함");
  const seen = async (db: pg.Client = root) => { await db.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); const rows = (await db.query(count)).rows as h.Row[]; await db.query("COMMIT"); return rows.reduce<Record<string, number>>((n, r) => ({ ...n, [String(r.kind)]: (n[String(r.kind)] ?? 0) + 1 }), {}); };
  assert.deepEqual(await seen(), { open_line: 3, assignment: 3 }); const dirty = await facts();
  // dbmate는 WARNING을 보여 주지 않는다. 같은 SQL을 직접 돌려 알림을 받아 본다.
  const notices: string[] = [], listen = (n: { severity?: string | undefined; message?: string | undefined }) => { if (n.severity === "WARNING") notices.push(n.message ?? ""); }; root.on("notice", listen); await root.query("BEGIN"); await root.query((await readFile(new URL(mine, source), "utf8")).split("-- migrate:down")[0]!); await root.query("ROLLBACK"); root.off("notice", listen);
  assert.deepEqual(notices, ["T277-176: 취소된 차수에 남은 주문 3건, 배정 3건. DB.md §24.11"]); await e.migrate(after); assert.deepEqual(await facts(), dirty, "행을 고치지 않음");
  // 알림에 나온 주문은 적용한 뒤에도 다음 차수로 옮겨 푼다.
  for (const x of [opened, kept]) await h.tx(app, x, () => h.carry(app, x)); assert.deepEqual(await seen(), {});
  ok("DU03 취소된 차수에 남은 주문은 건수를 알리고 적용하며, 적용 뒤 이월로 0건이 됨");

  // 확정 없는 전송중은 적용을 멈춘다. 끝낸 뒤 다시 적용한다.
  assert.ifError((await dbmate(after, "rollback")).error); const loose = await h.batch(root, 1, { upto: "차수열림" }); await h.tx(root, loose, async () => { await h.move(root, loose.seller, "PO-01", loose.batch); await h.move(root, loose.seller, "PO-03", loose.batch); });
  assert.deepEqual(await seen(), { sending: 1 }); const plain = await dump(), stopped = await dbmate(after, "migrate"); assert((stopped.error as unknown as { stderr: string }).stderr.includes("발송 확정 없이 전송중인 차수 1건"), String(stopped.error)); assert.equal(await dump(), plain, "멈추면 적용된 것이 없음");
  await h.tx(root, loose, () => h.fail(root, loose)); await e.migrate(after); assert.equal(await dump(), upgraded); await h.tx(app, loose, async () => h.move(app, loose.seller, "PO-08", loose.batch, { set: { frozen_at: await h.now(app) } }));
  ok("DU04 확정 없는 전송중이 있으면 적용된 것 없이 멈추고, 실패로 끝낸 뒤 적용하면 확정과 함께 다시 보냄");
} finally { await e.close(); await rm(work, { recursive: true }); }
