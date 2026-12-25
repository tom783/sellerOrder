// 화면 검사 전용: 캡처와 같은 합성 자료를 붙인 이 워크트리의 빌드를 빈 포트에 띄운다.
// SCENE=failed|checking|sent|partial|partial-checking node docs/verification/evidence/T277-232/serve.mjs -- <명령> [인자…]  (명령 속 {url}을 주소로 바꿔 실행한 뒤 스스로 내린다)
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { allSent, dispatchApi, nothingRead, unknownCounts } from "../../../../tests/e2e/dispatch-fixture.ts";

const scenes = { failed: { ...nothingRead, check: "failed" }, checking: { ...nothingRead, check: "checking" }, sent: allSent, partial: { check: "failed", counts: unknownCounts }, "partial-checking": { check: "checking", counts: unknownCounts } };
const routes = [];
const glob = pattern => new RegExp(`${pattern.replace(/[.+^${}()|[\]\\?]/g, "\\$&").replaceAll("**", "\u0000").replaceAll("*", "[^/]*").replaceAll("\u0000", ".*")}$`);
await dispatchApi({ route: async (pattern, handler) => { routes.unshift([glob(pattern), handler]); }, clock: { setFixedTime: async () => {} } }, scenes[process.env.SCENE] ?? {});
const web = await startSmokeWeb();
const server = createServer((req, res) => {
  const url = new URL(req.url, web.url);
  const matches = url.pathname.startsWith("/v1/") ? routes.filter(([pattern]) => pattern.test(url.href)) : [];
  if (matches.length) {
    const run = index => matches[index][1]({ request: () => ({ url: () => url.href }), fallback: () => run(index + 1), fulfill: async ({ status = 200, json }) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(json)); } });
    void run(0);
    return;
  }
  const proxy = request(url, { method: req.method, headers: { ...req.headers, host: url.host } }, response => { res.writeHead(response.statusCode, response.headers); response.pipe(res); });
  proxy.on("error", () => { res.writeHead(502); res.end(); });
  req.pipe(proxy);
});
server.listen({ host: "127.0.0.1", port: 0, exclusive: true });
await once(server, "listening");
const [command, ...args] = process.argv.slice(process.argv.indexOf("--") + 1);
try {
  const child = spawn(command, args.map(arg => arg.replaceAll("{url}", `http://127.0.0.1:${server.address().port}`)), { stdio: "inherit" });
  [process.exitCode] = await once(child, "exit");
} finally { server.close(); await web.close(); }
