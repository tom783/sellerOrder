"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../controls/button.tsx";
import type { ReadFailure } from "../api.ts";

const left = (error?: ReadFailure) => error ? Math.max(0, Math.ceil((error.at - performance.now()) / 1000 + error.retryAfterSeconds)) : 0;
/**
 * "다시 확인하기". 서버가 기다리라고 한 동안에는 누를 수 없다. 자리가 다시 열려도 남은 시간부터 센다.
 * 1초마다 바뀌는 숫자를 읽어 주지 않게 role=status나 alert 밖에 둔다. busy이면 누른 채로 남아 답을 기다린다.
 */
export function DispatchRecheck({ error, inline = false, busy = false, onRetry }: { error?: ReadFailure; /** 글과 같은 줄에 둔다. */ inline?: boolean; busy?: boolean; onRetry: () => void }) {
  const [state, setState] = useState(() => ({ error, remaining: left(error) })), button = useRef<HTMLButtonElement>(null);
  if (state.error !== error) setState({ error, remaining: left(error) });
  const { remaining } = state;
  useEffect(() => {
    if (remaining <= 0) return;
    const timer = setTimeout(() => setState(value => ({ ...value, remaining: left(value.error) })), 1000);
    return () => clearTimeout(timer);
  }, [state]);
  // 누른 버튼은 새 답이 오거나 읽는 동안 없어진다. 키보드로 보던 자리를 잃지 않게 이 버튼을 담은 자리에 초점을 둔다.
  useLayoutEffect(() => {
    const element = button.current!;
    return () => { if (document.activeElement === element) element.parentElement!.closest<HTMLElement>("[tabindex]")?.focus({ preventScroll: true }); };
  }, []);
  return <Button ref={button} kind={inline ? "text" : "primary"} className={inline ? undefined : "dispatch-recheck"} disabled={remaining > 0} blocked={busy} onClick={onRetry}>{remaining > 0 ? `${remaining}초 뒤 다시 확인` : "다시 확인하기"}</Button>;
}
