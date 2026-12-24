/**
 * BR-025의 값은 호출 경계에서 선택하고 켜진 시각과 유효한 쉬는 날만 넘긴다.
 * 요일은 일요일 0부터 토요일 6, minute은 KST 자정부터 지난 분(0~1439)이다.
 * DB의 월=1~일=7은 호출자가 일=0 체계로 바꾼다.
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
const dayOf = (at: Date): number => {
  if (!(at instanceof Date) || !Number.isFinite(at.getTime())) throw new RangeError("유효하지 않은 시각");
  return Math.floor((at.getTime() + KST) / DAY);
};
const midnight = (day: number): number => day * DAY - KST;
const localDate = (day: number): Date => new Date(day * DAY);
const dateText = (day: number): string => localDate(day).toISOString().slice(0, 10);
const weekday = (day: number): number => localDate(day).getUTCDay();
const slotsOn = (slots: readonly Slot[], day: number): number[] => [...new Set(slots.filter(s => s.weekday === weekday(day)).map(s => s.minute))].sort((a, b) => a - b);

function integerIn(value: number, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) throw new RangeError("달력 값 범위 오류");
}
function validateSlots(slots: readonly Slot[]): void {
  for (const slot of slots) { integerIn(slot.weekday, 0, 6); integerIn(slot.minute, 0, 1439); }
}
function parseDay(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new RangeError("유효하지 않은 날짜");
  const time = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) throw new RangeError("유효하지 않은 날짜");
  return time / DAY;
}
function validateClosed(rules: readonly ClosedDay[]): void {
  for (const rule of rules) {
    if (rule.kind === "range") {
      if (parseDay(rule.from) > parseDay(rule.to)) throw new RangeError("쉬는 기간 순서 오류");
    } else if (rule.kind === "monthly-day") {
      if (rule.day !== "last") integerIn(rule.day, 1, 31);
    } else {
      integerIn(rule.weekday, 0, 6);
      if (rule.ordinal !== "last") integerIn(rule.ordinal, 1, 4);
    }
  }
}
function validateCalendar(calendar: Calendar): void {
  if (calendar.supplier.kind === "set") validateSlots(calendar.supplier.slots);
  if (calendar.product.kind === "custom") validateSlots(calendar.product.slots);
  validateClosed(calendar.closed);
}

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
function closedOn(day: number, rules: readonly ClosedDay[]): boolean {
  const d = localDate(day), date = d.getUTCDate();
  const text = d.toISOString().slice(0, 10);
  return rules.some(rule => {
    switch (rule.kind) {
      case "range": return rule.from <= text && text <= rule.to;
      case "monthly-day": return rule.day === "last" ? date === lastDayOfMonth(day) : date === rule.day;
      case "monthly-weekday": return weekday(day) === rule.weekday && (rule.ordinal === "last" ? date + 7 > lastDayOfMonth(day) : Math.ceil(date / 7) === rule.ordinal);
    }
  });
}

export function isClosed(day: number, rules: readonly ClosedDay[]): boolean {
  if (!Number.isInteger(day) || !Number.isFinite(localDate(day).getTime())) throw new RangeError("유효하지 않은 날짜");
  validateClosed(rules);
  return closedOn(day, rules);
}
function ready(calendar: Calendar): boolean {
  const { supplier, product } = calendar;
  if (supplier.kind === "set" && supplier.slots.length === 0) return false;
  return product.kind === "same" ? supplier.kind === "set" && supplier.slots.length > 0 : product.slots.length > 0;
}

export function isReady(calendar: Calendar): boolean { validateCalendar(calendar); return ready(calendar); }

/** 사업자명 확인에 쓰는 외부 발주 켜짐은 준비 상태와 별개다. */
export function isExternalDispatchEnabled(calendar: Calendar, selfDispatch: boolean): boolean {
  validateCalendar(calendar);
  if (selfDispatch) return false;
  return (calendar.supplier.kind === "set" && calendar.supplier.slots.length > 0)
    || (calendar.product.kind === "custom" && calendar.product.slots.length > 0);
}

