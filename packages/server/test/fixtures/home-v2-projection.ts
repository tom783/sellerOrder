import { deepStrictEqual } from "node:assert/strict";
import type { parse } from "yaml";
import { withoutClaimFollowup } from "./claim-followup-projection.ts";
import { withoutMappingLine } from "./mapping-line-projection.ts";
import { withoutQuantityUnit } from "./quantity-unit-projection.ts";
import { withoutMarketplaceDispatch } from "./marketplace-dispatch-projection.ts";
import { withoutShipCheck } from "./ship-check-projection.ts";

type Clause = Record<string, unknown>;
const guard = "x-home-v2-guard";
/** 이 작업이 더한 선택 필드. 여기에 없는 필드가 생기면 이전 계약의 해시 시험이 실패한다. */
export const homeV2Fields: Record<string, readonly string[]> = {
  HomeTask: ["deadline", "badgeKind", "claim", "orderedAt", "salesChannels", "listing", "detail"],
  HomeTaskRow: ["badge", "listing", "supplierTask"],
  HomeTaskProduct: ["orderCount"],
  HomeTaskPage: ["selfShipCarrierCode"],
  HomeSummary: ["nearestDeadline", "taskGroupCounts"],
  HomeDispatchPage: ["excludedOrders", "nextDispatch"],
  HomeProductSalesRow: ["salesOptionCount", "salesChannels"],
  Command: ["marketplaceCheck"],
};
export const homeV2Guards: Record<string, number> = { HomeTask: 78, HomeTaskRow: 13, HomeSummary: 2, Command: 3, Problem: 1 };
const schemas = ["HomeTaskBadgeKind", "HomeTaskDeadline", "HomeTaskClaim", "HomeTaskBadge", "HomeSalesChannel", "HomeTaskListing", "HomeTaskSupplier", "HomeTaskSupplierAnswer",
  "HomeTaskInspection", "HomeTaskDetail", "HomeNearestDeadline", "HomeExcludedReason", "HomeExcludedOrderRow", "HomeExcludedOrders", "MarketplaceCheck",
  // T277-251 할 일 상세
  "HomeTaskClaimKind", "HomeTaskShipment", "HomeTaskTrackingIssue", "HomeTaskTextChange", "HomeTaskConnectionCheck", "HomeTaskSupplyLink", "OrderTemplateValuesInput", "OrderTemplateValuesConflict", "OrderTemplateValuesResult",
  "HomeTaskSalesChannelConnectionIssue"];

