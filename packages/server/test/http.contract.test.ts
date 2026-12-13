import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { commandSchema, commandReceiptSchema, errorStatus, problemSchema, fieldErrorSchema } from "@sellerorder/contracts";
import { ApiError, problemResponse } from "../src/problem.ts";

const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
describe("API draft.4 실제 규범 대조", () => {
  it("오류 code와 HTTP status 전체가 승인 responses 정의와 같다", () => {
    const mapped: Record<string, number> = {};
    for (const [name, value] of Object.entries(api.components.responses) as [string, { description: string }][]) {
      if (!/^Error\d+$/.test(name)) continue;
      for (const code of value.description.split(":")[1]!.split(",").map(code => code.trim())) mapped[code] = Number(name.slice(5));
    }
    expect(errorStatus).toEqual(mapped);
    expect(Object.keys(errorStatus).sort()).toEqual([...api.components.schemas.Problem.properties.code.enum].sort());
  });
  it("각 operation 오류의 상태가 공용 런타임 매핑과 같다", () => {
    for (const path of Object.values(api.paths) as Record<string, { "x-error-codes"?: Record<string, string[]> }>[]) {
      for (const operation of Object.values(path)) {
        for (const [status, codes] of Object.entries(operation["x-error-codes"] ?? {})) {
          for (const code of codes) expect(errorStatus[code as keyof typeof errorStatus], code).toBe(Number(status));
        }
      }
    }
  });
  for (const [name, schema] of Object.entries({ Problem: problemSchema, FieldError: fieldErrorSchema, Command: commandSchema, CommandReceipt: commandReceiptSchema })) {
    it(`${name}의 필드·필수값·추가 필드 금지가 OpenAPI와 같다`, () => {
      const json = z.toJSONSchema(schema);
      const approved = api.components.schemas[name];
      expect(Object.keys(json.properties ?? {}).sort()).toEqual(Object.keys(approved.properties).sort());
      expect([...(json.required ?? [])].sort()).toEqual([...approved.required].sort());
      expect(json.additionalProperties).toBe(approved.additionalProperties);
      if (name === "Command") {
        const state = json.properties!.state;
        if (typeof state === "boolean") throw new Error("상태 schema가 없습니다.");
        expect(state!.enum).toEqual(approved.properties.state.enum);
      }
    });
  }
  const problem = {
    type: "about:blank", title: "탈퇴 처리 중", status: 403,
    code: "ACCOUNT_CLOSURE_PENDING", traceId: "contract-test", retryable: false,
  };
  const accountClosure = {
    state: "waiting" as const, acceptedAt: "2026-12-14T00:00:00Z", purgeDueAt: "2027-01-13T00:00:00Z",
  };
  it.each(["waiting", "purgePending"] as const)("확정된 탈퇴 접수 %s를 서버 오류 응답에 투영한다", async state => {
    const response = problemResponse(new ApiError("ACCOUNT_CLOSURE_PENDING", { accountClosure: { ...accountClosure, state } }), "contract-test");
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ ...problem, title: "ACCOUNT_CLOSURE_PENDING", accountClosure: { ...accountClosure, state } });
  });
  it("accountClosure의 내부 필드와 required가 승인된 모양을 유지한다", () => {
    const json = z.toJSONSchema(problemSchema).properties!.accountClosure;
    if (typeof json === "boolean") throw new Error("탈퇴 접수 schema가 없습니다.");
    const approved = api.components.schemas.AccountClosureStatus;
    expect(Object.keys(json!.properties ?? {}).sort()).toEqual(Object.keys(approved.properties).sort());
    expect([...(json!.required ?? [])].sort()).toEqual([...approved.required].sort());
    expect(json!.additionalProperties).toBe(false);
    expect(problemSchema.safeParse({ ...problem, accountClosure }).success).toBe(true);
  });
  it("확정 접수 누락·null·잘못된 모양과 다른 오류의 파기 시계를 거절한다", () => {
    for (const value of [undefined, null, {}, { ...accountClosure, state: "accepted" },
      { ...accountClosure, acceptedAt: "2026-12-14T09:00:00+09:00" },
      { ...accountClosure, purgeDueAt: "미정" }, { ...accountClosure, userId: "임의 입력" }]) {
      expect(problemSchema.safeParse({ ...problem, accountClosure: value }).success).toBe(false);
    }
    for (const code of ["KAKAO_LINK_UNCONFIRMED", "RECONSENT_REQUIRED", "SCOPE_FORBIDDEN"]) {
      expect(problemSchema.safeParse({ ...problem, code, accountClosure }).success).toBe(false);
      expect(problemSchema.safeParse({ ...problem, code }).success).toBe(true);
    }
  });
});
