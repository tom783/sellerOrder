import { badgeKinds, type BadgeKind, type ClaimTask, type TaskDeadline } from "../home-api.ts";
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
/** 날짜만 알 때의 표기: 오늘이면 "오늘", 아니면 "12월 26일(토)". date는 한국 날짜 "2026-12-26"이다. */
export function dayLabel(date: string, now: number) {
  const { date: label, isToday } = dayAndTime(`${date}T12:00:00+09:00`, now);
  return isToday ? "오늘" : label;
}
/** 목록을 확인한 시각(COPY): "오늘 14:20에 확인". */
export const confirmedLabel = (at: string, now: number) => `${whenLabel(at, now)}에 확인`;
/** 기한이 끝나는 때. 날짜만 알면 한국 시간 그날이 끝날 때다. */
const deadlineEnd = ({ when }: TaskDeadline) => when.at === null ? Date.parse(`${when.date}T00:00:00+09:00`) + 86_400_000 : Date.parse(when.at);
export const deadlinePassed = (deadline: TaskDeadline, now: number) => deadlineEnd(deadline) <= now;
/** 새로 읽지 못한 상세의 확인 시각. 오늘이 아니면 날짜도 적는다. */
export function checkedLabel(at: string, now: number) {
  const { time, date, isToday } = dayAndTime(at, now);
  return `${isToday ? time : `${date} ${time}`}에 확인한 내용이에요`;
}

/** 기한의 표기. 날짜만 아는 기한에는 시각을 적지 않는다. */
export const dueLabel = ({ date, at }: TaskDeadline["when"], now: number) => at === null ? dayLabel(date, now) : whenLabel(at, now);
/**
 * 발송 마감의 까닭 글(COPY "상품 상세의 마감 안내"). 발송 기한과 발주 시각만 문구가 있어 나머지는 null이고, 부르는 쪽이 서버의 까닭을 쓴다.
 * timed는 글에 시각이 있는지다. 있으면 까닭 글의 아이콘이 시계다.
 */
export function deadlineText(deadline: TaskDeadline | null | undefined, now: number): { text: string; timed: boolean } | null {
  if (deadline?.kind !== "shipping" && deadline?.kind !== "dispatch_schedule") return null;
  const shipping = deadline.kind === "shipping", when = dueLabel(deadline.when, now);
  if (deadlinePassed(deadline, now)) return { text: shipping ? "발송 기한이 지났어요. 발송을 확인해 주세요" : "발주 시각이 지났어요. 확인해 주세요", timed: false };
  return { text: shipping ? `${when}까지 발송을 확인해 주세요` : `${when} 발주 전에 확인해 주세요`, timed: deadline.when.at !== null };
}

/** SERVICE_SPEC "줄의 배지" 표의 이름. 종류 하나에 이름 하나다. */
export const badgeNames: Record<BadgeKind, string> = {
  out_of_stock: "품절", cancel_block: "취소 차단", cancel_check: "취소 확인", return_check: "반품 확인", exchange_check: "교환 확인",
  connection_required: "연결 필요", connection_check: "연결 확인", missing_supplier: "공급처 없음", missing_order_time: "발주 시각 없음",
  missing_item_name: "품목명 없음", missing_sku: "상품 코드 없음", supply_connection_removed: "거래처 상품 연결 끊김", supply_product_changed: "거래처 상품 바뀜",
  low_stock: "안전재고 부족", stock_discrepancy: "재고 불일치", stock_check: "재고 확인", tracking_check: "송장 확인", tracking_input: "송장 입력",
  tracking_apply_check: "송장 반영 확인", order_sheet_blank: "발주서 빈칸", supplier_no_response: "공급처 응답 없음",
};
/** badgeKind가 없는 옛 응답에서도 배지 이름과 1대1인 종류. */
const oldKinds: Record<string, BadgeKind> = {
  inventory_out_of_stock: "out_of_stock", inventory_low_stock: "low_stock", inventory_discrepancy: "stock_discrepancy", inventory_reconfirmation: "stock_check",
  supplier_item_name_missing: "missing_item_name", supply_connection_removed: "supply_connection_removed", supply_product_reconfirmation: "supply_product_changed",
};
const groupNames: Record<string, string> = { pending_dispatch: "보낼 발주", shipping_deadline: "발송 마감 임박", stock_claim: "품절 · 취소·반품", connection_inventory: "연결 · 안전재고 확인" };
/** 할 일의 이름. 급해도 배지 이름을 쓰고(R433), 종류를 모르면 묶음 이름을 쓴다. 발송 마감의 상세로 여는 일은 종류가 없어 "발송 마감 임박"이다. */
export function taskName(task: DetailTask) {
  if (task.taskKind === "dispatch_after_due") return "발송 기한을 넘기는 발주";
  const kind = task.badgeKind ?? oldKinds[task.taskKind ?? ""];
  return kind ? badgeNames[kind] : groupNames[task.group ?? ""] ?? "그 밖에 확인할 일";
}
/** 클레임 할 일의 종류. 종류를 주지 않는 옛 서버에서는 처리 종류로 가려지는 취소된 주문 출고만 안다. */
export const claimTaskOf = ({ detail, processingAction }: Pick<DetailTask, "detail" | "processingAction">): ClaimTask | null | undefined =>
  detail?.claimTask === undefined && processingAction === "canceled_shipment" ? "canceled_shipment" : detail?.claimTask;
