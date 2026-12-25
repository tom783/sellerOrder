"use client";
import { useCallback, useState } from "react";
import type { z } from "zod";
import type { ReadFailure } from "../api.ts";
import { homeProductSalesPageSchema, sameHomeSnapshot } from "../home-api.ts";
import type { ReadState } from "../use-api-read.ts";
import { usePagedRead } from "../use-paged-read.ts";
import { useAllPages } from "./use-all-pages.ts";

export type Sales = z.infer<typeof homeProductSalesPageSchema>;
/** 만료돼도 저절로 다시 시작하지 않는다. 만료만 답하는 서버에서 끝없이 읽지 않게 하려는 것이다. */
const stop = () => false;
const same = (a: Sales, b: Sales) => sameHomeSnapshot(a, b)
  && JSON.stringify([a.period, a.totals, a.productCount, a.workSort, a.sort, a.coverage]) === JSON.stringify([b.period, b.totals, b.productCount, b.workSort, b.sort, b.coverage]);

export type SalesRead = {
  state: ReadState<Sales>;
  /** 이 자리가 열렸다. 홈을 다시 읽기 전까지는 처음 한 번만 읽고, 칸을 옮겨도 읽은 것을 그대로 쓴다. */
  open: () => void;
  /** 처음부터 다시 읽는다. */
  retry: () => void;
  /** 상품을 일부만 읽고 멈췄거나, 판매자가 눌러 그 나머지를 읽는 중(busy)이다(R431). */
  rest: { error?: ReadFailure; busy: boolean; again: () => void } | null;
};
/** 상품별 판매 현황의 읽기. round는 홈을 읽은 회차이고, 바뀌면 앞의 값을 버린다. */
export function useSalesRead(round: number): SalesRead {
  const [asked, setAsked] = useState<number | null>(null);
  // 기간을 보내지 않으면 서버가 오늘을 넣은 최근 30일로 준다. 주소의 기간은 다른 화면의 것이라 "최근 30일" 열에 섞지 않는다.
  const read = usePagedRead(asked === round ? "/v1/home/product-sales?sort=work_priority&limit=100" : null, homeProductSalesPageSchema, same, stop, round);
  const { state, retry, loadMore, pageStatus } = read, page = state.status === "ready" ? state.data : null;
  // 합계의 옵션 수는 모든 쪽을 읽어야 안다.
  const repeated = useAllPages(page, read), stopped = page !== null && (pageStatus.error !== undefined || repeated);
  // 나머지를 처음부터 다시 읽는 동안에는 보이던 상품을 둔다. 홈 전체를 다시 읽는 때(round가 바뀜)에는 두지 않는다.
  const [kept, setKept] = useState<{ round: number; page: Sales } | null>(null);
  const held = kept?.round === round && !stopped && (!page || page.hasMore) ? kept.page : null;
  if (kept && !held) setKept(null);
  const shown = held ?? page, broken = held ? state.status === "error" : stopped;
  const error = state.status === "error" ? state.error : pageStatus.error;
  const [pressed, setPressed] = useState(false), done = shown !== null && !shown.hasMore;
  if (pressed && (broken || done || !shown)) setPressed(false);
  const again = () => {
    if (!broken) return;
    setPressed(true);
    // 만료됐거나 같은 쪽만 되풀이되면 이어 읽을 수 없다.
    if (held || repeated || error?.restartList) { setKept({ round, page: shown! }); retry(); } else void loadMore();
  };
  return {
    // 아직 한 줄도 없이 다음 쪽을 읽는 중이면 상품이 없다고 말하지 않는다.
    state: shown === null ? state : shown.items.length === 0 && shown.hasMore && !broken ? { status: "loading" } : { status: "ready", data: shown },
    open: useCallback(() => setAsked(round), [round]), retry,
    rest: broken || pressed ? { error: broken ? error : undefined, busy: !broken, again } : null,
  };
}
