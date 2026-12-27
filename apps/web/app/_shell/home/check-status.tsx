"use client";
import { Button } from "../controls/button.tsx";
import { homeMetrics } from "../home-api.ts";
import { ReadStatus } from "../read-status.tsx";
import { useWorkData } from "../work-data.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { recheckCopy } from "./recheck-copy.ts";
import { useHomeTaskCheck } from "./task-check.tsx";

/** 고른 칸을 확인하지 못했는데 보일 줄이 하나도 없을 때. 없다고 말하지 않고 확인 중이거나 확인하지 못했다고 적는다. */
export function CheckStatus() {
  const { home } = useWorkData();
  const { homeFilter } = useHomeFilter();
  const { unknownTasks } = useHomeTaskCheck();
  if (home.state.status !== "ready") return null;
  const { label, status } = homeMetrics(home.state.data, unknownTasks).find(metric => metric.filter === homeFilter)!;
  if (status === "checking") return <ReadStatus label={label} />;
  return <div className="read-status" role="alert"><p>{homeFilter === "today_dispatch" ? "보낼 발주를 확인하지 못했어요" : "할 일을 다 확인하지 못했어요"}</p><Button aria-label={recheckCopy.name(homeFilter === "today_dispatch" ? "dispatch" : "tasks")} onClick={home.retry}>{recheckCopy.button}</Button></div>;
}
