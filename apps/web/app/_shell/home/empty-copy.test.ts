import { expect, it } from "vitest";
import { noTasks, optionTotal, salesNote, shownRead, statusCopy } from "./empty-copy.ts";

const known = (value: number) => ({ value, state: "known" as const, asOf: "2026-12-24T05:20:00Z", stale: false });
it("0건 말은 고른 칸을 따른다", () => {
  expect([null, "urgent", "remaining_todos"].map(noTasks)).toEqual(["지금 할 일이 없어요", "먼저 확인할 일이 없어요", "남은 할 일이 없어요"]);
});
it("옵션 합계는 모든 쪽을 읽고 모든 값을 알 때만 더하며 확인한 0은 0이다", () => {
  const page = (items: (number | null | undefined)[], count = items.length, hasMore = false) => optionTotal({ items: items.map(salesOptionCount => ({ salesOptionCount })), productCount: known(count), hasMore });
  expect(page([2, 3])).toBe(5); expect(page([0, 0])).toBe(0); expect(page([])).toBe(0);
  expect(page([2, null])).toBeNull(); expect(page([2, undefined])).toBeNull(); expect(page([null, 2])).toBeNull();
  expect(page([2, 3], 3)).toBeNull(); expect(page([2, 3], 2, true)).toBeNull();
  expect(optionTotal({ items: [{ salesOptionCount: 2 }], productCount: { value: null, state: "uncollected", asOf: null, stale: true }, hasMore: false })).toBeNull();
});
it("많은 순은 할 일이 0건일 때만 적고 열 이름이 없는 모양에는 무엇의 금액인지 적는다", () => {
  expect(salesNote(1250, true, true)).toBe("판매 금액 많은 순 · 1,250개 상품"); expect(salesNote(50, true, false)).toBe("최근 30일 판매 금액 많은 순 · 50개 상품");
  expect(salesNote(50, false, true)).toBe("50개 상품"); expect(salesNote(50, false, false)).toBe("최근 30일 판매 금액 · 50개 상품");
  expect(salesNote(null, false, true)).toBe("");
});
it("읽지 못한 쪽은 숨기고 읽는 중에는 기다린다", () => {
  expect(["ready", "loading", "error"].map(status => shownRead(status as "ready"))).toEqual(["show", "wait", "hide"]);
  expect(statusCopy.someUnknown(1234)).toBe("미확인 1,234건 제외");
});
