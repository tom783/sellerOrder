"use client";
import { useState, type FormEvent } from "react";
import { normalizeSearch } from "./api.ts";
import { useSearchDraft } from "./search-draft.tsx";

export function ProductSearch({ placeholder = "상품명 검색", onSearch }: { placeholder?: string; onSearch: (value: string) => void }) {
  const { draft, setDraft } = useSearchDraft();
  const [error, setError] = useState("");
  return <form className="product-search" role="search" aria-label="상품명 검색" onSubmit={(event: FormEvent) => { event.preventDefault(); const value = normalizeSearch(draft); if (Array.from(value).length > 200) { setError("검색어는 200자 이내로 입력해 주세요."); return; } if (draft && !value) { setError("검색어에 공백만 넣을 수 없습니다."); return; } setError(""); onSearch(value); }}>
    <input aria-label="상품명 검색" type="search" maxLength={200} placeholder={placeholder} aria-invalid={Boolean(error)} value={draft} onChange={event => setDraft(event.target.value)} />
    <button type="submit">검색</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}
