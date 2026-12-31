import { z } from "zod";
import { ApiError } from "./problem.ts";
import type { S } from "./read-model.ts";

type Selection = S["HomeTaskSelection"];

// OpenAPI 길이는 UTF-16 코드 단위가 아니라 Unicode 문자 수를 센다.
const text = (max: number, min = 0) => z.string().refine(value => {
  const length = Array.from(value).length;
  return length >= min && length <= max;
});
const id = text(100, 1);
const uuid = z.guid().transform(value => value.toLowerCase());
const listingIdentity = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("external_product_id"), externalProductId: text(100), productNameRaw: z.null(), optionText: text(500) }),
  z.strictObject({ kind: z.literal("product_name"), externalProductId: z.null(), productNameRaw: text(200), optionText: text(500) }),
]);
const connectionScope = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("read"), readKind: z.enum(["order.collect", "claim.read", "product.list"]) }),
  z.strictObject({ kind: z.literal("job"), jobKind: z.enum([
    "order.collect", "order.ack", "shipment.write", "shipment.update", "claim.read", "product.list", "supplier.upload", "supplier.tracking",
  ]) }),
]);
const target = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("listing_connection"), id: z.null(), salesSourceId: id, listingIdentity }),
  z.strictObject({ kind: z.literal("connection"), id, salesSourceId: z.null(), listingIdentity: z.null(), scope: connectionScope.optional() }),
  z.strictObject({
    kind: z.enum(["order_item", "claim", "batch", "device", "intake", "job", "ai_task", "fulfillment", "product", "sale_option", "supplier"]),
    id, salesSourceId: z.null(), listingIdentity: z.null(),
  }),
]);
const selectionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("listing"), relation: z.literal("unlinked_claim"), salesSourceId: id, listingIdentity }),
  z.strictObject({
    kind: z.literal("task_ids"),
    ids: z.array(uuid).min(1).max(100).refine(ids => new Set(ids).size === ids.length).transform(ids => ids.sort()),
  }),
  z.strictObject({ kind: z.literal("processing_target"), processingAction: id, target }),
]);

export function selectsWaitingSupplier(selection: Selection | undefined) {
  return selection?.kind === "processing_target" && selection.processingAction === "dispatch_time_missing" && selection.target.kind === "supplier";
}

export function parseHomeTaskSelection(raw: string): Selection {
  let value: unknown;
  try { value = JSON.parse(raw); }
  catch { throw new ApiError("BAD_REQUEST"); }
  const parsed = selectionSchema.safeParse(value);
  if (!parsed.success) throw new ApiError("BAD_REQUEST");
  // 스키마 순서로 만든 객체를 응답과 cursor 지문에 함께 쓴다.
  const selection = parsed.data;
  if (selectsWaitingSupplier(selection) && selection.kind === "processing_target") {
    const supplierId = uuid.safeParse(selection.target.id);
    if (!supplierId.success) throw new ApiError("BAD_REQUEST");
    selection.target.id = supplierId.data;
  }
  return selection;
}
