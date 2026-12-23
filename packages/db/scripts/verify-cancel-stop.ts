import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { begin, cases, day, flush, hours, same, workbench, type Case, type Order, type Refused, type Row, type Who } from "./cancel-stop-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { insert } from "./g11-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-163 취소된 주문이 출고된 뒤의 종결과 가림 기한(DB.md §26). 격리 PG17 전용.
const target = "20261224040000_cancel_stop_retention.sql", noBasis = "최초 취소 확인 수집 시각/사건 근거 필요", noClose = "클레임 종결 시계의 원 사건 누락/모순";
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
// 계약 문서의 SQL을 그대로 실행한다.
function documented(label: string, names: string[] = []) {
  const found = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(found.length, 2, label);
  const text = found[1]!.split("\n```")[0]!.replace(/(?<!:):([a-z_]+)/g, (_, key: string) => { assert(names.includes(key), key); return `$${names.indexOf(key) + 1}`; });
  return (client: pg.Client, ...values: unknown[]) => client.query(text, values);
}
const readers = ["so_refresh_order_retention", "so_retention_source_evidence", "so_purge_pii"];
// 종료 상태의 원본은 기획 원장이다. SERVICE_SPEC 부록은 여기서 투영한다.
const planning = JSON.parse(await readFile(new URL("../../../docs/planning/index.json", import.meta.url), "utf8")) as { behaviors: { id: string; terminal_states: string[] }[] };
const planned = [...new Set(["BEH-CANCEL", "BEH-RETURN"].flatMap(key => { const found = planning.behaviors.filter(b => b.id === key); assert.equal(found.length, 1, key); assert(found[0]!.terminal_states.length > 0, key); return found[0]!.terminal_states; }))];
const e = await environment("cancelstop"), empty = await environment("cancelempty");
const before = await mkdtemp(join(tmpdir(), "sellerorder-cancel-before-")), through = await mkdtemp(join(tmpdir(), "sellerorder-cancel-through-"));
const rollback = (env: NodeJS.ProcessEnv) => promisify(execFile)("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env });
const title = (c: Case) => `${c.stop} ${c.label}`;
function refused(error: Refused, message: string, label: string, code = "23514") { assert(error, `${label}: 거부되지 않음`); assert.equal(error.code, code, `${label}: ${error.message}`); assert(error.message.includes(message), `${label}: ${error.message}`); }
const functionsSql = "SELECT oid,proname,prosrc,proacl::text,proowner,proconfig,prosecdef,provolatile FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid";
const structureSql = ["SELECT p.oid::regprocedure::text f,pg_get_functiondef(p.oid) def,pg_get_userbyid(proowner) owner,proacl::text,obj_description(p.oid) note FROM pg_proc p WHERE pronamespace='public'::regnamespace ORDER BY 1", "SELECT tgrelid::regclass::text t,tgname,pg_get_triggerdef(oid) def,tgenabled FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1,2", "SELECT conrelid::regclass::text t,conname,pg_get_constraintdef(oid) def FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2"];
const structure = async (client: pg.Client) => { const all = []; for (const sql of structureSql) all.push((await client.query(sql)).rows); return all; };
try {
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= target)) { await copyFile(`migrations/${file}`, join(through, file)); if (file < target) await copyFile(`migrations/${file}`, join(before, file)); }
  await e.migrate(before);
  const db = await e.client(), app = await e.client("sellerorder_app"), cleanup = await e.client("sellerorder_cleanup");
  await db.query("BEGIN"); const a = await fixture(db), b = await fixture(db); await db.query("COMMIT");
  const w = workbench(db, app); await w.load();
  // 설치된 함수 본문에서 한 곳을 바꾼다. 되돌리는 것은 부르는 쪽의 ROLLBACK이다.
  async function without(name: string, from: string, to: string) {
    const def = (await db.query("SELECT pg_get_functiondef(oid) def FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [name])).rows[0].def as string;
    assert.equal(def.split(from).length, 2, `변이 위치 하나 필요: ${from}`); await db.query(def.replace(from, () => to));
  }
  // 되돌리는 transaction 안에서 지연 검사까지 돌린 결과. mutate는 소유자가 함수를 바꾼 뒤 앱 역할로 이어 간다.
  async function attempt(who: Who, run: (client: pg.Client) => Promise<unknown>, mutate?: () => Promise<unknown>) {
    await db.query("BEGIN"); await mutate?.(); await db.query("SET LOCAL ROLE sellerorder_app");
    await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]);
    const r = await outcome((async () => { await run(db); await flush(db); })()); await db.query("ROLLBACK"); return r.error as Refused;
  }
  // 대표가 반송 처리를 표시해 클레임을 닫는다(TRN-CAN-22).
  const returned = (client: pg.Client, who: Who, o: Order, at: Date, extra: Row = { closed_at: at }) => w.move(client, who, o.claim!, "TRN-CAN-22", at, extra, { actor_type: "owner", actor_id: who.user });
  const saved = async (who: Who, run: (client: pg.Client) => Promise<unknown>) => { await begin(app, who); try { await run(app); await app.query("COMMIT"); } catch (error) { await app.query("ROLLBACK"); throw error; } };

  // CS01: 고치기 전의 동작. 같은 자료를 고친 뒤에도 돌려 견준다.
  const asOf = async () => { const found = new Map<string, Row>(); for (const c of cases) for (const channel of [true, false]) { const { order: o, error } = await w.play(a, c, channel); const f = await w.facts(o.item); found.set(`${title(c)}/${channel}`, { error: error ? `${error.code} ${error.message}` : null, order: o, facts: f }); } return found; };
  const old = await asOf(), oldAllowed = cases.filter(c => old.get(`${title(c)}/false`)!.error === null).map(title);
  for (const c of cases) assert.equal(old.get(`${title(c)}/true`)!.error, null, title(c));
  assert.deepEqual(oldAllowed, cases.filter(c => c.label.startsWith("처음 수집 때")).map(title)); for (const c of cases) if (!oldAllowed.includes(title(c))) assert.equal(old.get(`${title(c)}/false`)!.error, `23514 ${noBasis}`, title(c));
  const shippedCases = cases.filter(c => c.shipped), kept = await w.play(a, shippedCases[0]!, true), marked = day(5);
  refused(await attempt(a, client => returned(client, a, kept.order, marked)), noClose, "직전 판의 반송 처리 표시");
  await saved(a, client => returned(client, a, kept.order, marked, {})); assert.equal((await w.facts(kept.order.item)).mask_due_at, null, "직전 판은 기한이 없음");
  process.stdout.write(`통과 CS01 고치기 전: 판매처 시각 ${cases.length}가지 저장, 수집 시각은 ${oldAllowed.length}가지만 저장, 반송 처리 표시로 닫으면 23514, 닫지 않으면 기한 없음\n`);
  // 직전 판이 남길 수 있는 닫지 못한 클레임과, 이미 가린 주문. upgrade 뒤 CS09에서 본다.
  const stale: { label: string; who: Who; order: Order; state: string; stopped: boolean }[] = [{ label: "출고 뒤 반송 처리", who: a, order: kept.order, state: "출고후취소확인", stopped: true }];
  const second = (await w.play(b, shippedCases[1]!, true)).order; await saved(b, client => returned(client, b, second, marked, {})); stale.push({ label: "다른 판매자", who: b, order: second, state: "출고후취소확인", stopped: true });
  const unstopped = (await w.play(a, shippedCases[1]!, true, 2)).order; await saved(a, client => returned(client, a, unstopped, marked, {})); stale.push({ label: "이행중단이 빠진 주문", who: a, order: unstopped, state: "출고후취소확인", stopped: false });
  const purge = async (who: Who, item: string) => { await begin(cleanup, who, "sellerorder_cleanup"); try { const v = (await cleanup.query("SELECT so_purge_pii('order_item',$1) v", [item])).rows[0].v as string; await cleanup.query("COMMIT"); return v; } catch (error) { await cleanup.query("ROLLBACK"); throw error; } };
  const early = cases.find(c => c.label.startsWith("클레임 없이"))!, oldMasked = { order: (await w.play(a, early, true)).order, step: "" }; oldMasked.step = await purge(a, oldMasked.order.item);
  const reopened = (await w.play(a, early, true)).order; await purge(a, reopened.item);
  await saved(a, async client => { reopened.claim = await w.claim(client, a, reopened.item, day(4)); for (const t of ["TRN-CAN-20", "TRN-CAN-05"]) await w.move(client, a, reopened.claim, t, day(4)); await returned(client, a, reopened, marked, {}); }); stale.push({ label: "이미 가린 주문의 늦은 취소", who: a, order: reopened, state: "출고후취소확인", stopped: true });
  const withdrawn = await (async () => { await begin(app, a); const o = await w.order(app, a, ["TRN-ORD-04"]); await w.move(app, a, o.run, "TRN-ORD-07", day(1), { stopped_at: day(1) }, { terminal_time_source: "channel" }); o.claim = await w.claim(app, a, o.item, day(1)); await w.move(app, a, o.claim, "TRN-CAN-17", marked); await app.query("COMMIT"); return o; })(); stale.push({ label: "닫지 않은 철회", who: a, order: withdrawn, state: "고객철회됨", stopped: true });
  const beforeFunctions = (await db.query(functionsSql)).rows, blank = await empty.client(); await empty.migrate(before); const previousStructure = await structure(blank);
  await e.migrate(through); await empty.migrate(through);

  // CS02: 기존 함수의 OID·소유자·권한·search_path는 그대로고 본문만 바뀐다.
  const changed = new Set([...readers, "so_terminal_integrity_trigger"]);
  const afterFunctions = (await db.query(functionsSql)).rows;
  for (const f of beforeFunctions) { const now = afterFunctions.find(x => x.oid === f.oid); assert(now, f.proname); assert.equal(now.prosrc !== f.prosrc, changed.has(f.proname), f.proname); assert.deepEqual({ ...now, prosrc: f.prosrc }, f, f.proname); }
  assert.deepEqual(await structure(db), await structure(blank), "upgrade와 빈 DB의 구조");
  process.stdout.write(`통과 CS02 upgrade와 빈 DB의 구조가 같음, 기존 함수 ${beforeFunctions.length}개의 OID·소유자·권한·search_path 유지, 본문만 바뀐 함수 ${changed.size}개\n`);

  // CS03: 기획의 종료 상태 전부를 보관 함수 세 곳에 대조한다. 목록을 읽지 않고 실제로 닫아 본다.
  assert.deepEqual((await db.query("SELECT so_claim_terminal_states() v")).rows[0].v.sort(), [...planned].sort(), "docs/planning/index.json의 BEH-CANCEL·BEH-RETURN terminal_states와 다름");
  const closing: Record<string, string[]> = { 취소완료: ["TRN-CAN-01"], 취소거부됨: ["TRN-CAN-03", "TRN-CAN-05", "TRN-CAN-10"], 고객철회됨: ["TRN-CAN-17"], 출고후취소확인: ["TRN-CAN-20", "TRN-CAN-05", "TRN-CAN-22"], 처리완료: ["TRN-RET-01", "TRN-RET-02", "TRN-RET-03", "TRN-RET-05"], 거부완료: ["TRN-RET-01", "TRN-RET-02", "TRN-RET-03", "TRN-RET-09"] };
  assert.deepEqual(Object.keys(closing).sort(), [...planned].sort(), "기획의 종료 상태마다 닫는 길이 하나씩 있어야 함");
  // 이행을 먼저 끝내고 클레임을 닫는다. 세 함수의 결과를 한 번에 본다.
  async function close(client: pg.Client, state: string) {
    const s = { seller_id: a.seller }, at = day(5), cancelled = state === "취소완료", o = await w.order(client, a, cancelled ? ["TRN-ORD-04"] : ["TRN-ORD-01", "TRN-ORD-08", "TRN-ORD-10", "TRN-ORD-20"]);
    const stop = cancelled ? await w.move(client, a, o.run, "TRN-ORD-07", day(1), { stopped_at: day(1) }, { terminal_time_source: "channel" }) : await w.move(client, a, o.run, "TRN-ORD-24", day(1), { dispatched_confirmed_at: day(1) }, { terminal_time_source: "shipment_confirmation" });
    const back = closing[state]![0]!.startsWith("TRN-RET"); let last = "";
    const c = back ? await insert(client, "claims", { ...s, order_item_id: o.item, sales_source_id: a.source, external_claim_key: o.item, origin: "channel", kind: "return", external_status_raw: "합성", observed_at: day(1), return_state: "접수감지" }) : await w.claim(client, a, o.item, day(1));
    for (const [i, t] of closing[state]!.entries()) last = await w.move(client, a, c, t, at, i === closing[state]!.length - 1 ? { closed_at: at } : {});
    await flush(client); const f = (await client.query("SELECT retention_base_at,retention_basis FROM order_items WHERE id=$1", [o.item])).rows[0];
    assert(same(f.retention_base_at, hours(at, 720)), `${state}: 종결 30일 뒤`);
    const basis = (f.retention_basis as { kind: string; id: string; events: { event_id: string }[] | null }[]).find(x => x.kind === "claim")!;
    assert.deepEqual([basis.id, basis.events?.map(x => x.event_id)], [c, [last]], `${state}: 기한의 근거 사건`);
    await client.query("SET LOCAL ROLE sellerorder_cleanup"); const purge = (await client.query("SELECT so_purge_pii('order_item',$1) v", [o.item])).rows[0].v; await client.query("RESET ROLE");
    assert.equal((await client.query("SELECT basis_event_key v FROM retention_steps WHERE id=$1", [purge])).rows[0].v, (await client.query("SELECT encode(sha256(convert_to(string_agg(x::text,',' ORDER BY x),'UTF8')),'hex') v FROM unnest($1::uuid[]) x", [[stop, last]])).rows[0].v, `${state}: 파기 단계의 근거 사건`);
    assert.equal((await client.query("SELECT encrypted_name IS NULL AND masked_at IS NOT NULL v FROM order_recipients WHERE order_item_id=$1", [o.item])).rows[0].v, true, `${state}: 가림`);
  }
  const terminal = "to_state = ANY(public.so_claim_terminal_states())", oldList = "to_state IN ('취소완료','취소거부됨','고객철회됨','처리완료','거부완료')";
  for (const state of planned) {
    assert.equal(await attempt(a, client => close(client, state)), undefined, state);
    refused(await attempt(a, client => close(client, state), () => without("so_claim_terminal_states", `'${state}'`, "'없는 상태'")), noClose, `${state}을 뺀 변이`);
  }
  for (const [name, message] of [["so_retention_source_evidence", noClose], ["so_refresh_order_retention", "기한의 근거 사건"], ["so_purge_pii", "파기 단계의 근거 사건"]] as const) {
    const error = await attempt(a, client => close(client, "출고후취소확인"), () => without(name, terminal, oldList)); assert(error?.message.includes(message), `${name}: 직전 목록으로 되돌린 변이가 드러나지 않음(${error?.message})`);
  }
  for (const [label, path] of [["출고됨", ["TRN-CAN-20", "TRN-CAN-05"]], ["판매처처리가능", ["TRN-CAN-02"]]] as const) {
    refused(await attempt(a, async client => { const o = await w.order(client, a, ["TRN-ORD-01"]); const c = await w.claim(client, a, o.item, day(1)); for (const [i, t] of path.entries()) await w.move(client, a, c, t, day(2), i === path.length - 1 ? { closed_at: day(2) } : {}); }), noClose, `끝나지 않은 ${label}로 닫기`);
  }
  process.stdout.write(`통과 CS03 기획 원장(docs/planning/index.json BEH-CANCEL·BEH-RETURN)의 종료 상태 ${planned.length}가지가 보관 함수 세 곳에서 모두 종결, 상태를 하나씩 뺀 변이 ${planned.length}종과 함수마다 직전 목록으로 되돌린 변이 3종이 드러남, 끝나지 않은 상태로 닫기는 거부\n`);

  // CS04: 다섯 전이의 모든 경로를 판매처 시각이 있는 경우와 없는 경우로 다시 돌린다.
  const now = await asOf();
  for (const c of cases) for (const channel of [true, false]) {
    const key = `${title(c)}/${channel}`, was = old.get(key)!, is = now.get(key)!, f = is.facts as Row & Record<string, Date>, time = w.timing(c, channel);
    assert.equal(is.error, null, key); assert.equal(f.state, "이행중단", key); assert(same(f.stopped_at!, time.at), `${key}: 이행중단 시각`);
    const last = f.closed_at && f.closed_at > time.at ? f.closed_at : time.at; assert(same(f.mask_due_at!, c.shipped ? null : hours(last, 720)), `${key}: 가림 기한`);
    // 전에도 저장되던 경로는 결과가 같다. 근거 사건의 ID만 자료마다 다르다.
    if (was.error === null) assert.deepEqual({ ...f, retention_basis: null }, { ...(was.facts as Row), retention_basis: null }, `${key}: 직전 판과 다름`);
  }
  process.stdout.write(`통과 CS04 이행중단으로 가는 전이 ${new Set(cases.map(c => c.stop)).size}개의 경로 ${cases.length}가지를 판매처 시각과 수집 시각으로 모두 저장, 판매처 시각의 결과는 직전 판과 같음\n`);

  // CS05: 반송 처리를 표시하면 닫히고, 30일 뒤 실제로 가려지고, 5년 뒤 기록까지 지워진다.
  const purgeError = async (who: Who, item: string) => (await outcome(purge(who, item))).error as Refused;
  const recent = day(Math.floor((Date.now() - day(0).getTime()) / 86400000) - 3); let masked = 0;
  for (const c of cases) for (const channel of [true, false]) {
    const key = `${title(c)}/${channel}`, o = now.get(key)!.order as Order;
    if (c.shipped) {
      refused(await purgeError(a, o.item), "", `${key}: 반송 처리 전에는 가리지 않음`);
      const late = (await w.play(a, c, channel)).order; await saved(a, client => returned(client, a, late, recent)); const waiting = await w.facts(late.item);
      assert(same(waiting.mask_due_at, hours(recent, 720))); refused(await purgeError(a, late.item), "", `${key}: 30일 전에는 가리지 않음`); assert.equal((await w.facts(late.item)).named, true);
      await saved(a, client => returned(client, a, o, marked)); const f = await w.facts(o.item); assert.deepEqual([f.cancel_state, f.closed_at.getTime(), f.mask_due_at.getTime()], ["출고후취소확인", marked.getTime(), hours(marked, 720).getTime()], key);
    }
    const first = await purge(a, o.item); assert.equal(await purge(a, o.item), first, `${key}: 다시 돌려도 같은 단계`);
    const f = await w.facts(o.item); assert.deepEqual([f.state, f.named, f.masked_at !== null], ["수취인가림", false, true], key); masked++;
    await begin(db, a, "sellerorder_owner"); assert((await db.query("SELECT so_purge_record_primitive('order_item',$1) n", [o.item])).rows[0].n > 0); await db.query("COMMIT");
    for (const table of ["order_items WHERE id", "claims WHERE order_item_id", "fulfillment_runs WHERE order_item_id"]) assert.equal((await db.query(`SELECT count(*)::int n FROM ${table}=$1`, [o.item])).rows[0].n, 0, `${key}: 5년 파기 ${table}`);
  }
  process.stdout.write(`통과 CS05 반송 처리 표시로 닫힘, 종결 30일 뒤 기한, 기한 전 가림은 거부, 지난 자료 ${masked}건을 실제로 가리고 5년 기록 파기까지 끝냄\n`);

  // CS06: 근거가 되지 않는 시각은 거부한다. 규칙마다 그 규칙을 뺀 변이에서 거부가 사라지는지 본다.
  const basis = "so_stop_collection_basis", needs = "취소 완료를 확인한 수집 시각 근거 필요", collected = "collection_confirmation" as const;
  const reply = cases.find(c => c.label.startsWith("취소 완료 수집(CAN-20) 뒤 공급사가"))!, waitingReply = cases.find(c => c.label.startsWith("취소 요청(CAN-03), 회신"))!, soldOut = cases.find(c => c.label.startsWith("클레임 없이"))!;
  const confirmed = (await w.play(a, reply, false, 1)).order, unconfirmed = (await w.play(a, waitingReply, false, 1)).order, stopStep = reply.steps[1]!, equal = "p_at=i.cancel_confirmed_at AND ", bounded = " AND i.cancel_confirmed_at<=i.external_observed_at", odd = hours(day(1), 7);
  const other = (await w.play(a, reply, false, 1)).order; await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("UPDATE order_items SET cancel_confirmed_at=$2,external_observed_at=$2 WHERE id=$1", [other.item, odd]); await db.query("COMMIT");
  const foreign = (await w.play(b, reply, false, 1)).order, foreignOdd = hours(day(1), 8); await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("UPDATE order_items SET cancel_confirmed_at=$2,external_observed_at=$2 WHERE id=$1", [foreign.item, foreignOdd]); await db.query("COMMIT");
  const stopAt = (o: Order, at: Date, prepare?: (client: pg.Client) => Promise<unknown>) => async (client: pg.Client) => { await prepare?.(client); await w.step(client, a, o, stopStep, { source: collected, at }); };
  assert.equal(await attempt(a, stopAt(confirmed, day(1))), undefined, "확인한 수집 시각");
  // 확인 시각(T3)이 있으면 같은 transaction의 CAN-01과 클레임을 처음 본 시각(T1)은 근거가 아니다.
  const bothBases = (at: Date) => async (client: pg.Client) => { const o = await w.order(client, a, ["TRN-ORD-04"]); await w.step(client, a, o, { at: 1, collect: "seen", claim: true, moves: [] }, { source: collected, at }); await w.step(client, a, o, { at: 3, collect: "done", moves: ["TRN-CAN-01", "TRN-ORD-07"] }, { source: collected, at }); };
  assert.equal(await attempt(a, bothBases(day(3))), undefined, "CAN-01과 같은 transaction의 확인 시각");
  const denials: [string, (client: pg.Client) => Promise<unknown>, [string, string]][] = [
    ["상대가 회신한 시각", stopAt(confirmed, day(2)), [equal, ""]],
    ["서버의 지금 시각", stopAt(confirmed, new Date()), [equal, ""]],
    ["취소를 처음 본 시각", async client => { const o = (await w.order(client, a, waitingReply.start)); for (const s of waitingReply.steps.slice(0, 2)) await w.step(client, a, o, s, { source: collected, at: day(2) }); await stopAt(o, day(1))(client); }, [equal, ""]],
    ["취소 완료를 확인하지 않은 수집", stopAt(unconfirmed, day(1)), ["ce.transition_id='TRN-CAN-01' AND ", ""]],
    ["회신을 저장하며 확인 시각을 회신 시각으로 적음", stopAt(unconfirmed, day(2), client => client.query("UPDATE order_items SET cancel_confirmed_at=$2 WHERE id=$1", [unconfirmed.item, day(2)])), [bounded, ""]],
    ["클레임만 읽고 상품주문의 수집 시각을 갱신하지 않음", async client => { await client.query("UPDATE order_items SET cancel_confirmed_at=$2 WHERE id=$1", [unconfirmed.item, day(3)]); await flush(client); await stopAt(unconfirmed, day(3))(client); }, [bounded, ""]],
    ["같은 판매자의 다른 주문이 확인한 시각", stopAt(unconfirmed, odd), [" AND id=p_item", " AND cancel_confirmed_at=p_at"]],
    ["다른 판매자의 주문이 확인한 시각", stopAt(unconfirmed, foreignOdd), ["seller_id=p_seller AND id=p_item", "cancel_confirmed_at=p_at"]],
    ["같은 transaction에 있는 다른 주문의 CAN-01", async client => { const c = cases[2]!, o = await w.order(client, a, c.start); await w.step(client, a, o, { ...c.steps[0]!, collect: "seen" }, { source: collected, at: day(1) }); await stopAt(unconfirmed, day(1))(client); }, ["c.order_item_id=p_item AND ", ""]],
    ["확인 시각이 있는데 같은 transaction의 CAN-01이 가리키는 클레임을 처음 본 시각", bothBases(day(1)), ["IF i.cancel_confirmed_at IS NOT NULL THEN", "IF i.cancel_confirmed_at IS NOT NULL AND p_at=i.cancel_confirmed_at THEN"]],
  ];
  for (const [label, run, [from, to]] of denials) { refused(await attempt(a, run), needs, label); assert.equal(await attempt(a, run, () => without(basis, from, to)), undefined, `${label}: 규칙을 뺀 변이에서도 거부됨`); }
  // 목록에 없는 전이(TRN-ORD-42)를 전이 표에만 더하면 수집 시각은 거부된다. 판매처 시각은 그대로 된다.
  w.rules.set("TRN-ORD-42", { ...w.rules.get("TRN-ORD-19")!, transition_id: "TRN-ORD-42" });
  const addRule = () => without("so_transition_rules", "('TRN-ORD-34',", "('TRN-ORD-42','fulfillment','공급사불가','이행중단','fulfillment_runs','state','fulfillment_id'),\n('TRN-ORD-34',");
  const unlisted = (source: "channel" | "collection_confirmation") => async (client: pg.Client) => { const o = await w.order(client, a, soldOut.start); await w.step(client, a, o, { ...soldOut.steps[0]!, moves: ["TRN-ORD-42"] }, { source, at: day(3) }); };
  assert.equal(await attempt(a, unlisted("channel"), addRule), undefined); refused(await attempt(a, unlisted(collected), addRule), needs, "목록에 없는 전이");
  assert.equal(await attempt(a, unlisted(collected), async () => { await addRule(); await without(basis, "'TRN-ORD-34')", "'TRN-ORD-34','TRN-ORD-42')"); }), undefined, "전이 목록 변이"); w.rules.delete("TRN-ORD-42");
  // 다섯 전이는 목록에서 하나씩 빼면 그 전이만 막힌다.
  for (const stop of new Set(cases.map(c => c.stop))) { const c = cases.find(x => x.stop === stop && x.label !== "처음 수집 때 이미 취소 완료(CAN-01)")!, run = async (client: pg.Client) => { const o = await w.order(client, a, c.start, c.self); for (const s of c.steps) await w.step(client, a, o, s, w.timing(c, false)); }; assert.equal(await attempt(a, run), undefined, stop); refused(await attempt(a, run, () => without(basis, `'${stop}'`, "'없는 전이'")), needs, `${stop}을 뺀 변이`); }
  process.stdout.write(`통과 CS06 근거가 아닌 시각 ${denials.length}종과 목록에 없는 전이 거부, 규칙을 뺀 변이 ${denials.length + 1}종과 전이를 하나씩 뺀 변이 ${new Set(cases.map(c => c.stop)).size}종이 드러남\n`);

  // CS07: 처음 확인한 시각을 덮지 못한다.
  const rewrite = (at: Date | null) => (client: pg.Client) => client.query("UPDATE order_items SET cancel_confirmed_at=$2,external_observed_at=$3 WHERE id=$1", [confirmed.item, at, day(4)]), once = "처음 확인한 취소 완료 시각 변경 금지";
  for (const [label, at] of [["나중 시각", day(4)], ["이른 시각", hours(day(1), -1)]] as const) { refused(await attempt(a, rewrite(at)), once, label); assert.equal(await attempt(a, rewrite(at), () => db.query("ALTER TABLE order_items DISABLE TRIGGER cancel_confirmed_once")), undefined, `${label}: trigger를 끈 변이`); }
  for (const at of [day(1), null]) assert.equal(await attempt(a, rewrite(at)), undefined); assert.equal(await attempt(a, async client => { await rewrite(null)(client); await rewrite(day(4))(client); }), undefined, "NULL로 바로잡고 다시 확인");
  assert.equal(await attempt(a, async client => { await rewrite(day(1))(client); await stopAt(confirmed, day(1))(client); }), undefined, "재수집이 되풀이된 뒤에도 처음 시각");
  const settled = (await w.play(a, shippedCases[0]!, false)).order, stopped = await w.facts(settled.item), whole = (await w.play(a, reply, false)).order, wholeFacts = await w.facts(whole.item);
  await saved(a, client => client.query("UPDATE order_items SET cancel_confirmed_at=NULL WHERE id=ANY($1)", [[settled.item, whole.item]]));
  assert.deepEqual(await w.facts(settled.item), stopped); assert.deepEqual(await w.facts(whole.item), wholeFacts); assert(wholeFacts.mask_due_at);
  await saved(a, client => returned(client, a, settled, marked)); assert(same((await w.facts(settled.item)).mask_due_at, hours(marked, 720)));
  process.stdout.write("통과 CS07 확인 시각을 나중·이른 시각으로 덮으면 23514(변이 2종), 처음 적기·같은 값·NULL은 됨, 이행중단 뒤 NULL로 바꿔도 stopped_at·기한 유지와 반송 처리 가능\n");

  // CS08: 종결 상태로 저장하면서 닫지 않으면 commit 때 거부한다.
  const unclosed = (state: string, later = false) => async (client: pg.Client) => {
    const cancelled = state === "취소완료", back = closing[state]![0]!.startsWith("TRN-RET"), o = await w.order(client, a, [cancelled ? "TRN-ORD-04" : "TRN-ORD-01"]);
    if (cancelled) await w.move(client, a, o.run, "TRN-ORD-07", day(1), { stopped_at: day(1) }, { terminal_time_source: "channel" });
    const c = back ? await insert(client, "claims", { seller_id: a.seller, order_item_id: o.item, sales_source_id: a.source, external_claim_key: o.item, origin: "channel", kind: "return", external_status_raw: "합성", observed_at: day(1), return_state: "접수감지" }) : await w.claim(client, a, o.item, day(1));
    for (const t of closing[state]!) await w.move(client, a, c, t, day(2)); if (later) await client.query("UPDATE claims SET closed_at=$2 WHERE id=$1", [c, day(2)]);
  };
  for (const state of planned) {
    refused(await attempt(a, unclosed(state)), "종결한 클레임의 closed_at 누락", state); assert.equal(await attempt(a, unclosed(state, true)), undefined, `${state}: 두 문장으로 닫기`);
    assert.equal(await attempt(a, unclosed(state), () => without("so_retention_source_evidence", "closed_at IS NULL AND coalesce", "false AND coalesce")), undefined, `${state}: 규칙을 뺀 변이`);
  }
  process.stdout.write(`통과 CS08 종결 상태 ${planned.length}가지를 닫지 않고 저장하면 23514, 같은 transaction의 두 문장으로 닫기는 됨, 변이 1종\n`);

  // CS09: 직전 판이 남긴 닫지 못한 클레임. migration은 건수만 알리고, 문서의 SQL로 찾고 고친다.
  const migration = await readFile(`migrations/${target}`, "utf8"), notice = migration.slice(migration.indexOf("DO $$ DECLARE n bigint"), migration.indexOf("-- migrate:down")); const warnings: string[] = []; db.on("notice", x => { if (x.severity === "WARNING") warnings.push(x.message ?? ""); });
  await db.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); await db.query(notice); await db.query("COMMIT"); assert.deepEqual(warnings, [`T277-163: 종결했지만 closed_at이 없는 클레임 ${stale.length}건. DB.md §26.5`]);
  for (const x of stale) assert.equal((await db.query("SELECT closed_at v FROM claims WHERE id=$1", [x.order.claim])).rows[0].v, null, "migration은 채우지 않음");
  await begin(db, a, "sellerorder_owner"); const listed = (await documented("find-unclosed")(db)).rows; await db.query("COMMIT");
  assert.deepEqual(listed.map(r => [r.seller_id, r.claim_id, r.state, r.closed_at.getTime()]).sort(), stale.map(x => [x.who.seller, x.order.claim, x.state, marked.getTime()]).sort());
  const facts = new Map<string, Row>(); for (const x of stale) facts.set(x.label, await w.facts(x.order.item));
  refused(await attempt(a, client => client.query("UPDATE claims SET external_status_raw='재수집' WHERE id=$1", [kept.order.claim])), "종결한 클레임의 closed_at 누락", "고치기 전에는 다른 열도 바꾸지 못함");
  for (const who of [a, b]) { await begin(db, who, "sellerorder_owner"); const fixed = await documented("fix-unclosed", ["seller"])(db, who.seller); await db.query("COMMIT"); assert.equal(fixed.rowCount, stale.filter(x => x.who === who).length); }
  for (const x of stale) {
    const was = facts.get(x.label)!, is = await w.facts(x.order.item); assert(same(is.closed_at, marked), x.label);
    assert(same(is.mask_due_at, x.label === "이미 가린 주문의 늦은 취소" ? was.mask_due_at as Date : x.stopped ? hours(marked, 720) : null), `${x.label}: 기한`);
    if (x.stopped) { await purge(x.who, x.order.item); assert.equal((await w.facts(x.order.item)).named, false, x.label); }
  }
  // 이 판 전에 가린 주문은 같은 단계로 다시 돈다. 근거 열쇠가 바뀌지 않는다.
  assert.equal(await purge(a, oldMasked.order.item), oldMasked.step);
  assert.equal((await db.query("SELECT count(*)::int n FROM claims WHERE closed_at IS NULL AND coalesce(cancel_state,return_state)=ANY(so_claim_terminal_states())")).rows[0].n, 0);
  process.stdout.write(`통과 CS09 직전 판의 닫지 못한 클레임 ${stale.length}건을 WARNING으로 알리고 그대로 둠, 문서의 SQL로 찾고 고치면 기한이 생겨 가려짐, 전에 가린 주문의 파기 단계는 그대로\n`);

  // CS10: 권한과 되돌리기
  for (const name of ["so_claim_terminal_states()", "so_stop_collection_basis(uuid,uuid,text,timestamptz,xid8)", "so_cancel_confirmed_once()"]) for (const role of ["sellerorder_app", "sellerorder_auth", "sellerorder_cleanup", "sellerorder_connector", "sellerorder_delivery"]) assert.equal((await db.query("SELECT has_function_privilege($1,$2,'EXECUTE') x", [role, name])).rows[0].x, false, `${role} ${name}`);
  const full = await structure(blank), writer = await empty.client("sellerorder_app"); await blank.query("BEGIN"); const c = await fixture(blank); await blank.query("COMMIT"); const v = workbench(blank, writer); await v.load();
  const downRefused = async (message: string) => { const error = (await outcome(rollback(empty.env))).error as Refused, output = `${error?.stdout}\n${error?.stderr}`; assert(output.includes("55000") && output.includes(message), output); assert.deepEqual(await structure(blank), full); };
  const wipe = async (item: string) => { await blank.query("BEGIN; SET LOCAL session_replication_role=replica"); await blank.query("DELETE FROM state_events WHERE claim_id IN (SELECT id FROM claims WHERE order_item_id=$1) OR fulfillment_id IN (SELECT id FROM fulfillment_runs WHERE order_item_id=$1)", [item]); for (const table of ["claims", "shipments", "order_recipients", "fulfillment_runs", "order_items"]) await blank.query(`DELETE FROM ${table} WHERE ${table === "shipments" ? "fulfillment_id IN (SELECT id FROM fulfillment_runs WHERE order_item_id=$1)" : `${table === "order_items" ? "id" : "order_item_id"}=$1`}`, [item]); await blank.query("COMMIT"); };
  const closedOne = (await v.play(c, shippedCases[0]!, true)).order; await begin(writer, c); await v.move(writer, c, closedOne.claim!, "TRN-CAN-22", marked, { closed_at: marked }, { actor_type: "owner", actor_id: c.user }); await writer.query("COMMIT");
  await downRefused("닫힌 출고후취소확인 클레임이 남아 있음"); await wipe(closedOne.item);
  for (const x of [reply, soldOut]) { const o = (await v.play(c, x, false)).order; await downRefused("TRN-CAN-01 없이 저장한 수집 시각이 남아 있음"); await wipe(o.item); }
  // 직전 판도 받던 기록은 막지 않는다.
  for (const [x, channel] of [[reply, true], [cases[0]!, false], [cases[2]!, false], [shippedCases[0]!, true]] as const) assert.equal((await v.play(c, x, channel)).error, undefined);
  await rollback(empty.env); assert.deepEqual(await structure(blank), previousStructure, "down 뒤의 구조"); await empty.migrate(through); assert.deepEqual(await structure(blank), full, "다시 up한 구조");
  await e.migrate(); await empty.migrate();
  process.stdout.write("통과 CS10 새 함수 세 개는 앱 역할이 실행할 수 없음, 새로 허용한 기록 두 종류가 하나라도 있으면 down 55000, 직전 판도 받던 기록만 있으면 down과 up이 되고 구조가 같음\n");
} finally { await e.close(); await empty.close(); await rm(before, { recursive: true }); await rm(through, { recursive: true }); }
