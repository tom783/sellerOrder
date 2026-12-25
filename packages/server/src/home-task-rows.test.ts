import { describe, expect, it } from "vitest";
import { dispatchAttention, foldHomeDispatchRows, homeRowOrder, pendingDispatchUrgentAt, projectHomeTaskRows, type HomeRowFact } from "./home-task-rows.ts";
import { dispatchPage, taskPage } from "../test/fixtures/home-filter.ts";
import { known, asOf } from "../test/fixtures/work-read.ts";
import type { S } from "./read-model.ts";
import { homeTaskRowPageSchema } from "../../../apps/web/app/_shell/home-api.ts";

const base = taskPage("urgent").items[0]!;
const products = [{ id: "a", name: "사과", revenue: { amount: 2000, currency: "KRW" as const } },
  { id: "b", name: "배", revenue: { amount: 1000, currency: "KRW" as const } }];
const item = (id: string, ids: string[], urgent = false): HomeRowFact => ({ group: "connection_inventory", task: { ...base, id, urgent, relation: "product",
  products: ids.map(productId => ({ productId, productName: productId, salesOptionId: null, optionName: null })) } });

describe("홈 표시줄 전체 모집단 집계", () => {
  it("상품 전용 일은 합치고 공유 일은 별도 한 건으로 남긴다", () => {
    const facts = [item("shared", ["a", "b"]), item("one", ["a"]), item("urgent", ["a"], true)];
    const all = projectHomeTaskRows("snapshot", facts, products, "all");
    expect(all.rows).toHaveLength(2);
    expect(all.counts).toEqual({ connection_inventory: 3 });
    expect(all.rows.find(row => row.kind === "product")).toMatchObject({ taskCount: 2, urgent: true, representativeProductId: "a" });
    expect(all.rows.find(row => row.kind === "shared")).toMatchObject({ taskCount: 1, productCount: 2, taskId: "shared", displayName: "사과" });
    expect(homeTaskRowPageSchema.safeParse({ view: "rows", items: all.rows, snapshot: "snapshot", asOf, filter: "all", coverage: "complete", total: known(2),
      groupCounts: { connection_inventory: known(3) }, dispatchFold: null, hasMore: false, nextCursor: null }).success).toBe(true);
    expect(projectHomeTaskRows("snapshot", facts, products, "urgent").rows).toMatchObject([{ taskCount: 1, urgent: true }]);
    expect(projectHomeTaskRows("snapshot", facts, products, "remaining_todos").counts).toEqual({ connection_inventory: 2 });
  });
  it("공유 일은 비대표 상품 검색에서도 대표와 정렬 근거를 유지한다", () => {
    const result = projectHomeTaskRows("snapshot", [item("shared", ["a", "b"])], products, "all", "배");
    expect(result.rows).toMatchObject([{ displayName: "사과", matchedProductName: "배", representativeProductId: "a", sortRevenue: { amount: 2000 } }]);
    expect(result.counts).toEqual({ connection_inventory: 1 });
    expect(projectHomeTaskRows("snapshot", [item("shared", ["a", "b"])], products, "all", "없는 상품").rows).toEqual([]);
  });
  it("금액 미상·확인0과 그룹 순서를 구분하고 동일 snapshot에서 줄 ID가 유지된다", () => {
    const p = [{ ...products[0]!, revenue: null }, { ...products[1]!, revenue: { amount: 0, currency: "KRW" as const } }];
    const facts: HomeRowFact[] = [item("a", ["a"]), { ...item("b", ["b"]), group: "shipping_deadline" }];
    const first = projectHomeTaskRows("s", facts, p, "all");
    expect(first.rows.map(row => row.group)).toEqual(["shipping_deadline", "connection_inventory"]);
    expect(first.rows[0]!.sortRevenue).toEqual({ amount: 0, currency: "KRW" });
    expect(projectHomeTaskRows("s", facts, p, "all").rows).toEqual(first.rows);
    expect(projectHomeTaskRows("other-snapshot", facts, p, "all").rows[0]!.id).not.toBe(first.rows[0]!.id);
  });
  it("미연결 판매는 옵션 원문을 보존하고 상품과 무관한 일은 제외한다", () => {
    const unlinked: HomeRowFact = { group: "connection_inventory", unlinkedName: "판매 사과", task: { ...base, id: "listing", relation: "unlinked_sale", products: [],
      target: { kind: "listing_connection", id: null, salesSourceId: "source", listingIdentity: { kind: "external_product_id", externalProductId: "external", productNameRaw: null, optionText: "3kg" } } } };
    const unrelated: HomeRowFact = { group: "other", task: { ...base, id: "connection", relation: "unrelated", products: [] } };
    const rows = projectHomeTaskRows("s", [unlinked, unrelated], products, "all", "사과").rows;
    expect(rows).toMatchObject([{ kind: "unlinked_sale", optionName: "3kg", taskCount: 1, target: { listingIdentity: { optionText: "3kg" } } }]);
    expect(rows).toHaveLength(1);
  });
  it("빈 판매명과 긴 판매명은 표시 가능하게 바꾸고 식별 값은 그대로 둔다", () => {
    const identity = { kind: "external_product_id" as const, externalProductId: "external", productNameRaw: null, optionText: "" };
    const fact: HomeRowFact = { group: "connection_inventory", unlinkedName: "", task: { ...base, id: "listing", relation: "unlinked_sale", products: [],
      target: { kind: "listing_connection", id: null, salesSourceId: "source", listingIdentity: identity } } };
    expect(projectHomeTaskRows("s", [fact], products, "all").rows[0]).toMatchObject({ displayName: "판매명 없음", target: { listingIdentity: identity } });
    const row = projectHomeTaskRows("s", [{ ...fact, unlinkedName: "가".repeat(201) }], products, "all").rows[0]!;
    expect(row.displayName).toHaveLength(200); expect(row.displayName.endsWith("…")).toBe(true);
    expect(row.target?.listingIdentity).toEqual(identity);
  });
  it("중복 처리 ID나 상품 근거 누락은 조용히 축소하지 않는다", () => {
    expect(() => projectHomeTaskRows("s", [item("same", ["a"]), item("same", ["b"])], products, "all")).toThrow();
    expect(() => projectHomeTaskRows("s", [item("missing", ["unknown"])], products, "all")).toThrow();
  });
  it("페이지 경계 앞에서 줄을 완성하고 같은 상품의 여러 일을 나누지 않는다", () => {
    const largeProducts = Array.from({ length: 101 }, (_, n) => ({ id: `p${n}`, name: `상품${String(n).padStart(3, "0")}`, revenue: null }));
    const facts = [...largeProducts.map(product => item(`task-${product.id}`, [product.id])), item("second", ["p99"])];
    const result = projectHomeTaskRows("s", facts, largeProducts, "all");
    expect(result.rows).toHaveLength(101);
    expect(result.counts).toEqual({ connection_inventory: 102 });
    const pages = [result.rows.slice(0, 100), result.rows.slice(100)];
    expect(new Set(pages.flat().map(row => row.id)).size).toBe(101);
    expect(pages.flat().find(row => row.representativeProductId === "p99")!.taskCount).toBe(2);
  });
});

