import { z } from "zod";
import type { TenantContext } from "./transaction.ts";
import { ApiError } from "./problem.ts";
import type { S } from "./read-model.ts";
import { kstPeriod, type ReadQuery } from "./read-request.ts";
import type { ReadSourceRepository } from "./read-source.ts";
import { productNextDispatch } from "./home-next-dispatch.ts";

/** 상품 하나의 현재 값. 보관 상품도 연다: "활성"은 목록·판매 현황의 조건이다(DB.md §18.4 Q01). */
export async function readProduct(context: TenantContext, query: ReadQuery, productId: string, source: ReadSourceRepository): Promise<S["Product"]> {
  if (!z.uuid().safeParse(productId).success) throw new ApiError("NOT_FOUND");
  productId = productId.toLowerCase();
  const facts = await source.load(context);
  const product = [...facts.products, ...(facts.archivedProducts ?? [])].find(item => item.id === productId);
  if (!product) throw new ApiError("NOT_FOUND");
  const period = { ...kstPeriod(facts.asOf), ...(query.from ? { from: query.from, to: query.to! } : {}) };
  const revenue = (await source.revenue(context, facts, period, [productId])).get(productId)!;
  const nextDispatch = await productNextDispatch(context, productId, new Date(facts.asOf));
  return {
    id: product.id, revision: product.revision, name: product.name, thumbnailUrl: null, optionCount: product.optionCount,
    salesChannels: product.channels, todoCount: product.todoCount, urgentCount: product.urgentCount, revenue,
    fulfillment: { supplierId: product.supplierId, scheduleTimes: product.scheduleTimes, timezone: "Asia/Seoul", inheritProductDefaults: false },
    nextDispatch,
    lastCheckedAt: product.lastCheckedAt, stale: facts.coverage.products.stale,
  };
}
