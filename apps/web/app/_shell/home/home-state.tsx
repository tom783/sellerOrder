"use client";
import type { ReactNode } from "react";
import { HomeSelectionProvider } from "./selection-state.tsx";
import { HomeTaskCheckProvider } from "./task-check.tsx";

/** 홈 상태는 자리마다 다른 파일에 둔다: 고른 칸 filter-state, 고른 줄 selection-state, 확인 상태 task-check. */
export function HomeStateProvider({ children }: { children: ReactNode }) {
  return <HomeTaskCheckProvider><HomeSelectionProvider>{children}</HomeSelectionProvider></HomeTaskCheckProvider>;
}
