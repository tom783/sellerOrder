import { afterEach, expect, test, vi } from "vitest";
import { readProductTasks, readSelectedTasks } from "./product-tasks.ts";

const home = { snapshot: "same-home", asOf: "2026-12-30T00:00:00Z" };
const id = "abcdefab-cdef-4abc-8def-abcdefabcdef", other = "abcdefab-cdef-4abc-8def-abcdefabcdee";
const item = (key: string, productId = id) => ({ id: key, products: [{ productId, productName: "합성 상품", salesOptionId: null, optionName: null }],
  category: "발주·상품", relation: "product", processingAction: "mapping", group: "other", state: "열림", urgent: false, dueAt: null,
  target: { kind: "order_item", id: key, salesSourceId: null, listingIdentity: null }, reason: "합성 할 일", affectedCount: 1, actions: [] });
const page = (items: unknown[], count = items.length, nextCursor: string | null = null) => ({ ...home, productId: id, items, coverage: "complete",
  total: { state: "known", value: count, asOf: home.asOf, stale: false }, filter: "all", scope: "all", category: null, hasMore: nextCursor !== null, nextCursor });
const uncollected = { state: "uncollected", value: null, asOf: null, stale: true };
const problem = (status: number, code: string) => Response.json({ status, code, type: "about:blank", title: code, retryable: false, traceId: "synthetic" }, { status });

function respond(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) fetch.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", fetch);
  return () => fetch.mock.calls.map(([url]) => new URL(String(url), "https://local.invalid").searchParams);
}
afterEach(() => vi.unstubAllGlobals());

test.each([0, 51])("상품 할 일 %i건은 전체 수와 맞으면 확인 완료다", async count => {
  const items = Array.from({ length: count }, (_, index) => item(`task-${index}`));
  const requests = respond(Response.json(page(items)));
  await expect(readProductTasks(home, id, new AbortController().signal, vi.fn())).resolves.toMatchObject({ complete: true, items });
  expect(requests().map(query => Object.fromEntries(query))).toEqual([{ scope: "all", homeSnapshot: home.snapshot, limit: "100", productId: id }]);
});

test.each(["BAD_REQUEST", "상품 조건 생략"])("첫 쪽의 %s에서 전체로 바꾸고 다음 읽기에서는 상품 조건을 다시 보낸다", async legacy => {
  const first = legacy === "BAD_REQUEST" ? problem(400, legacy) : Response.json({ ...page([item("무시")]), productId: undefined });
  const rows = [item("다른 상품", other), item("고른 상품")];
  const requests = respond(first, Response.json({ ...page(rows), productId: undefined }), Response.json(page([item("새 답")])));
  const signal = new AbortController().signal;
  await expect(readProductTasks(home, id, signal, vi.fn())).resolves.toMatchObject({ complete: true, items: [item("고른 상품")] });
  await expect(readProductTasks(home, id, signal, vi.fn())).resolves.toMatchObject({ complete: true, items: [item("새 답")] });
  expect(requests().map(query => [query.get("productId"), query.get("homeSnapshot"), query.get("limit")])).toEqual([[id, home.snapshot, "100"], [null, home.snapshot, "100"], [id, home.snapshot, "100"]]);
});

type PageReply = () => Response;
const malformedPages: [string, PageReply, PageReply?][] = [
  ["상품 누락", () => Response.json({ ...page([item("둘째")], 2), productId: undefined })],
  ["다른 상품", () => Response.json({ ...page([item("둘째")], 2), productId: other })],
  ["다른 시각", () => Response.json({ ...page([item("둘째")], 2), asOf: "2026-12-30T01:00:00Z" })],
  ["다른 전체 수", () => Response.json(page([item("둘째")], 3))],
  ["다른 상품에 속한 줄", () => Response.json(page([item("둘째", other)], 2))],
  ["확인 범위 변경", () => Response.json({ ...page([item("둘째")]), coverage: "uncollected", total: uncollected }),
    () => Response.json({ ...page([item("첫째")], 2, "next"), coverage: "partial", total: uncollected })],
  ["중복 ID", () => Response.json(page([item("첫째")], 2))],
  ["빠진 ID", () => Response.json(page([], 2))],
  ["반복된 커서", () => Response.json(page([item("둘째")], 3, "next")), () => Response.json(page([item("첫째")], 3, "next"))],
  ["전체 수에 도달한 뒤의 커서", () => Response.json(page([item("둘째")], 2, "extra"))],
  ["400 BAD_REQUEST", () => problem(400, "BAD_REQUEST")],
];
test.each(malformedPages)("이어 읽기의 %s은 전체 읽기로 바꾸지 않고 회차 실패로 처리한다", async (_name, response, first) => {
  const requests = respond(first?.() ?? Response.json(page([item("첫째")], 2, "next")), response());
  await expect(readProductTasks(home, id, new AbortController().signal, vi.fn())).rejects.toThrow();
  expect(requests().map(query => [query.get("productId"), query.get("cursor")])).toEqual([[id, null], [id, "next"]]);
});

