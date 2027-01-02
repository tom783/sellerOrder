"use client";
import { homeTaskCheck } from "@sellerorder/contracts";
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { z } from "zod";
import { dashboardSchema, observation, readApi, ReadFailure } from "./api.ts";
import { homeSummarySchema, type CheckState } from "./home-api.ts";
import type { components as ShellSchemas } from "./api.generated.ts";
import type { components as SellerSchemas } from "./seller-api.generated.ts";
import { useApiRead, useRead } from "./use-api-read.ts";

const businessNameSchema: z.ZodType<SellerSchemas["schemas"]["SellerBusinessName"]> = z.object({ businessName: z.string().min(1).nullable(), isSet: z.boolean() })
  .refine(value => value.isSet === (value.businessName !== null));
export type BusinessNameView = { state: "loading" } | { state: "failed" } | { state: "unset" } | { state: "set"; name: string };
export function useBusinessName(): BusinessNameView {
  const { state } = useApiRead("/v1/seller/business-name", businessNameSchema);
  if (state.status === "loading") return { state: "loading" };
  if (state.status === "error") return { state: "failed" };
  return state.data.businessName === null ? { state: "unset" } : { state: "set", name: state.data.businessName };
}

function useReadVisit(active: boolean) {
  const [visit, setVisit] = useState({ active, round: 0 });
  if (visit.active !== active) setVisit({ active, round: visit.round + 1 });
  return [visit.round, setVisit] as const;
}

/** 홈 요약. 홈을 드나들 때마다 새로 읽고, 답이 오기 전에는 지난번 값을 돌려주지 않는다. round는 홈을 읽은 회차다. 홈과 함께 새로 읽을 것이 이 값을 쓴다. */
export function useHomeSummary(active: boolean) {
  const [round, setVisit] = useReadVisit(active);
  const { state } = useApiRead(active ? "/v1/home/summary" : null, homeSummarySchema, round);
  const retry = useCallback(() => setVisit(value => ({ ...value, round: value.round + 1 })), [setVisit]);
  return { state, retry, round };
}

const menuSummarySchema: z.ZodType<ShellSchemas["schemas"]["HomeMenuSummary"]> = z.strictObject({ urgent: observation, taskCheckState: z.enum(["complete", "failed"]) })
  .refine(value => (value.taskCheckState === "complete") === (value.urgent.state === "known"));

async function readUrgent(path: string, signal: AbortSignal): Promise<{ check: CheckState; count: number | null }> {
  try {
    const menu = await readApi(path, menuSummarySchema, signal, 200);
    return { check: menu.taskCheckState === "complete" ? "known" : "failed", count: menu.urgent.value };
  } catch (error) {
    if (!(error instanceof ReadFailure && error.httpStatus === 404 && error.code === "NOT_FOUND")) throw error;
  }
  const home = await readApi("/v1/home/summary", homeSummarySchema, signal);
  return { check: homeTaskCheck(home), count: home.urgent.value };
}

/** 메뉴에 붙일 먼저 확인할 일. 0이거나 확인 중이면 null이라 아무것도 보이지 않는다. */
export type UrgentView = { state: "count"; count: number } | { state: "failed" } | null;
/** 홈 요약 띠와 같은 수를 같은 판단으로 읽는다. 홈에서는 띠에 같은 수가 있어 읽지도 보이지도 않는다. */
export function useUrgent(away: boolean, ready: boolean, unknownTasks: boolean): UrgentView {
  const [requested, setRequested] = useState(false);
  // 홈 밖에서 한 번 시작한 확인은 메뉴 사이를 이동해도 유지한다.
  const active = away && (ready || requested);
  if (requested !== active) setRequested(active);
  const [round] = useReadVisit(active);
  const { state } = useRead(active ? "/v1/home/menu-summary" : null, readUrgent, round);
  if (!active || state.status === "loading") return null;
  if (state.status === "error" || unknownTasks || state.data.check === "failed") return { state: "failed" };
  return state.data.check === "known" && state.data.count ? { state: "count", count: state.data.count } : null;
}

/** 판매처 상태가 화면에 나온 회차와 기간에만 읽고, 같은 회차에서는 앞서 읽은 값을 쓴다. */
export function useHomeDashboard(active: boolean, round: number) {
  const search = useSearchParams(), period = new URLSearchParams();
  for (const key of ["from", "to"]) if (search.get(key)) period.set(key, search.get(key)!);
  const path = `/v1/dashboard?${period}`, key = `${round}|${path}`;
  const [asked, setAsked] = useState<string | null>(null);
  const read = useApiRead(active && asked === key ? path : null, dashboardSchema, round);
  return { ...read, open: useCallback(() => setAsked(key), [key]) };
}
