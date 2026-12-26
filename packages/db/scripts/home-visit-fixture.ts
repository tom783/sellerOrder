import type pg from "pg";
import { id, insert } from "./g11-fixture.ts";
import { workbench, type Row, type Who } from "./cancel-stop-fixture.ts";
import { linked } from "./order-link-fixture.ts";

// T277-186 홈 안내가 세는 사실의 시험 자료. 실제 전이와 지연 검사를 거쳐 저장한다. 격리 PG17 전용.
export const kst = (text: string) => new Date(`${text.replace(" ", "T")}${text.length === 16 ? ":00" : ""}+09:00`);
export type Order = { item: string; run: string };
export type Seller = Who & { toss: string };
// 같은 이름의 함수를 앞에 두어 계약 문장을 고치지 않고 시각만 정한다. test.now가 비면 실제 시각이다.
export const testClock = `CREATE SCHEMA test_clock; GRANT USAGE ON SCHEMA test_clock TO PUBLIC;
 CREATE FUNCTION test_clock.clock_timestamp() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT coalesce(nullif(current_setting('test.now',true),'')::timestamptz,pg_catalog.clock_timestamp()) $$`;
export async function begin(client: pg.Client, who: { seller: string | null; user: string }, now?: Date) {
  await client.query("BEGIN; SET LOCAL ROLE sellerorder_app; SET LOCAL search_path=test_clock,pg_catalog,public");
  await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true),set_config('test.now',$3,true)", [who.seller, who.user, now?.toISOString() ?? ""]);
}
export async function committed<T>(client: pg.Client, who: { seller: string | null; user: string }, run: () => Promise<T>, now?: Date): Promise<T> {
  await begin(client, who, now);
  try { const value = await run(); await client.query("COMMIT"); return value; } catch (error) { await client.query("ROLLBACK"); throw error; }
}

