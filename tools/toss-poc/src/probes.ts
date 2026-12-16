// TOSS 6절 읽기 시험(P-01~P-08·P-15·P-17). 응답은 이 함수 안의 메모리에서만 다루고, 결과는 칸 이름·형식·건수만 남긴다.
import { PocError } from "./client.ts";
import type { Client, Clock } from "./client.ts";
import { PATHS } from "./endpoints.ts";
import { collectShape, enumCounts, formatShape } from "./shape.ts";
import type { Shape } from "./shape.ts";

export type Status = "통과" | "확인 필요" | "실패" | "건너뜀";
export type Section = { id: string; title: string; status: Status; lines: string[] };
export type Report = { sections: Section[]; gap01: string[][]; calls: number; intervalMs: number; stopped?: string };

type Row = Record<string, unknown>;
const DAY = 86_400_000;
const KST = 9 * 3_600_000;
const STOP = new Set(["TOO_MANY_REQUEST", "CALL_CAP", "UNAUTHORIZED", "NETWORK", "NO_TOKEN", "TOKEN_FAILED", "WRITE_BLOCKED"]);

export const ORDER_STATUSES = ["BEFORE_PAYMENT", "PAID", "PREPARING_PRODUCT", "DELIVERING", "DELIVERED", "CONFIRMED_ORDER", "CLAIM_REQUESTED_CANCEL", "CANCELED_PAYMENT", "CLAIM_REJECTED_CANCEL", "REQUESTED_EXCHANGE", "ONGOING_EXCHANGE", "COMPLETED_EXCHANGE", "CLAIM_REJECTED_EXCHANGE", "REQUESTED_RETURN", "ONGOING_RETURN", "COMPLETED_RETURN", "CLAIM_REJECTED_RETURN", "CLAIM_COLLECTING", "CLAIM_COLLECTED", "CLAIM_DELIVERING"] as const;
export const ORDER_TYPES = ["NORMAL", "EXCHANGE_REPLACEMENT"] as const;
export const CLAIM_TYPES = ["CANCEL", "EXCHANGE", "RETURN"] as const;
export const CLAIM_LINE_STATUSES = ["REQUESTED", "REVOKED_REQUEST", "REJECTED_REQUEST", "COLLECTING", "COLLECTED", "REJECTED", "DELIVERING", "COMPLETED", "CANCELLED_ORDER"] as const;
const CHANGE_DATES = ["canceledAt", "dispatchedAt", "confirmedAt"] as const;

export const kstDate = (ms: number): string => new Date(ms + KST).toISOString().slice(0, 10);

/** 응답 날짜를 한국 날짜로. 오프셋이 없으면 적힌 날짜를 그대로 쓴다. */
export function kstDateOf(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(value)) return undefined;
  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(value)) return value.slice(0, 10);
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : kstDate(parsed);
}

const asRows = (value: unknown): Row[] => Array.isArray(value) ? value.filter((item): item is Row => !!item && typeof item === "object") : [];
const record = (value: unknown): Row => value && typeof value === "object" ? value as Row : {};
const num = (row: Row, key: string): number | undefined => typeof row[key] === "number" ? row[key] as number : undefined;
const idOf = (value: unknown): string | undefined => typeof value === "number" || (typeof value === "string" && value) ? String(value) : undefined;
const ratio = (a: number, b: number) => `${a}/${b}${b ? ` (${Math.round((a / b) * 1000) / 10}%)` : ""}`;

type Paged = { items: Row[]; pages: number; emptyButMore: number; anomaly?: string };

