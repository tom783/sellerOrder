import { describe, expect, it } from "vitest";
import { HomeReadModel, type HomeDispatchFact, type HomeReadInput } from "./home-read-model.ts";

const asOf = "2026-12-24T00:00:00Z";
const fact = (id: string, patch: Partial<HomeDispatchFact["batch"]> = {}, route = "trade_link", mode = "manual"): HomeDispatchFact => ({
  route, mode,
  batch: { id, supplierId: "supplier", supplierName: "공급처", scheduledAt: "2026-12-23T15:00:00Z", state: "검토대기", channel: "trade_link",
    lines: [{ orderItemId: id, productId: `p-${id}`, salesOptionId: null, productName: id, optionName: "", quantity: 4, included: true, exclusionReason: null, revision: 1 }],
    deliveredAt: null, ...patch },
  orders: [{ id, productId: `p-${id}`, included: true, moved: false }],
});
const input = (dispatches: HomeDispatchFact[]): HomeReadInput => ({ snapshot: "snapshot", asOf, taskCoverage: "complete", dispatchCoverage: "complete", taskAsOf: asOf, dispatchAsOf: asOf,
  taskStale: false, dispatchStale: false, connectionSummary: { totalCount: 0, snapshot: "connection", asOf }, tasks: [], dispatches });
describe("보낼 발주 스냅샷 집계", () => {
  it("한국 날짜·경로·실제 전달일로 차수와 상품주문을 구분한다", () => {
    const cases = [fact("today"), fact("overdue", { scheduledAt: "2026-12-23T14:59:59Z" }), fact("auto", {}, "trade_link", "automatic"),
      fact("manual", {}, "manual"), fact("self", {}, "self"), fact("canceled", { state: "취소됨" }),
      fact("unknown", {}, "unknown"), fact("future", { scheduledAt: "2026-12-24T15:00:00Z" }),
      fact("retry", { state: "전달실패", deliveredAt: "2026-12-23T14:59:59Z" }),
      fact("sent", { state: "전달됨", deliveredAt: "2026-12-23T15:00:00Z" })];
    const result = new HomeReadModel(input(cases)).summary().pendingDispatch;
    expect(result).toMatchObject({ state: "known", pendingBatchCount: 4, pendingOrderCount: 4, overdueBatchCount: 1,
      automaticBatchCount: 1, automaticOrderCount: 1, sentTodayOrderCount: 1, sendButtonBatchCount: 3, unknownRouteBatchCount: 1 });
  });
  it("DB 24.6의 모든 상태·경로·방식 표를 검증한다", () => {
    const waiting = ["차수열림", "전송전확인", "검토대기"] as const;
    const sending = ["전송중", "사람확인대기", "판매자발송대기", "방확인대기"] as const;
    const sent = ["전달됨", "무응답", "확인완료", "링크잠김", "링크만료"] as const;
    for (const route of ["trade_link", "manual", "self", "unknown"] as const) for (const mode of ["automatic", "review", "other"] as const) {
      for (const state of waiting) {
        const expected = route === "self" ? undefined : route === "unknown" ? "unknown_route" : route === "trade_link" && mode === "automatic" ? "automatic" : "today";
        expect(new HomeReadModel(input([fact(state, { state }, route, mode)])).dispatches[0]?.row.group, `${state}/${route}/${mode}`).toBe(expected);
      }
      const failed = route === "self" ? undefined : route === "unknown" ? "unknown_route" : "today";
      expect(new HomeReadModel(input([fact("failed", { state: "전달실패" }, route, mode)])).dispatches[0]?.row.group, `전달실패/${route}/${mode}`).toBe(failed);
      for (const state of sending) {
        expect(new HomeReadModel(input([fact(state, { state }, route, mode)])).dispatches[0]?.row.group, `${state}/${route}/${mode}`).toBe(route === "unknown" ? "unknown_route" : undefined);
      }
      for (const state of sent) {
        const result = new HomeReadModel(input([fact(state, { state, deliveredAt: asOf }, route, mode)]));
        expect(result.dispatches[0]?.row.group, `${state}/${route}/${mode}`).toBe(route === "self" ? undefined : "sent_today");
        expect(result.summary().pendingDispatch.sentTodayOrderCount).toBe(route === "self" ? 0 : 1);
        expect(result.summary().pendingDispatch.unknownRouteBatchCount).toBe(0);
      }
      expect(new HomeReadModel(input([fact("canceled", { state: "취소됨" }, route, mode)])).dispatches).toEqual([]);
    }
  });
  it("같은 상품의 여러 옵션을 한 줄로 합하고 네 상품은 두 줄과 나머지로 줄인다", () => {
    const batch = fact("batch");
    const orders = ["a1", "a2", "b", "c", "d", "excluded"].map(id => ({ id, productId: id.startsWith("a") ? "a" : id, included: id !== "excluded", moved: false }));
    batch.orders = orders;
    batch.batch.lines = orders.map(order => ({ orderItemId: order.id, productId: order.productId, salesOptionId: order.id, productName: order.productId,
      optionName: order.id, quantity: 7, included: order.included, exclusionReason: null, revision: 1 }));
    const row = new HomeReadModel(input([batch])).dispatches[0]!.row;
    expect(row.includedOrderCount).toBe(5);
    expect(row.productPreview).toEqual({ products: [{ productId: "a", name: "a", orderCount: 2 }, { productId: "b", name: "b", orderCount: 1 }], remainingProductCount: 2, remainingOrderCount: 2 });
    batch.orders = orders.filter(order => order.productId !== "d");
    expect(new HomeReadModel(input([batch])).dispatches[0]!.row.productPreview).toEqual({ products: [{ productId: "a", name: "a", orderCount: 2 },
      { productId: "b", name: "b", orderCount: 1 }, { productId: "c", name: "c", orderCount: 1 }], remainingProductCount: 0, remainingOrderCount: 0 });
  });
  it("확인할 수 없는 집계는 예전 값이나 0을 주지 않는다", () => {
    const source = { ...input([fact("p")]), dispatchCoverage: "partial" as const };
    expect(new HomeReadModel(source).summary().pendingDispatch).toMatchObject({ state: "uncollected", pendingBatchCount: null, pendingOrderCount: null });
    const automatic = fact("unknown-product", {}, "trade_link", "automatic");
    automatic.orders = [{ id: "unknown-product", productId: null, included: true, moved: false }];
    expect(new HomeReadModel(input([automatic])).summary().pendingDispatch).toMatchObject({ state: "uncollected", automaticOrderCount: null });
  });
});
