"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { normalizeSearch } from "../api.ts";
import { workHref } from "../navigation.ts";
import { useWorkData } from "../work-data.tsx";

/** 옛 검색 주소를 홈으로 옮긴다. 검색어는 주소에 남기지 않고 홈 검색 칸으로만 넘긴다. */
export function SearchRedirect() {
  const router = useRouter(), search = useSearchParams();
  const { setProductQuery } = useWorkData();
  useEffect(() => {
    const query = normalizeSearch(search.get("q") ?? "");
    if (query && Array.from(query).length <= 200) setProductQuery(query);
    router.replace(workHref("/", new URLSearchParams(search), search.get("product")), { scroll: false });
    // 처음 한 번만 옮긴다.
  }, []);
  return null;
}
