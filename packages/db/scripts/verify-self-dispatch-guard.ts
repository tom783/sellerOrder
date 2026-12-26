import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { id, insert } from "./g11-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { columns, fixture, publish } from "./supplier-template-test.ts";
import { linked } from "./order-link-fixture.ts";

// T277-159 자체 출고 차수가 보내기와 공급사 취소 확인으로 새는 길(DB.md §24). 격리 PG17 전용.
// 앞 판의 규칙은 verify-self-dispatch.ts가 그 판에 고정해 본다. 여기서는 새 판만 본다.
type Row = Record<string, unknown>;
type Refused = (Error & { code: string }) | undefined;
type Batch = { batch: string; supplier: string; item: string; run: string; line: string };
type Change = [name: string, from: string, to: string];
const target = "20261224050000_self_dispatch_guard.sql";
const e = await environment("selfguard"), empty = await environment("selfguardempty");
const before = await mkdtemp(join(tmpdir(), "sellerorder-guard-before-")), through = await mkdtemp(join(tmpdir(), "sellerorder-guard-through-"));
const rollback = (env: NodeJS.ProcessEnv) => promisify(execFile)("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env });
try {
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= target)) { await copyFile(`migrations/${file}`, join(through, file)); if (file < target) await copyFile(`migrations/${file}`, join(before, file)); }
  await e.migrate(before); await empty.migrate(before);
  const db = await e.client(), app = await e.client("sellerorder_app"), rival = await e.client("sellerorder_app"), blank = await empty.client();
  await db.query("BEGIN"); const a = await fixture(db), b = await fixture(db); await db.query("COMMIT");
  type Who = typeof a;
  const s = { seller_id: a.seller };
  async function begin(client: pg.Client = app, who: Who = a, level = "READ COMMITTED") {
    await client.query(`BEGIN ISOLATION LEVEL ${level}; SET LOCAL ROLE ${client === db ? "sellerorder_owner" : "sellerorder_app"}`);
    await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]);
  }
  const rules = new Map<string, Record<string, string>>((await db.query("SELECT * FROM so_transition_rules()")).rows.map(r => [r.transition_id, r]));
  const TERMINAL = ["취소완료", "취소거부됨", "고객철회됨", "출고후취소확인"];
  // 상태를 바꾸고 같은 transaction에 사건을 남긴다. 종결 시각은 사건 시각과 같게 적는다.
  async function move(client: pg.Client, key: string, transition_id: string, extra: Row = {}, event: Row = {}, who: Who = a) {
    const r = rules.get(transition_id); assert(r, transition_id); const at = event.occurred_at ?? new Date();
    if (r.domain === "cancel" && TERMINAL.includes(r.to_state!)) extra = { closed_at: at, ...extra };
    if (r.to_state === "이행중단") { extra = { stopped_at: at, ...extra }; event = { terminal_time_source: "channel", ...event }; }
    if (r.to_state === "발송처리완료") { extra = { dispatched_confirmed_at: at, ...extra }; event = { terminal_time_source: "shipment_confirmation", ...event }; }
    const names = Object.keys(extra), changed = await client.query(`UPDATE ${r.target_table} SET ${r.state_column}=$2,version=version+1${names.map((k, i) => `,${k}=$${i + 4}`).join("")} WHERE id=$1 AND ${r.state_column}=$3 RETURNING version`, [key, r.to_state, r.from_state, ...names.map(k => extra[k])]);
    assert.equal(changed.rowCount, 1, `${transition_id}: 앞 상태가 아님`);
    await insert(client, "state_events", { seller_id: who.seller, domain: r.domain, [r.event_column!]: key, transition_id, from_state: r.from_state, to_state: r.to_state, aggregate_version: changed.rows[0].version, actor_type: "system", occurred_at: at, policy_revision: "T277-159", correlation_id: id(), ...event });
  }
  const steps = async (client: pg.Client, key: string, ...list: string[]) => { for (const x of list) await move(client, key, `TRN-${x}`); };
  const supplier = (client: pg.Client, kind: string, who: Who = a) => insert(client, "suppliers", { seller_id: who.seller, name: "합성 공급처", kind, contact_ref: "합성 참조", delivery_channel: "manual", send_mode: "review", confirmation_due_rule: "합성" });
  const addLine = (client: pg.Client, to: { batch: string; supplier: string }, item: string, run: string, who: Who = a, more: Row = {}) => insert(client, "po_lines", { ...more, seller_id: who.seller, batch_id: to.batch, fulfillment_id: run, order_item_id: item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: [], quantity: 1, supplier_id: to.supplier });
  async function order(client: pg.Client, to: { batch: string; supplier: string }, more: { assign?: boolean; option?: string; who?: Who } = {}) {
    const who = more.who ?? a, own = { seller_id: who.seller };
    const item = await insert(client, "order_items", { ...own, order_id: who.order, sales_source_id: who.source, external_order_item_id: id(), sale_option_id: more.option ?? who.option, ...await linked(client, who.seller, who.source, more.option ?? who.option), quantity: 1, name_snapshot: "합성", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
    const run = await insert(client, "fulfillment_runs", { ...own, order_item_id: item, supplier_id: to.supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" }); await move(client, run, "TRN-ORD-01", {}, {}, who);
    const line = await addLine(client, to, item, run, who); if (more.assign !== false) await insert(client, "po_assignments", { ...own, order_item_id: item, fulfillment_id: run, batch_id: to.batch, line_id: line });
    return { item, run, line };
  }
  let minute = 0;
  const open = (client: pg.Client, channel: string, owner: string, more: Row = {}, who: Who = a) => insert(client, "purchase_orders", { seller_id: who.seller, supplier_id: owner, scheduled_at: new Date(Date.UTC(2026, 11, 14, 0, ++minute)), channel_snapshot: channel, mode_snapshot: "review", template_revision: 0, send_idempotency_key: id(), state: "차수열림", ...more });
  async function dispatch(client: pg.Client, channel: string, more: { owner?: string; option?: string; assign?: boolean; who?: Who } = {}): Promise<Batch> {
    const owner = more.owner ?? await supplier(client, channel === "self" ? "self" : "supplier", more.who), batch = await open(client, channel, owner, {}, more.who);
    return { batch, supplier: owner, ...await order(client, { batch, supplier: owner }, more) };
  }
  const list = (client: pg.Client, batch: string, more: Row = {}, who: Who = a) => move(client, batch, "TRN-PO-30", { frozen_at: new Date(), ...more }, {}, who);
  const ready = async (client: pg.Client, who: Who = a) => { const x = await dispatch(client, "self", { who }); await move(client, x.batch, "TRN-PO-01", {}, {}, who); return x; };
  // 출고할 목록에 오른 자체 출고 주문, 공급사에 보낸 주문
  const shipping = async (client: pg.Client, who: Who = a) => { const x = await ready(client, who); await list(client, x.batch, {}, who); await move(client, x.run, "TRN-ORD-37", {}, {}, who); return x; };
  const sent = async (client: pg.Client, channel = "manual") => { const x = await dispatch(client, channel); await steps(client, x.batch, "PO-01"); await move(client, x.batch, "TRN-PO-03", { frozen_at: new Date() }); await steps(client, x.run, "ORD-08"); return x; };
  const claim = (client: pg.Client, item: string, who: Who = a) => insert(client, "claims", { seller_id: who.seller, order_item_id: item, sales_source_id: who.source, external_claim_key: id(), origin: "channel", kind: "cancel", external_status_raw: "합성", observed_at: new Date(), cancel_state: "감지됨" });
  const exclude = (client: pg.Client, x: Batch, more: Row = {}) => insert(client, "po_exclusions", { ...s, batch_id: x.batch, order_item_id: x.item, reason: "클레임 보류", checked_at: new Date(), ...more });
  const endLine = (client: pg.Client, line: string, at = "clock_timestamp()") => client.query(`UPDATE po_lines SET ended_at=${at} WHERE id=$1`, [line]);
  const flush = (client: pg.Client) => client.query("SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED");
  const endRun = async (client: pg.Client, run: string) => { await flush(client); await client.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [run]); };
  // 배정을 옮길 다른 차수. 그 주문의 줄은 확정 전에 만들어 둔다.
  type Next = Batch & { moved: string };
  async function next(client: pg.Client, x: Batch, channel: string, stage: "열림" | "확정" | "목록" = "확정"): Promise<Next> {
    const n = await dispatch(client, channel), moved = await addLine(client, n, x.item, x.run);
    if (stage === "목록") { await steps(client, n.batch, "PO-01"); await list(client, n.batch); } else if (stage === "확정") await client.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [n.batch]);
    return { ...n, moved };
  }
  const reassign = (client: pg.Client, x: Batch, n: Next) => client.query("UPDATE po_assignments SET batch_id=$2,line_id=$3 WHERE order_item_id=$1", [x.item, n.batch, n.moved]);
  const drop = (client: pg.Client, x: Batch) => client.query("DELETE FROM po_assignments WHERE order_item_id=$1", [x.item]);
  const add = (client: pg.Client, x: Batch, n: Next) => insert(client, "po_assignments", { ...s, order_item_id: x.item, fulfillment_id: x.run, batch_id: n.batch, line_id: n.moved });
  // 규칙이 없던 때에 저장된 행을 흉내 낸다. superuser로 trigger를 끄고 쓴 뒤 owner로 돌아온다.
  const legacy = async (sql: string, values: unknown[]) => { await db.query("RESET ROLE; SET LOCAL session_replication_role=replica"); await db.query(sql, values); await db.query("SET LOCAL session_replication_role=origin; SET LOCAL ROLE sellerorder_owner"); };
  async function attempt(client: pg.Client, run: () => Promise<unknown>) {
    await client.query("SAVEPOINT attempt"); const error = (await outcome((async () => { await run(); await flush(client); })())).error as Refused;
    await client.query("ROLLBACK TO SAVEPOINT attempt"); return error;
  }
  function refused(error: Refused, message: string, label: string, code = "23514") { assert(error, `${label}: 거부되지 않음`); assert.equal(error.code, code, `${label}: ${error.message}`); assert(error.message.includes(message), `${label}: ${error.message}`); }
  // 설치된 함수 본문에서 한 곳을 바꾼다. 되돌리는 것은 부르는 쪽의 ROLLBACK이다.
  async function without([name, from, to]: Change) {
    const oid = (await db.query("SELECT oid,pg_get_functiondef(oid) def FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=$1", [name])).rows[0].def as string; assert.equal(oid.split(from).length, 2, `변이 위치 하나 필요: ${from}`);
    await db.query(oid.replace(from, () => to));
  }
  // 거부 하나를 본다. 앱 역할(또는 owner)에서 거부되고, 그 조건 하나를 뺀 함수에서는 같은 순서가 저장된다.
  let denied = 0;
  type Arrange = (client: pg.Client) => Promise<() => Promise<unknown>>;
  async function deny(label: string, message: string, arrange: Arrange, change: Change, client: pg.Client = app) {
    await begin(client); refused(await attempt(client, await arrange(client)), message, label); await client.query("ROLLBACK");
    await begin(db); await without(change); const run = await arrange(db); assert.equal((await outcome(run())).error, undefined, `${label}: 조건을 빼도 거부가 남음`); await db.query("ROLLBACK"); denied++;
  }
  let allowed = 0;
  async function allow(label: string, run: (client: pg.Client) => Promise<unknown>, client: pg.Client = app) { await begin(client); const error = await attempt(client, () => run(client)); assert.equal(error, undefined, `${label}: ${error?.message}`); await client.query("ROLLBACK"); allowed++; }
  const done = (label: string) => { process.stdout.write(`통과 ${label} (거부와 변이 ${denied}종, 허용 ${allowed}종)\n`); denied = allowed = 0; };
  const structure = async (client: pg.Client) => ({
    functions: (await client.query("SELECT p.oid::regprocedure::text f,pg_get_functiondef(p.oid) def,pg_get_userbyid(proowner) owner,proacl::text FROM pg_proc p WHERE pronamespace='public'::regnamespace ORDER BY 1")).rows as Row[],
    triggers: (await client.query("SELECT tgrelid::regclass::text t,tgname,pg_get_triggerdef(oid) def,tgenabled FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1,2")).rows as Row[],
    columns: (await client.query("SELECT table_name,column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY 1,ordinal_position")).rows as Row[],
    acl: (await client.query("SELECT relname,relacl::text,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' ORDER BY 1")).rows as Row[],
  });
  // 차수·이행·취소의 모든 전이를 한 번씩 넣어 저장되는지만 본다. 앞 상태는 trigger를 끄고 만든다.
  async function matrix(channel: string, batchState: string) {
    await begin(db); const x = await dispatch(db, channel), k = await claim(db, x.item), found: Record<string, boolean> = {}; await legacy("UPDATE purchase_orders SET frozen_at=clock_timestamp(),state=$2 WHERE id=$1", [x.batch, batchState]);
    for (const r of rules.values()) {
      const key = ({ batch: x.batch, fulfillment: x.run, cancel: k } as Record<string, string>)[r.domain!]; if (!key) continue;
      await db.query("SAVEPOINT cell"); if (r.domain === "cancel") await legacy("UPDATE fulfillment_runs SET state='공급사확인' WHERE id=$1", [x.run]); await legacy(`UPDATE ${r.target_table} SET ${r.state_column}=$2 WHERE id=$1`, [key, r.from_state]);
      found[r.transition_id!] = !(await outcome(db.query(`UPDATE ${r.target_table} SET ${r.state_column}=$2,version=version+1 WHERE id=$1`, [key, r.to_state]))).error; await db.query("ROLLBACK TO SAVEPOINT cell");
    }
    await db.query("ROLLBACK"); return found;
  }
  const external = async () => { const found: Record<string, Record<string, boolean>> = {}; for (const channel of ["trade_link", "manual", "portal"]) for (const state of ["차수열림", "전송중", "전달됨", "확인완료"]) found[`${channel}/${state}`] = await matrix(channel, state); return found; };

  // SG01: 직전 판에서 새던 자료를 남기고 올린다.
  await begin(); const leaked = await dispatch(app, "manual"); await steps(app, leaked.batch, "PO-01", "PO-03"); await steps(app, leaked.run, "ORD-08"); await app.query("UPDATE purchase_orders SET channel_snapshot='self' WHERE id=$1", [leaked.batch]); await app.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [leaked.batch]);
  const unlisted = await dispatch(app, "self"); await app.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [unlisted.batch]); await steps(app, unlisted.run, "ORD-37");
  const asked = await shipping(app), askedClaim = await claim(app, asked.item); await steps(app, askedClaim, "CAN-03"); await app.query("COMMIT");
  const stored = async () => (await db.query("SELECT p.id,p.state,p.version,f.state run,c.cancel_state FROM purchase_orders p JOIN po_assignments x ON x.batch_id=p.id JOIN fulfillment_runs f ON f.id=x.fulfillment_id LEFT JOIN claims c ON c.order_item_id=x.order_item_id WHERE p.id=ANY($1) ORDER BY p.id", [[leaked.batch, unlisted.batch, asked.batch]])).rows;
  const oldRows = await stored(), oldExternal = await external(), previous = await structure(blank); assert.equal(oldRows.length, 3);
  await e.migrate(through); await e.migrate(through); await empty.migrate(through); assert.deepEqual(await stored(), oldRows, "기존 행을 고치지 않음");
  const full = await structure(blank); assert.deepEqual(await structure(db), full, "빈 DB와 upgrade의 구조");
  const names = (rows: Row[]) => new Map(rows.map(r => [r.f as string, JSON.stringify(r)])), [oldFunctions, newFunctions] = [names(previous.functions), names(full.functions)];
  assert.deepEqual([...newFunctions].filter(([f, v]) => oldFunctions.has(f) && oldFunctions.get(f) !== v).map(([f]) => f), ["so_read_snapshot_guard()", "so_self_dispatch_guard()", "so_snapshot_immutable()", "so_unmatched_cancel_event()"]);
  assert.deepEqual([...newFunctions.keys()].filter(f => !oldFunctions.has(f)), ["so_self_assignment_guard()", "so_self_line_kept(uuid,uuid)", "so_self_list_guard()"]); assert.deepEqual([full.columns, full.acl], [previous.columns, previous.acl]);
  for (const name of ["so_self_assignment_guard()", "so_self_line_kept(uuid,uuid)", "so_self_list_guard()", "so_self_dispatch_guard()"]) for (const role of ["sellerorder_app", "sellerorder_auth", "sellerorder_cleanup", "sellerorder_connector", "sellerorder_delivery"]) assert.equal((await db.query("SELECT has_function_privilege($1,$2,'EXECUTE') x", [role, name])).rows[0].x, false, `${role} ${name}`);
  // 어긋난 행은 건수만 알린다. 위의 세 묶음이 하나씩 걸린다: self가 된 전송중 차수, 목록 전 공급사확인과 발주전송됨, 출고확인중.
  const text = await readFile(`migrations/${target}`, "utf8"), notice = text.slice(text.indexOf("DO $$ DECLARE batches"), text.indexOf("-- migrate:down")), warnings: string[] = []; db.on("notice", x => { if (x.severity === "WARNING") warnings.push(x.message ?? ""); });
  await db.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); await db.query(notice); await db.query("COMMIT"); assert.deepEqual(warnings, ["T277-159: 새 규칙과 어긋난 자체 출고 차수 1건, 이행 2건, 취소 1건. DB.md §24.8"]);
  await rollback(empty.env); assert.deepEqual(await structure(blank), previous, "down 뒤의 구조"); await empty.migrate(through); assert.deepEqual(await structure(blank), full, "다시 up한 구조");
  process.stdout.write("통과 SG01 직전 판 upgrade·빈 DB·down/up의 구조 같음, 바뀐 기존 함수 넷과 새 함수 셋뿐, 표·열·권한 변경 0, 어긋난 행은 그대로 두고 건수만 경고\n");

  // SG02: 외부 차수의 모든 전이는 저장 여부가 직전 판과 같고, 자체 출고는 표에 적은 것만 된다.
  const newExternal = await external(); assert.deepEqual(newExternal, oldExternal); const cells = Object.values(newExternal).reduce((n, x) => n + Object.keys(x).length, 0); assert(cells > 900, String(cells));
  const own: Record<string, Record<string, boolean>> = {}; for (const state of ["차수열림", "전송전확인", "확인완료", "취소됨"]) own[state] = await matrix("self", state);
  const saved = (state: string, pick: (r: Record<string, string>) => boolean) => [...rules.values()].filter(r => pick(r) && own[state]![r.transition_id!]).map(r => r.transition_id).sort();
  for (const state of Object.keys(own)) {
    const listed = state === "확인완료"; assert.deepEqual(saved(state, r => r.domain === "batch"), ["TRN-PO-01", "TRN-PO-15", "TRN-PO-30"], state);
    assert.deepEqual(saved(state, r => r.domain === "fulfillment" && ["공급사확인", "발주전송됨"].includes(r.to_state!)), listed ? ["TRN-ORD-37", "TRN-ORD-38", "TRN-ORD-39", ...(rules.get("TRN-ORD-09")!.to_state === "공급사확인" ? ["TRN-ORD-09"] : [])].sort() : [], state);
    const blockedCancel = ["TRN-CAN-03", "TRN-CAN-20", "TRN-CAN-23", ...(listed ? [] : ["TRN-CAN-28"])]; assert.deepEqual([...rules.values()].filter(r => r.domain === "cancel" && !own[state]![r.transition_id!] && oldExternal["manual/전달됨"]![r.transition_id!] !== false || blockedCancel.includes(r.transition_id!) && !own[state]![r.transition_id!]).map(r => r.transition_id).sort(), blockedCancel.sort(), state);
    for (const r of rules.values()) if (r.domain === "fulfillment" && !["공급사확인", "발주전송됨"].includes(r.to_state!)) assert.equal(own[state]![r.transition_id!], oldExternal["manual/전달됨"]![r.transition_id!], `${state} ${r.transition_id}`);
  }
  if (process.env.GUARD_MATRIX) for (const [k, v] of Object.entries(own)) process.stdout.write(`${k}: 저장 ${Object.keys(v).filter(x => v[x]).join(" ")}\n  거부 ${Object.keys(v).filter(x => !v[x]).join(" ")}\n`);
  process.stdout.write(`통과 SG02 외부 차수 전이 ${cells}가지의 저장 여부가 직전 판과 같음, 자체 출고 차수 상태 넷의 전이 전수가 표와 같음\n`);

  // SG03: 자체 출고 구분은 만들 때 정한다.
  const fixed = "차수에 고정한 자체 출고 구분 변경 금지", kindRule: Change = ["so_snapshot_immutable", "IF (NEW.channel_snapshot='self') IS DISTINCT FROM (OLD.channel_snapshot='self') THEN", "IF false THEN"];
  const channelTo = (client: pg.Client, batch: string, value: string) => client.query("UPDATE purchase_orders SET channel_snapshot=$2 WHERE id=$1", [batch, value]);
  for (const from of ["trade_link", "manual", "portal"]) await deny(`${from} → self`, fixed, async c => { const x = await dispatch(c, from); return () => channelTo(c, x.batch, "self"); }, kindRule);
  for (const to of ["trade_link", "manual"]) await deny(`self → ${to}`, fixed, async c => { const x = await dispatch(c, "self"); return () => channelTo(c, x.batch, to); }, kindRule);
  await deny("(가) 확정 없이 보낸 차수를 self로", fixed, async c => { const x = await dispatch(c, "manual"); await steps(c, x.batch, "PO-01", "PO-03"); await steps(c, x.run, "ORD-08"); return () => channelTo(c, x.batch, "self"); }, kindRule);
  await deny("(나) 검토대기 차수를 self로", fixed, async c => { const x = await dispatch(c, "manual"); await steps(c, x.batch, "PO-01", "PO-02"); return () => channelTo(c, x.batch, "self"); }, kindRule);
  await allow("외부 경로 사이의 변경과 같은 값", async c => { const x = await dispatch(c, "trade_link"), y = await dispatch(c, "self"); await channelTo(c, x.batch, "manual"); await channelTo(c, x.batch, "trade_link"); await channelTo(c, y.batch, "self"); });
  // 공급처 종류를 바꿔도 이미 만든 차수에 더 온 주문은 옛 구분을, 다음 시각의 차수는 새 구분을 따른다(R279).
  await allow("종류를 바꾼 뒤 온 주문", async c => {
    const x = await dispatch(c, "self"); await c.query("UPDATE suppliers SET kind='supplier' WHERE id=$1", [x.supplier]); const late = await order(c, x); await steps(c, x.batch, "PO-01"); await list(c, x.batch); await steps(c, late.run, "ORD-37");
    const y = await dispatch(c, "manual", { owner: x.supplier }); await steps(c, y.batch, "PO-01"); await move(c, y.batch, "TRN-PO-03", { frozen_at: new Date() }); await steps(c, y.run, "ORD-08");
  });
  // 구분 규칙이 없던 때에 바뀐 차수도 전송중으로 가지 못한다.
  const allowList: Change = ["so_self_dispatch_guard", "IF NEW.channel_snapshot='self' AND pair NOT IN ('차수열림→전송전확인','전송전확인→확인완료','전송전확인→취소됨') THEN", "IF false THEN"];
  await deny("(나) 이미 self가 된 검토대기 차수의 TRN-PO-04", "자체 출고 차수에 없는 전이", async () => { const x = await dispatch(db, "manual"); await steps(db, x.batch, "PO-01", "PO-02"); await legacy("UPDATE purchase_orders SET channel_snapshot='self' WHERE id=$1", [x.batch]); return () => steps(db, x.batch, "PO-04"); }, allowList, db);
  for (const t of ["PO-02", "PO-03"]) await deny(`self TRN-${t}`, "자체 출고 차수에 없는 전이", async c => { const x = await ready(c); return () => steps(c, x.batch, t); }, allowList);
  await deny("확정하지 않은 self TRN-PO-30", "발송 확정한 자체 출고 차수만 바로 확인완료", async c => { const x = await ready(c); return () => steps(c, x.batch, "PO-30"); }, ["so_self_dispatch_guard", "NOT (NEW.channel_snapshot='self' AND NEW.frozen_at IS NOT NULL)", "NOT (NEW.channel_snapshot='self')"]);
  await deny("manual TRN-PO-30", "발송 확정한 자체 출고 차수만 바로 확인완료", async c => { const x = await dispatch(c, "manual"); await steps(c, x.batch, "PO-01"); return () => list(c, x.batch); }, ["so_self_dispatch_guard", "NOT (NEW.channel_snapshot='self' AND NEW.frozen_at IS NOT NULL)", "NOT (NEW.frozen_at IS NOT NULL)"]);
  await allow("self 취소됨", async c => { const x = await ready(c); await steps(c, x.batch, "PO-15"); });
  done("SG03 자체 출고 구분은 만들 때 고정, (가)·(나) 거부, 허용 목록 밖의 차수 전이 거부");

  // SG04: 공급사확인과 발주전송됨으로 가는 이행
  const notListed = "출고할 목록이 된 자체 출고 차수의 주문만 가능한 전이", noSend = "자체 출고 주문의 발주전송됨 금지", ended = "끝난 줄의 주문은 출고할 목록에 올릴 수 없음";
  const sendRule: Change = ["so_self_dispatch_guard", "IF self_batch THEN RAISE EXCEPTION '자체 출고 주문의 발주전송됨 금지'", "IF false THEN RAISE EXCEPTION '자체 출고 주문의 발주전송됨 금지'"], arrival: Change = ["so_self_dispatch_guard", "'출고중지됨→공급사확인')) AND listed IS NOT TRUE THEN", "'출고중지됨→공급사확인')) AND false THEN"], stateRule: Change = ["so_self_dispatch_guard", "AND p.frozen_at IS NOT NULL AND p.state='확인완료' THEN", "THEN"];
  const keptRule: Change = ["so_self_dispatch_guard", "THEN public.so_self_line_kept(a.seller_id,a.line_id) ELSE false END", "THEN true ELSE false END"];
  await deny("self TRN-ORD-08", noSend, async c => { const x = await ready(c); await list(c, x.batch); return () => steps(c, x.run, "ORD-08"); }, sendRule);
  await deny("확정 전 self TRN-ORD-08", noSend, async c => { const x = await dispatch(c, "self"); return () => steps(c, x.run, "ORD-08"); }, sendRule);
  await deny("self TRN-ORD-30", noSend, async c => { const x = await shipping(c); await steps(c, x.run, "ORD-13"); return () => steps(c, x.run, "ORD-30"); }, sendRule);
  await deny("self TRN-ORD-29", noSend, async c => { const x = await shipping(c); await steps(c, x.run, "ORD-13", "ORD-14"); return () => steps(c, x.run, "ORD-29"); }, sendRule);
  const orphan = async () => { const x = await shipping(db); await steps(db, x.run, "ORD-13"); await legacy("DELETE FROM po_assignments WHERE order_item_id=$1", [x.item]); return x; };
  await deny("배정이 없는 self TRN-ORD-30", noSend, async () => { const x = await orphan(); return () => steps(db, x.run, "ORD-30"); }, ["so_self_dispatch_guard", "IF self_batch IS NULL THEN SELECT bool_or(", "IF false THEN SELECT bool_or("], db);
  await deny("배정이 없는 self TRN-ORD-38", notListed, async () => { const x = await orphan(); return () => steps(db, x.run, "ORD-38"); }, arrival, db);
  // 확정했어도 목록이 되지 않은 차수. 상태 조건만 빼면 통과한다.
  await deny("차수열림 TRN-ORD-37", notListed, async c => { const x = await dispatch(c, "self"); await c.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [x.batch]); return () => steps(c, x.run, "ORD-37"); }, stateRule);
  await deny("전송전확인 TRN-ORD-37", notListed, async c => { const x = await ready(c); await c.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [x.batch]); return () => steps(c, x.run, "ORD-37"); }, stateRule);
  await deny("취소됨 TRN-ORD-37", notListed, async c => { const x = await ready(c); await c.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [x.batch]); await steps(c, x.batch, "PO-15"); return () => steps(c, x.run, "ORD-37"); }, stateRule);
  for (const [t, path] of [["ORD-38", ["ORD-13"]], ["ORD-39", ["ORD-13", "ORD-14"]]] as const) await deny(`취소됨 TRN-${t}`, notListed, async () => { const x = await shipping(db); await steps(db, x.run, ...path); await legacy("UPDATE purchase_orders SET state='취소됨' WHERE id=$1", [x.batch]); return () => steps(db, x.run, t); }, stateRule, db);
  for (const channel of ["trade_link", "manual"]) for (const [t, path] of [["ORD-37", []], ["ORD-38", ["ORD-08", "ORD-12"]], ["ORD-39", ["ORD-08", "ORD-12", "ORD-14"]]] as const) await deny(`${channel} TRN-${t}`, notListed, async c => { const x = await dispatch(c, channel); await steps(c, x.run, ...path); return () => steps(c, x.run, t); }, arrival);
  // 확정할 때 남은 줄만 목록에 오른다. 양식 snapshot이 있는 차수는 그 snapshot으로 본다.
  const kinds = ["남음", "제외", "되살림", "먼저 끝남", "확정 뒤 끝남"] as const;
  async function kept(c: pg.Client, form: boolean, kind: typeof kinds[number]) {
    const owner = await supplier(c, "self"), options: string[] = [];
    if (form) { for (const name of ["하나", "둘"]) { const p = await insert(c, "products", { ...s, name, default_supplier_id: owner }), o = await insert(c, "sale_options", { ...s, product_id: p, name }), k = await insert(c, "skus", { ...s, code: id(), name, supplier_id: owner }); await insert(c, "option_components", { ...s, sale_option_id: o, sku_id: k, units: 1 }); options.push(o); } await publish(c, owner, undefined, columns().map(x => ({ ...x, required: false }))); }
    const x = await dispatch(c, "self", { owner, option: options[0] }), other = await order(c, x, { option: options[1] }); await steps(c, x.batch, "PO-01");
    if (kind === "제외") await exclude(c, x); if (kind === "되살림") await exclude(c, x, { override_by: a.user, override_at: new Date() }); if (kind === "먼저 끝남") await endLine(c, x.line, "clock_timestamp()-interval '1 second'");
    const more = form ? { template_revision: 1, template_snapshot_id: (await c.query("SELECT so_create_batch_template_snapshot($1,(SELECT mutation_revision FROM purchase_orders WHERE id=$1)) id", [x.batch])).rows[0].id } : {};
    await list(c, x.batch, more); await steps(c, other.run, "ORD-37"); if (kind === "확정 뒤 끝남") await endLine(c, x.line); return x;
  }
  for (const form of [false, true]) for (const kind of kinds) {
    const label = `${form ? "양식 있음" : "양식 없음"} ${kind} TRN-ORD-37`, arrange: Arrange = async c => { const x = await kept(c, form, kind); return () => steps(c, x.run, "ORD-37"); };
    if (kind === "남음" || kind === "되살림") await allow(label, async c => (await arrange(c))());
    else if (kind === "제외") await deny(label, notListed, arrange, keptRule);
    else if (kind === "확정 뒤 끝남") await deny(label, ended, arrange, ["so_self_dispatch_guard", "AND line_ended IS NOT NULL THEN", "AND false THEN"]);
    else { await begin(); refused(await attempt(app, await arrange(app)), notListed, label); await app.query("ROLLBACK"); await begin(db); await without(["so_self_line_kept", "(l.ended_at IS NULL OR p.frozen_at IS NULL OR l.ended_at>p.frozen_at)", "true"]); refused(await attempt(db, await arrange(db)), ended, `${label}: 줄 종료를 보는 조건은 둘이다`); await db.query("ROLLBACK"); denied++; }
  }
  // FK는 commit 때 본다. 줄보다 먼저 넣은 배정도 그 차수로 가른다(R290).
  const lateLine = (t: string): Arrange => async c => {
    const x = await dispatch(c, "manual", { assign: false }), owner = await supplier(c, "self"), batch = await open(c, "self", owner), line = id(); await flush(c); await insert(c, "po_assignments", { ...s, order_item_id: x.item, fulfillment_id: x.run, batch_id: batch, line_id: line });
    return async () => { await steps(c, t.startsWith("CAN") ? await claim(c, x.item) : x.run, t); await addLine(c, { batch, supplier: owner }, x.item, x.run, a, { id: line }); await flush(c); };
  };
  const lineJoin: Change = ["so_self_dispatch_guard", "LEFT JOIN public.po_lines l", "JOIN public.po_lines l"];
  await deny("배정, TRN-ORD-08, 줄의 순서", noSend, lateLine("ORD-08"), lineJoin);
  // 배정이 없는 이행은 들었던 차수 가운데 하나라도 자체 출고면 자체 출고로 본다.
  const mixed: Arrange = async c => { const x = await dispatch(c, "manual", { assign: false }), n = await dispatch(c, "self"); await addLine(c, n, x.item, x.run); return () => steps(c, x.run, "ORD-08"); };
  await deny("배정 없이 외부 줄과 self 줄이 있는 TRN-ORD-08", noSend, mixed, ["so_self_dispatch_guard", "SELECT bool_or(p.channel_snapshot='self')", "SELECT bool_and(p.channel_snapshot='self')"]);
  await deny("규칙이 없던 때 확정 없이 확인완료가 된 self의 TRN-ORD-37", notListed, async () => { const x = await dispatch(db, "self"); await legacy("UPDATE purchase_orders SET state='확인완료' WHERE id=$1", [x.batch]); return () => steps(db, x.run, "ORD-37"); }, ["so_self_dispatch_guard", "AND p.frozen_at IS NOT NULL AND p.state='확인완료' THEN public", "AND p.state='확인완료' THEN public"], db);
  // 이미 오른 주문의 되돌림은 그 뒤에 줄이 끝났어도 된다.
  for (const path of [["ORD-13", "ORD-38"], ["ORD-13", "ORD-14", "ORD-39"]]) await allow(`줄이 끝난 뒤 ${path.at(-1)}`, async c => { const x = await shipping(c); await steps(c, x.run, ...path.slice(0, -1)); await endLine(c, x.line); await steps(c, x.run, path.at(-1)!); });
  // TRN-ORD-40(T277-144가 더한다)을 이 transaction의 전이 표 사본에만 넣는다. 전이 이름을 몰라도 도착 상태로 막는지 본다.
  rules.set("TRN-ORD-40", { ...rules.get("TRN-ORD-37")!, transition_id: "TRN-ORD-40", from_state: "공급사불가" });
  const withReturn = async () => { const row = "('TRN-ORD-37','fulfillment','발주대기','공급사확인','fulfillment_runs','state','fulfillment_id')"; await without(["so_transition_rules", row, `${row},${row.replace("37", "40").replace("발주대기", "공급사불가")}`]); };
  const outOfStock = async () => { const x = await shipping(db); await steps(db, x.run, "ORD-17"); return x; }, soldOut = (channel: string, stage: "열림" | "확정" | "목록"): Arrange => async () => { const x = await outOfStock(); await reassign(db, x, await next(db, x, channel, stage)); return () => steps(db, x.run, "ORD-40"); };
  await begin(db); await withReturn(); const same = await outOfStock(); assert.equal(await attempt(db, () => steps(db, same.run, "ORD-40")), undefined, "같은 차수의 품절 철회");
  for (const stage of ["열림", "확정"] as const) refused(await attempt(db, await soldOut("self", stage)(db)), notListed, `품절 뒤 옮긴 self ${stage}`);
  assert.equal(await attempt(db, await soldOut("manual", "확정")(db)), undefined, "외부 차수로 옮긴 뒤는 이 판이 정하지 않음. 대체 공급처를 정했는지는 T277-144가 본다");
  const otherSupplier = await sent(db); await steps(db, otherSupplier.run, "ORD-09", "ORD-17"); assert.equal(await attempt(db, () => steps(db, otherSupplier.run, "ORD-40")), undefined, "외부 차수의 ORD-40은 이 판이 정하지 않음"); await db.query("ROLLBACK");
  await begin(db); await withReturn(); await without(["so_self_dispatch_guard", "IF (self_batch OR pair IN (", "IF (pair IN ("]); assert.equal(await attempt(db, await soldOut("self", "확정")(db)), undefined, "전이 쌍만 보는 변이가 드러나지 않음"); await db.query("ROLLBACK"); rules.delete("TRN-ORD-40"); denied++; allowed += 2;
  assert.equal((await db.query("SELECT count(*)::int n FROM so_transition_rules() WHERE transition_id='TRN-ORD-40'")).rows[0].n, 0);
  done("SG04 도착 상태로 가르는 이행 전이, 확정할 때 남은 줄만 목록에 오름, 전이 표 사본의 TRN-ORD-40");

  // SG05: 취소
  const wrongCancel = "자체 출고 주문의 공급사 출고 중지 확인 금지", wrongShip = "출고할 목록에 오른 자체 출고 주문만 가능한 전이", cancelRule: Change = ["so_self_dispatch_guard", "ELSIF self_batch THEN RAISE EXCEPTION '자체 출고 주문의 공급사", "ELSIF false THEN RAISE EXCEPTION '자체 출고 주문의 공급사"];
  const cancelled = (make: (c: pg.Client) => Promise<Batch>, t: string): Arrange => async c => { const x = await make(c), k = await claim(c, x.item); return () => steps(c, k, t); };
  const stopped = async (c: pg.Client) => { const x = await shipping(c); await steps(c, x.run, "ORD-17", "ORD-19"); await endRun(c, x.run); return x; };
  const shipped = async (c: pg.Client) => { const x = await shipping(c); await steps(c, x.run, "ORD-11", "ORD-20"); const last = [...rules.values()].find(r => r.domain === "fulfillment" && r.from_state === "송장반영중" && r.to_state === "발송처리완료"); assert(last); await move(c, x.run, last.transition_id!); await endRun(c, x.run); return x; };
  for (const t of ["CAN-03", "CAN-20", "CAN-23"]) for (const [label, make] of [["목록에 오른", shipping], ["목록 전", ready], ["이행중단으로 끝난", stopped], ["발송처리완료로 끝난", shipped]] as const) await deny(`${label} self TRN-${t}`, wrongCancel, cancelled(make, t), cancelRule);
  await deny("끝난 이행을 보지 않는 변이", wrongCancel, cancelled(stopped, "CAN-03"), ["so_self_dispatch_guard", "WHERE f.seller_id=NEW.seller_id AND f.order_item_id=item\n", "WHERE f.seller_id=NEW.seller_id AND f.order_item_id=item AND f.ended_at IS NULL\n"]);
  for (const t of ["CAN-03", "CAN-20", "CAN-23"]) {
    await deny(`배정이 없는 self 주문의 TRN-${t}`, wrongCancel, cancelled(c => dispatch(c, "self", { assign: false }), t), ["so_self_dispatch_guard", "IF self_batch IS NULL THEN SELECT", "IF self_batch IS NULL AND TG_TABLE_NAME<>'claims' THEN SELECT"]);
    await deny(`배정, TRN-${t}, 줄의 순서`, wrongCancel, lateLine(t), lineJoin);
  }
  await allow("공급사확인 TRN-CAN-28", async c => (await cancelled(shipping, "CAN-28")(c))()); await allow("출고중지요청 TRN-CAN-28", async c => (await cancelled(async z => { const x = await shipping(z); await steps(z, x.run, "ORD-13"); return x; }, "CAN-28")(c))());
  const runRule: Change = ["so_self_dispatch_guard", " OR run_state NOT IN ('공급사확인','출고중지요청') THEN", " THEN"];
  await deny("송장수령 TRN-CAN-28", wrongShip, cancelled(async c => { const x = await shipping(c); await steps(c, x.run, "ORD-11"); return x; }, "CAN-28"), runRule); await deny("목록 차수의 발주대기 TRN-CAN-28", wrongShip, cancelled(async c => { const x = await ready(c); await list(c, x.batch); return x; }, "CAN-28"), runRule); await deny("끝난 이행 TRN-CAN-28", wrongShip, cancelled(stopped, "CAN-28"), runRule);
  for (const path of [["ORD-17"], ["ORD-13", "ORD-14"]]) await deny(`${path.length > 1 ? "출고중지됨" : "품절"} 뒤 TRN-CAN-28`, wrongShip, cancelled(async c => { const x = await shipping(c); await steps(c, x.run, ...path); return x; }, "CAN-28"), runRule);
  // 새 이행이 생겼는데 배정은 옛 이행의 것이다. 지금 이행은 어느 목록에도 없다.
  await deny("옛 이행의 배정만 남은 TRN-CAN-28", wrongShip, async () => { const x = await stopped(db); await insert(db, "fulfillment_runs", { ...s, order_item_id: x.item, supplier_id: x.supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" }); const k = await claim(db, x.item); await legacy("UPDATE fulfillment_runs SET state='공급사확인' WHERE order_item_id=$1 AND ended_at IS NULL", [x.item]); return () => steps(db, k, "CAN-28"); }, ["so_self_dispatch_guard", " AND a.order_item_id=item AND a.fulfillment_id=run;", " AND a.order_item_id=item;"], db);
  await deny("외부 주문 TRN-CAN-28", wrongShip, cancelled(async c => { const x = await sent(c); await steps(c, x.run, "ORD-09"); return x; }, "CAN-28"), ["so_self_dispatch_guard", "IF listed IS NOT TRUE OR run_state", "IF run_state"]);
  for (const channel of ["trade_link", "manual"]) for (const t of ["CAN-03", "CAN-20", "CAN-23"]) await allow(`${channel} TRN-${t}`, async c => (await cancelled(z => sent(z, channel), t)(c))());
  await allow("외부로 옮겨 보낸 주문 TRN-CAN-03", async c => (await cancelled(async z => { const x = await shipping(z), n = await next(z, x, "manual"); await steps(z, x.run, "ORD-17", "ORD-18"); await reassign(z, x, n); await steps(z, x.run, "ORD-08"); return x; }, "CAN-03")(c))());
  done("SG05 자체 출고 취소는 출고할 목록에 오른 주문의 TRN-CAN-28로만, 살아 있는 이행이 없어도 TRN-CAN-03·20·23 거부");

  // SG06: 배정을 옮기는 길
  const busy = "출고가 진행 중인 주문의 자체 출고 배정 변경 금지", between = "출고할 목록이 된 주문의 배정 변경 금지", busyRule: Change = ["so_self_assignment_guard", "AND f.state NOT IN ('신규','매칭필요','발주대기','발주보류','공급사불가','발송처리완료','이행중단','수취인가림')", "AND false"], betweenRule: Change = ["so_self_assignment_guard", "IF TG_OP<>'INSERT' AND EXISTS(", "IF false AND EXISTS("];
  await deny("보낸 외부 주문을 self로(UPDATE)", busy, async c => { const x = await sent(c), n = await next(c, x, "self", "목록"); await steps(c, x.run, "ORD-12"); return () => reassign(c, x, n); }, busyRule);
  await deny("목록에 오른 self 주문을 외부로(UPDATE)", busy, async c => { const x = await shipping(c), n = await next(c, x, "manual"); await steps(c, x.run, "ORD-13"); return () => reassign(c, x, n); }, busyRule);
  for (const path of [[], ["ORD-13", "ORD-14"], ["ORD-11"], ["ORD-11", "ORD-20"]]) await deny(`self 이행 ${path.at(-1) ?? "공급사확인"}에서 옮김`, busy, async c => { const x = await shipping(c), n = await next(c, x, "self", "목록"); await steps(c, x.run, ...path); return () => reassign(c, x, n); }, busyRule);
  await deny("self 배정 삭제(DELETE+INSERT의 앞)", busy, async c => { const x = await shipping(c); return () => drop(c, x); }, busyRule, db);
  await deny("외부 배정을 지우고 self에 추가", busy, async c => { const x = await sent(c), n = await next(c, x, "self", "목록"); await drop(c, x); return () => add(c, x, n); }, busyRule, db);
  await deny("배정이 없던 진행 중 주문을 self에 추가", busy, async c => { const x = await dispatch(c, "manual", { assign: false }); await steps(c, x.run, "ORD-08"); const n = await next(c, x, "self", "목록"); return () => add(c, x, n); }, busyRule);
  // 상태마다 외부에서 self로 옮겨 본다. 허용 목록의 여덟만 되고 나머지는 모두 거부다.
  const idle = ["신규", "매칭필요", "발주대기", "발주보류", "공급사불가", "발송처리완료", "이행중단", "수취인가림"], states = [...new Set([...rules.values()].filter(r => r.domain === "fulfillment").flatMap(r => [r.from_state!, r.to_state!]))]; assert.equal(states.length, 16);
  // 상태만 적은 행이라 종결 근거를 보는 지연 trigger는 돌리지 않는다. 이 규칙은 즉시 판정한다.
  for (const state of states) { const at: Arrange = async c => { const x = await dispatch(c, "manual"), n = await next(c, x, "self", "열림"); await legacy("UPDATE fulfillment_runs SET state=$2 WHERE id=$1", [x.run, state]); return () => reassign(c, x, n); }; if (idle.includes(state)) { await begin(db); const go = await at(db); assert.equal((await outcome(go())).error, undefined, `${state} 주문을 self로`); await db.query("ROLLBACK"); allowed++; } else await deny(`${state} 주문을 self로`, busy, at, busyRule, db); }
  for (const path of [["ORD-11", "ORD-22"], ["ORD-11", "ORD-20", "ORD-25"]]) await deny(`self 이행 ${path.at(-1)}(${path.length > 2 ? "반영확인필요" : "송장오류"})에서 옮김`, busy, async c => { const x = await shipping(c), n = await next(c, x, "manual"); await steps(c, x.run, ...path); return () => reassign(c, x, n); }, busyRule);
  // 배정을 아직 없는 차수로 먼저 옮기고 그 id로 self 차수를 만드는 순서(R290). 외부 차수로 만들 때도 같다.
  const noBatch = "배정할 차수가 먼저 있어야 함", batchFirst: Change = ["so_self_assignment_guard", "IF TG_OP<>'DELETE' AND NOT EXISTS(", "IF false AND NOT EXISTS("];
  for (const how of ["UPDATE", "INSERT"] as const) for (const channel of ["self", "manual"]) await deny(`없는 차수로 배정 ${how} 뒤 그 id로 ${channel} 차수`, noBatch, async c => {
    const x = await dispatch(c, "manual", { assign: how === "UPDATE" }); await steps(c, x.run, "ORD-08"); const owner = await supplier(c, channel === "self" ? "self" : "supplier"), batch = id(), line = id(); await flush(c);
    return async () => {
      if (how === "UPDATE") await c.query("UPDATE po_assignments SET batch_id=$2,line_id=$3 WHERE order_item_id=$1", [x.item, batch, line]); else await insert(c, "po_assignments", { ...s, order_item_id: x.item, fulfillment_id: x.run, batch_id: batch, line_id: line });
      await open(c, channel, owner, { id: batch }); await addLine(c, { batch, supplier: owner }, x.item, x.run, a, { id: line }); if (channel === "self") { await steps(c, batch, "PO-01"); await list(c, batch); await steps(c, x.run, "ORD-09"); } await flush(c);
    };
  }, batchFirst);
  // 앱 역할에는 DELETE 권한이 없다. 권한이 생겨도 규칙이 남는다.
  await begin(); const plain = await shipping(app); refused(await attempt(app, () => drop(app, plain)), "permission denied", "앱의 배정 삭제", "42501"); await app.query("COMMIT");
  await db.query("BEGIN; GRANT DELETE ON po_assignments TO sellerorder_app; SET LOCAL ROLE sellerorder_app"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); refused(await attempt(db, () => drop(db, plain)), busy, "권한을 받은 앱의 배정 삭제"); await db.query("ROLLBACK");
  // 줄과 제외 기록도 차수가 먼저다. 줄, 전이, 그 id의 self 차수 순서면 자체 출고인지 모르는 채 전이가 저장된다.
  const noParent = "줄과 제외 기록을 넣을 차수가 먼저 있어야 함", parentFirst: Change = ["so_self_list_guard", "IF TG_OP<>'DELETE' AND NOT EXISTS(", "IF false AND NOT EXISTS("];
  for (const channel of ["self", "manual"]) for (const t of ["ORD-08", "CAN-03"]) await deny(`줄, TRN-${t}, ${channel} 차수의 순서`, noParent, async c => {
    const x = await dispatch(c, "manual", { assign: false }), owner = await supplier(c, channel === "self" ? "self" : "supplier"), batch = id(); await flush(c);
    return async () => { await addLine(c, { batch, supplier: owner }, x.item, x.run); await steps(c, t.startsWith("CAN") ? await claim(c, x.item) : x.run, t); await open(c, channel, owner, { id: batch }); await flush(c); };
  }, parentFirst);
  await deny("끝난 줄, 그보다 이른 확정으로 만든 self 차수의 순서", noParent, async c => { const x = await dispatch(c, "manual", { assign: false }), owner = await supplier(c, "self"), batch = id(); return async () => { await addLine(c, { batch, supplier: owner }, x.item, x.run, a, { ended_at: new Date() }); await open(c, "self", owner, { id: batch, frozen_at: new Date(Date.now() - 60000) }); await steps(c, batch, "PO-01", "PO-30"); await flush(c); }; }, parentFirst);
  await deny("제외 기록, 차수의 순서", noParent, async c => { const x = await dispatch(c, "manual"), owner = await supplier(c, "self"), batch = id(); return async () => { await exclude(c, { ...x, batch }); await open(c, "self", owner, { id: batch }); await flush(c); }; }, parentFirst);
  await deny("줄을 없는 차수로 옮긴 뒤 그 차수", noParent, async c => { const x = await dispatch(c, "manual", { assign: false }), batch = id(); return async () => { await c.query("UPDATE po_lines SET batch_id=$2 WHERE id=$1", [x.line, batch]); await open(c, "self", x.supplier, { id: batch }); await flush(c); }; }, parentFirst);
  // 공급사에 출고 중지를 묻는 중인 주문은 답이 오기 전에 self로 옮기지 않는다.
  const asking = "공급사에 출고 중지를 묻는 중인 주문의 자체 출고 배정 금지", askRule: Change = ["so_self_assignment_guard", "c.cancel_state IN ('출고확인중','판매자전달대기')", "false"];
  for (const t of ["CAN-03", "CAN-20", "CAN-23"]) for (const how of ["옮김", "추가"] as const) await deny(`TRN-${t} 뒤 self로 배정 ${how}`, asking, async c => { const x = await dispatch(c, "manual", { assign: how === "옮김" }), n = await next(c, x, "self", "열림"); if (how === "추가") { const y = await dispatch(c, "manual", { assign: false }); await steps(c, await claim(c, y.item), t); return async () => { const line = await addLine(c, n, y.item, y.run); await add(c, y, { ...n, moved: line }); await flush(c); }; } await steps(c, await claim(c, x.item), t); return () => reassign(c, x, n); }, askRule);
  for (const [label, path] of [["없음", null], ["감지됨", []], ["판매처처리가능", ["CAN-02"]], ["묻지 않고 고객철회됨", ["CAN-02", "CAN-18"]], ["물은 뒤 고객철회됨", ["CAN-03", "CAN-19"]], ["물은 뒤 취소거부됨", ["CAN-03", "CAN-05", "CAN-10"]]] as const) await allow(`취소 ${label}인 주문을 self로`, async c => { const x = await dispatch(c, "manual"), n = await next(c, x, "self", "열림"); if (path) await steps(c, await claim(c, x.item), ...path); await reassign(c, x, n); });
  // 끝난 옛 취소는 보지 않고, 열린 취소만 본다.
  const reopened = (t: string | null): Arrange => async c => { const x = await dispatch(c, "manual"), n = await next(c, x, "self", "열림"); await steps(c, await claim(c, x.item), "CAN-03", "CAN-19"); const k = await claim(c, x.item); if (t) await steps(c, k, t); return () => reassign(c, x, n); };
  await allow("옛 취소는 끝났고 새 취소는 감지됨", async c => (await reopened(null)(c))()); await deny("옛 취소는 끝났고 새 취소는 출고확인중", asking, reopened("CAN-03"), askRule);
  await allow("출고확인중인 주문을 외부로", async c => { const x = await dispatch(c, "manual"), n = await next(c, x, "trade_link"); await steps(c, await claim(c, x.item), "CAN-03"); await reassign(c, x, n); });
  // 차수가 목록이 된 뒤 주문이 오르기 전의 틈
  for (const [label, path] of [["발주대기", []], ["발주보류", ["ORD-05"]]] as const) await deny(`목록이 된 뒤 ${label} 주문을 외부로`, between, async c => { const x = await ready(c), n = await next(c, x, "manual"); await steps(c, x.run, ...path); await list(c, x.batch); return () => reassign(c, x, n); }, betweenRule);
  await deny("앞 목록에 올랐던 주문이 다음 목록에서 외부로", between, async c => { const x = await shipping(c), n = await next(c, x, "self", "열림"), m = await next(c, x, "manual"); await steps(c, x.run, "ORD-17", "ORD-18"); await reassign(c, x, n); await c.query("SELECT pg_sleep(0.002)"); await steps(c, n.batch, "PO-01"); await list(c, n.batch); await legacyEvents(c, x.run); return () => reassign(c, x, m); }, betweenRule, db);
  async function legacyEvents(c: pg.Client, run: string) { assert.equal(c, db); await legacy("UPDATE state_events SET transaction_id='3' WHERE fulfillment_id=$1", [run]); }
  const normal: [string, (c: pg.Client) => Promise<unknown>][] = [
    ["품절 → 발주대기 → 대체 공급처", async c => { const x = await shipping(c), n = await next(c, x, "manual"); await steps(c, x.run, "ORD-17", "ORD-18"); await reassign(c, x, n); await steps(c, x.run, "ORD-08"); }],
    ["교환 재발송 이행을 다음 자체 출고 차수로", async c => {
      const x = await shipping(c); await steps(c, x.run, "ORD-11", "ORD-20", "ORD-24"); await endRun(c, x.run); const k = await insert(c, "claims", { ...s, order_item_id: x.item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind: "exchange", external_status_raw: "합성", observed_at: new Date(), return_state: "접수감지" });
      const run = await insert(c, "fulfillment_runs", { ...s, order_item_id: x.item, supplier_id: x.supplier, kind: "replacement", replacement_claim_id: k, prior_run_id: x.run, option_snapshot: {}, components_snapshot: [], state: "신규" }); await steps(c, run, "ORD-01"); const n = await dispatch(c, "self"), line = await addLine(c, n, x.item, run);
      await c.query("UPDATE po_assignments SET batch_id=$2,line_id=$3,fulfillment_id=$4 WHERE order_item_id=$1", [x.item, n.batch, line, run]); await steps(c, n.batch, "PO-01"); await list(c, n.batch); await steps(c, run, "ORD-37", "ORD-11");
    }],
    ["품절 → 대체 공급처 → 발주대기", async c => { const x = await shipping(c), n = await next(c, x, "manual"); await steps(c, x.run, "ORD-17"); await reassign(c, x, n); await steps(c, x.run, "ORD-18", "ORD-08"); }],
    ["서버 시계가 늦어 사건 시각이 확정보다 앞선 대체 공급처", async c => { const x = await ready(c), n = await next(c, x, "manual"); await list(c, x.batch); await move(c, x.run, "TRN-ORD-37", {}, { occurred_at: new Date(Date.now() - 3600000) }); await steps(c, x.run, "ORD-17", "ORD-18"); await reassign(c, x, n); }],
    ["외부 품절 → 자체 출고", async c => { const x = await sent(c), n = await next(c, x, "self", "열림"); await steps(c, x.run, "ORD-09", "ORD-17", "ORD-18"); await reassign(c, x, n); await steps(c, n.batch, "PO-01"); await list(c, n.batch); await steps(c, x.run, "ORD-37"); }],
    ["목록이 되기 전 외부로 이월", async c => { const x = await ready(c), n = await next(c, x, "manual"); await reassign(c, x, n); await steps(c, x.run, "ORD-08"); }],
    ["확정할 때 제외한 주문의 이월", async c => { const x = await ready(c), n = await next(c, x, "manual"); await exclude(c, x); await list(c, x.batch); await reassign(c, x, n); await steps(c, x.run, "ORD-08"); }],
    ["목록이 된 뒤 줄이 끝나 오르지 못한 주문의 이월", async c => { const x = await ready(c), n = await next(c, x, "manual"); await list(c, x.batch); await endLine(c, x.line); await reassign(c, x, n); }],
    ["제외한 주문을 다음 자체 출고 차수에서", async c => { const x = await ready(c), n = await next(c, x, "self", "열림"); await exclude(c, x); await list(c, x.batch); await reassign(c, x, n); await steps(c, n.batch, "PO-01"); await list(c, n.batch); await steps(c, x.run, "ORD-37"); }],
    ["보낸 외부 주문을 다른 외부 차수로", async c => { const x = await sent(c), n = await next(c, x, "trade_link"); await steps(c, x.run, "ORD-12"); await reassign(c, x, n); }],
    ["같은 값으로 고침", async c => { const x = await shipping(c); await c.query("UPDATE po_assignments SET batch_id=batch_id WHERE order_item_id=$1", [x.item]); }],
  ];
  for (const [label, run] of normal) await allow(label, run);
  // 실제 업무처럼 단계마다 commit한다. 차수가 목록이 된 뒤와 주문이 오른 뒤가 서로 다른 transaction이다.
  const commit = async (run: () => Promise<unknown>) => { await begin(); await run(); await app.query("COMMIT"); };
  await begin(); const slow = await ready(app), later = await next(app, slow, "manual"); await app.query("COMMIT"); await commit(() => list(app, slow.batch));
  await begin(); refused(await attempt(app, () => reassign(app, slow, later)), between, "PO-30만 commit한 뒤의 이동"); await app.query("ROLLBACK");
  for (const t of ["ORD-37", "ORD-17", "ORD-18"]) await commit(() => steps(app, slow.run, t)); await commit(() => endLine(app, slow.line)); await commit(() => reassign(app, slow, later)); await commit(() => steps(app, slow.run, "ORD-08")); allowed++;
  done("SG06 배정 이동·삭제·추가로 판정을 바꾸는 길 거부, 대체 공급처와 이월은 그대로");

  // SG07: 확정한 뒤에는 목록의 기록을 고치지 않는다. 확정은 앞선 줄 종료보다 이르지 않다.
  const noExclusion = "확정한 자체 출고 차수의 제외 기록 변경 금지", noRevive = "확정한 자체 출고 차수의 끝난 줄 변경 금지", lateEnd = "확정한 자체 출고 줄의 종료 시각은 확정 뒤여야 함", lateFreeze = "자체 출고 차수의 확정 시각은 이미 끝난 줄보다 이르지 않아야 함";
  const listRule: Change = ["so_self_list_guard", "IF TG_TABLE_NAME='po_exclusions' THEN", "IF TG_TABLE_NAME='po_exclusions' THEN RETURN NULL; ELSIF false THEN"], reviveRule: Change = ["so_self_list_guard", "IF OLD.ended_at IS NOT NULL THEN", "IF OLD.ended_at IS NOT NULL THEN RETURN NULL; ELSIF false THEN"];
  await deny("확정 뒤 제외 추가", noExclusion, async c => { const x = await shipping(c); return () => exclude(c, x); }, listRule);
  await deny("확정 뒤 제외 되살림", noExclusion, async c => { const x = await ready(c), k = await exclude(c, x); await list(c, x.batch); return () => c.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE id=$1", [k, a.user]); }, listRule);
  await deny("확정 뒤 제외 삭제", noExclusion, async c => { const x = await ready(c), k = await exclude(c, x); await list(c, x.batch); return () => c.query("DELETE FROM po_exclusions WHERE id=$1", [k]); }, listRule, db);
  await deny("확정한 차수의 제외를 다른 차수로 옮김", noExclusion, async c => { const x = await ready(c), k = await exclude(c, x), n = await next(c, x, "manual", "열림"); await list(c, x.batch); return () => c.query("UPDATE po_exclusions SET batch_id=$2 WHERE id=$1", [k, n.batch]); }, listRule);
  for (const [label, value] of [["비움", "NULL"], ["확정 뒤 시각으로", "clock_timestamp()"], ["더 앞으로", "ended_at-interval '1 hour'"]] as const) await deny(`먼저 끝난 줄을 ${label}`, noRevive, async c => { const x = await ready(c); await endLine(c, x.line, "clock_timestamp()-interval '1 second'"); await list(c, x.batch); return () => endLine(c, x.line, value); }, reviveRule);
  await deny("확정 뒤 줄 종료를 확정 전 시각으로", lateEnd, async c => { const x = await shipping(c); return () => endLine(c, x.line, "clock_timestamp()-interval '1 minute'"); }, ["so_self_list_guard", "IF NEW.ended_at<=frozen THEN", "IF false THEN"]);
  await deny("확정 뒤 줄 종료가 확정과 같은 시각", lateEnd, async c => { const x = await shipping(c); return () => endLine(c, x.line, `(SELECT frozen_at FROM purchase_orders WHERE id='${x.batch}')`); }, ["so_self_list_guard", "IF NEW.ended_at<=frozen THEN", "IF NEW.ended_at<frozen THEN"]);
  // 다른 BEFORE trigger가 종료 시각을 바꿔도 본다. SET에 적힌 열만 보는 열 목록이면 지나간다.
  await begin(db); const quiet = await shipping(db); await db.query("CREATE FUNCTION pg_temp.shift_end() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.ended_at:=clock_timestamp()-interval '1 hour'; RETURN NEW; END $$; CREATE TRIGGER zz_shift BEFORE UPDATE ON po_lines FOR EACH ROW EXECUTE FUNCTION pg_temp.shift_end()");
  refused(await attempt(db, () => db.query("UPDATE po_lines SET updated_at=clock_timestamp() WHERE id=$1", [quiet.line])), lateEnd, "BEFORE trigger가 바꾼 종료 시각"); await db.query("ROLLBACK"); denied++;
  const freezeRule: Change = ["so_self_dispatch_guard", "AND l.ended_at>NEW.frozen_at) THEN", "AND false) THEN"], freezeAt = (c: pg.Client, x: Batch, value: string) => c.query(`UPDATE purchase_orders SET frozen_at=${value} WHERE id=$1`, [x.batch]);
  await deny("줄 종료보다 이른 확정", lateFreeze, async c => { const x = await ready(c); await endLine(c, x.line); return () => list(c, x.batch, { frozen_at: new Date(Date.now() - 60000) }); }, freezeRule);
  await deny("상태 없이 먼저 이르게 확정", lateFreeze, async c => { const x = await ready(c); await endLine(c, x.line); return () => freezeAt(c, x, "clock_timestamp()-interval '1 minute'"); }, freezeRule);
  await allow("같은 시각의 확정은 먼저 끝난 것", async c => { const x = await ready(c); await endLine(c, x.line, "now()"); await freezeAt(c, x, "now()"); await steps(c, x.batch, "PO-30"); refused(await attempt(c, () => steps(c, x.run, "ORD-37")), notListed, "같은 시각에 끝난 줄"); });
  await allow("외부 차수의 제외·줄 종료·확정 시각은 전과 같음", async c => { const x = await dispatch(c, "manual"); await endLine(c, x.line); await freezeAt(c, x, "now()-interval '1 minute'"); await endLine(c, x.line, "NULL"); await endLine(c, x.line, "now()-interval '1 hour'"); await exclude(c, x); });
  await allow("외부 차수는 끝난 줄보다 이른 확정과 상태를 한 문장에", async c => { const x = await dispatch(c, "manual"); await steps(c, x.batch, "PO-01"); await endLine(c, x.line); await move(c, x.batch, "TRN-PO-03", { frozen_at: new Date(Date.now() - 60000) }); });
  await allow("확정 전 자체 출고의 제외와 줄 종료", async c => { const x = await ready(c); await exclude(c, x); await c.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE batch_id=$1", [x.batch, a.user]); await endLine(c, x.line); await endLine(c, x.line, "NULL"); });
  await allow("확정 뒤 살아 있던 줄의 종료", async c => { const x = await shipping(c); await endLine(c, x.line); });
  done("SG07 확정한 자체 출고 차수의 제외 기록과 끝난 줄 고정, 확정 시각은 앞선 줄 종료보다 이르지 않음");

  // SG08: 5년 기록 파기. 진행 중인 자체 출고 주문도 지워지고, 같은 예외를 빼면 멈춘다.
  const purge = async () => { const x = await ready(db), y = await order(db, x); await exclude(db, { ...x, ...y }); await list(db, x.batch); await steps(db, x.run, "ORD-37"); await flush(db); for (const item of [x.item, y.item]) await legacy("UPDATE order_items SET retention_base_at=now()-interval '6 years',record_purge_due_at=so_retention_five_years(now()-interval '6 years'),retention_basis='[]' WHERE id=$1", [item]); return { x, y }; };
  const purgeItem = (item: string) => db.query("SELECT so_purge_record_primitive('order_item',$1) n", [item]);
  await begin(db); const old = await purge(); for (const item of [old.x.item, old.y.item]) assert((await purgeItem(item)).rows[0].n > 0); await flush(db);
  assert.deepEqual((await db.query("SELECT (SELECT count(*) FROM po_assignments WHERE batch_id=$1)::int a,(SELECT count(*) FROM po_exclusions WHERE batch_id=$1)::int x,(SELECT count(*) FROM po_lines WHERE batch_id=$1)::int l,(SELECT count(*) FROM purchase_orders WHERE id=$1)::int p", [old.x.batch])).rows[0], { a: 0, x: 0, l: 0, p: 0 }); await db.query("ROLLBACK");
  for (const [name, message, which] of [["so_self_assignment_guard", busy, "x"], ["so_self_list_guard", noExclusion, "y"]] as const) { await begin(db); await without([name, "public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id)", "false"]); const w = await purge(); refused((await outcome(purgeItem(w[which].item))).error as Refused, message, `${name}: 파기 예외를 뺀 변이`); await db.query("ROLLBACK"); }
  process.stdout.write("통과 SG08 진행 중 이행과 제외 기록이 있는 자체 출고 주문의 파기, 파기 예외를 뺀 변이 2종\n");

  // SG09: 상품 연결 전 취소(TRN-ORD-34). 목록이 될 때 남은 줄만 나간 것이다.
  const history = "동일 상품주문 전체 run 전송/전달/발송 이력 금지";
  // 앞 이행이 끝난 주문에 새 이행을 만들고 취소한다. how는 앞 차수에서 이 주문의 줄이 어떻게 됐는가다.
  const unmatched = (how: "남음" | "제외" | "되살림" | "먼저 끝남" | "확정 뒤 끝남" | "목록에 오름"): Arrange => async c => {
    const x = await ready(c); await order(c, x); if (how === "제외") await exclude(c, x); if (how === "되살림") await exclude(c, x, { override_by: a.user, override_at: new Date() }); if (how === "먼저 끝남") await endLine(c, x.line, "clock_timestamp()-interval '1 second'");
    await list(c, x.batch); if (how === "확정 뒤 끝남") await endLine(c, x.line); if (how === "목록에 오름") await steps(c, x.run, "ORD-37", "ORD-17", "ORD-19"); else await steps(c, x.run, "ORD-05", "ORD-07"); await endRun(c, x.run);
    const run = await insert(c, "fulfillment_runs", { ...s, order_item_id: x.item, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" }); await steps(c, run, "ORD-02"); const k = await claim(c, x.item), at = new Date();
    return async () => { await move(c, k, "TRN-CAN-01", {}, { occurred_at: at }); await move(c, run, "TRN-ORD-34", {}, { occurred_at: at }); await c.query("SET CONSTRAINTS unmatched_cancel_event IMMEDIATE"); };
  };
  for (const how of ["제외", "먼저 끝남"] as const) { await allow(`목록 전 ${how}`, async c => (await unmatched(how)(c))()); await begin(db); await without(["so_unmatched_cancel_event", "AND public.so_self_line_kept(l.seller_id,l.id)", ""]); refused((await outcome((await unmatched(how)(db))())).error as Refused, history, `${how}: 남은 줄 조건을 뺀 변이가 드러나지 않음`); await db.query("ROLLBACK"); denied++; }
  for (const how of ["남음", "되살림", "확정 뒤 끝남"] as const) await deny(`TRN-ORD-34 ${how}`, history, unmatched(how), ["so_unmatched_cancel_event", "e.transition_id='TRN-PO-30'", "false"]);
  await deny("확정 뒤 끝난 줄도 나간 것", history, unmatched("확정 뒤 끝남"), ["so_self_line_kept", "(l.ended_at IS NULL OR p.frozen_at IS NULL OR l.ended_at>p.frozen_at)", "l.ended_at IS NULL"]);
  await begin(); refused((await outcome((await unmatched("목록에 오름")(app))())).error as Refused, history, "목록에 오른 이력"); await app.query("ROLLBACK");
  done("SG09 상품 연결 전 취소: 목록이 되기 전에 빠진 주문은 나간 적이 없음");

  // SG10: 예외가 근거인 자체 출고 발주 할 일은 저장된다.
  const visibility = createHash("sha256").update("자체 출고 합성 가림").digest();
  async function home(c: pg.Client) {
    const common = { ...s, actor_user_id: a.user, visibility_digest: visibility }, source = await insert(c, "read_snapshots", { ...common, kind: "connection_rows", request_fingerprint_salt: randomBytes(32) }); await insert(c, "read_snapshot_coverage", { ...s, snapshot_id: source, dataset: "connection_rows", state: "complete", observed_as_of: new Date(), stale: false });
    const token = await insert(c, "read_snapshot_tokens", { ...s, snapshot_id: source, kind: "listing_connection_rows" }), root = await insert(c, "read_snapshots", { ...common, kind: "home", request_fingerprint_salt: randomBytes(32), connection_token_id: token }); await insert(c, "read_snapshot_tokens", { ...s, snapshot_id: root, kind: "home" });
    await insert(c, "read_snapshot_products", { ...s, snapshot_id: root, product_id: a.product, product_name: "합성", normalized_name: "합성", registered_position: 1, urgent_position: 1, work_position: 1, on_sale: true });
    for (const dataset of ["products", "tasks", "dispatches"]) await insert(c, "read_snapshot_coverage", { ...s, snapshot_id: root, dataset, state: "complete", observed_as_of: new Date(), stale: false }); return root;
  }
  const task = (c: pg.Client, root: string, batch: string, more: Row) => insert(c, "read_snapshot_tasks", { ...s, snapshot_id: root, action_key: "send_batch", target_kind: "batch", target_id: batch, category: "발주·상품", relation: "product", urgent: false, position: 1, product_ids: [a.product], ...more });
  // 직전 판에서 self가 된 차수가 무응답이 됐다. leaked는 SG01이 직전 판의 규칙으로 남긴 차수다.
  await begin(); const cause = await insert(app, "exceptions", { ...s, kind: "synthetic", cause_domain: "batch", cause_id: leaked.batch, category: "발주", immediate_action: false, state: "열림" }); await app.query("COMMIT");
  await begin(app, a, "REPEATABLE READ"); let root = await home(app); assert.equal(await attempt(app, () => task(app, root, leaked.batch, { exception_ids: [cause] })), undefined, "예외가 근거인 할 일"); refused(await attempt(app, () => task(app, root, leaked.batch, { derived_on_read: true })), "자체 출고 차수의 발주 할 일 금지", "읽기에서 판정한 할 일"); await app.query("ROLLBACK");
  const taskRule = "IF b.channel_snapshot='self' AND NEW.derived_on_read THEN";
  await begin(db, a, "REPEATABLE READ"); await without(["so_read_snapshot_guard", taskRule, "IF b.channel_snapshot='self' THEN"]); root = await home(db); refused(await attempt(db, () => task(db, root, leaked.batch, { exception_ids: [cause] })), "자체 출고 차수의 발주 할 일 금지", "예외 할 일을 막는 직전 판"); await db.query("ROLLBACK");
  await begin(db, a, "REPEATABLE READ"); await without(["so_read_snapshot_guard", taskRule, "IF false THEN"]); root = await home(db); const rest = await attempt(db, () => task(db, root, leaked.batch, { derived_on_read: true })); assert(!rest?.message.includes("자체 출고 차수의 발주 할 일 금지")); await db.query("ROLLBACK");
  process.stdout.write("통과 SG10 예외가 근거인 자체 출고 할 일은 저장, 읽기에서 판정한 할 일만 거부, 변이 2종\n");

  // SG11: 두 세션. 뒤에 온 쪽은 실제 잠금에서 기다리고 앞 결과로 판정한다.
  const pid = async (c: pg.Client) => (await c.query("SELECT pg_backend_pid() pid")).rows[0].pid as number, pids = new Map([[app, await pid(app)], [rival, await pid(rival)]]);
  let races = 0;
  async function race(label: string, arrange: () => Promise<[(c: pg.Client) => Promise<unknown>, (c: pg.Client) => Promise<unknown>]>, message: string) {
    await begin(); const [first, second] = await arrange(); await app.query("COMMIT"); await begin(app); await first(app); await begin(rival); const waiting = outcome((async () => { await second(rival); await flush(rival); })()); await blocked(db, pids.get(rival)!, pids.get(app)!); await app.query("COMMIT"); refused((await waiting).error as Refused, message, label); await rival.query("ROLLBACK"); races++;
  }
  const moving = async () => { const x = await ready(app), n = await next(app, x, "manual"); await list(app, x.batch); return { x, n }; };
  await race("ORD-37 먼저, 배정 이동", async () => { const { x, n } = await moving(); return [c => steps(c, x.run, "ORD-37"), c => reassign(c, x, n)]; }, busy);
  // 외부에서 self 목록으로 옮기는 주문. 옮긴 결과로 판정해 ORD-08을 거부한다.
  await race("배정 이동 먼저, ORD-08", async () => { const x = await dispatch(app, "manual"), n = await next(app, x, "self", "목록"); return [c => reassign(c, x, n), c => steps(c, x.run, "ORD-08")]; }, noSend);
  await race("배정 이동 먼저, ORD-37", async () => { const x = await ready(app), n = await next(app, x, "manual"); await exclude(app, x); await list(app, x.batch); return [c => reassign(c, x, n), c => steps(c, x.run, "ORD-37")]; }, notListed);
  await race("PO-30 먼저, 제외", async () => { const x = await ready(app); return [c => list(c, x.batch), c => exclude(c, x)]; }, noExclusion);
  await race("PO-30 먼저, 배정 이동", async () => { const x = await ready(app), n = await next(app, x, "manual"); return [c => list(c, x.batch), c => reassign(c, x, n)]; }, between);
  await race("PO-30 먼저, 먼저 정한 시각의 줄 종료", async () => { const x = await ready(app), at = "clock_timestamp()-interval '1 hour'"; return [c => list(c, x.batch), c => endLine(c, x.line, at)]; }, lateEnd);
  await race("제외 먼저, PO-30과 ORD-37", async () => { const x = await ready(app); return [c => exclude(c, x), async c => { await list(c, x.batch); await steps(c, x.run, "ORD-37"); }]; }, notListed);
  await race("줄 종료 먼저, 이른 시각의 PO-30", async () => { const x = await ready(app), at = new Date(); return [c => endLine(c, x.line), c => list(c, x.batch, { frozen_at: at })]; }, lateFreeze);
  // 어느 쪽이 먼저든 self 주문이 출고확인중으로 남지 않는다.
  const asked2 = async () => { const x = await dispatch(app, "manual"), n = await next(app, x, "self", "열림"), k = await claim(app, x.item); return { x, n, k }; };
  await race("self로 옮김 먼저, CAN-03", async () => { const { x, n, k } = await asked2(); return [c => reassign(c, x, n), c => steps(c, k, "CAN-03")]; }, wrongCancel);
  await race("CAN-03 먼저, self로 옮김", async () => { const { x, n, k } = await asked2(); return [c => steps(c, k, "CAN-03"), c => reassign(c, x, n)]; }, asking);
  await race("CAN-28 전에 송장수령", async () => { const x = await shipping(app), k = await claim(app, x.item); return [c => steps(c, x.run, "ORD-11"), c => steps(c, k, "CAN-28")]; }, wrongShip);
  // 같은 주문을 옮기는 쪽과 목록으로 만드는 쪽이 20번 엇갈린다. 서버처럼 상품주문을 먼저 잠그면(DB.md §12.1) 교착이 없다. 어느 쪽이 이겨도 한 곳에만 남는다.
  let movedFirst = 0; for (let n = 0; n < 20; n++) {
    await begin(); const x = await ready(app), to = await next(app, x, "manual"); await app.query("COMMIT");
    const both = await Promise.all([[app, async () => { await list(app, x.batch); await steps(app, x.run, "ORD-37"); }], [rival, () => reassign(rival, x, to)]].map(async ([c, run]) => { const client = c as pg.Client; await begin(client); await client.query("SELECT id FROM order_items WHERE id=$1 FOR UPDATE", [x.item]); const r = await outcome((run as () => Promise<unknown>)()); await client.query(r.error ? "ROLLBACK" : "COMMIT"); return r.error as Refused; }));
    assert.equal(both.filter(Boolean).length, 1, both.map(x => x?.message).join()); assert.equal(both.find(Boolean)!.code, "23514"); if (both[0]) movedFirst++;
  }
  process.stdout.write(`통과 SG11 두 세션 ${races}가지에서 실제 잠금 대기 뒤 앞 결과로 판정, 엇갈린 20번 교착 0(배정 이동이 먼저 ${movedFirst}번)\n`);

  // SG12: 다른 판매자의 행은 근거가 되지 않는다.
  await begin(app, b); const theirs = await shipping(app, b); await app.query("COMMIT"); await begin();
  assert.equal((await reassign(app, theirs, { ...theirs, moved: theirs.line })).rowCount, 0); const mine = await dispatch(app, "manual"); refused(await attempt(app, () => steps(app, mine.run, "ORD-37")), notListed, "다른 판매자의 목록");
  assert((await attempt(app, () => app.query("UPDATE po_assignments SET batch_id=$2,line_id=$3 WHERE order_item_id=$1", [mine.item, theirs.batch, theirs.line]))), "다른 판매자 차수에 배정됨"); await app.query("ROLLBACK");
  await db.query("BEGIN"); assert.deepEqual((await db.query("SELECT so_self_line_kept($1,$3) own,so_self_line_kept($2,$3) other", [b.seller, a.seller, theirs.line])).rows[0], { own: true, other: false }, "owner는 모든 판매자의 행을 보므로 함수가 판매자를 견줌"); await db.query("ROLLBACK");
  process.stdout.write("통과 SG12 다른 판매자의 차수·줄·배정은 판정의 근거가 되지 않음\n");

  // SG13: 새 규칙으로 저장한 행이 있어도 되돌리고 다시 올릴 수 있다.
  await begin(); const kept13 = await shipping(app), k13 = await claim(app, kept13.item); await steps(app, k13, "CAN-28"); await app.query("COMMIT");
  await rollback(e.env); assert.deepEqual(await structure(db), previous); await begin(); assert.equal(await attempt(app, async () => { const x = await dispatch(app, "manual"); await channelTo(app, x.batch, "self"); }), undefined, "down 뒤에는 직전 판의 규칙"); await app.query("ROLLBACK");
  await e.migrate(through); assert.deepEqual(await structure(db), full); assert.equal((await db.query("SELECT cancel_state x FROM claims WHERE id=$1", [k13])).rows[0].x, "판매자확인필요");
  await e.migrate(); await empty.migrate();
  process.stdout.write("통과 SG13 새 규칙으로 저장한 행이 남은 DB의 down/up, down 뒤에는 직전 판의 규칙\n");
} finally { await e.close(); await empty.close(); await rm(before, { recursive: true }); await rm(through, { recursive: true }); }
