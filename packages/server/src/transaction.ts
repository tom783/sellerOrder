import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "@sellerorder/db";

export interface Actor { type: "owner" | "portal_grant" | "runner_device" | "public_form"; id: string }
export interface TenantContext { readonly tx: Transaction<Database>; readonly sellerId: string; readonly actor: Actor }
export interface SystemContext { readonly tx: Transaction<Database>; readonly sellerId: string; readonly actor: { readonly type: "system"; readonly id: null } }

export const transactionLimits: Readonly<{ statementMs: number; idleMs: number }> = Object.freeze({ statementMs: 10_000, idleMs: 5_000 });

export async function limitTransaction(tx: Transaction<Database>, limits = transactionLimits): Promise<void> {
  await sql`select set_config('statement_timeout', ${String(limits.statementMs)}, true),
    set_config('idle_in_transaction_session_timeout', ${String(limits.idleMs)}, true)`.execute(tx);
}

/** Called only after the caller's authentication and scope checks. All request state is local. */
async function scopeTenant(tx: Transaction<Database>, sellerId: string): Promise<void> {
  await sql`set local role sellerorder_app`.execute(tx);
  // true is SET LOCAL: commit and rollback both clear the value on the pooled connection.
  await sql`select set_config('app.seller_id', ${sellerId}, true)`.execute(tx);
}

export async function inTenant<T>(tx: Transaction<Database>, sellerId: string, actor: Actor, work: (context: TenantContext) => Promise<T>): Promise<T> {
  await scopeTenant(tx, sellerId);
  return work({ tx, sellerId, actor });
}

export class TenantTransactions {
  readonly db: Kysely<Database>;
  constructor(db: Kysely<Database>) { this.db = db; }
  run<T>(identity: { sellerId: string; actor: Actor }, work: (context: TenantContext) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(async tx => {
      await limitTransaction(tx);
      return inTenant(tx, identity.sellerId, identity.actor, work);
    });
  }

  /** The caller must obtain the seller scope from a trusted server-side job. */
  runSystem<T>(sellerId: string, work: (context: SystemContext) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(async tx => {
      await limitTransaction(tx);
      await scopeTenant(tx, sellerId);
      return work({ tx, sellerId, actor: { type: "system", id: null } });
    });
  }
}
