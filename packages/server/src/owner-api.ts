import { z } from "zod";
import { hasVisibleText, isXmlText } from "./xml-text.ts";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database, JsonValue } from "@sellerorder/db";
import { OwnerSessions, ownerCredential } from "./auth.ts";
import { Commands, idempotencyKey, requestFingerprint, type CommandReference } from "./commands.ts";
import { inTenant, writeTransaction, type TenantContext } from "./transaction.ts";
import { ApiError, jsonResponse, problemResponse, requestId, unexpectedCategory } from "./problem.ts";
import { bodyLimits, readEmptyBody, readJsonBody } from "./request-body.ts";
import { expectedRevision } from "./state-changes.ts";
import { ReadProvider } from "./read-provider.ts";
import { readHomeProductDispatches } from "./home-product-dispatch.ts";
import { readProduct } from "./read-product.ts";
import { readQuery, type ReadOperation, type ReadQuery } from "./read-request.ts";
import { readTransaction, withReadDeadline } from "./read-deadline.ts";
import { withRequestDeadline, withWriteDeadline, type RequestDeadline } from "./request-deadline.ts";
import { parseBusinessName } from "./business-name.ts";
import { checkDraft, columnErrors, fromDb, preview, saveSchema, templateDraftJsonBytes, templateDraftJsonLimit, toDb } from "./supplier-template.ts";
import { inspectWorkbook } from "./supplier-template-inspect.ts";
import { readTemplateUpload, withInspection } from "./supplier-template-upload.ts";
import { TemplateDraftTooLargeError, TemplateValidationError, templateIssues, templateProblemResponse } from "./supplier-template-errors.ts";
import { claimManualMessage, claimTarget, completeFollowup, deliveredClaim, followupResult, lockClaim, manualDeliveryError, markDelivered, type FollowupKind } from "./manual-delivery.ts";
import { claimQuery, readClaim } from "./claim-view.ts";
import { openHome, countAway, readAway, confirmAway } from "./away-notice.ts";

const awayCountsRunning = new Set<string>();
type OwnerPrincipal = Awaited<ReturnType<OwnerSessions["authenticate"]>>;

async function sellerBusinessName(tx: Transaction<Database>, sellerId: string) {
  const seller = await tx.selectFrom("sellers").select("business_name").where("id", "=", sellerId).executeTakeFirstOrThrow();
  return { businessName: seller.business_name, isSet: seller.business_name !== null };
}

export class OwnerApi {
  readonly db: Kysely<Database>;
  readonly sessions: OwnerSessions;
  readonly commands: Commands;
  readonly reads: ReadProvider;
  constructor(db: Kysely<Database>, sessions = new OwnerSessions(), commands = new Commands(), reads = new ReadProvider()) {
    this.db = db; this.sessions = sessions; this.commands = commands; this.reads = reads;
  }

  private async authenticated<T>(tx: Transaction<Database>, request: Request, credential: ReturnType<typeof ownerCredential>,
    work: (context: TenantContext) => Promise<T>, access: "write" | "read" = "write"): Promise<T> {
    const principal = await this.sessions.authenticate(tx, credential, access);
    this.sessions.verifyWrite(request, principal.csrfHash);
    return inTenant(tx, principal.sellerId, principal.actor, work);
  }

  private templateRead<T>(request: Request, credential: ReturnType<typeof ownerCredential>, deadline: RequestDeadline,
    work: (context: TenantContext) => Promise<T>): Promise<T> {
    return readTransaction(this.db, deadline, undefined, tx => this.authenticated(tx, request, credential, work, "read"));
  }

