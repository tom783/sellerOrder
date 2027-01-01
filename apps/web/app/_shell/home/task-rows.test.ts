import { describe, expect, it } from "vitest";
import { homeTaskRowPageSchema, homeTaskPageSchema, type TaskRow } from "../home-api.ts";
import { tasksOf, tasksOfKey, type DetailTask } from "./product-tasks.ts";
import { foldText, inFilter, listedName, rowKey, rowName, rowNote, rowOpens, taskIdentity, taskInRow, taskKey } from "./task-rows.ts";

const now = Date.parse("2026-12-24T05:20:00Z"), asOf = "2026-12-24T05:20:00Z"; // 한국 시간 2026-12-24(목) 14:20
const known = (value: number) => ({ value, state: "known", asOf, stale: false });
const product = (patch: object = {}) => ({ id: "row-1", kind: "product", group: "stock_claim", displayName: "감귤", representativeProductId: "p1", productCount: 1, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null, ...patch });
const page = (items: object[], patch: object = {}) => ({ view: "rows", snapshot: "s", asOf, filter: "all", coverage: "complete", total: known(items.length), groupCounts: Object.fromEntries((items as { group: string }[]).map(item => [item.group, known(9)])), dispatchFold: null, items, hasMore: false, nextCursor: null, ...patch,
  ...(items.length ? { total: known(99) } : {}) });
const read = (items: object[], patch: object = {}) => homeTaskRowPageSchema.parse(page(items, patch));
const row = (patch: object = {}) => { const [item] = read([product(patch)]).items; if (!item || item.unsupported) throw new Error("모르는 줄"); return item as TaskRow; };
const badge = (kind: string, patch: object = {}) => ({ kind, multipleKinds: false, deadline: null, ...patch });
const deadline = (kind: string, date: string, at: string | null) => ({ kind, when: { precision: at ? "datetime" : "date", date, at } });
const supplier = (taskKind: string, patch: object = {}) => ({ kind: "supplier", representativeProductId: null, taskId: "t", processingAction: "supplier", target: { kind: taskKind === "dispatch_after_due" ? "batch" : "supplier", id: "target", salesSourceId: null, listingIdentity: null },
  supplierTask: { taskKind, supplierId: "s1", supplierName: "감귤", orderCount: 3, scheduledAt: taskKind === "dispatch_after_due" ? "2026-12-25T00:00:00Z" : null, earliestDeadline: taskKind === "dispatch_after_due" ? { precision: "date", date: "2026-12-24", at: null } : null }, ...patch });

