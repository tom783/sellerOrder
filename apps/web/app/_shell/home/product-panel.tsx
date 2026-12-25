"use client";
import "./product-panel.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { workHref } from "../navigation.ts";
import { useHomeFilter } from "./filter-state.ts";
import { ProductDispatch } from "./product-dispatch.tsx";
import { ProductTasksPanel } from "./product-tasks-panel.tsx";

/** 고른 상품의 상세. "보낼 발주"에서는 그 상품의 발주 내역을, 나머지에서는 할 일을 보인다. */
export function ProductPanel({ productId }: { productId: string }) {
  const search = useSearchParams();
  const { homeFilter } = useHomeFilter();
  const dispatch = homeFilter === "today_dispatch";
  return <section className="home-product-detail" aria-label="선택한 상품">
    {/* "선택 풀기"는 첫 줄을 저절로 여는 T277-230과 휴대폰 창의 "닫기"(T277-234)가 들어올 때까지의 임시 자리다. */}
    <div className="home-selection"><p>{dispatch ? "선택한 상품" : "선택한 상품 / 상품 상세"}</p><Link href={workHref("/", new URLSearchParams(search), null)} scroll={false}>선택 풀기</Link></div>
    {dispatch ? <ProductDispatch productId={productId} /> : <ProductTasksPanel productId={productId} />}
  </section>;
}
