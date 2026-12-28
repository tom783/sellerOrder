import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "@sellerorder/db";
import { limitTransaction, transactionLimits } from "./transaction.ts";
import { withRequestDeadline, type RequestDeadline } from "./request-deadline.ts";

// The web client waits 12 seconds, leaving 2 seconds for the response and body.
const readTimeoutMs = 10_000;

export function withReadDeadline<T>(request: Request, work: (deadline: RequestDeadline) => Promise<T>): Promise<T> {
  return withRequestDeadline(readTimeoutMs, request.signal, work);
}

export function readTransaction<T>(db: Kysely<Database>, deadline: RequestDeadline,
  isolation: "repeatable read" | undefined, work: (tx: Transaction<Database>) => Promise<T>): Promise<T> {
  // Kysely stops waiting on abort and releases a connection that arrives later.
  return db.connection().execute(async connection => {
    deadline.remaining();
    const transaction = connection.transaction();
    return (isolation ? transaction.setIsolationLevel(isolation) : transaction).execute(async tx => {
      // Subtract connection wait and BEGIN time before setting the database's
      // total transaction limit. PostgreSQL stops any running statement at expiry.
      await sql`select set_config('transaction_timeout', ${String(deadline.remaining())}, true)`.execute(tx);
      await limitTransaction(tx, { ...transactionLimits, statementMs: deadline.remaining() });
      deadline.remaining();
      const result = await work(tx);
      deadline.remaining();
      return result;
    });
  }, { signal: deadline.signal });
}
