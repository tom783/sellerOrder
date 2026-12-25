"use client";
import Link from "next/link";
import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import type { z } from "zod";
import { ReadFailure } from "./api.ts";
import { homeDispatchPageSchema, homeFilters, homeProductSalesPageSchema, homeTaskPageSchema, sameHomeSnapshot, samePendingDispatch } from "./home-api.ts";
import { workHref } from "./navigation.ts";
import { observationLabel, periodLabel } from "./read-format.tsx";
import { ReadStatus } from "./read-status.tsx";
import { usePagedRead } from "./use-paged-read.ts";
import { useWorkData } from "./work-data.tsx";

const money = (value: { amount: number } | null) => value === null ? "정보 없음" : `${value.amount.toLocaleString("ko-KR")}원`;
const coverageLabel = { complete: "확인된 자료", partial: "일부 자료만 확인", uncollected: "판매 자료 확인 전" };
/** DEC-045: 화면의 종류 이름은 "연결"이다. API와 DB의 값은 그대로 두고 보일 때만 바꾼다. */
const categoryLabel = (category: string) => category === "연결·실행기" ? "연결" : category;
type Revenue = z.infer<typeof homeProductSalesPageSchema>["totals"];
function RevenueCells({ revenue }: { revenue: Revenue }) {
  return <><td>{money(revenue?.salesAmount ?? null)}{revenue && revenue.unknownAmountCount > 0 && <small>미확인 {revenue.unknownAmountCount}건 제외</small>}{revenue && (revenue.cancelCount > 0 || revenue.returnCount > 0) && <small>취소 {revenue.cancelCount}건 · 반품 {revenue.returnCount}건</small>}</td>
    <td>{money(revenue?.salesLessSupplyCost ?? null)}{revenue && revenue.missingCostSaleCount > 0 && <small>공급가 모름 {revenue.missingCostSaleCount}건</small>}</td></>;
}
export function HomeProductSales() {
  const search = useSearchParams();
  const query = new URLSearchParams();
  for (const name of ["from", "to"]) if (search.get(name)) query.set(name, search.get(name)!);
  // Right-hand population deliberately has no q, product, channel or homeFilter.
  const read = usePagedRead(`/v1/home/product-sales?${query}`, homeProductSalesPageSchema, (a, b) => sameHomeSnapshot(a, b) && JSON.stringify([a.period, a.totals, a.productCount, a.workSort, a.sort, a.coverage]) === JSON.stringify([b.period, b.totals, b.productCount, b.workSort, b.sort, b.coverage]));
  if (read.state.status !== "ready") return <section className="home-sales"><h2>상품별 판매 현황</h2><ReadStatus label="상품별 판매 현황" error={read.state.status === "error" ? read.state.error : undefined} onRetry={read.retry} /></section>;
  const data = read.state.data;
  return <section className="home-sales" aria-labelledby="home-sales-title"><h2 id="home-sales-title">상품별 판매 현황</h2>
    <p>{periodLabel(data.period)} · {coverageLabel[data.coverage]} · {data.productCount.state === "known" ? `전체 상품 ${data.productCount.value}개` : "전체 상품 수 확인 중"}</p>
    <p>판매 금액 − 공급가 · 수수료·배송비 빼기 전</p>
    <table><thead><tr><th scope="col">상품</th><th scope="col">판매 금액</th><th scope="col">판매 금액 − 공급가</th></tr></thead>
      <tbody>{data.items.map(row => <tr key={row.productId}><th scope="row"><Link href={workHref("/", new URLSearchParams(search), row.productId)} scroll={false}>{row.productName}</Link>
        {(row.coverage !== "complete" || row.revenue?.stale) && <small>{coverageLabel[row.coverage]}{row.revenue?.stale ? " · 최근 정보 확인 필요" : ""}</small>}
        {(row.coverage !== "complete" || row.revenue?.stale) && <small>마지막 확인 {row.lastCheckedAt ? <time dateTime={row.lastCheckedAt}>{observationLabel(row.lastCheckedAt)}</time> : "기록 없음"}</small>}
      </th><RevenueCells revenue={row.revenue} /></tr>)}</tbody>
      <tfoot><tr><th scope="row">전체 상품 합계</th><RevenueCells revenue={data.totals} /></tr></tfoot>
    </table>
    {data.items.length === 0 && <p role="status">{data.productCount.state === "known" && data.productCount.value === 0 ? "이 조회 기준에 상품이 없습니다." : "확인된 상품이 없습니다."}</p>}
    <p className="as-of">집계 기준 <time dateTime={data.asOf}>{observationLabel(data.asOf)}</time>{data.totals?.stale ? " · 최근 정보 확인 필요" : ""}</p>
    {data.hasMore && <button type="button" onClick={read.loadMore} disabled={read.pageStatus.loading}>판매 현황 더 보기</button>}
    {read.notice && <p role="status">{read.notice}</p>}
    {read.pageStatus.error && <ReadStatus label="다음 판매 현황" error={read.pageStatus.error} onRetry={read.pageStatus.error.restartList ? read.retry : read.loadMore} />}
  </section>;
}

