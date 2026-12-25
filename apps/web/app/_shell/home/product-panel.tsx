"use client";
import "./product-panel.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { workHref } from "../navigation.ts";
import { ProductDetail } from "../product-detail.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { ProductDispatch } from "./product-dispatch.tsx";

/** 고른 상품의 상세(T277-231). "보낼 발주"에서는 그 상품의 발주 내역을 보인다. */
export function ProductPanel({ productId }: { productId: string }) {
  const search = useSearchParams();
  const { homeFilter } = useHomeFilter();
  return <section className="home-product-detail" aria-label="선택한 상품">
    <div className="home-selection"><p>선택한 상품</p><Link href={workHref("/", new URLSearchParams(search), null)} scroll={false}>선택 풀기</Link></div>
    {homeFilter === "today_dispatch" ? <ProductDispatch productId={productId} /> : <ProductDetail productId={productId} />}
  </section>;
}
