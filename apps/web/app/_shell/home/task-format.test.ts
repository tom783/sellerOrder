import { describe, expect, it } from "vitest";
import type { DetailTask, TaskCheck } from "./product-tasks.ts";
import { tasksOf } from "./product-tasks.ts";
import { byBadgeOrder, checkedLabel, deadlineReason, taskMenu, taskName, whenLabel } from "./task-format.ts";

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
  it("송장의 기한은 발송, 발주 준비의 기한은 발주 시각으로 말하고 지나면 바꾼다", () => {
    expect(deadlineReason(task({}), now)).toEqual({ text: "오늘 15:00까지 발송을 확인해 주세요", timed: true });
    expect(deadlineReason(task({ dueAt: kst(26, "18:00") }), now).text).toBe("12월 26일(토) 18:00까지 발송을 확인해 주세요");
    expect(deadlineReason(task({ dueAt: kst(24, "14:20") }), now)).toEqual({ text: "발송 기한이 지났어요. 발송을 확인해 주세요", timed: false });
    for (const taskKind of ["mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation"]) {
      expect(deadlineReason(task({ taskKind, category: "발주·상품", dueAt: kst(24, "16:00") }), now)).toEqual({ text: "오늘 16:00 발주 전에 확인해 주세요", timed: true });
      expect(deadlineReason(task({ taskKind, category: "발주·상품", dueAt: kst(24, "14:00") }), now)).toEqual({ text: "발주 시각이 지났어요. 확인해 주세요", timed: false });
    }
  });
  it("기한의 종류나 시각을 모르면 마감 안내를 지어내지 않고 서버가 준 까닭을 쓴다", () => {
    for (const unknown of [task({ category: "발주·상품" }), task({ category: "클레임" }), task({ dueAt: null })]) expect(deadlineReason(unknown, now)).toEqual({ text: "서버가 준 까닭", timed: false });
  });
  it("이름은 배지와 1대1인 종류만 배지 이름이고 나머지는 묶음 이름이다", () => {
    const name = (group: string | undefined, taskKind?: string) => taskName(task({ group, taskKind }));
    expect(name("shipping_deadline")).toBe("발송 마감 임박");
    expect(name("shipping_deadline", "supplier_item_name_missing")).toBe("발송 마감 임박");
    expect(name("stock_claim", "inventory_out_of_stock")).toBe("품절");
    expect(["inventory_low_stock", "inventory_discrepancy", "inventory_reconfirmation", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation"].map(kind => name("connection_inventory", kind)))
      .toEqual(["안전재고 부족", "재고 불일치", "재고 확인", "품목명 없음", "거래처 상품 연결 끊김", "거래처 상품 바뀜"]);
    expect([name("connection_inventory", "order_preparation"), name("connection_inventory", "mapping_missing_fields"), name("stock_claim"), name("other"), name(undefined), name("새 묶음", "새 종류")])
      .toEqual(["연결 · 안전재고 확인", "연결 · 안전재고 확인", "품절 · 취소·반품", "그 밖에 확인할 일", "그 밖에 확인할 일", "그 밖에 확인할 일"]);
  });
  it("시각 없는 까닭의 아이콘은 처리하는 메뉴다", () => {
    expect([taskMenu(task({})), taskMenu(task({ taskKind: "inventory_low_stock" })), taskMenu(task({ taskKind: "supplier_item_name_missing" }))]).toEqual(["sales", "inventory", "products"]);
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
  it("그 상품이 든 일만 고르고 여러 상품에 걸친 일은 넣고 보낼 발주는 뺀다", () => {
    const other = { productId: "p2", productName: "사과", salesOptionId: null, optionName: null };
    const check: TaskCheck = { asOf: "2026-12-24T05:20:00Z", complete: true, items: [task({ id: "mine" }), task({ id: "shared", products: [other, ...task({}).products] }),
      task({ id: "other", products: [other] }), task({ id: "dispatch", group: "pending_dispatch" })] };
    expect(tasksOf(check, "p1").map(row => row.id)).toEqual(["mine", "shared"]);
  });
});
