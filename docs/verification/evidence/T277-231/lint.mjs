// Node 26, production 빌드 뒤 실행: node docs/verification/evidence/T277-231/lint.mjs <결과 폴더>
// 캡처와 같은 장면(scenes.mjs)을 붙인 화면을 화면 검사(screen-lint)로 보고 결과를 lint.json 하나로 모은다. 서버는 빈 포트에 띄우고 스스로 내린다.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { detailApi } from "../../../../tests/e2e/task-detail-data.ts";
import { scenes } from "./scenes.mjs";

const output = process.argv[2];
if (!output) throw new Error("결과 폴더가 필요합니다.");
await mkdir(output, { recursive: true });
const lint = join(homedir(), ".claude/skills/design-charter/scripts/screen-lint/lint.mjs");
const glob = pattern => new RegExp(`${pattern.replace(/[.+^${}()|[\]\\?]/g, "\\$&").replaceAll("**", "\u0000").replaceAll("*", "[^/]*").replaceAll("\u0000", ".*")}$`);
const web = await startSmokeWeb();
const check = async (name, scene) => {
  const routes = [];
  await detailApi({ route: async (pattern, handler) => { routes.unshift([glob(pattern), handler]); }, clock: { setFixedTime: async () => {}, install: async () => {} } }, scene);
  const server = createServer((req, res) => {
    const url = new URL(req.url, web.url);
    const match = url.pathname.startsWith("/v1/") && routes.find(([pattern]) => pattern.test(url.href));
    if (match) return void match[1]({ request: () => ({ url: () => url.href, headers: () => req.headers, method: () => req.method }), abort: async () => res.destroy(), fulfill: async ({ status = 200, json }) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(json)); } });
    const proxy = request(url, { method: req.method, headers: { ...req.headers, host: url.host } }, response => { res.writeHead(response.statusCode, response.headers); response.pipe(res); });
    proxy.on("error", () => { res.writeHead(502); res.end(); });
    req.pipe(proxy);
  });
  server.listen({ host: "127.0.0.1", port: 0, exclusive: true });
  await once(server, "listening");
  const json = join(output, `${name}.json`);
  const child = spawn(process.execPath, [lint, "--work", "--tokens", "design/base.tokens.json", "--url", `http://127.0.0.1:${server.address().port}${scene.path ?? "/?product=product-1"}`, "--json", json], { stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", data => log += data); child.stderr.on("data", data => log += data);
  const [code] = await once(child, "exit");
  server.close(); server.closeAllConnections();
  await writeFile(join(output, `${name}.log`), log);
  console.log(`${name} · ${code} · ${log.split("\n").filter(line => line.includes("검사: FAIL")).at(-1) ?? "결과 없음"}`);
  return [name, JSON.parse(await readFile(json, "utf8").catch(() => "null"))];
};
try {
  // 누르거나 읽기가 실패한 뒤에만 나오는 장면은 주소만으로 열 수 없어 뺀다.
  const jobs = [...Object.entries(scenes).filter(([, scene]) => !scene.stale), ["product-screen", { tasks: [], path: "/products/product-1" }]];
  const results = [];
  await Promise.all(Array.from({ length: 3 }, async () => { for (let job; (job = jobs.shift());) results.push(await check(...job)); }));
  await writeFile(join(output, "lint.json"), JSON.stringify(Object.fromEntries(results.sort()), null, 1) + "\n");
} finally { await web.close(); }
