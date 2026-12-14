import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { assertReadOnly, createClient, errorCode, fetchTransport, PocError, RateLimiter, tokenRequestBody } from "./client.ts";
import type { Clock } from "./client.ts";
import { API_PREFIX, ENVIRONMENTS } from "./endpoints.ts";
import { mockTransport, SYNTHETIC_TOKEN } from "./mock.ts";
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

  it("본문 코드 없는 HTTP 429 도 같은 한도 응답으로 멈추고 간격을 2배로 늘린다", async () => {
    const now = Date.parse("2026-12-14T03:00:00Z");
    const transport = mockTransport({ now, rateLimitFrom: 3, rateLimitField: "http429" });
    const limiter = new RateLimiter(5, fakeClock());
    const client = createClient({ environment: "prod", transport, credentials, limiter });
    const report = await runProbes(client, { clock: fakeClock(), now });
    expect(report.stopped).toBe("TOO_MANY_REQUEST");
    expect(limiter.intervalMs).toBe(400);
    expect(transport.requests.length).toBe(1 + 3); // 429 뒤 재시도·추가 호출 없음
    expect(report.sections.find((s) => s.id === "P-17")!.lines.join()).toContain("한도 응답을 받아 멈춤");
  });

  it("토큰 발급이 HTTP 429 면 다른 본문 이름으로 다시 보내지 않고 멈춘다", async () => {
    const sent: string[] = [];
    const limiter = new RateLimiter(5, fakeClock());
    const client = createClient({ environment: "prod", credentials, limiter, transport: async (request) => { sent.push(request.url); return { status: 429, body: null }; } });
    const error = await client.issueToken().then(() => new Error("성공하면 안 됨"), (e: unknown) => e as PocError);
    expect((error as PocError).code).toBe("TOO_MANY_REQUEST");
    expect(sent).toEqual([ENVIRONMENTS.prod.token]);
    expect(limiter.intervalMs).toBe(400);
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
  it("본문은 문서 curl 모양 하나다: grant_type·client_id·client_secret·scope(콜론 그대로)", () => {
    expect(tokenRequestBody(credentials)).toBe("grant_type=client_credentials&client_id=synthetic-access-key&client_secret=synthetic-secret-key&scope=toss-shopping-fep:write");
    expect(tokenRequestBody({ accessKey: "a+b/c=", secretKey: "s&t" })).toBe("grant_type=client_credentials&client_id=a%2Bb%2Fc%3D&client_secret=s%26t&scope=toss-shopping-fep:write");
    expect(tokenRequestBody(credentials, { scope: false })).not.toContain("scope");
    expect(tokenRequestBody(credentials)).not.toMatch(/clientId|clientSecret/);
  });

  it("문서 형식 한 번에 발급되면 form-urlencoded POST 1회이고 응답 scope 를 확인한다", async () => {
    const now = Date.parse("2026-12-14T03:00:00Z");
    const transport = mockTransport({ now });
    const client = createClient({ environment: "prod", transport, credentials, limiter: new RateLimiter(5, fakeClock()) });
    const token = await client.issueToken();
    expect(token).toMatchObject({ status: 200, scopeGranted: true, tokenType: "Bearer", expiresInDays: 365 });
    expect(transport.requests.map((r) => [r.method, r.url, r.headers["Content-Type"]])).toEqual([["POST", ENVIRONMENTS.prod.token, "application/x-www-form-urlencoded"]]);
    expect(transport.requests[0]!.body).toBe(tokenRequestBody(credentials));
    expect(JSON.stringify(token)).not.toContain(SYNTHETIC_TOKEN);
  });

  it("invalid_scope(키는 맞고 토스쇼핑 scope 없음)이면 다른 형식으로 다시 보내지 않고 상태·코드만 낸다", async () => {
    const now = Date.parse("2026-12-14T03:00:00Z");
    const transport = mockTransport({ now, tokenScopes: ["other-product:read"] });
    const client = createClient({ environment: "prod", transport, credentials, limiter: new RateLimiter(5, fakeClock()) });
    const error = await client.issueToken().then(() => new Error("성공하면 안 됨"), (e: unknown) => e as PocError);
    expect((error as PocError).code).toBe("TOKEN_FAILED");
    expect(error.message).toContain("HTTP 400 invalid_scope");
    expect(error.message).toContain("Direct API");
    expect(transport.requests.length).toBe(1);
    for (const secret of [credentials.accessKey, credentials.secretKey]) expect(error.message).not.toContain(secret);
  });

  it("invalid_client 도 1회로 끝나고 키 값을 내지 않는다", async () => {
    const sent: string[] = [];
    const client = createClient({ environment: "prod", credentials, limiter: new RateLimiter(5, fakeClock()), transport: async (request) => { sent.push(request.body ?? ""); return { status: 400, body: { error: "invalid_client", error_description: `bad ${credentials.secretKey}` } }; } });
    const error = await client.issueToken().then(() => new Error("성공하면 안 됨"), (e: unknown) => e as Error);
    expect(error.message).toContain("HTTP 400 invalid_client");
    expect(error.message).not.toContain(credentials.secretKey);
    expect(sent.length).toBe(1);
  });
});

