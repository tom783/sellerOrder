import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb } from "@sellerorder/db";
import type { SellerAuthApi } from "@sellerorder/server";
import { GET, POST } from "./route.ts";

vi.mock("@sellerorder/db", () => ({ createDb: vi.fn(() => { throw new Error("인증 거부 전에 DB를 열면 안 됩니다."); }) }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
const routes = [
  ["GET", "/v1/session", "getSession"],
  ["GET", "/v1/auth/consents", "getConsentDocuments"],
  ["POST", "/v1/auth/signup/consents", "submitSignupConsents"],
  ["POST", "/v1/auth/reconsents", "submitReconsents"],
  ["POST", "/v1/auth/logout", "logoutSeller"],
] as const;

describe("공유 인증 route의 명시 서비스 주입 계약", () => {
  it.each(routes)("%s %s는 인증 서비스가 없으면 DB·쿠키 발급 없이 401이다", async (method, path) => {
    vi.stubGlobal("sellerOrderAuthApi", undefined); vi.stubGlobal("sellerOrderOwnerApi", undefined);
    const request = new Request(`http://127.0.0.1${path}`, { method });
    const response = await (method === "GET" ? GET : POST)(request);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(createDb).not.toHaveBeenCalled();
  });
  it.each(routes)("%s %s는 주입한 서비스의 %s에 같은 요청을 넘긴다", async (method, path, operation) => {
    const handle = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("sellerOrderAuthApi", { [operation]: handle } as unknown as SellerAuthApi);
    const request = new Request(`http://127.0.0.1${path}`, { method });
    expect((await (method === "GET" ? GET : POST)(request)).status).toBe(204);
    expect(handle).toHaveBeenCalledExactlyOnceWith(request);
    expect(createDb).not.toHaveBeenCalled();
  });
});
