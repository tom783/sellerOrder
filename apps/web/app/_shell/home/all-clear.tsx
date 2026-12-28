"use client";
import "./all-clear.css";
import { useState, type ReactNode } from "react";
import { homeDispatchPageSchema, sameHomeSnapshot, samePendingDispatch, type HomeSummary } from "../home-api.ts";
import { usePagedRead } from "../use-paged-read.ts";
import { useWorkData } from "../work-data.tsx";
import { DispatchRecheck } from "./dispatch-recheck.tsx";
import type { DispatchPage } from "./dispatch-state.tsx";
import { bySent } from "./dispatch-summary.tsx";
import { dayOf, dayTime } from "./dispatch-time.ts";
import { noTasks } from "./empty-copy.ts";
import { useAllPages } from "./use-all-pages.ts";

/** 오늘 보낸 발주 기록에 보이는 줄 수(SCR-01). */
const recordRows = 6;
const orders = (count: number) => count.toLocaleString("ko-KR");

/** 고른 칸만 0건. 다른 칸에 할 일이 있으므로 그 칸이 비었다는 말만 한다. */
export function NoneHere({ filter }: { filter: string | null }) {
  return <div className="all-clear" role="status"><h2>{noTasks(filter)}</h2></div>;
}

/**
 * 읽은 할 일이 0건인 날(654:1190). 저절로 나갈 발주와 오늘 보낸 발주로 채우고, children의 정상 상품 안내는 칸 맨 아래에 둔다.
 * stale이면 최근 값이 아니라 할 일이 없다고 하지 않는다. 그때의 말은 목록이 위에 두고, 발주는 읽은 대로 보인다(R439).
 */
export function AllClear({ summary, stale, children }: { summary: HomeSummary; stale: boolean; children?: ReactNode }) {
  const { home } = useWorkData(), { pendingDispatch: count, snapshot } = summary;
  const automatic = count.automaticBatchCount ?? 0, sentOrders = count.sentTodayOrderCount;
  // 보내는 방법을 확인하지 못한 발주가 있으면 저절로 나간다고 말하지 않는다.
  const promise = automatic > 0 && count.unknownRouteBatchCount === 0;
  const needed = promise || sentOrders !== 0;
  const read = usePagedRead(needed ? `/v1/home/dispatches?${new URLSearchParams({ homeSnapshot: snapshot })}` : null, homeDispatchPageSchema,
    (a, b) => sameHomeSnapshot(a, b) && samePendingDispatch(a.pendingDispatch, b.pendingDispatch), home.expire);
  const { state, pageStatus } = read, page = state.status === "ready" ? state.data : null;
  const matches = page !== null && sameHomeSnapshot(page, summary) && samePendingDispatch(page.pendingDispatch, count);
  // 보낸 시각의 순서와 남은 장 수는 끝까지 읽어야 안다.
  const repeated = useAllPages(matches ? page : null, read);
  const done = matches && !page.hasMore ? page : null;
  const broken = state.status === "error" || page !== null && !matches || matches && page.hasMore && (pageStatus.error !== undefined || repeated);
  // 끝까지 읽지 못했어도 읽은 줄은 보인다. 다른 기준의 줄은 섞지 않는다.
  const now = done || broken ? { data: done ?? (matches ? page : null), failed: broken, error: state.status === "error" ? state.error : pageStatus.error } : null;
  // 다시 읽는 동안에는 보던 기록이나 읽지 못했다는 말과 버튼을 그대로 둔다. 한 번 읽지 못했으면 그 앞의 기록은 되살리지 않고, 날이 바뀌었으면 어제 보낸 기록을 오늘 것으로 보이지 않는다.
  const [kept, setKept] = useState(now);
  if (now && (kept?.data !== now.data || kept.failed !== now.failed || kept.error !== now.error)) setKept(now);
  const shown = now ?? (needed ? kept : null), failed = shown?.failed ?? false;
  const data = now || shown?.data?.pendingDispatch.date === count.date ? shown!.data : null, sentRows = data?.items.filter(row => row.group === "sent_today") ?? [];
  // 보낸 주문이 있다는데 줄이 없으면 다 읽은 것이 아니다.
  const whole = !failed && data?.coverage === "complete" && !(sentOrders && !sentRows.length);
  // 버튼의 이름에는 이번에 읽지 못한 것만 넣는다(R483). 한 주문이 두 번 나가면 줄의 합이 더 크므로, 합이 꼭 같을 때만 끝까지 읽지 않았어도 보낸 발주를 다 읽은 것으로 본다.
  const automaticLeft = promise && automaticRows(data).length !== automatic, sentLeft = sentOrders !== 0 && sentRows.reduce((sum, row) => sum + row.includedOrderCount, 0) !== sentOrders;
  const target = automaticLeft ? sentLeft ? "sentAutomatic" : "automatic" : sentOrders !== 0 ? "sent" : "automatic";
  const recheck = (failed || data && !whole) && <div className="all-clear-recheck"><p role="status">발주를 다 확인하지 못했어요</p>
    <DispatchRecheck target={target} error={shown?.error} reading={home.state.status === "loading" || !now} onRetry={home.retry} /></div>;
  return <div className="all-clear all-clear-done">
    {!stale && <div role="status"><h2>{noTasks(null)}</h2></div>}
    {promise && (data || failed) && <Automatic count={count} data={data} />}
    {(data || failed) && <Sent count={count} rows={sentRows} whole={whole}>{recheck}</Sent>}
    {children}
  </div>;
}

