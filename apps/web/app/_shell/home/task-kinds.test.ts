import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { directBadge } from "../../../../../packages/server/src/home-task-facts.ts";
import { resumeNotice, sendBack } from "../../../../../packages/server/test/fixtures/claim-followup.ts";
import * as checks from "../../../../../tests/e2e/task-check-data.ts";
import * as followups from "../../../../../tests/e2e/task-followup-data.ts";
import * as data from "../../../../../tests/e2e/task-kind-data.ts";
import { homeTaskSchema } from "../home-api.ts";
import { CancelBlock } from "./claim-tasks.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { taskKindView } from "./task-kinds.tsx";
import { taskDue } from "./task-format.ts";
import { channelRow, optionRow, orderRow, shippingDueRow } from "./task-values.ts";

const now = Date.parse("2026-12-24T14:20:00+09:00");
const tasks = Object.entries({ ...data, ...checks, ...followups }).flatMap(([name, value]) => value && typeof value === "object" && "relation" in value ? [[name, value] as const] : []);
const opens = (task: DetailTask) => taskKindView(task).Body.name;
const read = (task: object) => homeTaskSchema.parse(task) as DetailTask;

describe("종류별 상세(T277-252, T277-257)", () => {
  it("합성 할 일은 main의 계약(HomeTask)을 지키고 웹이 그대로 읽는다", () => {
    const root = new URL("../../../../../docs/contracts/openapi.yaml", import.meta.url);
    const ajv = new Ajv2020({ strict: false, allErrors: true });
    addFormats(ajv);
    ajv.addSchema({ $id: "https://sellerorder.invalid/api", ...parse(readFileSync(root, "utf8")) as object });
    const valid = ajv.compile({ $ref: "https://sellerorder.invalid/api#/components/schemas/HomeTask" });
    expect(tasks.length).toBeGreaterThan(45);
    for (const [name, task] of tasks) {
      expect(valid(task) ? null : valid.errors, name).toBeNull();
      const { detail } = read(task);
      if (task.detail && "orderNumber" in task.detail) expect(detail?.orderNumber, name).toBe(task.detail.orderNumber);
    }
    for (const [name, task] of checks.trackingPaths) expect(valid(task) ? null : valid.errors, name).toBeNull();
    // 직접 보낸 주문의 송장 확인에는 앱으로 알릴 수 없는 까닭이 없다.
    const [, seller] = checks.trackingPaths.find(([name]) => name.startsWith("seller"))!;
    for (const sentOutsideConnection of [true, false, null]) expect(valid({ ...seller, detail: { ...seller.detail, sentOutsideConnection } }), String(sentOutsideConnection)).toBe(false);
    for (const [schema, values] of [["OptionInventory", [followups.emptyInventory, followups.emptyOrdered, followups.emptyUnset]], ["Tracking", [followups.collecting.collectionTracking]]] as const) {
      const check = ajv.compile({ $ref: `https://sellerorder.invalid/api#/components/schemas/${schema}` });
      for (const value of values) expect(check(value) ? null : check.errors, schema).toBeNull();
    }
  });
  it("배지 종류와 상태로 제 상세를 고른다", () => {
    expect(Object.fromEntries(tasks.filter(([, task]) => task.relation !== "unrelated").map(([name, task]) => [name, opens(read(task))]))).toEqual({
      soldOutTask: "SoldOut", cancelStopped: "CancelBlock", cancelSelfShip: "CancelBlock", cancelSelfShipKept: "CancelBlock", cancelUndelivered: "CancelUndelivered", cancelUndeliveredLate: "CancelUndelivered", cancelBeforeOrder: "CancelBlock", cancelUnanswered: "CancelBlock", unlinkedCancel: "CancelBlock", unlinkedReturn: "ReturnCheck",
      returnChecked: "ReturnCheck", exchangeChecked: "ReturnCheck", missingSupplier: "MissingSetup", connectionRequired: "ConnectionRequired", trackingInput: "TrackingInput", sheetBlank: "SheetBlank",
      noResponse: "SupplierNoResponse", noResponseSeven: "SupplierNoResponse",
      supplyChanged: "SupplyChanged", supplyRemoved: "SupplyRemoved", supplyRequested: "SupplyRemoved", connectionRenamed: "ConnectionCheck", connectionLong: "ConnectionCheck", productRemoved: "ConnectionCheck", stockCheck: "StockCheck", stockDiscrepancy: "StockDiscrepancy",
      trackingFormat: "TrackingCheck", trackingDuplicate: "TrackingCheck", trackingOutside: "TrackingCheck", trackingApply: "TrackingApplyCheck", cancelWhileSending: "CancelWhileSending", alreadyShipped: "AlreadyShipped", canceledShipment: "CanceledShipment", claimCheckCancel: "ClaimCheck", claimCheckExchange: "ClaimCheck",
      stockSoldOut: "StockSoldOut", partnerSoldOut: "PartnerSoldOut", partnerSoldOutIdle: "PartnerSoldOut", bothSoldOut: "BothSoldOut", resumeNotice: "ResumeNotice", collectionNotice: "CollectionNotice", collectionNoticeAgain: "CollectionNotice", collectionDelayed: "CollectionDelayed", sendBack: "SendBack", sendBackOwn: "SendBack",
      exchangeStopped: "ClaimCheck", exchangeNone: "ClaimCheck",
      // 제목과 주문 수가 목록 줄에만 있어 할 일만으로는 열지 않는다(DispatchTimeMissing).
      timeMissing: "UnbuiltTask",
    });
    // 발송 마감 묶음에 있어도 제 상세다.
    expect(opens({ ...read(data.trackingInput), group: "shipping_deadline", urgent: true })).toBe("TrackingInput");
  });
  it("아직 만들지 않은 종류와 상태를 가르지 못하는 할 일은 서버의 까닭만 보이는 모습이다", () => {
    const returned = read(data.returnChecked), detail = returned.detail!;
    for (const badgeKind of ["cancel_check", "supply_connection_removed", "supply_product_changed", "stock_discrepancy", "stock_check", null] as const)
      expect(opens({ ...returned, badgeKind }), String(badgeKind)).toBe("UnbuiltTask");
    // 종류를 주지 않는 서버의 회수 안내·지연·돌려보내기, 확인 전, 재발송 품절, 확인 결과를 모름.
    for (const patch of [{ claimState: "판매자회수안내대기" }, { claimState: "회수진행" }, { claimState: "재발송대기" }, { claimState: null }, { inspection: null }, { inspection: { ...detail.inspection!, state: "not_checked" as const } },
      { supplierAnswer: { state: "answered" as const, result: "out_of_stock" as const, answeredAt: null, reasonCode: null, reasonText: null } }]) expect(opens({ ...returned, detail: { ...detail, ...patch } }), JSON.stringify(patch)).toBe("UnbuiltTask");
    // 클레임이 끝난 뒤의 두 할 일(T277-168).
    expect([resumeNotice, sendBack].map(task => opens(read(task)))).toEqual(["ResumeNotice", "SendBack"]);
    // 회수 안내와 지연, 돌려보내기, 반품에 정한 글이 없는 종류, 모르는 종류는 확인 결과가 있어도 확인 결과의 글을 쓰지 않는다(⑩).
    for (const [claimTask, name] of [["shipment_resume_notice", "UnbuiltTask"], ["collection_notice", "CollectionNotice"], ["collection_delayed", "CollectionDelayed"], ["send_back_to_customer", "SendBack"], ["claim_check", "UnbuiltTask"], [null, "UnbuiltTask"]] as const)
      expect(opens({ ...returned, detail: { ...detail, claimTask } }), String(claimTask)).toBe(name);
    expect(opens({ ...returned, detail: { ...detail, claimTask: "marketplace_processing" } })).toBe("ReturnCheck");
    // 발주한 적 없는 반품(TRN-RET-27)도 판매처에서 처리하지만 확인 결과가 없고, 계약으로 가를 수 없다.
    expect(opens({ ...returned, detail: { ...detail, claimTask: "marketplace_processing", inspection: null } })).toBe("UnbuiltTask");
    // 교환 클레임 확인 필요는 재발송을 보내기 전이든 모르든 같은 상세다.
    const exchange = read(checks.claimCheckExchange);
    expect((["none", "stopped", "shipped", null] as const).map(replacement => opens({ ...exchange, detail: { ...exchange.detail, replacement } }))).toEqual(["ClaimCheck", "ClaimCheck", "ClaimCheck", "ClaimCheck"]);
    // 종류를 주지 않는 옛 서버의 취소 확인.
    const canceled = read(checks.canceledShipment);
    expect([{ ...canceled, detail: undefined }, { ...canceled, processingAction: "claim_confirmation", detail: undefined }, { ...canceled, detail: { ...canceled.detail, claimTask: null } }].map(opens)).toEqual(["CanceledShipment", "UnbuiltTask", "UnbuiltTask"]);
    // 재고 품절과 거래처 재고 품절은 공급사 품절이 아니다.
    expect(opens({ ...read(data.soldOutTask), taskKind: "supply_product_reconfirmation" })).toBe("SupplyChanged");
    // 거래처의 품절은 상세의 값을 주지 않는 서버면 바로가기가 있는 모습이고, 내 재고의 품절은 재고에서 읽으므로 상세의 값이 없어도 연다.
    expect([followups.partnerSoldOut, followups.bothSoldOut, followups.stockSoldOut].map(task => opens(read({ ...task, detail: undefined })))).toEqual(["UnbuiltTask", "UnbuiltTask", "StockSoldOut"]);
    // 새 종류는 배지가 무엇이든 열지 않는다.
    expect(opens({ ...read(data.soldOutTask), newer: true })).toBe("UnbuiltTask");
  });
  it.each([["직접 보내는 주문", data.cancelSelfShipKept, []], ["발주하기 전인 주문", data.cancelBeforeOrder, ["판매자확인필요"]], ["공급처가 멈춘 주문", data.cancelStopped, ["판매자확인필요"]]] as const)("%s의 취소는 판매처에서 처리할 수 있는 상태일 때만 승인할 수 있다고 하고, 아니면 서버의 까닭을 보인다", (_name, source, more) => {
    const server = "판매처의 취소 상태를 확인해 주세요.", product = { status: "failed" } as const;
    const reason = (claimState: string | null) => {
      const task = read({ ...source, reason: server, detail: { ...source.detail, claimState } });
      expect(opens(task)).toBe("CancelBlock");
      return /class="task-reason".*?<span>(.*?)<\/span>/.exec(renderToStaticMarkup(createElement(CancelBlock, { task, productId: "product-1", product, recent: product, single: true, now, round: 0, fresh: false })))?.[1];
    };
    expect(reason("판매처처리가능")).toContain("판매처에서 취소를 승인할 수 있어요");
    for (const state of [null, "감지됨", "판매자전달대기", "출고확인중", "출고됨", "고객철회됨", ...more]) expect(reason(state), String(state)).toBe(server);
  });
  it("종류도 상세의 값도 주지 않던 서버의 할 일은 main과 같은 상세이고, 거래처 상품은 상세의 값이 올 때만 새 상세다", () => {
    // packages/server/src/home-reader.ts의 처리 종류와 taskKind, home-task-group.ts의 묶음. 그 서버는 배지 종류와 상세의 값을 주지 않는다.
    const connection = ["mapping", "mapping_missing_fields", "order_preparation", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation", "inventory_low_stock", "inventory_discrepancy", "inventory_reconfirmation"];
    const other = ["batch_confirmation", "kakao_delivery_confirmation", "supplier_upload_manual", "template_input", "tracking_input", "tracking_confirmation"], claims = ["claim_confirmation", "canceled_shipment"];
    const kinds = ["order_preparation", "mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation"];
    const now = (processingAction: string, group: string) => opens({ id: "t", processingAction, group, urgent: group === "shipping_deadline", ...(kinds.includes(processingAction) ? { taskKind: processingAction } : {}), relation: "product", dueAt: null, reason: "서버의 까닭", products: [],
      category: claims.includes(processingAction) ? "클레임" : processingAction.startsWith("tracking_") ? "송장" : "발주·상품" });
    for (const [group, actions] of [["connection_inventory", connection], ["other", other], ["stock_claim", [...claims, "supplier_resolution", "inventory_out_of_stock"]]] as const)
      for (const action of actions) expect(now(action, group), action).toBe("UnbuiltTask");
    expect([...connection, ...other].filter(action => now(action, "shipping_deadline") !== "UnbuiltTask")).toEqual(["mapping", "inventory_low_stock", "inventory_discrepancy", "inventory_reconfirmation", "batch_confirmation", "kakao_delivery_confirmation", "supplier_upload_manual", "template_input"]);
    for (const task of [checks.supplyChanged, checks.supplyRemoved]) {
      const old = { ...task, badgeKind: undefined, detail: undefined, deadline: undefined };
      expect([opens(read(old)), opens(read({ ...old, badgeKind: task.badgeKind })), opens(read(task))], task.id).toEqual(["UnbuiltTask", "UnbuiltTask", task === checks.supplyChanged ? "SupplyChanged" : "SupplyRemoved"]);
    }
  });
  it("지금 서버가 내보내는 할 일은 배지 종류가 있어도 상세의 값이 없으면 값을 다 모르는 새 상세로 열지 않는다", () => {
    // packages/server/src/home-reader.ts. 배지 종류와 기한은 주고 detail은 주지 않으며, 재고 품절만 종류와 원인을 함께 준다(T277-228).
    const server = (processingAction: string, badgeKind: string, category: string, patch = {}) => opens(read({ id: "t", processingAction, category, group: "stock_claim", urgent: false, state: "열림", relation: "product", dueAt: null, deadline: null, badgeKind, affectedCount: 1, actions: [], reason: "서버의 까닭",
      products: [{ productId: "p1", productName: "사과", salesOptionId: null, optionName: null }], target: { kind: "sale_option", id: "o1", salesSourceId: null, listingIdentity: null }, ...patch }));
    for (const badge of ["cancel_check", "return_check", "exchange_check"]) expect(server("claim_confirmation", badge, "클레임"), badge).toBe("UnbuiltTask");
    const soldOut = (...stockCauses: string[]) => server("inventory_out_of_stock", directBadge("inventory_out_of_stock", "발주·상품")!, "발주·상품", { taskKind: "inventory_out_of_stock", stockCauses });
    // 내 재고의 품절은 재고를 읽어 보고 StockSoldOut이 고른다(home-task-checks.spec.ts).
    expect([soldOut("own"), soldOut("trading_partner"), soldOut("own", "trading_partner")]).toEqual(["StockSoldOut", "UnbuiltTask", "UnbuiltTask"]);
  });
  it("새 필드를 읽을 수 없어도 할 일을 버리지 않고 그 값만 모르는 것으로 읽는다", () => {
    const odd = read({ ...data.soldOutTask, badgeKind: "brand_new", deadline: { kind: "새 기한" }, orderedAt: 3, salesChannels: "토스", products: [{ ...data.soldOutTask.products[0], orderCount: -1 }],
      detail: { orderNumber: 7, supplier: {}, supplierAnswer: { state: "새 상태" }, missingFields: ["새 칸"], waitingOrderCount: "2", nextDispatch: { state: "scheduled", at: null }, lastCollectedAt: "어제" } });
    expect(odd).toMatchObject({ badgeKind: null, deadline: null, orderedAt: null, salesChannels: null, detail: { supplier: null, supplierAnswer: null, missingFields: null, waitingOrderCount: null } });
    expect(odd.products[0]!.orderCount).toBeNull();
    // null이 "없음"인 값은 모를 때 비워 둔다.
    expect([odd.detail!.orderNumber, odd.detail!.lastCollectedAt, odd.detail!.nextDispatch]).toEqual([undefined, undefined, undefined]);
    expect(read({ ...data.soldOutTask, detail: "깨진 값" }).detail).toBeUndefined();
    // 모르는 클레임 종류도 그 값만 모르고 나머지 상세는 남는다.
    const shipped = read({ ...checks.alreadyShipped, detail: { ...checks.alreadyShipped.detail, claimTask: "brand_new" } }).detail;
    expect(shipped).toEqual({ ...read(checks.alreadyShipped).detail, claimTask: null });
    // 옛 서버는 새 필드를 주지 않는다.
    const old = Object.fromEntries(Object.entries(data.soldOutTask).filter(([name]) => !["badgeKind", "deadline", "salesChannels", "orderedAt", "detail"].includes(name)));
    expect(opens(read(old))).toBe("UnbuiltTask");
  });
  it("정보 줄은 없음이면 숨기고 모르면 모른다고 적는다", () => {
    const task = read(data.soldOutTask), product = { status: "ready", data: { salesChannels: ["네이버"] } } as never;
    expect(orderRow(task)).toEqual(["주문번호", "TS-100238"]);
    expect(orderRow({ ...task, detail: { ...task.detail, orderNumber: null } })).toBe(false);
    expect(orderRow({ ...task, detail: undefined })).toEqual(["주문번호", "확인 못 함"]);
    expect(channelRow(task, product)).toEqual(["판매채널", "토스쇼핑"]);
    expect([channelRow({ ...task, salesChannels: null }, product), channelRow({ ...task, salesChannels: [] }, product), channelRow({ ...task, salesChannels: undefined }, product)]).toEqual([["판매채널", "확인 못 함"], false, ["판매채널", "네이버"]]);
    expect(optionRow(read(data.connectionRequired), "")).toEqual(["판매처 옵션", "자른 미역 / 150g"]);
    const due = (kind: "shipping" | "exchange_claim" | "dispatch_schedule", at: string | null) => shippingDueRow({ ...task, deadline: { kind, when: { precision: at ? "datetime" : "date", date: "2026-12-26", at } } }, now);
    expect([due("shipping", null), due("exchange_claim", "2026-12-24T08:30:00Z"), due("dispatch_schedule", "2026-12-24T08:30:00Z")]).toEqual([["발송 기한", "12월 26일(토)"], ["교환 처리 기한", "오늘 17:30"], false]);
    expect(taskDue(read(data.trackingInput), now)).toEqual({ at: "2026-12-26", label: "12월 26일(토)" });
  });
});