describe("홈 목록의 계약 읽기", () => {
  it("새 선택 필드가 없는 옛 서버의 줄을 그대로 읽는다", () => {
    const result = read([product()]);
    expect(result.unsupported).toBe(false); expect(result.items[0]).not.toHaveProperty("badge");
  });
  it("모르는 배지와 기한은 줄을 남기고 모르는 값으로 읽는다", () => {
    for (const value of [badge("brand_new"), { broken: true }, badge("return_check", { deadline: deadline("brand_new", "2026-12-24", null) })]) {
      const result = read([product({ badge: value })]);
      expect(result.unsupported).toBe(false); expect(result.items[0]).toMatchObject({ unsupported: false, badge: null });
    }
  });
  it("더 붙은 필드는 무시한다", () => { expect(read([product({ later: 1 })], { later: 2 }).items).toHaveLength(1); });
  it("모르는 줄의 종류·묶음·대상·공급처 일은 그 줄만 모르는 것으로 두고 쪽은 읽는다", () => {
    for (const strange of [{ kind: "brand_new" }, { group: "brand_new" }, supplier("brand_new"), supplier("dispatch_time_missing", { target: { kind: "brand_new", id: "x" } })]) {
      const result = read([product(), product({ id: "row-2", ...strange })]);
      expect(result.items.map(item => item.unsupported)).toEqual([false, true]); expect(result.unsupported).toBe(true);
    }
  });
  it("아는 종류의 모순은 모르는 것으로 숨기지 않고 거부한다", () => {
    for (const wrong of [{ productCount: 2 }, { kind: "shared" }, supplier("dispatch_after_due", { group: "other", urgent: true })]) expect(homeTaskRowPageSchema.safeParse(page([product(wrong)])).success).toBe(false);
  });
  it("할 일의 모르는 종류도 그 하나만 숨긴다", () => {
    const task = { id: "a", processingAction: "x", target: { kind: "order_item", id: "o", salesSourceId: null, listingIdentity: null }, category: "발주·상품", urgent: false, relation: "product", products: [{ productId: "p1", productName: "감귤", salesOptionId: null, optionName: null }], state: "열림", dueAt: null, reason: "까닭", affectedCount: 1, actions: [] };
    const result = homeTaskPageSchema.parse({ snapshot: "s", asOf, nextCursor: null, hasMore: false, coverage: "complete", filter: "all", scope: "all", category: null, total: known(3), items: [task, { ...task, id: "b", taskKind: "brand_new" }, { ...task, id: "c", badgeKind: "brand_new" }] });
    expect(result.items.map(item => item.unsupported)).toEqual([false, true, false]);
  });
  it("거래처 품절만 급해질 수 있고, 내 재고 품절과 다른 재고 일은 그대로 거부한다(R390)", () => {
    const at = "2026-12-24T09:00:00Z", urgent = { urgent: true, state: "긴급", dueAt: at, deadline: deadline("shipping", "2026-12-24", at) };
    const soldOut = { id: "a", processingAction: "inventory_out_of_stock", taskKind: "inventory_out_of_stock", stockCauses: ["trading_partner"], group: "stock_claim", badgeKind: "out_of_stock", target: { kind: "sale_option", id: "o1", salesSourceId: null, listingIdentity: null },
      category: "발주·상품", urgent: false, relation: "product", products: [{ productId: "p1", productName: "감귤", salesOptionId: "o1", optionName: "3kg" }], state: "열림", dueAt: null, deadline: null, reason: "까닭", affectedCount: 1, actions: [], detail: { waitingOrderCount: 3 } };
    const reads = (patch: object) => homeTaskPageSchema.safeParse({ snapshot: "s", asOf, nextCursor: null, hasMore: false, coverage: "complete", filter: "all", scope: "all", category: null, total: known(1), items: [{ ...soldOut, ...patch }] }).success;
    for (const patch of [{}, urgent, { ...urgent, urgent: false, state: "열림" }, { ...urgent, stockCauses: ["own", "trading_partner"] }, { ...urgent, state: "담당중" }]) expect(reads(patch), JSON.stringify(patch)).toBe(true);
    for (const patch of [{ ...urgent, stockCauses: ["own"] }, { dueAt: at, stockCauses: ["own"] }, { urgent: true, state: "긴급" }, { ...urgent, group: "shipping_deadline" },
      { ...urgent, taskKind: "inventory_discrepancy", stockCauses: undefined, group: "connection_inventory", badgeKind: "stock_discrepancy" }]) expect(reads(patch), JSON.stringify(patch)).toBe(false);
  });
});

