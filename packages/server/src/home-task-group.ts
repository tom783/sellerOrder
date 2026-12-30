import type { Selectable } from "kysely";
import type { Database } from "@sellerorder/db";
import type { S } from "./read-model.ts";

type SnapshotTask = Pick<Selectable<Database["read_snapshot_tasks"]>, "relation" | "category" | "action_key" | "derived_on_read" | "urgent" | "due_at">;
const connection = new Set(["mapping", "mapping_missing_fields", "order_preparation", "supplier_item_name_missing", "supply_connection_removed",
  "supply_product_reconfirmation", "inventory_low_stock", "inventory_discrepancy", "inventory_reconfirmation"]);
const other = new Set(["batch_confirmation", "kakao_delivery_confirmation", "supplier_upload_manual", "template_input", "tracking_input", "tracking_confirmation"]);

/** null means unrelated; undefined means the stored evidence cannot be classified. */
export function homeTaskGroup(task: SnapshotTask): S["HomeTaskGroup"] | null | undefined {
  if (task.relation === "unrelated") return null;
  if (task.category === "클레임" || task.action_key === "supplier_resolution" || task.action_key === "inventory_out_of_stock") return "stock_claim";
  if (task.action_key === "send_batch") return task.derived_on_read ? "pending_dispatch" : task.urgent && task.due_at !== null ? "shipping_deadline" : undefined;
  if (task.action_key === "dispatch_time_missing") return task.urgent ? "shipping_deadline" : "connection_inventory";
  if (!connection.has(task.action_key) && !other.has(task.action_key)) return undefined;
  if (task.urgent) return task.due_at === null ? undefined : "shipping_deadline";
  return connection.has(task.action_key) ? "connection_inventory" : "other";
}
