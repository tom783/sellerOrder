"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { productSchema, type IndexProduct } from "./api.ts";
import { productWorkHref, workHref } from "./navigation.ts";
import { ProductPhoto } from "./product-index.tsx";
import { ReadStatus } from "./read-status.tsx";
import { useApiRead } from "./use-api-read.ts";
import { NextDispatch } from "./next-dispatch.tsx";
import { useReportWorkBody } from "./work-data.tsx";

export function ProductDetail({ productId, view = "overview" }: { productId: string; view?: "overview" | "sales" | "fulfillment" }) {
  const search = useSearchParams();
  const period = new URLSearchParams();
  for (const name of ["from", "to"]) if (search.get(name)) period.set(name, search.get(name)!);
  const { state, retry } = useApiRead(`/v1/products/${encodeURIComponent(productId)}${period.size ? `?${period}` : ""}`, productSchema);
  useReportWorkBody(state.status);
  if (state.status !== "ready") return <ReadStatus label="상품 상세" error={state.status === "error" ? state.error : undefined} onRetry={retry} />;
  return <ProductOverview product={state.data} view={view} />;
}

/** 읽어 둔 상품의 상세. 할 일이 없는 상품은 홈에서도 이 모습이다. */
export function ProductOverview({ product, view = "overview" }: { product: IndexProduct; view?: "overview" | "sales" | "fulfillment" }) {
  const productId = product.id;
  const params = new URLSearchParams(useSearchParams());
  return <>
    <header className="product-heading"><ProductPhoto url={product.thumbnailUrl} detail /><div><h1>{product.name}</h1><p>{product.optionCount}개 판매 옵션 · {product.salesChannels.join(" · ") || "판매처 정보 없음"}</p></div></header>
    <ProductShortcuts productId={productId} sales={product.revenue.salesAmount === null ? "정보 없음" : `${product.revenue.salesAmount.amount.toLocaleString("ko-KR")}원`} />
    <NextDispatch value={product.nextDispatch} />
    {product.todoCount > 0 && <Link className="primary-action" href={productWorkHref("/sales/exceptions", params, productId)}>예외 확인</Link>}
    <ProductSections productId={productId} />
    {view !== "fulfillment" && <ProductRevenue product={product} />}
    {view === "fulfillment" && <div data-content-slot="product-fulfillment" />}
  </>;
}

export function ProductShortcuts({ productId, sales }: { productId: string; sales: string }) {
  const params = new URLSearchParams(useSearchParams());
  return <nav className="product-shortcuts" aria-label="이 상품 바로가기">
    <Link href={productWorkHref("/sales/orders", params, productId)}>이 상품의 주문</Link>
    <Link href={productWorkHref("/sales/batches", params, productId)}>발주 내역과 다음 발주</Link>
    <Link href={productWorkHref("/sales/exceptions", params, productId)}>이 상품의 예외</Link>
    <Link href={workHref(`/products/${encodeURIComponent(productId)}/sales`, params, productId)} scroll={false}>판매 금액 <strong>{sales}</strong></Link>
  </nav>;
}
export function ProductSections({ productId }: { productId: string }) {
  const params = new URLSearchParams(useSearchParams());
  return <nav className="product-sections" aria-label="상품 관리">
    <Link href={workHref(`/products/${encodeURIComponent(productId)}`, params, productId)} scroll={false}>상품 상세</Link>
    <Link href={workHref(`/products/${encodeURIComponent(productId)}/fulfillment`, params, productId)} scroll={false}>상품별 발주 설정</Link>
  </nav>;
}

function ProductRevenue({ product }: { product: IndexProduct }) {
  const revenue = product.revenue;
  const money = (value: { amount: number } | null) => value === null ? "정보 없음" : `${value.amount.toLocaleString("ko-KR")}원`;
  return <section className="revenue-detail" aria-labelledby="product-revenue-title"><h2 id="product-revenue-title">판매 금액</h2>
    <dl><div><dt>판매 금액</dt><dd>{money(revenue.salesAmount)}</dd></div><div><dt>판매 금액 − 공급가</dt><dd>{money(revenue.salesLessSupplyCost)}</dd></div></dl>
    <p>수수료·배송비 빼기 전</p>
    {revenue.unknownAmountCount > 0 && <p>미확인 {revenue.unknownAmountCount}건 제외</p>}
    {revenue.missingCostSaleCount > 0 && <p>공급가 모름 {revenue.missingCostSaleCount}건</p>}
    <p>취소 {revenue.cancelCount}건 · 반품 {revenue.returnCount}건</p>
    {(product.stale || revenue.stale) && <p>최근 정보 확인 필요</p>}
    <p className="as-of">마지막 확인 <time dateTime={revenue.asOf}>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(new Date(revenue.asOf))}</time></p>
  </section>;
}
