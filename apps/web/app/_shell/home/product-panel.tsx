"use client";
import "./product-panel.css";
import { ProductTasksPanel } from "./product-tasks-panel.tsx";

/** 고른 상품의 할 일. "보낼 발주"에서 고른 상품은 home-detail이 product-dispatch로 보인다. */
export function ProductPanel({ productId }: { productId: string }) {
  return <section className="home-product-detail" aria-label="선택한 상품">
    <ProductTasksPanel productId={productId} />
  </section>;
}
