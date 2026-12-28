import { deepStrictEqual } from "node:assert/strict";
import type { parse } from "yaml";

type Clause = Record<string, unknown>;
const guard = "x-claim-followup-guard";
const operations = ["markClaimResumeDelivered", "markClaimItemSentBack"];
/** 기존 스키마에 더한 조건의 수. HomeTaskDetail의 필드와 x-home-v2-guard 안의 목록은 withoutHomeV2가 통째로 뗀다. */
const guards: Record<string, number> = { OrderItem: 3, Notification: 1, Exception: 1, HomeTask: 10 };
const kindNote = " shipment_resume_notice(다시 보내 달라고 알리기)와 send_back_to_customer(회수한 물건을 고객에게 돌려보내기)는 끝난 클레임 하나가 원인이고(causeId) 대상은 그 상품주문 하나다. 앞의 것은 dueAt과 urgentAt이 함께 있거나 함께 없고, 뒤의 것은 둘 다 없어 긴급이 되지 않는다(x-claim-followup-contract).";
// getClaimManualMessage의 설명에서 더하거나 고친 문장만 이전 문구로 되돌린다.
const messageNotes: readonly (readonly [string, string])[] = [
  ["출고 중지 문구는 상점명·주문번호·상품·판매 옵션·수량·공급처 품목명, 판매자회수안내대기의 회수 문구는 상점명·주문번호·상품·판매 옵션·수량·공급처 품목명·사유·회수 송장으로 만든다. 세 문구의 이름과 문장은 함께 이 규칙을 따른다(R457~R460, 글의 원본은 COPY). ① 사업자명을 아직 넣지 않았으면 첫 문장 \"{상점명}입니다.\"만 빼고 문구를 준다. ② {상품}과 {판매 옵션}은 판매자가 정한 지금 이름이고, 상품이 연결되지 않은 주문이면 판매처의 상품명만 쓰고 판매 옵션과 품목명은 적지 않는다. {n}개는 내 판매 옵션 수량(판매처 주문 수량 × 상품 연결의 수량 배수), 연결되지 않은 주문이면 판매처 주문 수량이다(R466). 배수는 그 발주를 받은 공급처의 줄에 남긴 것이라 발주 뒤에 바뀐 배수를 쓰지 않는다(§26 읽는 차례). 적어 둔 공급처 품목명이 있고 앞의 이름과 다르면 \"주문 {주문번호}\"가 든 첫 문장 바로 뒤에 \"품목명은 {공급처 품목명}입니다.\"를 붙이고, 적어 두지 않았거나 같으면 붙이지 않는다. 품목명은 상품에 지금 정해진 공급처가 아니라 그 발주를 받은 공급처의 것이다. ③ 판매처 조회로 취소가 끝난 것이 확인됐을 때만 \"{n}개에 취소 요청이 왔습니다\" 대신 \"{n}개는 취소됐습니다\"로 쓴다. ④ 다시 보내 달라는 문구에도 {판매 옵션}을 적는다. ⑤ 판매 옵션이 상품명과 같은 말이면 적지 않는다. ⑥ 보낸 수량을 모르면(optionQuantity=null) 세 문구 모두 \"{n}개\" 자리에 \"건\"을 쓴다(R480). 취소 요청은 \"주문 {주문번호} {상품} {판매 옵션} 건에 취소 요청이 왔습니다\", 취소가 끝난 것이 확인됐으면 \"주문 {주문번호} {상품} {판매 옵션} 건은 취소됐습니다\", 회수 안내는 \"주문 {주문번호} {상품} {판매 옵션} 건에 반품 요청이 왔습니다\"(교환이면 교환), 다시 보내 달라는 글은 \"출고 중지를 부탁드린 주문 {주문번호} {상품} {판매 옵션} 건은 취소가 없어졌습니다\"다. 판매처 주문 수량은 문구에 넣지 않는다. 나머지 문장과 이름을 쓰는 법은 같다.", "출고 중지 문구는 상점명·주문번호·상품·수량, 판매자회수안내대기의 회수 문구는 상점명·주문번호·상품·수량·사유·회수 송장으로 만든다."],
  [" 판매자확인필요는 전하지 않은 채 기한이 지나 들어온 때(TRN-CAN-27)에만 판매자전달대기와 같은 출고 중지 문구로 답하고, 전한 뒤 기한이 지난 때(TRN-CAN-06), 기한이 지난 뒤 전달함을 누른 때(TRN-CAN-47), 직접 출고(TRN-CAN-28)는 409 INVALID_TRANSITION이다. 어느 쪽인지는 그 클레임이 판매자확인필요로 들어온 마지막 상태 전이 사건으로 가린다(T277-168).", ""],
  [" 고객철회됨이나 취소거부됨으로 끝난 취소는 그 취소로 생긴 다시 보내 달라고 알리기(shipment_resume_notice)가 열려 있을 때만 다시 보내 달라는 문구를 상점명·주문번호·상품·판매 옵션·수량·공급처 품목명으로 만든다(T277-168). 그 할 일이 닫혔으면 409 INVALID_TRANSITION이다. 돌려보내기에는 전할 문구가 없어 409다.", ""],
  ["위에 적은 때가 모두 아니면 409 INVALID_TRANSITION이다. 읽기만 하며 클레임 상태를 바꾸거나 전달 여부를 기록하거나 공유 시도를 만들지 않는다.", "해당 안내 상태가 아니면 409 INVALID_TRANSITION이다. 전달 여부를 기록하거나 공유 시도를 만들지 않는다."],
];

