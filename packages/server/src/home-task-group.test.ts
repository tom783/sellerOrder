import { describe, expect, it } from "vitest";
import { homeTaskGroup } from "./home-task-group.ts";

const base = { relation: "product" as const, category: "발주·상품" as const, action_key: "mapping", derived_on_read: false, urgent: false, due_at: null as Date | null };

describe("R345 고정된 할 일 묶음", () => {
  it("무관, 클레임, 품절과 보낼 발주는 먼저 맞는 규칙을 따른다", () => {
    expect(homeTaskGroup({ ...base, relation: "unrelated", category: "클레임", action_key: "send_batch", derived_on_read: true })).toBeNull();
    for (const action_key of ["supplier_resolution", "inventory_out_of_stock"]) expect(homeTaskGroup({ ...base, action_key, urgent: true })).toBe("stock_claim");
    expect(homeTaskGroup({ ...base, category: "클레임", action_key: "unknown" })).toBe("stock_claim");
    expect(homeTaskGroup({ ...base, action_key: "send_batch", derived_on_read: true, urgent: true })).toBe("pending_dispatch");
    expect(homeTaskGroup({ ...base, action_key: "send_batch" })).toBeUndefined();
    expect(homeTaskGroup({ ...base, action_key: "send_batch", urgent: true, due_at: new Date("2026-12-24T12:00:00Z") })).toBe("shipping_deadline");
  });
  it.each(["mapping", "mapping_missing_fields", "order_preparation", "dispatch_time_missing", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation",
    "inventory_low_stock", "inventory_discrepancy", "inventory_reconfirmation"])("%s의 긴급 및 일반 묶음", action_key => {
    expect(homeTaskGroup({ ...base, action_key })).toBe("connection_inventory");
    expect(homeTaskGroup({ ...base, action_key, urgent: true })).toBeUndefined();
    expect(homeTaskGroup({ ...base, action_key, urgent: true, due_at: new Date("2026-12-24T12:00:00Z") })).toBe("shipping_deadline");
  });
  it.each(["batch_confirmation", "kakao_delivery_confirmation", "supplier_upload_manual", "template_input", "tracking_input", "tracking_confirmation"])("%s의 긴급 및 일반 묶음", action_key => {
    expect(homeTaskGroup({ ...base, action_key })).toBe("other");
    expect(homeTaskGroup({ ...base, action_key, urgent: true })).toBeUndefined();
    expect(homeTaskGroup({ ...base, action_key, urgent: true, due_at: new Date("2026-12-24T12:00:00Z") })).toBe("shipping_deadline");
  });
  it("지원하지 않는 action은 기한이나 긴급 여부로 추정하지 않는다", () => {
    expect(homeTaskGroup({ ...base, action_key: "unknown" })).toBeUndefined();
    expect(homeTaskGroup({ ...base, action_key: "unknown", urgent: true, due_at: new Date() })).toBeUndefined();
  });
});
