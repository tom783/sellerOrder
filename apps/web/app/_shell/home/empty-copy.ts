/**
 * 할 일이 없거나 확인하지 못했을 때의 글과 보이는 조건(T277-233).
 * "기획 답 대기"는 확정 화면이나 COPY에 없어 개발 총괄의 말대로 임시로 정한 것이다. 답이 오면 이 파일만 고친다.
 */
import type { homeProductSalesPageSchema } from "../home-api.ts";
import type { z } from "zod";

/** COPY "고른 칸만 0건"과 "할 일 0건 안내". */
export const noTasks = (filter: string | null) => filter === "urgent" ? "먼저 확인할 일이 없어요" : filter === "remaining_todos" ? "남은 할 일이 없어요" : "지금 할 일이 없어요";

type Sales = z.infer<typeof homeProductSalesPageSchema>;
type Item = Sales["items"][number];
const number = (value: number) => value.toLocaleString("ko-KR");

/** 판매처 상태와 판매 현황의 글. 확정 화면(654:1190, 900:1460)의 글자 그대로다. COPY에 넣는 것은 기획이 맡았다. */
export const statusCopy = {
  connections: "판매처 상태", sales: "상품별 판매 현황",
  columns: ["상품", "판매 옵션 수", "파는 판매처", "최근 30일 판매 금액", "취소·반품 건수"],
  lastCollected: "마지막 수집",
  /** 기획 답 대기 2: 한 번도 수집하지 않은 판매처. */
  neverCollected: "기록 없음",
  /** 기획 답 대기 2: 해요체로 바뀔 수 있다. */
  noConnections: "연결된 판매처가 없습니다.",
  /** 기획 답 대기 2: 모르는 값. 0으로 적지 않는다. */
  unknown: "정보 없음", someUnknown: (count: number) => `미확인 ${number(count)}건 제외`,
  partial: "일부 자료만 확인", stale: "최근 정보 확인 필요", noProducts: "확인된 상품이 없습니다.",
};
/** 기획 답 대기 2: "연결됨"이 아닌 상태는 서버가 준 이름을 주의 색으로 보인다. */
export const connected = (state: string) => state === "연결됨";
/**
 * 판매 현황 제목 옆의 글. 휴대폰과 좁은 칸은 열 이름이 없어 무엇의 금액인지 함께 적는다.
 * 기획 답 대기 4: 서버의 순서는 할 일이 있는 상품이 앞이라, 할 일이 0건일 때만 "많은 순"이라고 적는다.
 */
export function salesNote(count: number | null, zero: boolean, table: boolean) {
  const order = zero ? table ? "판매 금액 많은 순" : "최근 30일 판매 금액 많은 순" : table ? "" : "최근 30일 판매 금액";
  return [order, count === null ? "" : `${number(count)}개 상품`].filter(Boolean).join(" · ");
}
/** 기획 답 대기 5: 같은 기준의 모든 쪽을 끝까지 읽었고 모든 상품의 값을 알 때만 더한다. 하나라도 모르면 null이다. */
export function optionTotal({ items, hasMore, productCount }: Pick<Sales, "hasMore" | "productCount"> & { items: Pick<Item, "salesOptionCount">[] }) {
  if (hasMore || productCount.value !== items.length) return null;
  return items.reduce<number | null>((sum, item) => sum === null || typeof item.salesOptionCount !== "number" ? null : sum + item.salesOptionCount, 0);
}
/** 기획 답 대기 3: 이번에 읽지 못한 쪽은 까닭 없이 숨기고, 읽는 중에는 빈 줄을 둔다. */
export const shownRead = (status: "loading" | "ready" | "error") => status === "ready" ? "show" : status === "loading" ? "wait" : "hide";
