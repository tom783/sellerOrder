import type { z } from "zod";
import type { Kysely } from "kysely";
import type { Database, JsonValue } from "@sellerorder/db";
import { OwnerSessions } from "./auth.ts";
import { Commands, idempotencyKey, requestFingerprint, type CommandReference } from "./commands.ts";
import { inTenant, type TenantContext } from "./transaction.ts";
import { ApiError, jsonResponse, problemResponse, requestId } from "./problem.ts";

export class OwnerApi {
  readonly db: Kysely<Database>;
  readonly sessions: OwnerSessions;
  readonly commands: Commands;
  constructor(db: Kysely<Database>, sessions = new OwnerSessions(), commands = new Commands()) {
    this.db = db; this.sessions = sessions; this.commands = commands;
  }

  private authenticated<T>(request: Request, write: boolean, work: (context: TenantContext) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(async tx => {
      const principal = await this.sessions.authenticate(tx, request);
      if (write) this.sessions.verifyWrite(request, principal.csrfHash);
      return inTenant(tx, principal.sellerId, principal.actor, work);
    });
  }

  async getCommand(request: Request, id: string): Promise<Response> {
    const traceId = requestId();
    try {
      const command = await this.authenticated(request, false, context => this.commands.get(context, id));
      return jsonResponse(command, traceId);
    } catch (error) { return problemResponse(error, traceId); }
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
      const result = await this.authenticated(request, true, async context => {
        const key = idempotencyKey(request);
        let body: unknown;
        try { body = await request.json(); } catch { throw new ApiError("BAD_REQUEST"); }
        const parsed = operation.schema.safeParse(body);
        if (!parsed.success) throw new ApiError("VALIDATION_FAILED", { errors: parsed.error.issues.slice(0, 100).map(issue => ({
          path: `/${issue.path.map(part => String(part).replaceAll("~", "~0").replaceAll("/", "~1")).join("/")}`.slice(0, 200),
          code: "VALIDATION_FAILED", message: "입력 형식을 확인해 주세요.",
        })) });
        // Current resource authorization always precedes replay, including after revocation/redaction.
        await operation.authorize(context, parsed.data);
        const stored = await this.commands.execute(context, {
          operationId: operation.operationId, key,
          digest: requestFingerprint({ target: new URL(request.url).pathname, query: operation.semanticQuery ?? null,
            input: parsed.data, initialRevision: request.headers.get("if-match"), uploadIds: operation.verifiedUploadIds ?? [] }),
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
