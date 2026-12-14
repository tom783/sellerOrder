import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { afterEach, describe, expect, it } from "vitest";
import { localTestLoginEnabled, LocalTestLogin } from "./local-test-login.ts";
import { randomUUID } from "node:crypto";
import { newSessionToken } from "./auth-cookies.ts";

const servers: Server[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())))); });
const enabled = { NODE_ENV: "development", LOCAL_TEST_LOGIN_ENABLED: "true", EXTERNAL_SERVICES_MODE: "mock" };
async function bound(host: string) {
  const server = createServer(); servers.push(server); server.listen(0, host); await once(server, "listening"); return server;
}
describe("시험 로그인 실제 서버 바인딩 게이트", () => {
  it("정확한 development·true·mock·실제 loopback이 모두 있어야 켜진다", async () => {
    const server = await bound("127.0.0.1"); expect(localTestLoginEnabled(enabled, server)).toBe(true);
    const cases = [{}, { ...enabled, NODE_ENV: "production" }, { ...enabled, NODE_ENV: "test" }, { ...enabled, EXTERNAL_SERVICES_MODE: "" },
      { ...enabled, EXTERNAL_SERVICES_MODE: "local" }, { ...enabled, EXTERNAL_SERVICES_MODE: "real" }, { ...enabled, LOCAL_TEST_LOGIN_ENABLED: "TRUE" },
      { ...enabled, LOCAL_TEST_LOGIN_ENABLED: "" }, { ...enabled, K_SERVICE: "합성" }, { ...enabled, GOOGLE_CLOUD_PROJECT: "합성" }];
    for (const env of cases) expect(localTestLoginEnabled(env, server), JSON.stringify(env)).toBe(false);
    expect(localTestLoginEnabled(enabled, await bound("0.0.0.0"))).toBe(false);
    expect(localTestLoginEnabled(enabled, createServer())).toBe(false);
  });
  it("loopback 서버에서 정상 Origin·서명된 화면 문맥으로만 신원 확인부를 호출한다", async () => {
    const server = await bound("127.0.0.1"), address = server.address();
    if (!address || typeof address === "string") throw new Error("시험 포트 없음");
    const base = `http://127.0.0.1:${address.port}`, url = `${base}/v1/auth/local-test/login`;
    let calls = 0;
    const controller = new LocalTestLogin(server, enabled, { async login() { calls++; return { kind: "signup", token: newSessionToken(randomUUID()), expiresAt: new Date(Date.now() + 60_000) }; } }, flow => flow);
    const page = await controller.handle(new Request(url)); expect(page.status).toBe(200);
    const flow = await page.text(), cookie = page.headers.get("set-cookie")!.split(";")[0]!;
    const submit = (origin = base, submitted = flow, extra: Record<string, string> = {}) => new Request(url, { method: "POST", headers: { origin, cookie, "content-type": "application/x-www-form-urlencoded", ...extra }, body: new URLSearchParams({ flow: submitted, label: "seller" }) });
    expect((await controller.handle(submit("https://attacker.invalid"))).status).toBe(403);
    expect((await controller.handle(submit(base, "invalid"))).status).toBe(403);
    expect((await controller.handle(submit(base, flow, { "x-forwarded-for": "127.0.0.1" }))).status).toBe(403);
    expect(calls).toBe(0);
    expect((await controller.handle(submit())).status).toBe(303); expect(calls).toBe(1);
    const disabled = new LocalTestLogin(server, { ...enabled, NODE_ENV: "production" }, controller.service, controller.page);
    expect((await disabled.handle(submit())).status).toBe(404); expect(calls).toBe(1);
  });
});
