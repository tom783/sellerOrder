import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { homeRoot } from "./dispatch-calendar-fixture.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { fixture, templateContext } from "./supplier-template-test.ts";

// T277-184 완료 기준 ⑨·⑬: 직전 판에서 저장되던 것과 거부하던 것, 자료가 있는 upgrade, 되돌리기와 거부 조건, 5년 파기(DB.md §27.10). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const first = "20261224120000_dispatch_schedule.sql", last = "20261224123000_dispatch_tasks.sql", source = new URL("../migrations/", import.meta.url), execute = promisify(execFile);
const e = await environment("calendarupgrade"), work = await mkdtemp(join(tmpdir(), "sellerorder-calendar-"));
const files = (await readdir(source)).filter(f => f.endsWith(".sql")).sort(), mine = files.filter(f => f >= first && f <= last); assert.equal(mine.length, 6);
const upto = async (keep: (f: string) => boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of files.filter(keep)) await copyFile(new URL(f, source), join(dir, f)); return dir; };
/** 되돌리면 되살린 열이 맨 뒤에 온다. 열 순서만 빼고 구조를 견준다. */
const dump = async () => (await execute("pg_dump", ["--schema-only", "-d", e.target.toString()], { maxBuffer: 64e6 })).stdout.split("\n").filter(l => l && !/^(\\|--)/.test(l)).map(l => l.replace(/,$/, "")).sort().join("\n");
const rollback = (dir: string) => outcome(execute("dbmate", ["--migrations-dir", dir, "--no-dump-schema", "rollback"], { env: e.env }));
const part = async (file: string, down: boolean) => (await readFile(new URL(file, source), "utf8")).split("-- migrate:down")[down ? 1 : 0]!;
const ok = (name: string) => process.stdout.write(`통과 ${name}\n`);
const doc = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
const missing = doc.split("<!-- sql:schedule-missing -->\n```sql\n")[1]!.split("\n```")[0]!.replaceAll(":seller", "$1").replaceAll(":on_sale_options", "$2");
/** 직전 판의 "발주 시각이 빠짐". 이관 앞뒤의 답을 견주는 데만 쓴다. */
const before184 = "SELECT o.id option_id,NOT EXISTS(SELECT 1 FROM product_schedules s JOIN schedule_slots q ON q.seller_id=s.seller_id AND q.schedule_id=s.id WHERE s.seller_id=$1 AND s.id=coalesce(o.schedule_override_id,p.default_schedule_id) AND s.enabled) schedule_missing FROM sale_options o JOIN products p ON p.seller_id=o.seller_id AND p.id=o.product_id WHERE o.seller_id=$1 AND o.id=ANY($2::uuid[])";
try {
  const old = await upto(f => f < first), now = await upto(f => f <= last); await e.migrate(old); const root = await e.client(), app = await e.client("sellerorder_app");
  await root.query("BEGIN"); const a = await fixture(root); await root.query("COMMIT"); const seller = a.seller!, s = { seller_id: seller }, tx = <R>(run: () => Promise<R>) => h.tx(app, a, run), one = async (sql: string, args: unknown[] = []) => Object.values((await root.query(sql, args)).rows[0] ?? { x: null })[0];
  const open = (c: pg.Client, at: string, more: h.Row = {}) => insert(c, "purchase_orders", { ...s, supplier_id: a.supplier, scheduled_at: at, channel_snapshot: "manual", mode_snapshot: "review", template_revision: 0, send_idempotency_key: id(), state: "차수열림", ...more });
  const later = (n: number) => new Date(Date.now() + n * 864e5).toISOString(), slotOnce = "purchase_orders_seller_id_supplier_id_scheduled_at_key";
  const missingEx = () => insert(app, "exceptions", { ...s, kind: "dispatch_time_missing", cause_domain: "supplier", cause_id: a.supplier, category: "발주", immediate_action: true, state: "열림" });
  const lateEx = (batch: string) => insert(app, "exceptions", { ...s, kind: "dispatch_after_due", cause_domain: "batch", cause_id: batch, category: "발주", due_at: later(1), urgent_at: new Date(), immediate_action: true, state: "열림" });
  const task = (more: h.Row = {}) => h.tx(app, a, async () => { const home = await homeRoot(app, { seller, user: a.user }); return insert(app, "read_snapshot_tasks", { ...s, snapshot_id: home, action_key: "dispatch_time_missing", target_kind: "supplier", target_id: a.supplier, category: "발주·상품", relation: "unrelated", product_ids: [], exception_ids: [], urgent: false, position: 1, ...more }); }, "REPEATABLE READ");

  // CU01 직전 판에서 저장되던 것. 되돌려 넣지 않고 그대로 두어 upgrade의 자료가 된다.
  const moved = await tx(() => open(app, later(3))), sent = await tx(() => open(app, later(4)));
  const shift = (batch: string, n: number) => tx(() => app.query("UPDATE purchase_orders SET scheduled_at=$2 WHERE id=$1", [batch, later(n)])), send = (batch: string) => tx(() => h.move(app, seller, "PO-01", batch));
  await shift(moved, 5); await send(sent);
  const infinite = await outcome(tx(async () => { await open(app, "infinity"); throw new h.Stopped("ROLLBACK", "저장됨"); })); assert.equal(infinite.error?.code, "ROLLBACK", "직전 판은 예정 시각 infinity를 받음");
  ok("CU01 직전 판에서는 보내지 않고 예정 시각을 바꾸는 것, 뒤 날짜의 발주를 그 시각 그대로 보내는 것, 예정 시각 infinity가 저장됨");
  // CU02 직전 판이 거부하던 것(완료 기준 ⑨와 41)
  h.rejected((await outcome(tx(() => missingEx()))).error, "공급처가 원인인 예외", { code: "23514", by: "so_relational_guard", message: "알 수 없는 예외 도메인" });
  h.rejected((await outcome(task())).error, "공급처가 대상인 홈 줄", { code: "23503", by: "so_read_snapshot_guard", message: "처리 대상 tenant 불일치" });
  const vacate = (batch: string, set = "") => tx(async () => { const v = (await app.query(`UPDATE purchase_orders SET state='취소됨',version=version+1${set} WHERE id=$1 RETURNING version`, [batch])).rows[0].version; await insert(app, "state_events", { ...s, domain: "batch", batch_id: batch, transition_id: "TRN-PO-41", from_state: "차수열림", to_state: "취소됨", aggregate_version: v, actor_type: "system", occurred_at: new Date(), policy_revision: "T277-184", correlation_id: id(), reason_code: "schedule_changed" }); });
  const unknown41 = (await outcome(vacate(moved))).error; assert.equal(unknown41?.code, "23514", unknown41?.message); process.stdout.write(`직전 판의 41: ${unknown41!.code} ${unknown41!.message}\n`);
  h.rejected((await outcome(tx(async () => { await h.move(app, seller, "PO-38", moved, { owner: a.user, event: { reason_code: "removed_from_home" } }); const at = (await app.query("SELECT scheduled_at::text t FROM purchase_orders WHERE id=$1", [moved])).rows[0].t; await open(app, at); }))).error, "취소한 시각에 다시 엶", { code: "23505", constraint: slotOnce });
  ok("CU02 직전 판은 공급처가 원인인 예외(23514), 공급처가 대상인 홈 줄(23503), 41(23514), 취소한 시각에 다시 여는 것(23505)을 거부함");

  // CU03 자료가 있는 upgrade. 켠 일정, 끈 일정, 줄이 없는 일정, 일정 없음, 옵션의 일정이 대신하는 상품
  await root.query("BEGIN"); await templateContext(root, a, "sellerorder_owner"); const options: string[] = [], schedules: string[] = [];
  const product = async (enabled: boolean | null, line: boolean) => { const p = await insert(root, "products", { ...s, name: "합성", default_supplier_id: a.supplier }), o = await insert(root, "sale_options", { ...s, product_id: p, name: "합성" }); options.push(o); if (enabled !== null) { const k = await insert(root, "product_schedules", { ...s, product_id: p, timezone: "Asia/Seoul", enabled, revision: 0 }); schedules.push(k); if (line) await insert(root, "schedule_slots", { ...s, schedule_id: k, local_time: "10:00", day_rule: "daily" }); await root.query("UPDATE products SET default_schedule_id=$1 WHERE id=$2", [k, p]); } return p; };
  for (const [on, line] of [[true, true], [false, true], [true, false], [null, false]] as const) await product(on, line); const slot = await root.query("SELECT id FROM schedule_slots WHERE schedule_id=$1", [schedules[0]]).then(r => r.rows[0].id as string);
  // 모으는 시각은 발송 시각의 꼭 45분 앞이어야 한다(CHECK). 시각을 한 번만 읽어 두 값에 쓴다.
  const due = later(1); await insert(root, "schedule_occurrences", { ...s, schedule_id: schedules[0], slot_id: slot, scheduled_at: due, collect_at: new Date(Date.parse(due) - 27e5), revision: 0 }).catch((cause: unknown) => { throw new Error("발생 자료를 만들지 못함", { cause }); }); await root.query("COMMIT");
  const ready = async (sql: string) => (await root.query(`SELECT * FROM (${sql}) x ORDER BY option_id`, [seller, options])).rows, was = await ready(before184); assert.deepEqual(options.map(o => was.find(r => r.option_id === o).schedule_missing), [false, true, true, true]);
  const kept: [table: string, drop: string][] = [["products", ""], ["sale_options", ""], ["suppliers", ""], ["order_items", "-'dispatch_wait_chosen_at'"], ["fulfillment_runs", ""], ["po_lines", ""], ["po_assignments", ""], ["state_events", ""], ["product_schedules", "-'supplier_id'-'workplace'-'set_by'"], ["schedule_slots", "-'day_rule'-'weekdays'-'enabled'-'retired_at'"], ["schedule_occurrences", "-'kind'"], ["purchase_orders", "-'slot_released'-'advanced_from_at'"], ["exceptions", ""]];
  const facts = async () => { const all: Record<string, unknown[]> = {}; for (const [t, drop] of kept) all[t] = (await root.query(`SELECT to_jsonb(t)${drop} r FROM ${t} t ORDER BY id`)).rows; return all; }, data = await facts(), schema = await dump();
  // 모르는 값이 있으면 추정하지 않고 멈춘다. 아무것도 바뀌지 않는다.
  for (const [name, change, message] of [["모르는 day_rule", "day_rule='weekdays'", "뜻을 모르는 day_rule"], ["초 단위", "local_time='10:00:30'", "분 단위가 아닌 발주 시각"], ["24:00", "local_time='24:00'", "분 단위가 아닌 발주 시각"]] as const) {
    await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query(`UPDATE schedule_slots SET ${change} WHERE id=$1`, [slot]); await root.query("SET LOCAL session_replication_role=origin"); const r = await outcome(root.query(await part(mine[0]!, false))); await root.query("ROLLBACK"); assert.equal(r.error?.code, "55000", name); assert(r.error.message.includes(message), r.error.message); }
  assert.equal(await dump(), schema); ok("CU03 뜻을 모르는 day_rule, 초 단위, 24:00이 있으면 55000으로 멈추고 구조가 그대로");
  await e.migrate(now); const upgraded = await dump(); assert.notEqual(upgraded, schema); assert.deepEqual(await facts(), data, "자료, 판, updated_at"); assert.deepEqual(await ready(missing), was, "준비 상태");
  assert.deepEqual((await root.query("SELECT weekdays,enabled,retired_at,count(*)::int n FROM schedule_slots GROUP BY 1,2,3")).rows, [{ weekdays: 127, enabled: true, retired_at: null, n: data.schedule_slots!.length }]); assert.equal(await one("SELECT count(*)::int FROM pg_constraint WHERE NOT convalidated AND connamespace='public'::regnamespace"), 0);
  ok("CU04 upgrade 뒤 자료와 판과 updated_at이 그대로, daily는 127, 앞뒤의 준비 상태가 같음, 훑지 않은 제약 없음");

  // CU05 이 판에서 거부하는 것과 저장되는 것. CU01·CU02와 같은 일을 다시 한다.
  const guard = (message: string) => ({ code: "23514", by: "so_dispatch_slot_guard", message }), only = guard("예정 시각은 뒤 날짜의 발주를 미리 보낼 때만 지금으로 바꿈");
  h.rejected((await outcome(shift(moved, 6))).error, "보내지 않고 시각을 바꿈", only); h.rejected((await outcome(send(moved))).error, "뒤 날짜 그대로 보냄", guard("뒤 날짜의 발주는 지금 시각의 발주로 바꿔 보냄")); h.rejected((await outcome(tx(() => open(app, "infinity")))).error, "예정 시각 infinity", guard("예정 시각은 유한한 시각"));
  const at = await one("SELECT scheduled_at::text FROM purchase_orders WHERE id=$1", [moved]) as string; const cause = await tx(() => missingEx()); await task({ exception_ids: [cause] }); await vacate(moved, ",slot_released=true"); const again = await tx(() => open(app, at)); await tx(() => h.move(app, seller, "PO-02", sent));
  ok("CU05 같은 일이 이 판에서는 거부되고, 공급처 예외와 홈 줄과 41이 저장되고 비운 시각에 다시 열림. 직전 판에서 보낸 차수를 이어서 옮김"); const lateOne = await tx(() => lateEx(again));

  // CU06 되돌리기를 거부하는 자료마다 55000(§27.10). 다른 자료는 지운 채 하나씩 넣고 down의 본문을 그대로 돌린다.
  const wipe = async () => { await root.query("SET LOCAL session_replication_role=replica"); await root.query("UPDATE purchase_orders SET slot_released=false,scheduled_at=scheduled_at+interval '9 days' WHERE slot_released; DELETE FROM exceptions; DELETE FROM read_snapshot_tasks"); }, S = `'${seller}'`, down = await part(last, true);
  const cases: [why: string, sql: string][] = [
    ["내 발주 시각", `INSERT INTO product_schedules(seller_id,workplace,timezone,enabled,revision) VALUES(${S},true,'Asia/Seoul',true,0)`], ["공급처 발주 시각", `INSERT INTO product_schedules(seller_id,supplier_id,timezone,enabled,revision) VALUES(${S},'${a.supplier}','Asia/Seoul',true,0)`],
    ["쉬는 날", `INSERT INTO supplier_closed_days(seller_id,scope,day_rule,retired_at) VALUES(${S},'all_suppliers','month_last_day',now())`], ["요일을 고른 줄", `UPDATE schedule_slots SET weekdays=31 WHERE id='${slot}'`], ["끄거나 지운 줄", `UPDATE schedule_slots SET enabled=false WHERE id='${slot}'`], ["끄거나 지운 줄", `UPDATE schedule_slots SET retired_at=now() WHERE id='${slot}'`],
    ["하루 수집", `INSERT INTO schedule_occurrences(seller_id,kind,scheduled_at,collect_at,revision) VALUES(${S},'daily_collect','2026-12-26 09:00+09','2026-12-26 09:00+09',0)`],
    ["일정 변경으로 비운 발주서", `UPDATE purchase_orders SET slot_released=true WHERE id='${moved}'`], ["미리 보낸 발주서", `UPDATE purchase_orders SET advanced_from_at=scheduled_at+interval '1 day' WHERE id='${sent}'`], ["기다리기로 고른 주문", `UPDATE order_items SET dispatch_wait_chosen_at=now() WHERE id='${a.item}'`],
    ["열린 발송 기한 할 일", `INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,immediate_action,state) VALUES(${S},'dispatch_after_due','batch','${again}','발주',true,'긴급')`], ["열린 발주 시각 없음 할 일", `INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,immediate_action,state) VALUES(${S},'dispatch_time_missing','supplier','${a.supplier}','발주',true,'담당중')`],
    ["공급처를 가리키는 홈 할 일", `INSERT INTO read_snapshot_tasks(seller_id,snapshot_id,action_key,target_kind,target_id,target_key,category,relation,urgent,position,exception_ids) VALUES(${S},gen_random_uuid(),'dispatch_time_missing','supplier','${a.supplier}',sha256('x'),'발주·상품','unrelated',false,1,ARRAY[gen_random_uuid()])`]];
  for (const [why, sql] of cases) { await root.query("BEGIN"); await wipe(); assert.equal((await root.query(sql)).rowCount, 1, why); await root.query("SET LOCAL session_replication_role=origin"); const r = await outcome(root.query(down)); await root.query("ROLLBACK"); assert.deepEqual([r.error?.code, r.error?.message], ["55000", `되돌릴 수 없는 자료: ${why}`], why); }
  const refused = await rollback(now); assert(refused.error, "자료가 있는데 되돌려짐"); assert.equal(await dump(), upgraded, "거부 뒤 구조가 그대로"); assert.equal(await one("SELECT max(version) FROM schema_migrations"), last.slice(0, 14)); ok(`CU06 되돌릴 수 없는 자료 ${cases.length}가지를 하나씩 넣으면 55000, dbmate의 거부 뒤에도 구조와 이력이 그대로`);

  // CU07 5년 기록 파기: 새 두 할 일과 대상 행, 41로 닫은 차수가 함께 지워진다. 새 두 표는 주문을 가리키지 않아 남는다.
  const missingOne = await one("SELECT id FROM exceptions WHERE kind='dispatch_time_missing'") as string, day = await tx(async () => { const k = await insert(app, "supplier_closed_days", { ...s, scope: "suppliers", day_rule: "month_last_day" }); await insert(app, "supplier_closed_day_targets", { ...s, closed_day_id: k, supplier_id: a.supplier }); return k; });
  await tx(async () => { await h.move(app, seller, "ORD-01", a.fulfillment); const line = await insert(app, "po_lines", { ...s, batch_id: again, fulfillment_id: a.fulfillment, order_item_id: a.item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: "[]", quantity: 1, supplier_id: a.supplier }); await insert(app, "po_assignments", { ...s, order_item_id: a.item, fulfillment_id: a.fulfillment, batch_id: again, line_id: line }); for (const x of [lateOne, missingOne]) await insert(app, "exception_targets", { ...s, exception_id: x, order_item_id: a.item }); });
  await tx(async () => { await app.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE batch_id=$1", [again]); await app.query("SELECT so_release_ended_assignment($1,$2)", [again, a.item]); }); await vacate(again, ",slot_released=true");
  await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE order_items SET retention_base_at=now()-interval '6 years',record_purge_due_at=so_retention_five_years(now()-interval '6 years'),retention_basis='[]' WHERE id=$1", [a.item]); await root.query("COMMIT");
  await root.query("BEGIN"); await templateContext(root, a, "sellerorder_owner"); await root.query("SELECT so_purge_record_primitive('order_item',$1)", [a.item]); await flush(root); await root.query("COMMIT");
  assert.deepEqual((await root.query("SELECT (SELECT count(*)::int FROM exceptions WHERE id=ANY($1)) e,(SELECT count(*)::int FROM exception_targets WHERE exception_id=ANY($1)) t,(SELECT count(*)::int FROM purchase_orders WHERE id=$2) b,(SELECT count(*)::int FROM supplier_closed_days WHERE id=$3) d", [[lateOne, missingOne], again, day])).rows[0], { e: 0, t: 0, b: 0, d: 1 });
  // so_purge_account는 55000으로 막혀 있어 돌리지 않는다. 순환하는 참조가 없어 대상 → 쉬는 날 → 공급처 → 판매자 순서로 지워지는지만 본다.
  h.rejected((await outcome(root.query("SELECT so_purge_account()"))).error, "계정 파기는 아직 막혀 있음", { code: "55000" });
  const parents = (await root.query("SELECT conrelid::regclass::text c,array_agg(DISTINCT confrelid::regclass::text ORDER BY confrelid::regclass::text) p FROM pg_constraint WHERE contype='f' AND (conrelid IN ('supplier_closed_days'::regclass,'supplier_closed_day_targets'::regclass) OR confrelid IN ('supplier_closed_days'::regclass,'supplier_closed_day_targets'::regclass)) GROUP BY 1 ORDER BY 1")).rows;
  assert.deepEqual(parents, [{ c: "supplier_closed_day_targets", p: ["sellers", "supplier_closed_days", "suppliers"] }, { c: "supplier_closed_days", p: ["sellers"] }]);
  await root.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); const early = await outcome((async () => { await root.query("SAVEPOINT q"); await root.query("DELETE FROM supplier_closed_days WHERE seller_id=$1", [seller]); })()); assert.equal(early.error?.code, "23503"); await root.query("ROLLBACK TO q"); for (const t of ["supplier_closed_day_targets", "supplier_closed_days"]) assert.equal((await root.query(`DELETE FROM ${t} WHERE seller_id=$1`, [seller])).rowCount, 1, t); await root.query("COMMIT");
  ok("CU07 5년 파기로 두 할 일과 대상 행, 41로 닫은 차수가 0건. 새 두 표는 소유자가 대상 → 쉬는 날 순서로 지움(계정 파기 함수는 55000이라 돌리지 않음)");

  // CU08 정상 되돌리기와 다시 올리기. 닫힌 할 일은 남아도 된다.
  await root.query("BEGIN; SET LOCAL session_replication_role=replica"); await root.query("UPDATE purchase_orders SET slot_released=false"); await root.query("DELETE FROM read_snapshot_tasks"); await root.query(`INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,immediate_action,state,resolved_at) VALUES(${S},'dispatch_after_due','batch','${sent}','발주',true,'해결됨',now()),(${S},'dispatch_time_missing','supplier','${a.supplier}','발주',true,'자동해소됨',now())`); await root.query("COMMIT");
  const held = await facts(); for (let n = 0; n < mine.length; n++) assert.ifError((await rollback(now)).error ?? null); assert.equal(await dump(), schema, "직전 판의 구조와 같음"); assert.deepEqual(await facts(), held); assert.deepEqual((await root.query("SELECT DISTINCT day_rule FROM schedule_slots")).rows, [{ day_rule: "daily" }]); assert.deepEqual(await ready(before184), was);
  await e.migrate(now); assert.equal(await dump(), upgraded, "다시 올린 구조"); assert.deepEqual(await facts(), held); assert.deepEqual(await ready(missing), was); ok("CU08 되돌리면 직전 판과 구조와 자료와 준비 상태가 같고(열 순서 빼고), 다시 올린 판도 같음");
} finally { await e.close(); await rm(work, { recursive: true, force: true }); }
