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

describe("홈 빼기와 발주서별 결과 계약", () => {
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
    expect(cancel["x-state-transitions"].find((transition: { id: string }) => transition.id === "TRN-PO-39").condition).toContain("전달 이력과 파일 수령 이력이 없고");
    expect(cancel["x-guard"]).toContain("removed_from_home");
    expect(cancel["x-guard"]).toContain("취소된 차수에 배정하지 않고");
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
    const result: Schemas["DispatchCommandResults"] = { commandId: "cmd", results: [
      { batchId: "sent", outcome: "sent", excludedOrderCount: 2, canceledOrderCount: 1, unconfirmedOrderCount: 1, refreshedSummary: summary },
      { batchId: "already", outcome: "already_sent", sentAt: asOf, refreshedSummary: summary },
      { batchId: "more", outcome: "orders_increased", addedOrderCount: 2, currentOrderCount: 7, asOf },
      { batchId: "unchecked", outcome: "recheck_failed" },
      { batchId: "unknown", outcome: "result_unknown" },
    ] };
    check("DispatchCommandResults", result);
    check("DispatchBatchResult", { batchId: "sent", outcome: "sent", excludedOrderCount: 2 }, false);
    check("DispatchBatchResult", { batchId: "more", outcome: "orders_increased", addedOrderCount: 0, currentOrderCount: 7, asOf }, false);
    check("DispatchBatchResult", { batchId: "unknown", outcome: "result_unknown", refreshedSummary: summary }, false);
    check("DispatchBatchResult", { batchId: "unchecked", outcome: "recheck_failed", sentAt: asOf }, false);
    check("DispatchBatchResult", { batchId: "sent", outcome: "sent", excludedOrderCount: 1, refreshedSummary: { ...summary, state: "uncollected" } }, false);
  });

  it("홈의 snapshot과 상세의 상품주문 집합을 각각 전달한다", () => {
    check("DispatchBatchesRequest", { homeSnapshot: "snapshot", batchIds: ["one", "two"] });
    check("DispatchBatchesRequest", { homeSnapshot: "snapshot", batchIds: ["one", "one"] }, false);
    check("DispatchBatchesRequest", { homeSnapshot: "snapshot", batchIds: ["one"], expectedRevision: 3 }, false);
    check("DispatchBatchRequest", { orderItemIds: ["order-1", "order-2"] });
    check("DispatchBatchRequest", { orderItemIds: ["order-1", "order-1"] }, false);
    check("DispatchBatchRequest", { orderItemIds: [] }, false);
    expect(api.components.schemas.HomeDispatchPage.properties.snapshot).toBeDefined();
    expect(api.components.schemas.BatchLine.properties.orderItemId).toBeDefined();
  });

  it("기존 접수 응답을 유지하면서 명령 ID로 발주서별 결과를 다시 읽는다", () => {
    for (const path of ["/batches/{batchId}/dispatch", "/batches/dispatch"]) {
      const post = api.paths[path].post;
      expect(post["x-result-operationId"]).toBe("getDispatchCommandResults");
      expect(post.responses["202"].content["application/json"].schema.$ref).toMatch(/CommandReceipt$/);
    }
    const operation: keyof operations = "getDispatchCommandResults";
    const read = api.paths["/commands/{commandId}/dispatch-results"].get;
    expect(read.operationId).toBe(operation);
    expect(read.responses["200"].content["application/json"].schema.$ref).toMatch(/DispatchCommandResults$/);
  });

  it("동시 전송·재시도·시간 경계와 별도 지난 화면 검사는 계약으로 남긴다", () => {
    const contract = api["x-dispatch-confirmation-contract"];
    expect(contract["replay"]).toContain("재생은 만료와 판을 다시 검사하지 않는다");
    expect(contract["snapshot-lifetime"]).toContain("900초");
    expect(contract["snapshot-lifetime"]).toContain("24시간");
    expect(contract["attempt-key"]).toContain("전송중 진입 version");
    expect(contract["result-version"]).toContain("바로 다음 판");
    expect(contract["phases"]).toHaveLength(4);
    for (const path of ["/batches/{batchId}/dispatch", "/batches/dispatch"]) {
      const transitions = api.paths[path].post["x-state-transitions"].map((v: { id: string }) => v.id);
      expect(transitions.slice(0, 5)).toEqual(["TRN-PO-31", "TRN-PO-01", "TRN-PO-02", "TRN-PO-32", "TRN-PO-04"]);
    }
    for (const path of ["/batches/{batchId}/cancel", "/batches/{batchId}/delivered", "/batches/{batchId}/handoff-file"]) {
      expect(api.paths[path].post.parameters.some((p: { $ref?: string }) => p.$ref?.endsWith("/ExpectedRevision"))).toBe(true);
    }
    expect(api.paths["/batches/{batchId}/basic-order-file"].get.description).toContain("대체된 판은 409");
  });
});
