// 화면 검사 전용: 캡처와 같은 합성 자료를 붙인 이 워크트리의 빌드를 빈 포트에 띄운다.
// SEARCH=<검색어>를 붙이면 홈의 검색 칸에 그 말을 넣은 화면이 된다(홈은 검색어를 주소에서 읽지 않는다).
// SCENE=many|partial|checking|failed|loading|long node docs/verification/evidence/T277-230/serve.mjs -- <명령> [인자…]  (명령 속 {url}을 주소로 바꿔 실행한 뒤 스스로 내린다)
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { afterDueRow, allRows, batchRow, deadlineRow, listApi, longRow, manyBatches, unlinkedClaimRow } from "../../../../tests/e2e/task-list-data.ts";

const many = { items: [deadlineRow, ...manyBatches.map(item => batchRow(item)), ...allRows.slice(4)], rows: manyBatches };
const scenes = { many, partial: { partial: true, check: "failed" }, checking: { partial: true, check: "checking" }, failed: { status: 503 }, loading: { hold: new Promise(() => {}) }, long: { items: [longRow, afterDueRow, unlinkedClaimRow, ...allRows] } };
const routes = [];
const glob = pattern => new RegExp(`${pattern.replace(/[.+^${}()|[\]\\?]/g, "\\$&").replaceAll("**", "\u0000").replaceAll("*", "[^/]*").replaceAll("\u0000", ".*")}$`);
await listApi({ route: async (pattern, handler) => { routes.unshift([glob(pattern), handler]); }, clock: { setFixedTime: async () => {} } }, scenes[process.env.SCENE] ?? {});
// 화면이 살아날 때까지 되풀이해 보이는 검색 칸에 넣고 찾는다.
const search = `const word = ${JSON.stringify(process.env.SEARCH ?? "")}; const timer = setInterval(() => {
  if (document.querySelector(".search-empty")) return clearInterval(timer);
  const input = [...document.querySelectorAll(".home-search input")].find(item => item.offsetParent); if (!input) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, word); input.dispatchEvent(new Event("input", { bubbles: true })); setTimeout(() => input.form.requestSubmit(), 20); }, 100);`;
const web = await startSmokeWeb();
const server = createServer((req, res) => {
  const url = new URL(req.url, web.url);
  const matches = url.pathname.startsWith("/v1/") ? routes.filter(([pattern]) => pattern.test(url.href)) : [];
  if (matches.length) {
    const run = index => matches[index][1]({ request: () => ({ url: () => url.href }), fallback: () => run(index + 1), fulfill: async ({ status = 200, json }) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(json)); } });
    void run(0);
    return;
  }
  if (url.pathname === "/__search.js") { res.writeHead(200, { "content-type": "text/javascript" }); res.end(search); return; }
  const proxy = request(url, { method: req.method, headers: { ...req.headers, host: url.host, "accept-encoding": "identity" } }, response => {
    if (process.env.SEARCH && response.headers["content-type"]?.startsWith("text/html")) {
      const { "content-length": _, ...headers } = response.headers; res.writeHead(response.statusCode, headers);
      response.pipe(res, { end: false }); response.on("end", () => res.end('<script src="/__search.js"></script>')); return;
    }
    res.writeHead(response.statusCode, response.headers); response.pipe(res); });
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
