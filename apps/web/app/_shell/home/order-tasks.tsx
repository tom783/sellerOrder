"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { workHref } from "../navigation.ts";
import { useWorkData } from "../work-data.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { TaskReason, TaskRows } from "./task-detail.tsx";
import { dayLabel, dueLabel, whenLabel } from "./task-format.ts";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { channelRow, nextDispatchText, optionRow, orderRow, recentSalesRow, shippingDueRow, supplierName, taskRow, unknown } from "./task-values.ts";

/** 상품과 주문의 할 일 상세. 글은 COPY의 종류별 상세, 정보 줄은 SERVICE_SPEC "할 일의 상세" 표를 따른다. 서버가 없는 버튼과 입력 칸은 두지 않는다(R371). */

function soldOutReason({ detail, reason }: DetailTask) {
  const answer = detail?.supplierAnswer;
  switch (answer?.reasonCode) {
    case "sold_out": return "공급처가 품절이라고 답했어요";
    case "discontinued": return "공급처가 판매 종료라고 답했어요";
    case "undeliverable_area": return "공급처가 배송할 수 없는 지역이라고 답했어요";
    case "custom": return answer.reasonText ? `공급처가 “${answer.reasonText}”라고 답했어요` : reason;
    default: return reason;
  }
}
/** 품절(공급사 품절). */
export function SoldOut({ task, productId, product, single, now }: TaskBodyProps) {
  const answeredAt = task.detail?.supplierAnswer?.answeredAt;
  return <>
    <TaskReason urgent={task.urgent} icon="sales">{soldOutReason(task)}</TaskReason>
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(task, product), orderRow(task),
      ["공급처", `${supplierName(task)}${answeredAt ? ` · ${whenLabel(answeredAt, now)}에 답함` : ""}`], shippingDueRow(task, now)]} />
  </>;
}

const missing = {
  missing_supplier: { name: "공급처", reason: "공급처가 없어 발주할 수 없어요" }, missing_order_time: { name: "발주 시각", reason: "발주 시각이 없어 발주할 수 없어요" },
  missing_item_name: { name: "품목명", reason: "품목명이 없어 발주할 수 없어요" }, missing_sku: { name: "상품 코드", reason: "상품 코드가 없어 발주할 수 없어요" },
};
export type MissingKind = keyof typeof missing;
export const isMissingKind = (kind: string | null | undefined): kind is MissingKind => typeof kind === "string" && kind in missing;
/** 공급처 · 발주 시각 · 품목명 · 상품 코드 없음. */
export function MissingSetup({ task, productId, product, recent, single }: TaskBodyProps) {
  const fields = task.detail?.missingFields;
  return <>
    <TaskReason urgent={task.urgent} icon="products">{isMissingKind(task.badgeKind) ? missing[task.badgeKind].reason : task.reason}</TaskReason>
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(task, product),
      ["비어 있는 것", fields ? fields.map(field => missing[`missing_${field}`].name).join(" · ") : unknown], recentSalesRow(recent)]} />
  </>;
}

/** 연결 필요. 가장 이른 발송 기한은 모르면 줄이 없다. */
export function ConnectionRequired({ task, productId, product, single, now }: TaskBodyProps) {
  const waiting = task.detail?.waitingOrderCount, due = task.detail?.earliestShippingDeadline;
  return <>
    <TaskReason urgent={task.urgent} icon="products">판매처 상품이 내 상품과 연결되지 않아 발주할 수 없어요</TaskReason>
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(task, product),
      ["기다리는 주문", typeof waiting === "number" ? `${waiting.toLocaleString("ko-KR")}건` : unknown], due ? ["가장 이른 발송 기한", dueLabel(due, now)] : false]} />
  </>;
}
export function ConnectProduct() {
  const search = useSearchParams(), { home, setConnectionSnapshot } = useWorkData();
  return <Link className="primary-action" href={workHref("/products/mapping", new URLSearchParams(search), null)} scroll={false}
    onClick={() => setConnectionSnapshot(home.state.status === "ready" ? home.state.data.connectionSummary.snapshot : undefined)}>상품 연결하기</Link>;
}

/** 송장 입력(직접 보내는 주문). 택배사와 송장번호 칸(task-fields.tsx)은 저장할 서버가 생기면 더한다. */
export function TrackingInput({ task, productId, product, single, now }: TaskBodyProps) {
  const orderedOn = task.orderedAt && new Date(Date.parse(task.orderedAt) + 9 * 3_600_000).toISOString().slice(0, 10);
  const known = task.deadline?.kind === "shipping" || task.deadline?.kind === "exchange_claim";
  return <>
    <TaskReason urgent={task.urgent} icon="sales">직접 보내는 주문이에요. 보낸 뒤 송장을 넣어 주세요</TaskReason>
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(task, product), orderRow(task),
      known ? shippingDueRow(task, now) : ["주문한 날", orderedOn ? dayLabel(orderedOn, now) : unknown]]} />
  </>;
}

/** 발주서 빈칸. 빠진 칸은 저장할 서버가 생기면 더한다. */
export function SheetBlank({ task, productId, product, single, now }: TaskBodyProps) {
  return <>
    <TaskReason urgent={task.urgent} icon="sales">공급처 발주서에 꼭 필요한 칸이 비어 있어요</TaskReason>
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(task, product), orderRow(task),
      ["공급처", supplierName(task)], ["발주 시각", nextDispatchText(task.detail?.nextDispatch, now) ?? unknown]]} />
  </>;
}
