import type { Selectable } from "kysely";
import type { Database } from "@sellerorder/db";
import type { S } from "./read-model.ts";

type Row<K extends keyof Database> = Selectable<Database[K]>;
/** 연결하면 발주될 주문이 0건이면 급하지 않다(API.md §21). */
export const mappingTaskUrgency = (waitingCount: number | null, urgent: boolean) => waitingCount === 0 ? false : urgent;
export type Claim = Pick<Row<"claims">, "id" | "order_item_id" | "kind" | "cancel_state" | "return_state" | "deadline_at" | "deadline_date_only">;
export type Run = Pick<Row<"fulfillment_runs">, "kind" | "state">;
export type DeadlineKind = S["HomeTaskDeadline"]["kind"];
/** 발송 확인(ship_check)은 저장이 받을 때(T277-242)까지 스냅샷에 넣지 않는다. */
export type BadgeKind = Exclude<S["HomeTaskBadgeKind"], "ship_check">;

/** 스냅샷에 고정하는 할 일의 값(DB.md §30.3). null은 없음이 아니라 확인하지 못함이다. */
export interface TaskValues {
  badgeKind: BadgeKind | null; deadlineKind: DeadlineKind | null; dueDateOnly: boolean | null; orderedAt: Date | null;
  claimType: S["HomeTaskClaim"]["type"] | null; claimShipped: boolean | null;
  missingFields: MissingField[] | null; claimState: string | null; claimTask: S["HomeTaskClaimKind"] | null;
  /** 대상이 클레임이 아닌 할 일의 클레임. 대상이 클레임이면 target이 곧 그것이다. */
  claimId: string | null;
  /**
   * 공급처의 답. self_ship은 답을 보이지 않는 할 일(송장 확인, 취소된 주문 출고, 회수)에도 넣는다. 그 발주를 전한 길이
   * 직접 출고라 공급처가 없다는 뜻이고, 이것이 없고 supplierId도 null이면 공급처를 모르는 것이다.
   */
  supplierAnswer: SupplierAnswer | null; supplierId: string | null;
  /** 이 할 일을 끝내면 발주될 주문. count가 0이면 확인된 0건이다. */
  waiting: { count: number; earliest: Date | null } | null;
  lastCollectedAt: Date | null; replacement: Row<"read_snapshot_tasks">["replacement_state"];
  shipment: { id: string; orderRevision: string } | null;
  /** 지금 연결된 공급처인데 그 발주를 연결로 올리지 않아 판매자가 알려야 하는지(DB.md §30.11). 직접 출고면 말할 것이 없다. */
  sentOutsideConnection?: boolean | null;
  /** 앞 반품·교환으로 받은 물건(DB.md §30.11). supplierId가 null이면 판매자가 받은 것이다. 없으면 확인하지 못한 것이다. */
  priorReturn?: "none" | { type: "return" | "exchange"; supplierId: string | null } | null;
  /** 돌려보내기(DB.md §30.11)에만 쓴다. 만드는 서버는 아직 없다. */
  sendBackSelfShip?: true | null;
}
export type MissingField = NonNullable<S["HomeTaskDetail"]["missingFields"]>[number];
export type SupplierAnswer = { state: S["HomeTaskSupplierAnswer"]["state"]; result: S["HomeTaskSupplierAnswer"]["result"]; answeredAt: Date | null };
export const unknownValues = (): TaskValues => ({ badgeKind: null, deadlineKind: null, dueDateOnly: null, orderedAt: null, claimType: null, claimShipped: null,
  missingFields: null, claimState: null, claimTask: null, claimId: null, supplierAnswer: null, supplierId: null, waiting: null, lastCollectedAt: null, replacement: null, shipment: null });

/** SCR-01 "줄의 배지"의 순서(API.md §21). 급함과 기한이 같을 때 앞선 것을 고른다. */
export const badgeOrder: readonly S["HomeTaskBadgeKind"][] = ["out_of_stock", "cancel_block", "cancel_check", "return_check", "exchange_check", "connection_required", "connection_check",
  "missing_supplier", "missing_order_time", "missing_item_name", "missing_sku", "supply_connection_removed", "supply_product_changed", "low_stock", "stock_discrepancy", "stock_check",
  "tracking_check", "tracking_input", "tracking_apply_check", "ship_check", "order_sheet_blank", "supplier_no_response"];

