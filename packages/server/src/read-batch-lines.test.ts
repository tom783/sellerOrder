import { expect, it } from "vitest";
import { batchLine } from "./read-batch-lines.ts";

function expectExcludedWithoutReason(reason: string) {
  const line = batchLine({
    batch_id: "batch", order_item_id: "item", product_snapshot: "상품", option_snapshot: "옵션", quantity: 1,
    sale_option_id: null, product_id: null, included: false, exclusion_id: "exclusion", reason,
  }, 1, new Map());
  expect(line).toMatchObject({ included: false, exclusionReason: null, templateMissingColumns: [] });
}

it.each(["클레임 보류 사유 추가", "새 까닭"])("저장 계약에 없는 %s는 공개 사유 없이 제외로 남는다", expectExcludedWithoutReason);
it.each(["재조회 실패", "판매처에서 이미 발송됨", "거래처 상품 연결 끊김", "거래처 상품 바뀜", "거래처 품절"])(
  "T277-357의 %s는 소비자 검증 전 공개 사유 없이 제외로 남는다", expectExcludedWithoutReason,
);
