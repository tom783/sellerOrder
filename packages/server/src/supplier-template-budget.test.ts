import { describe, expect, it } from "vitest";
import { checkInspectionDeadline, RecordBudget } from "./supplier-template-budget.ts";

describe("검사 시간 경계", () => {
  it("실제 경과 시간이 만료되면 기존 503으로 중단한다", () => {
    expect(() => checkInspectionDeadline(performance.now() - 1)).toThrowError(expect.objectContaining({ code: "TEMPORARILY_UNAVAILABLE" }));
    expect(() => checkInspectionDeadline(performance.now() + 1000)).not.toThrow();
  });
  it("낮춘 레코드 한도를 초과하면 기존 422로 즉시 중단한다", () => {
    const budget = new RecordBudget(2); budget.take(); budget.take();
    expect(() => budget.take()).toThrowError(expect.objectContaining({ code: "VALIDATION_FAILED" }));
  });
});