  // Do not hold write authentication locks while an away statement scans or waits for a visit row.
  // Authenticate before accessing tenant data and again under lock immediately
  // before commit, so revocation or a changed owner rolls the effect back.
  // No path may hold user/session locks while waiting for a visit row. The
  // final authentication leaves sellerorder_auth active at commit; use this
  // only for these statements, not delayed triggers or external calls.
  private async awayWrite(request: Request, credential: ReturnType<typeof ownerCredential>, deadline: RequestDeadline, work: (context: TenantContext) => Promise<void>): Promise<string> {
    const principal = await writeTransaction(this.db, deadline, async tx => {
      const current = await this.sessions.authenticate(tx, credential);
      this.sessions.verifyWrite(request, current.csrfHash);
      return current;
    });
    await writeTransaction(this.db, deadline, async tx => {
      await inTenant(tx, principal.sellerId, principal.actor, async context => {
        await work(context);
        const current = await this.sessions.authenticate(tx, credential);
        this.sessions.verifyWrite(request, current.csrfHash);
        if (current.sellerId !== principal.sellerId || current.actor.id !== principal.actor.id) throw new ApiError("UNAUTHENTICATED");
      });
    });
    return principal.sellerId;
  }

  async businessName(request: Request, write: boolean): Promise<Response> {
    if (!write) return this.readResponse(request, (tx, principal) => sellerBusinessName(tx, principal.sellerId));
    const traceId = requestId();
    try {
      return await withWriteDeadline(request, async deadline => {
        const credential = ownerCredential(request);
        const key = idempotencyKey(request);
        const name = parseBusinessName(await readJsonBody(request, { ...bodyLimits, signal: deadline.signal }));
        const result = await writeTransaction(this.db, deadline, tx => this.authenticated(tx, request, credential, async context => {
          const stored = await this.commands.execute(context, {
            operationId: "updateSellerBusinessName", key,
            digest: requestFingerprint({ target: new URL(request.url).pathname, query: null, input: { businessName: name }, initialRevision: null, uploadIds: [] }),
          }, async () => {
            await sql`set local role sellerorder_auth`.execute(tx);
            await tx.updateTable("sellers").set({ business_name: name, updated_at: sql<Date>`clock_timestamp()` })
              .where("id", "=", context.sellerId).executeTakeFirstOrThrow();
            await sql`set local role sellerorder_app`.execute(tx);
            return { state: "succeeded", httpStatus: 200, resourceId: context.sellerId, jobIds: [], errors: [] };
          });
          return { value: await sellerBusinessName(tx, context.sellerId), replayed: stored.replayed };
        }));
        return jsonResponse(result.value, traceId, 200, { "idempotency-replayed": String(result.replayed) });
      });
    } catch (error) { return problemResponse(error, traceId); }
  }

  async getCommand(request: Request, id: string): Promise<Response> {
    return this.readTenantResponse(request, context => this.commands.get(context, id));
  }

  private async readResponse(request: Request, work: (tx: Transaction<Database>, principal: OwnerPrincipal) => Promise<unknown>,
    operation?: ReadOperation): Promise<Response> {
    const traceId = requestId();
    try {
      return await withReadDeadline(request, async deadline => {
        const credential = ownerCredential(request);
        for (let attempt = 0; ; attempt++) {
          deadline.remaining();
          try {
            const response = await readTransaction(this.db, deadline, operation ? "repeatable read" : undefined, async tx => {
              const principal = await this.sessions.authenticate(tx, credential, operation ?? "read");
              deadline.remaining();
              return work(tx, principal);
            });
            return jsonResponse(response, traceId);
          } catch (error) {
            const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
            // The snapshot reads retry with fresh authentication and the same request deadline.
            if (!operation || attempt >= 2 || (code !== "40001" && code !== "40P01")) throw error;
          }
        }
      });
    } catch (error) { return problemResponse(error, traceId); }
  }

  private readTenantResponse(request: Request, work: (context: TenantContext) => Promise<unknown>): Promise<Response> {
    return this.readResponse(request, (tx, principal) => inTenant(tx, principal.sellerId, principal.actor, work));
  }