/** 계약의 길이를 넘는 이름을 자른다. 짝이 되는 글자의 가운데를 자르지 않는다. */
export const cut = (value: string, length: number) => {
  if (value.length <= length) return value;
  const short = value.slice(0, length - 1);
  return `${/[\uD800-\uDBFF]$/.test(short) ? short.slice(0, -1) : short}…`;
};
const local = (at: Date) => new Date(at.getTime() + 9 * 60 * 60_000).toISOString();
/** 날짜만 아는 기한은 한국 시간 그날의 끝(23:59:59.999)으로 저장한다(DB.md §27.8). */
export const isDateOnly = (at: Date) => local(at).endsWith("T23:59:59.999Z");
export const deadlineWhen = (at: Date, dateOnly: boolean): S["DispatchDeadline"] => ({ precision: dateOnly ? "date" : "datetime", date: local(at).slice(0, 10), at: dateOnly ? null : at.toISOString() });
/** DB의 infinity는 Date가 아니라 숫자로 온다. 언제인지 알 수 없으므로 모르는 기한으로 읽는다. */
export const finiteDate = (value: Date | null | undefined): Date | null => value instanceof Date && Number.isFinite(value.getTime()) ? value : null;
export const sameTime = (a: Date | null | undefined, b: Date | null | undefined) => { const left = finiteDate(a), right = finiteDate(b); return !!left && !!right && left.getTime() === right.getTime(); };

type Deadline = Pick<TaskValues, "deadlineKind" | "dueDateOnly">;
const unknownDeadline: Deadline = { deadlineKind: null, dueDateOnly: null };
/** 발주 시각은 늘 시각까지 안다. 날짜만인 값이면 발주 시각이 아니다. */
export const dispatchSchedule = (due: Date | null): Deadline => due === null || isDateOnly(due) ? unknownDeadline : { deadlineKind: "dispatch_schedule", dueDateOnly: false };
const sold = new Set(["발송처리완료", "수취인가림"]);

/**
 * 예외의 기한(due_at)에는 종류가 적혀 있지 않다. 원천의 기한과 같을 때만 그 종류로 말한다.
 * 교환 재발송은 교환 처리 기한만 쓰고 원 주문의 발송 기한을 쓰지 않는다(R374·R375).
 */
export function orderDeadline(due: Date | null, shippingDue: Date | null, run: Run | undefined, replacementClaim?: Claim): Deadline {
  if (due === null || !run) return unknownDeadline;
  if (run.kind === "replacement") return replacementClaim?.kind === "exchange" ? claimDeadline(due, replacementClaim, null, run) : unknownDeadline;
  return sameTime(due, shippingDue) ? { deadlineKind: "shipping", dueDateOnly: isDateOnly(due) } : unknownDeadline;
}
/** 클레임은 구분에 맞는 처리 기한만, 취소는 그것을 모를 때 아직 발송 처리되지 않은 원 주문의 발송 기한도 쓴다. */
export function claimDeadline(due: Date | null, claim: Claim, shippingDue: Date | null, run: Run | undefined): Deadline {
  if (due === null) return unknownDeadline;
  if (sameTime(due, claim.deadline_at)) return { deadlineKind: `${claim.kind as "cancel" | "return" | "exchange"}_claim`, dueDateOnly: claim.deadline_date_only };
  return usesShippingDue(claim, run) ? orderDeadline(due, shippingDue, run) : unknownDeadline;
}
/** 취소 처리 기한을 모를 때 발송 기한을 대신 쓰는 주문인지. 판매처에서 이미 발송 처리된 주문과 교환 재발송은 아니다. */
const usesShippingDue = (claim: Claim, run: Run | undefined) => claim.kind === "cancel" && !!run && run.kind !== "replacement" && !sold.has(run.state);
/** 할 일에 기한이 적혀 있지 않은 클레임이 쓸 기한(R439). 아는 처리 기한, 취소면 그다음은 발송 기한이다. */
export const claimDue = (claim: Claim, shippingDue: Date | null, run: Run | undefined): Date | null => finiteDate(claim.deadline_at) ?? (usesShippingDue(claim, run) ? shippingDue : null);

