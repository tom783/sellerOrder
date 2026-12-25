import "./sub-menu.css";
import Link from "next/link";
import { menuPages, type WorkSection } from "./navigation.ts";

/** 고른 메뉴 바로 아래에 펼치는 하위 메뉴. 모양은 디자인 총괄의 임시 기준이고 오너가 아직 보지 않았다(R382). */
export function SubMenu({ section, label, pathname, href, onSelect }: { section: WorkSection; label: string; pathname: string; href: (path: string) => string; onSelect: (path: string) => void }) {
  const pages = menuPages(section);
  if (pages.length === 0) return null;
  return <nav className="section-menu" aria-label={`${label} 메뉴`}>{pages.map(page =>
    <Link key={page.href} href={href(page.href)} aria-current={pathname === page.href ? "page" : undefined} onClick={() => onSelect(page.href)}>{page.label}</Link>)}</nav>;
}