describe("표시줄의 순서", () => {
  type Row = S["HomeTaskRow"];
  const line = (id: string, more: Partial<Row> = {}) => ({ id, kind: "product", group: "shipping_deadline", urgent: true, displayName: id, sortRevenue: null, ...more }) as Row;
  const supplier = (id: string, scheduledAt: string | null, more: Partial<Row> = {}) => line(id, { kind: "supplier", supplierTask: { taskKind: "dispatch_after_due", scheduledAt } as Row["supplierTask"], ...more });
  const waiting = (id: string, earliestDeadline: S["DispatchDeadline"] | null, more: Partial<Row> = {}) => line(id, { kind: "supplier", supplierTask: { taskKind: "dispatch_time_missing", scheduledAt: null, earliestDeadline } as Row["supplierTask"], ...more });
  const moment = (at: string): S["DispatchDeadline"] => ({ precision: "datetime", date: at.slice(0, 10), at });
  const won = (amount: number) => ({ sortRevenue: { amount, currency: "KRW" as const } });
  const check = (expected: Row[]) => { for (let turn = 0; turn < expected.length; turn++) expect([...expected.slice(turn), ...expected.slice(0, turn)].reverse().sort(homeRowOrder).map(row => row.id)).toEqual(expected.map(row => row.id)); };
  it("상품 줄은 전과 같이 묶음, 긴급, 금액, NFC 이름, ID 순이다", () => {
    check([line("큰 금액", won(20)), line("작은 금액", won(10)), line("영", won(0)), line("z", { displayName: "가" }), line("1", { displayName: "나" }), line("2", { displayName: "나" }),
      line("급하지 않음", { urgent: false, ...won(999) }), line("다음 묶음", { group: "other", ...won(999) })]);
  });
  it("급한 공급처 줄은 금액을 모르는 급한 상품 줄 뒤이고 그 줄끼리는 이름이 아니라 발주 시각과 ID 순이다 (R442)", () => {
    check([line("금액 있음", won(1)), line("금액 모름", { displayName: "힣" }), supplier("s3", "2026-12-24T01:00:00Z", { displayName: "하" }), supplier("s1", "2026-12-24T02:00:00Z", { displayName: "가" }), supplier("s2", "2026-12-24T02:00:00Z", { displayName: "가" }),
      supplier("s0", null, { displayName: "가" }), line("급하지 않음", { urgent: false, ...won(999) })]);
    expect(homeRowOrder(supplier("a", "2026-12-24T01:00:00Z", { displayName: "하" }), supplier("b", "2026-12-24T01:00:00Z", { displayName: "가" }))).toBeLessThan(0);
  });
  it("발주 시각이 없어 기다리는 주문은 그 뒤에 가장 이른 발송 기한 순이다 (R444)", () => {
    check([line("상품"), supplier("늦은 발주", "2026-12-31T00:00:00Z"), supplier("시각 모름", null), waiting("w5", moment("2026-12-24T01:00:00Z")), waiting("w4", moment("2026-12-24T14:59:59.998Z")),
      // 날짜만 아는 기한은 한국 시간 그날의 끝이다.
      waiting("w3", { precision: "date", date: "2026-12-24", at: null }), waiting("w2", moment("2026-12-24T15:00:00Z")), waiting("w0", null), waiting("w1", null), line("다음 묶음", { group: "stock_claim" })]);
  });
});

