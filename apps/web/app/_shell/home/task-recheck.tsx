"use client";
import type { ReadFailure } from "../api.ts";
import { DispatchRecheck } from "./dispatch-recheck.tsx";
import { useOffline } from "./dispatch-state.tsx";

/** 할 일을 하나도 확인하지 못함(652:1191, 900:859). 빈 목록이 할 일 0건으로 읽히지 않게 말하고, 발주를 두 번 보내지 않게 알린다. */
export function TaskUnchecked({ error, dispatchKnown, onRetry }: { error?: ReadFailure; /** 보낼 발주는 이번에 확인했다. */ dispatchKnown: boolean; onRetry: () => void }) {
  const offline = useOffline(), fixed = fixedReason(error);
  return <div className="task-unchecked"><div role="alert"><h2>{offline ? "인터넷에 연결되지 않아 할 일을 확인하지 못했어요" : "할 일을 확인하지 못했어요"}</h2>
    {fixed ? <p>{fixed}</p> : !dispatchKnown && <p><span>발주가 나갔는지도 지금은 알 수 없어요. </span><span>두 번 나가지 않게 다시 확인한 뒤 보내 주세요</span></p>}</div>
    <DispatchRecheck target="tasks" error={error} onRetry={onRetry} /></div>;
}
/** 로그인이나 권한이 없으면 다시 확인해도 소용없으므로 그 까닭을 그대로 말한다. */
const fixedReason = (error?: ReadFailure) => error && !error.retryable && !error.restartList ? error.message : null;
/** 할 일을 다 확인하지 못했다는 말과 "다시 확인하기". time은 이번에 확인한 줄을 함께 보일 때만 적는다. */
export function TaskRecheck({ time, reading, onRetry }: { time?: string; reading: boolean; onRetry: () => void }) {
  return <div className="task-list-recheck"><div role="status"><h2>할 일을 다 확인하지 못했어요</h2></div>
    <DispatchRecheck target="tasks" reading={reading} onRetry={onRetry} />
    {time && <p>{time}</p>}</div>;
}
