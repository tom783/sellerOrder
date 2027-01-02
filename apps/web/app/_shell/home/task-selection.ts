import { z } from "zod";
import type { components } from "../api.generated.ts";
import { listingIdentity, taskTargetSchema } from "../home-api.ts";
import type { DetailTask } from "./product-tasks.ts";
import { processingTaskPrefix } from "./task-rows.ts";

export type TaskSelection = components["schemas"]["HomeTaskSelection"];
const text = (max: number) => z.string().refine(value => Array.from(value).length <= max);
const id = text(100).refine(value => value.length > 0);
const uuid = z.guid().transform(value => value.toLowerCase());
const selectionIdentity = listingIdentity.extend({
  externalProductId: text(100).nullable(), productNameRaw: text(200).nullable(), optionText: text(500),
}).refine(value => value.kind === "external_product_id"
  ? value.externalProductId !== null && value.productNameRaw === null
  : value.productNameRaw !== null && value.externalProductId === null);
const listingFields = { salesSourceId: id, listingIdentity: selectionIdentity };
const selectedTarget = taskTargetSchema.safeExtend({
  id: id.nullable(), salesSourceId: id.nullable(), listingIdentity: selectionIdentity.nullable(),
});
export const taskSelectionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("listing"), relation: z.literal("unlinked_claim"), ...listingFields }),
  z.strictObject({ kind: z.literal("task_ids"), ids: z.array(uuid).min(1).max(100)
    .refine(ids => new Set(ids).size === ids.length).transform(ids => ids.sort()) }),
  z.strictObject({ kind: z.literal("processing_target"), processingAction: id, target: selectedTarget }),
]).superRefine((selection, ctx) => {
  if (isWaitingSupplier(selection) && !uuid.safeParse(selection.target.id).success) {
    ctx.addIssue({ code: "custom", path: ["target", "id"], message: "공급처 UUID가 필요합니다." });
  }
}).transform((selection): TaskSelection => {
  if (isWaitingSupplier(selection)) return { ...selection, target: { ...selection.target, id: selection.target.id.toLowerCase() } };
  return selection;
});

export function isWaitingSupplier(selection?: TaskSelection): selection is Extract<TaskSelection, { kind: "processing_target" }> & { processingAction: "dispatch_time_missing"; target: { kind: "supplier"; id: string } } {
  return selection?.kind === "processing_target" && selection.processingAction === "dispatch_time_missing" && selection.target.kind === "supplier";
}

function parseJson(value: string): unknown {
  try { return JSON.parse(value); } catch { return null; }
}

const addressListing = z.tuple([z.string(), z.string(), z.string().nullable(), z.string().nullable(), z.string()])
  .transform(([salesSourceId, kind, externalProductId, productNameRaw, optionText]) => ({
    salesSourceId, listingIdentity: { kind, externalProductId, productNameRaw, optionText },
  }));
const listingFromAddress = (raw: string) => addressListing.pipe(z.object({
  salesSourceId: z.string().min(1), listingIdentity,
})).safeParse(parseJson(raw)).data;
const addressTask = z.tuple([z.string(), z.string(), z.string().nullable(), z.string().nullable()], z.unknown())
  .refine(values => values.length <= 5);

function processingAddress(key: string | null) {
  if (key === null) return null;
  const parts = addressTask.safeParse(parseJson(key)).data;
  if (!parts) return null;
  const [processingAction, kind, targetId, rawListing, scope] = parts;
  const listing = rawListing === null ? { salesSourceId: null, listingIdentity: null } : listingFromAddress(rawListing);
  if (!listing) return null;
  const target = taskTargetSchema.safeParse({ kind, id: targetId, ...listing, ...(scope !== undefined && { scope }) }).data;
  return target ? { kind: "processing_target" as const, processingAction, target } : null;
}

export function processingTaskRead(key: string | null): { selection: TaskSelection | undefined } | null {
  const address = processingAddress(key);
  return address ? { selection: taskSelectionSchema.safeParse(address).data } : null;
}

/** 주소가 유효해도 선택 조건의 길이 제한을 넘으면 기존 전체 읽기를 쓴다. */
export function taskReadForKey(key: string): { selection: TaskSelection | undefined } | null {
  if (key.startsWith(processingTaskPrefix)) return processingTaskRead(key.slice(processingTaskPrefix.length));
  if (key.startsWith("supplier:")) {
    const selection = taskSelectionSchema.safeParse({ kind: "processing_target", processingAction: "dispatch_time_missing",
      target: { kind: "supplier", id: key.slice("supplier:".length), salesSourceId: null, listingIdentity: null } }).data;
    return selection ? { selection } : null;
  }
  if (key.startsWith("unlinked-task:")) {
    const address = processingAddress(key.slice("unlinked-task:".length));
    return address?.processingAction === "mapping" && address.target.kind === "listing_connection"
      ? { selection: taskSelectionSchema.safeParse(address).data } : null;
  }
  const prefix = key.startsWith("claim:") ? "claim:" : key.startsWith("sale:") ? "sale:" : null;
  if (!prefix) return null;
  const listing = listingFromAddress(key.slice(prefix.length));
  if (!listing) return null;
  const selection = prefix === "claim:" ? { kind: "listing", relation: "unlinked_claim", ...listing }
    : { kind: "processing_target", processingAction: "mapping", target: { kind: "listing_connection", id: null, ...listing } };
  return { selection: taskSelectionSchema.safeParse(selection).data };
}

export function taskIdSelection(ids: string[]): TaskSelection | null {
  return taskSelectionSchema.safeParse({ kind: "task_ids", ids: [...new Set(ids.map(id => id.toLowerCase()))] }).data ?? null;
}

const sameListing = (a: z.infer<typeof listingIdentity> | null | undefined, b: z.infer<typeof listingIdentity> | null) =>
  !!a && !!b && a.kind === b.kind && a.externalProductId === b.externalProductId && a.productNameRaw === b.productNameRaw && a.optionText === b.optionText;

export function matchesTaskSelection(task: DetailTask, selection: TaskSelection): boolean {
  if (selection.kind === "task_ids") return selection.ids.includes(task.id.toLowerCase());
  if (selection.kind === "listing") return task.relation === selection.relation && task.listing?.salesSourceId === selection.salesSourceId
    && sameListing(task.listing.listingIdentity, selection.listingIdentity);
  const { target, processingAction } = selection;
  const actual = task.target;
  if (!actual || task.processingAction !== processingAction || actual.kind !== target.kind) return false;
  const actualId = isWaitingSupplier(selection) ? actual.id?.toLowerCase() : actual.id;
  if (actualId !== target.id || (actual.salesSourceId ?? null) !== target.salesSourceId) return false;
  if (target.listingIdentity !== null && !sameListing(actual.listingIdentity, target.listingIdentity)) return false;
  return JSON.stringify(actual.scope) === JSON.stringify(target.scope);
}
