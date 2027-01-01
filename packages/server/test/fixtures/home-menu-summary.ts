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
    const { asOf: homeCountAsOf, ...homeCount } = home.urgent;
    if (home.urgent.state === "known" && homeCountAsOf === home.asOf) {
      // 수집 시각 대신 각 요청의 DB 시각을 쓰는 직접 판매는 두 시각이 다를 수 있다.
      expect(menu.urgent).toMatchObject(homeCount);
    } else {
      expect(menu.urgent).toEqual(home.urgent);
    }
  }
  return menu;
}
