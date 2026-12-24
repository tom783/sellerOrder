import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { problemSchema } from "@sellerorder/contracts";
import type { components } from "../../../apps/web/app/_shell/trade-api.generated.ts";

// 명세 구조 시험이다. 실제 인가, DB 잠금과 파일 파기를 실행하지 않는다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addFormat("binary", true);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/reply", $schema: "https://json-schema.org/draft/2020-12/schema" });
const valid = (name: string, data: unknown) => ajv.validate(`https://sellerorder.invalid/reply#/components/schemas/${name}`, data);
const line = api.paths["/trade-connections/{connectionId}/orders/{orderId}/lines/{orderLineId}/unavailable"].post;
const reply = api.paths["/trade-connections/{connectionId}/claims/{claimId}/reply"].post;
const reject = api.paths["/trade-invitations/{invitationId}/reject"].post;
const accept = api.paths["/trade-invitations/{invitationId}/accept"].post;
const revoke = api.paths["/suppliers/{supplierId}/trade-invitations/{invitationId}/revoke"].post;
const upload = api.paths["/trade-connections/{connectionId}/files"].post;
const view = api.paths["/trade-connections/{connectionId}/replies/{replyId}"].get;

const canShip = api.paths["/trade-connections/{connectionId}/orders/{orderId}/lines/{orderLineId}/can-ship"].post;
const confirm = api.paths["/trade-connections/{connectionId}/orders/{orderId}/confirm"].post;
const tracking = api.paths["/trade-connections/{connectionId}/tracking"].post;
const occurredAt = "2026-12-24T00:00:00Z";

