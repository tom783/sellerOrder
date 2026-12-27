"use client";
import { useState } from "react";
import { soldOutStockRows } from "./low-stock.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { ReadRecheck } from "./read-recheck.tsx";
import { supplyRows } from "./supply-tasks.tsx";
import { TaskReason, TaskRows } from "./task-detail.tsx";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { Sentences } from "./task-text.tsx";
import { severalOptionsRow, waitingRows } from "./task-values.ts";
import { UnbuiltTask } from "./unbuilt-task.tsx";
import { useInventory } from "./use-inventory.ts";

/** 품절 가운데 내 재고(BR-020)와 거래처 재고(BR-021)의 상세. 공급처가 품절로 답한 주문은 order-tasks.tsx의 SoldOut이다. */
const own = ["재고가 없어요.", "들어온 물건이 있으면 입고를 넣어 주세요"], ownToo = ["내 재고도 없어요.", own[1]], partner = ["거래처 상품이 품절이에요.", "풀리면 기다리던 주문이 다음 발주에 들어가요"];
export const isPartnerSoldOut = ({ stockCauses }: DetailTask) => !!stockCauses?.includes("trading_partner");

/**
 * 재고 품절. "재고 확인하기"는 판매 옵션의 재고 화면이 생기면 Actions로 더한다.
 * 지금 서버는 종류와 원인만 주고 재고를 읽는 길이 없다. 다시 해도 읽을 수 없으면 모두 모른다고 적는 대신 바로가기가 있는 모습을 보인다.
 */
export function StockSoldOut(props: TaskBodyProps) {
  const { task, productId, product, recent, round } = props, read = useInventory(task, productId, round), { error, value } = read;
  // 다시 읽는 동안에는 앞의 모습을 그대로 둔다.
  const [closed, setClosed] = useState(false), unreadable = value.status === "loading" ? closed : !!error && !error.retryable;
  if (unreadable !== closed) setClosed(unreadable);
  if (unreadable) return <UnbuiltTask {...props} />;
  return <>
    <TaskReason urgent={task.urgent} icon="inventory"><Sentences parts={own} /></TaskReason>
    <TaskRows rows={[severalOptionsRow(task, productId, product), ...soldOutStockRows(read.value, recent)]} />
    <ReadRecheck target="stock" reads={[read]} />
  </>;
}
/** 거래처 재고 품절. "공급처 바꾸기"는 상품의 발주 설정 화면이 생기면 Actions로 더한다. */
export function PartnerSoldOut(props: TaskBodyProps) {
  const { task, now } = props;
  return <>
    <TaskReason urgent={task.urgent} icon="products"><Sentences parts={partner} /></TaskReason>
    <TaskRows rows={[...supplyRows(props), ...waitingRows(task, now)]} />
  </>;
}
/**
 * 내 재고와 거래처 재고가 함께 품절인 한 건. 기다리는 주문이 못 나가는 까닭인 거래처를 먼저 적고, 재고는 지금 재고와 추천 발주만 둔다(R447).
 * 하나만 풀리면 남은 쪽의 상세로 바뀐다. 버튼이 생기면 "공급처 바꾸기"가 주된 버튼이고 "재고 확인하기"가 다음이다.
 */
export function BothSoldOut(props: TaskBodyProps) {
  const { task, productId, recent, now, round } = props, read = useInventory(task, productId, round);
  const stock = soldOutStockRows(read.value, recent).filter(row => row && ["지금 재고", "추천 발주"].includes(row[0]));
  return <>
    <TaskReason urgent={task.urgent} icon="products"><Sentences apart parts={[<Sentences key="partner" parts={partner} />, <Sentences key="own" parts={ownToo} />]} /></TaskReason>
    <TaskRows rows={[...supplyRows(props), ...waitingRows(task, now), ...stock]} />
    <ReadRecheck target="stock" reads={[read]} />
  </>;
}
