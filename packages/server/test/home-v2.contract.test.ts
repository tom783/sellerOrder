import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { commandSchema, problemSchema } from "@sellerorder/contracts";
import type { components } from "../../../apps/web/app/_shell/api.generated.ts";
import { homeDispatchPageSchema, homeProductSalesPageSchema, homeSummarySchema, homeTaskPageSchema, homeTaskRowPageSchema } from "../../../apps/web/app/_shell/home-api.ts";
import { asOf, known, uncollected } from "./fixtures/work-read.ts";
import { partialSummary, remainingTasks, snapshot, summary, taskPage, urgentTasks, zeroSummary, dispatchPage } from "./fixtures/home-filter.ts";
import { homeV2Fields } from "./fixtures/home-v2-projection.ts";
import { salesPage } from "./fixtures/home-product-sales.ts";

// T277-227 새 홈 조회 값의 계약 시험. 명세 구조만 본다. 서버·DB·화면을 실행하지 않는다.
type S = components["schemas"];
type Example = [string, unknown];
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const api = parse(read("docs/contracts/openapi.yaml")), guide = read("docs/contracts/API.md");
const contract = api["x-home-v2-contract"], schemas = api.components.schemas;
const root = "https://sellerorder.invalid/home-v2";
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
const validators = new Map<string, ReturnType<typeof ajv.compile>>();
function check(name: string, value: unknown, valid = true, label = "") {
  const validate = validators.get(name) ?? ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  validators.set(name, validate);
  // JSON으로 나가는 값만 본다. undefined는 필드가 없는 것과 같다.
  expect(validate(JSON.parse(JSON.stringify(value))), `${label} ${JSON.stringify(validate.errors?.slice(0, 5))}`).toBe(valid);
}
const reject = (name: string, examples: Example[]) => { for (const [label, value] of examples) check(name, value, false, label); };

const at = "2026-12-24T09:00:00Z", money = { currency: "KRW" as const, amount: 0 };
const time = (kind: S["HomeTaskDeadline"]["kind"], value = at): S["HomeTaskDeadline"] => ({ kind, when: { precision: "datetime", date: "2026-12-24", at: value } });
const day = (kind: S["HomeTaskDeadline"]["kind"]): S["HomeTaskDeadline"] => ({ kind, when: { precision: "date", date: "2026-12-24", at: null } });
const target = (kind: S["HomeTaskTarget"]["kind"], id = `${kind}-1`): S["HomeTaskTarget"] => ({ kind, id, salesSourceId: null, listingIdentity: null });
const identity: S["ListingConnectionIdentity"] = { kind: "external_product_id", externalProductId: "sale-1", productNameRaw: null, optionText: "3kg" };
const listing: S["HomeTaskListing"] = { salesSourceId: "source-1", listingIdentity: identity, productName: "제주 감귤", optionName: "3kg" };
const channels: S["HomeSalesChannel"][] = [{ salesSourceId: "source-1", name: "토스쇼핑" }];
const base: S["HomeTask"] = { id: "task-1", processingAction: "tracking_confirmation", target: target("order_item"), category: "송장", group: "other", urgent: false, relation: "product",
  products: [{ productId: "p1", productName: "사과", salesOptionId: "o1", optionName: "3kg" }], state: "열림", dueAt: null, reason: "합성 근거", affectedCount: 1, actions: [] };
const claimTask: S["HomeTask"] = { ...base, processingAction: "claim_confirmation", target: target("claim"), category: "클레임", group: "stock_claim", dueAt: at, deadline: time("cancel_claim"),
  badgeKind: "cancel_block", claim: { type: "cancel", shipped: false }, salesChannels: channels,
  detail: { orderNumber: "2026122400001", supplier: { supplierId: "s1", name: "온담푸드" }, claimState: "판매처처리가능",
    supplierAnswer: { state: "answered", result: "stopped", answeredAt: at, reasonCode: null, reasonText: null } } };
const returnTask: S["HomeTask"] = { ...claimTask, deadline: day("return_claim"), badgeKind: "return_check", claim: { type: "return", shipped: true },
  detail: { orderNumber: "2026122400001", claimState: "판매처처리대기", inspection: { state: "checked", result: "이상", photoCount: 2, checkedAt: at } } };
const soldOut: S["HomeTask"] = { ...base, processingAction: "supplier_resolution", category: "발주·상품", group: "stock_claim", dueAt: at, deadline: time("shipping"), badgeKind: "out_of_stock", orderedAt: at,
  detail: { orderNumber: "2026122400001", supplier: { supplierId: "s1", name: "온담푸드" }, supplierAnswer: { state: "answered", result: "out_of_stock", answeredAt: at, reasonCode: "custom", reasonText: "산지 사정" } } };
const selfShip: S["HomeTask"] = { ...base, processingAction: "self_ship_tracking_required", taskKind: "self_ship_tracking_required", badgeKind: "tracking_input", deadline: null, orderedAt: at, detail: { orderNumber: null } };
const unlinkedClaim: S["HomeTask"] = { ...claimTask, relation: "unlinked_claim", products: [], listing,
  detail: { orderNumber: "2026122400001", claimState: "판매처처리가능", supplierAnswer: { state: "before_order", result: null, answeredAt: null, reasonCode: null, reasonText: null } } };
const connection: S["HomeTask"] = { ...base, processingAction: "mapping", category: "발주·상품", group: "connection_inventory", relation: "unlinked_sale", products: [], affectedCount: 0, badgeKind: "connection_required",
  target: { kind: "listing_connection", id: null, salesSourceId: "source-1", listingIdentity: identity }, listing, salesChannels: channels, detail: { waitingOrderCount: 0, earliestShippingDeadline: null } };

const productRow: S["HomeTaskRow"] = { id: "row-1", kind: "product", group: "other", displayName: "사과", representativeProductId: "p1", productCount: 1, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null };
const badge = (kind: S["HomeTaskBadgeKind"], patch: Partial<S["HomeTaskBadge"]> = {}): S["HomeTaskBadge"] => ({ kind, multipleKinds: false, deadline: null, ...patch });
const unlinkedRow: S["HomeTaskRow"] = { ...productRow, kind: "unlinked_claim", group: "stock_claim", displayName: "제주 감귤", representativeProductId: null, productCount: 0, taskCount: 2, optionName: "3kg", listing,
  badge: badge("cancel_block", { deadline: time("cancel_claim"), claim: { type: "cancel", shipped: false } }) };
const supplierRow: S["HomeTaskRow"] = { ...productRow, kind: "supplier", group: "shipping_deadline", displayName: "온담푸드", representativeProductId: null, urgent: true, taskId: "task-9", processingAction: "send_batch", target: target("batch"),
  supplierTask: { taskKind: "dispatch_after_due", supplierId: "s1", supplierName: "온담푸드", orderCount: 3, scheduledAt: at, earliestDeadline: { precision: "date", date: "2026-12-24", at: null } } };

describe("옛 응답 호환", () => {
  it("새 필드가 전부 빠진 옛 응답이 그대로 통과한다", () => {
    for (const [name, value] of [["HomeSummary", summary], ["HomeSummary", partialSummary], ["HomeSummary", zeroSummary], ["HomeTaskPage", taskPage("urgent")], ["HomeTaskPage", taskPage("all", 100)],
      ["HomeDispatchPage", dispatchPage()], ["HomeProductSalesPage", salesPage()], ["HomeTaskRow", productRow],
      ["Command", { id: "c1", state: "succeeded", resourceId: "claim-1", jobIds: [], acceptedAt: at, completedAt: at, errors: [] }]] as [string, unknown][]) {
      // 필드 이름은 그 스키마의 객체에서만 본다. remainingByCategory.claim처럼 이름이 같은 기존 값이 있다.
      const rows = (value as { items?: object[] }).items ?? [], item = ({ HomeTaskPage: "HomeTask", HomeProductSalesPage: "HomeProductSalesRow" } as Record<string, string>)[name];
      for (const field of homeV2Fields[name as keyof typeof homeV2Fields] ?? []) expect(value, `${name}.${field}`).not.toHaveProperty(field);
      for (const field of homeV2Fields[item as keyof typeof homeV2Fields] ?? []) for (const row of rows) expect(row, `${item}.${field}`).not.toHaveProperty(field);
      check(name, value, true, name);
    }
    for (const row of [...urgentTasks.slice(0, 3), ...remainingTasks.slice(-3)]) check("HomeTask", row);
  });
  it("새 필드는 모두 선택이고 있음·없음·null의 뜻을 설명에 적는다", () => {
    for (const [name, fields] of Object.entries(homeV2Fields)) for (const field of fields) {
      expect(schemas[name].required, `${name}.${field}`).not.toContain(field);
      expect(schemas[name].properties[field].description, `${name}.${field}`).toMatch(/옛 서버|T277-227|연결 줄|문구 재료/);
    }
  });
});

