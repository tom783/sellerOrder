"use client";
import { z } from "zod";
import { homeSummarySchema } from "./home-api.ts";
import type { components } from "./seller-api.generated.ts";
import { useApiRead } from "./use-api-read.ts";

const businessNameSchema: z.ZodType<components["schemas"]["SellerBusinessName"]> = z.object({ businessName: z.string().min(1).nullable(), isSet: z.boolean() })
  .refine(value => value.isSet === (value.businessName !== null));
export type BusinessNameView = { state: "loading" } | { state: "failed" } | { state: "unset" } | { state: "set"; name: string };
export function useBusinessName(): BusinessNameView {
  const { state } = useApiRead("/v1/seller/business-name", businessNameSchema);
  if (state.status === "loading") return { state: "loading" };
  if (state.status === "error") return { state: "failed" };
  return state.data.businessName === null ? { state: "unset" } : { state: "set", name: state.data.businessName };
}

/** 메뉴에 붙일 먼저 확인할 일. 0이거나 확인 중이면 null이라 아무것도 보이지 않는다. */
export type UrgentView = { state: "count"; count: number } | { state: "failed" } | null;
/** 홈 요약 띠와 같은 수를 읽는다. 홈에서는 띠에 같은 수가 있어 읽지도 보이지도 않는다. */
export function useUrgent(away: boolean): UrgentView {
  const { state } = useApiRead(away ? "/v1/home/summary" : null, homeSummarySchema);
  if (!away || state.status === "loading") return null;
  if (state.status === "error") return { state: "failed" };
  const { urgent, taskCheckState } = state.data;
  if (urgent.state !== "known" || urgent.value === null) return taskCheckState === "checking" ? null : { state: "failed" };
  return urgent.value > 0 ? { state: "count", count: urgent.value } : null;
}
