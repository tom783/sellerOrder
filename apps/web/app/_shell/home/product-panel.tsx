"use client";
import "./product-panel.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { workHref } from "../navigation.ts";
import { useHomeSelection } from "./selection-state.tsx";
import { ProductTasksPanel } from "./product-tasks-panel.tsx";

/** 고른 상품의 할 일. "보낼 발주"에서 고른 상품은 home-detail이 product-dispatch로 보인다. */
export function ProductPanel({ productId }: { productId: string }) {
  const search = useSearchParams(), { clearable } = useHomeSelection();
  return <section className="home-product-detail" aria-label="선택한 상품">
    {/* "선택 풀기"는 휴대폰 창의 "닫기"(T277-234)가 들어올 때까지의 임시 자리다. */}
    <ProductTasksPanel productId={productId} head={label => <div className="home-selection"><p>{label}</p>{clearable && <Link href={workHref("/", new URLSearchParams(search), null)} scroll={false}>선택 풀기</Link>}</div>} />
  </section>;
}
