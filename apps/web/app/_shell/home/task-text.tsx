import "./task-text.css";
import { Fragment, type ReactNode } from "react";
import type { TextChange } from "../home-api.ts";
import { changedWords } from "./changed-words.ts";

/** 까닭 글의 문장들. 다음 문장이 같은 줄에 다 들어가지 않으면 문장째 줄을 바꾼다. 함께 다닐 문장들은 Sentences로 묶어 넣는다. apart면 넓어도 늘 줄을 나눈다. */
export function Sentences({ parts, apart }: { parts: ReactNode[]; apart?: boolean }) {
  return parts.filter(part => part !== false).map((part, index) => <Fragment key={index}>{index > 0 && " "}<span className="task-sentence" data-apart={apart || undefined}>{part}</span></Fragment>);
}
/** 바뀐 값의 "전 → 지금". 앞 값을 모르거나 전에 값이 없었으면 화살표 없이 지금 값만 둔다. */
export function Changed({ before, now }: TextChange) {
  if (!before) return now;
  return <span className="task-change"><span className="task-change-before">{before}</span>{" "}<span className="task-change-now">→ {changedWords(before, now).map(({ text, changed }, index) =>
    <Fragment key={index}>{index > 0 && " "}{changed ? <b>{text}</b> : text}</Fragment>)}</span></span>;
}