describe("지금 웹이 새 값을 읽는 방법 (API.md §21 표)", () => {
  const taskPageOf = (tasks: object[]) => ({ items: tasks.map((row, index) => ({ ...row, id: `task-${index}` })), asOf, nextCursor: null, hasMore: false, snapshot, filter: "all", scope: "all", category: null, coverage: "complete", total: known(tasks.length) });
  const rowPageOf = (rows: S["HomeTaskRow"][]) => ({ items: rows.map((row, index) => ({ ...row, id: `row-${index}` })), asOf, nextCursor: null, hasMore: false, snapshot, view: "rows", filter: "all", coverage: "complete", total: known(rows.length),
    groupCounts: Object.fromEntries(rows.map(row => [row.group, known(rows.filter(item => item.group === row.group).reduce((sum, item) => sum + item.taskCount, 0))])), dispatchFold: null });
  const waitingTask: S["HomeTask"] = { ...base, processingAction: "dispatch_time_missing", taskKind: "dispatch_time_missing", target: target("supplier"), category: "발주·상품", group: "connection_inventory" };
  const urgentSupply: S["HomeTask"] = { ...base, processingAction: "inventory_out_of_stock", taskKind: "inventory_out_of_stock", stockCauses: ["trading_partner"], target: target("sale_option"), category: "발주·상품", group: "stock_claim", badgeKind: "out_of_stock",
    urgent: true, state: "긴급", dueAt: at, deadline: time("shipping"), detail: { waitingOrderCount: 2, earliestShippingDeadline: time("shipping").when } };
  it("요약과 보낼 발주의 새 필드는 버리고 나머지를 그대로 읽는다", () => {
    const added = (name: keyof typeof homeV2Fields) => Object.fromEntries(homeV2Fields[name]!.map(field => [field, "새 값"]));
    const dispatches = dispatchPage();
    expect(homeSummarySchema.parse({ ...summary, ...added("HomeSummary") })).toEqual(homeSummarySchema.parse(summary));
    expect(homeDispatchPageSchema.parse({ ...dispatches, ...added("HomeDispatchPage") })).toEqual(homeDispatchPageSchema.parse(dispatches));
  });
  it("판매 현황의 판매 옵션 수와 파는 판매처를 있음·없음·null·확인된 0 그대로 읽는다 (T277-233)", () => {
    const sales = salesPage(), values: Partial<S["HomeProductSalesRow"]>[] = [{ salesOptionCount: 2, salesChannels: [{ salesSourceId: "source-1", name: "토스쇼핑" }] }, { salesOptionCount: 0, salesChannels: [] }, { salesOptionCount: null, salesChannels: null }, {}];
    const page = { ...sales, items: sales.items.map((row, index) => ({ ...row, ...values[index % values.length] })) };
    check("HomeProductSalesPage", page);
    expect(homeProductSalesPageSchema.parse(page).items.slice(0, 4).map(({ salesOptionCount, salesChannels }) => ({ salesOptionCount, salesChannels }))).toEqual(values.map(value => ({ salesOptionCount: value.salesOptionCount, salesChannels: value.salesChannels })));
  });
  it("할 일의 새 필드, 급한 거래처 품절, 연결되지 않은 클레임, 공급처 대상을 모두 아는 줄로 읽는다", () => {
    const tasks = [claimTask, returnTask, soldOut, selfShip, connection, unlinkedClaim, urgentSupply, waitingTask], page = taskPageOf(tasks);
    check("HomeTaskPage", page);
    expect(homeTaskPageSchema.parse(page).items.map(row => row.unsupported)).toEqual(tasks.map(() => false));
  });
  it("표시줄의 배지, 연결 줄, 공급처 재료와 새 줄 종류 둘을 모두 아는 줄로 읽는다", () => {
    const waitingRow: S["HomeTaskRow"] = { ...supplierRow, group: "connection_inventory", urgent: false, processingAction: "dispatch_time_missing", target: target("supplier"), supplierTask: { ...supplierRow.supplierTask!, taskKind: "dispatch_time_missing", scheduledAt: null, earliestDeadline: null } };
    const rows: S["HomeTaskRow"][] = [supplierRow, unlinkedRow, waitingRow, { ...productRow, badge: badge("tracking_check") }], page = rowPageOf(rows);
    check("HomeTaskRowPage", page);
    expect(homeTaskRowPageSchema.parse(page).items.map(row => row.unsupported)).toEqual(rows.map(() => false));
  });
  it("모르는 종류는 그 줄만 숨기고 아는 종류의 모순은 페이지를 거부한다", () => {
    expect(homeTaskPageSchema.parse(taskPageOf([base, { ...base, relation: "later" }, { ...base, target: { ...base.target, kind: "later" } }])).items.map(row => row.unsupported)).toEqual([false, true, true]);
    expect(homeTaskPageSchema.safeParse(taskPageOf([base, { ...urgentSupply, stockCauses: ["own"] }])).success).toBe(false);
    expect(guide).not.toMatch(/\*\*(할 일|표시줄) 페이지 전체를 거부한다/);
  });
});

