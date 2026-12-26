/**
 * 할 일이 없거나 확인하지 못했을 때의 글과 보이는 조건(T277-233).
 * 확정 화면(654:1190, 900:1460)과 COPY에 없던 글과 조건은 기획 답 R414를 따른다.
 */
import type { dashboardSchema } from "../api.ts";
import type { homeProductSalesPageSchema } from "../home-api.ts";
import type { z } from "zod";
import { dayName } from "./dispatch-time.ts";

/** COPY "고른 칸만 0건"과 "할 일 0건 안내". */
export const noTasks = (filter: string | null) => filter === "urgent" ? "먼저 확인할 일이 없어요" : filter === "remaining_todos" ? "남은 할 일이 없어요" : "지금 할 일이 없어요";

type Sales = z.infer<typeof homeProductSalesPageSchema>;
type Item = Sales["items"][number];
const number = (value: number) => value.toLocaleString("ko-KR");

type Connection = z.infer<typeof dashboardSchema>["connections"][number];

/** 판매처 상태와 판매 현황의 글. */
export const statusCopy = {
  connections: "판매처 상태", sales: "상품별 판매 현황",
  columns: ["상품", "판매 옵션 수", "파는 판매처", "최근 30일 판매 금액", "취소·반품 건수"],
  lastCollected: "마지막 수집", stopped: "수집이 멈췄어요", neverCollected: "아직 한 번도 가져오지 못했어요", noConnections: "연결된 판매처가 없어요",
  connectionsUnread: "판매처 상태를 확인하지 못했어요", salesUnread: "판매 현황을 확인하지 못했어요",
  /** 기획 답 R431. 상품을 일부만 읽음, 파는 판매처가 없다고 확인됨(열 이름이 있는 표와 없는 줄). */
  salesPartial: "상품을 다 확인하지 못했어요", noChannels: "없음", noChannelsNamed: "파는 판매처 없음",
  /** 파는 판매처를 모르는데 열 이름이 없는 줄(COPY "휴대폰의 상품별 판매 현황"). 열 이름이 있는 표는 unknown이다. */
  unknownChannelsNamed: "파는 판매처 정보 없음",
  /** 모르는 값. 0으로 적지 않는다. */
  unknown: "정보 없음", someUnknown: (count: number) => `미확인 ${number(count)}건 제외`,
};
/**
 * 판매처의 상태를 판매자의 말로 바꾼다. 연결한 적이 없거나 해제한 판매처는 null이고 줄을 보이지 않는다.
 * 끊기는 날을 모르거나 이미 지난 때이면 날짜를 적지 않는다.
 */
export function connectionState({ state, credentialExpiresAt: until }: Pick<Connection, "state" | "credentialExpiresAt">, now: Date): { text: string; tone: "ok" | "wait" | "caution" } | null {
  switch (state) {
    case "연결됨": return { text: "연결됨", tone: "ok" };
    case "확인중": return { text: "연결 확인 중", tone: "wait" };
    case "만료임박": return { text: until && Date.parse(until) > now.getTime() ? `${dayName(until)}에 끊겨요` : "곧 끊겨요", tone: "caution" };
    case "재인증필요": return { text: "연결 끊김", tone: "caution" };
    case "연결실패": return { text: "연결하지 못함", tone: "caution" };
    case "미연결": case "해제됨": return null;
  }
}
/**
 * 값이 다 모이지 않았거나 최근 값이 아닐 때의 말. 둘 다이면 앞의 것만 적는다.
 * 응답의 asOf는 합계를 낸 시각이지 자료를 가져온 시각이 아니라서(API.md) "{시각}까지 가져온 값"이라고 적지 않는다.
 */
export const doubt = (coverage: Sales["coverage"], stale: boolean) => coverage === "partial" ? "아직 다 가져오지 못한 값이에요" : stale ? "최근 값이 아닐 수 있어요" : null;
/** 상품이 한 줄도 없을 때의 말. 판매처가 있는지 모르면(null) 연결하라고 하지 않는다. */
export const noProducts = (count: number | null, linked: boolean | null) => count !== 0 ? "상품을 확인하지 못했어요" : linked === false ? "판매처를 연결하면 상품이 들어와요" : "아직 상품이 없어요";
/**
 * 판매 현황 제목 옆의 글. 휴대폰과 좁은 칸은 열 이름이 없어 무엇의 금액인지 함께 적는다.
 * 서버의 순서는 할 일이 있는 상품이 앞이라, 할 일이 0건일 때만 "많은 순"이라고 적는다.
 */
export function salesNote(count: number | null, zero: boolean, table: boolean) {
  const order = zero ? table ? "판매 금액 많은 순" : "최근 30일 판매 금액 많은 순" : table ? "" : "최근 30일 판매 금액";
  return [order, count === null ? "" : `${number(count)}개 상품`].filter(Boolean).join(" · ");
}
/** 같은 기준의 모든 쪽을 끝까지 읽었고 모든 상품의 값을 알 때만 더한다. 하나라도 모르면 null이다. */
export function optionTotal({ items, hasMore, productCount }: Pick<Sales, "hasMore" | "productCount"> & { items: Pick<Item, "salesOptionCount">[] }) {
  if (hasMore || productCount.value !== items.length) return null;
  return items.reduce<number | null>((sum, item) => sum === null || typeof item.salesOptionCount !== "number" ? null : sum + item.salesOptionCount, 0);
}
/** 이번에 읽지 못한 쪽은 할 일이 0건인 날에만 한 줄로 말하고, 할 일이나 보낼 발주를 확인하지 못한 날에는 숨긴다. 그런 날에는 가운데에 "다시 확인하기"가 이미 있다. */
export const shownRead = (status: "loading" | "ready" | "error", zero: boolean) => status === "ready" ? "show" : status === "loading" ? "wait" : zero ? "say" : "hide";
