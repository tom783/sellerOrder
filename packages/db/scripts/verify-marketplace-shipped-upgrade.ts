import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { begin, bench, day, said, type Refused } from "./cancel-close-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { shipped, talk } from "./marketplace-shipped-fixture.ts";
import { sender } from "./send-result-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-242 직전 판의 자료가 있는 upgrade와 되돌리기(DB.md §36.8). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const MINE = "20261230010000_marketplace_shipped.sql", source = new URL("../migrations/", import.meta.url), execute = promisify(execFile), work = await mkdtemp(join(tmpdir(), "sellerorder-shipped-"));
const preflight = /<!-- sql:marketplace-shipped-preflight -->\n```sql\n([\s\S]*?)```/.exec(await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"))?.[1]; assert(preflight, "문서의 적용 전 조회");
const upto = async (mine: boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && (f < MINE || mine && f === MINE))) await copyFile(new URL(f, source), join(dir, f)); return dir; };
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const [before, after] = [await upto(false), await upto(true)], e = await environment("shippedupgrade"), empty = await environment("shippedempty");
const back = async () => (await outcome(execute("dbmate", ["--migrations-dir", after, "--no-dump-schema", "rollback"], { env: e.env }))).error as Refused, words = (x: Refused) => `${x?.stdout ?? ""}${x?.stderr ?? ""}${x?.message ?? ""}`;
try {
  await Promise.all([e.migrate(before), empty.migrate(after)]); const old = await dump(e.target), db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT"); const b = bench(db, app); await b.load(); const t = sender(db, b, a), m = shipped(b, a);
  const functions = async () => new Map((await db.query("SELECT oid::text||' '||proname k,to_jsonb(p)-'prosrc' facts,prosrc FROM pg_proc p WHERE pronamespace='public'::regnamespace")).rows.map(r => [r.k as string, { facts: r.facts as object, prosrc: r.prosrc as string }]));
  const NEW = ["marketplace_dispatched_at", "marketplace_close_basis", "last_unshipped_at", "undispatched_read_at", "recipient_not_collected"], tables = ["order_items", "order_recipients", "claims", "fulfillment_runs", "shipments", "tracking_reservations", "purchase_orders", "po_lines", "state_events"];
  // 행이 다시 쓰이지 않았는지는 xmin으로 본다.
  const rows = async () => { const all: Record<string, unknown[]> = {}; for (const x of tables) all[x] = (await db.query(`SELECT (to_jsonb(x)-$1::text[])||jsonb_build_object('xmin',x.xmin::text) r FROM ${x} x ORDER BY to_jsonb(x)::text`, [NEW])).rows.map(r => JSON.stringify(r.r)).sort(); return all; };
  const find = async () => (await db.query(preflight)).rows.map(r => `${r.why} ${r.order_item_id}`).sort();

  // 직전 판의 자료: 상태마다 하나, 우리 송장과 예약이 있는 주문, 보내기 전 발주서에 다시 실린 끝난 주문, 출처가 판매처인데 넣은 사람이 있는 송장.
  const waiting = await b.make(a, "manual", "발주대기"), sent = await b.make(a, "manual", "발주전송됨"), tracked = await b.make(a, "manual", "송장수령"), done = await b.make(a, "manual", "발송처리완료"), masked = await b.make(a, "manual", "발송 뒤 가림"), held = await b.make(a, "trade_link", "발주보류"), stuck = await b.make(a, "manual", "발송처리완료"), wrong = await b.make(a, "manual", "발송처리완료");
  await b.save(a, m.ours(tracked, "A-1")); const again = await b.save(a, async c => { await b.free(c, stuck); return b.place(c, a, stuck, "manual", stuck.supplier); }); await b.save(a, c => b.move(c, a, again.batch, "PO-01", day(2)));
  await t.plant("UPDATE shipments SET source='marketplace' WHERE fulfillment_id=$1", [wrong.run]);
  assert.deepEqual(await find(), [`보내기 전에 끝난 주문의 줄이 남음 ${stuck.item}`, `판매처 송장에 넣은 사람이 있음 ${wrong.item}`].sort()); const had = await functions();
  { const r = (await outcome(e.migrate(after))).error as Refused; assert.match(words(r), /shipments_marketplace_submitter/); assert.equal(await dump(e.target), old); }
  await t.plant("UPDATE shipments SET source='manual' WHERE fulfillment_id=$1", [wrong.run]); assert.deepEqual(await find(), [`보내기 전에 끝난 주문의 줄이 남음 ${stuck.item}`]);
  process.stdout.write("통과 MU01 적용 전의 조회가 어긋난 행 둘만 찾고, 넣은 사람이 있는 판매처 송장이 있으면 적용이 멈추고 남는 것이 없음\n");

  const was = await rows(); await begin(app, a); await app.query("UPDATE order_items SET updated_at=updated_at WHERE id=$1", [waiting.item]);
  { const from = performance.now(), r = (await outcome(e.migrate(after))).error as Refused, took = performance.now() - from; await app.query("ROLLBACK"); assert.match(words(r), /lock timeout/); assert(took > 4500 && took < 15000, `${took}ms`); assert.equal(await dump(e.target), old); }
  await e.migrate(after); const now = await dump(e.target); assert.equal(now, await dump(empty.target), "빈 DB와 올린 DB의 구조"); assert.deepEqual(await rows(), was, "있던 행"); assert.equal((await db.query("SELECT 1 FROM order_items WHERE recipient_not_collected OR last_unshipped_at IS NOT NULL OR undispatched_read_at IS NOT NULL")).rowCount, 0);
  process.stdout.write("통과 MU02 쓰는 중이면 5초 뒤 실패하고 남는 것이 없음. 올린 DB의 구조가 빈 DB와 같고 있던 행을 다시 쓰지 않음\n");

  const have = await functions(), names = (x: Iterable<string>) => [...x].map(k => k.split(" ")[1]!).sort(), added = [...have.keys()].filter(k => !had.has(k)); assert.equal([...had.keys()].filter(k => !have.has(k)).length, 0);
  assert.deepEqual(names(added), ["so_handoff_dispatch_asked", "so_handoff_removed_by_dispatch", "so_marketplace_dispatch_guard", "so_marketplace_fact_guard", "so_marketplace_shipment_guard", "so_recipient_not_collected_guard", "so_release_replaced_tracking"]);
  assert.deepEqual(names([...had].filter(([k, v]) => have.get(k)!.prosrc !== v.prosrc).map(([k]) => k)), ["so_handoff_event_guard", "so_handoff_file_valid", "so_handoff_item_removed", "so_run_left_sent", "so_send_result_guard", "so_send_start_guard", "so_terminal_integrity", "so_terminal_integrity_trigger", "so_transition_rules"]);
  for (const [k, v] of had) assert.deepEqual(have.get(k)!.facts, v.facts, k);
  for (const f of (await db.query("SELECT proname,proowner::regrole::text owner,proconfig,has_function_privilege('sellerorder_app',oid,'EXECUTE') app,has_function_privilege('public',oid,'EXECUTE') pub FROM pg_proc WHERE oid::text=ANY($1)", [added.map(k => k.split(" ")[0])])).rows) assert.deepEqual([f.owner, f.proconfig, f.app, f.pub], ["sellerorder_owner", ["search_path=pg_catalog, public, pg_temp"], f.proname === "so_handoff_dispatch_asked", false], f.proname);
  // 앞 판의 주문을 이어서 저장한다. 하나도 새 값을 남기지 않게 되돌린다.
  await b.load(); const fine = async (label: string, run: Parameters<typeof b.attempt>[1]) => assert.equal(said(await b.attempt(a, run)), "저장됨", label);
  await fine("발주대기", m.end(waiting, 51)); await fine("발주전송됨", m.all(m.end(sent, 53), m.note(sent, 60))); await fine("보류", m.end(held, 52)); await fine("송장수령을 판매처 송장으로", m.all(m.end(tracked, 58), m.track(tracked, "M-1"))); await fine("우리가 올려 끝낸 주문의 판매처 송장", m.track(done, "M-2"));
  const press = await b.attempt(a, m.note(masked, 62, { at: day(41) })); assert.equal(said(press), `23514 ${talk.press}`, "앞 판에서 우리가 올려 끝낸 주문");
  const start: Parameters<typeof b.attempt>[1] = c => b.move(c, a, again.batch, "PO-03", day(2), { frozen_at: day(2) }); assert.equal(said(await b.attempt(a, start)), `23514 ${talk.start}`); await fine("줄을 끝내면 빈 발주서가 닫힘", m.all(c => b.free(c, stuck), c => b.move(c, a, again.batch, "PO-15", day(2))));
  process.stdout.write("통과 MU03 바꾼 함수 9개의 oid·소유자·권한·설정이 그대로이고 새 함수 7개 가운데 물음의 판정만 앱이 실행. 앞 판의 주문을 이어서 끝냄\n");

  assert.equal(await back(), undefined); assert.equal(await dump(e.target), old, "되돌린 구조"); assert.deepEqual(await rows(), was); for (const [k, v] of await functions()) assert.deepEqual(v, had.get(k), k); await e.migrate(after); assert.equal(await dump(e.target), now); assert.deepEqual(await rows(), was);
  // 새로 저장한 것이 하나라도 있으면 내리지 않는다. 하나씩 심고 지운다.
  const plants: [string, string, unknown[], string, unknown[]][] = [...Array(14)].map((_, n) => { const name = `TRN-ORD-${49 + n}`, r = b.rules.get(name)!; return [name, "INSERT INTO state_events(seller_id,domain,fulfillment_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,'fulfillment',$2,$3,$4,$5,900,'system',clock_timestamp(),'T277-242',gen_random_uuid())", [a.seller, waiting.run, name, r.from_state, r.to_state], "DELETE FROM state_events WHERE aggregate_version=900", []]; });
  plants.push(["판매처 송장", "UPDATE shipments SET source='marketplace',submitted_by=NULL WHERE fulfillment_id=$1", [done.run], "UPDATE shipments SET source='manual',submitted_by=$2 WHERE fulfillment_id=$1", [done.run, a.user]], ["발송 시각", "UPDATE fulfillment_runs SET marketplace_dispatched_at=dispatched_confirmed_at WHERE id=$1", [done.run], "UPDATE fulfillment_runs SET marketplace_dispatched_at=NULL WHERE id=$1", [done.run]], ["발송 전 확인 시각", "UPDATE order_items SET last_unshipped_at=clock_timestamp() WHERE id=$1", [waiting.item], "UPDATE order_items SET last_unshipped_at=NULL WHERE id=$1", [waiting.item]], ["발송되지 않은 것으로 읽은 시각", "UPDATE order_items SET undispatched_read_at=clock_timestamp() WHERE id=$1", [waiting.item], "UPDATE order_items SET undispatched_read_at=NULL WHERE id=$1", [waiting.item]]);
  for (const [name, put, args, undo, more] of plants) { await t.plant(put, args); assert.match(words(await back()), /되돌릴 수 없음/, name); await t.plant(undo, more); } assert.equal(await dump(e.target), now); assert.equal(await back(), undefined); assert.equal(await dump(e.target), old);
  process.stdout.write(`통과 MU04 내렸다 다시 올려도 구조와 행이 같고, 새로 저장한 것 ${plants.length}가지는 하나만 있어도 내리지 않음\n`);
} finally { await e.close(); await empty.close(); await rm(work, { recursive: true, force: true }); }
