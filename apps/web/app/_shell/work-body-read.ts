"use client";
import { useCallback, useEffect, useState } from "react";

// 느린 본문 하나가 다른 칸의 읽기를 붙잡지 않도록 화면 응답 목표까지만 기다린다.
const bodyPriorityMs = 2_000;

export function useWorkBodyRead(key: string | null) {
  const [body, setBody] = useState({ key, settled: false });
  if (body.key !== key) setBody({ key, settled: false });
  const settle = useCallback(() => {
    setBody(current => current.key === key && !current.settled ? { key, settled: true } : current);
  }, [key]);
  const ready = key === null || body.key === key && body.settled;
  useEffect(() => {
    if (ready) return;
    const timer = window.setTimeout(settle, bodyPriorityMs);
    return () => window.clearTimeout(timer);
  }, [ready, settle]);
  return { ready, settle };
}
