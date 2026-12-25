import "./all-clear.css";

/** 할 일이 없을 때 가운데 목록에 보이는 것(T277-233). 거른 칸과 검색어에 맞는 것이 없을 때도 여기로 온다. */
export function AllClear({ incomplete }: { incomplete: boolean }) {
  return <p className="all-clear" role="status">{incomplete ? "확인된 할 일이 없습니다." : "조건에 맞는 할 일이 없습니다."}</p>;
}
