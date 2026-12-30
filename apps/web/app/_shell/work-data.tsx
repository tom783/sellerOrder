"use client";
import { createContext, useContext, useEffect } from "react";
import type { HeaderDashboard } from "./api.ts";
import type { ReadState } from "./use-api-read.ts";
import type { HomeSummary } from "./home-api.ts";
import type { SalesRead } from "./home/sales-read.ts";

/** 여러 자리가 함께 쓰는 읽기와 적용된 검색어. 홈 안에서만 쓰는 상태는 home/의 자리별 파일에 둔다. */
export const WorkDataContext = createContext<{
  /** 판매처 상태와 판매 현황. 홈을 다시 읽으면 둘도 새로 읽고, retry는 그 자리만 다시 읽는다(R414). */
  dashboard: { state: ReadState<HeaderDashboard>; retry: () => void };
  sales: SalesRead;
  productQuery: string; setProductQuery: (value: string) => void;
  connectionSnapshot?: string; setConnectionSnapshot: (value: string | undefined) => void;
  settleBodyRead: () => void;
  /** retry는 판매자가 누른 다시 확인이고, expire는 홈 기준이 만료됐을 때 저절로 한 번만 다시 읽는다(home-restart). */
  home: { state: ReadState<HomeSummary>; /** 홈을 읽은 회차. */ round: number; retry: () => void; expire: (code?: string) => boolean; notice: string };
} | null>(null);
export function useWorkData() {
  const context = useContext(WorkDataContext);
  if (!context) throw new Error("공통 작업 화면이 필요합니다.");
  return context;
}

/** 결과나 오류를 본문에 반영한 뒤 공용 목록이 읽기를 시작할 수 있다. */
export function useReportWorkBody(status: ReadState<unknown>["status"]) {
  const { settleBodyRead } = useWorkData();
  useEffect(() => {
    if (status !== "loading") settleBodyRead();
  }, [settleBodyRead, status]);
}
