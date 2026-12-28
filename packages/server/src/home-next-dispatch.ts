import { sql } from "kysely";
import type { TenantContext } from "./transaction.ts";
import type { S } from "./read-model.ts";
import { isClosed, isReady, nextDispatch, type Calendar, type ClosedDay, type NextDispatch, type Slot } from "./dispatch-calendar.ts";
import { finiteDate } from "./home-task-facts.ts";

type Value = S["NextDispatch"];
type Schedule = { id: string; slots: Slot[] };
/** own은 상품이나 옵션이 따로 정한 일정이다. null이면 공급처와 같게다. */
type Wanted = { supplier: string; own: string | null };
const DAY = 86_400_000, KST = 9 * 60 * 60_000, dateText = (at: number) => new Date(at + KST).toISOString().slice(0, 10);

/** 겹치거나 이어지는 쉬는 기간을 하나로 합친다. 뜻은 같고, 날마다 견줄 규칙이 줄어든다. */
export function mergeRanges(rules: readonly ClosedDay[]): ClosedDay[] {
  const merged: { kind: "range"; from: string; to: string }[] = [], next = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
  for (const rule of rules.filter(rule => rule.kind === "range").sort((a, b) => a.from < b.from ? -1 : a.from > b.from ? 1 : 0)) {
    const last = merged.at(-1);
    if (last && rule.from <= next(last.to)) { if (rule.to > last.to) last.to = rule.to; } else merged.push({ ...rule });
  }
  return [...rules.filter(rule => rule.kind !== "range"), ...merged];
}

/** 공급처와 일정의 짝마다 달력(DB.md §27.3). 켜진 시각과 살아 있는 쉬는 날만 읽는다. */
async function calendars(context: TenantContext, wanted: readonly Wanted[], asOf: Date): Promise<(pair: Wanted) => Calendar | undefined> {
  const suppliers = [...new Set(wanted.map(pair => pair.supplier))], own = [...new Set(wanted.flatMap(pair => pair.own ?? []))];
  if (!suppliers.length) return () => undefined;
  const sources = new Map((await sql<{ supplier_id: string; schedule_id: string | null }>`select supplier_id,schedule_id from supplier_dispatch_sources
    where seller_id=${context.sellerId}::uuid and supplier_id=any(${suppliers}::uuid[])`.execute(context.tx)).rows.map(row => [row.supplier_id, row.schedule_id]));
  const ids = [...new Set([...own, ...[...sources.values()].flatMap(id => id ?? [])])], slots = new Map<string, Slot[]>();
  if (ids.length) for (const row of (await sql<{ id: string; weekdays: number | null; minute: number | null }>`select s.id,q.weekdays,(extract(epoch from q.local_time)/60)::integer as minute from product_schedules s
    left join schedule_slots q on q.seller_id=s.seller_id and q.schedule_id=s.id and s.enabled and q.enabled and q.retired_at is null
    where s.seller_id=${context.sellerId}::uuid and s.id=any(${ids}::uuid[]) order by s.id,minute,q.weekdays`.execute(context.tx)).rows) {
    const list = slots.get(row.id) ?? []; slots.set(row.id, list);
    // 저장된 요일은 월=1부터 일=64까지의 합이고 달력 함수는 일요일이 0이다.
    if (row.weekdays !== null && row.minute !== null) for (let bit = 0; bit < 7; bit++) if (row.weekdays & 1 << bit) list.push({ weekday: (bit + 1) % 7, minute: row.minute });
  }
  // 계산이 보는 날은 7일 전부터 1년 뒤까지다. 먼 날짜는 자르고 그 밖의 기간은 읽지 않는다.
  const from = dateText(asOf.getTime() - 10 * DAY), to = dateText(asOf.getTime() + 370 * DAY);
  type Rule = { id: string; day_rule: string; month_day: number | null; week_ordinal: number | null; weekday: number | null; starts: string | null; ends: string | null };
  const rules = new Map((await sql<Rule>`select id,day_rule,month_day,week_ordinal,weekday,to_char(greatest(starts_on,${from}::date),'YYYY-MM-DD') as starts,to_char(least(ends_on,${to}::date),'YYYY-MM-DD') as ends
    from supplier_closed_days where seller_id=${context.sellerId}::uuid and retired_at is null and (day_rule<>'dates' or starts_on<=${to}::date and ends_on>=${from}::date)`.execute(context.tx)).rows.map((row): [string, ClosedDay] => [row.id,
    row.day_rule === "dates" ? { kind: "range", from: row.starts!, to: row.ends! } : row.day_rule === "month_last_day" ? { kind: "monthly-day", day: "last" } : row.day_rule === "month_day" ? { kind: "monthly-day", day: row.month_day! }
      : { kind: "monthly-weekday", weekday: row.weekday! % 7, ordinal: row.week_ordinal === -1 ? "last" : row.week_ordinal as 1 | 2 | 3 | 4 }]));
  const closedIds = rules.size ? new Map((await sql<{ supplier_id: string; ids: string }>`select supplier_id,string_agg(closed_day_id::text,',' order by closed_day_id) as ids from supplier_dispatch_closed_days
    where seller_id=${context.sellerId}::uuid and supplier_id=any(${suppliers}::uuid[]) group by supplier_id`.execute(context.tx)).rows.map(row => [row.supplier_id, row.ids])) : new Map<string, string>();
  const closed = new Map<string, readonly ClosedDay[]>(), schedule = (id: string): Schedule | undefined => { const list = slots.get(id); return list && { id, slots: list }; };
  const closedOf = (supplier: string) => {
    const key = closedIds.get(supplier) ?? "", found = closed.get(key) ?? mergeRanges(key.split(",").flatMap(id => rules.get(id) ?? []));
    closed.set(key, found); return found;
  };
  return ({ supplier, own }) => {
    if (!sources.has(supplier)) return undefined;
    const id = sources.get(supplier)!, line = id === null ? null : schedule(id), product = own === null ? null : schedule(own);
    if (line === undefined || product === undefined) return undefined;
    return { supplier: line ? { kind: "set", slots: line.slots } : { kind: "unset" }, product: product ? { kind: "custom", slots: product.slots } : { kind: "same" }, closed: closedOf(supplier) };
  };
}

