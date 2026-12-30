"use client";
import { useEffect, useRef, type RefObject } from "react";
import { Button } from "../controls/button.tsx";
import { useReadRetrySeconds } from "../use-read-retry-seconds.ts";
import type { ShownTasks } from "./product-tasks.ts";
import { recheckCopy } from "./recheck-copy.ts";
import { useRecheckVoice } from "./recheck-voice.tsx";
import { useHomeTaskCheck } from "./task-check.tsx";
import { checkedLabel } from "./task-format.ts";

/** 할 일 상세의 확인 상태를 알리는 글과 "다시 확인하기". complete가 아니면 못 읽은 할 일이 더 있을 수 있다. */
export function useRecheck({ picked, check, failed, fresh, busy, error, retry }: ShownTasks, now: number, complete = check?.complete, detailPanel?: RefObject<HTMLDivElement | null>) {
  // 다시 확인이 끝나 누른 버튼이 없어지면 초점을 상세의 제목에 둔다. 보던 일이 없어져 제목도 없으면 목록에 둔다.
  const ownPanel = useRef<HTMLDivElement>(null), panel = detailPanel ?? ownPanel, pressed = useRef(false);
  useEffect(() => {
    if (!fresh || !pressed.current) return;
    pressed.current = false;
    if (document.activeElement === document.body) { const title = panel.current?.querySelector("h1"); if (title) { title.tabIndex = -1; title.focus(); } else focusList(); }
  }, [fresh, panel]);
  const message = failed ? check ? checkedLabel(check.asOf, now) : busy ? "할 일을 확인하고 있어요" : "할 일을 확인하지 못했어요"
    : check && !complete ? "할 일을 다 확인하지 못했어요" : null;
  // 이 버튼은 홈 전체를 다시 읽어 가운데 목록도 함께 실패할 수 있다. 목록이 같은 말을 알렸으면 여기서는 보이기만 한다.
  const { listNews } = useHomeTaskCheck(), live = check !== null || listNews === "quiet";
  const remaining = useReadRetrySeconds(error);
  const { ask, voice } = useRecheckVoice({ place: picked, reading: busy || listNews === "reading", seconds: remaining, quiet: !check || !message || listNews === "said" });
  return { panel, notice: message && <div className="task-recheck"><p key={String(live)} role={live ? "status" : undefined}>{message}</p>
    <Button kind="primary" aria-label={recheckCopy.name("opened")} blocked={busy || remaining > 0} onClick={() => { pressed.current = true; ask(); retry(); }}>{remaining > 0 ? recheckCopy.wait(remaining) : recheckCopy.button}</Button>{voice}</div> };
}
export const focusList = () => document.querySelector<HTMLElement>(".task-results")?.focus({ preventScroll: true });
