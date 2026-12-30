"use client";
import "./work-shell.css";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { indexQuery, workHref, workMenus, workRoute } from "./navigation.ts";
import { ProductIndex, type ProductIndexProps } from "./product-index.tsx";
import { useProductIndex } from "./use-product-index.ts";
import { useApiRead } from "./use-api-read.ts";
import { dashboardSchema, ReadFailure } from "./api.ts";
import { HomeList } from "./home/home-list.tsx";
import { HomeSearch } from "./home/home-search.tsx";
import { useHomeRestart } from "./home/home-restart.ts";
import { HomeStateProvider } from "./home/home-state.tsx";
import { HomeTop } from "./home/home-top.tsx";
import { useSalesRead } from "./home/sales-read.ts";
import { useHomeFilter } from "./home/filter-state.ts";
import { useHomeSelection } from "./home/selection-state.tsx";
import { useHomeTaskCheck } from "./home/task-check.tsx";
import { TaskEvidenceProvider } from "./home/task-evidence.tsx";
import { MenuPanel } from "./menu-panel.tsx";
import { ProductBack, narrowPart, useNarrowListScroll } from "./product-back.tsx";
import { SearchDraftProvider } from "./search-draft.tsx";
import { useBusinessName, useHomeSummary, useUrgent } from "./shell-reads.ts";
import { useWorkBodyRead } from "./work-body-read.ts";
import { WorkDataContext } from "./work-data.tsx";
import { WorkMenu } from "./work-menu.tsx";

export function WorkShell({ children }: { children: ReactNode }) {
  return <HomeStateProvider><WorkFrame>{children}</WorkFrame></HomeStateProvider>;
}

const workBodyRoutes = new Set(["/products/mapping", "/sales/orders", "/sales/batches", "/sales/exceptions", "/sales"]);

function WorkFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const params = new URLSearchParams(search);
  const route = workRoute(pathname);
  const isHome = route.section === "home";
  const selectedId = route.productId ?? search.get("product");
  const [productQuery, setProductQuery] = useState("");
  const [connectionSnapshot, setConnectionSnapshot] = useState<string>();
  const { homeFilter } = useHomeFilter();
  const { selectUnrelated, productId: openedId } = useHomeSelection();
  const businessName = useBusinessName();
  const { unknownTasks } = useHomeTaskCheck();
  const home = useHomeRestart(isHome, homeFilter, useHomeSummary(isHome));
  const period = new URLSearchParams();
  for (const key of ["from", "to"]) if (search.get(key)) period.set(key, search.get(key)!);
  const dashboard = useApiRead(isHome ? `/v1/dashboard?${period}` : null, dashboardSchema, home.round), sales = useSalesRead(home.round);
  const productParams = indexQuery(params, productQuery);
  if (homeFilter && home.state.status === "ready") {
    productParams.set("homeFilter", homeFilter);
    productParams.set("homeSnapshot", home.state.data.snapshot);
  }
  const body = useWorkBodyRead(route.productId || workBodyRoutes.has(pathname) ? JSON.stringify([pathname, search.toString(), connectionSnapshot]) : null);
  const products = useProductIndex(productParams.toString(), !homeFilter || home.state.status === "ready", homeFilter ? home.expire : undefined, !body.ready);
  const urgent = useUrgent(!isHome, body.ready && products.state.status !== "loading", unknownTasks);
  useEffect(() => {
    if (pathname === "/search") return; // 옛 검색 주소는 SearchRedirect가 검색어를 옮기고 지운다.
    const safe = new URLSearchParams(search);
    if (["q", "cursor", "snapshot", "homeSnapshot", "salesSnapshot"].some(key => safe.has(key))) {
      for (const key of ["q", "cursor", "snapshot", "homeSnapshot", "salesSnapshot"]) safe.delete(key);
      router.replace(`${pathname}${safe.size ? `?${safe}` : ""}`, { scroll: false });
    }
  }, [pathname, search, router]);
  useNarrowListScroll(pathname);
  const selected = products.state.status === "ready" ? products.state.data.items.find(item => item.id === selectedId) : undefined;
  const href = (path: string) => workHref(path, params, selectedId);
  const selection = homeFilter && home.state.status === "ready" ? products.state.status === "ready" && products.state.data.homeSelection : undefined;
  const selectionMismatch = homeFilter && products.state.status === "ready" && (!selection || selection.filter !== homeFilter || home.state.status !== "ready" || selection.snapshot !== home.state.data.snapshot || selection.asOf !== home.state.data.asOf);
  const listVisible = isHome || route.section === "products";
  const productIndex: ProductIndexProps = {
    state: selectionMismatch ? { status: "error", error: new ReadFailure("상품 조건의 조회 기준을 확인하지 못했습니다.", true) } : homeFilter && home.state.status === "error" ? home.state : products.state,
    query: productQuery, selectedId, visible: listVisible, notice: isHome && home.notice || products.notice,
    homeFilter, onUnrelated: selectUnrelated,
    onConnections: snapshot => { setConnectionSnapshot(snapshot); router.push(href("/products/mapping"), { scroll: false }); },
    productHref: id => isHome ? workHref("/", params, id) : href(`/products/${encodeURIComponent(id)}`), onSearch: setProductQuery,
    onRetry: homeFilter ? home.retry : products.retry, onLoadMore: products.loadMore, pageStatus: products.pageStatus,
  };
  const menuLabel = workMenus.find(item => item.id === route.section)!.label;
  const menu = { section: route.section, pathname, href, businessName, urgent, onSelect: (path: string) => { if (path === "/products/mapping") setConnectionSnapshot(undefined); } };
  return <WorkDataContext.Provider value={{ dashboard, sales, productQuery, setProductQuery, connectionSnapshot, setConnectionSnapshot, home, settleBodyRead: body.settle }}><TaskEvidenceProvider>
    <a className="skip-link" href="#work-content">본문으로 이동</a>
    <SearchDraftProvider query={productQuery} home={isHome} taskBar={isHome && homeFilter !== "today_dispatch"}>
      <div className="work-shell">
        <aside className="work-menu" aria-label="작업 메뉴">
          <Link className="wordmark" href={href("/")}>sellerOrder</Link>
          <WorkMenu {...menu} />
        </aside>
        <div className="work-body">
          <header className="work-head">
            <Link className="wordmark" href={href("/")}>sellerOrder</Link>
            {isHome && !openedId ? <h1>{menuLabel}</h1> : <p className="work-title">{menuLabel}</p>}
            {isHome && <HomeSearch place="head" />}
            <MenuPanel {...menu} />
          </header>
          <main id="work-content" className="work-main" tabIndex={-1}>
            {isHome && <HomeTop />}
            {route.productId && <ProductBack href={href("/products")} />}
            <div className={`work-surface${listVisible ? " work-surface-split" : ""}`} data-narrow={narrowPart(route.section, pathname)}>
              <div className="work-list" hidden={!listVisible}>{isHome ? <HomeList products={productIndex} /> : <ProductIndex {...productIndex} />}</div>
              <div className={`work-area work-area-${route.section}`}>
                {!route.productId && !isHome && <h1>{route.title}</h1>}
                {selected && route.section === "sales" && <p className="product-context">선택 상품 · <Link href={href(`/products/${encodeURIComponent(selected.id)}`)}>{selected.name}</Link></p>}
                <div className="work-content">{children}</div>
              </div>
            </div>
          </main>
        </div>
      </div>
    </SearchDraftProvider>
  </TaskEvidenceProvider></WorkDataContext.Provider>;
}
