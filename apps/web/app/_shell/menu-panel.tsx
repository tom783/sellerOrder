"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useRef, useState } from "react";
import { MenuIcon } from "./menu-icon.tsx";
import { UrgentCount, WorkMenu, type WorkMenuProps } from "./work-menu.tsx";

/** 접힌 폭의 "메뉴" 버튼과 그 아래에 열리는 창. 여닫기, Esc, 초점 가둠은 Radix Dialog가 맡는다. */
export function MenuPanel(props: WorkMenuProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [props.pathname]);
  useEffect(() => {
    // 창을 연 채 왼쪽 메뉴가 보이는 폭으로 넓히면 버튼과 창이 함께 사라지므로 닫아 화면을 막지 않는다.
    const wide = window.matchMedia(`(width >= ${getComputedStyle(document.documentElement).getPropertyValue("--layout-menu-collapse-below").trim()})`);
    const close = () => { if (wide.matches) setOpen(false); };
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);
  return <Dialog.Root open={open} onOpenChange={setOpen}>
    <div className="menu-anchor">
      <Dialog.Trigger ref={button} className="menu-button"><MenuIcon name="menu" /><span>메뉴</span>{props.urgent?.state === "count" && <> <UrgentCount value={props.urgent.count} /></>}</Dialog.Trigger>
      <Dialog.Content ref={panel} className="menu-panel" aria-describedby={undefined} onOpenAutoFocus={event => {
        // 기본값은 창 자체에 초점을 두어 키보드로 열었을 때 초점이 보이지 않는다.
        event.preventDefault();
        panel.current?.querySelector("a")?.focus({ preventScroll: true });
      }} onCloseAutoFocus={event => {
        if (button.current?.offsetParent) return;
        event.preventDefault();
        document.getElementById("work-content")?.focus({ preventScroll: true });
      }}>
        <Dialog.Title className="sr-only">메뉴</Dialog.Title>
        <WorkMenu {...props} onSelect={path => { props.onSelect(path); setOpen(false); }} />
      </Dialog.Content>
    </div>
  </Dialog.Root>;
}
