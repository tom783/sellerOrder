import home from "./icons/home.svg";
import products from "./icons/products.svg";
import sales from "./icons/sales.svg";
import inventory from "./icons/inventory.svg";
import partners from "./icons/partners.svg";
import settings from "./icons/settings.svg";
import menu from "./icons/menu.svg";
import back from "./icons/back.svg";
import store from "./icons/store.svg";
import clock from "./icons/clock.svg";
import chevron from "./icons/chevron.svg";
import plug from "./icons/plug.svg";
import check from "./icons/check.svg";
import circleCheck from "./icons/circle-check.svg";
import type { MenuId } from "./navigation.ts";

const icons: Record<MenuId | "menu" | "store" | "back" | "clock" | "chevron" | "plug" | "check" | "circle-check", { src: string }> = { home, products, sales, inventory, partners, settings, menu, store, back, clock, chevron, plug, check, "circle-check": circleCheck };
export function MenuIcon({ name }: { name: keyof typeof icons }) {
  return <span className={`menu-icon menu-icon-${name}`} aria-hidden="true" style={{ maskImage: `url("${icons[name].src}")` }} />;
}
