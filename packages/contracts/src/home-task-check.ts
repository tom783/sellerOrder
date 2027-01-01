type Count = { value: number | null; state: "known" | "uncollected"; stale: boolean };
type Counts = { urgent: Count; remainingTodos: Count };
type TaskCheck = Counts & { taskCheckState?: "complete" | "checking" | "failed" };

/** R439. 확인 시점이 지난 전역 0건은 현재 할 일이 없다는 뜻이 아니다. */
export function staleHomeTaskZero({ urgent, remainingTodos }: Counts): boolean {
  return urgent.value === 0 && remainingTodos.value === 0 && (urgent.stale || remainingTodos.stale);
}

export function homeTaskCheck(counts: TaskCheck, unknownTasks = false): "known" | "checking" | "failed" {
  if (unknownTasks || counts.taskCheckState === "failed" || staleHomeTaskZero(counts)) return "failed";
  return counts.urgent.state === "known" ? "known" : "checking";
}
