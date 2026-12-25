import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { bench, begin, day, said, type C, type Refused, type Run } from "./cancel-close-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { attempt, begin as open, claimTask, home, orderTask, shop, type Row } from "./home-snapshot-facts-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-286 자료가 있는 앞 판에서 올리기, 되돌리기와 거부, 겹친 적용(DB.md §23.13, §30.11). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const MINE = ["20261228010000_late_delivery.sql", "20261228020000_home_followup_facts.sql", "20261228020100_home_followup_validate.sql"] as const, source = new URL("../migrations/", import.meta.url), execute = promisify(execFile), ok = (label: string) => process.stdout.write(`통과 ${label}\n`);
const e = await environment("claimfollowupup"), empty = await environment("claimfollowupempty"), work = await mkdtemp(join(tmpdir(), "sellerorder-followup-"));
const upto = async (n: number) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && (f < MINE[0] || MINE.slice(0, n).includes(f as typeof MINE[number])))) await copyFile(new URL(f, source), join(dir, f)); return dir; };
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
try {
  const [before, first, second, after] = await Promise.all([upto(0), upto(1), upto(2), upto(3)]) as [string, string, string, string]; await Promise.all([e.migrate(before), empty.migrate(after)]);
  const db = await e.client(), app = await e.client("sellerorder_app"); await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT"); const s = await shop(db), b = bench(db, app); await b.load();
  const step = (o: { run: string; claim: string }, ...names: string[]) => b.save(a, async c => { for (const n of names) await b.move(c, a, n.startsWith("ORD") ? o.run : o.claim, n, day(3)); });
  const press = (o: { claim: string }): Run => async c => { const ev = id(); await insert(c, "delivery_attempts", { seller_id: a.seller, claim_id: o.claim, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: a.user, confirmed_at: day(5), mark_event_id: ev }); return insert(c, "state_events", { id: ev, seller_id: a.seller, domain: "cancel", claim_id: o.claim, transition_id: "TRN-CAN-47", from_state: "판매자확인필요", to_state: "판매자확인필요", aggregate_version: (await c.query("UPDATE claims SET version=version+1 WHERE id=$1 RETURNING version", [o.claim])).rows[0].version, actor_type: "owner", actor_id: a.user, occurred_at: day(5), policy_revision: "T277-286", correlation_id: id() }); };
  const make = async (...names: string[]) => { const o = await b.make(a, "manual", "발주전송됨"); o.claim = await b.save(a, c => b.claim(c, a, o, day(2))); await step(o, "ORD-12", ...names); return o; };

  // 앞 판의 자료: 전달함 없이 기한이 지난 취소, 답이 없어 넘어온 취소, 종류와 공급처가 있는 할 일이 든 홈, 옛 서버의 홈.
  const passed = await make("CAN-23", "CAN-27"), silent = await make("CAN-03", "CAN-06");
  await db.query("BEGIN; SET LOCAL session_replication_role=replica"); const ended = await insert(db, "claims", { ...s.s, order_item_id: s.linked, sales_source_id: s.toss, external_claim_key: id(), origin: "channel", kind: "return", external_status_raw: "합성", observed_at: new Date(), return_state: "고객철회됨" }), withdrawn = await insert(db, "claims", { ...s.s, order_item_id: s.linked, sales_source_id: s.toss, external_claim_key: id(), origin: "channel", kind: "cancel", external_status_raw: "합성", observed_at: new Date(), cancel_state: "고객철회됨" }); await db.query("COMMIT");
  const save = async (run: (c: C, root: string) => Promise<unknown>) => { await open(app, s); const root = (await home(app, s, {}, [s.product])).root; try { await run(app, root); await app.query("COMMIT"); return root; } catch (x) { await app.query("ROLLBACK"); throw x; } };
  const kinds = ["cancel_before_shipping", "cancel_while_sending", "already_shipped", "canceled_shipment", "claim_check", "collection_notice", "collection_delayed", "marketplace_processing"];
  const legacy: Row = { facts_version: null }, past = await save(async (c, root) => { for (const k of kinds) await claimTask(c, s, root, { action_key: k, claim_task: k, detail_supplier_id: s.supplier }); }), plain = await save((c, root) => orderTask(c, s, root, legacy));
  const back = (more: Row = {}): Row => ({ category: "클레임", action_key: "send_back_to_customer", claim_task: "send_back_to_customer", claim_id: ended, claim_type: "return", claim_state: "고객철회됨", ...more });
  await open(app, s); const probe = (await home(app, s, {}, [s.product])).root; assert.equal((await attempt(app, () => orderTask(app, s, probe, back())))?.constraint, "read_snapshot_tasks_claim_task_check"); await app.query("ROLLBACK"); assert.equal(said(await b.attempt(a, press(passed))), "23514 허용 전이/버전 증분 위반");

  const added = ["recipient_masked", "sent_outside_connection", "prior_return_type", "prior_return_supplier_id", "prior_return_self_ship", "send_back_self_ship"], tables = ["claims", "state_events", "delivery_attempts", "order_items", "read_snapshots", "read_snapshot_tasks", "read_snapshot_tokens"];
  const rows = async () => { const all: Record<string, unknown[]> = {}; for (const t of tables) all[t] = (await db.query(`SELECT to_jsonb(x)-$1::text[] r,xmin::text FROM ${t} x ORDER BY id`, [added])).rows; return all; };
  const functions = async (c: pg.Client) => new Map((await c.query("SELECT oid::regprocedure::text k,to_jsonb(p)-'prosrc'-'oid' facts,prosrc FROM pg_proc p WHERE pronamespace='public'::regnamespace")).rows.map(r => [r.k as string, { facts: r.facts as object, prosrc: r.prosrc as string }]));
  const constraints = async () => new Map((await db.query("SELECT conrelid::regclass::text||'.'||conname k,pg_get_constraintdef(oid) d FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype<>'n'")).rows.map(r => [r.k as string, r.d as string]));
  const indexes = async () => (await db.query("SELECT indexrelid::text i FROM pg_index WHERE indrelid='read_snapshot_tasks'::regclass ORDER BY indexrelid")).rows.map(r => r.i as string);
  const schema = await dump(e.target), kept = await rows(), old = await functions(db), rules = await constraints(), was = await indexes();

  // UF01 홈을 저장하는 중이면 5초 뒤 실패하고 그 파일의 것은 남지 않는다. 앞 파일은 이미 적용돼 있다.
  await e.migrate(first); const middle = await dump(e.target); await open(app, s); await home(app, s, {}, [s.product]); const busy = await outcome(e.migrate(second)); assert((busy.error as Refused)?.stderr?.includes("lock timeout"), said(busy.error as Refused)); await app.query("ROLLBACK"); assert.equal(await dump(e.target), middle);
  await e.migrate(second); assert.equal((await db.query("SELECT count(*)::int n FROM pg_constraint WHERE conrelid='read_snapshot_tasks'::regclass AND NOT convalidated")).rows[0].n, 8);
  // 확인하기 전에도 새 줄에는 적용된다. 확인하는 동안 다른 연결이 읽고 저장할 수 있다.
  await open(app, s); const early = (await home(app, s, {}, [s.product])).root; assert.equal((await attempt(app, () => orderTask(app, s, early, { recipient_masked: true })))?.constraint, "read_snapshot_task_recipient_masked"); await orderTask(app, s, early, back()); await e.migrate(after); await app.query("ROLLBACK");
  await e.migrate(after); assert.deepEqual(await rows(), kept, "있던 행은 다시 쓰지 않음"); const upgraded = await dump(e.target); assert.equal(upgraded, await dump(empty.target), "빈 DB와 upgrade의 구조");
  assert.equal((await db.query("SELECT count(*)::int n FROM pg_constraint WHERE connamespace='public'::regnamespace AND NOT convalidated")).rows[0].n, 0); assert.equal((await db.query(`SELECT count(*)::int n FROM read_snapshot_tasks WHERE num_nonnulls(${added.join(",")})>0`)).rows[0].n, 0); assert.deepEqual(await indexes(), was, "할 일 표의 색인과 순서가 그대로");
  ok("UF01 자료가 있는 앞 판에서 올려도 있던 행은 그대로이고 새 값은 NULL, 빈 DB와 구조가 같음. 홈을 저장하는 중이면 lock_timeout으로 실패하고 그 파일의 것이 남지 않음, 확인하는 파일은 저장과 겹쳐도 됨");

  // UF02 바뀐 것이 적어 둔 것뿐인지
  const now = await functions(db), next = await constraints(), fresh = (m: Map<string, unknown>, o: Map<string, unknown>) => [...m.keys()].filter(k => !o.has(k)).sort(), T = "read_snapshot_tasks.";
  assert.deepEqual([fresh(now, old), fresh(old, now)], [["so_late_delivery_guard()"], []]); assert.deepEqual([...old].filter(([k, v]) => now.get(k)!.prosrc !== v.prosrc).map(([k]) => k).sort(), ["so_handoff_mark_guard()", "so_transition_rules()"]); for (const [k, v] of old) assert.deepEqual(now.get(k)!.facts, v.facts, k);
  assert.deepEqual([fresh(next, rules), fresh(rules, next)], [["state_events.late_delivery", ...["read_snapshot_task_followup", "read_snapshot_task_prior_return", "read_snapshot_task_prior_supplier", "read_snapshot_task_recipient_masked", "read_snapshot_task_send_back_self_ship", "read_snapshot_task_sent_outside", "read_snapshot_tasks_prior_return_type_check"].map(k => T + k)].sort(), []]); assert.deepEqual([...rules].filter(([k, d]) => next.get(k) !== d).map(([k]) => k).sort(), [`${T}read_snapshot_task_facts_known`, `${T}read_snapshot_tasks_claim_task_check`]);
  // 전이 표는 한 줄만 늘고 나머지는 글자까지 같다.
  const lines = (m: typeof now) => m.get("so_transition_rules()")!.prosrc.split("\n"); assert.deepEqual(lines(now).filter(l => !lines(old).includes(l)), ["('TRN-CAN-47','cancel','판매자확인필요','판매자확인필요','claims','cancel_state','claim_id'),"]); assert.deepEqual(lines(now).filter(l => !l.startsWith("('TRN-CAN-47'")), lines(old));
  ok("UF02 새 함수 1개, 본문이 바뀐 함수 2개(소유자·권한·설정은 그대로), 새 제약 8개, 넓힌 제약 2개뿐. 전이 표는 한 줄만 늚");

  // UF03 앞 판의 자료에서 이어진다. 옛 서버의 INSERT도 전과 같다.
  await b.load(); assert.equal(said(await b.attempt(a, press(silent))), "23514 늦은 전달함은 전달함 없이 기한이 지난 취소에 한 번만 가능"); assert.equal(said(await b.attempt(a, press(passed))), "저장됨");
  const legacyAgain = await save((c, root) => orderTask(c, s, root, legacy)), mixed = await save(async (c, root) => { await orderTask(c, s, root, back({ recipient_masked: true, send_back_self_ship: true })); await claimTask(c, s, root); }), resent = await save(async (c, root) => { await orderTask(c, s, root, { category: "클레임", action_key: "shipment_resume_notice", claim_task: "shipment_resume_notice", claim_id: withdrawn, claim_type: "cancel", claim_state: "고객철회됨", sent_outside_connection: null }); await claimTask(c, s, root); }), notice = await save((c, root) => claimTask(c, s, root, { target_id: s.exchange, claim_type: "exchange", action_key: "collection_notice", claim_task: "collection_notice", prior_return_type: "return", prior_return_supplier_id: s.supplier }));
  ok("UF03 앞 판에서 기한이 지난 취소도 전달함을 받고 답이 없어 넘어온 취소는 거부, 새 열을 모르는 서버의 할 일도 저장됨");

  // UF04 되돌리기. 직접 출고한 물건의 돌려보내기가 든 홈(mixed)과 다시 보내 달라고 알리기가 든 홈(resent)은 따로다. 새 두 종류가 든 홈만 토큰까지 통째로 지우고 나머지는 새 열만 잃는다.
  const rollback = async () => { const r = (await outcome(execute("dbmate", ["--migrations-dir", after, "--no-dump-schema", "rollback"], { env: e.env }))).error as Refused; return r ? `${r.stdout ?? ""}${r.stderr ?? ""}` : "됨"; };
  const roots = async () => (await db.query("SELECT id FROM read_snapshots WHERE kind='home' ORDER BY id")).rows.map(r => r.id as string);
  assert.equal(await rollback(), "됨"); assert.equal((await db.query("SELECT count(*)::int n FROM pg_constraint WHERE conrelid='read_snapshot_tasks'::regclass AND NOT convalidated")).rows[0].n, 8); for (const root of [mixed, resent]) assert((await roots()).includes(root));
  assert.equal(await rollback(), "됨"); assert.equal(await dump(e.target), middle); assert.deepEqual(await roots(), [past, plain, legacyAgain, notice].sort()); assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_tokens t WHERE t.kind='home' AND NOT EXISTS(SELECT 1 FROM read_snapshots r WHERE r.id=t.snapshot_id)")).rows[0].n, 0); assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_tasks WHERE snapshot_id=$1", [notice])).rows[0].n, 1);
  // 늦은 전달함의 사건이 있으면 거부하고 아무것도 바꾸지 않는다.
  await b.save(a, press(passed)); const held = await rows(), refused = await rollback(); assert(refused.includes("늦은 전달함으로 저장한 사건이 있어 되돌릴 수 없음") && refused.includes("55000"), refused); assert.equal(await dump(e.target), middle); assert.deepEqual(await rows(), held);
  await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("DELETE FROM delivery_attempts WHERE claim_id=$1", [passed.claim]); await db.query("DELETE FROM state_events WHERE claim_id=$1 AND transition_id='TRN-CAN-47'", [passed.claim]); await db.query("UPDATE claims SET version=version-1 WHERE id=$1", [passed.claim]); await db.query("COMMIT");
  // 사건을 쓰는 중이면 되돌리지 못하고 남는 것이 없다.
  await begin(app, a); await app.query("UPDATE claims SET external_status_raw='쓰는 중' WHERE id=$1", [silent.claim]); await b.move(app, a, silent.claim, "CAN-07", day(6)); const waiting = await rollback(); assert(waiting.includes("lock timeout"), waiting); await app.query("ROLLBACK"); assert.equal(await dump(e.target), middle);
  assert.equal(await rollback(), "됨"); assert.equal(await dump(e.target), schema); assert.deepEqual(await functions(db), old); await e.migrate(after); assert.equal(await dump(e.target), upgraded);
  const anew = await save((c, root) => orderTask(c, s, root, back({ send_back_self_ship: true }))); assert.equal((await db.query("SELECT send_back_self_ship v FROM read_snapshot_tasks WHERE snapshot_id=$1", [anew])).rows[0].v, true);
  ok("UF04 되돌리면 구조와 함수 본문이 앞 판과 글자까지 같고 새 두 종류가 든 홈만 토큰까지 지워짐, 늦은 전달함의 사건이 있으면 55000으로 거부, 다시 올리면 처음과 같음");
} finally { await e.close(); await empty.close(); await rm(work, { recursive: true }); }
