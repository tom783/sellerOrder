"use client";
import { useEffect, useState } from "react";
import type { ReadFailure } from "../api.ts";

/** 할 일을 (다) 확인하지 못했다는 말과 "다시 확인하기". 서버가 기다리라고 한 동안에는 누를 수 없다. */
export function TaskRecheck({ text, time, error, onRetry }: { text: string; time?: string; error?: ReadFailure; onRetry: () => void }) {
  const [wait, setWait] = useState({ error, remaining: error?.retryAfterSeconds ?? 0 });
  if (wait.error !== error) setWait({ error, remaining: error?.retryAfterSeconds ?? 0 });
  const { remaining } = wait;
  useEffect(() => {
    if (remaining <= 0) return;
    const timer = setTimeout(() => setWait(value => ({ ...value, remaining: value.remaining - 1 })), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);
  // 로그인이나 권한이 없으면 다시 확인해도 소용없으므로 그 까닭을 그대로 말한다.
  const fixed = error && !error.retryable && !error.restartList ? error.message : null;
  return <div className="task-list-recheck" role="status"><h2>{text}</h2>{fixed && <p>{fixed}</p>}
    <button type="button" className="primary-action" disabled={remaining > 0} onClick={onRetry}>{remaining > 0 ? `${remaining}초 후 다시 시도` : "다시 확인하기"}</button>
    {time && <p>{time}</p>}</div>;
}
