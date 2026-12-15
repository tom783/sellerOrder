"use client";
import { useSearchParams } from "next/navigation";
import { dashboardSchema, headerMetrics } from "./api.ts";
import { MetricHeader } from "./metric-header.tsx";
import { ReadStatus } from "./read-status.tsx";
import { useApiRead } from "./use-api-read.ts";

export function DashboardHeader() {
  const search = useSearchParams();
  const period = new URLSearchParams();
  for (const name of ["from", "to"]) if (search.get(name)) period.set(name, search.get(name)!);
  const { state, retry } = useApiRead(`/v1/dashboard?${period}`, dashboardSchema);
  if (state.status !== "ready") return <ReadStatus label="지금 할 일" error={state.status === "error" ? state.error : undefined} onRetry={retry} />;
  return <><div className="metric-grid">{headerMetrics(state.data).map(metric => <MetricHeader key={metric.label} {...metric} />)}</div>
    <p className="as-of">마지막 확인 <time dateTime={state.data.asOf}>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(state.data.asOf))}</time></p>
  </>;
}
