import { randomUUID } from "node:crypto";
import type { fixture } from "../pg-fixture.ts";
import { businessDay } from "./business-day.ts";

type Fixture = Awaited<ReturnType<typeof fixture>>;
type Owner = Awaited<ReturnType<Fixture["owner"]>>;
type Row = Record<string, unknown>;
const hour = 3_600_000;
function datesFrom(at: Date) {
  const base = Math.floor(at.getTime() / 1000) * 1000;
  const kstDay = (n: number) => Math.floor((base + 9 * hour) / (24 * hour)) + n;
  return {
    /** 기준 시각부터 n시간 뒤(초 단위). */
    hours: (n: number) => new Date(base + n * hour),
    /** 한국 시간 n일 뒤 그날의 끝. 날짜만 아는 기한의 저장 형식이다(DB.md §27.8). */
    dayEnd: (n: number) => new Date((kstDay(n) + 1) * 24 * hour - 9 * hour - 1),
    /** 한국 시간 n일 뒤 h시. */
    kstAt: (n: number, h: number) => new Date(kstDay(n) * 24 * hour + (h - 9) * hour),
  };
}
export type HomeDates = ReturnType<typeof datesFrom>;
export const { hours, dayEnd, kstAt } = datesFrom(new Date());
export const when = (at: Date, dateOnly = false) => ({ precision: dateOnly ? "date" : "datetime", date: new Date(at.getTime() + 9 * hour).toISOString().slice(0, 10), at: dateOnly ? null : at.toISOString() });

/** 각 시험의 합성 자료와 기대 날짜가 서버와 같은 업무 시계에서 시작한다. */
export async function homeBusinessDay(pg: Fixture) {
  const start = await businessDay(pg);
  return async () => {
    await start();
    const { rows } = await pg.setup.query<{ at: Date }>("SELECT clock_timestamp() AS at");
    return datesFrom(rows[0]!.at);
  };
}

/** 상태 전이를 거치지 않고 여러 상태의 원천을 바로 넣는 합성 자료. CHECK는 그대로 걸린다. */
export function homeValues(pg: Fixture, owner: Owner, atHours = hours) {
  const put = async (table: string, row: Row) => {
    const full: Row = { id: randomUUID(), seller_id: owner.sellerId, ...row }, keys = Object.keys(full);
    await pg.setup.query(`INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map((_, index) => `$${index + 1}`).join(",")})`, Object.values(full));
    return full.id as string;
  };
  const build = async <T>(work: () => Promise<T>) => {
    await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
    try { const result = await work(); await pg.setup.query("COMMIT"); return result; } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  };
  let source = "";
  return { put, build,
    /** 판매처 하나(직접)만 남겨 수집 범위를 complete로 둔다. */
    async source(label = "직접 판매") {
      await pg.setup.query("UPDATE sales_sources SET retired_at=now() WHERE seller_id=$1", [owner.sellerId]);
      source = await put("sales_sources", { kind: "manual", label }); return source;
    },
    /** 수집이 끝난 판매처를 더한다. complete=false면 주문 수집이 한 번도 성공하지 않았다. */
    async remote(label: string, complete = true) {
      const remote = await put("sales_sources", { kind: "toss", label });
      const connection = await put("channel_connections", { sales_source_id: remote, provider: "toss", external_account_id: randomUUID(), credential_generation: 1, state: "연결됨" });
      const scope = await put("execution_scopes", { connection_id: connection });
      for (const kind of ["product.list", "order.collect", "claim.read"]) await put("collection_checkpoints", { scope_id: scope, operation_kind: kind, window_to: atHours(-1), last_observed_at: atHours(-1),
        ...(complete || kind !== "order.collect" ? { last_complete_until: atHours(-1), last_success_at: atHours(-1) } : {}) });
      return remote;
    },
    async product(name: string, more: Row = {}, optionMore: Row = {}) {
      const product = await put("products", { name, ...more });
      return { product, option: await put("sale_options", { product_id: product, name: "기본", ...optionMore }) };
    },
    async order(option: string | null, state: string, { due = null, item: itemMore = {}, run: runMore = {}, orderedAt = atHours(-30) }: { due?: Date | null; item?: Row; run?: Row; orderedAt?: Date } = {}) {
      const order = await put("orders", { sales_source_id: source, external_order_id: randomUUID(), origin: "manual", ordered_at: orderedAt });
      const item = await put("order_items", { order_id: order, sales_source_id: source, external_order_item_id: randomUUID(), sale_option_id: option, quantity: 1, quantity_unit: "listing", name_snapshot: "합성", option_snapshot: "기본",
        external_status_raw: "합성", external_order_type: "SALE", external_observed_at: atHours(-1), dispatch_due_at: due, ...itemMore });
      const run = await put("fulfillment_runs", { order_item_id: item, kind: "primary", option_snapshot: "{}", components_snapshot: "[]", state, ...runMore });
      return { item, run };
    },
    claim: (item: string, kind: "cancel" | "return" | "exchange", state: string, deadline: Date | null = null, dateOnly: boolean | null = null, more: Row = {}) => put("claims", { order_item_id: item, sales_source_id: source,
      external_claim_key: randomUUID(), origin: "manual", kind, external_status_raw: "합성", observed_at: atHours(-1), [kind === "cancel" ? "cancel_state" : "return_state"]: state, deadline_at: deadline, deadline_date_only: dateOnly, ...more }),
    exception: (domain: string, cause: string, category: string, due: Date | null, urgent: boolean, more: Row = {}) => put("exceptions", { kind: "합성", cause_domain: domain, cause_id: cause, category, immediate_action: urgent, due_at: due, state: urgent ? "긴급" : "열림", ...more }),
    async listing(name: string, state: string, option?: string, more: Row = {}) {
      const external = randomUUID(), listing = await put("sales_listings", { sales_source_id: source, source_listing_key: randomUUID(), external_product_id: external, product_name_raw: name, option_text_raw: "기본", mapping_state: state, ...more });
      if (option) await put("mapping_rules", { listing_id: listing, sales_source_id: more.sales_source_id ?? source, external_product_id: external, option_text_exact: "기본", sale_option_id: option, quantity_multiplier: 1, revision: 1, approved_by: owner.userId, approved_at: atHours(-1) });
      return listing;
    },
    supplier: (name: string, more: Row = {}) => put("suppliers", { name, kind: "supplier", contact_ref: "합성", delivery_channel: "manual", send_mode: "manual", confirmation_due_rule: "합성", ...more }),
    async batch(supplier: string, orders: { item: string; run: string }[], scheduled: Date, state = "차수열림", more: Row = {}) {
      const batch = await put("purchase_orders", { supplier_id: supplier, scheduled_at: scheduled, channel_snapshot: "manual", mode_snapshot: "manual", template_revision: 0, send_idempotency_key: randomUUID(), state, ...more });
      for (const { item, run } of orders) {
        const line = await put("po_lines", { batch_id: batch, fulfillment_id: run, order_item_id: item, product_snapshot: "합성", option_snapshot: "기본", sku_snapshot: "[]", quantity: 1, supplier_id: supplier });
        await put("po_assignments", { order_item_id: item, fulfillment_id: run, batch_id: batch, line_id: line });
      }
      return batch;
    },
  };
}
