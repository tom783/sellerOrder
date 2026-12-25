"use client";
import "./dispatch-list.css";
import { ProductIndex, type ProductIndexProps } from "../product-index.tsx";

/** "보낼 발주"를 골랐을 때의 가운데 목록(T277-232). 지금은 그 발주가 든 상품을 보인다. */
export function DispatchList(props: ProductIndexProps) { return <ProductIndex {...props} />; }
