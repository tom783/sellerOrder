"use client";
import "./all-clear.css";
import { useEffect, useState, type ReactNode } from "react";
import { homeDispatchPageSchema, sameHomeSnapshot, samePendingDispatch, type HomeSummary } from "../home-api.ts";
import { usePagedRead } from "../use-paged-read.ts";
import { useWorkData } from "../work-data.tsx";
import { DispatchRecheck } from "./dispatch-recheck.tsx";
import type { DispatchPage } from "./dispatch-state.tsx";
import { bySent } from "./dispatch-summary.tsx";
import { dayOf, dayTime } from "./dispatch-time.ts";
import { noTasks } from "./empty-copy.ts";

/** 오늘 보낸 발주 기록에 보이는 줄 수(SCR-01). */
const recordRows = 6;
const orders = (count: number) => count.toLocaleString("ko-KR");

/** 고른 칸만 0건. 다른 칸에 할 일이 있으므로 그 칸이 비었다는 말만 한다. */
export function NoneHere({ filter }: { filter: string | null }) {
  return <div className="all-clear" role="status"><h2>{noTasks(filter)}</h2></div>;
}

/** 할 일이 정말 0건인 날(654:1190). 저절로 나갈 발주와 오늘 보낸 발주로 채우고, children의 정상 상품 안내는 칸 맨 아래에 둔다. */
export function AllClear({ summary, children }: { summary: HomeSummary; children?: ReactNode }) {
  const { home } = useWorkData(), { pendingDispatch: count, snapshot } = summary;
  const automatic = count.automaticBatchCount ?? 0, sentOrders = count.sentTodayOrderCount;
  // 보내는 방법을 확인하지 못한 발주가 있으면 저절로 나간다고 말하지 않는다.
  const promise = automatic > 0 && count.unknownRouteBatchCount === 0;
  const read = usePagedRead(promise || sentOrders !== 0 ? `/v1/home/dispatches?${new URLSearchParams({ homeSnapshot: snapshot })}` : null, homeDispatchPageSchema,
    (a, b) => sameHomeSnapshot(a, b) && samePendingDispatch(a.pendingDispatch, b.pendingDispatch), home.expire);
  const { state, loadMore, pageStatus } = read, page = state.status === "ready" ? state.data : null;
  const matches = page !== null && sameHomeSnapshot(page, summary) && samePendingDispatch(page.pendingDispatch, count);
  // 보낸 시각의 순서와 남은 장 수는 끝까지 읽어야 안다. 따라간 cursor가 다시 오면 멈춘다.
  const [followed, setFollowed] = useState<string[]>([]);
  if (!page && followed.length > 0) setFollowed([]);
  const cursor = matches && page.hasMore && !pageStatus.loading && !pageStatus.error ? page.nextCursor : null, repeated = cursor !== null && followed.includes(cursor);
  useEffect(() => { if (cursor !== null && !repeated) { setFollowed(cursors => [...cursors, cursor]); void loadMore(); } }, [cursor, repeated, loadMore]);
  const done = matches && !page.hasMore ? page : null;
  // 다시 읽는 동안에는 보던 기록을 둔다.
  const [kept, setKept] = useState<DispatchPage | null>(null);
  if (done && kept !== done) setKept(done);
  const failed = state.status === "error" || page !== null && !matches || matches && page.hasMore && (pageStatus.error !== undefined || repeated);
  const data = done ?? (failed ? null : kept);
  return <div className="all-clear all-clear-done">
    <div role="status"><h2>{noTasks(null)}</h2></div>
    {promise && (data || failed) && <Automatic count={count} data={data} />}
    {data ? <Sent data={data} /> : null}
    {(failed || data && data.coverage !== "complete") && (sentOrders !== 0 || promise) && <div className="all-clear-recheck" role="status"><p>발주를 다 확인하지 못했어요</p>
      <DispatchRecheck error={state.status === "error" ? state.error : undefined} onRetry={home.retry} /></div>}
    {children}
  </div>;
}

/** 저절로 나갈 발주. 나가는 시각마다 한 줄이고, 시각을 다 알지 못하면 시각 없이 적는다. */
function Automatic({ count, data }: { count: HomeSummary["pendingDispatch"]; data: DispatchPage | null }) {
  const rows = data?.items.filter(row => row.group === "automatic") ?? [];
  if (rows.length !== count.automaticBatchCount) return <div className="all-clear-automatic"><p>발주서 {orders(count.automaticBatchCount!)}장(주문 {orders(count.automaticOrderCount!)}건)은 저절로 나가요</p></div>;
  const times = Object.entries(Object.groupBy(rows, row => row.scheduledAt)).sort(([a], [b]) => Date.parse(a) - Date.parse(b)), day = dayOf(count.date);
  return <div className="all-clear-automatic">{times.map(([at, batches]) => <p key={at}>발주서 {orders(batches!.length)}장(주문 {orders(batches!.reduce((sum, row) => sum + row.includedOrderCount, 0))}건)은 <time dateTime={at}>{dayTime(at, day)}</time>에 저절로 나가요</p>)}</div>;
}
/** 오늘 보낸 발주 기록. 보낸 것이 없으면 통째로 숨긴다. */
function Sent({ data }: { data: DispatchPage }) {
  const rows = data.items.filter(row => row.group === "sent_today").sort(bySent), total = data.pendingDispatch.sentTodayOrderCount, day = dayOf(data.pendingDispatch.date);
  if (!rows.length) return null;
  return <section className="all-clear-sent" aria-labelledby="all-clear-sent-title"><h3 id="all-clear-sent-title">오늘 보낸 발주{total === null ? "" : ` · 주문 ${orders(total)}건`}</h3>
    <ul>{rows.slice(0, recordRows).map(row => <li key={row.id} className="dispatch-sent"><span>{row.supplierName}</span><span>{row.deliveredAt && <time dateTime={row.deliveredAt}>{dayTime(row.deliveredAt, day)}</time>}</span><span>주문 {orders(row.includedOrderCount)}건</span></li>)}</ul>
    {rows.length > recordRows && <p>외 발주서 {orders(rows.length - recordRows)}장</p>}
  </section>;
}
