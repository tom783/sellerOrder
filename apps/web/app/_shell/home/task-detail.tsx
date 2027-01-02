"use client";
import "./task-detail.css";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "../controls/button.tsx";
import { MenuIcon } from "../menu-icon.tsx";
import type { MenuId } from "../navigation.ts";
import { ProductPhoto } from "../product-index.tsx";

export function TaskResolved() {
  return <p className="task-reason task-resolved" role="status"><MenuIcon name="circle-check" /><span>이미 해소됐어요</span></p>;
}

/** 할 일 상세의 뼈대(design/blocks/task-detail.md). 종류별 내용은 task-kinds.tsx에서 끼운다. */
export function TaskHead({ name, photo }: { name: string; photo?: string | null }) {
  return <div className="task-head">{photo && <ProductPhoto url={photo} detail />}<h1 tabIndex={-1}>{name}</h1></div>;
}
/** 까닭 글. 색은 종류가 아니라 먼저 확인할 일에 드는지로 정한다. */
export function TaskReason({ urgent, icon, children }: { urgent: boolean; icon: MenuId | "clock"; children: ReactNode }) {
  return <p className="task-reason" data-urgent={urgent || undefined}><MenuIcon name={icon} /><span>{children}</span></p>;
}
/** 정보 줄 하나. false인 줄은 보이지 않는다. */
export type TaskRow = [label: string, value: ReactNode] | false;
export function TaskRows({ rows }: { rows: TaskRow[] }) {
  return <dl className="task-rows">{rows.map(row => row && <div key={row[0]}><dt>{row[0]}</dt><dd>{row[1]}</dd></div>)}</dl>;
}
/** 버튼 위의 알리는 글. 여럿이면 한 자리에 차례로 둔다. */
export function TaskNotices({ texts }: { texts: (string | false | null | undefined)[] }) {
  const shown = texts.filter(Boolean);
  return shown.length > 0 && <div className="task-notices">{shown.map((text, index) => <p key={index}><MenuIcon name="circle-alert" /><span>{text}</span></p>)}</div>;
}
/** 공급처에 전할 글. 판매자가 제 이름으로 보내는 글이라 복사하기 전에 그대로 보인다. */
export function TaskMessage({ text }: { text: string }) {
  const id = useId();
  return <section className="task-message" aria-labelledby={id}><h2 id={id}>보낼 문구</h2><p>{text}</p></section>;
}
/** 버튼 자리. 제자리에 있다가 칸 아래로 밀려 안 보일 때만 위에 선을 두고 칸 아래에 붙는다. */
export function TaskActions({ children, notice }: { children: ReactNode; notice?: ReactNode }) {
  const end = useRef<HTMLSpanElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    // 버튼 자리의 원래 끝이 아래로 벗어나 있는 동안이 붙어 있는 동안이다.
    const observer = new IntersectionObserver(([entry]) => setStuck(!entry!.isIntersecting && entry!.boundingClientRect.top > entry!.rootBounds!.top), { root: end.current!.closest(".work-area") });
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, []);
  return <><div className="task-actions" data-stuck={stuck || undefined}>
    {notice && <div className="task-actions-notice">{notice}</div>}{children}
  </div><span ref={end} className="task-actions-end" /></>;
}

export type FoldItem = { id: string; name: string; due: { /** null이면 때가 아니라 할 일을 적은 글이다. */ at: string | null; label: string } | null; /** 먼저 확인할 일인가. 접혀 있어도 급한 색을 쓴다. */ urgent?: boolean; body: ReactNode };
/** 한 상품에 할 일이 여럿일 때. 첫 건을 펼치고, 접힌 줄을 누르면 그 줄이 펼쳐지고 펼쳐 있던 줄이 접힌다. */
export function TaskFolds({ items, initialTask, startCollapsed = false, onOpen, onChoose }: {
  items: FoldItem[]; initialTask?: string | null; startCollapsed?: boolean;
  /** 펼친 할 일이 바뀔 때 부른다. 모두 접으면 null이고, chosen은 직접 눌렀다는 뜻이다. */
  onOpen?: (id: string | null, chosen: boolean) => void; onChoose?: () => void;
}) {
  const id = useId();
  const [picked, setPicked] = useState<string | null>();
  // 펼친 할 일이 없어지면 다시 가장 급한 하나를 펼친다.
  const open = picked === null || picked === undefined && startCollapsed ? null : items.find(item => item.id === (picked ?? initialTask))?.id ?? items[0]!.id;
  useEffect(() => onOpen?.(open, false), [open, onOpen]);
  return <div className="task-folds">{items.map((item, index) => {
    const expanded = item.id === open, body = `${id}-${index}`;
    // 줄이 바뀔 때 화살표만 떨어지지 않게 마지막 낱말과 묶는다.
    const tail = item.name.lastIndexOf(" ") + 1;
    return <section key={item.id} className="task-fold" data-open={expanded || undefined} data-urgent={item.urgent || undefined}>
      <h2><Button kind="line" aria-expanded={expanded} aria-controls={expanded ? body : undefined} onClick={() => {
        const next = expanded ? null : item.id;
        onChoose?.();
        setPicked(next);
        onOpen?.(next, true);
      }}>
        <span className="task-fold-name">{item.name.slice(0, tail)}<span>{item.name.slice(tail)}<MenuIcon name="chevron" /></span></span>{item.due && (item.due.at === null ? <span className="task-fold-due">{item.due.label}</span> : <time className="task-fold-due" dateTime={item.due.at}>{item.due.label}</time>)}
      </Button></h2>
      {expanded && <div id={body} className="task-fold-body" tabIndex={-1}>{item.body}</div>}
    </section>;
  })}</div>;
}
