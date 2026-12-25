"use client";
import type { ProductIndexProps } from "../product-index.tsx";
import { DispatchList } from "./dispatch-list.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { HomeSearch } from "./home-search.tsx";
import { TaskList } from "./task-list.tsx";

/** 홈의 가운데 목록 자리. */
export function HomeList({ products }: { products: ProductIndexProps }) {
  const { homeFilter } = useHomeFilter();
  const props = { ...products, search: <HomeSearch place="list" /> };
  return homeFilter === "today_dispatch" ? <DispatchList {...props} /> : <TaskList products={props} />;
}
