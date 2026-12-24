import { expect, it } from "vitest";
import { HomeReadModel, type HomeDispatchFact, type HomeReadInput } from "./home-read-model.ts";

const asOf = "2026-12-24T06:00:00Z";

it("상품별 보낼 발주에 밀린 것과 자동 발주만 포함하고 종료·이월·보낸 주문을 제외한다", () => {
  const batch = (id: string, scheduledAt: string, mode: string, orders: HomeDispatchFact["orders"], state: HomeDispatchFact["batch"]["state"] = "검토대기"): HomeDispatchFact => ({
    mode, route: "trade_link", orders,
    batch: { id, supplierId: "supplier", supplierName: "공급처", scheduledAt, state, channel: "trade_link", deliveredAt: state === "전달됨" ? asOf : null },
  });
  const order = (id: string, productId: string, included = true, moved = false) => ({ id, productId, productName: productId, included, moved });
  const input: HomeReadInput = {
    snapshot: "snapshot", asOf, taskCoverage: "complete", dispatchCoverage: "complete", taskAsOf: asOf, dispatchAsOf: asOf,
    taskStale: false, dispatchStale: false, connectionSummary: { totalCount: 0, snapshot: "connection", asOf }, tasks: [],
    dispatches: [
      batch("overdue", "2026-12-20T07:00:00Z", "review", [order("old", "archived"), order("other", "other"), order("excluded", "archived", false), order("moved", "archived", true, true)]),
      batch("automatic", "2026-12-24T07:00:00Z", "automatic", [order("auto", "archived")]),
      batch("future", "2026-12-25T07:00:00Z", "review", [order("future-order", "archived")]),
      batch("sent", "2026-12-24T05:00:00Z", "review", [order("sent-order", "archived")], "전달됨"),
      batch("other-product", "2026-12-24T07:00:00Z", "review", [order("other-only", "other")]),
    ],
  };
  const model = new HomeReadModel(input);
  const selected = model.dispatches.filter(dispatch => ["overdue", "today", "automatic"].includes(dispatch.row.group))
    .flatMap(dispatch => dispatch.orders.filter(item => item.productId === "archived").map(item => [dispatch.row.id, item.id]));
  expect(selected).toEqual([["overdue", "old"], ["automatic", "auto"]]);
  expect(model.productMembership("today_dispatch")).toEqual(new Set(["archived", "other"]));
  expect(model.dispatches.find(dispatch => dispatch.row.id === "automatic")?.row.productPreview).toBeNull();
});