describe("보낼 발주 접기", () => {
  const make = (count: number) => Array.from({ length: count }, (_, index) => ({ dispatch: { ...dispatchPage().items[0]!, id: `batch-${index}`,
    scheduledAt: `2026-12-24T0${index}:00:00Z`, group: index === 3 ? "overdue" as const : "today" as const }, urgent: index === 4, searchMatched: false }));
  it("세 장 뒤 둘 이상만 접고 전체 장 수와 요약을 유지한다", () => {
    expect(foldHomeDispatchRows(make(4), "all", true, false).fold).toMatchObject({ foldedBatchCount: 0 });
    const result = foldHomeDispatchRows(make(6), "all", true, false);
    expect(result.total).toBe(6); expect(result.rows).toHaveLength(3);
    expect(result.fold).toMatchObject({ foldedBatchCount: 3, overdueBatchCount: 1, earliestScheduledAt: "2026-12-24T03:00:00Z", sameScheduledAt: false, hasUrgent: true });
    expect(foldHomeDispatchRows(make(6), "all", true, true).rows).toHaveLength(6);
    const equal = make(5).map(fact => ({ ...fact, dispatch: { ...fact.dispatch, scheduledAt: "2026-12-24T03:00:00Z" } }));
    expect(foldHomeDispatchRows(equal, "all", true, false).fold).toMatchObject({ foldedBatchCount: 2, sameScheduledAt: true });
  });
  it("선택·검색 적중 발주는 접지 않고 남는 한 장도 숨기지 않는다", () => {
    const data = make(6); data[4]!.searchMatched = true;
    const result = foldHomeDispatchRows(data, "all", true, false, "batch-3");
    expect(result.rows).toHaveLength(6); expect(result.fold!.foldedBatchCount).toBe(0);
    expect(foldHomeDispatchRows(data, "urgent", true, false).rows.map(row => row.dispatch.id)).toEqual(["batch-4"]);
  });
  it("부분 확인이면 접힘 건수를 추정하지 않고 관측한 발주를 남긴다", () => {
    const result = foldHomeDispatchRows(make(6), "all", false, false);
    expect(result.rows).toHaveLength(6); expect(result.fold).toBeNull(); expect(result.total).toBeNull();
  });
  it("같은 발주서를 두 번 세거나 보낼 발주가 아닌 줄을 섞지 않는다", () => {
    const rows = make(2);
    expect(() => foldHomeDispatchRows([rows[0]!, rows[0]!], "all", true, false)).toThrow();
    expect(() => foldHomeDispatchRows([{ ...rows[0]!, dispatch: { ...rows[0]!.dispatch, group: "automatic" } }], "all", true, false)).toThrow();
  });
});