describe("배지 재료 (R371)", () => {
  it("종류 22개가 확정된 배지 이름과 1대1이고 순서가 기획 표와 같다", () => {
    const badges = contract.badges as { kind: string; order: number; label: string }[];
    expect(badges.map(row => row.kind)).toEqual(schemas.HomeTaskBadgeKind.enum);
    // COPY "배지 이름"(기획 R371)을 옮겨 적은 값이다.
    expect(badges.map(row => row.label)).toEqual(["품절", "취소 차단", "취소 확인", "반품 확인", "교환 확인", "연결 필요", "연결 확인", "공급처 없음", "발주 시각 없음", "품목명 없음", "상품 코드 없음",
      "거래처 상품 연결 끊김", "거래처 상품 바뀜", "안전재고 부족", "재고 불일치", "재고 확인", "송장 확인", "송장 입력", "송장 반영 확인", "발송 확인", "발주서 빈칸", "공급처 응답 없음"]);
    expect(badges.map(row => row.order)).toEqual([...badges.map(row => row.order)].sort((a, b) => a - b));
    for (const row of badges) expect(guide, row.label).toContain(`| \`${row.kind}\` |`);
  });
  it("표의 모든 배지를 재료만으로 서로 다른 문구로 가른다", () => {
    const labels = new Map((contract.badges as { kind: string; label: string }[]).map(row => [row.kind, row.label]));
    // 합성 문구 함수. 재료만 받는다. 실제 화면 구현이 아니다.
    const text = (row: S["HomeTaskRow"]) => {
      const { kind, multipleKinds, deadline, recommendedOrderQuantity } = row.badge!;
      if (row.group === "shipping_deadline") return `${contract.deadlineLabels[deadline!.kind]} · ${deadline!.when.at ?? deadline!.when.date}${row.taskCount > 1 ? ` · ${row.taskCount}건` : ""}`;
      if (kind === "low_stock" && row.taskCount === 1 && recommendedOrderQuantity) return `안전재고 · 발주 ${recommendedOrderQuantity}개 추천 · 1건`;
      return `${labels.get(kind)}${multipleKinds ? " 외" : ""} · ${row.taskCount}건`;
    };
    const rows: S["HomeTaskRow"][] = (schemas.HomeTaskBadgeKind.enum as S["HomeTaskBadgeKind"][]).map(kind => {
      const claimType = (contract.badges as { kind: string; claimType?: S["HomeTaskClaim"]["type"] }[]).find(row => row.kind === kind)!.claimType;
      return { ...productRow, group: claimType || kind === "out_of_stock" ? "stock_claim" : kind.startsWith("tracking") || ["ship_check", "order_sheet_blank", "supplier_no_response"].includes(kind) ? "other" : "connection_inventory",
        badge: badge(kind, { ...(claimType ? { claim: { type: claimType, shipped: kind !== "cancel_block" } } : {}), ...(kind === "low_stock" ? { recommendedOrderQuantity: null } : {}) }) };
    });
    const low = rows.find(row => row.badge!.kind === "low_stock")!;
    rows.push({ ...low, badge: { ...low.badge!, recommendedOrderQuantity: 12 } }, { ...low, taskCount: 3, badge: { ...low.badge!, multipleKinds: true, recommendedOrderQuantity: 12 } });
    for (const deadline of [time("shipping"), day("shipping"), time("dispatch_schedule"), time("exchange_claim")]) rows.push({ ...productRow, group: "shipping_deadline", urgent: true, badge: badge("tracking_input", { deadline }) });
    for (const row of rows) check("HomeTaskRow", row, true, text(row));
    expect(new Set(rows.map(text)).size).toBe(22 + 2 + 4);
    expect(text(low)).toBe("안전재고 부족 · 1건");
    expect(rows.map(text)).toContain("발송 마감 · 2026-12-24");
    check("HomeTaskRow", { ...productRow, badge: null }, true, "재료를 모름");
  });
  it("배지의 틀린 재료를 거부한다", () => {
    const row = (value: unknown, patch: Partial<S["HomeTaskRow"]> = {}): unknown => ({ ...productRow, ...patch, badge: value });
    const claim = { type: "cancel", shipped: false }, stock = { group: "stock_claim" } as const, urgent = { group: "shipping_deadline", urgent: true } as const;
    reject("HomeTaskRow", [
      ["모르는 종류", row(badge("unknown" as never))],
      ["종류가 여럿인지 없음", row({ kind: "tracking_check", deadline: null })],
      ["기한 자리가 없음", row({ kind: "tracking_check", multipleKinds: false })],
      ["한 건인데 종류가 여럿", row(badge("tracking_check", { multipleKinds: true }))],
      ["기한 종류 없이 시각만", row({ ...badge("tracking_input"), deadline: { when: time("shipping").when } }, urgent)],
      ["모르는 기한 종류", row({ ...badge("tracking_input"), deadline: { kind: "urgent_at", when: time("shipping").when } }, urgent)],
      ["날짜만 아는데 시각이 있음", row({ ...badge("tracking_input"), deadline: { kind: "shipping", when: { precision: "date", date: "2026-12-24", at } } }, urgent)],
      ["시각을 안다면서 비움", row({ ...badge("tracking_input"), deadline: { kind: "shipping", when: { precision: "datetime", date: "2026-12-24", at: null } } }, urgent)],
      ["발주 시각이 날짜만", row(badge("tracking_input", { deadline: day("dispatch_schedule") }), urgent)],
      ["발송 마감 임박인데 기한이 없음", row(badge("tracking_input"), urgent)],
      ["발송 마감 임박인데 취소 처리 기한", row(badge("tracking_input", { deadline: time("cancel_claim") }), urgent)],
      ["클레임 구분이 없음", row(badge("cancel_block"), stock)],
      ["나간 물건의 취소 차단", row({ ...badge("cancel_block"), claim: { ...claim, shipped: true } }, stock)],
      ["나갔는지 빠짐", row({ ...badge("cancel_block"), claim: { type: "cancel" } }, stock)],
      ["반품인데 교환 구분", row({ ...badge("return_check"), claim: { type: "exchange", shipped: true } }, stock)],
      ["클레임이 아닌데 구분이 있음", row({ ...badge("tracking_check"), claim })],
      ["클레임 묶음의 다른 종류", row(badge("tracking_check"), stock)],
      ["다른 묶음의 클레임", row({ ...badge("cancel_block"), claim })],
      ["추천 수량 자리가 없음", row(badge("low_stock"), { group: "connection_inventory" })],
      ["추천 수량 0", row(badge("low_stock", { recommendedOrderQuantity: 0 }), { group: "connection_inventory" })],
      ["안전재고가 아닌데 추천 수량", row(badge("stock_check", { recommendedOrderQuantity: 3 }), { group: "connection_inventory" })],
      ["문구를 서버가 만듦", row({ ...badge("tracking_check"), text: "송장 확인 · 1건" })],
    ]);
    check("HomeTaskRow", row({ ...badge("cancel_block"), claim: { ...claim, shipped: null } }, stock), true, "나갔는지 모름");
  });
  // SERVICE_SPEC "묶음 정하기"와 "줄의 배지" 표를 옮겨 적은 값이다. 재고 셋은 급해지지 않아 발송 마감 임박에 들지 않는다.
  const stockClaim = ["out_of_stock", "cancel_block", "cancel_check", "return_check", "exchange_check"], other = ["tracking_check", "tracking_input", "tracking_apply_check", "ship_check", "order_sheet_blank", "supplier_no_response"];
  const setup = ["connection_required", "connection_check", "missing_supplier", "missing_order_time", "missing_item_name", "missing_sku", "supply_connection_removed", "supply_product_changed"], inventory = ["low_stock", "stock_discrepancy", "stock_check"];
  const allowed: Record<S["HomeTaskGroup"], string[]> = { stock_claim: stockClaim, pending_dispatch: [], shipping_deadline: [...setup, ...other], connection_inventory: [...setup, ...inventory], other };
  const claimTypes: Partial<Record<S["HomeTaskBadgeKind"], S["HomeTaskClaim"]["type"]>> = { cancel_block: "cancel", cancel_check: "cancel", return_check: "return", exchange_check: "exchange" };
  const claimOf = (kind: S["HomeTaskBadgeKind"]) => claimTypes[kind] ? { claim: { type: claimTypes[kind], shipped: kind === "cancel_block" ? false : true } } : {};
  // 발송 확인은 배지와 함께 상세가 있어야 한다. 그 밖의 조건은 ship-check.contract.test.ts가 본다.
  const shipCheck = (deadline: S["HomeTaskDeadline"] | null): Partial<S["HomeTask"]> => ({ taskKind: "ship_check", processingAction: "ship_check", deadline: deadline ?? time("shipping"),
    detail: { orderNumber: "1", shipCheck: { stage: "asking", reason: "tracking_only", tracking: { carrierCode: null, trackingNumber: "1" }, trackingGone: false, marketplaceState: "PAID", marketplaceCheckedAt: at, shippingDeadline: null, orderRevision: 1 } } });
  it("묶음마다 드는 배지만 표시줄과 할 일에 같게 받는다", () => {
    expect(Object.keys(allowed).sort()).toEqual([...schemas.HomeTaskGroup.enum].sort());
    expect([...stockClaim, ...setup, ...inventory, ...other].sort()).toEqual([...schemas.HomeTaskBadgeKind.enum].sort());
    for (const [group, kinds] of Object.entries(allowed) as [S["HomeTaskGroup"], string[]][]) {
      const urgent = group === "shipping_deadline", deadline = urgent ? time("shipping") : null;
      for (const kind of schemas.HomeTaskBadgeKind.enum as S["HomeTaskBadgeKind"][]) {
        const ok = kinds.includes(kind), claim = claimOf(kind);
        check("HomeTaskRow", { ...productRow, group, urgent, badge: { ...badge(kind, { deadline }), ...claim, ...(kind === "low_stock" ? { recommendedOrderQuantity: null } : {}) } }, ok, `줄 ${group} ${kind}`);
        check("HomeTask", { ...base, group, urgent, ...(urgent ? { state: "긴급" } : {}), dueAt: at, category: "claim" in claim ? "클레임" : "발주·상품", badgeKind: kind, ...claim, ...(kind === "ship_check" ? shipCheck(deadline) : {}) }, ok, `할 일 ${group} ${kind}`);
      }
      for (const [name, value] of [["HomeTaskRow", { ...productRow, group, urgent, badge: null }], ["HomeTask", { ...base, group, urgent, badgeKind: null }]] as Example[]) check(name, value, group !== "pending_dispatch", `${name} ${group} 모름`);
    }
  });
  it("발송 마감 임박 묶음은 늘 급하다", () => {
    const late = { ...productRow, group: "shipping_deadline" };
    for (const [name, value] of [["HomeTaskRow", late], ["HomeTask", { ...base, group: "shipping_deadline", dueAt: at }]] as [string, object][]) {
      check(name, { ...value, urgent: true }, true, name); check(name, { ...value, urgent: false }, false, `${name} 급하지 않음`);
    }
  });
  it("클레임 구분과 맞는 기한만 할 일과 배지에 같게 받는다", () => {
    // 취소 확인의 교환 기한은 교환 재발송에 "다시 보내 달라고 알리기"를 할 때다(SERVICE_SPEC "먼저 확인할 일이 되는 때").
    const right: Partial<Record<S["HomeTaskBadgeKind"], string[]>> = { cancel_block: ["cancel_claim", "shipping"], cancel_check: ["cancel_claim", "shipping", "exchange_claim"], return_check: ["return_claim"], exchange_check: ["exchange_claim"], out_of_stock: ["shipping", "dispatch_schedule", "exchange_claim"] };
    const task = (kind: S["HomeTaskBadgeKind"], deadline: S["HomeTaskDeadline"] | null): S["HomeTask"] => ({ ...base, group: "stock_claim", dueAt: at, category: claimTypes[kind] ? "클레임" : "발주·상품", badgeKind: kind, deadline, ...claimOf(kind) as object });
    for (const [kind, deadlines] of Object.entries(right) as [S["HomeTaskBadgeKind"], string[]][]) {
      for (const deadline of schemas.HomeTaskDeadline.properties.kind.enum as S["HomeTaskDeadline"]["kind"][]) {
        const ok = deadlines.includes(deadline);
        check("HomeTask", task(kind, time(deadline)), ok, `할 일 ${kind} ${deadline}`);
        check("HomeTaskRow", { ...productRow, group: "stock_claim", badge: { ...badge(kind, { deadline: time(deadline) }), ...claimOf(kind) } }, ok, `배지 ${kind} ${deadline}`);
      }
      check("HomeTask", task(kind, null), true, `${kind} 기한 없음`);
    }
    const resend = task("cancel_check", time("exchange_claim"));
    reject("HomeTask", [["배지를 모르는 취소의 교환 기한", { ...resend, badgeKind: null }], ["배지가 없는 취소의 교환 기한", { ...resend, badgeKind: undefined }],
      ["배지를 모르는 취소의 반품 기한", { ...resend, badgeKind: null, deadline: time("return_claim") }], ["배지를 모르는 반품의 취소 기한", { ...task("return_check", time("cancel_claim")), badgeKind: null }],
      ["배지를 모르는 교환의 발송 기한", { ...task("exchange_check", time("shipping")), badgeKind: null }]]);
    check("HomeTask", { ...resend, badgeKind: null, deadline: time("cancel_claim") }, true, "배지를 모르는 취소의 취소 기한");
    // 가장 가까운 마감에는 클레임 구분이 없어 세 처리 기한을 모두 받는다.
    for (const kind of ["cancel_claim", "return_claim", "exchange_claim"] as const) check("HomeSummary", { ...summary, nearestDeadline: { state: "scheduled", deadline: time(kind) } }, true, kind);
  });
  it("연결 필요 줄의 배지는 연결 필요와 연결 확인뿐이다", () => {
    const row: S["HomeTaskRow"] = { ...productRow, kind: "unlinked_sale", group: "connection_inventory", displayName: "제주 감귤", representativeProductId: null, productCount: 0, optionName: "3kg", taskId: "task-1", processingAction: "mapping", target: connection.target };
    for (const kind of ["connection_required", "connection_check", "stock_check", "missing_supplier"] as const) check("HomeTaskRow", { ...row, badge: badge(kind) }, kind.startsWith("connection"), kind);
    check("HomeTaskRow", { ...row, badge: null });
  });
  it("배지가 없는 줄 셋은 줄의 종류로 가르고 배지를 받지 않는다", () => {
    const waiting: S["HomeTaskRow"] = { ...supplierRow, group: "other", urgent: false, processingAction: "dispatch_time_missing", target: target("supplier"),
      supplierTask: { ...supplierRow.supplierTask!, taskKind: "dispatch_time_missing", scheduledAt: null, earliestDeadline: null } };
    const dispatch = { ...productRow, kind: "dispatch", group: "pending_dispatch", dispatch: { ...dispatchPage().items[0]! } };
    for (const row of [supplierRow, waiting, dispatch]) { check("HomeTaskRow", row); check("HomeTaskRow", { ...row, badge: badge("tracking_check") }, false); check("HomeTaskRow", { ...row, badge: null }, false); }
    expect(Object.keys(contract.rowsWithoutBadge)).toEqual(["pending_dispatch", "dispatch_after_due", "dispatch_time_missing"]);
    const change = (patch: object): unknown => ({ ...supplierRow, supplierTask: { ...supplierRow.supplierTask!, ...patch } });
    reject("HomeTaskRow", [
      ["공급처 재료 없음", { ...supplierRow, supplierTask: undefined }], ["상품 줄에 공급처 재료", { ...productRow, supplierTask: supplierRow.supplierTask }],
      ["기한을 넘기는데 기한 없음", change({ earliestDeadline: null })], ["기한을 넘기는데 다음 발주 없음", change({ scheduledAt: null })],
      ["발주 시각이 없는데 시각이 있음", { ...waiting, supplierTask: { ...waiting.supplierTask!, scheduledAt: at } }],
      ["기한을 넘기는데 다른 묶음", { ...supplierRow, group: "other" }], ["기한을 넘기는데 급하지 않음", { ...supplierRow, urgent: false }], ["기한을 넘기는데 대상이 공급처", { ...supplierRow, target: target("supplier") }],
      ["기다리는 주문의 대상이 발주서", { ...waiting, target: target("batch") }],
      ["주문 0건", change({ orderCount: 0 })], ["음수 주문", change({ orderCount: -1 })], ["모르는 종류", change({ taskKind: "other" })],
      ["처리 대상 없음", { ...supplierRow, target: undefined }], ["판매 금액 0원", { ...supplierRow, sortRevenue: money }],
    ]);
  });
});

