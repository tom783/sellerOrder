import type { z } from "zod";
import { sql, type Kysely } from "kysely";
import type { Database, JsonValue } from "@sellerorder/db";
import { OwnerSessions, ownerCredential } from "./auth.ts";
import { Commands, idempotencyKey, requestFingerprint, type CommandReference } from "./commands.ts";
import { inTenant, limitTransaction, type TenantContext } from "./transaction.ts";
import { ApiError, jsonResponse, problemResponse, requestId } from "./problem.ts";
import { readJsonBody } from "./request-body.ts";
import { expectedRevision } from "./state-changes.ts";
import { ReadProvider } from "./read-provider.ts";
import { readQuery, type ReadOperation, type ReadQuery } from "./read-request.ts";
import { parseBusinessName } from "./business-name.ts";

export class OwnerApi {
  readonly db: Kysely<Database>;
  readonly sessions: OwnerSessions;
  readonly commands: Commands;
  readonly reads: ReadProvider;
  constructor(db: Kysely<Database>, sessions = new OwnerSessions(), commands = new Commands(), reads = new ReadProvider()) {
    this.db = db; this.sessions = sessions; this.commands = commands; this.reads = reads;
  }

  private authenticated<T>(request: Request, credential: ReturnType<typeof ownerCredential>, write: boolean, work: (context: TenantContext) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(async tx => {
      await limitTransaction(tx);
      const principal = await this.sessions.authenticate(tx, credential);
      if (write) this.sessions.verifyWrite(request, principal.csrfHash);
      return inTenant(tx, principal.sellerId, principal.actor, work);
    });
  }

  async businessName(request: Request, write: boolean): Promise<Response> {
    const traceId = requestId();
    try {
      const credential = ownerCredential(request);
      const key = write ? idempotencyKey(request) : undefined;
      const name = write ? parseBusinessName(await readJsonBody(request)) : undefined;
      const result = await this.db.transaction().execute(async tx => {
        await limitTransaction(tx);
        const principal = await this.sessions.authenticate(tx, credential);
        if (write) this.sessions.verifyWrite(request, principal.csrfHash);
        if (name === undefined || key === undefined) {
          const seller = await tx.selectFrom("sellers").select("business_name").where("id", "=", principal.sellerId).executeTakeFirstOrThrow();
          return { value: { businessName: seller.business_name, isSet: seller.business_name !== null }, replayed: undefined };
        }
        return inTenant(tx, principal.sellerId, principal.actor, async context => {
          const stored = await this.commands.execute(context, {
            operationId: "updateSellerBusinessName", key,
            digest: requestFingerprint({ target: new URL(request.url).pathname, query: null, input: { businessName: name }, initialRevision: null, uploadIds: [] }),
          }, async () => {
            await sql`set local role sellerorder_auth`.execute(tx);
            await tx.updateTable("sellers").set({ business_name: name, updated_at: sql<Date>`clock_timestamp()` })
              .where("id", "=", principal.sellerId).executeTakeFirstOrThrow();
            await sql`set local role sellerorder_app`.execute(tx);
            return { state: "succeeded", httpStatus: 200, resourceId: principal.sellerId, jobIds: [], errors: [] };
          });
          const seller = await tx.selectFrom("sellers").select("business_name").where("id", "=", principal.sellerId).executeTakeFirstOrThrow();
          return { value: { businessName: seller.business_name, isSet: seller.business_name !== null }, replayed: stored.replayed };
        });
      });
      return jsonResponse(result.value, traceId, 200, result.replayed === undefined ? {} : { "idempotency-replayed": String(result.replayed) });
    } catch (error) { return problemResponse(error, traceId); }
  }

  async getCommand(request: Request, id: string): Promise<Response> {
    const traceId = requestId();
    try {
      const command = await this.authenticated(request, ownerCredential(request), false, context => this.commands.get(context, id));
      return jsonResponse(command, traceId);
    } catch (error) { return problemResponse(error, traceId); }
  }

