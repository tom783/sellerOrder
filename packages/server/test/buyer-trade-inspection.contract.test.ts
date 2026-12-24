import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

// 명세 구조와 예제의 시험이며 실제 서버 인가·파기 시험이 아니다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addFormat("binary", true);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/buyer-photo", $schema: "https://json-schema.org/draft/2020-12/schema" });
const valid = (name: string, value: unknown) => ajv.validate(`https://sellerorder.invalid/buyer-photo#/components/schemas/${name}`, value);
const detail = api.paths["/claims/{claimId}"].get;
const list = api.paths["/claims"].get;
const content = api.paths["/files/{fileId}/content"].get;

describe("구매자 거래 검수 사진 계약", () => {
  it("기존 상세·목록 구조를 유지하고 이력은 상세에서 명시적으로 요청한다", () => {
    expect(detail.responses["200"].content["application/json"].schema.$ref).toBe("#/components/schemas/Claim");
    expect(list.responses["200"].content["application/json"].schema.$ref).toBe("#/components/schemas/ClaimPage");
    expect(detail.parameters).toContainEqual(expect.objectContaining({ name: "includeTradeInspectionReplies", required: false, schema: { type: "boolean", default: false } }));
    expect(list.parameters.map((p: { name?: string }) => p.name)).not.toContain("includeTradeInspectionReplies");
    const claim = api.components.schemas.Claim;
    expect(claim.required).not.toContain("tradeInspectionReplies");
    expect(claim.properties.tradeInspectionReplies.items.$ref).toBe("#/components/schemas/BuyerTradeInspectionReply");
    expect(claim.properties.inspection["x-db-source"]).toContain("TRN-RET-03/19/20");
    expect(claim.properties.inspection["x-db-source"]).toContain("trade_replies.result");
    expect(claim.properties.inspection.anyOf[0].enum).toEqual(["정상", "이상"]);
    expect(claim.properties.inspection.anyOf[1].type).toBe("null");
    expect(claim.properties.photoFileIds).toMatchObject({ maxItems: 100, "x-db-source": "supplier_replies.photo_asset_id → file_assets" });
    expect(detail["x-buyer-trade-inspection"]).toEqual({ scope: "own_claim", connection: "not_required", listExposure: "none", order: "target_version_ascending", photos: "attached_only", identifiers: "owner_file_asset_id" });
  });
  it("첨부 사진과 정리된 사진을 구별하고 공개 ID나 정리된 ID를 노출하지 않는다", () => {
    const row = { result: "abnormal", occurredAt: "2026-12-24T00:00:00Z", detail: "손상", photos: [{ state: "available", fileId: "asset" }, { state: "unavailable" }] };
    expect(valid("BuyerTradeInspectionReply", row)).toBe(true);
    expect(valid("BuyerTradeInspectionReply", { ...row, detail: null })).toBe(true);
    for (const photos of [[{ state: "unavailable", fileId: "expired" }], [{ state: "available" }], [{ state: "available", fileId: "asset", tradeFileId: "public" }], Array.from({ length: 11 }, () => ({ state: "unavailable" }))]) {
      expect(valid("BuyerTradeInspectionReply", { ...row, photos })).toBe(false);
    }
  });
  it("정상·이상 회신 각각 열 장까지, 이상에는 한 장 이상을 허용한다", () => {
    const ids = Array.from({ length: 11 }, (_, i) => `photo-${i}`);
    for (const result of ["normal", "abnormal"]) {
      expect(valid("TradeClaimReply", { kind: "inspection", result, photoFileIds: ids.slice(0, 10) })).toBe(true);
      expect(valid("TradeClaimReply", { kind: "inspection", result, photoFileIds: ids })).toBe(false);
    }
    expect(valid("TradeClaimReply", { kind: "inspection", result: "normal", photoFileIds: [] })).toBe(true);
    expect(valid("TradeClaimReply", { kind: "inspection", result: "abnormal", photoFileIds: [] })).toBe(false);
  });
  it("콘텐츠 경로의 소유·첨부·만료와 연결 종료 후 권한을 분리한다", () => {
    expect(content.operationId).toBe("getFileContent");
    expect(content.security).toEqual([{ SellerSession: [] }]);
    expect(content["x-buyer-trade-photo-authorization"]).toEqual({
      id: "owner_file_asset_id", require: ["seller_session", "owner", "own_claim", "inspection_reply_attachment", "inspection_ready", "retention"], before_transfer: true,
      active_connection_required: false, wrong_scope_or_unattached: { status: 404, code: "NOT_FOUND" },
      cleanup_or_deleted: { status: 410, code: "FILE_EXPIRED" }, late_after_mask: "buyer_only_R284_retention_rule",
      retention_rule: { normal: "last_claim_closed_plus_30_days", exchange_check: "marketplace_ended_at_or_first_observed_plus_30_days", other_open_claim: "wait_for_last_close", return_to_approved: "clear_unelapsed_due_only", subsequent_normal_close: "recalculate_surviving_material_only", access_denial: ["retention_fixed_at", "deleted_at"] },
    });
    expect(content.responses["200"].headers["Cache-Control"].schema.const).toBe("no-store");
    expect(content.responses["404"].$ref).toBe("#/components/responses/Error404");
    expect(content.responses["410"].$ref).toBe("#/components/responses/Error410");
    expect(api.paths["/files/{fileId}"].get.responses["404"].$ref).toBe("#/components/responses/Error404");
    expect(api.paths["/files/{fileId}"].get["x-buyer-trade-photo-visibility"]).toEqual({ unattached_or_other_seller: { status: 404, code: "NOT_FOUND" } });
    expect(api.components.schemas.TradeReplyView.oneOf.find((branch: { properties: { kind: { const: string } } }) => branch.properties.kind.const === "inspection").properties.photos.maxItems).toBe(10);
    const view = { replyId: "reply", kind: "inspection", result: "abnormal", occurredAt: "2026-12-24T00:00:00Z", detail: null, photos: Array.from({ length: 11 }, () => ({ state: "unavailable" })) };
    expect(valid("TradeReplyView", { ...view, photos: view.photos.slice(0, 10) })).toBe(true);
    expect(valid("TradeReplyView", view)).toBe(false);
  });
  it("거래 파일 이름은 용도별 고정 이름만 허용한다", () => {
    const base = { id: "file", connectionId: "connection", state: "attached", revision: 1 };
    for (const [purpose, name] of [["order_file", "발주 파일"], ["tracking_import", "송장 업로드 파일"], ["claim_attachment", "검수 사진"]]) {
      expect(valid("TradeFile", { ...base, purpose, name })).toBe(true);
      expect(valid("TradeFile", { ...base, purpose, name: "원본.jpg" })).toBe(false);
      expect(valid("TradeFile", { ...base, purpose, name: name === "검수 사진" ? "발주 파일" : "검수 사진" })).toBe(false);
    }
  });
});
