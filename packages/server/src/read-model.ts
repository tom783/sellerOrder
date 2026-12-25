import type { components } from "../../../apps/web/app/_shell/api.generated.ts";
import { ApiError } from "./problem.ts";
import { scalarCompare } from "./read-request.ts";

export type S = components["schemas"];
export type Coverage = { state: S["HomeCoverage"]; asOf: string | null; stale: boolean };
export type ProductFact = {
  id: string; name: string; revision: number; createdAt: string; lastCheckedAt: string | null;
  optionCount: number; channels: string[]; supplierId: string | null; scheduleTimes: string[];
  todoCount: number; urgentCount: number; workRevenue?: S["Revenue"];
  /** 지금 이 상품을 파는 판매처. null은 확인하지 못함이고 빈 목록은 확인된 없음이다. */
  sellingSources?: S["HomeSalesChannel"][] | null;
};
export function safeInteger(value: number | string | bigint): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new ApiError("TEMPORARILY_UNAVAILABLE");
  return result;
}
export function observed(value: number, coverage: Coverage): S["CountObservation"] {
  return coverage.state === "complete" ? { state: "known", value, asOf: coverage.asOf!, stale: coverage.stale }
    : { state: "uncollected", value: null, asOf: null, stale: true };
}
export function orderedProducts(products: ProductFact[], sort: "urgent_first" | "registered" | "work_priority"): ProductFact[] {
  return [...products].sort((a, b) => {
    if (sort === "registered") return scalarCompare(a.createdAt, b.createdAt) || scalarCompare(a.id, b.id);
    if (sort === "urgent_first") return Number(b.urgentCount > 0) - Number(a.urgentCount > 0) || scalarCompare(a.createdAt, b.createdAt) || scalarCompare(a.id, b.id);
    const group = (p: ProductFact) => p.urgentCount > 0 ? 0 : p.todoCount > 0 ? 1 : 2;
    const av = a.workRevenue?.salesAmount?.amount ?? null, bv = b.workRevenue?.salesAmount?.amount ?? null;
    return group(a) - group(b) || Number(av === null) - Number(bv === null) || (av !== null && bv !== null ? bv - av : 0)
      || scalarCompare(a.name.normalize("NFC"), b.name.normalize("NFC")) || scalarCompare(a.id, b.id);
  });
}
export function storedRevenue(revenue: S["Revenue"]): Record<string, number | boolean | null> {
  return { sales_amount: revenue.salesAmount?.amount ?? null, supply_cost_amount: revenue.supplyCostAmount?.amount ?? null,
    sales_less_supply_cost: revenue.salesLessSupplyCost?.amount ?? null, unknown_amount_count: revenue.unknownAmountCount,
    missing_cost_sale_count: revenue.missingCostSaleCount, cancel_count: revenue.cancelCount, return_count: revenue.returnCount, stale: revenue.stale };
}
export function restoredRevenue(value: unknown, period: S["Period"], asOf: string): S["Revenue"] {
  if (!value || typeof value !== "object") throw new ApiError("TEMPORARILY_UNAVAILABLE");
  const row = value as Record<string, number | boolean | null>;
  const money = (key: string) => row[key] === null ? null : { amount: safeInteger(row[key] as number), currency: "KRW" as const };
  return { period, asOf, salesAmount: money("sales_amount"), supplyCostAmount: money("supply_cost_amount"), salesLessSupplyCost: money("sales_less_supply_cost"),
    unknownAmountCount: safeInteger(row.unknown_amount_count as number), missingCostSaleCount: safeInteger(row.missing_cost_sale_count as number),
    cancelCount: safeInteger(row.cancel_count as number), returnCount: safeInteger(row.return_count as number), stale: row.stale === true };
}
