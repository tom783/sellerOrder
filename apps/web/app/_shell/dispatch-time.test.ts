import { expect, it } from "vitest";
import { dayOf, dayTime, kstDate, plainTime } from "./home/dispatch-time.ts";

const now = new Date("2026-12-24T05:20:00Z");
it("오늘이면 오늘과 시각, 다른 날이면 날짜·요일·시각을 한국 시간으로 적는다", () => {
  expect(dayTime("2026-12-24T07:00:00Z", now)).toBe("오늘 16:00");
  expect(dayTime("2026-12-23T07:00:00Z", now)).toBe("12월 23일(수) 16:00");
  expect(dayTime("2027-12-24T07:00:00Z", now)).toBe("12월 24일(금) 16:00");
});
it("한국의 자정을 경계로 날을 나누고 0시는 00:00으로 적는다", () => {
  expect(dayTime("2026-12-23T15:00:00Z", now)).toBe("오늘 00:00");
  expect(dayTime("2026-12-23T14:59:00Z", now)).toBe("12월 23일(수) 23:59");
  expect(kstDate("2026-12-31T15:00:00Z")).toBe("2027-01-01");
});
it("문장 속 시각은 오늘이면 시각만 적는다", () => {
  expect(plainTime("2026-12-24T07:00:00Z", now)).toBe("16:00");
  expect(plainTime("2026-12-25T07:00:00Z", now)).toBe("12월 25일(금) 16:00");
});
it("묶음의 기준 날짜와 견주면 자정을 넘긴 뒤에도 내일의 시각을 오늘로 적지 않는다", () => {
  expect(dayTime("2026-12-25T00:00:00Z", new Date("2026-12-24T15:00:20Z"))).toBe("오늘 09:00");
  expect(dayTime("2026-12-25T00:00:00Z", dayOf("2026-12-24"))).toBe("12월 25일(금) 09:00");
  for (const date of ["2026-12-24", "2027-01-01"]) expect(kstDate(dayOf(date).toISOString())).toBe(date);
});