describe("토큰 진단(diagnoseToken) — 토큰 POST 1~2회, 조회 0", () => {
  const now = Date.parse("2026-12-14T03:00:00Z");

  it("문서 형식이 통과하면 1회로 끝난다", async () => {
    const transport = mockTransport({ now });
    const client = createClient({ environment: "prod", transport, credentials, limiter: new RateLimiter(5, fakeClock()) });
    const { attempts } = await client.diagnoseToken();
    expect(attempts).toEqual([{ form: "문서 형식", status: 200, code: "-", scopeGranted: true, scopeCount: 1 }]);
    expect(transport.requests.length).toBe(1);
  });

  it("invalid_scope 면 scope 를 뺀 요청 1회만 더 보내고, 받은 토큰은 조회에 쓰지 않는다", async () => {
    const transport = mockTransport({ now, tokenScopes: ["other-product:read"] });
    const client = createClient({ environment: "prod", transport, credentials, limiter: new RateLimiter(5, fakeClock()) });
    const { attempts } = await client.diagnoseToken();
    expect(attempts).toEqual([
      { form: "문서 형식", status: 400, code: "invalid_scope" },
      { form: "scope 생략", status: 200, code: "-", scopeGranted: false, scopeCount: 1 },
    ]);
    expect(transport.requests.map((r) => r.method)).toEqual(["POST", "POST"]);
    expect(transport.requests[1]!.body).toBe(tokenRequestBody(credentials, { scope: false }));
    await expect(client.get("/orders/v2")).rejects.toThrow("NO_TOKEN");
    expect([...client.sensitiveValues().secrets]).toContain(SYNTHETIC_TOKEN);
    expect(JSON.stringify(attempts)).not.toContain(SYNTHETIC_TOKEN);
  });

  it("invalid_client 면 1회로 끝난다(scope 생략으로 다시 보내지 않음)", async () => {
    const client = createClient({ environment: "prod", credentials, limiter: new RateLimiter(5, fakeClock()), transport: async () => ({ status: 400, body: { error: "invalid_client" } }) });
    expect((await client.diagnoseToken()).attempts).toEqual([{ form: "문서 형식", status: 400, code: "invalid_client" }]);
    expect(client.calls).toBe(1);
  });

  it("전송 오류 원문을 메시지에 넣지 않는다", async () => {
    const client = createClient({ environment: "prod", credentials, limiter: new RateLimiter(5, fakeClock()), transport: async () => { throw new Error(`boom ${credentials.secretKey}`); } });
    const error = await client.issueToken().then(() => new Error("성공하면 안 됨"), (e: unknown) => e as Error);
    expect(error.message).toContain("NETWORK");
    expect(error.message).not.toContain(credentials.secretKey);
  });
});

describe("실제 전송(fetchTransport) — 리디렉트를 따라가지 않는다", () => {
  it("3xx 를 받으면 오류로 멈추고 리디렉트 대상에는 요청이 가지 않는다", async () => {
    // 이 컴퓨터 안(127.0.0.1)의 시험 서버 둘만 쓴다. 토스 주소로는 보내지 않는다.
    let targetHits = 0;
    const target = createServer((_req, res) => { targetHits += 1; res.writeHead(200, { "Content-Type": "application/json" }).end('{"resultType":"SUCCESS","success":{}}'); });
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
    const targetUrl = `http://127.0.0.1:${(target.address() as AddressInfo).port}/elsewhere`;
    const origin = createServer((_req, res) => { res.writeHead(302, { Location: targetUrl }).end(); });
    await new Promise<void>((resolve) => origin.listen(0, "127.0.0.1", resolve));
    const originUrl = `http://127.0.0.1:${(origin.address() as AddressInfo).port}/api/v3/shopping-fep/orders/v2`;
    try {
      for (const method of ["GET", "POST"] as const) {
        await expect(fetchTransport({ method, url: originUrl, headers: { Accept: "application/json" }, body: method === "POST" ? "a=1" : undefined })).rejects.toThrow();
      }
      expect(targetHits).toBe(0);
    } finally {
      await new Promise((resolve) => origin.close(resolve));
      await new Promise((resolve) => target.close(resolve));
    }
  });

  it("client 를 거치면 리디렉트 오류는 원문 없이 NETWORK 로 바뀐다", async () => {
    const client = createClient({ environment: "prod", credentials, limiter: new RateLimiter(5, fakeClock()), transport: async () => { throw new TypeError(`fetch failed: redirect mode is set to error ${credentials.secretKey}`); } });
    const error = await client.issueToken().then(() => new Error("성공하면 안 됨"), (e: unknown) => e as Error);
    expect(error.message).toMatch(/^\[NETWORK\] /);
    expect(error.message).not.toContain(credentials.secretKey);
    expect(error.message).not.toContain("redirect");
  });
});
