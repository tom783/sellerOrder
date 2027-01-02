/** "다시 확인하기"가 무엇을 다시 읽는지(COPY "다시 확인하기를 읽어 주는 글", R470·R483). 화면에는 보이지 않고 읽어 주기만 하는 글은 여기에만 둔다. */
const targets = {
  tasks: "할 일 목록",
  /** 가운데 목록, 발주 요약, 고른 상품의 발주 내역이 같다. */
  dispatch: "보낼 발주",
  /** 할 일이 0건인 날의 발주 기록. 이번에 읽지 못한 것만 이름에 넣는다. */
  sent: "오늘 보낸 발주", automatic: "저절로 나갈 발주", sentAutomatic: "오늘 보낸 발주와 저절로 나갈 발주",
  shops: "판매처 상태", sales: "상품별 판매 현황", recentSales: "최근 30일 판매", productDetails: "상품 상세",
  /** 할 일 하나를 연 상세의 맨 위. */
  opened: "열어 둔 할 일",
  unrelated: "상품과 무관한 할 일",
  stock: "재고", order: "주문의 판매처 상태", collection: "회수 송장", returnReason: "반품 까닭", exchangeReason: "교환 까닭", contact: "연락처와 보낼 문구", recipient: "받는 사람 정보",
} as const;
export type RecheckTarget = keyof typeof targets;
export const recheckCopy = {
  button: "다시 확인하기", wait: (seconds: number) => `${seconds}초 뒤 다시 확인`,
  /** 버튼의 이름. 기다리는 동안에도 바꾸지 않는다. */
  name: (target: RecheckTarget) => `${targets[target]} 다시 확인하기`,
  /** 눌렀는데 또 실패했을 때 한 번 읽는 말. */
  again: (seconds: number) => `아직 확인하지 못했어요${seconds > 0 ? `. ${seconds}초 뒤에 다시 확인할 수 있어요` : ""}`,
};
