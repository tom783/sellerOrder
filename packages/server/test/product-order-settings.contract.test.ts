import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components, operations } from "../../../apps/web/app/_shell/dispatch-api.generated.ts";
import { problemResponseErrors, schemaErrors } from "./fixtures/openapi-schema.ts";

const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const docs = readFileSync(new URL("../../../docs/contracts/API.md", import.meta.url), "utf8");
type Schemas = components["schemas"];

const asOf = "2026-12-30T00:00:00Z";
const first = "2026-12-30T01:00:00Z";
const second = "2026-12-30T06:00:00Z";
const supplier = { id: "s-before", name: "이전 공급처", kind: "supplier" } as const;
const destination = { id: "s-after", name: "새 공급처", kind: "supplier" } as const;
const large = { salesOptionId: "large", name: "5kg" };
const productName = "농장 귤";
const noOrderPeriod = { startsOn: "2026-12-31", endsOn: "2027-01-03" };
const small = { salesOptionId: "small", name: "2.5kg" };
const remaining = { salesOptionId: "other", name: "10kg" };

const follows: Schemas["ProductOrderSettingsSchedule"] = { mode: "supplier_default", slots: [] };
const custom: Schemas["ProductOrderSettingsSchedule"] = {
  mode: "custom", slots: [{ localTime: "15:00", weekdays: [1, 2, 3, 4, 5], enabled: true }],
};
const before = { state: "scheduled", at: second } as const;
const after = { state: "scheduled", at: first } as const;
const waiting = { state: "all_disabled", at: null } as const;
const noSupplier = { state: "no_supplier", at: null } as const;
const options = [{ salesOptionId: large.salesOptionId, expectedRevision: 6 }, { salesOptionId: small.salesOptionId, expectedRevision: 4 }];
const selection = { sourceSupplierId: supplier.id, options };
const change = { selection, targetSupplierId: destination.id };
const supplied: Schemas["ProductOrderSettingsCost"] = {
  salesOptionId: large.salesOptionId, supplierId: destination.id, revision: 8, source: "agreed",
  optionAmountKrw: 21000, partnerUnitAmountKrw: 10500, partnerQuantityMultiplier: 2,
};
const missingCost: Schemas["ProductOrderSettingsCost"] = {
  salesOptionId: small.salesOptionId, supplierId: destination.id, revision: null, source: "unknown", optionAmountKrw: null,
};
const largeDetails: Schemas["ProductOrderSettingsOptionDetails"] = {
  salesOptionId: large.salesOptionId, revision: 6, itemName: null, itemNameRequired: false,
  supplyCost: supplied, tradeProduct: { name: "귤 2.5kg" },
};
const smallDetails: Schemas["ProductOrderSettingsOptionDetails"] = {
  salesOptionId: small.salesOptionId, revision: 4, itemName: null, itemNameRequired: true, supplyCost: missingCost,
};
const orderImpact: Schemas["ProductOrderSettingsOrderImpact"] = {
  orderCount: 5, nextDispatchAt: first, lateOrderCount: 1, waitingOrderCount: 1,
  byTime: [
    { at: first, orderCount: 2, options: [{ option: large, orderCount: 2 }] },
    { at: second, orderCount: 2, options: [{ option: small, orderCount: 2 }] },
  ],
  waitingOptions: [{ option: small, orderCount: 1 }],
};
const impact: Schemas["ProductOrderSettingsSupplierEffect"] = {
  kind: "change", targetSupplier: destination, productSupplierChanges: false, singleOptionProduct: false,
  retainedOptions: [{ option: remaining, supplier }],
  optionDispatches: [
    { option: large, before, after, beforeSchedule: custom, afterSchedule: custom },
    { option: small, before, after: waiting, beforeSchedule: follows, afterSchedule: follows },
  ],
  orderImpact, retainedFileOrderCount: 1, retainedOrderCount: 2, productScheduleChanges: false, preservedSalesOptionIds: [],
};
const expectedCosts = [
  { salesOptionId: large.salesOptionId, expectedRevision: 8 },
  { salesOptionId: small.salesOptionId, expectedRevision: null },
];

