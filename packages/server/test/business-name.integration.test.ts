import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { OwnerApi } from "../src/owner-api.ts";
import { OwnerSessions } from "../src/auth.ts";
import { routeWebApi } from "../src/routing.ts";

let pg: Awaited<ReturnType<typeof fixture>>;
let owner: Awaited<ReturnType<typeof pg.owner>>, other: Awaited<ReturnType<typeof pg.owner>>, api: OwnerApi, sessions: OwnerSessions;
const base = "http://127.0.0.1:17430";
beforeAll(async () => {
  pg = await fixture(); owner = await pg.owner("옛 닉네임"); other = await pg.owner("다른 닉네임");
  sessions = new OwnerSessions(pg.manifestDigest, base);
  api = new OwnerApi(pg.db, sessions);
});
afterAll(async () => { await pg?.close(); });
function call(method: string, body?: unknown, credential = owner, overrides: Record<string, string> = {}) {
  return routeWebApi(new Request(`${base}/v1/seller/business-name`, { method,
    headers: { cookie: `so_session=${credential.token}`, origin: base, "x-csrf-token": credential.csrf, "idempotency-key": randomUUID(), "content-type": "application/json", ...overrides },
    ...(method === "PUT" ? { body: JSON.stringify(body) } : {}) }), () => api);
}

function startReads() {
  const claim = `/claims/${randomUUID()}`;
  return ["/seller/business-name", claim, `${claim}/manual-message`].map(path =>
    routeWebApi(new Request(`${base}/v1${path}`, { headers: { cookie: `so_session=${owner.token}` } }), () => api));
}

