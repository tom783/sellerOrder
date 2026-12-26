"use client";
import "./dispatch-list.css";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { Button, controlClass } from "../controls/button.tsx";
import type { IndexProduct } from "../api.ts";
import check from "../icons/check.svg";
import type { ProductIndexProps } from "../product-index.tsx";
import { ReadStatus } from "../read-status.tsx";
import { useWorkData } from "../work-data.tsx";
import { DispatchPartial } from "./dispatch-partial.tsx";
import { DispatchRecheck } from "./dispatch-recheck.tsx";
import { pendingCheck, useDispatchState, useOffline, useStacked } from "./dispatch-state.tsx";
import { DispatchSummary } from "./dispatch-summary.tsx";
import { SearchEmpty } from "./search-empty.tsx";
import { useListNews } from "./task-check.tsx";

const groups = [["overdue", "밀린 발주"], ["today", "오늘 보낼 발주"], ["automatic", "저절로 나갈 발주"]] as const;

/** "보낼 발주"를 골랐을 때의 가운데 자리(T277-232). 아직 안 보낸 발주가 든 상품을 보이고, 쌓는 폭에서는 그 위에 발주 요약 카드를 둔다. */
export function DispatchList(props: ProductIndexProps) {
  const { home } = useWorkData();
  const scroll = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  const { state, query, visible, pageStatus } = props;
  useEffect(() => { if (visible && scroll.current) scroll.current.scrollTop = positions.current.get(query) ?? 0; }, [visible, query, state.status]);
  const { confirmed, seen, remember, nothing } = useDispatchState();
  const offline = useOffline(), stacked = useStacked();
  const check = pendingCheck(home.state), snapshot = home.state.status === "ready" ? home.state.data.snapshot : null;
  const answer = state.status === "ready" ? state.data : null;
  const past = seen?.query === query ? seen.page : null;
  // 다 확인하지 못했어도 이번에 읽은 줄이 있으면 보인다(R389).
  const live = answer && (!check || answer.items.length > 0) ? answer : null;
  useEffect(() => { if (live) remember(query, live); }, [live, query, remember]);
  // 읽는 동안에는 보던 목록을 둔다. 답에 읽은 줄이 없으면 발주 요약에도 없는 경우에만 남긴다(R384).
  const data = live ?? (state.status === "loading" || check && (snapshot === null || confirmed?.snapshot !== snapshot) ? past : null);
  // 목록과 발주 요약의 답을 모두 받은 뒤에 하나도 확인하지 못했다고 말한다(R385). 상품을 고른 넓은 폭에는 발주 요약이 없다.
  const answered = snapshot === null || state.status !== "loading" && (nothing === snapshot || !stacked && props.selectedId !== null);
  // 새로 읽은 기준이 또 만료돼 멈췄을 때도 같은 말로 다시 확인하게 한다(R393).
  const expired = state.status === "error" && state.error.restartList && !data;
  const failed = expired || check === "failed" && !data && !confirmed && answered;
  const partial = data ? data === live && (check !== null || data.homeSelection?.coverage !== "complete")
    : state.status === "ready" && (check === "failed" && confirmed !== null || check === "old" && query !== "");
  // 발주 요약의 답에 따라 실패 화면이 될 수 있으면 그 답까지 기다린다.
  const broken = state.status === "error" && (check !== "failed" || confirmed !== null) ? state.error : null;
  useListNews(failed || partial && check !== "checking" ? "said" : state.status === "loading" ? "reading" : "quiet");
  const unmatched = !!query && answer?.items.length === 0 && (data === live || failed || partial);
  const count = home.state.status === "ready" ? home.state.data.pendingDispatch : null;
  const rows = (group?: string) => data?.items.filter(item => item.pendingDispatch?.group === group) ?? [];
  const list = (items: IndexProduct[]) => <ul>{items.map(product => <li key={product.id}><Row product={product} selected={product.id === props.selectedId} href={props.productHref(product.id)} /></li>)}</ul>;
  return <>
    {stacked && <DispatchSummary />}
    <section className="product-index dispatch-index" aria-label="상품 목록">
      <div className="index-search">{props.search}</div>
      {!failed && props.notice && <p className="dispatch-index-note" role="status">{props.notice}</p>}
      <div className="product-results" ref={scroll} tabIndex={0} aria-label="상품 목록 스크롤" onScroll={() => { if (scroll.current && visible) positions.current.set(query, scroll.current.scrollTop); }}>
        {failed && <div className="dispatch-unchecked"><div role="alert"><h2>{offline ? "인터넷에 연결되지 않아 보낼 발주를 확인하지 못했어요" : "보낼 발주를 확인하지 못했어요"}</h2>
          <p><span>발주가 나갔는지도 지금은 알 수 없어요. </span><span>두 번 나가지 않게 다시 확인한 뒤 보내 주세요</span></p></div>
          <DispatchRecheck target="dispatch" error={home.state.status === "error" ? home.state.error : undefined} onRetry={home.retry} /></div>}
        {partial && <DispatchPartial heading asOf={home.state.status === "ready" ? home.state.data.asOf : undefined} />}
        {unmatched && <SearchEmpty incomplete={partial || check !== null} />}
        {!data && !failed && !partial && (broken ? <ReadStatus label="상품 목록" error={broken} onRetry={props.onRetry} /> : <Skeleton rows={8} />)}
        {data && <>
          {!query && live && !partial && count?.pendingBatchCount === 0 && <div className="dispatch-none"><h2>보낼 발주가 없어요</h2>
            {count.automaticBatchCount! > 0 && <p>발주서 {count.automaticBatchCount}장(주문 {count.automaticOrderCount}건)은 저절로 나가요</p>}</div>}
          {groups.map(([group, name]) => { const items = rows(group); return items.length > 0 && <section key={group} className="dispatch-index-group" aria-label={name}><h3>{name}</h3>{list(items)}</section>; })}
          {rows().length > 0 && <div className="dispatch-index-group">{list(rows())}</div>}
          {live && check === "checking" && <Skeleton rows={3} />}
          {live?.hasMore && <Button className="load-more" disabled={pageStatus.loading} onClick={props.onLoadMore}>{pageStatus.loading ? "상품 더 불러오는 중" : "상품 더 보기"}</Button>}
          {live && pageStatus.error && <ReadStatus label="다음 상품" error={pageStatus.error} onRetry={pageStatus.error.restartList ? props.onRetry : props.onLoadMore} />}
        </>}
      </div>
    </section>
  </>;
}

function Skeleton({ rows }: { rows: number }) {
  return <div className="dispatch-index-skeleton" role="status"><span className="sr-only">보낼 발주 불러오는 중입니다.</span>{Array.from({ length: rows }, (_, index) => <div key={index} aria-hidden="true"><i /><i /><i /></div>)}</div>;
}
function Row({ product, selected, href }: { product: IndexProduct; selected: boolean; href: string }) {
  const dispatch = product.pendingDispatch;
  const orders = dispatch ? [dispatch.pendingOrderCount > 0 && `보낼 주문 ${dispatch.pendingOrderCount}건`, dispatch.automaticOrderCount > 0 && `저절로 ${dispatch.automaticOrderCount}건`].filter(Boolean).join(" · ") : "";
  return <Link className={controlClass("row", "dispatch-row")} href={href} scroll={false} aria-current={selected ? "true" : undefined}>
    <span className="product-text"><strong>{product.name}{dispatch?.archived && <span>보관한 상품</span>}</strong>{orders && <span>{orders}</span>}</span>
    {selected && <span className="dispatch-check" aria-hidden="true" style={{ maskImage: `url("${check.src}")` }} />}
  </Link>;
}
