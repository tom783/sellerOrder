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

/**
 * 기한의 종류를 아는 때의 까닭 글(COPY). 아직 부르는 곳이 없다: 지금 계약의 dueAt은 발송 기한인지 발주 시각인지 말해 주지 않는다.
 * 계약에 deadline(#274)이 들어오면 상세가 이 함수를 쓴다.
 */
export function deadlineText(kind: "shipping" | "dispatch", at: string, now: number): { text: string; passed: boolean } {
  if (Date.parse(at) <= now) return { text: kind === "shipping" ? "발송 기한이 지났어요. 발송을 확인해 주세요" : "발주 시각이 지났어요. 확인해 주세요", passed: true };
  return { text: kind === "shipping" ? `${whenLabel(at, now)}까지 발송을 확인해 주세요` : `${whenLabel(at, now)} 발주 전에 확인해 주세요`, passed: false };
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

/** 그 일을 처리하는 메뉴. 까닭 글에 이 메뉴의 아이콘을 쓴다. */
export function taskMenu(task: DetailTask): MenuId {
  if (task.taskKind?.startsWith("inventory_")) return "inventory";
  return task.taskKind && task.category !== "송장" || task.processingAction === "mapping" ? "products" : "sales";
}

/**
 * SERVICE_SPEC "줄의 배지" 표의 순서. 값은 API.md가 묶음과 함께 적은 처리 종류(taskKind와 같거나 processingAction)다.
 * 클레임은 취소·반품·교환이, mapping은 연결 필요·연결 확인이, 발주 준비는 빠진 칸이 계약에 없어 저마다 가장 앞 순서를 쓴다.
 */
const badgeRanks: Record<string, number> = {
  inventory_out_of_stock: 1, supplier_resolution: 1, claim_confirmation: 2, canceled_shipment: 3, mapping: 5,
  order_preparation: 7, mapping_missing_fields: 7, supplier_item_name_missing: 7, supply_connection_removed: 8, supply_product_reconfirmation: 8,
  inventory_low_stock: 9, inventory_discrepancy: 10, inventory_reconfirmation: 10, tracking_input: 11, tracking_confirmation: 11, self_ship_tracking_required: 11,
  template_input: 12, batch_confirmation: 13,
};
/** 처리 종류를 모르면 묶음과 종류로 알 수 있는 만큼만 정하고, 그것도 모르면 표의 뒤에 둔다. */
const badgeRank = (task: DetailTask) => badgeRanks[task.taskKind ?? ""] ?? badgeRanks[task.processingAction ?? ""]
  ?? (task.category === "클레임" ? 2 : task.group === "stock_claim" ? 1 : task.group === "connection_inventory" ? 5 : task.category === "송장" ? 11 : 14);
/** 목록 줄의 배지와 같은 순서: 급한 것 → 기한이 이른 것(없으면 뒤) → 배지 표의 순서. */
export function byBadgeOrder(a: DetailTask, b: DetailTask) {
  const due = (task: DetailTask) => task.dueAt === null ? Number.MAX_SAFE_INTEGER : Date.parse(task.dueAt);
  return Number(b.urgent) - Number(a.urgent) || due(a) - due(b) || badgeRank(a) - badgeRank(b);
}
