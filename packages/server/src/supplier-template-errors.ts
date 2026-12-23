import type { z } from "zod";
import type { Problem } from "@sellerorder/contracts";
import { ApiError, problemResponse } from "./problem.ts";

type FieldError = NonNullable<Problem["errors"]>[number];
const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export function orderTemplateErrors(errors: FieldError[]): FieldError[] {
  const unique = new Map<string, FieldError>();
  for (const error of errors) if (!unique.has(JSON.stringify([error.path, error.code]))) unique.set(JSON.stringify([error.path, error.code]), error);
  const column = (path: string) => { const match = /^\/definition\/columns\/(\d+)(?:\/|$)/.exec(path); return match ? Number(match[1]) : -1; };
  return [...unique.values()].sort((a, b) => column(a.path) - column(b.path) || compareText(a.path, b.path) || compareText(a.code, b.code));
}
export class TemplateValidationError extends ApiError {
  readonly total: number;
  constructor(errors: FieldError[]) {
    const ordered = orderTemplateErrors(errors);
    super("VALIDATION_FAILED", { errors: ordered.slice(0, 100) });
    this.total = ordered.length;
  }
}
export class TemplateDraftTooLargeError extends ApiError {
  constructor() { super("PAYLOAD_TOO_LARGE"); }
}
export function templateIssues(issues: z.core.$ZodIssue[], prefix = ""): TemplateValidationError {
  return new TemplateValidationError(issues.map(issue => ({ path: `${prefix}/${issue.path.map(part => String(part).replaceAll("~", "~0").replaceAll("/", "~1")).join("/")}`.replace(/\/$/, "") || "/definition",
    code: "VALIDATION_FAILED", message: "양식 구조를 확인해 주세요." })));
}
export async function templateProblemResponse(error: unknown, traceId: string): Promise<Response> {
  const response = problemResponse(error, traceId);
  const detail = error instanceof TemplateValidationError && error.total > 100 ? `전체 문제 ${error.total}건 중 앞 100건만 표시합니다.`
    : error instanceof TemplateDraftTooLargeError ? "칸이 너무 많아 저장할 수 없는 양식이에요." : undefined;
  if (detail === undefined) return response;
  const body = await response.json() as Problem;
  return Response.json({ ...body, detail }, { status: response.status, headers: response.headers });
}
