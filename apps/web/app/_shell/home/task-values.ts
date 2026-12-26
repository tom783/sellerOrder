import type { IndexProduct } from "../api.ts";
import type { DetailTask } from "./product-tasks.ts";
import { latest, valueText, type Value } from "./use-checked-read.ts";
import { dueLabel, taskName, whenLabel } from "./task-format.ts";
import type { TaskRow } from "./task-detail.tsx";

/** 여러 종류가 함께 쓰는 정보 줄의 값. */
export const unknown = "확인 못 함";
export const taskRow = (task: DetailTask): [string, string] => ["처리할 일", `${taskName(task)} · 1건`];
export function optionNames(task: DetailTask, productId: string | null) {
  const names = task.products.filter(product => product.productId === productId).map(product => product.optionName);
  return names.length > 0 && names.every(Boolean) ? names.join(" · ") : null;
}
/** 상품과 연결되지 않은 주문은 판매처 옵션을 둔다. 옵션이 없는 판매면 줄이 없다. */
export function optionRow(task: DetailTask, productId: string | null): TaskRow {
  const listed = task.listing?.optionName ?? task.target?.listingIdentity?.optionText;
  if (task.relation === "unlinked_sale" || task.relation === "unlinked_claim") return listed !== "" && ["판매처 옵션", listed ?? unknown];
  return ["판매 옵션", optionNames(task, productId) ?? unknown];
}
/** 할 일이 걸린 판매처. 할 일마다 주지 않는 옛 서버에서만 상품의 판매처를 쓴다. 빈 목록은 확인된 없음이라 줄이 없다. */
export function channelRow({ salesChannels }: DetailTask, product: Value<IndexProduct>): TaskRow {
  if (salesChannels) return salesChannels.length > 0 && ["판매채널", salesChannels.map(channel => channel.name).join(" · ")];
  return ["판매채널", salesChannels === null ? unknown : valueText(product, data => data.salesChannels.join(" · ") || null)];
}
/** 판매처 주문번호가 없는 주문(직접·SNS)이면 줄이 없다. */
export const orderRow = ({ detail }: DetailTask): TaskRow => detail?.orderNumber !== null && ["주문번호", detail?.orderNumber ?? unknown];
export const supplierName = ({ detail }: DetailTask) => detail?.supplier?.name ?? unknown;
/** 클레임의 할 일이 함께 쓰는 앞 줄. */
export const claimRows = ({ task, productId, product, single }: { task: DetailTask; productId: string | null; product: Value<IndexProduct>; single: boolean }): TaskRow[] =>
  [single && taskRow(task), optionRow(task, productId), channelRow(task, product), orderRow(task)];
/** 공급처와 연락처. 직접 보낸 주문처럼 공급처가 없는 할 일은 서버가 공급처를 주지 않고 두 줄 모두 없다. 연락처를 주는 계약은 아직 없다. */
export const supplierRows = (task: DetailTask, contact = unknown): TaskRow[] => task.detail && task.detail.supplier === undefined ? [] : [["공급처", supplierName(task)], ["연락처", contact]];
/** 송장. 택배사 코드는 판매처가 쓰는 택배사 이름 그대로다. 송장이 없는 할 일이면 줄이 없다. */
export const shipmentText = ({ detail }: DetailTask) => detail?.shipment ? `${detail.shipment.carrierCode} ${detail.shipment.trackingNumber}` : unknown;
export const shipmentRow = (task: DetailTask): TaskRow => (!task.detail || task.detail.shipment !== undefined) && ["송장", shipmentText(task)];
/** 기다리는 주문과 그 가운데 가장 이른 발송 기한. 기한은 모르면 줄이 없다. */
export function waitingRows({ detail }: DetailTask, now: number): TaskRow[] {
  const waiting = detail?.waitingOrderCount, due = detail?.earliestShippingDeadline;
  return [["기다리는 주문", typeof waiting === "number" ? `${waiting.toLocaleString("ko-KR")}건` : unknown], due ? ["가장 이른 발송 기한", dueLabel(due, now)] : false];
}
/** 판매 옵션이 둘 이상인 상품에만 두는 판매 옵션. 재고의 할 일이 쓴다. */
export const severalOptionsRow = (task: DetailTask, productId: string | null, product: Value<IndexProduct>): TaskRow =>
  (latest(product)?.optionCount ?? (optionNames(task, productId) === null ? 1 : 2)) > 1 && optionRow(task, productId);
/** 클레임의 처리 기한. 클레임의 기한이 아니거나 모르면 줄이 없다. */
export const claimDueRow = (label: string, { deadline }: DetailTask, now: number): TaskRow =>
  deadline?.kind.endsWith("_claim") === true && [label, dueLabel(deadline.when, now)];
/** 취소의 처리 기한. 모르면 발송 기한이고, 둘 다 모르면 줄이 없다(R406, R422, R426). */
export const cancelDueRow = (label: string, task: DetailTask, now: number): TaskRow => claimDueRow(label, task, now) || task.deadline?.kind === "shipping" && shippingDueRow(task, now);
/** 주문의 발송 기한. 교환 재발송이면 교환 처리 기한이다. 모르면 줄이 없다(R422). */
export function shippingDueRow({ deadline }: DetailTask, now: number): TaskRow {
  if (deadline?.kind === "exchange_claim") return ["교환 처리 기한", dueLabel(deadline.when, now)];
  return deadline?.kind === "shipping" && ["발송 기한", dueLabel(deadline.when, now)];
}
export const nextDispatchText = (next: { state: string; at: string | null } | null | undefined, now: number) =>
  next?.state === "scheduled" ? whenLabel(next.at!, now) : next?.state === "none" ? "예정 없음" : null;
export const recentSalesRow = (recent: Value<IndexProduct>): [string, string] => ["최근 30일 판매", valueText(recent, ({ revenue }) => revenue.salesAmount
  && `${revenue.salesAmount.amount.toLocaleString("ko-KR")}원${revenue.unknownAmountCount > 0 ? ` · 미확인 ${revenue.unknownAmountCount}건 제외` : ""}`)];
