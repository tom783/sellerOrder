"use client";
import { useWorkData } from "../work-data.tsx";
import { DispatchRecheck } from "./dispatch-recheck.tsx";
import { pendingCheck } from "./dispatch-state.tsx";
import { dayTime } from "./dispatch-time.ts";
import { useHomeTaskCheck } from "./task-check.tsx";

/** 발주를 일부만 확인했다는 말(R388·R389). 목록 위에서는 제목으로 쓰고 확인한 시각을 붙인다. */
export function DispatchPartial({ heading = false, asOf }: { heading?: boolean; asOf?: string }) {
  const { home } = useWorkData(), { listNews } = useHomeTaskCheck();
  if (pendingCheck(home.state) === "checking") return <p className="dispatch-partial dispatch-partial-checking" role="status">확인한 발주부터 보여 드려요. 나머지는 확인하고 있어요</p>;
  // 목록이 같은 말을 알렸으면 여기서는 보이기만 한다.
  const Text = heading ? "h2" : "p", live = heading || listNews === "quiet";
  return <div className="dispatch-partial"><div key={String(live)} role={live ? "status" : undefined}><Text>발주를 다 확인하지 못했어요</Text></div><DispatchRecheck target="dispatch" onRetry={home.retry} />
    {asOf && <p className="dispatch-partial-time">{dayTime(asOf)}에 확인</p>}</div>;
}
