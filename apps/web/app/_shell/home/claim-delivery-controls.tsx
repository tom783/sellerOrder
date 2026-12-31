"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, controlClass } from "../controls/button.tsx";
import { MenuIcon } from "../menu-icon.tsx";
import { useWorkData } from "../work-data.tsx";
import { claimLoginPath, type ClaimDeliveryAction } from "./claim-delivery-api.ts";
import { claimDeliveryCopy as copy } from "./claim-delivery-copy.ts";
import { claimFocus, restoreClaimFocus, useClaimDelivery, useClaimDeliveryContext } from "./claim-delivery-state.tsx";
import { ReadRecheck } from "./read-recheck.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { useHomeSelection } from "./selection-state.tsx";
import { TaskActions, TaskMessage, TaskNotices } from "./task-detail.tsx";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { claimListRowIdentity, listedName, taskIdentity } from "./task-rows.ts";
import { valueText, type CheckedRead } from "./use-checked-read.ts";

type Message = { message: string; optionQuantity?: number | null; listingQuantity?: number | null };
export function ClaimMessage({ read }: { read: CheckedRead<Message> }) {
  const amount = read.value.status === "ready" && read.value.data.optionQuantity === null ? read.value.data.listingQuantity : null;
  return <>
    {typeof amount === "number" && <TaskNotices texts={[copy.quantity(amount), copy.quantityNote]} />}
    <TaskMessage text={valueText(read.value, data => data.message)} />
  </>;
}

function useCopyMessage(message: string | undefined) {
  const [status, setStatus] = useState<"copied" | "failed">();
  useEffect(() => {
    if (status !== "copied") return;
    const timer = setTimeout(() => setStatus(undefined), 1800);
    return () => clearTimeout(timer);
  }, [status]);
  return { status, copyMessage: async () => {
    if (!message) return;
    try { await navigator.clipboard.writeText(message); setStatus("copied"); }
    catch { setStatus("failed"); }
  } };
}

function useRetryWait(until?: number) {
  const [elapsed, setElapsed] = useState<number>();
  useEffect(() => {
    if (until === undefined) return;
    const timer = setTimeout(() => setElapsed(until), Math.max(0, until - performance.now()));
    return () => clearTimeout(timer);
  }, [until]);
  return until !== undefined && until !== elapsed && until > performance.now();
}

type ControlsProps = {
  action: ClaimDeliveryAction; props: TaskBodyProps; claimId: string | null;
  claim: CheckedRead<{ revision: number }>; manual?: CheckedRead<Message>;
  notice?: string | false;
};
export function ClaimDeliveryControls(props: ControlsProps) {
  return useClaimDeliveryContext() ? <DeliveryButtons {...props} /> : <TaskNotices texts={[props.notice]} />;
}
function DeliveryButtons({ action, props, claimId, claim, manual, notice }: ControlsProps) {
  const { home } = useWorkData(), { taskKey: selectedTask } = useHomeSelection(), { entry, start, resume, retryAt } = useClaimDelivery();
  const { task, productId, fresh } = props;
  const taskKey = taskIdentity(task), picked = productId ?? selectedTask;
  const own = entry?.action === action && entry.claimId === claimId && entry.taskKey === taskKey && entry.picked === picked ? entry : null;
  const phase = own?.phase, inline = phase?.kind === "inline" ? phase : null;
  const busy = phase?.kind === "saving" || phase?.kind === "checking";
  const retryWait = useRetryWait(retryAt(action, claimId));
  const message = manual?.value.status === "ready" ? manual.value.data.message : undefined;
  const { status, copyMessage } = useCopyMessage(message);
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!own && claimId && picked) resume({ action, claimId, picked, taskKey }, home.round, button.current);
  }, [own, action, claimId, picked, taskKey, home.round, resume]);
  useLayoutEffect(() => { if (own && inline) restoreClaimFocus(own, button.current); }, [own, inline]);
  const revision = claim.value.status === "ready" ? claim.value.data.revision : undefined;
  const label = action === "back" ? copy.sentBack : copy.delivered;
  if (!fresh && !busy && !inline) return <TaskNotices texts={[notice]} />;
  if (phase?.kind === "detail" || phase?.kind === "list" || phase?.kind === "late") return null;
  return <>
    <ReadRecheck target="opened" reads={[claim]} retryMissing />
    <TaskActions notice={<>
      <TaskNotices texts={[notice]} />
      <div role="status"><TaskNotices texts={[inline?.text, status === "failed" && copy.copyFailed]} /></div>
    </>}>
      {manual && <Button className="claim-copy" blocked={!message || !fresh} onClick={copyMessage}>{status === "copied" ? copy.copied : copy.copy}</Button>}
      <Button ref={button} kind="primary" blocked={!fresh || busy || retryWait || revision === undefined || !claimId || Boolean(inline?.login || inline?.text === copy.forbidden)}
        onClick={event => {
          if (claimId && picked && revision !== undefined) start({
            action, claimId, taskKey, picked, name: task.products.find(value => value.productId === productId)?.productName ?? listedName(task),
            revision, round: home.round, focus: claimFocus(event.currentTarget, claimListRowIdentity(task, productId)), reload: home.retry,
          });
        }}>{phase?.kind === "saving" ? copy.saving : label}</Button>
      {inline?.login && <a className={controlClass("text")} href={claimLoginPath}>{copy.login}</a>}
    </TaskActions>
  </>;
}

export function ClaimDetailResult({ entry }: { entry: NonNullable<ReturnType<typeof useClaimDelivery>["entry"]> }) {
  const { announce } = useClaimDelivery();
  const result = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    // 실제로 남아 있는 초점은 그대로 둔다. 결과로 옮겼으면 별도로 같은 글을 알리지 않는다.
    if (entry.phase.kind === "detail" && document.activeElement !== result.current && !restoreClaimFocus(entry, result.current)) announce(entry);
  }, [entry, announce]);
  return entry.phase.kind === "detail" ? <p ref={result} tabIndex={-1} className="task-reason claim-delivery-result">
    <MenuIcon name="circle-check" /><span>{entry.phase.text}</span>
  </p> : null;
}

/** 기한이 지난 출고 중지는 할 일이 남아 새 까닭을 보인다. */
export function ClaimLateResult({ task }: { task: DetailTask }) {
  const entry = useClaimDeliveryContext()?.entry;
  const own = entry?.taskKey === taskIdentity(task) && entry.phase.kind === "late" ? entry : null;
  const result = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!own) return;
    const reason = result.current?.parentElement?.querySelector<HTMLElement>(".task-reason");
    if (reason) { reason.tabIndex = -1; restoreClaimFocus(own, reason); }
  }, [own]);
  return own?.phase.kind === "late" ? own.phase.text === copy.deliveredResult
    ? <div ref={result} className="sr-only" />
    : <div ref={result} role="status"><TaskNotices texts={[own.phase.text]} /></div> : null;
}
