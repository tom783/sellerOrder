"use client";
import { createContext, useContext } from "react";
import type { HeaderDashboard } from "./api.ts";
import type { ReadState } from "./use-api-read.ts";
import type { HomeSummary } from "./home-api.ts";
import type { HomeFilter } from "./api.ts";

export const WorkDataContext = createContext<{
  dashboard: { state: ReadState<HeaderDashboard>; retry: () => void };
  productQuery: string; setProductQuery: (value: string) => void;
  connectionSnapshot?: string; setConnectionSnapshot: (value: string | undefined) => void;
  home: { state: ReadState<HomeSummary>; retry: () => void };
  unknownTaskSnapshot: string | null; setUnknownTaskSnapshot: (snapshot: string) => void;
  homeFilter: HomeFilter | null; setHomeFilter: (value: HomeFilter | null) => void;
  homeTaskScope: "all" | "unrelated"; setHomeTaskScope: (value: "all" | "unrelated") => void;
} | null>(null);
export function useWorkData() {
  const context = useContext(WorkDataContext);
  if (!context) throw new Error("공통 작업 화면이 필요합니다.");
  return context;
}
