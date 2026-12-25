"use client";
import "./home-detail.css";
import { useWorkData } from "../work-data.tsx";
import { ConnectionStatus } from "./connection-status.tsx";
import { DetailSheet } from "./detail-sheet.tsx";
import { DispatchSummary } from "./dispatch-summary.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { useDispatchState, useStacked } from "./dispatch-state.tsx";
import { ProductDispatch } from "./product-dispatch.tsx";
import { ProductPanel } from "./product-panel.tsx";
import { ProductSales } from "./product-sales.tsx";
import { RelatedTasks } from "./related-tasks.tsx";
import { useHomeSelection } from "./selection-state.tsx";

/** 홈의 상세 자리. 무엇을 골랐는지에 따라 자리별 부품 하나를 고른다. */
export function HomeDetail() {
  const { home } = useWorkData();
  const { productId, unrelated } = useHomeSelection();
  const { batchId, confirmed } = useDispatchState();
  const stacked = useStacked();
  const { homeFilter: chosen } = useHomeFilter();
  // 홈 요약을 하나도 읽지 못했으면 어느 칸이든 판매처 상태와 판매 현황을 보인다. 앞서 읽은 발주 요약은 다시 읽지 못해도 남긴다(R384).
  const error = home.state.status === "error" ? home.state.error : null;
  const unread = error !== null && !(error.retryable && confirmed);
  const homeFilter = error ? null : chosen;
  const dispatch = chosen === "today_dispatch" && (!unread || productId !== null);
  const ready = home.state.status === "ready" ? home.state.data : null;
  return <DetailSheet>
    {ready && !dispatch && !batchId && <p className="as-of home-as-of">응답 기준 <time dateTime={ready.asOf}>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ready.asOf))}</time></p>}
    {dispatch ? productId ? <ProductDispatch key={productId} productId={productId} /> : !stacked && <DispatchSummary />
      : productId ? <ProductPanel productId={productId} />
        : batchId && !unread ? <DispatchSummary />
          : homeFilter ? ready && <RelatedTasks />
            : <><ConnectionStatus />{unrelated ? ready && <RelatedTasks /> : <ProductSales />}</>}
  </DetailSheet>;
}
