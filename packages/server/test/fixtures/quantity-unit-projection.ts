import { deepStrictEqual } from "node:assert/strict";
import type { parse } from "yaml";

type Clause = Record<string, unknown>;
const guard = "x-quantity-unit-guard";
export const quantityUnitFields: Record<string, readonly string[]> = { OrderItem: ["optionQuantity", "listingQuantity"], BatchLine: ["optionQuantity", "excludedBeforeFirstSend"], ImportRow: ["optionQuantity", "listingQuantity", "quantityChangedFrom"], HomeTaskDetail: ["connectionIssue"], ClaimManualMessage: ["optionQuantity", "listingQuantity"] };

/** T277-322의 추가분만 확인하고 뗀 계약. 현재 모양은 quantity-unit.contract.test.ts가 검증한다. */
export function withoutQuantityUnit(api: ReturnType<typeof parse>) {
  const all = api.components.schemas;
  deepStrictEqual(typeof api["x-quantity-unit-contract"], "object");
  delete api["x-quantity-unit-contract"];
  for (const [name, fields] of Object.entries(quantityUnitFields)) {
    for (const field of fields) {
      deepStrictEqual((all[name].required ?? []).includes(field), false, `${name}.${field}는 선택 필드`);
      deepStrictEqual(typeof all[name].properties[field], "object", `${name}.${field}`);
      delete all[name].properties[field];
    }
  }
  for (const name of ["OrderItem", "BatchLine"]) {
    deepStrictEqual(typeof all[name].properties.quantity.description, "string", `${name}.quantity의 설명`);
    delete all[name].properties.quantity.description;
  }
  for (const [name, count] of [["OrderItem", 2], ["BatchLine", 1], ["ImportRow", 3], ["HomeTask", 1], ["ClaimManualMessage", 1]] as const) {
    const clauses = all[name].allOf as Clause[];
    deepStrictEqual(clauses.filter(row => row[guard]).length, count, `${name}의 조건 수`);
    all[name].allOf = clauses.filter(row => !row[guard]);
  }
  deepStrictEqual(all.ImportRow.allOf, []);
  delete all.ImportRow.allOf;
  deepStrictEqual(all.ClaimManualMessage.allOf, []);
  delete all.ClaimManualMessage.allOf;
  // 발주서 줄의 까닭에 하나를 더했다(R478).
  const excluded = all.BatchLine.properties.exclusionReason;
  deepStrictEqual(excluded.anyOf[0].enum.pop(), "QUANTITY_UNKNOWN");
  const labels = api["x-supplier-template-contract"].reasonPresentation;
  deepStrictEqual(labels.QUANTITY_UNKNOWN, "수량을 확인하지 못해 보내지 않음");
  delete labels.QUANTITY_UNKNOWN;
  // 뜻만 바로잡은 설명은 이전 글로 되돌린다.
  const restore = (target: Clause, key: string, now: string, before: string) => {
    deepStrictEqual((target[key] as string).split(now).length, 2, now);
    target[key] = (target[key] as string).replace(now, before);
  };
  restore(api.paths["/claims/{claimId}/manual-message"].get, "description", ' ⑦ R492의 경우 품목명과 수량은 마지막으로 실제 전달된 같은 줄을 따른다. 받은 줄 없이 확정 뒤 첫 전송 전에 제외된 줄만 남았으면 기존 문구의 수량 자리에 "건"을 쓴다. 이 제외만으로 알림 할 일이나 문구를 새로 만들지 않는다(§26).', "");
  restore(all.HomeProductDispatchRow.properties.quantity, "description", "내 판매 옵션 수량의 합(R466). 더한 주문 가운데 하나라도 수량을 모르면 null이고 화면은 \"수량 확인 못 함\"을 보인다(R478). 원본 줄이 없거나 수량을 모르는 줄이 든 것이며 전체 coverage는 partial이다. 확정 전 줄과 확정할 때 제외된 줄은 모름이 아니라 주문의 연결로 읽는다(x-quantity-unit-contract.reading.lineCases). 배수를 저장하기 전(T277-321)에는 현재 po_lines.quantity 합이고 그때는 배수가 모두 1이라 같은 수다.", "현재 po_lines.quantity 합. 원본 줄이 하나라도 없으면 null이며 전체 coverage는 partial이다.");
  restore(all.Revenue.properties.supplyCostAmount, "x-db-source", "내 판매 옵션 수량(x-quantity-unit-contract.reading), 공급가를 모르거나 배수를 읽지 못한 판매 제외", "order_items.quantity(구성/배수는 해당 옵션 스냅샷), 공급가 미상 제외");
  restore(all.Revenue.properties.missingCostSaleCount, "x-db-status", " 배수를 읽지 못한 판매도 센다(T277-322).", "");
  restore(all.Revenue.properties.salesLessSupplyCost, "x-db-source", "공급가를 계산한 동일 판매 부분집합의 salesAmount - supplyCostAmount(배수를 읽지 못한 판매는 공급가가 있어도 제외).", "공급가가 있는 동일 판매 부분집합의 salesAmount - supplyCostAmount.");
  restore(all.Import.properties.invalidRowCount, "x-db-source", ". 연결한 수량을 확인하지 못한 줄도 확인할 줄로 센다(R478)", "");
  restore(excluded, "description", " QUANTITY_UNKNOWN은 상품은 연결됐는데 연결한 수량을 확인하지 못한 주문이고 홈의 quantity_unknown과 같은 사실이다(R478).", "");
  restore(excluded, "x-db-status", ". QUANTITY_UNKNOWN의 저장은 T277-336", "");
  return api;
}