describe("보낼 발주 긴급 시각", () => {
  it("공통 R315 함수의 세 구간과 발주 30분 전 중 이른 시각을 쓴다", () => {
    const scheduled = new Date("2026-12-25T03:00:00+09:00");
    for (const [deadline, expected] of [["2026-12-24T18:00:00+09:00", "2026-12-24T15:00:00+09:00"],
      ["2026-12-24T12:00:00+09:00", "2026-12-24T09:00:00+09:00"], ["2026-12-24T11:59:00+09:00", "2026-12-23T15:00:00+09:00"]] as const) {
      expect(pendingDispatchUrgentAt(scheduled, [{ deadline: new Date(deadline), dateOnly: false }]).toISOString()).toBe(new Date(expected).toISOString());
    }
    expect(pendingDispatchUrgentAt(scheduled, [{ deadline: new Date("2026-12-24T00:00:00+09:00"), dateOnly: true }]).toISOString()).toBe(new Date("2026-12-24T15:00:00+09:00").toISOString());
    expect(pendingDispatchUrgentAt(new Date("2026-12-24T08:00:00+09:00"), [{ deadline: new Date("2026-12-24T18:00:00+09:00"), dateOnly: false }]).toISOString()).toBe(new Date("2026-12-24T07:30:00+09:00").toISOString());
  });
  it("발송 기한 미상은 발주 30분 전을 사용한다", () => {
    const scheduled = new Date("2026-12-24T14:00:00+09:00");
    const deadline = new Date("2026-12-24T11:00:00+09:00");
    expect(pendingDispatchUrgentAt(scheduled, [{ deadline: null, dateOnly: false }]).toISOString()).toBe(new Date("2026-12-24T13:30:00+09:00").toISOString());
    expect(pendingDispatchUrgentAt(scheduled, [{ deadline, dateOnly: false }]).toISOString()).toBe(new Date("2026-12-23T15:00:00+09:00").toISOString());
  });
});

describe("고정된 발주 긴급 상세", () => {
  const scheduled = new Date("2026-12-25T10:00:00+09:00"), asOf = new Date("2026-12-24T10:00:00+09:00");
  it("기한 미상의 옛 snapshot은 상세를 생략하고 확인된 0은 유지한다", () => {
    expect(dispatchAttention(scheduled, null, null, asOf)).toBeUndefined();
    expect(dispatchAttention(scheduled, null, 0, asOf)).toMatchObject({ lateOrderCount: 0, taskKind: null, urgentReason: "none", canWait: false, urgentAgainAt: null });
    expect(() => dispatchAttention(scheduled, null, 1, asOf)).toThrow();
  });
  it("날짜 전용과 시각 명시의 KST 마지막 초를 분리한다", () => {
    const date = new Date("2026-12-24T23:59:59.999+09:00"), datetime = new Date("2026-12-24T23:59:59.000+09:00");
    expect(dispatchAttention(scheduled, date, 1, asOf)).toMatchObject({ urgentReason: "shipping_deadline", taskKind: "dispatch_after_due",
      earliestDeadline: { precision: "date", date: "2026-12-24", at: null }, lateOrderCount: 1 });
    expect(dispatchAttention(scheduled, datetime, 1, asOf)).toMatchObject({ urgentReason: "shipping_deadline", earliestDeadline: { precision: "datetime", date: "2026-12-24", at: datetime.toISOString() } });
  });
  it("이미 지난 발주 30분 전과 기한 기준을 snapshot 시각으로 판정한다", () => {
    const before = new Date("2026-12-25T09:29:59+09:00"), after = new Date("2026-12-25T09:30:00+09:00");
    expect(dispatchAttention(scheduled, null, 0, before)!.urgentReason).toBe("none");
    expect(dispatchAttention(scheduled, null, 0, after)!.urgentReason).toBe("dispatch_schedule");
    expect(dispatchAttention(scheduled, new Date("2026-12-25T18:00:00+09:00"), 0, after)!.urgentReason).toBe("dispatch_schedule");
  });
  it("발주 시각 기준이 먼저 지났어도 기한 기준도 지났으면 발송 기한을 표시한다", () => {
    const scheduled = new Date("2026-12-24T10:00:00+09:00");
    const deadline = new Date("2026-12-24T18:00:00+09:00");
    expect(dispatchAttention(scheduled, deadline, 0, new Date("2026-12-24T16:00:00+09:00"))!.urgentReason).toBe("shipping_deadline");
  });
});
