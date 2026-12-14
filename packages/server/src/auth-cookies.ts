import { createHmac, randomBytes } from "node:crypto";
import { ApiError } from "./problem.ts";

export type SessionKind = "signup" | "reconsent" | "owner";
export interface IssuedSession { kind: SessionKind; token: string; expiresAt: Date }
export const sessionCookieNames = { signup: "so_signup", reconsent: "so_reconsent", owner: "so_session" } as const;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sessionCookie(request: Request, kind: SessionKind): { token: string; userId: string } | undefined {
  const name = `${sessionCookieNames[kind]}=`;
  const selector = new RegExp(`^${sessionCookieNames[kind]}(?:=|\\s|$)`);
  const values = (request.headers.get("cookie") ?? "").split(";").map(value => value.trim()).filter(value => selector.test(value));
  if (!values.length) return undefined;
  const token = values.length === 1 && values[0]!.startsWith(name) ? values[0]!.slice(name.length) : "";
  const [userId, secret, extra] = token.split(".");
  if (!userId || !uuid.test(userId) || !secret || !/^[A-Za-z0-9_-]{32,256}$/.test(secret) || extra !== undefined) {
    throw new ApiError(kind === "signup" ? "SIGNUP_SESSION_INVALID" : kind === "reconsent" ? "CONSENT_SESSION_INVALID" : "UNAUTHENTICATED");
  }
  return { token, userId: userId.toLowerCase() };
}

// A domain-separated PRF permits CSRF retrieval without storing or recovering plaintext.
export function sessionCsrf(token: string): string {
  return createHmac("sha256", token).update("sellerorder:session-csrf:v1").digest("base64url");
}
export function newSessionToken(userId: string): string { return `${userId}.${randomBytes(32).toString("base64url")}`; }

export function serializeSessionCookie(kind: SessionKind, token: string, expiresAt: Date, secure = true): string {
  return `${sessionCookieNames[kind]}=${token}; Path=/v1; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secure ? "; Secure" : ""}`;
}
export function expireSessionCookie(kind: SessionKind, secure = true): string {
  return `${sessionCookieNames[kind]}=; Path=/v1; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}
