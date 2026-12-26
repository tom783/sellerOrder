"use client";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import type { z } from "zod";
import type { IndexPage } from "../api.ts";
import { homeMetrics, unreadMetrics, type HomeSummary, type homeDispatchPageSchema } from "../home-api.ts";
import type { ReadState } from "../use-api-read.ts";
import { useHomeSelection } from "./selection-state.tsx";

export { useStacked } from "./use-stacked.ts";

export type DispatchPage = z.infer<typeof homeDispatchPageSchema>;
export type ExclusionPage = Pick<DispatchPage, "snapshot" | "asOf" | "excludedOrders">;
/** confirmed와 seen은 마지막으로 읽은 요약과 목록, nothing은 발주 요약에서 읽은 줄이 하나도 없던 홈 기준이다. */
type State = { open: Record<string, boolean>; confirmed: DispatchPage | null; confirmedExclusions: ExclusionPage | null; seen: { query: string; page: IndexPage } | null; nothing: string | null };
const empty: State = { open: {}, confirmed: null, confirmedExclusions: null, seen: null, nothing: null };
type Store = State & { unfold: () => void; setOpen: (key: string, open: boolean) => void; confirm: (page: DispatchPage, includeRows: boolean) => void; remember: (query: string, page: IndexPage) => void; foundNothing: (snapshot: string) => void; returning: RefObject<boolean> };
const DispatchContext = createContext<Store | null>(null);

/** 고른 발주서와 그것이 든 묶음은 저절로 펴져 있다. 직접 접었던 것을 잊어 다시 펴지게 한다. */
const unfolded = (open: State["open"]) => Object.fromEntries(Object.entries(open).filter(([, value]) => value));
/** 발주 요약의 화면 상태(T277-232). 상품이나 다른 칸을 보고 와도 남고 홈을 떠나면 처음으로 돌아간다. 고른 발주서는 selection-state가 주소에서 읽는다. */
export function DispatchStateProvider({ children }: { children: ReactNode }) {
  const home = usePathname() === "/", { batchId } = useHomeSelection();
  const [place, setPlace] = useState<{ home: boolean; batchId: string | null }>({ home, batchId: null });
  const [state, setState] = useState(empty);
  const returning = useRef(false);
  if (place.home !== home || place.batchId !== batchId) {
    setPlace({ home, batchId });
    if (!home) setState(empty);
    else if (batchId !== null) setState(value => ({ ...value, open: unfolded(value.open) }));
  }
  const setOpen = useCallback((key: string, open: boolean) => setState(value => ({ ...value, open: { ...value.open, [key]: open } })), []);
  // 발주서 줄을 읽지 못해 예전 줄을 남겨도, 빠진 주문은 이번에 읽은 기준으로 갱신한다(R489).
  const confirm = useCallback((page: DispatchPage, includeRows: boolean) => setState(value => {
    const confirmed = includeRows ? page : value.confirmed;
    return value.confirmed === confirmed && value.confirmedExclusions === page ? value : { ...value, confirmed, confirmedExclusions: page };
  }), []);
  const remember = useCallback((query: string, page: IndexPage) => setState(value => value.seen?.page === page && value.seen.query === query ? value : { ...value, seen: { query, page } }), []);
  const foundNothing = useCallback((snapshot: string) => setState(value => value.nothing === snapshot ? value : { ...value, nothing: snapshot }), []);
  /** 이미 고른 발주서를 접은 뒤 목록에서 다시 눌러도 펴진다. */
  const unfold = useCallback(() => setState(value => ({ ...value, open: unfolded(value.open) })), []);
  return <DispatchContext.Provider value={{ ...state, unfold, setOpen, confirm, remember, foundNothing, returning }}>{children}</DispatchContext.Provider>;
}
export function useDispatchState() {
  const context = useContext(DispatchContext);
  if (!context) throw new Error("발주 요약의 화면 상태가 필요합니다.");
  return context;
}

/**
 * 요약 띠의 보낼 발주 칸과 같은 판정(R385). null이면 다 확인했거나, 로그인·권한처럼 다시 확인해도 소용없는 오류라 그 까닭을 그대로 보인다.
 * "old"는 taskCheckState를 주지 않는 옛 응답이다. 띠처럼 "확인 중"이지만 정말 확인하고 있는지 알 수 없어, 나머지를 확인하고 있다고 말하지 않는다.
 */
export function pendingCheck(home: ReadState<HomeSummary>): "checking" | "failed" | "old" | null {
  if (home.status === "error" && !home.error.retryable) return null;
  const metrics = home.status === "ready" ? homeMetrics(home.data) : unreadMetrics(home.status === "loading" ? "checking" : "failed");
  const { status } = metrics.find(metric => metric.filter === "today_dispatch")!;
  return status === "known" ? null : home.status === "ready" && !home.data.taskCheckState ? "old" : status;
}

const watchOnline = (notify: () => void) => { for (const name of ["online", "offline"]) window.addEventListener(name, notify); return () => { for (const name of ["online", "offline"]) window.removeEventListener(name, notify); }; };
/** 기기의 인터넷이 끊긴 것을 아는지. */
export const useOffline = () => useSyncExternalStore(watchOnline, () => !navigator.onLine, () => false);
