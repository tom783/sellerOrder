"use client";
import { useEffect, useState } from "react";
import type { ReadFailure } from "../api.ts";

/** "다시 확인하기". 서버가 기다리라고 한 동안에는 누를 수 없다. */
export function DispatchRecheck({ error, onRetry }: { error?: ReadFailure; onRetry: () => void }) {
  const [state, setState] = useState({ error, remaining: error?.retryAfterSeconds ?? 0 });
  if (state.error !== error) setState({ error, remaining: error?.retryAfterSeconds ?? 0 });
  const { remaining } = state;
  useEffect(() => {
    if (remaining <= 0) return;
    const timer = setTimeout(() => setState(value => ({ ...value, remaining: value.remaining - 1 })), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);
  return <button type="button" className="primary-action dispatch-recheck" disabled={remaining > 0} onClick={onRetry}>{remaining > 0 ? `${remaining}초 뒤 다시 확인` : "다시 확인하기"}</button>;
}
