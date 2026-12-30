"use client";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { HomeSummary } from "../home-api.ts";
import { useWorkData } from "../work-data.tsx";
import { useTaskCheck, type TaskCheck } from "./product-tasks.ts";

export type TaskEvidence = { check: TaskCheck | null; failed: boolean; request: () => void };
const TaskEvidenceContext = createContext<(TaskEvidence & { remember: (check: TaskCheck) => void }) | null>(null);

/** 보던 할 일의 부재·재등장은 홈 전체의 근거가 필요하다. 필요해진 기준만 읽고 여러 소비자가 같은 결과를 쓴다. */
export function TaskEvidenceProvider({ children }: { children: ReactNode }) {
  const { home } = useWorkData();
  const basis = home.state.status === "ready" ? home.state.data : null;
  const [requested, setRequested] = useState<HomeSummary | null>(null);
  const [legacy, setLegacy] = useState<{ basis: HomeSummary; check: TaskCheck } | null>(null);
  const cached = legacy?.basis === basis ? legacy.check : null;
  const request = useCallback(() => { if (basis) setRequested(basis); }, [basis]);
  const remember = useCallback((check: TaskCheck) => { if (basis) setLegacy({ basis, check }); }, [basis]);
  const { check, failed } = useTaskCheck(null, null, basis !== null && requested === basis && cached === null);
  const value = useMemo(() => ({ check: cached ?? check, failed, request, remember }), [cached, check, failed, request, remember]);
  return <TaskEvidenceContext.Provider value={value}>{children}</TaskEvidenceContext.Provider>;
}

export function useTaskEvidence() {
  const evidence = useContext(TaskEvidenceContext);
  if (!evidence) throw new Error("전체 할 일 확인 상태가 필요합니다.");
  return evidence;
}
