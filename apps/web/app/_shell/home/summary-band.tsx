"use client";
import "./summary-band.css";
import type { HomeFilter } from "../api.ts";
import { homeMetrics } from "../home-api.ts";
import { useWorkData } from "../work-data.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { MetricHeader } from "./metric-header.tsx";
import { useHomeTaskCheck } from "./task-check.tsx";

/** 요약 띠(T277-86). */
export function SummaryBand() {
  const { home } = useWorkData();
  const { homeFilter, setHomeFilter } = useHomeFilter();
  const { unknownTaskSnapshot } = useHomeTaskCheck();
  const unsupported = home.state.status === "error" && home.state.error.code === "NOT_FOUND";
  const failedTasks = home.state.status === "ready" && (home.state.data.taskCheckState === "failed" || unknownTaskSnapshot === home.state.data.snapshot);
  const filters: (HomeFilter | null)[] = [null, "urgent", "today_dispatch", "remaining_todos"];
  const metrics = home.state.status === "ready" ? homeMetrics(home.state.data).map((metric, index) => failedTasks && index !== 2 ? { ...metric, value: null, status: "error" as const, note: undefined } : metric)
    : ["전체 할 일", "먼저 확인할 일", "보낼 발주", "남은 할 일"].map((label, index) => ({ label, value: null, unit: index === 2 ? "장" : "건", status: unsupported ? "unsupported" as const : home.state.status === "ready" ? "loading" as const : home.state.status }));
  return <div className="metric-grid" aria-busy={home.state.status === "loading"}>{metrics.map((metric, index) =>
    <MetricHeader key={metric.label} {...metric} selected={homeFilter === filters[index]} disabled={home.state.status !== "ready"} onSelect={() => setHomeFilter(homeFilter === filters[index] ? null : filters[index]!)} />)}</div>;
}