describe("할 일의 기한·주문한 날·상세", () => {
  it("맞는 할 일을 받고 교환 처리 기한을 발송 기한과 가른다 (R375)", () => {
    const exchange: S["HomeTask"] = { ...selfShip, urgent: true, state: "긴급", group: "shipping_deadline", dueAt: at, deadline: time("exchange_claim") };
    for (const [label, task] of Object.entries({ claimTask, returnTask, soldOut, selfShip, exchange, unlinkedClaim, connection })) check("HomeTask", task, true, label);
    check("HomeTask", { ...exchange, deadline: time("dispatch_schedule") }, false, "직접 출고의 기한이 발주 시각");
    check("HomeTask", { ...exchange, deadline: null }, true, "종류를 모름");
    expect(guide).toContain("교환 처리 기한으로 급해진 직접 출고 재발송도 `shipping_deadline` 묶음");
    expect(guide).not.toContain("서버를 만들기 전에 기획에 묻는다");
  });
  it("할 일의 틀린 값을 거부한다", () => {
    const detail = (task: S["HomeTask"], patch: object): unknown => ({ ...task, detail: { ...task.detail, ...patch } });
    const answer = (patch: object) => detail(soldOut, { supplierAnswer: { ...soldOut.detail!.supplierAnswer!, ...patch } });
    reject("HomeTask", [
      ["기한이 없는데 종류가 있음", { ...selfShip, deadline: time("shipping") }], ["기한 종류 없음", { ...soldOut, deadline: { when: time("shipping").when } }],
      ["클레임이 아닌데 취소 처리 기한", { ...soldOut, deadline: time("cancel_claim") }],
      ["모르는 배지 종류", { ...base, badgeKind: "other" }], ["배지 종류와 할 일 종류가 다름", { ...selfShip, badgeKind: "tracking_check" }],
      ["클레임 구분 없음", { ...claimTask, claim: undefined }], ["클레임이 아닌데 구분", { ...base, claim: { type: "cancel", shipped: false } }], ["나간 물건의 취소 차단", { ...claimTask, claim: { type: "cancel", shipped: true } }],
      ["보낼 발주의 배지", { ...base, processingAction: "send_batch", target: target("batch"), category: "발주·상품", group: "pending_dispatch", badgeKind: "supplier_no_response" }],
      ["상품주문이 아닌데 주문한 날", { ...claimTask, orderedAt: at }], ["상품주문이 아닌데 주문한 날이 비어 있음", { ...claimTask, orderedAt: null }], ["주문한 날이 날짜만", { ...soldOut, orderedAt: "2026-12-24" }],
      ["발주서 하나에 주문번호", { ...base, target: target("batch"), detail: { orderNumber: "1" } }], ["빈 주문번호", detail(soldOut, { orderNumber: "" })],
      ["수취인 이름", detail(soldOut, { recipientName: "가명" })], ["공급처 연락처", detail(soldOut, { supplier: { supplierId: "s1", name: "온담푸드", phone: "010" } })],
      ["답이 있는데 결과 없음", answer({ result: null })], ["기다리는데 결과 있음", answer({ state: "waiting" })], ["모르는 까닭", answer({ reasonCode: "other" })], ["정해진 까닭인데 직접 쓴 글", answer({ reasonCode: "sold_out" })],
      ["멈췄다는 답에 품절 까닭", answer({ result: "stopped", reasonText: null })],
      ["이미 보냈다는 답인데 나가지 않음", detail({ ...claimTask, badgeKind: null }, { supplierAnswer: { ...claimTask.detail!.supplierAnswer!, result: "already_shipped" } })],
      ["이미 보냈다는 답인데 나갔는지 모름", detail({ ...claimTask, badgeKind: null, claim: { type: "cancel", shipped: null } }, { supplierAnswer: { ...claimTask.detail!.supplierAnswer!, result: "already_shipped" } })],
      ["주문번호 자리에 다른 자료형", detail(soldOut, { orderNumber: 1 })],
      ["취소에 반품 상태", detail(claimTask, { claimState: "회수진행" })], ["취소에 검수 결과", detail(claimTask, { inspection: returnTask.detail!.inspection })],
      ["확인 전인데 결과", detail(returnTask, { inspection: { ...returnTask.detail!.inspection!, state: "not_checked" } })], ["음수 사진", detail(returnTask, { inspection: { ...returnTask.detail!.inspection!, photoCount: -1 } })],
      ["공급사 품절인데 기다리는 주문", detail(soldOut, { waitingOrderCount: 1 })], ["음수 기다리는 주문", detail(connection, { waitingOrderCount: -1 })],
      ["0건인데 발송 기한", detail(connection, { earliestShippingDeadline: day("shipping").when })], ["수 없이 발송 기한만", { ...connection, detail: { earliestShippingDeadline: day("shipping").when } }],
      ["상품 할 일의 수집 시각", detail(soldOut, { lastCollectedAt: at })], ["걸린 주문 0건인 상품", { ...base, products: [{ ...base.products[0]!, orderCount: 0 }] }],
    ]);
  });
  it("이미 보냈다는 답은 나간 것이 확인된 취소에만 온다", () => {
    const shipped: S["HomeTask"] = { ...claimTask, badgeKind: "cancel_check", claim: { type: "cancel", shipped: true }, detail: { ...claimTask.detail, claimState: "출고됨", supplierAnswer: { ...claimTask.detail!.supplierAnswer!, result: "already_shipped" } } };
    check("HomeTask", shipped);
    // 취소 처리 기한을 모르면 발송 기한이고, 이미 판매처에서 발송 처리됐으면 null이라 줄을 숨긴다. 화면은 종류로 이름표를 고른다.
    check("HomeTask", { ...shipped, deadline: time("shipping") }, true, "발송 기한"); check("HomeTask", { ...shipped, dueAt: null, deadline: null }, true, "줄을 숨김");
  });
  it("다른 조건이 함께 막지 않는 틀린 짝도 하나씩 거부한다", () => {
    const answered = soldOut.detail!.supplierAnswer!, waiting = { state: "waiting", result: null, answeredAt: null, reasonCode: null, reasonText: null };
    check("HomeTaskSupplierAnswer", answered); check("HomeTaskSupplierAnswer", waiting); check("HomeTaskSupplierAnswer", { ...answered, answeredAt: null, reasonCode: null, reasonText: null }, true, "답한 시각과 까닭을 모름");
    reject("HomeTaskSupplierAnswer", [["답을 받았는데 답이 없음", { ...waiting, state: "answered" }], ["기다리는데 답", { ...waiting, result: "stopped" }], ["기다리는데 답한 시각", { ...waiting, answeredAt: at }],
      ["기다리는데 까닭", { ...waiting, result: "out_of_stock", reasonCode: "sold_out" }], ["기다리는데 까닭 글", { ...waiting, result: "out_of_stock", reasonCode: "custom", reasonText: "산지 사정" }]]);
    const checked = returnTask.detail!.inspection!, notChecked = { state: "not_checked", result: null, photoCount: null, checkedAt: null };
    check("HomeTaskInspection", checked); check("HomeTaskInspection", notChecked); check("HomeTaskInspection", { ...checked, photoCount: null, checkedAt: null }, true, "사진 수와 시각을 모름");
    reject("HomeTaskInspection", [["확인했는데 결과가 없음", { ...checked, result: null }], ["확인 전인데 결과", { ...notChecked, result: "정상" }], ["확인 전인데 사진 수", { ...notChecked, photoCount: 0 }], ["확인 전인데 확인한 시각", { ...notChecked, checkedAt: at }]]);
    reject("HomeTaskBadge", [["취소 확인에 반품", badge("cancel_check", { claim: { type: "return", shipped: true } })], ["교환 확인에 취소", badge("exchange_check", { claim: { type: "cancel", shipped: true } })]]);
    const bare = { ...base, group: undefined };
    reject("HomeTask", [["클레임에 품절 배지", { ...bare, category: "클레임", badgeKind: "out_of_stock" }], ["송장에 클레임 상태", { ...bare, detail: { claimState: "출고됨" } }], ["송장에 확인 결과", { ...bare, detail: { inspection: null } }],
      ["재고 품절에 다른 배지", { ...bare, category: "발주·상품", taskKind: "inventory_out_of_stock", stockCauses: ["own"], badgeKind: "low_stock" }],
      ["연결되지 않은 클레임이 다른 종류", { ...unlinkedClaim, category: "발주·상품", badgeKind: undefined, claim: undefined, detail: undefined, deadline: null }], ["연결되지 않은 클레임이 다른 묶음", { ...unlinkedClaim, group: "other", badgeKind: undefined, claim: undefined, detail: undefined }],
      ["배지 없이 양식의 빈칸", { ...bare, detail: { templateMissingColumns: null } }], ["배지 없이 빠진 칸", { ...bare, detail: { missingFields: null } }]]);
    const { supplierTask } = supplierRow, wide = { ...supplierRow, group: "other" };
    reject("HomeTaskRow", [["상품 줄에 공급처 재료", { ...productRow, supplierTask: { ...supplierTask!, taskKind: "dispatch_time_missing", scheduledAt: null } }], ["공급처 줄의 두 건", { ...supplierRow, taskCount: 2 }],
      ["공급처 줄의 상품 ID", { ...supplierRow, representativeProductId: "p1" }], ["기한을 넘기는 줄이 급하지 않음", { ...wide, group: undefined, urgent: false }], ["연결되지 않은 줄의 맞은 상품", { ...unlinkedRow, matchedProductName: "사과" }]]);
    check("HomeExcludedOrders", { state: "known", orderCount: 0, items: [], omittedOrderCount: 1 }, false, "0건인데 싣지 못한 수");
  });
  it("할 일 종류와 클레임 구분마다 배지가 정해져 있다", () => {
    const stock = { target: target("sale_option"), category: "발주·상품" as const, group: "connection_inventory" as const, products: [{ ...base.products[0]! }] };
    const kinds: [NonNullable<S["HomeTask"]["taskKind"]>, S["HomeTaskBadgeKind"][], Partial<S["HomeTask"]>][] = [
      ["order_preparation", ["missing_supplier", "missing_order_time", "missing_item_name", "missing_sku"], { target: target("product") }],
      ["mapping_missing_fields", ["missing_supplier", "missing_order_time", "missing_item_name", "missing_sku"], {}],
      ["supplier_item_name_missing", ["missing_item_name"], { dueAt: at }], ["supply_connection_removed", ["supply_connection_removed"], {}], ["supply_product_reconfirmation", ["supply_product_changed"], {}],
      ["inventory_out_of_stock", ["out_of_stock"], { group: "stock_claim", stockCauses: ["own"] }], ["inventory_low_stock", ["low_stock"], { recommendedOrderQuantity: 3 }],
      ["inventory_discrepancy", ["stock_discrepancy"], {}], ["inventory_reconfirmation", ["stock_check"], {}]];
    for (const [taskKind, allowed, patch] of kinds) {
      const task: S["HomeTask"] = { ...base, ...stock, processingAction: taskKind, taskKind, ...patch };
      for (const badgeKind of schemas.HomeTaskBadgeKind.enum as S["HomeTaskBadgeKind"][]) {
        if (["cancel_block", "cancel_check", "return_check", "exchange_check"].includes(badgeKind)) continue;
        check("HomeTask", { ...task, badgeKind }, allowed.includes(badgeKind), `${taskKind} ${badgeKind}`);
      }
      check("HomeTask", { ...task, badgeKind: null }, true, `${taskKind} 모름`);
    }
    for (const [badgeKind, type] of [["cancel_check", "cancel"], ["return_check", "return"], ["exchange_check", "exchange"]] as const)
      for (const other of ["cancel", "return", "exchange"] as const) check("HomeTask", { ...claimTask, deadline: null, detail: undefined, badgeKind, claim: { type: other, shipped: true } }, other === type, `${badgeKind} ${other}`);
    check("HomeTask", { ...returnTask, detail: { claimState: "취소완료" } }, false, "반품에 취소 상태");
  });
  it("비어 있는 칸은 배지와 같은 칸부터 모두 준다", () => {
    const task: S["HomeTask"] = { ...base, processingAction: "order_preparation", taskKind: "order_preparation", target: target("product"), category: "발주·상품", group: "connection_inventory", badgeKind: "missing_order_time", detail: { missingFields: ["order_time", "sku"] } };
    check("HomeTask", task);
    check("HomeTask", { ...task, detail: { missingFields: null } }, true, "칸을 모름");
    const order = ["supplier", "order_time", "item_name", "sku"] as const, kinds = ["missing_supplier", "missing_order_time", "missing_item_name", "missing_sku"] as const;
    kinds.forEach((badgeKind, i) => order.forEach((field, j) => check("HomeTask", { ...task, badgeKind, detail: { missingFields: [field] } }, i === j, `${badgeKind} ${field}`)));
    // 네 칸의 차례 있는 묶음 64가지 가운데 기획 순서를 지키고 첫 칸이 배지와 같은 것만 맞다.
    const lists = (rest: readonly string[]): string[][] => rest.flatMap(field => [[field], ...lists(rest.filter(item => item !== field)).map(tail => [field, ...tail])]);
    expect(lists(order)).toHaveLength(64);
    for (const missingFields of lists(order)) for (const [i, badgeKind] of kinds.entries()) {
      const sorted = missingFields.every((field, at) => at === 0 || order.indexOf(field as never) > order.indexOf(missingFields[at - 1] as never));
      check("HomeTask", { ...task, badgeKind, detail: { missingFields } }, sorted && missingFields[0] === order[i], `${badgeKind} ${missingFields.join(" ")}`);
    }
    reject("HomeTask", [["첫 칸이 배지와 다름", { ...task, badgeKind: "missing_sku" }], ["빈 목록", { ...task, detail: { missingFields: [] } }], ["모르는 칸", { ...task, detail: { missingFields: ["order_time", "price"] } }],
      ["같은 칸 두 번", { ...task, detail: { missingFields: ["order_time", "order_time"] } }], ["다른 할 일의 빈칸", { ...soldOut, detail: { missingFields: ["sku"] } }]]);
    const column = { templateVersionId: "t1", templateRevision: 1, position: 3, header: "우편번호", binding: "recipient_postal_code", code: "TEMPLATE_REQUIRED_VALUE_MISSING" } as const;
    const blank: S["HomeTask"] = { ...base, processingAction: "template_input", category: "발주·상품", badgeKind: "order_sheet_blank", detail: { orderNumber: "1", templateMissingColumns: [column], nextDispatch: { state: "scheduled", at, asOf: at } } };
    check("HomeTask", blank);
    // 다음 발주는 정해진 시각, 확인된 없음, 모름을 기존 NextDispatch로 가른다.
    for (const nextDispatch of [{ state: "none", reason: "no_enabled_time", at: null, asOf: at }, { state: "unknown", at: null, asOf: at }]) check("HomeTask", { ...blank, detail: { ...blank.detail, nextDispatch } }, true, nextDispatch.state);
    for (const nextDispatch of [null, { state: "unknown", at, asOf: at }, { state: "scheduled", at: null, asOf: at }]) check("HomeTask", { ...blank, detail: { ...blank.detail, nextDispatch } }, false, "없음과 모름을 null 하나로");
    check("HomeTask", { ...blank, detail: { templateMissingColumns: [{ ...column, value: "12345" }] } }, false, "빈칸 옆에 값");
    check("HomeTask", { ...blank, badgeKind: "tracking_check" }, false, "다른 할 일의 발주서 빈칸");
  });
  it("여러 상품에 걸친 한 건과 수집 지연에 필요한 값을 받는다", () => {
    check("HomeTask", { ...base, processingAction: "batch_confirmation", target: target("batch"), category: "발주·상품", badgeKind: "supplier_no_response", products: [{ ...base.products[0]!, orderCount: 2 }, { ...base.products[0]!, productId: "p2", orderCount: null }] });
    const delayed = { ...remainingTasks.find(row => row.relation === "unrelated")!, salesChannels: channels, detail: { lastCollectedAt: null } };
    check("HomeTask", delayed);
    check("HomeTask", { ...delayed, badgeKind: null }, false, "상품과 무관한 할 일의 배지");
  });
  it("송장 입력에서 미리 고를 택배사는 목록 응답에 한 번 준다", () => {
    const page = taskPage("all");
    for (const value of ["CJ", null]) check("HomeTaskPage", { ...page, selfShipCarrierCode: value });
    check("HomeTaskPage", { ...page, selfShipCarrierCode: "" }, false);
    expect(contract.selfShipCarrier.excludes).toEqual(["supplier_tracking"]);
  });
});

