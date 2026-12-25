"use client";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { useApiRead } from "../use-api-read.ts";

/** 상세의 값 하나. loading은 "확인 중", failed는 "확인 못 함"으로 보인다. */
export type Value<T> = { status: "loading" } | { status: "failed" } | { status: "ready"; data: T };
export const valueText = <T,>(value: Value<T>, text: (data: T) => string | null) =>
  value.status === "loading" ? "확인 중" : (value.status === "ready" ? text(value.data) : null) ?? "확인 못 함";

/** 할 일을 새로 확인할 때마다 함께 다시 읽는다. 읽는 동안에는 앞의 내용을 남긴다. */
export function useCheckedRead<T>(url: string | null, schema: z.ZodType<T>, check: object | null) {
  const { state, retry } = useApiRead(url, schema);
  const seen = useRef(check);
  useEffect(() => {
    if (!check || seen.current === check) return;
    const again = seen.current !== null;
    seen.current = check;
    if (again) retry();
  }, [check, retry]);
  const [kept, setKept] = useState<{ url: string | null; data: T } | null>(null);
  if (state.status === "ready" && kept?.data !== state.data) setKept({ url, data: state.data });
  const value: Value<T> = state.status === "ready" ? state : state.status === "error" ? { status: "failed" }
    : kept?.url === url && url !== null ? { status: "ready", data: kept.data } : { status: "loading" };
  return { value, error: state.status === "error" ? state.error : undefined, retry };
}
