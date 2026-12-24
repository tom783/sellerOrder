"use client";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ReadFailure, type HomeFilter } from "./api.ts";
import { workHref } from "./navigation.ts";
import { MetricHeader } from "./metric-header.tsx";
import { ReadStatus } from "./read-status.tsx";
import { useWorkData } from "./work-data.tsx";
import { ProductDetail } from "./product-detail.tsx";
import { HomeProductDispatch } from "./home-product-dispatch.tsx";
import { homeMetrics } from "./home-api.ts";
import { HomeDispatches, HomeProductSales, HomeTasks } from "./home-reads.tsx";

export function DashboardHeader() {
  const search = useSearchParams();
  const productId = search.get("product");
  const { dashboard: { state, retry }, home, unknownTaskSnapshot, homeFilter, setHomeFilter, homeTaskScope } = useWorkData();
  const title = productId ? <h2>지금 할 일</h2> : <h1>지금 할 일</h1>;
  const unsupported = home.state.status === "error" && home.state.error.code === "NOT_FOUND";
  const failedTasks = home.state.status === "ready" && (home.state.data.taskCheckState === "failed" || unknownTaskSnapshot === home.state.data.snapshot);
  const filters: (HomeFilter | null)[] = [null, "urgent", "today_dispatch", "remaining_todos"];
  const metrics = home.state.status === "ready" ? homeMetrics(home.state.data).map((metric, index) => failedTasks && index !== 2 ? { ...metric, value: null, status: "error" as const, note: undefined } : metric)
    : ["전체 할 일", "먼저 확인할 일", "보낼 발주", "남은 할 일"].map((label, index) => ({ label, value: null, unit: index === 2 ? "장" : "건", status: unsupported ? "unsupported" as const : home.state.status === "ready" ? "loading" as const : home.state.status }));
  return <><header className="home-heading">{title}
    {home.state.status === "ready" && <p className="as-of">응답 기준 <time dateTime={home.state.data.asOf}>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(home.state.data.asOf))}</time></p>}
    </header>
    <div className="metric-grid" aria-busy={home.state.status === "loading"}>{metrics.map((metric, index) => <MetricHeader key={metric.label} {...metric} urgent={index === 1} selected={homeFilter === filters[index]} disabled={home.state.status !== "ready"} onSelect={() => setHomeFilter(homeFilter === filters[index] ? null : filters[index]!)} />)}</div>
    {home.state.status !== "ready" && <ReadStatus label="지금 할 일" error={unsupported ? new ReadFailure("홈 숫자 거르기를 아직 지원하지 않습니다.", false) : home.state.status === "error" ? home.state.error : undefined} onRetry={unsupported ? undefined : home.retry} />}
    {productId ? <section className="home-product-detail" aria-label="선택한 제품">
      <div className="home-selection"><p>선택한 제품</p><Link href={workHref("/", new URLSearchParams(search), null)} scroll={false}>선택 풀기</Link></div>
      {homeFilter === "today_dispatch" ? <HomeProductDispatch productId={productId} /> : <ProductDetail productId={productId} />}
    </section> : <>{!homeFilter && (state.status === "ready" ? <section className="connection-status" aria-labelledby="connection-status-title"><h2 id="connection-status-title">판매처 상태</h2>
      {state.data.connections.length === 0 ? <p>연결된 판매처가 없습니다.</p> : <ul>{state.data.connections.map(connection => <li key={connection.id}><strong>{connection.name}</strong><span>{connection.state}</span><span>마지막 수집 {connection.lastSuccessAt ? <time dateTime={connection.lastSuccessAt}>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(new Date(connection.lastSuccessAt))}</time> : "기록 없음"}</span></li>)}</ul>}
      <Link href={workHref("/settings/connections", new URLSearchParams(search), search.get("product"))}>판매처 연결</Link>
    </section> : <ReadStatus label="판매처 상태" error={state.status === "error" ? state.error : undefined} onRetry={retry} />)}{homeFilter || homeTaskScope === "unrelated" ? home.state.status === "ready" && (homeFilter === "today_dispatch" ? <HomeDispatches /> : <HomeTasks />) : <HomeProductSales />}</>}
  </>;
}
