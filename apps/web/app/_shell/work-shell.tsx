"use client";
import "./work-shell.css";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { indexQuery, workHref, workMenus, workRoute } from "./navigation.ts";
import { ProductIndex, ProductIndexContent, type ProductIndexProps } from "./product-index.tsx";
import { useProductIndex } from "./use-product-index.ts";
import { ReadFailure } from "./api.ts";
import { HomeList } from "./home/home-list.tsx";
import { HomeSearch } from "./home/home-search.tsx";
import { useHomeRestart } from "./home/home-restart.ts";
import { HomeStateProvider } from "./home/home-state.tsx";
import { HomeTop } from "./home/home-top.tsx";
import { useSalesRead } from "./home/sales-read.ts";
import { useHomeFilter } from "./home/filter-state.ts";
import { useHomeSelection } from "./home/selection-state.tsx";
import { useHomeTaskCheck } from "./home/task-check.tsx";
import { MenuPanel } from "./menu-panel.tsx";
import { ProductBack, narrowPart, useNarrowListScroll } from "./product-back.tsx";
import { SearchDraftProvider } from "./search-draft.tsx";
import { useBusinessName, useHomeDashboard, useHomeSummary, useUrgent } from "./shell-reads.ts";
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
  const dashboard = useHomeDashboard(isHome, home.round), sales = useSalesRead(home.round);
  const productParams = indexQuery(params, productQuery);
  const normalQuery = productParams.toString();
  if (homeFilter && home.state.status === "ready") {
    productParams.set("homeFilter", homeFilter);
    productParams.set("homeSnapshot", home.state.data.snapshot);
  }
  const body = useWorkBodyRead(route.productId || workBodyRoutes.has(pathname) ? JSON.stringify([pathname, search.toString(), connectionSnapshot]) : null);
  const query = productParams.toString();
  const productScope = { query, homeFilter, home };
  const [listedQuery, setListedQuery] = useState<string | null>(null);
  const normal = useShellProducts({ query: normalQuery, homeFilter: null, home }, !isHome || listedQuery === normalQuery, !body.ready);
  if (normal.state.status === "ready" && listedQuery !== normalQuery) setListedQuery(normalQuery);
  const dispatch = useShellProducts(productScope, homeFilter === "today_dispatch");
  const products = homeFilter === "today_dispatch" ? dispatch : normal;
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
  const listVisible = isHome || route.section === "products";
  const productIndex = {
    query: productQuery, selectedId, visible: listVisible, notice: isHome && home.notice || products.notice,
    homeFilter, onUnrelated: selectUnrelated,
    onConnections: snapshot => { setConnectionSnapshot(snapshot); router.push(href("/products/mapping"), { scroll: false }); },
    productHref: id => isHome ? workHref("/", params, id) : href(`/products/${encodeURIComponent(id)}`), onSearch: setProductQuery,
  } satisfies Omit<ProductIndexProps, "state" | "onRetry" | "onLoadMore" | "pageStatus">;
  const menuLabel = workMenus.find(item => item.id === route.section)!.label;
  const menu = { section: route.section, pathname, href, businessName, urgent, onSelect: (path: string) => { if (path === "/products/mapping") setConnectionSnapshot(undefined); } };
  return <WorkDataContext.Provider value={{ dashboard, sales, productQuery, setProductQuery, connectionSnapshot, setConnectionSnapshot, home, settleBodyRead: body.settle }}>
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
              <div className="work-list" hidden={!listVisible}>{isHome ? <HomeList products={{ ...products, ...productIndex }} legacy={props => <LegacyHomeProductContent props={props} scope={productScope} />} /> : <ProductIndex {...products} {...productIndex} />}</div>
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
  </WorkDataContext.Provider>;
}

// The old server's product list is mounted only after the rows read signals it is unsupported.
type ProductScope = { query: string; homeFilter: ReturnType<typeof useHomeFilter>["homeFilter"]; home: ReturnType<typeof useHomeRestart> };
function useShellProducts({ query, homeFilter, home }: ProductScope, enabled: boolean, waitForBody = false) {
  const products = useProductIndex(query, enabled && (!homeFilter || home.state.status === "ready"), homeFilter ? home.expire : undefined, waitForBody);
  const ready = home.state.status === "ready" ? home.state.data : null;
  const selection = products.state.status === "ready" ? products.state.data.homeSelection : undefined;
  const mismatch = homeFilter && products.state.status === "ready" && (!selection || !ready || selection.filter !== homeFilter || selection.snapshot !== ready.snapshot || selection.asOf !== ready.asOf);
  const state: ProductIndexProps["state"] = mismatch ? { status: "error", error: new ReadFailure("상품 조건의 조회 기준을 확인하지 못했습니다.", true) }
    : homeFilter && home.state.status === "error" ? home.state : products.state;
  return { state, onRetry: homeFilter ? home.retry : products.retry, onLoadMore: products.loadMore, pageStatus: products.pageStatus, notice: products.notice };
}
function LegacyHomeProductContent({ props, scope }: { props: ProductIndexProps; scope: ProductScope }) {
  const products = useShellProducts(scope, true);
  return <ProductIndexContent {...props} {...products} notice={props.notice || products.notice} />;
}
