"use client";

import { useEffect, useState } from "react";
import type { ReadFailure } from "./api.ts";

const secondsUntil = (retryAt?: number) => retryAt === undefined ? 0 : Math.max(0, Math.ceil((retryAt - performance.now()) / 1000));

/** 429 응답을 받은 때부터 센다. 다른 자리를 열거나 탭이 잠들어도 기다리는 시간이 늘어나지 않는다. */
export function useReadRetrySeconds(error?: ReadFailure) {
  const retryAt = error?.retryAt;
  const [last, setState] = useState(() => ({ retryAt, seconds: secondsUntil(retryAt) }));
  const state = last.retryAt === retryAt ? last : { retryAt, seconds: secondsUntil(retryAt) };
  // 새 응답을 그리는 첫 화면부터 버튼을 막는다.
  if (state !== last) setState(state);
  useEffect(() => {
    if (retryAt === undefined || state.seconds === 0) return;
    const nextTick = retryAt - performance.now() - (state.seconds - 1) * 1000;
    const timer = setTimeout(() => setState({ retryAt, seconds: secondsUntil(retryAt) }), Math.max(1, nextTick));
    return () => clearTimeout(timer);
  }, [retryAt, state]);
  return state.seconds;
}
