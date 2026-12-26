"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { homeFilterSchema, type HomeFilter } from "../api.ts";

/** 요약 띠에서 고른 칸. 주소에만 두므로 새로고침과 뒤로 가기에 남는다. null은 "전체 할 일"이다. */
export function useHomeFilter() {
  const pathname = usePathname(), search = useSearchParams(), router = useRouter();
  const parsed = homeFilterSchema.safeParse(search.get("homeFilter"));
  const homeFilter = pathname === "/" && parsed.success ? parsed.data : null;
  /** 칸을 바꾸면 앞 칸에서 고른 것을 풀어 오른쪽도 새 칸의 것으로 바꾼다. 고른 칸을 다시 누르면 아무것도 바꾸지 않는다. */
  const setHomeFilter = (value: HomeFilter | null) => {
    if (value === homeFilter) return;
    const next = new URLSearchParams(search);
    for (const key of ["product", "batch", "task", "taskDetail", "row", "cursor", "snapshot", "homeSnapshot", "salesSnapshot"]) next.delete(key);
    if (value) next.set("homeFilter", value); else next.delete("homeFilter");
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };
  return { homeFilter, setHomeFilter };
}
