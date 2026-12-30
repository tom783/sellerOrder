import { readFileSync } from "node:fs";
import { deepStrictEqual } from "node:assert/strict";
import type { parse } from "yaml";
import { withoutHomeV2 } from "./home-v2-projection.ts";

const prior = JSON.parse(readFileSync(new URL("./home-t277-116-prior.json", import.meta.url), "utf8"));
// PR #146 병합 커밋에서 고정한 승인 구조. 검사할 문서에서 기준을 만들지 않는다.
// 정당한 홈 계약 변경은 승인된 새 계약에서 home-t277-116-approved.json을 갱신하고,
// 기존 구조에 영향이 있으면 home-t277-116-prior.json과 listing-connection-retention-baseline.json의
// t277105ContractWithoutDescriptions 해시도 승인 범위와 대조해 갱신한다. 임의의 현 문서로 기준을 덮지 않는다.
const approved = JSON.parse(readFileSync(new URL("./home-t277-116-approved.json", import.meta.url), "utf8"));
const dispatchApproved = JSON.parse(readFileSync(new URL("./home-t277-122-approved.json", import.meta.url), "utf8"));
const dispatchBefore = JSON.parse(readFileSync(new URL("./home-t277-122-before.json", import.meta.url), "utf8"));

// 현재 문서의 승인된 홈 추가분만 투영한다. 이전 구조를 통째로 덮어쓰지 않는다.
export function projectHome116(current: ReturnType<typeof parse>) {
  const source = withoutHomeV2(current);
  const currentOperation = source.paths["/home/tasks"].get;
  // T277-392의 조건과 응답만 빼고 기존 계약을 대조한다.
  const selection = currentOperation.parameters.find(({ name }: { name?: string }) => name === "taskSelection");
  deepStrictEqual(selection?.required, false);
  deepStrictEqual(selection?.content, { "application/json": { schema: { $ref: "#/components/schemas/HomeTaskSelection" } } });
  deepStrictEqual(selection.description.includes("다른 판매자 또는 현재 열람할 수 없는 대상은 같은 형식의 미일치 대상과 구별하지 않는다."), true);
  deepStrictEqual(selection.description.includes("taskSelection 값을 화면 주소로 옮기지 않는다."), true);
  deepStrictEqual(selection.description.includes("쿼리의 taskSelection 값은 Referer·일반 요청 로그·추적·오류에 복제하지 않는다."), true);
  currentOperation.parameters = currentOperation.parameters.filter(({ name }: { name?: string }) => name !== "taskSelection");
  const filterContract = source["x-home-filter-contract"];
  deepStrictEqual(filterContract.cursorScope.includes("task filter/scope/category/productId/taskSelection"), true);
  filterContract.cursorScope = filterContract.cursorScope.replace("/productId/taskSelection", "/productId");
  const page = source.components.schemas.HomeTaskPage;
  deepStrictEqual(page.properties.taskSelection?.$ref, "#/components/schemas/HomeTaskSelection");
  deepStrictEqual(page.dependentSchemas?.taskSelection, { properties: { scope: { const: "all" }, productId: false } });
  delete page.properties.taskSelection;
  delete page.properties.supplierTask;
  delete page.dependentSchemas.taskSelection;
  delete source.components.schemas.HomeTaskSelection;
  page.allOf = page.allOf.filter((rule: { if?: { required?: string[] } }) => !rule.if?.required?.includes("taskSelection"));
  page.description = page.description.replace(" taskSelection도 적용한 전체 범위의 coverage와 total을 모든 쪽에 동일하게 반환한다.", "");
  currentOperation.responses["200"].description = currentOperation.responses["200"].description.replace(
    " taskSelection 조건을 적용한 모든 페이지에 HomeTaskPage.taskSelection이 있어야 한다.", "",
  );
  const restartSelection = " 홈 화면의 taskSelection 조회와 기존 전체 조회도 getHomeSummary로 새 homeSnapshot을 받은 뒤 첫 페이지부터 한 번만 자동 재조회한다.";
  const rejectDifferentSelection = " taskSelection이 다르거나 한쪽에만 있는 cursor는 INVALID_CURSOR다.";
  deepStrictEqual(currentOperation.responses["400"].description.includes(rejectDifferentSelection), true);
  deepStrictEqual(currentOperation.responses["400"].description.includes(restartSelection), true);
  deepStrictEqual(currentOperation.responses["410"].description.includes(restartSelection), true);
  currentOperation.responses["400"].description = currentOperation.responses["400"].description.replace(
    " 빈 값·중복 쿼리·정규화 후 중복 ID·잘못된 taskSelection·taskSelection 요청의 homeSnapshot 누락 또는 view=rows·scope=unrelated·productId와의 조합은 BAD_REQUEST다." + rejectDifferentSelection + restartSelection, "",
  );
  currentOperation.responses["410"].description = currentOperation.responses["410"].description.replace(restartSelection, "");

  // T277-380에서 추가한 상품 조건과 메뉴 읽기만 빼고 기존 계약을 대조한다.
  const productQuery = currentOperation.parameters.find(({ name }: { name?: string }) => name === "productId");
  deepStrictEqual(productQuery?.required, false);
  deepStrictEqual(productQuery?.schema, { type: "string", format: "uuid" });
  deepStrictEqual(productQuery.description.includes("별도 발주서 줄(pending_dispatch)"), true);
  deepStrictEqual(productQuery.description.includes("현재 홈의 homeSnapshot이 필수다"), true);
  deepStrictEqual(currentOperation.responses["404"]?.$ref, "#/components/responses/Error404");
  deepStrictEqual(currentOperation["x-error-codes"]["404"], ["NOT_FOUND"]);
  deepStrictEqual(currentOperation.responses["400"].description.includes("다른 상품(또는 상품 조건의 유무가 다름)을 포함한 홈·판매 snapshot/cursor 범위 불일치"), true);
  const menu = source.paths["/home/menu-summary"].get;
  deepStrictEqual(menu.responses["503"]?.$ref, "#/components/responses/Error503");
  deepStrictEqual(menu.description.includes("홈·연결 스냅숏과 cursor를 만들거나 갱신하지 않는다."), true);
  deepStrictEqual(filterContract.cursorScope.includes("task filter/scope/category/productId"), true);
  filterContract.cursorScope = filterContract.cursorScope.replace("task filter/scope/category/productId", "task filter/scope/category");
  deepStrictEqual(page.required.includes("productId"), false);
  deepStrictEqual(page.properties.productId?.format, "uuid");
  deepStrictEqual(page.dependentSchemas?.productId, { properties: { scope: { const: "all" } } });
  delete page.properties.productId;
  delete page.dependentSchemas.productId;
  if (Object.keys(page.dependentSchemas).length === 0) delete page.dependentSchemas;
  page.description = page.description.replace(
    " productId를 주면 상품 조건까지 적용한 뒤 total을 세고 페이지를 자른다. coverage와 total은 그 상품 상세의 요청 범위 전체에 대한 값이고 후속 페이지에도 같다. 미확인 근거가 그 범위에 영향을 줄 수 있으면 complete로 답하지 않는다.",
    "",
  );
  currentOperation.parameters = currentOperation.parameters.filter(({ name }: { name?: string }) => name !== "productId");
  currentOperation.description = currentOperation.description.replace(
    "q는 view=rows에서만, productId는 view=tasks(생략 포함)에서만 허용한다. 표시 기간은 받지 않는다.",
    "q는 view=rows에서만 허용하며 productId/표시 기간은 받지 않는다.",
  );
  delete currentOperation.responses["404"];
  delete currentOperation["x-error-codes"]["404"];
  currentOperation.responses["200"].description = currentOperation.responses["200"].description.replace(
    " 상품 조건을 적용한 모든 페이지에 HomeTaskPage.productId가 있어야 한다.", "",
  );
  const restartProduct = " 상품 조회는 getHomeSummary로 새 homeSnapshot을 받은 뒤 같은 상품의 첫 페이지부터 한 번만 자동 재조회한다.";
  deepStrictEqual(currentOperation.responses["400"].description.includes(restartProduct), true);
  deepStrictEqual(currentOperation.responses["410"].description.includes(restartProduct), true);
  currentOperation.responses["410"].description = currentOperation.responses["410"].description.replace(restartProduct, "");
  delete source.paths["/home/menu-summary"];
  delete source.components.schemas.HomeMenuSummary;
  source["x-screen-operations"]["SCR-01"] = source["x-screen-operations"]["SCR-01"].filter((name: string) => name !== "getHomeMenuSummary");
  // T277-179의 추가분만 독립적으로 확인하고 제거한 뒤 PR #213 원형을 계속 보호한다.
  const previous = structuredClone(source.components.schemas);
  const legacyNext = JSON.parse(readFileSync(new URL("./dispatch-next-legacy.json", import.meta.url), "utf8"));
  deepStrictEqual(legacyNext.source, "3851a4127ed8648b85058fbbcb1ec8d802e04240");
  deepStrictEqual(previous.NextDispatch.properties.state.enum, ["scheduled", "none", "unknown"]);
  deepStrictEqual(previous.NextDispatch.properties.reason.enum, ["no_enabled_time", "none_within_year"]);
  previous.NextDispatch = legacyNext.NextDispatch;
  deepStrictEqual(previous.Product.properties.supplierChangeResult.anyOf, [{ $ref: "#/components/schemas/DispatchSupplierChangeResult" }, { type: "null" }]);
  deepStrictEqual(previous.SalesOption.properties.supplierChangeResult.anyOf, [{ $ref: "#/components/schemas/DispatchSupplierChangeResult" }, { type: "null" }]);
  deepStrictEqual(previous.Product.properties.nextDispatch.description.includes("공급처 일정"), true);
  previous.Product.properties.nextDispatch.description = dispatchApproved.schemas.Product.properties.nextDispatch.description;
  deepStrictEqual(previous.Listing.properties.nextDispatchAt["x-db-source"].includes("공급처 일정"), true);
  previous.Listing.properties.nextDispatchAt = legacyNext.ListingNextDispatchAt;
  delete previous.Product.properties.supplierChangeResult;
  delete previous.SalesOption.properties.supplierChangeResult;
  deepStrictEqual(previous.Listing.properties.nextDispatch.$ref, "#/components/schemas/NextDispatch");
  delete previous.Listing.properties.nextDispatch;
  deepStrictEqual(previous.Listing.allOf.length, 2);
  delete previous.Listing.allOf;
  deepStrictEqual(previous.HomeSummary.properties.todoBreakdown.$ref, "#/components/schemas/HomeTodoBreakdown");
  deepStrictEqual(previous.HomeSummary.properties.remainingTodoBreakdown.$ref, "#/components/schemas/HomeTodoBreakdown");
  deepStrictEqual(previous.HomeSummary.dependentRequired, { todoBreakdown: ["remainingTodoBreakdown"], remainingTodoBreakdown: ["todoBreakdown"] });
  delete previous.HomeSummary.dependentRequired;
  delete previous.HomeSummary.properties.remainingTodoBreakdown;
  for (const clause of previous.HomeSummary.allOf) for (const branch of [clause.then, clause.else]) {
    if (branch?.properties?.todoBreakdown) {
      const expected = clause.then === branch ? "known" : "uncollected";
      for (const name of ["todoBreakdown", "remainingTodoBreakdown"]) for (const key of ["product", "dispatch", "connection"]) deepStrictEqual(branch.properties[name].properties[key].properties.state.const, expected);
      delete branch.properties.todoBreakdown; delete branch.properties.remainingTodoBreakdown;
    }
  }
  delete previous.HomeSummary.properties.todoBreakdown;
  deepStrictEqual(previous.HomeDispatchRow.properties.dispatchAttention, { $ref: "#/components/schemas/DispatchAttention" });
  delete previous.HomeDispatchRow.properties.dispatchAttention;
  deepStrictEqual(previous.HomeTask.properties.dispatchAttention, { $ref: "#/components/schemas/DispatchAttention" });
  delete previous.HomeTask.properties.dispatchAttention;
  const kinds = previous.HomeTask.properties.taskKind.enum as string[];
  // T277-146의 자체 출고 할 일만 확인하고 뗀다. 나머지 할 일 종류는 아래 기준으로 계속 대조한다.
  const selfShip = "self_ship_tracking_required", selfShipNote = ` ${selfShip}(직접 출고 · 송장 입력 필요)는 상품주문 단위다.`;
  deepStrictEqual(kinds.pop(), selfShip);
  deepStrictEqual(previous.HomeTask.properties.taskKind.description.endsWith(selfShipNote), true);
  previous.HomeTask.properties.taskKind.description = previous.HomeTask.properties.taskKind.description.slice(0, -selfShipNote.length);
  const selfShipGuards = previous.HomeTask.allOf.splice(0, 4);
  deepStrictEqual(selfShipGuards.map((item: Record<string, unknown>) => item["x-self-ship-guard"]), [true, true, true, true]);
  for (const item of selfShipGuards) deepStrictEqual((item.if.properties.taskKind ?? item.if.properties.processingAction).const, selfShip);
  deepStrictEqual(kinds.slice(-2), ["dispatch_after_due", "dispatch_time_missing"]);
  kinds.splice(-2);
  const additions = previous.HomeTask.allOf.splice(0, 2);
  deepStrictEqual(additions.map((item: { if: { properties: { taskKind: { const: string } } } }) => item.if.properties.taskKind.const), ["dispatch_after_due", "dispatch_time_missing"]);
  deepStrictEqual(additions[0].then.properties.urgent.const, true);
  deepStrictEqual(additions[0].then.properties.group.const, "shipping_deadline");
  deepStrictEqual(additions[0].then.properties.affectedCount.minimum, 1);
  deepStrictEqual(additions[0].then.properties.target.properties.kind.const, "batch");
  deepStrictEqual(additions[1].then.properties.affectedCount.minimum, 1);
  deepStrictEqual(additions[1].then.properties.target.properties.kind.const, "supplier");
  const targets = previous.HomeTaskTarget.properties.kind.enum as string[];
  deepStrictEqual(targets.pop(), "supplier");
  // 가림 변경으로 승인된 두 문장만 되돌려 기존 상품 목록 계약을 대조한다.
  const maskNote = "현재 인가와 활성·연결·수집 범위를 매 호출 재검사하고 범위 변경은400으로 차단한다. 받는 사람 정보의 가림 기한 도래나 물리 파기만으로 토큰이나 cursor가 무효가 되지 않는다.";
  deepStrictEqual(previous.ProductPage.description.includes(maskNote), true);
  previous.ProductPage.description = previous.ProductPage.description.replace(maskNote, "현재 인가·가림·활성·coverage를 매 호출 재검사하고 범위 변경은400으로 차단한다.");
  for (const name of Object.keys(dispatchApproved.schemas)) deepStrictEqual(previous[name], dispatchApproved.schemas[name], name);
  deepStrictEqual(source.components.schemas.Batch.properties.channel, dispatchApproved.channel);
  for (const [path, schema] of Object.entries(dispatchApproved.paths)) deepStrictEqual(source.paths[path].get, schema, path);
  deepStrictEqual(dispatchBefore.source, "1daf67dfdd2c79bb12392cc160add5928576d824");
  deepStrictEqual(currentOperation.summary, approved.summary);
  deepStrictEqual(currentOperation.description, approved.description);
  deepStrictEqual(currentOperation.parameters.filter((param: { name?: string }) => ["filter", "view", "q"].includes(param.name ?? "")), approved.parameters);
  deepStrictEqual(currentOperation.responses[200].content["application/json"].schema, approved.response);
  const api = structuredClone(source);
  api.components.schemas = previous;
  const schemas = api.components.schemas;
  deepStrictEqual(api["x-work-read-contract"].nextDispatch.schedule, "option_override_else_product_else_supplier");
  deepStrictEqual(api["x-work-read-contract"].nextDispatch.occurrence, "supplier_calendar_closed_days_common_function");
  api["x-work-read-contract"].nextDispatch.schedule = "option_override_else_product_default";
  api["x-work-read-contract"].nextDispatch.occurrence = "current_enabled_schedule_revision_scheduled_at_gte_asOf_min";
  // 새 발주 일정 계약의 추가 경로와 스키마를 투영에서만 제외한다. 실제 모양은 전용 계약 시험이 검증한다.
  for (const path of ["/dispatch-calendar", "/dispatch-calendar/preview", "/dispatch-calendar/save", "/dispatch-supplier-change/preview", "/dispatch-supplier-change/save", "/batches/{batchId}/dispatch-wait", "/batches/{batchId}/advance"]) delete api.paths[path];
  for (const name of ["ProductFulfillmentWriteResult", "OptionFulfillmentWriteResult", "DispatchPreparedRowResult", "DispatchComputedNextOccurrence", "DispatchSupplierCalendarChange", "DispatchSupplierCalendarRead", "DispatchMovedRowResult", "DispatchWorkplaceValidationProblem", "DispatchInProgressProblem", "DispatchInProgressRowResult", "DispatchPreparationRowReceipt", "DispatchAdvanceRequest", "DispatchAdvanceComparison", "DispatchAdvanceReceipt", "DispatchDeadline", "DispatchAttention", "HomeTodoBreakdown", "DispatchNextOccurrence", "DispatchCalendarTarget", "DispatchTimeSlot", "DispatchClosedDayRule", "DispatchClosedDay", "DispatchCalendarRead", "DispatchCalendarMutation", "DispatchClosedDayChange", "DispatchNoOrderPeriod", "DispatchMovedBatch", "DispatchCalendarPreview", "DispatchCalendarSaveResult", "DispatchSupplierChange", "DispatchSupplierChangeCommit", "DispatchSupplierChangePreview", "DispatchSupplierChangeResult"]) delete schemas[name];
  delete api["x-dispatch-supplier-change-contract"];
  delete api.components.responses.DispatchChangeConflict409;
  delete api.components.responses.DispatchCalendarValidation422;
  for (const path of ["/products/{productId}/fulfillment", "/sales-options/{salesOptionId}/fulfillment", "/listings/{listingId}/mapping"]) {
    for (const op of Object.values(api.paths[path]) as Record<string, unknown>[]) {
      const responses = op.responses as Record<string, unknown>;
      responses["409"] = { $ref: "#/components/responses/Error409" };
      delete op["x-dispatch-in-progress"];
      delete op["x-r321-guard"];
      delete op["x-supplier-change-boundary"];
      delete op["x-supplier-change-transitions"];
    }
  }
  api.paths["/mappings/bulk"].post.responses["200"].content["application/json"].schema = { $ref: "#/components/schemas/RowReceipt" };
  delete api.paths["/mappings/bulk"].post["x-dispatch-in-progress-row"];
  delete api.paths["/mappings/bulk"].post["x-r321-guard"];
  delete api.paths["/mappings/bulk"].post["x-supplier-change-boundary"];
  delete api.paths["/mappings/bulk"].post["x-supplier-change-transitions"];
  delete api.paths["/mappings/bulk"].post.requestBody.content["application/json"].schema.properties.rows.items.properties.supplierChangePreviewToken;
  deepStrictEqual(source.components.schemas.Batch.properties.originalScheduledAt, { type: ["string", "null"], format: "date-time", pattern: "Z$", description: "미래 발주를 미리 보낸 때 원래 예정 시각." });
  delete schemas.Batch.properties.originalScheduledAt;
  api.paths["/products/{productId}/fulfillment"].put.responses["200"].content["application/json"].schema = { $ref: "#/components/schemas/Product" };
  api.paths["/sales-options/{salesOptionId}/fulfillment"].put.responses["200"].content["application/json"].schema = { $ref: "#/components/schemas/SalesOption" };
  delete api.paths["/batches/{batchId}/handoff-file"].post["x-future-batch-guard"];
  // 승인된 DEC-046 부분만 분리하고 남은 기존 구조의 변경은 그대로 검출한다.
  delete schemas.Product.properties.pendingDispatch;
  delete schemas.ProductPage.properties.dispatchGroups;
  delete schemas.ProductPage.allOf;
  schemas.ProductPage.description = dispatchBefore.schemas.ProductPage.description;
  schemas.Batch.properties.channel = structuredClone(dispatchBefore.channel);
  for (const name of ["HomeDispatchRow", "HomeDispatchPage"]) schemas[name] = structuredClone(dispatchBefore.schemas[name]);
  for (const name of ["HomeDispatchFold", "HomePendingProduct", "HomePendingDispatchSummary", "HomeDispatchProductPreview"]) delete schemas[name];
  for (const path of ["/home/summary", "/home/dispatches"]) {
    api.paths[path].get.summary = dispatchBefore.paths[path].summary;
    api.paths[path].get.description = dispatchBefore.paths[path].description;
  }
  api.paths["/home/dispatches"].get.responses[200].description = dispatchBefore.paths["/home/dispatches"].responses[200].description;
  api.paths["/products"].get.parameters.find((p: { name?: string }) => p.name === "homeFilter").description = dispatchBefore.paths["/products"].parameters.find((p: { name?: string }) => p.name === "homeFilter").description;
  const summary = schemas.HomeSummary;
  summary.required = summary.required.map((field: string) => field === "pendingDispatch" ? "todayDispatch" : field);
  delete summary.properties.pendingDispatch;
  summary.properties.todayDispatch = structuredClone(approved.schemas.HomeSummary.properties.todayDispatch);
  summary.properties = Object.fromEntries(Object.keys(approved.schemas.HomeSummary.properties).map(key => [key, summary.properties[key]]));
  summary.description = approved.schemas.HomeSummary.description;
  for (const clause of summary.allOf) for (const branch of [clause.then, clause.else]) {
    if (branch?.properties?.pendingDispatch) { branch.properties.todayDispatch = branch.properties.pendingDispatch; delete branch.properties.pendingDispatch; }
  }
  delete summary.properties.taskCheckState;
  delete summary.properties.automaticProductCount;
  summary.allOf = summary.allOf.filter((clause: { if?: { properties?: { taskCheckState?: unknown } } }) => !clause.if?.properties?.taskCheckState);
  for (const clause of summary.allOf) if (clause.else?.properties) delete clause.else.properties.automaticProductCount;
  const task = schemas.HomeTask;
  for (const name of ["taskKind", "stockCauses", "recommendedOrderQuantity", "group"]) delete task.properties[name];
  task.allOf = task.allOf.filter((clause: { if?: { properties?: { taskKind?: unknown } } }) => !clause.if?.properties?.taskKind);
  for (const clause of task.allOf) if (clause.if?.properties?.relation?.const === "unrelated") delete clause.then.not;
  schemas.HomeTaskTarget.properties.kind.enum = schemas.HomeTaskTarget.properties.kind.enum.filter((value: string) => !["product", "sale_option"].includes(value));
  schemas.HomeTaskPage.properties.filter.enum = schemas.HomeTaskPage.properties.filter.enum.filter((value: string) => value !== "all");
  if (schemas.HomeTaskPage.description !== undefined) schemas.HomeTaskPage.description = prior.schemas.HomeTaskPage.description;
  for (const name of ["HomeTaskCheckState", "HomeTaskGroup", "HomeTaskGroupCounts", "HomeTaskRow", "HomeTaskRowPage"]) delete schemas[name];
  const operation = api.paths["/home/tasks"].get, old = prior.tasks.get;
  if (operation.summary !== undefined) operation.summary = old.summary;
  if (operation.description !== undefined) operation.description = old.description;
  operation.parameters = operation.parameters.filter((param: { name?: string }) => !["view", "q", "expandDispatch", "selectedBatchId"].includes(param.name ?? ""));
  const filter = operation.parameters.find((param: { name?: string }) => param.name === "filter");
  if (filter?.required === false) filter.required = true;
  if (filter?.description !== undefined) filter.description = old.parameters.find((param: { name?: string }) => param.name === "filter").description;
  const responseSchema = operation.responses[200].content["application/json"].schema;
  if (JSON.stringify(responseSchema.oneOf) === JSON.stringify([{ $ref: "#/components/schemas/HomeTaskPage" }, { $ref: "#/components/schemas/HomeTaskRowPage" }])) {
    delete responseSchema.oneOf;
    responseSchema.$ref = "#/components/schemas/HomeTaskPage";
  }
  if (operation.responses[400]?.description !== undefined) operation.responses[400].description = old.responses[400].description;
  const homeContract = api["x-home-filter-contract"];
  if (homeContract.rowView) delete homeContract.rowView;
  // T277-387이 바꾼 토큰 범위 설명만 이전 판으로 되돌려 나머지 계약을 대조한다.
  deepStrictEqual(homeContract.cursorScope, "현재 seller/권한/활성/연결/수집 범위 + home snapshot + operation + 정규화 q/기존 상품 조건/homeFilter/sort 또는 task filter/scope/category. KST 자정 뒤에도 기존 snapshot 날짜/정렬 키/집합 고정.");
  homeContract.cursorScope = prior.homeContract.cursorScope;
  return api;
}

export function oldHome116() { return structuredClone(prior); }
