import { createHash, randomUUID } from "node:crypto";
import { sql, type Kysely } from "kysely";
import type { Database } from "@sellerorder/db";
import type { ConsentManifest } from "./consent-manifest.ts";
import type { LocalLoginService } from "./local-test-login.ts";
import { VerifiedIdentitySessions, type IdentitySessionSource } from "./identity-sessions.ts";
import { ApiError } from "./problem.ts";
import type { RequestDeadline } from "./request-deadline.ts";

const provider = "local-test:auth-1";
export function localTestUserId(label: string): string {
  if (!/^[a-z0-9_-]{1,32}$/.test(label)) throw new ApiError("VALIDATION_FAILED");
  const bytes = createHash("sha256").update(`${provider}:sellerorder:${label}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 15) | 128; bytes[8] = (bytes[8]! & 63) | 128;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The adapter replaces only verified identity facts and their DB cause. */
export class LocalIdentityLogin implements LocalLoginService {
  readonly sessions: VerifiedIdentitySessions;
  readonly source: IdentitySessionSource = { async create(tx, identity, connection, target) {
    const id = randomUUID();
    await sql`insert into local_identity_verifications(id,user_id,provider_app_ref,auth_subject,connection_id,connection_generation,result_session_id)
      values(${id}::uuid,${identity.userId}::uuid,${provider},${identity.subject},${connection.id}::uuid,${connection.generation}::bigint,${target}::uuid)`.execute(tx);
    return { id, column: "local_identity_verification_id", timestamp: sql<Date>`(select verified_at from local_identity_verifications where id=${id}::uuid and user_id=${identity.userId}::uuid)` };
  } };
  constructor(db: Kysely<Database>, manifest: ConsentManifest) { this.sessions = new VerifiedIdentitySessions(db, manifest); }
  login(label: string, deadline?: RequestDeadline) {
    const userId = localTestUserId(label);
    return this.sessions.login({ userId, subject: `${provider}:${userId}`, providerAppRef: provider, displayName: `시험 계정 ${label}` }, this.source, deadline);
  }
}
