import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { LocalTestLogin, localLoginPath, localTestLoginEnabled, type LocalLoginService } from "./local-test-login.ts";
import { localTestPage } from "./local-test-page.ts";
import { ApiError, problemResponse } from "./problem.ts";

export function createLocalWebServer(nextHandler: (request: IncomingMessage, response: ServerResponse) => void | Promise<void>,
  service: LocalLoginService, env: NodeJS.ProcessEnv) {
  const server = createServer((incoming, outgoing) => {
    if (incoming.url?.split("?")[0] !== localLoginPath) { void nextHandler(incoming, outgoing); return; }
    void (async () => {
      if (!localTestLoginEnabled(env, server)) return problemResponse(new ApiError("NOT_FOUND"));
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("서버 주소가 없습니다.");
      const host = `${address.family === "IPv6" ? `[${address.address}]` : address.address}:${address.port}`;
      // The socket supplies the authoritative origin; Host only verifies the request's destination.
      if (incoming.headers.host !== host) return problemResponse(new ApiError("CSRF_INVALID"));
      const headers = new Headers();
      for (let index = 0; index < incoming.rawHeaders.length; index += 2) headers.append(incoming.rawHeaders[index]!, incoming.rawHeaders[index + 1]!);
      const init: RequestInit & { duplex?: "half" } = { method: incoming.method, headers };
      if (incoming.method !== "GET" && incoming.method !== "HEAD") { init.body = Readable.toWeb(incoming) as ReadableStream<Uint8Array>; init.duplex = "half"; }
      return login.handle(new Request(`http://${host}${incoming.url}`, init));
    })().catch(error => problemResponse(error)).then(async response => {
      outgoing.statusCode = response.status;
      for (const [name, value] of response.headers) if (name !== "set-cookie") outgoing.setHeader(name, value);
      if (response.headers.has("set-cookie")) outgoing.setHeader("set-cookie", response.headers.getSetCookie());
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    }).catch(() => outgoing.destroy());
  });
  const login = new LocalTestLogin(server, env, service, localTestPage);
  return server;
}
