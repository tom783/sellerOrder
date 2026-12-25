"use client";
import { useSyncExternalStore } from "react";

// 한 칸으로 쌓는 폭은 CSS의 @media와 같은 토큰에서 읽는다.
const stacked = () => window.matchMedia(`(width < ${getComputedStyle(document.documentElement).getPropertyValue("--layout-stack-below").trim()})`);
const subscribe = (notify: () => void) => { const query = stacked(); query.addEventListener("change", notify); return () => query.removeEventListener("change", notify); };
/** 목록과 상세를 한 칸으로 쌓는 폭인지. 상세가 옆에 있는 폭에서만 첫 줄을 저절로 연다. */
export const useStacked = () => useSyncExternalStore(subscribe, () => stacked().matches, () => false);
