import { describe, expect, it, vi } from "vitest";
import { claimTarget, collectionNotice, deliveryTransition, manualDeliveryError, resumeNotice, stopNotice, type NoticeFacts } from "./manual-delivery.ts";

const facts: NoticeFacts = { businessName: "귤상점", orderNumber: "A-1", quantity: 2, productName: "감귤", optionName: "5kg", marketplaceProductName: "판매처 감귤", supplierItemName: null, quantityMultiplier: null };
const ask = "아직 보내지 않으셨으면 출고를 멈추고 알려 주세요. 이미 보내셨으면 택배사와 송장번호를 알려 주세요";
const arrive = "물건이 도착하면 상태를 확인해 사진과 함께 알려 주세요";

describe("공급처에 전할 문구(COPY.md 60·73·145행, R457~R460)", () => {
  it.each<[string, Partial<NoticeFacts>, string, string, string]>([
    ["옵션이 다름", {}, "귤상점입니다. ", "감귤 5kg", ""],
    ["옵션이 상품명과 같은 말", { optionName: " 감귤 " }, "귤상점입니다. ", "감귤", ""],
    ["옵션이 비어 있음", { optionName: " " }, "귤상점입니다. ", "감귤", ""],
    ["상점명 없음", { businessName: null }, "", "감귤 5kg", ""],
    ["상품 연결 없음", { productName: null, optionName: null, supplierItemName: "귤 x 2" }, "귤상점입니다. ", "판매처 감귤", ""],
    ["품목명이 다름", { supplierItemName: "귤 x 2" }, "귤상점입니다. ", "감귤 5kg", "품목명은 귤 x 2입니다. "],
    ["품목명이 찍히는 이름과 같음", { supplierItemName: "감귤  5kg" }, "귤상점입니다. ", "감귤 5kg", ""],
    ["옵션을 뺀 이름과 품목명이 같음", { optionName: "감귤", supplierItemName: "감귤" }, "귤상점입니다. ", "감귤", ""],
    ["품목명이 상품명만 같음", { supplierItemName: "감귤" }, "귤상점입니다. ", "감귤 5kg", "품목명은 감귤입니다. "],
    ["상점명 없이 품목명이 다름", { businessName: null, supplierItemName: "귤 x 2" }, "", "감귤 5kg", "품목명은 귤 x 2입니다. "],
  ])("%s", (_name, change, hello, names, item) => {
    const value = { ...facts, ...change };
    expect([stopNotice(value, false), stopNotice(value, true), collectionNotice(value, "return"), collectionNotice(value, "exchange"), resumeNotice(value)]).toEqual([
      `${hello}주문 A-1 ${names} 2개에 취소 요청이 왔습니다. ${item}${ask}`,
      `${hello}주문 A-1 ${names} 2개는 취소됐습니다. ${item}${ask}`,
      `${hello}주문 A-1 ${names} 2개에 반품 요청이 왔습니다. ${item}${arrive}`,
      `${hello}주문 A-1 ${names} 2개에 교환 요청이 왔습니다. ${item}${arrive}`,
      `${hello}출고 중지를 부탁드린 주문 A-1 ${names} 2개는 취소가 없어졌습니다. ${item}다시 보내 주세요`,
    ]);
  });
  it.each([[1, "2개"], [2, "4개"], [3, "6개"], [null, "2개"]] as const)("{n}개는 판매처 주문 수량 2에 연결의 배수 %s를 곱한 %s다(R466)", (quantityMultiplier, count) => {
    const value = { ...facts, quantityMultiplier };
    for (const text of [stopNotice(value, false), stopNotice(value, true), collectionNotice(value, "return"), collectionNotice(value, "exchange"), resumeNotice(value)]) expect(text).toContain(`주문 A-1 감귤 5kg ${count}`);
  });
  it("기획이 준 예와 글자까지 같다(R457)", () => {
    expect(stopNotice({ businessName: "한우상점", orderNumber: "2026-1234", quantity: 1, productName: "국거리", optionName: "500g 2팩", marketplaceProductName: "", supplierItemName: "투쁠국거리 x 2", quantityMultiplier: null }, false))
      .toBe("한우상점입니다. 주문 2026-1234 국거리 500g 2팩 1개에 취소 요청이 왔습니다. 품목명은 투쁠국거리 x 2입니다. 아직 보내지 않으셨으면 출고를 멈추고 알려 주세요. 이미 보내셨으면 택배사와 송장번호를 알려 주세요");
  });
});

describe("전달함을 받는 때", () => {
  const state = (cancel_state: string | null, return_state: string | null, last_transition: string | null) => deliveryTransition({ cancel_state, return_state, last_transition });
  it("전하기를 기다리는 두 상태와, 전하지 않은 채 기한이 지난 확인 필요만 받는다", () => {
    expect(state("판매자전달대기", null, "TRN-CAN-23")).toBe("TRN-CAN-24");
    expect(state(null, "판매자회수안내대기", "TRN-RET-17")).toBe("TRN-RET-18");
    expect(state("판매자확인필요", null, "TRN-CAN-27")).toBe("TRN-CAN-47");
  });
  it.each(["TRN-CAN-06", "TRN-CAN-28", "TRN-CAN-47", null])("확인 필요의 마지막 사건이 %s이면 받지 않는다", last => {
    expect(state("판매자확인필요", null, last)).toBeNull();
  });
  it.each(["감지됨", "출고확인중", "판매처처리가능", "출고됨", "취소완료", "취소거부됨", "고객철회됨", "출고후취소확인"])("취소의 %s은 받지 않는다", value => {
    expect(state(value, null, "TRN-CAN-27")).toBeNull();
  });
  it.each(["접수감지", "회수진행", "검수대기", "판매처처리대기", "재발송대기", "처리완료", "거부완료", "고객철회됨"])("반품·교환의 %s은 받지 않는다", value => {
    expect(state(null, value, null)).toBeNull();
  });
});

it("저장된 클레임을 가리킬 수 없는 ID는 없는 클레임이고 대문자 ID는 같은 클레임이다", () => {
  expect(() => claimTarget("없는-클레임")).toThrow("NOT_FOUND");
  expect(claimTarget("0B9F3C1A-1B2C-4D3E-8F4A-5B6C7D8E9F0A")).toBe("0b9f3c1a-1b2c-4d3e-8f4a-5b6c7d8e9f0a");
});

it("DB의 40001만 412로 바꾸고 다른 DB 오류는 범주만 남긴 503이다", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const conflict = manualDeliveryError(Object.assign(new Error("원문"), { code: "40001" }), "t-1");
    expect([conflict.status, (await conflict.json()).code]).toEqual([412, "VERSION_CONFLICT"]); expect(log).not.toHaveBeenCalled();
    const failed = manualDeliveryError(Object.assign(new Error("원문"), { code: "40P01" }), "t-2");
    expect([failed.status, (await failed.json()).retryable]).toEqual([503, true]); expect(JSON.stringify(log.mock.calls)).not.toContain("원문");
  } finally { log.mockRestore(); }
});
