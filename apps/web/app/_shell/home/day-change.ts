"use client";
import { useEffect, useRef } from "react";
import { useWorkData } from "../work-data.tsx";
import { kstDate } from "./dispatch-time.ts";
import { useNow } from "./use-now.ts";

/** 새 날의 요약을 받지 못했을 때 저절로 다시 읽는 횟수. 기기 시계가 서버보다 조금 빠르면 자정 직후의 답은 아직 어제다. */
const tries = 3;
/**
 * 홈을 켜 둔 채 한국 날짜가 바뀌면 홈을 새로 읽는다. "내일 이후" 묶음과 "오늘 보낸 발주"는 서버가 날짜로 나눈 값이라 화면만 고칠 수 없다.
 * 기기 시계와 서버 날짜를 바로 견주지 않고 기기의 날짜가 바뀐 때만 읽는다. 시계가 틀린 기기에서 되풀이해 읽지 않게 하려는 것이다.
 */
export function useDayChange() {
  const { home: { state, retry } } = useWorkData();
  const now = useNow(), today = kstDate(new Date(now).toISOString());
  const day = useRef({ date: today, left: 0 });
  const date = state.status === "ready" ? state.data.pendingDispatch.date : null, reading = state.status === "loading";
  useEffect(() => {
    if (day.current.date !== today) day.current = { date: today, left: tries };
    if (day.current.left === 0 || reading) return;
    if (date !== null && date >= today) { day.current.left = 0; return; }
    day.current.left--;
    retry();
    // 기기의 날짜나 1분 시계가 바뀔 때만 본다. 답이 올 때마다 보면 쉬지 않고 되풀이한다.
  }, [today, now]);
}
