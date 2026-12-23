import { readFileSync } from "node:fs";
import { deepStrictEqual } from "node:assert/strict";
import type { parse } from "yaml";

const prior = JSON.parse(readFileSync(new URL("./home-t277-116-prior.json", import.meta.url), "utf8"));
// PR #146 병합 커밋에서 고정한 승인 구조. 검사할 문서에서 기준을 만들지 않는다.
// 정당한 홈 계약 변경은 승인된 새 계약에서 home-t277-116-approved.json을 갱신하고,
// 기존 구조에 영향이 있으면 home-t277-116-prior.json과 listing-connection-retention-baseline.json의
// t277105ContractWithoutDescriptions 해시도 승인 범위와 대조해 갱신한다. 임의의 현 문서로 기준을 덮지 않는다.
const approved = JSON.parse(readFileSync(new URL("./home-t277-116-approved.json", import.meta.url), "utf8"));

// 현재 문서의 승인된 홈 추가분만 투영한다. 이전 구조를 통째로 덮어쓰지 않는다.
export function projectHome116(source: ReturnType<typeof parse>) {
  const currentOperation = source.paths["/home/tasks"].get;
  for (const name of Object.keys(approved.schemas)) deepStrictEqual(source.components.schemas[name], approved.schemas[name], name);
  deepStrictEqual(currentOperation.summary, approved.summary);
  deepStrictEqual(currentOperation.description, approved.description);
  deepStrictEqual(currentOperation.parameters.filter((param: { name?: string }) => ["filter", "view", "q"].includes(param.name ?? "")), approved.parameters);
  deepStrictEqual(currentOperation.responses[200].content["application/json"].schema, approved.response);
  const api = structuredClone(source), schemas = api.components.schemas;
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
