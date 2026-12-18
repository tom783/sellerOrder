"use client";
import { useSearchParams } from "next/navigation";
import { productSchema, type IndexProduct } from "./api.ts";
import { useApiRead } from "./use-api-read.ts";
import { ReadStatus } from "./read-status.tsx";

export function NextDispatch({ value }: { value: IndexProduct["nextDispatch"] }) {
  return <section className="next-dispatch" aria-label="다음 발주"><h2>다음 발주</h2><p>{!value ? "다음 발주 정보 미지원" : value.state === "none" ? "예정 없음" : value.state === "unknown" ? "확인되지 않음" : new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(new Date(value.at!))}</p>
    {value && <p>판정 기준 <time dateTime={value.asOf}>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }).format(new Date(value.asOf))}</time></p>}
  </section>;
}
export function NextDispatchRead({ productId }: { productId: string }) {
  const search = useSearchParams(); const period = new URLSearchParams();
  for (const name of ["from", "to"]) if (search.get(name)) period.set(name, search.get(name)!);
  const { state, retry } = useApiRead(`/v1/products/${encodeURIComponent(productId)}${period.size ? `?${period}` : ""}`, productSchema);
  return state.status === "ready" ? <NextDispatch value={state.data.nextDispatch} /> : <ReadStatus label="다음 발주" error={state.status === "error" ? state.error : undefined} onRetry={retry} />;
}
