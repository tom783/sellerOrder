"use client";
import { createContext, useContext, useState, type ReactNode } from "react";

/** 목록이 모르는 종류의 할 일을 받은 홈 기준. 요약 띠가 같은 기준의 수를 "확인 못 함"으로 바꾼다. */
const TaskCheckContext = createContext<{ unknownTaskSnapshot: string | null; setUnknownTaskSnapshot: (snapshot: string) => void } | null>(null);
export function HomeTaskCheckProvider({ children }: { children: ReactNode }) {
  const [unknownTaskSnapshot, setUnknownTaskSnapshot] = useState<string | null>(null);
  return <TaskCheckContext.Provider value={{ unknownTaskSnapshot, setUnknownTaskSnapshot }}>{children}</TaskCheckContext.Provider>;
}
export function useHomeTaskCheck() {
  const context = useContext(TaskCheckContext);
  if (!context) throw new Error("할 일 확인 상태가 필요합니다.");
  return context;
}
