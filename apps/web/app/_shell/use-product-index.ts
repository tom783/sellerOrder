"use client";
import { productPageSchema, sameProductSnapshot } from "./api.ts";
import { usePagedRead } from "./use-paged-read.ts";
export function useProductIndex(query: string, enabled = true, onExpire?: () => void) { return usePagedRead(enabled ? `/v1/products?${query}` : null, productPageSchema, sameProductSnapshot, onExpire); }
