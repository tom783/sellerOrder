"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { saveClaimDelivery, type ClaimDeliveryAction, type DeliveryReply } from "./claim-delivery-api.ts";
import { claimDeliveryCopy as copy } from "./claim-delivery-copy.ts";
import { useHomeFilter } from "./filter-state.ts";
import type { DetailTask, ShownTasks } from "./product-tasks.ts";
import { taskIdentity } from "./task-rows.ts";

type Focus = { button: HTMLElement; nextRows: string[] };
type Attempt = { key: string; revision: number };
type Entry = {
  claimId: string; taskKey: string; picked: string; name: string; action: ClaimDeliveryAction;
  round: number; focus: Focus | null;
  phase: { kind: "saving" } | { kind: "checking"; reply: DeliveryReply }
    | { kind: "detail" | "list" | "late" | "inline"; text: string; login?: boolean; speak?: boolean };
};
type Start = Omit<Entry, "phase"> & { revision: number; reload: () => void };
const DeliveryContext = createContext<{
  entry: Entry | null; clear: () => void; start: (input: Start) => void;
  settle: (entry: Entry, phase: Entry["phase"]) => void; retryAt: (action: ClaimDeliveryAction, claimId: string | null) => number | undefined;
} | null>(null);

export function ClaimDeliveryProvider({ children }: { children: ReactNode }) {
  const path = usePathname(), search = useSearchParams(), { homeFilter } = useHomeFilter();
  const place = JSON.stringify([path, homeFilter]), selected = ["product", "batch", "task", "row"].map(key => search.get(key));
  const scope = JSON.stringify([place, ...selected]);
  const [state, setState] = useState<{ place: string; scope: string; entry: Entry | null }>({ place, scope, entry: null });
  // 닫힌 상세의 거부 사유는 목록에 남긴다.
  const keepInList = state.entry?.phase.kind === "list" && place === state.place && selected.every(value => value === null);
  const entry = state.scope === scope || keepInList ? state.entry : null;
  if (state.scope !== scope) setState({ place, scope, entry });
  const current = useRef<Entry | null>(entry);
  current.current = entry;
  const atHome = useRef(path === "/");
  atHome.current = path === "/";
  const pending = useRef(new Set<string>());
  const attempts = useRef(new Map<string, Attempt>());
  const cooldowns = useRef(new Map<string, number>());
  const replace = useCallback((entry: Entry | null) => { current.current = entry; setState({ place, scope, entry }); }, [place, scope]);
  const clear = useCallback(() => { if (current.current) replace(null); }, [replace]);
  const settle = (before: Entry, phase: Entry["phase"]) => {
    if (current.current === before) replace({ ...before, phase });
  };
  const start = ({ revision, reload, ...input }: Start) => {
    const id = `${input.action}:${input.claimId}`;
    if (pending.current.has(id) || (cooldowns.current.get(id) ?? 0) > performance.now()) return;
    const before: Entry = { ...input, phase: { kind: "saving" } };
    const attempt = attempts.current.get(id) ?? { key: crypto.randomUUID(), revision };
    pending.current.add(id);
    replace(before);
    void saveClaimDelivery(input.action, input.claimId, attempt.revision, attempt.key).then(reply => {
      const refresh = ["saved", "conflict", "already", "closed", "notEligible", "missing", "changed", "uncertain"].includes(reply.kind);
      pending.current.delete(id);
      if (reply.kind === "uncertain") attempts.current.set(id, attempt);
      else if (refresh) attempts.current.delete(id);
      if (reply.kind === "limited") cooldowns.current.set(id, reply.retryAt);
      else cooldowns.current.delete(id);
      if (current.current !== before) {
        if (refresh && atHome.current) reload();
        return;
      }
      if (reply.kind === "saved" && !reply.late) settle(before, detailResult(before));
      else if (reply.kind === "login" || reply.kind === "forbidden") settle(before, { kind: "inline", text: reply.kind === "login" ? copy.loginRequired : copy.forbidden, login: reply.kind === "login" });
      else if (reply.kind === "limited" || reply.kind === "failed") settle(before, { kind: "inline", text: copy.failed });
      else settle(before, { kind: "checking", reply });
      if (refresh) reload();
    });
  };
  const phase = entry?.phase;
  return <DeliveryContext.Provider value={{ entry, clear, start, settle, retryAt: (action, claimId) => cooldowns.current.get(`${action}:${claimId}`) }}>
    {children}
    <span className="sr-only claim-delivery-voice" role="status">{phase && "speak" in phase && phase.speak ? phase.text : ""}</span>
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
const detailResult = (entry: Entry): Entry["phase"] => {
  const active = document.activeElement;
  // 결과로 초점을 옮겨 읽는 때는 같은 글을 다시 알리지 않는다.
  const speak = !entry.focus || active !== entry.focus.button && active !== document.body;
  return { kind: "detail", text: successText(entry.action), speak };
};
const previouslyMarked = (action: ClaimDeliveryAction) => action === "back" ? copy.alreadySentBack : copy.alreadyDelivered;
const checkedLate = (task: DetailTask | undefined) => task?.detail?.claimState === "판매자확인필요" && task.detail?.supplierAnswer?.state === "waiting";

/** 목록을 다시 읽기 전의 줄로 성공이나 사라짐을 판단하지 않는다. */
export function useClaimDeliveryResult(picked: string, { check, failed, fresh, round }: ShownTasks) {
  const { entry, settle } = useClaimDelivery();
  const own = entry?.picked === picked ? entry : null;
  useEffect(() => {
    if (!own || own.phase.kind !== "checking") return;
    const { reply } = own.phase;
    if ((!fresh || round === own.round) && !failed) return;
    const match = fresh ? check?.items.find(task => taskIdentity(task) === own.taskKey) : undefined;
    const gone = fresh && check?.complete && !check.items.some(task => task.newer) && !match;
    if (reply.kind === "saved") {
      settle(own, checkedLate(match) ? { kind: "late", text: successText(own.action), speak: true } : detailResult(own));
      return;
    }
    const late = own.action === "manual" && checkedLate(match);
    const text = reply.kind === "already" || (late && reply.kind === "conflict") ? previouslyMarked(own.action)
      : reply.kind === "closed" ? copy.autoClosed
      : reply.kind === "notEligible" ? copy.missing
      : gone ? reply.kind === "missing" ? copy.missing : copy.gone
      : reply.kind === "changed" ? copy.changed : copy.failed;
    settle(own, { kind: gone ? "list" : late ? "late" : "inline", text });
  }, [own, settle, check, failed, fresh, round]);
  return own;
}

export function claimFocus(button: HTMLElement): Focus | null {
  if (document.activeElement !== button) return null;
  const rows = [...document.querySelectorAll<HTMLElement>(".task-results [data-claim-list-key]")];
  const index = rows.findIndex(row => row.getAttribute("aria-current") === "true");
  const candidates = index < 0 ? rows : [...rows.slice(index + 1), ...rows.slice(0, index).reverse()];
  return { button, nextRows: candidates.map(row => row.dataset.claimListKey!) };
}

export function restoreClaimFocus(entry: Entry, target: HTMLElement | null) {
  const { focus } = entry;
  if (!focus || !target || (document.activeElement !== focus.button && document.activeElement !== document.body)) return false;
  target.focus({ preventScroll: true });
  if (target !== focus.button) target.scrollIntoView({ block: "nearest" });
  return document.activeElement === target;
}
