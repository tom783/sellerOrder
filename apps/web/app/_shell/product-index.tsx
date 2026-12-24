"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { HomeFilter, IndexPage, IndexProduct, ReadFailure } from "./api.ts";
import { ReadStatus } from "./read-status.tsx";
import type { ReadState } from "./use-api-read.ts";
import { normalizeSearch } from "./api.ts";
import { homeFilters } from "./home-api.ts";
import { RevenueSummary, periodLabel, observationLabel } from "./read-format.tsx";
import { useSearchDraft } from "./search-draft.tsx";

export function ProductPhoto({ url, detail = false }: { url: string | null; detail?: boolean }) {
  return <span className={`product-photo${detail ? " product-photo-detail" : ""}`} aria-hidden="true">{url ? <img src={url} alt="" /> : <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4M12 11v10" stroke="currentColor" strokeWidth="1.5" /></svg>}</span>;
}

export function ProductIndexRow({ product, selected, href }: { product: IndexProduct; selected: boolean; href: string }) {
  return <Link className="product-index-row" href={href} scroll={false} aria-current={selected ? "true" : undefined}>
    <ProductPhoto url={product.thumbnailUrl} />
    <span className="product-text"><strong>{product.name}</strong><span>{product.optionCount}개 옵션{product.todoCount > 0 ? ` · 할 일 ${product.todoCount}개` : ""}</span>
      <RevenueSummary label="표시 기간 판매 금액" revenue={product.revenue} />
      {product.workSortRevenue && <RevenueSummary label="정렬 30일" revenue={product.workSortRevenue} />}
      {(product.stale || product.revenue.stale) && <span>최근 정보 확인 필요{product.lastCheckedAt ? ` · ${new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(product.lastCheckedAt))}` : ""}</span>}
    </span>
    <span className="product-flags">{product.urgentCount > 0 && <span className="urgent">긴급 {product.urgentCount}</span>}{selected && <span aria-hidden="true">✓</span>}</span>
  </Link>;
}

function ProductSearch({ onSearch }: { onSearch: (value: string) => void }) {
  const { draft, setDraft } = useSearchDraft();
  const [error, setError] = useState("");
  return <form className="product-search" role="search" aria-label="상품명 검색" onSubmit={(event: FormEvent) => { event.preventDefault(); const value = normalizeSearch(draft); if (Array.from(value).length > 200) { setError("검색어는 200자 이내로 입력해 주세요."); return; } if (draft && !value) { setError("검색어에 공백만 넣을 수 없습니다."); return; } setError(""); onSearch(value); }}>
    <input aria-label="상품명 검색" type="search" maxLength={200} placeholder="상품명 검색" aria-invalid={Boolean(error)} value={draft} onChange={event => setDraft(event.target.value)} />
    <button type="submit">검색</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}

/** 할 일 표시줄과 상품 목록이 함께 쓰는 틀. 같은 자리에서 내용만 바꾸면 검색 입력칸이 그대로 남아 초점과 글자 조합이 끊기지 않는다. */
export function IndexFrame({ label, title, hidden, onSearch, children }: { label: string; title: string; hidden?: boolean; onSearch: (value: string) => void; children: ReactNode }) {
  return <section className="product-index" hidden={hidden} aria-label={label}>
    <div className="index-heading"><h2>{title}</h2></div>
    <div className="index-search"><ProductSearch onSearch={onSearch} /></div>
    {children}
  </section>;
}

export type ProductIndexProps = {
  state: ReadState<IndexPage>; query: string; selectedId: string | null; visible: boolean;
  productHref: (id: string) => string; onSearch: (value: string) => void; onRetry: () => void;
  onLoadMore: () => void; pageStatus: { loading: boolean; error?: ReadFailure };
  onConnections: (snapshot: string) => void; notice: string;
  homeFilter?: HomeFilter | null; onClearFilter?: () => void; onUnrelated?: () => void;
};
export const productFrame = (props: ProductIndexProps) => ({ label: "상품 목록", title: "제품", hidden: !props.visible, onSearch: props.onSearch });
export function ProductIndex(props: ProductIndexProps) {
  return <IndexFrame {...productFrame(props)}><ProductIndexContent {...props} /></IndexFrame>;
}
export function ProductIndexContent(props: ProductIndexProps) {
  const scroll = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  useEffect(() => {
    if (props.visible && scroll.current) scroll.current.scrollTop = positions.current.get(`${props.query}|${props.homeFilter ?? ""}`) ?? 0;
  }, [props.visible, props.query, props.homeFilter, props.state.status]);
  const items = props.state.status === "ready" ? props.state.data.items : [];
  return <>
    {props.state.status === "ready" && <div className="index-summary">
      {props.state.data.connectionSummary ? <button type="button" aria-label={`연결 필요 ${props.state.data.connectionSummary.totalCount}개`} aria-describedby="connection-summary-time" onClick={() => props.onConnections(props.state.status === "ready" ? props.state.data.connectionSummary!.snapshot : "")}>연결 필요 {props.state.data.connectionSummary.totalCount}개<span id="connection-summary-time"> · <time dateTime={props.state.data.connectionSummary.asOf}>{observationLabel(props.state.data.connectionSummary.asOf)}</time> 기준</span></button> : <p>연결 필요 수 미지원</p>}
      {props.state.data.workSort && items.every(item => item.workSortRevenue) ? <p>정렬 30일 · {periodLabel(props.state.data.workSort.period)}</p> : <p>작업 우선 정렬 정보 미지원</p>}
      {items[0] && <p>표시 기간 · {periodLabel(items[0].revenue.period)}</p>}
    </div>}
    {props.homeFilter && <div className="home-filter-bar" role="status"><strong>{homeFilters.find(filter => filter.value === props.homeFilter)?.label}</strong>{props.state.status === "ready" && props.state.data.homeSelection && <span>{props.state.data.homeSelection.total.state === "known" ? `${props.state.data.homeSelection.total.value}개 상품` : "상품 수 확인 중"}</span>}<button type="button" onClick={props.onClearFilter}>풀기</button></div>}
    {props.notice && <p role="status">{props.notice}</p>}
    <div className="product-results" ref={scroll} tabIndex={0} aria-label="상품 목록 스크롤" onScroll={() => { if (scroll.current && props.visible) positions.current.set(`${props.query}|${props.homeFilter ?? ""}`, scroll.current.scrollTop); }}>
      {props.homeFilter && props.homeFilter !== "today_dispatch" && props.state.status === "ready" && props.state.data.homeSelection?.unrelatedTodos && (() => {
        const count = props.state.data.homeSelection.unrelatedTodos;
        return count.state === "known" && count.value === 0 ? null : <button type="button" className="unrelated-tasks" onClick={props.onUnrelated}>상품과 무관한 할 일 {count.state === "known" ? `${count.value}건` : "확인 중"}</button>;
      })()}
      {props.state.status === "loading" && <ReadStatus label="상품 목록" />}
      {props.state.status === "error" && <ReadStatus label="상품 목록" error={props.state.error} onRetry={props.onRetry} />}
      {props.state.status === "ready" && <>
        {items.length === 0 ? <p className="index-empty" role="status">{props.query ? "검색한 상품이 없습니다." : "등록된 상품이 없습니다."}</p> : <ul aria-label="상품 검색 결과">{items.map(product => <li key={product.id}><ProductIndexRow product={product} selected={product.id === props.selectedId} href={props.productHref(product.id)} /></li>)}</ul>}
        {props.state.data.hasMore && <button className="load-more" type="button" disabled={props.pageStatus.loading} onClick={props.onLoadMore}>{props.pageStatus.loading ? "상품 더 불러오는 중" : "상품 더 보기"}</button>}
        {props.pageStatus.error && <ReadStatus label="다음 상품" error={props.pageStatus.error} onRetry={props.pageStatus.error.restartList ? props.onRetry : props.onLoadMore} />}
      </>}
    </div>
  </>;
}
