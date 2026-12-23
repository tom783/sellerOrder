import { ApiError } from "./problem.ts";
import { TemplateDraftTooLargeError } from "./supplier-template-errors.ts";

export const inspectionLimits = Object.freeze({ parseMs: 30_000, styleRecords: 65_536, sheetRecords: 1024, columnRecords: 16_384, drawingRecords: 4096, candidateBytes: 131_072, headerBytes: 917_504, sampleBytes: 917_504, xmlDepth: 64, xmlTagChars: 65_536, xmlTextChars: 131_072, xmlAttributes: 128 });
export class ByteBudget {
  private used = 0;
  readonly limit: number;
  constructor(limit: number) { this.limit = limit; }
  take(bytes: number): void { this.used += bytes; if (this.used > this.limit) throw new TemplateDraftTooLargeError(); }
}
export class RecordBudget {
  private used = 0;
  readonly limit: number;
  constructor(limit: number) { this.limit = limit; }
  take(): void { if (++this.used > this.limit) throw new ApiError("VALIDATION_FAILED", { errors: [{ path: "/file", code: "TEMPLATE_UNREADABLE", message: "양식 파일을 확인해 주세요." }] }); }
}
export function inspectionDeadline(): number { return performance.now() + inspectionLimits.parseMs; }
export function checkInspectionDeadline(deadline: number): void {
  if (performance.now() >= deadline) throw new ApiError("TEMPORARILY_UNAVAILABLE");
}
