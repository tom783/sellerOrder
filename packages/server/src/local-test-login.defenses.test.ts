import { createServer } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalTestLogin, localLoginPath } from "./local-test-login.ts";
import { newSessionToken, type SessionKind } from "./auth-cookies.ts";

const base = "http://127.0.0.1:18430";
const enabled = { NODE_ENV: "development", LOCAL_TEST_LOGIN_ENABLED: "true", EXTERNAL_SERVICES_MODE: "mock" };
const issuedAt = new Date("2026-12-15T00:00:00.000Z");
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

async function fixture(kind: SessionKind = "signup") {
  // No listen/fetch: only the controller's socket metadata is simulated.
  const server = createServer();
  vi.spyOn(server, "address").mockReturnValue({ address: "127.0.0.1", family: "IPv4", port: 18430 });
  vi.spyOn(server, "listening", "get").mockReturnValue(true);
  const session = { kind, token: newSessionToken("00000000-0000-4000-8000-000000000064"), expiresAt: new Date(issuedAt.getTime() + 3_600_000) };
  const login = vi.fn(async () => session);
  const controller = new LocalTestLogin(server, enabled, { login }, flow => flow);
  const page = await controller.handle(new Request(`${base}${localLoginPath}`));
  expect(page.status).toBe(200);
  const flow = await page.text();
  const cookie = page.headers.getSetCookie()[0]!.split(";")[0]!;
  const submit = (submittedCookie = cookie) => controller.handle(new Request(`${base}${localLoginPath}`, {
    method: "POST", headers: { origin: base, cookie: submittedCookie, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ flow, label: "synthetic_64" }),
  }));
  return { controller, login, session, submit, flow };
}

describe("시험 로그인 flow·쿠키 방어 계약(인프로세스)", () => {
  it.each([
    [599_999, 303], [600_000, 403], [600_001, 403], [-1, 403],
  ])("발급 후 %i ms에서 상태 %i이며 10분 경계부터 발급하지 않는다", async (elapsed, status) => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(issuedAt);
    const { submit, login } = await fixture();
    vi.setSystemTime(issuedAt.getTime() + elapsed);
    const response = await submit();
    expect(response.status).toBe(status);
    if (status === 403) {
      expect(await response.json()).toMatchObject({ code: "CSRF_INVALID" });
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(login).not.toHaveBeenCalled();
    } else expect(login).toHaveBeenCalledExactlyOnceWith("synthetic_64", { signal: expect.any(AbortSignal), remaining: expect.any(Function) });
  });

  it("같이 서명된 다른 flow의 쿠키도 폼 flow와 다르면 발급 전에 거부한다", async () => {
    const { controller, flow, submit, login } = await fixture();
    const other = await controller.handle(new Request(`${base}${localLoginPath}`));
    const otherFlow = await other.text(); expect(otherFlow).not.toBe(flow);
    const otherCookie = other.headers.getSetCookie()[0]!.split(";")[0]!;
    for (const cookie of [otherCookie, "", `${otherCookie}; ${otherCookie}`]) {
      const response = await submit(cookie);
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "CSRF_INVALID" });
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(login).not.toHaveBeenCalled();
    }
    expect((await submit()).status).toBe(303);
    expect(login).toHaveBeenCalledExactlyOnceWith("synthetic_64", { signal: expect.any(AbortSignal), remaining: expect.any(Function) });
  });

  it.each([
    ["signup", "so_signup", ["so_reconsent", "so_session"]],
    ["reconsent", "so_reconsent", ["so_signup", "so_session"]],
    ["owner", "so_session", ["so_signup", "so_reconsent"]],
  ] as const)("%s 발급 성공 뒤 다른 두 종류의 쿠키를 만료한다", async (kind, name, expired) => {
    const { submit, login, session } = await fixture(kind);
    const response = await submit();
    expect(response.status).toBe(303);
    expect(login).toHaveBeenCalledExactlyOnceWith("synthetic_64", { signal: expect.any(AbortSignal), remaining: expect.any(Function) });
    const cookies = response.headers.getSetCookie();
    expect(cookies).toHaveLength(3);
    expect(cookies).toContain(`${name}=${session.token}; Path=/v1; HttpOnly; SameSite=Lax; Expires=${session.expiresAt.toUTCString()}; Secure`);
    for (const other of expired) expect(cookies).toContain(`${other}=; Path=/v1; HttpOnly; SameSite=Lax; Max-Age=0; Secure`);
  });
});
