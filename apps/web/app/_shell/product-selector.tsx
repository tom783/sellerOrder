"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { IndexPage, IndexProduct, ReadFailure } from "./api.ts";
import { ReadStatus } from "./read-status.tsx";
import type { ReadState } from "./use-api-read.ts";

export function ProductIndexRow({ product, selected, href, onSelect }: { product: IndexProduct; selected: boolean; href: string; onSelect: () => void }) {
  const amount = product.revenue.salesAmount?.amount ?? null;
  return <Link className="product-index-row" href={href} scroll={false} aria-current={selected ? "true" : undefined} onClick={onSelect}>
    <span className="product-photo" aria-hidden="true">{product.thumbnailUrl ? <img src={product.thumbnailUrl} alt="" width={40} height={40} /> : <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4M12 11v10" stroke="currentColor" strokeWidth="1.5" /></svg>}</span>
    <span className="product-text"><strong>{product.name}</strong><span>{product.optionCount}개 옵션 · {product.todoCount > 0 ? `할 일 ${product.todoCount}개` : amount === null ? `${product.salesChannels.join(" · ") || "판매처 정보 없음"} · 판매 금액 정보 없음` : `판매 금액 ${amount.toLocaleString("ko-KR")}원`}</span>
      {(product.stale || product.revenue.stale) && <span>최근 정보 확인 필요{product.lastCheckedAt ? ` · ${new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(product.lastCheckedAt))}` : ""}</span>}
    </span>
    <span className="product-flags">{product.urgentCount > 0 && <span className="urgent">긴급 {product.urgentCount}</span>}{selected && <span aria-hidden="true">✓</span>}</span>
  </Link>;
}

function ProductSearch({ query, label, onSearch }: { query: string; label: string; onSearch: (value: string) => void }) {
  const [draft, setDraft] = useState(query);
  useEffect(() => setDraft(query), [query]);
  return <form className="product-search" role="search" onSubmit={(event: FormEvent) => { event.preventDefault(); onSearch(draft.trim()); }}>
    <input aria-label={label} type="search" maxLength={200} placeholder="상품명 검색" value={draft} onChange={event => setDraft(event.target.value)} />
    <button type="submit">검색</button>
  </form>;
}

export type ProductSelectorProps = {
  state: ReadState<IndexPage>; query: string; selectedId: string | null;
  productHref: (id: string) => string; onSearch: (value: string) => void; onRetry: () => void;
  onLoadMore: () => void; pageStatus: { loading: boolean; error?: ReadFailure };
};
export function ProductSelector(props: ProductSelectorProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const scrollPosition = useRef(0);
  const [open, setOpen] = useState(false);
  const items = props.state.status === "ready" ? props.state.data.items : [];
  const selected = items.find(item => item.id === props.selectedId);
  const urgent = items.filter(item => item.urgentCount > 0).length;
  const show = () => { const saved = scrollPosition.current; dialog.current?.showModal(); setOpen(true); if (scroll.current) scroll.current.scrollTop = saved; };
  const close = () => { if (scroll.current) scrollPosition.current = scroll.current.scrollTop; dialog.current?.close(); };
  function search(value: string) { if (value !== props.query) scrollPosition.current = 0; props.onSearch(value); if (!dialog.current?.open) show(); }
  return <div className="product-controls">
    <button className="product-trigger" ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls="product-picker" onClick={show}>
      <span>{selected?.name ?? (props.selectedId ? "선택한 상품" : "상품 목록")}</span>
      {props.state.status === "ready" && <span>{items.length}{props.state.data.hasMore ? "+" : ""}개{urgent > 0 && <> · <span className="urgent">긴급 {urgent}개</span></>}</span>}<span aria-hidden="true">⌄</span>
    </button>
    <ProductSearch query={props.query} label="상품명 검색" onSearch={search} />
    <dialog id="product-picker" className="product-picker" ref={dialog} aria-labelledby="product-picker-title" onClose={() => { setOpen(false); trigger.current?.focus(); }} onClick={event => { if (event.target === dialog.current) close(); }} onKeyDown={event => {
      if (event.key !== "Tab") return;
      const targets = dialog.current?.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled)");
      const first = targets?.[0]; const last = targets?.[targets.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}>
      <div className="picker-heading"><h2 id="product-picker-title">상품 목록</h2><button type="button" onClick={close} aria-label="상품 목록 닫기">닫기</button></div>
      <ProductSearch query={props.query} label="목록에서 상품명 검색" onSearch={search} />
      <div className="product-results" ref={scroll} onScroll={() => { if (scroll.current && dialog.current?.open) scrollPosition.current = scroll.current.scrollTop; }}>
        {props.state.status === "loading" && <ReadStatus label="상품 목록" />}
        {props.state.status === "error" && <ReadStatus label="상품 목록" error={props.state.error} onRetry={props.onRetry} />}
        {props.state.status === "ready" && <>
          {items.length === 0 ? <p role="status">{props.query ? "검색한 상품이 없습니다." : "등록된 상품이 없습니다."}</p> : <ul aria-label="상품 검색 결과">{items.map(product => <li key={product.id}><ProductIndexRow product={product} selected={product.id === props.selectedId} href={props.productHref(product.id)} onSelect={close} /></li>)}</ul>}
          {props.state.data.hasMore && <button className="load-more" type="button" disabled={props.pageStatus.loading} onClick={props.onLoadMore}>{props.pageStatus.loading ? "상품 더 불러오는 중" : "상품 더 보기"}</button>}
          {props.pageStatus.error && <ReadStatus label="다음 상품" error={props.pageStatus.error} onRetry={props.pageStatus.error.restartList ? props.onRetry : props.onLoadMore} />}
        </>}
      </div>
    </dialog>
  </div>;
}
