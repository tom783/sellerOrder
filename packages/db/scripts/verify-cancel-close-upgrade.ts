import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { bench, begin, day, said, type C, type Order, type Refused } from "./cancel-close-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-171 직전 판에서 어긋난 자료가 있는 upgrade, 되돌리기와 거부, 겹친 적용(DB.md §29.8, §29.11). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const MINE = "20261226010000_cancel_close.sql", source = new URL("../migrations/", import.meta.url), execute = promisify(execFile), e = await environment("cancelcloseupgrade"), work = await mkdtemp(join(tmpdir(), "sellerorder-cancel-"));
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"), documented = (label: string) => { const found = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(found.length, 2, label); return found[1]!.split("\n```")[0]!; };
const upto = async (last: boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && (f < MINE || last && f === MINE))) await copyFile(new URL(f, source), join(dir, f)); return dir; };
const dump = async () => (await execute("pg_dump", ["--schema-only", "-d", e.target.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
try {
  const before = await upto(false), after = await upto(true); await e.migrate(before); const db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT"); const b = bench(db, app); await b.load();
  const functions = async () => new Map((await db.query("SELECT oid::text||' '||proname k,to_jsonb(p)-'prosrc' facts,prosrc FROM pg_proc p WHERE pronamespace='public'::regnamespace")).rows.map(r => [r.k as string, { facts: r.facts as object, prosrc: r.prosrc as string }]));
  const tables = ["order_items", "claims", "fulfillment_runs", "order_recipients", "state_events", "po_lines", "po_assignments"], rows = async () => { const all: Record<string, unknown[]> = {}; for (const t of tables) all[t] = (await db.query(`SELECT to_jsonb(x)-'claim_round' r FROM ${t} x ORDER BY id`)).rows; return all; };
  const rollback = () => outcome(execute("dbmate", ["--migrations-dir", after, "--no-dump-schema", "rollback"], { env: e.env })), text = (r: Awaited<ReturnType<typeof rollback>>) => { const x = r.error as Refused; return x ? `${x.stdout ?? ""}${x.stderr ?? ""}` : "됨"; };
  const step = (o: Order, k: string, d: number, ...names: string[]) => b.save(a, async c => { for (const n of names) await b.move(c, a, n.startsWith("ORD") ? o.run : k, n, day(d)); }), claim = (o: Order, d: number) => b.save(a, c => b.claim(c, a, o, day(d)));

  // 직전 판이 받던 어긋난 자료.
  const running = await b.make(a, "manual", "출고중지요청"), runningKey = await claim(running, 2); await step(running, runningKey, 3, "CAN-20", "CAN-05", "CAN-22");
  const seen = await b.make(a, "manual", "매칭필요"), seenKey = await claim(seen, 2); await b.save(a, async c => { await b.collect(c, seen.item, day(4), false); await b.move(c, a, seenKey, "CAN-01", day(2)); await b.move(c, a, seen.run, "ORD-34", day(2), {}, { terminal_time_source: "collection_confirmation" }); });
  const left = await b.make(a, "manual", "공급사불가"), leftKey = await claim(left, 2); await b.save(a, async c => { await b.collect(c, left.item, day(4), true); await b.move(c, a, left.run, "ORD-19", day(4)); });
  const blank = await b.make(a, "manual", "이행중단"); await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("UPDATE order_recipients SET mask_due_at=NULL WHERE order_item_id=$1", [blank.item]); await db.query("COMMIT");
  const ancient = await b.make(a, "manual", "발송처리완료", day(-9)), normal = await b.make(a, "manual", "이행중단"), sent = await b.make(a, "manual", "공급사불가");
  const find = async () => (await db.query(documented("find-cancel-mismatch"))).rows.map(r => `${r.why} ${r.order_item_id}`).sort(), odd = [`이행이 끝나지 않았는데 반송 처리로 닫힘 ${running.item}`, `확인한 시각 없이 수집 시각으로 끝남 ${seen.item}`, `이행중단인데 감지됨인 취소가 남음 ${left.item}`, `모두 끝났는데 가림 기한이 없음 ${blank.item}`, `주문보다 하루 넘게 일찍 끝남 ${ancient.item}`].sort();
  assert.deepEqual(await find(), odd); process.stdout.write(`통과 CU01 적용하기 전의 조회가 어긋난 행 ${odd.length}가지를 하나씩 찾고 정상 행은 찾지 않음\n`);

  // 다른 연결이 클레임을 쓰고 있으면 5초 뒤 실패하고 남는 것이 없다.
  const schema = await dump(), old = await functions(), had = await rows(); await begin(app, a); await app.query("UPDATE claims SET external_status_raw='쓰는 중' WHERE id=$1", [leftKey]);
  const busy = await outcome(e.migrate(after)); assert((busy.error as Refused)?.stderr?.includes("lock timeout"), said(busy.error as Refused)); await app.query("ROLLBACK"); assert.equal(await dump(), schema); assert.deepEqual(await functions(), old);
  await e.migrate(after); assert.deepEqual(await rows(), had); assert.deepEqual(await find(), odd); assert.deepEqual((await db.query("SELECT DISTINCT claim_round FROM claims")).rows, [{ claim_round: 1 }]);
  process.stdout.write("통과 CU02 쓰는 중이면 lock_timeout으로 실패하고 남는 것이 없음, 어긋난 자료가 있어도 적용되고 있던 행은 그대로, 회차는 모두 1\n");

  const now = await functions(), names = (m: Iterable<string>) => [...m].map(k => k.split(" ")[1]!).sort();
  assert.deepEqual(names([...now.keys()].filter(k => !old.has(k))), ["so_cancel_after_stop", "so_cancel_fulfillment_guard", "so_claim_round_guard", "so_original_run", "so_out_of_stock_suppliers", "so_replacement_supplier_check"]); assert.equal([...old.keys()].filter(k => !now.has(k)).length, 0);
  assert.deepEqual(names([...old].filter(([k, v]) => now.get(k)!.prosrc !== v.prosrc).map(([k]) => k)), ["so_purge_pii", "so_purge_record_primitive", "so_recipient_retention_guard", "so_refresh_order_retention", "so_run_supplier_guard", "so_stop_collection_basis", "so_transition_rules"]);
  for (const [k, v] of old) assert.deepEqual(now.get(k)!.facts, v.facts, k);
  const fresh = (await db.query("SELECT proname,proowner::regrole::text owner,proconfig,prosecdef,has_function_privilege('sellerorder_app',oid,'EXECUTE') app,has_function_privilege('public',oid,'EXECUTE') pub FROM pg_proc WHERE oid::text=ANY($1) ORDER BY proname", [[...now.keys()].filter(k => !old.has(k)).map(k => k.split(" ")[0])])).rows; for (const f of fresh) assert.deepEqual([f.owner, f.proconfig, f.app, f.pub, f.prosecdef], ["sellerorder_owner", ["search_path=pg_catalog, public, pg_temp"], false, false, f.proname.endsWith("_guard")], f.proname);
  process.stdout.write("통과 CU03 바꾼 함수 7개의 oid·소유자·권한·보안·설정이 그대로, 새 함수 6개는 소유자만 실행\n");

  // 어긋난 행의 다른 열은 전처럼 바꿀 수 있다. 감지됨이 남은 이행중단은 다음 계산부터 이행중단의 30일이 된다.
  for (const k of [runningKey, leftKey]) await b.save(a, c => c.query("UPDATE claims SET external_status_raw='다시 읽음' WHERE id=$1", [k])); assert.equal((await b.facts(left)).mask_due_at.toISOString(), day(34).toISOString());
  await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("UPDATE claims SET external_status_raw='합성' WHERE id=ANY($1)", [[runningKey, leftKey]]); await db.query("COMMIT");

  // 이 판에서도 전부터 되던 저장만 있으면 되돌아가고, 다시 올리면 같다.
  const upgraded = await dump(), kept = await rows(); assert.equal(text(await rollback()), "됨"); assert.equal(await dump(), schema); assert.deepEqual(await functions(), old); assert.deepEqual(await rows(), kept); await e.migrate(after); assert.equal(await dump(), upgraded); const again = await functions(); for (const [k, v] of old) { assert.equal(again.get(k)!.prosrc, now.get(k)!.prosrc); assert.deepEqual(again.get(k)!.facts, v.facts); }
  process.stdout.write("통과 CU04 되돌리면 구조와 함수 본문이 직전 판과 글자까지 같고 자료가 그대로, 다시 올리면 처음과 같음\n");

  // 새 전이의 사건이나 2회차가 있으면 거부하고 아무것도 바꾸지 않는다.
  await b.load(); const refuse = async (label: string, run: (c: C) => Promise<unknown>, undo: () => Promise<unknown>, message: string) => { await b.save(a, run); const was = await rows(), r = text(await rollback()); assert(r.includes(message) && r.includes("55000"), `${label}: ${r}`); assert.equal(await dump(), upgraded); assert.deepEqual(await rows(), was); await undo(); };
  const scrub = async (item: string) => { await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("DELETE FROM state_events WHERE claim_id IN (SELECT id FROM claims WHERE order_item_id=$1)", [item]); await db.query("DELETE FROM claims WHERE order_item_id=$1", [item]); await db.query("COMMIT"); }, used = "새 취소 전이로 저장한 사건이 있어 되돌릴 수 없음";
  const done = await b.make(a, "manual", "발송처리완료"), invoice = { "ORD-43": await b.make(a, "manual", "반영확인필요"), "ORD-44": await b.make(a, "manual", "송장오류") } as Record<string, Order>;
  for (const [t, o, path] of [["CAN-38", done, ["CAN-42", "CAN-38"]], ["CAN-39", sent, ["CAN-39"]], ["CAN-42", done, ["CAN-42"]], ["CAN-43", normal, ["CAN-43"]], ["CAN-44", normal, ["CAN-44"]]] as [string, Order, string[]][]) await refuse(t, async c => { const k = await b.claim(c, a, o, day(5)); for (const n of path) await b.move(c, a, k, n, day(5)); }, () => scrub(o.item), used);
  await refuse("2회차", async c => { const k = await b.claim(c, a, done, day(5), { external_claim_key: "K" }); await b.move(c, a, k, "CAN-17", day(6)); await b.claim(c, a, done, day(7), { external_claim_key: "K", claim_round: 2 }); }, () => scrub(done.item), "같은 번호의 둘째 취소가 있어 되돌릴 수 없음");
  await refuse("CAN-40과 ORD-19", async c => { const k = await b.claim(c, a, sent, day(5)); await b.collect(c, sent.item, day(5), true); await b.move(c, a, k, "CAN-40", day(5)); await b.move(c, a, sent.run, "ORD-19", day(5)); }, () => Promise.resolve(), used); await scrub(sent.item);
  for (const t of ["ORD-43", "ORD-44"]) { const o = invoice[t]!; await refuse(t, async c => { const k = await b.claim(c, a, o, day(5)); await b.move(c, a, k, "CAN-42", day(5)); await b.move(c, a, o.run, t, day(5)); }, async () => { await scrub(o.item); await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("DELETE FROM state_events WHERE fulfillment_id=$1 AND transition_id=$2", [o.run, `TRN-${t}`]); await db.query("COMMIT"); }, used); }
  assert.equal(text(await rollback()), "됨"); assert.equal(await dump(), schema);
  process.stdout.write("통과 CU05 새 전이 8개의 사건이나 2회차가 하나라도 있으면 55000으로 거부하고 그대로, 모두 없으면 되돌아감\n");
} finally { await e.close(); await rm(work, { recursive: true }); }
