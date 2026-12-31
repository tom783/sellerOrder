import { staleHomeTaskZero } from "@sellerorder/contracts";
import { expect } from "vitest";
import type { S } from "../../src/read-model.ts";
import { schemaErrors } from "./openapi-schema.ts";
import type { readProviderHttp } from "./read-provider-http.ts";

export async function expectMenuSummary(http: Awaited<ReturnType<typeof readProviderHttp>>, token: string, home: S["HomeSummary"]) {
  const response = await http.get("/home/menu-summary", token);
  const menu: S["HomeMenuSummary"] = await response.json();
  expect(response.status, JSON.stringify(menu)).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(schemaErrors("HomeMenuSummary", menu)).toEqual([]);
  if (staleHomeTaskZero(home)) {
    expect(menu.taskCheckState).toBe("failed");
    expect(menu.urgent).toEqual({ state: "uncollected", value: null, asOf: null, stale: true });
  } else {
    expect(menu.taskCheckState).toBe(home.taskCheckState);
    // 서로 다른 HTTP 요청의 DB 시각은 다를 수 있다. 작업 자료는 두 요청 사이에 바뀌지 않는다.
    expect(menu.urgent).toEqual({ ...home.urgent, asOf: home.urgent.state === "known" ? menu.urgent.asOf : home.urgent.asOf });
  }
  return menu;
}
