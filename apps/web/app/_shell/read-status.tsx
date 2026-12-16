"use client";
import { useEffect, useState } from "react";
import type { ReadFailure } from "./api.ts";

export function ReadStatus({ label, error, onRetry }: { label: string; error?: ReadFailure; onRetry?: () => void }) {
  const [remaining, setRemaining] = useState(error?.retryAfterSeconds ?? 0);
  useEffect(() => {
    setRemaining(error?.retryAfterSeconds ?? 0);
    const timer = setInterval(() => setRemaining(value => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, [error]);
  return <div className="read-status" role={error ? "alert" : "status"}>
    <p>{label}{error ? ` · ${error.message}` : " 불러오는 중입니다."}</p>
    {error && onRetry && <button type="button" disabled={remaining > 0} onClick={onRetry}>{remaining > 0 ? `${remaining}초 후 다시 시도` : "다시 시도"}</button>}
  </div>;
}
