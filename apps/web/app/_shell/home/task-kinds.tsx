"use client";
import type { ComponentType } from "react";
import type { IndexProduct } from "../api.ts";
import { LowStock } from "./low-stock.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { ShippingDeadline } from "./shipping-deadline.tsx";
import { UnbuiltTask } from "./unbuilt-task.tsx";
import type { Value } from "./use-checked-read.ts";

export type TaskBodyProps = {
  task: DetailTask; productId: string; product: Value<IndexProduct>;
  /** 최근 30일 판매. 주소에 고른 기간이 있어도 늘 최근 30일이다. */
  recent: Value<IndexProduct>;
  /** 할 일이 하나뿐인가. 여럿이면 상자의 이름 줄이 처리할 일을 말한다. */
  single: boolean; now: number;
  /** 몇 번째 확인인가. 종류마다 따로 읽는 값도 이것이 바뀌면 다시 읽는다. */
  round: number;
};
export type TaskKindView = {
  /** 상품 사진을 두는 종류인가. */
  photo?: boolean;
  /** 까닭 글과 정보 줄. */
  Body: ComponentType<TaskBodyProps>;
  /** 버튼 자리에 놓을 버튼. 이번에 확인한 할 일일 때만 보인다. */
  Actions?: ComponentType<TaskBodyProps>;
};
const shippingDeadline: TaskKindView = { photo: true, Body: ShippingDeadline };
const lowStock: TaskKindView = { Body: LowStock };
const unbuilt: TaskKindView = { Body: UnbuiltTask };

/** SERVICE_SPEC "할 일의 상세"에 제 줄이 있고 계약으로 가려지는 종류. 어느 묶음에 있든 제 까닭과 처리할 일을 보인다. */
const hasOwnDetail = (task: DetailTask) => Boolean(task.taskKind) || task.category === "송장" || task.category === "클레임";
/** 할 일의 종류를 고르는 한 곳. 새 종류는 여기에 더한다(T277-252). */
export function taskKindView(task: DetailTask): TaskKindView {
  if (task.newer) return unbuilt;
  if (task.taskKind === "inventory_low_stock") return lowStock;
  // 발송 기한을 넘기는 발주(send_batch)는 같은 묶음에 있어도 발주서의 할 일이다.
  if (task.group === "shipping_deadline" && !hasOwnDetail(task) && !task.dispatchAttention && task.processingAction !== "send_batch") return shippingDeadline;
  return unbuilt;
}
