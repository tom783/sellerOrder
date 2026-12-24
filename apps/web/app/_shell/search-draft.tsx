"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

const SearchDraftContext = createContext<{ draft: string; setDraft: (value: string) => void } | null>(null);

/** 검색 버튼을 누르기 전의 글. 검색창이 잠시 없어지거나 다른 목록의 검색창으로 바뀌어도 남도록 목록 바깥에서 가진다. */
export function SearchDraftProvider({ query, children }: { query: string; children: ReactNode }) {
  const [draft, setDraft] = useState(query);
  useEffect(() => setDraft(query), [query]);
  return <SearchDraftContext.Provider value={{ draft, setDraft }}>{children}</SearchDraftContext.Provider>;
}
export function useSearchDraft() {
  const context = useContext(SearchDraftContext);
  if (!context) throw new Error("검색어 입력 상태가 필요합니다.");
  return context;
}
