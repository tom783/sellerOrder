import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components, operations } from "../../../apps/web/app/_shell/dispatch-api.generated.ts";

const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const root = "https://sellerorder.invalid/dispatch-confirmation-draft";
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
function check(name: string, value: unknown, valid = true) {
  const validate = ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  expect(validate(value), JSON.stringify(validate.errors)).toBe(valid);
}

const asOf = "2026-12-24T01:00:00Z";
const summary = { date: "2026-12-24", state: "known" as const, asOf, pendingBatchCount: 1, pendingOrderCount: 3,
  overdueBatchCount: 0, automaticBatchCount: 1, automaticOrderCount: 3, sentTodayOrderCount: 4,
  sendButtonBatchCount: 0, unknownRouteBatchCount: 0, failedSources: [] };
type Schemas = components["schemas"];

describe("홈 빼기와 발주서별 결과의 계약 초안", () => {
  it("빼기 결과는 실제 이월 수와 다음 발주의 확인 상태를 담는다", () => {
    const result: Schemas["BatchRemoveResult"] = { batchId: "b1", movedOrderCount: 6,
      nextDispatch: { state: "scheduled", at: "2026-12-25T07:00:00Z", asOf } };
    check("BatchRemoveResult", result);
    check("BatchRemoveResult", { ...result, nextDispatch: { state: "unknown", at: null, asOf } });
    check("BatchRemoveResult", { ...result, movedOrderCount: -1 }, false);
    check("BatchRemoveResult", { ...result, nextDispatch: { state: "scheduled", at: null, asOf } }, false);
    const operation: keyof operations = "cancelBatch";
    const cancel = api.paths["/batches/{batchId}/cancel"].post;
    expect(cancel.operationId).toBe(operation);
    expect(cancel.requestBody).toBeUndefined();
    expect(cancel.responses["200"].content["application/json"].schema.$ref).toMatch(/BatchRemoveResult$/);
    expect(cancel["x-state-transitions"].map((transition: { id: string }) => transition.id)).toEqual(["TRN-PO-05", "TRN-PO-38", "TRN-PO-39"]);
  });

  it("파일 수령·자동 차수·자체 출고·현재 연결과 다른 불허를 구별한다", () => {
    const problem = { type: "https://sellerorder.invalid/problems/conflict", title: "불허", status: 409,
      code: "INVALID_TRANSITION", traceId: "trace", retryable: false };
    for (const code of ["FILE_ALREADY_DOWNLOADED", "AUTOMATIC_SCHEDULED", "SELF_FULFILLMENT", "CONNECTION_ACTIVE", "STATE_NOT_ELIGIBLE"]) {
      check("BatchRemoveConflict", { ...problem, errors: [{ path: "/", code, message: "불허" }] });
    }
    check("BatchRemoveConflict", problem, false);
    check("BatchRemoveConflict", { ...problem, errors: [{ path: "/", code: "OTHER", message: "불허" }] }, false);
    check("BatchRemoveConflict", { ...problem, code: "IDEMPOTENCY_KEY_REUSED" });
  });

  it("한 번의 요청에서 각 발주서의 서로 다른 결과를 보존한다", () => {
    const result: Schemas["DispatchBatchesResultDraft"] = { results: [
      { batchId: "sent", outcome: "sent", excludedOrderCount: 2, refreshedSummary: summary },
      { batchId: "already", outcome: "already_sent", sentAt: asOf, refreshedSummary: summary },
      { batchId: "more", outcome: "orders_increased", addedOrderCount: 2, currentOrderCount: 7, asOf },
      { batchId: "unchecked", outcome: "recheck_failed" },
      { batchId: "unknown", outcome: "result_unknown" },
    ] };
    check("DispatchBatchesResultDraft", result);
    check("DispatchBatchResultDraft", { batchId: "sent", outcome: "sent", excludedOrderCount: 2 }, false);
    check("DispatchBatchResultDraft", { batchId: "more", outcome: "orders_increased", addedOrderCount: 0, currentOrderCount: 7, asOf }, false);
    check("DispatchBatchResultDraft", { batchId: "unknown", outcome: "result_unknown", refreshedSummary: summary }, false);
    check("DispatchBatchResultDraft", { batchId: "unchecked", outcome: "recheck_failed", sentAt: asOf }, false);
    check("DispatchBatchResultDraft", { batchId: "sent", outcome: "sent", excludedOrderCount: 1, refreshedSummary: { ...summary, state: "uncollected" } }, false);
  });

  it("결과 저장과 재조회가 합의되기 전에는 초안을 기존 접수 응답에 연결하지 않는다", () => {
    for (const path of ["/batches/{batchId}/dispatch", "/batches/dispatch"]) {
      const post = api.paths[path].post;
      expect(post["x-result-shape-draft"].$ref).toMatch(/ResultDraft$/);
      expect(post.responses["202"].content["application/json"].schema.$ref).toMatch(/CommandReceipt$/);
    }
  });
});
