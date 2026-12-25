"use client";
import "./home-detail.css";
import { useWorkData } from "../work-data.tsx";
import { ConnectionStatus } from "./connection-status.tsx";
import { DetailSheet } from "./detail-sheet.tsx";
import { DispatchSummary } from "./dispatch-summary.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { ProductPanel } from "./product-panel.tsx";
import { ProductSales } from "./product-sales.tsx";
import { RelatedTasks } from "./related-tasks.tsx";
import { useHomeSelection } from "./selection-state.tsx";

/** 홈의 상세 자리. 무엇을 골랐는지에 따라 자리별 부품 하나를 고른다. */
export function HomeDetail() {
  const { home } = useWorkData();
  const { productId, unrelated, blank } = useHomeSelection();
  const { homeFilter: chosen } = useHomeFilter();
  // 홈 요약을 하나도 읽지 못했으면 어느 칸이든 판매처 상태와 판매 현황을 보인다.
  const homeFilter = home.state.status === "error" ? null : chosen;
  const ready = home.state.status === "ready" ? home.state.data : null;
  // 목록을 읽는 동안과, 줄은 있지만 홈 안에서 열 것이 없을 때는 비워 둔다. 판매 현황으로 채우지 않는다(R393).
  if (home.state.status !== "error" && blank) return null;
  return <DetailSheet>
    {ready && <p className="as-of home-as-of">응답 기준 <time dateTime={ready.asOf}>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ready.asOf))}</time></p>}
    {productId ? <ProductPanel productId={productId} />
      : homeFilter === "today_dispatch" ? ready && <DispatchSummary />
        : homeFilter || unrelated ? ready && <RelatedTasks />
          : <><ConnectionStatus /><ProductSales /></>}
  </DetailSheet>;
}
