"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { homeFilterSchema, type HomeFilter } from "../api.ts";

/** 요약 띠에서 고른 칸. 주소에만 두므로 새로고침과 뒤로 가기에 남는다. null은 "전체 할 일"이다. */
export function useHomeFilter() {
  const pathname = usePathname(), search = useSearchParams(), router = useRouter();
  const parsed = homeFilterSchema.safeParse(search.get("homeFilter"));
  const setHomeFilter = (value: HomeFilter | null) => {
    const next = new URLSearchParams(search);
    for (const key of ["cursor", "snapshot", "homeSnapshot", "salesSnapshot"]) next.delete(key);
    if (value) next.set("homeFilter", value); else next.delete("homeFilter");
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };
  return { homeFilter: pathname === "/" && parsed.success ? parsed.data : null, setHomeFilter };
}
