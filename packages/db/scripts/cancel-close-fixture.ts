import assert from "node:assert/strict";
import type pg from "pg";
import { begin, day, flush, workbench, type Refused, type Row, type Who } from "./cancel-stop-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { blocked, outcome } from "./g11-test-env.ts";

// T277-171 취소가 온 주문을 끝내는 전이(DB.md §29)의 시험 자료. 지난 날짜로 만들어 가림과 5년 파기까지 실제로 돌린다. 격리 PG17 전용.
export { begin, day, flush, type Refused, type Row, type Who };
/** 자체 출고, 미가입 공급처, 연결된 공급처. */
export const kinds = ["self", "manual", "trade_link"] as const;
export type Kind = typeof kinds[number];
export const states = ["신규", "매칭필요", "발주대기", "발주보류", "발주전송됨", "공급사확인", "출고중지요청", "출고중지됨", "공급사불가", "송장수령", "송장오류", "송장반영중", "반영확인필요", "발송처리완료", "이행중단", "발송 뒤 가림", "중단 뒤 가림"] as const;
export type State = typeof states[number];
export type Order = { kind: Kind; item: string; run: string; batch: string; line: string; supplier: string; claim: string };
/** 공급처의 답까지 간 뒤의 길. 자체 출고는 발주전송됨을 거치지 않는다. */
const after = (state: State): string[] => ({ 공급사확인: ["ORD-09"], 출고중지요청: ["ORD-12"], 출고중지됨: ["ORD-12", "ORD-14"], 공급사불가: ["ORD-16"], 송장수령: ["ORD-10"], 송장오류: ["ORD-10", "ORD-22"], 송장반영중: ["ORD-10", "ORD-20"], 반영확인필요: ["ORD-10", "ORD-20", "ORD-25"], 발송처리완료: ["ORD-10", "ORD-20", "ORD-24"], 이행중단: ["ORD-16", "ORD-19"], "발송 뒤 가림": ["ORD-10", "ORD-20", "ORD-24"], "중단 뒤 가림": ["ORD-16", "ORD-19"] } as Partial<Record<State, string[]>>)[state] ?? [];
const SELF: Record<string, string | undefined> = { "ORD-09": undefined, "ORD-12": "ORD-13", "ORD-16": "ORD-17", "ORD-10": "ORD-11" };

