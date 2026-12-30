"use client";
import { useCallback, useState } from "react";
import { z } from "zod";
import { homeSummarySchema, taskCheck } from "./home-api.ts";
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

/** 홈 요약. 홈을 드나들 때마다 새로 읽고, 답이 오기 전에는 지난번 값을 돌려주지 않는다. round는 홈을 읽은 회차다. 홈과 함께 새로 읽을 것이 이 값을 쓴다. */
export function useHomeSummary(active: boolean) {
  const [visit, setVisit] = useState({ active, round: 0 });
  if (visit.active !== active) setVisit({ active, round: visit.round + 1 });
  const { state } = useApiRead(active ? "/v1/home/summary" : null, homeSummarySchema, visit.round);
  const retry = useCallback(() => setVisit(value => ({ ...value, round: value.round + 1 })), []);
  return { state, retry, round: visit.round };
}

/** 메뉴에 붙일 먼저 확인할 일. 0이거나 확인 중이면 null이라 아무것도 보이지 않는다. */
export type UrgentView = { state: "count"; count: number } | { state: "failed" } | null;
/** 홈 요약 띠와 같은 수를 같은 판단으로 읽는다. 홈에서는 띠에 같은 수가 있어 읽지도 보이지도 않는다. */
export function useUrgent(away: boolean, ready: boolean, unknownTasks: boolean): UrgentView {
  const [requested, setRequested] = useState(false);
  // 홈 밖에서 한 번 시작한 확인은 메뉴 사이를 이동해도 유지한다.
  const active = away && (ready || requested);
  if (requested !== active) setRequested(active);
  const { state } = useHomeSummary(active);
  if (!active || state.status === "loading") return null;
  const check = state.status === "error" ? "failed" : taskCheck(state.data, unknownTasks);
  if (state.status === "error" || check === "failed") return { state: "failed" };
  return check === "known" && state.data.urgent.value ? { state: "count", count: state.data.urgent.value } : null;
}
