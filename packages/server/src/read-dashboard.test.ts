import { describe, expect, it } from "vitest";
import { batchChannel } from "./read-dashboard.ts";

describe("발주서 전달 경로", () => {
  it("1단계 경로는 유지하고 확인할 수 없는 저장값은 구분한다", () => {
    expect(["trade_link", "manual", "self"].map(batchChannel)).toEqual(["trade_link", "manual", "self"]);
    expect([null, "", "portal_notification", "other"].map(batchChannel)).toEqual(["unknown", "unknown", "unknown", "unknown"]);
  });
});
