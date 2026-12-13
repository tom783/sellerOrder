import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { commandSchema, commandReceiptSchema, errorStatus, problemSchema, fieldErrorSchema } from "@sellerorder/contracts";

const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
describe("API draft.3 실제 규범 대조", () => {
  it("오류 code와 HTTP status 전체가 승인 responses 정의와 같다", () => {
    const mapped: Record<string, number> = {};
    for (const [name, value] of Object.entries(api.components.responses) as [string, { description: string }][]) {
      if (!/^Error\d+$/.test(name)) continue;
      for (const code of value.description.split(":")[1]!.split(",").map(code => code.trim())) mapped[code] = Number(name.slice(5));
    }
    expect(errorStatus).toEqual(mapped);
    expect(Object.keys(errorStatus).sort()).toEqual([...api.components.schemas.Problem.properties.code.enum].sort());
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
});
