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
  expect(source["x-screen-operations"]["SCR-01"]).toEqual(prior.screen);
  expect(projected["x-home-filter-contract"]).toEqual(prior.homeContract);
  expect(source["x-home-filter-contract"].rowView).toEqual({ operation: "listHomeTasks", query: ["view", "q", "filter", "homeSnapshot", "cursor", "limit"], response: "HomeTaskRowPage", invalid: ["tasks_q", "rows_scope", "rows_category"], invalidStatus: 400,
    oldProvider: "T277-119 전에는 filter 생략과 view·q 요청을 400으로 거절한다.", cursorScope: "seller·권한·snapshot·view·filter·정규화 q에 결합한다.", counts: "선택한 일과 검색 조건을 적용한 표시줄의 묶음별 처리 건수이며 미확인은 null이다." });
}

describe("현재 홈 계약의 승인분 투영 및 변이 방어", () => {
  it("현재 문서에서 승인된 추가분만 뺀 결과가 이전 필드·제약과 같다", () => assertProtected(current));
  const mutations: [string, (api: ReturnType<typeof parse>) => void][] = [
    ["additionalProperties 삭제", api => { delete api.components.schemas.HomeTask.additionalProperties; }],
    ["category 필수 해제", api => { api.components.schemas.HomeTask.required = api.components.schemas.HomeTask.required.filter((name: string) => name !== "category"); }],
    ["maxItems 삭제", api => { delete api.components.schemas.HomeTaskPage.properties.items.maxItems; }],
    ["category 쿼리 삭제", api => { api.paths["/home/tasks"].get.parameters = api.paths["/home/tasks"].get.parameters.filter((param: { name?: string }) => param.name !== "category"); }],
    ["SCR-01 목록 변경", api => { api["x-screen-operations"]["SCR-01"].pop(); }],
    ["기존 홈 계약 메타 변경", api => { api["x-home-filter-contract"].categories.pop(); }],
    ["승인된 rows 계약 메타 변경", api => { api["x-home-filter-contract"].rowView.response = "HomeTaskPage"; }],
  ];
  for (const [name, mutate] of mutations) it(`${name}을 감지한다`, () => {
    const broken = structuredClone(current);
    mutate(broken);
    expect(() => assertProtected(broken)).toThrow();
  });
});
