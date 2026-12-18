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
import { asOf, known, legacyPage, uncollected } from "./fixtures/work-read.ts";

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
function check(name: string, value: unknown, expected = true) {
  const validate = ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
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
    const key = JSON.stringify([task.processingAction, identity]);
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
      expect(operation.responses[200].content["application/json"].schema.$ref).toBe(`#/components/schemas/${response}`);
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
      for (const name of ["q", "productId", "from", "to", "salesChannel"]) expect(names).not.toContain(name);
    }
    check("ProductPage", legacyPage);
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
    expect(counts.toSend + counts.sent).toBe(summary.todayDispatch.total);
    expect(products.size).toBe(125);
    for (const id of ["excluded", "moved", "yesterday", "tomorrow", "canceled", "other"]) expect(products.has(id)).toBe(false);
    expect(kstDate("2026-12-15T14:59:59Z")).toBe("2026-12-15");
    expect(kstDate("2026-12-15T15:00:00Z")).toBe(date);
  });
  it("보낸 뒤 수량을0으로 떨어뜨리지 않고 오늘 차수도100개를 넘겨 조회한다", () => {
    const first = dispatchPage(), last = dispatchPage(100);
    check("HomeDispatchPage", first); check("HomeDispatchPage", last);
    expect([...first.items, ...last.items]).toHaveLength(125);
    expect(first.todayDispatch).toEqual(summary.todayDispatch);
    expect(last.todayDispatch).toEqual(first.todayDispatch);
    expect(first.items[0]!.batch.lines).toHaveLength(0);
    expect(first.items[0]!.batch.includedCount).toBe(2);
    expect(first.items[0]!.includedOrderCount).toBe(1);
    const retry = { ...first.items[1]!, batch: { ...first.items[1]!.batch, state: "전달실패" as const } };
    check("HomeDispatchRow", retry);
    expect(retry.deliveryState).toBe("sent");
    expect(retry.batch.deliveredAt).not.toBeNull();
  });
});

describe("관측 상태와 schema 경계", () => {
  it("확인0·부분·미확인·오래된 전체 snapshot의 의미를 보존한다", () => {
    check("HomeSummary", summary); check("HomeSummary", zeroSummary); check("HomeSummary", partialSummary);
    check("HomeSummary", { ...partialSummary, taskCoverage: "uncollected" });
    const stale = structuredClone(summary);
    for (const count of [stale.urgent, stale.remainingTodos, stale.unrelatedUrgent, stale.unrelatedRemaining, ...Object.values(stale.remainingByCategory), stale.todayDispatch]) count.stale = true;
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
  const cursors = new Map<string, { scope: string; offset: number }>();
  let serial = 0;
  return (query: ProductQuery, auth: "owner" | "none" | "denied" = "owner", permission = "current", expired = false) => {
    if (auth === "none") return { status: 401, code: "UNAUTHENTICATED" };
    if (auth === "denied") return { status: 403, code: "OWNER_REQUIRED" };
    const q = query.q?.trim().normalize("NFC").toLowerCase();
    if (q === "" || query.homeSnapshot && !query.homeFilter) return { status: 400, code: "BAD_REQUEST" };
    if (expired) return { status: 410, code: "CURSOR_EXPIRED" };
    if (query.homeSnapshot !== undefined && query.homeSnapshot !== snapshot) return { status: 400, code: "INVALID_CURSOR" };
    const scope = JSON.stringify([permission, q, query.homeFilter, query.sort, query.salesChannel, query.groupBy, query.from, query.to, snapshot]);
    const cursor = query.cursor ? cursors.get(query.cursor) : null;
    if (query.cursor && (!cursor || cursor.scope !== scope)) return { status: 400, code: "INVALID_CURSOR" };
    const memberIds = query.homeFilter === "today_dispatch"
      ? new Set(todayRows().flatMap(row => row.orders.filter(order => order.included && !order.moved).map(order => order.productId)))
      : new Set(normalized.filter(row => row.urgent === (query.homeFilter === "urgent")).flatMap(row => row.products.map(product => product.productId)));
    const rows = allProducts.filter(row => memberIds.has(row.id) && (!q || row.name.toLowerCase().includes(q)) && (!query.salesChannel || row.salesChannels.includes(query.salesChannel))).sort((a, b) => expectedProductIds.indexOf(a.id) - expectedProductIds.indexOf(b.id));
    const offset = cursor?.offset ?? 0, limit = query.limit ?? 50;
    const hasMore = offset + limit < rows.length;
    const nextCursor = hasMore ? `opaque-page-${++serial}` : null;
    if (nextCursor) cursors.set(nextCursor, { scope, offset: offset + limit });
    const page = { ...productPage(query.homeFilter!), items: rows.slice(offset, offset + limit), nextCursor, hasMore };
    page.homeSelection!.total = known(rows.length);
    return { status: 200, page };
  };
}

describe("검색+단일 조건+cursor 계약 mock", () => {
  for (const homeFilter of ["urgent", "today_dispatch", "remaining_todos"] as const) it(`${homeFilter}의125상품을 급한 순·동률 ID·부분금액 순서로 끝까지 읽는다`, () => {
    const read = productMock();
    const query: ProductQuery = { ...queries.products, homeFilter };
    const first = read(query);
    expect(first.status).toBe(200);
    check("ProductPage", first.page);
    const last = read({ ...query, q: "사과", cursor: first.page!.nextCursor! });
    check("ProductPage", last.page);
    expect([...first.page!.items, ...last.page!.items].map(row => row.id)).toEqual(expectedProductIds);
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
      const value = entry.schema ? api.components.schemas[entry.schema] : api.paths[entry.path!][entry.method!];
      expect(digest(value), entry.schema ?? entry.path).toBe(entry.sha256);
    }
  });

  it("새 거르기를 생략한 상품 요청·응답과 구 소비자의 필수 필드를 유지한다", () => {
    const operation = api.paths["/products"].get;
    for (const entry of baseline.productParameters) {
      const value = operation.parameters.find((parameter: { $ref?: string; name?: string }) => (parameter.$ref ?? parameter.name) === entry.key);
      expect(digest(value), entry.key).toBe(entry.sha256);
    }
    expect(digest(operation.responses)).toBe(baseline.productResponse);
    expect(api.components.schemas.ProductPage.required).toEqual(baseline.productRequired);
  });
});
