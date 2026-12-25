import "./business-name.css";
import { MenuIcon } from "./menu-icon.tsx";
import type { BusinessNameView } from "./shell-reads.ts";

/** 사업자 칸(design/blocks/business-name.md, 읽는 중과 못 읽음은 R382). "사업자명 입력하기"의 링크는 입력 화면이 생길 때 건다. */
export function BusinessName({ value }: { value: BusinessNameView }) {
  return <p className="business-name" data-state={value.state} aria-busy={value.state === "loading"}>
    <MenuIcon name="store" />
    {value.state === "set" && <span className="business-name-text" title={value.name}>{value.name}</span>}
    {value.state === "unset" && <span className="business-name-text">사업자명 입력하기</span>}
    {value.state === "failed" && <span className="business-name-text"><span className="sr-only">사업자명 </span>확인 못 함</span>}
  </p>;
}
