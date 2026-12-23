import { createHash } from "node:crypto";
import { sql } from "kysely";
import { z } from "zod";
import { commandSchema, commandReceiptSchema, commandStateSchema, fieldErrorSchema } from "@sellerorder/contracts";
import type { JsonValue } from "@sellerorder/db";
import type { TenantContext } from "./transaction.ts";
import { ApiError } from "./problem.ts";

/** References only: never persist response bodies, tokens or recipient data. */
const referenceSchema = z.strictObject({
  httpStatus: z.union([z.literal(200), z.literal(201), z.literal(202), z.literal(204)]),
  resourceId: z.uuid().nullable(), jobIds: z.array(z.uuid()).max(100),
  errors: z.array(fieldErrorSchema).max(100),
  resultRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  confirmedAt: z.iso.datetime().optional(),
});
export type CommandReference = z.infer<typeof referenceSchema>;

function canonical(value: JsonValue): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key]!)}`).join(",")}}`;
  }
  if (typeof value === "number" && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)) throw new ApiError("VALIDATION_FAILED");
  return JSON.stringify(value);
}

export function requestFingerprint(input: { target: string; query: JsonValue; input: JsonValue; initialRevision: string | null; uploadIds: string[] }): string {
  return createHash("sha256").update(canonical(input)).digest("hex");
}

export function idempotencyKey(request: Request): string {
  const key = request.headers.get("idempotency-key");
  if (!key) throw new ApiError("IDEMPOTENCY_KEY_REQUIRED");
  const parsed = z.uuid().safeParse(key);
  if (!parsed.success) throw new ApiError("BAD_REQUEST");
  return parsed.data.toLowerCase();
}

export class Commands {
  async execute(context: TenantContext, request: { operationId: string; key: string; digest: string }, effect: (commandId: string) => Promise<CommandReference & { state: z.infer<typeof commandStateSchema> }>) {
    const { tx, sellerId, actor } = context;
    // One transaction-scoped namespace lock; a concurrent retry sees the committed receipt.
    // Hash collisions only serialize unrelated requests. UNIQUE remains the final invariant.
    const namespace = JSON.stringify([sellerId, actor.type, actor.id, request.operationId, request.key]);
    await sql`select pg_advisory_xact_lock(hashtextextended(${namespace}, 0))`.execute(tx);
    const find = () => tx.selectFrom("command_receipts").selectAll().where("seller_id", "=", sellerId)
      .where("actor_type", "=", actor.type).where("actor_id", "=", actor.id)
      .where("operation_kind", "=", request.operationId).where("idempotency_key", "=", request.key).executeTakeFirst();
    let receipt = await find();
    const replayed = receipt !== undefined;
    if (receipt && receipt.request_digest !== request.digest) throw new ApiError("IDEMPOTENCY_KEY_REUSED");
    if (!receipt) {
      const inserted = await sql<{ id: string }>`select so_insert_command_receipt(${actor.type}, ${actor.id}::uuid, ${request.operationId}, ${request.key}::uuid, ${request.digest}) as id`.execute(tx);
      const id = inserted.rows[0]!.id;
      const result = await effect(id);
      const { state } = result;
      const ref = referenceSchema.parse({ httpStatus: result.httpStatus, resourceId: result.resourceId, jobIds: result.jobIds, errors: result.errors,
        ...(result.resultRevision === undefined ? {} : { resultRevision: result.resultRevision }),
        ...(result.confirmedAt === undefined ? {} : { confirmedAt: result.confirmedAt }) });
      commandStateSchema.parse(state);
      await tx.updateTable("command_receipts").set({
        status: state, response_ref: ref,
        completed_at: ["succeeded", "partial", "failed"].includes(state) ? sql<Date>`clock_timestamp()` : null,
      }).where("seller_id", "=", sellerId).where("id", "=", id).executeTakeFirstOrThrow();
      receipt = await find();
    }
    if (!receipt) throw new Error("접수 결과가 없습니다.");
    const reference = referenceSchema.parse(receipt.response_ref);
    return {
      httpStatus: reference.httpStatus, replayed, reference,
      receipt: commandReceiptSchema.parse({ commandId: receipt.id, state: "accepted", resourceId: reference.resourceId, jobIds: reference.jobIds, acceptedAt: receipt.received_at.toISOString() }),
    };
  }

  async get(context: TenantContext, commandId: string) {
    // API ids are opaque. An id that cannot name a stored UUID is simply absent.
    if (!z.uuid().safeParse(commandId).success) throw new ApiError("NOT_FOUND");
    const receipt = await context.tx.selectFrom("command_receipts").selectAll()
      .where("seller_id", "=", context.sellerId).where("id", "=", commandId)
      .where("actor_type", "=", context.actor.type).where("actor_id", "=", context.actor.id).executeTakeFirst();
    if (!receipt) throw new ApiError("NOT_FOUND");
    const reference = referenceSchema.parse(receipt.response_ref);
    return commandSchema.parse({
      id: receipt.id, state: receipt.status, resourceId: reference.resourceId, jobIds: reference.jobIds,
      acceptedAt: receipt.received_at.toISOString(), completedAt: receipt.completed_at?.toISOString() ?? null, errors: reference.errors,
    });
  }
}
