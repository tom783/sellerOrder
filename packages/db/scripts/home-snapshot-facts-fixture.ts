import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { id, insert } from "./g11-fixture.ts";
import { outcome } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-259 새 홈 조회 값(DB.md §30)의 시험 자료. 격리 PG17 전용.
export type Row = Record<string, unknown>;
export type Refused = (Error & { code: string; constraint?: string; table?: string; detail?: string; where?: string }) | undefined;
export const files = ["20261226020000_claim_deadline_precision.sql", "20261226020100_claim_deadline_validate.sql", "20261226020200_home_snapshot_facts.sql"];
const visibility = createHash("sha256").update("새 홈 합성 가림").digest();
// 연결되지 않은 주문의 판매처 원문. 오류 글에 나오면 안 된다.
export const SECRET = "비밀 판매 상품명";

export type Shop = Awaited<ReturnType<typeof shop>>;

// 연결된 주문, 연결되지 않은 주문, 직접 주문을 하나씩 두고 클레임, 송장, 차수에서 빠진 기록을 붙인다. 업무 trigger는 끄고 넣는다.
export async function shop(db: pg.Client) {
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT");
  await db.query("BEGIN; SET LOCAL session_replication_role=replica");
  const s = { seller_id: a.seller! }, now = new Date();
  const toss = await insert(db, "sales_sources", { ...s, kind: "toss", label: "토스" });
  const listing = (state: string, external: string | null, option: string) => insert(db, "sales_listings", { ...s, sales_source_id: toss, source_listing_key: id(), external_product_id: external, product_name_raw: SECRET, option_text_raw: option, mapping_state: state });
  const linkedListing = await listing("연결됨", "P-1", "연결 옵션"), looseListing = await listing("발견됨", "P-2", "끊긴 옵션");
  const rule = (retired: Date | null, of: string, external: string) => insert(db, "mapping_rules", { ...s, listing_id: of, sales_source_id: toss, external_product_id: external, option_text_exact: "연결 옵션", sale_option_id: a.option, quantity_multiplier: 1, revision: 1, approved_by: a.user, approved_at: now, retired_at: retired });
  // looseListing은 전에 연결했다가 끊은 줄이다. 주문에 남은 옛 옵션은 연결이 아니다.
  await rule(null, linkedListing, "P-1"); await rule(now, looseListing, "P-2");
  const product = await insert(db, "products", { ...s, name: "다른 상품", default_supplier_id: a.supplier }), third = await insert(db, "products", { ...s, name: "주문과 상관없는 상품", default_supplier_id: a.supplier });
  const otherOption = await insert(db, "sale_options", { ...s, product_id: product, name: "다른 옵션" });
  const tossOrder = await insert(db, "orders", { ...s, sales_source_id: toss, external_order_id: id(), origin: "channel", ordered_at: now });
  const order = (of: string, option: string | null = a.option) => insert(db, "order_items", { ...s, order_id: tossOrder, sales_source_id: toss, external_order_item_id: id(), listing_id: of, sale_option_id: option, quantity: 1, name_snapshot: "주문의 이름", option_snapshot: "주문의 옵션", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: now });
  const linked = await order(linkedListing), loose = await order(looseListing);
  // moved는 다른 상품이던 줄을 뒤에 지금 상품으로 바꾼 주문, unset은 연결하기 전에 끝나 옵션이 비어 있는데 줄은 뒤에 연결한 주문이다.
  const moved = await order(linkedListing, otherOption), unset = await order(linkedListing, null);
  // 옵션을 정하지 않은 직접 주문
  const bare = await insert(db, "order_items", { ...s, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), sale_option_id: null, quantity: 1, name_snapshot: SECRET, option_snapshot: "직접 옵션", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: now });
  const run = (item: string) => insert(db, "fulfillment_runs", { ...s, order_item_id: item, supplier_id: a.supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" });
  const linkedRun = await run(linked), looseRun = await run(loose);
  const claim = (item: string, kind: string, state: string) => insert(db, "claims", { ...s, order_item_id: item, sales_source_id: toss, external_claim_key: id(), origin: "channel", kind, external_status_raw: "합성", observed_at: now, ...(kind === "cancel" ? { cancel_state: state } : { return_state: state }) });
  const cancel = await claim(linked, "cancel", "출고됨"), exchange = await claim(linked, "exchange", "재발송대기"), looseClaim = await claim(loose, "return", "회수진행"), direct = await claim(a.item, "cancel", "감지됨"), movedClaim = await claim(moved, "return", "회수진행"), unsetClaim = await claim(unset, "return", "회수진행");
  const ship = (client: pg.Client, of: string, revision: number, number: string) => insert(client, "shipments", { ...s, fulfillment_id: of, revision, carrier_code: "합성택배", tracking_number_raw: number, tracking_number_key: id(), validation_result: {}, submitted_by: a.user, source: "manual", observed_at: now });
  const shipment = await ship(db, linkedRun, 1, "옛 송장"), looseShipment = await ship(db, looseRun, 1, "끊긴 주문의 송장");
  const batch = (at: string) => insert(db, "purchase_orders", { ...s, supplier_id: a.supplier, scheduled_at: at, channel_snapshot: "manual", mode_snapshot: "manual", template_revision: 0, send_idempotency_key: id(), state: "차수열림" });
  const kst = async (days: number, time: string) => (await db.query("SELECT ((((now() AT TIME ZONE 'Asia/Seoul')::date+$1::int)+$2::time) AT TIME ZONE 'Asia/Seoul')::text t", [days, time])).rows[0].t as string;
  const today = await batch(await kst(0, "23:59")), tomorrow = await batch(await kst(1, "00:00"));
  for (const item of [linked, loose, a.item]) for (const batch_id of [today, tomorrow]) await insert(db, "po_exclusions", { ...s, batch_id, order_item_id: item, reason: "재조회 실패", checked_at: now });
  const cause = await insert(db, "exceptions", { ...s, kind: "template_required_missing", cause_domain: "order_item", cause_id: linked, category: "발주", immediate_action: false, state: "열림" });
  await insert(db, "exception_targets", { ...s, exception_id: cause, order_item_id: linked });
  await db.query("COMMIT");
  return { ...a, s, toss, linkedListing, looseListing, other: product, third, linked, loose, moved, unset, bare, movedClaim, unsetClaim, linkedRun, looseRun, cancel, exchange, looseClaim, direct, shipment, looseShipment, today, tomorrow, cause, ship, kst };
}

export async function begin(client: pg.Client, who: { seller: string | null; user: string }, role = "sellerorder_app", level = "REPEATABLE READ") {
  await client.query(`BEGIN ISOLATION LEVEL ${level}; SET LOCAL ROLE ${role}`);
  await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]);
}
// 한 시도를 되돌리며 결과만 본다. 미룬 검사까지 돌린다.
export async function attempt(client: pg.Client, run: () => Promise<unknown>) {
  await client.query("SAVEPOINT attempt"); const error = (await outcome(run())).error as Refused;
  await client.query("ROLLBACK TO SAVEPOINT attempt"); return error;
}
export async function home(client: pg.Client, who: { seller: string | null; user: string }, more: Row = {}, products: string[] = []) {
  const s = { seller_id: who.seller }, common = { ...s, actor_user_id: who.user, visibility_digest: visibility };
  const covered = (snapshot_id: string, dataset: string) => insert(client, "read_snapshot_coverage", { ...s, snapshot_id, dataset, state: "complete", observed_as_of: new Date(), stale: false });
  const source = await insert(client, "read_snapshots", { ...common, kind: "connection_rows", request_fingerprint_salt: randomBytes(32) }); await covered(source, "connection_rows");
  const token = await insert(client, "read_snapshot_tokens", { ...s, snapshot_id: source, kind: "listing_connection_rows" });
  const root = await insert(client, "read_snapshots", { ...common, kind: "home", request_fingerprint_salt: randomBytes(32), connection_token_id: token, ...more });
  await insert(client, "read_snapshot_tokens", { ...s, snapshot_id: root, kind: "home" });
  for (const dataset of ["products", "tasks", "dispatches"]) await covered(root, dataset);
  for (const [n, product_id] of products.entries()) await insert(client, "read_snapshot_products", { ...s, snapshot_id: root, product_id, product_name: "상품", normalized_name: "상품", registered_position: n + 1, urgent_position: n + 1, work_position: n + 1 });
  return { root, source };
}
let position = 0;
const place = (who: Shop, root: string) => ({ ...who.s, snapshot_id: root, category: "발주·상품", relation: "product", urgent: false, position: ++position, product_ids: [who.product], exception_ids: [who.cause] });
export const orderTask = (client: pg.Client, who: Shop, root: string, more: Row = {}) => insert(client, "read_snapshot_tasks", { ...place(who, root), action_key: "template_input", target_kind: "order_item", target_id: who.linked, facts_version: 1, ...more });
export const claimTask = (client: pg.Client, who: Shop, root: string, more: Row = {}) => insert(client, "read_snapshot_tasks", { ...place(who, root), category: "클레임", action_key: "claim", target_kind: "claim", target_id: who.cancel, facts_version: 1, claim_type: "cancel", ...more });
export const looseTask = (client: pg.Client, who: Shop, root: string, more: Row = {}) => claimTask(client, who, root, { target_id: who.looseClaim, claim_type: "return", relation: "unlinked_claim", product_ids: [], ...more });
export const excluded = (client: pg.Client, who: Shop, root: string, more: Row = {}) => insert(client, "read_snapshot_excluded_orders", { ...who.s, snapshot_id: root, order_item_id: who.linked, reason: "exchange_check", product_id: who.product, task_state: "none", ...more });

// 만료시킨다. 저장 시각은 guard가 정하므로 guard를 끄고 옮긴다.
export async function expire(db: pg.Client, roots: string[]) {
  await db.query("BEGIN; ALTER TABLE read_snapshots DISABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens DISABLE TRIGGER read_snapshot_guard");
  await db.query("WITH t AS MATERIALIZED(SELECT clock_timestamp()-interval '1 second' v) UPDATE read_snapshots SET as_of=t.v-interval '900 seconds',expires_at=t.v,forget_at=t.v+interval '86400 seconds' FROM t WHERE id=ANY($1::uuid[])", [roots]);
  await db.query("UPDATE read_snapshot_tokens t SET expires_at=s.expires_at,forget_at=s.forget_at FROM read_snapshots s WHERE s.id=t.snapshot_id AND s.id=ANY($1::uuid[])", [roots]);
  await db.query("ALTER TABLE read_snapshots ENABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens ENABLE TRIGGER read_snapshot_guard; COMMIT");
}
