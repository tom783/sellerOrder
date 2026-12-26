"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../controls/button.tsx";
import type { ReadFailure } from "../api.ts";
import { recheckCopy, type RecheckTarget } from "./recheck-copy.ts";
import { useRecheckVoice } from "./recheck-voice.tsx";

const left = (error?: ReadFailure) => error ? Math.max(0, Math.ceil((error.at - performance.now()) / 1000 + error.retryAfterSeconds)) : 0;
type Props = { /** 무엇을 다시 읽는지. 한 화면에 여럿이어도 이름으로 가려진다. */ target: RecheckTarget; error?: ReadFailure; /** 글과 같은 줄에 둔다. */ inline?: boolean;
  /** 답을 기다리는 중이라 누를 수 없다. */ busy?: boolean; /** 답을 기다리지만 다시 누를 수 있다. */ reading?: boolean; onRetry: () => void };
/**
 * "다시 확인하기". 서버가 기다리라고 한 동안에는 누를 수 없지만 키보드 초점은 그 자리에 남는다. 자리가 다시 열려도 남은 시간부터 센다.
 * 1초마다 바뀌는 숫자를 읽어 주지 않게 role=status나 alert 밖에 두고, 이름에도 넣지 않는다. busy이면 누른 채로 남아 답을 기다린다.
 */
export function DispatchRecheck({ target, error, inline = false, busy = false, reading = busy, onRetry }: Props) {
  const [last, setState] = useState(() => ({ error, remaining: left(error) })), button = useRef<HTMLButtonElement>(null);
  // 또 실패했다고 알리는 말에 새 답의 남은 시간이 들어가게, 바뀐 그 자리에서 바로 쓴다.
  const state = last.error === error ? last : { error, remaining: left(error) };
  if (state !== last) setState(state);
  const { remaining } = state, { ask, voice } = useRecheckVoice({ reading, seconds: remaining });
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
  return <><Button ref={button} kind={inline ? "text" : "primary"} className={inline ? undefined : "dispatch-recheck"} aria-label={recheckCopy.name(target)} blocked={busy || remaining > 0}
    onClick={() => { ask(); onRetry(); }}>{remaining > 0 ? recheckCopy.wait(remaining) : recheckCopy.button}</Button>{voice}</>;
}