export function HomeTasks() {
  const { home, homeFilter, homeTaskScope, setHomeTaskScope, setConnectionSnapshot, setUnknownTaskSnapshot } = useWorkData();
  const search = useSearchParams();
  const filter = homeFilter === "urgent" ? "urgent" : homeFilter === "remaining_todos" ? "remaining_todos" : "all";
  const query = new URLSearchParams({ scope: homeTaskScope });
  if (filter !== "all") query.set("filter", filter);
  if (home.state.status === "ready") query.set("homeSnapshot", home.state.data.snapshot);
  const read = usePagedRead(home.state.status === "ready" ? `/v1/home/tasks?${query}` : null, homeTaskPageSchema, (a, b) => sameHomeSnapshot(a, b) && a.filter === b.filter && a.scope === b.scope && a.category === b.category && JSON.stringify(a.total) === JSON.stringify(b.total), home.retry);
  const unknownSnapshot = read.state.status === "ready" && read.state.data.items.some(row => row.unsupported) ? read.state.data.snapshot : null;
  useEffect(() => { if (unknownSnapshot) setUnknownTaskSnapshot(unknownSnapshot); }, [unknownSnapshot, setUnknownTaskSnapshot]);
  const label = homeTaskScope === "unrelated" ? "상품과 무관한 할 일" : homeFilters.find(value => value.value === filter)?.label ?? "전체 할 일";
  if (read.state.status !== "ready") return <section className="home-task-list"><h2>{label}</h2><ReadStatus label={label} error={read.state.status === "error" ? read.state.error : undefined} onRetry={home.retry} /></section>;
  const data = read.state.data;
  const expected = home.state.status === "ready" ? homeTaskScope === "unrelated" ? filter === "urgent" ? home.state.data.unrelatedUrgent : home.state.data.unrelatedRemaining : filter === "urgent" ? home.state.data.urgent : home.state.data.remainingTodos : undefined;
  const allValue = home.state.status === "ready" && filter === "all" ? (homeTaskScope === "unrelated" ? [home.state.data.unrelatedUrgent, home.state.data.unrelatedRemaining] : [home.state.data.urgent, home.state.data.remainingTodos]) : null;
  const sameTotal = allValue ? allValue.some(value => value.value === null) ? data.total.state === "uncollected" : data.total.value === allValue[0]!.value! + allValue[1]!.value! : JSON.stringify(data.total) === JSON.stringify(expected);
  if (home.state.status !== "ready" || data.snapshot !== home.state.data.snapshot || data.asOf !== home.state.data.asOf || data.filter !== filter || data.scope !== homeTaskScope || data.category !== null || !sameTotal) return <ReadStatus label={label} error={new ReadFailure("관련 목록의 조회 기준을 확인하지 못했습니다.", true)} onRetry={home.retry} />;
  const supported = data.items.filter(row => !row.unsupported);
  const incomplete = data.coverage !== "complete" || supported.length !== data.items.length;
  const href = (row: typeof supported[number]) => {
    if (row.target.kind === "connection") return workHref("/settings/connections", new URLSearchParams(search), null);
    if (row.target.kind === "device") return workHref("/settings/devices", new URLSearchParams(search), null);
    if (row.relation === "unlinked_sale") return workHref("/products/mapping", new URLSearchParams(search), null);
    if (row.products[0]) return workHref("/", new URLSearchParams(search), row.products[0].productId);
    return workHref(row.category === "클레임" ? "/sales/claims" : row.category === "송장" ? "/sales/orders" : "/sales/exceptions", new URLSearchParams(search), null);
  };
  return <section className="home-task-list" aria-labelledby="home-tasks-title"><div className="home-list-heading"><h2 id="home-tasks-title">{label} {!incomplete && data.total.state === "known" ? `${data.total.value}건` : "확인하지 못함"}</h2>
    {homeTaskScope === "unrelated" && <button type="button" onClick={() => setHomeTaskScope("all")}>전체 할 일 보기</button>}</div>
    {incomplete && <p role="status">할 일을 다 확인하지 못했어요. <button type="button" onClick={home.retry}>다시 확인하기</button></p>}
    {supported.length === 0 && <p role="status">{!incomplete ? "조건에 맞는 할 일이 없습니다." : "확인된 할 일이 없습니다."}</p>}
    <ul>{supported.map(row => <li key={row.id}><div><strong>{row.products.length ? row.products.map(product => `${product.productName}${product.optionName ? ` · ${product.optionName}` : ""}`).join(" / ") : row.relation === "unlinked_sale" ? "연결 필요" : "상품과 무관한 할 일"}</strong>
      <p>{categoryLabel(row.category)} · {row.state}{row.dueAt ? <> · <time dateTime={row.dueAt}>{observationLabel(row.dueAt)}</time>까지</> : ""}</p></div><p>{row.reason}</p>
      <Link href={href(row)} scroll={false} onClick={() => { if (row.relation === "unlinked_sale") setConnectionSnapshot(home.state.status === "ready" ? home.state.data.connectionSummary.snapshot : undefined); }}>관련 업무</Link></li>)}</ul>
    {data.hasMore && <button type="button" onClick={read.loadMore} disabled={read.pageStatus.loading}>할 일 더 보기</button>}
    {read.notice && <p role="status">{read.notice}</p>}
    {read.pageStatus.error && <ReadStatus label="다음 할 일" error={read.pageStatus.error} onRetry={read.pageStatus.error.restartList ? home.retry : read.loadMore} />}
  </section>;
}

