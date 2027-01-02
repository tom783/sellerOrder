"use client";
import type { ReactNode } from "react";
import type { ProductIndexProps } from "../product-index.tsx";
import { CheckStatus } from "./check-status.tsx";
import { DispatchList } from "./dispatch-list.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { HomeSearch } from "./home-search.tsx";
import { SearchEmpty } from "./search-empty.tsx";
import { TaskList } from "./task-list.tsx";
import { ReturnCheck } from "./use-viewed.ts";

/** 홈의 가운데 목록 자리. */
export function HomeList({ products, legacy }: { products: ProductIndexProps; legacy: (props: ProductIndexProps) => ReactNode }) {
  const { homeFilter } = useHomeFilter();
  const props = { ...products, search: <HomeSearch place="list" />, empty: (incomplete: boolean) => incomplete || products.query
    ? <>{incomplete && <CheckStatus />}{products.query && <SearchEmpty incomplete={incomplete} />}</> : null };
  return <><ReturnCheck />{homeFilter === "today_dispatch" ? <DispatchList {...props} /> : <TaskList search={props.search} legacy={legacy(props)} />}</>;
}
