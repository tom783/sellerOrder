import { randomUUID } from "node:crypto";
import { errorStatus, problemSchema, type ErrorCode, type Problem } from "@sellerorder/contracts";

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly options: Pick<Problem, "currentRevision" | "retryAfterSeconds" | "errors" | "accountClosure">;
  constructor(code: ErrorCode, options: ApiError["options"] = {}) {
    super(code);
    this.code = code;
    this.options = options;
  }
}

export function requestId(): string { return randomUUID(); }

/** Never send database messages, request values, cookies or stack traces to clients. */
export function problemResponse(error: unknown, traceId = requestId()): Response {
  const failure = error instanceof ApiError ? error : new ApiError("TEMPORARILY_UNAVAILABLE");
  const status = errorStatus[failure.code];
  const retryAfterSeconds = status === 429 ? (failure.options.retryAfterSeconds ?? 1) : failure.options.retryAfterSeconds;
  const body = problemSchema.parse({
    type: "about:blank", title: failure.code, code: failure.code, status, traceId,
    retryable: status === 429 || status === 503, ...failure.options,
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