const automaticRows = (data: DispatchPage | null) => data?.items.filter(row => row.group === "automatic") ?? [];
/** 저절로 나갈 발주. 나가는 시각마다 한 줄이고, 시각을 다 알지 못하면 시각 없이 적는다. */
function Automatic({ count, data }: { count: HomeSummary["pendingDispatch"]; data: DispatchPage | null }) {
  const rows = automaticRows(data);
  if (rows.length !== count.automaticBatchCount) return <div className="all-clear-automatic"><p>발주서 {orders(count.automaticBatchCount!)}장(주문 {orders(count.automaticOrderCount!)}건)은 저절로 나가요</p></div>;
  const byTime = new Map<string, typeof rows>();
  for (const row of rows) {
    const batches = byTime.get(row.scheduledAt);
    if (batches) batches.push(row);
    else byTime.set(row.scheduledAt, [row]);
  }
  const times = [...byTime].sort(([a], [b]) => Date.parse(a) - Date.parse(b)), day = dayOf(count.date);
  return <div className="all-clear-automatic">{times.map(([at, batches]) => <p key={at}>발주서 {orders(batches.length)}장(주문 {orders(batches.reduce((sum, row) => sum + row.includedOrderCount, 0))}건)은 <time dateTime={at}>{dayTime(at, day)}</time>에 저절로 나가요</p>)}</div>;
}
/** 오늘 보낸 발주 기록. 보낸 것이 없다고 확인했을 때만 통째로 숨기고, 다 읽기 전(whole이 아님)에는 전체 수를 적지 않는다(R414). children은 다시 확인하기다. */
function Sent({ count, rows: read, whole, children }: { count: HomeSummary["pendingDispatch"]; rows: DispatchPage["items"]; whole: boolean; children: ReactNode }) {
  const rows = read.toSorted(bySent), total = count.sentTodayOrderCount, day = dayOf(count.date);
  if (total === 0 || whole && !rows.length) return children;
  return <section className="all-clear-sent" aria-labelledby="all-clear-sent-title"><h3 id="all-clear-sent-title">오늘 보낸 발주{whole && total !== null && ` · 주문 ${orders(total)}건`}</h3>
    {rows.length > 0 && <ul>{rows.slice(0, recordRows).map(row => <li key={row.id} className="dispatch-sent"><span>{row.supplierName}</span><span>{row.deliveredAt && <time dateTime={row.deliveredAt}>{dayTime(row.deliveredAt, day)}</time>}</span><span>주문 {orders(row.includedOrderCount)}건</span></li>)}</ul>}
    {whole && rows.length > recordRows && <p>외 발주서 {orders(rows.length - recordRows)}장</p>}
    {children}
  </section>;
}
