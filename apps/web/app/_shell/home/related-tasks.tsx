"use client";
import "./related-tasks.css";
import Link from "next/link";
import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "../controls/button.tsx";
import { ReadFailure } from "../api.ts";
import { homeFilters, homeTaskPageSchema, isClosedTask, sameHomeSnapshot, staleZero } from "../home-api.ts";
import { workHref } from "../navigation.ts";
import { observationLabel } from "../read-format.tsx";
import { ReadStatus } from "../read-status.tsx";
import { usePagedRead } from "../use-paged-read.ts";
import { useWorkData } from "../work-data.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { useHomeSelection } from "./selection-state.tsx";
import { noTasks } from "./empty-copy.ts";
import { recheckCopy } from "./recheck-copy.ts";
import { useHomeTaskCheck } from "./task-check.tsx";
import { closedTaskLabel, listedName, processingTaskKey, taskKey } from "./task-rows.ts";
import { UnrelatedTasks } from "./unrelated-tasks.tsx";

/** DEC-045: 화면의 종류 이름은 "연결"이다. API와 DB의 값은 그대로 두고 보일 때만 바꾼다. */
const categoryLabel = (category: string) => category === "연결·실행기" ? "연결" : category;
/** 고른 칸이나 상품과 무관한 할 일의 전체 목록. */
export function RelatedTasks() {
  const { home, setConnectionSnapshot } = useWorkData();
  const { homeFilter } = useHomeFilter();
  const { unrelated, unrelatedClosable, clearUnrelated, setUnrelatedTask } = useHomeSelection();
  const { reportTasks, listNews } = useHomeTaskCheck();
  const homeTaskScope = unrelated ? "unrelated" : "all";
  const search = useSearchParams();
  const filter = homeFilter === "urgent" ? "urgent" : homeFilter === "remaining_todos" ? "remaining_todos" : "all";
  const query = new URLSearchParams({ scope: homeTaskScope });
  if (filter !== "all") query.set("filter", filter);
  if (home.state.status === "ready") query.set("homeSnapshot", home.state.data.snapshot);
  const read = usePagedRead(home.state.status === "ready" ? `/v1/home/tasks?${query}` : null, homeTaskPageSchema, (a, b) => sameHomeSnapshot(a, b) && a.filter === b.filter && a.scope === b.scope && a.category === b.category && JSON.stringify(a.total) === JSON.stringify(b.total), home.expire);
  const checked = read.state.status === "ready" ? read.state.data : null;
  useEffect(() => { if (checked) reportTasks(checked.snapshot, checked.items.some(row => row.unsupported)); }, [checked, reportTasks]);
  const label = homeTaskScope === "unrelated" ? "상품과 무관한 할 일" : homeFilters.find(value => value.value === filter)?.label ?? "전체 할 일";
  if (read.state.status !== "ready") return <section className="home-task-list"><h2>{label}</h2><ReadStatus label={label} error={read.state.status === "error" ? read.state.error : undefined} onRetry={home.retry} /></section>;
  const data = read.state.data;
  const expected = home.state.status === "ready" ? homeTaskScope === "unrelated" ? filter === "urgent" ? home.state.data.unrelatedUrgent : home.state.data.unrelatedRemaining : filter === "urgent" ? home.state.data.urgent : home.state.data.remainingTodos : undefined;
  const allValue = home.state.status === "ready" && filter === "all" ? (homeTaskScope === "unrelated" ? [home.state.data.unrelatedUrgent, home.state.data.unrelatedRemaining] : [home.state.data.urgent, home.state.data.remainingTodos]) : null;
  const sameTotal = allValue ? allValue.some(value => value.value === null) ? data.total.state === "uncollected" : data.total.value === allValue[0]!.value! + allValue[1]!.value! : JSON.stringify(data.total) === JSON.stringify(expected);
  if (home.state.status !== "ready" || data.snapshot !== home.state.data.snapshot || data.asOf !== home.state.data.asOf || data.filter !== filter || data.scope !== homeTaskScope || data.category !== null || !sameTotal) return <ReadStatus label={label} error={new ReadFailure("관련 목록의 조회 기준을 확인하지 못했습니다.", true)} onRetry={home.retry} />;
  const supported = data.items.filter(row => !row.unsupported);
  // 최근 값이 아닌 0건이거나 보낼 발주를 확인하지 못했으면 보일 줄이 없을 때 할 일이 없다고 하지 않는다(가운데 목록과 같다). 상품과 무관한 할 일에는 발주가 없다.
  const unsure = supported.length === 0 && (staleZero(home.state.data) || !unrelated && home.state.data.pendingDispatch.state !== "known");
  const incomplete = data.coverage !== "complete" || supported.length !== data.items.length || unsure;
  const selectClosedUnrelated = (row: Omit<typeof supported[number], "unsupported">) => setUnrelatedTask(processingTaskKey(row), true);
  const href = (row: Omit<typeof supported[number], "unsupported">) => {
    if (isClosedTask(row.state)) return workHref("/", new URLSearchParams(search), null, { taskKey: processingTaskKey(row) });
    if (row.target.kind === "connection") return workHref("/settings/connections", new URLSearchParams(search), null);
    if (row.target.kind === "device") return workHref("/settings/devices", new URLSearchParams(search), null);
    const key = taskKey(row);
    if (key !== null) return workHref("/", new URLSearchParams(search), null, { taskKey: key });
    if (row.relation === "unlinked_sale") return workHref("/products/mapping", new URLSearchParams(search), null);
    if (row.products[0]) return workHref("/", new URLSearchParams(search), row.products[0].productId);
    return workHref(row.category === "송장" ? "/sales/orders" : "/sales/exceptions", new URLSearchParams(search), null);
  };
  const more = <>{data.hasMore && <Button onClick={read.loadMore} disabled={read.pageStatus.loading}>할 일 더 보기</Button>}
    {read.pageStatus.error && <ReadStatus label="다음 할 일" error={read.pageStatus.error} onRetry={read.pageStatus.error.restartList ? home.retry : read.loadMore} />}</>;
  // 목록이 같은 말을 알렸으면 여기서는 보이기만 한다.
  const live = listNews === "quiet", notice = incomplete && <p key={String(live)} role={live ? "status" : undefined}>할 일을 다 확인하지 못했어요 <Button aria-label={recheckCopy.name(unrelated ? "unrelated" : "tasks")} onClick={home.retry}>{recheckCopy.button}</Button></p>;
  // "선택 풀기"는 휴대폰 창의 "닫기"(T277-234)가 들어올 때까지의 임시 자리다.
  if (unrelated) return <UnrelatedTasks tasks={supported} total={incomplete ? null : data.total.value} back={unrelatedClosable && <Button onClick={clearUnrelated}>선택 풀기</Button>}
    notice={notice} closedHref={href} onOpenClosed={selectClosedUnrelated}>
    {more}
  </UnrelatedTasks>;
  return <section className="home-task-list" aria-labelledby="home-tasks-title"><div className="home-list-heading"><h2 id="home-tasks-title">{label} {!incomplete && data.total.state === "known" ? `${data.total.value}건` : "확인하지 못함"}</h2></div>
    {notice}
    {supported.length === 0 && !incomplete && <p role="status">{noTasks(filter)}</p>}
    <ul>{supported.map(row => <li key={row.id}><div><strong>{row.products.length ? row.products.map(product => `${product.productName}${product.optionName ? ` · ${product.optionName}` : ""}`).join(" / ") : row.relation === "unlinked_sale" && taskKey(row) === null ? "연결 필요" : row.relation.startsWith("unlinked_") ? listedName(row) : "상품과 무관한 할 일"}</strong>
      <p>{categoryLabel(row.category)} · {closedTaskLabel(row.state) ?? row.state}{!isClosedTask(row.state) && row.dueAt ? <> · <time dateTime={row.dueAt}>{observationLabel(row.dueAt)}</time>까지</> : ""}</p></div><p>{row.reason}</p>
      <Link href={href(row)} scroll={false} onNavigate={row.relation === "unrelated" && isClosedTask(row.state) ? () => selectClosedUnrelated(row) : undefined}
        onClick={() => { if (!isClosedTask(row.state) && row.relation === "unlinked_sale" && taskKey(row) === null) setConnectionSnapshot(home.state.status === "ready" ? home.state.data.connectionSummary.snapshot : undefined); }}>{isClosedTask(row.state) ? "상세 보기" : "관련 업무"}</Link></li>)}</ul>
    {more}
  </section>;
}