export function bench(db: pg.Client, app: pg.Client) {
  const w = workbench(db, app);
  /** 이행이나 클레임이나 차수를 한 번 옮긴다. TRN-을 뺀 이름. 종결 시각 열은 사건의 시각과 같게 적는다. */
  async function move(client: pg.Client, who: Who, key: string, name: string, at: Date | string, extra: Row = {}, event: Row = {}) {
    const r = w.rules.get(`TRN-${name}`); assert(r, name); let set: Row = {}, more: Row = {};
    if (r.domain === "fulfillment" && r.to_state === "이행중단") { set = { stopped_at: at }; more = { terminal_time_source: "channel" }; }
    if (r.domain === "fulfillment" && r.to_state === "발송처리완료") { set = { dispatched_confirmed_at: at }; more = { terminal_time_source: "shipment_confirmation" }; }
    if (r.domain === "cancel" && ["취소완료", "취소거부됨", "고객철회됨", "출고후취소확인"].includes(r.to_state!)) set = { closed_at: at };
    if (r.domain === "return" && ["처리완료", "거부완료", "고객철회됨"].includes(r.to_state!)) set = { closed_at: at };
    if (name === "CAN-22") more = { actor_type: "owner", actor_id: who.user };
    return w.move(client, who, key, `TRN-${name}`, at as Date, { ...set, ...extra }, { ...more, ...event });
  }
  const suppliers = new Map<string, string>();
  async function supplier(client: pg.Client, who: Who, kind: Kind, name = "처음") {
    const key = `${who.seller} ${kind} ${name}`, had = suppliers.get(key); if (had) return had;
    const made = await insert(client, "suppliers", { seller_id: who.seller, name: `${kind} ${name} ${id()}`, kind: kind === "self" ? "self" : "supplier", contact_ref: "합성", delivery_channel: "manual", send_mode: "review", confirmation_due_rule: "합성" }); suppliers.set(key, made); return made;
  }
  /** 차수를 하나 열고 이 이행의 줄과 배정을 넣는다. */
  async function place(client: pg.Client, who: Who, o: { item: string; run: string }, kind: Kind, to: string) {
    const made = await lineOnly(client, who, o, kind, to); await insert(client, "po_assignments", { seller_id: who.seller, order_item_id: o.item, fulfillment_id: o.run, batch_id: made.batch, line_id: made.line }); return made;
  }
  async function lineOnly(client: pg.Client, who: Who, o: { item: string; run: string }, kind: Kind, to: string) {
    const s = { seller_id: who.seller }, batch = await insert(client, "purchase_orders", { ...s, supplier_id: to, scheduled_at: new Date(day(0).getTime() + ++hour * 60000), channel_snapshot: kind, mode_snapshot: "review", template_revision: 0, send_idempotency_key: id(), state: "차수열림" });
    const line = await insert(client, "po_lines", { ...s, batch_id: batch, fulfillment_id: o.run, order_item_id: o.item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: [], quantity: 1, supplier_id: to });
    return { batch, line };
  }
  /** 끝나지 않은 줄을 끝내고 배정을 뺀다. */
  async function free(client: pg.Client, o: { run: string }) { for (const l of (await client.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE fulfillment_id=$1 AND ended_at IS NULL RETURNING batch_id,order_item_id", [o.run])).rows) await client.query("SELECT so_release_ended_assignment($1,$2)", [l.batch_id, l.order_item_id]); }
  let hour = 0;
  /** 차수를 보낸다. 자체 출고는 발송 확정이다. */
  async function sending(client: pg.Client, who: Who, batch: string, at: Date) { await move(client, who, batch, "PO-01", at); await move(client, who, batch, "PO-03", at, { frozen_at: at }); }
  async function send(client: pg.Client, who: Who, o: { run: string; batch: string }, kind: Kind, at = day(0)) {
    if (kind === "self") { await move(client, who, o.batch, "PO-01", at); await move(client, who, o.batch, "PO-30", at, { frozen_at: at }); return move(client, who, o.run, "ORD-37", at); }
    await sending(client, who, o.batch, at); const ev = id(), attempt = await insert(client, "delivery_attempts", { seller_id: who.seller, batch_id: o.batch, channel: "portal", provider_app_ref: "합성", provider_event_id: id(), confirmation_kind: "webhook", confirmed_at: at });
    await move(client, who, o.batch, "PO-06", at, { delivered_at: at, delivery_evidence_event_id: ev, delivery_attempt_id: attempt }, { id: ev }); return move(client, who, o.run, "ORD-08", at);
  }
  const step = (kind: Kind, name: string) => kind === "self" && name in SELF ? SELF[name] : name;
  /** 정한 상태까지 간 주문. 보낸 뒤의 일은 done(기본 day 1)에 일어난다. 저장(commit)까지 한다. */
  async function make(who: Who, kind: Kind, state: State, done = day(1), confirmed = false): Promise<Order> {
    await begin(app, who); const s = await supplier(app, who, kind), o = await w.order(app, who, []);
    await app.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [o.run, s]);
    let at = { batch: "", line: "" };
    if (state === "매칭필요") await move(app, who, o.run, "ORD-02", day(0));
    else if (state === "발주보류") await move(app, who, o.run, "ORD-04", day(0));
    else if (state !== "신규") { await move(app, who, o.run, "ORD-01", day(0)); at = await place(app, who, o, kind, s); if (state !== "발주대기") await send(app, who, { ...o, ...at }, kind); }
    for (const name of after(state)) { const t = step(kind, name); if (!t) continue; if (name === "ORD-10") await w.ship(app, who, o.run, done); if (t === "ORD-19") await w.collect(app, o.item, done, true); await move(app, who, o.run, t, done); }
    if (confirmed) await w.collect(app, o.item, done, true);
    await app.query("COMMIT"); const made = { kind, item: o.item, run: o.run, ...at, supplier: s, claim: "" };
    if (state.endsWith("가림")) await mask(who, o.item); return made;
  }
  /** 보내고 품절로 답한(answer) 주문을 부른 쪽의 transaction 안에서 만든다. */
  async function make2(client: pg.Client, who: Who, kind: Kind, answer = true): Promise<Order> { const s = await supplier(client, who, kind), o = await w.order(client, who, []); await client.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [o.run, s]); await move(client, who, o.run, "ORD-01", day(0)); const at = await place(client, who, o, kind, s); await send(client, who, { ...o, ...at }, kind); if (answer) await move(client, who, o.run, step(kind, "ORD-16")!, day(1)); return { kind, item: o.item, run: o.run, ...at, supplier: s, claim: "" }; }
  /** 회수와 검수를 거쳐 판매처가 교환을 승인한 데까지. 재발송은 이때부터 기다린다. */
  async function approve(client: pg.Client, who: Who, claim: string, at: Date) { for (const n of ["RET-01", "RET-02", "RET-03", "RET-06"]) await move(client, who, claim, n, at); }
  /** 공급사가 보냈고 판매처에 발송 처리까지 끝난 이행. 교환 재발송은 송장을 받은 때 교환과 함께 끝난다(DB.md §32.2). */
  async function finish(client: pg.Client, who: Who, o: { run: string; kind?: Kind; swap?: string }, at: Date) { await w.ship(client, who, o.run, at);
    if (o.swap) { await move(client, who, o.run, o.kind === "self" ? "ORD-11" : "ORD-10", at); await move(client, who, o.swap, "RET-07", at); return void await move(client, who, o.run, "ORD-45", at); }
    for (const n of ["ORD-10", "ORD-20", "ORD-24"]) await move(client, who, o.run, n, at); }
  /** 끝난 이행 뒤의 교환 재발송. 교환 클레임(swap)은 승인돼 재발송을 기다리고, 재발송은 공급처에 보낸 데까지 간다. sent가 false면 줄만 넣은 발주대기다. */
  async function reship(client: pg.Client, who: Who, o: Order, to: string, at = day(6), sent = true, arrived = true): Promise<Order & { swap: string }> {
    await free(client, o); await client.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [o.run]);
    const swap = await insert(client, "claims", { seller_id: who.seller, order_item_id: o.item, sales_source_id: who.source, external_claim_key: id(), origin: "channel", kind: "exchange", external_status_raw: "합성", observed_at: at, return_state: "접수감지" });
    if (arrived) await approve(client, who, swap, at);
    else for (const name of ["RET-01", "RET-04", "RET-06"]) await move(client, who, swap, name, at);
    const run = await insert(client, "fulfillment_runs", { seller_id: who.seller, order_item_id: o.item, supplier_id: to, kind: "replacement", replacement_claim_id: swap, prior_run_id: o.run, option_snapshot: {}, components_snapshot: [], state: "신규" });
    await move(client, who, run, "ORD-01", at); const p = await place(client, who, { item: o.item, run }, o.kind, to); if (sent) await send(client, who, { run, batch: p.batch }, o.kind, at); return { ...o, run, ...p, supplier: to, swap };
  }
  const facts = async (o: { item: string }) => (await db.query("SELECT r.mask_due_at,r.masked_at,r.encrypted_name IS NOT NULL named,i.retention_base_at,i.record_purge_due_at,i.retention_basis,i.retention_fixed_at,(SELECT state FROM fulfillment_runs f WHERE f.order_item_id=i.id AND f.ended_at IS NULL) state,(SELECT jsonb_agg(c.cancel_state ORDER BY c.created_at) FROM claims c WHERE c.order_item_id=i.id) claims FROM order_items i LEFT JOIN order_recipients r ON r.order_item_id=i.id WHERE i.id=$1", [o.item])).rows[0];
  /** 앱이 주기로 부르는 가리기. 기한이 안 됐으면 거부된다. */
  async function mask(who: Who, item: string) { await begin(db, who, "sellerorder_cleanup"); try { const r = (await db.query("SELECT so_purge_pii('order_item',$1) x", [item])).rows[0].x as string; await db.query("COMMIT"); return r; } catch (e) { await db.query("ROLLBACK"); throw e; } }
  /** 5년 기록 파기. 되돌린다. */
  async function purge(who: Who, item: string) { await begin(db, who, "sellerorder_owner"); const r = await outcome(db.query("SELECT so_purge_record_primitive('order_item',$1) n", [item])); await db.query("ROLLBACK"); return r.error as Refused; }
  const claim = (client: pg.Client, who: Who, o: { item: string }, at = day(2), more: Row = {}) => insert(client, "claims", { seller_id: who.seller, order_item_id: o.item, sales_source_id: who.source, external_claim_key: id(), origin: "channel", kind: "cancel", external_status_raw: "합성", observed_at: at, cancel_state: "감지됨", ...more });
  /** 한 transaction을 실제로 commit한다. */
  async function save<T>(who: Who, run: (c: pg.Client) => Promise<T>, client = app) { await begin(client, who); try { const r = await run(client); await client.query("COMMIT"); return r; } catch (e) { await client.query("ROLLBACK"); throw e; } }
  /** commit 때의 검사까지 돌리고 되돌린다. mutate는 규칙을 뺀 변이다. */
  async function attempt(who: Who, run: (c: pg.Client) => Promise<unknown>, mutate?: () => Promise<unknown>): Promise<Refused> {
    if (mutate) { await db.query("BEGIN"); try { await mutate(); await db.query("SET LOCAL ROLE sellerorder_app"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]); await run(db); await flush(db); return undefined; } catch (e) { return e as Refused; } finally { await db.query("ROLLBACK"); } }
    await begin(app, who); try { await run(app); await flush(app); return undefined; } catch (e) { return e as Refused; } finally { await app.query("ROLLBACK"); }
  }
  return { ...w, move, supplier, place, lineOnly, free, sending, send, make, make2, approve, finish, reship, facts, mask, purge, claim, save, attempt, step };
}
/** 함수 본문의 한 조각을 바꾼 변이. 조각은 하나여야 한다. */
export async function without(db: pg.Client, name: string, from: string, to: string) {
  const body = (await db.query("SELECT pg_get_functiondef(oid) d FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [name])).rows[0].d as string;
  assert.equal(body.split(from).length, 2, `${name}: ${from}`); await db.query(body.replace(from, () => to));
}

/** 정한 조건이 없던 때의 자료를 심는다. 본문의 조각을 바꾼 채 앱 역할로 저장하고 검사까지 돌린 뒤 본문을 되돌려 commit한다. */
export async function planted(db: pg.Client, who: Who, change: Change, run: Run) {
  const body = async () => (await db.query("SELECT pg_get_functiondef(oid) d FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [change[0]])).rows[0].d as string, was = await body(); await db.query("BEGIN");
  try { await without(db, ...change); await db.query("SET LOCAL ROLE sellerorder_app"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]); const r = await run(db); await flush(db); await db.query("RESET ROLE"); await db.query(was); await db.query("COMMIT"); assert.equal(await body(), was); return r; } catch (e) { await db.query("ROLLBACK"); throw e; }
}

export type C = pg.Client; export type Run = (c: C) => Promise<unknown>; export type Change = [name: string, from: string, to: string];
export const said = (r: Refused) => r ? `${r.code} ${r.message}` : "저장됨";
/** 저장되는 것과 거부되는 것. 거부마다 changes로 그 조건을 뺀 변이를 함께 돌린다. */
export function judge(db: pg.Client, b: ReturnType<typeof bench>, who: Who) {
  let count = 0; const killed = (more = 0) => count += more;
  const yes = async (label: string, run: Run) => assert.equal(said(await b.attempt(who, run)), "저장됨", label);
  /** then은 변이에서 나와야 할 결과다. 다른 규칙이 이어서 막으면 그 문장을 적는다. */
  async function no(label: string, run: Run, message: string, changes: Change[] = [], then = "저장됨", code = "23514") {
    assert.equal(said(await b.attempt(who, run)), `${code} ${message}`, label);
    if (changes.length) { const r = said(await b.attempt(who, run, async () => { for (const m of changes) await without(db, ...m); })); assert(then === "저장됨" ? r === then : r.includes(then), `${label}: 변이에서 ${r}`); killed(1); }
  }
  /** 받아야 하는 저장. change는 그것을 막게 되는 변이이고 want는 그때의 거부다. */
  async function keep(label: string, run: Run, want: string, change: Change | (() => Promise<unknown>)) { await yes(label, run); const r = said(await b.attempt(who, run, typeof change === "function" ? change : () => without(db, ...change))); assert.equal(r, `23514 ${want}`, `${label}: 변이`); killed(1); }
  return { yes, no, keep, killed };
}
/** A가 move를 쓰고, B가 touch를 쓰다 A를 기다리고, A가 같은 클레임에 after를 쓴다. root를 주면 두 세션이 모두 그것을 먼저 부른다(DB.md §32.8). [A, B]의 끝. */
export async function weave(db: pg.Client, one: pg.Client, two: pg.Client, who: Who, move: Run, after: Run, touch: Run, root?: Run): Promise<[string, string]> {
  const pid = async (c: pg.Client) => (await c.query("SELECT pg_backend_pid() p")).rows[0].p as number, p1 = await pid(one), p2 = await pid(two); await begin(one, who); await begin(two, who); if (root) await root(one); await move(one);
  const b = outcome((async () => { if (root) await root(two); await touch(two); })()); await blocked(db, p2, p1); const end = async (c: pg.Client, r: { error?: unknown }) => { const last = r.error ? r : await outcome(c.query("COMMIT")); if (last.error) await c.query("ROLLBACK"); return said(last.error as Refused); };
  const first = await end(one, await outcome(after(one))); return [first, await end(two, await b)];
}
