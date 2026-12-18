"use client";
import { productPageSchema, sameProductSnapshot } from "./api.ts";
import { usePagedRead } from "./use-paged-read.ts";
export function useProductIndex(query: string) { return usePagedRead(`/v1/products?${query}`, productPageSchema, sameProductSnapshot); }
