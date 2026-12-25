import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { createViteServer } from "vitest/node";

// 버튼 자리의 부품 시험. 서버가 생기기 전이라 제품 화면에는 아직 버튼이 없으므로, 실제 부품과 실제 CSS에 시험용 버튼을 끼워 본다.
const root = fileURLToPath(new URL("../../apps/web/", import.meta.url));
const mount = `
import "/app/tokens.css"; import "/app/globals.css"; import "/app/_shell/work-shell.css";
import { createElement as h } from "react"; import { createRoot } from "react-dom/client"; import { flushSync } from "react-dom";
import { TaskActions, TaskFolds, TaskRows } from "/app/_shell/home/task-detail.tsx";
const root = createRoot(document.getElementById("root"));
window.show = (count, folded) => {
  const body = [h(TaskRows, { key: "rows", rows: Array.from({ length: count }, (_, i) => ["줄 " + i, "값 " + i]) }),
    h(TaskActions, { key: "actions" }, h("button", { type: "button", className: "primary-action" }, "시험 버튼"), h("button", { type: "button" }, "둘째 시험 버튼"))];
  flushSync(() => root.render(h("div", { className: "work-surface", style: { height: window.innerWidth < 960 ? undefined : 500 } }, h("div", { className: "work-area" },
    folded ? h(TaskFolds, { items: [{ id: "a", name: "펼친 일", due: null, body }, { id: "b", name: "접힌 일", due: null, body: null }] }) : h("div", { className: "task-single" }, body)))));
};
window.ready = true;`;
let url = "", close = async () => {};
test.beforeAll(async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "task-actions-"));
  const vite = await createViteServer({ root, configFile: false, appType: "custom", logLevel: "error", cacheDir,
    optimizeDeps: { include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "next/link", "zod"], noDiscovery: true },
    oxc: { jsx: { runtime: "automatic" } }, server: { middlewareMode: true, hmr: false, ws: false },
    plugins: [{ name: "task-actions-mount", resolveId: id => id === "/task-actions-mount.js" ? id : null, load: id => id === "/task-actions-mount.js" ? mount : null }] });
  const server = createServer((request, response) => {
    if (request.url === "/") { response.setHeader("content-type", "text/html; charset=utf-8"); response.end('<!doctype html><html lang="ko"><body><div id="root"></div><script>window.process = { env: {} };</script><script type="module" src="/task-actions-mount.js"></script></body></html>'); }
    else vite.middlewares(request, response);
  });
  server.listen({ host: "127.0.0.1", port: 0, exclusive: true });
  await once(server, "listening");
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = async () => { server.closeAllConnections(); server.close(); await vite.close(); await rm(cacheDir, { recursive: true, force: true }); };
});
test.afterAll(() => close());

type Mount = Window & { ready?: boolean; show(count: number, folded?: boolean): void };
async function show(page: Page, count: number, folded = false) {
  if (page.url() !== `${url}/`) { await page.goto(url); await page.waitForFunction(() => (window as unknown as Mount).ready); }
  await page.evaluate(([rows, fold]) => (window as unknown as Mount).show(rows, fold), [count, folded] as const);
}
const place = (page: Page) => page.evaluate(() => {
  const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect(), actions = document.querySelector(".task-actions")!;
  return { stuck: actions.hasAttribute("data-stuck"), line: getComputedStyle(actions).borderTopWidth, gap: Math.round(box(".task-actions .primary-action").top - box(".task-rows").bottom), toEdge: Math.round(box(".work-area").bottom - box(".task-actions").bottom), height: box(".task-actions .primary-action").height };
});

test("내용이 짧으면 버튼은 정보 줄 아래 제자리에 있고 선이 없다", async ({ page }) => {
  await show(page, 3);
  await expect.poll(() => place(page)).toMatchObject({ stuck: false, line: "0px", gap: 24, height: 40 });
});

test("버튼이 칸 아래로 밀리면 위에 선을 두고 칸 아래에 붙었다가, 끝까지 넘기면 제자리로 돌아온다", async ({ page }) => {
  await show(page, 14);
  await expect.poll(() => place(page)).toMatchObject({ stuck: true, line: "1px", toEdge: 0 });
  await expect(page.getByRole("button", { name: "시험 버튼", exact: true })).toBeInViewport({ ratio: 1 });
  await page.locator(".work-area").evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => place(page)).toMatchObject({ stuck: false, line: "0px", gap: 24 });
  await page.locator(".work-area").evaluate(element => { element.scrollTop = 0; });
  await expect.poll(() => place(page)).toMatchObject({ stuck: true });
  // 붙은 버튼도 키보드로 닿고 초점이 보인다.
  await page.getByRole("button", { name: "시험 버튼", exact: true }).focus();
  await expect(page.getByRole("button", { name: "시험 버튼", exact: true })).toBeInViewport({ ratio: 1 });
});

test("할 일이 여럿이면 버튼은 펼친 상자 안에 있고 휴대폰에서는 붙지 않는다", async ({ page }) => {
  await show(page, 3, true);
  await expect.poll(() => place(page)).toMatchObject({ stuck: false, gap: 20 });
  await page.setViewportSize({ width: 390, height: 500 });
  await show(page, 14, true);
  await expect(page.locator(".task-actions")).toHaveCSS("position", "static");
  await expect.poll(() => place(page)).toMatchObject({ line: "0px", gap: 20, height: 48 });
});

test("휴대폰에서는 버튼이 48 높이로 안쪽 폭을 모두 채우고 위아래로 놓인다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await show(page, 3);
  const boxes = await page.locator(".task-actions button").evaluateAll(items => items.map(item => { const { width, height, top } = item.getBoundingClientRect(); return { width, height, top }; }));
  const inner = await page.locator(".task-rows").evaluate(element => element.getBoundingClientRect().width);
  expect(boxes.map(({ width, height }) => [width, height])).toEqual([[inner, 48], [inner, 48]]);
  expect(boxes[1]!.top - boxes[0]!.top).toBe(56);
});
