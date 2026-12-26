"use client";
import { useState } from "react";
import type { z } from "zod";
import type { ReadFailure } from "../api.ts";
import { useApiRead } from "../use-api-read.ts";

/** 상세의 값 하나. loading은 "확인 중", failed는 "확인 못 함"으로 보인다. last는 다시 읽기 전의 내용이다. */
export type Value<T> = { status: "loading"; last?: T } | { status: "failed" } | { status: "ready"; data: T };
export const valueText = <T,>(value: Value<T>, text: (data: T) => string | null) =>
  value.status === "loading" ? "확인 중" : (value.status === "ready" ? text(value.data) : null) ?? "확인 못 함";
/** 할 일과 따로 읽는 값과, 그 값만 다시 읽는 길. 무엇을 읽을지 모르면 error가 없고 다시 읽어도 소용없다. */
export type CheckedRead<T> = { value: Value<T>; error?: ReadFailure; retry: () => void };
/** 이름과 사진처럼 다시 읽는 동안 그대로 두어도 되는 것만 이것으로 읽는다. */
export const latest = <T,>(value: Value<T>) => value.status === "ready" ? value.data : value.status === "loading" ? value.last : undefined;

/** 할 일을 새로 확인할 때마다(round) 함께 다시 읽는다. 답이 오기 전에는 앞의 값을 이번에 확인한 값처럼 돌려주지 않는다. */
export function useCheckedRead<T>(url: string | null, schema: z.ZodType<T>, round: number): CheckedRead<T> {
  const { state, retry } = useApiRead(url, schema, round);
  const [kept, setKept] = useState<{ url: string | null; data: T } | null>(null);
  if (state.status === "ready" && kept?.data !== state.data) setKept({ url, data: state.data });
  const value: Value<T> = state.status === "ready" ? state : state.status === "error" ? { status: "failed" }
    : { status: "loading", last: kept && kept.url === url ? kept.data : undefined };
  return { value, error: state.status === "error" ? state.error : undefined, retry };
}
