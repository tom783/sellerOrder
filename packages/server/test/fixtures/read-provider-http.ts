import { createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { OwnerApi } from "../../src/owner-api.ts";
import { OwnerSessions } from "../../src/auth.ts";
import { ReadProvider } from "../../src/read-provider.ts";
import { routeWebApi } from "../../src/routing.ts";
import type { fixture } from "../pg-fixture.ts";

/** Real owner routes over an exclusively allocated loopback socket. No HTTP stubs. */
export async function readProviderHttp(pg: Awaited<ReturnType<typeof fixture>>, reads = new ReadProvider(),
  probe?: (request: Request, api: OwnerApi) => Promise<Response | undefined>) {
  const api = new OwnerApi(pg.db, new OwnerSessions(pg.manifestDigest), undefined, reads);
  let base = "";
  const server = createServer((incoming, outgoing) => { void (async () => {
    const request = new Request(`${base}${incoming.url}`, { method: incoming.method, headers: incoming.headers as Record<string, string> });
    const response = (await probe?.(request, api)) ?? await routeWebApi(request, () => api);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(await response.text());
  })().catch(() => outgoing.destroy()); });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, api, get(path: string, token: string) { return fetch(`${base}/v1${path}`, { headers: { cookie: `so_session=${token}` } }); },
    async close() { await new Promise<void>(resolve => server.close(() => resolve())); } };
}
