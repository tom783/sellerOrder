import { sql } from "kysely";
import type { TenantContext } from "./transaction.ts";
import { ApiError } from "./problem.ts";

/** Row storage boundary only. F-2 owns scheduling, selecting Jobs and attempts. */
export class AccountLeases {
  async reuse(context: TenantContext, input: {
    account: { kind: "connection" | "supplier_connection"; id: string };
    jobId: string; recoveryEpoch: string; expiresAt: Date; tokenHash: string | null;
  }) {
    const column = sql.id(input.account.kind === "connection" ? "connection_id" : "supplier_connection_id");
    const result = await sql<{ id: string; generation: string }>`insert into account_leases
      (seller_id, ${column}, job_id, generation, recovery_epoch, lease_token_hash, expires_at, external_write_uncertain)
      values (${context.sellerId}::uuid, ${input.account.id}::uuid, ${input.jobId}::uuid, 1, ${input.recoveryEpoch}::bigint, ${input.tokenHash}, ${input.expiresAt}, false)
      on conflict (${column}) do update set job_id = excluded.job_id, generation = account_leases.generation + 1,
        recovery_epoch = excluded.recovery_epoch, lease_token_hash = excluded.lease_token_hash,
        expires_at = excluded.expires_at, updated_at = clock_timestamp()
      where account_leases.seller_id = ${context.sellerId}::uuid and account_leases.expires_at <= clock_timestamp()
        and not account_leases.external_write_uncertain
      returning id, generation`.execute(context.tx);
    if (!result.rows[0]) throw new ApiError("ROW_LOCKED");
    return result.rows[0];
  }
}
