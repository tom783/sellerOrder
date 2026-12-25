"use client";
import "./home-search.css";
import { ProductSearch } from "../product-search.tsx";
import { useWorkData } from "../work-data.tsx";

/** 홈의 검색 칸. 넓은 폭은 홈 위쪽, 좁은 폭은 목록 안에 같은 칸을 둔다. 주문번호·수취인 검색이 들어오기 전에는 상품명으로만 찾는다. */
export function HomeSearch({ place }: { place: "head" | "list" }) {
  const { setProductQuery } = useWorkData();
  // 빈 검색 칸 옆에 앞 검색어로 거른 목록이 남으면 할 일이 없다고 읽힌다. 다 지우면 바로 모두 보인다.
  return <div className={`home-search home-search-${place}`}><ProductSearch placeholder="상품명으로 검색" onSearch={setProductQuery} onClear={() => setProductQuery("")} /></div>;
}