async function expectReadDeadline(reads: Promise<Response>[]) {
  const responses = await Promise.race([Promise.all(reads), delay(11_000, undefined, { ref: false }).then(() => {
    throw new Error("11초가 지나도 조회 응답 없음");
  })]);
  for (const response of responses) {
    expect(response.status).toBe(503);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(await response.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
  }
}

describe("조회 요청의 전체 10초 한도", () => {
  it("풀이 가득 차면 조회와 저장이 모두 503으로 끝나고, 같은 키로 재요청하면 한 번만 저장된다", async () => {
    const writer = await pg.owner("연결 대기 저장 시험");
    const headers = { "idempotency-key": randomUUID() };
    const save = () => call("PUT", { businessName: "연결을 기다린 저장" }, writer, headers);
    const held = await Promise.all(Array.from({ length: pg.pool.options.max! }, () => pg.pool.connect()));
    const authenticated = vi.spyOn(sessions, "authenticate");
    const reads = startReads();
    const pending = save();
    try {
      try {
        await expectReadDeadline([...reads, pending]);
        expect(authenticated).not.toHaveBeenCalled();
      } finally {
        for (const client of held) client.release();
        await Promise.all([...reads, pending]);
      }
      await expect.poll(() => pg.pool.idleCount).toBe(held.length);
      expect(authenticated).not.toHaveBeenCalled();
      expect((await pg.setup.query("SELECT business_name FROM sellers WHERE id=$1", [writer.sellerId])).rows[0].business_name).toBeNull();
      expect((await pg.setup.query("SELECT count(*)::int AS n FROM command_receipts WHERE seller_id=$1", [writer.sellerId])).rows[0].n).toBe(0);
      const saved = await save();
      expect(saved.status).toBe(200);
      expect(saved.headers.get("idempotency-replayed")).toBe("false");
      expect(await saved.json()).toEqual({ businessName: "연결을 기다린 저장", isSet: true });
      expect((await save()).headers.get("idempotency-replayed")).toBe("true");
      expect(pg.pool.waitingCount).toBe(0);
      expect(pg.pool.idleCount).toBe(held.length);
    } finally {
      authenticated.mockRestore();
    }
  }, 20_000);

  it("연결 대기 뒤 각 문장이 한도보다 짧아도 전체 10초에 DB 트랜잭션을 끊는다", async () => {
    const held = await Promise.all(Array.from({ length: pg.pool.options.max! }, () => pg.pool.connect()));
    const cancelled: unknown[] = [];
    const authenticate = sessions.authenticate.bind(sessions);
    const slow = vi.spyOn(sessions, "authenticate").mockImplementation(async (tx, credential) => {
      await sql`select pg_sleep(4)`.execute(tx);
      try { await sql`select pg_sleep(4)`.execute(tx); }
      catch (error) { cancelled.push(error); throw error; }
      return authenticate(tx, credential);
    });
    const reads = startReads();
    const checked = expectReadDeadline(reads);
    await delay(4_000);
    for (const client of held) client.release();
    try {
      await checked;
      await expect.poll(() => cancelled.map(error => (error as { code?: string }).code)).toEqual(["25P04", "25P04", "25P04"]);
    } finally {
      await Promise.all(reads);
      slow.mockRestore();
    }
  }, 20_000);
});

describe("사업자명 설정의 실제 PG17·인증 경계", () => {
  it("기존 닉네임은 노출하지 않고 입력·정규화·변경을 판매자별로 반영한다", async () => {
    expect(await (await call("GET")).json()).toEqual({ businessName: null, isSet: false });
    expect(await (await call("PUT", { businessName: "가" })).json()).toEqual({ businessName: "가", isSet: true });
    expect(await (await call("PUT", { businessName: "  Cafe\u0301  " })).json()).toEqual({ businessName: "Café", isSet: true });
    expect(await (await call("GET", undefined, other)).json()).toEqual({ businessName: null, isSet: false });
    expect(await (await call("PUT", { businessName: "😀".repeat(100) })).json()).toEqual({ businessName: "😀".repeat(100), isSet: true });
    const row = (await pg.setup.query("SELECT name,business_name FROM sellers WHERE id=$1", [owner.sellerId])).rows[0];
    expect(row).toEqual({ name: "옛 닉네임", business_name: "😀".repeat(100) });
  });
  it("빈 값·공백·제어·보이지 않는 문자·101자를 거부하고 저장된 이름을 보존한다", async () => {
    for (const businessName of [null, "", " \u3000", "\u200b\u0300", "\u0e31", "a\n", "a\u0000", "a\u2028b", "a\u2029b", "\uD800", "😀".repeat(101)]) {
      const response = await call("PUT", { businessName });
      expect(response.status, JSON.stringify(businessName)).toBe(422);
      expect((await response.json()).code).toBe("VALIDATION_FAILED");
    }
    expect((await call("PUT", { businessName: "valid", extra: true })).status).toBe(422);
    expect(await (await call("GET")).json()).toEqual({ businessName: "😀".repeat(100), isSet: true });
  });
  it("인증·CSRF·Origin이 없으면 저장하지 않는다", async () => {
    expect((await call("GET", undefined, owner, { cookie: "" })).status).toBe(401);
    expect((await call("PUT", { businessName: "변경" }, owner, { origin: "https://evil.invalid" })).status).toBe(403);
    expect((await call("PUT", { businessName: "변경" }, owner, { "x-csrf-token": "bad" })).status).toBe(403);
    expect(await (await call("GET")).json()).toEqual({ businessName: "😀".repeat(100), isSet: true });
  });
  it("같은 키는 현재 값을 재투영하고 이전 이름을 다시 쓰지 않으며 다른 입력은 충돌한다", async () => {
    const key = randomUUID();
    expect((await call("PUT", { businessName: "처음" }, owner, { "idempotency-key": key })).status).toBe(200);
    expect((await call("PUT", { businessName: "나중" })).status).toBe(200);
    const replay = await call("PUT", { businessName: "처음" }, owner, { "idempotency-key": key });
    expect(replay.headers.get("idempotency-replayed")).toBe("true");
    expect(await replay.json()).toEqual({ businessName: "나중", isSet: true });
    expect((await call("PUT", { businessName: "다름" }, owner, { "idempotency-key": key })).status).toBe(409);
  });
  it("동시 같은 키 재전송은 한 번 저장하고 결과를 재생한다", async () => {
    const key = randomUUID();
    const results = await Promise.all([call("PUT", { businessName: "동시" }, owner, { "idempotency-key": key }), call("PUT", { businessName: "동시" }, owner, { "idempotency-key": key })]);
    expect(results.map(response => response.status)).toEqual([200, 200]);
    expect(results.map(response => response.headers.get("idempotency-replayed")).sort()).toEqual(["false", "true"]);
    expect(await (await call("GET")).json()).toEqual({ businessName: "동시", isSet: true });
  });
});
