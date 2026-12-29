import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { errorStatus } from "@sellerorder/contracts";
import { ApiError, problemResponse } from "../src/problem.ts";

// 실제 OpenAPI를 검증한다. HTTP/DB/파일 writer·소비자 화면 실행을 대신하지 않는다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const document = readFileSync(new URL("../../../docs/contracts/API.md", import.meta.url), "utf8");
const root = "https://sellerorder.invalid/contract-test";
const ajv = new Ajv2020({ strict: false, allErrors: true, coerceTypes: false, useDefaults: false, removeAdditional: false });
const addFormats = createRequire(import.meta.url)("ajv-formats") as FormatsPlugin;
addFormats(ajv);
ajv.addFormat("binary", true); // multipart의 존재/문자열만 검증하며 실제 형식 검사는 BE 인수다.
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
const pointer = (value: string) => value.replaceAll("~", "~0").replaceAll("/", "~1");
function at(path: string) {
  return path.slice(2).split("/").reduce((node, key) => node[key.replaceAll("~1", "/").replaceAll("~0", "~")], api);
}
function check(path: string, value: unknown, expected = true) {
  const validate = ajv.compile({ $ref: root + path });
  expect(validate(value), JSON.stringify(validate.errors)).toBe(expected);
}
const schema = (name: string) => `#/components/schemas/${name}`;
const methods = [
  ["/suppliers/{supplierId}/template", "get", "getSupplierTemplate"],
  ["/suppliers/{supplierId}/template", "put", "saveSupplierTemplate"],
  ["/suppliers/{supplierId}/template/inspect", "post", "inspectSupplierTemplate"],
  ["/suppliers/{supplierId}/template/preview", "post", "previewSupplierTemplate"],
  ["/sales-options/{salesOptionId}/supplier-item-names/{supplierId}", "get", "getSupplierItemName"],
  ["/sales-options/{salesOptionId}/supplier-item-names/{supplierId}", "put", "saveSupplierItemName"],
] as const;
const contract = api["x-supplier-template-contract"];

