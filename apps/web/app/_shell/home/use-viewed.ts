"use client";
import { useEffect, useRef, useState } from "react";
import type { DetailTask, ShownTasks } from "./product-tasks.ts";
import { useHomeSelection } from "./selection-state.tsx";
import { taskIdentity } from "./task-rows.ts";

const folded = "folded";
/**
 * 보던 할 일이 다시 읽은 할 일에 없으면 목록 위에 알린다(R422). 고른 칸에서만 빠진 것은 없어진 것이 아니라서 전체 할 일에서 찾는다.
 * picked는 고른 상품이나 줄이고, tasks는 거기에 보이는 할 일이다. sure가 아니면 못 읽은 할 일일 수 있어 판단하지 않는다. 보던 것이 하나도 남지 않으면 onEmpty를 부른다.
 */
export function useViewed(picked: string, tasks: DetailTask[], { check, fresh }: Pick<ShownTasks, "check" | "fresh">, sure: boolean, onEmpty?: () => void) {
  const { miss } = useHomeSelection();
  const viewed = useRef<{ picked: string; key: string } | null>(null), [open, setOpen] = useState<string | null>();
  const shown = tasks.length === 1 ? taskIdentity(tasks[0]!) : open === null ? folded : tasks.some(task => taskIdentity(task) === open) ? open! : null;
  const count = tasks.length;
  useEffect(() => {
    if (viewed.current?.picked !== picked) viewed.current = null;
    if (!check || !fresh || !sure) return;
    const before = viewed.current?.key;
    if (before !== undefined && (before === folded ? !count : !check.items.some(task => taskIdentity(task) === before))) {
      viewed.current = null;
      miss();
      if (!count) onEmpty?.();
    }
    if (count && shown !== null) viewed.current = { picked, key: shown };
  }, [picked, check, fresh, sure, count, shown, miss, onEmpty]);
  return setOpen;
}
