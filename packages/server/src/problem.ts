import { randomUUID } from "node:crypto";
import { errorStatus, problemSchema, type ErrorCode, type Problem } from "@sellerorder/contracts";

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly options: Pick<Problem, "currentRevision" | "currentState" | "currentStateDomain" | "retryAfterSeconds" | "errors" | "accountClosure">;
  constructor(code: ErrorCode, options: ApiError["options"] = {}) {
    super(code);
    this.code = code;
    this.options = options;
  }
}

export function requestId(): string { return randomUUID(); }

/** Allowlisted categories only: never serialize an Error, SQLSTATE, stack or input. */
export function unexpectedCategory(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  if (code === "57014" || code === "25P03" || code === "25P04") return "database_timeout";
  if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return "database_failure";
  return "internal_failure";
}

/** Never send database messages, request values, cookies or stack traces to clients. */
export function problemResponse(error: unknown, traceId = requestId()): Response {
  if (!(error instanceof ApiError)) console.error(JSON.stringify({ event: "request_failed", traceId, category: unexpectedCategory(error) }));
  const failure = error instanceof ApiError ? error : new ApiError("TEMPORARILY_UNAVAILABLE");
  const status = errorStatus[failure.code];
  // 회수 전 완료 결과의 오류에는 업무·receipt 관련 선택 정보를 내보내지 않는다.
  const options: ApiError["options"] = failure.code === "TRADE_CONNECTION_REVOKED_AFTER_EFFECT" ? {} : failure.options;
  const retryAfterSeconds = status === 429 ? (options.retryAfterSeconds ?? 1) : options.retryAfterSeconds;
  const body = problemSchema.parse({
    type: "about:blank", title: failure.code, code: failure.code, status, traceId,
    retryable: status === 429 || status === 503, ...options,
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
  });
  return Response.json(body, { status, headers: {
    "content-type": "application/problem+json", "cache-control": "no-store", "x-request-id": traceId,
    ...(status === 429 ? { "retry-after": String(retryAfterSeconds) } : {}),
  } });
}

export function jsonResponse(body: unknown, traceId: string, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store", "x-request-id": traceId, ...headers } });
}
