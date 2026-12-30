/**
 * Database access layer (TECH_SPEC 5-3, DB.md DB-ENGINE-01).
 *
 * - Queries: Kysely (typed query builder, no schema push).
 * - Migrations: plain SQL files in ../migrations applied by dbmate.
 *   Tables, RLS, partial indexes and CHECKs are written there by the DB
 *   designer (DB.md M01~M05).
 */
import { Kysely, PostgresDialect, type PostgresCursor, type PostgresPool, type PostgresPoolClient, type PostgresQueryResult } from "kysely";
import pg from "pg";
import type { Database } from "./database.ts";

export type * from "./database.ts";

function trackTimeouts(client: PostgresPoolClient): PostgresPoolClient {
  let timedOut = false;

  function query<Row>(statement: string, parameters: readonly unknown[]): Promise<PostgresQueryResult<Row>>;
  function query<Row>(cursor: PostgresCursor<Row>): PostgresCursor<Row>;
  function query<Row>(statement: string | PostgresCursor<Row>, parameters: readonly unknown[] = []) {
    if (typeof statement !== "string") return client.query(statement);
    return client.query<Row>(statement, parameters).catch((error: unknown) => {
      // PostgreSQL terminates 25P04 sessions itself. This defensive check is outside regression coverage.
      if (error instanceof pg.DatabaseError && (error.code === "57014" || error.code === "25P04")) timedOut = true;
      throw error;
    });
  }

  return {
    processID: client.processID,
    query,
    // PG17 can retain a pending transaction timeout after a statement timeout,
    // even when ROLLBACK succeeds. Discard at release, after transaction cleanup.
    release: destroy => client.release(destroy || timedOut),
  };
}

function timeoutSafePool(pool: PostgresPool): PostgresPool {
  // Preserve the physical-client identity that Kysely uses to cache connections.
  const clients = new WeakMap<PostgresPoolClient, PostgresPoolClient>();
  return {
    Client: pool.Client,
    options: pool.options,
    end: () => pool.end(),
    async connect() {
      const client = await pool.connect();
      let tracked = clients.get(client);
      if (!tracked) {
        tracked = trackTimeouts(client);
        clients.set(client, tracked);
      }
      return tracked;
    },
  };
}

export function createDb(connection: string | pg.Pool): Kysely<Database> {
  const pool = typeof connection === "string" ? new pg.Pool({ connectionString: connection }) : connection;
  // PostgreSQL may terminate an acquired idle transaction asynchronously. Keep that
  // socket event from escaping EventEmitter; the pending/next query still rejects
  // and the request boundary logs its traceId without the driver error contents.
  pool.on("connect", client => client.on("error", () => {}));
  pool.on("error", () => console.error(JSON.stringify({ event: "database_pool_failed", category: "database_connection_failure" })));
  return new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: timeoutSafePool(pool),
    }),
  });
}
