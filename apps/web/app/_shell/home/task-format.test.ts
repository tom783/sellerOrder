import { describe, expect, it } from "vitest";
import type { TaskDeadline } from "../home-api.ts";
import type { DetailTask, TaskCheck } from "./product-tasks.ts";
import { tasksOf } from "./product-tasks.ts";
import { taskKindView } from "./task-kinds.tsx";
import { byBadgeOrder, checkedLabel, deadlineText, taskMenu, taskName, whenLabel } from "./task-format.ts";

const kst = (day: number, time: string) => `2026-12-${day}T${time}:00+09:00`;
const now = Date.parse(kst(24, "14:20"));
const task = (patch: Partial<DetailTask>): DetailTask => ({ id: "t", group: "shipping_deadline", category: "송장", urgent: true, dueAt: kst(24, "15:00"), reason: "서버가 준 까닭",
  products: [{ productId: "p1", productName: "감귤", salesOptionId: null, optionName: null }], ...patch });

describe("할 일 상세의 문구(COPY)", () => {
  it("시각은 한국 시간으로 오늘이면 오늘, 아니면 날짜와 요일을 적는다", () => {
    expect(whenLabel("2026-12-24T06:00:00Z", now)).toBe("오늘 15:00");
    expect(whenLabel(kst(26, "18:00"), now)).toBe("12월 26일(토) 18:00");
    expect(whenLabel(kst(25, "00:00"), now)).toBe("12월 25일(금) 00:00");
    expect(checkedLabel(kst(24, "14:20"), now)).toBe("14:20에 확인한 내용이에요");
    expect(checkedLabel(kst(23, "09:05"), now)).toBe("12월 23일(수) 09:05에 확인한 내용이에요");
  });
  it("기한의 종류를 알 때 발송 기한은 발송, 발주 시각은 발주로 말하고 지나면 바꾼다", () => {
    const text = (kind: TaskDeadline["kind"], at: string | null, date = "2026-12-24") => deadlineText({ kind, when: { precision: at ? "datetime" : "date", date, at } }, now);
    expect(text("shipping", kst(24, "15:00"))).toEqual({ text: "오늘 15:00까지 발송을 확인해 주세요", timed: true });
    expect(text("shipping", kst(26, "18:00"))?.text).toBe("12월 26일(토) 18:00까지 발송을 확인해 주세요");
    expect(text("shipping", kst(24, "14:20"))).toEqual({ text: "발송 기한이 지났어요. 발송을 확인해 주세요", timed: false });
    expect(text("dispatch_schedule", kst(24, "16:00"))).toEqual({ text: "오늘 16:00 발주 전에 확인해 주세요", timed: true });
    expect(text("dispatch_schedule", kst(24, "14:00"))).toEqual({ text: "발주 시각이 지났어요. 확인해 주세요", timed: false });
    // 날짜만 알면 시각을 지어내지 않고, 그날이 끝나야 지난 것이다.
    expect(text("shipping", null)).toEqual({ text: "오늘까지 발송을 확인해 주세요", timed: false });
    expect(text("shipping", null, "2026-12-26")?.text).toBe("12월 26일(토)까지 발송을 확인해 주세요");
    expect(text("shipping", null, "2026-12-23")?.text).toBe("발송 기한이 지났어요. 발송을 확인해 주세요");
    // 문구가 없는 기한과 모르는 기한은 서버의 까닭을 쓴다.
    expect([text("exchange_claim", kst(24, "15:00")), text("cancel_claim", kst(24, "15:00")), deadlineText(null, now), deadlineText(undefined, now)]).toEqual([null, null, null, null]);
  });
  it("이름은 급해도 배지 이름이고 종류를 모르면 묶음 이름이다(R433)", () => {
    const name = (group: string | undefined, taskKind?: string) => taskName(task({ group, taskKind }));
    expect(name("shipping_deadline")).toBe("발송 마감 임박");
    expect([name("shipping_deadline", "supplier_item_name_missing"), name("shipping_deadline", "supply_connection_removed")]).toEqual(["품목명 없음", "거래처 상품 연결 끊김"]);
    // 지금 서버의 급한 송장은 종류를 몰라 묶음 이름이고, 서버가 배지 종류를 주면 그 이름이 된다.
    const urgent = { processingAction: "tracking_input", group: "shipping_deadline", urgent: true };
    expect([taskName(task(urgent)), taskName(task({ ...urgent, badgeKind: null })), taskName(task({ ...urgent, badgeKind: "tracking_check" })), taskName(task({ ...urgent, badgeKind: "connection_required" }))]).toEqual(["발송 마감 임박", "발송 마감 임박", "송장 확인", "연결 필요"]);
    expect(name("stock_claim", "inventory_out_of_stock")).toBe("품절");
    expect(["inventory_low_stock", "inventory_discrepancy", "inventory_reconfirmation", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation"].map(kind => name("connection_inventory", kind)))
      .toEqual(["안전재고 부족", "재고 불일치", "재고 확인", "품목명 없음", "거래처 상품 연결 끊김", "거래처 상품 바뀜"]);
    expect([name("connection_inventory", "order_preparation"), name("connection_inventory", "mapping_missing_fields"), name("stock_claim"), name("other"), name(undefined), name("새 묶음", "새 종류")])
      .toEqual(["연결 · 안전재고 확인", "연결 · 안전재고 확인", "품절 · 취소·반품", "그 밖에 확인할 일", "그 밖에 확인할 일", "그 밖에 확인할 일"]);
  });
  it("까닭 글의 아이콘은 처리하는 메뉴다", () => {
    expect([taskMenu(task({})), taskMenu(task({ taskKind: "inventory_low_stock" })), taskMenu(task({ taskKind: "supplier_item_name_missing", category: "발주·상품" })),
      taskMenu(task({ processingAction: "mapping", category: "발주·상품" })), taskMenu(task({ taskKind: "self_ship_tracking_required" }))]).toEqual(["sales", "inventory", "products", "products", "sales"]);
  });
});

describe("상세를 고르는 곳", () => {
  const opens = (patch: Partial<DetailTask>) => taskKindView(task({ category: "발주·상품", ...patch })).Body.name;
  it("제 상세가 있는 종류는 발송 마감 묶음에 있어도 발송 마감 상세로 열지 않는다", () => {
    for (const patch of [{ taskKind: "supplier_item_name_missing" }, { category: "송장", processingAction: "tracking_input" }, { category: "송장", processingAction: "tracking_confirmation" }, { category: "클레임" },
      { processingAction: "send_batch" }, { dispatchAttention: {} }, { newer: true as const }, { group: "other" }, { group: undefined }]) expect(opens(patch), JSON.stringify(patch)).toBe("UnbuiltTask");
    for (const processingAction of ["mapping", "template_input", "batch_confirmation"]) expect(opens({ processingAction })).toBe("ShippingDeadline");
    expect(opens({ group: "connection_inventory", taskKind: "inventory_low_stock" })).toBe("LowStock");
  });
});

describe("한 상품의 할 일", () => {
  it("급한 것, 이른 기한, 배지 표의 순서로 두고 기한이 없으면 뒤에 둔다", () => {
    const rows = [
      task({ id: "재고", urgent: false, dueAt: null, group: "connection_inventory", taskKind: "inventory_low_stock", category: "발주·상품" }),
      task({ id: "클레임", urgent: false, dueAt: null, group: "stock_claim", category: "클레임" }),
      task({ id: "내일", urgent: false, dueAt: kst(25, "15:00") }), task({ id: "급한 17시", dueAt: kst(24, "17:00") }), task({ id: "급한 15시" }), task({ id: "급하고 기한 모름", dueAt: null }),
    ];
    expect(rows.sort(byBadgeOrder).map(row => row.id)).toEqual(["급한 15시", "급한 17시", "급하고 기한 모름", "내일", "클레임", "재고"]);
  });
  it("급함과 기한이 같으면 SERVICE_SPEC 배지 표의 순서를 따른다", () => {
    const kind = (id: string, patch: Partial<DetailTask>) => task({ id, category: "발주·상품", group: "shipping_deadline", ...patch });
    const table = [
      kind("공급사 품절", { group: "stock_claim", processingAction: "supplier_resolution" }), kind("취소", { group: "stock_claim", category: "클레임", processingAction: "claim_confirmation" }),
      kind("취소된 주문 출고", { group: "stock_claim", category: "클레임", processingAction: "canceled_shipment" }), kind("연결", { processingAction: "mapping" }),
      kind("품목명 없음", { taskKind: "supplier_item_name_missing", processingAction: "supplier_item_name_missing" }), kind("거래처 상품", { taskKind: "supply_connection_removed" }),
      kind("안전재고", { group: "connection_inventory", taskKind: "inventory_low_stock" }), kind("재고 불일치", { group: "connection_inventory", taskKind: "inventory_discrepancy" }),
      kind("송장 확인", { category: "송장", processingAction: "tracking_input" }), kind("발주서 빈칸", { processingAction: "template_input" }), kind("공급처 응답 없음", { processingAction: "batch_confirmation" }), kind("모르는 일", { processingAction: "brand_new" }),
    ];
    expect([...table].reverse().sort(byBadgeOrder).map(row => row.id)).toEqual(table.map(row => row.id));
  });
  it("처리 종류가 없으면 묶음과 종류로 알 수 있는 만큼만 순서를 정한다", () => {
    const rows = [task({ id: "송장" }), task({ id: "연결", group: "connection_inventory", category: "발주·상품" }), task({ id: "클레임", group: "stock_claim", category: "클레임" }), task({ id: "품절", group: "stock_claim", category: "발주·상품" })];
    expect(rows.sort(byBadgeOrder).map(row => row.id)).toEqual(["품절", "클레임", "연결", "송장"]);
  });
  it("그 상품이 든 일만 고르고 여러 상품에 걸친 일은 넣고 보낼 발주는 뺀다", () => {
    const other = { productId: "p2", productName: "사과", salesOptionId: null, optionName: null };
    const check: TaskCheck = { snapshot: "기준", asOf: "2026-12-24T05:20:00Z", complete: true, items: [task({ id: "mine" }), task({ id: "shared", products: [other, ...task({}).products] }),
      task({ id: "other", products: [other] }), task({ id: "dispatch", group: "pending_dispatch" })] };
    expect(tasksOf(check, "p1").map(row => row.id)).toEqual(["mine", "shared"]);
  });
});
