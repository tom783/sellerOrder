"use client";
import "./search-empty.css";
import { Button } from "../controls/button.tsx";
import { homeFilters } from "../home-api.ts";
import { useWorkData } from "../work-data.tsx";
import { useHomeFilter } from "./filter-state.ts";

/** 검색어에 맞는 것이 없을 때. 할 일이 없다고 읽히지 않게 걸려 있는 검색어와 고른 칸을 함께 적는다. */
export function SearchEmpty({ incomplete }: { incomplete: boolean }) {
  const { productQuery, setProductQuery } = useWorkData();
  const { homeFilter } = useHomeFilter();
  const clear = () => {
    // 버튼이 사라지므로 보이는 검색 칸으로 초점을 옮긴다.
    [...document.querySelectorAll<HTMLInputElement>(".home-search input")].find(input => input.offsetParent)?.focus();
    setProductQuery("");
  };
  return <div className={`search-empty${incomplete ? " search-empty-incomplete" : ""}`}>
    <div role="status">
      <p className="search-empty-title">{incomplete ? `확인한 할 일에는 “${productQuery}”에 맞는 상품이 없어요`
        : <><span>“{productQuery}”에 맞는 상품이</span> <span>{homeFilters.find(filter => filter.value === homeFilter)?.label ?? "전체 할 일"}에 없어요</span></>}</p>
      <p className="search-empty-note">할 일이 없는 상품은 상품 메뉴에 있어요</p>
    </div>
    <Button onClick={clear}>검색어 지우기</Button>
  </div>;
}
