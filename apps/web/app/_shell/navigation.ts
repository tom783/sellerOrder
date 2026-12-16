export const workMenus = [
  { href: "/", label: "홈", title: "지금 할 일" },
  { href: "/products", label: "상품", title: "상품" },
  { href: "/orders", label: "주문", title: "주문" },
  { href: "/purchases", label: "발주", title: "발주" },
  { href: "/connections", label: "연결", title: "판매처 연결" },
  { href: "/shop", label: "내 상점", title: "내 상점" },
] as const;
export const indexParameters = ["q", "from", "to", "salesChannel", "groupBy", "sort"] as const;
export function indexQuery(search: URLSearchParams) {
  const result = new URLSearchParams();
  for (const key of indexParameters) if (search.get(key)) result.set(key, search.get(key)!);
  if (!result.has("sort")) result.set("sort", "urgent_first");
  result.set("limit", "100");
  return result;
}
export function workHref(path: string, search: URLSearchParams, productId: string | null) {
  const result = new URLSearchParams(search);
  result.delete("cursor");
  if (productId && !path.startsWith("/products/")) result.set("product", productId);
  else result.delete("product");
  return `${path}${result.size ? `?${result}` : ""}`;
}
