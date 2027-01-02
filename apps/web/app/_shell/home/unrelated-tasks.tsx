"use client";
import "./unrelated-tasks.css";
import "./task-badges.css";
import Link from "next/link";
import type { ReactNode } from "react";
import type { homeTaskSchema } from "../home-api.ts";
import type { z } from "zod";
import { controlClass } from "../controls/button.tsx";
import { MenuIcon } from "../menu-icon.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { closedTaskLabel } from "./task-rows.ts";
import { whenLabel } from "./task-format.ts";
import { unrelatedDelay, unrelatedTaskTitle } from "./unrelated-task-copy.ts";
import { useNow } from "./use-now.ts";

type UnrelatedTask = z.infer<typeof homeTaskSchema>;
/** 늦어진 읽기 종류와 마지막 확인 시각은 목록과 상세에서 같은 글을 쓴다. */
export function unrelatedTaskNote({ target, salesChannels, detail }: Pick<DetailTask, "target" | "salesChannels" | "detail">, now: number): ReactNode {
  const seller = salesChannels?.map(channel => channel.name).join(" · ");
  const delay = unrelatedDelay(target);
  const last = detail?.lastCollectedAt;
  return delay ? last === null ? delay.never : last && <>{delay.last} {whenLabel(last, now)} · <span>{delay.rest}</span></> : seller;
}

/**
 * 상품과 무관한 할 일의 목록(design/blocks/task-detail.md). total이 null이면 다 확인하지 못한 것이다.
 * "지금 가져오기", "지금 확인하기", "연결 확인하기"는 그 서버와 화면이 생기면 줄마다 하나씩 더한다(R371).
 */
export function UnrelatedTasks({ tasks, total, back, notice, children, closedHref, onOpenClosed }: { tasks: UnrelatedTask[]; total: number | null; back?: ReactNode; notice?: ReactNode; children?: ReactNode; closedHref: (task: UnrelatedTask) => string; onOpenClosed: (task: UnrelatedTask) => void }) {
  const now = useNow();
  return <section className="unrelated-detail" aria-labelledby="home-tasks-title">
    <div className="unrelated-heading"><h2 id="home-tasks-title">상품과 무관한 할 일{total !== null && ` ${total.toLocaleString("ko-KR")}건`}</h2>{back}</div>
    {notice}
    {tasks.length > 0 && <ul>{tasks.map(task => { const name = unrelatedTaskTitle(task), note = unrelatedTaskNote(task, now); const closed = closedTaskLabel(task.state);
      // 종료된 줄의 상세 진입 꺾쇠는 디자인 검수에서 정한 화면 검사 F10의 예외다.
      return <li key={task.id}>{closed ? <Link className={controlClass("row", "unrelated-task-link")} href={closedHref(task)} scroll={false} data-qa-allow="F10" onNavigate={() => onOpenClosed(task)}>
        <span className="unrelated-task-label"><strong>{name}</strong><span className="task-closed-badge">{closed}</span></span>
        <MenuIcon name="chevron-right" />
      </Link>
        : <><strong>{name}</strong>{note && <p>{note}</p>}</>}</li>; })}</ul>}
    {children}
  </section>;
}
