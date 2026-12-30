import { problemSchema } from "@sellerorder/contracts";
import { z } from "zod";
import type { components, operations } from "./api.generated.ts";

export type Product = components["schemas"]["Product"];
export type ProductPage = components["schemas"]["ProductPage"];
export type Dashboard = components["schemas"]["Dashboard"];
export type ReadQuery<K extends keyof operations> = operations[K] extends { parameters: { query?: infer Q } } ? Q : never;
export const count = z.number().int().nonnegative().safe();
const money = z.object({ currency: z.literal("KRW"), amount: count });
export const period = z.object({ from: z.iso.datetime(), to: z.iso.datetime(), timezone: z.literal("Asia/Seoul"), basis: z.literal("payment_confirmed_at") });
export const revenueSchema = z.object({
  period, salesAmount: money.nullable(), supplyCostAmount: money.nullable(),
  salesLessSupplyCost: z.object({ currency: z.literal("KRW"), amount: z.number().int().safe() }).nullable(),
  unknownAmountCount: count, missingCostSaleCount: count, cancelCount: count, returnCount: count, asOf: z.iso.datetime(), stale: z.boolean(),
});
export const connectionSummarySchema = z.object({ totalCount: count, asOf: z.iso.datetime(), snapshot: z.string().min(1) });
export const productSchema = z.object({
  id: z.string().min(1).max(100), name: z.string().min(1).max(200), thumbnailUrl: z.url().nullable(),
  optionCount: count, salesChannels: z.array(z.string()), todoCount: count, urgentCount: count, revenue: revenueSchema,
  workSortRevenue: revenueSchema.optional(),
  nextDispatch: z.object({ state: z.enum(["scheduled", "none", "unknown"]), at: z.iso.datetime().nullable(), asOf: z.iso.datetime() })
    .refine(value => (value.state === "scheduled") === (value.at !== null)).optional(),
  stale: z.boolean(), lastCheckedAt: z.iso.datetime().nullable(),
  pendingDispatch: z.object({ group: z.enum(["overdue", "today", "automatic"]), pendingOrderCount: count, automaticOrderCount: count, archived: z.boolean() }).optional(),
});
const pageFields = { nextCursor: z.string().min(1).nullable(), hasMore: z.boolean(), asOf: z.iso.datetime() };
const pageValid = (value: { hasMore: boolean; nextCursor: string | null }) => value.hasMore === (value.nextCursor !== null);
export const observation = z.object({ value: count.nullable(), state: z.enum(["known", "uncollected"]), asOf: z.iso.datetime().nullable(), stale: z.boolean() })
  .refine(value => value.state === "known" ? value.value !== null && value.asOf !== null : value.value === null && value.asOf === null && value.stale);
export const today = z.object({ date: z.iso.date(), total: count.nullable(), toSend: count.nullable(), sent: count.nullable(), state: z.enum(["known", "uncollected"]), asOf: z.iso.datetime().nullable(), stale: z.boolean() })
  .refine(value => value.state === "known" ? value.total !== null && value.toSend !== null && value.sent !== null && value.total === value.toSend + value.sent && value.asOf !== null : value.total === null && value.toSend === null && value.sent === null && value.asOf === null && value.stale);
export const homeCoverage = z.enum(["complete", "partial", "uncollected"]);
export const homeFilterSchema = z.enum(["urgent", "today_dispatch", "remaining_todos"]);
export type HomeFilter = z.infer<typeof homeFilterSchema>;
export const homeSelectionSchema = z.object({ filter: homeFilterSchema, snapshot: z.string().min(1), asOf: z.iso.datetime(), date: z.iso.date(), coverage: homeCoverage,
  total: observation, unrelatedTodos: observation.nullable(),
}).refine(value => (value.filter === "today_dispatch") === (value.unrelatedTodos === null))
  .refine(value => (value.coverage === "complete") === (value.total.state === "known"));
export const productPageSchema = z.object({ ...pageFields, items: z.array(productSchema).max(100),
  homeSelection: homeSelectionSchema.optional(), workSort: z.object({ sort: z.literal("work_priority"), period }).optional(), connectionSummary: connectionSummarySchema.optional(),
}).refine(pageValid, "다음 목록 정보가 일치하지 않습니다.")
  .refine(page => page.items.every(row => !page.items[0] || JSON.stringify(row.revenue.period) === JSON.stringify(page.items[0].revenue.period)))
  .refine(page => !page.workSort || page.items.every(row => !row.workSortRevenue || JSON.stringify(row.workSortRevenue.period) === JSON.stringify(page.workSort!.period)));
