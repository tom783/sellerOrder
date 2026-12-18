import { sql, type Kysely } from "kysely";
import type { Database } from "@sellerorder/db";
import { limitTransaction } from "./transaction.ts";

/** Existing cleanup composition supplies its dedicated role-capable pool, never the web pool. */
export class ReadSnapshotCleanup {
  readonly db: Kysely<Database>;
  constructor(db: Kysely<Database>) { this.db = db; }
  async run(sellerId: string, limit = 100): Promise<number> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sellerId) || !Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error("정리 seller/상한을 확인해 주세요.");
    return this.db.transaction().execute(async tx => {
      await limitTransaction(tx);
      await sql`set local role sellerorder_cleanup`.execute(tx);
      await sql`select set_config('app.seller_id',${sellerId},true),set_config('app.user_id','',true)`.execute(tx);
      return (await sql<{ count: number }>`select so_cleanup_read_snapshots(${limit}) as count`.execute(tx)).rows[0]!.count;
    });
  }
}
