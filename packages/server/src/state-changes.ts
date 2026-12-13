import { sql } from "kysely";
import type { JsonValue } from "@sellerorder/db";
import { ApiError } from "./problem.ts";
import type { TenantContext } from "./transaction.ts";

const maxRevision = BigInt(Number.MAX_SAFE_INTEGER);
export function expectedRevision(header: string | null): string {
  if (header === null) throw new ApiError("PRECONDITION_REQUIRED");
  if (!/^"(0|[1-9][0-9]*)"$/.test(header)) throw new ApiError("BAD_REQUEST");
  const revision = header.slice(1, -1);
  if (BigInt(revision) >= maxRevision) throw new ApiError("BAD_REQUEST");
  return revision;
}

export interface TransitionInput {
  targetId: string; expectedRevision: string; transitionId: string; policyRevision: string; correlationId: string;
  reasonCode?: string;
  outbox: { topic: string; payloadVersion: string; payload: JsonValue }[];
}

interface Rule { domain: string; from_state: string; to_state: string; target_table: string; state_column: string; event_column: string }

/** Uses the installed transition catalog, never a second app-owned state graph. */
export class StateChanges {
  async transition(context: TenantContext, input: TransitionInput): Promise<string> {
    const { tx, sellerId, actor } = context;
    if (!/^(0|[1-9][0-9]*)$/.test(input.expectedRevision) || BigInt(input.expectedRevision) >= maxRevision) throw new ApiError("BAD_REQUEST");
    const rule = (await sql<Rule>`select * from so_transition_rules() where transition_id = ${input.transitionId}`.execute(tx)).rows[0];
    if (!rule || rule.domain === "sale_option") throw new ApiError("INVALID_TRANSITION");
    const table = sql.id(rule.target_table), column = sql.id(rule.state_column);
    const changed = await sql<{ version: string }>`update ${table}
      set ${column} = ${rule.to_state}, version = version + 1, updated_at = clock_timestamp()
      where seller_id = ${sellerId}::uuid and id = ${input.targetId}::uuid
        and version = ${input.expectedRevision}::bigint and ${column} = ${rule.from_state}
      returning version`.execute(tx);
    const version = changed.rows[0]?.version;
    if (version === undefined) {
      const current = (await sql<{ version: string }>`select version from ${table} where seller_id = ${sellerId}::uuid and id = ${input.targetId}::uuid`.execute(tx)).rows[0];
      if (!current) throw new ApiError("NOT_FOUND");
      if (current.version !== input.expectedRevision) throw new ApiError("VERSION_CONFLICT", {
        ...(BigInt(current.version) <= maxRevision ? { currentRevision: Number(current.version) } : {}),
      });
      throw new ApiError("INVALID_TRANSITION");
    }
    const event = await sql<{ id: string }>`insert into state_events
      (seller_id, domain, ${sql.id(rule.event_column)}, transition_id, from_state, to_state, actor_type, actor_id,
       reason_code, occurred_at, policy_revision, correlation_id, aggregate_version)
      values (${sellerId}::uuid, ${rule.domain}, ${input.targetId}::uuid, ${input.transitionId}, ${rule.from_state}, ${rule.to_state},
        ${actor.type}, ${actor.id}::uuid, ${input.reasonCode ?? null}, clock_timestamp(), ${input.policyRevision}, ${input.correlationId}::uuid, ${version}::bigint)
      returning id`.execute(tx);
    for (const message of input.outbox) {
      await tx.insertInto("outbox_events").values({
        seller_id: sellerId, event_id: event.rows[0]!.id, topic: message.topic,
        payload_version: message.payloadVersion, payload_redacted: message.payload, published_at: null,
      }).executeTakeFirstOrThrow();
    }
    return version;
  }
}
