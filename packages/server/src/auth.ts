import { createHash, timingSafeEqual } from "node:crypto";
import { sql, type Transaction } from "kysely";
import type { Database } from "@sellerorder/db";
import { ApiError } from "./problem.ts";
import type { ReadOperation } from "./read-request.ts";

export function tokenHash(value: string): string { return createHash("sha256").update(value).digest("hex"); }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ownerCredential(request: Request): { userId: string; tokenDigest: string } {
  const cookies = (request.headers.get("cookie") ?? "").split(";").map(part => part.trim());
  const sessions = cookies.filter(part => /^so_session(?:=|\s|$)/.test(part));
  const token = sessions.length === 1 && sessions[0]!.startsWith("so_session=") ? sessions[0]!.slice("so_session=".length) : "";
  const [userId, secret, extra] = token.split(".");
  if (!userId || !uuid.test(userId) || !secret || !/^[A-Za-z0-9_-]{32,256}$/.test(secret) || extra !== undefined) throw new ApiError("UNAUTHENTICATED");
  return { userId, tokenDigest: tokenHash(token) };
}

/** Pinned G11 errors: a different denial with the same SQLSTATE is never reconsent. */
export function authAccessError(error: unknown): unknown {
  if (!error || typeof error !== "object" || !("code" in error) || !("message" in error)) return error;
  if (error.code === "42501") {
    if (error.message === "so_assert_auth_access: 현재 필수판 재동의 필요") return new ApiError("RECONSENT_REQUIRED");
    if (["so_assert_auth_access: 목적/현재 세션/TTL 무효", "so_assert_auth_access: 잠금 후 TTL 무효"].includes(String(error.message))) return new ApiError("UNAUTHENTICATED");
  }
  if (error.code === "23514" && error.message === "so_auth_current_connection: 종료/연결 불명 또는 무효") return new ApiError("OWNER_REQUIRED");
  return error;
}

export const snapshotReadOperations: readonly ReadOperation[] = Object.freeze([
  "getHomeSummary",
  "listHomeTasks",
  "listHomeDispatches",
  "listHomeProductDispatches",
  "listHomeProductSales",
  "listProducts",
  "listListingConnectionRows",
]);

async function assertReadAccess(tx: Transaction<Database>, sessionId: string, operation: "read" | ReadOperation) {
  // Continuations also need the snapshot lock. All other reads become read-only here.
  if (operation !== "read" && snapshotReadOperations.includes(operation)) {
    await sql`select so_assert_auth_read(${sessionId}::uuid, true)`.execute(tx);
  } else {
    await sql`select so_assert_auth_read(${sessionId}::uuid)`.execute(tx);
  }
}

/** The user selector narrows auth RLS; only the complete token hash authenticates it. */
export class OwnerSessions {
  readonly manifestDigest: string;
  readonly origin: string | undefined;
  // Deployment/composition input only; never accept a request header or read the DB head as trust.
  constructor(manifestDigest = process.env.CONSENT_MANIFEST_DIGEST ?? "", origin = process.env.PUBLIC_ORIGIN) {
    this.manifestDigest = manifestDigest; this.origin = origin;
  }

  async authenticate(tx: Transaction<Database>, credential: ReturnType<typeof ownerCredential>, access: "write" | "read" | ReadOperation = "write") {
    const { userId, tokenDigest } = credential;
    if (!/^[a-f0-9]{64}$/.test(this.manifestDigest)) throw new Error("동의 배포 snapshot 설정이 필요합니다.");
    await sql`set local role sellerorder_auth`.execute(tx);
    await sql`select set_config('app.user_id', ${userId}, true), set_config('app.consent_manifest_digest', ${this.manifestDigest}, true)`.execute(tx);
    // Resolve the credential without row locks. The DB guards take locks in their own order.
    const session = await tx.selectFrom("seller_sessions as session")
      .innerJoin("users as user", "user.id", "session.user_id")
      .innerJoin("sellers as seller", "seller.id", "session.seller_id")
      .select(["session.id", "session.csrf_secret_hash", "session.user_id", "seller.id as seller_id"])
      .where("session.token_hash", "=", tokenDigest).where("session.session_kind", "=", "owner")
      .where("session.revoked_at", "is", null).where("session.replaced_at", "is", null)
      .where("session.issued_at", "<=", sql<Date>`clock_timestamp()`)
      .where("session.expires_at", ">", sql<Date>`clock_timestamp()`)
      .whereRef("seller.owner_user_id", "=", "user.id").where("seller.role", "=", "owner")
      .where("user.signup_completed_at", "is not", null).where("user.disabled_at", "is", null)
      .where("user.withdrawn_at", "is", null).where("user.kakao_disconnected_at", "is", null)
      .executeTakeFirst();
    if (!session) throw new ApiError("UNAUTHENTICATED");
    try {
      if (access === "write") await sql`select so_assert_auth_access(${session.id}::uuid, 'owner')`.execute(tx);
      else await assertReadAccess(tx, session.id, access);
    } catch (error) { throw authAccessError(error); }
    return { sellerId: session.seller_id, actor: { type: "owner" as const, id: session.user_id }, csrfHash: session.csrf_secret_hash };
  }

  verifyWrite(request: Request, csrfHash: string): void {
    // Next's internal request URL can use the upstream HTTP port behind TLS termination.
    // Compare a deployment-supplied canonical origin, never caller forwarding headers.
    if (!this.origin || !/^https?:\/\//.test(this.origin) || new URL(this.origin).origin !== this.origin ||
      (process.env.NODE_ENV === "production" && !this.origin.startsWith("https://"))) throw new Error("공개 Origin 설정이 필요합니다.");
    const origin = request.headers.get("origin");
    const token = request.headers.get("x-csrf-token");
    if (origin !== this.origin || !token || token.length > 256 ||
      !/^[a-f0-9]{64}$/.test(csrfHash) || !timingSafeEqual(Buffer.from(tokenHash(token), "hex"), Buffer.from(csrfHash, "hex"))) {
      throw new ApiError("CSRF_INVALID");
    }
  }
}
