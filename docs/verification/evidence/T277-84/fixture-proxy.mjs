// 실행: Node 26.15.0 fixture-proxy.mjs <이 워크트리 production URL> <출력 URL 파일>
// 화면 검사 전용 합성 읽기 응답. 제품 서버·실제 공급자를 변경하지 않는다.
import { createServer, request } from "node:http";
import { writeFile } from "node:fs/promises";
import { dashboard, productPage, products, orders } from "../../../../tests/e2e/fixtures.ts";
const [upstream, output] = process.argv.slice(2);
const server = createServer((req, res) => {
  const url = new URL(req.url, upstream);
  const data = url.pathname === "/v1/dashboard" ? dashboard
    : url.pathname === "/v1/products" ? productPage
    : url.pathname.startsWith("/v1/products/") ? products.find(item => item.id === decodeURIComponent(url.pathname.split("/").at(-1)))
    : url.pathname === "/v1/orders" ? { items: orders, asOf: dashboard.asOf, hasMore: false, nextCursor: null } : undefined;
  if (data) { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(data)); return; }
  const proxy = request(url, { method: req.method, headers: { ...req.headers, host: new URL(upstream).host } }, response => {
    res.writeHead(response.statusCode, response.headers); response.pipe(res);
  });
  proxy.on("error", () => { res.writeHead(502); res.end(); });
  req.pipe(proxy);
});
server.listen({ host: "127.0.0.1", port: 0, exclusive: true }, async () => {
  const url = `http://127.0.0.1:${server.address().port}`;
  await writeFile(output, url);
  console.log(url);
});
process.on("SIGTERM", () => server.close(() => process.exit(0)));