async function readAll(client: Client, path: string, query: Record<string, string | number | undefined>, listKey: string, cursorParam: string, shape: Shape, maxPages = 100): Promise<Paged> {
  const items: Row[] = [];
  let cursor: string | undefined;
  let pages = 0;
  let emptyButMore = 0;
  for (;;) {
    const success = record(await client.get(path, { ...query, [cursorParam]: cursor }));
    pages += 1;
    collectShape(success, shape);
    const list = asRows(success[listKey]);
    items.push(...list);
    const next = idOf(success.nextCursor) ?? idOf(success.nextToken);
    const more = typeof success.hasNext === "boolean" ? success.hasNext : next !== undefined;
    if (!more) return { items, pages, emptyButMore };
    if (list.length === 0) emptyButMore += 1;
    if (next === undefined) return { items, pages, emptyButMore, anomaly: "hasNext=true 인데 다음 표지가 없음" };
    if (next === cursor) return { items, pages, emptyButMore, anomaly: "다음 표지가 바뀌지 않음" };
    if (pages >= maxPages) return { items, pages, emptyButMore, anomaly: `쪽 상한 ${maxPages}에서 멈춤` };
    cursor = next;
  }
}

type Hypothesis = { label: string; test: (row: Row) => boolean | undefined };
/** KG-06: 가격·할인 칸의 뜻을 값 없이 "관계가 성립한 건수"로만 본다. */
export const PRICE_HYPOTHESES: Hypothesis[] = [
  { label: "price 가 quantity 로 나누어떨어짐(총액 칸)", test: (r) => { const p = num(r, "price"), q = num(r, "quantity"); return p === undefined || !q ? undefined : p % q === 0; } },
  { label: "originPrice ≥ price", test: (r) => { const o = num(r, "originPrice"), p = num(r, "price"); return o === undefined || p === undefined ? undefined : o >= p; } },
  { label: "totalDiscountPrice = tossShoppingDiscount + tossPayDiscount", test: (r) => { const t = num(r, "totalDiscountPrice"), s = num(r, "tossShoppingDiscount"), d = num(r, "tossPayDiscount"); return t === undefined || s === undefined || d === undefined ? undefined : t === s + d; } },
  { label: "totalDiscountPrice = tossShoppingDiscount + tossPayDiscount + tossPayPoint", test: (r) => { const t = num(r, "totalDiscountPrice"), s = num(r, "tossShoppingDiscount"), d = num(r, "tossPayDiscount"), p = num(r, "tossPayPoint"); return t === undefined || s === undefined || d === undefined || p === undefined ? undefined : t === s + d + p; } },
  { label: "totalDiscountPrice = originPrice − price", test: (r) => { const t = num(r, "totalDiscountPrice"), o = num(r, "originPrice"), p = num(r, "price"); return t === undefined || o === undefined || p === undefined ? undefined : t === o - p; } },
  { label: "price − totalDiscountPrice ≥ 0", test: (r) => { const t = num(r, "totalDiscountPrice"), p = num(r, "price"); return t === undefined || p === undefined ? undefined : p - t >= 0; } },
];

export function priceLines(rows: Row[]): string[] {
  const nonzero = rows.filter((r) => ["tossShoppingDiscount", "tossPayDiscount", "tossPayPoint", "totalDiscountPrice"].some((k) => (num(r, k) ?? 0) !== 0)).length;
  const lines = [`할인·포인트 칸 중 하나라도 0이 아닌 건: ${nonzero}/${rows.length}`];
  for (const { label, test } of PRICE_HYPOTHESES) {
    const results = rows.map(test).filter((value) => value !== undefined);
    const nonzeroResults = rows.filter((r) => ["totalDiscountPrice", "tossShoppingDiscount", "tossPayDiscount", "tossPayPoint"].some((k) => (num(r, k) ?? 0) !== 0)).map(test).filter((value) => value !== undefined);
    lines.push(`${label}: 성립 ${ratio(results.filter(Boolean).length, results.length)} · 할인 있는 건만 ${ratio(nonzeroResults.filter(Boolean).length, nonzeroResults.length)}`);
  }
  return lines;
}

function compactEnum(values: unknown[], known: readonly string[]): string {
  const { counts, unknown } = enumCounts(values, known);
  const parts = Object.entries(counts).map(([key, count]) => `${key} ${count}`);
  return `${parts.join(", ") || "없음"} · 문서 밖 값 ${unknown}건`;
}

