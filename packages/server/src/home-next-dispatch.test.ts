import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { nextDispatch, type Calendar, type ClosedDay } from "./dispatch-calendar.ts";
import { excludedReasons } from "./home-excluded-orders.ts";
import { earliestOf, mergeRanges } from "./home-next-dispatch.ts";

const range = (from: string, to: string): ClosedDay => ({ kind: "range", from, to });
it("겹치거나 이어지는 쉬는 기간만 합치고 다른 규칙은 그대로 둔다", () => {
  const monthly: ClosedDay = { kind: "monthly-day", day: "last" };
  expect(mergeRanges([range("2027-01-10", "2027-01-12"), monthly, range("2026-12-31", "2027-01-01"), range("2027-01-02", "2027-01-03"), range("2027-01-05", "2027-01-05"), range("2027-01-10", "2027-01-11")]))
    .toEqual([monthly, range("2026-12-31", "2027-01-03"), range("2027-01-05", "2027-01-05"), range("2027-01-10", "2027-01-12")]);
});
const at = new Date("2026-12-26T09:00:00+09:00");
const picker = (seed: number) => { let state = seed; return (n: number) => (state = state * 48271 % 2147483647) % n; };
it("미리 걸러도 달력을 모두 계산한 것과 같은 시각이다", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const pick = picker(seed), slots = () => Array.from({ length: pick(4) }, () => ({ weekday: pick(7), minute: 60 * pick(24) }));
    const calendars = Array.from({ length: pick(6) }, (): Calendar => {
      const from = Date.UTC(2026, 11, 20 + pick(12)), days = [0, 3, 10, 40, 300, 366, 400][pick(7)]!;
      return { supplier: pick(4) ? { kind: "set", slots: slots() } : { kind: "unset" }, product: pick(2) ? { kind: "custom", slots: slots() } : { kind: "same" },
        closed: [...days ? [range(new Date(from).toISOString().slice(0, 10), new Date(from + days * 86_400_000).toISOString().slice(0, 10))] : [], ...pick(2) ? [{ kind: "monthly-weekday", weekday: pick(7), ordinal: "last" } as const] : []] };
    });
    const all = calendars.map(calendar => nextDispatch(calendar, at, at)), times = all.flatMap(result => result.kind === "at" ? [result.at.getTime()] : []);
    const expected = times.length ? { kind: "at", at: new Date(Math.min(...times)) } : { kind: all.some(result => result.kind === "none-within-year") ? "none-within-year" : "no-enabled-slots" };
    expect(earliestOf(calendars, at), JSON.stringify(calendars)).toEqual(expected);
  }
});
it("달력 하나라도 값이 규칙을 벗어나면 아는 시각으로 답하지 않는다", () => {
  const good: Calendar = { supplier: { kind: "set", slots: [{ weekday: 1, minute: 600 }] }, product: { kind: "same" }, closed: [] };
  expect(earliestOf([good, { ...good, supplier: { kind: "set", slots: [{ weekday: 7, minute: 600 }] } }], at)).toBeNull();
  expect(earliestOf([good, { ...good, closed: [range("2027-01-02", "2027-01-01")] }], at)).toBeNull();
});
it("합치기 전과 뒤의 다음 발주가 같다", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const pick = picker(seed);
    const closed = Array.from({ length: 1 + pick(8) }, () => { const from = Date.UTC(2026, 11, 20 + pick(40)); return range(new Date(from).toISOString().slice(0, 10), new Date(from + pick(9) * 86_400_000).toISOString().slice(0, 10)); });
    const slots = Array.from({ length: 1 + pick(3) }, () => ({ weekday: pick(7), minute: 60 * pick(24) })), own = Array.from({ length: 1 + pick(2) }, () => ({ weekday: pick(7), minute: 60 * pick(24) }));
    const calendar: Omit<Calendar, "closed"> = { supplier: { kind: "set", slots }, product: pick(2) ? { kind: "custom", slots: own } : { kind: "same" } };
    expect(nextDispatch({ ...calendar, closed: mergeRanges(closed) }, at, at), JSON.stringify({ calendar, closed })).toEqual(nextDispatch({ ...calendar, closed }, at, at));
  }
});
it("빠진 까닭의 순서는 계약에 적힌 그대로다", () => {
  const api = readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8");
  expect(excludedReasons).toEqual(api.match(/\n {4}HomeExcludedReason:\n {6}type: string\n {6}enum: \[([^\]]+)\]/)![1]!.split(", "));
});
