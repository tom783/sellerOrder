import { describe, expect, it } from "vitest";
import type { components } from "../../../apps/web/app/_shell/api.generated.ts";
import { fact, urgentTasks } from "./fixtures/home-filter.ts";
import { snapshotTimes } from "./fixtures/home-snapshot.ts";
import { selectionQuery, taskSelectionMock } from "./fixtures/home-task-selection.ts";
import { schemaErrors } from "./fixtures/openapi-schema.ts";

type S = components["schemas"];
const id = (number: number) => `123e4567-e89b-12d3-a456-${number.toString().padStart(12, "0")}`;
const listingIdentity = { kind: "external_product_id", externalProductId: "Sale01", productNameRaw: null, optionText: "" } as const;
const salesSourceId = id(300);
const listing: S["HomeTaskListing"] = { salesSourceId, listingIdentity, productName: "사과", optionName: "" };
const claim = (number: number, link = listing): S["HomeTask"] => ({
  ...urgentTasks[1]!, id: id(number),
  relation: "unlinked_claim", group: "stock_claim", products: [], listing: link,
  target: { kind: "claim", id: id(1000 + number), salesSourceId: null, listingIdentity: null },
});
const connection: S["HomeTask"] = {
  ...urgentTasks[1]!, id: id(200), products: [], category: "발주·상품", relation: "unlinked_sale",
  processingAction: "mapping", badgeKind: "connection_check", group: "connection_inventory",
  target: { kind: "listing_connection", id: null, salesSourceId, listingIdentity },
};
const mappingRequired = { ...connection, id: id(202), badgeKind: "connection_required" } as const;
const supplierId = id(400);
const supplier: S["HomeTask"] = {
  ...urgentTasks[1]!, id: id(201), processingAction: "dispatch_time_missing", taskKind: "dispatch_time_missing",
  category: "발주·상품", group: "other", target: { kind: "supplier", id: supplierId, salesSourceId: null, listingIdentity: null },
};
const supplierTask = {
  taskKind: "dispatch_time_missing", supplierId, supplierName: "사과 농원", orderCount: 7, scheduledAt: null, earliestDeadline: null,
} satisfies S["HomeTaskPage"]["supplierTask"];
const basis = { snapshot: "task-selection-first", asOf: snapshotTimes.initial, coverage: "complete" } as const;
const chooseListing = { kind: "listing", relation: "unlinked_claim", salesSourceId, listingIdentity } as const;
const chooseSupplier = { kind: "processing_target", processingAction: supplier.processingAction, target: supplier.target } as const;
const byTarget = { kind: "processing_target", processingAction: connection.processingAction, target: connection.target } as const;
const read = taskSelectionMock(basis, [...Array.from({ length: 101 }, (_, i) => fact(claim(i + 1))),
  fact(claim(102, { ...listing, listingIdentity: { ...listingIdentity, optionText: " " } })),
  fact(claim(103, { ...listing, salesSourceId: id(301) })),
  fact(connection), fact(supplier),
  fact(claim(104), { seller: "other" }), fact(claim(105), { permitted: false }),
], supplierTask);
const first = (selection: S["HomeTaskSelection"], limit = 100) => selectionQuery(basis.snapshot, selection, limit);

function checked(result: ReturnType<ReturnType<typeof taskSelectionMock>>) {
  if (!("page" in result) || !result.page) throw new Error(JSON.stringify(result));
  expect(schemaErrors("HomeTaskPage", result.page)).toEqual([]);
  return result.page;
}

