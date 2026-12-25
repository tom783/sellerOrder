import type { IndexProduct } from "../api.ts";
import type { DetailTask } from "./product-tasks.ts";
import { valueText, type Value } from "./use-checked-read.ts";
import { taskName } from "./task-format.ts";

/** 여러 종류가 함께 쓰는 정보 줄의 값. */
export const taskRow = (task: DetailTask): [string, string] => ["처리할 일", `${taskName(task)} · 1건`];
export function optionNames(task: DetailTask, productId: string) {
  const names = task.products.filter(product => product.productId === productId).map(product => product.optionName);
  return names.length > 0 && names.every(Boolean) ? names.join(" · ") : null;
}
export const optionRow = (task: DetailTask, productId: string): [string, string] => ["판매 옵션", optionNames(task, productId) ?? "확인 못 함"];
export const channelRow = (product: Value<IndexProduct>): [string, string] => ["판매채널", valueText(product, data => data.salesChannels.join(" · ") || null)];
export const recentSalesRow = (recent: Value<IndexProduct>): [string, string] => ["최근 30일 판매", valueText(recent, ({ revenue }) => revenue.salesAmount
  && `${revenue.salesAmount.amount.toLocaleString("ko-KR")}원${revenue.unknownAmountCount > 0 ? ` · 미확인 ${revenue.unknownAmountCount}건 제외` : ""}`)];