/** 메뉴의 홈 수를 getHomeSummary에서 읽는다고 고친 설명 두 곳만 이전 문구로 되돌린다(T277-229). */
export function previousMenuCount(name: string, schema: { properties: Record<string, { description: string }> }) {
  const field = { Dashboard: schema.properties.counts, DashboardCounts: schema.properties.urgent }[name];
  if (field) field.description = field.description
    .replace("예외 ID로 세는 seller 전체 집계. 메뉴의 홈 수와 홈 요약 띠는 이 값이 아니라 getHomeSummary를 쓴다.", "홈 세 수량과 모든 화면의 홈 배지가 함께 쓰는 seller 전체 집계.")
    .replace("읽을 때 판정하는 보낼 발주(예외로 저장하지 않는 것)는 넣지 않아 getHomeSummary의 urgent와 다를 수 있다. 메뉴의 홈 수와 홈 요약 띠는 getHomeSummary의 urgent를 쓴다.", "모든 화면 홈 배지와 홈이 이 값을 공유한다.");
}
/** T277-251의 추가분을 떼고 고친 곳을 이전 모양으로 되돌린다. 할 일 상세의 값은 withoutHomeV2가 스키마째 뗀다. */
function withoutTaskDetail(api: ReturnType<typeof parse>) {
  const all = api.components.schemas;
  // 재고 품절만 급해질 수 있게 풀었다(R390). 나머지 넷의 조건은 그대로다.
  const calm = (all.HomeTask.allOf as { if: { properties?: { taskKind?: { enum?: string[] } } }; then: { properties?: { urgent?: unknown; dueAt?: unknown } } }[])
    .filter(row => row.if.properties?.taskKind?.enum && row.then.properties?.urgent && row.then.properties.dueAt);
  deepStrictEqual(calm.map(row => row.if.properties!.taskKind!.enum), [["order_preparation", "inventory_low_stock", "inventory_discrepancy", "inventory_reconfirmation"]]);
  calm[0]!.if.properties!.taskKind!.enum!.splice(1, 0, "inventory_out_of_stock");
  for (const [name, field, guards] of [["OptionInventory", "hasOpenReplenishment", 2], ["InventoryLedgerEntry", "recountedAfterDispatch", 1]] as const) {
    deepStrictEqual(all[name].required.includes(field), false, `${name}.${field}는 선택 필드`);
    deepStrictEqual(typeof all[name].properties[field], "object", `${name}.${field}`);
    delete all[name].properties[field];
    const clauses = all[name].allOf as Clause[];
    deepStrictEqual(clauses.filter(row => row["x-task-detail-guard"]).length, guards, `${name}의 조건 수`);
    all[name].allOf = clauses.filter(row => !row["x-task-detail-guard"]);
  }
  delete api.paths["/orders/{orderItemId}/template-values"];
  api["x-screen-operations"]["SCR-01"] = api["x-screen-operations"]["SCR-01"].filter((name: string) => name !== "saveOrderTemplateValues");
  const handling = api.paths["/claims/{claimId}/return-handling"].post.requestBody.content["application/json"].schema;
  deepStrictEqual(handling.required, ["handledAt"]);
  handling.required.push("note");
  delete handling.properties.note.description;
  const shipment = api.paths["/orders/{orderItemId}/shipment-sync"].post;
  delete shipment["x-marketplace-check-contract"];
  shipment.description = shipment.description.replace(/ 송장 반영 확인의 "지금 확인"은 .*$/, "");
  // 같은 상품주문의 1분 제한을 세 operation이 합쳐 센다고 적은 문장만 되돌린다.
  const claimSync = Object.values(api.paths as Record<string, Record<string, { operationId?: string; "x-guard": string }>>).flatMap(path => Object.values(path)).find(row => row?.operationId === "syncClaim")!;
  const shared = "syncClaim, syncOrder, requestShipmentSync의 action=recheck를 합쳐 세고 429 CLAIM_REFRESH_COOLDOWN+retryAfterSeconds+Retry-After. ";
  for (const [row, now, before] of [[shipment, `action=recheck의 같은 상품주문 60초 하한은 ${shared}`, ""], [claimSync, `같은 상품주문 60초 하한은 ${shared}`, "같은 상품주문 60초 하한은 429 CLAIM_REFRESH_COOLDOWN+Retry-After. "]] as const) {
    deepStrictEqual(row["x-guard"].split(now).length, 2, "합친 1분 제한");
    row["x-guard"] = row["x-guard"].replace(now, before);
  }
}
/** R538에서 승인한 응답 확장만 떼고 이전 상태와 제약을 대조한다. */
function withoutClosedHomeTasks(api: ReturnType<typeof parse>) {
  const { HomeTask: task, HomeTaskRow: row, HomeTaskClosedState: closed } = api.components.schemas;
  const values = ["해결됨", "자동해소됨"];
  deepStrictEqual(closed.type, "string");
  deepStrictEqual(closed.enum, values);
  const ref = "#/components/schemas/HomeTaskClosedState";
  deepStrictEqual(row.required.includes("state"), false);
  deepStrictEqual(row.properties.state.$ref, ref);
  delete row.properties.state;
  delete api.components.schemas.HomeTaskClosedState;

  deepStrictEqual(task.properties.state.enum.splice(-2), values);
  delete task.properties.state.description;
  const actionGuard = task.allOf.findIndex((clause: { if: { properties?: { state?: { $ref?: string } } } }) => clause.if.properties?.state?.$ref === ref);
  deepStrictEqual(task.allOf[actionGuard], { if: { required: ["state"], properties: { state: { $ref: ref } } }, then: { properties: { actions: { maxItems: 0 } } } });
  task.allOf.splice(actionGuard, 1);
  const states = task.allOf.flatMap((clause: { then?: { properties?: { state?: { enum?: string[]; const?: string } } } }) => {
    const properties = clause.then?.properties;
    return properties?.state?.enum ? [properties] : [];
  });
  deepStrictEqual(states.length, 5);
  for (const properties of states) {
    const states = properties.state.enum;
    deepStrictEqual(states.splice(-2), values);
    if (states.length === 1) properties.state = { const: states[0] };
  }
  const operation = api.paths["/home/tasks"].get;
  const description = " R538에 따라 이어 읽는 처리 줄과 표시줄은 현재 종료 상태를 표시하되 최초 집합·순서·묶음·건수를 유지한다. 종료 줄은 처리할 수 없다.";
  deepStrictEqual(operation.description.endsWith(description), true);
  operation.description = operation.description.slice(0, -description.length);
}