  /** All read retries start at current authentication in a new MVCC transaction. */
  async read(request: Request, operation: ReadOperation, work: (context: TenantContext, query: ReadQuery) => Promise<unknown>): Promise<Response> {
    const traceId = requestId(), deadline = Date.now() + 10_000;
    try {
      const credential = ownerCredential(request);
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          if (request.signal.aborted || Date.now() >= deadline) throw new ApiError("TEMPORARILY_UNAVAILABLE");
          const response = await this.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
            await limitTransaction(tx, { statementMs: Math.max(1, deadline - Date.now()), idleMs: 5_000 });
            await sql`select set_config('transaction_timeout',${String(Math.max(1, deadline - Date.now()))},true)`.execute(tx);
            const principal = await this.sessions.authenticate(tx, credential);
            const value = await inTenant(tx, principal.sellerId, principal.actor, context => work(context, readQuery(request, operation)));
            if (request.signal.aborted || Date.now() >= deadline) throw new ApiError("TEMPORARILY_UNAVAILABLE");
            return value;
          });
          return jsonResponse(response, traceId);
        } catch (error) {
          const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
          if ((code === "40001" || code === "40P01") && attempt < 2 && Date.now() < deadline && !request.signal.aborted) continue;
          throw error;
        }
      }
      throw new ApiError("TEMPORARILY_UNAVAILABLE");
    } catch (error) { return problemResponse(error, traceId); }
  }

  async getHomeSummary(request: Request): Promise<Response> {
    return this.read(request, "getHomeSummary", (context, query) => this.reads.getHomeSummary(context, query));
  }
  async listHomeTasks(request: Request): Promise<Response> {
    return this.read(request, "listHomeTasks", (context, query) => this.reads.listHomeTasks(context, query));
  }
  async listHomeDispatches(request: Request): Promise<Response> {
    return this.read(request, "listHomeDispatches", (context, query) => this.reads.listHomeDispatches(context, query));
  }
  async listHomeProductSales(request: Request): Promise<Response> {
    return this.read(request, "listHomeProductSales", (context, query) => this.reads.listHomeProductSales(context, query));
  }

  async getDashboard(request: Request): Promise<Response> {
    return this.read(request, "getDashboard", (context, query) => this.reads.dashboard.get(context, query));
  }

  async listProducts(request: Request): Promise<Response> {
    return this.read(request, "listProducts", (context, query) => this.reads.listProducts(context, query));
  }

  async listConnectionRows(request: Request): Promise<Response> {
    return this.read(request, "listListingConnectionRows", (context, query) => this.reads.listConnectionRows(context, query));
  }

  /** Feature routes supply their runtime schema, current authorization and response projection. */
  async command<Input extends JsonValue>(request: Request, operation: {
    operationId: string; schema: z.ZodType<Input>; semanticQuery?: JsonValue; verifiedUploadIds?: string[];
    authorize: (context: TenantContext, input: Input) => Promise<void>;
    effect: (context: TenantContext, input: Input, commandId: string) => Promise<CommandReference & { state: "accepted" | "running" | "succeeded" | "partial" | "failed" | "needs_confirmation" }>;
    project?: (context: TenantContext, reference: CommandReference, input: Input) => Promise<unknown>;
  }): Promise<Response> {
    const traceId = requestId();
    try {
      const credential = ownerCredential(request);
      const key = idempotencyKey(request);
      const header = request.headers.get("x-expected-revision");
      const initialRevision = header === null ? null : expectedRevision(header);
      const parsed = operation.schema.safeParse(await readJsonBody(request));
      if (!parsed.success) throw new ApiError("VALIDATION_FAILED", { errors: parsed.error.issues.slice(0, 100).map(issue => ({
        path: `/${issue.path.map(part => String(part).replaceAll("~", "~0").replaceAll("/", "~1")).join("/")}`.slice(0, 200),
        code: "VALIDATION_FAILED", message: "입력 형식을 확인해 주세요.",
      })) });
      const result = await this.authenticated(request, credential, true, async context => {
        // Current resource authorization always precedes replay, including after revocation/redaction.
        await operation.authorize(context, parsed.data);
        const stored = await this.commands.execute(context, {
          operationId: operation.operationId, key,
          digest: requestFingerprint({ target: new URL(request.url).pathname, query: operation.semanticQuery ?? null,
            input: parsed.data, initialRevision, uploadIds: operation.verifiedUploadIds ?? [] }),
        }, id => operation.effect(context, parsed.data, id));
        const response = operation.project ? await operation.project(context, stored.reference, parsed.data) : stored.receipt;
        return { ...stored, response };
      });
      const headers = { "cache-control": "no-store", "x-request-id": traceId,
        "idempotency-replayed": String(result.replayed), ...(result.httpStatus === 202 ? { location: `/v1/commands/${result.receipt.commandId}` } : {}) };
      return result.httpStatus === 204 ? new Response(null, { status: 204, headers }) : jsonResponse(result.response, traceId, result.httpStatus, headers);
    } catch (error) { return problemResponse(error, traceId); }
  }
}