const normalize = (text: string) => text.replace(/\s+/g, "");

export async function runProbes(client: Client, options: { clock: Clock; now?: number; detailLimit?: number }): Promise<Report> {
  const { clock } = options;
  const now = options.now ?? clock.now();
  const today = kstDate(now);
  const start31 = kstDate(now - 30 * DAY);
  const start7 = kstDate(now - 6 * DAY);
  const detailLimit = options.detailLimit ?? 3;
  const sections: Section[] = [];
  let stopped: string | undefined;

  const orders31: Row[] = [];
  const orders7: Row[] = [];
  const catalogItemIds = new Set<string>();
  const catalogProductIds = new Set<string>();
  const catalogNames = new Map<string, string>();
  const catalogOptionForms = new Map<string, Set<string>>();
  const productIdsForDetail: string[] = [];
  const facts: Record<string, string> = {};

  async function probe(id: string, title: string, body: (lines: string[]) => Promise<Status>) {
    if (stopped) { sections.push({ id, title, status: "건너뜀", lines: [`앞 단계가 ${stopped}로 멈춰 부르지 않음`] }); return; }
    const lines: string[] = [];
    try {
      sections.push({ id, title, status: await body(lines), lines });
    } catch (error) {
      const code = error instanceof PocError ? error.code : "INTERNAL";
      lines.push(`실패: ${error instanceof PocError ? error.message : "내부 오류(값을 출력하지 않음)"}`);
      sections.push({ id, title, status: "실패", lines });
      if (STOP.has(code) || id === "P-01") stopped = code;
    }
  }

  await probe("P-01", "토큰 발급", async (lines) => {
    const token = await client.issueToken();
    lines.push("요청 형식: 문서(인증 API OpenAPI·curl) — form-urlencoded, grant_type·client_id·client_secret·scope=toss-shopping-fep:write, 1회");
    lines.push(`결과: HTTP ${token.status} · 응답 scope 에 toss-shopping-fep:write ${token.scopeGranted ? "있음" : "없음"}`);
    lines.push(`응답 칸: ${token.fields.join(", ")}`);
    lines.push(`token_type 형식: ${token.tokenType} · expires_in ≈ ${token.expiresInDays ?? "없음"}일`);
    lines.push("토큰은 이 실행의 메모리에만 있고 출력·저장하지 않음");
    facts.token = "client_id 문서 형식";
    return "통과";
  });

  await probe("P-02", `주문 목록 최근 31일(${start31}~${today}, 상태 없이, 커서 끝까지)`, async (lines) => {
    const shape: Shape = new Map();
    const result = await readAll(client, PATHS.orders, { startDate: start31, endDate: today, limit: 50 }, "results", "nextCursor", shape);
    orders31.push(...result.items);
    lines.push(`쪽 ${result.pages} · 상품주문 ${result.items.length}건${result.anomaly ? ` · 이상: ${result.anomaly}` : ""}`);
    lines.push(`productItemId null: ${ratio(result.items.filter((r) => r.productItemId == null).length, result.items.length)}`);
    for (const key of ["ordererRealPhone", "receiverRealPhone"]) lines.push(`${key} null(또는 없음): ${ratio(result.items.filter((r) => r[key] == null).length, result.items.length)}`);
    lines.push(`orderProductStatus: ${compactEnum(result.items.map((r) => r.orderProductStatus), ORDER_STATUSES)}`);
    lines.push(`orderType: ${compactEnum(result.items.map((r) => r.orderType), ORDER_TYPES)}`);
    lines.push(`fastExchange 있음: ${result.items.filter((r) => r.fastExchange && typeof r.fastExchange === "object").length}건`);
    lines.push("[KG-06 가격·할인 관계 — 값 없이 성립 건수]", ...priceLines(result.items));
    lines.push("[필드 목록 — results[]]", ...formatShape(shape, "results"));
    lines.push(...formatShape(shape, "nextCursor"));
    facts.orders = String(result.items.length);
    facts.fastExchange = String(shape.has("results[].fastExchange"));
    facts.exchangeOrders = String(result.items.filter((r) => r.orderType === "EXCHANGE_REPLACEMENT").length);
    return result.anomaly ? "확인 필요" : "통과";
  });

  await probe("P-03", `날짜 기준(최근 7일 ${start7}~${today} 창을 31일 결과와 비교)`, async (lines) => {
    const shape: Shape = new Map();
    const result = await readAll(client, PATHS.orders, { startDate: start7, endDate: today, limit: 50 }, "results", "nextCursor", shape);
    orders7.push(...result.items);
    const ordered = result.items.map((r) => kstDateOf(r.orderedAt));
    const before = ordered.filter((d) => d !== undefined && d < start7).length;
    const inside = ordered.filter((d) => d !== undefined && d >= start7 && d <= today).length;
    const missing = ordered.filter((d) => d === undefined).length;
    lines.push(`7일 창 상품주문 ${result.items.length}건: orderedAt 창 안 ${inside} · 창 앞 ${before} · 날짜 없음 ${missing}`);
    const outside31 = orders31.filter((r) => { const d = kstDateOf(r.orderedAt); return d !== undefined && (d < start31 || d > today); }).length;
    lines.push(`31일 결과 중 orderedAt 이 요청 창 밖: ${outside31}건`);
    const ids7 = new Set(result.items.map((r) => idOf(r.orderProductId)));
    const candidates = orders31.filter((r) => {
      const d = kstDateOf(r.orderedAt);
      return d !== undefined && d < start7 && CHANGE_DATES.some((key) => { const c = kstDateOf(r[key]); return c !== undefined && c >= start7 && c <= today; });
    });
    const appeared = candidates.filter((r) => ids7.has(idOf(r.orderProductId))).length;
    lines.push(`판별 후보(창 앞에 주문, 창 안에 ${CHANGE_DATES.join("·")} 변경): ${candidates.length}건 → 7일 창에 나온 것 ${appeared}건`);
    lines.push(...formatShape(shape, "results[].orderedAt"), ...CHANGE_DATES.flatMap((key) => formatShape(shape, `results[].${key}`)));
    if (before > 0 || appeared > 0) { facts.date = "변경일(주문일 아님)"; lines.push("판정: 주문일 기준이 아님 — 창 앞 주문이 상태 변경으로 나옴"); return "통과"; }
    if (candidates.length > 0) { facts.date = "주문일(orderedAt)"; lines.push("판정: 주문일(orderedAt) 기준 — 창 안에 변경된 옛 주문이 나오지 않음"); return "통과"; }
    facts.date = "판정 불가";
    lines.push("판정 불가: 최근 7일에 상태가 바뀐 옛 주문이 없어 가릴 수 없음(며칠 뒤 다시 실행)");
    return "확인 필요";
  });

  await probe("P-04", `상품주문 단건 조회(최대 ${detailLimit}건)`, async (lines) => {
    const picks = orders31.filter((r) => idOf(r.orderProductId)).slice(0, detailLimit);
    if (!picks.length) { lines.push("주문 0건이라 고를 단건이 없음"); facts.single = "주문 없음"; return "확인 필요"; }
    let sameKeys = 0;
    const differing = new Set<string>();
    let equalFields = 0;
    let totalFields = 0;
    for (const listed of picks) {
      const single = record(await client.get(PATHS.orderProduct(idOf(listed.orderProductId)!)));
      const a = Object.keys(listed).sort().join(","), b = Object.keys(single).sort().join(",");
      if (a === b) sameKeys += 1;
      for (const key of new Set([...Object.keys(listed), ...Object.keys(single)])) {
        totalFields += 1;
        if (JSON.stringify(listed[key]) === JSON.stringify(single[key])) equalFields += 1;
        else differing.add(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key) ? key : "<키>");
      }
      for (const key of ["deliveryCompanyCode", "shippingTrackingNumber", "dispatchedAt", "orderProductStatus"]) {
        if (!(key in single)) differing.add(`${key}(단건에 없음)`);
      }
    }
    lines.push(`단건 ${picks.length}건: 칸 집합이 목록과 같음 ${ratio(sameKeys, picks.length)} · 값이 같은 칸 ${ratio(equalFields, totalFields)}`);
    lines.push(`값·존재가 다른 칸 이름: ${[...differing].sort().join(", ") || "없음"}`);
    facts.single = sameKeys === picks.length ? "목록과 같은 칸" : "칸 차이 있음";
    return sameKeys === picks.length ? "통과" : "확인 필요";
  });

  await probe("P-05", "택배사 목록", async (lines) => {
    const success = record(await client.get(PATHS.deliveryCompanies));
    const list = Array.isArray(success.deliveryCompanies) ? success.deliveryCompanies : [];
    lines.push(`deliveryCompanies: ${list.length}개 · 모두 문자열 ${list.every((item) => typeof item === "string")}`);
    lines.push(...formatShape(collectShape(success)));
    return list.length ? "통과" : "확인 필요";
  });

  await probe("P-06", "클레임 묶음 목록(필터 짝 규칙: type+status 함께 또는 둘 다 없음)", async (lines) => {
    const combos: { type?: string; status?: string }[] = [{}, ...CLAIM_TYPES.map((type) => ({ type, status: "REQUESTED" })), { type: "RETURN", status: "COLLECTING" }, { type: "EXCHANGE", status: "COLLECTING" }];
    const shape: Shape = new Map();
    const all = new Map<string, Row>();
    let anomalies = 0;
    for (const combo of combos) {
      const result = await readAll(client, PATHS.claimGroups, { ...combo, size: 100 }, "items", "nextToken", shape, 30);
      const ids = result.items.map((r) => idOf(r.claimGroupId));
      const dup = ids.length - new Set(ids).size;
      for (const row of result.items) { const id = idOf(row.claimGroupId); if (id) all.set(id, row); }
      if (result.anomaly) anomalies += 1;
      lines.push(`${combo.type ?? "필터 없음"}${combo.status ? `+${combo.status}` : ""}: 쪽 ${result.pages} · 묶음 ${result.items.length} · 같은 조회 안 중복 ${dup} · 빈 쪽인데 hasNext ${result.emptyButMore}${result.anomaly ? ` · 이상: ${result.anomaly}` : ""}`);
    }
    const groups = [...all.values()];
    const linesOfClaims = groups.flatMap((g) => asRows(g.lines));
    lines.push(`중복 제거 뒤 묶음 ${groups.length} · 상품별 줄 ${linesOfClaims.length}`);
    lines.push(`type: ${compactEnum(groups.map((g) => g.type), CLAIM_TYPES)}`);
    lines.push(`lines[].status: ${compactEnum(linesOfClaims.map((l) => l.status), CLAIM_LINE_STATUSES)}`);
    lines.push("[필드 목록 — items[]]", ...formatShape(shape, "items"));
    return anomalies ? "확인 필요" : "통과";
  });

  let catalogMs = 0;
  let catalogCalls = 0;
  const catalogCounts = { products: 0, groups: 0, items: 0, moreItems: 0 };
  await probe("P-07", `상품·옵션 목록(상세 v3는 최대 ${detailLimit}건)`, async (lines) => {
    const started = clock.now();
    const callsBefore = client.calls;
    const productShape: Shape = new Map();
    const products = await readAll(client, PATHS.products, {}, "products", "nextToken", productShape);
    for (const p of products.items) { const id = idOf(p.id); if (id) catalogProductIds.add(id); }
    lines.push(`/products/v2: 쪽 ${products.pages} · 상품 ${products.items.length}${products.anomaly ? ` · 이상: ${products.anomaly}` : ""}`);
    const groupShape: Shape = new Map();
    const groups = await readAll(client, PATHS.groupedItems, { pageSize: 50 }, "items", "nextCursor", groupShape);
    let itemCount = 0;
    for (const group of groups.items) {
      const productId = idOf(group.productId);
      if (productId) { catalogProductIds.add(productId); if (productIdsForDetail.length < detailLimit) productIdsForDetail.push(productId); }
      if (group.hasMoreItems === true) catalogCounts.moreItems += 1;
      for (const item of asRows(group.productItems)) {
        itemCount += 1;
        const id = idOf(item.itemId);
        if (id) { catalogItemIds.add(id); if (typeof item.itemName === "string") catalogNames.set(id, item.itemName); }
      }
    }
    lines.push(`/product-items/grouped-by-products: 쪽 ${groups.pages} · 상품 묶음 ${groups.items.length} · 옵션 ${itemCount} · hasMoreItems=true ${catalogCounts.moreItems}${groups.anomaly ? ` · 이상: ${groups.anomaly}` : ""}`);
    const detailShape: Shape = new Map();
    for (const productId of productIdsForDetail) {
      const detail = record(await client.get(PATHS.productV3(productId)));
      collectShape(detail, detailShape);
      for (const item of asRows(detail.items)) {
        const id = idOf(item.productItemId);
        if (!id) continue;
        catalogItemIds.add(id);
        const values = asRows(item.salesOptions).map((o) => typeof o.value === "string" ? o.value : "");
        const pairs = asRows(item.salesOptions).map((o) => `${typeof o.key === "string" ? o.key : ""}: ${typeof o.value === "string" ? o.value : ""}`);
        catalogOptionForms.set(id, new Set([values.join(" / "), values.join("/"), values.join(" "), values.join(", "), pairs.join(" / "), pairs.join(", ")].map(normalize)));
      }
    }
    lines.push(`/products/{id}/v3: ${productIdsForDetail.length}건 조회`);
    catalogMs = clock.now() - started;
    catalogCalls = client.calls - callsBefore;
    Object.assign(catalogCounts, { products: products.items.length, groups: groups.items.length, items: itemCount });
    lines.push("[필드 목록 — products[]]", ...formatShape(productShape, "products"));
    lines.push("[필드 목록 — grouped items[]]", ...formatShape(groupShape, "items"), ...formatShape(groupShape, "productCount"));
    lines.push("[필드 목록 — v3 items[]]", ...formatShape(detailShape, "items"));
    return products.anomaly || groups.anomaly ? "확인 필요" : "통과";
  });

  await probe("P-08", "주문 ↔ 상품 연결(ID·옵션 이름)", async (lines) => {
    const withItem = orders31.filter((r) => r.productItemId != null);
    const linked = withItem.filter((r) => catalogItemIds.has(idOf(r.productItemId)!));
    const productLinked = orders31.filter((r) => catalogProductIds.has(idOf(r.productId) ?? ""));
    lines.push(`productItemId → 옵션 ID 연결: ${ratio(linked.length, withItem.length)} (null ${orders31.length - withItem.length}건 제외)`);
    lines.push(`productId → 상품 ID 연결: ${ratio(productLinked.length, orders31.length)}`);
    let exact = 0, spaced = 0, salesForm = 0, comparable = 0;
    for (const order of linked) {
      if (typeof order.optionName !== "string") continue;
      const id = idOf(order.productItemId)!;
      const name = catalogNames.get(id);
      const forms = catalogOptionForms.get(id);
      if (name === undefined && !forms) continue;
      comparable += 1;
      if (name !== undefined && order.optionName === name) exact += 1;
      if (name !== undefined && normalize(order.optionName) === normalize(name)) spaced += 1;
      if (forms?.has(normalize(order.optionName))) salesForm += 1;
    }
    lines.push(`optionName = itemName: 그대로 ${ratio(exact, comparable)} · 공백 무시 ${ratio(spaced, comparable)} · v3 salesOptions 조합과 같음 ${ratio(salesForm, comparable)}`);
    facts.link = withItem.length ? ratio(linked.length, withItem.length) : "옵션 ID 있는 주문 없음";
    return withItem.length && linked.length === withItem.length ? "통과" : "확인 필요";
  });

  await probe("P-15", "상품·옵션 전체 다시 읽기 비용", async (lines) => {
    lines.push(`P-07 실측: 호출 ${catalogCalls}회 · ${Math.round(catalogMs / 100) / 10}초 · 상품 ${catalogCounts.products} · 옵션 ${catalogCounts.items}`);
    const fullDetail = catalogCounts.groups + catalogCounts.moreItems;
    lines.push(`[계산] 상세까지 모두 읽으면 호출 ≈ 목록 쪽 + 상품 ${fullDetail}회 → 초당 5회로 ≈ ${Math.round(((catalogCalls - productIdsForDetail.length + fullDetail) / 5) * 10) / 10}초`);
    facts.reread = `${Math.round(catalogMs / 1000)}초`;
    return catalogMs <= 60_000 ? "통과" : "확인 필요";
  });

  sections.push({ id: "P-17", title: "한도 응답 처리", status: "통과", lines: [
    "실서버로 한도를 넘기지 않음. TOO_MANY_REQUEST(errorCode·ErrorType 둘 다) → 즉시 멈춤·간격 2배는 단위 시험(client.test.ts)으로 확인",
    stopped === "TOO_MANY_REQUEST" ? "이번 실행에서 한도 응답을 받아 멈춤" : "이번 실행에서 한도 응답 없음",
  ] });

  const section = (id: string) => sections.find((s) => s.id === id)?.status ?? "건너뜀";
  const gap01 = [
    ["가격·할인 단가·합계(KG-06)", "P-02", section("P-02") === "통과" && Number(facts.orders) > 0 ? `성립 건수 확보(${facts.orders}건) → MAP-3 계산식 검토` : "미해소(주문 0건 또는 실패)"],
    ["날짜 필터 기준", "P-03", facts.date ?? "미해소"],
    ["주문 옵션 ID ↔ 상품 옵션 연결", "P-08", facts.link ?? "미해소"],
    ["옵션명 바꿔도 옵션 ID 유지", "P-14(쓰기)", "미해소 — M2 쓰기 시험, 오너 승인 필요"],
    ["교환 원본 참조(fastExchange)", "P-02", facts.fastExchange === "true" ? `칸 확인(교환 대체 주문 ${facts.exchangeOrders}건)` : "실데이터에 교환 대체 주문 없음 → 미해소"],
    ["재조회 확인", "P-04", facts.single ? `읽기 쪽: ${facts.single}. 쓰기 뒤 반영은 P-09·P-10(M2)` : "미해소"],
  ];
  return { sections, gap01, calls: client.calls, intervalMs: client.limiter.intervalMs, stopped };
}

/** 실행 정보·조회 조건은 내부 메타데이터다. 응답에서 만든 결과 줄·표는 합치기 전에 별도로 가린다. */
export function renderReport(report: Report, header: string[], sanitizeResult: (text: string) => string = (text) => text): string {
  const out = [...header, ""];
  for (const section of report.sections) {
    out.push(`## ${section.id} ${section.title} — ${section.status}`, ...section.lines.map((line) => `- ${sanitizeResult(line)}`), "");
  }
  out.push("## GAP-01 읽기 항목 해소 표", "| 항목 | 시험 | 결과 |", "|---|---|---|", ...report.gap01.map((row) => `| ${sanitizeResult(row.join(" | "))} |`), "");
  out.push(`총 호출 ${report.calls}회 · 마지막 호출 간격 ${report.intervalMs}ms${report.stopped ? ` · 멈춤: ${report.stopped}` : ""}`);
  return out.join("\n");
}
