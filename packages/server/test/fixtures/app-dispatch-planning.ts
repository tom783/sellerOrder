// 살아 있는 연결로 올린 발주에만 앱이 요청하고 알리는 규칙(T277-289)의 기획 글. 기획 원본(planning/index.json과 COPY.md, PR #340이 병합된 main dd7837a2)의 글을 그대로 옮겼다.
// 계약 시험은 기획 문서를 직접 읽지 않는다(CI의 계약 입력은 contracts 문서 셋). 기획의 글이 바뀌면 계약과 함께 고친다.
import type { PlannedTransition } from "./marketplace-dispatch-planning.ts";
/** TRN-ORD-22. 틀린 송장을 다시 넣어 달라고 요청하는 때. */
export const wrongTracking: PlannedTransition = { from: "송장수령", to: "송장오류", condition: "BR-010 형식·택배사 불일치·다른 상품주문과 중복(합포장은 1단계에서 지원하지 않음, DEC-016)", feedback: "예외함 “송장 확인 필요(이유)”", effects: "그 발주를 살아 있는 거래 연결로 올린 공급사의 화면에 재입력 요청. 미가입 공급처이거나 그렇게 올리지 않은 발주는(BR-024) 판매자가 고쳐 넣음. 파일로 전한 발주를 나중에 연결로 다시 올렸으면 올리기 전에 난 것은 요청하지 않음" };
/** TRN-ORD-23. 틀린 송장을 고쳐 넣는 때. */
export const fixedTracking: PlannedTransition & { event: string } = { from: "송장오류", to: "송장수령", event: "송장 수정 입력(또는 판매자 수정). 또는 겹친 다른 주문의 송장이 고쳐져 더는 겹치지 않음(시스템)", condition: "새 값 입력. 겹침이 저절로 풀린 때는 값을 바꾸지 않음", feedback: "“송장 수정됨”", effects: "재검증" };
/** COPY "송장 확인의 상세"의 뒤 문장. */
export const trackingCheckCopy = "연결된 공급처: 공급처에 다시 넣어 달라고 요청했어요. 직접 고쳐도 돼요 · 미가입 공급처이거나 연결로 보낸 발주가 아니거나 연결로 올리기 전에 틀린 것이면: 공급처에 확인하고 고쳐 주세요 · 직접 보낸 주문: 확인하고 고쳐 주세요";
/** COPY "연결됐지만 앱으로 알릴 수 없는 발주"의 자리와 글. */
export const outsideConnectionCopy = { where: "취소 차단, 다시 보내 달라고 알리기, 회수 안내, 송장 확인의 상세(지금 연결된 공급처일 때만)", line: "연결로 보낸 발주가 아니라서 앱으로 알릴 수 없어요" };
/** SCN-ORD-30의 결과 가운데 공급처 알림의 두 줄. */
export const shippedNoticeExpected = ["연결된 공급처에는 판매자가 송장을 넣었고 직접 보낸 주문이 아니면 보내지 말라는 말이 보인다", "연결 전에 파일로 전한 발주면 지금 연결된 공급처라도 알림을 보내지 않는다"];
