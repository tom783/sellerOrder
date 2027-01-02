"use client";
import type { ComponentType } from "react";
import type { IndexProduct } from "../api.ts";
import { isClosedTask, type ClaimTask } from "../home-api.ts";
import { LowStock } from "./low-stock.tsx";
import { CollectionDelayed, CollectionNotice, ResumeNotice, SendBack } from "./claim-followup-tasks.tsx";
import { AlreadyShipped, CanceledShipment, CancelWhileSending, ClaimCheck } from "./claim-check-tasks.tsx";
import { CancelBlock, CancelUndelivered, isReturnReady, ReturnCheck } from "./claim-tasks.tsx";
import { ConnectionCheck, isProductRemoved } from "./connection-check.tsx";
import { ConnectionRequired, ConnectProduct, isMissingKind, MissingSetup, SheetBlank, SoldOut, TrackingInput } from "./order-tasks.tsx";
import { BothSoldOut, isPartnerSoldOut, PartnerSoldOut, StockSoldOut } from "./out-of-stock.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { ShippingDeadline } from "./shipping-deadline.tsx";
import { StockCheck, StockDiscrepancy } from "./stock-tasks.tsx";
import { sharedTitle, SupplierNoResponse } from "./supplier-no-response.tsx";
import { SupplyChanged, SupplyRemoved } from "./supply-tasks.tsx";
import { TaskReason, TaskResolved, TaskRows } from "./task-detail.tsx";
import { claimTaskOf, taskName } from "./task-format.ts";
import { TrackingApplyCheck, TrackingCheck } from "./tracking-tasks.tsx";
import { unrelatedTaskNote } from "./unrelated-tasks.tsx";
import { UnbuiltTask } from "./unbuilt-task.tsx";
import type { CheckedRead, Value } from "./use-checked-read.ts";

