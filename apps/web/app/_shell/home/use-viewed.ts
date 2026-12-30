"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DetailTask, ShownTasks } from "./product-tasks.ts";
import { useClaimDelivery } from "./claim-delivery-state.tsx";
import { useHomeSelection } from "./selection-state.tsx";
import type { TaskEvidence } from "./task-evidence.tsx";
import { taskIdentity } from "./task-rows.ts";

const folded = "folded";
type Checked = Pick<ShownTasks, "check" | "fresh">;
const has = (check: NonNullable<Checked["check"]>, key: string) => check.items.some(task => taskIdentity(task) === key);
const complete = (check: Checked["check"]): check is NonNullable<Checked["check"]> => Boolean(check?.complete && !check.items.some(task => task.newer));

/** 주소에서 처음 여는 할 일만 R493을 따른다. 이미 연 뒤에는 R422가 보던 일을 관리한다. */
export function useAddressedTask(scope: string, initialTask: string | null, tasks: DetailTask[], { check, fresh }: Checked, productId: string | null, evidence?: TaskEvidence) {
  const { returnFromMissingDetail } = useHomeSelection();
  const address = JSON.stringify([scope, initialTask]), opened = useRef<string | null>(null);
  const found = initialTask !== null && tasks.some(task => !task.newer && taskIdentity(task) === initialTask);
  useEffect(() => {
    if (opened.current !== address) opened.current = null;
    if (found && fresh) opened.current = address;
  }, [address, found, fresh]);
  const unresolved = initialTask !== null && !found && opened.current !== address;
  const missing = unresolved && fresh && complete(check) && !has(check, initialTask);
  const whole = evidence ? evidence.check : check, request = evidence?.request;
  useEffect(() => { if (missing) request?.(); }, [missing, request]);
  const gone = missing && complete(whole) && !has(whole, initialTask);
  const remainingProduct = tasks.length > 0 ? productId : null;
  useEffect(() => { if (gone) returnFromMissingDetail(remainingProduct); }, [gone, remainingProduct, returnFromMissingDetail]);
  if (!unresolved) return null;
  if (gone) return "missing";
  return missing && evidence && !whole ? "evidence" : "unresolved";
}

/** 없어졌다고 알린 할 일이 새로 확인한 할 일에 다시 있으면 알림을 지운다. 다 읽지 못한 답이어도 있는 것은 있는 것이다. */
export function useReturned({ check, fresh }: Checked) {
  const { missed, miss } = useHomeSelection(), returned = missed !== null && fresh && check !== null && has(check, missed);
  useEffect(() => { if (returned) miss(null); }, [returned, miss]);
}
/**
 * 보던 할 일이 다시 읽은 할 일에 없으면 목록 위에 알린다(R422). 고른 칸에서만 빠진 것은 없어진 것이 아니라서 전체 할 일에서 찾는다.
 * picked는 고른 상품이나 줄이고, tasks는 거기에 보이는 할 일이다. 다시 확인하는 중이거나 sure가 아니면 못 읽은 할 일일 수 있어 판단은 미루고, 그 사이 보는 할 일이 바뀐 것만 적어 둔다.
 * 보던 것이 하나도 남지 않으면 onEmpty를 부른다. 펼친 할 일을 바꾸는 함수와 전체 근거가 필요한지를 돌려준다.
 */
export function useViewed(picked: string, tasks: DetailTask[], { check, fresh }: Checked, sure: boolean, onEmpty?: () => void, evidence?: TaskEvidence) {
  const { miss } = useHomeSelection();
  const { entry } = useClaimDelivery();
  const viewed = useRef<{ picked: string; key: string } | null>(null), [open, setOpen] = useState<{ key: string | null; chosen: boolean } | null>(null);
  const count = tasks.length, openKey = open && (open.key ?? folded);
  const shown = count === 1 ? taskIdentity(tasks[0]!) : openKey === folded || tasks.some(task => taskIdentity(task) === openKey) ? openKey : null;
  const chosen = open?.chosen === true && openKey === shown;
  const whole = evidence ? evidence.check : check, request = evidence?.request;
  const before = viewed.current?.picked === picked ? viewed.current.key : undefined;
  const needsEvidence = Boolean(evidence && whole === null && sure && check && before !== undefined && (before === folded ? !count : !has(check, before)));
  useReturned({ check, fresh });
  useEffect(() => {
    if (viewed.current?.picked !== picked) viewed.current = null;
    if (!check) return;
    const before = viewed.current?.key, missing = before !== undefined && (before === folded ? !count : !has(check, before));
    if (missing && fresh && sure && whole === null) request?.();
    const gone = missing && (before === folded || whole === null || !has(whole, before));
    const certain = fresh && sure && complete(whole);
    if (gone && certain) {
      viewed.current = null;
      if (entry?.taskKey !== before || entry.picked !== picked) {
        miss(before);
        if (!count) onEmpty?.();
      }
    }
    // 확정 전 답에서 보던 것이 안 보여 저절로 펼쳐진 것은 보던 것이 아니다. 판매자가 직접 펼쳤으면 그것이 보던 것이다.
    if (count && shown !== null && (!gone || certain || chosen)) viewed.current = { picked, key: shown };
  }, [picked, check, whole, request, fresh, sure, count, shown, chosen, miss, onEmpty, entry]);
  const onOpen = useCallback((key: string | null, chosen: boolean) => setOpen({ key, chosen }), []);
  return { onOpen, needsEvidence };
}
