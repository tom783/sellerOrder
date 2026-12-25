"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import type { z } from "zod";
import type { IndexPage } from "../api.ts";
import type { HomeSummary, homeDispatchPageSchema } from "../home-api.ts";
import type { ReadState } from "../use-api-read.ts";
import { useHomeFilter } from "./filter-state.ts";
import { useHomeSelection } from "./selection-state.tsx";

export type DispatchPage = z.infer<typeof homeDispatchPageSchema>;
type Place = { home: boolean; homeFilter: string | null; productId: string | null; unrelated: boolean };
type State = { batchId: string | null; open: Record<string, boolean>; confirmed: DispatchPage | null; seen: { query: string; page: IndexPage } | null };
const empty: State = { batchId: null, open: {}, confirmed: null, seen: null };
type Store = State & { selectBatch: (id: string) => void; setOpen: (key: string, open: boolean) => void; confirm: (page: DispatchPage) => void; remember: (query: string, page: IndexPage) => void };
const DispatchContext = createContext<Store | null>(null);

/** 발주 요약의 화면 상태(T277-232). 상품이나 다른 칸을 보고 와도 남고 홈을 떠나면 처음으로 돌아간다. */
export function DispatchStateProvider({ children }: { children: ReactNode }) {
  const home = usePathname() === "/", productId = useSearchParams().get("product");
  const { homeFilter } = useHomeFilter();
  const { unrelated, clearUnrelated } = useHomeSelection();
  const [place, setPlace] = useState<Place>({ home, homeFilter, productId, unrelated });
  const [state, setState] = useState(empty);
  if (place.home !== home || place.homeFilter !== homeFilter || place.productId !== productId || place.unrelated !== unrelated) {
    setPlace({ home, homeFilter, productId, unrelated });
    // 다른 칸·다른 상품·상품과 무관한 할 일을 고르면 목록에서 고른 발주서를 푼다.
    if (!home) setState(empty);
    else if (place.homeFilter !== homeFilter || productId && place.productId !== productId || unrelated && !place.unrelated) setState(value => ({ ...value, batchId: null }));
  }
  const setOpen = useCallback((key: string, open: boolean) => setState(value => ({ ...value, open: { ...value.open, [key]: open } })), []);
  const confirm = useCallback((page: DispatchPage) => setState(value => value.confirmed === page ? value : { ...value, confirmed: page }), []);
  const remember = useCallback((query: string, page: IndexPage) => setState(value => value.seen?.page === page && value.seen.query === query ? value : { ...value, seen: { query, page } }), []);
  const selectBatch = (id: string) => { clearUnrelated(); setState(value => ({ ...value, batchId: id, open: { ...value.open, [id]: true } })); };
  return <DispatchContext.Provider value={{ ...state, selectBatch, setOpen, confirm, remember }}>{children}</DispatchContext.Provider>;
}
export function useDispatchState() {
  const context = useContext(DispatchContext);
  if (!context) throw new Error("발주 요약의 화면 상태가 필요합니다.");
  return context;
}

/** "보낼 발주"를 확인하는 중인지 확인하지 못했는지(R385). 값이 있거나, 확인 상태를 주지 않는 옛 응답이거나, 다시 읽어도 소용없는 오류면 null이고 예전처럼 다룬다. */
export function dispatchCheck(home: ReadState<HomeSummary>): "checking" | "failed" | null {
  if (home.status === "loading") return "checking";
  if (home.status === "error") return home.error.retryable ? "failed" : null;
  const { pendingDispatch, taskCheckState } = home.data;
  return pendingDispatch.state === "known" || !taskCheckState ? null : taskCheckState === "checking" ? "checking" : "failed";
}

const watchOnline = (notify: () => void) => { for (const name of ["online", "offline"]) window.addEventListener(name, notify); return () => { for (const name of ["online", "offline"]) window.removeEventListener(name, notify); }; };
/** 기기의 인터넷이 끊긴 것을 아는지. */
export const useOffline = () => useSyncExternalStore(watchOnline, () => !navigator.onLine, () => false);

// 한 칸으로 쌓는 폭은 CSS의 @media와 같은 토큰에서 읽는다.
const stacked = () => window.matchMedia(`(width < ${getComputedStyle(document.documentElement).getPropertyValue("--layout-stack-below").trim()})`);
const subscribe = (notify: () => void) => { const query = stacked(); query.addEventListener("change", notify); return () => query.removeEventListener("change", notify); };
/** 요약과 목록을 한 칸으로 쌓는 폭인지. 요약의 자리가 폭에 따라 달라 한 곳에만 그리려고 쓴다. */
export const useStacked = () => useSyncExternalStore(subscribe, () => stacked().matches, () => false);
