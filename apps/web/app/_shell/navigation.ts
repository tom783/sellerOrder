import { tryDecodeProductId } from "./product-id.ts";

export const workMenus = [
  { id: "search", href: "/search", label: "검색" },
  { id: "home", href: "/", label: "홈" },
  { id: "products", href: "/products", label: "제품" },
  { id: "sales", href: "/sales/orders", label: "판매" },
  { id: "settings", href: "/settings/connections", label: "설정" },
] as const;
export type WorkSection = typeof workMenus[number]["id"];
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
export function workRoute(pathname: string): { section: WorkSection; title: string; productId: string | null } {
  if (pathname === "/") return { section: "home", title: "지금 할 일", productId: null };
  if (pathname === "/search") return { section: "search", title: "검색", productId: null };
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
export function workHref(path: string, search: URLSearchParams, productId: string | null) {
  const result = new URLSearchParams(search);
  result.delete("cursor");
  result.delete("q"); result.delete("snapshot"); result.delete("homeSnapshot"); result.delete("salesSnapshot");
  if (path !== "/") result.delete("homeFilter");
  if (!path.startsWith("/sales/")) result.delete("productId");
  if (productId && workRoute(path).productId === null) result.set("product", productId);
  else result.delete("product");
  return `${path}${result.size ? `?${result}` : ""}`;
}

export function productWorkHref(path: string, search: URLSearchParams, productId: string) {
  const href = new URL(workHref(path, search, productId), "http://sellerorder.local");
  href.searchParams.set("productId", productId);
  return `${href.pathname}?${href.searchParams}`;
}
