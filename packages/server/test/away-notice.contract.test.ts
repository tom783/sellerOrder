import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { awaySql } from "../src/away-sql.ts";
import type { components } from "../../../apps/web/app/_shell/away-api.generated.ts";

const spec = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const contract = readFileSync(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");

describe("BR-026 홈 안내 계약", () => {
  it("DB 계약의 네 문장을 그대로 사용한다", () => {
    for (const [label, query] of Object.entries(awaySql)) {
      const marker = `<!-- sql:${label} -->\n\`\`\`sql\n`;
      const parts = contract.split(marker);
      expect(parts).toHaveLength(2);
      expect(query).toBe(parts[1]!.split("\n```")[0]);
    }
  });
  it("읽기와 명시적 열기·확인 호출을 구분한다", () => {
    expect(spec.paths["/home/open"].post.operationId).toBe("openHomeVisit");
    expect(spec.paths["/home/away-notice"].get.operationId).toBe("getAwayNotice");
    expect(spec.paths["/home/away-notice/confirm"].post.operationId).toBe("confirmAwayNotice");
    expect(spec.paths["/home/open"].post.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
    expect(spec.paths["/home/away-notice"].get.security).toEqual([{ SellerSession: [] }]);
    expect(spec.paths["/home/away-notice/confirm"].post.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
  });
  it("0건과 미확인 상태, 전체 합과 기간 이전 묶음의 wire 형태를 검증한다", () => {
    const ajv = new Ajv2020({ strict: false, allErrors: true });
    const addFormats = createRequire(import.meta.url)("ajv-formats") as FormatsPlugin; addFormats(ajv);
    ajv.addSchema({ ...spec, $id: "https://sellerorder.invalid/away-test" });
    const validate = ajv.compile({ $ref: "https://sellerorder.invalid/away-test#/components/schemas/AwayNotice" });
    const validateConfirm = ajv.compile(spec.paths["/home/away-notice/confirm"].post.requestBody.content["application/json"].schema);
    expect(validateConfirm({ noticeDay: "0000-01-01" })).toBe(false);
    expect(validateConfirm({ noticeDay: "2026-12-24" })).toBe(true);
    const visible: components["schemas"]["AwayNotice"] = { state: "visible", noticeDay: "2026-12-24",
      periodStart: "2026-01-01T09:30:00.000Z", periodEnd: "2026-12-24T05:20:00.000Z", sent: 9, shipped: 4,
      days: [{ day: null, sent: 7, shipped: 3 }, { day: "2026-12-24", sent: 2, shipped: 1 }] };
    for (const value of [{ state: "none" }, { state: "unavailable" }, visible]) expect(validate(value), JSON.stringify(validate.errors)).toBe(true);
    for (const value of [{ state: "unavailable", sent: 0 }, { state: "visible", sent: null }, { ...visible, sent: 0, shipped: 0 }, { state: "other" }]) expect(validate(value)).toBe(false);
    expect(visible.days.reduce((n, row) => n + row.sent, 0)).toBe(visible.sent);
    expect(visible.days.reduce((n, row) => n + row.shipped, 0)).toBe(visible.shipped);
  });
});
