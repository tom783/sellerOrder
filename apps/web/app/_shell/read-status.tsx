"use client";

import type { ReadFailure } from "./api.ts";
import { Button } from "./controls/button.tsx";
import { useReadRetrySeconds } from "./use-read-retry-seconds.ts";

export function ReadStatus({ label, error, onRetry }: { label: string; error?: ReadFailure; onRetry?: () => void }) {
  const remaining = useReadRetrySeconds(error);
  return <div className="read-status">
    <p role={error ? "alert" : "status"}>{label}{error ? ` · ${error.message}` : " 불러오는 중입니다."}</p>
    {error && onRetry && <Button aria-label="다시 시도" blocked={remaining > 0} onClick={onRetry}>{remaining > 0 ? `${remaining}초 후 다시 시도` : "다시 시도"}</Button>}
  </div>;
}
