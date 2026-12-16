"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { indexQuery, workHref, workMenus } from "./navigation.ts";
import { ProductSelector } from "./product-selector.tsx";
import { useProductIndex } from "./use-product-index.ts";

export function WorkShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const params = new URLSearchParams(search);
  const detailId = pathname.startsWith("/products/") ? decodeURIComponent(pathname.slice("/products/".length)) : null;
  const selectedId = detailId ?? search.get("product");
  const products = useProductIndex(indexQuery(params).toString());
  const selected = products.state.status === "ready" ? products.state.data.items.find(item => item.id === selectedId) : undefined;
  const menu = workMenus.find(item => item.href === "/" ? pathname === "/" : pathname.startsWith(item.href));
  const href = (path: string) => workHref(path, params, selectedId);
  const title = detailId ? selected?.name ?? "선택한 상품" : menu?.title ?? "상품";
  return <>
    <a className="skip-link" href="#work-content">본문으로 이동</a>
    <header className="top-menu"><Link className="wordmark" href={href("/")}>sellerOrder</Link><nav aria-label="주 메뉴">{workMenus.map(item => <Link key={item.href} href={href(item.href)} aria-current={menu?.href === item.href ? "page" : undefined}>{item.label}</Link>)}</nav></header>
    <main id="work-content" className="work-area" tabIndex={-1}>
      <div className="work-heading"><h1>{title}</h1><ProductSelector state={products.state} query={search.get("q") ?? ""} selectedId={selectedId}
        productHref={id => href(`/products/${encodeURIComponent(id)}`)} onSearch={value => {
          const next = new URLSearchParams(search); next.delete("cursor");
          if (value) next.set("q", value); else next.delete("q");
          router.push(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
        }} onRetry={products.retry} onLoadMore={products.loadMore} pageStatus={products.pageStatus} /></div>
      {selected && !detailId && pathname !== "/" && <p className="product-context">선택 상품 · <Link href={href(`/products/${encodeURIComponent(selected.id)}`)}>{selected.name}</Link></p>}
      <div className="work-content">{children}</div>
    </main>
  </>;
}
