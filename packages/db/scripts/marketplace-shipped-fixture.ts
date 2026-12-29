import assert from "node:assert/strict";
import type pg from "pg";
import { day, type bench, type C, type Order, type Row, type Run, type Who } from "./cancel-close-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { linked } from "./order-link-fixture.ts";

// T277-242 판매처에서 이미 발송된 주문(DB.md §36)의 시험 자료. 서버가 지킬 순서를 흉내 내며 제품 코드가 아니다. 격리 PG17 전용.
export type Basis = "dispatch_status" | "dispatched_at" | "claim";
/** 끝내는 전이의 앞 상태. 49~52는 발주하기 전, 53~59는 발주한 뒤다. */
export const endings = { 49: "신규", 50: "매칭필요", 51: "발주대기", 52: "발주보류", 53: "발주전송됨", 54: "공급사확인", 55: "공급사불가", 56: "출고중지요청", 57: "출고중지됨", 58: "송장수령", 59: "송장오류" } as const;
export type Ending = keyof typeof endings;
export const before = (n: Ending) => n <= 52;
export const talk = {
  cancel: "열린 취소가 있는 주문은 판매처의 발송으로 끝낼 수 없음", basis: "판매처에서 발송을 확인한 근거 필요", system: "판매처에서 읽은 발송은 시스템만 기록", ours: "우리가 만든 교환 재발송 건은 판매처의 발송으로 끝내지 않음",
  after: "발주한 뒤에는 판매처의 발송 상태나 발송 시각으로만 끝낼 수 있음", claim: "반품이나 교환이 들어온 주문만 그것을 근거로 끝낼 수 있음", theirs: "판매처가 만든 교환 재발송 주문은 반품이나 교환만으로 끝낼 수 없음",
  file: "받은 파일을 전했는지 답하기 전에는 발송처리완료로 끝낼 수 없음", result: "보내기의 결과가 나오기 전에는 발송처리완료로 끝낼 수 없음", start: "보내기 전에 판매처에서 발송된 주문이 남은 발주서는 보낼 수 없음", order: "사건은 상태를 바꾼 뒤에 기록",
  once: "판매처 발송 시각과 끝낸 근거는 끝날 때 한 번만 기록", other: "판매처의 발송을 근거로 끝낸 주문(TRN-ORD-49~59)에만 끝낸 근거를 기록",
  press: "발주한 뒤 판매처의 발송으로 끝난 주문만 공급처가 보낸 것이 아니라고 표시", owner: "공급처가 보낸 것이 아니라는 표시는 대표만 기록", sent: "공급처의 송장이 있는 주문은 공급처가 보낸 것이 아니라고 표시할 수 없음", self: "자체 출고 주문은 공급처가 보낸 것이 아니라고 표시할 수 없음",
};
export function shipped(b: ReturnType<typeof bench>, who: Who) {
  const s = { seller_id: who.seller };
  /** 판매처의 발송으로 끝낸다. 근거가 발송 시각이면 발송 시각을 함께 적는다. */
  const end = (o: { run: string }, n: number, basis: Basis | null = "dispatch_status", x: { at?: Date | string; time?: Date | string | null; event?: Row } = {}): Run => c =>
    b.move(c, who, o.run, `ORD-${n}`, x.at ?? day(2), { marketplace_close_basis: basis, marketplace_dispatched_at: x.time === undefined ? (basis === "dispatched_at" ? day(1) : null) : x.time }, x.event);
  /** 판매처에서 읽은 송장을 지금 송장으로 하고 앞 송장을 이력으로 남긴다. */
  const track = (o: { run: string }, number: string, more: Row = {}, current = true, history = true): Run => async c => {
    const last = (await c.query("SELECT coalesce(max(revision),0)::int n FROM shipments WHERE fulfillment_id=$1", [o.run])).rows[0].n as number;
    if (history) await c.query("UPDATE shipments SET superseded_at=clock_timestamp() WHERE fulfillment_id=$1 AND superseded_at IS NULL", [o.run]);
    const key = await insert(c, "shipments", { ...s, fulfillment_id: o.run, revision: last + 1, carrier_code: null, tracking_number_raw: number, tracking_number_key: number, validation_result: {}, submitted_by: null, source: "marketplace", observed_at: day(2), ...more });
    if (current) await c.query("UPDATE fulfillment_runs SET current_shipment_id=$2 WHERE id=$1", [o.run, key]); return key;
  };
  /** 공급처나 대표가 넣은 송장과 그 번호의 예약. */
  const ours = (o: { run: string; item: string }, number: string): Run => async c => {
    const last = (await c.query("SELECT coalesce(max(revision),0)::int n FROM shipments WHERE fulfillment_id=$1", [o.run])).rows[0].n as number;
    await c.query("UPDATE shipments SET superseded_at=clock_timestamp() WHERE fulfillment_id=$1 AND superseded_at IS NULL", [o.run]);
    const key = await insert(c, "shipments", { ...s, fulfillment_id: o.run, revision: last + 1, carrier_code: "합성", tracking_number_raw: number, tracking_number_key: number, validation_result: {}, submitted_by: who.user, source: "manual", observed_at: day(1) });
    await c.query("UPDATE fulfillment_runs SET current_shipment_id=$2 WHERE id=$1", [o.run, key]); await reserve(o, key, number)(c); return key;
  };
  const reserve = (o: { item: string }, shipment: string, number: string): Run => c => insert(c, "tracking_reservations", { ...s, order_item_id: o.item, shipment_id: shipment, tracking_number_key: number });
  /** 이행의 상태를 두고 판만 올리며 사건을 남긴다(60·61·62). from과 to를 바꾸면 규칙을 어긴 사건이다. */
  const note = (o: { run: string }, n: number, x: { at?: Date; event?: Row; set?: Row } = {}): Run => async c => {
    const rule = b.rules.get(`TRN-ORD-${n}`)!, more = Object.entries(x.set ?? {});
    const row = (await c.query(`UPDATE fulfillment_runs SET version=version+1${more.map(([k], i) => `,${k}=$${i + 2}`).join("")} WHERE id=$1 RETURNING version`, [o.run, ...more.map(m => m[1])])).rows[0]; assert(row, "이행 없음");
    return insert(c, "state_events", { ...s, domain: "fulfillment", fulfillment_id: o.run, transition_id: `TRN-ORD-${n}`, from_state: rule.from_state, to_state: rule.to_state, aggregate_version: row.version, actor_type: n === 61 ? "system" : "owner", actor_id: n === 61 ? null : who.user, occurred_at: x.at ?? day(3), policy_revision: "T277-242", correlation_id: id(), ...x.event });
  };
  const goods = (c: C, o: { item: string }, kind: "return" | "exchange", more: Row = {}) => insert(c, "claims", { ...s, order_item_id: o.item, sales_source_id: who.source, external_claim_key: id(), origin: "channel", kind, external_status_raw: "합성", observed_at: day(1), return_state: "접수감지", ...more });
  /** 처음 읽은 주문. 받는 사람 정보를 넣지 않는다. */
  async function fresh(c: C, more: Row = {}, recipient = false): Promise<Order> {
    const parent = await insert(c, "orders", { ...s, sales_source_id: who.source, external_order_id: id(), origin: "manual", ordered_at: day(0) });
    const item = await insert(c, "order_items", { ...s, order_id: parent, sales_source_id: who.source, external_order_item_id: id(), sale_option_id: who.option, ...await linked(c, who.seller!, who.source, who.option), quantity: 1, name_snapshot: "감귤", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: day(0), ...more });
    if (recipient) await insert(c, "order_recipients", { ...s, order_item_id: item, encrypted_name: Buffer.from("합성"), privacy_state: "보관" });
    const run = await insert(c, "fulfillment_runs", { ...s, order_item_id: item, supplier_id: who.supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" });
    return { kind: "manual", item, run, batch: "", line: "", supplier: who.supplier, claim: "" };
  }
  const facts = async (db: pg.Client, o: { run: string }) => (await db.query("SELECT f.state,f.version::int,f.marketplace_close_basis basis,f.marketplace_dispatched_at at,f.dispatched_confirmed_at confirmed,f.current_shipment_id current,i.mutation_revision::int revision,i.recipient_not_collected skipped,(SELECT string_agg(h.source||':'||h.tracking_number_key||CASE WHEN h.superseded_at IS NULL THEN '' ELSE '(이력)' END,', ' ORDER BY h.revision) FROM shipments h WHERE h.fulfillment_id=f.id) shipments,(SELECT string_agg(r.tracking_number_key,', ') FROM tracking_reservations r WHERE r.order_item_id=i.id) reserved FROM fulfillment_runs f JOIN order_items i ON i.id=f.order_item_id WHERE f.id=$1", [o.run])).rows[0];
  const all = (...runs: Run[]): Run => async c => { for (const r of runs) await r(c); };
  return { end, track, ours, reserve, note, goods, fresh, facts, all };
}
