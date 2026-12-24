import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { flush, id, insert } from "./g11-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";

// T277-157 직전 판의 자료가 있는 upgrade, 되돌리기와 다시 올리기, 되돌리기 거부(DB.md §23.12). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const mine = "20261224080000_manual_handoff.sql", source = new URL("../migrations/", import.meta.url), execute = promisify(execFile);
const e = await environment("handoffupgrade"), work = await mkdtemp(join(tmpdir(), "sellerorder-handoff-")), dirs: string[] = [];
const upto = async (last: boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && (f < mine || last && f === mine))) await copyFile(new URL(f, source), join(dir, f)); dirs.push(dir); return dir; };
const dump = async () => (await execute("pg_dump", ["--schema-only", "-d", e.target.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const rollback = (dir: string) => outcome(execute("dbmate", ["--migrations-dir", dir, "--no-dump-schema", "rollback"], { env: e.env }));
const ok = (name: string) => process.stdout.write(`통과 ${name}\n`);
try {
  const before = await upto(false), after = await upto(true); await e.migrate(before); const root = await e.client();
  // 직전 판에서 만든 자료: 전달을 기다리는 차수, 판매자가 전하고 확인까지 끝난 차수, 열린 차수.
  const failed = await h.batch(root, 2), opened = await h.batch(root, 1, { upto: "차수열림" }), old = await h.batch(root, 2);
  const mark = await h.tx(root, old, async () => { await h.lock(root, old); const at = await h.now(root), ev = id(), attempt = await insert(root, "delivery_attempts", { seller_id: old.seller, batch_id: old.batch, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: old.user, confirmed_at: at });
    await h.move(root, old.seller, "PO-17", old.batch, { owner: old.user, at, eventId: ev, set: { delivered_at: at, delivery_evidence_event_id: ev, delivery_attempt_id: attempt } }); for (const i of old.items) await h.move(root, old.seller, "ORD-08", i.run, { at }); return attempt; });
  await h.tx(root, old, async () => { for (const i of old.items) await h.confirm(root, old, i); const at = await h.now(root); await h.move(root, old.seller, "PO-11", old.batch, { at, set: { confirmed_at: at } }); });
  const tables = ["purchase_orders", "po_lines", "po_assignments", "fulfillment_runs", "state_events", "delivery_attempts", "supplier_replies", "file_assets", "claims"], added: Record<string, string[]> = { fulfillment_runs: ["confirmation_wait_until"], delivery_attempts: ["mark_event_id", "handoff_file_id"] };
  const facts = async (without = false) => Object.fromEntries(await Promise.all(tables.map(async x => [x, (await root.query(`SELECT to_jsonb(t)${without ? (added[x] ?? []).map(c => `-'${c}'`).join("") : ""} r FROM ${x} t ORDER BY 1::text`)).rows])));
  const functions = async () => (await root.query("SELECT proname,oid,proacl::text,proowner,proconfig::text,prosecdef,md5(prosrc) body FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid")).rows as Record<string, unknown>[];
  const first = await facts(), schema = await dump(), functionsBefore = await functions();
  await e.migrate(after); assert.deepEqual(await facts(true), first); assert.deepEqual(await h.one(root, "SELECT mark_event_id m,handoff_file_id f FROM delivery_attempts WHERE id=$1", [mark]), { m: null, f: null }); const upgraded = await dump(); assert.notEqual(upgraded, schema);
  const changed = (await functions()).filter(f => functionsBefore.some(p => p.oid === f.oid && p.body !== f.body)).map(f => f.proname).sort(); assert.deepEqual(changed, ["so_batch_facts", "so_read_deadline_event", "so_template_binding_guard", "so_transition_rules"]);
  for (const f of functionsBefore) { const now = (await functions()).find(p => p.oid === f.oid); assert.deepEqual({ ...now, body: null }, { ...f, body: null }, String(f.proname)); }
  ok("HU01 직전 판의 자료는 그대로, 옛 전달 기록의 새 열은 NULL, 바뀐 함수는 네 개의 본문뿐");

  // 되돌리기 거부의 조건을 하나씩만 심는다. 심은 것은 transaction과 함께 되돌린다.
  const down = (await readFile(new URL(mine, source), "utf8")).split("-- migrate:down\n")[1]!, transitions = ["PO-33", "PO-34", "PO-35", "PO-36", "PO-37", "PO-38", "PO-39", "PO-40", "CAN-32", "CAN-33", "CAN-34", "CAN-35", "CAN-36", "CAN-37"];
  const attempt = async (plant?: (db: pg.Client) => Promise<unknown>) => { await root.query("BEGIN"); if (plant) { await root.query("SET LOCAL session_replication_role=replica"); await plant(root); await root.query("SET LOCAL session_replication_role=origin"); } const r = await outcome(root.query(down)); await root.query("ROLLBACK"); return r.error; };
  assert.equal(await attempt(), undefined, "직전 판의 자료만 있으면 되돌릴 수 있음");
  const event = (name: string) => async (db: pg.Client) => { const rule = await h.one(db, "SELECT * FROM so_transition_rules() WHERE transition_id=$1", [`TRN-${name}`]); const batch = rule.domain === "batch"; await insert(db, "state_events", { seller_id: failed.seller, domain: rule.domain, [batch ? "batch_id" : "claim_id"]: batch ? failed.batch : id(), transition_id: rule.transition_id, from_state: rule.from_state, to_state: rule.to_state, actor_type: "system", occurred_at: await h.now(db), policy_revision: "T277-157", correlation_id: id(), aggregate_version: 99 }); };
  const planted: [string, (db: pg.Client) => Promise<unknown>][] = [
    ["판", db => insert(db, "batch_handoff_files", { seller_id: failed.seller, batch_id: failed.batch, file_no: 1, asset_id: id() })],
    ["받은 기록", db => insert(db, "batch_handoff_downloads", { seller_id: failed.seller, batch_id: failed.batch, file_id: id(), downloaded_by: failed.user })],
    ["새 열이 찬 전달함 기록", async db => insert(db, "delivery_attempts", { seller_id: failed.seller, batch_id: failed.batch, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: failed.user, confirmed_at: await h.now(db), mark_event_id: id(), handoff_file_id: id() })],
    ["다음 발주 시각", db => db.query("UPDATE fulfillment_runs SET state='발주전송됨',confirmation_wait_until=clock_timestamp() WHERE id=$1", [failed.items[0]!.run])],
    ["회신 없는 줄이 있는 확인완료", db => db.query("UPDATE purchase_orders SET confirmed_at=clock_timestamp() WHERE id=$1", [failed.batch])],
    ...transitions.map(name => [`TRN-${name} 사건`, event(name)] as [string, (db: pg.Client) => Promise<unknown>])];
  for (const [name, plant] of planted) { const error = await attempt(plant); assert.equal(error?.code, "55000", `${name}: ${error?.code} ${error?.message}`); assert(error.message.includes("되돌릴 수 없음"), name); }
  ok(`HU02 되돌리기 거부 ${planted.length}가지를 하나씩 확인(55000)`);

  const undone = await rollback(after); assert.ifError(undone.error); assert.equal(await dump(), schema, "되돌린 뒤 구조가 직전 판과 다름"); assert.deepEqual(await facts(), first);
  await e.migrate(after); assert.equal(await dump(), upgraded, "다시 올린 구조가 다름"); assert.deepEqual(await facts(true), first);
  ok("HU03 자료를 둔 채 되돌리기와 다시 올리기. 구조와 자료가 같음");

  // 직전 판에서 만든 차수가 새 흐름을 그대로 탄다. 확인까지 끝난 옛 차수의 다른 UPDATE도 통과한다.
  const app = await e.client("sellerorder_app"); await h.tx(app, failed, () => h.download(app, failed)); await h.tx(app, failed, () => h.detect(app, failed, failed.items[0]!.item)); await h.tx(app, failed, () => h.notYet(app, failed)); await h.tx(app, failed, () => h.download(app, failed)); await h.tx(app, failed, () => h.mark(app, failed));
  await h.tx(app, opened, () => h.move(app, opened.seller, "PO-38", opened.batch, { owner: opened.user, event: { reason_code: "removed_from_home" } }));
  await root.query("BEGIN"); await templateContext(root, old, "sellerorder_owner"); await root.query("UPDATE purchase_orders SET updated_at=clock_timestamp() WHERE id=$1", [old.batch]); await flush(root); await root.query("COMMIT");
  const refused = await rollback(after); assert(refused.error); assert((refused.error as unknown as { stderr: string }).stderr.includes("되돌릴 수 없음"), String(refused.error)); assert.equal(Number((await h.one(root, "SELECT count(*) n FROM batch_handoff_files")).n), 2); assert.equal(await dump(), upgraded);
  ok("HU04 직전 판의 차수가 새 흐름을 타고, 그 뒤 dbmate 되돌리기는 거부되며 자료가 남음");
} finally { await e.close(); await rm(work, { recursive: true }); }