describe("줄의 배지(R371·R375)", () => {
  const note = (patch: object) => rowNote(row(patch), now);
  it("이름과 건수를 적고 종류가 둘 이상이면 외를 붙인다", () => {
    expect(note({ badge: badge("out_of_stock"), taskCount: 2 })).toEqual({ text: "품절 · 2건", shape: "badge" });
    expect(note({ badge: badge("tracking_input", { multipleKinds: true }), taskCount: 3 })!.text).toBe("송장 입력 외 · 3건");
  });
  it("발송 마감 임박 묶음은 기한을 적고 지났으면 지남이라 하며 날짜만 알면 날짜만 적는다", () => {
    const at = (value: object, taskCount = 1) => note({ group: "shipping_deadline", urgent: true, taskCount, badge: badge("tracking_check", { deadline: value }) })!.text;
    expect(at(deadline("shipping", "2026-12-24", "2026-12-24T06:00:00Z"))).toBe("발송 마감 · 오늘 15:00");
    expect(at(deadline("shipping", "2026-12-24", null))).toBe("발송 마감 · 오늘");
    expect(at(deadline("dispatch_schedule", "2026-12-24", "2026-12-24T07:00:00Z"), 2)).toBe("발주 시각 · 오늘 16:00 · 2건");
    expect(at(deadline("exchange_claim", "2026-12-26", "2026-12-26T09:00:00Z"))).toBe("교환 처리 기한 · 12월 26일(토) 18:00");
    expect(at(deadline("shipping", "2026-12-23", "2026-12-23T09:00:00Z"))).toBe("발송 마감 지남 · 12월 23일(수) 18:00");
    expect(at(deadline("shipping", "2026-12-23", null))).toBe("발송 마감 지남 · 12월 23일(수)");
  });
  it("급한 거래처 재고 품절은 먼저 확인할 일의 품절 줄이고 상품의 첫 할 일이다(R390)", () => {
    const at = deadline("shipping", "2026-12-24", "2026-12-24T09:00:00Z"), line = product({ urgent: true, badge: badge("out_of_stock", { deadline: at }) });
    const [item] = read([line], { filter: "urgent" }).items;
    expect(item).toMatchObject({ unsupported: false, urgent: true });
    expect(rowNote(item as TaskRow, now)).toEqual({ text: "품절 · 1건", shape: "badge" });
    const products = [{ productId: "p1", productName: "감귤", salesOptionId: "o1", optionName: "3kg" }];
    const task = (id: string, patch: object) => ({ id, category: "발주·상품", products, urgent: false, dueAt: null, reason: "까닭", group: "stock_claim", ...patch }) as DetailTask;
    const urgent = task("urgent", { taskKind: "inventory_out_of_stock", badgeKind: "out_of_stock", urgent: true, dueAt: "2026-12-24T09:00:00Z", deadline: at });
    expect(tasksOf({ snapshot: "s", asOf, complete: true, items: [task("claim", { badgeKind: "cancel_block" }), urgent] }, "p1").map(value => value.id)).toEqual(["urgent", "claim"]);
    expect([inFilter(urgent, "urgent"), inFilter(urgent, "remaining_todos")]).toEqual([true, false]);
  });
  it("추천 수량은 할 일이 하나일 때만 적는다", () => {
    const low = badge("low_stock", { recommendedOrderQuantity: 1200 });
    expect(note({ badge: low })!.text).toBe("안전재고 · 발주 1,200개 추천 · 1건"); expect(note({ badge: low, taskCount: 2 })!.text).toBe("안전재고 부족 · 2건"); expect(note({ badge: badge("low_stock", { recommendedOrderQuantity: null }) })!.text).toBe("안전재고 부족 · 1건");
  });
  it("배지를 만들 수 없으면 배지 면 없이 건수만 적는다(R393)", () => { for (const value of [undefined, null, badge("brand_new")]) expect(note({ badge: value, taskCount: 4 })).toEqual({ text: "할 일 4건", shape: "plain" }); });
  it("발주 시각이 없어 기다리는 줄에는 배지를 붙이지 않는다", () => {
    const waiting = supplier("dispatch_time_missing");
    expect(note(waiting)).toBeNull(); expect(rowName(row(waiting)).name).toBe("감귤 · 발주 시각이 없어 주문 3건이 기다려요");
  });
  it("접힌 발주는 밀린 장 수를, 없으면 가장 이른 시각을 말한다", () => {
    const fold = { foldedBatchCount: 9, overdueBatchCount: 0, earliestScheduledAt: "2026-12-24T07:00:00Z", sameScheduledAt: true };
    expect(foldText(fold, now)).toEqual({ action: "나머지 발주 9장 보기", note: "오늘 16:00" }); expect(foldText({ ...fold, sameScheduledAt: false }, now).note).toBe("오늘 16:00부터"); expect(foldText({ ...fold, overdueBatchCount: 2 }, now).note).toBe("밀린 2장");
  });
});

