import { beforeEach, expect, it, vi } from "vitest";
import { HomeReadModel, type HomeDispatchFact, type HomeReadInput } from "./home-read-model.ts";
import type { TenantContext } from "./transaction.ts";
import type { ReadQuery } from "./read-request.ts";
import type { ReadProvider } from "./read-provider.ts";

vi.mock("./home-product-quantities.ts", () => ({ readHomeProductQuantities: vi.fn() }));
import { readHomeProductQuantities } from "./home-product-quantities.ts";
import { readHomeProductDispatches } from "./home-product-dispatch.ts";

const asOf = "2026-12-24T06:00:00Z", product = "11111111-1111-4111-8111-111111111111";
const make = (id: string, route: string, scheduledAt: string, sentToday = false, missing = false): HomeDispatchFact => ({
  route, mode: "review", sentToday,
  batch: { id, supplierId: "supplier", supplierName: "공급처", scheduledAt, state: "차수열림", channel: "manual", deliveredAt: null },
  orders: [{ id, productId: product, productName: "상품", included: true, moved: false }, ...(missing ? [{ id: `${id}-missing`, productId: null, included: true, moved: false }] : [])],
});
const input = (dispatches: HomeDispatchFact[]): HomeReadInput => ({ snapshot: "token", asOf, taskCoverage: "complete", dispatchCoverage: "complete", taskAsOf: asOf, dispatchAsOf: asOf,
  taskStale: false, dispatchStale: false, connectionSummary: { totalCount: 0, snapshot: "connection", asOf }, tasks: [], dispatches });
beforeEach(() => vi.clearAllMocks());
async function read(facts: HomeDispatchFact[], optionName = "보관된 옵션") {
  const model = new HomeReadModel(input(facts));
  const chain = { select: () => chain, where: () => chain, executeTakeFirst: async () => ({ id: product, name: "상품", product_name: "상품" }) };
  const context = { sellerId: "seller", tx: { selectFrom: () => chain } } as unknown as TenantContext;
  const reads = { homeRequest: async () => ({ facts: { options: [{ id: "option", name: optionName, retired_at: new Date() }] }, home: {} }),
    snapshots: { select: async () => ({ root: { id: "root", as_of: new Date(asOf) }, token: "token" }) }, homePages: { model: async () => ({ model }) } } as unknown as ReadProvider;
  vi.mocked(readHomeProductQuantities).mockImplementation(async (_context, _snapshot, _product, ids) => ({ quantityAsOf: asOf, incomplete: false,
    items: ids.map(batchId => ({ batchId, salesOptionId: "option", orderCount: 1, quantity: 1 })) }));
  return readHomeProductDispatches(context, { operation: "listHomeProductDispatches", limit: 50, snapshot: "token" } satisfies ReadQuery, product, reads);
}

it.each(["sent", "unknown", "today"] as const)("%s 발주의 상품 미확인은 확인된 줄을 유지하고 부분 확인이다", async kind => {
  const row = make(kind, kind === "unknown" ? "unknown" : "manual", "2026-12-24T05:00:00Z", kind === "sent", true);
  if (kind === "sent") { row.batch.state = "전달됨"; row.batch.deliveredAt = asOf; }
  const result = await read([row]);
  expect(result.coverage).toBe("partial"); expect(result.items).toHaveLength(1);
  expect(result.items[0]!.group).toBe(kind === "sent" ? "sent_today" : kind === "unknown" ? "unknown_route" : "today");
});
it("경로 미확인은 오늘까지만 포함하며 묶음 순서와 보관된 옵션 이름을 지킨다", async () => {
  const result = await read([make("future", "unknown", "2026-12-25T05:00:00Z"), make("unknown", "unknown", asOf),
    make("today", "manual", asOf), make("overdue", "manual", "2026-12-20T05:00:00Z")]);
  expect(result.items.map(row => row.group)).toEqual(["overdue", "today", "unknown_route"]);
  expect(result.items.every(row => row.salesOptionName === "보관된 옵션")).toBe(true);
});
it("같은 차수가 미전송과 오늘 보낸 집합에 동시에 들면 두 줄로 표시한다", async () => {
  const result = await read([make("both", "manual", asOf, true)]);
  expect(result.items.map(row => row.group)).toEqual(["today", "sent_today"]);
});
it("귀속을 확인한 줄이 없어도 부분 확인이며 내일 이후 미확인은 범위에 넣지 않는다", async () => {
  const unknown = make("unknown", "unknown", asOf, false, true);
  unknown.orders = unknown.orders.filter(order => order.productId === null);
  expect(await read([unknown])).toMatchObject({ coverage: "partial", items: [] });
  const future = make("future", "unknown", "2026-12-25T05:00:00Z", false, true);
  expect(await read([future])).toMatchObject({ coverage: "complete", items: [] });
});