function check(name: keyof Schemas, value: unknown, valid = true) {
  const errors = schemaErrors(name, value);
  if (valid) expect(errors).toEqual([]);
  else expect(errors).not.toEqual([]);
}

describe("상품 발주 설정 공개 계약", () => {
  it("공급처 변경은 선택과 상품 기본 변경 여부, 남는 옵션, 시각별 실제 주문을 나타낸다", () => {
    check("ProductOrderSettingsSupplierChange", change);
    check("ProductOrderSettingsSupplierChange", { ...change, selection: { ...selection, options: [] } }, false);
    check("ProductOrderSettingsSupplierChange", { ...change, selection: { ...selection, options: [options[0], options[0]] } }, false);
    check("ProductOrderSettingsSupplierChange", { ...change, selection: { sourceSupplierId: supplier.id, salesOptionIds: ["large"] } }, false);
    const preview: Schemas["ProductOrderSettingsSupplierPreview"] = {
      asOf, revision: 12, comparison: "preview", effect: impact, noOrderPeriod: null, optionDetails: [largeDetails, smallDetails],
    };
    check("ProductOrderSettingsSupplierPreview", preview);
    check("ProductOrderSettingsSupplierEffect", { ...impact, retainedOptions: [{ option: remaining, supplier: null }] });
    check("ProductOrderSettingsSupplierEffect", { ...impact, productSupplierChanges: true, singleOptionProduct: true });
    check("ProductOrderSettingsSupplierEffect", { ...impact, retainedOptions: [{ option: remaining }] }, false);
    check("ProductOrderSettingsOptionDispatch", { ...impact.optionDispatches[0], afterSchedule: undefined }, false);
    check("ProductOrderSettingsOrderImpact", { ...orderImpact, nextDispatchAt: null, byTime: [], waitingOrderCount: 5, waitingOptions: [{ option: small, orderCount: 5 }] });
    check("ProductOrderSettingsOrderImpact", { ...orderImpact, byTime: [{ at: first, orderCount: 2 }] }, false);
    check("ProductOrderSettingsSupplierResult", { asOf, revision: 13, effect: impact, optionDetails: [largeDetails, smallDetails] });
  });

  it("공급처를 처음 정할 때만 시각을 함께 받고 주문 이동 확인은 요구하지 않는다", () => {
    const firstAssignment = { ...change, selection: { ...selection, sourceSupplierId: null }, initialSchedule: custom };
    check("ProductOrderSettingsSupplierChange", firstAssignment);
    check("ProductOrderSettingsSupplierChange", { ...change, initialSchedule: custom }, false);
    check("ProductOrderSettingsSupplierEffect", {
      ...impact, kind: "assign", productSupplierChanges: true, productScheduleChanges: true,
      preservedSalesOptionIds: [remaining.salesOptionId], retainedOptions: [{ option: remaining, supplier }],
      optionDispatches: impact.optionDispatches.map(option => ({ ...option, before: noSupplier })),
    });
    const save = { change: firstAssignment, comparison: "assignment-preview", confirmedOrderMove: false, expectedCosts, optionChanges: [] };
    check("ProductOrderSettingsSupplierSave", save);
    check("ProductOrderSettingsSupplierSave", { ...save, confirmedOrderMove: true }, false);
    check("ProductOrderSettingsScheduleChange", { selection: firstAssignment.selection, schedule: custom });
    expect(api["x-product-order-settings-contract"].validationReasons.SOURCE_SUPPLIER_REQUIRED).toContain("422");
  });

  it("수정한 칸과 판만 제출하고 모름과 0원, 미제출을 분리한다", () => {
    const changes = [{ salesOptionId: small.salesOptionId, itemName: null, supplyCostKrw: 0 }];
    const save = { change, comparison: "preview", confirmedOrderMove: true, expectedCosts, optionChanges: changes };
    check("ProductOrderSettingsSupplierSave", save);
    check("ProductOrderSettingsSupplierSave", { ...save, expectedCosts: [] }, false);
    check("ProductOrderSettingsSupplierSave", { ...save, optionChanges: [{ salesOptionId: "small" }] }, false);
    check("ProductOrderSettingsOptionPatch", { salesOptionId: "small", itemName: "농장 소포장" });
    check("ProductOrderSettingsOptionPatch", { salesOptionId: "small", supplyCostKrw: null });
    check("ProductOrderSettingsOptionPatch", { salesOptionId: "small", itemName: "   " }, false);
    check("ProductOrderSettingsOptionPatch", { salesOptionId: "small", supplyCostKrw: -1 }, false);
    check("ProductOrderSettingsDetailsSave", { selection: { ...selection, options: [options[1]] }, optionChanges: changes, expectedCosts: [expectedCosts[1]] });
    check("ProductOrderSettingsDetailsSave", { selection, optionChanges: [], expectedCosts }, false);
    check("ProductOrderSettingsCostWrite", { expectedProductRevision: 7, expectedSupplyCostRevision: null, amountKrw: null });
    check("ProductOrderSettingsCostWrite", { expectedProductRevision: 7, expectedSupplyCostRevision: null, amountKrw: 0 });
    check("ProductOrderSettingsCostWrite", { expectedProductRevision: 7, amountKrw: 0 }, false);
    expect(api["x-product-order-settings-contract"].cellPatch).toContain("전부 되돌린다");
  });

  it("공급처마다 실제 다음 발주와 그 짝의 금액, 막힌 옵션과 할 일 참조를 제공한다", () => {
    const candidate: Schemas["ProductOrderSettingsCandidate"] = {
      supplier: destination, status: "blocked", nextDispatch: after, supplierNextDispatch: before, lateOrderCount: 1,
      optionDetails: [largeDetails, smallDetails],
      blockers: [
        { option: large, reason: "reconfirmation_required", connectionId: "trade", linkId: "link" },
        { option: small, reason: "sold_out" },
      ],
    };
    check("ProductOrderSettingsCandidate", candidate);
    check("ProductOrderSettingsCandidate", { ...candidate, blockers: [] }, false);
    check("ProductOrderSettingsCandidate", { ...candidate, status: "selectable" }, false);
    const reconfirmation = { option: large, reason: "reconfirmation_required", connectionId: "trade", linkId: "link" };
    check("ProductOrderSettingsBlocker", reconfirmation);
    check("ProductOrderSettingsBlocker", { ...reconfirmation, taskId: null }, false);
    check("ProductOrderSettingsCandidate", { ...candidate, supplier: { ...destination, kind: "3pl" } });
    check("ProductOrderSettingsBlocker", { option: small, reason: "connection_required", connectionId: "trade", requestedAt: null });
    check("ProductOrderSettingsCandidates", { productId: "p", revision: 12, asOf, items: [] });
    for (const state of ["not_configured", "all_disabled", "none_within_year"]) {
      check("ProductOrderSettingsNextDispatch", { state, at: null });
      check("ProductOrderSettingsNextDispatch", { state, at: first }, false);
    }
    check("ProductOrderSettingsNextDispatch", { state: "unknown", at: null }, false);
    check("ProductOrderSettingsNextDispatch", { state: "scheduled", at: null }, false);
    expect(supplied.optionAmountKrw).toBe(supplied.partnerUnitAmountKrw! * supplied.partnerQuantityMultiplier!);
    check("ProductOrderSettingsCost", supplied);
    check("ProductOrderSettingsCost", { ...supplied, revision: null });
    check("ProductOrderSettingsCost", { ...missingCost, source: "entered", optionAmountKrw: 0 }, false);
    check("ProductOrderSettingsCost", { ...supplied, partnerQuantityMultiplier: undefined }, false);
    check("ProductOrderSettingsCost", { ...missingCost, partnerQuantityMultiplier: 2 });
    check("ProductOrderSettingsCost", { ...missingCost, revision: 7 });
    check("ProductOrderSettingsCost", { ...missingCost, optionAmountKrw: 0 }, false);
    check("ProductOrderSettingsCost", { ...missingCost, source: "entered", optionAmountKrw: 0, revision: 1, partnerQuantityMultiplier: 2 });
    check("ProductOrderSettingsCost", { ...missingCost, source: "entered", optionAmountKrw: 0, revision: 1, partnerUnitAmountKrw: 10 }, false);
    check("ProductOrderSettingsCostRead", { productId: "p", productRevision: 12, optionRevision: 6, supplyCost: supplied });
    check("ProductOrderSettingsCostRead", { productId: "p", productRevision: 12, optionRevision: 6, supplyCost: { ...supplied, supplierId: undefined } }, false);
  });

  it("묶음과 옵션의 시각, 상품 기본값과 명시적 공급처 상속을 구별한다", () => {
    check("ProductOrderSettingsSchedule", follows);
    check("ProductOrderSettingsSchedule", { mode: "custom", slots: [] });
    check("ProductOrderSettingsSchedule", { slots: [] }, false);
    check("ProductOrderSettingsSchedule", { ...custom, mode: "supplier_default" }, false);
    check("ProductOrderSettingsSchedule", { mode: "custom", slots: [{ ...custom.slots[0], enabled: false }] });
    check("ProductOrderSettingsSchedule", { mode: "custom", slots: [{ ...custom.slots[0], weekdays: [8] }] }, false);
    check("ProductOrderSettingsScheduleSave", { change: { selection, schedule: follows }, comparison: "schedule-preview" });
    const group: Schemas["ProductOrderSettingsGroup"] = {
      supplier, productDefault: true, nextDispatch: after, supplierNextDispatch: before, waitingOrderCount: 1,
      options: [{ option: large, revision: 6, schedule: follows, scheduleSource: "product", nextDispatch: after, details: null, unsentOrderCount: 5 }],
    };
    check("ProductOrderSettingsRead", { productId: "p", productName, revision: 12, asOf, optionCount: 1, timezone: "Asia/Seoul", groups: [group] });
    check("ProductOrderSettingsRead", { productId: "p", productName, revision: 12, asOf, optionCount: 0, timezone: "Asia/Seoul", groups: [{ ...group, supplier: null, nextDispatch: noSupplier, supplierNextDispatch: noSupplier, options: [] }] });
    const effect = { productScheduleChanges: true, optionDispatches: impact.optionDispatches, preservedSalesOptionIds: ["other"], movedBatches: [], orderImpact };
    check("ProductOrderSettingsSchedulePreview", { asOf, revision: 12, comparison: "schedule-preview", effect, noOrderPeriod });
    check("ProductOrderSettingsSchedulePreview", { asOf, revision: 12, comparison: "schedule-preview", effect, noOrderPeriod: null });
    check("ProductOrderSettingsScheduleResult", { asOf, revision: 13, effect });
  });

  it("화면의 필수 자료와 저장 전제는 하나만 빠져도 거절한다", () => {
    const option = {
      option: large, revision: 6, schedule: follows, scheduleSource: "product",
      nextDispatch: after, details: largeDetails, unsentOrderCount: 5, currentSupplierSoldOut: true,
    };
    const group = { supplier: { ...supplier, kind: "3pl" }, productDefault: true, nextDispatch: after, supplierNextDispatch: before, waitingOrderCount: 1, options: [option] };
    const reconfirmation = { option: large, reason: "reconfirmation_required", connectionId: "trade", linkId: "link" };
    const supplierPreview = {
      asOf, revision: 5, comparison: "처음 공급처를 정하기 전", noOrderPeriod,
      effect: { ...impact, kind: "assign", productScheduleChanges: true, preservedSalesOptionIds: [remaining.salesOptionId] },
      optionDetails: [largeDetails, smallDetails],
    };
    const scheduleEffect = {
      productScheduleChanges: true, optionDispatches: impact.optionDispatches,
      preservedSalesOptionIds: [remaining.salesOptionId], movedBatches: [], orderImpact,
    };
    const requiredCases: [keyof Schemas, Record<string, unknown>, string[]][] = [
      ["ProductOrderSettingsSelectedOption", options[0]!, ["expectedRevision"]],
      ["ProductOrderSettingsSupplierSave", { change, comparison: "preview", confirmedOrderMove: true, expectedCosts, optionChanges: [] }, ["comparison", "expectedCosts"]],
      ["ProductOrderSettingsRead", { productId: "p", productName, revision: 12, asOf, optionCount: 1, timezone: "Asia/Seoul", groups: [group] }, ["productName"]],
      ["ProductOrderSettingsOption", option, ["unsentOrderCount", "scheduleSource"]],
      ["ProductOrderSettingsGroup", group, ["productDefault", "waitingOrderCount", "nextDispatch", "supplierNextDispatch"]],
      ["ProductOrderSettingsBlocker", reconfirmation, ["connectionId", "linkId"]],
      ["ProductOrderSettingsSupplierEffect", supplierPreview.effect, [
        "productSupplierChanges", "productScheduleChanges", "singleOptionProduct", "retainedOptions",
        "retainedFileOrderCount", "retainedOrderCount", "preservedSalesOptionIds",
      ]],
      ["ProductOrderSettingsSupplierPreview", supplierPreview, ["noOrderPeriod"]],
      ["ProductOrderSettingsScheduleEffect", scheduleEffect, ["productScheduleChanges", "preservedSalesOptionIds", "movedBatches"]],
      ["ProductOrderSettingsSchedulePreview", { asOf, revision: 5, comparison: "일정 비교", effect: scheduleEffect, noOrderPeriod }, ["noOrderPeriod"]],
    ];
    for (const [schema, input, fields] of requiredCases) {
      check(schema, input);
      for (const field of fields) {
        const omitted = { ...input };
        delete omitted[field];
        expect(schemaErrors(schema, omitted), `${schema}.${field}`).not.toEqual([]);
      }
    }
    check("ProductOrderSettingsOption", { ...option, currentSupplierSoldOut: undefined });
    check("ProductOrderSettingsOption", { ...option, currentSupplierSoldOut: null }, false);
    check("ProductOrderSettingsSupplierPreview", { ...supplierPreview, noOrderPeriod: { ...noOrderPeriod, endsOn: null } });
  });

  it("자체 출고와 3PL, 시각 두 줄과 선택 상한 1000개를 검증한다", () => {
    check("ProductOrderSettingsSupplier", { ...supplier, kind: "self" });
    check("ProductOrderSettingsSupplier", { ...supplier, kind: "3pl" });
    check("ProductOrderSettingsSchedule", {
      mode: "custom", slots: [...custom.slots, { localTime: "17:00", weekdays: [1], enabled: false }],
    });
    const selections = Array.from({ length: 1001 }, (_, index) => ({ salesOptionId: `option-${index}`, expectedRevision: 1 }));
    check("ProductOrderSettingsSelection", { ...selection, options: selections.slice(0, 1000) });
    check("ProductOrderSettingsSelection", { ...selection, options: selections }, false);
  });

  it("새 경로가 대표 권한·CSRF·선택 판·멱등 및 보내는 중 문제를 제공한다", () => {
    const base = "/products/{productId}/order-settings";
    const cost = "/sales-options/{salesOptionId}/supply-cost/{supplierId}";
    const routes = [
      [base, "get", "getProductOrderSettings"],
      [base + "/supplier-candidates", "post", "listProductDispatchSupplierCandidates"],
      [base + "/supplier-change/preview", "post", "previewProductDispatchSupplierChange"],
      [base + "/supplier-change", "post", "saveProductDispatchSupplierChange"],
      [base + "/schedule/preview", "post", "previewProductDispatchSchedule"],
      [base + "/schedule", "post", "saveProductDispatchSchedule"],
      [base + "/option-details", "patch", "saveProductOrderOptionDetails"],
      [cost, "get", "getSupplierOptionSupplyCost"],
      [cost, "put", "updateSupplierOptionSupplyCost"],
    ] as const satisfies readonly (readonly [string, string, keyof operations])[];
    for (const [path, method, name] of routes) {
      const operation = api.paths[path][method];
      const isWrite = ["saveProductDispatchSupplierChange", "saveProductDispatchSchedule", "saveProductOrderOptionDetails", "updateSupplierOptionSupplyCost"].includes(name);
      expect(operation.operationId).toBe(name);
      expect(operation["x-actor"]).toBe("owner");
      expect(operation.security).toEqual(method === "get" ? [{ SellerSession: [] }] : [{ SellerSession: [], SellerCsrf: [] }]);
      expect(operation["x-state-changing"]).toBe(isWrite);
      expect(operation["x-fr-ids"]).toContain("FR-016");
      expect(operation.responses[200].headers["Cache-Control"].schema.const).toBe("no-store");
      const parameterRefs = operation.parameters.map((parameter: { $ref?: string }) => parameter.$ref);
      if (method !== "get") {
        expect(parameterRefs).toContain("#/components/parameters/ExpectedRevision");
        expect(operation.responses[412].$ref).toBe("#/components/responses/Error412");
      }
      if (isWrite) {
        expect(parameterRefs).toContain("#/components/parameters/IdempotencyKey");
        expect(operation["x-error-codes"][409]).toContain("IDEMPOTENCY_KEY_REUSED");
        expect(operation.responses[200].headers["Idempotency-Replayed"].schema.type).toBe("boolean");
      } else {
        expect(parameterRefs).not.toContain("#/components/parameters/IdempotencyKey");
      }
      expect(api["x-screen-operations"]["SCR-05"]).toContain(name);
      expect(docs).toContain(`| ${name} |`);
    }
    for (const suffix of ["/supplier-change", "/supplier-change/preview"]) {
      expect(api.paths[base + suffix].post.responses[409].$ref).toBe("#/components/responses/ProductOrderSettingsConflict409");
    }
    const sending = {
      type: "https://sellerorder.invalid/problems/invalid-transition", title: "상태가 바뀌었어요", status: 409,
      code: "INVALID_TRANSITION", traceId: "trace", retryable: true,
      errors: [{ code: "DISPATCH_IN_PROGRESS", message: "지금 발주를 보내는 중이에요. 잠시 뒤 다시 눌러 주세요", path: "/selection" }],
    };
    check("DispatchInProgressProblem", sending);
    check("DispatchInProgressProblem", { ...sending, errors: [] }, false);
    expect(problemResponseErrors("ProductOrderSettingsConflict409", sending)).toEqual([]);
    for (const code of ["SUPPLIER_NOT_SELECTABLE", "ORDER_MOVE_CONFIRMATION_REQUIRED"]) {
      expect(problemResponseErrors("ProductOrderSettingsConflict409", {
        ...sending, code: "PREFLIGHT_FAILED", errors: [{ code, message: "다시 확인해 주세요", path: "/change" }],
      }), code).toEqual([]);
    }
    expect(problemResponseErrors("ProductOrderSettingsConflict409", {
      ...sending, code: "PREFLIGHT_FAILED", errors: [{ code: "UNEXPECTED_REASON", message: "다시 확인해 주세요", path: "/change" }],
    })).not.toEqual([]);
    for (const suffix of ["/supplier-change", "/schedule"]) {
      expect(api.paths[base + suffix].post["x-error-codes"][422]).toContain("BUSINESS_NAME_REQUIRED");
    }
    const validationReasons = [
      "BUSINESS_NAME_REQUIRED", "OPTION_SELECTION_INVALID", "SOURCE_SUPPLIER_REQUIRED", "SUPPLIER_ITEM_NAME_NOT_EDITABLE",
      "SUPPLIER_NOT_EFFECTIVE", "SUPPLY_COST_AGREED", "TARGET_SUPPLIER_UNCHANGED",
    ];
    expect(Object.keys(api["x-product-order-settings-contract"].validationReasons).sort()).toEqual(validationReasons);
    for (const reason of validationReasons) {
      expect(docs.split("## 27.")[1]).toContain(`| \`${reason}\` |`);
    }
    for (const decision of ["T277-278", "T277-377", "updateOptionFulfillment", "savePreparationRows", "같은 키와 전체 입력"]) {
      expect(docs.split("## 27.")[1]).toContain(decision);
    }
  });
});
