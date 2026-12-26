"use client";
import "./product-back.css";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef } from "react";
import { controlClass } from "./controls/button.tsx";
import { MenuIcon } from "./menu-icon.tsx";
import type { WorkSection } from "./navigation.ts";

/** 좁은 폭에서는 상품 목록 아래에 상세가 묻히므로 목록 주소에서는 목록만, 그 밖의 상품 주소에서는 상세만 보인다. 홈은 둘 다 이어 보인다. */
export const narrowPart = (section: WorkSection, pathname: string) => section !== "products" ? undefined : pathname === "/products" ? "list" : "detail";
/** 좁은 폭의 상품 상세 맨 위에서 상품 목록으로 돌아가는 줄. 뒤로 갈 곳이 없어도 늘 목록으로 간다. */
export function ProductBack({ href }: { href: string }) {
  return <Link className={controlClass("text", "product-back")} href={href} scroll={false}><MenuIcon name="back" /><span>상품</span></Link>;
}
/** 좁은 폭에서 목록을 떠나면 새 화면의 맨 위를 보이고, 돌아오면 보던 자리로 되돌린다. 넓은 폭에서는 창이 넘어가지 않아 아무 일도 하지 않는다. */
export function useNarrowListScroll(pathname: string) {
  const list = pathname === "/products";
  const shown = useRef(list);
  const position = useRef(0);
  useEffect(() => {
    const remember = () => { if (shown.current) position.current = window.scrollY; };
    window.addEventListener("scroll", remember, { passive: true });
    return () => window.removeEventListener("scroll", remember);
  }, []);
  useLayoutEffect(() => {
    if (shown.current === list) return;
    shown.current = list;
    window.scrollTo(0, list ? position.current : 0);
  }, [list]);
  useNarrowFocus(pathname);
}

const hidden = (element: Element | null) => !element?.getClientRects().length;
/** 좁은 폭에서는 목록과 상세 가운데 하나만 보여 누른 줄이나 돌아가기 줄이 사라진다. 상세를 열면 그 제목으로, 돌아오면 눌렀던 줄로 초점을 옮긴다. */
function useNarrowFocus(pathname: string) {
  const before = useRef(pathname);
  useEffect(() => {
    const from = before.current;
    before.current = pathname;
    if (from === pathname) return;
    const list = document.querySelector(".work-list"), detail = document.querySelector(".work-area");
    const opened = from === "/products" && hidden(list);
    if (!opened && !(pathname === "/products" && from.startsWith("/products/") && hidden(detail))) return;
    /** 찾던 곳이 나타났거나 사용자가 먼저 초점을 옮겼으면 끝난다. */
    const settle = () => {
      const active = document.activeElement;
      if (active && active !== document.body && !hidden(active)) return true;
      const target = opened ? detail?.querySelector<HTMLElement>("h1")
        : [...list?.querySelectorAll<HTMLAnchorElement>("a.product-index-row") ?? []].find(row => new URL(row.href).pathname === from.split("/", 3).join("/"));
      if (!target) return false;
      if (opened) target.tabIndex = -1;
      target.focus({ preventScroll: true });
      const { top, bottom } = target.getBoundingClientRect();
      if (bottom <= 0 || top >= window.innerHeight) target.scrollIntoView({ block: "center" });
      return true;
    };
    if (settle()) return;
    const observer = new MutationObserver(() => { if (settle()) observer.disconnect(); });
    observer.observe((opened ? detail : list) ?? document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [pathname]);
}
