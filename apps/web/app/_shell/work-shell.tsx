"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { indexQuery, sectionPages, workHref, workMenus, workRoute } from "./navigation.ts";
import { ProductIndex } from "./product-index.tsx";
import { MenuIcon } from "./menu-icon.tsx";
import { useProductIndex } from "./use-product-index.ts";
import { useApiRead } from "./use-api-read.ts";
import { dashboardSchema, headerMetrics } from "./api.ts";
import { WorkDataContext } from "./work-data.tsx";
import { useWorkMenu } from "./use-work-menu.ts";

export function WorkShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const menu = useWorkMenu();
  const params = new URLSearchParams(search);
  const route = workRoute(pathname);
  const selectedId = route.productId ?? search.get("product");
  const [productQuery, setProductQuery] = useState("");
  const [connectionSnapshot, setConnectionSnapshot] = useState<string>();
  const products = useProductIndex(indexQuery(params, productQuery).toString());
  const period = new URLSearchParams();
  for (const key of ["from", "to"]) if (search.get(key)) period.set(key, search.get(key)!);
  const dashboard = useApiRead(`/v1/dashboard?${period}`, dashboardSchema);
  const urgent = dashboard.state.status === "ready" ? headerMetrics(dashboard.state.data)[0] : undefined;
  const urgentCount = urgent?.status === "known" && urgent.value !== null && urgent.value > 0 ? urgent.value : undefined;
  useEffect(() => {
    const safe = new URLSearchParams(search);
    if (["q", "cursor", "snapshot"].some(key => safe.has(key))) {
      for (const key of ["q", "cursor", "snapshot"]) safe.delete(key);
      router.replace(`${pathname}${safe.size ? `?${safe}` : ""}`, { scroll: false });
    }
  }, [pathname, search, router]);
  const selected = products.state.status === "ready" ? products.state.data.items.find(item => item.id === selectedId) : undefined;
  const href = (path: string) => workHref(path, params, selectedId);
  const subpages = route.section === "products" || route.section === "sales" || route.section === "settings" ? sectionPages[route.section] : [];
  const f12Exception = pathname === "/" || pathname === "/products" || (route.productId !== null && /^\/products\/[^/]+$/.test(pathname));
  return <WorkDataContext.Provider value={{ dashboard, productQuery, setProductQuery, connectionSnapshot, setConnectionSnapshot }}>
    <a className="skip-link" href="#work-content">본문으로 이동</a>
    {/* R136: 미확정 한 칸 보기를 구현하지 않고 390·320 검증 폭의 기존 예외만 유지한다. */}
    <div className="work-shell" data-qa-allow={f12Exception && menu.mobileException ? "F12" : undefined}>
      <div className="work-menu-slot">
      <aside ref={menu.ref} className="work-menu" data-open={menu.open} aria-label="작업 메뉴">
        <button className="menu-toggle" type="button" aria-label="메뉴 펼치기" aria-expanded={menu.open} aria-controls="work-menu-links"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg></button>
        <Link className="wordmark" href={href("/")} aria-label="sellerOrder"><span className="menu-label">sellerOrder</span><span className="wordmark-short" aria-hidden="true">sO</span></Link>
        <nav id="work-menu-links" aria-label="주 메뉴">{workMenus.map(item => {
          const badge = item.id === "home" ? urgentCount : undefined;
          const label = badge ? `${item.label}, 긴급 ${badge}건` : item.label;
          return <div key={item.id} className={item.id === "settings" ? "settings-menu" : undefined}>
          <Link className="menu-link" href={href(item.href)} aria-label={label} title={label} aria-describedby={item.id === "home" ? "home-badge" : undefined} aria-current={route.section === item.id ? "page" : undefined}><span className="menu-icon-wrap"><MenuIcon name={item.id} />{badge !== undefined && <span className="menu-badge-dot" aria-hidden="true" />}</span><span className="menu-label">{item.label}</span>{item.id === "home" && <span className={`home-badge menu-label${badge !== undefined ? " urgent" : ""}`} id="home-badge"><span className="sr-only">먼저 확인할 일 </span>{urgent?.status === "known" ? urgent.value : dashboard.state.status === "error" ? "확인 불가" : urgent?.status === "unsupported" ? "미지원" : "확인 중"}{urgent?.status === "known" && urgent.stale && <> · 이전<span className="sr-only"> 기준 {urgent.asOf}</span></>}</span>}</Link>
          {route.section === item.id && subpages.length > 0 && <nav className="section-menu" aria-label={`${item.label} 메뉴`}>{subpages.map(page => <Link key={page.href} onClick={() => { if (page.href === "/products/mapping") setConnectionSnapshot(undefined); }} href={href(page.href)} aria-current={pathname === page.href ? "page" : undefined}><span className="menu-label">{page.label}</span></Link>)}</nav>}
        </div>;
        })}</nav>
      </aside>
      </div>
      <ProductIndex state={products.state} query={productQuery} selectedId={selectedId} visible={route.section === "home" || route.section === "products"} notice={products.notice}
        onConnections={snapshot => { setConnectionSnapshot(snapshot); router.push(href("/products/mapping"), { scroll: false }); }}
        productHref={id => route.section === "home" ? workHref("/", params, id) : href(`/products/${encodeURIComponent(id)}`)} onSearch={value => {
          setProductQuery(value);
        }} onRetry={products.retry} onLoadMore={products.loadMore} pageStatus={products.pageStatus} />
      <main id="work-content" className={`work-area work-area-${route.section}`} tabIndex={-1}>
        {!route.productId && route.section !== "home" && <div className="work-heading"><p>{route.section === "products" ? "제품" : workMenus.find(item => item.id === route.section)?.label} / {route.title}</p></div>}
        {!route.productId && route.section !== "home" && <h1>{route.title}</h1>}
        {selected && route.section === "sales" && <p className="product-context">선택 상품 · <Link href={href(`/products/${encodeURIComponent(selected.id)}`)}>{selected.name}</Link></p>}
        <div className="work-content">{children}</div>
      </main>
    </div>
  </WorkDataContext.Provider>;
}
