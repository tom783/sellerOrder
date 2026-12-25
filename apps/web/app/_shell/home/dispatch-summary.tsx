"use client";
import "./dispatch-summary.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ReadFailure } from "../api.ts";
import { homeDispatchPageSchema, sameHomeSnapshot, samePendingDispatch } from "../home-api.ts";
import { workHref } from "../navigation.ts";
import { observationLabel } from "../read-format.tsx";
import { ReadStatus } from "../read-status.tsx";
import { usePagedRead } from "../use-paged-read.ts";
import { useWorkData } from "../work-data.tsx";
import { CheckStatus } from "./check-status.tsx";

/** 발주 요약(T277-232). */
export function DispatchSummary() {
  const { home } = useWorkData();
  const search = useSearchParams();
  const read = usePagedRead(home.state.status === "ready" ? `/v1/home/dispatches?${new URLSearchParams({ homeSnapshot: home.state.data.snapshot })}` : null, homeDispatchPageSchema, (a, b) => sameHomeSnapshot(a, b) && samePendingDispatch(a.pendingDispatch, b.pendingDispatch), home.retry);
  if (read.state.status !== "ready") return <section className="home-dispatches"><h2>보낼 발주</h2><ReadStatus label="보낼 발주" error={read.state.status === "error" ? read.state.error : undefined} onRetry={home.retry} /></section>;
  const data = read.state.data;
  if (home.state.status !== "ready" || data.snapshot !== home.state.data.snapshot || data.asOf !== home.state.data.asOf || !samePendingDispatch(data.pendingDispatch, home.state.data.pendingDispatch)) return <ReadStatus label="보낼 발주" error={new ReadFailure("관련 목록의 조회 기준을 확인하지 못했습니다.", true)} onRetry={home.retry} />;
  if (data.coverage !== "complete" && data.items.length === 0) return <section className="home-dispatches"><h2>보낼 발주</h2><CheckStatus /></section>;
  return <section className="home-dispatches" aria-labelledby="home-dispatches-title"><h2 id="home-dispatches-title">보낼 발주</h2>
    {data.coverage !== "complete" && <p>일부 발주만 확인했습니다. 전체 수는 확인 중입니다.</p>}
    {data.items.length === 0 && <p role="status">보낼 발주 차수가 없습니다.</p>}
    <ul>{data.items.map(row => <li key={row.id}><h3>{row.supplierName} · <time dateTime={row.scheduledAt}>{observationLabel(row.scheduledAt)}</time></h3>
      <p>{row.group === "sent_today" ? "보냄" : row.group === "automatic" ? "저절로 나갈 발주" : row.group === "future" ? "내일 이후 발주" : row.group === "unknown_route" ? "보내는 방법 확인 중" : "보낼 발주"} · 주문 {row.includedOrderCount}건</p>
      {row.productPreview && <><ul>{row.productPreview.products.map(product => <li key={product.productId}>{product.name} · 주문 {product.orderCount}건</li>)}</ul>{row.productPreview.remainingProductCount > 0 && <p>외 상품 {row.productPreview.remainingProductCount}개 · 주문 {row.productPreview.remainingOrderCount}건</p>}</>}
      <Link href={workHref(`/sales/batches/${encodeURIComponent(row.id)}`, new URLSearchParams(search), null)}>발주 내역</Link></li>)}</ul>
    {data.hasMore && <button type="button" onClick={read.loadMore} disabled={read.pageStatus.loading}>발주 더 보기</button>}
    {read.notice && <p role="status">{read.notice}</p>}
    {read.pageStatus.error && <ReadStatus label="다음 발주" error={read.pageStatus.error} onRetry={read.pageStatus.error.restartList ? home.retry : read.loadMore} />}
  </section>;
}
