import { createRequire } from "node:module";
import { vi } from "vitest";
import type { z } from "zod";
import { ReadFailure, readApi } from "../../../../apps/web/app/_shell/api.ts";
import { homeTaskSchema } from "../../../../apps/web/app/_shell/home-api.ts";

type ReadState = { status: "ready"; data: unknown } | { status: "error"; error: ReadFailure };
const web = createRequire(new URL("../../../../apps/web/package.json", import.meta.url));
const { createElement } = web("react") as { createElement: (type: unknown, props: object) => unknown };
const { renderToStaticMarkup } = web("react-dom/server") as { renderToStaticMarkup: (node: unknown) => string };

const reads = new Map<string, ReadState>(), asked = new Map<string, z.ZodType>();
/** 서버에서 그리면 effect가 돌지 않아 useApiRead만 이것으로 바꾼다. 주소와 스키마는 화면이 고르고, 읽기는 웹의 readApi가 한다. */
export function useApiRead(url: string | null, schema: z.ZodType) {
  if (url !== null && !reads.has(url)) asked.set(url, schema);
  return { state: (url === null ? undefined : reads.get(url)) ?? { status: "loading" }, retry: () => {} };
}
/** 할 일의 상세를 지금 웹의 부품으로 그리고, 화면이 달라는 것을 실제 서버에서 읽어 더 달라는 것이 없을 때까지 다시 그린다. */
export async function openTask(base: string, token: string, raw: unknown) {
  reads.clear(); asked.clear();
  // 화면 부품은 웹의 설정으로만 타입을 검사하므로 vitest로 불러온다.
  const { taskKindView } = await vi.importActual<{ taskKindView: (task: unknown) => { Body: { name: string } } }>("../../../../apps/web/app/_shell/home/task-kinds.tsx");
  const task = homeTaskSchema.parse(raw) as { products: { productId: string | null }[] }, unread = { status: "failed" }, view = taskKindView(task), real = globalThis.fetch;
  const draw = () => renderToStaticMarkup(createElement(view.Body, { task, productId: task.products[0]?.productId ?? null, product: unread, recent: unread, single: true, now: Date.now(), round: 0 }));
  let html = draw();
  globalThis.fetch = (path, init) => real(`${base}${String(path)}`, { ...init, headers: { ...init?.headers, cookie: `so_session=${token}` } });
  try {
    while (asked.size) {
      for (const [url, schema] of [...asked]) {
        asked.delete(url);
        reads.set(url, await readApi(url, schema, new AbortController().signal).then(data => ({ status: "ready" as const, data }), error => { if (!(error instanceof ReadFailure)) throw error; return { status: "error" as const, error }; }));
      }
      html = draw();
    }
  } finally { globalThis.fetch = real; }
  return { view: view.Body.name, reads: Object.fromEntries([...reads].map(([url, state]) => [url, state.status])),
    rows: Object.fromEntries([...html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map(row => [row[1]!, row[2]!.replace(/<[^>]+>/g, "").trim()])), recheck: html.includes("read-recheck") };
}
