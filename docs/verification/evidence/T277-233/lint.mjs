// Node 26, production 빌드 뒤 실행: node docs/verification/evidence/T277-233/lint.mjs <결과 폴더>
// 캡처와 같은 장면(scenes.mjs)을 붙인 화면을 화면 검사(screen-lint)로 보고 결과를 lint.json 하나로 모은다. 서버는 빈 포트에 띄우고 스스로 내린다.
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { quietApi } from "../../../../tests/e2e/empty-states-data.ts";
// SCENES=docs/verification/evidence/T277-305/scenes.mjs처럼 다른 작업의 장면을 쓸 수 있다.
const { scenes } = await import(process.env.SCENES ? pathToFileURL(process.env.SCENES).href : "./scenes.mjs");

const output = process.argv[2];
if (!output) throw new Error("결과 폴더가 필요합니다.");
await mkdir(output, { recursive: true });
const lint = join(homedir(), ".claude/skills/design-charter/scripts/screen-lint/lint.mjs");
const glob = pattern => new RegExp(`${pattern.replace(/[.+^${}()|[\]\\?]/g, "\\$&").replaceAll("**", "\u0000").replaceAll("*", "[^/]*").replaceAll("\u0000", ".*")}$`);
const web = await startSmokeWeb();
const check = async (name, scene) => {
  const routes = [];
  await quietApi({ route: async (pattern, handler) => { routes.unshift([glob(pattern), handler]); }, clock: { setFixedTime: async () => {}, install: async () => {} } }, scene);
  const server = createServer((req, res) => {
    const url = new URL(req.url, web.url);
    const handlers = url.pathname.startsWith("/v1/") ? routes.filter(([pattern]) => pattern.test(url.href)).map(([, handler]) => handler) : [];
    const answer = async () => { const handler = handlers.shift(); if (!handler) { res.writeHead(404); res.end(); return; } await handler({ request: () => ({ url: () => url.href, headers: () => req.headers, method: () => req.method }), fallback: answer, abort: async () => res.destroy(), fulfill: async ({ status = 200, json }) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(json)); } }); };
    if (handlers.length) return void answer();
    const proxy = request(url, { method: req.method, headers: { ...req.headers, host: url.host } }, response => { res.writeHead(response.statusCode, response.headers); response.pipe(res); });
    proxy.on("error", () => { res.writeHead(502); res.end(); });
    req.pipe(proxy);
  });
  server.listen({ host: "127.0.0.1", port: 0, exclusive: true });
  await once(server, "listening");
  const child = spawn(process.execPath, [lint, "--work", "--tokens", "design/base.tokens.json", "--max-lines", "0", "--url", `http://127.0.0.1:${server.address().port}${scene.path ?? "/"}`, "--json", join(output, `${name}.json`)], { stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", data => log += data); child.stderr.on("data", data => log += data);
  await once(child, "exit");
  server.close(); server.closeAllConnections();
  await writeFile(join(output, `${name}.log`), log);
  const line = log.split("\n").filter(text => text.includes("검사: FAIL")).at(-1)?.trim() ?? "결과 없음";
  console.log(`${name} · ${line}`);
  return [name, line];
};
try {
  // 자정을 넘긴 장면은 시각을 바꿔야 나와 주소만으로 열 수 없다.
  const jobs = Object.entries(scenes).filter(([, scene]) => !scene.midnight);
  const results = [];
  await Promise.all(Array.from({ length: 3 }, async () => { for (let job; (job = jobs.shift());) results.push(await check(...job)); }));
  await writeFile(join(output, "lint.json"), JSON.stringify({ head: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), screens: Object.fromEntries(results.sort()) }, null, 1) + "\n");
} finally { await web.close(); }
