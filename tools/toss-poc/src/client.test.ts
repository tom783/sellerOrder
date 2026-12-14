import { describe, expect, it } from "vitest";
import { assertReadOnly, createClient, errorCode, PocError, RateLimiter } from "./client.ts";
import type { Clock } from "./client.ts";
import { API_PREFIX, ENVIRONMENTS } from "./endpoints.ts";
import { mockTransport } from "./mock.ts";
import { runProbes } from "./probes.ts";

const api = (path: string) => `${ENVIRONMENTS.prod.api}${API_PREFIX}${path}`;
const credentials = { accessKey: "synthetic-access-key", secretKey: "synthetic-secret-key" };

/** 가짜 시계: sleep 은 시간을 앞으로 보낼 뿐 실제로 기다리지 않는다. */
function fakeClock(start = 1_000_000): Clock & { marks: number[] } {
  let now = start;
  return { marks: [], now: () => now, sleep: async (ms) => { now += ms; } };
}

describe("쓰기 경로 0 — 전송 전 차단", () => {
  it("읽기 허용 목록 GET 과 토큰 POST 만 통과한다", () => {
    for (const path of ["/orders/v2", "/orders/products/123", "/orders/delivery-companies", "/claim-groups", "/products/v2", "/product-items/grouped-by-products", "/products/301/v3"]) {
      expect(() => assertReadOnly("prod", "GET", `${api(path)}?a=1`)).not.toThrow();
    }
    expect(() => assertReadOnly("prod", "POST", ENVIRONMENTS.prod.token)).not.toThrow();
  });

  it.each([
    ["PUT", "/orders/products/status"], // 발주확인·발송지연·결제취소
    ["PUT", "/orders/products/delivery"], // 송장 입력·수정
    ["POST", "/products/v3"], ["PUT", "/products/301/v3"], ["POST", "/products/remove"],
    ["POST", "/claims/1/approve"], ["PATCH", "/orders/v2"], ["DELETE", "/orders/v2"],
    ["GET", "/orders/products/status"], ["GET", "/orders/products/delivery"], ["GET", "/claim-groups/1/approve"],
    ["GET", "/orders/v2/../products/status"],
  ])("%s %s 는 거절한다", (method, path) => {
    expect(() => assertReadOnly("prod", method, api(path))).toThrow(PocError);
    expect(() => assertReadOnly("prod", method, api(path))).toThrow("WRITE_BLOCKED");
  });

  it("다른 호스트·다른 환경·토큰 주소 GET 은 거절한다", () => {
    expect(() => assertReadOnly("prod", "GET", `https://example.invalid${API_PREFIX}/orders/v2`)).toThrow("WRITE_BLOCKED");
    expect(() => assertReadOnly("prod", "GET", `${ENVIRONMENTS.alpha.api}${API_PREFIX}/orders/v2`)).toThrow("WRITE_BLOCKED");
    expect(() => assertReadOnly("prod", "POST", ENVIRONMENTS.alpha.token)).toThrow("WRITE_BLOCKED");
    expect(() => assertReadOnly("prod", "POST", api("/orders/v2"))).toThrow("WRITE_BLOCKED");
  });

  it("모의 전체 실행에서 나간 요청은 토큰 POST 1회와 허용 GET 뿐이다", async () => {
    const now = Date.parse("2026-12-14T03:00:00Z");
    const transport = mockTransport({ now });
    const client = createClient({ environment: "prod", transport, credentials, limiter: new RateLimiter(5, fakeClock()) });
    await runProbes(client, { clock: fakeClock(), now });
    expect(transport.requests.filter((r) => r.method === "POST").map((r) => r.url)).toEqual([ENVIRONMENTS.prod.token]);
    expect(transport.requests.every((r) => r.method === "GET" || r.method === "POST")).toBe(true);
    for (const request of transport.requests) expect(() => assertReadOnly("prod", request.method, request.url)).not.toThrow();
  });
});

