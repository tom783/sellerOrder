import search from "./icons/search.svg";
import home from "./icons/home.svg";
import products from "./icons/products.svg";
import sales from "./icons/sales.svg";
import settings from "./icons/settings.svg";
import type { WorkSection } from "./navigation.ts";

const icons: Record<WorkSection, { src: string }> = { search, home, products, sales, settings };
export function MenuIcon({ name }: { name: WorkSection }) {
  return <span className="menu-icon" aria-hidden="true" style={{ maskImage: `url("${icons[name].src}")` }} />;
}
