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
    expect(cancel.parameters.find((v: { name?: string }) => v.name === "X-Expected-Revision").required).toBe(false);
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
      { batchId: "sent", outcome: "sent", excludedOrderCount: 2, canceledOrderCount: 1, unconfirmedOrderCount: 1, otherExcludedOrderCount: 0, refreshedSummary: summary },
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
    const unknownSummary = { ...summary, state: "uncollected", asOf: null, pendingBatchCount: null, pendingOrderCount: null, overdueBatchCount: null, automaticBatchCount: null, automaticOrderCount: null, sentTodayOrderCount: null, sendButtonBatchCount: null, unknownRouteBatchCount: null, failedSources: null };
    check("DispatchBatchResult", { batchId: "sent", outcome: "sent", excludedOrderCount: 1, canceledOrderCount: 1, unconfirmedOrderCount: 0, otherExcludedOrderCount: 0, refreshedSummary: unknownSummary });
    check("DispatchBatchResult", { batchId: "already", outcome: "already_sent", sentAt: asOf, refreshedSummary: unknownSummary });
    check("DispatchBatchResult", { batchId: "p", outcome: "pending" });
    check("DispatchBatchResult", { batchId: "f", outcome: "delivery_failed" });
    for (const reason of ["removed", "moved"]) check("DispatchBatchResult", { batchId: "b", outcome: "nothing_to_send", reason, refreshedSummary: summary });
    check("DispatchBatchResult", { batchId: "b", outcome: "nothing_to_send", reason: "no_orders", refreshedSummary: summary, remainingOrderCount: 0, excludedOrderCount: 2, canceledOrderCount: 1, unconfirmedOrderCount: 0, otherExcludedOrderCount: 1 });
    check("DispatchBatchResult", { batchId: "b", outcome: "nothing_to_send", reason: "no_orders", refreshedSummary: summary }, false);
    check("DispatchBatchResult", { batchId: "b", outcome: "ready_for_file", batchRevision: 3, excludedOrderCount: 1, canceledOrderCount: 0, unconfirmedOrderCount: 1, otherExcludedOrderCount: 0 });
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
    for (const path of ["/batches/{batchId}/dispatch", "/batches/dispatch", "/batches/{batchId}/retry"]) {
      const post = api.paths[path].post;
      expect(post["x-result-operationId"]).toBe("getDispatchCommandResults");
      expect(post.responses["202"].content["application/json"].schema.$ref).toMatch(/CommandReceipt$/);
    }
    const operation: keyof operations = "getDispatchCommandResults";
    const read = api.paths["/commands/{commandId}/dispatch-results"].get;
    expect(read.operationId).toBe(operation);
    expect(read.responses["200"].content["application/json"].schema.$ref).toMatch(/DispatchCommandResults$/);
    const retry = api.paths["/batches/{batchId}/retry"].post;
    expect(retry.requestBody.content["application/json"].schema.$ref).toMatch(/DispatchRetryRequest$/);
    expect(api.components.schemas.DispatchRetryRequest.required).toContain("comparison");
    const retryInput: Schemas["DispatchRetryRequest"] = { channel: "manual", comparison: { source: "home", homeSnapshot: "snapshot" } };
    check("DispatchRetryRequest", retryInput);
    check("DispatchRetryRequest", { channel: "manual" }, false);
    expect(retry["x-state-transitions"].map((v: { id: string }) => v.id)).toEqual(["TRN-PO-08", "TRN-PO-14"]);
    const advance = api.paths["/batches/{batchId}/advance"].post;
    expect(advance.responses["410"]).toBeDefined();
    expect(advance.parameters.find((v: { name?: string }) => v.name === "X-Expected-Revision").required).toBe(false);
    expect(api.components.schemas.Batch.required).toContain("revision");
    expect(api.components.schemas.Batch.properties.manualHandoff.required).toContain("currentFileId");
    expect(api.components.schemas.Batch.allOf.some((v: Record<string, unknown>) => v["x-handoff-r354-guard"])).toBe(true);
    const single = api.paths["/batches/{batchId}/dispatch"].post;
    const multi = api.paths["/batches/dispatch"].post;
    expect(single["x-state-transitions"].some((v: { id: string }) => v.id === "TRN-PO-08")).toBe(false);
    expect(single.description).toContain("전달실패는 409 INVALID_TRANSITION");
    expect(multi["x-state-transitions"].find((v: { id: string }) => v.id === "TRN-PO-08")).toMatchObject({ from: "전달실패", to: "전송중" });
    expect(multi.description).toContain("취소 물음이 풀리지 않으면 recheck_failed");
    expect(retry["x-state-transitions"]).toEqual(expect.arrayContaining([expect.objectContaining({ id: "TRN-PO-08", from: "전달실패" }), expect.objectContaining({ id: "TRN-PO-14", from: "무응답" })]));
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
      expect(transitions.slice(0, 7)).toEqual(["TRN-PO-31", "TRN-PO-01", "TRN-PO-02", "TRN-PO-32", "TRN-PO-15", "TRN-PO-35", "TRN-PO-04"]);
    }
    for (const path of ["/batches/{batchId}/delivered", "/batches/{batchId}/handoff-file"]) {
      expect(api.paths[path].post.parameters.some((p: { $ref?: string }) => p.$ref?.endsWith("/ExpectedRevision"))).toBe(true);
    }
    expect(api.paths["/batches/{batchId}/basic-order-file"].get.description).toContain("대체된 판은 409");
  });
  it("공개 operation과 필수 필드를 직접 검사하고 각 변형을 감지한다", () => {
    const verify = (document: typeof api) => {
      const multi = document.paths["/batches/dispatch"].post;
      const cancel = document.paths["/batches/{batchId}/cancel"].post;
      expect(multi.security.some((v: Record<string, unknown>) => "SellerCsrf" in v)).toBe(true);
      expect(multi.parameters.some((v: { $ref?: string }) => v.$ref?.endsWith("/IdempotencyKey"))).toBe(true);
      expect(multi.responses["410"]).toBeDefined();
      expect(cancel.security.some((v: Record<string, unknown>) => "SellerCsrf" in v)).toBe(true);
      for (const path of ["/batches/{batchId}/retry", "/batches/{batchId}/advance"]) {
        const operation = document.paths[path].post;
        expect(operation.security.some((v: Record<string, unknown>) => "SellerCsrf" in v)).toBe(true);
        expect(operation.parameters.some((v: { $ref?: string }) => v.$ref?.endsWith("/IdempotencyKey"))).toBe(true);
      }
      expect(document.paths["/batches/{batchId}/retry"].post.responses["410"]).toBeDefined();
      expect(document.components.schemas.DispatchBatchesRequest.required).toContain("homeSnapshot");
      expect(document.components.schemas.DispatchAlreadySentResult.required).toContain("sentAt");
      expect(document.components.schemas.DispatchSentResult.required).toContain("canceledOrderCount");
      expect(document.components.schemas.DispatchSentResult.required).toContain("unconfirmedOrderCount");
      const choices = document.components.schemas.DispatchBatchResult.oneOf.map((v: { $ref: string }) => v.$ref);
      expect(choices).toContain("#/components/schemas/DispatchPendingResult");
      expect(choices).toContain("#/components/schemas/DispatchFailedResult");
    };
    verify(api);
    const mutations = [
      (d: typeof api) => { delete d.paths["/batches/dispatch"].post.security[0].SellerCsrf; },
      (d: typeof api) => { d.paths["/batches/dispatch"].post.parameters = []; },
      (d: typeof api) => { delete d.paths["/batches/dispatch"].post.responses["410"]; },
      (d: typeof api) => { delete d.paths["/batches/{batchId}/cancel"].post.security[0].SellerCsrf; },
      ...["/batches/{batchId}/retry", "/batches/{batchId}/advance"].flatMap(path => [
        (d: typeof api) => { delete d.paths[path].post.security[0].SellerCsrf; },
        (d: typeof api) => { d.paths[path].post.parameters = d.paths[path].post.parameters.filter((v: { $ref?: string }) => !v.$ref?.endsWith("/IdempotencyKey")); },
      ]),
      (d: typeof api) => { delete d.paths["/batches/{batchId}/retry"].post.responses["410"]; },
      ...["DispatchPendingResult", "DispatchFailedResult"].map(name => (d: typeof api) => { d.components.schemas.DispatchBatchResult.oneOf = d.components.schemas.DispatchBatchResult.oneOf.filter((v: { $ref: string }) => !v.$ref.endsWith(`/${name}`)); }),
      ...[["DispatchBatchesRequest", "homeSnapshot"], ["DispatchAlreadySentResult", "sentAt"], ["DispatchSentResult", "canceledOrderCount"], ["DispatchSentResult", "unconfirmedOrderCount"]].map(([schema, field]) => (d: typeof api) => { d.components.schemas[schema!].required = d.components.schemas[schema!].required.filter((v: string) => v !== field); }),
    ];
    for (const mutate of mutations) { const changed = structuredClone(api); mutate(changed); expect(() => verify(changed)).toThrow(); verify(api); }
  });

});
