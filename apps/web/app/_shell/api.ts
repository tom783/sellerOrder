import { problemSchema } from "@sellerorder/contracts";
import { z } from "zod";
import type { components } from "./api.generated.ts";

export type Product = components["schemas"]["Product"];
export type ProductPage = components["schemas"]["ProductPage"];
export type Dashboard = components["schemas"]["Dashboard"];
const count = z.number().int().nonnegative().safe();
// Validate the consumed projection while preserving generated source types.
export const productSchema = z.object({
  id: z.string().min(1).max(100), name: z.string().min(1).max(200), thumbnailUrl: z.url().nullable(),
  optionCount: count, salesChannels: z.array(z.string()), todoCount: count, urgentCount: count,
  revenue: z.object({
    salesAmount: z.object({ currency: z.literal("KRW"), amount: count }).nullable(),
    salesLessSupplyCost: z.object({ currency: z.literal("KRW"), amount: z.number().int().safe() }).nullable(),
    unknownAmountCount: count, missingCostSaleCount: count, cancelCount: count, returnCount: count,
    asOf: z.iso.datetime(), stale: z.boolean(),
  }), stale: z.boolean(), lastCheckedAt: z.iso.datetime().nullable(),
});
export const productPageSchema = z.object({ items: z.array(productSchema).max(100), nextCursor: z.string().min(1).nullable(), hasMore: z.boolean(), asOf: z.iso.datetime() }).refine(page => page.hasMore === (page.nextCursor !== null), "다음 목록 정보가 일치하지 않습니다.");
export type IndexProduct = z.infer<typeof productSchema>;
export type IndexPage = z.infer<typeof productPageSchema>;
export const dashboardSchema = z.object({
  connections: z.array(z.object({ id: z.string(), name: z.string(), state: z.enum(["미연결", "확인중", "연결됨", "만료임박", "재인증필요", "연결실패", "해제됨"]), lastSuccessAt: z.iso.datetime().nullable() })),
  urgentItems: z.array(z.object({ id: z.string() })),
  openBatches: z.array(z.object({ scheduledAt: z.iso.datetime(), includedCount: count })),
  exceptionGroups: z.array(z.object({ count })), asOf: z.iso.datetime(),
});
export type HeaderDashboard = z.infer<typeof dashboardSchema>;
// These assignments fail typechecking when a consumed field drifts from OpenAPI.
export const projectProductPage = (value: ProductPage): IndexPage => { const projection: IndexPage = value; return productPageSchema.parse(projection); };
export const projectDashboard = (value: Dashboard): HeaderDashboard => { const projection: HeaderDashboard = value; return dashboardSchema.parse(projection); };

export class ReadFailure extends Error {
  readonly retryable: boolean;
  readonly retryAfterSeconds: number;
  readonly restartList: boolean;
  constructor(message: string, retryable: boolean, retryAfterSeconds = 0, restartList = false) {
    super(message); this.retryable = retryable; this.retryAfterSeconds = retryAfterSeconds; this.restartList = restartList;
  }
}
export async function readApi<T>(path: string, schema: z.ZodType<T>, signal: AbortSignal): Promise<T> {
  let response: Response;
  try { response = await fetch(path, { credentials: "same-origin", cache: "no-store", signal, headers: { accept: "application/json" } }); }
  catch (error) {
    if (signal.aborted) throw error;
    throw new ReadFailure("연결을 확인하고 다시 시도해 주세요.", true);
  }
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = problemSchema.safeParse(json);
    const code = parsed.success ? parsed.data.code : "";
    const message = response.status === 401 ? "로그인 상태를 확인해 주세요."
      : response.status === 403 ? "이 정보를 볼 권한이 없습니다."
      : response.status === 404 ? "요청한 정보를 불러올 수 없습니다."
      : response.status === 429 ? "잠시 후 다시 시도해 주세요."
      : "정보를 불러오지 못했습니다.";
    throw new ReadFailure(message, parsed.success ? parsed.data.retryable : response.status >= 500,
      parsed.success ? (parsed.data.retryAfterSeconds ?? 0) : 0, code === "INVALID_CURSOR" || code === "CURSOR_EXPIRED");
  }
  const result = schema.safeParse(json);
  if (!result.success) throw new ReadFailure("응답을 확인하지 못했습니다. 다시 시도해 주세요.", true);
  return result.data;
}

export function headerMetrics(data: HeaderDashboard) {
  const day = (value: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
  return [
    { label: "먼저 확인할 일", value: data.urgentItems.length, unit: "개", highlighted: true },
    { label: "오늘 발주", value: data.openBatches.filter(batch => day(batch.scheduledAt) === day(data.asOf)).reduce((sum, batch) => sum + batch.includedCount, 0), unit: "건" },
    { label: "종류별 할 일", value: data.exceptionGroups.reduce((sum, group) => sum + group.count, 0), unit: "개" },
  ];
}
