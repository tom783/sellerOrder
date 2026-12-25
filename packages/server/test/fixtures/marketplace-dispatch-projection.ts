import { deepStrictEqual } from "node:assert/strict";
import type { parse } from "yaml";

const guard = "x-marketplace-dispatch-guard";
const added = ["MarketplaceClosure", "SupplierDidNotShip", "SupplierDidNotShipResult", "SupplierDidNotShipConflict", "TradeMarketplaceShippedPush", "PayoutMarketplaceTracking"];
/** 기존 스키마에 더한 선택 필드. 여기에 없는 필드가 생기면 이전 계약의 해시 시험이 실패한다. */
export const marketplaceDispatchFields: Record<string, readonly string[]> = {
  NormalizedOrder: ["carrierCode", "trackingNumber", "dispatchedAt"], RecipientView: ["notCollected"], OrderItem: ["closedByMarketplace"],
  PayoutLine: ["marketplaceTracking"], TradeOrderDetailLine: ["sellerShippedOnMarketplace"],
};
const guards: Record<string, number> = { NormalizedOrder: 1, RecipientView: 1, Tracking: 1, OrderItem: 4 };

/** T277-241의 추가분만 확인하고 뗀 계약. 현재 모양은 marketplace-dispatched.contract.test.ts가 검증한다. */
export function withoutMarketplaceDispatch(api: ReturnType<typeof parse>) {
  const all = api.components.schemas;
  delete api["x-marketplace-dispatched-contract"];
  delete api.paths["/orders/{orderItemId}/supplier-did-not-ship"];
  api["x-screen-operations"]["SCR-02"] = api["x-screen-operations"]["SCR-02"].filter((name: string) => name !== "markSupplierDidNotShip");
  for (const name of added) { deepStrictEqual(typeof all[name], "object", name); delete all[name]; }
  for (const [name, fields] of Object.entries(marketplaceDispatchFields)) for (const field of fields) {
    deepStrictEqual(all[name].required.includes(field), false, `${name}.${field}는 선택 필드`);
    deepStrictEqual(typeof all[name].properties[field], "object", `${name}.${field}`);
    delete all[name].properties[field];
  }
  for (const [name, count] of Object.entries(guards)) {
    const clauses = all[name].allOf as Record<string, unknown>[];
    deepStrictEqual(clauses.filter(row => row[guard]).length, count, `${name}의 조건 수`);
    all[name].allOf = clauses.filter(row => !row[guard]);
    deepStrictEqual(all[name].allOf, []);
    delete all[name].allOf;
  }
  // 필수 여부는 그대로고 null만 더 받는다.
  deepStrictEqual(all.NormalizedOrder.required.includes("recipient"), true);
  deepStrictEqual(all.NormalizedOrder.properties.recipient.anyOf, [{ $ref: "#/components/schemas/Recipient" }, { type: "null" }]);
  all.NormalizedOrder.properties.recipient = { $ref: "#/components/schemas/Recipient" };
  const source = all.Tracking.properties.source;
  deepStrictEqual(source.enum.pop(), "marketplace");
  source["x-db-status"] = "대응/파생";
  delete source.description;
  // 송장을 싣는 다른 네 곳은 새 출처를 받지 않는다.
  const excluded = { required: ["source"], properties: { source: { const: "marketplace" } } };
  for (const node of [all.SupplierTrackingResultItem.properties.tracking, all.Claim.properties.collectionTracking.anyOf[0], all.PortalLine.properties.tracking.anyOf[0], all.PortalReturn.properties.collectionTracking.anyOf[0]]) {
    deepStrictEqual(node.not, excluded);
    delete node.not;
  }
  // 처음 읽을 때 끝난 주문이 올 수 없는 두 곳은 "가져오지 않음"을 받지 않는다.
  const notCollected = { required: ["notCollected"], properties: { notCollected: { const: true } } };
  for (const node of [all.PortalLine.properties.recipient, all.Intake.properties.recipient.anyOf[0]]) {
    deepStrictEqual(node.not, notCollected);
    delete node.not;
  }
  return api;
}