const shippedStates = new Set(["송장수령", "송장오류", "송장반영중", "반영확인필요", "발송처리완료", "수취인가림"]);
const waitingStates = new Set(["신규", "매칭필요", "발주대기", "발주보류"]);
/** 물건이 나갔는지. 발주서에 확정된 적이 있으면 기다리는 상태여도 나가지 않았다고 말하지 않는다. */
export function claimShipped(claim: Claim, run: Run | undefined, frozenInBatch: boolean): boolean | null {
  if (claim.cancel_state === "출고됨" || claim.cancel_state === "출고후취소확인" || run && shippedStates.has(run.state)) return true;
  if (claim.cancel_state === "판매처처리가능" || run?.state === "공급사불가" || run && waitingStates.has(run.state) && !frozenInBatch) return false;
  return null;
}
/** 보내기의 결과를 기다리는 발주서(DB.md §31.2). 그동안 온 취소는 감지됨으로 남는다. */
export const sendingStates: ReadonlySet<string> = new Set(["전송중", "사람확인대기", "판매자발송대기", "방확인대기"]);
const blocking = new Set(["판매자전달대기", "판매자확인필요", "판매처처리가능"]);
/** 상태 하나에 여러 할 일이 드는 때는 이행과 발주서의 상태로 가르고, 가르지 못하면 null이다. */
export function claimBadge(claim: Claim, shipped: boolean | null, run: Run | undefined, sending: boolean): BadgeKind | null {
  if (claim.kind === "return") return "return_check";
  if (claim.kind === "exchange") return "exchange_check";
  if (blocking.has(claim.cancel_state!)) return shipped === true ? null : "cancel_block";
  if (claim.cancel_state === "출고됨") return "cancel_check";
  // TRN-CAN-44(끝난 주문의 새 취소)와 TRN-CAN-46(보내는 중에 온 취소)만 감지됨에서 할 일이 된다.
  if (claim.cancel_state === "감지됨" && (sending || run?.state === "이행중단" || run?.state === "수취인가림")) return "cancel_check";
  return null;
}

/** 할 일 종류 하나가 배지 이름 하나와 같은 것. 연결과 클레임, 빠진 칸은 원천을 더 봐야 한다. */
const directBadges: Record<string, BadgeKind> = { supplier_item_name_missing: "missing_item_name", supplier_resolution: "out_of_stock", template_input: "order_sheet_blank",
  tracking_input: "tracking_check", tracking_confirmation: "tracking_apply_check", batch_confirmation: "supplier_no_response", inventory_out_of_stock: "out_of_stock",
  inventory_low_stock: "low_stock", inventory_discrepancy: "stock_discrepancy", inventory_reconfirmation: "stock_check",
  supply_connection_removed: "supply_connection_removed", supply_product_reconfirmation: "supply_product_changed" };
/** 구분이 클레임인 할 일은 클레임 배지만 받는다. */
export const directBadge = (action: string, category: S["HomeTaskCategory"]): BadgeKind | null => category === "클레임" ? null : directBadges[action] ?? null;

/**
 * R401: 재고 품절은 원인에 거래처가 있을 때만 급하거나 기한을 갖고, 급하면 기한이 있어야 한다. 어긋나면 DB나 계약이 거부한다.
 * 급하지 않은 일로 바꾸면 거짓이므로 저장하지 않고 확인하지 못한 할 일로 센다.
 */
export const stockUnconfirmed = (task: { action: string; urgent: boolean; dueAt: Date | null; stockCauses?: readonly string[] }) => task.action === "inventory_out_of_stock"
  && (task.urgent || task.dueAt !== null) && (task.dueAt === null || !task.stockCauses?.includes("trading_partner"));

export type Missing = { supplier_missing: boolean; schedule_missing: boolean; supplier_item_name_missing: boolean; sku_missing: boolean };
/** 걸린 옵션들의 빠진 칸 전부. 공급처, 발주 시각, 품목명, 상품 코드 순서다(API.md §21). 빠진 것이 없으면 이 목록으로 말할 것이 없어 null이다. */
export function missingFieldsOf(rows: readonly Missing[]): MissingField[] | null {
  const fields: MissingField[] = [];
  if (rows.some(row => row.supplier_missing)) fields.push("supplier");
  if (rows.some(row => row.schedule_missing)) fields.push("order_time");
  if (rows.some(row => row.supplier_item_name_missing)) fields.push("item_name");
  if (rows.some(row => row.sku_missing)) fields.push("sku");
  return fields.length ? fields : null;
}
const missingBadges: Record<MissingField, BadgeKind> = { supplier: "missing_supplier", order_time: "missing_order_time", item_name: "missing_item_name", sku: "missing_sku" };
/** 여러 칸이 빠졌으면 처음 것이 배지다. */
export const missingBadge = (rows: readonly Missing[]): BadgeKind | null => { const first = missingFieldsOf(rows)?.[0]; return first ? missingBadges[first] : null; };