describe("거래 회신 개정 계약", () => {
  it("사유 네 종류와 직접 쓰기 500자 경계, 다른 입력을 구분한다", () => {
    for (const reasonCode of ["sold_out", "discontinued", "undeliverable_area"]) {
      expect(valid("TradeOrderUnavailable", { reasonCode })).toBe(true);
      expect(valid("TradeOrderUnavailable", { reasonCode, reason: "글" })).toBe(false);
    }
    for (const reason of ["품절", "가".repeat(500)]) expect(valid("TradeOrderUnavailable", { reasonCode: "custom", reason })).toBe(true);
    for (const value of [{}, { reasonCode: "custom" }, { reasonCode: "custom", reason: "  " }, { reasonCode: "custom", reason: "가".repeat(501) }, { reasonCode: "other" }, { reasonCode: "sold_out", quantity: 1 }]) expect(valid("TradeOrderUnavailable", value)).toBe(false);
  });
  it("출고·검수 입력은 종류별 필수 필드와 1~10장, 중복 및 글 상한을 검사한다", () => {
    const good = [{ kind: "stop", result: "stopped" }, { kind: "stop", result: "already_shipped", tracking: { deliveryCompanyId: "carrier", trackingNumber: "001" } }, { kind: "arrival" }, { kind: "inspection", result: "normal" }, { kind: "inspection", result: "abnormal", photoFileIds: ["p"], detail: "가".repeat(500) }];
    const bad = [{ kind: "stop", result: "already_shipped" }, { kind: "stop", result: "stopped", tracking: { deliveryCompanyId: "c", trackingNumber: "1" } }, { kind: "inspection", result: "abnormal", photoFileIds: [] }, { kind: "inspection", result: "abnormal", photoFileIds: ["p", "p"] }, { kind: "inspection", result: "abnormal", photoFileIds: ["p"], detail: "가".repeat(501) }, { kind: "inspection", result: "normal", detail: "내용" }, { kind: "exchange_unavailable", reason: "재고 없음" }, { kind: "arrival", result: "already_shipped" }];
    for (const v of good) expect(valid("TradeClaimReply", v), JSON.stringify(v)).toBe(true);
    for (const v of bad) expect(valid("TradeClaimReply", v), JSON.stringify(v)).toBe(false);
    const typed: components["schemas"]["TradeClaimReply"] = { kind: "inspection", result: "abnormal", photoFileIds: ["photo"] };
    expect(valid("TradeClaimReply", typed)).toBe(true);
  });
  it("자기 회신을 종류·결과별로 조회하고 섞인 결과와 사진, 원하지 않은 값을 거절한다", () => {
    const base = { replyId: "r", occurredAt };
    const good = [{ ...base, kind: "confirm", result: "confirmed" }, { ...base, kind: "unavailable", reasonCode: "custom", reason: null }, { ...base, kind: "can_ship" }, { ...base, kind: "arrival" }, { ...base, kind: "stop", result: "stopped" }, { ...base, kind: "stop", result: "already_shipped", tracking: { deliveryCompanyId: "c", trackingNumber: "1" } }, { ...base, kind: "inspection", result: "abnormal", detail: null, photos: [{ state: "unavailable" }] }];
    const bad = [{ ...base, kind: "arrival", result: "already_shipped" }, { ...base, kind: "arrival", photos: [] }, { ...base, kind: "stop", result: "normal" }, { ...base, kind: "stop", result: "already_shipped" }, { ...base, kind: "inspection", result: "abnormal", detail: null, photos: [] }, { ...base, kind: "inspection", result: "normal", detail: "내용", photos: [] }, { ...base, kind: "inspection", result: "abnormal", detail: null, photos: [{ state: "unavailable", fileId: "secret" }] }, { ...base, kind: "unavailable", reasonCode: "sold_out", reason: "원문" }, { ...base, kind: "exchange_unavailable" }];
    for (const v of good) expect(valid("TradeReplyView", v), JSON.stringify(v)).toBe(true);
    for (const v of bad) expect(valid("TradeReplyView", v), JSON.stringify(v)).toBe(false);
  });
  it("늦은 답과 자기 중지함 정정 및 다른 공급처 경계의 조건을 선언한다", () => {
    const guards = reply["x-trade-guards"];
    expect(guards.allowedStates).toEqual({ stop: ["출고확인중", "판매자확인필요", "판매처처리가능"], arrival: ["회수진행"], inspection: ["검수대기", "판매처처리대기"] });
    expect(guards.stoppedThenAlreadyShipped).toEqual({ allowed: "own_last_stop_and_own_last_transition_only", requires: ["tracking", "marketplace_cancellation_not_completed"], reject_seller_recorded_stop: true });
    expect(guards.inspectionCorrection).toMatchObject({ latestManualInspection: "reject", replacementTransferred: "reject", latestBy: "target_version" });
    expect(guards.otherSupplierReplacement).toMatchObject({ status: 409, omittedProblemFields: ["currentStateDomain", "currentState", "currentRevision"], replyState: "done", revision: null });
    expect(canShip["x-trade-guards"]).toMatchObject({ openCancellation: "reject", openReturnOrExchange: "permitted", replacementExchange: "판매처처리대기_only" });
    for (const id of ["TRN-CAN-07", "TRN-CAN-08", "TRN-CAN-29", "TRN-CAN-41", "TRN-ORD-41", "TRN-RET-20"]) expect(reply["x-state-transitions"].map((x: { id: string }) => x.id)).toContain(id);
    expect(line["x-state-transitions"].map((x: { id: string }) => x.id)).toContain("TRN-RET-08");
    expect(canShip["x-state-transitions"].map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining(["TRN-ORD-40", "TRN-RET-22"]));
  });
  it("상대 행위자의 전체 24개 전이를 operation과 대응한다", () => {
    const allowed = ["TRN-ORD-09", "TRN-ORD-10", "TRN-ORD-11", "TRN-ORD-14", "TRN-ORD-15", "TRN-ORD-16", "TRN-ORD-17", "TRN-ORD-23", "TRN-ORD-40", "TRN-ORD-41", "TRN-CAN-04", "TRN-CAN-05", "TRN-CAN-07", "TRN-CAN-08", "TRN-CAN-21", "TRN-CAN-29", "TRN-CAN-41", "TRN-RET-02", "TRN-RET-03", "TRN-RET-08", "TRN-RET-20", "TRN-RET-22", "TRN-PO-11", "TRN-PO-13"];
    const actual = new Set<string>();
    for (const op of [confirm, tracking, line, canShip, reply]) for (const t of op["x-state-transitions"]) if (!["TRN-ORD-28", "TRN-ORD-31"].includes(t.id)) actual.add(t.id);
    expect([...actual].sort()).toEqual(allowed.sort());
  });
  it("판과 재생 순서 및 숨겨야 하는 현재 상태·판을 구조화한다", () => {
    for (const op of [line, canShip, reply, confirm, tracking]) {
      const concurrency = op["x-concurrency-resolution"];
      expect(concurrency.precedence).toEqual(["current_auth_and_scope", "idempotency_replay_or_conflict", "lock_and_recheck_receipt", "ownership_and_unended", "current_transition_eligibility", "expected_revision", "effect"]);
      expect(concurrency.cases.ineligible_state_and_stale_revision.status).toBe(409);
      expect(concurrency.cases.eligible_state_and_stale_revision.status).toBe(412);
      expect(concurrency.cases.ended_or_transferred.omittedProblemFields).toEqual(["currentStateDomain", "currentState", "currentRevision"]);
      expect(op.responses["412"].$ref).toBe("#/components/responses/TradeVersionError412");
    }
    expect(confirm["x-revision-source"]).toBe("purchase_orders.version");
    expect(tracking["x-revision-source"]).toContain("fulfillment_runs.version");
    const problem = { type: "about:blank", title: "INVALID_TRANSITION", status: 409, code: "INVALID_TRANSITION", traceId: "trace", retryable: false };
    expect(valid("TradeHiddenTransitionProblem", problem)).toBe(true);
    for (const field of [{ currentState: "판매처처리대기", currentStateDomain: "return" }, { currentRevision: 3 }, { detail: "다른 공급처가 품절" }, { errors: [] }]) expect(valid("TradeHiddenTransitionProblem", { ...problem, ...field })).toBe(false);
    expect(valid("TradeHiddenTransitionProblem", { ...problem, detail: "지금은 고칠 수 없어요. 판매자에게 직접 알려 주세요" })).toBe(true);
    expect(valid("TradeVersionConflict", { ...problem, code: "VERSION_CONFLICT", status: 412, currentRevision: 3 })).toBe(true);
    expect(valid("TradeVersionConflict", { ...problem, code: "VERSION_CONFLICT", status: 412 })).toBe(false);
  });
  it("각 operation의 전이와 출발·도착을 개별 비교한다", () => {
    const triples = (op: typeof line) => op["x-state-transitions"].map((t: { id: string; from: string; to: string }) => [t.id, t.from, t.to]);
    const po = [["TRN-PO-11", "전달됨", "확인완료"], ["TRN-PO-13", "무응답", "확인완료"]];
    const shipment = [["TRN-ORD-10", "발주전송됨", "송장수령"], ["TRN-ORD-11", "공급사확인", "송장수령"], ["TRN-ORD-23", "송장오류", "송장수령"], ...po];
    expect(triples(confirm)).toEqual([["TRN-ORD-09", "발주전송됨", "공급사확인"], ...po]);
    expect(triples(tracking)).toEqual(shipment);
    const imported = api.paths["/trade-connections/{connectionId}/tracking-imports/{importId}/commit"].post;
    expect(triples(imported)).toEqual(shipment);
    expect(imported["x-ended-line"]).toEqual({ rowResult: "failed", code: "INVALID_TRANSITION", otherValidRows: "persisted", requestWide409: false, omittedTargetFields: ["currentStateDomain", "currentState", "currentRevision"] });
    expect(triples(line)).toEqual([["TRN-ORD-16", "발주전송됨", "공급사불가"], ["TRN-ORD-17", "공급사확인", "공급사불가"], ["TRN-RET-08", "재발송대기", "판매처처리대기"], ...po]);
    expect(triples(canShip)).toEqual([["TRN-ORD-40", "공급사불가", "공급사확인"], ["TRN-RET-22", "판매처처리대기", "재발송대기"], ...po]);
    expect(triples(reply)).toEqual([["TRN-CAN-04", "출고확인중", "판매처처리가능"], ["TRN-CAN-05", "출고확인중", "출고됨"], ["TRN-CAN-21", "출고확인중", "취소완료"], ["TRN-ORD-14", "출고중지요청", "출고중지됨"], ["TRN-ORD-15", "출고중지요청", "송장수령"], ["TRN-ORD-28", "출고중지됨", "이행중단"], ["TRN-ORD-31", "송장수령", "이행중단"], ["TRN-RET-02", "회수진행", "검수대기"], ["TRN-RET-03", "검수대기", "판매처처리대기"], ["TRN-CAN-07", "판매자확인필요", "판매처처리가능"], ["TRN-CAN-08", "판매자확인필요", "출고됨"], ["TRN-CAN-29", "판매자확인필요", "취소완료"], ["TRN-CAN-41", "판매처처리가능", "출고됨"], ["TRN-ORD-41", "출고중지됨", "송장수령"], ["TRN-RET-20", "판매처처리대기", "판매처처리대기"], ...po]);
  });
  it("엑셀 송장 확정은 끝난 행만 실패하고 대상 상태와 판을 노출하지 않는다", () => {
    const imported = api.paths["/trade-connections/{connectionId}/tracking-imports/{importId}/commit"].post;
    expect(imported["x-error-codes"]["409"]).toEqual(["TRADE_CONNECTION_REVOKED", "TRADE_CONNECTION_REVOKED_AFTER_EFFECT", "IDEMPOTENCY_KEY_REUSED"]);
    expect(imported.responses["409"].content["application/problem+json"].schema.$ref).toBe("#/components/schemas/TradeTrackingImportConflictProblem");
    const problem = { type: "about:blank", title: "충돌", status: 409, traceId: "trace", retryable: false };
    for (const code of imported["x-error-codes"]["409"]) expect(valid("TradeTrackingImportConflictProblem", { ...problem, code, title: code === "TRADE_CONNECTION_REVOKED_AFTER_EFFECT" ? code : problem.title })).toBe(true);
    expect(valid("TradeTrackingImportConflictProblem", { ...problem, code: "INVALID_TRANSITION" })).toBe(false);
    const row = { id: "row", sourceRow: 1, tracking: null, result: "failed", error: "INVALID_TRANSITION", revision: 1 };
    const other = { ...row, id: "other", sourceRow: 2, result: "succeeded", error: null };
    expect(valid("TradeTrackingImport", { id: "i", connectionId: "c", fileId: "f", rows: [row, other], revision: 2 })).toBe(true);
    for (const field of [{ currentState: "송장수령" }, { currentStateDomain: "fulfillment" }, { currentRevision: 2 }]) expect(valid("TradeTrackingImportRow", { ...row, ...field })).toBe(false);
    expect(api.components.schemas.TradeTrackingImportRow.properties.revision.description).toBe("가져오기 행 자신의 판이며 대상 거래·주문 줄의 판이 아니다.");
  });
  it("출고 중지의 판매처 상태별 조건 전체를 고정한다", () => {
    expect(reply["x-reply-transition-cases"]).toEqual([
      { kind: "stop", result: "stopped", marketplaceCancellation: "pending", transitions: ["TRN-CAN-04", "TRN-ORD-14"] },
      { kind: "stop", result: "stopped", marketplaceCancellation: "completed", transitions: ["TRN-CAN-21", "TRN-ORD-14", "TRN-ORD-28"] },
      { kind: "stop", result: "already_shipped", marketplaceCancellation: "pending", transitions: ["TRN-CAN-05", "TRN-ORD-15"] },
      { kind: "stop", result: "already_shipped", marketplaceCancellation: "completed", transitions: ["TRN-CAN-05", "TRN-ORD-15", "TRN-ORD-31"] },
      { kind: "arrival", transitions: ["TRN-RET-02"] }, { kind: "inspection", transitions: ["TRN-RET-03"] },
      { kind: "stop", result: "stopped", state: "판매자확인필요", marketplaceCancellation: "pending", transitions: ["TRN-CAN-07", "TRN-ORD-14"] },
      { kind: "stop", result: "stopped", state: "판매자확인필요", marketplaceCancellation: "completed", transitions: ["TRN-CAN-29", "TRN-ORD-14", "TRN-ORD-28"] },
      { kind: "stop", result: "already_shipped", state: "판매자확인필요", marketplaceCancellation: "pending", transitions: ["TRN-CAN-08", "TRN-ORD-15"] },
      { kind: "stop", result: "already_shipped", state: "판매자확인필요", marketplaceCancellation: "completed", transitions: ["TRN-CAN-08", "TRN-ORD-15", "TRN-ORD-31"] },
      { kind: "stop", result: "already_shipped", state: "판매처처리가능", marketplaceCancellation: "pending", transitions: ["TRN-CAN-41", "TRN-ORD-41"] },
      { kind: "inspection", state: "판매처처리대기", transitions: ["TRN-RET-20"] },
    ]);
  });
  it("회귀 변이로 약해진 인가·파일·접수·오류 구조를 고정한다", () => {
    expect(reply["x-trade-guards"].claimKinds).toEqual({ stop: ["cancel"], arrival: ["return", "exchange"], inspection: ["return", "exchange"] });
    expect(reply["x-trade-guards"].removedFileOnNewRequest).toMatchObject({ status: 410, code: "FILE_EXPIRED" });
    expect(valid("TradeLineReplyReceipt", { replyId: "r", fileUrl: "secret" })).toBe(false);
    expect(valid("TradeReplyReceipt", { replyId: "r", photosUnavailable: true, fileUrl: "secret" })).toBe(false);
    expect(upload["x-claim-photo-guards"].claimState).toEqual(["검수대기", "판매처처리대기"]);
    expect(upload["x-claim-photo-guards"].otherSupplierReplacement).toMatchObject({ status: 409, omittedProblemFields: ["currentStateDomain", "currentState", "currentRevision"] });
    expect(view["x-trade-guards"].connection).toBe("active");
    expect(upload["x-claim-photo-visibility"].unattachedBuyer).toBe("forbidden");
    expect(reply.responses["200"].headers["Idempotency-Replayed"]).toMatchObject({ required: true, schema: { enum: ["true", "false"] } });
    expect(line["x-concurrency-resolution"].cases.ineligible_state).toMatchObject({ status: 409, requiredProblemFields: ["currentStateDomain", "currentState"] });
    expect(api.components.responses.TradeDraftError409.content["application/problem+json"].schema.$ref).toBe("#/components/schemas/TradeConflictProblem");
    expect(api.components.responses.TradeDraftError409["x-conditional-problem-fields"]).toContainEqual({ code: "INVALID_TRANSITION", condition: "authorized_target_state_visible", required: ["currentStateDomain", "currentState"] });
    expect(api.components.responses.TradeVersionError412.content["application/problem+json"].schema.$ref).toBe("#/components/schemas/TradeVersionConflict");
    expect(canShip.parameters).toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
    expect(canShip["x-error-codes"]["409"]).toEqual(expect.arrayContaining(["INVALID_TRANSITION", "IDEMPOTENCY_KEY_REUSED", "TRADE_CONNECTION_REVOKED"]));
    for (const code of ["ROW_LOCKED", "TRADE_CONNECTION_REVOKED"]) expect(valid("TradeConflictProblem", { type: "about:blank", title: code, status: 409, code, traceId: "t", retryable: false, currentRevision: 1 })).toBe(false);
    expect(upload["x-inspection-wait"]).toMatchObject({ timeout: { status: 503, code: "TEMPORARILY_UNAVAILABLE", retryable: true }, sameIdempotencyKey: "resume_existing_file_inspection", formatBeforePixels: true, unattachedRetention: "upload_plus_24_hours", earlyFormatRejection: { status: 415, fileRow: "not_created" }, quarantinedFormatRejection: { status: 415, state: "거절됨", inspectionCode: "INSPECTION_CONTENT_TYPE_UNSUPPORTED" }, otherInspectionRejection: { status: 422 } });
    expect(upload.responses["503"].$ref).toBe("#/components/responses/TradeInspectionWaitError503");
    expect(api.components.responses.TradeDraftError413.content["application/problem+json"].schema.anyOf).toContainEqual({ $ref: "#/components/schemas/TradePhotoBytesProblem" });
    expect(api.components.responses.TradeDraftError415.content["application/problem+json"].schema.anyOf).toContainEqual({ $ref: "#/components/schemas/TradePhotoFormatProblem" });
    expect(api.components.responses.TradePhotoUploadError422.headers["X-Max-Photo-Pixels"].schema.allOf).toContainEqual({ $ref: "#/components/schemas/TradeInspectionPixelCount" });
  });
  it("사진 입력의 형식·크기·화소, 정리와 오류를 선언한다", () => {
    expect(upload["x-photo-input"]).toMatchObject({ formats: ["image/jpeg", "image/png", "image/heic"], maxBytesPerFile: 10485760, maxPixelsPerFile: 25000000, abnormalMinFiles: 1, maxFilesPerReply: 10, inspection: "private_quarantine_then_validate_each_file", preview: "jpeg_same_authorization_redaction_and_deletion_as_original", pixels: "primary_original_width_times_height_before_rotation", thumbnailDimensionsUsed: false, multiImagePixelCount: "primary_image_only", auxiliaryImages: "no_independent_selection_display_or_attachment", unsafeOrAmbiguousContainer: { status: 422, code: "VALIDATION_FAILED", effect: "reject_file" }, unsafeExamples: ["ambiguous_primary", "unsafe_reference", "unsafe_codec", "unsafe_sequence"], heicAvailability: "disabled_until_operational_gate", failedFileOnly: true, preserveUploadedPhotosAndDraftText: true, automaticDownsize: false });
    expect(valid("TradeInspectionPixelCount", 25000000)).toBe(true);
    expect(valid("TradeInspectionPixelCount", 25000001)).toBe(false);
    expect(upload["x-photo-input"].messages).toEqual({ sizeOrPixels: "사진이 너무 커서 올릴 수 없어요. 카메라 설정에서 사진 크기를 줄여 다시 찍거나, 사진을 화면에 띄우고 캡처해서 올려 주세요", unsupportedFormat: "JPG, PNG, HEIC 사진만 올릴 수 있어요", unsupportedFormatWhileHeicDisabled: "JPG, PNG 사진만 올릴 수 있어요" });
    expect(upload["x-photo-input"].rejectionCodes).toEqual({ bytes: { status: 413, code: "PAYLOAD_TOO_LARGE", fileRow: "not_created" }, pixels: { status: 422, code: "PHOTO_PIXEL_LIMIT_EXCEEDED", after: "rejected_inspection_committed" }, format_or_heic_disabled: { status: 415, code: "FILE_TYPE_UNSUPPORTED" } });
    expect(upload["x-photo-input"].pixelInspectionResult).toEqual({ catalog: "file-inspection-v2", code: "INSPECTION_IMAGE_TOO_LARGE", path: "/file", state: "거절됨", transaction: "first_completion_atomic_with_findings", attachment: "forbidden", prerequisite: "database_catalog_v2_constraints" });
    expect(upload["x-photo-input"].previewCleanup).toBe("original_and_private_jpeg_delete_together_including_failed_completion");
    expect(upload.responses["422"].$ref).toBe("#/components/responses/TradePhotoUploadError422");
    const pixel = { type: "about:blank", title: "PHOTO_PIXEL_LIMIT_EXCEEDED", status: 422, code: "PHOTO_PIXEL_LIMIT_EXCEEDED", traceId: "trace", retryable: false };
    expect(valid("TradePhotoUploadProblem", pixel)).toBe(false);
    expect(valid("TradePhotoUploadProblem", { ...pixel, detail: upload["x-photo-input"].messages.sizeOrPixels })).toBe(true);
    expect(valid("TradePhotoUploadProblem", { ...pixel, detail: "다른 문구" })).toBe(false);
    const bytes = { ...pixel, status: 413, code: "PAYLOAD_TOO_LARGE" };
    expect(valid("TradePhotoBytesProblem", { ...bytes, detail: upload["x-photo-input"].messages.sizeOrPixels })).toBe(true);
    expect(valid("TradePhotoBytesProblem", { ...bytes, detail: "다른 문구" })).toBe(false);
    const format = { ...pixel, status: 415, code: "FILE_TYPE_UNSUPPORTED" };
    for (const detail of [upload["x-photo-input"].messages.unsupportedFormat, upload["x-photo-input"].messages.unsupportedFormatWhileHeicDisabled]) expect(valid("TradePhotoFormatProblem", { ...format, detail })).toBe(true);
    expect(valid("TradePhotoFormatProblem", { ...format, detail: "다른 문구" })).toBe(false);
    expect(api.components.responses.TradeDraftError413["x-conditional-problem-schema"].claim_attachment).toBe("TradePhotoBytesProblem");
    expect(api.components.responses.TradeDraftError415["x-conditional-problem-schema"].claim_attachment).toBe("TradePhotoFormatProblem");
    expect(upload["x-photo-input"].heicAvailabilitySource).toBe("TradeClaim.inspectionPhotoHeicEnabled");
    expect(upload["x-claim-photo-visibility"].unattachedRetention24Hours).toBe("upload_plus_24_hours");
    expect(reply["x-trade-guards"].photoAttachmentChecks).toMatchObject({ wrongScope: { status: 404, code: "NOT_FOUND" }, notReady: { status: 409, code: "FILE_NOT_READY" }, cleanupStartedOrDeleted: { status: 410, code: "FILE_EXPIRED" } });
    expect(upload["x-error-codes"]["413"]).toEqual(["PAYLOAD_TOO_LARGE"]);
    expect(upload["x-error-codes"]["415"]).toEqual(["FILE_TYPE_UNSUPPORTED"]);
  });
  it("거래 쓰기와 읽기 응답에 오류 선언과 no-store가 있다", () => {
    const reads = ["/trade-connections/{connectionId}/orders", "/trade-connections/{connectionId}/orders/{orderId}", "/trade-connections/{connectionId}/claims", "/trade-connections/{connectionId}/claims/{claimId}"].map(path => api.paths[path].get);
    for (const op of [line, canShip, confirm, tracking, reply, reject, accept, revoke, upload, view, ...reads]) {
      for (const [status, response] of Object.entries(op.responses) as [string, { $ref?: string; headers?: Record<string, { schema: { const: string } }> }][]) {
        const resolved = response.$ref ? api.components.responses[response.$ref.split("/").at(-1)!] : response;
        expect(resolved.headers["Cache-Control"].schema.const, `${op.operationId}:${status}`).toBe("no-store");
      }
      for (const status of Object.keys(op["x-error-codes"])) expect(op.responses[status]).toBeDefined();
    }
  });
});

