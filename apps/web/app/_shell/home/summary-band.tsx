"use client";
import "./summary-band.css";
import { homeMetrics, unreadMetrics } from "../home-api.ts";
import { useWorkData } from "../work-data.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { MetricHeader } from "./metric-header.tsx";
import { useHomeTaskCheck } from "./task-check.tsx";

/** 요약 띠. 늘 한 칸이 골라져 있고, 누른 칸으로 가운데 목록과 오른쪽을 함께 거른다. */
export function SummaryBand() {
  const { home: { state } } = useWorkData();
  const { homeFilter, setHomeFilter } = useHomeFilter();
  const { unknownTasks } = useHomeTaskCheck();
  const metrics = state.status === "ready" ? homeMetrics(state.data, unknownTasks) : unreadMetrics(state.status === "loading" ? "checking" : "failed");
  // 할 일 세 칸은 확인하지 못했어도 누를 수 있다. 막으면 보낼 발주를 본 뒤 돌아올 길이 없다(SPEC SCR-01).
  return <div className="metric-grid" aria-busy={state.status === "loading"}>{metrics.map(({ filter, ...metric }) =>
    <MetricHeader key={metric.label} {...metric} selected={homeFilter === filter} disabled={filter === "today_dispatch" && metric.status !== "known"} onSelect={() => setHomeFilter(filter)} />)}</div>;
}
