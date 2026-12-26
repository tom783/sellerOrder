import { describe, expect, it } from "vitest";
import { commandSchema } from "@sellerorder/contracts";
import type { components } from "./api.generated.ts";
import { homeTaskPageSchema, homeTaskRowPageSchema } from "./home-api.ts";
import { snapshot, taskPage } from "../../../../packages/server/test/fixtures/home-filter.ts";
import { checkedAt, observed, shipCheckTask, unlinkedOrderRow, unlinkedShipCheckTask, unsavedShipCheckTask } from "../../../../packages/server/test/fixtures/ship-check.ts";
import { asOf, known } from "../../../../packages/server/test/fixtures/work-read.ts";

type S = components["schemas"];
// T277-276: 발송 확인을 내는 서버가 먼저 켜져도 지금 홈이 목록을 거부하지 않는지 본다. API.md §24의 "호환" 표가 이 결과다.
describe("발송 확인을 모르는 지금 홈", () => {
  it("할 일 페이지는 발송 확인의 줄만 숨기고 나머지를 남긴다", () => {
    const before = taskPage("all"), added = [shipCheckTask, unlinkedShipCheckTask, unsavedShipCheckTask];
    const parsed = homeTaskPageSchema.parse({ ...before, items: [...added, ...before.items.slice(3)] } satisfies S["HomeTaskPage"]);
    expect(parsed.items.slice(0, 3)).toEqual(added.map(task => ({ id: task.id, unsupported: true })));
    expect(parsed.items.slice(3)).toEqual(homeTaskPageSchema.parse(before).items.slice(3));
  });
  it("송장 반영 확인에 다른 송장이 함께 와도 그 할 일을 그대로 읽는다", () => {
    const before = taskPage("all"), shipment = { carrierCode: "CJ대한통운", trackingNumber: "9", receivedAt: checkedAt, uploadedAt: checkedAt, shipmentRevision: 1, orderRevision: 1 };
    const task = (extra: object) => ({ ...shipCheckTask, id: "task-apply", processingAction: "tracking_apply_confirmation", taskKind: undefined, dueAt: null, deadline: null, badgeKind: "tracking_apply_check", detail: { orderNumber: "1", shipment: { ...shipment, ...extra } } }) as S["HomeTask"];
    const read = (value: S["HomeTask"]) => homeTaskPageSchema.parse({ ...before, items: [value, ...before.items.slice(1)] }).items[0];
    const seen = read(task({ observedMarketplaceTracking: { state: "different", tracking: observed, checkedAt } }));
    expect(seen).toMatchObject({ id: "task-apply", unsupported: false });
    expect(seen).toEqual(read(task({})));
  });
  it("줄 페이지는 연결되지 않은 줄만 숨기고 상품 줄은 배지만 뺀다", () => {
    const row: S["HomeTaskRow"] = { id: "p1", kind: "product", group: "other", displayName: "사과", representativeProductId: "p1", productCount: 1, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null, badge: { kind: "ship_check", multipleKinds: false, deadline: null } };
    const page: S["HomeTaskRowPage"] = { items: [row, unlinkedOrderRow], asOf, nextCursor: null, hasMore: false, snapshot, view: "rows", filter: "all", coverage: "complete", total: known(3), groupCounts: { other: known(3) }, dispatchFold: null };
    const parsed = homeTaskRowPageSchema.parse(page);
    expect(parsed.items).toMatchObject([{ id: "p1", unsupported: false, badge: null }, { id: unlinkedOrderRow.id, unsupported: true }]);
    expect(parsed.unsupported).toBe(true);
    expect(parsed.groupCounts).toMatchObject({ other: known(3) });
  });
  it("공용 Command가 발송 확인의 결과를 받고 어긋난 결과는 거부한다", () => {
    const command = { id: "c", state: "succeeded", resourceId: "order-1", jobIds: [], acceptedAt: checkedAt, completedAt: checkedAt, errors: [] };
    expect(commandSchema.parse({ ...command, shipCheck: { result: "answered_shipped", checkedAt } }).shipCheck).toEqual({ result: "answered_shipped", checkedAt });
    expect(commandSchema.safeParse({ ...command, shipCheck: { result: "unconfirmed", checkedAt: null } }).success).toBe(false);
  });
});
