"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { indexQuery, sectionPages, workHref, workMenus, workRoute } from "./navigation.ts";
import { ProductIndex } from "./product-index.tsx";
import { MenuIcon } from "./menu-icon.tsx";
import { useProductIndex } from "./use-product-index.ts";

export function WorkShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const params = new URLSearchParams(search);
  const route = workRoute(pathname);
  const selectedId = route.productId ?? search.get("product");
  const products = useProductIndex(indexQuery(params).toString());
  const selected = products.state.status === "ready" ? products.state.data.items.find(item => item.id === selectedId) : undefined;
  const href = (path: string) => workHref(path, params, selectedId);
  const subpages = route.section === "products" || route.section === "sales" || route.section === "settings" ? sectionPages[route.section] : [];
  const f12Exception = pathname === "/" || pathname === "/products" || (route.productId !== null && /^\/products\/[^/]+$/.test(pathname));
  return <>
    <a className="skip-link" href="#work-content">본문으로 이동</a>
    {/* R136: 오너 6회 좁은 화면 결정 반영 때 F12 임시 예외를 해제한다. */}
    <div className="work-shell" data-qa-allow={f12Exception ? "F12" : undefined}>
      <aside className="work-menu" aria-label="작업 메뉴">
        <Link className="wordmark" href={href("/")}>sellerOrder</Link>
        <nav aria-label="주 메뉴">{workMenus.map(item => <div key={item.id} className={item.id === "settings" ? "settings-menu" : undefined}>
          <Link className="menu-link" href={href(item.href)} aria-current={route.section === item.id ? "page" : undefined}><MenuIcon name={item.id} />{item.label}</Link>
          {route.section === item.id && subpages.length > 0 && <nav className="section-menu" aria-label={`${item.label} 메뉴`}>{subpages.map(page => <Link key={page.href} href={href(page.href)} aria-current={pathname === page.href ? "page" : undefined}>{page.label}</Link>)}</nav>}
        </div>)}</nav>
      </aside>
      <ProductIndex state={products.state} query={search.get("q") ?? ""} selectedId={selectedId} visible={route.section === "products"}
        productHref={id => href(`/products/${encodeURIComponent(id)}`)} onSearch={value => {
          const next = new URLSearchParams(search); next.delete("cursor");
          if (value) next.set("q", value); else next.delete("q");
          router.push(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
        }} onRetry={products.retry} onLoadMore={products.loadMore} pageStatus={products.pageStatus} />
      <main id="work-content" className={`work-area work-area-${route.section}`} tabIndex={-1}>
        {!route.productId && <div className="work-heading"><p>{route.section === "products" ? "제품" : workMenus.find(item => item.id === route.section)?.label}{route.section !== "home" && <> / {route.title}</>}</p></div>}
        {!route.productId && <h1>{route.title}</h1>}
        {selected && route.section === "sales" && <p className="product-context">선택 상품 · <Link href={href(`/products/${encodeURIComponent(selected.id)}`)}>{selected.name}</Link></p>}
        <div className="work-content">{children}</div>
      </main>
    </div>
  </>;
}
