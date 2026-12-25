import { deepStrictEqual } from "node:assert/strict";
import type { parse } from "yaml";

type Clause = Record<string, unknown>;
const guard = "x-ship-check-guard", kind = "ship_check";
export const shipCheckOperations = ["answerShipCheck", "refetchOrderRecipient"];
export const shipCheckSchemas = ["SupplierDidNotShipDeduction", "SupplierDidNotShipPayoutChanged", "ObservedTracking", "MarketplaceTrackingObservation", "ShipCheckStatus", "HomeTaskShipCheck", "ShipCheckClosure",
  "ShipCheckAnswer", "ShipCheckNext", "ShipCheckResult", "ShipCheckConflict", "ShipCheckAlreadyOrdered", "RecipientRefetchConflict"];
/** 기존 스키마에 더한 선택 필드. 여기에 없는 필드가 생기면 이전 계약의 해시 시험이 실패한다. */
export const shipCheckFields: Record<string, readonly string[]> = {
  OrderItem: ["shipCheck", "closedByShipCheck"], InventoryLedgerEntry: ["reversalReason"], Command: ["shipCheck"], SupplierDidNotShip: ["deduction"],
  HomeTaskDetail: ["shipCheck"], HomeTaskShipment: ["observedMarketplaceTracking"], MarketplaceCheck: ["observedMarketplaceTracking"],
};
/** 기존 스키마에 더한 조건의 수. x-home-v2-guard 안의 목록은 withoutHomeV2가 통째로 뗀다. */
export const shipCheckGuards: Record<string, number> = { OrderItem: 3, InventoryLedgerEntry: 1, Command: 3, SupplierDidNotShip: 1, Exception: 1, HomeTask: 8, HomeTaskRow: 1 };
export const handoffFields = ["heldReplacementOrderCount", "shipCheckOrderCount", "removedByAnswer"];
export const exclusionReasons = ["SHIP_CHECK_REQUIRED", "RECIPIENT_UNAVAILABLE"];
// 기존 글에 더하거나 고친 문장만 이전 문구로 되돌린다.
const exclusionNote = " SHIP_CHECK_REQUIRED는 이미 보냈는지 확인해야 하는 주문, RECIPIENT_UNAVAILABLE은 받는 사람 정보를 가져오지 못했거나 가져오는 중인 주문이다(T277-276). 홈의 빠진 까닭 ship_check, recipient_unavailable과 같은 사실이다.";
const exclusionStorage = "대응/파생. SHIP_CHECK_REQUIRED와 RECIPIENT_UNAVAILABLE의 저장은 T277-310";
const trackingNote = " 판매자가 \"이미 보냈어요\"라고 답해 끝난 주문은 발송을 확인한 것이 아니므로 confirmedAt이 null이다(T277-276).";
const exceptionNote = " ship_check(발송 확인)는 상품주문 하나가 원인이고(causeId) 상품이 연결되지 않은 주문에도 생긴다. dueAt과 urgentAt은 함께 있거나 함께 없다(x-ship-check-contract).";
const taskNote = " ship_check(발송 확인)는 상품주문 단위이고 상품이 연결되지 않은 주문에도 생긴다.";
const resolutionNote = " 멈춰야 할 재발송(TRN-RET-26)과 이미 보냈는지 확인할 주문(TRN-ORD-70, T277-276)도 같은 물음과 같은 답이다. 이미 보냈는지 확인할 주문은 already_delivered면 발주한 것으로 보고 발송 확인을 묻지 않으며, not_delivered면 새 파일에서 빼고 발주대기에 둔 채 \"발송 확인\"으로 묻는다.";
const decisionNow = "취소된 주문, 이미 발송된 주문, 멈춰야 할 재발송, 이미 보냈는지 확인할 주문이 하나라도 있으면 true다. 여럿이 함께 있어도", decisionBefore = "취소된 주문이나 이미 발송된 주문이 하나라도 있으면 true다. 둘 다 있어도";
const handoffNow = "취소된 주문, 판매처에서 이미 발송된 주문, 멈춰야 할 재발송, 이미 보냈는지 확인할 주문이 있으면 파일을 이미 전했는지 한 번만 묻는다(TRN-CAN-31, TRN-ORD-61, TRN-RET-26, TRN-ORD-70).", handoffBefore = "취소된 주문이나 판매처에서 이미 발송된 주문이 있으면 파일을 이미 전했는지 한 번만 묻는다(TRN-CAN-31, TRN-ORD-61).";