describe("R98 공급처 양식 신규6개 operation 계약", () => {
  for (const [path, method, operationId] of methods) {
    const op = api.paths[path][method];
    const operationPath = `#/paths/${pointer(path)}/${method}`;
    const successPath = `${operationPath}/responses/200/content/application~1json/schema`;
    const success = op.responses["200"].content["application/json"].example;

    it(`${operationId}의 안정 ID·대표 권한·성공 헤더·판 헤더를 검증한다`, () => {
      expect(op.operationId).toBe(operationId);
      expect(op["x-fr-ids"]).toContain("FR-005");
      expect(op.security).toEqual([{ SellerSession: [], ...(method === "get" ? {} : { SellerCsrf: [] }) }]);
      const refs = op.parameters.map((parameter: { $ref?: string }) => parameter.$ref).filter(Boolean);
      for (const header of ["IdempotencyKey", "ExpectedRevision"]) {
        if (op["x-state-changing"]) expect(refs).toContain(`#/components/parameters/${header}`);
        else expect(refs).not.toContain(`#/components/parameters/${header}`);
      }
      check(`${operationPath}/responses/200/headers/Cache-Control/schema`, "no-store");
      check(`${operationPath}/responses/200/headers/X-Request-ID/schema`, "synthetic-trace");
      if (op["x-state-changing"]) {
        expect(op["x-cas-root"]).toBe(operationId === "saveSupplierTemplate" ? "supplier" : "salesOption");
        check(`${operationPath}/responses/200/headers/Idempotency-Replayed/schema`, false);
        expect(op.responses["412"]).toBeDefined();
        expect(op.responses["428"]).toBeDefined();
      }
      expect(document).toContain(`| ${operationId} |`);
    });

    it(`${operationId}의 완전한 성공 예시·필수값 누락·추가 필드를 검증한다`, () => {
      check(successPath, success);
      const approved = at(op.responses["200"].content["application/json"].schema.$ref);
      for (const field of approved.required) {
        const missing = structuredClone(success);
        delete missing[field];
        check(successPath, missing, false);
      }
      check(successPath, { ...success, sellerId: "임의 seller" }, false);
      check(successPath, null, false);
    });

    if (op.requestBody) {
      const media = Object.keys(op.requestBody.content)[0]!;
      const body = op.requestBody.content[media];
      const requestPath = `${operationPath}/requestBody/content/${pointer(media)}/schema`;
      it(`${operationId}의 실제 요청 예시·모든 필수 필드·추가 필드 거부를 검증한다`, () => {
        check(requestPath, body.example);
        const approved = body.schema.$ref ? at(body.schema.$ref) : body.schema;
        for (const field of approved.required) {
          const missing = structuredClone(body.example);
          delete missing[field];
          check(requestPath, missing, false);
        }
        check(requestPath, { ...body.example, sellerId: "임의 seller" }, false);
        check(requestPath, null, false);
      });
    }

    for (const [status, codes] of Object.entries(op["x-error-codes"]) as [string, (keyof typeof errorStatus)[]][]) {
      for (const code of codes) {
        it(`${operationId}의 ${status}/${code}가 실제 공통 오류 payload와 일치한다`, async () => {
          expect(errorStatus[code]).toBe(Number(status));
          const options = code === "ACCOUNT_CLOSURE_PENDING"
            ? { accountClosure: { state: "waiting" as const, acceptedAt: "2026-12-15T00:00:00Z", purgeDueAt: "2027-01-14T00:00:00Z" } }
            : code === "VALIDATION_FAILED"
              ? { errors: [{ path: "/definition/columns/0/binding", code: "REQUIRED_BINDING_MISSING", message: "칸 연결을 확인해 주세요" }] }
              : {};
          const response = problemResponse(new ApiError(code, options), "synthetic-trace");
          expect(response.status).toBe(Number(status));
          expect(response.headers.get("content-type")).toContain("application/problem+json");
          const definition = op.responses[status];
          const resolved = definition.$ref ? at(definition.$ref) : definition;
          const responseSchema = resolved.content["application/problem+json"].schema;
          const validation = ajv.compile({ ...responseSchema, components: api.components });
          const payload = await response.json();
          expect(validation(payload), JSON.stringify(validation.errors)).toBe(true);
          expect(payload).toMatchObject({ status: Number(status), code, traceId: "synthetic-trace" });
        });
      }
    }
  }

  it("쓰기 공통 헤더의 안전 정수·UUID 형식과 잘못된 입력을 검증한다", () => {
    for (const value of ["0", "9007199254740991"]) check("#/components/parameters/ExpectedRevision/schema", value);
    for (const value of ["00", "-1", "1.0", '"1"', "9007199254740992"]) check("#/components/parameters/ExpectedRevision/schema", value, false);
    check("#/components/parameters/IdempotencyKey/schema", "12345678-1234-4234-8234-123456789abc");
    check("#/components/parameters/IdempotencyKey/schema", "임의 키", false);
  });

  it("확정되지 않은 저장·required+blank·빈 고정값·미지원 날짜 형식을 거부한다", () => {
    const saved = api.paths["/suppliers/{supplierId}/template"].put.requestBody.content["application/json"].example;
    check(schema("SupplierTemplateSaveRequest"), { ...saved, confirmed: false }, false);
    for (const patch of [
      { binding: "blank", required: true },
      { binding: "constant", constantValue: "\t\n" },
      { binding: "purchase_order_date", dateDisplay: "yyyy-MM-dd HH:mm" },
    ]) {
      const value = structuredClone(saved);
      Object.assign(value.definition.columns[0], patch);
      check(schema("SupplierTemplateSaveRequest"), value, false);
    }
  });

  it("필수 연결 오류 목록은 비어 있지 않은 errors와 위치/코드를 요구한다", () => {
    const path = "#/paths/~1suppliers~1{supplierId}~1template/put/responses/422/content/application~1problem+json/schema";
    const example = api.paths["/suppliers/{supplierId}/template"].put.responses["422"].content["application/problem+json"].example;
    check(path, example);
    check(path, { ...example, errors: [] }, false);
    check(path, { ...example, errors: [{ path: "/definition/columns/0/binding" }] }, false);
  });

  it("preview는 합성 한 줄·문자열 셀이며 실제 주문/원본 슬롯을 수용하지 않는다", () => {
    const example = api.paths["/suppliers/{supplierId}/template/preview"].post.responses["200"].content["application/json"].example;
    check(schema("SupplierTemplatePreview"), example);
    check(schema("SupplierTemplatePreview"), { ...example, synthetic: false }, false);
    check(schema("SupplierTemplatePreview"), { ...example, rowCount: 2 }, false);
    check(schema("SupplierTemplatePreview"), { ...example, orderItemId: "실제 주문" }, false);
    const numeric = structuredClone(example);
    numeric.cells[0].value = 123;
    check(schema("SupplierTemplatePreview"), numeric, false);
  });
});

