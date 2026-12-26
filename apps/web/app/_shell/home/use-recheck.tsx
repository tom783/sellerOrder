"use client";
import { useEffect, useRef } from "react";
import { Button } from "../controls/button.tsx";
import type { ShownTasks } from "./product-tasks.ts";
import { checkedLabel } from "./task-format.ts";

/** 할 일 상세의 확인 상태를 알리는 글과 "다시 확인하기". complete가 아니면 못 읽은 할 일이 더 있을 수 있다. */
export function useRecheck({ check, failed, fresh, busy, retry }: ShownTasks, now: number, complete = check?.complete) {
  // 다시 확인이 끝나 누른 버튼이 없어지면 초점을 상세의 제목에 둔다. 보던 일이 없어져 제목도 없으면 목록에 둔다.
  const panel = useRef<HTMLDivElement>(null), pressed = useRef(false);
  useEffect(() => {
    if (!fresh || !pressed.current) return;
    pressed.current = false;
    if (document.activeElement === document.body) { const title = panel.current?.querySelector("h1"); if (title) { title.tabIndex = -1; title.focus(); } else focusList(); }
  }, [fresh]);
  const recheck = () => { if (busy) return; pressed.current = true; retry(); };
  const message = failed ? check ? checkedLabel(check.asOf, now) : busy ? "할 일을 확인하고 있어요" : "할 일을 확인하지 못했어요"
    : check && !complete ? "할 일을 다 확인하지 못했어요" : null;
  return { panel, notice: message && <div className="task-recheck"><p role="status">{message}</p>
    <Button kind="primary" blocked={busy} onClick={recheck}>다시 확인하기</Button></div> };
}
export const focusList = () => document.querySelector<HTMLElement>(".task-results")?.focus({ preventScroll: true });
