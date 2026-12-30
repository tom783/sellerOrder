import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { oldHome116, projectHome116 } from "./fixtures/home-contract-projection.ts";

const current = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const prior = oldHome116();
function assertProtected(source: ReturnType<typeof parse>) {
  const projected = projectHome116(source);
  for (const name of Object.keys(prior.schemas)) expect(projected.components.schemas[name], name).toEqual(prior.schemas[name]);
  expect(projected.paths["/home/tasks"]).toEqual(prior.tasks);
  expect(source["x-screen-operations"]["SCR-01"]).toContain("getSellerBusinessName");
  const added = ["getSellerBusinessName", "updateSellerBusinessName", "getClaimManualMessage", "markClaimManualDelivered", "prepareBatchHandoffFile", "resolveBatchHandoffCancellation", "downloadBasicOrderFile", "listHomeProductDispatches", "openHomeVisit", "getAwayNotice", "confirmAwayNotice", "chooseDispatchWait", "advanceDispatchBatch", "getDispatchCommandResults", "syncOrder", "saveOrderTemplateValues", "markClaimResumeDelivered", "markClaimItemSentBack", "answerShipCheck", "refetchOrderRecipient", "getMappingLine", "confirmMappingLine", "getHomeMenuSummary"];
  for (const name of added) expect(source["x-screen-operations"]["SCR-01"]).toContain(name);
  expect(source["x-screen-operations"]["SCR-01"].filter((name: string) => !added.includes(name))).toEqual(prior.screen);
  expect(projected["x-home-filter-contract"]).toEqual(prior.homeContract);
  expect(source["x-home-filter-contract"].rowView).toEqual({ operation: "listHomeTasks", query: ["view", "q", "filter", "homeSnapshot", "cursor", "limit"], response: "HomeTaskRowPage", invalid: ["tasks_q", "rows_scope", "rows_category", "rows_productId", "rows_taskSelection"], invalidStatus: 400,
    oldProvider: "T277-119 이후 filter 생략은 전체로 처리하며 view·q 요청은 T277-132 구현 전까지 400으로 거절한다.", cursorScope: "seller·권한·snapshot·view·filter·정규화 q에 결합한다.", counts: "선택한 일과 검색 조건을 적용한 표시줄의 묶음별 처리 건수이며 미확인은 null이다." });
}

describe("현재 홈 계약의 승인분 투영 및 변이 방어", () => {
  it("현재 문서에서 승인된 추가분만 뺀 결과가 이전 필드·제약과 같다", () => assertProtected(current));
  const mutations: [string, (api: ReturnType<typeof parse>) => void][] = [
    ["view 필수화", api => { api.paths["/home/tasks"].get.parameters.find((p: { name?: string }) => p.name === "view").required = true; }],
    ["view 기본값 변경", api => { api.paths["/home/tasks"].get.parameters.find((p: { name?: string }) => p.name === "view").schema.default = "rows"; }],
    ["view enum 추가", api => { api.paths["/home/tasks"].get.parameters.find((p: { name?: string }) => p.name === "view").schema.enum.push("extra"); }],
    ["q 최소 길이 삭제", api => { delete api.paths["/home/tasks"].get.parameters.find((p: { name?: string }) => p.name === "q").schema.minLength; }],
    ["q 최대 길이 삭제", api => { delete api.paths["/home/tasks"].get.parameters.find((p: { name?: string }) => p.name === "q").schema.maxLength; }],
    ["q 필수화", api => { api.paths["/home/tasks"].get.parameters.find((p: { name?: string }) => p.name === "q").required = true; }],
    ["HomeTaskRow 필수 해제", api => { api.components.schemas.HomeTaskRow.required.pop(); }],
    ["HomeTaskRow 필드 추가", api => { api.components.schemas.HomeTaskRow.properties.extra = { type: "string" }; }],
    ["groupCounts 필드 추가", api => { api.components.schemas.HomeTaskGroupCounts.properties.extra = { type: "integer" }; }],
    ["taskKind 조항 변경", api => { api.components.schemas.HomeTask.properties.taskKind = { type: "string" }; }],
    ["새 row 페이지 필수 해제", api => { api.components.schemas.HomeTaskRowPage.required.pop(); }],
    ["작업 묶음 enum 변경", api => { api.components.schemas.HomeTaskGroup.enum.push("extra"); }],
    ["응답 oneOf 추가", api => { api.paths["/home/tasks"].get.responses[200].content["application/json"].schema.oneOf.push({ type: "null" }); }],
    ["새 확인 상태 변경", api => { api.components.schemas.HomeTaskCheckState.enum.push("extra"); }],
    ["additionalProperties 삭제", api => { delete api.components.schemas.HomeTask.additionalProperties; }],
    ["category 필수 해제", api => { api.components.schemas.HomeTask.required = api.components.schemas.HomeTask.required.filter((name: string) => name !== "category"); }],
    ["maxItems 삭제", api => { delete api.components.schemas.HomeTaskPage.properties.items.maxItems; }],
    ["category 쿼리 삭제", api => { api.paths["/home/tasks"].get.parameters = api.paths["/home/tasks"].get.parameters.filter((param: { name?: string }) => param.name !== "category"); }],
    ["SCR-01 목록 변경", api => { api["x-screen-operations"]["SCR-01"].pop(); }],
    ["기존 홈 계약 메타 변경", api => { api["x-home-filter-contract"].categories.pop(); }],
    ["승인된 rows 계약 메타 변경", api => { api["x-home-filter-contract"].rowView.response = "HomeTaskPage"; }],
    ["상품 조회 404 응답과 오류 코드 삭제", api => {
      const tasks = api.paths["/home/tasks"].get;
      delete tasks.responses["404"];
      delete tasks["x-error-codes"]["404"];
    }],
    ["메뉴 조회 503 응답 삭제", api => { delete api.paths["/home/menu-summary"].get.responses["503"]; }],
    ["메뉴 조회의 스냅숏 미생성 규칙 삭제", api => {
      const menu = api.paths["/home/menu-summary"].get;
      menu.description = menu.description.replace(" 홈·연결 스냅숏과 cursor를 만들거나 갱신하지 않는다.", "");
    }],
    ["다른 상품의 cursor를 거부하는 규칙 삭제", api => {
      const response = api.paths["/home/tasks"].get.responses["400"];
      response.description = response.description.replace("다른 상품(또는 상품 조건의 유무가 다름)을 포함한 ", "");
    }],
    ...(["400", "410"] as const).map(status => [
      `${status}에서 상품 조회를 홈 요약부터 한 번만 다시 시작하는 규칙 삭제`,
      (api: ReturnType<typeof parse>) => {
        const response = api.paths["/home/tasks"].get.responses[status];
        response.description = response.description.replace(" 상품 조회는 getHomeSummary로 새 homeSnapshot을 받은 뒤 같은 상품의 첫 페이지부터 한 번만 자동 재조회한다.", "");
      },
    ] satisfies [string, (api: ReturnType<typeof parse>) => void]),
    ["상품 조회의 보낼 발주서 제외 규칙 삭제", api => {
      const product = api.paths["/home/tasks"].get.parameters.find((param: { name?: string }) => param.name === "productId");
      product.description = product.description.replace("별도 발주서 줄(pending_dispatch)·", "");
    }],
  ];
  for (const [name, mutate] of mutations) it(`${name}을 감지한다`, () => {
    const broken = structuredClone(current);
    mutate(broken);
    expect(() => assertProtected(broken)).toThrow();
  });
});