describe("초당 5회 이하", () => {
  it("어떤 1초 구간에도 호출이 5회를 넘지 않는다", async () => {
    const clock = fakeClock();
    const limiter = new RateLimiter(5, clock);
    const marks: number[] = [];
    await Promise.all(Array.from({ length: 23 }, () => limiter.wait().then(() => marks.push(clock.now()))));
    marks.sort((a, b) => a - b);
    for (const start of marks) expect(marks.filter((t) => t >= start && t < start + 1000).length).toBeLessThanOrEqual(5);
    expect(marks.at(-1)! - marks[0]!).toBeGreaterThanOrEqual(22 * 200);
  });

  it("초당 5회를 넘는 설정은 만들 수 없다", () => {
    expect(() => new RateLimiter(6)).toThrow("RATE");
    expect(() => new RateLimiter(0)).toThrow("RATE");
  });

  it("모의 전체 실행의 실제 전송 시각도 1초에 5회 이하다", async () => {
    const clock = fakeClock();
    const now = Date.parse("2026-12-14T03:00:00Z");
    const inner = mockTransport({ now });
    const sent: number[] = [];
    const client = createClient({ environment: "prod", credentials, limiter: new RateLimiter(5, clock), transport: async (request) => { sent.push(clock.now()); return inner(request); } });
    await runProbes(client, { clock, now });
    expect(sent.length).toBeGreaterThan(10);
    for (const start of sent) expect(sent.filter((t) => t >= start && t < start + 1000).length).toBeLessThanOrEqual(5);
  });
});

describe("P-17 한도 응답", () => {
  it("errorCode·ErrorType 두 이름 모두 한도로 읽는다", () => {
    expect(errorCode({ resultType: "FAIL", error: { errorCode: "TOO_MANY_REQUEST" } })).toBe("TOO_MANY_REQUEST");
    expect(errorCode({ resultType: "FAIL", error: { ErrorType: "TOO_MANY_REQUEST" } })).toBe("TOO_MANY_REQUEST");
    expect(errorCode({ resultType: "FAIL", ErrorType: "TOO_MANY_REQUEST" })).toBe("TOO_MANY_REQUEST");
    expect(errorCode({ error: { errorCode: "합성 값 01012345678" } })).toBeUndefined();
  });

  it.each(["errorCode", "ErrorType"] as const)("HTTP 200 + %s=TOO_MANY_REQUEST 이면 멈추고 간격을 2배로 늘린다", async (field) => {
    const now = Date.parse("2026-12-14T03:00:00Z");
    const transport = mockTransport({ now, rateLimitFrom: 3, rateLimitField: field });
    const limiter = new RateLimiter(5, fakeClock());
    const client = createClient({ environment: "prod", transport, credentials, limiter });
    const report = await runProbes(client, { clock: fakeClock(), now });
    expect(report.stopped).toBe("TOO_MANY_REQUEST");
    expect(limiter.intervalMs).toBe(400);
    const sentAfterLimit = transport.requests.length;
    expect(sentAfterLimit).toBe(1 + 3); // 토큰 1 + GET 3(세 번째가 한도 응답) — 그 뒤 재시도·추가 호출 없음
    expect(report.sections.filter((s) => s.status === "건너뜀").length).toBeGreaterThan(3);
    expect(report.sections.find((s) => s.id === "P-17")!.lines.join()).toContain("한도 응답을 받아 멈춤");
  });

  it("간격은 5초에서 더 늘지 않는다", () => {
    const limiter = new RateLimiter(5, fakeClock());
    for (let i = 0; i < 10; i += 1) limiter.backoff();
    expect(limiter.intervalMs).toBe(RateLimiter.MAX_INTERVAL_MS);
  });

  it("호출 상한을 넘으면 더 보내지 않는다", async () => {
    const now = Date.parse("2026-12-14T03:00:00Z");
    const transport = mockTransport({ now });
    const client = createClient({ environment: "prod", transport, credentials, limiter: new RateLimiter(5, fakeClock()), maxCalls: 4 });
    const report = await runProbes(client, { clock: fakeClock(), now });
    expect(transport.requests.length).toBe(4);
    expect(report.stopped).toBe("CALL_CAP");
  });
});

describe("P-01 토큰", () => {
  it("client_id 가 거절되면 clientId 로 한 번만 다시 시도한다", async () => {
    const now = Date.parse("2026-12-14T03:00:00Z");
    const transport = mockTransport({ now, tokenStyle: "clientId" });
    const client = createClient({ environment: "prod", transport, credentials, limiter: new RateLimiter(5, fakeClock()) });
    const token = await client.issueToken();
    expect(token.bodyStyle).toBe("clientId");
    expect(token.attempts.map((a) => a.style)).toEqual(["client_id", "clientId"]);
    expect(JSON.stringify(token)).not.toContain("synthetic-access-token");
  });

  it("전송 오류 원문을 메시지에 넣지 않는다", async () => {
    const client = createClient({ environment: "prod", credentials, limiter: new RateLimiter(5, fakeClock()), transport: async () => { throw new Error(`boom ${credentials.secretKey}`); } });
    const error = await client.issueToken().then(() => new Error("성공하면 안 됨"), (e: unknown) => e as Error);
    expect(error.message).toContain("NETWORK");
    expect(error.message).not.toContain(credentials.secretKey);
  });
});