describe("줄의 갈 곳(R393)", () => {
  it("연결 필요만 다른 화면으로 가고 나머지는 홈 안에서 연다", () => {
    expect(rowOpens(row())).toEqual({ in: "product", productId: "p1" });
    expect(rowOpens(row({ group: "shipping_deadline", urgent: true, ...supplier("dispatch_after_due") }))).toEqual({ in: "batch", batchId: "target" });
    expect(rowOpens(row(supplier("dispatch_time_missing")))).toEqual({ in: "task", key: "supplier:target" });
    expect(rowOpens(row(unlinked()))).toMatchObject({ in: "task" });
    for (const patch of [{}, { badge: null }, { badge: badge("connection_required") }]) expect(rowOpens(row(sale(patch)))).toEqual({ in: "away", path: "/products/mapping" });
  });
  it("내 상품이 삭제된 연결 확인은 홈에서 열고, 줄과 할 일이 같은 값을 쓴다", () => {
    const line = row(sale({ badge: badge("connection_check") })), task = { id: "t", relation: "unlinked_sale", badgeKind: "connection_check", target: line.target } as unknown as DetailTask;
    expect(rowOpens(line)).toEqual({ in: "task", key: taskKey(task) });
    expect(rowKey(line)).toBe(taskKey(task));
    // 연결 필요의 할 일은 제 줄로 열지 않는다.
    expect(taskKey({ ...task, badgeKind: "connection_required" })).toBeNull();
    // 이름은 판매처 상품명이다.
    expect([listedName({ ...task, listing: { salesSourceId: "s1", listingIdentity: line.target!.listingIdentity!, productName: "포도", optionName: "2kg" } }), listedName(task)]).toEqual(["포도", "확인 못 함"]);
  });
  it("할 일을 가리는 값은 다시 확인해 id가 바뀌어도 같고, 대상이나 처리 종류가 다르면 다르다", () => {
    const task = { id: "a", processingAction: "mapping", target: row(sale()).target } as unknown as DetailTask, key = taskIdentity(task);
    expect(taskIdentity({ ...task, id: "b" })).toBe(key);
    expect(taskIdentity({ ...task, processingAction: "claim_confirmation" })).not.toBe(key);
    expect(taskIdentity({ ...task, target: { ...task.target!, salesSourceId: "s2" } })).not.toBe(key);
    expect(taskIdentity({ id: "a" })).toBe("a");
  });
  const sale = (patch: object = {}) => ({ kind: "unlinked_sale", group: "connection_inventory", representativeProductId: null, productCount: 0, taskId: "t", processingAction: "mapping", optionName: "2kg", target: { kind: "listing_connection", id: null, salesSourceId: "s1", listingIdentity: identity }, ...patch });
  const identity = { kind: "external_product_id", externalProductId: "e1", productNameRaw: null, optionText: "2kg" };
  const unlinked = (patch: object = {}, salesSourceId = "s1") => ({ kind: "unlinked_claim", representativeProductId: null, productCount: 0, optionName: "2kg", listing: { salesSourceId, listingIdentity: { ...identity, ...patch }, productName: "포도", optionName: "2kg" } });
  const claim = (id: string, line: object, patch: object = {}) => ({ id, relation: "unlinked_claim", category: "클레임", products: [], urgent: false, dueAt: null, reason: "까닭", group: "stock_claim", ...line, ...patch }) as unknown as DetailTask;
  it("상품이 없는 할 일은 줄과 할 일이 같은 값을 쓰고, 판매처나 옵션이 다르면 다른 줄이다", () => {
    const line = unlinked(), key = rowKey(row(line));
    expect(taskKey(claim("c1", line))).toBe(key);
    for (const other of [unlinked({}, "s2"), unlinked({ optionText: "3kg" }), unlinked({ externalProductId: "e2" }), unlinked({ kind: "product_name", externalProductId: null, productNameRaw: "포도" })]) expect(rowKey(row(other))).not.toBe(key);
    const missing = { ...claim("m", {}), relation: "product", taskKind: "dispatch_time_missing", target: { kind: "supplier", id: "target" } };
    expect(taskKey(missing)).toBe(rowKey(row(supplier("dispatch_time_missing"))));
    expect(taskKey(claim("p", {}, { relation: "product", listing: undefined }))).toBeNull();
  });
  it("한 연결 줄의 취소·반품은 고른 칸에 드는 것부터 배지와 같은 순서로 모은다", () => {
    const line = unlinked(), items = [claim("return", line, { badgeKind: "return_check" }), claim("cancel", line, { badgeKind: "cancel_block", urgent: true }), claim("other", unlinked({}, "s2"))];
    const order = (filter: Parameters<typeof tasksOfKey>[2]) => tasksOfKey({ snapshot: "s", asOf, complete: true, items }, rowKey(row(line)), filter).map(item => item.id);
    expect(order(null)).toEqual(["cancel", "return"]); expect(order("remaining_todos")).toEqual(["return", "cancel"]);
  });
});