describe("상품과 연결되지 않은 주문의 클레임 (R376)", () => {
  it("할 일과 표시줄이 같은 연결 줄로 이어지고 금액과 상품을 짐작하지 않는다", () => {
    check("HomeTask", unlinkedClaim); check("HomeTaskRow", unlinkedRow);
    expect(unlinkedRow.listing).toEqual(unlinkedClaim.listing);
    expect([unlinkedClaim.listing!.salesSourceId, unlinkedClaim.listing!.listingIdentity]).toEqual([connection.target.salesSourceId, connection.target.listingIdentity]);
    reject("HomeTask", [
      ["연결 줄 없음", { ...unlinkedClaim, listing: undefined }], ["상품이 있음", { ...unlinkedClaim, products: base.products }], ["다른 묶음", { ...unlinkedClaim, group: "other" }],
      ["대상이 연결 줄", { ...unlinkedClaim, target: connection.target }], ["대상이 상품주문", { ...unlinkedClaim, target: target("order_item") }], ["다른 종류", { ...unlinkedClaim, category: "발주·상품" }],
      ["모르는 공급처의 답", { ...unlinkedClaim, detail: claimTask.detail }], ["확인 결과", { ...unlinkedClaim, badgeKind: "return_check", claim: { type: "return", shipped: true }, detail: returnTask.detail }],
      ["연결된 할 일의 연결 줄", { ...claimTask, listing }], ["모르는 관계", { ...unlinkedClaim, relation: "unlinked" }],
    ]);
    reject("HomeTaskRow", [
      ["판매 금액 0원", { ...unlinkedRow, sortRevenue: money }], ["상품 ID", { ...unlinkedRow, representativeProductId: "p1" }], ["상품 수", { ...unlinkedRow, productCount: 1 }],
      ["연결 줄 없음", { ...unlinkedRow, listing: undefined }], ["옵션 없음", { ...unlinkedRow, optionName: undefined }], ["다른 묶음", { ...unlinkedRow, group: "connection_inventory", badge: null }],
      ["한 할 일만 가리킴", { ...unlinkedRow, taskId: "task-1" }], ["품절 배지", { ...unlinkedRow, badge: badge("out_of_stock") }], ["0건", { ...unlinkedRow, taskCount: 0 }], ["상품 줄의 연결 줄", { ...productRow, listing }],
    ]);
  });
  it("기다리는 주문 수는 연결 확인과 거래처 상품의 할 일에도 준다", () => {
    const waiting = { waitingOrderCount: 2, earliestShippingDeadline: day("shipping").when }, supply = { ...base, category: "발주·상품", group: "connection_inventory", target: target("sale_option") } as const;
    const soldOutSupply = { ...supply, group: "stock_claim", taskKind: "inventory_out_of_stock", stockCauses: ["trading_partner"], badgeKind: "out_of_stock", detail: waiting } as const;
    check("HomeTask", { ...supply, badgeKind: "connection_check", detail: waiting });
    check("HomeTask", { ...supply, taskKind: "supply_connection_removed", badgeKind: "supply_connection_removed", detail: waiting });
    check("HomeTask", { ...supply, taskKind: "supply_product_reconfirmation", badgeKind: "supply_product_changed", detail: waiting });
    check("HomeTask", soldOutSupply);
    check("HomeTask", { ...soldOutSupply, stockCauses: ["own"] }, false, "내 재고 품절");
    check("HomeTask", { ...supply, badgeKind: "missing_supplier", detail: waiting }, false, "공급처 없음");
  });
  it("기다리는 주문이 0건이어도 연결 필요 할 일이 남고 모름과 가른다", () => {
    check("HomeTask", connection);
    check("HomeTask", { ...connection, detail: { waitingOrderCount: null, earliestShippingDeadline: null } });
    check("HomeTask", { ...connection, detail: { waitingOrderCount: 2, earliestShippingDeadline: day("shipping").when } });
    expect(contract.waitingOrders).toEqual({ decision: "R376", excludes: ["open_cancel", "return_original", "exchange_original", "ship_check_unanswered", "own_product_picked"], includes: ["exchange_replacement"], onlyFor: { own_product_picked: { badgeKinds: ["connection_required", "connection_check"], otherwise: "counted" } }, zeroKeepsRow: true });
  });
});

