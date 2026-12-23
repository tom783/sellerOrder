import { describe, expect, it } from "vitest";
import { orderTemplateErrors, TemplateValidationError, templateProblemResponse } from "./supplier-template-errors.ts";

describe("R228 양식 오류 순서와 상한", () => {
  it("양식 전체 오류 다음 숫자 인덱스·path·code 순이고 중복은 하나만 남는다", () => {
    const error = (path: string, code: string) => ({ path, code, message: "확인" });
    const input = [error("/definition/columns/10/binding", "B"), error("/definition/columns/2/required", "B"), error("/definition", "A"), error("/definition/columns/2/binding", "B"), error("/definition/columns/2/binding", "A"), error("/definition/columns/2/binding", "A")];
    expect(orderTemplateErrors(input).map(item => [item.path, item.code])).toEqual([["/definition", "A"], ["/definition/columns/2/binding", "A"], ["/definition/columns/2/binding", "B"], ["/definition/columns/2/required", "B"], ["/definition/columns/10/binding", "B"]]);
  });
  it("중복 제거 뒤 101건이면 100건과 전체 수를, 정확히 100건이면 detail 없이 반환한다", async () => {
    const errors = Array.from({ length: 101 }, (_, index) => ({ path: `/definition/columns/${index}/binding`, code: "REQUIRED_BINDING_MISSING", message: "확인" }));
    const over = await templateProblemResponse(new TemplateValidationError([...errors, errors[0]!]), "synthetic-trace");
    expect(over.status).toBe(422); const body = await over.json(); expect(body.errors).toHaveLength(100); expect(body.detail).toContain("101");
    const exact = await templateProblemResponse(new TemplateValidationError(errors.slice(0, 100)), "synthetic-trace");
    expect((await exact.json()).detail).toBeUndefined();
  });
});
