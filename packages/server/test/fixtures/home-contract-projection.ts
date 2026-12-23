import { readFileSync } from "node:fs";
import type { parse } from "yaml";

const prior = JSON.parse(readFileSync(new URL("./home-t277-116-prior.json", import.meta.url), "utf8"));

// 현재 문서의 승인된 홈 추가분만 투영한다. 이전 구조를 통째로 덮어쓰지 않는다.
export function projectHome116(source: ReturnType<typeof parse>) {
  const api = structuredClone(source), schemas = api.components.schemas;
  // T277-122의 opt-in 정렬과 추가 상품 필드만 제거해 이전 계약의 나머지를 비교한다.
  delete schemas.Product.properties.homeDispatch;
  delete schemas.HomeProductDispatch;
  delete schemas.HomeDispatchRow.allOf;
  delete schemas.HomeDispatchRow.properties.sendMode;
  delete schemas.HomeDispatchRow.properties.deliveryMethod;
  schemas.HomeDispatchRow.properties.batch = { $ref: "#/components/schemas/Batch" };
  delete schemas.HomeDispatchBatch;
  delete schemas.HomeSummary.properties.reviewSendOrderCount;
  delete schemas.HomeDispatchPage.properties.reviewSendOrderCount;
  delete schemas.HomeSummary.properties.unknownSendOrderCount;
  delete schemas.HomeDispatchPage.properties.unknownSendOrderCount;
  api.paths["/products"].get.parameters = api.paths["/products"].get.parameters.filter((param: { name?: string }) => param.name !== "dispatchOrder");
  const summary = schemas.HomeSummary;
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
  operation.parameters = operation.parameters.filter((param: { name?: string }) => !["view", "q"].includes(param.name ?? ""));
  const filter = operation.parameters.find((param: { name?: string }) => param.name === "filter");
  if (filter?.required === false) filter.required = true;
  if (filter?.description !== undefined) filter.description = old.parameters.find((param: { name?: string }) => param.name === "filter").description;
  const responseSchema = operation.responses[200].content["application/json"].schema;
  if (JSON.stringify(responseSchema.oneOf) === JSON.stringify([{ $ref: "#/components/schemas/HomeTaskPage" }, { $ref: "#/components/schemas/HomeTaskRowPage" }])) {
    delete responseSchema.oneOf;
    responseSchema.$ref = "#/components/schemas/HomeTaskPage";
  }
  if (operation.responses[400]?.description !== undefined) operation.responses[400].description = old.responses[400].description;
  if (api["x-home-filter-contract"]?.rowView) delete api["x-home-filter-contract"].rowView;
  return api;
}

export function oldHome116() { return structuredClone(prior); }