describe("상세에서 펼치는 순서(R392)", () => {
  const task = (id: string, patch: Partial<DetailTask>): DetailTask => ({ id, category: "발주·상품", products: [{ productId: "p1", productName: "감귤", salesOptionId: null, optionName: null }], urgent: false, dueAt: null, reason: "까닭", group: "other", ...patch });
  const order = (items: DetailTask[], ...rest: [Parameters<typeof tasksOf>[2]?, string?]) => tasksOf({ snapshot: "s", asOf, complete: true, items }, "p1", ...rest).map(item => item.id);
  const items = [task("blank", { badgeKind: "order_sheet_blank" }), task("later", { group: "stock_claim", badgeKind: "return_check", deadline: { kind: "return_claim", when: { precision: "datetime", date: "2026-12-26", at: "2026-12-26T09:00:00Z" } } }),
    task("sooner", { group: "stock_claim", badgeKind: "exchange_check", deadline: { kind: "exchange_claim", when: { precision: "date", date: "2026-12-25", at: null } } }), task("urgent", { urgent: true, badgeKind: "supplier_no_response" }), task("sold-out", { group: "stock_claim", badgeKind: "out_of_stock" })];
  it("급한 것, 이른 기한, 배지 표의 순서다", () => { expect(order(items)).toEqual(["urgent", "sooner", "later", "sold-out", "blank"]); });
  it("고른 칸에 드는 것을 먼저, 들지 않는 것을 뒤에 두고 저마다 같은 순서다", () => { expect(order(items, "remaining_todos")).toEqual(["sooner", "later", "sold-out", "blank", "urgent"]); expect(order(items, "urgent")).toEqual(["urgent", "sooner", "later", "sold-out", "blank"]); });
  it("누른 줄의 첫 할 일을 맨 앞에 둔다. 그 줄이 없어졌으면 고른 칸의 첫 일이다", () => {
    expect(order(items, null, "stock_claim")[0]).toBe("sooner"); expect(order(items, "remaining_todos", "other")).toEqual(["blank", "sooner", "later", "sold-out", "urgent"]); expect(order(items, null, "shipping_deadline")[0]).toBe("urgent");
  });
  it("발주 시각이 없어 기다리는 주문은 공급처의 줄이라 상품의 할 일에 넣지 않는다", () => {
    expect(order([...items, task("waiting", { taskKind: "dispatch_time_missing", target: { kind: "supplier", id: "s" } })])).not.toContain("waiting");
  });
  it("여러 상품에 걸친 일은 제 줄로 찾고 상품 줄에는 세지 않는다", () => {
    const products = ["p1", "p2"].map(productId => ({ productId, productName: "감귤", salesOptionId: null, optionName: null })), shared = task("shared", { products, processingAction: "template_input", target: { kind: "batch", id: "b1" } });
    const line = row({ kind: "shared", group: "other", productCount: 2, taskId: "t", processingAction: "template_input", target: { kind: "batch", id: "b1", salesSourceId: null, listingIdentity: null } });
    expect(taskInRow(shared, rowKey(line))).toBe(true); expect(taskInRow(shared, "other")).toBe(false); expect(order([...items, shared], null, rowKey(line))[0]).toBe("shared");
  });
});
