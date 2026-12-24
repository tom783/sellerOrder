"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { indexQuery, sectionPages, workHref, workMenus, workRoute } from "./navigation.ts";
import { ProductIndex, type ProductIndexProps } from "./product-index.tsx";
import { HomeTaskIndex } from "./home-task-index.tsx";
import { MenuIcon } from "./menu-icon.tsx";
import { useProductIndex } from "./use-product-index.ts";
import { useApiRead } from "./use-api-read.ts";
import { dashboardSchema, headerMetrics, homeFilterSchema, ReadFailure, type HomeFilter } from "./api.ts";
import { homeSummarySchema } from "./home-api.ts";
import { SearchDraftProvider } from "./search-draft.tsx";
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
  const [unknownTaskSnapshot, setUnknownTaskSnapshot] = useState<string | null>(null);
  const home = useApiRead(route.section === "home" ? "/v1/home/summary" : null, homeSummarySchema);
  const parsedFilter = homeFilterSchema.safeParse(search.get("homeFilter"));
  const homeFilter = route.section === "home" && parsedFilter.success ? parsedFilter.data : null;
  const [homeTaskScope, setHomeTaskScope] = useState<"all" | "unrelated">("all");
  const setHomeFilter = (value: HomeFilter | null) => {
    const next = new URLSearchParams(search);
    for (const key of ["cursor", "snapshot", "homeSnapshot", "salesSnapshot"]) next.delete(key);
    if (value) next.set("homeFilter", value); else next.delete("homeFilter");
    setHomeTaskScope("all");
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };
  const productParams = indexQuery(params, productQuery);
  if (homeFilter && home.state.status === "ready") {
    productParams.set("homeFilter", homeFilter);
    productParams.set("homeSnapshot", home.state.data.snapshot);
  }
  const products = useProductIndex(productParams.toString(), !homeFilter || home.state.status === "ready", homeFilter ? home.retry : undefined);
  const period = new URLSearchParams();
  for (const key of ["from", "to"]) if (search.get(key)) period.set(key, search.get(key)!);
  const dashboard = useApiRead(`/v1/dashboard?${period}`, dashboardSchema);
  const urgent = dashboard.state.status === "ready" ? headerMetrics(dashboard.state.data)[0] : undefined;
  const urgentCount = urgent?.status === "known" && urgent.value !== null && urgent.value > 0 ? urgent.value : undefined;
  useEffect(() => {
    const safe = new URLSearchParams(search);
    if (["q", "cursor", "snapshot", "homeSnapshot", "salesSnapshot"].some(key => safe.has(key))) {
      for (const key of ["q", "cursor", "snapshot", "homeSnapshot", "salesSnapshot"]) safe.delete(key);
      router.replace(`${pathname}${safe.size ? `?${safe}` : ""}`, { scroll: false });
    }
  }, [pathname, search, router]);
  const selected = products.state.status === "ready" ? products.state.data.items.find(item => item.id === selectedId) : undefined;
  const href = (path: string) => workHref(path, params, selectedId);
  const subpages = route.section === "products" || route.section === "sales" || route.section === "settings" ? sectionPages[route.section] : [];
  const f12Exception = pathname === "/" || pathname === "/products" || (route.productId !== null && /^\/products\/[^/]+$/.test(pathname));
  const selection = homeFilter && home.state.status === "ready" ? products.state.status === "ready" && products.state.data.homeSelection : undefined;
  const selectionMismatch = homeFilter && products.state.status === "ready" && (!selection || selection.filter !== homeFilter || home.state.status !== "ready" || selection.snapshot !== home.state.data.snapshot || selection.asOf !== home.state.data.asOf);
  const onUnrelated = () => { setHomeTaskScope("unrelated"); if (selectedId) router.replace(workHref("/", params, null), { scroll: false }); };
  const taskBar = route.section === "home" && homeFilter !== "today_dispatch";
  const productIndex: ProductIndexProps = {
    state: selectionMismatch ? { status: "error", error: new ReadFailure("상품 조건의 조회 기준을 확인하지 못했습니다.", true) } : homeFilter && home.state.status === "error" ? home.state : products.state,
    query: productQuery, selectedId, visible: route.section === "home" || route.section === "products", notice: products.notice,
    homeFilter, onClearFilter: () => setHomeFilter(null), onUnrelated,
    onConnections: snapshot => { setConnectionSnapshot(snapshot); router.push(href("/products/mapping"), { scroll: false }); },
    productHref: id => route.section === "home" ? workHref("/", params, id) : href(`/products/${encodeURIComponent(id)}`), onSearch: setProductQuery,
    onRetry: homeFilter ? home.retry : products.retry, onLoadMore: products.loadMore, pageStatus: products.pageStatus,
  };
  return <WorkDataContext.Provider value={{ dashboard, productQuery, setProductQuery, connectionSnapshot, setConnectionSnapshot, home, unknownTaskSnapshot, setUnknownTaskSnapshot, homeFilter, setHomeFilter, homeTaskScope, setHomeTaskScope }}>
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
          <Link className="menu-link" href={href(item.href)} aria-label={label} title={label} aria-describedby={item.id === "home" ? "home-badge" : undefined} aria-current={route.section === item.id ? "page" : undefined}><span className="menu-icon-wrap"><MenuIcon name={item.id} />{badge !== undefined && <span className="menu-badge-dot" aria-hidden="true" />}</span><span className="menu-label">{item.label}</span>{item.id === "home" && <span className="home-badge menu-label" id="home-badge"><span className="sr-only">먼저 확인할 일 </span>{urgent?.status === "known" ? urgent.value : dashboard.state.status === "error" ? "확인 불가" : urgent?.status === "unsupported" ? "미지원" : "확인 중"}{urgent?.status === "known" && urgent.stale && <> · 이전<span className="sr-only"> 기준 {urgent.asOf}</span></>}</span>}</Link>
          {route.section === item.id && subpages.length > 0 && <nav className="section-menu" aria-label={`${item.label} 메뉴`}>{subpages.map(page => <Link key={page.href} onClick={() => { if (page.href === "/products/mapping") setConnectionSnapshot(undefined); }} href={href(page.href)} aria-current={pathname === page.href ? "page" : undefined}><span className="menu-label">{page.label}</span></Link>)}</nav>}
        </div>;
        })}</nav>
      </aside>
      </div>
      <SearchDraftProvider query={productQuery} home={route.section === "home"} taskBar={taskBar}>
        {taskBar ? <HomeTaskIndex query={productQuery} onSearch={setProductQuery} onUnrelated={onUnrelated} products={productIndex} /> : <ProductIndex {...productIndex} />}
      </SearchDraftProvider>
      <main id="work-content" className={`work-area work-area-${route.section}`} tabIndex={-1}>
        {!route.productId && route.section !== "home" && <div className="work-heading"><p>{route.section === "products" ? "제품" : workMenus.find(item => item.id === route.section)?.label} / {route.title}</p></div>}
        {!route.productId && route.section !== "home" && <h1>{route.title}</h1>}
        {selected && route.section === "sales" && <p className="product-context">선택 상품 · <Link href={href(`/products/${encodeURIComponent(selected.id)}`)}>{selected.name}</Link></p>}
        <div className="work-content">{children}</div>
      </main>
    </div>
  </WorkDataContext.Provider>;
}
