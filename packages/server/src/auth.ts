import { createHash, timingSafeEqual } from "node:crypto";
import { sql, type Transaction } from "kysely";
import type { Database } from "@sellerorder/db";
import { ApiError } from "./problem.ts";

export function tokenHash(value: string): string { return createHash("sha256").update(value).digest("hex"); }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The user selector narrows auth RLS; only the complete token hash authenticates it. */
export class OwnerSessions {
  async authenticate(tx: Transaction<Database>, request: Request) {
    const cookies = (request.headers.get("cookie") ?? "").split(";").map(part => part.trim()).filter(part => part.startsWith("so_session="));
    const token = cookies.length === 1 ? cookies[0]!.slice("so_session=".length) : "";
    const [userId, secret, extra] = token.split(".");
    if (!userId || !uuid.test(userId) || !secret || !/^[A-Za-z0-9_-]{32,256}$/.test(secret) || extra !== undefined) throw new ApiError("UNAUTHENTICATED");
    await sql`set local role sellerorder_auth`.execute(tx);
    await sql`select set_config('app.user_id', ${userId}, true)`.execute(tx);
    const session = await tx.selectFrom("seller_sessions as session")
      .innerJoin("users as user", "user.id", "session.user_id")
      .innerJoin("sellers as seller", "seller.id", "session.seller_id")
      .innerJoin("kakao_connections as connection", "connection.id", "user.current_kakao_connection_id")
      .select(["session.id", "session.csrf_secret_hash", "session.user_id", "seller.id as seller_id"])
      .where("session.token_hash", "=", tokenHash(token)).where("session.session_kind", "=", "owner")
      .where("session.revoked_at", "is", null).where("session.replaced_at", "is", null)
      .where("session.issued_at", "<=", sql<Date>`clock_timestamp()`)
      .where("session.expires_at", ">", sql<Date>`clock_timestamp()`)
      .whereRef("seller.owner_user_id", "=", "user.id").where("seller.role", "=", "owner")
      .where("user.signup_completed_at", "is not", null).where("user.disabled_at", "is", null)
      .where("user.withdrawn_at", "is", null).where("user.kakao_disconnected_at", "is", null)
      .whereRef("connection.user_id", "=", "user.id").where("connection.state", "=", "linked")
      .where(eb => eb.not(eb.exists(eb.selectFrom("account_closure_requests").select("id").where("user_id", "=", userId)
        .whereRef("account_closure_requests.kakao_connection_id", "=", "user.current_kakao_connection_id"))))
      .forShare().executeTakeFirst();
    if (!session) throw new ApiError("UNAUTHENTICATED");
    for (const kind of ["terms", "privacy_processing"] as const) {
      const consent = await tx.selectFrom("user_consent_events").select("action").where("user_id", "=", userId)
        .where("consent_kind", "=", kind).orderBy("sequence", "desc").limit(1).executeTakeFirst();
      if (consent?.action !== "agree") throw new ApiError("OWNER_REQUIRED");
    }
    return { sellerId: session.seller_id, actor: { type: "owner" as const, id: session.user_id }, csrfHash: session.csrf_secret_hash };
  }

  verifyWrite(request: Request, csrfHash: string): void {
    const origin = request.headers.get("origin");
    const token = request.headers.get("x-csrf-token");
    // Compare against the server's request URL, never X-Forwarded-* supplied by the caller.
    if (origin !== new URL(request.url).origin || !token || token.length > 256 ||
      !/^[a-f0-9]{64}$/.test(csrfHash) || !timingSafeEqual(Buffer.from(tokenHash(token), "hex"), Buffer.from(csrfHash, "hex"))) {
      throw new ApiError("CSRF_INVALID");
    }
  }
}
