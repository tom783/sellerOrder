"use client";
import { useCallback, useEffect, useState } from "react";
import type { z } from "zod";
import { ReadFailure, readApi } from "./api.ts";

export type ReadState<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "error"; error: ReadFailure };
export function useApiRead<T>(url: string | null, schema: z.ZodType<T>, visit = 0) {
  const load = useCallback((path: string, signal: AbortSignal) => readApi(path, schema, signal), [schema]);
  return useRead(url, load, visit);
}

/** visit이 바뀌면 같은 주소도 새 읽기로 보고, 답이 오기 전에는 앞의 값을 돌려주지 않는다. */
export function useRead<T>(url: string | null, load: (path: string, signal: AbortSignal) => Promise<T>, visit = 0) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ key: string; state: ReadState<T> }>({ key: "", state: { status: "loading" } });
  const key = `${url}|${version}|${visit}`;
  useEffect(() => {
    if (url === null) return;
    const controller = new AbortController();
    load(url, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ key, state: { status: "ready", data } });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ key, state: { status: "error", error: error instanceof ReadFailure ? error : new ReadFailure("정보를 불러오지 못했습니다.", true) } });
    });
    return () => controller.abort();
  }, [url, load, key]);
  const retry = useCallback(() => setVersion(previous => previous + 1), []);
  return { state: result.key === key ? result.state : { status: "loading" } as ReadState<T>, retry };
}