/** 할 일에 적을 기한. 취소된 주문 출고는 기한이 없어 그 자리에 바로 처리하라고 적는다(COPY). 기한의 종류를 주는 서버가 이름 붙이지 않은 기한은 적지 않는다(API.md §21). */
export function taskDue(task: DetailTask, now: number): { at: string | null; label: string } | null {
  if (claimTaskOf(task) === "canceled_shipment") return { at: null, label: "바로 처리해 주세요" };
  if (!task.deadline) return task.deadline === undefined && task.dueAt ? { at: task.dueAt, label: whenLabel(task.dueAt, now) } : null;
  return { at: task.deadline.when.at ?? task.deadline.when.date, label: dueLabel(task.deadline.when, now) };
}

/** 그 일을 처리하는 메뉴. 까닭 글에 이 메뉴의 아이콘을 쓴다. */
export function taskMenu(task: DetailTask): MenuId {
  if (task.taskKind?.startsWith("inventory_")) return "inventory";
  return task.taskKind && task.category !== "송장" || task.processingAction === "mapping" ? "products" : "sales";
}

/**
 * badgeKind가 없는 옛 응답에서 순서만 정하려고 짐작하는 종류. 값은 API.md가 묶음과 함께 적은 처리 종류(taskKind와 같거나 processingAction)다.
 * 클레임은 취소·반품·교환이, mapping은 연결 필요·연결 확인이, 발주 준비는 빠진 칸이 구별되지 않아 저마다 가장 앞 순서를 쓴다.
 */
const guessedKinds: Record<string, BadgeKind> = {
  ...oldKinds, supplier_resolution: "out_of_stock", claim_confirmation: "cancel_block", canceled_shipment: "cancel_check", mapping: "connection_required",
  order_preparation: "missing_supplier", mapping_missing_fields: "missing_supplier", tracking_input: "tracking_check", self_ship_tracking_required: "tracking_input",
  tracking_confirmation: "tracking_apply_check", template_input: "order_sheet_blank", batch_confirmation: "supplier_no_response",
};
const guess = (task: DetailTask): BadgeKind | undefined => guessedKinds[task.taskKind ?? ""] ?? guessedKinds[task.processingAction ?? ""]
  ?? (task.category === "클레임" ? "cancel_block" : task.group === "stock_claim" ? "out_of_stock" : task.group === "connection_inventory" ? "connection_required" : task.category === "송장" ? "tracking_check" : undefined);
/** 배지 표에서 몇 번째인가. 종류를 모르면 표의 뒤에 둔다. */
function badgeRank(task: DetailTask) {
  const kind = task.badgeKind ?? guess(task);
  return kind ? badgeKinds.indexOf(kind) : badgeKinds.length;
}
/** 목록 줄의 배지와 같은 순서: 급한 것 → 기한이 이른 것(없으면 뒤, 날짜만 알면 그날 끝) → 배지 표의 순서. 배지와 상세가 이 함수 하나를 쓴다. */
export function byBadgeOrder(a: DetailTask, b: DetailTask) {
  const due = (task: DetailTask) => task.deadline ? deadlineEnd(task.deadline) : task.dueAt === null ? Number.MAX_SAFE_INTEGER : Date.parse(task.dueAt);
  return Number(b.urgent) - Number(a.urgent) || due(a) - due(b) || badgeRank(a) - badgeRank(b);
}