describe("이번 발주에서 빠진 주문 (R381)", () => {
  type Row = S["HomeExcludedOrderRow"];
  const canceled: Row = { displayName: "제주 감귤", productId: null, reason: "marketplace_canceled", orderCount: 1, taskState: "none", taskId: null };
  const held: Row = { displayName: "사과", productId: "p1", reason: "cancel_requested", orderCount: 2, taskState: "available", taskId: "task-1" };
  const blank: Row = { ...held, reason: "template_required_empty", orderCount: 1, missingColumnNames: ["받는분우편번호"] };
  const excluded = (items: Row[], omittedOrderCount = 0): S["HomeExcludedOrders"] => ({ state: "known", orderCount: items.reduce((sum, row) => sum + row.orderCount, omittedOrderCount), items, omittedOrderCount });
  const unknown: S["HomeExcludedOrders"] = { state: "uncollected", orderCount: null, items: null, omittedOrderCount: null };
  const reasons = contract.excludedOrders.reasons as { reason: Row["reason"]; order: number; ended: boolean; label: string }[];
  it("문구 열네 개를 계약 값만으로 가르고 순서가 기획과 같다", () => {
    expect(reasons.map(row => row.reason)).toEqual(schemas.HomeExcludedReason.enum);
    expect(reasons.map(row => row.order)).toEqual([1, 2, 3, 3, 4, 5, 6, 6, 7, 8, 9, 10, 11, 12]);
    // 기획 PR #284(690c3ef)와 #304의 COPY "빠진 까닭"을 옮겨 적은 값이다.
    expect(reasons.map(row => row.label)).toEqual(["판매처에서 취소되어 보내지 않음", "판매처에서 이미 발송되어 보내지 않음", "취소 요청이 있어 보내지 않음", "교환을 확인해야 해서 보내지 않음", "이미 보냈는지 확인해야 해서 보내지 않음", "받는 사람 정보를 가져오지 못해 보내지 않음", "상품 연결이 안 되어 보내지 않음", "수량을 확인하지 못해 보내지 않음",
      "공급처가 정해지지 않아 보내지 않음", "거래처 상품 연결이 끊겨 보내지 않음", "거래처 상품이 바뀌어 보내지 않음", "거래처 상품이 품절이라 보내지 않음", "양식 필수 칸 비어 있음: {칸 이름}", "판매처에서 확인하지 못해 보내지 않음"]);
    for (const { reason, order, label } of reasons) expect(guide, reason).toContain(`| ${order} | \`${reason}\` | ${label} |`);
    // 합성 문구 함수. 줄의 값만 받는다. 실제 화면 구현이 아니다.
    const text = (row: Row) => reasons.find(item => item.reason === row.reason)!.label.replace("{칸 이름}", row.missingColumnNames?.join(", ") ?? "");
    const rows = reasons.map<Row>(({ reason, ended }) => ({ ...held, reason, ...(ended ? { taskState: "none", taskId: null } : {}), ...(reason === "template_required_empty" ? { missingColumnNames: ["받는분우편번호"] } : {}) }));
    for (const row of rows) check("HomeExcludedOrderRow", row, true, text(row));
    expect(new Set(rows.map(text)).size).toBe(14);
    expect(rows.map(text)).toContain("양식 필수 칸 비어 있음: 받는분우편번호");
  });
  it("필드 없음·확인 못 함·0건·있음을 가르고 발주 요약 전체에 하나를 둔다", () => {
    const page = dispatchPage();
    check("HomeDispatchPage", page, true, "옛 서버");
    for (const value of [unknown, excluded([]), excluded([canceled, held, blank]), excluded(Array.from({ length: 100 }, () => held), 3)]) check("HomeDispatchPage", { ...page, excludedOrders: value });
    // 빠진 주문은 발주서 줄에 두지 않는다. 상품 연결이 안 된 주문은 공급처를 모른다.
    check("HomeDispatchRow", { ...page.items[0], excludedOrders: excluded([held]) }, false);
    check("HomeExcludedOrderRow", { ...canceled, supplierId: "s1" }, false);
    reject("HomeDispatchPage", ([
      ["null 하나로 모름", null], ["확인 못 함인데 건수", { ...unknown, orderCount: 3 }], ["확인 못 함인데 0건", { ...unknown, orderCount: 0 }], ["확인 못 함인데 빈 목록", { ...unknown, items: [] }],
      ["확인 못 함인데 싣지 못한 수", { ...unknown, omittedOrderCount: 0 }], ["확인했는데 수를 모름", { ...excluded([]), orderCount: null }], ["확인했는데 목록을 모름", { ...excluded([held]), items: null }],
      ["확인했는데 싣지 못한 수를 모름", { ...excluded([held]), omittedOrderCount: null }], ["모르는 상태", { ...unknown, state: "partial" }],
      ["음수 전체 수", { ...excluded([held]), orderCount: -1 }], ["음수 싣지 못한 수", { ...excluded([held]), omittedOrderCount: -1 }],
      ["0건인데 줄이 있음", { ...excluded([held]), orderCount: 0 }], ["0건인데 싣지 못한 수", { ...excluded([]), omittedOrderCount: 1 }], ["건수가 있는데 줄이 없음", { ...excluded([]), orderCount: 2 }],
      ["덜 싣고 싣지 못했다고 함", excluded([held], 1)], ["100줄을 넘음", excluded(Array.from({ length: 101 }, () => held))],
      ["상태가 없음", { orderCount: 0, items: [], omittedOrderCount: 0 }], ["까닭별 수를 따로 줌", { ...excluded([held]), reasonCounts: {} }],
    ] as Example[]).map(([label, value]) => [label, { ...page, excludedOrders: value }]));
  });
  it("줄의 까닭·칸 이름·할 일이 맞지 않으면 거부한다", () => {
    check("HomeExcludedOrderRow", { ...held, taskState: "uncollected", taskId: null }, true, "할 일을 읽지 못함");
    check("HomeExcludedOrderRow", { ...held, reason: "recheck_failed", taskState: "none", taskId: null }, true, "막혔지만 할 일이 없음");
    check("HomeExcludedOrderRow", { ...held, reason: "mapping_required", productId: null }, true, "연결되지 않은 주문");
    check("HomeExcludedOrderRow", { ...blank, missingColumnNames: ["받는분우편번호", "열 4"] }, true, "머리글이 빈 칸은 열 번호");
    reject("HomeExcludedOrderRow", [
      ["모르는 까닭", { ...held, reason: "exchange_duplicate_suspected" }], ["BatchLine의 까닭", { ...held, reason: "CLAIM_OPEN" }], ["둘로 가르지 않은 클레임 보류", { ...held, reason: "claim_hold" }], ["까닭 없음", { ...held, reason: null }],
      ["음수 건수", { ...held, orderCount: -1 }], ["0건인 줄", { ...held, orderCount: 0 }], ["소수 건수", { ...held, orderCount: 1.5 }],
      ["양식 칸 까닭이 아닌데 칸 이름", { ...held, missingColumnNames: ["받는분우편번호"] }], ["양식 칸 까닭인데 칸 이름이 없음", { ...held, reason: "template_required_empty" }], ["칸 이름이 빈 목록", { ...blank, missingColumnNames: [] }],
      ["칸 이름이 빈 글자", { ...blank, missingColumnNames: [""] }], ["칸 이름이 띄어쓰기뿐", { ...blank, missingColumnNames: ["우편번호", " "] }], ["같은 칸 이름 두 번", { ...blank, missingColumnNames: ["우편번호", "우편번호"] }],
      ["판매처에서 온 값", { ...blank, missingColumnNames: [{ header: "받는분우편번호", value: "06236" }] }], ["수취인 이름", { ...held, recipientName: "합성" }],
      ["끝난 주문에 할 일", { ...canceled, taskState: "available", taskId: "task-1" }], ["이미 발송된 주문의 할 일을 읽지 못함", { ...canceled, reason: "marketplace_shipped", taskState: "uncollected" }],
      ["갈 수 있다면서 할 일이 없음", { ...held, taskId: null }], ["읽지 못했는데 할 일이 있음", { ...held, taskState: "uncollected" }], ["할 일이 없는데 ID", { ...held, taskState: "none" }], ["할 일 상태가 없음", { ...held, taskState: undefined }],
      ...(["quantity_unknown", "missing_supplier", "supply_connection_removed", "supply_product_changed", "supply_out_of_stock"] as const).map<Example>(reason => [`상품을 모르는 ${reason}`, { ...held, reason, productId: null }]),
      ["상품을 모르는 양식 칸", { ...blank, productId: null }],
    ]);
  });
  it("상품 코드만 빠진 주문도 매칭 필요로 세고 할 일이 상품 코드 없음을 말한다 (R391)", () => {
    const task: S["HomeTask"] = { ...base, id: "task-sku", processingAction: "mapping_missing_fields", taskKind: "mapping_missing_fields", category: "발주·상품", group: "connection_inventory", target: target("sale_option"), badgeKind: "missing_sku", detail: { missingFields: ["sku"] } };
    const row: Row = { ...held, reason: "mapping_required", productId: task.products[0]!.productId, taskId: task.id };
    check("HomeTask", task); check("HomeExcludedOrderRow", row, true, "연결된 상품의 매칭 필요");
    check("HomeTask", { ...task, group: "shipping_deadline", urgent: true, state: "긴급", dueAt: at }, true, "급해진 뒤");
    expect(reasons.find(item => item.reason === row.reason)!.label).toBe("상품 연결이 안 되어 보내지 않음");
    expect(contract.excludedOrders.mappingRequired).toContain("missing_sku");
  });
  it("필수 값은 하나라도 빠지면 거부한다", () => {
    for (const [name, value] of [["HomeExcludedOrders", unknown], ["HomeExcludedOrderRow", canceled]] as [string, object][]) {
      check(name, value);
      expect(schemas[name].required).toEqual(Object.keys(schemas[name].properties).filter(field => field !== "missingColumnNames"));
      for (const field of schemas[name].required) check(name, { ...value, [field]: undefined }, false, `${name}.${field}`);
    }
  });
  it("끝난 주문은 할 일이 없고 세는 때가 등록부와 문서에서 같다", () => {
    expect(reasons.filter(row => row.ended).map(row => row.reason)).toEqual(["marketplace_canceled", "marketplace_shipped"]);
    for (const row of reasons) expect(guide.split("\n").find(line => line.includes(`| \`${row.reason}\` | ${row.label}`))).toContain(row.ended ? "끝난 것을 확인한 날(한국 날짜)에만" : row.reason === "recheck_failed" ? "재조회에 성공했거나 그 주문이 든 발주가 나갈 때까지" : "풀릴 때까지");
    expect(contract.excludedOrders.ended).toContain("끝난 것을 확인한 날(한국 날짜)에만"); expect(contract.excludedOrders.recheckFailed).toContain("다음 발주로 옮겨진 것만으로는 빼지 않는다");
    // 기존 발주서 줄의 까닭은 그대로다. 뒤의 셋은 T277-276과 T277-322가 더했다.
    expect(schemas.BatchLine.properties.exclusionReason.anyOf[0].enum).toEqual(["CLAIM_OPEN", "ORDER_CANCELED", "MAPPING_INCOMPLETE", "PREFLIGHT_FAILED", "EXCHANGE_DUPLICATE_SUSPECTED", "TEMPLATE_REQUIRED_EMPTY", "SHIP_CHECK_REQUIRED", "RECIPIENT_UNAVAILABLE", "QUANTITY_UNKNOWN"]);
  });
});

