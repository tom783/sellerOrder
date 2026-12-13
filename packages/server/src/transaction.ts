import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "@sellerorder/db";

export interface Actor { type: "owner" | "portal_grant" | "runner_device" | "public_form"; id: string }
export interface TenantContext { readonly tx: Transaction<Database>; readonly sellerId: string; readonly actor: Actor }

/** Called only after the caller's authentication and scope checks. All request state is local. */
export async function inTenant<T>(tx: Transaction<Database>, sellerId: string, actor: Actor, work: (context: TenantContext) => Promise<T>): Promise<T> {
  await sql`set local role sellerorder_app`.execute(tx);
  // true is SET LOCAL: commit and rollback both clear the value on the pooled connection.
  await sql`select set_config('app.seller_id', ${sellerId}, true)`.execute(tx);
  return work({ tx, sellerId, actor });
}

export class TenantTransactions {
  readonly db: Kysely<Database>;
  constructor(db: Kysely<Database>) { this.db = db; }
  run<T>(identity: { sellerId: string; actor: Actor }, work: (context: TenantContext) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(tx => inTenant(tx, identity.sellerId, identity.actor, work));
  }
}
