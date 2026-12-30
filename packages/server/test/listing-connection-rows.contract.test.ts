import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { errorStatus } from "@sellerorder/contracts";
import { connectionLastPage, connectionPage, connectionProductPage, connectionQuery, connectionRetention, connectionRetentionCases, connectionRows, connectionSummary, emptyConnectionPage, groupCases, listingFact, type ListingFact } from "./fixtures/listing-connection-rows.ts";
import { legacyPage } from "./fixtures/work-read.ts";
import { summary as homeSummary } from "./fixtures/home-filter.ts";
import { oldHome116, projectHome116 } from "./fixtures/home-contract-projection.ts";

// 승인 전 공개 읽기 계약/합성 인수 oracle이며 실제 DB/조회/그룹 연결 실행 증거가 아니다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const baseline = JSON.parse(readFileSync(new URL("./fixtures/listing-operations-baseline.json", import.meta.url), "utf8")) as {
  sourceCommit: string; baseline: { sha256: string; operationId?: string; path?: string; method?: string; schema?: string }[];
};
const root = "https://sellerorder.invalid/listing-connection-contract";
const ajv = new Ajv2020({ strict: false, allErrors: true, coerceTypes: false, useDefaults: false, removeAdditional: false });
const addFormats = createRequire(import.meta.url)("ajv-formats") as FormatsPlugin;
addFormats(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
const operation = api.paths["/listing-connection-rows"].get;
const contract = api["x-work-read-contract"].listingConnectionRows;
function check(name: string, value: unknown, expected = true) {
  const validate = ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  expect(validate(value), JSON.stringify(validate.errors)).toBe(expected);
}
// DB Q03의 순서를 그대로 인수 oracle로 표현한다. 생산용 조회/매핑 구현으로 내보내지 않는다.
function groupFacts(facts: ListingFact[]) {
  const groups = new Map<string, ListingFact[]>();
  for (const fact of facts) {
    if (fact.seller !== "seller-current" || !fact.active || !fact.permitted) continue;
    const key = JSON.stringify([fact.seller, fact.source, fact.externalId === null ? "name" : "external", fact.externalId ?? fact.name, fact.option]);
    const members = groups.get(key) ?? [];
    members.push(fact);
    groups.set(key, members);
  }
  return [...groups.values()].filter(members => members.some(fact => fact.state === "발견됨" || fact.state === "제안있음"));
}

describe("SCR-05 별도 읽기 operation과 저장행/쓰기 호환", () => {
  it("새 ID·대표 권한·화면 추적·읽기 전용과 공통 성공 헤더를 명시한다", () => {
    expect(operation.operationId).toBe("listListingConnectionRows");
    expect(operation.security).toEqual([{ SellerSession: [] }]);
    expect(operation["x-state-changing"]).toBe(false);
    expect(operation["x-fr-ids"]).toEqual(["FR-004", "FR-016"]);
    expect(operation["x-screen-ids"]).toEqual(["SCR-05", "SCR-13"]);
    for (const screen of operation["x-screen-ids"]) expect(api["x-screen-operations"][screen]).toContain("listListingConnectionRows");
    expect(operation.responses["200"].headers["Cache-Control"].schema.const).toBe("no-store");
    expect(operation.responses["200"].content["application/json"].schema.$ref).toBe("#/components/schemas/ListingConnectionRowPage");
    expect(Object.keys(api.paths["/listing-connection-rows"])).toEqual(["get"]);
  });
  for (const entry of baseline.baseline) it(`고정 d69b546의 ${entry.operationId ?? entry.schema}를 그대로 보존한다`, () => {
    const value = structuredClone(entry.schema ? api.components.schemas[entry.schema] : api.paths[entry.path!][entry.method!]);
    if (entry.schema === "Listing") {
      expect(value.properties.nextDispatch.$ref).toBe("#/components/schemas/NextDispatch");
      delete value.properties.nextDispatch;
      expect(value.allOf).toHaveLength(2);
      delete value.allOf;
      expect(value.properties.nextDispatchAt["x-db-source"]).toContain("공급처 일정");
      value.properties.nextDispatchAt = JSON.parse(readFileSync(new URL("./fixtures/dispatch-next-legacy.json", import.meta.url), "utf8")).ListingNextDispatchAt;
    }
    // T277-265가 옛 쓰기에 더한 표시 하나만 뗀다. 요청과 응답은 그대로다.
    if (["updateMapping", "unlinkMapping", "savePreparationRows"].includes(entry.operationId ?? "")) {
      expect(value["x-mapping-line-replacement"]).toBe(`x-mapping-line-contract.legacy.${entry.operationId}`);
      delete value["x-mapping-line-replacement"];
    }
    // R321의 명시적 추가분만 투영하고 기존 쓰기 계약은 고정 해시로 계속 보호한다.
    if (["updateMapping", "unlinkMapping"].includes(entry.operationId ?? "")) {
      expect(value.responses["409"].$ref).toBe("#/components/responses/DispatchChangeConflict409");
      value.responses["409"] = { $ref: "#/components/responses/Error409" };
      delete value["x-dispatch-in-progress"];
      delete value["x-r321-guard"];
      delete value["x-supplier-change-boundary"];
      delete value["x-supplier-change-transitions"];
      if (entry.operationId === "unlinkMapping") {
        expect(value.description).toContain("TRN-ORD-35·36");
        expect(value.description).toContain("클레임 보류");
        value.description = "새 주문만 매칭 필요로. 이미 발주된 이행은 영향 없음.";
      }
    }
    if (entry.operationId === "savePreparationRows") {
      expect(value.responses["200"].content["application/json"].schema.$ref).toBe("#/components/schemas/DispatchPreparationRowReceipt");
      value.responses["200"].content["application/json"].schema = { $ref: "#/components/schemas/RowReceipt" };
      delete value.requestBody.content["application/json"].schema.properties.rows.items.properties.supplierChangePreviewToken;
      delete value["x-dispatch-in-progress-row"];
      delete value["x-r321-guard"];
      delete value["x-supplier-change-boundary"];
      delete value["x-supplier-change-transitions"];
    }
    expect(createHash("sha256").update(JSON.stringify(value)).digest("hex")).toBe(entry.sha256);
    expect(baseline.sourceCommit).toBe("d69b546ed308a16971b23157eb55e3fcb0a13b90");
  });
  it("Listing.id는 저장행 UUID이며 그룹 ID를 쓰기에 연결하지 않는다", () => {
    expect(api.components.schemas.Listing.properties.id["x-db-source"]).toBe("sales_listings.id");
    expect(api.components.schemas.ListingPage.properties.items.items.$ref).toBe("#/components/schemas/Listing");
    expect(contract.listListingsPreserved).toBe(true);
    expect(contract.groupWritesEnabled).toBe(false);
    expect(contract.groupWriteGate).toContain("T277-79");
    expect(contract.groupWriteGate).toContain("fk_277");
    check("ListingConnectionRow", { ...connectionRows[0], actions: ["updateMapping"] }, false);
    check("ListingConnectionRow", { ...connectionRows[0], revision: 1 }, false);
  });
  it("cursor/limit/snapshot만 받고 제품 필터를 목록에 섞지 않는다", () => {
    expect(operation.parameters.map((value: { name?: string; $ref?: string }) => value.name ?? value.$ref)).toEqual([
      "#/components/parameters/Cursor", "#/components/parameters/Limit", "snapshot",
    ]);
    const validate = ajv.compile(operation.parameters[2].schema);
    expect(validate(connectionQuery.snapshot)).toBe(true);
    expect(validate("")).toBe(false);
    expect(validate("x".repeat(2049))).toBe(false);
    expect(api.components.parameters.Limit.schema).toMatchObject({ default: 50, maximum: 100 });
  });
  for (const [status, code] of [["400", "INVALID_CURSOR"], ["410", "CURSOR_EXPIRED"], ["503", "TEMPORARILY_UNAVAILABLE"]] as const) {
    it(`${status} ${code}를 공통 오류/상태와 재사용한다`, () => {
      expect(operation.responses[status].$ref).toBe(`#/components/responses/Error${status}`);
      expect(operation["x-error-codes"][status]).toContain(code);
      expect(errorStatus[code]).toBe(Number(status));
    });
  }
});

describe("DB81 Q03 표시줄 원문·영역·상태 인수 사례", () => {
  for (const scenario of groupCases) it(scenario.name, () => {
    const groups = groupFacts(scenario.facts);
    expect(groups).toHaveLength(scenario.total);
    expect(groups.map(group => group.length).sort()).toEqual(scenario.members);
  });
  it("혼합 상태와 영향 주문 수는 구성행 전체를 보존하고 고유 상품주문을 센다", () => {
    const groups = groupFacts([
      listingFact({ orderIds: ["order-1", "order-2"] }),
      listingFact({ id: "listing-2", state: "연결됨", orderIds: ["order-2", "order-3"] }),
      listingFact({ id: "listing-3", state: "재확인필요", orderIds: ["order-4"] }),
    ]);
    expect(groups).toHaveLength(1);
    expect(new Set(groups[0]!.map(fact => fact.state))).toEqual(new Set(connectionRows[0]!.mappingStates));
    expect(new Set(groups[0]!.flatMap(fact => fact.orderIds)).size).toBe(connectionRows[0]!.waitingOrderCount);
    expect(groups[0]!.length).toBe(connectionRows[0]!.memberCount);
    expect(contract.pipeline).toBe("current_authorization_active_snapshot_then_group_then_any_discovered_or_suggested_then_sort_then_page");
  });
  for (const row of connectionRows) it(`표시줄 ${row.id}의 실제 OpenAPI 스키마를 검증한다`, () => check("ListingConnectionRow", row));
  for (const identity of [
    { kind: "external_product_id", externalProductId: null, productNameRaw: null, optionText: "" },
    { kind: "external_product_id", externalProductId: "same", productNameRaw: "same", optionText: "" },
    { kind: "product_name", externalProductId: "same", productNameRaw: "same", optionText: "" },
    { kind: "product_name", externalProductId: null, productNameRaw: null, optionText: "" },
  ]) it(`잘못된 식별 영역 조합 ${JSON.stringify(identity)}를 거절한다`, () => check("ListingConnectionIdentity", identity, false));
  for (const states of [["재확인필요"], ["연결됨", "재확인필요"], [], ["발견됨", "발견됨"]]) {
    it(`연결 필요 존재/고유 상태 조건 ${JSON.stringify(states)}를 검증한다`, () => check("ListingConnectionRow", { ...connectionRows[0], mappingStates: states }, false));
  }
  it("빈 옵션·빈 외부ID 원문을 NULL로 바꾸지 않고 별개 영역을 유지한다", () => {
    check("ListingConnectionIdentity", { kind: "external_product_id", externalProductId: "", productNameRaw: null, optionText: "" });
    check("ListingConnectionIdentity", { kind: "product_name", externalProductId: null, productNameRaw: "", optionText: "" });
    expect(groupFacts([listingFact({ externalId: "" }), listingFact({ externalId: null, name: "" })])).toHaveLength(2);
  });
});

describe("동일 snapshot의 목록·페이지·제품 뼈대 전체 수", () => {
  it("6개 저장행을3줄로 묶고2줄/1줄 페이지와 전체 수3을 일치시킨다", () => {
    check("ListingConnectionRowPage", connectionPage);
    check("ListingConnectionRowPage", connectionLastPage);
    check("ProductPage", connectionProductPage);
    const allRows = [...connectionPage.items, ...connectionLastPage.items];
    expect(new Set(allRows.map(row => row.id)).size).toBe(connectionSummary.totalCount);
    expect(allRows.reduce((sum, row) => sum + row.memberCount, 0)).toBe(6);
    expect(connectionPage.connectionSummary).toEqual(connectionLastPage.connectionSummary);
    expect(connectionProductPage.connectionSummary).toEqual(connectionPage.connectionSummary);
    expect(connectionPage.asOf).toBe(connectionPage.connectionSummary.asOf);
    expect(connectionLastPage.hasMore).toBe(connectionLastPage.nextCursor !== null);
  });
  it("제품 검색 결과0/표시 기간/페이지와 무관하게 seller 전체 요약을 보존한다", () => {
    check("ProductPage", { ...connectionProductPage, items: [] });
    expect(connectionProductPage.connectionSummary.totalCount).toBe(3);
    expect(contract.productFiltersAffectTotal).toBe(false);
    expect(contract.sharedSnapshot).toBe("summary_snapshot_token_with_same_asOf_total_and_rows");
    expect(api["x-work-read-contract"].newWriterRequired.listProducts).toEqual(["ProductPage.connectionSummary"]);
    check("ProductPage", legacyPage); // 구 응답의 생략은 미지원이며0으로 소급하지 않는다.
  });
  it("빈 전체 집합과 음수/안전 정수 초과 전체 수를 구별한다", () => {
    check("ListingConnectionRowPage", emptyConnectionPage);
    check("ListingConnectionSummary", { ...connectionSummary, totalCount: -1 }, false);
    check("ListingConnectionSummary", { ...connectionSummary, totalCount: Number.MAX_SAFE_INTEGER + 1 }, false);
    check("ListingConnectionSummary", { ...connectionSummary, snapshot: "" }, false);
    check("ListingConnectionRow", { ...connectionRows[0], memberCount: 0 }, false);
  });
  it("초안 입력과 읽기/그룹 쓰기의 별도 승인 경계를 기록한다", () => {
    expect(api["x-work-read-contract"].db).toMatchObject({ head: "1e42442fe28c33a9417a6bcff8cdd529c00542f5", observedState: "MERGED", mergeCommit: "ac2efdbad3a214260686272da5108018274114d1", review: "R111" });
    expect(api["x-work-read-contract"].planning).toMatchObject({ head: "e35fbd4f1cc63f3c91a637bc51e8b9c46f8a2256", observedState: "MERGED", mergeCommit: "bdd5e3b5d8e515d587f9dd90b45284e74168157f" });
    expect(contract.listingIdMeaning).toBe("sales_listings_id_storage_uuid");
  });
});

describe("R153 SCR-05 독립 snapshot·token 보존", () => {
  const retention = contract.snapshotRetention;
  it("최초 DB asOf·900초·비연장·만료 판별24시간을 SCR-05에 명시한다", () => {
    expect(retention).toEqual(connectionRetention);
    for (const description of [operation.parameters[2].description, api.components.schemas.ListingConnectionSummary.properties.snapshot.description, api.components.schemas.ListingConnectionRowPage.description]) {
      for (const term of ["최초 DB asOf", "900초", "expires_at+24시간", "410 CURSOR_EXPIRED", "400 INVALID_CURSOR"]) expect(description).toContain(term);
      expect(description).not.toMatch(/기존 보존 창|신규 TTL 없음/);
    }
    const homeDescription = api.components.parameters.HomeSnapshot.description;
    expect(homeDescription).toContain("SCR-05");
    expect(homeDescription).toContain("최초 DB asOf 시각만 공유");
    expect(homeDescription).toContain("만료·수명·판별 근거·정리는 독립");
  });
  // 공개 수치를 합성 시간표에 대입하는 인수 oracle이다. HTTP/DB 만료 시험이 아니다.
  function result(elapsedMs: number, issued = true, inScope = true) {
    if (!issued || !inScope) return retention.scopeMismatch;
    if (elapsedMs >= (retention.lifetimeSeconds + retention.tombstoneSecondsAfterExpiry) * 1000) return retention.unknownAfterTombstone;
    if (elapsedMs >= retention.lifetimeSeconds * 1000) return retention.knownExpired;
    return { status: 200 };
  }
  for (const scenario of connectionRetentionCases) it(scenario.name, () => {
    expect(result(scenario.elapsedMs, scenario.issued)).toEqual(scenario.expected);
  });
  for (const query of [{ snapshot: connectionSummary.snapshot }, { cursor: connectionPage.nextCursor }]) it(`${Object.keys(query)[0]}의 읽기·페이지·재생으로 수명을 연장하지 않는다`, () => {
    const parameter = query.snapshot ? operation.parameters[2] : api.components.parameters.Cursor;
    expect(ajv.compile(parameter.schema)(query.snapshot ?? query.cursor)).toBe(true);
    const initialAsOf = Date.parse(connectionSummary.asOf);
    for (const action of ["read", "page", "replay"] as const) {
      const extendsLifetime = { read: retention.extendsOnRead, page: retention.extendsOnPage, replay: retention.extendsOnReplay }[action];
      const lateRead = initialAsOf + 899_999;
      const basis = extendsLifetime ? lateRead : initialAsOf;
      expect(result(lateRead - basis)).toEqual({ status: 200 });
      expect(result(initialAsOf + 900_000 - basis)).toEqual({ status: 410, code: "CURSOR_EXPIRED" });
    }
  });
  it("최초 asOf가 같은 홈 응답에서도 별도 token·수명·판별 근거·정리를 명시한다", () => {
    check("HomeSummary", homeSummary);
    expect(homeSummary.asOf).toBe(homeSummary.connectionSummary.asOf);
    expect(homeSummary.snapshot).not.toBe(homeSummary.connectionSummary.snapshot);
    expect(retention.homeShared).toEqual(["initial_db_asOf"]);
    expect(retention.lifetimeIndependent).toBe(true);
    expect(retention.expirationEvidenceIndependent).toBe(true);
    expect(retention.cleanupIndependent).toBe(true);
    expect(result(900_000, true, false)).toEqual({ status: 400, code: "INVALID_CURSOR" });
  });
  it("R163의 상품 전용 정책 변경을 분리하고 기존 wire·다른 일반 cursor·공통400/410을 보존한다", () => {
    const before = JSON.parse(readFileSync(new URL("./fixtures/listing-connection-retention-baseline.json", import.meta.url), "utf8"));
    const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
    const withoutDescriptions = (value: unknown, parent?: string): unknown => Array.isArray(value) ? value.map(child => withoutDescriptions(child, parent)) : value && typeof value === "object"
      ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== "description" || parent === "properties").map(([key, child]) => [key, withoutDescriptions(child, key)])) : value;
    expect(withoutDescriptions({ description: "설명", properties: { description: { type: "string", description: "필드 설명" } } }))
      .toEqual({ properties: { description: { type: "string" } } });
    const prior = oldHome116();
    const compatible = projectHome116(api);
    expect(api["x-screen-operations"]["SCR-01"]).toContain("getSellerBusinessName");
    expect(api["x-screen-operations"]["SCR-01"]).toContain("updateSellerBusinessName");
    expect(api["x-screen-operations"]["SCR-01"].filter((name: string) => !["getSellerBusinessName", "updateSellerBusinessName", "getClaimManualMessage", "markClaimManualDelivered", "prepareBatchHandoffFile", "resolveBatchHandoffCancellation", "downloadBasicOrderFile", "listHomeProductDispatches", "openHomeVisit", "getAwayNotice", "confirmAwayNotice", "chooseDispatchWait", "advanceDispatchBatch", "getDispatchCommandResults", "syncOrder", "saveOrderTemplateValues", "markClaimResumeDelivered", "markClaimItemSentBack", "answerShipCheck", "refetchOrderRecipient", "getMappingLine", "confirmMappingLine", "getHomeMenuSummary"].includes(name))).toEqual(prior.screen);
    expect(compatible["x-home-filter-contract"]).toEqual(prior.homeContract);
    expect(api["x-home-filter-contract"].rowView).toEqual({ operation: "listHomeTasks", query: ["view", "q", "filter", "homeSnapshot", "cursor", "limit"], response: "HomeTaskRowPage", invalid: ["tasks_q", "rows_scope", "rows_category", "rows_productId", "rows_taskSelection"], invalidStatus: 400,
      oldProvider: "T277-119 이후 filter 생략은 전체로 처리하며 view·q 요청은 T277-132 구현 전까지 400으로 거절한다.", cursorScope: "seller·권한·snapshot·view·filter·정규화 q에 결합한다.", counts: "선택한 일과 검색 조건을 적용한 표시줄의 묶음별 처리 건수이며 미확인은 null이다." });
    compatible["x-screen-operations"]["SCR-01"] = compatible["x-screen-operations"]["SCR-01"].filter((name: string) => !["chooseDispatchWait", "advanceDispatchBatch"].includes(name));
    for (const screen of ["SCR-04", "SCR-05"]) compatible["x-screen-operations"][screen] = compatible["x-screen-operations"][screen].filter((name: string) => !["getDispatchCalendar", "previewDispatchCalendar", "saveDispatchCalendar", "previewDispatchSupplierChange", "saveDispatchSupplierChange", "chooseDispatchWait", "advanceDispatchBatch"].includes(name));
    delete compatible["x-work-read-contract"].listingConnectionRows.snapshotRetention;
    expect(compatible["x-product-list-snapshot-contract"]).toMatchObject({ review: "R163", lifetimeSeconds: 900, extendsOnRead: false,
      tombstoneSecondsAfterExpiry: 86400, independentFrom: ["home", "connection_rows"], frozen: ["product_membership", "ordering", "sort_keys", "display_period", "product_revenue", "asOf"] });
    delete compatible["x-product-list-snapshot-contract"];
    // T277-128의 별도 설정 경로와 명시적으로 바뀐 이름 계약을 제외하고 기존 R163 wire를 비교한다.
    delete compatible.paths["/batches/{batchId}/handoff-file"];
    delete compatible.paths["/batches/{batchId}/handoff-resolution"];
    delete compatible.components.schemas.BatchHandoffResolution;
    delete compatible.components.schemas.Batch.properties.manualHandoff;
    delete compatible.components.schemas.Batch.properties.deliveryPresentation;
    expect(api.components.schemas.Batch.properties.includedCount["x-db-source"]).toContain("DB §23.1·23.10");
    expect(api.components.schemas.Batch.properties.confirmedAt["x-db-source"]).toContain("실제 공급처에 전달된 줄");
    compatible.components.schemas.Batch.properties.includedCount["x-db-source"] = "po_lines COUNT(차수 freeze 목록)";
    expect(api.components.schemas.Batch.properties.deliveredAt["x-db-source"]).toBe("같은 유효 delivery_attempt 성공 사건의 서버 전달 시각. 재전송 실패 중에도 이전 전달 사실이 있으면 유지한다.");
    compatible.components.schemas.Batch.properties.deliveredAt["x-db-source"] = "같은 유효 delivery_attempt 성공 사건의 서버 전달 시각";
    compatible.components.schemas.Batch.properties.confirmedAt["x-db-source"] = "freeze 확인 대상의 명시적 발주 확인이 갖춰진 TRN-PO-11/13 전체 확인 전이 기록 시각. 부분 회신/송장/마지막 callback으로 대체 금지.";
    compatible.components.schemas.Batch.allOf = compatible.components.schemas.Batch.allOf.filter((entry: Record<string, unknown>) => !entry["x-handoff-history-guard"] && !entry["x-handoff-state-guard"] && !entry["x-handoff-failure-guard"]);
    delete compatible.components.schemas.Claim.properties.approvalGuidanceWithheld;
    delete compatible["x-manual-handoff-contract"];
    compatible.components.schemas.Exception.allOf = compatible.components.schemas.Exception.allOf.filter((entry: { if?: { properties?: { kind?: { enum?: string[] } } } }) => !entry.if?.properties?.kind?.enum?.includes("file_delivery_required"));
    compatible.paths["/batches/{batchId}/retry"].post["x-guard"] = compatible.paths["/batches/{batchId}/retry"].post["x-guard"].replace("받은 파일 취소 물음 중 PO-08은 409 INVALID_TRANSITION으로 거부한다. ", "");
    delete compatible.paths["/batches/{batchId}/basic-order-file"].get["x-screen-ids"];
    expect(api.paths["/batches/{batchId}/basic-order-file"].get["x-error-codes"]).toEqual({ "409": ["INVALID_TRANSITION", "FILE_NOT_READY"], "410": ["FILE_EXPIRED"] });
    expect(api.paths["/batches/{batchId}/delivered"].post["x-error-codes"]).toEqual({ "409": ["IDEMPOTENCY_KEY_REUSED", "INVALID_TRANSITION", "CLAIM_OPEN"], "410": ["FILE_EXPIRED"], "412": ["VERSION_CONFLICT"] });
    delete compatible.paths["/batches/{batchId}/basic-order-file"].get["x-error-codes"];
    compatible.paths["/batches/{batchId}/basic-order-file"].get.parameters = compatible.paths["/batches/{batchId}/basic-order-file"].get.parameters.filter((p: { name?: string }) => p.name !== "fileId");
    delete compatible.paths["/batches/{batchId}/delivered"].post["x-error-codes"];
    delete compatible.paths["/batches/{batchId}/delivered"].post["x-handoff-eligibility"];
    compatible.paths["/batches/{batchId}/delivered"].post["x-state-transitions"][0].condition = "같은 판매자·차수·동결 기본 파일의 다운로드 감사 기록";
    compatible.paths["/batches/{batchId}/delivered"].post.responses["200"].headers["Idempotency-Replayed"].schema = { type: "boolean" };
    compatible["x-screen-operations"]["SCR-06"] = compatible["x-screen-operations"]["SCR-06"].filter((name: string) => !["prepareBatchHandoffFile", "resolveBatchHandoffCancellation", "downloadBasicOrderFile"].includes(name));
    delete compatible.paths["/claims/{claimId}/manual-message"];
    delete compatible.paths["/claims/{claimId}/manual-delivered"];
    delete compatible.components.schemas.ClaimManualMessage;
    compatible["x-screen-operations"]["SCR-08"] = compatible["x-screen-operations"]["SCR-08"].filter((name: string) => !["getClaimManualMessage", "markClaimManualDelivered", "prepareBatchHandoffFile", "resolveBatchHandoffCancellation", "downloadBasicOrderFile"].includes(name));
    delete compatible.paths["/seller/business-name"];
    for (const path of ["/home/open", "/home/away-notice", "/home/away-notice/confirm"]) delete compatible.paths[path];
    delete compatible.components.schemas.AwayNotice;
    delete compatible.components.schemas.SellerBusinessName;
    delete compatible.components.schemas.SellerBusinessNameUpdate;
    compatible["x-screen-operations"]["SCR-01"] = compatible["x-screen-operations"]["SCR-01"].filter((name: string) => !["getSellerBusinessName", "updateSellerBusinessName", "getClaimManualMessage", "markClaimManualDelivered", "prepareBatchHandoffFile", "resolveBatchHandoffCancellation", "downloadBasicOrderFile", "openHomeVisit", "getAwayNotice", "confirmAwayNotice"].includes(name));
    compatible.components.schemas.TradeConnection.properties.otherSellerName.type = "string";
    delete compatible.components.schemas.TradeConnection.properties.otherSellerName.minLength;
    delete compatible.components.schemas.TradeConnection.properties.otherSellerName.maxLength;
    expect(api.components.schemas.PortalAccess.properties.sellerName).toMatchObject({ type: ["string", "null"], "x-db-source": "sellers.business_name(인증 뒤)" });
    expect(api.components.schemas.PortalBatch.properties.sellerName).toMatchObject({ type: ["string", "null"], "x-db-source": "인증된 seller_id → sellers.business_name" });
    compatible.components.schemas.PortalAccess.properties.sellerName.type = "string";
    compatible.components.schemas.PortalAccess.properties.sellerName["x-db-source"] = "sellers.name(인증 뒤)";
    compatible.components.schemas.PortalBatch.properties.sellerName.type = "string";
    compatible.components.schemas.PortalBatch.properties.sellerName["x-db-source"] = "인증된 seller_id → sellers.name";
    compatible.components.schemas.Problem.properties.code.enum = compatible.components.schemas.Problem.properties.code.enum.filter((code: string) => code !== "BUSINESS_NAME_REQUIRED");
    // R219은 양식 검사 인계 문구 두 줄만 확정했다. 이전 전체 계약 해시는 그 당시 문구로 투영해 유지하며 현재 규칙은 양식 계약 시험에서 검증한다.
    compatible["x-supplier-template-contract"].beOpenItems.splice(0, 2,
      "Excel 소문자 mm·내장 날짜 numFmt를 네 날짜 후보로 해석하는 정확한 규칙/대표 파일 인수는 BE 수렴 필요. API의 네 형식/기본 후보 정책을 추가 확정하지 않음.",
      "시트 이름 없는 inspect에서 사용자가 sheetIndex를 고르고 실제 workbook 순서/숨김 시트와 대응하는 절차를 BE/호출자 인수에서 확정. API가 첫 시트 자동선택 정책을 정하지 않음.");
    compatible["x-supplier-template-contract"].scenarios["SCN-FORM-03"] = "422 errors[] 문제 칸 모두·수정 뒤 새 요청 저장";
    for (const operation of [compatible.paths["/suppliers/{supplierId}/template"].put, compatible.paths["/suppliers/{supplierId}/template/preview"].post]) {
      delete operation.responses["413"]; delete operation["x-error-codes"]["413"];
    }
    // T277-137의 의도된 거래 계약 변경만 착수 전 판으로 투영해 기존 wire 동결 검사를 유지한다.
    const oldProblem = compatible.components.schemas.Problem;
    oldProblem.properties.code.enum = oldProblem.properties.code.enum.filter((code: string) => !["TRADE_INVITATION_SELF", "TRADE_ALREADY_CONNECTED", "PHOTO_PIXEL_LIMIT_EXCEEDED"].includes(code));
    compatible.components.responses.Error422.description = compatible.components.responses.Error422.description.replace(", PHOTO_PIXEL_LIMIT_EXCEEDED", "");
    delete oldProblem.properties.currentState;
    delete oldProblem.properties.currentStateDomain;
    oldProblem.allOf = oldProblem.allOf.filter((entry: { dependentRequired?: unknown; if?: { properties?: { code?: { const?: string } } } }) => !entry.dependentRequired && entry.if?.properties?.code?.const !== "INVALID_TRANSITION");
    delete compatible["x-dec-043-trade-draft"].replayChecks;
    compatible["x-dec-043-trade-draft"].idempotency = "최초 수락은 초대·인증 사용자·operation·key, 이후 거래 쓰기와 receipt는 거래 연결·인증 판매자·operation·key에 묶고 재생 전 현재 인가한다.";
    const tradeBefore = JSON.parse(readFileSync(new URL("./fixtures/trade-reply-before.json", import.meta.url), "utf8"));
    expect(tradeBefore.source).toBe("c5b1fd65");
    Object.assign(compatible.paths, tradeBefore.paths);
    Object.assign(compatible.components.schemas, tradeBefore.schemas);
    const confirmationBefore = JSON.parse(readFileSync(new URL("./fixtures/trade-operations-before.json", import.meta.url), "utf8"));
    expect(confirmationBefore.source).toBe("1daf67df");
    Object.assign(compatible.paths, confirmationBefore.paths);
    delete compatible.components.schemas.TradeOrderDetailLine["x-revision-visibility"];
    delete compatible.components.schemas.TradeOrderDetailLine.properties.revision;
    delete compatible.components.schemas.TradeOrderDetailLine.properties.ownReplyIds;
    delete compatible.components.schemas.TradeOrderDetailLine.properties.canConfirmNotShipped;
    compatible.components.schemas.TradeOrderDetailLine.required = compatible.components.schemas.TradeOrderDetailLine.required.filter((field: string) => !["revision", "ownReplyIds", "canConfirmNotShipped"].includes(field));
    for (const path of ["/trade-invitations/{invitationId}/reject", "/trade-connections/{connectionId}/orders/{orderId}/lines/{orderLineId}/unavailable", "/trade-connections/{connectionId}/orders/{orderId}/lines/{orderLineId}/can-ship", "/trade-connections/{connectionId}/replies/{replyId}"]) delete compatible.paths[path];
    for (const name of ["TradeOrderUnavailable", "TradeLineReplyReceipt", "TradeReplyReceipt", "TradeReplyView", "TradeHiddenTransitionProblem", "TradeVisibleTransitionProblem", "TradeConflictProblem", "TradeVersionConflict", "TradeInspectionPixelCount", "TradePhotoUploadProblem", "TradePhotoBytesProblem", "TradePhotoFormatProblem", "TradeInspectionWaitProblem"]) delete compatible.components.schemas[name];
    for (const name of Object.keys(compatible.components.responses)) if (name.startsWith("TradeDraftError")) delete compatible.components.responses[name];
    delete compatible.components.responses.TradeVersionError412;
    delete compatible.components.responses.TradePhotoUploadError422;
    delete compatible.components.responses.TradeInspectionWaitError503;
    compatible["x-screen-operations"]["SCR-07"] = compatible["x-screen-operations"]["SCR-07"].filter((name: string) => !["reportTradeOrderUnavailable", "correctTradeOrderCanShip", "listTradeClaims", "getTradeClaim", "replyTradeClaim", "getTradeReply", "uploadTradeFile"].includes(name));
    // T277-162의 신규 확인 경로와 오류·성공 schema는 별도 구조 시험에서 검증한다.
    delete compatible.paths["/trade-invitations/{invitationId}/verify"];
    delete compatible.components.schemas.TradeInvitationVerified;
    delete compatible.components.schemas.TradeInvitationProblem;
    delete compatible.components.schemas.TradeInvitationLookupProblem;
    delete compatible.components.responses.TradeInvitationError404;
    delete compatible.components.responses.TradeInvitationError410;
    delete compatible.components.responses.TradeInvitationError409;
    // T277-164의 File 변경은 별도 계약 시험으로 검증하고 이전 wire 해시는 이전 File로 대조한다.
    const fileBefore = JSON.parse(readFileSync(new URL("./fixtures/file-inspection-before.json", import.meta.url), "utf8"));
    expect(fileBefore.source).toBe("79534a680815b995617183e492546f5883414821");
    expect(compatible.components.schemas.File.properties.errors.anyOf[0].maxItems).toBe(100);
    compatible.components.schemas.File.properties.name = fileBefore.File.properties.name;
    compatible.components.schemas.File.properties.errors = fileBefore.File.properties.errors;
    compatible.components.schemas.File.allOf = fileBefore.File.allOf;
    delete compatible.components.schemas.FileInspectionError;
    // 송장 엑셀 확정의 행별 오류 개정은 별도 회귀 시험에서 검증하고 이전 wire 해시는 당시 계약으로 대조한다.
    delete compatible.components.schemas.TradeTrackingImportConflictProblem;
    // T277-166의 명시적 상세 확장만 분리하고 나머지 이전 계약의 해시는 유지한다.
    delete compatible.paths["/claims/{claimId}"].get["x-buyer-trade-inspection"];
    compatible.paths["/claims/{claimId}"].get.parameters = compatible.paths["/claims/{claimId}"].get.parameters.filter((p: { name?: string }) => p.name !== "includeTradeInspectionReplies");
    delete compatible.paths["/files/{fileId}/content"].get["x-buyer-trade-photo-authorization"];
    delete compatible.paths["/files/{fileId}"].get["x-buyer-trade-photo-visibility"];
    delete compatible.components.schemas.Claim.properties.tradeInspectionReplies;
    delete compatible.components.schemas.BuyerTradeInspectionReply;
    // T277-167의 거래 파일 이름과 검수 결과 원천은 별도 계약 시험으로 검증한다.
    compatible.components.schemas.TradeFile.properties.name = { type: "string" };
    delete compatible.components.schemas.TradeFile.allOf;
    compatible.components.schemas.Claim.properties.inspection["x-db-source"] = "supplier_replies.result";
    // T277-337의 접수 시각과 회신 원천은 별도 계약 시험에서 확인한다. 과거 해시는 당시 필드로 대조한다.
    const claim = compatible.components.schemas.Claim.properties;
    claim.occurredAt = { type: "string", format: "date-time", "x-db-source": "claims.external_created_at(없으면 observed_at + 출처 표시 필요 KG-06)", "x-db-status": "수렴 필요" };
    claim.supplierResponse["x-db-source"] = "supplier_replies.result/reason";
    claim.supplierRespondedAt["x-db-source"] = "supplier_replies.occurred_at/recorded_at 구별";
    compatible.components.schemas.ClaimSnapshot.properties.occurredAt = { type: "string", format: "date-time" };
    // R319/R324의 신규 읽기만 분리해 기존 API의 동일 해시를 계속 검증한다.
    delete compatible.paths["/home/products/{productId}/dispatches"];
    compatible["x-screen-operations"]["SCR-01"] = compatible["x-screen-operations"]["SCR-01"].filter((name: string) => name !== "listHomeProductDispatches");
    delete compatible.components.schemas.HomeProductDispatches;
    delete compatible.components.schemas.HomeProductDispatchRow;
    // T277-151의 빼기 변경과 결과 초안만 분리한다. 현재 계약은 별도 schema 시험으로 검증한다.
    const dispatchBefore = JSON.parse(readFileSync(new URL("./fixtures/dispatch-confirmation-before.json", import.meta.url), "utf8"));
    expect(dispatchBefore.source).toBe("2505c33ca4971a670e04211eba1836b04ae7503b");
    Object.assign(compatible.paths, dispatchBefore.paths);
    expect(dispatchBefore.retrySource).toBe("3c834f7260d6a57b5b5102ced7edc4ad150ca7ff");
    compatible.paths["/batches/{batchId}/retry"] = dispatchBefore.retry;
    compatible.paths["/batches/{batchId}/retry"].post["x-guard"] = compatible.paths["/batches/{batchId}/retry"].post["x-guard"].replace("받은 파일 취소 물음 중 PO-08은 409 INVALID_TRANSITION으로 거부한다. ", "");
    compatible.components.schemas.Batch.allOf = compatible.components.schemas.Batch.allOf.filter((entry: Record<string, unknown>) => !entry["x-handoff-r354-guard"]);
    delete compatible.paths["/commands/{commandId}/dispatch-results"];
    for (const screen of ["SCR-01", "SCR-06"]) compatible["x-screen-operations"][screen] = compatible["x-screen-operations"][screen].filter((name: string) => name !== "getDispatchCommandResults");
    for (const name of ["DispatchRetryRequest", "DispatchBatchRequest", "DispatchBatchesRequest", "BatchRemoveResult", "BatchRemoveConflict", "DispatchBatchResult", "DispatchNothingResult", "DispatchPendingResult", "DispatchFailedResult", "DispatchReadyForFileResult", "DispatchSentResult", "DispatchAlreadySentResult", "DispatchIncreasedResult", "DispatchRecheckFailedResult", "DispatchUnknownResult", "DispatchCommandResults"]) delete compatible.components.schemas[name];
    delete compatible.components.responses.BatchRemoveConflict409;
    delete compatible["x-dispatch-event-recording-contract"];
    delete compatible["x-dispatch-confirmation-contract"];
    // T277-153의 재고·공급 계약만 착수 전 기준으로 되돌려 나머지 wire 동결을 대조한다.
    const stockSupplyBefore = JSON.parse(readFileSync(new URL("./fixtures/stock-supply-before.json", import.meta.url), "utf8"));
    expect(stockSupplyBefore.source).toBe("1a9edc788322a158c3e35cf23f4d2c32d2b062d5");
    for (const path of Object.keys(compatible.paths)) {
      if ((path.startsWith("/sales-options/{optionId}/inventory") || path.startsWith("/trade-connections/{connectionId}/supply-products")) && !(path in stockSupplyBefore.paths)) delete compatible.paths[path];
    }
    delete compatible.paths["/trade-connections/{connectionId}/order-lines/{orderLineId}/not-shipped"];
    Object.assign(compatible.paths, stockSupplyBefore.paths);
    Object.assign(compatible.components.schemas, stockSupplyBefore.schemas);
    for (const name of ["InventoryValidationProblem", "InventoryCommandConflict", "TradeSupplyReconfirmation", "TradeSupplyCountChangedProblem", "TradeSupplyTransitionProblem", "TradeSupplyPriceOffer", "TradeSupplyPriceProposal", "TradeSupplyMultiplierPreview", "TradeSupplyMultiplierUpdate", "InventoryReplenishmentCreate", "InventoryReplenishmentUpdate", "InventoryReplenishment", "InventoryReplenishmentPage"]) delete compatible.components.schemas[name];
    // T277-146의 자체 출고 할 일과 취소 물음의 답만 분리한다. 현재 계약은 self-ship-task.contract.test.ts가 검증한다.
    delete compatible["x-self-ship-task-contract"];
    for (const name of ["Exception", "Batch"]) {
      const clauses = compatible.components.schemas[name].allOf as Record<string, unknown>[];
      expect(clauses.filter(entry => entry["x-self-ship-guard"])).toHaveLength(1);
      compatible.components.schemas[name].allOf = clauses.filter(entry => !entry["x-self-ship-guard"]);
    }
    const supplierFacts = compatible.paths["/claims/{claimId}/supplier-facts"].post;
    delete supplierFacts["x-fact-transition-cases"];
    delete supplierFacts["x-cancel-answer-guards"];
    supplierFacts["x-state-transitions"] = supplierFacts["x-state-transitions"].filter((row: { id: string }) => !["TRN-CAN-29", "TRN-ORD-14", "TRN-ORD-15", "TRN-ORD-28", "TRN-ORD-31"].includes(row.id));
    expect(supplierFacts["x-state-transitions"][0]).toEqual({ id: "TRN-CAN-07", behavior: "BEH-CANCEL", from: "판매자확인필요", to: "판매처처리가능", condition: "판매처 취소 완료 전의 중지함. 확인 방법 메모. 자체 출고는 판매자가 직접 답하므로 메모 없음" });
    supplierFacts["x-state-transitions"][0].condition = "확인 방법 메모";
    // DEC-051에서 의도적으로 바꾼 부분만 이전 판으로 돌려 기존 계약 해시를 대조한다.
    delete compatible["x-purchase-order-line-number-contract"];
    delete compatible.components.schemas.OrderItem.properties.purchaseOrderLineNumber;
    delete compatible.components.schemas.OrderItem.properties.matchedPurchaseOrderLineNumber;
    delete compatible.components.schemas.ImportRowValues.properties.purchaseOrderLineNumber;
    delete compatible.paths["/orders/{orderItemId}/tracking"].put.requestBody.content["application/json"].schema.properties.purchaseOrderLineNumber;
    for (const name of ["PurchaseOrderLineNumber", "PurchaseOrderLineNumberInput"]) delete compatible.components.schemas[name];
    const search = compatible["x-work-read-contract"].search;
    search.orderFields = search.orderFields.filter((field: string) => field !== "current_purchase_order_line_number" && field !== "previous_purchase_order_line_number");
    delete search.orderMatch;
    // 상품 발주 설정은 선택 저장과 공급처별 가격을 새 경로에만 추가한다.
    const orderSettingsOperations = [
      "getProductOrderSettings", "listProductDispatchSupplierCandidates", "previewProductDispatchSupplierChange",
      "saveProductDispatchSupplierChange", "previewProductDispatchSchedule", "saveProductDispatchSchedule",
      "saveProductOrderOptionDetails", "getSupplierOptionSupplyCost", "updateSupplierOptionSupplyCost",
    ];
    for (const screen of ["SCR-05", "SCR-13"]) {
      compatible["x-screen-operations"][screen] = compatible["x-screen-operations"][screen].filter((name: string) => !orderSettingsOperations.includes(name));
    }
    for (const path of Object.keys(compatible.paths)) {
      if (path.startsWith("/products/{productId}/order-settings") || path === "/sales-options/{salesOptionId}/supply-cost/{supplierId}") delete compatible.paths[path];
    }
    for (const name of Object.keys(compatible.components.schemas)) {
      if (name.startsWith("ProductOrderSettings")) delete compatible.components.schemas[name];
    }
    delete compatible.components.responses.ProductOrderSettingsConflict409;
    delete compatible["x-product-order-settings-contract"];
    if (compatible["x-quantity-unit-contract"]) {
      const quantity = compatible["x-quantity-unit-contract"];
      quantity.fields = quantity.fields.filter((row: { at: string[] }) => !row.at.includes("ProductOrderSettingsCost.partnerQuantityMultiplier"));
    }
    compatible.info.version = "0.1.0-draft.13";
    expect(before.sourceCommit).toBe("a9aed1dd995363e8c2081285a4533387159f54f6");
    // DEC-043은 포털 경로 제거와 거래 경로 추가를 포함한다. 기존 R163·DEC-043 기준 해시는 이력으로 보존한다. T277-105는 송금·전환 공개 계약과 정책 메타데이터를 추가한다.
    expect(digest(withoutDescriptions(compatible))).toBe(before.t277105ContractWithoutDescriptions);
    expect(digest(api.components.parameters.Cursor)).toBe(before.cursor);
    for (const status of ["400", "410"]) expect(digest(api.components.responses[`Error${status}`])).toBe(before[`error${status}`]);
  });
});
