import { describe, expect, it } from "vitest";
import { homeDispatchPageSchema, homeMetrics, homeProductSalesPageSchema, homeSummarySchema, homeTaskPageSchema, homeTaskRowPageSchema, samePendingDispatch, staleZero, taskCheck, unreadMetrics } from "./home-api.ts";
import { productPageSchema, sameProductSnapshot } from "./api.ts";
import { dispatchPage, partialSummary, productPage, summary, taskPage, zeroSummary } from "../../../../packages/server/test/fixtures/home-filter.ts";
import { salesPage } from "../../../../packages/server/test/fixtures/home-product-sales.ts";
import { legacyPage } from "../../../../packages/server/test/fixtures/work-read.ts";
import { known, uncollected } from "../../../../packages/server/test/fixtures/work-read.ts";

describe("홈 읽기 projection과 확인 상태", () => {
  it("기존 상품 응답을 보존하면서 선택 필터와 공유 snapshot을 검증한다", () => {
    expect(productPageSchema.safeParse(legacyPage).success).toBe(true);
    const first = productPageSchema.parse(productPage("urgent"));
    expect(first.homeSelection?.total.value).toBe(125);
    expect(sameProductSnapshot(first, { ...first, asOf: "2026-12-19T12:00:00Z" })).toBe(true);
    const normal = productPageSchema.parse(legacyPage);
    expect(sameProductSnapshot(normal, { ...normal, asOf: "2026-12-19T12:00:00Z" })).toBe(false);
    expect(sameProductSnapshot(first, productPageSchema.parse(productPage("remaining_todos")))).toBe(false);
    expect(productPageSchema.safeParse({ ...productPage("today_dispatch"), homeSelection: { ...productPage("today_dispatch").homeSelection, unrelatedTodos: summary.unrelatedUrgent } }).success).toBe(false);
  });
  it("세 숫자는 기존 Dashboard 대신 처리 줄 요약을 쓰고 긴급·종류 합계 경계를 지킨다", () => {
    expect(homeMetrics(homeSummarySchema.parse(summary)).map(value => value.value)).toEqual([255, 127, 63, 128]);
    expect(homeMetrics(homeSummarySchema.parse(zeroSummary)).map(value => value.value)).toEqual([0, 0, 0, 0]);
    expect(homeMetrics(homeSummarySchema.parse(partialSummary)).map(value => value.value)).toEqual([null, null, 63, null]);
    expect(homeMetrics(homeSummarySchema.parse(summary)).map(value => value.note)).toEqual([[], [], ["주문 63건"], []]);
    expect(homeMetrics(homeSummarySchema.parse(zeroSummary)).map(value => value.note)).toEqual([["지금 할 일 없음"], [], ["보낼 발주 없음"], []]);
    const breakdown = { product: known(100), dispatch: known(63), connection: known(92) };
    const remaining = { product: known(80), dispatch: known(10), connection: known(38) };
    const withBreakdown = homeSummarySchema.parse({ ...summary, todoBreakdown: breakdown, remainingTodoBreakdown: remaining });
    expect(homeMetrics(withBreakdown)[0]!.note).toEqual(["상품 100", "발주 63", "연결 92"]);
    expect(homeMetrics(withBreakdown)[3]!.note).toEqual(["상품 80", "발주 10", "연결 38"]);
    expect(homeSummarySchema.safeParse({ ...summary, todoBreakdown: { ...breakdown, product: known(99) } }).success).toBe(false);
    expect(homeSummarySchema.safeParse({ ...summary, remainingTodos: { ...summary.remainingTodos, value: 129 } }).success).toBe(false);
    expect(homeSummarySchema.safeParse({ ...partialSummary, urgent: zeroSummary.urgent }).success).toBe(false);
    expect(homeSummarySchema.safeParse({ ...partialSummary, taskCheckState: "complete" }).success).toBe(false);
    expect(homeSummarySchema.safeParse({ ...partialSummary, taskCheckState: "checking" }).success).toBe(true);
    expect(homeSummarySchema.safeParse({ ...partialSummary, taskCheckState: "failed" }).success).toBe(true);
  });
  it("띠와 메뉴가 함께 쓰는 확인 상태는 실패·모르는 종류·확인 중을 가른다", () => {
    const whole = homeSummarySchema.parse(summary), partial = homeSummarySchema.parse(partialSummary);
    expect(taskCheck(whole, false)).toBe("known");
    expect(taskCheck(whole, true)).toBe("failed");
    expect(taskCheck(partial, false)).toBe("checking");
    expect(taskCheck({ ...partial, taskCheckState: "checking" }, false)).toBe("checking");
    expect(taskCheck({ ...partial, taskCheckState: "failed" }, false)).toBe("failed");
    expect(homeMetrics(whole, true).map(({ value, status, note }) => ({ value, status, note }))).toEqual([
      { value: null, status: "failed", note: [] }, { value: null, status: "failed", note: [] }, { value: 63, status: "known", note: ["주문 63건"] }, { value: null, status: "failed", note: [] }]);
    expect(homeMetrics(partial).map(value => value.status)).toEqual(["checking", "checking", "known", "checking"]);
    expect(unreadMetrics("failed").map(value => [value.label, value.unit, value.value, value.status])).toEqual([
      ["전체 할 일", "건", null, "failed"], ["먼저 확인할 일", "건", null, "failed"], ["보낼 발주", "장", null, "failed"], ["남은 할 일", "건", null, "failed"]]);
  });
  it("읽은 할 일이 0건인데 최근 값이 아니면 0이 아니라 확인 못 함이고, 1건이라도 있으면 그대로 센다(SCN-EXC-08)", () => {
    const old = (value: typeof summary) => homeSummarySchema.parse({ ...value, urgent: { ...value.urgent, stale: true }, remainingTodos: { ...value.remainingTodos, stale: true } });
    const zero = old(zeroSummary), fresh = homeSummarySchema.parse(zeroSummary);
    expect([zero, fresh, old(summary)].map(staleZero)).toEqual([true, false, false]);
    expect([zero, fresh, old(summary)].map(value => taskCheck(value, false))).toEqual(["failed", "known", "known"]);
    expect(homeMetrics(zero).map(({ value, status, note }) => ({ value, status, note }))).toEqual([
      { value: null, status: "failed", note: [] }, { value: null, status: "failed", note: [] }, { value: 0, status: "known", note: ["보낼 발주 없음"] }, { value: null, status: "failed", note: [] }]);
    // 둘 다 0건이고 한쪽만 최근 값이 아니어도 새 할 일이 와 있을 수 있다.
    for (const name of ["urgent", "remainingTodos"] as const) {
      const half = homeSummarySchema.parse({ ...zeroSummary, [name]: { ...zeroSummary[name], stale: true } });
      expect([staleZero(half), taskCheck(half, false)], name).toEqual([true, "failed"]);
      expect(homeMetrics(half).map(({ value, status }) => [value, status]), name).toEqual([[null, "failed"], [null, "failed"], [0, "known"], [null, "failed"]]);
    }
    // 먼저와 남은 가운데 하나만 0이면 할 일이 있는 것이다.
    expect(staleZero({ urgent: zero.urgent, remainingTodos: old(summary).remainingTodos })).toBe(false);
    expect(staleZero({ urgent: old(summary).urgent, remainingTodos: zero.remainingTodos })).toBe(false);
    expect(homeMetrics(old(summary)).map(value => value.value)).toEqual([255, 127, 63, 128]);
  });
  it("보낼 발주의 아래 줄은 주문·밀린 발주·저절로 나갈 발주·오늘 보낸 주문 순서로 고른다", () => {
    const note = (patch: object, check = {}) => homeMetrics(homeSummarySchema.parse({ ...summary, ...check, pendingDispatch: { ...summary.pendingDispatch, ...patch } }))[2]!;
    const none = { pendingBatchCount: 0, pendingOrderCount: 0, sentTodayOrderCount: 0 };
    expect(note({ pendingOrderCount: 1240, overdueBatchCount: 2 }).note).toEqual(["주문 1,240건", "밀린 2장"]);
    expect(note({ ...none, automaticBatchCount: 2, automaticOrderCount: 3, sentTodayOrderCount: 5 }).note).toEqual(["저절로 나갈 발주 2장"]);
    expect(note({ ...none, sentTodayOrderCount: 5 }).note).toEqual(["오늘 보낸 주문 5건"]);
    expect(note(none).note).toEqual(["보낼 발주 없음"]);
    const unread = { pendingBatchCount: null, pendingOrderCount: null, overdueBatchCount: null, automaticBatchCount: null, automaticOrderCount: null, sentTodayOrderCount: null, sendButtonBatchCount: null, unknownRouteBatchCount: null, state: "uncollected", asOf: null };
    // 확인 상태가 없는 옛 응답은 전처럼 "확인 중"이다.
    expect(note(unread, { dispatchCoverage: "uncollected" })).toMatchObject({ value: null, status: "checking", note: [] });
    expect(note(unread, { ...partialSummary, dispatchCoverage: "uncollected", taskCheckState: "checking" })).toMatchObject({ value: null, status: "checking", note: [] });
    expect(note(unread, { ...partialSummary, dispatchCoverage: "uncollected", taskCheckState: "failed" })).toMatchObject({ value: null, status: "failed", note: [] });
    expect(note(unread, { dispatchCoverage: "uncollected", taskCheckState: "complete" })).toMatchObject({ value: null, status: "failed", note: [] });
  });
  it("할 일·차수의 전체 범위와 filter/scope 응답을 검증한다", () => {
    expect(homeTaskPageSchema.parse(taskPage("urgent")).total.value).toBe(127);
    expect(homeTaskPageSchema.safeParse({ ...taskPage("urgent"), filter: "remaining_todos" }).success).toBe(false);
    expect(homeTaskPageSchema.safeParse({ ...taskPage("urgent"), scope: "unrelated" }).success).toBe(false);
    const first = dispatchPage();
    expect(homeDispatchPageSchema.parse(first).items[0]!.id).toBe("batch-000");
    for (const fileReceived of [true, false, null]) expect(homeDispatchPageSchema.safeParse({ ...first, items: [{ ...first.items[0]!, fileReceived }] }).success).toBe(true);
  });
  it("이전 할 일 응답과 새 발주 묶음·공급 상품 재확인을 함께 읽는다", () => {
    const previous = taskPage("urgent");
    expect(homeTaskPageSchema.safeParse(previous).success).toBe(true);
    const original = previous.items[0]!;
    const reconfirmation = { ...original, category: "발주·상품", group: "shipping_deadline", taskKind: "supply_product_reconfirmation",
      relation: "product", products: [{ productId: "product", productName: "상품", salesOptionId: "option", optionName: "옵션" }],
      target: { kind: "sale_option", id: "option", salesSourceId: null, listingIdentity: null } };
    expect(homeTaskPageSchema.safeParse({ ...previous, items: [reconfirmation] }).success).toBe(true);
    expect(homeTaskPageSchema.safeParse({ ...previous, items: [{ ...reconfirmation, group: "pending_dispatch" }] }).success).toBe(true);
    expect(homeTaskPageSchema.safeParse({ ...previous, items: [{ ...reconfirmation, target: { ...reconfirmation.target, kind: "product" } }] }).success).toBe(false);
  });
  it("미지 종류는 안전하게 숨길 수 있고 아는 줄은 유지하며 잘못된 기존 줄은 거부한다", () => {
    const previous = taskPage("urgent"), known = previous.items[0]!;
    const value = homeTaskPageSchema.parse({ ...previous, items: [known, { ...known, id: "future-kind", taskKind: "future_kind" }, { ...known, id: "future-group", group: "future_group" }] });
    expect(value.items.filter(row => !row.unsupported)).toHaveLength(1);
    expect(value.items.filter(row => row.unsupported).map(row => row.id)).toEqual(["future-kind", "future-group"]);
    expect(homeTaskPageSchema.safeParse({ ...previous, items: [{ ...known, target: null }] }).success).toBe(false);
  });
  it("표시줄의 묶음 건수·cursor·접힘 모순을 거부하고 미지 묶음은 별도로 표시한다", () => {
    const row = { id: "row", kind: "product", group: "connection_inventory", displayName: "상품", representativeProductId: "p", productCount: 1,
      matchedProductName: null, taskCount: 2, urgent: false, sortRevenue: null };
    const page = { view: "rows", items: [row], snapshot: summary.snapshot, asOf: summary.asOf, filter: "remaining_todos", coverage: "complete", total: known(1),
      groupCounts: { connection_inventory: known(2) }, dispatchFold: { foldedBatchCount: 0, overdueBatchCount: 0, earliestScheduledAt: null, sameScheduledAt: null, hasUrgent: null }, hasMore: false, nextCursor: null };
    expect(homeTaskRowPageSchema.parse(page).unsupported).toBe(false);
    expect(homeTaskRowPageSchema.safeParse({ ...page, groupCounts: {} }).success).toBe(false);
    expect(homeTaskRowPageSchema.safeParse({ ...page, groupCounts: { connection_inventory: known(1) } }).success).toBe(false);
    expect(homeTaskRowPageSchema.safeParse({ ...page, hasMore: true }).success).toBe(false);
    expect(homeTaskRowPageSchema.safeParse({ ...page, items: [{ ...row, group: "pending_dispatch" }] }).success).toBe(false);
    expect(homeTaskRowPageSchema.safeParse({ ...page, dispatchFold: { ...page.dispatchFold, foldedBatchCount: 1 } }).success).toBe(false);
    expect(homeTaskRowPageSchema.safeParse({ ...page, dispatchFold: { foldedBatchCount: 2, overdueBatchCount: 1, earliestScheduledAt: summary.asOf, sameScheduledAt: false, hasUrgent: false } }).success).toBe(false);
    expect(homeTaskRowPageSchema.safeParse({ ...page, coverage: "partial", total: uncollected, groupCounts: null }).success).toBe(true);
    const future = homeTaskRowPageSchema.parse({ ...page, items: [{ ...row, id: "new", group: "future_group" }], groupCounts: { future_group: known(2) } });
    expect(future.unsupported).toBe(true);
    expect(future.items[0]!.unsupported).toBe(true);
  });
  it("판매처 현재 이름은 바뀌어도 같은 판정을 보존하며 ID·수집 시각은 고정한다", () => {
    const first = { ...summary.pendingDispatch, failedSources: [{ sourceId: "source", sourceName: "이전", lastCollectedAt: summary.asOf }] };
    expect(samePendingDispatch(first, { ...first, failedSources: [{ ...first.failedSources[0]!, sourceName: "" }] })).toBe(true);
    expect(samePendingDispatch(first, { ...first, failedSources: [{ ...first.failedSources[0]!, lastCollectedAt: null }] })).toBe(false);
  });
  it("판매 총계는 전체 응답 값을 보존하고 확인0·null·부분 공급가를 구분한다", () => {
    const page = homeProductSalesPageSchema.parse(salesPage());
    expect(page.totals!.salesAmount!.amount).toBe(204100);
    expect(page.items.reduce((sum, row) => sum + (row.revenue?.salesAmount?.amount ?? 0), 0)).not.toBe(page.totals!.salesAmount!.amount);
    expect(homeProductSalesPageSchema.safeParse({ ...salesPage(), coverage: "uncollected" }).success).toBe(false);
    const row = page.items.find(row => row.revenue?.salesAmount?.amount === 0)!;
    expect(row.revenue!.salesAmount!.amount).toBe(0);
    expect(page.items.some(row => row.revenue?.salesAmount === null)).toBe(true);
  });
});
