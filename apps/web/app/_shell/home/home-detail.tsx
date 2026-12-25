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
  const { homeFilter } = useHomeFilter();
  const { productId, unrelated } = useHomeSelection();
  const { batchId } = useDispatchState();
  const stacked = useStacked();
  const dispatch = homeFilter === "today_dispatch";
  const ready = home.state.status === "ready" ? home.state.data : null;
  return <DetailSheet>
    {ready && !dispatch && !batchId && <p className="as-of home-as-of">응답 기준 <time dateTime={ready.asOf}>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ready.asOf))}</time></p>}
    {dispatch ? productId ? <ProductDispatch key={productId} productId={productId} /> : !stacked && <DispatchSummary />
      : productId ? <ProductPanel productId={productId} />
        : batchId ? <DispatchSummary />
          : homeFilter ? ready && <RelatedTasks />
            : <><ConnectionStatus />{unrelated ? ready && <RelatedTasks /> : <ProductSales />}</>}
  </DetailSheet>;
}
