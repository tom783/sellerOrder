"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { readApi, ReadFailure } from "./api.ts";
import type { ReadState } from "./use-api-read.ts";

type Page = { items: { id: string }[]; nextCursor: string | null; hasMore: boolean; asOf: string };
export function usePagedRead<T extends Page>(url: string | null, schema: z.ZodType<T>, sameSnapshot?: (a: T, b: T) => boolean, onExpire?: () => void) {
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState("");
  const key = `${url}|${version}`;
  const [result, setResult] = useState<{ key: string; state: ReadState<T> }>({ key: "", state: { status: "loading" } });
  const [pageStatus, setPageStatus] = useState<{ key: string; loading: boolean; error?: ReadFailure }>({ key: "", loading: false });
  const active = useRef<AbortController | null>(null);
  const loadingMore = useRef(false);
  useEffect(() => {
    if (url === null) return;
    const controller = new AbortController(); active.current = controller; loadingMore.current = false;
    readApi(url, schema, controller.signal).then(data => setResult({ key, state: { status: "ready", data } })).catch(error => {
      if (!controller.signal.aborted) {
        if (error instanceof ReadFailure && error.restartList && onExpire && ["snapshot", "homeSnapshot", "salesSnapshot"].some(name => new URL(url, "http://local.invalid").searchParams.has(name))) {
          onExpire(); setVersion(value => value + 1); setNotice(error.code === "CURSOR_EXPIRED" ? "목록 기준이 만료되어 처음부터 다시 확인합니다." : "목록 기준이 바뀌어 처음부터 다시 확인합니다.");
        } else setResult({ key, state: { status: "error", error } });
      }
    });
    return () => controller.abort();
  }, [url, schema, key, onExpire]);
  const state: ReadState<T> = result.key === key ? result.state : { status: "loading" };
  const retry = useCallback(() => setVersion(value => value + 1), []);
  const loadMore = useCallback(async () => {
    if (url === null || state.status !== "ready" || !state.data.hasMore || !state.data.nextCursor || active.current?.signal.aborted || loadingMore.current) return;
    loadingMore.current = true;
    const signal = active.current!.signal;
    const next = new URL(url, "http://local.invalid"); next.searchParams.set("cursor", state.data.nextCursor);
    setPageStatus({ key, loading: true });
    try {
      const page = await readApi(`${next.pathname}${next.search}`, schema, signal);
      if (signal.aborted) return;
      if (sameSnapshot && !sameSnapshot(state.data, page)) throw new ReadFailure("목록 기준이 바뀌었습니다.", true, 0, true);
      const seen = new Set(state.data.items.map(item => item.id));
      setResult({ key, state: { status: "ready", data: { ...state.data, nextCursor: page.nextCursor, hasMore: page.hasMore, items: [...state.data.items, ...page.items.filter(item => !seen.has(item.id))] } } });
      setPageStatus({ key, loading: false });
    } catch (error) {
      if (!signal.aborted) {
        if (error instanceof ReadFailure && error.restartList) {
          setNotice(error.code === "CURSOR_EXPIRED" ? "목록 기준이 만료되어 처음부터 다시 확인합니다." : "목록 기준이 바뀌어 처음부터 다시 확인합니다."); onExpire?.(); retry();
        } else setPageStatus({ key, loading: false, error: error instanceof ReadFailure ? error : new ReadFailure("다음 목록을 불러오지 못했습니다.", true) });
      }
    } finally { if (!signal.aborted) loadingMore.current = false; }
  }, [state, url, schema, key, sameSnapshot, onExpire, retry]);
  return { state, retry, loadMore, notice, pageStatus: pageStatus.key === key ? pageStatus : { key, loading: false } };
}
