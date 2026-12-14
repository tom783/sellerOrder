import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { problemSchema } from "@sellerorder/contracts";
import { ApiError, problemResponse } from "./problem.ts";
import { requestFingerprint } from "./commands.ts";
import { expectedRevision } from "./state-changes.ts";
import { apiProcess, routeWebApi } from "./routing.ts";

describe("공통 전송 경계", () => {
  it("오류와 로그용 원문이 공개 응답에 섞이지 않는다", async () => {
    const response = problemResponse(new Error("수취인·SQL·비밀 원문"));
    expect(response.status).toBe(503);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(problemSchema.parse(await response.json()).code).toBe("TEMPORARILY_UNAVAILABLE");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("429 응답은 Retry-After와 같은 초 값을 제공한다", async () => {
    const response = problemResponse(new ApiError("RATE_LIMITED", { retryAfterSeconds: 12 }));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("12");
    expect((await response.json()).retryAfterSeconds).toBe(12);
  });
  it("정규 최초 예상 판과 안전 정수 최댓값을 받고 미제출·잘못된 값을 구분한다", () => {
    expect(expectedRevision("0")).toBe("0");
    expect(expectedRevision("9007199254740991")).toBe("9007199254740991");
    expect(() => expectedRevision(null)).toThrow("PRECONDITION_REQUIRED");
    for (const value of ['W/"1"', '"01"', '"1"', "01", "-1", "9007199254740992", "1\n", "1, 1"]) {
      expect(() => expectedRevision(value)).toThrow("BAD_REQUEST");
    }
  });
  it("인증 토큰/trace 없는 의미 입력을 정규화하며 배열 순서·최초 버전·대상은 구분한다", () => {
    const base = { target: "/v1/products/a", query: null, input: { a: 1, b: 0.5 }, initialRevision: '"1"', uploadIds: [randomUUID()] };
    expect(requestFingerprint(base)).toBe(requestFingerprint({ ...base, input: { b: 0.5, a: 1 } }));
    for (const change of [{ initialRevision: '"2"' }, { target: "/v1/products/b" }, { query: { scope: "b" } }, { uploadIds: [] }, { input: [2, 1] }]) {
      expect(requestFingerprint({ ...base, ...change })).not.toBe(requestFingerprint(base));
    }
  });
  it("worker 경로와 미구현 endpoint는 web 서비스 생성 전에 거부한다", async () => {
    for (const path of ["/v1/runner/jobs", "/v1/webhooks/kakao"]) expect(apiProcess(path)).toBe("worker");
    expect(apiProcess("/v1/commands/a")).toBe("web");
    const response = await routeWebApi(new Request("https://seller.invalid/v1/runner/jobs"), () => { throw new Error("생성하면 안 됨"); });
    expect(response.status).toBe(404);
    expect((await response.json()).code).toBe("NOT_FOUND");
  });
});
