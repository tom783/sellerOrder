import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "@sellerorder/db";
import { ApiError } from "./problem.ts";
import { withRequestDeadline, type RequestDeadline } from "./request-deadline.ts";

export interface Actor { type: "owner" | "portal_grant" | "runner_device" | "public_form"; id: string }
export interface TenantContext { readonly tx: Transaction<Database>; readonly sellerId: string; readonly actor: Actor }
export interface SystemContext { readonly tx: Transaction<Database>; readonly sellerId: string; readonly actor: { readonly type: "system"; readonly id: null } }

export const transactionLimits: Readonly<{ statementMs: number; idleMs: number }> = Object.freeze({ statementMs: 10_000, idleMs: 5_000 });

export async function limitTransaction(tx: Transaction<Database>, limits = transactionLimits): Promise<void> {
  await sql`select set_config('statement_timeout', ${String(limits.statementMs)}, true),
    set_config('idle_in_transaction_session_timeout', ${String(limits.idleMs)}, true)`.execute(tx);
}

const writeCleanupMs = 1000;

export function writeTransaction<T>(db: Kysely<Database>, deadline: RequestDeadline, work: (tx: Transaction<Database>) => Promise<T>): Promise<T> {
  const databaseBudget = () => {
    const ms = deadline.remaining() - writeCleanupMs;
    if (ms < 1) throw new ApiError("TEMPORARILY_UNAVAILABLE");
    return ms;
  };
  return db.connection().execute(async connection => {
    databaseBudget();
    const tx = await connection.startTransaction().execute();
    try {
      // PostgreSQL 17 keeps the local limit through deferred checks during COMMIT.
      // Reserve time inside the request deadline for session termination and pool cleanup.
      await sql`select set_config('transaction_timeout', ${String(databaseBudget())}, true)`.execute(tx);
      await limitTransaction(tx);
      databaseBudget();
      const result = await work(tx);
      databaseBudget();
      await tx.commit().execute();
      return result;
    } catch (error) {
      // A terminated session can reject ROLLBACK as well. Keep the original SQLSTATE.
      await tx.rollback().execute().catch(() => {});
      throw error;
    }
  }, { signal: deadline.signal });
}

export function backgroundWriteTransaction<T>(db: Kysely<Database>, work: (tx: Transaction<Database>) => Promise<T>): Promise<T> {
  // A job has no browser deadline and can run several statements under the existing per-statement cap.
  return withRequestDeadline(30_000, undefined, deadline => writeTransaction(db, deadline, work));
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
    return backgroundWriteTransaction(this.db, tx => inTenant(tx, identity.sellerId, identity.actor, work));
  }

  /** The caller must obtain the seller scope from a trusted server-side job. */
  runSystem<T>(sellerId: string, work: (context: SystemContext) => Promise<T>): Promise<T> {
    return backgroundWriteTransaction(this.db, async tx => {
      await scopeTenant(tx, sellerId);
      return work({ tx, sellerId, actor: { type: "system", id: null } });
    });
  }
}
