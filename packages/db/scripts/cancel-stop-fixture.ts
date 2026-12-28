import assert from "node:assert/strict";
import type pg from "pg";
import { id, insert } from "./g11-fixture.ts";
import type { fixture } from "./supplier-template-test.ts";
import { linked } from "./order-link-fixture.ts";

// T277-163 이행중단의 시험 자료. 고치기 전과 뒤에 같은 순서를 그대로 돌린다. 격리 PG17 전용.
export type Who = Awaited<ReturnType<typeof fixture>>;
export type Row = Record<string, unknown>;
export type Refused = (Error & { code: string; stdout?: string; stderr?: string }) | undefined;
// 가림(30일)과 5년 파기까지 실제로 돌리려고 지난 날짜를 쓴다.
export const day = (n: number) => new Date(Date.UTC(2019, 5, 1) + n * 86400000);
export const hours = (at: Date, n: number) => new Date(at.getTime() + n * 3600000);
export const same = (a: Date | null, b: Date | null) => a?.getTime() === b?.getTime();
export async function begin(client: pg.Client, who: { seller: string | null; user: string }, role = "sellerorder_app") {
  await client.query(`BEGIN; SET LOCAL ROLE ${role}`);
  await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]);
}
export const flush = (client: pg.Client) => client.query("SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED");

// 한 transaction. collect는 그 transaction이 판매처를 읽었는지다(done = 취소 완료를 확인함).
export type Step = { at: number; collect?: "seen" | "done"; claim?: true; moves: string[] };
export type Case = { stop: string; label: string; self?: true; start: string[]; steps: Step[]; shipped?: true };
const sent = ["TRN-ORD-01", "TRN-ORD-08"];
export const cases: Case[] = [
  { stop: "TRN-ORD-34", label: "처음 수집 때 이미 취소 완료(CAN-01)", start: ["TRN-ORD-02"], steps: [{ at: 1, collect: "done", claim: true, moves: ["TRN-CAN-01", "TRN-ORD-34"] }] },
  { stop: "TRN-ORD-34", label: "취소 요청을 먼저 보고 나중 수집에서 완료(CAN-01)", start: ["TRN-ORD-02"], steps: [{ at: 1, collect: "seen", claim: true, moves: [] }, { at: 3, collect: "done", moves: ["TRN-CAN-01", "TRN-ORD-34"] }] },
  { stop: "TRN-ORD-07", label: "처음 수집 때 이미 취소 완료(CAN-01)", start: ["TRN-ORD-04"], steps: [{ at: 1, collect: "done", claim: true, moves: ["TRN-CAN-01", "TRN-ORD-07"] }] },
  { stop: "TRN-ORD-07", label: "취소 요청을 먼저 보고 나중 수집에서 완료(CAN-02, 09)", start: ["TRN-ORD-04"], steps: [{ at: 1, collect: "seen", claim: true, moves: ["TRN-CAN-02"] }, { at: 3, collect: "done", moves: ["TRN-CAN-09", "TRN-ORD-07"] }] },
  { stop: "TRN-ORD-19", label: "클레임 없이 판매자가 판매처에서 품절 취소", start: [...sent, "TRN-ORD-16"], steps: [{ at: 3, collect: "done", moves: ["TRN-ORD-19"] }] },
  { stop: "TRN-ORD-19", label: "취소 요청을 먼저 보고 나중 수집에서 완료(CAN-02, 09)", start: [...sent, "TRN-ORD-16"], steps: [{ at: 1, collect: "seen", claim: true, moves: ["TRN-CAN-02"] }, { at: 3, collect: "done", moves: ["TRN-CAN-09", "TRN-ORD-19"] }] },
  { stop: "TRN-ORD-28", label: "취소 완료 수집(CAN-20) 뒤 공급사가 중지함", start: sent, steps: [{ at: 1, collect: "done", claim: true, moves: ["TRN-ORD-12", "TRN-CAN-20"] }, { at: 2, moves: ["TRN-ORD-14", "TRN-CAN-21", "TRN-ORD-28"] }] },
  { stop: "TRN-ORD-28", label: "취소 요청(CAN-03), 회신 전에 완료 수집, 그 뒤 중지함", start: sent, steps: [{ at: 1, collect: "seen", claim: true, moves: ["TRN-ORD-12", "TRN-CAN-03"] }, { at: 2, collect: "done", moves: [] }, { at: 3, moves: ["TRN-ORD-14", "TRN-CAN-21", "TRN-ORD-28"] }] },
  { stop: "TRN-ORD-28", label: "중지함(CAN-04)이 먼저, 완료 수집이 나중(CAN-09)", start: sent, steps: [{ at: 1, collect: "seen", claim: true, moves: ["TRN-ORD-12", "TRN-CAN-03"] }, { at: 2, moves: ["TRN-ORD-14", "TRN-CAN-04"] }, { at: 3, collect: "done", moves: ["TRN-CAN-09", "TRN-ORD-28"] }] },
  { stop: "TRN-ORD-28", label: "무응답(CAN-06) 뒤 늦은 중지함(CAN-29)", start: sent, steps: [{ at: 1, collect: "done", claim: true, moves: ["TRN-ORD-12", "TRN-CAN-20"] }, { at: 2, moves: ["TRN-CAN-06"] }, { at: 3, moves: ["TRN-ORD-14", "TRN-CAN-29", "TRN-ORD-28"] }] },
  { stop: "TRN-ORD-28", label: "자체 출고: 완료 수집(CAN-28) 뒤 아직 안 보냈어요(CAN-29)", self: true, start: ["TRN-ORD-01", "TRN-ORD-37"], steps: [{ at: 1, collect: "done", claim: true, moves: ["TRN-ORD-13", "TRN-CAN-28"] }, { at: 2, moves: ["TRN-ORD-14", "TRN-CAN-29", "TRN-ORD-28"] }] },
  { stop: "TRN-ORD-31", label: "취소 완료 수집(CAN-20) 뒤 이미 출고(CAN-05)", shipped: true, start: sent, steps: [{ at: 1, collect: "done", claim: true, moves: ["TRN-ORD-12", "TRN-CAN-20"] }, { at: 2, moves: ["TRN-ORD-15", "TRN-CAN-05", "TRN-ORD-31"] }] },
  { stop: "TRN-ORD-31", label: "이미 출고(CAN-05)가 먼저, 완료 수집이 나중", shipped: true, start: sent, steps: [{ at: 1, collect: "seen", claim: true, moves: ["TRN-ORD-12", "TRN-CAN-03"] }, { at: 2, moves: ["TRN-ORD-15", "TRN-CAN-05"] }, { at: 3, collect: "done", moves: ["TRN-ORD-31"] }] },
  { stop: "TRN-ORD-31", label: "미가입 공급처(CAN-23, 24)의 이미 출고(CAN-26)", shipped: true, start: sent, steps: [{ at: 1, collect: "done", claim: true, moves: ["TRN-ORD-12", "TRN-CAN-23"] }, { at: 2, moves: ["TRN-CAN-24"] }, { at: 3, moves: ["TRN-ORD-15", "TRN-CAN-26", "TRN-ORD-31"] }] },
  { stop: "TRN-ORD-31", label: "자체 출고: 완료 수집(CAN-28) 뒤 이미 보냈어요(CAN-08)", self: true, shipped: true, start: ["TRN-ORD-01", "TRN-ORD-37"], steps: [{ at: 1, collect: "done", claim: true, moves: ["TRN-ORD-13", "TRN-CAN-28"] }, { at: 2, moves: ["TRN-ORD-15", "TRN-CAN-08", "TRN-ORD-31"] }] },
];

