"use client";
import type { ComponentType } from "react";
import type { IndexProduct } from "../api.ts";
import { LowStock } from "./low-stock.tsx";
import { CancelBlock, CancelUndelivered, isReturnReady, ReturnCheck } from "./claim-tasks.tsx";
import { ConnectionRequired, ConnectProduct, isMissingKind, MissingSetup, SheetBlank, SoldOut, TrackingInput } from "./order-tasks.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { ShippingDeadline } from "./shipping-deadline.tsx";
import { sharedTitle, SupplierNoResponse } from "./supplier-no-response.tsx";
import { UnbuiltTask } from "./unbuilt-task.tsx";
import type { Value } from "./use-checked-read.ts";

export type TaskBodyProps = {
  task: DetailTask; /** null이면 상품과 연결되지 않은 할 일이다. */ productId: string | null; product: Value<IndexProduct>;
  /** 최근 30일 판매. 주소에 고른 기간이 있어도 늘 최근 30일이다. */
  recent: Value<IndexProduct>;
  /** 할 일이 하나뿐인가. 여럿이면 상자의 이름 줄이 처리할 일을 말한다. */
  single: boolean; now: number;
  /** 몇 번째 확인인가. 종류마다 따로 읽는 값도 이것이 바뀌면 다시 읽는다. */
  round: number;
};
export type TaskKindView = {
  /** 머리의 글. 없으면 "선택한 상품 / 상품 상세"다. */
  head?: string;
  /** 할 일이 하나뿐일 때의 제목. 없으면 상품 이름이다. */
  title?: (task: DetailTask) => string;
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
const soldOut: TaskKindView = { Body: SoldOut };
const cancelBlock: TaskKindView = { Body: CancelBlock };
const cancelUndelivered: TaskKindView = { Body: CancelUndelivered };
const returnCheck: TaskKindView = { Body: ReturnCheck };
const missingSetup: TaskKindView = { Body: MissingSetup };
const connectionRequired: TaskKindView = { head: "선택한 상품 / 연결할 상품", Body: ConnectionRequired, Actions: ConnectProduct };
const trackingInput: TaskKindView = { Body: TrackingInput };
const sheetBlank: TaskKindView = { Body: SheetBlank };
const supplierNoResponse: TaskKindView = { head: "선택한 할 일 / 공급처 응답 없음", title: sharedTitle, Body: SupplierNoResponse };

/** 배지 종류로 가려지는 상세. 어느 묶음에 있든 제 까닭과 처리할 일을 보인다. 여기에 없는 종류는 T277-257이 만든다. */
function badgeView(task: DetailTask): TaskKindView | null {
  if (isMissingKind(task.badgeKind)) return missingSetup;
  switch (task.badgeKind) {
    // 재고 품절과 거래처 재고 품절도 배지는 품절이지만 taskKind가 있다.
    case "out_of_stock": return task.taskKind ? null : soldOut;
    case "cancel_block": return task.detail?.supplierAnswer?.state === "needs_delivery" ? cancelUndelivered : cancelBlock;
    case "return_check": case "exchange_check": return isReturnReady(task) ? returnCheck : null;
    case "connection_required": return connectionRequired;
    case "tracking_input": return trackingInput;
    case "order_sheet_blank": return sheetBlank;
    case "supplier_no_response": return supplierNoResponse;
    default: return null;
  }
}
/** SERVICE_SPEC "할 일의 상세"에 제 줄이 있고 계약으로 가려지는 종류. 상세를 아직 만들지 않았어도 발송 마감으로 보이지 않는다. */
const hasOwnDetail = (task: DetailTask) => Boolean(task.taskKind) || task.category === "송장" || task.category === "클레임";
/** 할 일의 종류를 고르는 한 곳. 새 종류는 여기에 더한다. */
export function taskKindView(task: DetailTask): TaskKindView {
  if (task.newer) return unbuilt;
  if (task.taskKind === "inventory_low_stock") return lowStock;
  const own = badgeView(task);
  if (own) return own;
  // 발송 기한을 넘기는 발주(send_batch)는 같은 묶음에 있어도 발주서의 할 일이다.
  if (task.group === "shipping_deadline" && !hasOwnDetail(task) && !task.dispatchAttention && task.processingAction !== "send_batch") return shippingDeadline;
  return unbuilt;
}
