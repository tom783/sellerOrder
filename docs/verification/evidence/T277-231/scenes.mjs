// 앞뒤 캡처와 화면 검사가 함께 쓰는 장면. 자료는 모두 합성이다(tests/e2e/task-detail-data.ts).
import { claim, detailProduct, longName, lowStock, nameMissing, returned, shipping, tracking } from "../../../../tests/e2e/task-detail-data.ts";
const apple = { product: detailProduct({ name: "영주 부사 사과 5kg", thumbnailUrl: null }, 1056000) };
const unknownNext = { state: "unknown", at: null, asOf: "2026-12-24T05:20:00Z" };
export const scenes = {
  "shipping": { tasks: [shipping] },
  "low-stock": { tasks: [lowStock], ...apple },
  "low-stock-unknown": { tasks: [{ ...lowStock, recommendedOrderQuantity: null }], ...apple, inventory: null },
  "several": { tasks: [returned, shipping, claim] },
  "several-second": { tasks: [returned, shipping, claim], open: "품절 · 취소·반품 · 1건" },
  "several-stock": { tasks: [{ ...nameMissing, urgent: true }, lowStock], ...apple, open: "안전재고 부족 · 1건" },
  "stale": { tasks: [shipping], partialList: true, stale: true },
  "unread": { tasks: [shipping], failed: true },
  "unbuilt": { tasks: [claim] },
  "next-unknown": { tasks: [claim], product: detailProduct({ nextDispatch: unknownNext }) },
  "long": { tasks: [returned, shipping, claim, { ...claim, id: "claim-2", urgent: false, state: "열림", dueAt: "2026-12-26T09:30:00.000Z", reason: "고객이 배송지를 바꾸려고 취소했다가 다시 주문했어요. 공급처에 보낸 발주를 멈췄는지 확인하고 판매처에서 취소 요청을 처리해 주세요" }], product: detailProduct({ name: longName }), open: "품절 · 취소·반품 · 1건" },
  "tracking": { tasks: [tracking] },
  "long-value": { tasks: [{ ...shipping, products: [{ ...shipping.products[0], optionName: "로얄과 / 3kg / 선물 포장 / 손편지 카드 함께 / 보냉 상자에 아이스팩 두 개 / 새벽 도착 / 부재 시 경비실에 맡김" }] }] },
  "none": { tasks: [] },
};