describe("T277-392 고른 홈 처리 줄 계약", () => {
  it("같은 연결 원문을 고른 뒤 절단해 101건을 중복 없이 이어 읽는다", () => {
    const query = first(chooseListing), page = checked(read(query));
    expect(page.items.map(item => item.id)).toEqual(Array.from({ length: 100 }, (_, index) => id(index + 1)));
    expect(page).toMatchObject({ snapshot: basis.snapshot, asOf: basis.asOf, coverage: "complete", total: { value: 101 }, hasMore: true, taskSelection: chooseListing });
    const next = checked(read({ ...query, cursor: page.nextCursor! }));
    expect(next).toMatchObject({ ...basis, total: page.total, hasMore: false, nextCursor: null, taskSelection: chooseListing });
    expect(next.items.map(item => item.id)).toEqual([id(101)]);
  });

  it("같은 연결 대상 조건으로 연결 확인과 빠진 주문에서 연 연결 필요를 각각 읽는다", () => {
    const page = checked(read(first(byTarget)));
    expect(page.items).toMatchObject([{ id: connection.id, badgeKind: "connection_check", relation: "unlinked_sale" }]);

    const withExcludedOrder = taskSelectionMock(basis, [fact(mappingRequired)]);
    const linked = checked(withExcludedOrder(first({ kind: "task_ids", ids: [mappingRequired.id] })));
    const linkedTask = linked.items[0]!;
    // 빠진 주문 링크가 보존한 기존 unlinked-task: 주소의 키 순서다.
    const address = String.raw`unlinked-task:["mapping","listing_connection",null,"[\"123e4567-e89b-12d3-a456-000000000300\",\"external_product_id\",\"Sale01\",null,\"\"]"]`;
    const [processingAction, kind, targetId, key] = JSON.parse(address.slice("unlinked-task:".length)) as [string, "listing_connection", null, string];
    const [source, identityKind, externalProductId, productNameRaw, optionText] = JSON.parse(key) as [string, "external_product_id", string, null, string];
    const target = { kind, id: targetId, salesSourceId: source, listingIdentity: { kind: identityKind, externalProductId, productNameRaw, optionText } };
    expect(linkedTask).toMatchObject({ processingAction, target });

    const detail = checked(withExcludedOrder(first({ kind: "processing_target", processingAction, target })));
    expect(detail.total.value).toBe(1);
    expect(detail.items).toMatchObject([{ id: linkedTask.id, badgeKind: "connection_required", relation: "unlinked_sale" }]);
    expect(detail).not.toHaveProperty("supplierTask");
  });

  it("발주 시각 없음의 처리 대상에서 표시줄 정보를 함께 읽는다", () => {
    const supplied = checked(read(first({ ...chooseSupplier, target: { ...chooseSupplier.target, id: supplierId.toUpperCase() } })));
    expect(supplied).toMatchObject({ items: [supplier], supplierTask, total: { value: 1 }, hasMore: false });
    expect(supplied.taskSelection).toEqual(chooseSupplier);
    expect(schemaErrors("HomeTaskPage", { ...supplied, supplierTask: null })).not.toEqual([]);
    const empty = checked(read(first({ ...chooseSupplier, target: { ...chooseSupplier.target, id: id(401) } })));
    expect(empty).toMatchObject({ items: [], supplierTask: null, total: { state: "known", value: 0 } });
    const incomplete = taskSelectionMock(basis, [fact(supplier)]);
    expect(checked(incomplete(first(chooseSupplier)))).toMatchObject({ items: [supplier], supplierTask: null, coverage: "partial", total: { value: null } });
  });

  it("빠진 주문의 ID 집합 순서와 대소문자를 정규화하고 다른 조건의 cursor를 거절한다", () => {
    const ids = { kind: "task_ids", ids: [id(2).toUpperCase(), id(1), id(201), id(104)] } as const;
    const query = first({ ...ids, ids: [...ids.ids] }, 1), page = checked(read(query));
    expect(page).toMatchObject({ items: [{ id: id(1) }], total: { value: 3 }, taskSelection: { ids: [id(1), id(2), id(104), id(201)] } });
    const reverse = first({ ...ids, ids: [...ids.ids].reverse() }, 2);
    expect(checked(read({ ...reverse, cursor: page.nextCursor! }))).toMatchObject({ items: [{ id: id(2) }, { id: id(201) }], total: { value: 3 }, hasMore: false });
    expect(read({ ...first(chooseListing), cursor: page.nextCursor! }, snapshotTimes.expiry)).toEqual({ status: 400, code: "INVALID_CURSOR" });
    expect(read({ ...query, cursor: page.nextCursor! }, snapshotTimes.expiry)).toEqual({ status: 410, code: "CURSOR_EXPIRED" });
    expect(read({ ...query, taskSelection: undefined, cursor: page.nextCursor! })).toEqual({ status: 400, code: "INVALID_CURSOR" });
    expect(read(first({ kind: "task_ids", ids: [id(1), id(1).toUpperCase()] }))).toEqual({ status: 400, code: "BAD_REQUEST" });
  });

  it("타 판매자·권한 밖·없는 ID는 현재 판매자 결과에 나타나지 않는다", () => {
    const withoutPrivateRows = taskSelectionMock(basis, []);
    for (const absent of [id(104), id(105), id(106)]) {
      const query = first({ kind: "task_ids", ids: [absent] });
      expect(read(query)).toEqual(withoutPrivateRows(query));
      expect(checked(read(query))).toMatchObject({ items: [], total: { value: 0 } });
    }
    const empty = taskSelectionMock({ ...basis, coverage: "partial" }, []);
    expect(checked(empty(first(byTarget)))).toMatchObject({ items: [], total: { value: null }, coverage: "partial" });
  });

  it("읽는 중 바뀐 줄은 고정된 기준에서 사라지지 않고 새 기준의 정본 키로만 돌아온 줄을 찾는다", () => {
    const facts = [fact(claim(1)), fact(connection)];
    const prior = taskSelectionMock(basis, facts);
    const query = first({ kind: "task_ids", ids: [connection.id, id(1)] }, 1), page = checked(prior(query));
    facts.pop();
    const absentBasis = { ...basis, snapshot: "task-selection-absent", asOf: snapshotTimes.current };
    const absent = taskSelectionMock(absentBasis, facts);
    facts.push(fact({ ...connection, id: id(203) }));
    const returnedBasis = { ...basis, snapshot: "task-selection-returned", asOf: snapshotTimes.beforeExpiry };
    const returned = taskSelectionMock(returnedBasis, facts);
    expect(checked(prior({ ...query, cursor: page.nextCursor! })).items).toEqual([connection]);
    expect(checked(absent(selectionQuery(absentBasis.snapshot, byTarget)))).toMatchObject({ items: [], total: { value: 0 } });
    expect(checked(returned(selectionQuery(returnedBasis.snapshot, byTarget)))).toMatchObject({ items: [{ id: id(203) }], total: { value: 1 } });
    expect(checked(returned(selectionQuery(returnedBasis.snapshot, { kind: "task_ids", ids: [connection.id] }))).items).toEqual([]);
  });

  it("기존 전체 응답을 계속 받고 정해진 조건 형태와 조합만 허용한다", () => {
    const legacy = checked(read({ homeSnapshot: basis.snapshot, limit: 1 }));
    expect(legacy).not.toHaveProperty("taskSelection");
    expect(legacy).not.toHaveProperty("supplierTask");
    for (const value of [chooseListing, chooseSupplier, byTarget, { kind: "task_ids", ids: [id(1)] }]) {
      expect(schemaErrors("HomeTaskSelection", value)).toEqual([]);
    }
    for (const value of [null, { kind: "supplier", supplierId }, { ...chooseListing, relation: "unlinked_sale" }, { ...chooseListing, relation: "unlinked_order" },
      { ...chooseSupplier, target: { ...supplier.target, id: "invalid" } }, { ...chooseSupplier, ids: [id(1)] }, { kind: "task_ids", ids: [] },
      { kind: "task_ids", ids: Array.from({ length: 101 }, (_, index) => id(index)) }, { kind: "task_ids", ids: [id(1), id(1)] }]) {
      expect(schemaErrors("HomeTaskSelection", value)).not.toEqual([]);
    }
    const selected = checked(read(first(chooseListing)));
    expect(schemaErrors("HomeTaskPage", { ...selected, supplierTask })).not.toEqual([]);
    expect(schemaErrors("HomeTaskPage", { ...selected, scope: "unrelated" })).not.toEqual([]);
    expect(schemaErrors("HomeTaskPage", { ...selected, productId: id(2000) })).not.toEqual([]);
    expect(read({ ...first(chooseListing), view: "rows" })).toEqual({ status: 400, code: "BAD_REQUEST" });
    expect(read({ ...first(chooseListing), homeSnapshot: undefined })).toEqual({ status: 400, code: "BAD_REQUEST" });
  });
});
