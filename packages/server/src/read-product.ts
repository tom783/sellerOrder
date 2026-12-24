import { z } from "zod";
import type { TenantContext } from "./transaction.ts";
import { ApiError } from "./problem.ts";
import type { S } from "./read-model.ts";
import { kstPeriod, type ReadQuery } from "./read-request.ts";
import type { ReadSourceRepository } from "./read-source.ts";

/** 상품 하나의 현재 값. 보관 상품도 연다: "활성"은 목록·판매 현황의 조건이다(DB.md §18.4 Q01). */
export async function readProduct(context: TenantContext, query: ReadQuery, productId: string, source: ReadSourceRepository): Promise<S["Product"]> {
  if (!z.uuid().safeParse(productId).success) throw new ApiError("NOT_FOUND");
  productId = productId.toLowerCase();
  const facts = await source.load(context);
  const product = [...facts.products, ...(facts.archivedProducts ?? [])].find(item => item.id === productId);
  if (!product) throw new ApiError("NOT_FOUND");
  const period = { ...kstPeriod(facts.asOf), ...(query.from ? { from: query.from, to: query.to! } : {}) };
  const revenue = (await source.revenue(context, facts, period, [productId])).get(productId)!;
  return {
    id: product.id, revision: product.revision, name: product.name, thumbnailUrl: null, optionCount: product.optionCount,
    salesChannels: product.channels, todoCount: product.todoCount, urgentCount: product.urgentCount, revenue,
    fulfillment: { supplierId: product.supplierId, scheduleTimes: product.scheduleTimes, timezone: "Asia/Seoul", inheritProductDefaults: false },
    // 공급처 발주 시각과 쉬는 날은 저장되지만(DB.md §27) 서버 읽기를 아직 잇지 않았다(T277-224). 상품에 켜진 시각만으로 시각이나 "예정 없음"을 만들지 않는다.
    nextDispatch: { state: "unknown", at: null, asOf: facts.asOf },
    lastCheckedAt: product.lastCheckedAt, stale: facts.coverage.products.stale,
  };
}
