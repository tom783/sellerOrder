import { expect, it } from "vitest";
import { connectionState, doubt, noProducts, noTasks, optionTotal, salesNote, shownRead, statusCopy } from "./empty-copy.ts";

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
it("읽지 못한 쪽은 0건인 날에만 말하고 그 밖의 날에는 숨긴다", () => {
  const shown = (zero: boolean) => (["ready", "loading", "error"] as const).map(status => shownRead(status, zero));
  expect(shown(true)).toEqual(["show", "wait", "say"]); expect(shown(false)).toEqual(["show", "wait", "hide"]);
  expect(statusCopy.someUnknown(1234)).toBe("미확인 1,234건 제외");
});
it("판매처의 상태 일곱 가지를 판매자의 말로 바꾸고 끊길 것과 끊긴 것만 주의로 본다", () => {
  const now = new Date("2026-12-24T05:20:00Z"), of = (state: Parameters<typeof connectionState>[0]["state"], credentialExpiresAt: string | null = null) => connectionState({ state, credentialExpiresAt }, now);
  expect(of("연결됨")).toEqual({ text: "연결됨", tone: "ok" }); expect(of("확인중")).toEqual({ text: "연결 확인 중", tone: "wait" });
  expect(of("재인증필요")).toEqual({ text: "연결 끊김", tone: "caution" }); expect(of("연결실패")).toEqual({ text: "연결하지 못함", tone: "caution" });
  expect(of("미연결")).toBeNull(); expect(of("해제됨")).toBeNull();
  // 끊기는 날은 한국 날짜로 적는다. 날을 모르거나 이미 지났으면 날짜를 지어내지 않는다.
  expect(of("만료임박", "2026-12-30T15:30:00Z")).toEqual({ text: "12월 31일(목)에 끊겨요", tone: "caution" }); expect(of("만료임박", "2026-12-24T06:00:00Z")?.text).toBe("12월 24일(목)에 끊겨요");
  expect(of("만료임박")).toEqual({ text: "곧 끊겨요", tone: "caution" }); expect(of("만료임박", "2026-12-23T06:00:00Z")?.text).toBe("곧 끊겨요");
  // 끊기는 날은 만료임박일 때만 말한다.
  expect(of("연결됨", "2026-12-30T15:30:00Z")?.text).toBe("연결됨");
});
it("다 모이지 않은 값과 최근이 아닌 값이 겹치면 앞의 것만 적는다", () => {
  expect(doubt("partial", false)).toBe("아직 다 가져오지 못한 값이에요"); expect(doubt("partial", true)).toBe("아직 다 가져오지 못한 값이에요");
  expect(doubt("complete", true)).toBe("최근 값이 아닐 수 있어요"); expect(doubt("complete", false)).toBeNull();
});
it("상품이 없는 까닭을 판매처가 없음·상품이 없음·확인하지 못함으로 나눈다", () => {
  expect(noProducts(0, false)).toBe("판매처를 연결하면 상품이 들어와요"); expect(noProducts(0, true)).toBe("아직 상품이 없어요"); expect(noProducts(0, null)).toBe("아직 상품이 없어요");
  expect([noProducts(null, true), noProducts(null, false), noProducts(3, true)]).toEqual(Array(3).fill("상품을 확인하지 못했어요"));
});
