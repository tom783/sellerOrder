import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "@sellerorder/db";
import { ApiError } from "./problem.ts";
import { limitTransaction, transactionLimits } from "./transaction.ts";

// The web client waits 12 seconds, leaving 2 seconds for the response and body.
const readTimeoutMs = 10_000;

interface ReadDeadline {
  signal: AbortSignal;
  remaining(): number;
}

export async function withReadDeadline<T>(request: Request, work: (deadline: ReadDeadline) => Promise<T>): Promise<T> {
  const expiresAt = performance.now() + readTimeoutMs;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(readTimeoutMs)]);
  const unavailable = () => new ApiError("TEMPORARILY_UNAVAILABLE");
  const remaining = () => {
    const ms = Math.floor(expiresAt - performance.now());
    if (signal.aborted || ms < 1) throw unavailable();
    return ms;
  };
  remaining();
  const { promise: aborted, reject } = Promise.withResolvers<never>();
  const abort = () => reject(unavailable());
  signal.addEventListener("abort", abort, { once: true });
  try {
    const result = await Promise.race([aborted, work({ signal, remaining })]);
    remaining();
    return result;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export function readTransaction<T>(db: Kysely<Database>, deadline: ReadDeadline,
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
