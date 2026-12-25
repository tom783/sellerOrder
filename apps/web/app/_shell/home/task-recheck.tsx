"use client";
import type { ReadFailure } from "../api.ts";
import { DispatchRecheck } from "./dispatch-recheck.tsx";

/** 할 일을 (다) 확인하지 못했다는 말과 "다시 확인하기". */
export function TaskRecheck({ text, time, error, onRetry }: { text: string; time?: string; error?: ReadFailure; onRetry: () => void }) {
  // 로그인이나 권한이 없으면 다시 확인해도 소용없으므로 그 까닭을 그대로 말한다.
  const fixed = error && !error.retryable && !error.restartList ? error.message : null;
  return <div className="task-list-recheck" role="status"><h2>{text}</h2>{fixed && <p>{fixed}</p>}
    <DispatchRecheck error={error} onRetry={onRetry} />
    {time && <p>{time}</p>}</div>;
}
