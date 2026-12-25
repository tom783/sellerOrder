import { describe, expect, it } from "vitest";
import type { components } from "./api.generated.ts";
import { homeTaskPageSchema } from "./home-api.ts";
import { taskPage } from "../../../../packages/server/test/fixtures/home-filter.ts";

// T277-241: 새 값을 내는 서버가 먼저 켜져도 지금 홈이 할 일 페이지를 거부하지 않는지 본다.
describe("판매처에서 이미 발송된 주문의 새 값", () => {
  it("할 일의 송장 출처가 와도 페이지를 그대로 읽는다", () => {
    const before = taskPage("all"), shipment = { carrierCode: "CJ", trackingNumber: "1", receivedAt: before.asOf, shipmentRevision: 1, orderRevision: 1, source: "marketplace" } satisfies components["schemas"]["HomeTaskShipment"];
    const page: components["schemas"]["HomeTaskPage"] = { ...before, items: before.items.map((task, index) => index ? task : { ...task, detail: { shipment, marketplaceDispatched: true } }) };
    const parsed = homeTaskPageSchema.parse(page);
    // 상세가 읽는 값(T277-257)만 남고 나머지는 버린다.
    const same = homeTaskPageSchema.parse(before);
    expect(parsed).toEqual({ ...same, items: same.items.map((task, index) => index ? task : { ...task, detail: { shipment: { carrierCode: "CJ", trackingNumber: "1", receivedAt: before.asOf, source: "marketplace" }, marketplaceDispatched: true } }) });
    expect(parsed.items[0]).toMatchObject({ id: before.items[0]!.id, unsupported: false });
  });
});
