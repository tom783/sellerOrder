"use client";
import "./product-panel.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { workHref } from "../navigation.ts";
import { useHomeFilter } from "./filter-state.ts";
import { ProductDispatch } from "./product-dispatch.tsx";
import { ProductTasksPanel } from "./product-tasks-panel.tsx";
import { useStacked } from "./use-stacked.ts";

/** 고른 상품의 상세. "보낼 발주"에서는 그 상품의 발주 내역을, 나머지에서는 할 일을 보인다. */
export function ProductPanel({ productId }: { productId: string }) {
  const search = useSearchParams();
  const { homeFilter } = useHomeFilter();
  const stacked = useStacked();
  const dispatch = homeFilter === "today_dispatch";
  return <section className="home-product-detail" aria-label="선택한 상품">
    {/* "선택 풀기"는 휴대폰 창의 "닫기"(T277-234)가 들어올 때까지의 임시 자리다. 상세가 옆에 있는 폭은 늘 한 줄이 열려 있어 풀 것이 없다. */}
    <div className="home-selection"><p>{dispatch ? "선택한 상품" : "선택한 상품 / 상품 상세"}</p>{(stacked || dispatch) && <Link href={workHref("/", new URLSearchParams(search), null)} scroll={false}>선택 풀기</Link>}</div>
    {dispatch ? <ProductDispatch productId={productId} /> : <ProductTasksPanel productId={productId} />}
  </section>;
}
