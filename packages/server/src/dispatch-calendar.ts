/**
 * BR-025의 값은 호출 경계에서 선택하고 켜진 시각과 유효한 쉬는 날만 넘긴다.
 * 요일은 일요일 0부터 토요일 6, minute은 KST 자정부터 지난 분(0~1439)이다.
 * 날짜 범위는 양 끝을 포함하는 KST YYYY-MM-DD이며 모든 Date는 유효한 절대 시각이다.
 */
export type Slot = { weekday: number; minute: number };
export type ClosedDay =
  | { kind: "monthly-day"; day: number | "last" }
  | { kind: "monthly-weekday"; weekday: number; ordinal: 1 | 2 | 3 | 4 | "last" }
  | { kind: "range"; from: string; to: string };
export type SupplierSchedule = { kind: "unset" } | { kind: "set"; slots: readonly Slot[] };
export type ProductSchedule = { kind: "same" } | { kind: "custom"; slots: readonly Slot[] };
export type Calendar = { supplier: SupplierSchedule; product: ProductSchedule; closed: readonly ClosedDay[] };
export type NextDispatch = { kind: "at"; at: Date } | { kind: "no-enabled-slots" } | { kind: "none-within-year" };

const DAY = 86_400_000;
const KST = 9 * 60 * 60_000;
const dayOf = (at: Date): number => Math.floor((at.getTime() + KST) / DAY);
const midnight = (day: number): number => day * DAY - KST;
const localDate = (day: number): Date => new Date(day * DAY);
const dateText = (day: number): string => localDate(day).toISOString().slice(0, 10);
const weekday = (day: number): number => localDate(day).getUTCDay();
const slotsOn = (slots: readonly Slot[], day: number): number[] => [...new Set(slots.filter(s => s.weekday === weekday(day)).map(s => s.minute))].sort((a, b) => a - b);

function lastDayOfMonth(day: number): number {
  const d = localDate(day);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}
function oneYearLater(day: number): number {
  const d = localDate(day);
  const y = d.getUTCFullYear() + 1, m = d.getUTCMonth();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(d.getUTCDate(), last)) / DAY;
}
export function isClosed(day: number, rules: readonly ClosedDay[]): boolean {
  const d = localDate(day), date = d.getUTCDate();
  return rules.some(rule => {
    switch (rule.kind) {
      case "range": return rule.from <= dateText(day) && dateText(day) <= rule.to;
      case "monthly-day": return rule.day === "last" ? date === lastDayOfMonth(day) : date === rule.day;
      case "monthly-weekday": return weekday(day) === rule.weekday && (rule.ordinal === "last" ? date + 7 > lastDayOfMonth(day) : Math.ceil(date / 7) === rule.ordinal);
    }
  });
}

export function isReady(calendar: Calendar): boolean {
  const { supplier, product } = calendar;
  if (supplier.kind === "set" && supplier.slots.length === 0) return false;
  return product.kind === "same" ? supplier.kind === "set" && supplier.slots.length > 0 : product.slots.length > 0;
}

/** 사업자명 확인에 쓰는 외부 발주 켜짐은 준비 상태와 별개다. */
export function isExternalDispatchEnabled(calendar: Calendar, selfDispatch: boolean): boolean {
  if (selfDispatch) return false;
  return (calendar.supplier.kind === "set" && calendar.supplier.slots.length > 0)
    || (calendar.product.kind === "custom" && calendar.product.slots.length > 0);
}