const unknown = (asOf: Date): Value => ({ state: "unknown", at: null, asOf: asOf.toISOString() });
const value = (result: NextDispatch, asOf: Date): Value => result.kind === "at" ? { state: "scheduled", at: result.at.toISOString(), asOf: asOf.toISOString() }
  : { state: "none", at: null, asOf: asOf.toISOString(), reason: result.kind === "no-enabled-slots" ? "no_enabled_time" : "none_within_year" };
/** 달력 값이 규칙을 벗어나면 일정을 모르는 것이다. 홈 전체를 실패시키지 않는다. */
function calculate<T>(work: () => T): T | null {
  try { return work(); } catch (error) { if (error instanceof RangeError) return null; throw error; }
}

/** 요일마다 오늘부터 쉬지 않는 첫 날(1970-01-01부터 센 한국 날짜). 계산이 보는 1년보다 넉넉히 본다. */
function firstOpenDays(closed: readonly ClosedDay[], asOf: Date): (number | undefined)[] {
  const first: (number | undefined)[] = Array(7).fill(undefined), today = Math.floor((asOf.getTime() + KST) / DAY);
  for (let day = today, left = 7; day <= today + 367 && left; day++) { const weekday = (day + 4) % 7; if (first[weekday] === undefined && !isClosed(day, closed)) { first[weekday] = day; left--; } }
  return first;
}
/**
 * 이 달력의 발주가 이보다 이를 수 없는 때. 발주는 쉬지 않으면서 공급처의 시각이 있는 날(공급처가 정하지 않았으면 상품의 시각이 있는 날)에만,
 * 그날 공급처나 상품이 정한 시각으로만 난다(DB.md §27.3). 그런 날이 1년 안에 없으면 null이다.
 */
function earliestPossible({ supplier, product }: Calendar, first: readonly (number | undefined)[]): number | null {
  const own = product.kind === "custom" ? product.slots : [], days = supplier.kind === "set" ? supplier.slots : own;
  let from: number | null = null;
  for (const weekday of new Set(days.map(slot => slot.weekday))) {
    const day = first[weekday]; if (day === undefined) continue;
    const at = day * DAY - KST + Math.min(...[...days, ...own].filter(slot => slot.weekday === weekday).map(slot => slot.minute)) * 60_000;
    if (from === null || at < from) from = at;
  }
  return from;
}

