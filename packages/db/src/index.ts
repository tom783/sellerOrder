/**
 * Database access layer (TECH_SPEC 5-3, DB.md DB-ENGINE-01).
 *
 * - Queries: Kysely (typed query builder, no schema push).
 * - Migrations: plain SQL files in ../migrations applied by dbmate.
 *   Tables, RLS, partial indexes and CHECKs are written there by the DB
 *   designer (DB.md M01~M05).
 */
import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { Database } from "./database.ts";

export type * from "./database.ts";

export function createDb(connectionString: string): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString }),
    }),
  });
}
