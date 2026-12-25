"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { createContext, useContext, useState, type ReactNode } from "react";
import { workHref } from "../navigation.ts";
import { useHomeFilter } from "./filter-state.ts";

const UnrelatedContext = createContext<{ unrelated: boolean; setUnrelated: (value: boolean) => void } | null>(null);
/** "상품과 무관한 할 일"을 골랐는지. 거른 칸이 바뀌면 풀린다. */
export function HomeSelectionProvider({ children }: { children: ReactNode }) {
  const { homeFilter } = useHomeFilter();
  const [state, setState] = useState({ homeFilter, unrelated: false });
  if (state.homeFilter !== homeFilter) setState({ homeFilter, unrelated: false });
  return <UnrelatedContext.Provider value={{ unrelated: state.unrelated, setUnrelated: unrelated => setState({ homeFilter, unrelated }) }}>{children}</UnrelatedContext.Provider>;
}
/** 가운데 목록에서 고른 것. 상품은 주소의 product에, 상품과 무관한 할 일은 화면 상태에 둔다. */
export function useHomeSelection() {
  const context = useContext(UnrelatedContext);
  if (!context) throw new Error("홈에서 고른 줄의 상태가 필요합니다.");
  const search = useSearchParams(), router = useRouter();
  const productId = search.get("product");
  return {
    productId, unrelated: context.unrelated,
    selectUnrelated: () => { context.setUnrelated(true); if (productId) router.replace(workHref("/", new URLSearchParams(search), null), { scroll: false }); },
    clearUnrelated: () => context.setUnrelated(false),
  };
}