  async read(request: Request, operation: ReadOperation, work: (context: TenantContext, query: ReadQuery) => Promise<unknown>): Promise<Response> {
    return this.readResponse(request, (tx, principal) => inTenant(tx, principal.sellerId, principal.actor,
      context => work(context, readQuery(request, operation))), operation);
  }

  async getHomeSummary(request: Request): Promise<Response> {
    return this.read(request, "getHomeSummary", (context, query) => this.reads.getHomeSummary(context, query));
  }

  async getHomeMenuSummary(request: Request): Promise<Response> {
    return this.read(request, "getHomeMenuSummary", context => this.reads.getHomeMenuSummary(context));
  }

  // The caller sends this only for a human opening or returning to home.
  async openHome(request: Request): Promise<Response> {
    const traceId = requestId();
    try {
      return await withWriteDeadline(request, async deadline => {
        const credential = ownerCredential(request);
        const sellerId = await this.awayWrite(request, credential, deadline, openHome);
        if (!awayCountsRunning.has(sellerId) && awayCountsRunning.size < 3) {
          awayCountsRunning.add(sellerId);
          try { await this.awayWrite(request, credential, deadline, countAway); }
          catch (error) {
            if (error instanceof ApiError) throw error;
            console.error(JSON.stringify({ event: "away_count_failed", traceId, category: unexpectedCategory(error) }));
            return jsonResponse({ state: "unavailable" }, traceId);
          }
          finally { awayCountsRunning.delete(sellerId); }
        }
        const value = await readTransaction(this.db, deadline, undefined, async tx => {
          const principal = await this.sessions.authenticate(tx, credential, "read");
          return inTenant(tx, principal.sellerId, principal.actor, readAway);
        });
        return jsonResponse(value, traceId);
      });
    } catch (error) { return problemResponse(error, traceId); }
  }

  async readAway(request: Request): Promise<Response> {
    return this.readTenantResponse(request, readAway);
  }

