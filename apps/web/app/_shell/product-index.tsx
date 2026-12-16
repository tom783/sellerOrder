"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { IndexPage, IndexProduct, ReadFailure } from "./api.ts";
import { ReadStatus } from "./read-status.tsx";
import type { ReadState } from "./use-api-read.ts";

export function ProductPhoto({ url, detail = false }: { url: string | null; detail?: boolean }) {
  return <span className={`product-photo${detail ? " product-photo-detail" : ""}`} aria-hidden="true">{url ? <img src={url} alt="" /> : <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4M12 11v10" stroke="currentColor" strokeWidth="1.5" /></svg>}</span>;
}

export function ProductIndexRow({ product, selected, href }: { product: IndexProduct; selected: boolean; href: string }) {
  const amount = product.revenue.salesAmount?.amount ?? null;
  return <Link className="product-index-row" href={href} scroll={false} aria-current={selected ? "true" : undefined}>
    <ProductPhoto url={product.thumbnailUrl} />
    <span className="product-text"><strong>{product.name}</strong><span>{product.optionCount}개 옵션 · {product.todoCount > 0 ? `할 일 ${product.todoCount}개` : amount === null ? "판매 금액 정보 없음" : `판매 금액 ${amount.toLocaleString("ko-KR")}원`}</span>
      {(product.stale || product.revenue.stale) && <span>최근 정보 확인 필요{product.lastCheckedAt ? ` · ${new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(product.lastCheckedAt))}` : ""}</span>}
    </span>
    <span className="product-flags">{product.urgentCount > 0 && <span className="urgent">긴급 {product.urgentCount}</span>}{selected && <span aria-hidden="true">✓</span>}</span>
  </Link>;
}

export function ProductSearch({ query, onSearch }: { query: string; onSearch: (value: string) => void }) {
  const [draft, setDraft] = useState(query);
  useEffect(() => setDraft(query), [query]);
  return <form className="product-search" role="search" aria-label="상품명 검색" onSubmit={(event: FormEvent) => { event.preventDefault(); onSearch(draft.trim()); }}>
    <input aria-label="상품명 검색" type="search" maxLength={200} placeholder="상품명 검색" value={draft} onChange={event => setDraft(event.target.value)} />
    <button type="submit">검색</button>
  </form>;
}

export type ProductIndexProps = {
  state: ReadState<IndexPage>; query: string; selectedId: string | null; visible: boolean;
  productHref: (id: string) => string; onSearch: (value: string) => void; onRetry: () => void;
  onLoadMore: () => void; pageStatus: { loading: boolean; error?: ReadFailure };
};
export function ProductIndex(props: ProductIndexProps) {
  const scroll = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  useEffect(() => {
    if (props.visible && scroll.current) scroll.current.scrollTop = positions.current.get(props.query) ?? 0;
  }, [props.visible, props.query, props.state.status]);
  const items = props.state.status === "ready" ? props.state.data.items : [];
  return <section className="product-index" hidden={!props.visible} aria-label="상품 목록">
    <div className="index-heading"><h2>제품</h2></div>
    <div className="index-search"><ProductSearch query={props.query} onSearch={props.onSearch} /></div>
    <div className="product-results" ref={scroll} tabIndex={0} aria-label="상품 목록 스크롤" onScroll={() => { if (scroll.current && props.visible) positions.current.set(props.query, scroll.current.scrollTop); }}>
      {props.state.status === "loading" && <ReadStatus label="상품 목록" />}
      {props.state.status === "error" && <ReadStatus label="상품 목록" error={props.state.error} onRetry={props.onRetry} />}
      {props.state.status === "ready" && <>
        {items.length === 0 ? <p className="index-empty" role="status">{props.query ? "검색한 상품이 없습니다." : "등록된 상품이 없습니다."}</p> : <ul aria-label="상품 검색 결과">{items.map(product => <li key={product.id}><ProductIndexRow product={product} selected={product.id === props.selectedId} href={props.productHref(product.id)} /></li>)}</ul>}
        {props.state.data.hasMore && <button className="load-more" type="button" disabled={props.pageStatus.loading} onClick={props.onLoadMore}>{props.pageStatus.loading ? "상품 더 불러오는 중" : "상품 더 보기"}</button>}
        {props.pageStatus.error && <ReadStatus label="다음 상품" error={props.pageStatus.error} onRetry={props.pageStatus.error.restartList ? props.onRetry : props.onLoadMore} />}
      </>}
    </div>
  </section>;
}
