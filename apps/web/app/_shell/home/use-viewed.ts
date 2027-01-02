"use client";
import { useCallback, useEffect, useState } from "react";
import type { DetailTask, ShownTasks, TaskCheck } from "./product-tasks.ts";
import { useClaimDelivery } from "./claim-delivery-state.tsx";
import { useHomeSelection } from "./selection-state.tsx";
import { useTaskEvidence } from "./task-evidence.tsx";
import { taskIdentity } from "./task-rows.ts";
import { isClosedTask } from "../home-api.ts";
import { useWorkData } from "../work-data.tsx";

type Checked = Pick<ShownTasks, "check" | "fresh">;
const has = (check: TaskCheck, key: string) => check.items.some(task => !task.newer && taskIdentity(task) === key);
const complete = (check: TaskCheck | null): check is TaskCheck => Boolean(check?.complete && !check.items.some(task => task.newer));

/** 주소에서 처음 여는 할 일만 R493을 따른다. 이미 연 뒤에는 R422가 보던 일을 관리한다. */
export function useAddressedTask(scope: string, initialTask: string | null, tasks: DetailTask[], { check, fresh }: Checked, productId: string | null) {
  const { returnFromMissingDetail } = useHomeSelection();
  const address = JSON.stringify([scope, initialTask]);
  const [opened, setOpened] = useState<string | null>(null);
  const found = initialTask !== null && tasks.some(task => !task.newer && taskIdentity(task) === initialTask);
  if (found && fresh && opened !== address) setOpened(address);
  else if (opened !== null && opened !== address) setOpened(null);
  const unresolved = initialTask !== null && !found && opened !== address;
  const missing = unresolved && fresh && complete(check) && !has(check, initialTask);
  const evidence = useTaskEvidence(initialTask, missing);
  const gone = missing && complete(evidence.check) && !has(evidence.check, initialTask);
  const remainingProduct = tasks.length > 0 ? productId : null;
  useEffect(() => { if (gone) returnFromMissingDetail(remainingProduct); }, [gone, remainingProduct, returnFromMissingDetail]);
  return { unresolved, evidence };
}

/** 일부만 읽은 답에서도 같은 정본 대상이 더 새 기준에 있으면 알림을 지운다. */
export function ReturnCheck() {
  const { missed, miss } = useHomeSelection(), { home } = useWorkData();
  const newBasis = missed !== null && home.state.status === "ready" && home.state.data.snapshot !== missed.snapshot;
  const { check } = useTaskEvidence(missed?.key ?? null, newBasis && missed.key !== null);
  const returned = newBasis && missed.key !== null && check !== null && Date.parse(check.asOf) > Date.parse(missed.asOf) && check.items.some(task => !task.newer && !isClosedTask(task.state) && taskIdentity(task) === missed.key);
  useEffect(() => { if (returned) miss(null); }, [returned, miss]);
  return null;
}

/** 고른 칸에서 빠졌으면 보던 일 하나를 새 기준에서 확인한다(R422). 직접 다른 일을 펴는 순간 그 일의 확인은 끝난다. */
export function useViewed(picked: string, tasks: DetailTask[], { check, fresh }: Checked, sure: boolean, onEmpty?: () => void) {
  const { miss } = useHomeSelection(), { entry } = useClaimDelivery();
  const snapshot = check?.snapshot;
  const [viewed, setViewed] = useState<{ picked: string; key: string | null; check: TaskCheck } | null>(null);
  const [open, setOpen] = useState<{ picked: string; key: string | null } | null>(null);
  const before = viewed?.picked === picked ? viewed : null;
  const opening = open?.picked === picked ? open : null;
  const shown = tasks.length === 1 ? taskIdentity(tasks[0]!) : opening?.key ?? null;
  const claimManaged = entry?.picked === picked && entry.taskKey === before?.key;
  const absent = before !== null && check !== null && (before.key === null ? tasks.length === 0 : !has(check, before.key));
  const missing = Boolean(!claimManaged && absent && fresh && sure && snapshot && snapshot !== before.check.snapshot
    && Date.parse(check.asOf) >= Date.parse(before.check.asOf));
  const key = before?.key ?? null;
  const evidence = useTaskEvidence(key, missing && key !== null);
  // 모두 접었으면 특정 대상 대신 그 줄이 비었는지를 현재 조회에서 확인한다.
  const basis = key === null ? check : evidence.check;
  const confirmed = missing && complete(basis);
  const gone = confirmed && basis !== null && (key === null || !has(basis, key));
  useEffect(() => {
    if (!gone || !before || !basis || !snapshot) return;
    setViewed(null);
    if (entry?.taskKey !== before.key || entry.picked !== picked) {
      miss({ key: before.key, asOf: basis.asOf, snapshot });
      if (!tasks.length) onEmpty?.();
    }
  }, [gone, before, basis, entry, picked, miss, tasks.length, onEmpty, snapshot]);

  // 자동으로 다음 일을 펼쳐도 보던 일의 확인이 끝날 때까지 그 기록을 유지한다.
  const present = check !== null && tasks.some(task => !task.newer && (shown === null ? opening?.key === null : taskIdentity(task) === shown));
  if (viewed !== null && before === null) setViewed(null);
  else if (!gone && (!absent || confirmed) && fresh && present && snapshot && (before === null || before.key !== shown || before.check !== check)) {
    setViewed({ picked, key: shown, check });
  }
  const onOpen = useCallback((key: string | null, chosen: boolean) => {
    setOpen({ picked, key });
    if (chosen) setViewed(check ? { picked, key, check } : null);
  }, [picked, check]);
  return { onOpen, evidence };
}