describe("R248 초대 거절 계약 초안", () => {
  it("토큰과 6자리 코드를 요구하며 사유와 판매자 ID를 받지 않는다", () => {
    const input = { token: "token", confirmationCode: "012345" };
    expect(valid("TradeInvitationAccept", input)).toBe(true);
    for (const value of [{ token: "token" }, { ...input, confirmationCode: "12345" }, { ...input, confirmationCode: "abcdef" }, { ...input, reason: "거절" }, { ...input, sellerId: "other" }]) {
      expect(valid("TradeInvitationAccept", value), JSON.stringify(value)).toBe(false);
    }
    expect(reject.requestBody.content["application/json"].schema.$ref).toBe("#/components/schemas/TradeInvitationAccept");
    expect(reject["x-state-transitions"]).toContainEqual({ id: "TRN-LINK-07", behavior: "BEH-LINK", from: "초대대기", to: "초대거절됨" });
    expect(reject["x-invitation-guards"]).toMatchObject({ reasonCollected: false, eligibleState: "초대대기", deadlineCheckedAfterLock: true });
  });
  it("가입 전 틀린 코드와 성공 재생의 판매자 대표 자격을 구별한다", () => {
    for (const op of [accept, reject]) {
      expect(op.security).toEqual([{ SellerSession: [], SellerCsrf: [] }, { SignupSession: [], SignupCsrf: [] }]);
      expect(op["x-idempotency"]).toMatchObject({ scope: "authenticated_user + invitation + key", codeComparedOnReplay: false, correctedCodeRequiresNewKey: true, differentActionConflict: "IDEMPOTENCY_KEY_REUSED" });
      expect(op["x-invitation-guards"]).toMatchObject({ beforeMutation: true, invalidStateCreatesReceipt: false, successfulReplayAuthority: "original_receipt_seller_current_owner", otherSellerOrLostAuthority: "terminal_invitation_response", replayComparesCode: false,
        wrongCode: { status: 422, code: "VALIDATION_FAILED", commitFailureCount: true, remainingHeader: "X-Confirmation-Attempts-Remaining" },
        fifthWrongCode: { status: 409, code: "INVALID_TRANSITION", currentState: "초대잠김", currentStateDomain: "trade_link_invite", commitFailureCount: true } });
      expect(op.responses["422"].headers["X-Confirmation-Attempts-Remaining"].schema).toMatchObject({ type: "integer", minimum: 1, maximum: 4 });
    }
    expect(reject["x-invitation-guards"]).toMatchObject({ terminalResponse: expect.objectContaining({ status: 409, code: "INVALID_TRANSITION" }), expiredResponse: { status: 410, code: "LINK_EXPIRED" } });
    expect(revoke["x-invitation-guards"]).toMatchObject({ eligibleState: "초대대기", beforeMutation: true, deadlineCheckedAfterLock: true });
    expect(revoke["x-idempotency"]).toMatchObject({ scope: "seller + actor + operation + key", differentOperationSameKey: "independent", differentInvitationConflict: "IDEMPOTENCY_KEY_REUSED" });
  });
});