/** 목록 줄의 순서(급한 것, 기한이 이른 것, 배지 표의 순서). 종류를 모르는 할 일은 같은 급함과 기한이면 앞에 둔다. */
export const compareListed = (a: { urgent: boolean; dueAt: Date | null; badgeKind: string | null }, b: typeof a) => {
  const due = (at: Date | null) => at?.getTime() ?? Infinity, rank = (kind: string | null) => badgeOrder.indexOf(kind as S["HomeTaskBadgeKind"]);
  return Number(b.urgent) - Number(a.urgent) || (due(a.dueAt) === due(b.dueAt) ? 0 : due(a.dueAt) - due(b.dueAt)) || rank(a.badgeKind) - rank(b.badgeKind);
};
export type BadgeTask = Pick<S["HomeTask"], "urgent" | "dueAt" | "badgeKind" | "deadline" | "claim" | "recommendedOrderQuantity">;
/** 한 줄의 할 일(고른 칸에 드는 것만) 가운데 하나를 골라 배지 재료를 만든다(R371). 하나라도 몰라 결과가 달라질 수 있으면 null이다. */
export function selectBadge(group: S["HomeTaskGroup"], tasks: readonly BadgeTask[]): S["HomeTaskBadge"] | null {
  // 종류를 모르는 할 일이 골라지면 배지 전체를 모르는 것이다.
  const listed = (task: BadgeTask) => ({ urgent: task.urgent, dueAt: task.dueAt === null ? null : new Date(task.dueAt), badgeKind: task.badgeKind ?? null });
  const chosen = tasks.reduce((best, task) => compareListed(listed(task), listed(best)) < 0 ? task : best);
  const kind = chosen.badgeKind, deadline = chosen.deadline ?? null, names = new Set(tasks.flatMap(task => task.badgeKind ? [task.badgeKind] : []));
  if (!kind || names.size < 2 && tasks.some(task => !task.badgeKind)) return null;
  if (group === "shipping_deadline" && deadline === null) return null;
  const claim = ["cancel_block", "cancel_check", "return_check", "exchange_check"].includes(kind);
  if (claim && !chosen.claim) return null;
  return { kind, multipleKinds: names.size > 1, deadline, ...(claim ? { claim: chosen.claim! } : {}),
    ...(kind === "low_stock" ? { recommendedOrderQuantity: chosen.recommendedOrderQuantity ?? null } : {}) };
}

type Dispatch = { scheduledAt: Date; earliestDeadline: Date | null };
/**
 * 먼저 확인할 일의 기한 가운데 asOf 뒤에 올 가장 이른 것. 처음부터 기한을 모르는 할 일은 빼고 아는 것끼리 견준다(R439).
 * 할 일과 발주서에는 가장 이른 기한 하나만 저장돼 있다. 그것이 지났고 걸린 기한이 여럿일 수 있으면 다음 기한이 언제인지 모른다(R435).
 * sources는 할 일마다 그 하나로 합쳤을 수 있는 기한의 수다. 없거나 null이면 몇 개인지 모르는 것이고 여럿으로 본다.
 */
export function nearestDeadline(tasks: readonly S["HomeTask"][], dispatches: ReadonlyMap<string, Dispatch>, asOf: string, complete: boolean,
  sources: ReadonlyMap<string, number | null> = new Map()): S["HomeNearestDeadline"] {
  const unknown = { state: "uncollected" as const, deadline: null };
  if (!complete) return unknown;
  const now = Date.parse(asOf);
  let best: { at: number; deadline: S["HomeTaskDeadline"] } | undefined, unnamed = Infinity, hidden = false;
  const offer = (at: Date, kind: DeadlineKind | null, dateOnly: boolean) => {
    if (at.getTime() <= now) return;
    if (kind === null) { unnamed = Math.min(unnamed, at.getTime()); return; }
    if (!best || at.getTime() < best.at) best = { at: at.getTime(), deadline: { kind, when: deadlineWhen(at, dateOnly) } };
  };
  for (const task of tasks) {
    if (!task.urgent) continue;
    let earliest = task.dueAt === null ? null : new Date(task.dueAt), kind = task.deadline?.kind ?? null, dateOnly = task.deadline?.when.precision === "date";
    if (task.group === "pending_dispatch") {
      const dispatch = task.target.id ? dispatches.get(task.target.id) : undefined;
      if (!dispatch) return unknown;
      offer(dispatch.scheduledAt, "dispatch_schedule", false);
      earliest = dispatch.earliestDeadline; kind = "shipping"; dateOnly = earliest !== null && isDateOnly(earliest);
    }
    if (earliest === null) continue;
    if (earliest.getTime() <= now && (sources.get(task.id) ?? Infinity) > 1) hidden = true;
    offer(earliest, kind, dateOnly);
  }
  if (hidden || unnamed < (best?.at ?? Infinity)) return unknown;
  return best ? { state: "scheduled", deadline: best.deadline } : { state: "none", deadline: null };
}