describe("요약과 판매 현황", () => {
  it("가장 가까운 마감의 있음·없음·확인 못 함을 가른다", () => {
    const none = { state: "none", deadline: null }, unknown = { state: "uncollected", deadline: null };
    for (const nearestDeadline of [{ state: "scheduled", deadline: time("shipping") }, { state: "scheduled", deadline: day("shipping") }, { state: "scheduled", deadline: time("cancel_claim") }, none, unknown]) check("HomeSummary", { ...summary, nearestDeadline });
    check("HomeSummary", { ...zeroSummary, nearestDeadline: none }); check("HomeSummary", { ...partialSummary, nearestDeadline: unknown });
    reject("HomeSummary", [["확인 못 했는데 없음", { ...partialSummary, nearestDeadline: none }], ["확인 못 했는데 기한", { ...partialSummary, nearestDeadline: { state: "scheduled", deadline: time("shipping") } }],
      ["있다면서 비움", { ...summary, nearestDeadline: { state: "scheduled", deadline: null } }], ["없다면서 기한", { ...summary, nearestDeadline: { state: "none", deadline: time("shipping") } }],
      ["먼저 확인할 일 0건인데 기한", { ...zeroSummary, nearestDeadline: { state: "scheduled", deadline: time("shipping") } }], ["종류 없는 기한", { ...summary, nearestDeadline: { state: "scheduled", deadline: { when: time("shipping").when } } }]]);
  });
  it("일부만 확인과 하나도 확인 못 함은 기존 taskCoverage로 가른다", () => {
    expect(contract.coverage).toEqual({ partial: "일부만 확인", uncollected: "하나도 확인 못 함" });
    for (const taskCoverage of ["partial", "uncollected"]) check("HomeSummary", { ...partialSummary, taskCoverage, taskCheckState: "failed", automaticProductCount: uncollected });
    check("HomeSummary", { ...summary, taskCheckState: "failed" }, false);
    expect(schemas.HomeTaskCheckState.enum).toEqual(["checking", "failed", "complete"]);
    expect(guide).toContain("`taskCoverage=uncollected`");
  });
  it("메뉴의 홈 수는 대시보드가 아니라 홈 요약에서 읽는다고 적는다", () => {
    for (const text of [schemas.Dashboard.properties.counts.description, schemas.DashboardCounts.properties.urgent.description]) {
      expect(text).toContain("메뉴의 홈 수와 홈 요약 띠는"); expect(text).toContain("getHomeSummary"); expect(text).not.toContain("모든 화면");
    }
    expect(guide).toContain("메뉴의 홈 수와 홈 요약 띠는 `counts.urgent`가 아니라 `getHomeSummary`의 `urgent`를 쓴다");
  });
  it("판매 옵션 수와 판매처는 모름·없음·값을 가른다", () => {
    const row = salesPage().items[0]!;
    for (const value of [{ salesOptionCount: 2, salesChannels: channels }, { salesOptionCount: 0, salesChannels: [] }, { salesOptionCount: null, salesChannels: null }]) check("HomeProductSalesRow", { ...row, ...value });
    reject("HomeProductSalesRow", [["음수 옵션 수", { ...row, salesOptionCount: -1 }], ["이름만 있는 판매처", { ...row, salesChannels: ["토스쇼핑"] }], ["같은 판매처 두 번", { ...row, salesChannels: [...channels, ...channels] }]]);
    expect(known(0).value).toBe(0);
  });
});