describe("R258 구조 회귀와 변이 감지", () => {
  const expectedErrors: Record<string, Record<string, string[]>> = {
    reportTradeOrderUnavailable: { "401": ["UNAUTHENTICATED"], "403": ["OWNER_REQUIRED", "CSRF_INVALID"], "404": ["NOT_FOUND"], "409": ["IDEMPOTENCY_KEY_REUSED", "INVALID_TRANSITION", "ROW_LOCKED", "TRADE_CONNECTION_REVOKED", "TRADE_CONNECTION_REVOKED_AFTER_EFFECT"], "412": ["VERSION_CONFLICT"], "422": ["VALIDATION_FAILED"], "428": ["PRECONDITION_REQUIRED"] },
    replyTradeClaim: { "401": ["UNAUTHENTICATED"], "403": ["OWNER_REQUIRED", "CSRF_INVALID"], "404": ["NOT_FOUND"], "409": ["TRADE_CONNECTION_REVOKED", "TRADE_CONNECTION_REVOKED_AFTER_EFFECT", "IDEMPOTENCY_KEY_REUSED", "INVALID_TRANSITION", "ROW_LOCKED", "FILE_NOT_READY"], "410": ["FILE_EXPIRED"], "412": ["VERSION_CONFLICT"], "422": ["VALIDATION_FAILED", "PHOTO_REQUIRED"], "428": ["PRECONDITION_REQUIRED"] },
    rejectTradeInvitation: { "401": ["UNAUTHENTICATED", "SIGNUP_SESSION_INVALID"], "403": ["OWNER_REQUIRED", "CSRF_INVALID"], "404": ["NOT_FOUND"], "409": ["INVALID_TRANSITION", "IDEMPOTENCY_KEY_REUSED", "TRADE_INVITATION_SELF"], "410": ["LINK_EXPIRED"], "422": ["VALIDATION_FAILED", "SIGNUP_CONSENT_REQUIRED"] },
    acceptTradeInvitation: { "401": ["UNAUTHENTICATED", "SIGNUP_SESSION_INVALID"], "403": ["OWNER_REQUIRED", "CSRF_INVALID"], "404": ["NOT_FOUND"], "409": ["INVALID_TRANSITION", "IDEMPOTENCY_KEY_REUSED", "TRADE_INVITATION_SELF", "TRADE_ALREADY_CONNECTED"], "410": ["LINK_EXPIRED"], "422": ["VALIDATION_FAILED", "SIGNUP_CONSENT_REQUIRED", "BUSINESS_NAME_REQUIRED"] },
    revokeTradeInvitation: { "401": ["UNAUTHENTICATED"], "403": ["OWNER_REQUIRED", "CSRF_INVALID"], "404": ["NOT_FOUND"], "409": ["INVALID_TRANSITION", "IDEMPOTENCY_KEY_REUSED"], "410": ["LINK_EXPIRED"] },
    uploadTradeFile: { "401": ["UNAUTHENTICATED"], "403": ["OWNER_REQUIRED", "CSRF_INVALID"], "404": ["NOT_FOUND"], "409": ["TRADE_CONNECTION_REVOKED", "TRADE_CONNECTION_REVOKED_AFTER_EFFECT", "IDEMPOTENCY_KEY_REUSED", "INVALID_TRANSITION", "ROW_LOCKED"], "410": ["FILE_EXPIRED"], "413": ["PAYLOAD_TOO_LARGE"], "415": ["FILE_TYPE_UNSUPPORTED"], "422": ["VALIDATION_FAILED", "PHOTO_PIXEL_LIMIT_EXCEEDED"], "503": ["TEMPORARILY_UNAVAILABLE"] },
    getTradeReply: { "401": ["UNAUTHENTICATED"], "403": ["OWNER_REQUIRED"], "404": ["NOT_FOUND"], "409": ["TRADE_CONNECTION_REVOKED"] },
  };
  const operations = [line, reply, reject, accept, revoke, upload, view];
  function checkOperation(op: typeof line) {
    expect(op["x-error-codes"]).toEqual(expectedErrors[op.operationId]);
    expect(op.security).toEqual(op === view || op.operationId === "getTradeReply" ? [{ SellerSession: [] }]
      : ["acceptTradeInvitation", "rejectTradeInvitation"].includes(op.operationId)
        ? [{ SellerSession: [], SellerCsrf: [] }, { SignupSession: [], SignupCsrf: [] }]
        : [{ SellerSession: [], SellerCsrf: [] }]);
    for (const [status, ref] of Object.entries(op.responses) as [string, { $ref?: string; headers?: Record<string, { schema: { const: string } }> }][]) {
      const resolved = ref.$ref ? api.components.responses[ref.$ref.split("/").at(-1)!] : ref;
      expect(resolved.headers["Cache-Control"].schema.const, `${op.operationId}:${status}`).toBe("no-store");
    }
  }
  it("각 operation의 오류 집합·security 및 모든 응답의 no-store를 고정한다", () => {
    const statuses: Record<string, string[]> = {
      reportTradeOrderUnavailable: ["200", "400", "401", "403", "404", "409", "412", "422", "428", "429", "503"],
      replyTradeClaim: ["200", "400", "401", "403", "404", "409", "410", "412", "422", "428", "429", "503"],
      rejectTradeInvitation: ["204", "400", "401", "403", "404", "409", "410", "422", "429", "503"],
      acceptTradeInvitation: ["200", "400", "401", "403", "404", "409", "410", "412", "422", "428", "429", "503"],
      revokeTradeInvitation: ["204", "400", "401", "403", "404", "409", "410", "412", "422", "428", "429", "503"],
      uploadTradeFile: ["201", "400", "401", "403", "404", "409", "410", "412", "413", "415", "422", "428", "429", "503"],
      getTradeReply: ["200", "401", "403", "404", "409", "503"],
    };
    for (const op of operations) { checkOperation(op); expect(Object.keys(op.responses)).toEqual(statuses[op.operationId]); }
  });
  it("줄 판의 원천·제공 범위와 숨겨진 전이 및 CAS를 구조로 구분한다", () => {
    const schema = api.components.schemas.TradeOrderDetailLine;
    expect(schema.required).toContain("revision");
    expect(schema["x-revision-visibility"]).toEqual({ source: "trade_inbound_lines.origin_line_id -> po_lines.fulfillment_id -> fulfillment_runs.version", requiredLine: "valid_unended_line_of_same_order", visibleStates: ["발주전송됨", "공급사확인", "공급사불가", "출고중지요청", "출고중지됨", "송장수령", "송장오류"], otherwise: null, numberDoesNotGuaranteeReplyEligibility: true, implementationDependency: "T277-165" });
    expect(line["x-implementation-blockers"]).toBeUndefined();
    for (const op of [line, reply]) expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
    expect(line["x-line-revision"]).toEqual({ source: "trade_inbound_lines.origin_line_id -> po_lines.fulfillment_id -> fulfillment_runs.version", expectedRevision: "TradeOrderDetailLine.revision", staleResponse: { status: 412, code: "VERSION_CONFLICT", currentRevision: "line_revision" }, incrementsOn: "same_line_fulfillment_state_transition", unaffectedBy: ["other_line_reply", "batch_state_only", "claim_progress", "amount_or_recipient", "inventory"], implementationDependency: "T277-165" });
    expect(line["x-trade-guards"].transferredOrDestroyedLine).toEqual({ status: 409, code: "INVALID_TRANSITION", omittedProblemFields: ["currentStateDomain", "currentState", "currentRevision"], mutation: false, createReceipt: false });
    const row = { id: "line", productName: "상품", optionName: "옵션", quantity: 1, recipient: { state: "redacted" }, ownReplyIds: [], canConfirmNotShipped: false };
    expect(valid("TradeOrderDetailLine", { ...row, revision: null })).toBe(true);
    expect(valid("TradeOrderDetailLine", { ...row, revision: 1 })).toBe(true);
    for (const revision of [-1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1]) expect(valid("TradeOrderDetailLine", { ...row, revision })).toBe(false);
    expect(valid("TradeOrderDetailLine", row)).toBe(false);
  });
  it("현재 상태의 paired JSON 제약이 OpenAPI에서도 성립한다", () => {
    const problem = { type: "about:blank", title: "상태", status: 409, code: "INVALID_TRANSITION", traceId: "trace", retryable: false };
    expect(api.components.schemas.Problem.properties.currentStateDomain.enum).toEqual(problemSchema.shape.currentStateDomain.unwrap().options);
    expect(valid("Problem", problem)).toBe(true);
    expect(valid("Problem", { ...problem, currentState: "출고중지됨", currentStateDomain: "fulfillment" })).toBe(true);
    for (const value of [{ ...problem, currentState: "출고중지됨" }, { ...problem, currentStateDomain: "fulfillment" }, { ...problem, code: "TRADE_CONNECTION_REVOKED", currentState: "출고중지됨", currentStateDomain: "fulfillment" }, { ...problem, code: "NOT_FOUND", status: 404, currentState: "출고중지됨", currentStateDomain: "fulfillment" }]) expect(valid("Problem", value)).toBe(false);
  });
  it("초대 전이의 출발·도착과 전체 집합, 코드와 권한 가드를 고정한다", () => {
    const transition = (id: string, to: string) => ({ id, behavior: "BEH-LINK", from: "초대대기", to });
    const common = [transition("TRN-LINK-03", "초대대기"), transition("TRN-LINK-04", "초대잠김"), transition("TRN-LINK-08", "초대대기")];
    expect(accept["x-state-transitions"]).toEqual([transition("TRN-LINK-02", "연결됨"), ...common]);
    expect(reject["x-state-transitions"]).toEqual([transition("TRN-LINK-07", "초대거절됨"), ...common]);
    expect(revoke["x-state-transitions"]).toEqual([transition("TRN-LINK-06", "초대거둠"), transition("TRN-LINK-05", "초대만료")]);
    for (const op of [accept, reject]) expect(op["x-invitation-guards"]).toMatchObject({
      precedence: ["current_session", "token_lookup_and_invitation_lock", "idempotency_replay_or_conflict", "terminal_state", "deadline_after_lock", "self_invitation", "confirmation_code", "signup_and_owner", "decision_specific_guards", "mutation"],
      correctCodeSignupIncomplete: { status: 422, code: "SIGNUP_CONSENT_REQUIRED", transition: "TRN-LINK-08", mutation: false, failureCountChanged: false, createReceipt: false },
      successfulReplayAuthority: "original_receipt_seller_current_owner", failedReplayAuthority: "current_session", otherSellerOrLostAuthority: "terminal_invitation_response",
    });
    const decision = accept["x-invitation-guards"].correctCodeDecisionGuards;
    expect(decision).toEqual({
      businessNameMissing: { status: 422, code: "BUSINESS_NAME_REQUIRED", transition: "TRN-LINK-08", mutation: false, failureCountChanged: false, createReceipt: false },
      alreadyConnected: { status: 409, code: "TRADE_ALREADY_CONNECTED", transition: "TRN-LINK-08", mutation: false, failureCountChanged: false, createReceipt: false },
    });
    expect(reject["x-invitation-guards"].decisionSpecificGuards).toEqual({ businessNameRequired: false, alreadyConnectedAllowed: true, selfInvitationPolicy: "reject_before_code" });
    expect(reject["x-br-ids"]).toContain("BR-024");
    expect(reject["x-implementation-blockers"]).toEqual([{ task: "T277-144", condition: "invitation_storage_implementation_and_tests", effect: "opening_invitation_path" }]);
    for (const op of [accept, reject, revoke]) {
      expect(op["x-invitation-guards"]).toMatchObject({ terminalResponseExcludes: ["초대만료"], storedExpiredResponse: { state: "초대만료", status: 410, code: "LINK_EXPIRED", mutation: false, createReceipt: false } });
      expect(op["x-error-codes"]["410"]).toContain("LINK_EXPIRED");
      expect(op.responses["410"]).toBeDefined();
    }
    expect(revoke["x-invitation-guards"]).toMatchObject({ expiredResponse: { status: 410, code: "LINK_EXPIRED", transition: "TRN-LINK-05", commitExpiration: true }, differentOperationSameKey: "independent", differentInvitationSameOperationSameKey: { status: 409, code: "IDEMPOTENCY_KEY_REUSED" } });
  });
  it("회신 상태와 다른 공급처 경계를 명시한다", () => {
    const schema = api.components.schemas.TradeClaim;
    expect(schema.properties.replyState.enum).toEqual(["stop_pending", "stopped_correctable", "arrival_pending", "inspection_pending", "inspection_correctable", "done"]);
    const base = { id: "c", connectionId: "l", orderId: "o", orderLineId: "i", kind: "exchange", replyDueAt: null, ownReplyIds: ["r"], inspectionPhotoHeicEnabled: false };
    expect(valid("TradeClaim", { ...base, replyState: "done", revision: null })).toBe(true);
    expect(valid("TradeClaim", { ...base, replyState: "done", revision: 2 })).toBe(false);
    expect(valid("TradeClaim", { ...base, replyState: "inspection_correctable", revision: 2 })).toBe(true);
    expect(valid("TradeClaim", { ...base, replyState: "inspection_correctable", revision: null })).toBe(false);
    expect(valid("TradeClaim", { ...base, replyState: "done", revision: null, replyDueAt: occurredAt })).toBe(false);
    expect(valid("TradeClaim", { ...base, replyState: "stop_pending", revision: 2 })).toBe(false);
    expect(valid("TradeClaim", { ...base, kind: "cancel", inspectionPhotoHeicEnabled: null, replyState: "arrival_pending", revision: 2 })).toBe(false);
    expect(valid("TradeClaim", { ...base, inspectionPhotoHeicEnabled: true, replyState: "done", revision: null })).toBe(true);
    expect(valid("TradeClaim", { ...base, kind: "cancel", inspectionPhotoHeicEnabled: null, replyState: "done", revision: null })).toBe(true);
    expect(valid("TradeClaim", { ...base, kind: "cancel", inspectionPhotoHeicEnabled: false, replyState: "done", revision: null })).toBe(false);
    expect(valid("TradeClaim", { ...base, replyState: "판매처처리대기", revision: 2 })).toBe(false);
    expect(valid("TradeClaim", { ...base, replyState: "done", revision: null, newSupplier: "s" })).toBe(false);
    expect(schema["x-other-supplier-boundary"]).toMatchObject({ state: "done", revision: null, persists_after_new_supplier_unavailable: true, retainedHistory: ["kind", "result", "occurredAt"], notification: { terminal: ["TRN-RET-09", "TRN-RET-25"], exclude: ["reason", "new_supplier"] } });
  });
  it("다른 공급처가 맡은 뒤 원 공급처에 알리지 않는 전이 목록을 고정한다", () => {
    expect(api.components.schemas.TradeClaim["x-other-supplier-boundary"].notification.silent).toEqual(["TRN-RET-05", "TRN-RET-07", "TRN-RET-08", "TRN-RET-21", "TRN-RET-22"]);
  });
  it("도착·검수 기록 없이 끝난 거부와 철회의 알림 문구를 고정한다", () => {
    expect(api.components.schemas.TradeClaim["x-other-supplier-boundary"].notification).toMatchObject({ terminal: ["TRN-RET-09", "TRN-RET-25"], withoutArrivalOrInspection: "회수가 취소됐어요", exclude: ["reason", "new_supplier"] });
  });
  it("TradeClaim의 자기 회신 목록은 빈 목록이어도 필수다", () => {
    const schema = api.components.schemas.TradeClaim;
    expect(schema.required).toContain("ownReplyIds");
    const claim = { id: "c", connectionId: "l", orderId: "o", orderLineId: "i", kind: "exchange", replyDueAt: null, inspectionPhotoHeicEnabled: false, replyState: "done", revision: null };
    expect(valid("TradeClaim", claim)).toBe(false);
    expect(valid("TradeClaim", { ...claim, ownReplyIds: [] })).toBe(true);
  });

  it("오류·권한·모든 응답 no-store의 의도적 변이를 거부한다", () => {
    const changes: ((o: typeof line) => void)[] = [
      o => { o["x-error-codes"]["409"].pop(); }, o => { o.security = []; },
      o => { delete o.responses["200"].headers["Cache-Control"]; },
      o => { o.responses["400"] = { headers: { "Cache-Control": { schema: { const: "public" } } } }; },
      o => { o.responses["429"] = { headers: { "Cache-Control": { schema: { const: "public" } } } }; },
      o => { o.responses["503"] = { headers: { "Cache-Control": { schema: { const: "public" } } } }; },
    ];
    for (const change of changes) { const mutated = structuredClone(line); change(mutated); expect(() => checkOperation(mutated)).toThrow(); }
  });
});
