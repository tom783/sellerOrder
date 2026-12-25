import type { MenuId } from "../navigation.ts";
import type { DetailTask } from "./product-tasks.ts";

const parts = (value: number) => Object.fromEntries(new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", year: "numeric",
}).formatToParts(value).map(part => [part.type, part.value]));
const dayAndTime = (at: string, now: number) => {
  const value = parts(Date.parse(at)), today = parts(now);
  return { time: `${value.hour}:${value.minute}`, date: `${value.month}월 ${value.day}일(${value.weekday})`,
    isToday: value.year === today.year && value.month === today.month && value.day === today.day };
};
/** COPY의 시각 표기: 오늘이면 "오늘 15:00", 아니면 "12월 26일(토) 18:00". */
export function whenLabel(at: string, now: number) {
  const { time, date, isToday } = dayAndTime(at, now);
  return `${isToday ? "오늘" : date} ${time}`;
}
/** 새로 읽지 못한 상세의 확인 시각. 오늘이 아니면 날짜도 적는다. */
export function checkedLabel(at: string, now: number) {
  const { time, date, isToday } = dayAndTime(at, now);
  return `${isToday ? time : `${date} ${time}`}에 확인한 내용이에요`;
}

const dispatchTimeKinds = ["mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation"];
/**
 * 까닭 글. 기한의 종류를 아는 때만 마감 안내를 쓰고, 모르면 서버가 준 까닭을 그대로 보인다.
 * 계약에 기한의 종류(#274의 deadline)가 들어오면 이 함수만 바꾼다.
 */
export function deadlineReason(task: DetailTask, now: number): { text: string; timed: boolean } {
  const at = task.dueAt;
  const kind = task.taskKind ? dispatchTimeKinds.includes(task.taskKind) ? "dispatch" : null : task.category === "송장" ? "shipping" : null;
  if (!at || !kind) return { text: task.reason, timed: false };
  if (Date.parse(at) <= now) return { text: kind === "shipping" ? "발송 기한이 지났어요. 발송을 확인해 주세요" : "발주 시각이 지났어요. 확인해 주세요", timed: false };
  return { text: kind === "shipping" ? `${whenLabel(at, now)}까지 발송을 확인해 주세요` : `${whenLabel(at, now)} 발주 전에 확인해 주세요`, timed: true };
}

const kindNames: Record<string, string> = {
  inventory_out_of_stock: "품절", inventory_low_stock: "안전재고 부족", inventory_discrepancy: "재고 불일치", inventory_reconfirmation: "재고 확인",
  supplier_item_name_missing: "품목명 없음", supply_connection_removed: "거래처 상품 연결 끊김", supply_product_reconfirmation: "거래처 상품 바뀜",
};
const groupNames: Record<string, string> = { stock_claim: "품절 · 취소·반품", connection_inventory: "연결 · 안전재고 확인" };
/** 할 일의 이름. 배지 이름과 1대1인 종류만 배지 이름을 쓰고 나머지는 묶음 이름을 쓴다. 계약에 badgeKind가 들어오면 이 함수만 바꾼다. */
export function taskName(task: DetailTask) {
  if (task.group === "shipping_deadline") return "발송 마감 임박";
  return kindNames[task.taskKind ?? ""] ?? groupNames[task.group ?? ""] ?? "그 밖에 확인할 일";
}

/** 그 일을 처리하는 메뉴. 까닭 글에 시각이 없을 때 이 메뉴의 아이콘을 쓴다. */
export function taskMenu(task: DetailTask): MenuId {
  if (task.taskKind?.startsWith("inventory_")) return "inventory";
  return task.taskKind ? "products" : "sales";
}

const kindRanks: Record<string, number> = {
  inventory_out_of_stock: 1, order_preparation: 7, mapping_missing_fields: 7, supplier_item_name_missing: 7,
  supply_connection_removed: 8, supply_product_reconfirmation: 8.5, inventory_low_stock: 9, inventory_discrepancy: 10, inventory_reconfirmation: 10.5,
};
const badgeRank = (task: DetailTask) => kindRanks[task.taskKind ?? ""]
  ?? (task.category === "클레임" ? 2 : task.group === "connection_inventory" ? 5 : task.category === "송장" ? 11 : 13);
/** 목록 줄의 배지와 같은 순서: 급한 것 → 기한이 이른 것(없으면 뒤) → 배지 표의 순서. */
export function byBadgeOrder(a: DetailTask, b: DetailTask) {
  const due = (task: DetailTask) => task.dueAt === null ? Number.MAX_SAFE_INTEGER : Date.parse(task.dueAt);
  return Number(b.urgent) - Number(a.urgent) || due(a) - due(b) || badgeRank(a) - badgeRank(b);
}