/** T277-227과 T277-251의 추가분만 확인하고 뗀 계약. 나머지는 이전 기준과 계속 대조한다. 현재 모양은 home-v2.contract.test.ts가 검증한다. */
export function withoutHomeV2(source: ReturnType<typeof parse>) {
  const api = structuredClone(source), all = api.components.schemas;
  // T277-284의 선택 상세 필드에만 적용되는 제약을 떼고 기존 상태 제약을 검증한다.
  const taskClauses = all.HomeTask.allOf as (Clause & { if?: { properties?: { detail?: { required?: string[] } } } })[];
  const detailGuards = taskClauses.filter(clause => clause["x-t277-284-guard"] === true);
  deepStrictEqual(detailGuards.map(clause => clause.if?.properties?.detail?.required), [
    ["marketplaceOrderUrl"], ["marketplaceProcessingReason"], ["cancelReplacementRecovery"], ["salesChannelConnectionIssue"],
  ]);
  deepStrictEqual(all.HomeTaskDetail.required, undefined);
  all.HomeTask.allOf = taskClauses.filter(clause => !detailGuards.includes(clause));
  withoutClosedHomeTasks(api);
  // T277-357의 다섯 값과 표시 자료만 떼고 이전 BatchLine 계약을 대조한다.
  const exclusionReason = all.BatchLine.properties.exclusionReason;
  deepStrictEqual(exclusionReason.anyOf[0].enum.splice(-5), ["RECHECK_FAILED", "MARKETPLACE_SHIPPED", "SUPPLY_CONNECTION_REMOVED", "SUPPLY_PRODUCT_CHANGED", "SUPPLY_OUT_OF_STOCK"]);
  delete exclusionReason["x-t277-357-exclusion-reasons"];
  withoutQuantityUnit(api);
  withoutMappingLine(api);
  withoutShipCheck(api);
  withoutClaimFollowup(api);
  withoutMarketplaceDispatch(api);
  delete api["x-home-v2-contract"];
  withoutTaskDetail(api);
  for (const name of schemas) { deepStrictEqual(typeof all[name], "object", name); delete all[name]; }
  for (const [name, fields] of Object.entries(homeV2Fields)) for (const field of fields) {
    deepStrictEqual(all[name].required.includes(field), false, `${name}.${field}는 선택 필드`);
    deepStrictEqual(typeof all[name].properties[field], "object", `${name}.${field}`);
    delete all[name].properties[field];
  }
  for (const [name, count] of Object.entries(homeV2Guards)) {
    const clauses = all[name].allOf as Clause[];
    deepStrictEqual(clauses.filter(row => row[guard]).length, count, `${name}의 조건 수`);
    all[name].allOf = clauses.filter(row => !row[guard]);
  }
  deepStrictEqual(all.Command.allOf, []);
  delete all.Command.allOf;
  deepStrictEqual(all.HomeTask.properties.relation.enum.pop(), "unlinked_claim");
  deepStrictEqual(all.HomeTaskRow.properties.kind.enum.splice(-2), ["supplier", "unlinked_claim"]);
  delete all.HomeTaskRow.properties.kind.description;
  previousMenuCount("Dashboard", all.Dashboard);
  previousMenuCount("DashboardCounts", all.DashboardCounts);
  all.HomeProductSalesRow.description = all.HomeProductSalesRow.description.replace(/오너가 확정한 홈 v2의 .*$/, "옵션 수/판매처 열 등 기획의 제안 표를 필수 화면으로 만들지 않는다.");
  api["x-home-product-sales-contract"].state = api["x-home-product-sales-contract"].state.replace("옵션 수와 판매처 열은 확정 홈 v2에 따라 선택 필드로 줌(T277-227).", "표현 방식은 기획의 제안 표를 필수 화면으로 승격하지 않음.");
  const retry = api.components.responses.Error429.headers["Retry-After"];
  retry.description = retry.description.replace(" CLAIM_REFRESH_COOLDOWN이면 본문 retryAfterSeconds와 같은 1 이상의 값이다.", "");
  // 공급처 연락처는 저장할 자리가 생겨 까닭의 설명만 고쳤다(R390). 응답 모양은 그대로다.
  const manual = api.paths["/claims/{claimId}/manual-message"].get;
  manual.description = manual.description.replace("공급처 연락처는 저장할 자리(supplier_contacts)가 있지만 암호화와 읽는 worker(T277-63)가 아직 없어 null과 이유를 반환한다.", "공급처 연락처 저장은 T277-63 보류로 제공할 수 없어 null과 이유를 반환한다.");
  // 판매처 "지금 확인"(R380): 새 operation을 떼고 syncClaim의 판 헤더를 이전 모양으로 되돌린다.
  delete api.paths["/orders/{orderItemId}/sync"];
  api["x-screen-operations"]["SCR-01"] = api["x-screen-operations"]["SCR-01"].filter((name: string) => name !== "syncOrder");
  const sync = api.paths["/claims/{claimId}/sync"].post;
  delete sync["x-marketplace-check-contract"];
  delete sync["x-db-status"];
  sync.description = sync.description.replace(" 60초 하한은 syncOrder, requestShipmentSync의 action=recheck와 합쳐 상품주문마다 Command.acceptedAt부터 세고 결과와 상관없다. 결과는 Command.marketplaceCheck로 준다.", "");
  sync["x-cas-contract"] = "X-Expected-Revision, JSON 배열은 행별 expectedRevision. 단순 root/state 판이며 HTTP ETag 아님. 재인가 뒤 기존 receipt가 CAS보다 먼저, 최초 누락428/충돌412.";
  sync.parameters.push({ $ref: "#/components/parameters/ExpectedRevision" });
  const insert = (target: Record<string, unknown>, after: string, key: string, value: unknown) =>
    Object.fromEntries(Object.entries(target).flatMap(entry => entry[0] === after ? [entry, [key, value]] : [entry]));
  sync.responses = insert(insert(sync.responses, "410", "412", { $ref: "#/components/responses/Error412" }), "422", "428", { $ref: "#/components/responses/Error428" });
  sync["x-error-codes"] = insert(insert(sync["x-error-codes"], "410", "412", ["VERSION_CONFLICT"]), "422", "428", ["PRECONDITION_REQUIRED"]);
  return api;
}
