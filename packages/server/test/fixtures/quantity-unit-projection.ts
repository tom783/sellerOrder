import { deepStrictEqual } from "node:assert/strict";
import type { parse } from "yaml";

type Clause = Record<string, unknown>;
const guard = "x-quantity-unit-guard";
export const quantityUnitFields: Record<string, readonly string[]> = { OrderItem: ["optionQuantity", "listingQuantity"], BatchLine: ["optionQuantity"] };

/** T277-322의 추가분만 확인하고 뗀 계약. 현재 모양은 quantity-unit.contract.test.ts가 검증한다. */
export function withoutQuantityUnit(api: ReturnType<typeof parse>) {
  const all = api.components.schemas;
  deepStrictEqual(typeof api["x-quantity-unit-contract"], "object");
  delete api["x-quantity-unit-contract"];
  for (const [name, fields] of Object.entries(quantityUnitFields)) {
    for (const field of fields) {
      deepStrictEqual(all[name].required.includes(field), false, `${name}.${field}는 선택 필드`);
      deepStrictEqual(typeof all[name].properties[field], "object", `${name}.${field}`);
      delete all[name].properties[field];
    }
    deepStrictEqual(typeof all[name].properties.quantity.description, "string", `${name}.quantity의 설명`);
    delete all[name].properties.quantity.description;
  }
  const clauses = all.OrderItem.allOf as Clause[];
  deepStrictEqual(clauses.filter(row => row[guard]).length, 2, "OrderItem의 조건 수");
  all.OrderItem.allOf = clauses.filter(row => !row[guard]);
  // 뜻만 바로잡은 설명은 이전 글로 되돌린다.
  const restore = (target: Clause, key: string, now: string, before: string) => {
    deepStrictEqual((target[key] as string).split(now).length, 2, now);
    target[key] = (target[key] as string).replace(now, before);
  };
  restore(all.HomeProductDispatchRow.properties.quantity, "description", "내 판매 옵션 수량의 합(R466). 원본 줄이 하나라도 없거나 줄에 남긴 배수를 읽지 못하면 null이며 전체 coverage는 partial이다. 배수를 저장하기 전(T277-321)에는 현재 po_lines.quantity 합이고 그때는 배수가 모두 1이라 같은 수다.", "현재 po_lines.quantity 합. 원본 줄이 하나라도 없으면 null이며 전체 coverage는 partial이다.");
  restore(all.Revenue.properties.supplyCostAmount, "x-db-source", "내 판매 옵션 수량(x-quantity-unit-contract.reading), 공급가를 모르거나 배수를 읽지 못한 판매 제외", "order_items.quantity(구성/배수는 해당 옵션 스냅샷), 공급가 미상 제외");
  restore(all.Revenue.properties.missingCostSaleCount, "x-db-status", " 배수를 읽지 못한 판매도 센다(T277-322).", "");
  return api;
}
