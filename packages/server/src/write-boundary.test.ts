import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from "kysely";
import type { Database } from "@sellerorder/db";
import { readJsonBody, bodyLimits } from "./request-body.ts";
import { OwnerApi } from "./owner-api.ts";
import { authAccessError, ownerCredential, OwnerSessions, tokenHash } from "./auth.ts";
import { ApiError, problemResponse } from "./problem.ts";
import { routeWebApi } from "./routing.ts";
import * as transactions from "./transaction.ts";

const cookie = `so_session=${randomUUID()}.${"x".repeat(43)}`;
const headers = { cookie, "idempotency-key": randomUUID() };
function streamRequest(chunks: Uint8Array[], extra: RequestInit = {}) {
  return new Request("https://seller.invalid/v1/fixture", { method: "POST", headers, body: new ReadableStream({
    start(controller) { for (const chunk of chunks) controller.enqueue(chunk); controller.close(); },
  }), duplex: "half", ...extra } as RequestInit);
}
async function observeBodyAllocations(request: Request, maxBytes: number) {
  // Build the request/chunks before observing only the body reader's numeric allocations.
  const NativeArray = Uint8Array;
  const allocations: number[] = [];
  vi.stubGlobal("Uint8Array", new Proxy(NativeArray, {
    construct(target, args) {
      if (typeof args[0] === "number") allocations.push(args[0]);
      return Reflect.construct(target, args);
    },
  }));
  try {
    const body = await readJsonBody(request, { maxBytes, readTimeoutMs: bodyLimits.readTimeoutMs });
    return { body, allocations };
  } finally { vi.unstubAllGlobals(); }
}
const operation = { operationId: "fixtureBoundary", schema: z.strictObject({}), authorize: async () => {},
  effect: async () => ({ httpStatus: 202 as const, state: "accepted" as const, resourceId: null, jobIds: [], errors: [] }) };

