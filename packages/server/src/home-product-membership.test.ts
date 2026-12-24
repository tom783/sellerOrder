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

type AttributionCase = { name: string; scheduledAt: string; mode?: string; route?: string; state?: HomeDispatchFact["batch"]["state"]; deliveredAt?: string; pending: boolean; detail: boolean };
it.each<AttributionCase>([
  { name: "밀린 발주", scheduledAt: "2026-12-20T07:00:00Z", pending: true, detail: true },
  { name: "오늘 보낼 발주", scheduledAt: "2026-12-24T07:00:00Z", pending: true, detail: true },
  { name: "저절로 나갈 발주", scheduledAt: "2026-12-24T07:00:00Z", mode: "automatic", pending: true, detail: true },
  { name: "보내는 방법을 모르는 발주", scheduledAt: "2026-12-24T07:00:00Z", route: "unknown_legacy", pending: true, detail: true },
  { name: "오늘 보냈다가 다시 보내지 못한 발주", scheduledAt: "2026-12-24T05:00:00Z", state: "전달실패", deliveredAt: asOf, pending: true, detail: true },
  { name: "오늘 이미 보낸 발주", scheduledAt: "2026-12-24T05:00:00Z", state: "전달됨", deliveredAt: asOf, pending: false, detail: true },
  { name: "내일 이후 발주", scheduledAt: "2026-12-25T07:00:00Z", pending: false, detail: false },
])("$name: 상품을 모르는 주문이 있을 때 목록과 상세의 확인 범위를 따로 정한다", fact => {
  const dispatch: HomeDispatchFact = { mode: fact.mode ?? "review", route: fact.route ?? "trade_link", orders: [{ id: "order", productId: null, included: true, moved: false }],
    batch: { id: "batch", supplierId: "supplier", supplierName: "공급처", scheduledAt: fact.scheduledAt, state: fact.state ?? "검토대기", channel: "trade_link", deliveredAt: fact.deliveredAt ?? null } };
  const model = new HomeReadModel({ snapshot: "snapshot", asOf, taskCoverage: "complete", dispatchCoverage: "complete", taskAsOf: asOf, dispatchAsOf: asOf,
    taskStale: false, dispatchStale: false, connectionSummary: { totalCount: 0, snapshot: "connection", asOf }, tasks: [], dispatches: [dispatch] });
  expect(model.pendingAttributionIncomplete).toBe(fact.pending); expect(model.productAttributionIncomplete).toBe(fact.detail);
});
