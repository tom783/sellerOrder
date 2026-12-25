import type { IndexProduct } from "../api.ts";
import type { DetailTask } from "./product-tasks.ts";
import { valueText, type Value } from "./use-checked-read.ts";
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
/** 클레임의 처리 기한. 클레임의 기한이 아니거나 모르면 줄이 없다. */
export const claimDueRow = (label: string, { deadline }: DetailTask, now: number): TaskRow =>
  deadline?.kind.endsWith("_claim") === true && [label, dueLabel(deadline.when, now)];
/** 주문의 발송 기한. 교환 재발송이면 교환 처리 기한이다. */
export function shippingDueRow({ deadline }: DetailTask, now: number): TaskRow {
  if (deadline?.kind === "exchange_claim") return ["교환 처리 기한", dueLabel(deadline.when, now)];
  return ["발송 기한", deadline?.kind === "shipping" ? dueLabel(deadline.when, now) : unknown];
}
export const nextDispatchText = (next: { state: string; at: string | null } | null | undefined, now: number) =>
  next?.state === "scheduled" ? whenLabel(next.at!, now) : next?.state === "none" ? "예정 없음" : null;
export const recentSalesRow = (recent: Value<IndexProduct>): [string, string] => ["최근 30일 판매", valueText(recent, ({ revenue }) => revenue.salesAmount
  && `${revenue.salesAmount.amount.toLocaleString("ko-KR")}원${revenue.unknownAmountCount > 0 ? ` · 미확인 ${revenue.unknownAmountCount}건 제외` : ""}`)];