describe("R98 제외 enum·구조화 목록·기획68 수용 사례", () => {
  const line = api.components.schemas.BatchLine.examples[0];
  const excluded = api.components.schemas.BatchLine.examples[1];
  const expected = ["CLAIM_OPEN", "ORDER_CANCELED", "MAPPING_INCOMPLETE", "PREFLIGHT_FAILED", "EXCHANGE_DUPLICATE_SUSPECTED", "TEMPLATE_REQUIRED_EMPTY", "SHIP_CHECK_REQUIRED", "RECIPIENT_UNAVAILABLE", "QUANTITY_UNKNOWN"];
  it.each(expected)("기존/신규 공개 제외 코드 %s를 수용한다", reason => {
    check(schema("BatchLine"), reason === "TEMPLATE_REQUIRED_EMPTY" ? excluded : { ...line, included: false, exclusionReason: reason });
  });
  it("표시 문장/미등록 코드를 생산 enum으로 받지 않고 신규 누락 목록은 필수다", () => {
    for (const reason of ["양식 필수 칸 비어 있음: 낱개 수량", "UNKNOWN_REASON"]) check(schema("BatchLine"), { ...line, included: false, exclusionReason: reason }, false);
    check(schema("BatchLine"), { ...excluded, templateMissingColumns: [] }, false);
    const noColumns = structuredClone(excluded);
    delete noColumns.templateMissingColumns;
    check(schema("BatchLine"), noColumns, false);
    check(schema("BatchLine"), { ...excluded, included: true }, false);
    check(schema("BatchLine"), { ...excluded, exclusionReason: "MAPPING_INCOMPLETE" }, false);
    for (const field of api.components.schemas.TemplateMissingColumn.required) {
      const value = structuredClone(excluded);
      delete value.templateMissingColumns[0][field];
      check(schema("BatchLine"), value, false);
    }
  });
  it("실제 소비자 전환 전 새 enum 발행을 막고 알 수 없는 사유의 자동 재처리를 금지한다", () => {
    expect(contract.consumerGate.emissionEnabled).toBe(false);
    expect(contract.consumerGate.requiredChecks.join(" ")).toContain("알 수 없는 제외 사유");
    expect(contract.consumerGate.requiredChecks.join(" ")).toContain("자동 포함/해제/재전송하지 않음");
    expect(contract.reasonPresentation.unknown).toBe("알 수 없는 제외 사유");
  });
  for (const mode of ["required", "optional", "unused"]) {
    it(`구성0개·${mode}는 매칭 필요로만 제외하고 빈칸/수량0/묶음 사유로 보내지 않는다`, () => {
      const sample = contract.generationCases.find((entry: { name: string }) => entry.name === `zero_${mode}`);
      expect(sample.componentCount).toBe(0);
      expect(sample.unitColumn).toBe(mode);
      for (const value of sample.lines) check(schema("BatchLine"), value);
      expect(sample.lines[0]).toMatchObject({ included: false, exclusionReason: "MAPPING_INCOMPLETE", templateMissingColumns: [] });
      expect(sample.lines[0].exclusionReason).not.toBe("TEMPLATE_REQUIRED_EMPTY");
      expect(sample.unitQuantityText).toBeNull();
      expect(sample.displayReason).toBe("상품 매칭 필요");
      expect(sample.displayReason).not.toContain("묶음");
      expect(sample.renderedOrderItemIds).not.toContain("zero-component");
      expect(sample.renderedOrderItemIds).toContain("valid-rest");
      expect(sample.lines[1].included).toBe(true);
    });
  }
  it("정확히1개는 곱한 문자값·복수 선택은 빈칸·복수 필수는 해당 주문만 제외한다", () => {
    const cases = contract.generationCases;
    const single = cases.find((entry: { name: string }) => entry.name === "single_required");
    expect(single.unitQuantityText).toBe("6");
    expect(single.orderQuantity * single.componentUnits).toBe(6);
    const optional = cases.find((entry: { name: string }) => entry.name === "multiple_optional");
    expect(optional.unitQuantityText).toBe("");
    expect(optional.renderedOrderItemIds).toEqual(["order-example", "valid-rest"]);
    const required = cases.find((entry: { name: string }) => entry.name === "multiple_required");
    check(schema("BatchLine"), required.lines[0]);
    expect(required.lines[0].exclusionReason).toBe("TEMPLATE_REQUIRED_EMPTY");
    expect(required.lines[0].templateMissingColumns[0]).toMatchObject({ binding: "unit_quantity", header: "낱개 수량" });
    expect(required.renderedOrderItemIds).toEqual(["valid-rest"]);
    expect(required.lines[1].included).toBe(true);
    expect(required.displayReason).toContain("묶음 상품");
    const all = cases.find((entry: { name: string }) => entry.name === "all_required_missing");
    expect(all.renderedOrderItemIds).toEqual([]);
    expect(all.fileGenerated).toBe(false);
    expect(all.sent).toBe(false);
  });
  it("빈 원 머리글은 위치로 표시하므로 추가 DTO 필드 없이 누락 칸을 찾을 수 있다", () => {
    const value = structuredClone(excluded);
    value.templateMissingColumns[0].header = "";
    check(schema("BatchLine"), value);
    expect(value.templateMissingColumns[0].position).toBe(1);
    expect(contract.reasonPresentation.emptyHeaderFallback).toBe("열 {position}");
  });
  it("예전 파일만 있으면 새 기본 열 snapshot으로 내려받고 과거 자산/카카오 공유는 쓰지 않는다", () => {
    const sample = contract.legacyTemplateCase;
    expect(sample.currentVersion).toBeNull();
    expect(sample.legacyTemplateFileId).toBeTruthy();
    check(schema("BatchTemplateSelection"), sample.templateSelection);
    expect(sample.templateSelection).toMatchObject({ source: "default", templateVersionId: null, templateRevision: null, ruleFormatVersion: null });
    expect(sample.templateSelection.snapshotId).not.toBe(sample.legacyTemplateFileId);
    expect(sample).toMatchObject({ defaultDownloadAllowed: true, legacyAssetReused: false, kakaoExcelAllowed: false, noticeCopy: "예전 양식 안내" });
    check(schema("BatchTemplateSelection"), { ...sample.templateSelection, templateVersionId: sample.legacyTemplateFileId }, false);
    check(schema("BatchTemplateSelection"), { ...sample.templateSelection, snapshotId: null }, false);
  });
});

