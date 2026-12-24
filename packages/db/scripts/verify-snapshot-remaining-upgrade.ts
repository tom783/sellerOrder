import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { environment, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import * as r from "./snapshot-remaining-fixture.ts";
import { futureTimes } from "./snapshot-remaining-query.ts";

// T277-194 직전 판의 빈틈과 자료가 있는 upgrade, 되돌리기와 다시 올리기(DB.md §24.12). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const mine = "20261224110000_snapshot_remaining.sql", source = new URL("../migrations/", import.meta.url), execute = promisify(execFile);
const e = await environment("remainingupgrade"), work = await mkdtemp(join(tmpdir(), "sellerorder-remaining-"));
const upto = async (last: boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && (f < mine || last && f === mine))) await copyFile(new URL(f, source), join(dir, f)); return dir; };
const dump = async () => (await execute("pg_dump", ["--schema-only", "-d", e.target.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const rollback = (dir: string) => execute("dbmate", ["--migrations-dir", dir, "--no-dump-schema", "rollback"], { env: e.env });
const ok = (name: string) => process.stdout.write(`통과 ${name}\n`);
try {
  const before = await upto(false), after = await upto(true); await e.migrate(before); const root = await e.client(), app = await e.client("sellerorder_app");
  const change: [string, string][] = [["비우기", "NULL"], ["앞당기기", "ended_at-interval '1 microsecond'"], ["늦추기", "ended_at+interval '1 microsecond'"]];
  const edit = (x: h.Batch, to: string) => outcome(h.tx(app, x, () => app.query(`UPDATE po_lines SET ended_at=${to} WHERE id=$1`, [x.items[0]!.line])));
  const closed = async () => { const x = await h.batch(root, 1); await h.tx(app, x, async () => { await h.release(app, x, x.items[0]!); await h.move(app, x.seller, "PO-39", x.batch, { owner: x.user, event: { reason_code: "removed_from_home" } }); }); return x; };
  const left = async (x: h.Batch) => (await h.one(root, "SELECT cardinality(so_handoff_open_items($1,$2)) n", [x.seller, x.batch])).n as number;

  // SU01 직전 판에서는 저장된다. 확정 전 차수와 취소된 차수(R357)에서 본다.
  for (const [label, build] of [["확정 전", async () => { const x = await h.batch(root, 1, { upto: "차수열림" }); await h.tx(app, x, () => h.release(app, x, x.items[0]!)); return x; }], ["취소됨", closed]] as [string, () => Promise<h.Batch>][])
    for (const [name, to] of change) { const x = await build(); assert.equal(await left(x), 0); assert.ifError((await edit(x, to)).error); assert.equal(await left(x), name === "비우기" ? 1 : 0, `${label} ${name}`); }
  ok("SU01 직전 판에서는 끝난 줄을 비우고 앞당기고 늦추는 것이 저장되고, 취소된 차수에 남은 줄이 다시 생김");
  // 처음 끝내는 시각. 전달과 같거나 앞, 미래, 보내는 중에 겹친 종료. 이 판을 올린 뒤에는 모두 23514다.
  const second = await e.client("sellerorder_app"), firsts: [string, string][] = [["전달보다 앞", "delivered_at-interval '1 microsecond'"], ["전달과 같음", "delivered_at"], ["-infinity", "'-infinity'::timestamptz"], ["2099년", "'2099-01-01Z'::timestamptz"], ["infinity", "'infinity'::timestamptz"]];
  const finish = async (to: string) => { const x = await h.batch(root, 2, { upto: "전달됨" }); return { x, got: await outcome(h.tx(app, x, () => app.query(`UPDATE po_lines SET ended_at=(SELECT ${to} FROM purchase_orders WHERE id=batch_id) WHERE id=$1`, [x.items[0]!.line]))) }; };
  const sentToday = (x: h.Batch) => h.tx(root, x, async () => { await root.query("SET LOCAL ROLE sellerorder_owner"); return (await r.original(root, x.seller))["합계"]![1]; });
  const overlapped = async () => { const x = await h.batch(root, 2, { upto: "전송중" }), got = await r.overlap(e.control, app, second, x); return { x, got, sent: await sentToday(x) }; };
  for (const [name, to] of firsts) { const { x, got } = await finish(to); assert.ifError(got.error); assert.equal(await sentToday(x), name === "2099년" || name === "infinity" ? 2 : 1, name); }
  { const { got, sent } = await overlapped(); assert.ifError(got.error); assert.equal(sent, 1, "보낸 2건이 1건이 됨"); }
  ok("SU01 직전 판에서는 처음 끝내는 시각이 전달보다 앞이거나 미래여도 저장되고, 보내는 중에 겹치면 보낸 2건이 1건이 됨");

  // 처음부터 미래에 끝난 줄도 저장되고, 확정해 전달하면 보내지 않은 줄까지 보낸 주문으로 센다.
  const born = async (when: string) => { const x = await h.batch(root, 2, { upto: "차수열림" }), k = x.items[1]!; await h.tx(app, x, () => h.release(app, x, k)); return { x, got: await outcome(h.tx(app, x, async () => r.endedLine(app, x, k, when === "hour" ? (await h.one(app, "SELECT (clock_timestamp()+interval '1 hour')::text t")).t as string : when))) }; };
  const beyond = ["hour", "2099-01-01Z", "infinity"];
  for (const when of beyond) { const { x, got } = await born(when); assert.ifError(got.error); await h.tx(app, x, async () => r.freeze(app, x, await h.now(app))); await h.tx(app, x, () => h.delivered(app, x)); assert.equal(await sentToday(x), 2, `보낸 1건이 2건이 됨: ${when}`); }
  ok("SU01 직전 판에서는 처음부터 미래에 끝난 줄이 저장되고, 확정해 전달하면 보낸 1건이 2건이 됨");
  // 미래의 전달도 저장된다. 적용하기 전에 세는 조회가 이런 행을 찾는다.
  const ahead = async (when: string) => { const x = await h.batch(root, 1, { upto: "전송중" }); return outcome(h.tx(app, x, async () => r.forced(app, x, when === "now" ? (await h.one(app, "SELECT (clock_timestamp()+interval '1 hour')::text t")).t as string : when))); };
  assert.deepEqual(await h.one(root, futureTimes), { future_deliveries: "0", future_line_ends: "5" }); for (const when of ["now", "2099-01-01Z", "infinity"]) assert.ifError((await ahead(when)).error); await root.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); assert.deepEqual(await h.one(root, futureTimes), { future_deliveries: "3", future_line_ends: "5" }, "owner로 셈"); await root.query("COMMIT");
  ok("SU01 직전 판에서는 미래의 전달이 저장되고, owner로 돌린 적용 전 조회가 미래의 전달과 미래에 끝난 줄을 셈");

  // SU02 자료가 있는 upgrade. 되살려졌던 줄과 옛 스냅샷을 그대로 둔다.
  const x = await h.batch(root, 2), y = await closed(); await h.tx(root, x, async () => { const home = await r.root(root, x); await r.fill(root, x, home); }, "REPEATABLE READ");
  const home = (await h.one(root, "SELECT id FROM read_snapshots WHERE seller_id=$1 AND kind='home'", [x.seller])).id as string;
  const tables = ["purchase_orders", "po_lines", "po_assignments", "po_exclusions", "fulfillment_runs", "state_events", "delivery_attempts", "read_snapshots", "read_snapshot_dispatches", "read_snapshot_dispatch_items"];
  const facts = async () => { const all: Record<string, unknown[]> = {}; for (const t of tables) all[t] = (await root.query(`SELECT to_jsonb(t)-'remaining' r FROM ${t} t ORDER BY 1::text`)).rows; return all; };
  const functions = async () => (await root.query("SELECT proname,oid,proacl::text,proowner,proconfig::text,prosecdef,md5(prosrc) body FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid")).rows as Record<string, unknown>[];
  const schema = await dump(), first = await facts(), old = await functions(); assert(first.read_snapshot_dispatch_items!.length === 2);
  await e.migrate(after); assert.deepEqual(await facts(), first); const upgraded = await dump(); assert.notEqual(upgraded, schema);
  const now = await functions(); assert.deepEqual(now.filter(f => old.some(p => p.oid === f.oid)), old, "기존 함수는 그대로"); assert.deepEqual(now.filter(f => !old.some(p => p.oid === f.oid)).map(f => f.proname), ["so_line_end_guard", "so_line_end_time", "so_batch_delivery_time", "so_read_snapshot_remaining"]);
  const unknown = async () => { assert.equal((await h.one(root, "SELECT count(*)::int n FROM read_snapshot_dispatch_items WHERE remaining IS NULL")).n, 2); assert.deepEqual(await h.tx(app, x, () => r.counts(app, x.seller, home)), { [x.batch]: [null, 0], "합계": [null, 0] }); };
  await unknown(); for (const [name, to] of change) h.rejected((await edit(y, to)).error, name, { by: "so_line_end_guard" });
  for (const [name, to] of firsts) h.rejected((await finish(to)).got.error, name, { by: "so_line_end_time" }); for (const when of ["now", "2099-01-01Z", "infinity"]) h.rejected((await ahead(when)).error, when, { by: "so_batch_delivery_time" }); for (const when of beyond) h.rejected((await born(when)).got.error, `처음부터 끝난 줄 ${when}`, { by: "so_line_end_time", message: "지금보다 뒤일 수 없음" }); { const { got, sent } = await overlapped(); h.rejected(got.error, "겹친 종료", { by: "so_line_end_time" }); assert.equal(sent, 2); }
  assert.deepEqual((await r.save(root, x)).stored, { [x.batch]: [2, 0], "합계": [2, 0] });
  ok("SU02 자료와 기존 함수는 그대로이고 새 함수는 넷. 옛 스냅샷의 남은 수는 0이 아니라 모름이고, 새 스냅샷은 채워지며, 끝난 줄은 23514");

  // SU03 되돌리기와 다시 올리기. 새 판에서 만든 스냅샷이 있어도 된다.
  const filled = await facts(); await rollback(after); assert.equal(await dump(), schema, "되돌린 구조가 직전 판과 다름"); assert.deepEqual(await facts(), filled); assert.ifError((await edit(y, "NULL")).error); assert.equal(await left(y), 1, "되돌리면 빈틈이 다시 열림");
  const reopened = await facts(); await e.migrate(after); assert.equal(await dump(), upgraded, "다시 올린 구조가 다름"); assert.deepEqual(await facts(), reopened); assert.equal((await h.one(root, "SELECT count(*)::int n FROM read_snapshot_dispatch_items WHERE remaining IS NOT NULL")).n, 0, "다시 올려도 옛 행은 채우지 않음");
  await h.tx(app, y, () => app.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1 AND ended_at IS NULL", [y.items[0]!.line])); h.rejected((await edit(y, "NULL")).error, "다시 끝낸 줄", { by: "so_line_end_guard" });
  ok("SU03 되돌리기와 다시 올리기의 구조와 자료가 같고, 되살려져 있던 줄은 적용 뒤에도 끝낼 수 있으며 그 뒤 고정됨");
} finally { await e.close(); await rm(work, { recursive: true }); }
