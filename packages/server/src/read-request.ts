import { createHash } from "node:crypto";
import { ApiError } from "./problem.ts";
import { parseHomeTaskSelection } from "./home-task-selection.ts";
import type { S } from "./read-model.ts";

export type ReadOperation = "listProducts" | "getDashboard" | "listListingConnectionRows" | "getHomeSummary" | "getHomeMenuSummary" | "listHomeTasks" | "listHomeDispatches" | "listHomeProductSales" | "listHomeProductDispatches" | "getProduct";
export type ProductSort = "urgent_first" | "registered" | "work_priority";
export type HomeFilter = "urgent" | "today_dispatch" | "remaining_todos";
export interface ReadQuery {
  operation: ReadOperation; limit: number; cursor?: string; snapshot?: string; homeFilter?: HomeFilter;
  q?: string; salesChannel?: string; groupBy?: "product" | "supplier";
  sort?: ProductSort; from?: string; to?: string;
  filter?: "all" | "urgent" | "remaining_todos"; scope?: "all" | "unrelated"; category?: "발주·상품" | "송장" | "연결·실행기" | "클레임";
  view?: "tasks" | "rows"; expandDispatch?: boolean; selectedBatchId?: string; productId?: string; taskSelection?: S["HomeTaskSelection"];
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function readToken(value: string): string {
  if (!uuid.test(value)) throw new ApiError("INVALID_CURSOR");
  return value.toLowerCase();
}
const fields: Record<ReadOperation, readonly string[]> = {
  listProducts: ["limit", "cursor", "from", "to", "q", "salesChannel", "groupBy", "sort", "homeFilter", "homeSnapshot"],
  getDashboard: ["from", "to"],
  getProduct: ["from", "to"],
  listListingConnectionRows: ["limit", "cursor", "snapshot"], getHomeSummary: ["homeSnapshot"],
  getHomeMenuSummary: [],
  listHomeTasks: ["filter", "scope", "category", "view", "q", "expandDispatch", "selectedBatchId", "productId", "taskSelection", "homeSnapshot", "cursor", "limit"],
  listHomeDispatches: ["homeSnapshot", "cursor", "limit"],
  listHomeProductDispatches: ["homeSnapshot"],
  listHomeProductSales: ["from", "to", "sort", "salesSnapshot", "cursor", "limit"],
};
export function readQuery(request: Request, operation: ReadOperation): ReadQuery {
  if (operation === "getHomeMenuSummary" && (request.body || request.headers.has("transfer-encoding") || (request.headers.get("content-length") ?? "0") !== "0")) {
    throw new ApiError("BAD_REQUEST");
  }
  const params = new URL(request.url).searchParams;
  for (const name of params.keys()) if (!fields[operation].includes(name) || params.getAll(name).length !== 1) throw new ApiError("BAD_REQUEST");
  const result: ReadQuery = { operation, limit: 50 };
  const limit = params.get("limit");
  if (limit !== null) {
    if (!/^[1-9][0-9]?$|^100$/.test(limit)) throw new ApiError("BAD_REQUEST");
    result.limit = Number(limit);
  }
  for (const key of ["cursor", "snapshot", "homeSnapshot", "salesSnapshot"] as const) {
    const value = params.get(key);
    if (value !== null) result[key === "cursor" ? "cursor" : "snapshot"] = readToken(value);
  }
  for (const key of ["from", "to"] as const) {
    const value = params.get(key);
    if (value !== null) {
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value) || !Number.isFinite(Date.parse(value))) throw new ApiError("BAD_REQUEST");
      result[key] = new Date(value).toISOString();
      if (value.slice(0, 19) !== result[key].slice(0, 19)) throw new ApiError("BAD_REQUEST");
    }
  }
  if (!!result.from !== !!result.to || (result.from && result.from >= result.to!)) throw new ApiError("BAD_REQUEST");
  const q = params.get("q");
  if (q !== null) {
    if (Array.from(q).length > 200) throw new ApiError("BAD_REQUEST");
    result.q = q.trim().normalize("NFC").toLowerCase();
    if (!result.q) throw new ApiError("BAD_REQUEST");
  }
  const channel = params.get("salesChannel");
  if (channel !== null) {
    if (!channel || Array.from(channel).length > 80) throw new ApiError("BAD_REQUEST");
    result.salesChannel = channel;
  }
  const enums = { sort: ["urgent_first", "registered", "work_priority"], groupBy: ["product", "supplier"], homeFilter: ["urgent", "today_dispatch", "remaining_todos"],
    filter: ["urgent", "remaining_todos"], scope: ["all", "unrelated"], category: ["발주·상품", "송장", "연결·실행기", "클레임"] } as const;
  for (const key of ["sort", "groupBy", "homeFilter", "filter", "scope", "category"] as const) {
    const value = params.get(key);
    if (value !== null) {
      if (!(enums[key] as readonly string[]).includes(value)) throw new ApiError("BAD_REQUEST");
      Object.assign(result, { [key]: value });
    }
  }
  if (operation === "listHomeTasks") {
    const view = params.get("view");
    const productId = params.get("productId");
    const taskSelection = params.get("taskSelection");
    if (view !== null && view !== "tasks" && view !== "rows") throw new ApiError("BAD_REQUEST");
    result.view = view ?? "tasks";
    result.filter ??= "all";
    if (productId !== null) {
      if (!uuid.test(productId) || !result.snapshot || result.view === "rows" || result.scope === "unrelated") throw new ApiError("BAD_REQUEST");
      result.productId = productId.toLowerCase();
    }
    if (taskSelection !== null) {
      if (!result.snapshot || productId !== null || result.view === "rows" || result.scope === "unrelated") throw new ApiError("BAD_REQUEST");
      result.taskSelection = parseHomeTaskSelection(taskSelection);
    }
    if (result.view === "rows") {
      if (params.has("scope") || params.has("category")) throw new ApiError("BAD_REQUEST");
      const expand = params.get("expandDispatch");
      if (expand !== null && expand !== "true" && expand !== "false") throw new ApiError("BAD_REQUEST");
      result.expandDispatch = expand === "true";
      const selected = params.get("selectedBatchId");
      if (selected !== null) { if (!uuid.test(selected)) throw new ApiError("BAD_REQUEST"); result.selectedBatchId = selected.toLowerCase(); }
    } else {
      if (q !== null || params.has("expandDispatch") || params.has("selectedBatchId")) throw new ApiError("BAD_REQUEST");
      result.scope ??= "all";
    }
  }
  if (operation === "listProducts" && result.snapshot && !result.homeFilter) throw new ApiError("BAD_REQUEST");
  if (operation === "listHomeProductDispatches" && !result.snapshot) throw new ApiError("BAD_REQUEST");
  return result;
}
export const digest = (value: unknown): Buffer => createHash("sha256").update(JSON.stringify(value)).digest();
/** The caller always supplies the current normalized request; a stored hash is never input. */
export function readFingerprint(query: ReadQuery, salt: Buffer, scope: string | null, period: { from: string; to: string } | null, sort: ProductSort | null): Buffer {
  if (salt.byteLength !== 32) throw new ApiError("INVALID_CURSOR");
  const rows = query.operation === "listHomeTasks" && query.view === "rows";
  const canonical = JSON.stringify([rows ? "sellerOrder.home-task-rows" : "sellerOrder.read-request", rows ? 1 : 2, query.operation, scope, query.q ?? null,
    period?.from ?? null, period?.to ?? null, query.salesChannel ?? null, query.groupBy ?? null, sort, query.homeFilter ?? null,
    query.filter ?? (rows ? "all" : null), rows ? null : query.scope ?? null, query.category ?? null,
    ...(rows ? ["rows", String(query.expandDispatch ?? false), query.selectedBatchId?.toLowerCase() ?? null] : []),
    ...(query.productId ? [query.productId] : []),
    ...(query.taskSelection ? [query.taskSelection] : [])]);
  return createHash("sha256").update("sellerOrder.read-request.v2", "utf8").update(Buffer.from([0])).update(salt).update(canonical, "utf8").digest();
}
export function kstPeriod(asOf: string): { from: string; to: string; timezone: "Asia/Seoul"; basis: "payment_confirmed_at" } {
  const date = new Date(Date.parse(asOf) + 9 * 3_600_000).toISOString().slice(0, 10);
  const start = Date.parse(`${date}T00:00:00+09:00`);
  return { from: new Date(start - 29 * 86_400_000).toISOString(), to: new Date(start + 86_400_000).toISOString(), timezone: "Asia/Seoul", basis: "payment_confirmed_at" };
}
/** Unicode scalar comparison: locale and UTF-16 surrogate ordering are not the API contract. */
export function scalarCompare(a: string, b: string): number {
  const left = Array.from(a, char => char.codePointAt(0)!), right = Array.from(b, char => char.codePointAt(0)!);
  for (let i = 0; i < Math.min(left.length, right.length); i++) if (left[i] !== right[i]) return left[i]! - right[i]!;
  return left.length - right.length;
}