describe("DB 전 본문·쿠키·경로 경계", () => {
  it("헤더 없는 청크·거짓 작은 길이도 실제 바이트로 제한하고 UTF-8 경계를 보존한다", async () => {
    const bytes = new TextEncoder().encode('"가나다"');
    expect(await readJsonBody(streamRequest([bytes.slice(0, 2), bytes.slice(2, 5), bytes.slice(5)]), { maxBytes: bytes.length, readTimeoutMs: 100 })).toBe("가나다");
    for (const length of [null, "0"]) {
      const request = streamRequest([bytes.slice(0, 4), bytes.slice(4)], { headers: { ...headers, ...(length === null ? {} : { "content-length": length }) } });
      await expect(readJsonBody(request, { maxBytes: bytes.length - 1, readTimeoutMs: 100 })).rejects.toThrow("PAYLOAD_TOO_LARGE");
      expect(request.body!.locked).toBe(false);
    }
  });
  it("한도와 같은 본문은 허용하고 한 바이트 초과·깨진 UTF-8·JSON은 DB 전에 거부한다", async () => {
    let started = 0;
    const api = new OwnerApi({ transaction() { started++; throw new Error("DB를 열면 안 됩니다."); } } as unknown as Kysely<Database>);
    const exact = new TextEncoder().encode(`"${"a".repeat(bodyLimits.maxBytes - 2)}"`);
    expect((await readJsonBody(streamRequest([exact])) as string).length).toBe(bodyLimits.maxBytes - 2);
    for (const [body, code, status] of [[new Uint8Array(bodyLimits.maxBytes + 1), "PAYLOAD_TOO_LARGE", 413], [new Uint8Array([0xff]), "BAD_REQUEST", 400], [new TextEncoder().encode("{"), "BAD_REQUEST", 400]] as const) {
      const response = await api.command(streamRequest([body]), operation);
      expect(response.status).toBe(status); expect((await response.json()).code).toBe(code);
    }
    expect(started).toBe(0);
  });
  it("총 읽기 기한·취소·원본 읽기 실패 때 cancel과 lock 해제를 보장한다", async () => {
    for (const mode of ["slow", "abort", "error", "oversize"]) {
      const cancelled = vi.fn(() => new Promise<void>(() => {}));
      const controller = new AbortController();
      const stream = new ReadableStream<Uint8Array>({ start(c) { if (mode === "error") c.error(new Error("원문")); }, cancel: cancelled });
      const request = new Request("https://seller.invalid/v1/fixture", { method: "POST", body: stream, signal: controller.signal,
        headers: mode === "oversize" ? { "content-length": "100" } : {}, duplex: "half" } as RequestInit);
      const pending = readJsonBody(request, { maxBytes: 10, readTimeoutMs: 20 });
      if (mode === "abort") controller.abort();
      await expect(pending).rejects.toThrow(mode === "oversize" ? "PAYLOAD_TOO_LARGE" : "BAD_REQUEST");
      expect(request.body!.locked).toBe(false);
      if (mode !== "error") expect(cancelled).toHaveBeenCalledOnce();
    }
  });
  it("작은 본문은 인증 전에 받은 만큼만 저장하고 빈 청크는 저장량을 늘리지 않는다", async () => {
    const bytes = new TextEncoder().encode("{}");
    const request = streamRequest([new Uint8Array(0), bytes.subarray(0, 1), new Uint8Array(0), bytes.subarray(1)]);
    const NativeArray = Uint8Array;
    const allocations: number[] = [];
    vi.stubGlobal("Uint8Array", new Proxy(NativeArray, {
      construct(target, args) {
        if (typeof args[0] === "number") allocations.push(args[0]);
        return Reflect.construct(target, args);
      },
    }));
    const limit = vi.spyOn(transactions, "limitTransaction").mockResolvedValue();
    const sessions = new OwnerSessions("a".repeat(64), "https://seller.invalid");
    let beforeAuthentication: number[] = [];
    const authenticate = vi.spyOn(sessions, "authenticate").mockImplementation(async () => {
      beforeAuthentication = [...allocations];
      throw new ApiError("UNAUTHENTICATED");
    });
    const db = { transaction: () => ({ execute: async (work: (tx: unknown) => Promise<unknown>) => work({}) }) };
    try {
      expect((await new OwnerApi(db as unknown as Kysely<Database>, sessions).command(request, operation)).status).toBe(401);
      expect(authenticate).toHaveBeenCalledOnce();
      expect(beforeAuthentication).toContain(1);
      expect(Math.max(...beforeAuthentication)).toBeLessThanOrEqual(bytes.byteLength * 2);
      expect(beforeAuthentication).not.toContain(bodyLimits.maxBytes);
    } finally { vi.unstubAllGlobals(); limit.mockRestore(); authenticate.mockRestore(); }
  });
  it.each([1024, 16384])("1바이트 청크 %i개의 버퍼 할당 횟수는 로그 상한 이하다", async byteLength => {
    const value = "a".repeat(byteLength - 2);
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    const request = streamRequest(Array.from(bytes, byte => Uint8Array.of(byte)));
    const { body, allocations } = await observeBodyAllocations(request, byteLength);
    expect(body).toBe(value);
    const growths = allocations.filter(size => size > 0);
    expect(growths.length).toBeGreaterThan(0);
    expect(growths.length).toBeLessThanOrEqual(Math.ceil(Math.log2(byteLength)) + 1);
  });
  it("유효한 본문의 두 배 성장도 최대 할당량은 maxBytes 이하다", async () => {
    const bytes = new TextEncoder().encode('"1234567"');
    const maxBytes = 10;
    const split = 6;
    expect(bytes.byteLength).toBeLessThanOrEqual(maxBytes);
    expect(split * 2).toBeGreaterThan(maxBytes);
    const request = streamRequest([bytes.subarray(0, split), bytes.subarray(split)]);
    const { body, allocations } = await observeBodyAllocations(request, maxBytes);
    expect(body).toBe("1234567");
    expect(allocations.filter(size => size > 0).length).toBeGreaterThan(1);
    expect(Math.max(...allocations)).toBeLessThanOrEqual(maxBytes);
  });
  it("청크마다 진행해도 총 읽기 기한을 갱신하지 않는다", async () => {
    let timer: ReturnType<typeof setInterval>;
    const stream = new ReadableStream<Uint8Array>({ start(c) { timer = setInterval(() => c.enqueue(new Uint8Array([32])), 5); }, cancel() { clearInterval(timer); } });
    const request = new Request("https://seller.invalid", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    await expect(readJsonBody(request, { maxBytes: 100, readTimeoutMs: 30 })).rejects.toThrow("BAD_REQUEST");
    expect(request.body!.locked).toBe(false);
  });
  it("잘못된·중복 쿠키는 본문과 DB를 읽기 전에 거부한다", async () => {
    const db = { transaction: vi.fn() };
    const api = new OwnerApi(db as unknown as Kysely<Database>);
    for (const value of ["", "so_session=broken", `${cookie}; ${cookie}`, `${cookie}; so_session`, `${cookie}; so_session =broken`, cookie.replace(".xxx", ".%78xx"), `${cookie}.extra`]) {
      const request = streamRequest([], { headers: { ...headers, cookie: value } });
      expect((await api.command(request, operation)).status).toBe(401);
      expect(() => ownerCredential(request)).toThrow("UNAUTHENTICATED");
    }
    expect(db.transaction).not.toHaveBeenCalled();
  });
  it("잘못된 경로 인코딩은 서비스 생성 전에 400/404다", async () => {
    const create = vi.fn();
    for (const path of ["/v1/commands/%", "/v1/commands/%C0%AF", "/v1/commands/%E0%A4%A", "/v1/absent/%"]) {
      expect([400, 404]).toContain((await routeWebApi(new Request(`https://seller.invalid${path}`), create)).status);
    }
    expect(create).not.toHaveBeenCalled();
  });
});

describe("안전한 오류 분류", () => {
  it("잘못된 manifest digest는 실제 인증의 세션 DB 조회 전에 503으로 닫힌다", async () => {
    const db = new Kysely<Database>({ dialect: {
      createAdapter: () => new PostgresAdapter(), createDriver: () => new DummyDriver(),
      createIntrospector: database => new PostgresIntrospector(database), createQueryCompiler: () => new PostgresQueryCompiler(),
    } });
    const credential = ownerCredential(new Request("https://seller.invalid", { headers: { cookie } }));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await db.transaction().execute(async tx => {
        const lookup = vi.spyOn(tx, "selectFrom");
        try {
          // A valid digest reaches the real session query; the mock DB has no session.
          await expect(new OwnerSessions("a".repeat(64)).authenticate(tx, credential)).rejects.toThrow("UNAUTHENTICATED");
          expect(lookup).toHaveBeenCalledExactlyOnceWith("seller_sessions as session");
          for (const digest of ["", "a".repeat(63), "a".repeat(65), "A".repeat(64), "g".repeat(64), "not-a-digest"]) {
            lookup.mockClear();
            const failure = await new OwnerSessions(digest).authenticate(tx, credential).catch((error: unknown) => error);
            expect(lookup).not.toHaveBeenCalled();
            expect(failure).toEqual(new Error("동의 배포 snapshot 설정이 필요합니다."));
            const response = problemResponse(failure);
            expect(response.status).toBe(503);
            expect(await response.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
          }
        } finally { lookup.mockRestore(); }
      });
    } finally { log.mockRestore(); await db.destroy(); }
  });
  it("공개 Origin은 서버 설정으로만 정하며 누락·잘못된 설정은 닫힌 상태다", () => {
    const request = new Request("http://upstream.invalid:8080", { headers: { origin: "https://seller.invalid", "x-csrf-token": "synthetic", "x-forwarded-host": "seller.invalid", "x-forwarded-proto": "https" } });
    expect(() => new OwnerSessions("a".repeat(64), "https://seller.invalid").verifyWrite(request, tokenHash("synthetic"))).not.toThrow();
    for (const origin of ["", "https://seller.invalid/path", "invalid"]) expect(() => new OwnerSessions("a".repeat(64), origin).verifyWrite(request, tokenHash("synthetic"))).toThrow();
    request.headers.set("origin", "https://attacker.invalid");
    expect(() => new OwnerSessions("a".repeat(64), "https://seller.invalid").verifyWrite(request, tokenHash("synthetic"))).toThrow("CSRF_INVALID");
  });
  it("명명된 G11 재동의만 변환하고 같은 SQLSTATE의 다른 거부는 보존한다", () => {
    expect(authAccessError({ code: "42501", message: "so_assert_auth_access: 현재 필수판 재동의 필요" })).toMatchObject({ code: "RECONSENT_REQUIRED" });
    for (const error of [{ code: "42501", message: "permission denied" }, { code: "23514", message: "so_assert_auth_access: 현재 필수판 재동의 필요" }, { code: "55000", message: "fence" }]) expect(authAccessError(error)).toBe(error);
  });
  it.each([
    ["42501", "so_assert_auth_access: 목적/현재 세션/TTL 무효", 401, "UNAUTHENTICATED"],
    ["42501", "so_assert_auth_access: 잠금 후 TTL 무효", 401, "UNAUTHENTICATED"],
    ["42501", "so_assert_auth_access: 현재 필수판 재동의 필요", 403, "RECONSENT_REQUIRED"],
    ["23514", "so_auth_current_connection: 종료/연결 불명 또는 무효", 403, "OWNER_REQUIRED"],
  ])("G11 %s / %s는 정확한 %s 문제 코드로 응답한다", async (sqlState, message, status, code) => {
    const response = problemResponse(authAccessError({ code: sqlState, message }));
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ status, code });
  });
  it("운영 Origin은 정규 HTTPS만 허용하고 development·test의 로컬 HTTP는 유지한다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (const environment of ["production", "development", "test"]) {
        vi.stubEnv("NODE_ENV", environment);
        for (const origin of ["http://127.0.0.1:23456", "https://seller.invalid"]) {
          const request = new Request("http://internal.invalid", { headers: { origin, "x-csrf-token": "synthetic" } });
          const verify = () => new OwnerSessions("a".repeat(64), origin).verifyWrite(request, tokenHash("synthetic"));
          if (environment === "production" && origin.startsWith("http:")) {
            let failure: unknown;
            try { verify(); } catch (error) { failure = error; }
            expect(failure).toBeInstanceOf(Error);
            const response = problemResponse(failure);
            expect(response.status).toBe(503);
            expect(await response.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
          } else expect(verify).not.toThrow();
        }
        for (const origin of ["https://seller.invalid/", "https://user@seller.invalid", "https://seller.invalid?x=1", "https://SELLER.invalid", "https://seller.invalid:443", "https://seller.invalid#fragment"]) {
          expect(() => new OwnerSessions("a".repeat(64), origin).verifyWrite(new Request("https://seller.invalid"), "")).toThrow("공개 Origin");
        }
      }
    } finally { vi.unstubAllEnvs(); log.mockRestore(); }
  });
  it("예상 밖 오류는 traceId와 허용 분류만 로그로 남긴다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const error = Object.assign(new Error("수취인 010-1234-5678 SQL 원문 token=비밀"), { code: "23514", detail: "PII" });
      const response = problemResponse(error, "server-trace");
      expect(await response.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", traceId: "server-trace" });
      expect(log).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ event: "request_failed", traceId: "server-trace", category: "database_failure" }));
      problemResponse(Object.assign(new Error("SQL"), { code: "57014" }), "timeout-trace");
      expect(JSON.parse(log.mock.calls[1]![0])).toEqual({ event: "request_failed", traceId: "timeout-trace", category: "database_timeout" });
      problemResponse(new ApiError("BAD_REQUEST")); expect(log).toHaveBeenCalledTimes(2);
    } finally { log.mockRestore(); }
  });
});
