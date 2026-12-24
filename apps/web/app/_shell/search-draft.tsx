"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

const SearchDraftContext = createContext<{ draft: string; setDraft: (value: string) => void } | null>(null);

/**
 * 검색 버튼을 누르기 전의 글. 홈 안에서 검색창이 잠시 없어지거나 다른 목록의 검색창으로 바뀌어도 남도록 목록 바깥에서 가진다.
 * 할 일 표시줄이 있는 홈과 다른 메뉴를 오가면 적용된 검색어로 되돌린다. 넣다 만 글이 남으면 걸려 있는 검색어를 알 수 없다.
 */
export function SearchDraftProvider({ query, home, taskBar, children }: { query: string; home: boolean; taskBar: boolean; children: ReactNode }) {
  const [draft, setDraft] = useState(query);
  const [place, setPlace] = useState({ home, taskBar });
  if (place.home !== home || place.taskBar !== taskBar) {
    setPlace({ home, taskBar });
    if (place.home !== home && place.taskBar !== taskBar) setDraft(query);
  }
  useEffect(() => setDraft(query), [query]);
  return <SearchDraftContext.Provider value={{ draft, setDraft }}>{children}</SearchDraftContext.Provider>;
}
export function useSearchDraft() {
  const context = useContext(SearchDraftContext);
  if (!context) throw new Error("검색어 입력 상태가 필요합니다.");
  return context;
}
