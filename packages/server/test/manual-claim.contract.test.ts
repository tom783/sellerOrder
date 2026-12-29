import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { FormatsPlugin } from "ajv-formats";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components, operations } from "../../../apps/web/app/_shell/trade-api.generated.ts";
import { schemaErrors } from "./fixtures/openapi-schema.ts";

// 계약의 구조 검증이며 실제 서버의 개인정보·권한·경합 시험이 아니다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const ajv = new Ajv2020({ strict: false });
ajv.addFormat("date-time", true);

describe("직접 전달 클레임 계약 초안", () => {
  it("서버 문구와 연락처 미제공 이유를 명시하고 추가 개인정보 필드를 거부한다", () => {
    const op = api.paths["/claims/{claimId}/manual-message"].get;
    expect(op.security).toEqual([{ SellerSession: [] }]);
    expect(op.description).toContain("수취인 이름·연락처·주소를 넣지 않는다");
    const check = ajv.compile(api.components.schemas.ClaimManualMessage);
    const message = { message: "상품 출고를 멈춰 주세요", supplierContact: null, supplierContactUnavailableReason: "supplier_contact_storage_pending" };
    expect(check(message)).toBe(true);
    expect(check({ ...message, recipientPhone: "010" })).toBe(false);
    expect(check({ ...message, supplierContact: "010" })).toBe(false);
    expect(check({ ...message, supplierContactUnavailableReason: null })).toBe(false);
  });
  it("공유 시도 없이 대표와 시각을 한 번 남기며 판과 멱등키를 요구한다", () => {
    const op = api.paths["/claims/{claimId}/manual-delivered"].post;
    expect(op.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
    expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/IdempotencyKey" });
    expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
    expect(op["x-state-transitions"]).toEqual([
      { id: "TRN-CAN-24", behavior: "BEH-CANCEL", from: "판매자전달대기", to: "출고확인중" },
      { id: "TRN-CAN-47", behavior: "BEH-CANCEL", from: "판매자확인필요", to: "판매자확인필요" },
      { id: "TRN-RET-18", behavior: "BEH-RETURN", from: "판매자회수안내대기", to: "회수진행" },
    ]);
    expect(op.description).toContain("공유 시도는 요구하지 않으며");
    expect(op.description).toContain("412 VERSION_CONFLICT");
    for (const screen of ["SCR-01", "SCR-08"]) {
      expect(api["x-screen-operations"][screen]).toContain("getClaimManualMessage");
      expect(api["x-screen-operations"][screen]).toContain("markClaimManualDelivered");
    }
  });
});

describe("판매처 클레임 접수 시각 계약", () => {
  const claim = {
    id: "claim", revision: 1, orderItemId: "item", productName: "감귤", optionName: "5kg",
    kind: "RETURN", rawState: "REQUESTED", cancelState: null, returnState: "접수감지", reason: "",
    occurredAt: null, observedAt: "2026-12-28T03:00:00Z", dueAt: null, supplierResponse: null,
    supplierRespondedAt: null, collectionTracking: null, inspection: null, photoFileIds: [],
    replacementOrderItemId: null, refundRawState: null, refundAmount: null, externalUrl: null,
  } satisfies components["schemas"]["Claim"];
  const snapshot = {
    externalClaimId: "claim", externalClaimGroupId: null, externalOrderProductId: "item",
    kind: claim.kind, rawState: claim.rawState, reason: claim.reason, occurredAt: null,
    observedAt: claim.observedAt, dueAt: null, isRefunded: null,
  };
  it.each([["Claim", claim], ["ClaimSnapshot", snapshot]] as const)("%s는 접수 시각 키를 요구하고 값이 없으면 null을 받는다", (name, value) => {
    expect(schemaErrors(name, value)).toEqual([]);
    expect(schemaErrors(name, { ...value, occurredAt: "2026-12-27T23:30:00Z" })).toEqual([]);
    expect(schemaErrors(name, { ...value, occurredAt: "2026-12-27T23:30:00" })).not.toEqual([]);
    expect(schemaErrors(name, { ...value, occurredAt: undefined })).not.toEqual([]);
    expect(schemaErrors(name, { ...value, observedAt: null })).not.toEqual([]);
    expect(schemaErrors(name, { ...value, observedAt: undefined })).not.toEqual([]);
  });
});

describe("직접 전달 파일 계약 초안", () => {
  it("첫 수신은 쓰기이며 기존 GET은 차수 상태를 바꾸지 않는다", () => {
    const prepare = api.paths["/batches/{batchId}/handoff-file"].post;
    const existing = api.paths["/batches/{batchId}/basic-order-file"].get;
    expect(prepare.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
    expect(prepare.parameters).toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
    expect(prepare.parameters).toContainEqual({ $ref: "#/components/parameters/IdempotencyKey" });
    expect(prepare.description).toContain("PO-07을 먼저 확정");
    expect(prepare.description).toContain("검토대기면 PO-04→PO-07");
    expect(prepare.responses["200"].headers["X-File-Id"].schema.$ref).toBe(existing.responses["200"].headers["X-File-Id"].schema.$ref);
    expect(prepare.responses["200"].headers["Idempotency-Replayed"].schema.enum).toEqual(["true", "false"]);
    expect(prepare.description).toContain("asset_order_items가 정확히 일치");
    expect(existing["x-state-changing"]).toBe(false);
    expect(existing.security).toEqual([{ SellerSession: [] }]);
    expect(existing.responses["200"].headers["Cache-Control"].schema.const).toBe("no-store");
    expect(existing.responses["200"].headers["Content-Disposition"]).toBeDefined();
    expect(existing.responses["200"].content["application/octet-stream"].schema.format).toBe("binary");
    expect(prepare.responses["200"].headers["Content-Disposition"]).toBeDefined();
    expect(prepare.responses["200"].content["application/octet-stream"].schema.format).toBe("binary");
  });
  it("취소 물음에는 현재 판과 취소 건수가 필요하고 전달함을 막는다", () => {
    const schema = structuredClone(api.components.schemas.Batch.properties.manualHandoff);
    schema.properties.currentFileId.anyOf[0] = api.components.schemas.BasicOrderFileId;
    schema.allOf[1].then.properties.currentFileId = api.components.schemas.BasicOrderFileId;
    const check = ajv.compile(schema);
    const pending = { currentFileId: "file", cancelledOrderCount: 1, requiresDecision: true, canMarkDelivered: false,
      kind: "file_delivery_required", dueAt: "2026-12-24T07:00:00Z", urgentAt: "2026-12-24T06:30:00Z" };
    expect(check(pending)).toBe(true);
    expect(check({ ...pending, canMarkDelivered: true })).toBe(false);
    expect(check({ ...pending, currentFileId: null })).toBe(false);
    expect(check({ ...pending, cancelledOrderCount: 0 })).toBe(false);
    expect(check({ ...pending, requiresDecision: false, cancelledOrderCount: 0, currentFileId: null, canMarkDelivered: true })).toBe(false);
    expect(check({ ...pending, requiresDecision: false, cancelledOrderCount: 0, currentFileId: null, canMarkDelivered: false })).toBe(true);
    expect(check({ ...pending, kind: "delivery_failed" })).toBe(false);
  });
  it("취소 답변은 현재 파일 ID와 선택을 요구한다", () => {
    const op = api.paths["/batches/{batchId}/handoff-resolution"].post;
    expect(op.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
    const schema = structuredClone(api.components.schemas.BatchHandoffResolution);
    schema.properties.fileId = api.components.schemas.BasicOrderFileId;
    const check = ajv.compile(schema);
    expect(check({ decision: "already_delivered", fileId: "file" })).toBe(true);
    expect(check({ decision: "not_delivered", fileId: "file" })).toBe(true);
    expect(check({ decision: "other", fileId: "file" })).toBe(false);
    expect(check({ decision: "not_delivered" })).toBe(false);
    expect(op.description).toContain("남은 주문 0건이면 PO-34");
    expect(op.description).toContain("새 주문은 편입하지 않는다");
  });
});


describe("R231 직접 전달의 공개 오류·집계 계약", () => {
  it("대체 판·보존 만료·판 없음과 기존 GET 소비자 호환을 구별한다", () => {
    const c = api["x-manual-handoff-contract"].fileAccess;
    expect(c.replaced).toEqual({ status: 409, code: "INVALID_TRANSITION" });
    expect(c.retentionExpired).toEqual({ status: 410, code: "FILE_EXPIRED" });
    expect(c.missingCurrent).toEqual({ status: 409, code: "FILE_NOT_READY" });
    const get = api.paths["/batches/{batchId}/basic-order-file"].get;
    expect(get.parameters.find((p: { name?: string }) => p.name === "fileId")).toMatchObject({ in: "query", required: false });
    expect(get.responses["200"].headers["X-File-Id"].schema.$ref).toBe(api.components.schemas.ManualBatchDeliveredInput.properties.downloadFileId.$ref);
    expect(get["x-error-codes"]["409"]).toEqual(expect.arrayContaining(["INVALID_TRANSITION", "FILE_NOT_READY"]));
    expect(get["x-error-codes"]["410"]).toContain("FILE_EXPIRED");
    expect(c.retention).toContain("가장 이른 시각");
    expect(c.replay).toContain("mutation_revision은 변하지 않는다");
    expect(get.description).toContain("타 판매자·알 수 없는 판은 404");
  });
  it("세 표시·답변은 대표와 판·멱등키를 확인하고 재생·경합을 구분한다", () => {
    for (const path of ["/claims/{claimId}/manual-delivered", "/batches/{batchId}/delivered", "/batches/{batchId}/handoff-resolution"]) {
      const op = api.paths[path].post;
      expect(op.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
      expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/IdempotencyKey" });
      expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
      expect(op["x-error-codes"]["409"]).toContain("IDEMPOTENCY_KEY_REUSED");
      expect(op["x-error-codes"]["412"]).toContain("VERSION_CONFLICT");
      expect(op.responses["200"].headers["Idempotency-Replayed"].schema.enum).toEqual(["true", "false"]);
    }
    const c = api["x-manual-handoff-contract"].concurrency;
    expect(c.lockOrder).toEqual(["supplier", "order_items_uuid_order", "batch"]);
    expect(c.loser).toContain("업무 사건은 한 줄");
    expect(c.evidence).toContain("PO-17만 batch_handoff_files.id");
    expect(c.endedLine).toContain("마이크로초");
    expect(c.endedLine).toContain("JS Date를 경유하지 않는다");
    expect(c.fileErrors).toContain("handoff_file_superseded");
    expect(c.fileErrors).toContain("handoff_file_expired");
  });
  it("물음과 승인 보류·철회 및 발주 결과 순서를 계약에 보존한다", () => {
    const c = api["x-manual-handoff-contract"].cancellation;
    expect(c.question).toEqual(["전달실패", "전달 이력 없음", "현재 파일 판 존재", "해당 판의 주문 취소 감지됨", "해당 주문 발주대기"]);
    expect(c.pending).toContain("취소 승인 안내를 보류");
    expect(c.withdrawn).toContain("동일 판");
    expect(c.withdrawn).toContain("CAN-18");
    expect(c.alreadyDeliveredOrder18).toContain("ORD-18");
    expect(c.detectedDuringResend).toContain("CAN-17");
    expect(c.detectedDuringResend).toContain("transaction 전체 commit이 실패");
    expect(c.detectedDuringResend).toContain("CAN-03");
    expect(c.detectedDuringResend).toContain("CAN-20");
    expect(c.alreadyDelivered).toEqual(["TRN-PO-17", "TRN-ORD-08", "TRN-ORD-12", "TRN-CAN-23"]);
    expect(c.notDelivered).toEqual(["TRN-ORD-05", "TRN-CAN-02", "TRN-PO-33"]);
    expect(c.completedCancellation).toEqual(["TRN-ORD-05", "TRN-CAN-01", "TRN-ORD-07"]);
    expect(c.emptyAfterAnswer).toContain("TRN-PO-34");
    expect(c.afterDeliveryResendFailure).toContain("물음 없이 CAN-23");
    expect(api.components.schemas.Claim.properties.approvalGuidanceWithheld.type).toBe("boolean");
  });
  it("직접 전달과 실제 실패를 구분하고 발주서 하나를 한 번 센다", () => {
    const c = api["x-manual-handoff-contract"].tasks;
    expect(c).toMatchObject({ category: "발주·상품", manualKind: "file_delivery_required", actualPostingFailureKind: "delivery_failed", target: "batch" });
    expect(c.count).toContain("한 건");
    expect(c.count).toContain("전송중 감지된 취소는 별도 취소 할 일로 세지 않는다");
    expect(c.urgent).toContain("30분 전");
    expect(c.urgent).toContain("15시");
    expect(c.urgent).toContain("4시간 전");
    expect(c.automaticSend).toContain("post_failed만");
    expect(c.automaticSend).toContain("manual_handoff와 link_inactive는 제외");
    expect(c.automaticSend).toContain("PO-33");
    expect(api.components.schemas.Batch.properties.deliveryPresentation.enum).toEqual(["file_delivery_required", "delivery_failed"]);
    expect(api.components.schemas.Exception.properties.kind.description).toContain("file_delivery_required");
  });
});

describe("직접 전달 응답의 실제 OpenAPI 스키마", () => {
  it("예외는 실제 실패와 파일 필요를 구별하고 차수 기한을 포함한다", () => {
    const validator = new Ajv2020({ strict: false, allErrors: true });
    validator.addFormat("date-time", true);
    validator.addFormat("uri", true);
    validator.addFormat("binary", true);
    validator.addSchema({ ...api, $id: "https://sellerorder.invalid/manual" });
    const check = (value: unknown) => validator.validate("https://sellerorder.invalid/manual#/components/schemas/Exception", value);
    const row = { id: "exception", revision: 1, category: "발주·상품", kind: "file_delivery_required", state: "열림", productId: "p", salesOptionId: null,
      productName: "상품", optionName: "", causeType: "batch", causeId: "batch", affectedCount: 2, dueAt: "2026-12-24T07:00:00Z",
      urgentAt: "2026-12-24T06:30:00Z", immediate: false, deferredUntil: null, reason: "파일 전달 필요", actions: [], collectionScope: null, resolvedAt: null, resolutionReason: null };
    expect(check(row), JSON.stringify(validator.errors)).toBe(true);
    expect(check({ ...row, kind: "delivery_failed" })).toBe(true);
    expect(check({ ...row, dueAt: null })).toBe(false);
    expect(check({ ...row, urgentAt: null })).toBe(false);
    expect(check({ ...row, causeType: "claim" })).toBe(false);
    expect(check({ ...row, category: "클레임" })).toBe(false);
  });
  it("생성 타입도 원 파일 판 ID를 응답과 전달 표시에서 함께 쓴다", () => {
    const headers: operations["prepareBatchHandoffFile"]["responses"][200]["headers"] = { "X-File-Id": "판" };
    const request: components["schemas"]["ManualBatchDeliveredInput"] = { method: "manual_file", downloadFileId: headers["X-File-Id"] };
    const answer: components["schemas"]["BatchHandoffResolution"] = { decision: "not_delivered", fileId: request.downloadFileId };
    expect(answer.fileId).toBe(headers["X-File-Id"]);
    expect(api.paths["/batches/{batchId}/retry"].post["x-guard"]).toContain("물음 중 PO-08은 409 INVALID_TRANSITION");
  });
});


describe("기존 기본 파일 GET 소비자 호환 경계", () => {
  it("기존 경로·대표 권한·바이너리·헤더와 판 ID 연결을 보존한다", () => {
    const prior = JSON.parse(readFileSync(new URL("./fixtures/t277129-basic-order-file-prior.json", import.meta.url), "utf8"));
    expect(prior.sourceCommit).toBe("4a1b6cd8b5e05729b2bcc51ce1dd38ff257e0da7");
    const get = api.paths[prior.path].get;
    expect(get.operationId).toBe(prior.operationId);
    expect(get.security).toEqual(prior.security);
    expect(get["x-actor"]).toBe(prior.actor);
    expect(get["x-state-changing"]).toBe(prior.stateChanging);
    expect(get.parameters[0]).toEqual(prior.pathParameter);
    expect(get.responses["200"]).toEqual(prior.response200);
    expect(get.parameters.find((p: { name?: string }) => p.name === "fileId").required).toBe(false);
    expect(get.responses["200"].headers["X-File-Id"].schema.$ref).toBe(api.components.schemas.ManualBatchDeliveredInput.properties.downloadFileId.$ref);
  });
  it("GET은 최초 확정을 만들지 않고 POST는 기존 권한·파일 종류와 사업자명 경계를 지킨다", () => {
    const get = api.paths["/batches/{batchId}/basic-order-file"].get;
    const post = api.paths["/batches/{batchId}/handoff-file"].post;
    expect(get.description).toContain("GET에서 생성하거나 차수를 닫지 않고 409 FILE_NOT_READY");
    expect(post.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
    expect(post.description).toContain("차수 소유권");
    expect(post.description).toContain("공급처 양식이 있으면 그 양식을, 없으면 기본 열 파일");
    expect(post.description).toContain("특정 파일 포맷은 강제하지 않는다");
    expect(post.description).toContain("고정 보내는 사람 값만 있으면 막지 않는다");
    expect(post["x-error-codes"]["422"]).toContain("BUSINESS_NAME_REQUIRED");
    expect(post.responses["200"].headers["Content-Disposition"]).toBeDefined();
    expect(post.responses["200"].headers["Cache-Control"].schema.const).toBe("no-store");
    expect(post.responses["200"].content["application/octet-stream"].schema.format).toBe("binary");
  });
});

describe("병합 DB §23의 전달 이력과 표시", () => {
  it("과거 전달이 남아 있으면 ORD-18로 복귀해도 취소 물음을 표시하지 않는다", () => {
    const guard = api.components.schemas.Batch.allOf.find((clause: Record<string, unknown>) => clause["x-handoff-history-guard"]);
    const check = ajv.compile({ type: "object", allOf: [guard] });
    expect(check({ deliveredAt: "2026-12-24T01:00:00Z", manualHandoff: { requiresDecision: true, cancelledOrderCount: 1 } })).toBe(false);
    expect(check({ deliveredAt: "2026-12-24T01:00:00Z", manualHandoff: { requiresDecision: false, cancelledOrderCount: 0 } })).toBe(true);
    expect(check({ deliveredAt: null, manualHandoff: { requiresDecision: true, cancelledOrderCount: 1 } })).toBe(true);
  });
  it("전달 전 취소는 포함 수에서 빼고 전달 뒤 종료와 확인 회신은 보존한다", () => {
    const c = api["x-manual-handoff-contract"].includedAndConfirmed;
    expect(c.included).toContain("전달 뒤 종료된 줄");
    expect(c.confirmed).toContain("전달 전에 취소로 종료된 줄은 요구하지 않는다");
    expect(c.confirmed).toContain("전달 후 종료 줄은 요구");
    expect(c.confirmed).toContain("하나 이상");
    expect(api.components.schemas.Batch.properties.includedCount.description).toContain("전달 전에 취소로 끝난 줄은 제외");
  });
  it("수신은 바이트 전송 전에 기록하며 동일 키 재생에도 새 판은 없다", () => {
    const op = api.paths["/batches/{batchId}/handoff-file"].post;
    expect(op.description).toContain("바이트 전송 전에 확정");
    expect(op.description).toContain("전송이 중간에 끊겨도 받은 것으로 본다");
    expect(op.description).toContain("동일 키 재생은 파일 판과 발주 효과를 새로 만들지 않지만");
    expect(api["x-manual-handoff-contract"].unresolved).toEqual(expect.arrayContaining([expect.stringContaining("R237 새 파일의 받는 사람 주소"), expect.stringContaining("게시가 최종 실패한 차수의 직접 전달")]));
  });
});

describe("직접 전달 자격과 오류 회귀", () => {
  it("자격은 전이 전에 검사하며 두 쓰기가 같은 계약을 사용한다", () => {
    const rule = api["x-manual-handoff-contract"].eligibility;
    expect(rule.beforeFreeze).toEqual({ allowed: "no_active_connection", rejected: ["self", "active_connection"], rejectionStatus: 409, rejectionCode: "INVALID_TRANSITION" });
    expect(rule.afterFreeze).toEqual({ allowed: ["manual_snapshot", "trade_link_snapshot_inactive"], rejected: ["self", "trade_link_snapshot_active"], rejectionStatus: 409, rejectionCode: "INVALID_TRANSITION" });
    expect(rule.checkedBefore).toEqual(["close_batch", "state_transition"]);
    for (const path of ["/batches/{batchId}/handoff-file", "/batches/{batchId}/delivered"]) expect(api.paths[path].post["x-handoff-eligibility"]).toBe("#/x-manual-handoff-contract/eligibility");
    expect(api["x-manual-handoff-contract"].reasonPresentation).toEqual({ manual_handoff: "file_delivery_required", link_inactive: "file_delivery_required", post_failed: { active: "delivery_failed", inactive: "file_delivery_required" } });
  });
  it("파일 판·실패 복구·명령 응답의 기계 판독 계약을 제공한다", () => {
    const post = api.paths["/batches/{batchId}/handoff-file"].post;
    expect(post["x-error-codes"]["409"]).toContain("INVALID_TRANSITION");
    expect(post["x-error-codes"]["410"]).toContain("FILE_EXPIRED");
    expect(post["x-error-codes"]["503"]).toContain("TEMPORARILY_UNAVAILABLE");
    expect(post.responses["410"]).toBeDefined();
    expect(post.responses["200"].headers["X-File-Id"]).toMatchObject({ required: true, schema: { $ref: "#/components/schemas/BasicOrderFileId" } });
    expect(api.components.schemas.BasicOrderFileId.description).toContain("batch_handoff_files.id");
    expect(api["x-manual-handoff-contract"].fileAccess.replayChecks).toEqual(["current_file", "retention"]);
    expect(api["x-manual-handoff-contract"].fileAccess.existingCurrent).toBe("reuse_current_and_append_download");
    expect(api["x-manual-handoff-contract"].fileCreationFailure).toEqual({ status: 503, code: "TEMPORARILY_UNAVAILABLE", sameKey: "resume_without_duplicate_transition_or_file" });
    expect(post["x-state-transitions"].map(({ id, from, to }: { id: string; from: string; to: string }) => [id, from, to])).toEqual([
      ["TRN-PO-01", "차수열림", "전송전확인"], ["TRN-PO-02", "전송전확인", "검토대기"], ["TRN-PO-03", "전송전확인", "전송중"], ["TRN-PO-04", "검토대기", "전송중"], ["TRN-PO-07", "전송중", "전달실패"],
    ]);
    for (const status of ["412", "503"]) expect(post.responses[status]).toBeDefined();
    expect(post["x-error-codes"]["409"]).toContain("PREFLIGHT_FAILED");
    const resolution = api.paths["/batches/{batchId}/handoff-resolution"].post;
    expect(resolution["x-error-codes"]["422"]).toEqual(["VALIDATION_FAILED"]);
    for (const code of ["410", "412", "422"]) expect(resolution.responses[code]).toBeDefined();
    expect(resolution["x-state-transitions"].map(({ id, from, to }: { id: string; from: string; to: string }) => [id, from, to])).toEqual([
      ["TRN-PO-17", "전달실패", "전달됨"], ["TRN-PO-33", "전달실패", "전달실패"], ["TRN-PO-34", "전달실패", "취소됨"],
      ["TRN-ORD-05", "발주대기", "발주보류"], ["TRN-ORD-07", "발주보류", "이행중단"], ["TRN-ORD-08", "발주대기", "발주전송됨"], ["TRN-ORD-12", "발주전송됨", "출고중지요청"],
      ["TRN-ORD-51", "발주대기", "발송처리완료"], ["TRN-ORD-53", "발주전송됨", "발송처리완료"],
      ["TRN-CAN-01", "감지됨", "취소완료"], ["TRN-CAN-02", "감지됨", "판매처처리가능"], ["TRN-CAN-23", "감지됨", "판매자전달대기"],
    ]);
    expect(api.paths["/batches/{batchId}/delivered"].post["x-error-codes"]["409"]).toContain("CLAIM_OPEN");
    expect(api.paths["/batches/{batchId}/retry"].post["x-error-codes"]["409"]).toContain("INVALID_TRANSITION");
    expect(api.paths["/claims/{claimId}/manual-message"].get.responses["200"].headers["Cache-Control"].schema.const).toBe("no-store");
    expect(api.paths["/claims/{claimId}/manual-message"].get.responses["409"]).toBeDefined();
    expect(api.paths["/claims/{claimId}/manual-message"].get["x-error-codes"]["409"]).toEqual(["INVALID_TRANSITION"]);
    expect(api.components.schemas.ClaimManualMessage["x-content-contract"]).toEqual({ cancellationFields: ["store_name", "order_number", "product", "sale_option", "supplier_item_name", "quantity"], returnFields: ["store_name", "order_number", "product", "sale_option", "supplier_item_name", "quantity", "standardized_reason", "collection_tracking"], resumeFields: ["store_name", "order_number", "product", "sale_option", "supplier_item_name", "quantity"], allowedStates: ["판매자전달대기", "판매자회수안내대기"],
      resumeWhen: { openTask: "shipment_resume_notice", claimStates: ["고객철회됨", "취소거부됨"] }, overdueWhen: { claimState: "판매자확인필요", enteredBy: "TRN-CAN-27", fields: "cancellationFields" }, excluded: ["recipient_name", "recipient_contact", "recipient_address", "customer_free_text_reason", "marketplace_order_number", "marketplace_order_item_number"],
      orderNumberSource: "received_purchase_order_line", orderNumberFormat: "#/components/schemas/PurchaseOrderLineNumber", missingOrderNumber: "omit_order_number_phrase" });
    expect(api["x-manual-handoff-contract"].fileAccess.replay).toContain("mutation_revision은 변하지 않는다");
    expect(api.paths["/files/{fileId}/content"].get.description).toContain("판매자에게 내려준 발주 파일 판은 이 경로로 내주지 않는다");
    expect(api.paths["/batches/{batchId}/preview"].get.description).toContain("getFileContent");
  });
  it("실제 Batch 스키마는 취소·열림의 전달 표시와 실패·직접 전달 동시 표시를 거부한다", () => {
    const validator = new Ajv2020({ strict: false });
    (createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(validator); validator.addFormat("binary", true);
    validator.addSchema({ ...api, $id: "https://sellerorder.invalid/batch" });
    const check = (value: unknown) => validator.validate("https://sellerorder.invalid/batch#/components/schemas/Batch", value);
    const handoff = { currentFileId: "file", cancelledOrderCount: 0, requiresDecision: false, canMarkDelivered: true, kind: "file_delivery_required", dueAt: "2026-12-24T07:00:00Z", urgentAt: "2026-12-24T06:30:00Z" };
    const batch = { id: "batch", revision: 1, supplierId: "supplier", supplierName: "공급처", scheduledAt: "2026-12-24T07:00:00Z", state: "전달실패", channel: "manual", includedCount: 2, excludedCount: 0, lines: [], confirmationDueAt: null, deliveredAt: null, confirmedAt: null, lockedAt: null, expiresAt: null, previewFileId: null, deliveryEvidence: null, previewBatchRevision: null, manualHandoff: handoff, deliveryPresentation: "file_delivery_required" };
    expect(check(batch), JSON.stringify(validator.errors)).toBe(true);
    expect(check({ ...batch, state: "차수열림" })).toBe(false);
    expect(check({ ...batch, state: "취소됨" })).toBe(false);
    expect(check({ ...batch, state: "전송중" })).toBe(false);
    for (const state of ["전달됨", "확인완료"]) expect(check({ ...batch, state, deliveredAt: "2026-12-24T01:00:00Z", deliveryEvidence: "seller_mark" })).toBe(false);
    const question = { ...handoff, canMarkDelivered: false, requiresDecision: true, cancelledOrderCount: 1 };
    const display = api["x-manual-handoff-contract"].reasonPresentation.post_failed;
    // trade_link 채널 enum 보강은 T277-122 범위이므로 기존 연결 채널의 허용값으로 표시 계약을 확인한다.
    const postFailed = { ...batch, channel: "portal_notification", manualHandoff: question };
    expect(check({ ...postFailed, deliveryPresentation: display.inactive })).toBe(true);
    expect(check({ ...postFailed, deliveryPresentation: display.active })).toBe(false);
    expect(check({ ...batch, state: "취소됨", manualHandoff: question })).toBe(false);
    expect(check({ ...batch, state: "전송중", manualHandoff: question })).toBe(false);
    for (const state of ["전달됨", "확인완료"]) expect(check({ ...batch, state, deliveredAt: "2026-12-24T01:00:00Z", deliveryEvidence: "seller_mark", manualHandoff: question })).toBe(false);
    expect(check({ ...batch, deliveryPresentation: "delivery_failed" })).toBe(false);
    const { manualHandoff: removed, ...failure } = batch;
    expect(removed).toEqual(handoff);
    expect(check({ ...failure, deliveryPresentation: "delivery_failed" })).toBe(true);
  });
});
