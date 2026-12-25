"use client";
import "./dispatch-list.css";
import Link from "next/link";
import { useEffect, useRef } from "react";
import type { IndexProduct } from "../api.ts";
import check from "../icons/check.svg";
import type { ProductIndexProps } from "../product-index.tsx";
import { ReadStatus } from "../read-status.tsx";
import { useWorkData } from "../work-data.tsx";
import { DispatchRecheck } from "./dispatch-recheck.tsx";
import { pendingCheck, useDispatchState, useOffline, useStacked } from "./dispatch-state.tsx";
import { DispatchSummary } from "./dispatch-summary.tsx";
import { SearchEmpty } from "./search-empty.tsx";

const groups = [["overdue", "밀린 발주"], ["today", "오늘 보낼 발주"], ["automatic", "저절로 나갈 발주"]] as const;

/** "보낼 발주"를 골랐을 때의 가운데 자리(T277-232). 아직 안 보낸 발주가 든 상품을 보이고, 쌓는 폭에서는 그 위에 발주 요약 카드를 둔다. */
export function DispatchList(props: ProductIndexProps) {
  const { home } = useWorkData();
  const scroll = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  const { state, query, visible, pageStatus } = props;
  useEffect(() => { if (visible && scroll.current) scroll.current.scrollTop = positions.current.get(query) ?? 0; }, [visible, query, state.status]);
  const { confirmed, seen, remember } = useDispatchState();
  const offline = useOffline();
  const check = pendingCheck(home.state);
  const live = state.status === "ready" && !check ? state.data : null;
  // 확인하지 못했는데 앞서 읽은 발주도 없으면 목록 대신 그 사실을 말한다(R385). 앞서 읽었으면 다시 읽는 동안에도 보던 목록을 둔다(R384).
  const failed = check === "failed" && !confirmed;
  const past = !failed && !live && (check || state.status === "loading") && seen?.query === query ? seen.page : null;
  const read = failed ? null : live ?? past ?? (state.status === "ready" && check !== "checking" ? state.data : null);
  const count = home.state.status === "ready" ? home.state.data.pendingDispatch : null;
  // 옛 응답에서 읽은 줄이 하나도 없으면 없다고 말하지 않고 빈 줄로 둔다.
  const blank = !query && read?.items.length === 0 && count?.pendingBatchCount === null;
  const data = blank ? null : read;
  useEffect(() => { if (live && !blank) remember(query, live); }, [live, blank, query, remember]);
  const incomplete = data !== null && (data.homeSelection?.coverage !== "complete" || live !== null && count?.pendingBatchCount === null);
  // 확인 중이거나 확인하지 못한 동안에도 걸린 검색어를 말하고 지울 수 있게 한다.
  const unmatched = !data && query !== "" && state.status === "ready" && state.data.items.length === 0;
  const rows = (group?: string) => data?.items.filter(item => item.pendingDispatch?.group === group) ?? [];
  const list = (items: IndexProduct[]) => <ul>{items.map(product => <li key={product.id}><Row product={product} selected={product.id === props.selectedId} href={props.productHref(product.id)} /></li>)}</ul>;
  return <>
    {useStacked() && <DispatchSummary />}
    <section className="product-index dispatch-index" aria-label="상품 목록">
      <div className="index-search">{props.search}</div>
      {!failed && props.notice && <p className="dispatch-index-note" role="status">{props.notice}</p>}
      <div className="product-results" ref={scroll} tabIndex={0} aria-label="상품 목록 스크롤" onScroll={() => { if (scroll.current && visible) positions.current.set(query, scroll.current.scrollTop); }}>
        {failed && <div className="dispatch-unchecked" role="alert"><h2>{offline ? "인터넷에 연결되지 않아 보낼 발주를 확인하지 못했어요" : "보낼 발주를 확인하지 못했어요"}</h2>
          <p><span>발주가 나갔는지도 지금은 알 수 없어요. </span><span>두 번 나가지 않게 다시 확인한 뒤 보내 주세요</span></p>
          <DispatchRecheck error={home.state.status === "error" ? home.state.error : undefined} onRetry={home.retry} /></div>}
        {unmatched && <SearchEmpty incomplete />}
        {!failed && !data && (blank || check === "checking" || state.status === "loading") && <div className="dispatch-index-skeleton" role="status"><span className="sr-only">보낼 발주 불러오는 중입니다.</span>{Array.from({ length: 8 }, (_, index) => <div key={index} aria-hidden="true"><i /><i /><i /></div>)}</div>}
        {!failed && !data && check !== "checking" && state.status === "error" && <ReadStatus label="상품 목록" error={state.error} onRetry={props.onRetry} />}
        {data && <>
          {incomplete && <p className="dispatch-index-note" role="status">할 일을 다 확인하지 못했어요 <button type="button" onClick={props.onRetry}>다시 확인하기</button></p>}
          {!query && count?.pendingBatchCount === 0 && <div className="dispatch-none"><h2>보낼 발주가 없어요</h2>
            {count.automaticBatchCount! > 0 && <p>발주서 {count.automaticBatchCount}장(주문 {count.automaticOrderCount}건)은 저절로 나가요</p>}</div>}
          {query && data.items.length === 0 && <SearchEmpty incomplete={incomplete} />}
          {groups.map(([group, name]) => { const items = rows(group); return items.length > 0 && <section key={group} className="dispatch-index-group" aria-label={name}><h3>{name}</h3>{list(items)}</section>; })}
          {rows().length > 0 && <div className="dispatch-index-group">{list(rows())}</div>}
          {live?.hasMore && <button className="load-more" type="button" disabled={pageStatus.loading} onClick={props.onLoadMore}>{pageStatus.loading ? "상품 더 불러오는 중" : "상품 더 보기"}</button>}
          {live && pageStatus.error && <ReadStatus label="다음 상품" error={pageStatus.error} onRetry={pageStatus.error.restartList ? props.onRetry : props.onLoadMore} />}
        </>}
      </div>
    </section>
  </>;
}

function Row({ product, selected, href }: { product: IndexProduct; selected: boolean; href: string }) {
  const dispatch = product.pendingDispatch;
  const orders = dispatch ? [dispatch.pendingOrderCount > 0 && `보낼 주문 ${dispatch.pendingOrderCount}건`, dispatch.automaticOrderCount > 0 && `저절로 ${dispatch.automaticOrderCount}건`].filter(Boolean).join(" · ") : "";
  return <Link className="dispatch-row" href={href} scroll={false} aria-current={selected ? "true" : undefined}>
    <span className="product-text"><strong>{product.name}{dispatch?.archived && <span>보관한 상품</span>}</strong>{orders && <span>{orders}</span>}</span>
    {selected && <span className="dispatch-check" aria-hidden="true" style={{ maskImage: `url("${check.src}")` }} />}
  </Link>;
}
