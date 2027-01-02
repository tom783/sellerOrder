"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { productSchema, type IndexProduct } from "../api.ts";
import { useCheckedRead, type CheckedRead } from "./use-checked-read.ts";

function useProductPeriod() {
  const search = useSearchParams(), period = new URLSearchParams();
  for (const key of ["from", "to"]) {
    const value = search.get(key);
    if (value) period.set(key, value);
  }
  return period.size ? `?${period}` : "";
}

const productUrl = (productId: string) => `/v1/products/${encodeURIComponent(productId)}`;

/** 미구현 상세는 펼친 동안 표시 기간을 읽는다. 이미 읽기 시작한 같은 주소는 그대로 쓴다. */
export function useTaskProduct(productId: string | null, round: number, recent?: CheckedRead<IndexProduct>, display?: CheckedRead<IndexProduct>) {
  const period = useProductPeriod(), shared = period ? display : recent;
  const read = useCheckedRead(productId === null || shared ? null : productUrl(productId) + period, productSchema, round);
  return shared ?? read;
}

/** 펼치는 줄이 바뀌어도 같은 상품·회차에서 시작한 읽기는 계속 유지한다. */
function useStartedProduct(url: string | null, round: number, needed: boolean) {
  const [started, setStarted] = useState<{ url: string; round: number } | null>(null);
  const active = url !== null && (needed || (started?.url === url && started.round === round));
  const next = active ? url : null;
  if (next === null ? started !== null : started?.url !== next || started.round !== round) {
    setStarted(next === null ? null : { url: next, round });
  }
  const read = useCheckedRead(next, productSchema, round);
  return { active, read };
}

/** 작업의 최근 30일과 상품의 표시 기간을 각각 유지한다. 주소가 같으면 한 요청만 보낸다. */
export function usePanelProduct(productId: string | null, round: number, needsRecent: boolean, needsDisplay: boolean) {
  const period = useProductPeriod(), url = productId === null ? null : productUrl(productId);
  const recent = useStartedProduct(url, round, needsRecent || (needsDisplay && !period));
  const display = useStartedProduct(url && period ? url + period : null, round, needsDisplay);

  const recentName = recent.read.value.status === "ready" ? recent.read.value.data : null;
  const displayName = display.read.value.status === "ready" ? display.read.value.data : null;
  const [observed, setObserved] = useState<{ id: string | null; recent: IndexProduct | null; display: IndexProduct | null; name?: string }>();
  const same = observed?.id === productId ? observed : undefined;
  const name = (recentName !== same?.recent ? recentName?.name : undefined)
    ?? (displayName !== same?.display ? displayName?.name : undefined) ?? same?.name;
  if (!same || recentName !== same.recent || displayName !== same.display) {
    setObserved({ id: productId, recent: recentName, display: displayName, name });
  }
  return { recent: recent.read, display: period ? display.read : recent.read, sharedDisplay: display.active ? display.read : undefined, name };
}