export type TaskBodyProps = {
  task: DetailTask; /** null이면 상품과 연결되지 않은 할 일이다. */ productId: string | null; product: Value<IndexProduct>;
  /** 최근 30일 판매. 주소에 고른 기간이 있어도 늘 최근 30일이다. */
  recent: Value<IndexProduct>;
  /** 펼친 상세가 이미 요청한 기간 없는 상품 읽기. */
  recentProductRead?: CheckedRead<IndexProduct>;
  /** 상품 개요에서 이미 시작한 표시 기간 읽기. */
  displayProductRead?: CheckedRead<IndexProduct>;
  /** 할 일이 하나뿐인가. 여럿이면 상자의 이름 줄이 처리할 일을 말한다. */
  single: boolean; now: number;
  /** 몇 번째 확인인가. 종류마다 따로 읽는 값도 이것이 바뀌면 다시 읽는다. */
  round: number; fresh: boolean;
};
export type TaskKindView = {
  /** 머리의 글. 없으면 "선택한 상품 / 상품 상세"다. */
  head?: string;
  /** 할 일이 하나뿐일 때의 제목. 없으면 상품 이름이다. */
  title?: (task: DetailTask) => string;
  /** 상품 사진을 두는 종류인가. */
  photo?: boolean;
  /** 최근 30일 판매를 이 상세에 보이는가. */
  recentSales?: boolean;
  /** 상품 조회에서 가져오는 상세 줄. 판매채널은 할 일에 없을 때만 가져온다. */
  productRows?: "channels" | "options";
  /** 까닭 글과 정보 줄. */
  Body: ComponentType<TaskBodyProps>;
  /** 버튼 자리에 놓을 버튼. 이번에 확인한 할 일일 때만 보인다. */
  Actions?: ComponentType<TaskBodyProps>;
};
const shippingDeadline: TaskKindView = { photo: true, Body: ShippingDeadline, recentSales: true };
const lowStock: TaskKindView = { Body: LowStock, recentSales: true };
const unbuilt: TaskKindView = { Body: UnbuiltTask };
const soldOut: TaskKindView = { Body: SoldOut, productRows: "channels" };
const cancelBlock: TaskKindView = { Body: CancelBlock, productRows: "channels" };
const cancelUndelivered: TaskKindView = { Body: CancelUndelivered, productRows: "channels" };
const returnCheck: TaskKindView = { Body: ReturnCheck, productRows: "channels" };
const missingSetup: TaskKindView = { Body: MissingSetup, recentSales: true };
const connectHead = "선택한 상품 / 연결할 상품";
const connectionRequired: TaskKindView = { head: connectHead, Body: ConnectionRequired, productRows: "channels", Actions: ConnectProduct };
const trackingInput: TaskKindView = { Body: TrackingInput, productRows: "channels" };
const sheetBlank: TaskKindView = { Body: SheetBlank, productRows: "channels" };
const supplierNoResponse: TaskKindView = { head: "선택한 할 일 / 공급처 응답 없음", title: sharedTitle, Body: SupplierNoResponse };
const connectionCheck: TaskKindView = { Body: ConnectionCheck, productRows: "channels" };
const productRemoved: TaskKindView = { head: connectHead, Body: ConnectionCheck, productRows: "channels" };
const trackingCheck: TaskKindView = { Body: TrackingCheck, productRows: "channels" };
const trackingApplyCheck: TaskKindView = { Body: TrackingApplyCheck, productRows: "channels" };
const claimCheck: TaskKindView = { Body: ClaimCheck, productRows: "channels" };
/** 재고의 할 일. 제 종류(taskKind)만으로 가려지고 값은 재고에서 읽는다. */
const stockViews: Record<string, TaskKindView> = { inventory_low_stock: lowStock, inventory_reconfirmation: { Body: StockCheck, productRows: "options" }, inventory_discrepancy: { Body: StockDiscrepancy, productRows: "options" } };
/** 거래처 상품의 할 일. 지금 서버는 종류만 주고 상세의 값(detail)은 주지 않는다. 그때는 모두 모른다고 적는 대신 바로가기가 있는 모습을 보인다. */
const supplyViews: Record<string, TaskKindView> = { supply_product_reconfirmation: { Body: SupplyChanged }, supply_connection_removed: { Body: SupplyRemoved } };
const stockSoldOut: TaskKindView = { Body: StockSoldOut, recentSales: true }, partnerSoldOut: TaskKindView = { Body: PartnerSoldOut }, bothSoldOut: TaskKindView = { Body: BothSoldOut };
/** 재고 품절과 거래처 재고 품절. 거래처의 것은 위와 같이 상세의 값이 있을 때만 연다. */
function soldOutView(task: DetailTask) {
  if (!isPartnerSoldOut(task)) return stockSoldOut;
  return !task.detail ? unbuilt : task.stockCauses!.includes("own") ? bothSoldOut : partnerSoldOut;
}
/** 취소 확인. 모르는 종류는 서버의 까닭만 보인다. */
const cancelChecks: Partial<Record<ClaimTask, TaskKindView>> = {
  cancel_while_sending: { Body: CancelWhileSending, productRows: "channels" }, already_shipped: { Body: AlreadyShipped, productRows: "channels" }, canceled_shipment: { Body: CanceledShipment, productRows: "channels" }, claim_check: claimCheck, shipment_resume_notice: { Body: ResumeNotice, productRows: "channels" },
};
/** 반품 확인과 교환 확인 가운데 확인 결과를 보고 판매처에서 처리하는 일이 아닌 것. */
const returnChecks: Partial<Record<ClaimTask, TaskKindView>> = { collection_notice: { Body: CollectionNotice, productRows: "channels" }, collection_delayed: { Body: CollectionDelayed, productRows: "channels" }, send_back_to_customer: { Body: SendBack, productRows: "channels" } };
function returnView(task: DetailTask) {
  const kind = claimTaskOf(task);
  // 반품의 클레임 확인 필요는 정한 글이 없다.
  if (kind === "claim_check" && task.badgeKind === "exchange_check") return claimCheck;
  return returnChecks[kind!] ?? (isReturnReady(task) ? returnCheck : null);
}

