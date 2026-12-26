import { z } from "zod";
import type { components } from "../api.generated.ts";

/** COPY의 빠진 까닭. 객체의 차례는 발주 요약에 보이는 차례와 같다. */
const reasons = {
  marketplace_canceled: "판매처에서 취소되어 보내지 않음",
  marketplace_shipped: "판매처에서 이미 발송되어 보내지 않음",
  cancel_requested: "취소 요청이 있어 보내지 않음",
  ship_check: "이미 보냈는지 확인해야 해서 보내지 않음",
  recipient_unavailable: "받는 사람 정보를 가져오지 못해 보내지 않음",
  exchange_check: "교환을 확인해야 해서 보내지 않음",
  mapping_required: "상품 연결이 안 되어 보내지 않음",
  quantity_unknown: "수량을 확인하지 못해 보내지 않음",
  missing_supplier: "공급처가 정해지지 않아 보내지 않음",
  supply_connection_removed: "거래처 상품 연결이 끊겨 보내지 않음",
  supply_product_changed: "거래처 상품이 바뀌어 보내지 않음",
  supply_out_of_stock: "거래처 상품이 품절이라 보내지 않음",
  template_required_empty: "양식 필수 칸 비어 있음",
  recheck_failed: "판매처에서 확인하지 못해 보내지 않음",
} satisfies Record<components["schemas"]["HomeExcludedReason"], string>;

const count = z.number().int().nonnegative();
const reason = z.enum(Object.keys(reasons) as (keyof typeof reasons)[]);
const row = z.object({
  displayName: z.string().min(1).max(200), productId: z.string().min(1).nullable(), reason: reason.nullable().catch(null),
  orderCount: count.positive(), taskState: z.enum(["available", "none", "uncollected"]).nullable().catch(null), taskId: z.string().min(1).nullable(),
  missingColumnNames: z.array(z.string().regex(/\S/)).min(1).optional(),
});

/** 빠진 주문을 읽지 못해도 발주 요약의 나머지 응답은 읽는다. */
export const excludedOrdersSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("uncollected"), orderCount: z.null(), omittedOrderCount: z.null(), items: z.null() }),
  z.object({ state: z.literal("known"), orderCount: count, omittedOrderCount: count, items: z.array(row).max(100) }),
]).optional().catch(undefined);

export type ExcludedOrder = z.infer<typeof row>;
const rank = Object.keys(reasons);
const position = (value: ExcludedOrder) => value.reason === null ? rank.length : rank.indexOf(value.reason);
export const byExcludedReason = (a: ExcludedOrder, b: ExcludedOrder) => position(a) - position(b);

export function excludedReason({ reason, missingColumnNames }: ExcludedOrder) {
  if (reason === null) return null;
  if (reason === "template_required_empty") return missingColumnNames ? `${reasons[reason]}: ${missingColumnNames.join(", ")}` : null;
  return reasons[reason];
}
