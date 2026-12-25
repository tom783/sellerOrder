import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createViteServer } from "vitest/node";

/** 제품 화면에 아직 길이 없는 부품을 실제 부품과 실제 CSS로 띄운다. code는 #root에 그리는 모듈이고 다 그리면 window.ready를 켠다. */
export async function mountServer(name: string, code: string) {
  const file = `/${name}-mount.js`;
  const cacheDir = await mkdtemp(join(tmpdir(), `${name}-`));
  const vite = await createViteServer({ root: fileURLToPath(new URL("../../apps/web/", import.meta.url)), configFile: false, appType: "custom", logLevel: "error", cacheDir,
    optimizeDeps: { include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "next/link", "next/navigation", "zod"], noDiscovery: true },
    oxc: { jsx: { runtime: "automatic" } }, server: { middlewareMode: true, hmr: false, ws: false },
    // Next처럼 그림을 { src }로 준다.
    plugins: [{ name: `${name}-mount`, enforce: "pre", resolveId: id => id === file ? id : null, load: id => id === file ? code : id.endsWith(".svg") ? `export default { src: ${JSON.stringify(`/@fs${id}`)} }` : null }] });
  const server = createServer((request, response) => {
    if (request.url === "/") { response.setHeader("content-type", "text/html; charset=utf-8"); response.end(`<!doctype html><html lang="ko"><head><meta name="viewport" content="width=device-width"></head><body><div id="root"></div><script>window.process = { env: {} };</script><script type="module" src="${file}"></script></body></html>`); }
    else vite.middlewares(request, response);
  });
  server.listen({ host: "127.0.0.1", port: 0, exclusive: true });
  await once(server, "listening");
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: async () => { server.closeAllConnections(); server.close(); await vite.close(); await rm(cacheDir, { recursive: true, force: true }); } };
}