export type Order = { item: string; run: string; claim: string | undefined };
type Time = { source: "channel" | "collection_confirmation"; at: Date };
export function workbench(db: pg.Client, app: pg.Client) {
  const rules = new Map<string, Record<string, string>>();
  const load = async () => { rules.clear(); for (const r of (await db.query("SELECT * FROM so_transition_rules()")).rows) rules.set(r.transition_id, r); };
  async function move(client: pg.Client, who: Who, key: string, transition_id: string, at: Date, extra: Row = {}, event: Row = {}) {
    const r = rules.get(transition_id); assert(r, transition_id); const names = Object.keys(extra);
    const changed = await client.query(`UPDATE ${r.target_table} SET ${r.state_column}=$2,version=version+1${names.map((k, i) => `,${k}=$${i + 4}`).join("")} WHERE id=$1 AND ${r.state_column}=$3 RETURNING version`, [key, r.to_state, r.from_state, ...names.map(k => extra[k])]);
    assert.equal(changed.rowCount, 1, `${transition_id}: 앞 상태가 아님`);
    return insert(client, "state_events", { seller_id: who.seller, domain: r.domain, [r.event_column!]: key, transition_id, from_state: r.from_state, to_state: r.to_state, aggregate_version: changed.rows[0].version, actor_type: "system", occurred_at: at, policy_revision: "T277-163", correlation_id: id(), ...event });
  }
  // 받는 사람 정보가 든 주문 하나. self면 발송 확정한 자체 출고 차수에 넣는다.
  async function order(client: pg.Client, who: Who, start: string[], self = false): Promise<Order> {
    const s = { seller_id: who.seller }, base = day(0);
    const parent = await insert(client, "orders", { ...s, sales_source_id: who.source, external_order_id: id(), origin: "manual", ordered_at: base });
    const item = await insert(client, "order_items", { ...s, order_id: parent, sales_source_id: who.source, external_order_item_id: id(), sale_option_id: who.option, ...await linked(client, s.seller_id, who.source, who.option), quantity: 1, name_snapshot: "감귤", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: base });
    await insert(client, "order_recipients", { ...s, order_item_id: item, encrypted_name: Buffer.from("합성"), privacy_state: "보관" });
    const supplier = self ? await insert(client, "suppliers", { ...s, name: "자체", kind: "self", contact_ref: "합성", delivery_channel: "manual", send_mode: "review", confirmation_due_rule: "합성" }) : who.supplier;
    const run = await insert(client, "fulfillment_runs", { ...s, order_item_id: item, supplier_id: supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" });
    let rest = start;
    if (self) {
      const batch = await insert(client, "purchase_orders", { ...s, supplier_id: supplier, scheduled_at: base, channel_snapshot: "self", mode_snapshot: "review", template_revision: 0, send_idempotency_key: id(), state: "차수열림" });
      await move(client, who, run, start[0]!, base); rest = start.slice(1);
      const line = await insert(client, "po_lines", { ...s, batch_id: batch, fulfillment_id: run, order_item_id: item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: [], quantity: 1, supplier_id: supplier });
      await insert(client, "po_assignments", { ...s, order_item_id: item, fulfillment_id: run, batch_id: batch, line_id: line });
      await move(client, who, batch, "TRN-PO-01", base); await move(client, who, batch, "TRN-PO-30", base, { frozen_at: base });
    }
    for (const t of rest) await move(client, who, run, t, base);
    return { item, run, claim: undefined };
  }
  const claim = (client: pg.Client, who: Who, item: string, at: Date) => insert(client, "claims", { seller_id: who.seller, order_item_id: item, sales_source_id: who.source, external_claim_key: id(), origin: "channel", kind: "cancel", external_status_raw: "합성", observed_at: at, cancel_state: "감지됨" });
  const collect = (client: pg.Client, item: string, at: Date, done: boolean) => client.query("UPDATE order_items SET external_observed_at=$2,cancel_confirmed_at=CASE WHEN $3 THEN coalesce(cancel_confirmed_at,$2) ELSE cancel_confirmed_at END WHERE id=$1", [item, at, done]);
  const ship = (client: pg.Client, who: Who, run: string, at: Date) => insert(client, "shipments", { seller_id: who.seller, fulfillment_id: run, revision: 1, carrier_code: "합성", tracking_number_raw: "1", tracking_number_key: id(), validation_result: {}, submitted_by: who.user, source: "manual", observed_at: at });
  // 이행중단 한 번을 저장하는 데까지 step대로 간다. time은 이행중단에 적을 시각과 출처다.
  async function step(client: pg.Client, who: Who, o: Order, s: Step, time: Time) {
    const at = day(s.at);
    if (s.collect) await collect(client, o.item, at, s.collect === "done");
    if (s.claim) o.claim = await claim(client, who, o.item, at);
    for (const t of s.moves) {
      if (t === "TRN-ORD-15") await ship(client, who, o.run, at);
      const r = rules.get(t)!;
      if (r.domain === "fulfillment") await (r.to_state === "이행중단" ? move(client, who, o.run, t, time.at, { stopped_at: time.at }, { terminal_time_source: time.source }) : move(client, who, o.run, t, at));
      // 취소 완료를 확인한 수집이 닫는 클레임은 이행중단과 같은 시각, 회신이 닫는 클레임은 회신 시각이다.
      else { const when = ["TRN-CAN-01", "TRN-CAN-09"].includes(t) ? time.at : at; await move(client, who, o.claim!, t, when, r.to_state === "취소완료" ? { closed_at: when } : {}); }
    }
  }
  const done = (c: Case) => day(c.steps.find(s => s.collect === "done")!.at);
  const timing = (c: Case, channel: boolean): Time => channel ? { source: "channel", at: hours(done(c), -5) } : { source: "collection_confirmation", at: done(c) };
  // 각 step을 따로 commit한다. 거부되면 그 오류를 돌려주고 멈춘다.
  async function play(who: Who, c: Case, channel: boolean, until = c.steps.length) {
    await begin(app, who); const o = await order(app, who, c.start, c.self); await app.query("COMMIT");
    let error: Refused;
    for (const s of c.steps.slice(0, until)) {
      await begin(app, who);
      try { await step(app, who, o, s, timing(c, channel)); await app.query("COMMIT"); } catch (e) { error = e as Refused; await app.query("ROLLBACK"); break; }
    }
    return { order: o, error };
  }
  const facts = async (item: string) => (await db.query("SELECT f.state,f.stopped_at,c.cancel_state,c.closed_at,r.mask_due_at,r.masked_at,r.encrypted_name IS NOT NULL named,i.retention_base_at,i.record_purge_due_at,i.retention_basis FROM order_items i JOIN fulfillment_runs f ON f.order_item_id=i.id AND f.ended_at IS NULL JOIN order_recipients r ON r.order_item_id=i.id LEFT JOIN claims c ON c.order_item_id=i.id WHERE i.id=$1", [item])).rows[0];
  return { rules, load, move, order, claim, collect, ship, step, play, timing, done, facts };
}