export function HomeDispatches() {
  const { home } = useWorkData();
  const search = useSearchParams();
  const read = usePagedRead(home.state.status === "ready" ? `/v1/home/dispatches?${new URLSearchParams({ homeSnapshot: home.state.data.snapshot })}` : null, homeDispatchPageSchema, (a, b) => sameHomeSnapshot(a, b) && samePendingDispatch(a.pendingDispatch, b.pendingDispatch), home.retry);
  if (read.state.status !== "ready") return <section className="home-dispatches"><h2>보낼 발주</h2><ReadStatus label="보낼 발주" error={read.state.status === "error" ? read.state.error : undefined} onRetry={home.retry} /></section>;
  const data = read.state.data;
  if (home.state.status !== "ready" || data.snapshot !== home.state.data.snapshot || data.asOf !== home.state.data.asOf || !samePendingDispatch(data.pendingDispatch, home.state.data.pendingDispatch)) return <ReadStatus label="보낼 발주" error={new ReadFailure("관련 목록의 조회 기준을 확인하지 못했습니다.", true)} onRetry={home.retry} />;
  return <section className="home-dispatches" aria-labelledby="home-dispatches-title"><h2 id="home-dispatches-title">보낼 발주</h2>
    {data.coverage !== "complete" && <p>일부 발주만 확인했습니다. 전체 수는 확인 중입니다.</p>}
    {data.items.length === 0 && <p role="status">{data.coverage === "complete" ? "보낼 발주 차수가 없습니다." : "확인된 발주 차수가 없습니다."}</p>}
    <ul>{data.items.map(row => <li key={row.id}><h3>{row.supplierName} · <time dateTime={row.scheduledAt}>{observationLabel(row.scheduledAt)}</time></h3>
      <p>{row.group === "sent_today" ? "보냄" : row.group === "automatic" ? "저절로 나갈 발주" : row.group === "future" ? "내일 이후 발주" : row.group === "unknown_route" ? "보내는 방법 확인 중" : "보낼 발주"} · 주문 {row.includedOrderCount}건</p>
      {row.productPreview && <><ul>{row.productPreview.products.map(product => <li key={product.productId}>{product.name} · 주문 {product.orderCount}건</li>)}</ul>{row.productPreview.remainingProductCount > 0 && <p>외 상품 {row.productPreview.remainingProductCount}개 · 주문 {row.productPreview.remainingOrderCount}건</p>}</>}
      <Link href={workHref(`/sales/batches/${encodeURIComponent(row.id)}`, new URLSearchParams(search), null)}>발주 내역</Link></li>)}</ul>
    {data.hasMore && <button type="button" onClick={read.loadMore} disabled={read.pageStatus.loading}>발주 더 보기</button>}
    {read.notice && <p role="status">{read.notice}</p>}
    {read.pageStatus.error && <ReadStatus label="다음 발주" error={read.pageStatus.error} onRetry={read.pageStatus.error.restartList ? home.retry : read.loadMore} />}
  </section>;
}
