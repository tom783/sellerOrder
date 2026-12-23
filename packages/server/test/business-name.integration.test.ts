import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { OwnerApi } from "../src/owner-api.ts";
import { OwnerSessions } from "../src/auth.ts";
import { routeWebApi } from "../src/routing.ts";

let pg: Awaited<ReturnType<typeof fixture>>;
let owner: Awaited<ReturnType<typeof pg.owner>>, other: Awaited<ReturnType<typeof pg.owner>>, api: OwnerApi;
const base = "http://127.0.0.1:17430";
beforeAll(async () => {
  pg = await fixture(); owner = await pg.owner("옛 닉네임"); other = await pg.owner("다른 닉네임");
  api = new OwnerApi(pg.db, new OwnerSessions(pg.manifestDigest, base));
});
afterAll(async () => { await pg?.close(); });
function call(method: string, body?: unknown, credential = owner, overrides: Record<string, string> = {}) {
  return routeWebApi(new Request(`${base}/v1/seller/business-name`, { method,
    headers: { cookie: `so_session=${credential.token}`, origin: base, "x-csrf-token": credential.csrf, "idempotency-key": randomUUID(), "content-type": "application/json", ...overrides },
    ...(method === "PUT" ? { body: JSON.stringify(body) } : {}) }), () => api);
}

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
