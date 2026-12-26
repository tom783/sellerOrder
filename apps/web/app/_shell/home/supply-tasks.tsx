"use client";
import { MenuIcon } from "../menu-icon.tsx";
import { TaskReason, TaskRows, type TaskRow } from "./task-detail.tsx";
import { whenLabel } from "./task-format.ts";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { Changed, Sentences } from "./task-text.tsx";
import { optionRow, supplierName, taskRow, waitingRows } from "./task-values.ts";

/** 거래처 상품의 할 일이 함께 쓰는 앞 줄. 판매처마다 나뉘지 않는 일이라 판매채널 줄이 없다(SERVICE_SPEC "할 일의 상세"). */
export const supplyRows = ({ task, productId, single }: TaskBodyProps): TaskRow[] => [single && taskRow(task), optionRow(task, productId), ["거래처", supplierName(task)]];

/** 거래처 상품 바뀜. 무엇이 바뀌었는지 모르면 줄이 없고, 지금 값이 없어진 변경은 계약이 어느 칸인지 주지 않아 "규격 없음"(R447)이라고 적을 수 없으므로 뺀다(T277-315). */
export function SupplyChanged(props: TaskBodyProps) {
  const { task, now } = props, changes = task.detail?.supplyLink?.changes?.filter(({ now }) => now.trim());
  return <>
    <TaskReason urgent={task.urgent} icon="products"><Sentences parts={["거래처 상품이 바뀌었어요.", "맞는지 확인해 주세요"]} /></TaskReason>
    <TaskRows rows={[...supplyRows(props), !!changes?.length && ["바뀐 내용", changes.map((change, index) => <span key={index} className="task-value-line"><Changed {...change} /></span>)], ...waitingRows(task, now)]} />
  </>;
}

const unlinkers = { trading_partner: "거래처가 끊음", seller: "내가 끊음" };
/** 거래처 상품 연결 끊김. 다시 요청했으면 그 버튼이 있던 자리에 언제 요청했는지 적는다. */
export function SupplyRemoved(props: TaskBodyProps) {
  const { task, now } = props, link = task.detail?.supplyLink;
  const unlinked = [link?.unlinkedAt && whenLabel(link.unlinkedAt, now), link?.unlinkedBy && unlinkers[link.unlinkedBy]].filter(Boolean).join(" · ");
  return <>
    <TaskReason urgent={task.urgent} icon="products">거래처 상품 연결이 끊겨 발주할 수 없어요</TaskReason>
    <TaskRows rows={[...supplyRows(props), ["끊긴 때", unlinked || "확인 못 함"], ...waitingRows(task, now)]} />
    {link?.requestedAt && <p className="task-result"><MenuIcon name="circle-check" />다시 요청했어요 · {whenLabel(link.requestedAt, now)}</p>}
  </>;
}