/** 배지 종류로 가려지는 상세. 어느 묶음에 있든 제 까닭과 처리할 일을 보인다. */
function badgeView(task: DetailTask): TaskKindView | null {
  if (isMissingKind(task.badgeKind)) return missingSetup;
  switch (task.badgeKind) {
    case "out_of_stock": return task.taskKind ? null : soldOut;
    case "cancel_block": return task.detail?.supplierAnswer?.state === "needs_delivery" ? cancelUndelivered : cancelBlock;
    case "return_check": case "exchange_check": return returnView(task);
    case "cancel_check": return cancelChecks[claimTaskOf(task)!] ?? null;
    case "connection_required": return connectionRequired;
    case "connection_check": return isProductRemoved(task) ? productRemoved : connectionCheck;
    case "tracking_check": return trackingCheck;
    case "tracking_apply_check": return trackingApplyCheck;
    case "tracking_input": return trackingInput;
    case "order_sheet_blank": return sheetBlank;
    case "supplier_no_response": return supplierNoResponse;
    default: return null;
  }
}
/** SERVICE_SPEC "할 일의 상세"에 제 줄이 있고 계약으로 가려지는 종류. 상세를 아직 만들지 않았어도 발송 마감으로 보이지 않는다. */
const hasOwnDetail = (task: DetailTask) => Boolean(task.taskKind) || task.category === "송장" || task.category === "클레임";
/** 종료된 일은 처리 부품을 열지 않고 이미 받은 정보만 보여 준다. */
function ClosedTask({ task, productId, single }: TaskBodyProps) {
  const option = task.products.find(product => product.productId === productId)?.optionName ?? task.listing?.optionName ?? task.target?.listingIdentity?.optionText;
  const channels = task.salesChannels?.map(channel => channel.name).join(" · ");
  const order = task.detail?.orderNumber;
  const showKind = single && task.relation !== "unrelated";
  return <><TaskResolved />{(showKind || option || channels || order) && <TaskRows rows={[
    showKind && ["처리할 일", taskName(task)], !!option && ["판매 옵션", option], !!channels && ["판매채널", channels], !!order && ["주문번호", order],
  ]} />}</>;
}
const closed: TaskKindView = { Body: ClosedTask };
const closedDispatch: TaskKindView = { ...closed, head: "발주 요약" };
function OpenUnrelatedTask({ task, now }: TaskBodyProps) {
  return <TaskReason urgent={task.urgent} icon="settings">{unrelatedTaskNote(task, now) ?? task.reason}</TaskReason>;
}
const unrelated: TaskKindView = { Body: OpenUnrelatedTask, head: "상품과 무관한 할 일" };
const closedUnrelated: TaskKindView = { ...unrelated, Body: ClosedTask };

/** 할 일의 종류를 고르는 한 곳. 새 종류는 여기에 더한다. */
export function taskKindView(task: DetailTask): TaskKindView {
  if (isClosedTask(task.state)) {
    if (task.group === "pending_dispatch" || task.taskKind === "dispatch_after_due") return closedDispatch;
    return task.relation === "unrelated" ? closedUnrelated : closed;
  }
  if (task.newer) return unbuilt;
  if (task.relation === "unrelated") return unrelated;
  const kind = task.taskKind ?? "", own = (kind === "inventory_out_of_stock" ? soldOutView(task) : stockViews[kind]) ?? (task.detail && supplyViews[kind]) ?? badgeView(task);
  if (own) return own;
  // 발송 기한을 넘기는 발주(send_batch)는 같은 묶음에 있어도 발주서의 할 일이다.
  if (task.group === "shipping_deadline" && !hasOwnDetail(task) && !task.dispatchAttention && task.processingAction !== "send_batch") return shippingDeadline;
  return unbuilt;
}