describe("판매처 지금 확인 (R380)", () => {
  const command = { id: "c1", state: "succeeded", resourceId: "order-1", jobIds: ["j1"], acceptedAt: at, completedAt: at, errors: [] };
  const problem = { type: "about:blank", title: "CLAIM_REFRESH_COOLDOWN", status: 429, code: "CLAIM_REFRESH_COOLDOWN", traceId: "t1", retryable: true };
  it("syncOrder와 syncClaim은 본문과 판 헤더 없이 같은 규칙으로 접수한다", () => {
    const order = api.paths["/orders/{orderItemId}/sync"].post, claim = api.paths["/claims/{claimId}/sync"].post;
    expect(order.operationId).toBe("syncOrder");
    for (const operation of [order, claim]) {
      expect(operation.requestBody).toBeUndefined();
      expect(operation.parameters.map((row: { $ref?: string; name?: string }) => row.$ref ?? row.name).slice(1)).toEqual(["#/components/parameters/IdempotencyKey"]);
      expect(operation.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
      expect(operation.responses["202"].content["application/json"].schema.$ref).toBe("#/components/schemas/CommandReceipt");
      for (const status of ["412", "428"]) { expect(operation.responses[status]).toBeUndefined(); expect(operation["x-error-codes"][status]).toBeUndefined(); }
      expect(operation["x-error-codes"]["429"]).toContain("CLAIM_REFRESH_COOLDOWN");
      expect(operation["x-poll-operationId"]).toBe("getCommand");
      expect(operation["x-db-status"]).toBe("수렴 필요");
    }
    expect(contract.marketplaceCheck.operationByTarget).toEqual({ claim: "syncClaim", order_item: "syncOrder" });
    expect(contract.marketplaceCheck.cooldown).toMatchObject({ seconds: 60, startsAt: "Command.acceptedAt", dependsOnResult: false, unit: "order_item", sharedBy: ["syncClaim", "syncOrder", "requestShipmentSync.recheck"], replayIsNotCooldown: true });
    expect(api["x-screen-operations"]["SCR-01"]).toContain("syncOrder");
  });
  const valid = [[{ result: "confirmed", checkedAt: at }, "succeeded"], [{ result: "not_reflected", checkedAt: at, retryAfterSeconds: 42 }, "succeeded"], [{ result: "unconfirmed", checkedAt: null, retryAfterSeconds: 0 }, "failed"]] as const;
  const wrong: Example[] = [
    ...["accepted", "running", "partial", "needs_confirmation"].flatMap(state => valid.map(([marketplaceCheck]): Example => [`${state}인데 결과 있음`, { ...command, state, marketplaceCheck }])),
    ["확인됨인데 실패", { ...command, state: "failed", marketplaceCheck: valid[0][0] }], ["아직인데 실패", { ...command, state: "failed", marketplaceCheck: valid[1][0] }], ["확인 못 함인데 성공", { ...command, marketplaceCheck: valid[2][0] }],
    ["확인됨인데 시각 없음", { ...command, marketplaceCheck: { result: "confirmed", checkedAt: null } }], ["아직인데 시각 없음", { ...command, marketplaceCheck: { ...valid[1][0], checkedAt: null } }],
    ["확인 못 함인데 시각", { ...command, state: "failed", marketplaceCheck: { ...valid[2][0], checkedAt: at } }], ["모르는 결과", { ...command, marketplaceCheck: { result: "maybe", checkedAt: at } }],
    ["끝난 시각 없음", { ...command, completedAt: null, marketplaceCheck: valid[0][0] }],
    ["아직인데 남은 초 없음", { ...command, marketplaceCheck: { result: "not_reflected", checkedAt: at } }], ["확인 못 함인데 남은 초 없음", { ...command, state: "failed", marketplaceCheck: { result: "unconfirmed", checkedAt: null } }],
    ["확인됨인데 남은 초", { ...command, marketplaceCheck: { ...valid[0][0], retryAfterSeconds: 0 } }],
    ...[-1, 1.5, null, "42"].map((retryAfterSeconds): Example => [`남은 초 ${retryAfterSeconds}`, { ...command, marketplaceCheck: { ...valid[1][0], retryAfterSeconds } }]),
  ];
  it("세 결과와 명령 상태의 짝을 openapi와 실행 schema가 똑같이 지킨다", () => {
    const right: Example[] = [...valid.map(([marketplaceCheck, state]): Example => [marketplaceCheck.result, { ...command, state, marketplaceCheck }]),
      ["아직이고 0초", { ...command, marketplaceCheck: { ...valid[1][0], retryAfterSeconds: 0 } }],
      ...["accepted", "running", "failed"].map((state): Example => [`${state}, 결과 없음`, { ...command, state, completedAt: state === "failed" ? at : null }])];
    for (const [label, value] of right) { check("Command", value, true, label); expect(commandSchema.safeParse(value).success, label).toBe(true); }
    for (const [label, value] of wrong) { check("Command", value, false, label); expect(commandSchema.safeParse(value).success, label).toBe(false); }
  });
  it("1분 제한에는 1 이상의 남은 초가 있고 다른 오류는 그대로다", () => {
    const cases: [string, unknown, boolean][] = [["남은 초", { ...problem, retryAfterSeconds: 42 }, true], ["1초", { ...problem, retryAfterSeconds: 1 }, true], ["남은 초 없음", problem, false], ["0초", { ...problem, retryAfterSeconds: 0 }, false],
      ["다른 429는 없어도 됨", { ...problem, title: "RATE_LIMITED", code: "RATE_LIMITED" }, true], ["다른 429의 0초", { ...problem, title: "RATE_LIMITED", code: "RATE_LIMITED", retryAfterSeconds: 0 }, true]];
    for (const [label, value, ok] of cases) { check("Problem", value, ok, label); expect(problemSchema.safeParse(value).success, label).toBe(ok); }
  });
  it("snapshot token을 응답 시험에 그대로 쓰고 새 token을 만들지 않는다", () => expect(taskPage("all").snapshot).toBe(snapshot));
  void asOf;
});
