"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { saveClaimDelivery, type ClaimDeliveryAction, type DeliveryReply } from "./claim-delivery-api.ts";
import { claimDeliveryCopy as copy } from "./claim-delivery-copy.ts";
import { useHomeFilter } from "./filter-state.ts";
import type { DetailTask, ShownTasks } from "./product-tasks.ts";
import { useTaskEvidence } from "./task-evidence.tsx";
import { useWorkData } from "../work-data.tsx";
import { taskIdentity } from "./task-rows.ts";

type Focus = { button: HTMLElement; row: string | null; nextRows: string[]; fallback: boolean };
type Attempt = { key: string; revision: number };
type DeliveryTarget = { action: ClaimDeliveryAction; claimId: string; taskKey: string; picked: string };
const operationKey = (action: ClaimDeliveryAction, claimId: string) => `${action}:${claimId}`;
type Entry = {
  request: symbol; name: string; round: number; focus: Focus | null;
  phase: { kind: "saving" } | { kind: "checking"; reply: DeliveryReply }
    | { kind: "detail" | "list" | "late" | "inline"; text: string; login?: boolean; speak?: boolean; confirmClosed?: boolean };
} & DeliveryTarget;
type Start = Omit<Entry, "request" | "phase"> & { revision: number; reload: () => void };
const DeliveryContext = createContext<{
  entry: Entry | null; clear: () => void; start: (input: Start) => void;
  resume: (target: DeliveryTarget, round: number, button: HTMLElement | null) => void;
  announce: (entry: Entry) => void;
  settle: (entry: Entry, phase: Entry["phase"]) => void; retryAt: (action: ClaimDeliveryAction, claimId: string | null) => number | undefined;
} | null>(null);

export function ClaimDeliveryProvider({ children }: { children: ReactNode }) {
  const path = usePathname(), search = useSearchParams(), { homeFilter } = useHomeFilter();
  const place = JSON.stringify([path, homeFilter]), selected = ["product", "batch", "task", "row", "taskDetail"].map(key => search.get(key));
  const scope = JSON.stringify([place, ...selected]);
  const [state, setState] = useState<{ place: string; scope: string; entry: Entry | null }>({ place, scope, entry: null });
  // 닫힌 상세의 거부 사유는 목록에 남긴다.
  const keepInList = state.entry?.phase.kind === "list" && place === state.place && selected.every(value => value === null);
  const entry = state.scope === scope || keepInList ? state.entry : null;
  if (state.scope !== scope) setState({ place, scope, entry });
  const current = useRef({ entry, place, scope, atHome: path === "/" });
  current.current = { entry, place, scope, atHome: path === "/" };
  // 상세를 바꿔도 전송 중인 요청은 끝날 때까지 남는다.
  const pending = useRef(new Map<string, Entry>());
  const attempts = useRef(new Map<string, Attempt>());
  const cooldowns = useRef(new Map<string, number>());
  const [spoken, setSpoken] = useState<symbol | null>(null);
  const replace = useCallback((entry: Entry | null) => {
    current.current.entry = entry;
    setState({ place: current.current.place, scope: current.current.scope, entry });
  }, []);
  const clear = useCallback(() => { if (current.current.entry) replace(null); }, [replace]);
  const settle = useCallback((before: Entry, phase: Entry["phase"]) => {
    if (current.current.entry !== before) return;
    const { focus } = before;
    const inDetail = focus?.button.closest(".home-product-detail")?.contains(document.activeElement);
    const nextRows = focus && phase.kind === "checking" ? neighborRows(focus.row) : null;
    replace({ ...before, phase, focus: focus && { ...focus, nextRows: nextRows ?? focus.nextRows, fallback: focus.fallback || Boolean(inDetail) } });
  }, [replace]);
  const resume = useCallback(({ action, claimId, picked, taskKey }: DeliveryTarget, round: number, button: HTMLElement | null) => {
    if (!current.current.atHome || current.current.scope !== scope) return;
    const request = pending.current.get(operationKey(action, claimId));
    if (request?.picked === picked && request.taskKey === taskKey && !current.current.entry) {
      replace({ ...request, round, focus: button ? claimFocus(button, request.focus?.row ?? null) : null });
    }
  }, [replace, scope]);
  const announce = useCallback((entry: Entry) => {
    if (current.current.entry === entry) setSpoken(entry.request);
  }, []);
  const start = ({ revision, reload, ...input }: Start) => {
    const id = operationKey(input.action, input.claimId);
    if (pending.current.has(id) || (cooldowns.current.get(id) ?? 0) > performance.now()) return;
    const request: Entry = { ...input, request: Symbol(), phase: { kind: "saving" } };
    const attempt = attempts.current.get(id) ?? { key: crypto.randomUUID(), revision };
    pending.current.set(id, request);
    replace(request);
    void saveClaimDelivery(input.action, input.claimId, attempt.revision, attempt.key).then(reply => {
      const refresh = ["saved", "conflict", "already", "closed", "notEligible", "missing", "changed", "uncertain"].includes(reply.kind);
      pending.current.delete(id);
      if (reply.kind === "uncertain") attempts.current.set(id, attempt);
      else if (refresh) attempts.current.delete(id);
      if (reply.kind === "limited") cooldowns.current.set(id, reply.retryAt);
      else cooldowns.current.delete(id);
      const before = current.current.entry;
      if (before?.request !== request.request) {
        if (refresh && current.current.atHome) reload();
        return;
      }
      if (reply.kind === "saved") settle(before, reply.late
        ? { kind: "late", text: successText(before.action), speak: true }
        : { kind: "detail", text: successText(before.action) });
      else if (reply.kind === "login" || reply.kind === "forbidden") settle(before, { kind: "inline", text: reply.kind === "login" ? copy.loginRequired : copy.forbidden, login: reply.kind === "login" });
      else if (reply.kind === "limited" || reply.kind === "failed") settle(before, { kind: "inline", text: copy.failed });
      else settle(before, { kind: "checking", reply });
      if (refresh) reload();
    });
  };
  const phase = entry?.phase;
  const voice = phase?.kind === "detail" && entry?.request === spoken || phase?.kind === "late" && phase.speak ? phase.text : "";
  return <DeliveryContext.Provider value={{ entry, clear, start, resume, announce, settle, retryAt: (action, claimId) => claimId === null ? undefined : cooldowns.current.get(operationKey(action, claimId)) }}>
    {children}
    <span className="sr-only claim-delivery-voice" role="status">{voice}</span>
  </DeliveryContext.Provider>;
}

