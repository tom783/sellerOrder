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
/** confirmed와 seen은 마지막으로 읽은 요약과 목록, nothing은 발주 요약에서 읽은 줄이 하나도 없던 홈 기준이다. */
type State = { open: Record<string, boolean>; confirmed: DispatchPage | null; seen: { query: string; page: IndexPage } | null; nothing: string | null };
const empty: State = { open: {}, confirmed: null, seen: null, nothing: null };
type Store = State & { openBatch: (id: string) => void; setOpen: (key: string, open: boolean) => void; confirm: (page: DispatchPage) => void; remember: (query: string, page: IndexPage) => void; foundNothing: (snapshot: string) => void; returning: RefObject<boolean> };
const DispatchContext = createContext<Store | null>(null);

/** 발주서 한 장을 편 상태. 접어 둔 묶음에 있어도 보이도록 직접 접은 묶음을 처음 상태로 돌린다. */
const opened = (open: State["open"], id: string) => ({ ...Object.fromEntries(Object.entries(open).filter(([, value]) => value)), [id]: true });
/** 발주 요약의 화면 상태(T277-232). 상품이나 다른 칸을 보고 와도 남고 홈을 떠나면 처음으로 돌아간다. 고른 발주서는 selection-state가 주소에서 읽는다. */
export function DispatchStateProvider({ children }: { children: ReactNode }) {
  const home = usePathname() === "/", { batchId } = useHomeSelection();
  const [place, setPlace] = useState<{ home: boolean; batchId: string | null }>({ home, batchId: null });
  const [state, setState] = useState(empty);
  const returning = useRef(false);
  if (place.home !== home || place.batchId !== batchId) {
    setPlace({ home, batchId });
    if (!home) setState(empty);
    else if (batchId !== null) setState(value => ({ ...value, open: opened(value.open, batchId) }));
  }
  const setOpen = useCallback((key: string, open: boolean) => setState(value => ({ ...value, open: { ...value.open, [key]: open } })), []);
  const confirm = useCallback((page: DispatchPage) => setState(value => value.confirmed === page ? value : { ...value, confirmed: page }), []);
  const remember = useCallback((query: string, page: IndexPage) => setState(value => value.seen?.page === page && value.seen.query === query ? value : { ...value, seen: { query, page } }), []);
  const foundNothing = useCallback((snapshot: string) => setState(value => value.nothing === snapshot ? value : { ...value, nothing: snapshot }), []);
  /** 이미 고른 발주서를 접은 뒤 목록에서 다시 눌러도 펴진다. */
  const openBatch = useCallback((id: string) => setState(value => ({ ...value, open: opened(value.open, id) })), []);
  return <DispatchContext.Provider value={{ ...state, openBatch, setOpen, confirm, remember, foundNothing, returning }}>{children}</DispatchContext.Provider>;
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
