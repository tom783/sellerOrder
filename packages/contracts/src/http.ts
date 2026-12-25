import { z } from "zod";

// API draft.4 §2 / components.responses. Keep the public code/status pairing explicit.
export const errorStatus = {
  BAD_REQUEST: 400, IDEMPOTENCY_KEY_REQUIRED: 400, INVALID_CURSOR: 400,
  KAKAO_CALLBACK_INVALID: 400, KAKAO_LOGIN_CANCELED: 400,
  UNAUTHENTICATED: 401, DEVICE_TOKEN_INVALID: 401, OTP_INVALID: 401,
  CALLBACK_AUTH_INVALID: 401, KAKAO_ID_TOKEN_INVALID: 401, SIGNUP_SESSION_INVALID: 401,
  CONSENT_SESSION_INVALID: 401,
  OWNER_REQUIRED: 403, SCOPE_FORBIDDEN: 403, DEVICE_REVOKED: 403,
  CSRF_INVALID: 403, RECOVERY_EPOCH_MISMATCH: 403,
  ACCOUNT_CLOSURE_PENDING: 403, CONSENT_REPLAY_ONLY: 403, KAKAO_LINK_UNCONFIRMED: 403,
  RECONSENT_REQUIRED: 403, NOT_FOUND: 404,
  TRADE_CONNECTION_REVOKED: 409, TRADE_CONNECTION_REVOKED_AFTER_EFFECT: 409, TRADE_INVITATION_SELF: 409, TRADE_ALREADY_CONNECTED: 409, IDEMPOTENCY_KEY_REUSED: 409, INVALID_TRANSITION: 409, ACTIVE_BATCH_CONFLICT: 409,
  TRACKING_DUPLICATE: 409, CLAIM_OPEN: 409, ORDER_CANCELED: 409, PREFLIGHT_FAILED: 409,
  EXTERNAL_RESULT_UNKNOWN: 409, RETRY_NOT_SAFE: 409, CAUSE_NOT_RESOLVED: 409, ROW_LOCKED: 409,
  DEVICE_REPLACEMENT_REQUIRED: 409, DEVICE_REPLACEMENT_PENDING: 409, PAIRING_CODE_USED: 409,
  LEASE_LOST: 409, SEQUENCE_CONFLICT: 409, TASK_ALREADY_CLAIMED: 409, AI_PROPOSAL_CONFLICT: 409,
  POLICY_UNRESOLVED: 409, FILE_NOT_READY: 409, EXCHANGE_DUPLICATE_SUSPECTED: 409,
  BUSINESS_WINDOW_CLOSED: 409, BUDGET_EXHAUSTED: 409, CONSENT_VERSION_CONFLICT: 409,
  CONSENT_SUBMISSION_PENDING: 409, JOB_INPUT_REVISION_MISMATCH: 409, ORDER_FORM_SELECTION_CHANGED: 409,
  LINK_EXPIRED: 410, PAIRING_CODE_EXPIRED: 410, CHALLENGE_EXPIRED: 410, TASK_EXPIRED: 410,
  FILE_EXPIRED: 410, CURSOR_EXPIRED: 410, NOT_AFTER_EXCEEDED: 410,
  VERSION_CONFLICT: 412, PAYLOAD_TOO_LARGE: 413, FILE_TYPE_UNSUPPORTED: 415,
  VALIDATION_FAILED: 422, TRACKING_INVALID: 422, PHOTO_REQUIRED: 422, PHOTO_PIXEL_LIMIT_EXCEEDED: 422, MAPPING_INCOMPLETE: 422,
  PROCEDURE_SIGNATURE_INVALID: 422, NORMALIZATION_INVALID: 422, PII_NOT_REDACTED: 422,
  AI_RESULT_INVALID: 422, CAPABILITY_UNAVAILABLE: 422, RUNTIME_SIGNATURE_INVALID: 422,
  SIGNUP_CONSENT_REQUIRED: 422, BUSINESS_WINDOW_START_EQUALS_END: 422,
  RECONSENT_CONSENT_REQUIRED: 422, BUSINESS_NAME_REQUIRED: 422,
  RUNNER_UPDATE_REQUIRED: 426, PRECONDITION_REQUIRED: 428,
  RATE_LIMITED: 429, OTP_RATE_LIMITED: 429, CLAIM_REFRESH_COOLDOWN: 429,
  TEMPORARILY_UNAVAILABLE: 503, CONTROL_LEDGER_UNAVAILABLE: 503, SERVER_RECOVERY_IN_PROGRESS: 503,
} as const;
export type ErrorCode = keyof typeof errorStatus;
export const opaqueIdSchema = z.string().min(1).max(100);
export const fieldErrorSchema = z.strictObject({
  path: z.string().min(1).max(200), code: z.string().min(1).max(80), message: z.string().min(1).max(500),
});
const accountClosureStatusSchema = z.strictObject({
  state: z.enum(["waiting", "purgePending"]),
  acceptedAt: z.iso.datetime(), purgeDueAt: z.iso.datetime(),
});
export const problemSchema = z.strictObject({
  type: z.url().max(2048), title: z.string().min(1).max(200),
  status: z.number().int().min(400).max(599), code: z.enum(Object.keys(errorStatus) as [ErrorCode, ...ErrorCode[]]),
  traceId: opaqueIdSchema, retryable: z.boolean(), detail: z.string().max(800).optional(),
  currentRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  currentState: z.string().min(1).optional(),
  currentStateDomain: z.enum(["fulfillment", "cancel", "return", "trade_link_invite"]).optional(),
  retryAfterSeconds: z.number().int().min(0).optional(), errors: z.array(fieldErrorSchema).max(100).optional(),
  accountClosure: accountClosureStatusSchema.optional(),
}).superRefine((problem, context) => {
  if ((problem.currentState === undefined) !== (problem.currentStateDomain === undefined) ||
      (problem.currentState !== undefined && problem.code !== "INVALID_TRANSITION")) {
    context.addIssue({ code: "custom", path: ["currentState"], message: "현재 상태와 영역은 INVALID_TRANSITION에서만 함께 제공할 수 있습니다." });
  }
  if (problem.code === "TRADE_CONNECTION_REVOKED" && (problem.status !== 409 || problem.retryable)) {
    context.addIssue({ code: "custom", path: ["retryable"], message: "회수된 거래 연결은 409이며 재시도할 수 없습니다." });
  }
  if (problem.code === "TRADE_CONNECTION_REVOKED_AFTER_EFFECT") {
    if (problem.status !== 409 || problem.retryable || problem.type !== "about:blank" || problem.title !== problem.code ||
        problem.detail !== undefined || problem.currentRevision !== undefined || problem.retryAfterSeconds !== undefined ||
        problem.errors !== undefined || problem.accountClosure !== undefined) {
      context.addIssue({ code: "custom", path: ["code"], message: "회수 전 처리 결과는 최소 오류 필드만 포함해야 합니다." });
    }
  }
  if (problem.code === "CLAIM_REFRESH_COOLDOWN" && !(problem.retryAfterSeconds! >= 1)) {
    context.addIssue({ code: "custom", path: ["retryAfterSeconds"], message: "지금 확인의 1분 제한에는 1 이상의 남은 초가 필요합니다." });
  }
  if (problem.code === "ACCOUNT_CLOSURE_PENDING") {
    if (problem.accountClosure === undefined) {
      context.addIssue({ code: "custom", path: ["accountClosure"], message: "탈퇴 처리 중 오류에는 확정된 접수 정보가 필요합니다." });
    }
  } else if (problem.accountClosure !== undefined) {
    context.addIssue({ code: "custom", path: ["accountClosure"], message: "이 오류에는 탈퇴 접수 정보를 포함할 수 없습니다." });
  }
});
export type Problem = z.infer<typeof problemSchema>;
export const commandStateSchema = z.enum(["accepted", "running", "succeeded", "partial", "failed", "needs_confirmation"]);
export const commandReceiptSchema = z.strictObject({
  commandId: opaqueIdSchema, state: z.literal("accepted"), resourceId: opaqueIdSchema.nullable(),
  jobIds: z.array(opaqueIdSchema).max(100), acceptedAt: z.iso.datetime(),
});
/** 판매처 "지금 확인"의 결과. syncClaim과 syncOrder의 끝난 Command에만 둔다(R380). */
export const marketplaceCheckSchema = z.strictObject({
  result: z.enum(["confirmed", "not_reflected", "unconfirmed"]), checkedAt: z.iso.datetime().nullable(),
  /** 응답할 때 남은 초. 429 본문의 값과 달리 0이 있다. confirmed에는 두지 않는다. */
  retryAfterSeconds: z.number().int().min(0).optional(),
});
export const commandSchema = z.strictObject({
  id: opaqueIdSchema, state: commandStateSchema, resourceId: opaqueIdSchema.nullable(),
  jobIds: z.array(opaqueIdSchema).max(100), acceptedAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(), errors: z.array(fieldErrorSchema).max(100),
  marketplaceCheck: marketplaceCheckSchema.optional(),
}).superRefine((command, context) => {
  const check = command.marketplaceCheck;
  if (check && (command.state !== (check.result === "unconfirmed" ? "failed" : "succeeded") || command.completedAt === null ||
      (check.checkedAt === null) !== (check.result === "unconfirmed") || (check.retryAfterSeconds === undefined) !== (check.result === "confirmed"))) {
    context.addIssue({ code: "custom", path: ["marketplaceCheck"], message: "지금 확인의 결과는 끝난 상태, 확인한 시각, 남은 초와 맞아야 합니다." });
  }
});
export type Command = z.infer<typeof commandSchema>;