/** T277-168·285·289의 추가분만 확인하고 뗀 계약. 현재 모양은 claim-followup.contract.test.ts가 검증한다. */
export function withoutClaimFollowup(api: ReturnType<typeof parse>) {
  const all = api.components.schemas;
  delete api["x-claim-followup-contract"];
  delete api["x-app-dispatch-only-contract"];
  for (const path of ["/claims/{claimId}/resume-delivered", "/claims/{claimId}/sent-back"]) { deepStrictEqual(typeof api.paths[path], "object", path); delete api.paths[path]; }
  for (const screen of ["SCR-01", "SCR-08"]) api["x-screen-operations"][screen] = api["x-screen-operations"][screen].filter((name: string) => !operations.includes(name));
  for (const name of ["ClaimEndNotice", "PriorReturn", "ClaimFollowupResult", "ClaimFollowupConflict"]) { deepStrictEqual(typeof all[name], "object", name); delete all[name]; }
  for (const name of ["OrderItem", "Notification"]) {
    deepStrictEqual(all[name].required.includes("claimEndNotice"), false, `${name}.claimEndNotice는 선택 필드`);
    deepStrictEqual(typeof all[name].properties.claimEndNotice, "object", name);
    delete all[name].properties.claimEndNotice;
  }
  deepStrictEqual(all.OrderItem.required.includes("priorReturn"), false, "OrderItem.priorReturn는 선택 필드");
  deepStrictEqual(typeof all.OrderItem.properties.priorReturn, "object");
  delete all.OrderItem.properties.priorReturn;
  for (const [name, count] of Object.entries(guards)) {
    const clauses = all[name].allOf as Clause[];
    deepStrictEqual(clauses.filter(row => row[guard]).length, count, `${name}의 조건 수`);
    all[name].allOf = clauses.filter(row => !row[guard]);
  }
  deepStrictEqual(all.Notification.allOf, []);
  delete all.Notification.allOf;
  const kind = all.Exception.properties.kind;
  deepStrictEqual(kind.description.endsWith(kindNote), true);
  kind.description = kind.description.slice(0, -kindNote.length);
  const content = all.ClaimManualMessage["x-content-contract"];
  for (const key of ["resumeFields", "resumeWhen", "overdueWhen"]) { deepStrictEqual(typeof content[key], "object", key); delete content[key]; }
  const message = api.paths["/claims/{claimId}/manual-message"].get;
  for (const [now, before] of messageNotes) {
    deepStrictEqual(message.description.split(now).length, 2, now);
    message.description = message.description.replace(now, before);
  }
  return api;
}
