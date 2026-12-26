"use client";
import "./product-panel.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { controlClass } from "../controls/button.tsx";
import { workHref } from "../navigation.ts";
import { useHomeSelection } from "./selection-state.tsx";

export const productHead = "선택한 상품 / 상품 상세";
/** 상세 맨 위의 머리. "선택 풀기"는 휴대폰 창의 "닫기"(T277-234)가 들어올 때까지의 임시 자리다. */
export function SelectionHead({ label }: { label: string }) {
  const search = useSearchParams(), { clearable } = useHomeSelection();
  return <div className="home-selection"><p>{label}</p>{clearable && <Link className={controlClass("text")} href={workHref("/", new URLSearchParams(search), null)} scroll={false}>선택 풀기</Link>}</div>;
}
