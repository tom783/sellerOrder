import { tryDecodeProductId } from "./product-id.ts";

/** 확정된 메뉴 여섯. 화면이 아직 없는 메뉴는 href를 비워 숨긴다(SPEC 공통 뼈대). */
const allMenus = [
  { id: "home", href: "/", label: "홈" },
  { id: "products", href: "/products", label: "상품" },
  { id: "sales", href: "/sales/orders", label: "주문·발주" },
  { id: "inventory", href: null, label: "재고 수불" },
  { id: "partners", href: null, label: "거래처·송금" },
  { id: "settings", href: "/settings/connections", label: "설정" },
] as const;
type OpenMenu = Extract<typeof allMenus[number], { href: string }>;
export type MenuId = typeof allMenus[number]["id"];
export type WorkSection = OpenMenu["id"];
export const workMenus = allMenus.filter((menu): menu is OpenMenu => menu.href !== null);
export const sectionPages = {
  products: [
    { href: "/products", label: "상품 목록" },
    { href: "/products/mapping", label: "상품 연결" },
    { href: "/products/fulfillment", label: "상품별 발주 설정" },
    { href: "/products/suppliers", label: "공급처" },
    { href: "/products/templates", label: "발주서 양식" },
  ],
  sales: [
    { href: "/sales/orders", label: "주문함" },
    { href: "/sales/batches", label: "발주 차수" },
    { href: "/sales/claims", label: "클레임" },
    { href: "/sales/exceptions", label: "예외함" },
    { href: "/sales/intake", label: "주문 입력" },
  ],
  settings: [
    { href: "/settings/connections", label: "판매처 연결" },
    { href: "/settings/collection", label: "수집 일정" },
    { href: "/settings/devices", label: "연결된 기기" },
    { href: "/settings/ai", label: "AI 연결" },
  ],
} as const;
/** 주소는 열리지만 1단계 메뉴에는 두지 않는 화면(DEC-045). */
const offMenu: readonly string[] = ["/settings/devices", "/settings/ai"];
export function menuPages(section: WorkSection): readonly { href: string; label: string }[] {
  return section === "home" ? [] : sectionPages[section].filter(page => !offMenu.includes(page.href));
}
export function workRoute(pathname: string): { section: WorkSection; title: string; productId: string | null } {
  // 옛 검색 주소는 홈의 검색 칸으로 이어진다.
  if (pathname === "/" || pathname === "/search") return { section: "home", title: "홈", productId: null };
  for (const section of ["products", "sales", "settings"] as const) {
    const page = sectionPages[section].find(item => item.href === pathname);
    if (page) return { section, title: page.label, productId: null };
  }
  const product = /^\/products\/([^/]+)(?:\/(sales|fulfillment))?$/.exec(pathname);
  if (product) {
    const productId = tryDecodeProductId(product[1]!) ?? product[1]!;
    return { section: "products", title: product[2] === "sales" ? "판매 금액" : product[2] === "fulfillment" ? "상품별 발주 설정" : "상품 상세", productId };
  }
  const section = pathname.startsWith("/settings/") ? "settings" : "sales";
  return { section, title: "상세", productId: null };
}
export const indexParameters = ["q", "from", "to", "salesChannel", "groupBy", "sort"] as const;
export function indexQuery(search: URLSearchParams, query = "") {
  const result = new URLSearchParams();
  for (const key of indexParameters) if (key !== "q" && key !== "sort" && search.get(key)) result.set(key, search.get(key)!);
  if (query) result.set("q", query);
  result.set("sort", "work_priority");
  result.set("limit", "100");
  return result;
}
/** 홈 목록에서 누른 줄(row)과 발주서(batchId), 상품으로 찾을 수 없는 할 일(taskKey). 홈의 주소에만 담고 다른 것을 고르거나 다른 화면으로 가면 지운다. */
export type HomePick = { row?: string; batchId?: string; taskKey?: string; taskDetail?: string };
export function workHref(path: string, search: URLSearchParams, productId: string | null, pick: HomePick = {}) {
  const result = new URLSearchParams(search);
  result.delete("cursor");
  result.delete("q"); result.delete("snapshot"); result.delete("homeSnapshot"); result.delete("salesSnapshot");
  if (path !== "/") result.delete("homeFilter");
  if (!path.startsWith("/sales/")) result.delete("productId");
  if (productId && workRoute(path).productId === null) result.set("product", productId);
  else result.delete("product");
  for (const [key, value] of [["row", pick.row], ["batch", pick.batchId], ["task", pick.taskKey], ["taskDetail", pick.taskDetail]] as const) if (path === "/" && value) result.set(key, value); else result.delete(key);
  return `${path}${result.size ? `?${result}` : ""}`;
}

export function productWorkHref(path: string, search: URLSearchParams, productId: string) {
  const href = new URL(workHref(path, search, productId), "http://sellerorder.local");
  href.searchParams.set("productId", productId);
  return `${href.pathname}?${href.searchParams}`;
}