/** 상세를 읽기 전용으로 구성하면 쓰기 버튼을 그리지 않는다. */
export const useClaimDeliveryContext = () => useContext(DeliveryContext);
export function useClaimDelivery() {
  const context = useClaimDeliveryContext();
  if (!context) throw new Error("클레임 버튼은 홈의 작업 상태가 필요합니다.");
  return context;
}
const successText = (action: ClaimDeliveryAction) => action === "back" ? copy.sentBackResult : copy.deliveredResult;
const previouslyMarked = (action: ClaimDeliveryAction) => action === "back" ? copy.alreadySentBack : copy.alreadyDelivered;
const checkedLate = (task: DetailTask | undefined) => task?.detail?.claimState === "판매자확인필요" && task.detail?.supplierAnswer?.state === "waiting";

/** 목록을 다시 읽기 전의 줄로 성공이나 사라짐을 판단하지 않는다. */
export function useClaimDeliveryResult(picked: string, { failed }: ShownTasks) {
  const { entry, settle } = useClaimDelivery();
  const own = entry?.picked === picked ? entry : null;
  const { home } = useWorkData();
  const confirmClosed = own?.phase.kind === "inline" && own.phase.confirmClosed;
  const reply = own?.phase.kind === "checking" ? own.phase.reply.kind : confirmClosed ? "closed" : null;
  const afterWrite = own !== null && reply !== null && home.round !== own.round;
  const evidence = useTaskEvidence(own?.taskKey ?? null, afterWrite);
  useLayoutEffect(() => {
    if (own?.phase.kind === "late" && own.phase.speak && failed) {
      restoreClaimFocus(own, document.querySelector<HTMLElement>(".home-product-detail .task-recheck button"));
    }
  }, [own, failed]);
  useEffect(() => {
    if (!own || !afterWrite || evidence.state === "checking") return;
    const closedCheckFailed = reply === "closed" && evidence.state === "failed";
    if (confirmClosed && closedCheckFailed) return;
    const check = evidence.check;
    const match = check?.items.find(task => !task.newer && taskIdentity(task) === own.taskKey);
    const gone = check?.complete && !check.items.some(task => task.newer) && !match;
    const late = own.action === "manual" && checkedLate(match);
    const text = reply === "already" || (late && reply === "conflict") ? previouslyMarked(own.action)
      : reply === "closed" ? match ? copy.changed : copy.autoClosed
      : reply === "notEligible" ? copy.missing
      : gone ? reply === "missing" ? copy.missing : copy.gone
      : reply === "changed" ? copy.changed : copy.failed;
    settle(own, { kind: gone ? "list" : late ? "late" : "inline", text, confirmClosed: closedCheckFailed });
  }, [own, settle, evidence.check, evidence.state, afterWrite, confirmClosed, reply]);
  return { result: own, confirmation: confirmClosed ? evidence : null };
}

function neighborRows(row: string | null) {
  const rows = [...document.querySelectorAll<HTMLElement>(".task-results [data-claim-list-key]")];
  const index = rows.findIndex(element => element.dataset.claimListKey === row);
  if (index < 0) return null;
  return [...rows.slice(index + 1), ...rows.slice(0, index).reverse()].map(element => element.dataset.claimListKey!);
}

export function claimFocus(button: HTMLElement, row: string | null): Focus {
  return { button, row, nextRows: neighborRows(row) ?? [], fallback: document.activeElement === button };
}

export function restoreClaimFocus(entry: Entry, target: HTMLElement | null) {
  const { focus } = entry;
  const active = document.activeElement;
  if (!focus || !target || (active !== focus.button && !(active === document.body && focus.fallback))) return false;
  target.focus({ preventScroll: true });
  if (target !== focus.button) target.scrollIntoView({ block: "nearest" });
  return document.activeElement === target;
}
