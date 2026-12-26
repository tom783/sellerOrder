import { describe, expect, it } from "vitest";
import { recheckCopy } from "./recheck-copy.ts";

describe("다시 확인하기를 읽어 주는 글(COPY, R470·R483)", () => {
  it("이름은 무엇을 다시 읽는지로 시작하고 보이는 글이 그 안에 그대로 있다", () => {
    const names = (["tasks", "dispatch", "sent", "automatic", "sentAutomatic", "shops", "sales", "opened", "unrelated", "stock", "order", "collection", "returnReason", "exchangeReason", "contact"] as const).map(recheckCopy.name);
    expect(names).toEqual(["할 일 목록", "보낼 발주", "오늘 보낸 발주", "저절로 나갈 발주", "오늘 보낸 발주와 저절로 나갈 발주", "판매처 상태", "상품별 판매 현황", "열어 둔 할 일", "상품과 무관한 할 일", "재고", "주문의 판매처 상태", "회수 송장", "반품 까닭", "교환 까닭", "연락처와 보낼 문구"].map(what => `${what} 다시 확인하기`));
    expect(names.every(name => name.endsWith(recheckCopy.button))).toBe(true);
  });
  it("또 실패하면 한 문장이고, 기다려야 할 때만 언제 다시 누를 수 있는지 이어서 말한다", () => {
    expect([recheckCopy.again(0), recheckCopy.again(30), recheckCopy.wait(30)]).toEqual(["아직 확인하지 못했어요", "아직 확인하지 못했어요. 30초 뒤에 다시 확인할 수 있어요", "30초 뒤 다시 확인"]);
  });
});
