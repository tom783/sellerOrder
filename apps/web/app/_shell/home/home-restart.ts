"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HomeSummary } from "../home-api.ts";
import type { ReadState } from "../use-api-read.ts";

/** 홈 기준(homeSnapshot)이 살아 있는 시간(API.md §21). */
const lifetime = 900_000;
/**
 * 홈 기준이 만료됐을 때 홈부터 다시 읽는 한 곳. 목록·상세·상품 목록이 저마다 다시 읽기 시작하면 새 기준도 바로 만료되는 서버에서 끝없이 되풀이한다.
 * - expire: 저절로 한 번만 다시 읽는다. 방금 새로 읽은 기준이 또 만료됐으면 false를 돌려주고 멈춘다. 그 뒤에는 판매자가 다시 확인하거나 다른 칸을 고를 때만 다시 읽는다.
 * - retry: 판매자가 누른 다시 확인. 누를 때마다 한 번만 새로 읽는다.
 * - notice: 만료를 알리는 글. 다른 칸으로 가도 남고, 판매자가 다시 확인하거나 홈을 떠나거나 멈추면 없어진다.
 */
export function useHomeRestart(active: boolean, homeFilter: string | null, home: { state: ReadState<HomeSummary>; retry: () => void; round: number }) {
  const { state, retry: reload, round } = home;
  const [notice, setNotice] = useState("");
  const [visiting, setVisiting] = useState(active);
  const fresh = useRef(-Infinity), expired = useRef<HomeSummary | null>(null);
  const current = useRef<HomeSummary | null>(null);
  current.current = state.status === "ready" ? state.data : null;
  if (visiting !== active) { setVisiting(active); setNotice(""); }
  useEffect(() => { fresh.current = -Infinity; }, [homeFilter]);
  const retry = useCallback(() => { fresh.current = Date.now(); expired.current = null; setNotice(""); reload(); }, [reload]);
  const expire = useCallback((code?: string) => {
    // 같은 기준을 쓰던 여러 목록이 함께 만료를 알려도 다시 읽기는 한 번이다.
    if (current.current === null || expired.current === current.current) return true;
    if (Date.now() - fresh.current < lifetime) { setNotice(""); return false; }
    fresh.current = Date.now(); expired.current = current.current;
    setNotice(code === "CURSOR_EXPIRED" ? "목록 기준이 만료되어 처음부터 다시 확인합니다." : "목록 기준이 바뀌어 처음부터 다시 확인합니다.");
    reload();
    return true;
  }, [reload]);
  return { state, retry, expire, notice, round };
}
