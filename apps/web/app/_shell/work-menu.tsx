import Link from "next/link";
import { BusinessName } from "./business-name.tsx";
import { MenuIcon } from "./menu-icon.tsx";
import { menuPages, workMenus, type WorkSection } from "./navigation.ts";
import { SubMenu } from "./sub-menu.tsx";
import type { BusinessNameView, UrgentView } from "./shell-reads.ts";

export function UrgentCount({ value }: { value: number }) {
  return <span className="urgent-count"><span className="sr-only">먼저 확인할 일 </span>{value.toLocaleString("ko-KR")}</span>;
}
export type WorkMenuProps = { section: WorkSection; pathname: string; href: (path: string) => string; businessName: BusinessNameView; urgent: UrgentView; onSelect: (path: string) => void };
/** 사업자 칸과 메뉴 줄. 왼쪽 메뉴와 메뉴 창이 함께 쓴다. */
export function WorkMenu({ section, pathname, href, businessName, urgent, onSelect }: WorkMenuProps) {
  // 지금 위치의 면은 한 곳에만 둔다. 하위 줄이 지금 화면이면 위 메뉴는 글자와 아이콘 색만 바뀐다.
  const inSubMenu = menuPages(section).some(page => page.href === pathname);
  return <>
    <BusinessName value={businessName} />
    <nav className="menu-list" aria-label="주 메뉴">{workMenus.map(item => <div key={item.id}>
      <Link className="menu-link" href={href(item.href)} aria-current={section === item.id ? inSubMenu ? "true" : "page" : undefined} onClick={() => onSelect(item.href)}>
        <MenuIcon name={item.id} /><span className="menu-label">{item.label}</span>
        {item.id === "home" && urgent && <> {urgent.state === "count" ? <UrgentCount value={urgent.count} /> : <span className="urgent-failed"><span className="sr-only">먼저 확인할 일 </span>확인 못 함</span>}</>}
      </Link>
      {section === item.id && <SubMenu section={section} label={item.label} pathname={pathname} href={href} onSelect={onSelect} />}
    </div>)}</nav>
  </>;
}