describe("T277-357 발주서 줄의 제외 사유", () => {
  const line = api.components.schemas.BatchLine.examples[0];
  const field = api.components.schemas.BatchLine.properties.exclusionReason;
  const additions = field["x-t277-357-exclusion-reasons"];
  const cases = [
    ["RECHECK_FAILED", "재조회 실패", "판매처에서 확인하지 못해 보내지 않음"],
    ["MARKETPLACE_SHIPPED", "판매처에서 이미 발송됨", "판매처에서 이미 발송되어 보내지 않음"],
    ["SUPPLY_CONNECTION_REMOVED", "거래처 상품 연결 끊김", "거래처 상품 연결이 끊겨 보내지 않음"],
    ["SUPPLY_PRODUCT_CHANGED", "거래처 상품 바뀜", "거래처 상품이 바뀌어 보내지 않음"],
    ["SUPPLY_OUT_OF_STOCK", "거래처 품절", "거래처 상품이 품절이라 보내지 않음"],
  ] as const;
  const section = (value: string, start: string, end: string) => value.slice(value.indexOf(start), value.indexOf(end));
  const publicTable = section(document, "### 제외 코드·구조화 목록·소비자 호환", "### 기획68의 주문별 처리");
  const db = readFileSync(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
  const dbTable = section(db, "### 16.3.1 제외의 저장 사유와 공개 까닭", "**한 줄에 제외는 하나다(R506).**");
  const copy = readFileSync(new URL("../../../docs/COPY.md", import.meta.url), "utf8");
  const labels = copy.split("\n").find(row => row.startsWith("| 빠진 까닭 |"))?.split("|")[3]?.trim().split(" · ");

  it("기존 제외 코드 아홉 개와 새 다섯 개만 허용하고 소비자 검증 전에는 null을 유지한다", () => {
    const codes = cases.map(([code]) => code);
    expect(field.anyOf[0].enum).toEqual([
      "CLAIM_OPEN", "ORDER_CANCELED", "MAPPING_INCOMPLETE", "PREFLIGHT_FAILED", "EXCHANGE_DUPLICATE_SUSPECTED", "TEMPLATE_REQUIRED_EMPTY",
      "SHIP_CHECK_REQUIRED", "RECIPIENT_UNAVAILABLE", "QUANTITY_UNKNOWN", ...codes,
    ]);
    expect(Object.keys(additions.reasons)).toEqual(codes);
    expect(additions.emissionEnabled).toBe(false);
    expect(additions.beforeConsumerVerification).toEqual({ included: false, exclusionReason: null, templateMissingColumns: [] });
    check(schema("BatchLine"), { ...line, ...additions.beforeConsumerVerification });
  });

  it.each(cases)("%s는 DB 저장값과 COPY 문구에 대응하는 제외 줄에서만 허용된다", (code, storedReason, label) => {
    const dbRow = dbTable.split("\n").find(row => row.startsWith(`| \`${storedReason}\` |`));
    expect(dbRow?.split("|").slice(2, 4).map(cell => cell.trim())).toContain(`\`${code}\``);
    expect(labels).toContain(label);
    const entry = additions.reasons[code];
    expect(entry).toEqual({ storedReason, meaning: expect.stringMatching(/제외$/), label });
    expect(publicTable).toContain(`| ${code} | ${entry.meaning}. 저장값 \`${storedReason}\`. 화면 글 “${label}” |`);
    check(schema("BatchLine"), { ...line, included: false, exclusionReason: code });
    check(schema("BatchLine"), { ...line, included: true, exclusionReason: code }, false);
    check(schema("BatchLine"), { ...line, included: false, exclusionReason: storedReason }, false);
    check(schema("BatchLine"), { ...line, included: false, exclusionReason: label }, false);
  });
});

describe("R98 일반 업로드·오류 매핑·BE 인수 경계", () => {
  for (const path of ["/files", "/runner/files"]) {
    it(`${path}의 enum 밖 목적422와 실제 파일 형식415를 구별한다`, async () => {
      const op = api.paths[path].post;
      const requestPath = `#/paths/${pointer(path)}/post/requestBody/content/multipart~1form-data/schema`;
      check(requestPath, { purpose: "supplier_template", targetId: "supplier-example", file: "합성 파일" }, false);
      expect(op["x-request-validation"].purposeOutsideEnum).toEqual({ status: 422, code: "VALIDATION_FAILED", path: "/purpose" });
      expect(op["x-request-validation"].actualFileType).toEqual({ status: 415, code: "FILE_TYPE_UNSUPPORTED" });
      expect(op["x-error-codes"]["422"]).toContain("VALIDATION_FAILED");
      expect(op["x-error-codes"]["415"]).toContain("FILE_TYPE_UNSUPPORTED");
      const failure = op.responses["422"].content["application/problem+json"].example;
      const failurePath = `#/paths/${pointer(path)}/post/responses/422/content/application~1problem+json/schema`;
      check(failurePath, failure);
      check(failurePath, { ...failure, errors: [] }, false);
      const missingErrors = structuredClone(failure);
      delete missingErrors.errors;
      check(failurePath, missingErrors, false);
      expect(failure.errors[0].path).toBe("/purpose");
      const actual415 = problemResponse(new ApiError("FILE_TYPE_UNSUPPORTED"), "synthetic-trace");
      expect(actual415.status).toBe(415);
      check(schema("Problem"), await actual415.json());
      const success = ajv.compile({ $ref: `${root}#/paths/${pointer(path)}/post/responses/201/content/application~1json/schema` });
      const file = { id: "file-example", purpose: "inspection_photo", state: "검사중", name: "검수 사진", mediaType: null, sizeBytes: null, sha256: "a".repeat(64), expiresAt: null, errors: null };
      expect(success(file), JSON.stringify(success.errors)).toBe(true);
      expect(success({ ...file, purpose: "supplier_template" })).toBe(false);
    });
  }
  it("GET 미리보기409/410/412와 혼합/실효 공급처 조건별 승인 매핑을 보존한다", () => {
    const op = api.paths["/batches/{batchId}/preview"].get;
    for (const [status, code] of [["409", "FILE_NOT_READY"], ["410", "FILE_EXPIRED"], ["412", "VERSION_CONFLICT"]]) expect(op["x-error-codes"][status!]).toContain(code);
    expect(api["x-r98-review"].batchPreviewGet.addedStatuses).toEqual([409, 410, 412]);
    expect(contract.dbErrorMapping.stableDiagnosticsAvailable).toBe(false);
    expect(contract.dbErrorMapping.selector).toContain("SQLSTATE 전체/자연어 message만으로 원인 추정 금지");
    for (const condition of contract.dbErrorMapping.conditions) {
      expect(condition).toMatchObject({ observedSqlState: "23514", status: 409, code: "PREFLIGHT_FAILED" });
      for (const operationId of condition.operations) {
        if (operationId === "prepareBatchShare") {
          expect(api.paths["/batches/{batchId}/share"]).toBeUndefined();
          continue; // DEC-043에서 해당 경로를 제거했다.
        }
        const operation = Object.values(api.paths).flatMap(path => Object.values(path as object)).find((value: { operationId?: string }) => value.operationId === operationId);
        expect(operation).toBeDefined();
        expect(operation).toMatchObject({
          responses: { "409": expect.any(Object) },
          "x-error-codes": { "409": expect.arrayContaining(["PREFLIGHT_FAILED"]) },
        });
      }
    }
    expect(contract.dbErrorMapping.tenantBoundary).toContain("교차 tenant404");
  });
  it("기획 병합판/DB 정책 수렴과 최종 V2·소비자·파서 인수 미결을 구분한다", () => {
    expect(contract.currentPlanning.pr).toContain("/pull/68");
    expect(contract.currentPlanning).toMatchObject({ observedState: "MERGED", mergeConfirmed: true, mergeCommit: "c26897c4dfae8e1be89835d0c1c1f374274db8c3" });
    expect(contract.db.currentConvergence.checkedHead).toBe("65ec764ca71b8a5aff853b05d46066a340a5f5e9");
    expect(contract.db.currentConvergence.differences).toEqual([]);
    expect(contract.db.currentConvergence.changedFunctionBodies).toEqual(["so_template_snapshot_guard", "so_create_batch_template_snapshot"]);
    expect(contract.db.currentConvergence.pg17Evidence).toMatchObject({ commands: 16, allExitZero: true, templateMutations: "13/13" });
    expect(contract.dbErrorMapping.writerInvariant).toContain("새로운 차수 전체409를 만들지 않음");
    expect(contract.beOpenItems.join(" ")).toContain("내장14");
    expect(contract.beOpenItems.join(" ")).toContain("hidden·veryHidden");
    expect(contract.beOpenItems.join(" ")).toContain("SHEET_NOT_FOUND");
    expect(contract.beOpenItems.join(" ")).toContain("SHEET_NOT_WORKSHEET");
    expect(JSON.stringify(contract)).not.toContain("LEGACY_TEMPLATE_UNRESOLVED");
    expect(JSON.stringify(contract)).not.toContain("UNIT_QUANTITY_UNRESOLVED");
  });
});