/** 달력들의 다음 발주 가운데 가장 이른 것. 하나라도 읽을 수 없는 달력이면 null이다. */
export function earliestOf(calendars: Iterable<Calendar>, asOf: Date): NextDispatch | null {
  let best: NextDispatch = { kind: "no-enabled-slots" };
  const candidates: { calendar: Calendar; from: number }[] = [], open = new Map<readonly ClosedDay[], (number | undefined)[]>();
  for (const calendar of calendars) {
    const ready = calculate(() => isReady(calendar));
    if (ready === null) return null;
    if (!ready) continue;
    // 켜진 시각이 하나라도 있으면 없는 까닭은 "1년 안에 없음"이다.
    best = { kind: "none-within-year" };
    let first = open.get(calendar.closed); if (!first) open.set(calendar.closed, first = firstOpenDays(calendar.closed, asOf));
    const from = earliestPossible(calendar, first);
    if (from !== null) candidates.push({ calendar, from });
  }
  // 가장 이를 수 있는 때부터 보고, 이미 찾은 시각보다 늦을 수밖에 없는 달력은 계산하지 않는다. 모두 1년을 쉬는 달력 수천 개를 날마다 훑지 않게 한다.
  for (const { calendar, from } of candidates.sort((a, b) => a.from - b.from)) {
    if (best.kind === "at" && from >= best.at.getTime()) break;
    const found = calculate(() => nextDispatch(calendar, asOf, asOf));
    if (!found) return null;
    if (found.kind === "at" && (best.kind !== "at" || found.at < best.at)) best = found;
  }
  return best;
}

/** 한 짝이라도 읽을 수 없으면 일부 일정의 시각으로 전체 답을 만들지 않는다. */
async function nextAcrossCalendars(context: TenantContext, wanted: readonly Wanted[], asOf: Date): Promise<Value> {
  const calendarOf = await calendars(context, wanted, asOf), distinct = new Map<string, Calendar>();
  for (const pair of wanted) {
    const calendar = calendarOf(pair);
    if (!calendar) return unknown(asOf);
    distinct.set(JSON.stringify(calendar), calendar);
  }
  const found = earliestOf(distinct.values(), asOf);
  return found ? value(found, asOf) : unknown(asOf);
}

/**
 * 공급처 전체에서 가장 이른 다음 발주(API.md §21, DB.md §30.7). 주문이 있는지는 보지 않는다(BR-025).
 * asOf는 스냅샷의 시각이라 쪽마다 같다.
 */
export async function earliestNextDispatch(context: TenantContext, asOf: Date): Promise<Value> {
  const wanted = (await sql<Wanted>`select distinct coalesce(o.supplier_override_id,p.default_supplier_id) as supplier,coalesce(o.schedule_override_id,p.default_schedule_id) as own
    from sale_options o join products p on p.seller_id=o.seller_id and p.id=o.product_id
    where o.seller_id=${context.sellerId}::uuid and o.retired_at is null and p.retired_at is null and coalesce(o.supplier_override_id,p.default_supplier_id) is not null`.execute(context.tx)).rows;
  return nextAcrossCalendars(context, wanted, asOf);
}

/** 상품의 보관되지 않은 옵션 전체에서 가장 이른 다음 발주(API.md §16). */
export async function productNextDispatch(context: TenantContext, productId: string, asOf: Date): Promise<Value> {
  const { tx, sellerId } = context;
  const { rows } = await sql<{ supplier: string | null; own: string | null }>`select distinct
      coalesce(o.supplier_override_id,p.default_supplier_id) as supplier,coalesce(o.schedule_override_id,p.default_schedule_id) as own
    from sale_options o join products p on p.seller_id=o.seller_id and p.id=o.product_id
    where o.seller_id=${sellerId}::uuid and o.product_id=${productId}::uuid and o.retired_at is null`.execute(tx);
  if (!rows.length || !rows.every((pair): pair is Wanted => pair.supplier !== null)) return unknown(asOf);

  // 선택 정보인 달력 조회가 거부되거나 그 저장 구조를 읽을 수 없어도 상품의 나머지 정보는 준다.
  await sql`savepoint product_next_dispatch`.execute(tx);
  let result: Value;
  try {
    result = await nextAcrossCalendars(context, rows, asOf);
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    if (code !== "42501" && code !== "42P01") throw error;
    await sql`rollback to savepoint product_next_dispatch`.execute(tx);
    result = unknown(asOf);
  }
  await sql`release savepoint product_next_dispatch`.execute(tx);
  return result;
}

