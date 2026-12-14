import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLocalWebServer } from "./local-web-server.ts";
import { localLoginPath } from "./local-test-login.ts";

const host = "127.0.0.1:18430";
const enabled = { NODE_ENV: "development", LOCAL_TEST_LOGIN_ENABLED: "true", EXTERNAL_SERVICES_MODE: "mock" };
afterEach(() => vi.restoreAllMocks());

function fixture() {
  const env = { ...enabled };
  const login = vi.fn(async () => { throw new Error("거부 요청은 신원 확인부를 호출하면 안 됩니다."); });
  const next = vi.fn();
  const server = createLocalWebServer(next, { login }, env);
  vi.spyOn(server, "address").mockReturnValue({ address: "127.0.0.1", family: "IPv4", port: 18430 });
  vi.spyOn(server, "listening", "get").mockReturnValue(true);
  return { server, env, login, next };
}

// Invoke the real HTTP listener without opening a socket or issuing network traffic.
function request(server: Server, headers: Record<string, string>, method = "GET") {
  const incoming = Object.assign(Readable.from([]), { url: localLoginPath, method, headers, rawHeaders: Object.entries(headers).flat() });
  return new Promise<{ status: number; headers: Map<string, unknown>; body: string }>((resolve, reject) => {
    const written = new Map<string, unknown>();
    const outgoing = { statusCode: 200, setHeader: (name: string, value: unknown) => written.set(name, value),
      end(body: Buffer) { resolve({ status: outgoing.statusCode, headers: written, body: body.toString() }); }, destroy: reject };
    server.emit("request", incoming as IncomingMessage, outgoing as unknown as ServerResponse);
  });
}

describe("로컬 HTTP 진입 방어(인프로세스)", () => {
  it("소켓 주소와 다른 Host는 폼 쿠키도 신원 호출도 없이 차단한다", async () => {
    const { server, login, next } = fixture();
    for (const method of ["GET", "POST"]) {
      const response = await request(server, { host: "other.example.test:18430" }, method);
      expect(response.status).toBe(403);
      expect(JSON.parse(response.body)).toMatchObject({ code: "CSRF_INVALID" });
      expect(response.headers.has("set-cookie")).toBe(false);
    }
    expect(login).not.toHaveBeenCalled(); expect(next).not.toHaveBeenCalled();
    const allowed = await request(server, { host });
    expect(allowed.status).toBe(200); expect(allowed.headers.has("set-cookie")).toBe(true);
  });

  it("서버 활성 게이트는 생성 후 꺼진 설정도 매 요청에 확인한다", async () => {
    const { server, env, login, next } = fixture();
    expect((await request(server, { host })).status).toBe(200);
    // The controller captured its own env; this exercises the outer server gate separately.
    env.LOCAL_TEST_LOGIN_ENABLED = "false";
    for (const method of ["GET", "POST"]) {
      const response = await request(server, { host }, method);
      expect(response.status).toBe(404);
      expect(JSON.parse(response.body)).toMatchObject({ code: "NOT_FOUND" });
      expect(response.headers.has("set-cookie")).toBe(false);
    }
    expect(login).not.toHaveBeenCalled(); expect(next).not.toHaveBeenCalled();
  });
});
