import type { components, operations } from "../../../../apps/web/app/_shell/api.generated.ts";
import { asOf, known, sortPeriod } from "./work-read.ts";

type S = components["schemas"];
export const salesSnapshot = "synthetic-product-sales-read";
export const period = { ...sortPeriod, from: "2026-12-02T15:00:00Z", to: "2026-12-09T15:00:00Z" } satisfies S["Period"];
const money = (amount: number) => ({ amount, currency: "KRW" as const });
export function salesRevenue(sales: number | null, cost: number | null, difference: number | null, patch: Partial<S["Revenue"]> = {}): S["Revenue"] {
  return { period, salesAmount: sales === null ? null : money(sales), supplyCostAmount: cost === null ? null : money(cost), salesLessSupplyCost: difference === null ? null : money(difference),
    unknownAmountCount: 0, missingCostSaleCount: 0, cancelCount: 0, returnCount: 0, asOf, stale: false, ...patch };
}
const values: Record<string, S["Revenue"] | null> = {
  p000: salesRevenue(173100, 99000, 74100, { cancelCount: 1, returnCount: 1 }),
  p001: salesRevenue(15000, 6000, 4000, { unknownAmountCount: 1, missingCostSaleCount: 1 }),
  p002: salesRevenue(null, null, null, { unknownAmountCount: 1 }),
  p003: salesRevenue(10000, 0, 10000),
  p004: salesRevenue(3000, 4000, -1000),
  p006: null,
  p007: salesRevenue(2500, 1000, 1500),
  p122: salesRevenue(500, 200, 300),
};
export const salesRows: S["HomeProductSalesRow"][] = Array.from({ length: 125 }, (_, i) => `p${String(i).padStart(3, "0")}`).map(productId => ({
  productId, productName: "사과", revenue: productId in values ? values[productId]! : salesRevenue(0, 0, 0),
  coverage: productId === "p006" ? "uncollected" : "complete", lastCheckedAt: productId === "p006" ? null : "2026-12-15T01:00:00Z",
}));
export const salesTotals = salesRevenue(204100, 110200, 88900, { unknownAmountCount: 2, missingCostSaleCount: 1, cancelCount: 1, returnCount: 1, stale: true });
export function salesPage(offset = 0): S["HomeProductSalesPage"] {
  return { items: salesRows.slice(offset, offset + 100), nextCursor: offset === 0 ? "synthetic-product-sales-next" : null, hasMore: offset === 0,
    snapshot: salesSnapshot, scope: "visible_products", period, sort: "registered",
    asOf, productCount: known(125), coverage: "partial", totals: salesTotals };
}

export type SaleFact = {
  id: string; seller: string; permitted: boolean; productId: string | null; productActive: boolean;
  source: "toss" | "manual"; orderedAt: string; paymentMarkedAt: string; paid: boolean;
  gross: number | null; discount: number | null; points: number; quantity: number; cost: number | null;
  canceled: boolean; returned: boolean; returnConfirmedAt: string | null; replacementConfirmed: boolean; externalType: string;
};
export const sale = (patch: Partial<SaleFact> = {}): SaleFact => ({
  id: "sale", seller: "current", permitted: true, productId: "p000", productActive: true, source: "toss", orderedAt: "2026-12-08T01:00:00Z", paymentMarkedAt: "2026-12-01T01:00:00Z",
  paid: true, gross: 15900, discount: 0, points: 0, quantity: 1, cost: 9000, canceled: false, returned: false, returnConfirmedAt: null, replacementConfirmed: false, externalType: "NORMAL", ...patch,
});
export const salesFacts: SaleFact[] = [
  ...Array.from({ length: 9 }, (_, i) => sale({ id: `toss-${i}`, points: i === 0 ? 2000 : 0 })),
  sale({ id: "toss-canceled", canceled: true }),
  ...Array.from({ length: 2 }, (_, i) => sale({ id: `manual-${i}`, source: "manual", gross: 15000, paymentMarkedAt: "2026-12-08T01:00:00Z" })),
  sale({ id: "returned-after-period", returned: true, returnConfirmedAt: "2026-12-10T01:00:00Z" }),
  sale({ id: "replacement", replacementConfirmed: true, externalType: "EXCHANGE_REPLACEMENT" }),
  sale({ id: "p1-priced", productId: "p001", gross: 11000, discount: 1000, cost: 6000 }),
  sale({ id: "p1-cleared-cost", productId: "p001", gross: 5000, cost: null }),
  sale({ id: "p1-unknown-price", productId: "p001", gross: null, cost: 1000 }),
  sale({ id: "p2-all-price-unknown", productId: "p002", gross: null, cost: 1000 }),
  sale({ id: "p3-valid-zero-cost", productId: "p003", gross: 10000, cost: 0 }),
  sale({ id: "p4-start-included", productId: "p004", orderedAt: period.from, gross: 3000, cost: 2000, quantity: 2 }),
  sale({ id: "p7-unconfirmed-parent", productId: "p007", gross: 2500, cost: 1000, externalType: "EXCHANGE_REPLACEMENT" }),
  sale({ id: "p122-later-page", productId: "p122", gross: 500, cost: 200 }),
  sale({ id: "before-start", orderedAt: "2026-12-02T14:59:59Z", gross: 999999 }),
  sale({ id: "end-excluded", orderedAt: period.to, gross: 999999 }),
  sale({ id: "unpaid", paid: false, gross: 999999 }),
  sale({ id: "other-seller", seller: "other", gross: 999999 }),
  sale({ id: "denied", permitted: false, gross: 999999 }),
  sale({ id: "archived-product", productId: "archived", productActive: false, gross: 999999 }),
  sale({ id: "unlinked-sale", productId: null, gross: 999999 }),
];

export const salesQuery = { from: period.from, to: period.to, sort: "registered", salesSnapshot, limit: 100 } satisfies NonNullable<operations["listHomeProductSales"]["parameters"]["query"]>;
