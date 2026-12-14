import { once } from "node:events";
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createLocalWebServer } from "../src/local-web-server.ts";
import { newSessionToken } from "../src/auth-cookies.ts";

describe("개발 전용 Node HTTP 경계", () => {
  it("실제 listen 주소에서 정상 브라우저 진입·동일 Origin 제출만 허용하며 전달 헤더와 다른 Origin은 거절한다", async () => {
    let logins = 0;
    const server = createLocalWebServer((_request, response) => { response.statusCode = 404; response.end(); }, {
      async login(label) { expect(label).toBe("seller"); logins++; return { kind: "signup", token: newSessionToken(randomUUID()), expiresAt: new Date(Date.now() + 60_000) }; },
    }, { NODE_ENV: "development", LOCAL_TEST_LOGIN_ENABLED: "true", EXTERNAL_SERVICES_MODE: "mock" });
    server.listen(0, "127.0.0.1"); await once(server, "listening");
    try {
      const address = server.address(); if (!address || typeof address === "string") throw new Error("시험 포트 없음");
      const base = `http://127.0.0.1:${address.port}`, url = `${base}/v1/auth/local-test/login`;
      const page = await fetch(url); expect(page.status).toBe(200);
      expect(page.headers.get("referrer-policy")).toBe("same-origin");
      const html = await page.text(), flow = /name="flow" value="([^"]+)"/.exec(html)![1]!;
      expect(html).toContain("시험 계정으로 로그인");
      const cookie = page.headers.getSetCookie()[0]!.split(";")[0]!;
      const submit = (origin: string, extra: Record<string, string> = {}) => fetch(url, { method: "POST", redirect: "manual",
        headers: { origin, cookie, ...extra }, body: new URLSearchParams({ flow, label: "seller" }) });
      expect((await submit("https://attacker.invalid")).status).toBe(403);
      expect((await submit("null")).status).toBe(403);
      expect((await submit(base, { "x-forwarded-host": "127.0.0.1" })).status).toBe(403);
      expect((await submit(base, { "x-forwarded-for": "127.0.0.1" })).status).toBe(403);
      expect(logins).toBe(0);
      const response = await submit(base); expect(response.status).toBe(303);
      expect(response.headers.getSetCookie().some(cookie => cookie.startsWith("so_signup=") && cookie.endsWith("; Secure"))).toBe(true);
      expect(logins).toBe(1);
    } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  });
});