/** 주문을 받았을 때와 계산 시각은 서로 다르며, 결과는 두 시각 모두보다 뒤다. */
export function nextDispatch(calendar: Calendar, orderedAt: Date, now: Date, unavailable: readonly Date[] = []): NextDispatch {
  if (!isReady(calendar)) return { kind: "no-enabled-slots" };
  const used = new Set(unavailable.map(d => d.getTime()));
  const { supplier, product, closed } = calendar;
  const start = dayOf(orderedAt), end = oneYearLater(dayOf(now));
  let substitute = false;
  // 직전 한 주의 상품 시각이 휴일에 걸렸는지도 확인한다.
  for (let day = start - 7; day <= end; day++) {
    const productTimes = product.kind === "custom" ? slotsOn(product.slots, day) : [];
    const supplierTimes = supplier.kind === "set" ? slotsOn(supplier.slots, day) : [];
    const closedToday = isClosed(day, closed);
    if (supplier.kind === "unset") {
      if (!closedToday && day >= start) {
        for (const minute of productTimes) {
          const at = midnight(day) + minute * 60_000;
          if (at > orderedAt.getTime() && at > now.getTime() && !used.has(at)) return { kind: "at", at: new Date(at) };
        }
      }
      continue;
    }
    if (closedToday || supplierTimes.length === 0) {
      if (productTimes.length) substitute = true;
      continue;
    }
    const wasSubstitute = substitute;
    substitute = false;
    let times: number[];
    if (product.kind === "same") times = supplierTimes;
    else if (productTimes.length) {
      const last = supplierTimes[supplierTimes.length - 1]!;
      times = [...new Set(productTimes.map(t => Math.min(t, last)))].sort((a, b) => a - b);
    } else if (wasSubstitute) times = supplierTimes;
    else times = [];
    if (day < start) continue;
    const afterOrder = times.map(t => midnight(day) + t * 60_000).filter(t => t > orderedAt.getTime());
    for (const at of afterOrder) {
      if (at > now.getTime() && !used.has(at)) return { kind: "at", at: new Date(at) };
    }
    if (product.kind === "custom" && productTimes.length === 0 && wasSubstitute && afterOrder.length > 0) substitute = true;
  }
  return { kind: "none-within-year" };
}

/** 날짜는 YYYY-MM-DD 형식의 한국 시간이다. */
function parseDay(date: string): number { return Date.parse(`${date}T00:00:00Z`) / DAY; }
export function hasDispatchOn(date: string, calendars: readonly Calendar[]): boolean {
  const day = parseDay(date);
  return calendars.some(c => {
    if (isClosed(day, c.closed)) return false;
    if (c.supplier.kind === "set" && slotsOn(c.supplier.slots, day).length > 0) return true;
    return c.supplier.kind === "unset" && c.product.kind === "custom" && slotsOn(c.product.slots, day).length > 0;
  });
}

/** DB에 넣을 다음 발주 시각만 돌려준다. 분을 더하거나 비교하지 않는다. */
export function confirmationWaitUntil(supplier: SupplierSchedule, closed: readonly ClosedDay[], products: readonly ProductSchedule[], startedAt: Date): Date | null {
  const day = dayOf(startedAt), holiday = isClosed(day, closed);
  if (supplier.kind === "set") {
    if (supplier.slots.length === 0 || (!holiday && slotsOn(supplier.slots, day).length > 0)) return null;
    const result = nextDispatch({ supplier, product: { kind: "same" }, closed }, startedAt, startedAt);
    return result.kind === "at" ? result.at : null;
  }
  if (!holiday) return null;
  const dates = products.map(product => nextDispatch({ supplier, product, closed }, startedAt, startedAt)).filter((r): r is { kind: "at"; at: Date } => r.kind === "at").map(r => r.at.getTime());
  return dates.length ? new Date(Math.min(...dates)) : null;
}

/** 날짜만 받은 발송 기한은 KST 그날의 마지막 밀리초다. */
export function dateOnlyDeadline(date: string): Date { return new Date(midnight(parseDay(date) + 1) - 1); }
export function deadlineUrgentAt(deadline: Date, dateOnly: boolean): Date {
  const day = dayOf(deadline);
  const minute = Math.floor((deadline.getTime() - midnight(day)) / 60_000);
  return new Date(midnight(dateOnly || minute >= 12 * 60 ? day : day - 1) + (dateOnly || minute >= 18 * 60 || minute < 12 * 60 ? 15 : 9) * 60 * 60_000);
}

/** 오늘부터 1년 이내에 새로 생기거나 길어지는 가장 이른 발주 공백. */
export function earliestNewGap(before: Calendar, after: Calendar, now: Date): { from: string; to: string } | null {
  const start = dayOf(now), end = oneYearLater(start);
  const dispatch = (c: Calendar, d: number): boolean => hasDispatchOn(dateText(d), [c]);
  let day = start;
  while (day <= end) {
    if (dispatch(after, day)) { day++; continue; }
    const from = day;
    while (day <= end && !dispatch(after, day)) day++;
    const to = day - 1;
    if (to - from + 1 >= 3 && Array.from({ length: to - from + 1 }, (_, i) => from + i).some(d => dispatch(before, d))) return { from: dateText(from), to: dateText(to) };
  }
  return null;
}