  async confirmAway(request: Request): Promise<Response> {
    const traceId = requestId();
    try {
      return await withWriteDeadline(request, async deadline => {
        const credential = ownerCredential(request);
        await writeTransaction(this.db, deadline, tx => this.authenticated(tx, request, credential, async () => undefined));
        const parsed = z.strictObject({ noticeDay: z.iso.date().refine(value => !value.startsWith("0000-")) }).safeParse(await readJsonBody(request, { ...bodyLimits, signal: deadline.signal }));
        if (!parsed.success) throw new ApiError("BAD_REQUEST");
        await this.awayWrite(request, credential, deadline, context => confirmAway(context, parsed.data.noticeDay));
        return jsonResponse({ processed: true }, traceId);
      });
    } catch (error) { return problemResponse(error, traceId); }
  }
  async listHomeTasks(request: Request): Promise<Response> {
    return this.read(request, "listHomeTasks", (context, query) => this.reads.listHomeTasks(context, query));
  }
  async listHomeDispatches(request: Request): Promise<Response> {
    return this.read(request, "listHomeDispatches", (context, query) => this.reads.listHomeDispatches(context, query));
  }
  async listHomeProductDispatches(request: Request, productId: string): Promise<Response> {
    return this.read(request, "listHomeProductDispatches", (context, query) => readHomeProductDispatches(context, query, productId, this.reads));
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

  async getProduct(request: Request, productId: string): Promise<Response> {
    return this.read(request, "getProduct", (context, query) => readProduct(context, query, productId, this.reads.source));
  }

  async listConnectionRows(request: Request): Promise<Response> {
    return this.read(request, "listListingConnectionRows", (context, query) => this.reads.listConnectionRows(context, query));
  }

  private async supplierItemScope(context: TenantContext, salesOptionId: string, supplierId: string) {
    if (!z.uuid().safeParse(salesOptionId).success || !z.uuid().safeParse(supplierId).success) throw new ApiError("NOT_FOUND");
    const option = await context.tx.selectFrom("sale_options").select(["id", "product_id", "mutation_revision"])
      .where("seller_id", "=", context.sellerId).where("id", "=", salesOptionId).executeTakeFirst();
    const supplier = await context.tx.selectFrom("suppliers").select("id")
      .where("seller_id", "=", context.sellerId).where("id", "=", supplierId).executeTakeFirst();
    if (!option || !supplier) throw new ApiError("NOT_FOUND");
    return option;
  }

  async getSupplierItemName(request: Request, optionId: string, rawSupplierId: string): Promise<Response> {
    return this.readTenantResponse(request, async context => {
      const salesOptionId = optionId.toLowerCase(), supplierId = rawSupplierId.toLowerCase();
      if (!z.uuid().safeParse(salesOptionId).success || !z.uuid().safeParse(supplierId).success) throw new ApiError("NOT_FOUND");
      const item = await context.tx.selectFrom("sale_options as o")
        .innerJoin("suppliers as s", join => join.on("s.id", "=", supplierId).onRef("s.seller_id", "=", "o.seller_id"))
        .leftJoin("sale_option_supplier_items as i", join => join.onRef("i.seller_id", "=", "o.seller_id")
          .onRef("i.sale_option_id", "=", "o.id").onRef("i.supplier_id", "=", "s.id"))
        .select(["o.mutation_revision", "i.item_name", "i.confirmed_at"])
        .where("o.seller_id", "=", context.sellerId).where("o.id", "=", salesOptionId).executeTakeFirst();
      if (!item) throw new ApiError("NOT_FOUND");
      return { salesOptionId, supplierId, optionRevision: Number(item.mutation_revision), itemName: item.item_name,
        confirmedAt: item.confirmed_at?.toISOString() ?? null };
    });
  }

  async saveSupplierItemName(request: Request, salesOptionId: string, supplierId: string): Promise<Response> {
    salesOptionId = salesOptionId.toLowerCase(); supplierId = supplierId.toLowerCase();
    return this.command(request, {
      operationId: "saveSupplierItemName", fingerprintTarget: `/v1/sales-options/${salesOptionId}/supplier-item-names/${supplierId}`,
      schema: z.strictObject({ itemName: z.string().refine(value => isXmlText(value) && hasVisibleText(value)) }),
      authorize: async context => { await this.supplierItemScope(context, salesOptionId, supplierId); },
      effect: async (context, input) => {
        const expected = expectedRevision(request.headers.get("x-expected-revision"));
        const option = await this.supplierItemScope(context, salesOptionId, supplierId);
        await sql`select so_lock_mutation_roots(ARRAY['suppliers','products','sale_options'], ARRAY[${supplierId}::uuid,${option.product_id}::uuid,${salesOptionId}::uuid])`.execute(context.tx);
        const current = await context.tx.selectFrom("sale_options as o").innerJoin("products as p", "p.id", "o.product_id")
          .select(["o.mutation_revision", "o.product_id", "o.supplier_override_id", "p.default_supplier_id"])
          .where("o.seller_id", "=", context.sellerId).where("o.id", "=", salesOptionId).executeTakeFirstOrThrow();
        if (current.mutation_revision !== expected) throw new ApiError("VERSION_CONFLICT", { currentRevision: Number(current.mutation_revision) });
        if (current.product_id !== option.product_id) throw new ApiError("VERSION_CONFLICT", { currentRevision: Number(current.mutation_revision) });
        if ((current.supplier_override_id ?? current.default_supplier_id) !== supplierId) throw new ApiError("PREFLIGHT_FAILED");
        await sql`select so_set_supplier_item_name(${salesOptionId}::uuid,${supplierId}::uuid,${expected}::bigint,${input.itemName})`.execute(context.tx);
        const saved = await context.tx.selectFrom("sale_options as o")
          .innerJoin("sale_option_supplier_items as i", join => join.onRef("i.sale_option_id", "=", "o.id").onRef("i.seller_id", "=", "o.seller_id"))
          .select(["o.mutation_revision", "i.confirmed_at"]).where("o.seller_id", "=", context.sellerId)
          .where("o.id", "=", salesOptionId).where("i.supplier_id", "=", supplierId).executeTakeFirstOrThrow();
        return { httpStatus: 200, resourceId: salesOptionId, jobIds: [], errors: [], state: "succeeded",
          resultRevision: Number(saved.mutation_revision), confirmedAt: saved.confirmed_at.toISOString() };
      },
      project: async (_context, reference, input) => {
        if (reference.resultRevision === undefined || reference.confirmedAt === undefined) throw new Error("품목명 결과 참조가 없습니다.");
        return { salesOptionId, supplierId, itemName: input.itemName, optionRevision: reference.resultRevision, confirmedAt: reference.confirmedAt };
      },
    });
  }

  private async supplier(context: TenantContext, supplierId: string) {
    if (!z.uuid().safeParse(supplierId).success) throw new ApiError("NOT_FOUND");
    const supplier = await context.tx.selectFrom("suppliers").select(["id", "mutation_revision", "template_asset_id", "current_template_version_id"])
      .where("seller_id", "=", context.sellerId).where("id", "=", supplierId).executeTakeFirst();
    if (!supplier) throw new ApiError("NOT_FOUND");
    return supplier;
  }

  private async templateVersion(context: TenantContext, supplierId: string, versionId: string) {
    const version = await context.tx.selectFrom("supplier_template_versions").selectAll().where("seller_id", "=", context.sellerId)
      .where("supplier_id", "=", supplierId).where("id", "=", versionId).executeTakeFirst();
    if (!version) throw new ApiError("NOT_FOUND");
    return { id: version.id, supplierId, templateRevision: Number(version.revision), previousVersionId: version.previous_version_id,
      definition: { ruleFormatVersion: version.rule_format_version, layout: fromDb(version.layout_spec), columns: fromDb(version.column_specs) }, createdAt: version.created_at.toISOString() };
  }

  async getSupplierTemplate(request: Request, supplierId: string): Promise<Response> {
    return this.readTenantResponse(request, async context => {
      const supplier = await this.supplier(context, supplierId);
      return { supplierId, supplierRevision: Number(supplier.mutation_revision), legacyTemplateFileId: supplier.template_asset_id,
        currentVersion: supplier.current_template_version_id ? await this.templateVersion(context, supplierId, supplier.current_template_version_id) : null };
    });
  }

  async previewSupplierTemplate(request: Request, supplierId: string): Promise<Response> {
    const traceId = requestId();
    try {
      return await withReadDeadline(request, async deadline => {
        const draft = checkDraft(await readJsonBody(request, { ...bodyLimits, signal: deadline.signal }));
        const value = await this.templateRead(request, ownerCredential(request), deadline, async context => {
          await this.supplier(context, supplierId);
          return preview(draft);
        });
        return jsonResponse(value, traceId);
      });
    } catch (error) { return templateProblemResponse(error, traceId); }
  }

  async inspectSupplierTemplate(request: Request, supplierId: string): Promise<Response> {
    const traceId = requestId();
    try {
      const { credential, remainingMs } = await withReadDeadline(request, async deadline => {
        const credential = ownerCredential(request);
        await this.templateRead(request, credential, deadline, async context => { await this.supplier(context, supplierId); });
        return { credential, remainingMs: deadline.remaining() };
      });
      return await withInspection(async () => {
        // Only multipart reception runs under its own upload and idle limits.
        const upload = await readTemplateUpload(request);
        return withRequestDeadline(remainingMs, request.signal, async deadline => {
          const state = await this.templateRead(request, credential, deadline, async context => {
            const supplier = await this.supplier(context, supplierId);
            const version = supplier.current_template_version_id ? await this.templateVersion(context, supplierId, supplier.current_template_version_id) : null;
            return { revision: Number(supplier.mutation_revision), version };
          });
          const inspection = await inspectWorkbook(upload.file, upload.sheetIndex, upload.headerRowNumber,
            state.version ? checkDraft(state.version.definition) : null, performance.now() + deadline.remaining());
          if (templateDraftJsonBytes(inspection.draft) > templateDraftJsonLimit) throw new TemplateDraftTooLargeError();
          await this.templateRead(request, credential, deadline, async context => { await this.supplier(context, supplierId); });
          return jsonResponse({ supplierId, supplierRevision: state.revision, baseTemplateVersionId: state.version?.id ?? null, ...inspection }, traceId);
        });
      });
    } catch (error) { return templateProblemResponse(error, traceId); }
  }

  async saveSupplierTemplate(request: Request, supplierId: string): Promise<Response> {
    return this.command(request, {
      operationId: "saveSupplierTemplate", schema: saveSchema,
      validationError: issues => templateIssues(issues), errorResponse: templateProblemResponse,
      authorize: async context => { await this.supplier(context, supplierId); },
      effect: async (context, input) => {
        const errors = columnErrors(input.definition);
        if (errors.length) throw new TemplateValidationError(errors);
        const expected = expectedRevision(request.headers.get("x-expected-revision"));
        await sql`select so_lock_mutation_roots(ARRAY['suppliers'],ARRAY[${supplierId}::uuid])`.execute(context.tx);
        const current = await this.supplier(context, supplierId);
        if (current.mutation_revision !== expected) throw new ApiError("VERSION_CONFLICT", { currentRevision: Number(current.mutation_revision) });
        const id = (await sql<{ id: string }>`select so_publish_supplier_template(${supplierId}::uuid,${expected}::bigint,${JSON.stringify(toDb(input.definition.layout))}::jsonb,${JSON.stringify(toDb(input.definition.columns))}::jsonb,1) id`.execute(context.tx)).rows[0]!.id;
        const saved = await this.supplier(context, supplierId);
        return { httpStatus: 200, resourceId: id, jobIds: [], errors: [], state: "succeeded", resultRevision: Number(saved.mutation_revision) };
      },
      project: async (context, reference) => {
        if (reference.resourceId === null || reference.resultRevision === undefined) throw new Error("양식 결과 참조가 없습니다.");
        const version = await this.templateVersion(context, supplierId, reference.resourceId);
        return { supplierId, supplierRevision: reference.resultRevision, version, preview: preview(checkDraft(version.definition)) };
      },
    });
  }

  async getClaim(request: Request, claimId: string): Promise<Response> {
    return this.readResponse(request, (tx, principal) => inTenant(tx, principal.sellerId, principal.actor,
      context => readClaim(context, claimTarget(claimId), claimQuery(request))));
  }

  async getClaimManualMessage(request: Request, claimId: string): Promise<Response> {
    return this.readResponse(request, (tx, principal) => inTenant(tx, principal.sellerId, principal.actor,
      context => claimManualMessage(context, claimTarget(claimId))));
  }

  async markClaimManualDelivered(request: Request, claimId: string): Promise<Response> {
    return this.claimMark(request, claimId, "markClaimManualDelivered", "manual-delivered", markDelivered, deliveredClaim);
  }

  async markClaimResumeDelivered(request: Request, claimId: string): Promise<Response> {
    return this.claimFollowup(request, claimId, "markClaimResumeDelivered", "resume-delivered", "shipment_resume_notice");
  }

  async markClaimItemSentBack(request: Request, claimId: string): Promise<Response> {
    return this.claimFollowup(request, claimId, "markClaimItemSentBack", "sent-back", "send_back_to_customer");
  }

  private claimFollowup(request: Request, claimId: string, operationId: string, action: string, kind: FollowupKind): Promise<Response> {
    return this.claimMark(request, claimId, operationId, action,
      (context, target, expected, commandId) => completeFollowup(context, target, kind, expected, commandId),
      (context, target, reference) => followupResult(context, target, kind, reference));
  }

  /** What the seller did outside the app. No body: the claim and its revision say everything. */
  private claimMark(request: Request, claimId: string, operationId: string, action: string,
    mark: (context: TenantContext, claimId: string, expected: string, commandId: string) => ReturnType<typeof markDelivered>,
    project: (context: TenantContext, claimId: string, reference: CommandReference) => Promise<unknown>): Promise<Response> {
    const target = claimId.toLowerCase();
    return this.command(request, {
      operationId, schema: z.null(), withoutBody: true, fingerprintTarget: `/v1/claims/${target}/${action}`,
      errorResponse: manualDeliveryError,
      authorize: context => lockClaim(context, claimTarget(target)),
      effect: (context, _input, commandId) => mark(context, target, expectedRevision(request.headers.get("x-expected-revision")), commandId),
      project: (context, reference) => project(context, target, reference),
    });
  }

  /** Feature routes supply their runtime schema, current authorization and response projection. */
  async command<Input extends JsonValue>(request: Request, operation: {
    operationId: string; schema: z.ZodType<Input>; withoutBody?: true; semanticQuery?: JsonValue; verifiedUploadIds?: string[]; fingerprintTarget?: string;
    validationError?: (issues: z.core.$ZodIssue[]) => Error;
    errorResponse?: (error: unknown, traceId: string) => Promise<Response> | Response;
    authorize: (context: TenantContext, input: Input) => Promise<void>;
    effect: (context: TenantContext, input: Input, commandId: string) => Promise<CommandReference & { state: "accepted" | "running" | "succeeded" | "partial" | "failed" | "needs_confirmation" }>;
    project?: (context: TenantContext, reference: CommandReference, input: Input) => Promise<unknown>;
  }): Promise<Response> {
    const traceId = requestId();
    try {
      return await withWriteDeadline(request, async deadline => {
        const credential = ownerCredential(request);
        const key = idempotencyKey(request);
        const header = request.headers.get("x-expected-revision");
        const initialRevision = header === null ? null : expectedRevision(header);
        const limits = { ...bodyLimits, signal: deadline.signal };
        const parsed = operation.schema.safeParse(operation.withoutBody ? await readEmptyBody(request, limits) : await readJsonBody(request, limits));
        if (!parsed.success) throw operation.validationError?.(parsed.error.issues) ?? new ApiError("VALIDATION_FAILED", { errors: parsed.error.issues.slice(0, 100).map(issue => ({
          path: `/${issue.path.map(part => String(part).replaceAll("~", "~0").replaceAll("/", "~1")).join("/")}`.slice(0, 200),
          code: "VALIDATION_FAILED", message: "입력 형식을 확인해 주세요.",
        })) });
        const result = await writeTransaction(this.db, deadline, tx => this.authenticated(tx, request, credential, async context => {
          // Current resource authorization always precedes replay, including after revocation/redaction.
          await operation.authorize(context, parsed.data);
          const stored = await this.commands.execute(context, {
            operationId: operation.operationId, key,
            digest: requestFingerprint({ target: operation.fingerprintTarget ?? new URL(request.url).pathname, query: operation.semanticQuery ?? null,
              input: parsed.data, initialRevision, uploadIds: operation.verifiedUploadIds ?? [] }),
          }, id => operation.effect(context, parsed.data, id));
          const response = operation.project ? await operation.project(context, stored.reference, parsed.data) : stored.receipt;
          return { ...stored, response };
        }));
        const headers = { "cache-control": "no-store", "x-request-id": traceId,
          "idempotency-replayed": String(result.replayed), ...(result.httpStatus === 202 ? { location: `/v1/commands/${result.receipt.commandId}` } : {}) };
        return result.httpStatus === 204 ? new Response(null, { status: 204, headers }) : jsonResponse(result.response, traceId, result.httpStatus, headers);
      });
    } catch (error) { return operation.errorResponse ? operation.errorResponse(error, traceId) : problemResponse(error, traceId); }
  }
}
