"use client";
import "./affected-products.css";
import { useState } from "react";
import { Button } from "../controls/button.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { unknown } from "./task-values.ts";

const shownAtFirst = 5;
/** 한 건에 걸린 상품 줄. 서버가 준 순서(대표 상품, 그다음 판매 금액 순)대로 두고 다섯 줄이 넘으면 접는다. 서버가 상품마다의 주문 수를 주지 않으면 이름과 옵션만 둔다. */
export function AffectedProducts({ products }: { products: DetailTask["products"] }) {
  const [open, setOpen] = useState(false);
  const rest = products.length - shownAtFirst;
  return <div className="affected-products">
    <ul>{(open ? products : products.slice(0, shownAtFirst)).map(product => <li key={`${product.productId} ${product.salesOptionId}`}>
      <div><p>{product.productName}</p>{product.optionName && <p>{product.optionName}</p>}</div>
      {product.orderCount !== undefined && <strong>주문 {product.orderCount === null ? unknown : `${product.orderCount.toLocaleString("ko-KR")}건`}</strong>}
    </li>)}</ul>
    {rest > 0 && <Button kind="line" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "접기" : `나머지 상품 ${rest}개 보기`}</Button>}
  </div>;
}
