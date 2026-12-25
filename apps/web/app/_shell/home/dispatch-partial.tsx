"use client";
import { useWorkData } from "../work-data.tsx";
import { DispatchRecheck } from "./dispatch-recheck.tsx";
import { pendingCheck } from "./dispatch-state.tsx";
import { dayTime } from "./dispatch-time.ts";

/** 발주를 일부만 확인했다는 말(R388·R389). 목록 위에서는 제목으로 쓰고 확인한 시각을 붙인다. */
export function DispatchPartial({ heading = false, asOf }: { heading?: boolean; asOf?: string }) {
  const { home } = useWorkData();
  if (pendingCheck(home.state) === "checking") return <p className="dispatch-partial dispatch-partial-checking" role="status">확인한 발주부터 보여 드려요. 나머지는 확인하고 있어요</p>;
  const Text = heading ? "h2" : "p";
  return <div className="dispatch-partial"><div role="status"><Text>발주를 다 확인하지 못했어요</Text></div><DispatchRecheck onRetry={home.retry} />
    {asOf && <p className="dispatch-partial-time">{dayTime(asOf)}에 확인</p>}</div>;
}