test("잘못된 상품 ID는 상품 조회나 전체 조회를 보내지 않는다", async () => {
  const requests = respond();
  await expect(readProductTasks(home, "not-a-uuid", new AbortController().signal, vi.fn())).rejects.toThrow();
  expect(requests()).toEqual([]);
});

test("모르는 종류가 있는 부분 확인은 받은 줄을 돌려주고 0이나 완료로 판단하지 않는다", async () => {
  const unknown = { ...item("모르는 일"), taskKind: "new_kind" };
  respond(Response.json({ ...page([unknown]), coverage: "partial", total: uncollected }));
  const notify = vi.fn();
  await expect(readProductTasks(home, id, new AbortController().signal, notify)).resolves.toMatchObject({ complete: false, items: [{ id: unknown.id, newer: true }] });
  expect(notify).toHaveBeenCalledOnce();
});

test.each([[401, "UNAUTHENTICATED"], [403, "SCOPE_FORBIDDEN"], [404, "NOT_FOUND"], [503, "TEMPORARILY_UNAVAILABLE"]] as const)("HTTP %i는 옛 서버로 판단하지 않는다", async (status, code) => {
  const requests = respond(problem(status, code));
  await expect(readProductTasks(home, id, new AbortController().signal, vi.fn())).rejects.toMatchObject({ httpStatus: status, code });
  expect(requests()).toHaveLength(1);
});

test.each(["BAD_REQUEST", "조건 생략"])("선택 첫 쪽의 %s에서만 같은 기준의 전체 읽기로 바꾼다", async legacy => {
  const selection = { kind: "task_ids", ids: [id] } as const;
  const whole = { ...page([item(id), item(other)]), productId: undefined };
  const first = legacy === "BAD_REQUEST" ? problem(400, legacy) : Response.json(whole);
  const requests = respond(first, Response.json(whole));
  const normalized = { ...selection, ids: [...selection.ids] };
  await expect(readSelectedTasks(home, normalized, new AbortController().signal, vi.fn())).resolves.toMatchObject({ items: [item(id)], complete: true });
  expect(requests().map(query => [query.get("taskSelection"), query.get("homeSnapshot"), query.get("limit")])).toEqual([
    [JSON.stringify(normalized), home.snapshot, "100"], [null, home.snapshot, "100"],
  ]);
});

test.each(["조건 생략", "잘못된 조건", "다른 기준", "400 BAD_REQUEST"])("선택 이어 읽기의 %s은 대체하지 않는다", async change => {
  const selection = { kind: "task_ids" as const, ids: [id, other] };
  const first = { ...page([item(id)], 2, "next"), productId: undefined, taskSelection: selection };
  const second = { ...first, items: [item(other)], nextCursor: null, hasMore: false };
  const next = change === "400 BAD_REQUEST" ? problem(400, "BAD_REQUEST") : Response.json({
    ...second, taskSelection: change === "조건 생략" ? undefined : change === "잘못된 조건" ? { ...selection, ids: [other] } : selection,
    snapshot: change === "다른 기준" ? "old-home" : home.snapshot,
  });
  const requests = respond(Response.json(first), next);
  await expect(readSelectedTasks(home, selection, new AbortController().signal, vi.fn())).rejects.toThrow();
  expect(requests().map(query => query.get("cursor"))).toEqual([null, "next"]);
  expect(requests().every(query => query.has("taskSelection"))).toBe(true);
});

test("선택 UUID는 정규화하고 틀린 주소 조건과 정규화 후 중복은 요청 전에 거른다", async () => {
  const selection = { kind: "task_ids" as const, ids: [id.toUpperCase()] };
  const requests = respond(Response.json({ ...page([item(id)]), productId: undefined, taskSelection: { ...selection, ids: [id] } }));
  const signal = new AbortController().signal;
  await expect(readSelectedTasks(home, selection, signal, vi.fn())).resolves.toMatchObject({ complete: true });
  await expect(readSelectedTasks(home, { ...selection, ids: [id, id.toUpperCase()] }, signal, vi.fn())).rejects.toThrow();
  expect(requests().map(query => JSON.parse(query.get("taskSelection")!))).toEqual([{ ...selection, ids: [id] }]);
});
