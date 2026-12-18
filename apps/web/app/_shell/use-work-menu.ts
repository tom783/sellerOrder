"use client";
import { useEffect, useRef, useState } from "react";

export function useWorkMenu() {
  const ref = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [mobileException, setMobileException] = useState(false);
  useEffect(() => {
    const menu = ref.current!;
    const root = getComputedStyle(document.documentElement);
    const compact = matchMedia(`(width < ${root.getPropertyValue("--layout-menu-collapse-below").trim()})`);
    const touch = matchMedia("(pointer: coarse), (hover: none)");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    // R136은 320·390px 검증 폭만 승인됐다. 375·800px의 같은 넘침은 예외가 아니다.
    const mobile = matchMedia("(width: 390px), (width: 320px)");
    let pointerInside = false;
    let focusInside = menu.contains(document.activeElement);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: "open" | "close" | undefined;
    function cancel() { clearTimeout(timer); timer = undefined; pending = undefined; }
    function delay(property: string) {
      const value = getComputedStyle(menu).getPropertyValue(property).trim();
      return parseFloat(value) * (value.endsWith("ms") ? 1 : 1000);
    }
    function schedule(target: "open" | "close") {
      cancel();
      if (!compact.matches) return;
      const ms = delay(`--work-menu-${target}-delay`);
      if (ms === 0) { setOpen(target === "open"); return; }
      pending = target;
      timer = setTimeout(() => { pending = undefined; timer = undefined; setOpen(target === "open"); }, ms);
    }
    function closeIfOutside() { if (!pointerInside && !focusInside) schedule("close"); }
    function enter(event: PointerEvent) {
      if (event.pointerType === "touch" || touch.matches) return;
      pointerInside = true;
      schedule("open");
    }
    function leave(event: PointerEvent) {
      if (event.pointerType === "touch") return;
      pointerInside = false;
      closeIfOutside();
    }
    function focus(event: FocusEvent) {
      focusInside = true;
      if (pending === "close") cancel();
      if (!menu.contains(event.relatedTarget as Node | null) && event.target instanceof Element && !event.target.closest(".menu-toggle") && event.target.matches(":focus-visible")) schedule("open");
    }
    function blur(event: FocusEvent) { focusInside = menu.contains(event.relatedTarget as Node | null); closeIfOutside(); }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !compact.matches) return;
      cancel();
      setOpen(false);
    }
    function activate(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest(".menu-toggle") && compact.matches) {
        cancel();
        setOpen(value => !value);
      } else if (event.target.closest("a")) {
        cancel();
        setOpen(false);
      }
    }
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !menu.contains(event.target)) {
        cancel();
        setOpen(false);
      }
    }
    function resize() {
      cancel();
      setOpen(false);
      pointerInside = !touch.matches && menu.matches(":hover");
      focusInside = menu.contains(document.activeElement);
    }
    function motion() {
      const target = pending;
      cancel();
      if (target && reduced.matches) setOpen(target === "open");
    }
    function exception() { setMobileException(mobile.matches); }
    exception();
    menu.addEventListener("pointerenter", enter);
    menu.addEventListener("pointerleave", leave);
    menu.addEventListener("focusin", focus);
    menu.addEventListener("focusout", blur);
    menu.addEventListener("click", activate);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    compact.addEventListener("change", resize);
    touch.addEventListener("change", resize);
    reduced.addEventListener("change", motion);
    mobile.addEventListener("change", exception);
    return () => {
      cancel();
      menu.removeEventListener("pointerenter", enter);
      menu.removeEventListener("pointerleave", leave);
      menu.removeEventListener("focusin", focus);
      menu.removeEventListener("focusout", blur);
      menu.removeEventListener("click", activate);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
      compact.removeEventListener("change", resize);
      touch.removeEventListener("change", resize);
      reduced.removeEventListener("change", motion);
      mobile.removeEventListener("change", exception);
    };
  }, []);
  return { ref, open, mobileException };
}