export type IndexProduct = z.infer<typeof productSchema>;
export type IndexPage = z.infer<typeof productPageSchema>;
export const dashboardSchema = z.object({
  connections: z.array(z.object({ id: z.string(), name: z.string(), state: z.enum(["미연결", "확인중", "연결됨", "만료임박", "재인증필요", "연결실패", "해제됨"]), credentialExpiresAt: z.iso.datetime().nullable(), lastSuccessAt: z.iso.datetime().nullable() })),
  counts: z.object({ urgent: observation, todayDispatch: today, otherTodos: observation }).optional(), asOf: z.iso.datetime(),
});
export type HeaderDashboard = z.infer<typeof dashboardSchema>;
export const projectProductPage = (value: ProductPage): IndexPage => { const projection: IndexPage = value; return productPageSchema.parse(projection); };
export const projectDashboard = (value: Dashboard): HeaderDashboard => { const projection: HeaderDashboard = value; return dashboardSchema.parse(projection); };
export function normalizeSearch(value: string) { return value.trim().normalize("NFC").toLowerCase(); }
export function queryString<Q extends object>(value: Q) {
  const result = new URLSearchParams();
  for (const [key, field] of Object.entries(value)) if (field !== undefined) result.set(key, String(field));
  return result.toString();
}
export function sameProductSnapshot(a: IndexPage, b: IndexPage) {
  return (a.homeSelection && b.homeSelection ? true : a.asOf === b.asOf) && JSON.stringify(a.workSort) === JSON.stringify(b.workSort) && JSON.stringify(a.connectionSummary) === JSON.stringify(b.connectionSummary) && JSON.stringify(a.homeSelection) === JSON.stringify(b.homeSelection);
}
export const kstDay = (value: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
export function headerMetrics(data?: HeaderDashboard) {
  const counts = data?.counts;
  const metric = (label: string, value: z.infer<typeof observation> | undefined, unit: string) => ({ label, unit, value: value?.state === "known" ? value.value : null,
    status: !value ? "unsupported" as const : value.state, asOf: value?.asOf ?? null, stale: value?.stale ?? false });
  const dispatch = counts?.todayDispatch;
  const oldDate = dispatch && data && (dispatch.date !== kstDay(data.asOf) || (dispatch.asOf && kstDay(dispatch.asOf) !== dispatch.date));
  return [metric("먼저 확인할 일", counts?.urgent, "건"),
    { ...metric(oldDate ? "발주 (이전 기준)" : "오늘 발주", dispatch ? { ...dispatch, value: dispatch.total } : undefined, "건"),
      note: dispatch?.state === "known" ? `보낼 ${dispatch.toSend} · 보냄 ${dispatch.sent}${oldDate ? ` · ${dispatch.date} 기준` : ""}` : undefined },
    metric("남은 할 일", counts?.otherTodos, "건")];
}

export class ReadFailure extends Error {
  readonly retryable: boolean;
  readonly retryAfterSeconds: number;
  /** 답을 받은 때(performance.now). 기다리라는 시간을 자리가 다시 열려도 이어서 센다. */
  readonly at = performance.now();
  readonly restartList: boolean;
  readonly code?: string;
  readonly httpStatus?: number;
  get retryAt() { return this.at + this.retryAfterSeconds * 1000; }
  constructor(message: string, retryable: boolean, retryAfterSeconds = 0, restartList = false, code?: string, httpStatus?: number) {
    super(message); this.retryable = retryable; this.retryAfterSeconds = retryAfterSeconds; this.restartList = restartList; this.code = code;
    this.httpStatus = httpStatus;
  }
}
// OwnerApi.read의 10초 한도 뒤에 응답을 받고 본문을 읽는 데 2초를 남긴다.
const readTimeoutMs = 12_000;

export async function readApi<T>(path: string, schema: z.ZodType<T>, signal: AbortSignal, expectedStatus?: number): Promise<T> {
  signal.throwIfAborted();
  const request = new AbortController();
  const cancel = () => request.abort(signal.reason);
  signal.addEventListener("abort", cancel, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    request.abort();
  }, readTimeoutMs);
  let response: Response, json: unknown;
  try {
    response = await fetch(path, { credentials: "same-origin", cache: "no-store", referrerPolicy: "no-referrer", signal: request.signal, headers: { accept: "application/json" } });
    json = await response.json().catch(() => null);
    request.signal.throwIfAborted();
  } catch {
    signal.throwIfAborted();
    throw new ReadFailure(timedOut ? "정보를 불러오지 못했습니다." : "연결을 확인하고 다시 시도해 주세요.", true);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
  if (!response.ok) {
    const parsed = problemSchema.safeParse(json);
    const code = parsed.success ? parsed.data.code : "";
    const message = response.status === 401 ? "로그인 상태를 확인해 주세요."
      : response.status === 403 ? "이 정보를 볼 권한이 없습니다."
      : response.status === 404 ? "요청한 정보를 불러올 수 없습니다."
      : response.status === 429 ? "잠시 후 다시 시도해 주세요."
      : "정보를 불러오지 못했습니다.";
    throw new ReadFailure(message, parsed.success ? parsed.data.retryable : response.status >= 500,
      parsed.success ? (parsed.data.retryAfterSeconds ?? 0) : 0, code === "INVALID_CURSOR" || code === "CURSOR_EXPIRED", code, response.status);
  }
  const result = schema.safeParse(json);
  if (!result.success || expectedStatus !== undefined && response.status !== expectedStatus) throw new ReadFailure("응답을 확인하지 못했습니다. 다시 시도해 주세요.", true);
  return result.data;
}
