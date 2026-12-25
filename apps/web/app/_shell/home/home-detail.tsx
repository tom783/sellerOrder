"use client";
import { useWorkData } from "../work-data.tsx";
import { DetailSheet } from "./detail-sheet.tsx";
import { DispatchSummary } from "./dispatch-summary.tsx";
import { HomeStatus, StatusSkeleton } from "./home-status.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { useDispatchState, useStacked } from "./dispatch-state.tsx";
import { ProductDispatch } from "./product-dispatch.tsx";
import { ProductPanel } from "./product-panel.tsx";
import { RelatedTasks } from "./related-tasks.tsx";
import { useHomeSelection } from "./selection-state.tsx";
import { TaskPanel } from "./task-panel.tsx";

/** 홈의 상세 자리. 무엇을 골랐는지에 따라 자리별 부품 하나를 고른다. */
export function HomeDetail() {
  const { home } = useWorkData();
  const { productId, batchId, taskKey, unrelated, blank, waiting, listed } = useHomeSelection();
  const { confirmed } = useDispatchState();
  const stacked = useStacked();
  const { homeFilter: chosen } = useHomeFilter();
  // 홈 요약을 하나도 읽지 못했으면 어느 칸이든 판매처 상태와 판매 현황을 이번에 읽은 만큼 보인다. 앞서 읽은 발주 요약은 다시 읽지 못해도 남긴다(R384).
  const error = home.state.status === "error" ? home.state.error : null;
  const unread = error !== null && !(error.retryable && confirmed);
  const homeFilter = error ? null : chosen;
  const dispatch = chosen === "today_dispatch" && (!unread || productId !== null);
  const ready = home.state.status === "ready";
  // 할 일이 있는 날에는 판매 현황을 보이지 않는다(SCR-01). 0건이거나 하나도 확인하지 못했을 때만 보인다.
  const status = <HomeStatus zero={!error && listed === "empty"} />, idle = error !== null || listed === "empty" || listed === "unread";
  // 줄은 있지만 홈 안에서 열 것이 없거나 고른 칸만 비었으면 비워 둔다(R393). 아직 읽는 중이면 빈 줄을 둔다.
  if (!error && blank) return waiting ? <StatusSkeleton /> : null;
  return <DetailSheet>
    {dispatch ? productId ? <ProductDispatch key={productId} productId={productId} /> : !stacked && <DispatchSummary unread={<HomeStatus zero={false} />} />
      : productId ? <ProductPanel productId={productId} />
        : taskKey !== null ? <TaskPanel taskKey={taskKey} />
          : batchId && !unread ? <DispatchSummary />
            : !error && (unrelated || homeFilter && !idle && listed !== "none") ? ready && <RelatedTasks />
              : idle && status}
  </DetailSheet>;
}
