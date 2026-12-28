import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Server } from "node:http";
import { ApiError, problemResponse } from "./problem.ts";
import { serializeSessionCookie, expireSessionCookie, type IssuedSession } from "./auth-cookies.ts";
import { parseLocalTestLoginFlag } from "./local-test-flag.ts";
import { bodyLimits, readTextBody } from "./request-body.ts";
import { withWriteDeadline, type RequestDeadline } from "./request-deadline.ts";

export const localLoginPath = "/v1/auth/local-test/login";
const cloudSettings = ["K_SERVICE", "K_REVISION", "CLOUD_RUN_JOB", "GOOGLE_CLOUD_PROJECT", "GCLOUD_PROJECT", "GCP_PROJECT", "VERCEL", "FLY_APP_NAME", "AWS_LAMBDA_FUNCTION_NAME", "RENDER", "DYNO"];
export type VerifiedLocalSession = IssuedSession;
export interface LocalLoginService { login(label: string, deadline: RequestDeadline): Promise<VerifiedLocalSession> }

export function localTestLoginConfigured(env: NodeJS.ProcessEnv): boolean {
  try { return env.NODE_ENV === "development" && parseLocalTestLoginFlag(env.LOCAL_TEST_LOGIN_ENABLED) && env.EXTERNAL_SERVICES_MODE === "mock"
    && !cloudSettings.some(key => Boolean(env[key])); } catch { return false; }
}
export function localTestLoginEnabled(env: NodeJS.ProcessEnv, server: Server): boolean {
  const address = server.address();
  return localTestLoginConfigured(env) && server.listening && address !== null && typeof address !== "string"
    && (address.address === "127.0.0.1" || address.address === "::1");
}

/** This controller is mounted only by the development Node entry, never Next standalone. */
export class LocalTestLogin {
  readonly server: Server;
  readonly env: NodeJS.ProcessEnv;
  readonly service: LocalLoginService;
  readonly page: (flow: string) => string;
  readonly flowKey = randomBytes(32);
  constructor(server: Server, env: NodeJS.ProcessEnv, service: LocalLoginService, page: (flow: string) => string) {
    this.server = server; this.env = { ...env }; this.service = service; this.page = page;
  }
  private sign(value: string): string { return createHmac("sha256", this.flowKey).update(value).digest("base64url"); }
  async handle(request: Request): Promise<Response> {
    if (!localTestLoginEnabled(this.env, this.server) || new URL(request.url).pathname !== localLoginPath) return problemResponse(new ApiError("NOT_FOUND"));
    const address = this.server.address();
    if (!address || typeof address === "string") return problemResponse(new ApiError("NOT_FOUND"));
    const base = `http://${address.family === "IPv6" ? `[${address.address}]` : address.address}:${address.port}`;
    if (new URL(request.url).origin !== base || ["forwarded", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-for"].some(name => request.headers.has(name))) {
      return problemResponse(new ApiError("CSRF_INVALID"));
    }
    if (request.method === "GET") {
      const nonce = `${Date.now()}.${randomBytes(32).toString("base64url")}`;
      const flow = `${nonce}.${this.sign(nonce)}`;
      // A no-referrer form navigation emits Origin:null in Chromium. Keep same-origin
      // referrers so the existing strict Origin check remains usable and unchanged.
      return new Response(this.page(flow), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "same-origin",
        "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'",
        "set-cookie": `so_local_login=${flow}; Path=${localLoginPath}; HttpOnly; SameSite=Strict; Max-Age=600` } });
    }
    if (request.method !== "POST") return problemResponse(new ApiError("NOT_FOUND"));
    try {
      return await withWriteDeadline(request, async deadline => {
        if (request.headers.get("origin") !== base || request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded") throw new ApiError("CSRF_INVALID");
        const body = await readTextBody(request, { ...bodyLimits, maxBytes: 4096, signal: deadline.signal }).catch((error: unknown) => {
          if (error instanceof ApiError && error.code === "PAYLOAD_TOO_LARGE") throw new ApiError("BAD_REQUEST");
          throw error;
        });
        const fields = new URLSearchParams(body), flow = fields.get("flow") ?? "";
        const cookies = (request.headers.get("cookie") ?? "").split(";").map(cookie => cookie.trim()).filter(cookie => cookie.startsWith("so_local_login="));
        const [time, nonce, signature, extra] = flow.split(".");
        const expected = this.sign(`${time}.${nonce}`);
        if (cookies.length !== 1 || cookies[0] !== `so_local_login=${flow}` || !time || !nonce || !signature || extra !== undefined
          || !/^\d+$/.test(time) || !/^[A-Za-z0-9_-]{43}$/.test(nonce) || signature.length !== expected.length
          || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) || Date.now() < Number(time) || Date.now() - Number(time) >= 600_000) throw new ApiError("CSRF_INVALID");
        const label = fields.get("label") ?? "";
        if (!/^[a-z0-9_-]{1,32}$/.test(label) || [...fields.keys()].some(key => key !== "flow" && key !== "label") || fields.getAll("label").length !== 1 || fields.getAll("flow").length !== 1) throw new ApiError("VALIDATION_FAILED");
        const session = await this.service.login(label, deadline);
        const headers = new Headers({ location: localLoginPath, "cache-control": "no-store", "referrer-policy": "no-referrer" });
        // Loopback development uses the same Secure owner/signup cookies as the shared endpoints.
        headers.append("set-cookie", serializeSessionCookie(session.kind, session.token, session.expiresAt));
        for (const kind of ["signup", "reconsent", "owner"] as const) if (kind !== session.kind) headers.append("set-cookie", expireSessionCookie(kind));
        return new Response(null, { status: 303, headers });
      });
    } catch (error) { return problemResponse(error); }
  }
}
