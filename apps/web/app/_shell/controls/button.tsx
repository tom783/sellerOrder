import type { ComponentProps } from "react";

/** 누르는 것의 종류. 상태마다의 색은 controls.css에만 있다. */
const kinds = {
  primary: "primary-action",
  /** 테두리 버튼. button의 기본 모양이다. */
  outline: "",
  text: "control-text",
  /** 목록의 줄. 초점 선이 안쪽이다. */
  row: "control-row",
  /** 상세의 이름 줄과 접힌 줄. 면이 줄보다 양옆으로 넓고 초점 선이 바깥이다. */
  line: "control-line",
};
/** 링크처럼 button이 아닌 것에 같은 모양을 준다. */
export const controlClass = (kind: keyof typeof kinds, className?: string) => [kinds[kind], className].filter(Boolean).join(" ") || undefined;

/** 못 누름은 blocked로만 준다. aria-disabled만 주면 눌리는 채로 남으므로 타입에서 막는다. */
export type ButtonProps = ComponentProps<"button"> & { "aria-disabled"?: never; blocked?: boolean };

/** 버튼 하나. blocked면 눌러도 아무 일이 없지만, disabled와 달리 키보드 초점은 그 자리에 남는다. */
export function Button({ kind = "outline", blocked = false, className, onClick, ...props }: ButtonProps & { kind?: keyof typeof kinds }) {
  return <button type="button" {...props} className={controlClass(kind, className)} aria-disabled={blocked || undefined} onClick={blocked ? event => event.preventDefault() : onClick} />;
}