export async function awayBench(db: pg.Client, app: pg.Client) {
  const w = workbench(db, app); await w.load(); let minute = 0;
  const tossSource = (who: Who) => insert(db, "sales_sources", { seller_id: who.seller, kind: "toss", label: "합성 판매처" });
  async function order(client: pg.Client, who: Seller, at: Date, source = who.toss): Promise<Order> {
    const s = { seller_id: who.seller };
    const parent = await insert(client, "orders", { ...s, sales_source_id: source, external_order_id: id(), origin: source === who.toss ? "channel" : "manual", ordered_at: at });
    const item = await insert(client, "order_items", { ...s, order_id: parent, sales_source_id: source, external_order_item_id: id(), sale_option_id: who.option, ...await linked(client, s.seller_id, source, who.option), quantity: 3, name_snapshot: "합성", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: at });
    const run = await insert(client, "fulfillment_runs", { ...s, order_item_id: item, supplier_id: who.supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" });
    await w.move(client, who, run, "TRN-ORD-01", at); return { item, run };
  }
  // 전이 이름 뒤의 !는 판매자가 누른 것이다.
  const actor = (who: Who, step: string): [string, Row] => step.endsWith("!") ? [step.slice(0, -1), { actor_type: "owner", actor_id: who.user }] : [step, {}];
  // 차수 하나를 끝까지 옮긴다. 전달됨에 이르면 든 주문을 같은 transaction에서 발주전송됨으로 옮긴다.
  async function send(client: pg.Client, who: Seller, orders: Order[], at: Date, path = ["TRN-PO-01", "TRN-PO-03", "TRN-PO-06"], more: Row = {}) {
    const s = { seller_id: who.seller }, supplier = (more.supplier_id as string | undefined) ?? who.supplier;
    const batch = await insert(client, "purchase_orders", { ...s, supplier_id: supplier, scheduled_at: new Date(at.getTime() + ++minute), channel_snapshot: "trade_link", mode_snapshot: "automatic", template_revision: 0, send_idempotency_key: id(), state: "차수열림", ...more });
    for (const o of orders) {
      const line = await insert(client, "po_lines", { ...s, batch_id: batch, fulfillment_id: o.run, order_item_id: o.item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: [], quantity: 3, supplier_id: supplier });
      await client.query("INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(seller_id,order_item_id) DO UPDATE SET fulfillment_id=excluded.fulfillment_id,batch_id=excluded.batch_id,line_id=excluded.line_id", [who.seller, o.item, o.run, batch, line]);
    }
    await advance(client, who, batch, orders, at, path); return batch;
  }
  async function advance(client: pg.Client, who: Seller, batch: string, orders: Order[], at: Date, path: string[]) {
    for (const step of path) {
      const [transition, by] = actor(who, step), to = w.rules.get(transition)!.to_state;
      if (to === "전송중" || transition === "TRN-PO-30") await client.query("UPDATE purchase_orders SET frozen_at=coalesce(frozen_at,$2) WHERE id=$1", [batch, at]);
      // 실패는 공급처가 받지 못한 것이 확실한 까닭을 적는다. 까닭이 없으면 받았을 수 있어 그 줄을 끝내지 못한다(DB.md §31).
      if (to !== "전달됨") { await w.move(client, who, batch, transition, at, {}, transition === "TRN-PO-07" ? { ...by, reason_code: "post_failed" } : by); continue; }
      const proof = await insert(client, "delivery_attempts", { seller_id: who.seller, batch_id: batch, channel: "합성", ...(by.actor_type ? { confirmation_kind: "seller", confirmed_by: who.user } : { confirmation_kind: "webhook", provider_app_ref: "합성", provider_event_id: id() }), confirmed_at: at });
      const event = await w.move(client, who, batch, transition, at, {}, by);
      await client.query("UPDATE purchase_orders SET delivered_at=$2,delivery_attempt_id=$3,delivery_evidence_event_id=$4 WHERE id=$1", [batch, at, proof, event]);
      for (const o of orders) if ((await client.query("SELECT state FROM fulfillment_runs WHERE id=$1", [o.run])).rows[0].state === "발주대기") await w.move(client, who, o.run, "TRN-ORD-08", at);
    }
  }
  async function shipment(client: pg.Client, who: Seller, o: Order, source: string, at: Date) {
    const revision = (await client.query("SELECT coalesce(max(revision),0)::integer+1 n FROM shipments WHERE fulfillment_id=$1", [o.run])).rows[0].n;
    await client.query("UPDATE shipments SET superseded_at=clock_timestamp() WHERE fulfillment_id=$1 AND superseded_at IS NULL", [o.run]);
    const key = await insert(client, "shipments", { seller_id: who.seller, fulfillment_id: o.run, revision, carrier_code: "합성", tracking_number_raw: "1", tracking_number_key: id(), validation_result: {}, submitted_by: who.user, source, observed_at: at });
    await client.query("UPDATE fulfillment_runs SET current_shipment_id=$2 WHERE id=$1", [o.run, key]); return key;
  }
  // 이행 전이를 차례로 옮긴다. "송장:출처"는 새 송장 판이다.
  async function ship(client: pg.Client, who: Seller, o: Order, at: Date, path = ["송장:trade_link", "TRN-ORD-10", "TRN-ORD-20", "TRN-ORD-24"]) {
    for (const step of path) {
      if (step.startsWith("송장:")) { await shipment(client, who, o, step.slice(3), at); continue; }
      const [transition, by] = actor(who, step), done = w.rules.get(transition)!.to_state === "발송처리완료";
      await w.move(client, who, o.run, transition, at, done ? { dispatched_confirmed_at: at } : {}, done ? { ...by, terminal_time_source: "shipment_confirmation" } : by);
    }
  }
  // 품절로 답한 주문의 앞 줄을 끝낸다. 다음 send가 새 차수에 싣고 배정을 옮긴다.
  async function reopen(client: pg.Client, who: Seller, o: Order, at: Date) {
    await w.move(client, who, o.run, "TRN-ORD-16", at);
    await release(client, o, at);
    await w.move(client, who, o.run, "TRN-ORD-18", at);
  }
  // 보내지 못한 주문의 줄을 끝낸다. 이행은 발주대기 그대로다.
  const release = (client: pg.Client, o: Order, at: Date) => client.query("UPDATE po_lines SET ended_at=$2 WHERE fulfillment_id=$1 AND ended_at IS NULL", [o.run, at]);
  // 재조회에 실패해 빠진 기록. override면 판매자가 "확인 없이 보내기"로 다시 넣은 것이다.
  const exclude = (client: pg.Client, who: Seller, batch: string, o: Order, at: Date, override = false) => insert(client, "po_exclusions", { seller_id: who.seller, batch_id: batch, order_item_id: o.item, reason: "재조회 실패", checked_at: at, ...(override ? { override_by: who.user, override_at: at } : {}) });
  // 송장을 받은 뒤의 취소 요청. 판매처에서 철회된 것을 정기 조회로 확인해 보류가 풀린다. press면 그 사이 판매자가 "지금 확인"을 눌렀다.
  async function hold(client: pg.Client, who: Seller, o: Order, at: Date, press = false) {
    const claim = await insert(client, "claims", { seller_id: who.seller, order_item_id: o.item, sales_source_id: who.toss, external_claim_key: id(), origin: "channel", kind: "cancel", external_status_raw: "합성", observed_at: at, cancel_state: "감지됨" });
    if (press) await client.query("SELECT so_insert_command_receipt('owner',$1,'requestShipmentSync',$2,$3)", [who.user, id(), "0".repeat(64)]);
    await w.move(client, who, claim, "TRN-CAN-17", at, { closed_at: at });
  }
  // 송장을 올리는 작업. 결과를 모르면 다시 조회하고, 이행은 그동안 송장반영중에 머문다. !는 판매자가 누른 재조회(reconcileJob)다.
  async function job(client: pg.Client, who: Seller, o: Order, at: Date, path: string[]) {
    const s = { seller_id: who.seller, input_revision: 0 }, kind = "shipment.write", policy_revision = "합성";
    const key = await insert(client, "jobs", { ...s, kind, read_write: "write", method: "api", execution_location: "server", scheduled_at: at, available_at: at, idempotency_key: id(), policy_revision, state: "예약됨" });
    await insert(client, "job_input_snapshots", { ...s, job_id: key, kind, policy_revision, initial_scheduled_at: at, enqueue_cause: "selectedItems" });
    const now = (await client.query("SELECT i.mutation_revision item,s.id shipment FROM order_items i JOIN shipments s ON s.seller_id=i.seller_id AND s.fulfillment_id=$2 AND s.superseded_at IS NULL WHERE i.id=$1", [o.item, o.run])).rows[0];
    await insert(client, "job_input_targets", { ...s, job_id: key, order_item_id: o.item, item_revision: now.item, fulfillment_id: o.run, shipment_id: now.shipment });
    const lease = { not_after: new Date(Date.now() + 3600000), recovery_epoch: 1, attempt_count: 1, lease_generation: 1 };
    for (const raw of path) { const [step, by] = actor(who, raw); await w.move(client, who, key, step, at, step === "TRN-JOB-01" ? lease : step === "TRN-JOB-17" ? { ...lease, confirmed_absent_retry_count: 1, attempt_count: 2, lease_generation: 2 } : {}, by); }
  }
  // 교환 재발송 이행. 앞 이행을 끝내고 같은 상품주문에 새로 만든다.
  async function replacement(client: pg.Client, who: Seller, o: Order, at: Date): Promise<Order> {
    const claim = await insert(client, "claims", { seller_id: who.seller, order_item_id: o.item, sales_source_id: who.toss, external_claim_key: id(), origin: "channel", kind: "exchange", external_status_raw: "합성", observed_at: at, return_state: "접수감지" });
    await client.query("UPDATE fulfillment_runs SET ended_at=$2 WHERE id=$1", [o.run, at]);
    const run = await insert(client, "fulfillment_runs", { seller_id: who.seller, order_item_id: o.item, supplier_id: who.supplier, kind: "replacement", replacement_claim_id: claim, prior_run_id: o.run, option_snapshot: {}, components_snapshot: [], state: "신규" });
    await w.move(client, who, run, "TRN-ORD-01", at); return { item: o.item, run };
  }
  return { w, tossSource, order, send, advance, shipment, ship, reopen, release, exclude, hold, job, replacement };
}
export type AwayBench = Awaited<ReturnType<typeof awayBench>>;
