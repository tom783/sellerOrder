"use client";
import { useCallback, useEffect, useState } from "react";
import type { z } from "zod";
import { ReadFailure, readApi } from "./api.ts";

export type ReadState<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "error"; error: ReadFailure };
export function useApiRead<T>(url: string | null, schema: z.ZodType<T>) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ key: string; state: ReadState<T> }>({ key: "", state: { status: "loading" } });
  const key = `${url}|${version}`;
  useEffect(() => {
    if (url === null) return;
    const controller = new AbortController();
    readApi(url, schema, controller.signal).then(data => setResult({ key, state: { status: "ready", data } })).catch(error => {
      if (!controller.signal.aborted) setResult({ key, state: { status: "error", error: error instanceof ReadFailure ? error : new ReadFailure("정보를 불러오지 못했습니다.", true) } });
    });
    return () => controller.abort();
  }, [url, schema, key]);
  const retry = useCallback(() => setVersion(previous => previous + 1), []);
  return { state: result.key === key ? result.state : { status: "loading" } as ReadState<T>, retry };
}
