"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { productPageSchema, readApi, ReadFailure, type IndexPage } from "./api.ts";
import type { ReadState } from "./use-api-read.ts";

export function useProductIndex(query: string) {
  const [version, setVersion] = useState(0);
  const key = `${query}|${version}`;
  const [result, setResult] = useState<{ key: string; state: ReadState<IndexPage> }>({ key: "", state: { status: "loading" } });
  const [pageStatus, setPageStatus] = useState<{ key: string; loading: boolean; error?: ReadFailure }>({ key: "", loading: false });
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController(); active.current = controller;
    readApi(`/v1/products?${query}`, productPageSchema, controller.signal).then(data => setResult({ key, state: { status: "ready", data } })).catch(error => {
      if (!controller.signal.aborted) setResult({ key, state: { status: "error", error } });
    });
    return () => controller.abort();
  }, [query, key]);
  const state: ReadState<IndexPage> = result.key === key ? result.state : { status: "loading" };
  const loadMore = useCallback(async () => {
    if (state.status !== "ready" || !state.data.hasMore || !state.data.nextCursor || active.current?.signal.aborted || (pageStatus.key === key && pageStatus.loading)) return;
    const signal = active.current!.signal;
    const params = new URLSearchParams(query); params.set("cursor", state.data.nextCursor);
    setPageStatus({ key, loading: true });
    try {
      const page = await readApi(`/v1/products?${params}`, productPageSchema, signal);
      if (signal.aborted) return;
      if (page.asOf !== state.data.asOf) throw new ReadFailure("상품 목록의 기준이 바뀌었습니다. 목록을 다시 불러와 주세요.", true, 0, true);
      const seen = new Set(state.data.items.map(item => item.id));
      setResult({ key, state: { status: "ready", data: { ...page, items: [...state.data.items, ...page.items.filter(item => !seen.has(item.id))] } } });
      setPageStatus({ key, loading: false });
    } catch (error) { if (!signal.aborted) setPageStatus({ key, loading: false, error: error instanceof ReadFailure ? error : new ReadFailure("다음 상품을 불러오지 못했습니다.", true) }); }
  }, [state, pageStatus, query, key]);
  return { state, retry: () => setVersion(value => value + 1), loadMore, pageStatus: pageStatus.key === key ? pageStatus : { key, loading: false } };
}