function replaceOnce(target: Record<string, unknown>, now: string, before: string) {
  deepStrictEqual((target.description as string).split(now).length, 2, now);
  target.description = (target.description as string).replace(now, before);
}

/** T277-276의 추가분만 확인하고 뗀 계약. 현재 모양은 ship-check.contract.test.ts가 검증한다. */
export function withoutShipCheck(api: ReturnType<typeof parse>) {
  const all = api.components.schemas;
  deepStrictEqual(typeof api["x-ship-check-contract"], "object");
  delete api["x-ship-check-contract"];
  for (const path of ["/orders/{orderItemId}/ship-check", "/orders/{orderItemId}/recipient-refetch"]) { deepStrictEqual(typeof api.paths[path], "object", path); delete api.paths[path]; }
  for (const screen of ["SCR-01", "SCR-02"]) api["x-screen-operations"][screen] = api["x-screen-operations"][screen].filter((name: string) => !shipCheckOperations.includes(name));
  for (const name of shipCheckSchemas) { deepStrictEqual(typeof all[name], "object", name); delete all[name]; }
  for (const [name, fields] of Object.entries(shipCheckFields)) for (const field of fields) {
    deepStrictEqual((all[name].required ?? []).includes(field), false, `${name}.${field}는 선택 필드`);
    deepStrictEqual(typeof all[name].properties[field], "object", `${name}.${field}`);
    delete all[name].properties[field];
  }
  for (const [name, count] of Object.entries(shipCheckGuards)) {
    const clauses = all[name].allOf as Clause[];
    deepStrictEqual(clauses.filter(row => row[guard]).length, count, `${name}의 조건 수`);
    all[name].allOf = clauses.filter(row => !row[guard]);
  }
  replaceOnce(all.Tracking, trackingNote, "");
  replaceOnce(all.Exception.properties.kind, exceptionNote, "");
  const task = all.HomeTask.properties;
  deepStrictEqual(task.taskKind.enum.pop(), kind);
  replaceOnce(task.taskKind, taskNote, "");
  deepStrictEqual(task.relation.enum.pop(), "unlinked_order");
  deepStrictEqual(all.HomeTaskRow.properties.kind.enum.pop(), "unlinked_order");
  // 발주서 줄의 까닭: 홈의 빠진 까닭 둘과 같은 값을 더했다.
  const excluded = all.BatchLine.properties.exclusionReason;
  deepStrictEqual(excluded.anyOf[0].enum.splice(-2), exclusionReasons);
  replaceOnce(excluded, exclusionNote, "");
  deepStrictEqual(excluded["x-db-status"], exclusionStorage);
  excluded["x-db-status"] = "대응/파생";
  // 받은 파일의 물음: 수 둘과 뺀 수를 더하고 물음의 까닭을 넓혔다.
  const handoff = all.Batch.properties.manualHandoff;
  for (const field of handoffFields) { deepStrictEqual(handoff.required.includes(field), false, field); deepStrictEqual(typeof handoff.properties[field], "object", field); delete handoff.properties[field]; }
  deepStrictEqual(handoff.allOf.splice(-2).map((row: { if: Clause }) => Object.keys(row.if)), [["anyOf"], ["required"]]);
  deepStrictEqual(handoff.allOf[1].then.anyOf.splice(-2).map((row: { required: string[] }) => row.required[0]), handoffFields.slice(0, 2));
  replaceOnce(handoff, handoffNow, handoffBefore);
  replaceOnce(handoff.properties.requiresDecision, decisionNow, decisionBefore);
  replaceOnce(api.paths["/batches/{batchId}/handoff-resolution"].post, resolutionNote, "");
  const shipped = api["x-manual-handoff-contract"];
  for (const key of ["heldReplacement", "shipCheck"]) { deepStrictEqual(typeof shipped[key], "object", key); delete shipped[key]; }
  return api;
}
