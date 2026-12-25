"use client";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

/**
 * 목록이 웹이 모르는 종류의 할 일을 받았는지. 받았으면 요약 띠와 메뉴의 할 일 수를 "확인 못 함"으로 바꾼다.
 * 메뉴는 홈을 떠난 뒤 새 기준으로 요약을 읽으므로, 다음 기준의 목록에서 모르는 종류가 없는 것을 볼 때까지 남긴다.
 */
const TaskCheckContext = createContext<{ unknownTasks: boolean; reportTasks: (snapshot: string, unknown: boolean) => void } | null>(null);
export function HomeTaskCheckProvider({ children }: { children: ReactNode }) {
  const [unknownSnapshot, setUnknownSnapshot] = useState<string | null>(null);
  const reportTasks = useCallback((snapshot: string, unknown: boolean) => setUnknownSnapshot(previous => unknown ? snapshot : previous === snapshot ? previous : null), []);
  return <TaskCheckContext.Provider value={{ unknownTasks: unknownSnapshot !== null, reportTasks }}>{children}</TaskCheckContext.Provider>;
}
export function useHomeTaskCheck() {
  const context = useContext(TaskCheckContext);
  if (!context) throw new Error("할 일 확인 상태가 필요합니다.");
  return context;
}
