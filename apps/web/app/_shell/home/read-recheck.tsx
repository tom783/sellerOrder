"use client";
import { useState } from "react";
import type { ReadFailure } from "../api.ts";
import { DispatchRecheck } from "./dispatch-recheck.tsx";
import type { RecheckTarget } from "./recheck-copy.ts";
import type { CheckedRead } from "./use-checked-read.ts";

const waitUntil = (error: ReadFailure) => error.at + error.retryAfterSeconds * 1000;
/**
 * 할 일은 확인했는데 따로 읽는 값(재고, 클레임)만 읽지 못했을 때의 "다시 확인하기". 읽지 못한 값만 다시 읽는다.
 * 다시 해도 소용없는 실패(없는 주소, 권한 없음)면 버튼이 없다. 누른 뒤에는 답이 올 때까지 그 자리에 남고, 답이 와서 없어지면 초점은 이 할 일의 내용으로 간다.
 */
export function ReadRecheck({ target, reads, retryMissing = false }: {
  target: RecheckTarget; reads: Pick<CheckedRead<unknown>, "value" | "error" | "retry">[];
  /** 홈에 보이는 클레임이나 그 주문은 개별 조회에서 찾지 못해도 다시 확인할 수 있다(R487). */
  retryMissing?: boolean;
}) {
  const [asked, setAsked] = useState<ReadFailure>();
  const failed = reads.filter(read => read.error?.retryable || retryMissing && read.error?.code === "NOT_FOUND");
  const error = failed.map(read => read.error!).sort((a, b) => waitUntil(b) - waitUntil(a))[0];
  const busy = !error && asked !== undefined && reads.some(read => read.value.status === "loading");
  if (!error && !busy && asked) setAsked(undefined);
  if (!error && !busy) return null;
  return <div className="read-recheck"><DispatchRecheck target={target} inline error={error ?? asked} busy={busy} onRetry={() => { setAsked(error); for (const read of failed) read.retry(); }} /></div>;
}