/** 주문을 받았을 때와 계산 시각은 서로 다르며, 결과는 두 시각 모두보다 뒤다.
 * 주문을 넣거나 옮길 때 호출자는 DB.md §27.5의 쓸 수 없는 시각 목록을 반드시 넘긴다.
 */
export function nextDispatch(calendar: Calendar, orderedAt: Date, now: Date, unavailable: readonly Date[] = []): NextDispatch {
  validateCalendar(calendar);
  dayOf(orderedAt); dayOf(now);
  for (const value of unavailable) dayOf(value);
  if (!ready(calendar)) return { kind: "no-enabled-slots" };
  const used = new Set(unavailable.map(d => d.getTime()));
  const { supplier, product, closed } = calendar;
  const start = dayOf(orderedAt), end = oneYearLater(dayOf(now));
  let substitute = false;
  // 상품 요일은 매주 반복되므로 직전 7일의 마지막 상품 요일에서 대체 여부가 새로 결정된다.
  for (let day = Math.max(start, dayOf(now)) - 7; day <= end; day++) {
    const productTimes = product.kind === "custom" ? slotsOn(product.slots, day) : [];
    const supplierTimes = supplier.kind === "set" ? slotsOn(supplier.slots, day) : [];
    const closedToday = closedOn(day, closed);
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

function dispatchOn(c: Calendar, day: number): boolean {
  if (closedOn(day, c.closed)) return false;
  if (c.supplier.kind === "set") return slotsOn(c.supplier.slots, day).length > 0;
  return c.product.kind === "custom" && slotsOn(c.product.slots, day).length > 0;
}
export function hasDispatchOn(date: string, calendars: readonly Calendar[]): boolean {
  const day = parseDay(date);
  for (const c of calendars) validateCalendar(c);
  return calendars.some(c => dispatchOn(c, day));
}

/** DB에 넣을 다음 발주 시각만 돌려준다. 분을 더하거나 비교하지 않는다. */
export function confirmationWaitUntil(supplier: SupplierSchedule, closed: readonly ClosedDay[], products: readonly ProductSchedule[], startedAt: Date): Date | null {
  const day = dayOf(startedAt);
  validateClosed(closed);
  if (supplier.kind === "set") validateSlots(supplier.slots);
  for (const product of products) if (product.kind === "custom") validateSlots(product.slots);
  const holiday = closedOn(day, closed);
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

/** 오늘부터 1년 이내에 시작하는 새 공백 또는 길어진 공백.
 * 달력 하나를 보므로 공급처 일정이 없고 상품 일정이 여러 개면 호출자가 상품 시각을 합쳐 넣는다.
 * 끝이 공백 시작일부터 1년 안에 없으면 to는 null이다.
 */
export function earliestNewGap(before: Calendar, after: Calendar, now: Date): { from: string; to: string | null } | null {
  validateCalendar(before); validateCalendar(after);
  const start = dayOf(now), end = oneYearLater(start);
  // 1년 동안 발주일이 없으면 별도의 '1년 안에 없음'으로만 알린다.
  let anyDispatch = false;
  for (let day = start; day <= end; day++) if (dispatchOn(after, day)) { anyDispatch = true; break; }
  if (!anyDispatch) return null;
  // 기간 규칙이 모두 끝난 뒤에는 그레고리력의 400년 주기로 반복된다.
  const lastRange = Math.max(end, ...[...before.closed, ...after.closed].flatMap(rule => rule.kind === "range" ? [parseDay(rule.to)] : []));
  const proofEnd = Math.min(parseDay("9999-12-31"), lastRange + 146097);
  let day = start;
  while (day <= end) {
    if (dispatchOn(after, day)) { day++; continue; }
    const from = day;
    let changed = false;
    while (day <= proofEnd && !dispatchOn(after, day)) {
      if (dispatchOn(before, day)) changed = true;
      day++;
    }
    const gapEnd = day - 1;
    if (gapEnd - from + 1 >= 3 && changed) {
      return { from: dateText(from), to: day <= proofEnd && gapEnd <= oneYearLater(from) ? dateText(gapEnd) : null };
    }
  }
  return null;
}
