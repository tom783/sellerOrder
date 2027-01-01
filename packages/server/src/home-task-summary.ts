import type { Database } from "@sellerorder/db";
import type { Selectable } from "kysely";
import type { HomeFacts } from "./read-home.ts";
import { cut, stockUnconfirmed } from "./home-task-facts.ts";
import { ApiError } from "./problem.ts";
import { observed, type Coverage, type S } from "./read-model.ts";
import { homeTaskGroup } from "./home-task-group.ts";

type StoredTask = Selectable<Database["read_snapshot_tasks"]>;
export type TaskListingFields = Pick<StoredTask, "listing_source_id" | "listing_external_product_id" | "listing_product_name" | "option_name">;
export type HomeTaskCheckRow = TaskListingFields & Pick<StoredTask,
  "action_key" | "category" | "relation" | "derived_on_read" | "urgent" | "due_at" | "target_kind" | "facts_version" | "claim_id">;

export function storableHomeTasks(details: HomeFacts) {
  const tasks = details.tasks.filter(task => !stockUnconfirmed(task));
  const unconfirmed = details.tasks.length - tasks.length;
  if (unconfirmed) console.warn(JSON.stringify({ event: "home_unconfirmed_stock_cause", count: unconfirmed }));
  return { tasks, unconfirmed };
}

export function homeTaskSourceCoverage(coverage: Coverage, asOf: string, details: HomeFacts, unconfirmed: number): Coverage {
  return details.gaps.length || unconfirmed ? { state: "partial", asOf: coverage.asOf ?? asOf, stale: true } : coverage;
}

export function homeTaskCount(coverage: Coverage, value: number): S["CountObservation"] {
  if (coverage.state === "complete" && coverage.asOf === null) throw new ApiError("TEMPORARILY_UNAVAILABLE");
  return observed(value, coverage);
}

export function homeTaskTotals(rows: readonly { urgent: boolean }[], coverage: Coverage) {
  const urgent = rows.reduce((total, task) => total + Number(task.urgent), 0);
  return {
    urgent: homeTaskCount(coverage, urgent), remainingTodos: homeTaskCount(coverage, rows.length - urgent),
    taskCheckState: coverage.state === "complete" ? "complete" as const : "failed" as const,
  };
}

export const homeTaskReasons: Record<string, string> = {
  mapping: "판매와 상품의 연결을 확인해 주세요.", batch_confirmation: "발주 확인 응답을 확인해 주세요.",
  send_batch: "보낼 발주를 확인해 주세요.",
  kakao_delivery_confirmation: "발주서 카톡 전달을 확인해 주세요.", supplier_upload_manual: "발주서 업로드의 사람 확인이 필요합니다.",
  claim_confirmation: "클레임 처리를 확인해 주세요.", template_input: "필수 입력 칸을 확인해 주세요.",
  supplier_resolution: "품절 상품의 발주를 확인해 주세요.", tracking_input: "송장을 확인해 주세요.",
  tracking_confirmation: "송장 반영을 확인해 주세요.", canceled_shipment: "취소된 주문의 출고를 확인해 주세요.",
  collection_retry: "수집 지연을 확인해 주세요.", job_confirmation: "판매처 작업의 사람 확인이 필요합니다.",
  mapping_missing_fields: "상품의 발주 정보를 확인해 주세요.", order_preparation: "상품의 발주 준비를 확인해 주세요.",
  supplier_item_name_missing: "공급처 품목명을 확인해 주세요.", supply_connection_removed: "공급 상품 연결을 확인해 주세요.",
  dispatch_time_missing: "발주 시각이 없어 주문이 기다리고 있어요.",
  supply_product_reconfirmation: "공급 상품 연결을 다시 확인해 주세요.", inventory_out_of_stock: "재고 품절을 확인해 주세요.",
  inventory_low_stock: "안전재고를 확인해 주세요.", inventory_discrepancy: "재고 불일치를 확인해 주세요.", inventory_reconfirmation: "재고를 다시 확인해 주세요.",
  // 클레임이 끝난 뒤의 두 할 일(DB.md §30.11). 읽는 길만 있고 만드는 서버는 아직 없다.
  shipment_resume_notice: "공급처에 다시 보내 달라고 알려 주세요.", send_back_to_customer: "받은 물건을 고객에게 돌려보내 주세요.",
};
/** 상품과 연결되지 않은 할 일의 연결 줄. 스냅샷에 고정한 이름이다. 계약이 담지 못하는 옵션이면 undefined다. */
export function taskListing(row: TaskListingFields & Pick<HomeTaskCheckRow, "relation">): S["HomeTaskListing"] | undefined {
  if (row.relation !== "unlinked_sale" && row.relation !== "unlinked_claim" || row.listing_source_id === null || row.option_name === null || Array.from(row.option_name).length > 500) return undefined;
  const external = row.listing_external_product_id, name = row.listing_product_name!;
  if (external === null && Array.from(name).length > 200) return undefined;
  return { salesSourceId: row.listing_source_id, productName: cut(name, 200), optionName: row.option_name, listingIdentity: external === null
    ? { kind: "product_name", externalProductId: null, productNameRaw: name, optionText: row.option_name }
    : { kind: "external_product_id", externalProductId: external, productNameRaw: null, optionText: row.option_name } };
}

export function classifiedHomeTasks<T extends HomeTaskCheckRow>(rows: readonly T[], event: "home_unclassified_snapshot_tasks" | "home_unclassified_menu_tasks") {
  const accepted: T[] = [], counts: Record<string, number> = {};
  let unclassified = 0;
  for (const row of rows) {
    const knownAction = Object.hasOwn(homeTaskReasons, row.action_key);
    if (homeTaskGroup(row) === undefined || !knownAction
      || row.action_key === "supplier_item_name_missing" && row.due_at === null
      // 어느 클레임인지 모르면 처리할 곳을 열 수 없다. 확인하지 못한 할 일이다(API.md §21).
      || row.action_key === "canceled_shipment" && row.facts_version !== null && row.claim_id === null
      || row.relation === "unlinked_claim" && !taskListing(row)
      || row.target_kind === "mapping_group" && (row.listing_source_id === null
        || row.option_name === null
        || row.listing_external_product_id === null && (row.listing_product_name === null || Array.from(row.listing_product_name).length > 200))) {
      const action = knownAction ? row.action_key : "unknown";
      counts[action] = (counts[action] ?? 0) + 1;
      unclassified++;
    } else accepted.push(row);
  }
  if (unclassified) console.warn(JSON.stringify({ event, count: unclassified, counts }));
  return { rows: accepted, unclassified };
}

export function homeTaskClassifiedCoverage(coverage: Coverage, unclassified: number): Coverage {
  return unclassified ? { ...coverage, state: "partial", stale: true } : coverage;
}
