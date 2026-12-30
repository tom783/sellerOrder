import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components, operations } from "../../../apps/web/app/_shell/api.generated.ts";
import { errorStatus } from "@sellerorder/contracts";
import { allProducts, connectionSummary, date, dispatchFacts, dispatchPage, expectedProductIds, fact, mappingTarget, partialSummary, productPage, queries, remainingTasks, snapshot, summary, taskFacts, taskPage, urgentTasks, zeroSummary, type TaskFact } from "./fixtures/home-filter.ts";
import { previousMenuCount } from "./fixtures/home-v2-projection.ts";
import { asOf, known, legacyPage, uncollected } from "./fixtures/work-read.ts";
import { claimReadDelayed, jobConfirmationTimedOut, orderCollectionDelayed, readScopeFacts, unscopedConnection } from "./fixtures/home-task-target-scope.ts";
import { snapshotFailure, snapshotTimes } from "./fixtures/home-snapshot.ts";
import { beforeSnapshotResponses } from "./fixtures/home-snapshot-compatibility.ts";

// 공개 계약의 호환 대조다. 실제 라우트·DB·화면 검증을 대신하지 않는다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const baseline = JSON.parse(readFileSync(new URL("./fixtures/home-filter-baseline.json", import.meta.url), "utf8")) as {
  sourceCommit: string;
  unchanged: { schema?: string; path?: string; method?: string; sha256: string }[];
  productParameters: { key: string; sha256: string }[];
  productResponse: string;
  productRequired: string[];
};
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
type S = components["schemas"];
const root = "https://sellerorder.invalid/home-filter-contract";
const ajv = new Ajv2020({ strict: false, allErrors: true, coerceTypes: false, useDefaults: false, removeAdditional: false });
const addFormats = createRequire(import.meta.url)("ajv-formats") as FormatsPlugin;
addFormats(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
const validators = new Map<string, ReturnType<typeof ajv.compile>>();
function check(name: string, value: unknown, expected = true) {
  const validate = validators.get(name) ?? ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  validators.set(name, validate);
  expect(validate(value), JSON.stringify(validate.errors?.slice(0, 5))).toBe(expected);
}
const scalar = (a: string, b: string) => {
  const av = Array.from(a.normalize("NFC"), char => char.codePointAt(0)!);
  const bv = Array.from(b.normalize("NFC"), char => char.codePointAt(0)!);
  for (let i = 0; i < Math.min(av.length, bv.length); i++) if (av[i] !== bv[i]) return av[i]! - bv[i]!;
  return av.length - bv.length;
};
// 합성 근거의 인수 oracle. 실제 provider/DB 정규화 구현으로 내보내지 않는다.
function normalize(facts: TaskFact[]) {
  const groups = new Map<string, S["HomeTask"]>();
  for (const row of facts) {
    if (row.seller !== "current" || !row.permitted || !row.active || !row.actionable) continue;
    const { task } = row, { target } = task;
    const identity = target.kind === "listing_connection"
      ? [target.kind, target.salesSourceId, target.listingIdentity!.kind, target.listingIdentity!.externalProductId, target.listingIdentity!.productNameRaw, target.listingIdentity!.optionText]
      : [target.kind, target.id];
    const scope = target.scope;
    const scopeKey = scope === undefined ? null : scope.kind === "read" ? [scope.kind, scope.readKind] : [scope.kind, scope.jobKind];
    const key = JSON.stringify([task.processingAction, row.normalizedCause ?? task.processingAction, identity, scopeKey]);
    const prior = groups.get(key);
    if (!prior) groups.set(key, structuredClone(task));
    else {
      prior.urgent ||= task.urgent;
      if (prior.urgent) prior.state = "긴급";
      for (const product of task.products) if (!prior.products.some(value => value.productId === product.productId && value.salesOptionId === product.salesOptionId)) prior.products.push(product);
    }
  }
  return [...groups.values()];
}
const normalized = normalize(taskFacts);
const kstDate = (at: string) => new Date(Date.parse(at) + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
function todayRows() {
  return dispatchFacts.filter(row => row.seller === "current" && row.permitted && row.row.batch.state !== "취소됨" && kstDate(row.row.batch.scheduledAt) === date);
}

describe("DEC-039 새 읽기와 생성 타입·공통 오류", () => {
  it("새 operationId는 유일하고 화면·권한·no-store·공통 오류에 연결된다", () => {
    const ids = Object.values(api.paths).flatMap(path => Object.values(path as object).map(value => (value as { operationId: string }).operationId));
    expect(new Set(ids).size).toBe(ids.length);
    for (const [path, id, response] of [["/home/summary", "getHomeSummary", "HomeSummary"], ["/home/tasks", "listHomeTasks", "HomeTaskPage"], ["/home/dispatches", "listHomeDispatches", "HomeDispatchPage"]]) {
      const operation = api.paths[path!].get;
      expect(operation.operationId).toBe(id);
      expect(operation.security).toEqual([{ SellerSession: [] }]);
      expect(operation["x-state-changing"]).toBe(false);
      expect(operation["x-fr-ids"].length).toBeGreaterThan(0);
      expect(api["x-screen-operations"]["SCR-01"]).toContain(id);
      expect(operation.responses[200].headers["Cache-Control"].schema.const).toBe("no-store");
      const schema = operation.responses[200].content["application/json"].schema;
      if (path === "/home/tasks") expect(schema.oneOf.map((item: { $ref: string }) => item.$ref)).toEqual(["#/components/schemas/HomeTaskPage", "#/components/schemas/HomeTaskRowPage"]);
      else expect(schema.$ref).toBe(`#/components/schemas/${response}`);
      for (const [status, code] of [[400, "INVALID_CURSOR"], [410, "CURSOR_EXPIRED"], [503, "TEMPORARILY_UNAVAILABLE"]] as const) {
        expect(operation.responses[status].$ref).toBe(`#/components/responses/Error${status}`);
        expect(operation["x-error-codes"][status]).toContain(code);
        expect(errorStatus[code]).toBe(status);
      }
    }
    expect(queries.products.homeFilter).toBe("urgent");
    expect(queries.tasks.scope).toBe("unrelated");
  });
  it("단일 조건만 받고 오른쪽 읽기는 검색·선택·표시 기간을 받지 않는다", () => {
    const filter = api.paths["/products"].get.parameters.find((p: { name?: string }) => p.name === "homeFilter");
    expect(filter.required).toBe(false);
    const validate = ajv.compile({ $ref: `${root}#/components/schemas/HomeFilter` });
    for (const value of ["urgent", "today_dispatch", "remaining_todos"]) expect(validate(value)).toBe(true);
    for (const value of ["", "all", "urgent,remaining_todos", ["urgent", "remaining_todos"]]) expect(validate(value)).toBe(false);
    for (const path of ["/home/summary", "/home/tasks", "/home/dispatches"]) {
      const names = api.paths[path].get.parameters.map((p: { name?: string }) => p.name);
      for (const name of ["from", "to", "salesChannel"]) expect(names).not.toContain(name);
      if (path === "/home/tasks") expect(names).toContain("productId");
      else for (const name of ["q", "productId"]) expect(names).not.toContain(name);
    }
    check("ProductPage", legacyPage);
  });
  it("상품의 빈 쪽에서 상품 ID와 확인된 0을 유지하고 미확인과 구분한다", () => {
    const productId = "123e4567-e89b-12d3-a456-426614174000";
    const request: NonNullable<operations["listHomeTasks"]["parameters"]["query"]> = { productId, limit: 100 };
    const empty = { ...taskPage("all"), items: [], nextCursor: null, hasMore: false, total: known(0), productId: request.productId };
    check("HomeTaskPage", empty);
    check("HomeTaskPage", { ...empty, scope: "unrelated" }, false);
    check("HomeTaskPage", { ...empty, productId: "없는 형식" }, false);
    check("HomeTaskPage", { ...empty, coverage: "partial", total: uncollected });
    check("HomeTaskPage", { ...empty, coverage: "partial" }, false);
    expect(api.paths["/home/tasks"].get["x-error-codes"]["400"]).toContain("INVALID_CURSOR");
  });
  it("메뉴 읽기는 요약의 긴급 수를 재사용하고 실패를 확인된 0과 구분한다", () => {
    const menu = api.paths["/home/menu-summary"].get;
    expect(menu.operationId).toBe("getHomeMenuSummary");
    expect(menu.security).toEqual([{ SellerSession: [] }]);
    expect(menu.parameters).toBeUndefined();
    expect(menu.responses["200"].headers["Cache-Control"].schema.const).toBe("no-store");
    check("HomeMenuSummary", { urgent: summary.urgent, taskCheckState: "complete" });
    check("HomeMenuSummary", { urgent: known(0), taskCheckState: "complete" });
    check("HomeMenuSummary", { urgent: uncollected, taskCheckState: "failed" });
    check("HomeMenuSummary", { urgent: known(0), taskCheckState: "failed" }, false);
    check("HomeMenuSummary", { urgent: uncollected, taskCheckState: "complete" }, false);
    check("HomeMenuSummary", { urgent: known(0), taskCheckState: "complete", snapshot }, false);
  });
  it("필터 생략은 전체 할 일이며 응답은 all과 긴급·남은 일의 합으로 나타낸다", () => {
    const filter = api.paths["/home/tasks"].get.parameters.find((p: { name?: string }) => p.name === "filter");
    expect(filter.required).toBe(false);
    expect(filter.schema.enum).toEqual(["urgent", "remaining_todos"]);
    const request: NonNullable<operations["listHomeTasks"]["parameters"]["query"]> = { homeSnapshot: snapshot };
    expect(request.filter).toBeUndefined();
    const pages = [taskPage("all"), taskPage("all", 100), taskPage("all", 200)];
    pages.forEach(page => check("HomeTaskPage", page));
    const ids = pages.flatMap(page => page.items.map(row => row.id));
    expect(new Set(ids).size).toBe(summary.urgent.value! + summary.remainingTodos.value!);
    expect(pages.every(page => page.filter === "all" && page.total.value === ids.length)).toBe(true);
    expect(taskPage("all", 0, "unrelated").total.value).toBe(summary.unrelatedUrgent.value! + summary.unrelatedRemaining.value!);
  });
  it("묶음 판정 값과 정상 상품 수의 미확인·확인0을 구분한다", () => {
    for (const group of ["shipping_deadline", "stock_claim", "connection_inventory", "other"] as const) check("HomeTask", { ...urgentTasks[0], group });
    check("HomeTask", { ...urgentTasks[0], group: "unknown" }, false);
    check("HomeTask", { ...urgentTasks[126], group: "other" }, false);
    check("HomeSummary", { ...summary, automaticProductCount: known(0) });
    check("HomeSummary", { ...summary, automaticProductCount: known(42) });
    check("HomeSummary", { ...partialSummary, automaticProductCount: uncollected });
    check("HomeSummary", { ...partialSummary, automaticProductCount: known(0) }, false);
  });
});

describe("처리 줄 모집단·긴급 배타 귀속·상품 연관", () => {
  it("같은 연결 줄의 주문5개 예외를 한 줄로 세고 긴급 근거 하나가 있으면 남은 일에서 뺀다", () => {
    const row = normalized.find(row => row.id === "task-u-000")!;
    check("HomeTask", row);
    expect(taskFacts.filter(row => row.evidenceId.startsWith("mapping-order-exception"))).toHaveLength(5);
    expect(normalized.filter(value => value.id === row.id)).toHaveLength(1);
    expect(row.urgent).toBe(true);
    expect(row.category).toBe("발주·상품");
    expect(row.affectedCount).toBe(5);
    expect(normalized.filter(row => row.urgent)).toHaveLength(127);
    expect(normalized.filter(row => !row.urgent)).toHaveLength(128);
  });
  it("같은 상품의 별도 긴급/비긴급 처리 줄을 각각 유지하며 상품은 조건 안에서 한 번만 센다", () => {
    for (const urgent of [true, false]) {
      const ids = normalized.filter(row => row.urgent === urgent).flatMap(row => row.products.map(product => product.productId));
      expect(new Set(ids).size).toBe(125);
      expect(ids).toContain("p000");
    }
    expect(normalized.filter(row => row.urgent).flatMap(row => row.products).filter(row => row.productId === "p000")).toHaveLength(2);
  });
  it("상품 연결 원문 키는 source/두 식별 영역·공백/대소문자를 보존하며 같은 행의 모든 상품 근거를 보존한다", () => {
    const first = urgentTasks[0]!;
    const alternate = { ...first, products: [remainingTasks[1]!.products[0]!] };
    const joined = normalize([fact(first), fact(alternate)]);
    expect(joined).toHaveLength(1);
    expect(joined[0]!.products.map(row => row.productId)).toEqual(["p000", "p001"]);
    const targets: S["HomeTaskTarget"][] = [
      mappingTarget,
      { ...mappingTarget, salesSourceId: "source-other" },
      { ...mappingTarget, listingIdentity: { kind: "product_name", externalProductId: null, productNameRaw: "raw-id", optionText: "3kg" } },
      { ...mappingTarget, listingIdentity: { ...mappingTarget.listingIdentity, optionText: "3kg " } },
      { ...mappingTarget, listingIdentity: { ...mappingTarget.listingIdentity, externalProductId: "RAW-ID" } },
    ];
    expect(normalize(targets.map((target, i) => fact({ ...first, id: `key-${i}`, target })))).toHaveLength(5);
  });
  it("주문별 양식/송장/클레임 작업은 주문과 처리 action으로 구별하고 누락 칸 근거는 중복 가산하지 않는다", () => {
    const row = remainingTasks[0]!;
    expect(normalize([fact(row), fact(row, { evidenceId: "second-missing-column" })])).toHaveLength(1);
    expect(normalize([fact(row), fact({ ...row, target: { ...row.target, id: "different-order" }, id: "different-order" })])).toHaveLength(2);
    expect(normalize([fact(row), fact({ ...row, processingAction: "tracking_input", id: "another-action" })])).toHaveLength(2);
  });
  it("남은 종류별 수의 배타적 합과 무관/미연결을 구분하고 진행 상황·해소·권한 밖 근거는 제외한다", () => {
    const rows = normalized.filter(row => !row.urgent);
    const counts = ["발주·상품", "송장", "연결·실행기", "클레임"].map(category => rows.filter(row => row.category === category).length);
    expect(counts).toEqual([43, 42, 2, 41]);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(summary.remainingTodos.value);
    expect(rows.filter(row => row.relation === "unlinked_sale")).toHaveLength(1);
    expect(rows.filter(row => row.relation === "unrelated")).toHaveLength(2);
    expect(rows.filter(row => row.relation === "unrelated").every(row => row.category === "연결·실행기")).toBe(true);
    for (const id of ["hidden-seller", "hidden-permission", "retired", "resolved"]) expect(normalized.map(row => row.id)).not.toContain(id);
    for (const filter of ["urgent", "remaining_todos"] as const) {
      check("HomeTaskPage", taskPage(filter, 0, "unrelated"));
      expect(taskPage(filter, 0, "unrelated").items.every(row => row.relation === "unrelated")).toBe(true);
    }
  });
});

describe("100개 초과 전체 집합·KST 오늘 차수", () => {
  for (const filter of ["urgent", "remaining_todos"] as const) it(`${filter} 처리 줄은100개 표시 배열을 넘겨 중복 없이 끝까지 순회한다`, () => {
    const first = taskPage(filter), last = taskPage(filter, 100);
    check("HomeTaskPage", first); check("HomeTaskPage", last);
    expect(first.items).toHaveLength(100);
    expect(first.hasMore).toBe(true); expect(first.nextCursor).not.toBeNull();
    expect(last.hasMore).toBe(false); expect(last.nextCursor).toBeNull();
    const ids = [...first.items, ...last.items].map(row => row.id);
    expect(new Set(ids).size).toBe(filter === "urgent" ? 127 : 128);
    expect(first.total.value).toBe(ids.length);
    expect(last.total).toEqual(first.total);
    expect(ids).toEqual(normalized.filter(row => row.urgent === (filter === "urgent")).map(row => row.id).sort(scalar));
  });
  it("KST 자정 포함/다음날 미포함·취소/이월/제외·SKU 중복과 보낼/보냄을 같은 근거로 계산한다", () => {
    const counts = { toSend: 0, sent: 0 };
    const products = new Set<string>();
    for (const row of todayRows()) {
      const included = row.orders.filter(order => order.included && !order.moved);
      counts[row.row.batch.deliveredAt ? "sent" : "toSend"] += new Set(included.map(order => order.id)).size;
      for (const order of included) products.add(order.productId);
    }
    expect(counts).toEqual({ toSend: 63, sent: 62 });
    expect(counts.toSend + counts.sent).toBe(summary.pendingDispatch.pendingOrderCount! + summary.pendingDispatch.sentTodayOrderCount!);
    expect(products.size).toBe(125);
    for (const id of ["excluded", "moved", "yesterday", "tomorrow", "canceled", "other"]) expect(products.has(id)).toBe(false);
    expect(kstDate("2026-12-15T14:59:59Z")).toBe("2026-12-15");
    expect(kstDate("2026-12-15T15:00:00Z")).toBe(date);
  });
  it("보낸 뒤 수량을0으로 떨어뜨리지 않고 오늘 차수도100개를 넘겨 조회한다", () => {
    const first = dispatchPage(), last = dispatchPage(100);
    check("HomeDispatchPage", first); check("HomeDispatchPage", last);
    expect([...first.items, ...last.items]).toHaveLength(125);
    expect(first.pendingDispatch).toEqual(summary.pendingDispatch);
    expect(last.pendingDispatch).toEqual(first.pendingDispatch);
    expect(first.items[0]!.includedOrderCount).toBe(1);
    expect(first.items[0]!.productPreview?.products[0]?.orderCount).toBe(1);
    expect(first.items[1]!.group).toBe("sent_today");
    expect(first.items[1]!.deliveredAt).not.toBeNull();
  });
});

describe("관측 상태와 schema 경계", () => {
  it("확인0·부분·미확인·오래된 전체 snapshot의 의미를 보존한다", () => {
    check("HomeSummary", summary); check("HomeSummary", zeroSummary); check("HomeSummary", partialSummary);
    check("HomeSummary", { ...partialSummary, taskCoverage: "uncollected" });
    const stale = structuredClone(summary);
    for (const count of [stale.urgent, stale.remainingTodos, stale.unrelatedUrgent, stale.unrelatedRemaining, ...Object.values(stale.remainingByCategory)]) count.stale = true;
    check("HomeSummary", stale);
    expect(stale.urgent.asOf).toBe(asOf);
    expect(zeroSummary.urgent.value).toBe(0);
    expect(partialSummary.urgent.value).toBeNull();
    check("HomeSummary", { ...summary, taskCoverage: "partial" }, false);
    check("HomeSummary", { ...partialSummary, remainingTodos: known(0) }, false);
    check("HomeSummary", { ...summary, dispatchCoverage: "uncollected" }, false);
  });
  it("미확인 빈 페이지를 확인0으로 만들거나 오늘 발주에 무관 줄을 넣으면 거절한다", () => {
    const page = productPage("urgent");
    check("HomeProductSelection", { ...page.homeSelection, coverage: "partial", total: uncollected });
    check("HomeProductSelection", { ...page.homeSelection, coverage: "partial", total: known(0) }, false);
    check("HomeProductSelection", { ...productPage("today_dispatch").homeSelection, unrelatedTodos: known(0) }, false);
    check("HomeTaskPage", { ...taskPage("urgent"), coverage: "uncollected", items: [], total: uncollected, nextCursor: null, hasMore: false });
    check("HomeTaskPage", { ...taskPage("urgent"), coverage: "uncollected", total: known(0) }, false);
    check("HomeTask", { ...remainingTasks[125], relation: "unlinked_sale", category: "연결·실행기" }, false);
    check("HomeTask", { ...urgentTasks[0], category: "연결·실행기" }, false);
    check("HomeTask", { ...urgentTasks[0], relation: "unrelated" }, false);
    check("HomeTaskTarget", { ...mappingTarget, id: "storage-listing-uuid" }, false);
  });
});

type ProductQuery = NonNullable<operations["listProducts"]["parameters"]["query"]>;
// 불투명 cursor의 서버 registry를 흉내 낸 계약 mock. token에 query/PII를 인코딩하지 않는다.
function productMock() {
  const cursors = new Map<string, { scope: string; offset: number; snapshot: string }>();
  const snapshots = new Map([[snapshot, asOf]]);
  let serial = 0;
  return (query: ProductQuery, auth: "owner" | "none" | "denied" = "owner", permission = "current", expired = false, readAt = asOf, currentAmount = 900): { status: number; code?: string; page?: S["ProductPage"] } => {
    if (auth === "none") return { status: 401, code: "UNAUTHENTICATED" };
    if (auth === "denied") return { status: 403, code: "OWNER_REQUIRED" };
    const q = query.q?.trim().normalize("NFC").toLowerCase();
    if (q === "" || query.homeSnapshot && !query.homeFilter) return { status: 400, code: "BAD_REQUEST" };
    const cursor = query.cursor ? cursors.get(query.cursor) : null;
    if (query.cursor && !cursor || query.homeSnapshot && !snapshots.has(query.homeSnapshot) || cursor && query.homeSnapshot && cursor.snapshot !== query.homeSnapshot) return { status: 400, code: "INVALID_CURSOR" };
    const token = query.homeSnapshot ?? cursor?.snapshot ?? `opaque-home-${++serial}`;
    const initialAsOf = snapshots.get(token) ?? readAt;
    snapshots.set(token, initialAsOf);
    const scope = JSON.stringify([permission, q, query.homeFilter, query.sort, query.salesChannel, query.groupBy, query.from, query.to, token]);
    if (query.cursor && (!cursor || cursor.scope !== scope)) return { status: 400, code: "INVALID_CURSOR" };
    const failure = snapshotFailure(readAt, initialAsOf);
    if (failure) return failure;
    if (expired) return { status: 410, code: "CURSOR_EXPIRED" };
    const memberIds = query.homeFilter === "today_dispatch"
      ? new Set(todayRows().flatMap(row => row.orders.filter(order => order.included && !order.moved).map(order => order.productId)))
      : new Set(normalized.filter(row => row.urgent === (query.homeFilter === "urgent")).flatMap(row => row.products.map(product => product.productId)));
    const rows = allProducts.filter(row => memberIds.has(row.id) && (!q || row.name.toLowerCase().includes(q)) && (!query.salesChannel || row.salesChannels.includes(query.salesChannel))).sort((a, b) => query.homeFilter === "today_dispatch" ? scalar(a.name, b.name) || scalar(a.id, b.id) : expectedProductIds.indexOf(a.id) - expectedProductIds.indexOf(b.id));
    const offset = cursor?.offset ?? 0, limit = query.limit ?? 50;
    const hasMore = offset + limit < rows.length;
    const nextCursor = hasMore ? `opaque-page-${++serial}` : null;
    if (nextCursor) cursors.set(nextCursor, { scope, offset: offset + limit, snapshot: token });
    const items = rows.slice(offset, offset + limit).map(row => ({ ...row, ...(query.homeFilter === "today_dispatch" ? { pendingDispatch: { group: "today" as const, pendingOrderCount: 1, automaticOrderCount: 0, archived: false } } : {}), revenue: { ...row.revenue, asOf: readAt, salesAmount: { amount: currentAmount, currency: "KRW" as const }, period: query.from ? { ...row.revenue.period, from: query.from, to: query.to! } : row.revenue.period } }));
    const page = { ...productPage(query.homeFilter!), asOf: readAt, items, nextCursor, hasMore, ...(query.homeFilter === "today_dispatch" ? { dispatchGroups: { overdue: true, today: !hasMore, automatic: !hasMore } } : {}) };
    page.homeSelection = { ...page.homeSelection!, snapshot: token, asOf: initialAsOf, date: kstDate(initialAsOf), total: { ...known(rows.length), asOf: initialAsOf } };
    return { status: 200, page };
  };
}

describe("검색+단일 조건+cursor 계약 mock", () => {
  it("R146 같은 homeSnapshot의 임의 기간 매출·응답 시각은 현재 읽기이고 집합·순서·homeSelection 기준은 고정한다", () => {
    const read = productMock(), first = read(queries.products);
    const currentQuery = { ...queries.products, from: "2026-12-01T00:00:00Z", to: "2026-12-02T00:00:00Z" };
    const current = read(currentQuery, "owner", "current", false, snapshotTimes.current, 7000);
    check("ProductPage", current.page);
    expect(current.page!.items.map(row => row.id)).toEqual(first.page!.items.map(row => row.id));
    expect(current.page!.workSort).toEqual(first.page!.workSort);
    expect(current.page!.homeSelection).toEqual(first.page!.homeSelection);
    expect(current.page!.asOf).toBe(snapshotTimes.current);
    expect(current.page!.homeSelection!.asOf).toBe(asOf);
    expect(current.page!.items[0]!.revenue.salesAmount!.amount).toBe(7000);
    expect(first.page!.items[0]!.revenue.salesAmount!.amount).toBe(900);
    expect(current.page!.items[0]!.revenue.period.from).toBe(currentQuery.from);
    expect(current.page!.items[0]!.revenue.asOf).toBe(snapshotTimes.current);
    const next = read({ ...currentQuery, cursor: current.page!.nextCursor! }, "owner", "current", false, snapshotTimes.beforeExpiry, 8000);
    expect(next.page!.asOf).toBe(snapshotTimes.beforeExpiry);
    expect(next.page!.homeSelection!.asOf).toBe(asOf);
    expect(read({ ...currentQuery, cursor: next.page!.nextCursor ?? current.page!.nextCursor! }, "owner", "current", false, snapshotTimes.expiry)).toEqual({ status: 410, code: "CURSOR_EXPIRED" });
    expect(read(currentQuery, "owner", "current", false, snapshotTimes.beforeTombstoneEnd)).toEqual({ status: 410, code: "CURSOR_EXPIRED" });
    expect(read(currentQuery, "owner", "current", false, snapshotTimes.afterTombstone)).toEqual({ status: 400, code: "INVALID_CURSOR" });
    expect(read({ ...currentQuery, homeSnapshot: "never-issued" }, "owner", "current", false, snapshotTimes.expiry)).toEqual({ status: 400, code: "INVALID_CURSOR" });
    const restarted = read({ ...currentQuery, homeSnapshot: undefined }, "owner", "current", false, snapshotTimes.afterTombstone, 9000);
    expect(restarted.status).toBe(200);
    expect(restarted.page!.homeSelection!.snapshot).not.toBe(snapshot);
    expect(restarted.page!.homeSelection!.asOf).toBe(snapshotTimes.afterTombstone);
    expect(restarted.page!.items[0]!.revenue.salesAmount!.amount).toBe(9000);
  });
  for (const homeFilter of ["urgent", "today_dispatch", "remaining_todos"] as const) it(`${homeFilter}의125상품을 급한 순·동률 ID·부분금액 순서로 끝까지 읽는다`, () => {
    const read = productMock();
    const query: ProductQuery = { ...queries.products, homeFilter };
    const first = read(query);
    expect(first.status).toBe(200);
    check("ProductPage", first.page);
    const last = read({ ...query, q: "사과", cursor: first.page!.nextCursor! });
    check("ProductPage", last.page);
    expect([...first.page!.items, ...last.page!.items].map(row => row.id)).toEqual(homeFilter === "today_dispatch" ? [...expectedProductIds].sort(scalar) : expectedProductIds);
    expect(first.page!.homeSelection!.total.value).toBe(125);
    expect(first.page!.connectionSummary).toEqual(connectionSummary);
    expect(last.page!.asOf).toBe(first.page!.asOf);
    expect(last.page!.homeSelection!.date).toBe(date);
    expect(kstDate("2026-12-16T15:00:01Z")).not.toBe(date);
  });
  it("필터/검색/정렬/권한/기간/판매처 변경은 기존 cursor를 무효화하고 새 요청으로 다시 읽는다", () => {
    const read = productMock(), first = read(queries.products);
    const query = { ...queries.products, cursor: first.page!.nextCursor! };
    for (const change of [{ homeFilter: "remaining_todos" as const }, { q: "배" }, { sort: "registered" as const }, { from: "2026-12-01T00:00:00Z" }, { salesChannel: "다른 판매처" }, { groupBy: "supplier" as const }, { homeSnapshot: "other-snapshot" }]) {
      expect(read({ ...query, ...change })).toMatchObject({ status: 400, code: "INVALID_CURSOR" });
    }
    expect(read(query, "owner", "permission-revoked")).toMatchObject({ status: 400, code: "INVALID_CURSOR" });
    expect(read(query, "owner", "current", true)).toMatchObject({ status: 410, code: "CURSOR_EXPIRED" });
    expect(read(query, "none")).toMatchObject({ status: 401 });
    expect(read(query, "denied")).toMatchObject({ status: 403 });
    expect(read({ ...query, cursor: undefined, homeFilter: "remaining_todos" }).status).toBe(200);
  });
  it("검색0과 무관 작업0을 혼동하지 않고 오른쪽 요약/목록·연결 필요 전체 수는 검색과 독립이다", () => {
    const read = productMock();
    const empty = read({ ...queries.products, q: "배" });
    check("ProductPage", empty.page);
    expect(empty.page!.items).toHaveLength(0);
    expect(empty.page!.homeSelection!.total.value).toBe(0);
    expect(empty.page!.homeSelection!.unrelatedTodos!.value).toBe(1);
    expect(empty.page!.connectionSummary).toEqual(connectionSummary);
    expect(summary.urgent.value).toBe(127);
    expect(taskPage("urgent").total.value).toBe(127);
    expect(read({ ...queries.products, q: "  " })).toMatchObject({ status: 400, code: "BAD_REQUEST" });
    expect(read({ homeSnapshot: snapshot })).toMatchObject({ status: 400, code: "BAD_REQUEST" });
    expect(read({ ...queries.products, q: "%_" }).page!.items).toHaveLength(0);
  });
});

describe("T277-85 기존 홈·상품 공개 계약 호환", () => {
  it("#83 병합판의 기존 Dashboard와 세 수량 의미·필수성을 보존한다", () => {
    expect(baseline.sourceCommit).toBe("48529b32407a1911d3e6b3b23ebd2ba4bc36cb3b");
    for (const entry of baseline.unchanged) {
      const value = structuredClone(entry.schema ? api.components.schemas[entry.schema] : api.paths[entry.path!][entry.method!]);
      if (entry.schema === "TodayDispatchCounts") {
        expect(value.description).toContain("전달 전에 취소로 끝난 줄은 제외한다");
        expect(value.description).toContain("전달 뒤 끝난 줄은 보낸 내역으로 포함한다");
        value.description = value.description.replace("확정 시 제외된 주문과 전달 전에 취소로 끝난 줄은 제외한다. 전달 뒤 끝난 줄은 보낸 내역으로 포함한다.", "po_exclusions의 주문은 제외한다.");
      }
      if (entry.schema) previousMenuCount(entry.schema, value);
      expect(digest(value), entry.schema ?? entry.path).toBe(entry.sha256);
    }
  });

  it("새 거르기를 생략한 상품 요청·응답과 구 소비자의 필수 필드를 유지한다", () => {
    const operation = api.paths["/products"].get;
    for (const entry of baseline.productParameters) {
      const value = operation.parameters.find((parameter: { $ref?: string; name?: string }) => (parameter.$ref ?? parameter.name) === entry.key);
      expect(digest(value), entry.key).toBe(entry.sha256);
    }
    expect(digest(beforeSnapshotResponses(operation.responses))).toBe(baseline.productResponse);
    expect(api.components.schemas.ProductPage.required).toEqual(baseline.productRequired);
  });
});


describe("R141 대상의 종류 제약과 상품 옵션 중복 의미", () => {
  it("R149 무관 작업은 연결·실행기 종류와 connection/device 대상만 허용한다", () => {
    const base = { ...orderCollectionDelayed, target: unscopedConnection };
    for (const kind of ["connection", "device"]) check("HomeTask", { ...base, target: { ...unscopedConnection, kind } });
    for (const category of ["발주·상품", "송장", "클레임"]) check("HomeTask", { ...base, category }, false);
    // products=[]인 실제 스키마 검증으로 허용 밖 종류와 상품주문 대상을 각각 거절한다.
    const orderTarget = { ...unscopedConnection, kind: "order_item" };
    check("HomeTask", { ...base, category: "송장", target: orderTarget }, false);
    check("HomeTask", { ...base, target: orderTarget }, false);
    for (const kind of ["batch", "job", "ai_task", "fulfillment"]) check("HomeTask", { ...base, target: { ...unscopedConnection, kind } }, false);
    check("HomeTask", { ...base, products: [urgentTasks[1]!.products[0]!] }, false);
  });
  it("명확한 단일 업무 대상은 잘못된 종류를 거부하며 batch/order_item은 복수 업무를 유지한다", () => {
    const base = urgentTasks[1]!;
    for (const [kind, category] of [["connection", "연결·실행기"], ["device", "연결·실행기"], ["claim", "클레임"], ["intake", "발주·상품"]] as const) {
      const row = { ...base, target: { kind, id: "typed-target", salesSourceId: null, listingIdentity: null }, category };
      check("HomeTask", row);
      check("HomeTask", { ...row, category: category === "클레임" ? "송장" : "클레임" }, false);
    }
    for (const kind of ["batch", "order_item", "job", "ai_task", "fulfillment"]) {
      for (const category of ["발주·상품", "송장", "연결·실행기", "클레임"]) check("HomeTask", { ...base, target: { kind, id: "multi-purpose-target", salesSourceId: null, listingIdentity: null }, category });
    }
    const uploadTimeout = { ...base, target: { kind: "batch", id: "batch-upload", salesSourceId: null, listingIdentity: null }, category: "연결·실행기", relation: "product", products: [base.products[0]!, remainingTasks[2]!.products[0]!] };
    check("HomeTask", uploadTimeout);
    expect(uploadTimeout.products.map(row => row.productId)).toEqual(["p001", "p002"]);
  });
  it("같은 상품의 다른 옵션은 허용하고 완전히 같은 연관 행의 반복은 거부한다", () => {
    const base = urgentTasks[0]!, option = base.products[0]!;
    check("HomeTask", { ...base, products: [option, { ...option, salesOptionId: "other-option", optionName: "5kg" }] });
    check("HomeTask", { ...base, products: [option, option] }, false);
    expect(api.components.schemas.HomeTaskProduct.description).toContain("(productId, salesOptionId)");
    const nullOption = { ...option, salesOptionId: null, optionName: null };
    const joined = normalize([
      fact({ ...base, products: [option, nullOption] }),
      fact({ ...base, products: [{ ...option, productName: "별도 근거의 표시명" }, { ...option, salesOptionId: "other-option", optionName: "5kg" }, nullOption] }),
    ]);
    expect(joined).toHaveLength(1);
    expect(joined[0]!.products.map(row => [row.productId, row.salesOptionId])).toEqual([[option.productId, option.salesOptionId], [option.productId, null], [option.productId, "other-option"]]);
    check("HomeTask", joined[0]);
  });
});

describe("R145 연결 대상 범위와 이전 응답 호환", () => {
  it("R146 파일 양식 변경은 연결당 한 줄이며 file 분기·필드·schema를 제공하지 않는다", () => {
    const base = { ...orderCollectionDelayed, target: unscopedConnection, processingAction: "connection_file_format", reason: "판매처 파일 양식 변경" };
    const rows = normalize([
      fact(base, { evidenceId: "format-evidence-first", normalizedCause: "file_format_changed" }),
      fact(base, { evidenceId: "format-evidence-second", normalizedCause: "file_format_changed" }),
    ]);
    expect(rows).toHaveLength(1);
    check("HomeTask", rows[0]);
    expect(rows[0]!.target).not.toHaveProperty("scope");
    expect(api.components.schemas.HomeTaskConnectionScope.oneOf.map((branch: { properties: { kind: { const: string } } }) => branch.properties.kind.const)).toEqual(["read", "job"]);
    expect(api.components.schemas.HomeTaskTarget.properties.fileKind).toBeUndefined();
    expect(api.components.schemas.HomeTaskFileScope).toBeUndefined();
    check("HomeTaskTarget", { ...unscopedConnection, scope: { kind: "file", fileKind: "order_import" } }, false);
    expect(normalize([fact(base), fact({ ...base, target: { ...unscopedConnection, id: "connection-other" } })])).toHaveLength(2);
  });
  it("같은 연결의 주문 수집 지연과 클레임 조회 지연을 두 줄로 유지하고 같은 범위 근거만 합친다", () => {
    const rows = normalize(readScopeFacts);
    expect(rows).toEqual([orderCollectionDelayed, claimReadDelayed]);
    expect(new Set(rows.map(row => row.target.id))).toEqual(new Set(["connection-same"]));
    expect(new Set(rows.map(row => row.processingAction))).toEqual(new Set(["connection_collection"]));
    for (const row of rows) check("HomeTask", row);
    check("HomeTask", jobConfirmationTimedOut);
    expect(normalize([
      fact(orderCollectionDelayed, { normalizedCause: "collection_delayed" }),
      fact({ ...orderCollectionDelayed, id: "different-cause" }, { normalizedCause: "human_confirmation_timed_out" }),
      fact({ ...orderCollectionDelayed, id: "different-connection", target: { ...orderCollectionDelayed.target, id: "connection-other" } }, { normalizedCause: "collection_delayed" }),
    ])).toHaveLength(3);
  });
  it("연결 만료 임박과 재인증 필요는 기존의 같은 정규화 원인·동작으로 한 줄을 유지한다", () => {
    const base = { ...orderCollectionDelayed, target: unscopedConnection, processingAction: "connection_authentication" };
    const rows = normalize([
      fact({ ...base, reason: "연결 만료 임박" }, { evidenceId: "connection-expiring", normalizedCause: "connection_authentication" }),
      fact({ ...base, reason: "재인증 필요" }, { evidenceId: "connection-reauth-required", normalizedCause: "connection_authentication" }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.target).toEqual(unscopedConnection);
    expect(rows[0]!.target).not.toHaveProperty("scope");
  });
  it("readKind는 기존 필드 ref이고 jobKind는 승인 DB 분류와 같으며 ID를 대신 받지 않는다", () => {
    const [read, job] = api.components.schemas.HomeTaskConnectionScope.oneOf;
    expect(read.properties.readKind).toEqual({ $ref: "#/components/schemas/CollectionDelayScope/properties/readKind" });
    expect(job.properties.jobKind.$ref).toBe("#/components/schemas/Job/properties/kind");
    expect(job.properties.jobKind.enum).toBeUndefined();
    const jobKinds = api.components.schemas.Job.properties.kind.enum;
    const migration = readFileSync(new URL("../../db/migrations/20261214021000_g09_core.sql", import.meta.url), "utf8");
    const storedKinds = /kind text NOT NULL CHECK\(kind IN \(([^)]+)\)\)/.exec(migration)?.[1]?.split(",").map(value => value.replaceAll("'", ""));
    expect(jobKinds).toEqual(storedKinds);
    for (const readKind of api.components.schemas.CollectionDelayScope.properties.readKind.enum) check("HomeTaskTarget", { ...unscopedConnection, scope: { kind: "read", readKind } });
    for (const jobKind of jobKinds) check("HomeTaskTarget", { ...unscopedConnection, scope: { kind: "job", jobKind } });
  });
  it("null·공백·빈 범위·겹친 판별·종류와 필드 교차·ID 합성·추가 속성을 거부한다", () => {
    for (const scope of [null, {}, "", { kind: "read" }, { kind: "job" }, { kind: ["read", "job"], readKind: "order.collect" },
      { kind: "read", jobKind: "order.collect" }, { kind: "job", readKind: "order.collect" },
      { kind: "read", readKind: "order.collect", jobKind: "order.collect" }, { kind: "job", jobKind: "shipment.write", fileKind: "orders" },
      { kind: "read", readKind: "supplier.upload" }, { kind: "read", readKind: " " }, { kind: "job", jobKind: "" },
      { kind: "job", jobKind: "connection-same:shipment.write" }, { kind: "job", jobKind: "job-id" },
      { kind: "read", readKind: "order.collect", connectionId: "connection-same" }]) {
      check("HomeTaskTarget", { ...unscopedConnection, scope }, false);
    }
  });
  it("scope는 연결에만 허용하며 기존 필수 필드와 모든 무범위 대상 모양을 보존한다", () => {
    expect(api.components.schemas.HomeTaskTarget.required).toEqual(["kind", "id", "salesSourceId", "listingIdentity"]);
    for (const kind of api.components.schemas.HomeTaskTarget.properties.kind.enum) {
      const target = kind === "listing_connection" ? mappingTarget : { ...unscopedConnection, kind };
      check("HomeTaskTarget", target);
      expect(target).not.toHaveProperty("scope");
      if (kind !== "connection") check("HomeTaskTarget", { ...target, scope: { kind: "read", readKind: "order.collect" } }, false);
      for (const required of api.components.schemas.HomeTaskTarget.required) {
        const missing = { ...target } as Record<string, unknown>;
        delete missing[required];
        check("HomeTaskTarget", missing, false);
      }
    }
  });
});
