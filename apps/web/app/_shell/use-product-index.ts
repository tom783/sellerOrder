"use client";
import { useState } from "react";
import { productPageSchema, sameProductSnapshot } from "./api.ts";
import { usePagedRead } from "./use-paged-read.ts";
export function useProductIndex(query: string, enabled: boolean, onExpire?: (code?: string) => boolean | void, waitForBody = false) {
  const [startedQuery, setStartedQuery] = useState<string | null>(null);
  // 같은 목록에서 다른 상품을 고를 때 기존 목록과 진행 중인 읽기를 유지한다.
  const activeQuery = enabled && (!waitForBody || startedQuery === query) ? query : null;
  if (startedQuery !== activeQuery) setStartedQuery(activeQuery);
  return usePagedRead(activeQuery === null ? null : `/v1/products?${activeQuery}`, productPageSchema, sameProductSnapshot, onExpire);
}
