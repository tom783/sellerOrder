"use client";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { headerMetrics } from "./api.ts";
import { workHref } from "./navigation.ts";
import { MetricHeader } from "./metric-header.tsx";
import { ReadStatus } from "./read-status.tsx";
import { useWorkData } from "./work-data.tsx";
import { ProductDetail } from "./product-detail.tsx";

export function DashboardHeader() {
  const search = useSearchParams();
  const productId = search.get("product");
  const { dashboard: { state, retry } } = useWorkData();
  const title = productId ? <h2>지금 할 일</h2> : <h1>지금 할 일</h1>;
  const metrics = state.status === "ready" ? headerMetrics(state.data) : headerMetrics().map(metric => ({ ...metric, status: state.status }));
  return <><header className="home-heading">{title}
    {state.status === "ready" && <p className="as-of">응답 기준 <time dateTime={state.data.asOf}>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(state.data.asOf))}</time></p>}
    </header>
    <div className="metric-grid" aria-busy={state.status === "loading"}>{metrics.map((metric, index) => <MetricHeader key={metric.label} {...metric} urgent={index === 0} />)}</div>
    {state.status !== "ready" && <ReadStatus label="지금 할 일" error={state.status === "error" ? state.error : undefined} onRetry={retry} />}
    {productId ? <section className="home-product-detail" aria-label="선택한 제품">
      <div className="home-selection"><p>선택한 제품</p><Link href={workHref("/", new URLSearchParams(search), null)} scroll={false}>선택 풀기</Link></div>
      <ProductDetail productId={productId} />
    </section> : state.status === "ready" && <section className="connection-status" aria-labelledby="connection-status-title"><h2 id="connection-status-title">판매처 상태</h2>
      {state.data.connections.length === 0 ? <p>연결된 판매처가 없습니다.</p> : <ul>{state.data.connections.map(connection => <li key={connection.id}><strong>{connection.name}</strong><span>{connection.state}</span><span>마지막 수집 {connection.lastSuccessAt ? <time dateTime={connection.lastSuccessAt}>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(new Date(connection.lastSuccessAt))}</time> : "기록 없음"}</span></li>)}</ul>}
      <Link href={workHref("/settings/connections", new URLSearchParams(search), search.get("product"))}>판매처 연결</Link>
    </section>}
  </>;
}
