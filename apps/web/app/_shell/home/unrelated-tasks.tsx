"use client";
import "./unrelated-tasks.css";
import Link from "next/link";
import type { ReactNode } from "react";
import type { homeTaskSchema } from "../home-api.ts";
import type { z } from "zod";
import { closedTaskLabel } from "./task-rows.ts";
import { whenLabel } from "./task-format.ts";
import { useNow } from "./use-now.ts";

type UnrelatedTask = z.infer<typeof homeTaskSchema>;
const delays: Record<string, { name: string; last: string; rest: string; never: string }> = {
  "order.collect": { name: "주문 수집 지연", last: "마지막으로 가져온 시각", rest: "그 뒤 주문은 아직 안 보일 수 있어요", never: "아직 한 번도 가져오지 못했어요" },
  "claim.read": { name: "클레임 확인 지연", last: "마지막으로 확인한 시각", rest: "그 뒤 취소·반품은 아직 안 보일 수 있어요", never: "아직 한 번도 확인하지 못했어요" },
  "product.list": { name: "상품 목록 확인 지연", last: "마지막으로 가져온 시각", rest: "그 뒤 바뀐 상품은 아직 안 보일 수 있어요", never: "아직 한 번도 가져오지 못했어요" },
};
/** 줄의 이름과 아래 글. 늦어진 읽기가 무엇인지 아는 줄만 정한 글을 쓰고, 나머지는 서버의 까닭과 판매처 이름이다. lastCollectedAt의 null은 한 번도 읽지 못한 것이고, 모르면(undefined) 아래 글이 없다. */
function line({ target, salesChannels, detail, reason }: UnrelatedTask, now: number): { name: string; note: ReactNode } {
  const seller = salesChannels?.map(channel => channel.name).join(" · ");
  const delay = target.scope?.kind === "read" ? delays[target.scope.readKind] : undefined;
  if (!delay) return { name: reason, note: seller };
  const last = detail?.lastCollectedAt;
  return { name: seller ? `${seller} ${delay.name}` : delay.name, note: last === null ? delay.never : last && <>{delay.last} {whenLabel(last, now)} · <span>{delay.rest}</span></> };
}

/**
 * 상품과 무관한 할 일의 목록(design/blocks/task-detail.md). total이 null이면 다 확인하지 못한 것이다.
 * "지금 가져오기", "지금 확인하기", "연결 확인하기"는 그 서버와 화면이 생기면 줄마다 하나씩 더한다(R371).
 */
export function UnrelatedTasks({ tasks, total, back, notice, children, closedHref }: { tasks: UnrelatedTask[]; total: number | null; back?: ReactNode; notice?: ReactNode; children?: ReactNode; closedHref: (task: UnrelatedTask) => string }) {
  const now = useNow();
  return <section className="unrelated-detail" aria-labelledby="home-tasks-title">
    <div className="unrelated-heading"><h2 id="home-tasks-title">상품과 무관한 할 일{total !== null && ` ${total.toLocaleString("ko-KR")}건`}</h2>{back}</div>
    {notice}
    {tasks.length > 0 && <ul>{tasks.map(task => { const { name, note } = line(task, now); const closed = closedTaskLabel(task.state);
      return <li key={task.id}>{closed ? <Link href={closedHref(task)} scroll={false}><strong>{name}</strong><p>{closed}</p></Link>
        : <><strong>{name}</strong>{note && <p>{note}</p>}</>}</li>; })}</ul>}
    {children}
  </section>;
}
