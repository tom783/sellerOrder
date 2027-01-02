"use client";
import { useSearchParams } from "next/navigation";
import { productSchema } from "../api.ts";
import { useCheckedRead } from "./use-checked-read.ts";

/** 할 일에는 최근 30일을 쓰고, 상품 자체의 판매를 함께 보일 때만 주소의 기간을 쓴다. */
export function useTaskProduct(productId: string | null, round: number, displayPeriod = false) {
  const search = useSearchParams(), period = new URLSearchParams();
  if (displayPeriod) for (const key of ["from", "to"]) if (search.get(key)) period.set(key, search.get(key)!);
  return useCheckedRead(productId === null ? null : `/v1/products/${encodeURIComponent(productId)}${period.size ? `?${period}` : ""}`, productSchema, round);
}