/** 발주서 빈칸 할 일의 주문과 그 양식의 공급처. */
export interface SheetOrder { key: string; item: string; supplier: string | null }
/**
 * 빈칸을 채운 그 주문 하나가 갈 다음 발주(DB.md §30.7). 이미 쓴 시각의 발주서에는 들 수 없으므로 건너뛴다(DB.md §27.5).
 * 그 공급처의 품목명이 아직 빠져 있으면 갈 발주가 없는 것이고 까닭은 주지 않는다.
 */
export async function orderNextDispatches(context: TenantContext, orders: readonly SheetOrder[], asOf: Date): Promise<Map<string, Value>> {
  const result = new Map(orders.map(order => [order.key, unknown(asOf)])), known = orders.flatMap(order => order.supplier === null ? [] : [{ ...order, supplier: order.supplier }]);
  if (!known.length) return result;
  type Fact = { item: string; supplier: string; own: string | null; ordered_at: Date | number; name_missing: boolean };
  const facts = new Map((await sql<Fact>`select w.item,w.supplier,coalesce(o.schedule_override_id,p.default_schedule_id) as own,f.created_at as ordered_at,
      exists(select 1 from suppliers s join supplier_template_versions v on v.seller_id=s.seller_id and v.id=s.current_template_version_id cross join lateral jsonb_array_elements(v.column_specs) x
        where s.seller_id=i.seller_id and s.id=w.supplier and x->>'binding'='supplier_item_name' and (x->>'required')::boolean)
      and not exists(select 1 from sale_option_supplier_items n where n.seller_id=i.seller_id and n.sale_option_id=o.id and n.supplier_id=w.supplier) as name_missing
    from unnest(${known.map(order => order.item)}::uuid[],${known.map(order => order.supplier)}::uuid[]) as w(item,supplier)
    join order_items i on i.seller_id=${context.sellerId}::uuid and i.id=w.item join sale_options o on o.seller_id=i.seller_id and o.id=i.sale_option_id join products p on p.seller_id=o.seller_id and p.id=o.product_id
    join fulfillment_runs f on f.seller_id=i.seller_id and f.order_item_id=i.id and f.ended_at is null`.execute(context.tx)).rows.map(row => [JSON.stringify([row.item, row.supplier]), row]));
  const calendarOf = await calendars(context, [...facts.values()], asOf), used = new Map<string, Date[]>();
  for (const row of (await sql<{ supplier_id: string; scheduled_at: Date }>`select distinct supplier_id,scheduled_at from purchase_orders where seller_id=${context.sellerId}::uuid and supplier_id=any(${[...new Set(known.map(order => order.supplier))]}::uuid[])
    and not slot_released and state<>'차수열림' and scheduled_at>=${asOf} and isfinite(scheduled_at)`.execute(context.tx)).rows) used.set(row.supplier_id, [...used.get(row.supplier_id) ?? [], row.scheduled_at]);
  for (const order of known) {
    const fact = facts.get(JSON.stringify([order.item, order.supplier])), orderedAt = fact && fact.ordered_at instanceof Date ? finiteDate(fact.ordered_at) : null;
    if (fact?.name_missing) { result.set(order.key, { state: "none", at: null, asOf: asOf.toISOString() }); continue; }
    const calendar = fact && calendarOf(fact);
    const found = calendar && orderedAt ? calculate(() => nextDispatch(calendar, orderedAt, asOf, used.get(order.supplier))) : null;
    if (found) result.set(order.key, value(found, asOf));
  }
  return result;
}
