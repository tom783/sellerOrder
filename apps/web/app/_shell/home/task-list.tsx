"use client";
import "./task-list.css";
import "./task-badges.css";
import Link from "next/link";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { z } from "zod";
import { Button, controlClass } from "../controls/button.tsx";
import type { ReadFailure } from "../api.ts";
import { homeTaskRowPageSchema, sameHomeSnapshot, staleZero, taskCheck, type HomeSummary, type TaskRow } from "../home-api.ts";
import { IndexFrame } from "../product-index.tsx";
import { ReadStatus } from "../read-status.tsx";
import { usePagedRead } from "../use-paged-read.ts";
import { useWorkData } from "../work-data.tsx";
import { workHref } from "../navigation.ts";
import { MenuIcon } from "../menu-icon.tsx";
import { AllClear, NoneHere } from "./all-clear.tsx";
import { restoreClaimFocus, useClaimDelivery } from "./claim-delivery-state.tsx";
import { useDispatchState } from "./dispatch-state.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { SearchEmpty } from "./search-empty.tsx";
import { useHomeSelection } from "./selection-state.tsx";
import { useHomeTaskCheck, useListNews } from "./task-check.tsx";
import { confirmedLabel } from "./task-format.ts";
import { TaskRecheck, TaskUnchecked } from "./task-recheck.tsx";
import { foldText, listRowIdentity, rowProcessingTaskKey, rowKey, rowName, rowNote, rowOpens, taskGroups } from "./task-rows.ts";
import { useNow } from "./use-now.ts";

type RowPage = z.infer<typeof homeTaskRowPageSchema>;
/** 옛 서버는 표시줄을 주지 않는다. 그때는 상품 목록을 그대로 보인다. */
const unsupportedServer = "BAD_REQUEST";

/** 서버는 이 모양이 아닌 발주서 번호를 거절한다. 주소에 잘못 적힌 번호 때문에 목록까지 못 읽지 않게 보내지 않는다. */
const batchIds = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** 손대야 할 일 목록(T277-230). */
export function TaskList({ search, legacy }: { search: ReactNode; legacy: ReactNode }) {
  const { home, productQuery: query } = useWorkData();
  const { homeFilter } = useHomeFilter();
  const { productId, batchId, taskKey, addressedTask, row: opened, rowState, selectedRowName, settleRow, unrelatedSelected, selectUnrelated, clearUnrelated, undecided, suggest, expanded, setExpanded, missed, returnedFromDetail, awaitingTaskChoice } = useHomeSelection();
  const { reportTasks } = useHomeTaskCheck();
  const { entry } = useClaimDelivery();
  const now = useNow();
  const summary = home.state.status === "ready" ? home.state.data : null;
  const filter = homeFilter === "urgent" || homeFilter === "remaining_todos" ? homeFilter : "all";
  const params = new URLSearchParams({ view: "rows", expandDispatch: String(expanded) });
  // 이미 연 목록은 다시 확인하는 동안 그대로 둔다. 다른 칸이나 다른 검색어의 줄은 보이지 않는다.
  const place = `${filter}|${query}`;
  const [pin, setPin] = useState({ place, batchId });
  if (pin.batchId && batchIds.test(pin.batchId)) params.set("selectedBatchId", pin.batchId);
  if (summary) params.set("homeSnapshot", summary.snapshot);
  if (filter !== "all") params.set("filter", filter);
  if (query) params.set("q", query);
  const read = usePagedRead(summary ? `/v1/home/tasks?${params}` : null, homeTaskRowPageSchema,
    (a, b) => sameHomeSnapshot(a, b) && a.filter === b.filter && a.coverage === b.coverage
      && JSON.stringify([a.total, a.groupCounts, a.dispatchFold]) === JSON.stringify([b.total, b.groupCounts, b.dispatchFold]), home.expire);
  const answer = read.state.status === "ready" ? read.state.data : null;
  const matched = answer && summary && sameHomeSnapshot(answer, summary) && answer.filter === filter;
  const live = matched ? answer : null;
  useEffect(() => { if (answer) reportTasks(answer.snapshot, answer.unsupported); }, [answer, reportTasks]);

  const [kept, setKept] = useState<{ place: string; page: RowPage; summary: HomeSummary } | null>(null);
  if (live && summary && (kept?.page !== live || kept.place !== place)) setKept({ place, page: live, summary });
  const failed = home.state.status === "error" || read.state.status === "error" || Boolean(answer && !matched);
  // 한 번 확인하지 못했으면 새 답이 올 때까지 앞의 줄과 앞의 0건을 되살리지 않는다.
  if (failed && kept) setKept(null);
  const data = live ?? (!failed && kept?.place === place ? kept.page : null);
  const old = read.state.status === "error" && read.state.error.code === unsupportedServer;
  const [legacySnapshot, setLegacySnapshot] = useState<string | null>(null);
  if (old && summary && legacySnapshot !== summary.snapshot) setLegacySnapshot(summary.snapshot);
  const keepingLegacy = read.state.status === "loading" && summary !== null && legacySnapshot === summary.snapshot;
  // 보이는 순서대로 둔다. 저절로 여는 첫 줄이 화면의 첫 줄과 같아야 한다.
  const known = data?.items.filter((row): row is TaskRow & { unsupported: false } => !row.unsupported) ?? [], rows = taskGroups.flatMap(([group]) => known.filter(row => row.group === group));
  const own = rows.filter(row => {
    if (taskKey !== null && rowProcessingTaskKey(row) === taskKey) return true;
    const opens = rowOpens(row);
    return opens.in === "product" ? opens.productId === productId : opens.in === "batch" ? opens.batchId === batchId : opens.in === "task" && opens.key === taskKey;
  });
  // 고른 발주서가 접힌 자리에 있을 때만 서버에 접지 말라고 한다. 누를 때마다 보내면 목록을 처음부터 다시 읽는다.
  if (pin.place !== place) setPin({ place, batchId });
  else if (data && batchId !== null && pin.batchId !== batchId && !own.length) setPin({ place, batchId });
  const toggleFold = () => { if (expanded && batchId !== null) setPin({ place, batchId }); setExpanded(!expanded); };
  const sum = [summary?.unrelatedUrgent.value ?? null, summary?.unrelatedRemaining.value ?? null];
  const unrelated = filter === "urgent" ? sum[0]! : filter === "remaining_todos" ? sum[1]! : sum[0] === null || sum[1] === null ? null : sum[0]! + sum[1]!;

  // 주소가 할 일을 지정했거나 사라진 할 일에서 돌아왔으면 같은 상품의 다른 줄을 저절로 고르지 않는다(R493).
  const fallback = addressedTask === null && (opened === null || !data?.hasMore) ? own[0] : undefined;
  // 처리 키는 상태가 바뀌어도 같은 줄을 가리킨다. 다음 쪽이 있어도 이 일치가 확정된다.
  const selected = returnedFromDetail ? undefined : own.find(row => rowKey(row) === opened || taskKey !== null && rowProcessingTaskKey(row) === taskKey) ?? fallback;
  const selectedKey = selected ? taskKey ?? rowKey(selected) : null;
  const selectedState = selected?.state;
  const selectedName = selected && (selectedState || taskKey !== null && rowProcessingTaskKey(selected) === taskKey) ? rowName(selected).name : undefined;
  useEffect(() => {
    if (live && selectedKey !== null && (selectedKey !== opened || selectedState !== rowState || selectedName !== selectedRowName)) {
      settleRow(selectedKey, selectedState, selectedName);
    }
  }, [live, selectedKey, selectedState, selectedName, opened, rowState, selectedRowName, settleRow]);

  // 처음 연 상세. 홈 안에서 열 수 있는 첫 줄, 없으면 상품과 무관한 할 일이다(R393).
  const first = live && !old ? rows.find(row => rowOpens(row).in !== "away") : undefined;
  const target = first && rowOpens(first), firstProduct = target?.in === "product" ? target.productId : null, firstBatch = target?.in === "batch" ? target.batchId : null, firstTask = target?.in === "task" ? target.key : null, firstKey = first ? rowKey(first) : null;
  const settled = Boolean(live) || old || failed, any = rows.length > 0, snapshot = live?.snapshot ?? null;
  // 요약 띠와 같은 판정을 쓴다. 확인 상태를 주지 않는 옛 응답은 정말 확인하고 있는지 알 수 없어 나머지를 확인하고 있다고 말하지 않는다.
  // 새 목록이 오기 전에는 앞의 목록만 보고 확인하지 못했다고 하지 않는다.
  const checking = data !== null && data.coverage !== "complete" && (!summary || !live ? !data.unsupported : summary.taskCheckState !== undefined && taskCheck(summary, data.unsupported) === "checking");
  // 목록이 앞의 기준이면 그 기준의 요약으로 본다.
  const basis = summary ?? (data && kept?.page === data ? kept.summary : null);
  // 할 일을 다 읽었어도 보낼 발주를 확인하지 못했으면 보일 줄이 없을 때 할 일이 없다고 하지 않는다.
  // 새 요약이 아직 확인하는 중이면 목록이 오기 전에 다 확인하지 못했다고도 하지 않는다.
  const unsure = !any && basis !== null && basis.pendingDispatch.state !== "known" && (live !== null || summary?.taskCheckState !== "checking");
  const partial = data !== null && (data.coverage !== "complete" || data.unsupported || unsure) && !checking;
  // 읽은 할 일이 0건인가. 검색 결과가 없거나 고른 칸만 빈 것은 할 일이 없는 것이 아니다(R393).
  const zero = basis !== null && !data?.unsupported && basis.pendingDispatch.state === "known" && basis.urgent.value === 0 && basis.remainingTodos.value === 0;
  // 0건이지만 최근 값이 아니면 할 일이 없다고 하지 않고 다시 확인하게 한다(R439). 오른쪽은 0건인 날과 같다.
  const stale = zero && staleZero(basis);
  // 이번에 확인한 할 일이 하나도 없다. 다른 칸이나 검색어에 가려진 할 일이 있을 수 있으면 하나도 없다고 하지 않는다.
  const blankPage = partial && data.coverage !== "complete" && !any && !data.hasMore && !unrelated && !homeFilter && !query && !data.unsupported && !data.dispatchFold?.foldedBatchCount && !basis?.pendingDispatch.pendingBatchCount;
  const listed = failed && !old || blankPage ? "unread" : zero ? "empty" : old ? "old" : any || query ? "nothing" : checking ? "checking" : partial ? "nothing" : "none";
  useEffect(() => {
    if (!settled) { if (!data) suggest({ kind: "reading" }, null); return; }
    if (firstProduct !== null) suggest({ kind: "product", productId: firstProduct, row: firstKey! }, snapshot);
    else if (firstBatch !== null) suggest({ kind: "batch", batchId: firstBatch, row: firstKey! }, snapshot);
    else if (firstTask !== null) suggest({ kind: "task", key: firstTask }, snapshot);
    else suggest({ kind: !old && !failed && unrelated ? "unrelated" : listed }, snapshot);
  }, [settled, snapshot, undecided, data, firstProduct, firstBatch, firstTask, firstKey, old, failed, unrelated, listed, suggest]);

  // 고른 칸의 요약 값. 새 요약이 먼저 와서 할 일이 있다고 하거나 수를 모르면, 앞서 비어 있던 목록을 보고 비었다고 하지 않는다.
  const here = !basis ? null : filter === "urgent" ? basis.urgent.value : filter === "remaining_todos" ? basis.remainingTodos.value : basis.urgent.value === null || basis.remainingTodos.value === null ? null : basis.urgent.value + basis.remainingTodos.value;
  const late = !live && summary !== null && (here === null || unrelated === null || here > unrelated);
  // 할 일을 다 읽지 못한 목록은 다시 읽는 동안 "확인하고 있어요"로 바뀌었다가 확인하지 못했다는 글이 새로 나와 읽힌다. 글이 그대로 남는 자리는 여기서 눌렀을 때만 따로 알린다.
  const [asked, setAsked] = useState<number | null>(null), again = partial && data.coverage !== "complete" && !data.unsupported || (partial || stale) && asked === home.round;
  useListNews(!settled ? "reading" : failed && !old || blankPage || again ? "said" : "quiet");

  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [place]);


  // 새 요약이 온 뒤로는 앞의 목록에서 찾은 결과가 지금 것이 아니다. 새 요약에도 할 일이 하나도 없을 때만 없다고 한다. 요약까지 읽는 중이면 보던 말을 바꾸지 않는다.
  const incomplete = checking || partial || stale || !live && summary !== null && !zero;
  const count = (group: typeof taskGroups[number][0]) => data!.groupCounts?.[group]?.value
    // 다 확인하기 전에는 다 읽은 묶음만 건수를 적는다. 보낼 발주는 홈 요약이 따로 확인한다.
    ?? (group === "pending_dispatch" && filter === "all" && !query ? summary?.pendingDispatch.pendingBatchCount ?? null : null);
  const automatic = !homeFilter && !query && !stale && data?.coverage === "complete" && !data.unsupported ? basis?.automaticProductCount?.value : null;
  const unchecked = (error?: ReadFailure) => <TaskUnchecked error={error} dispatchKnown={summary?.pendingDispatch.state === "known"} onRetry={home.retry} />;
  const outcome = entry?.phase.kind === "list" ? entry : null;
  const focused = useRef<typeof outcome>(null);
  useLayoutEffect(() => {
    if (!outcome || !live || focused.current === outcome) return;
    focused.current = outcome;
    const list = scroll.current, rows = [...(list?.querySelectorAll<HTMLElement>("[data-claim-list-key]") ?? [])];
    const next = outcome.focus?.nextRows.map(key => rows.find(row => row.dataset.claimListKey === key)).find(Boolean);
    const target = next ?? rows[0] ?? list?.querySelector<HTMLElement>(".all-clear h2") ?? list;
    if (target && target.tagName === "H2") target.tabIndex = -1;
    restoreClaimFocus(outcome, target);
  }, [outcome, live]);
  if (old || keepingLegacy) return <IndexFrame label="상품 목록" title="상품" search={search}>{legacy}</IndexFrame>;
  return <IndexFrame label="할 일 표시줄" search={search} top={<div className="task-list-top">
    {outcome?.phase.kind === "list" && <p className="task-list-checking" role="status">{outcome.phase.text}</p>}
    {!outcome && (missed !== null || awaitingTaskChoice) && <p className="task-list-checking" role="status">보던 할 일은 처리됐거나 없어졌어요</p>}
    {checking && (any || query) && <p className="task-list-checking" role="status">확인한 할 일부터 보여 드려요. 나머지는 확인하고 있어요</p>}
    {data && summary && unrelated !== 0 && !blankPage && <Button kind="row" className="task-unrelated" aria-current={unrelatedSelected || undefined} onClick={selectUnrelated}>
      <MenuIcon name="plug" /><span>상품과 무관한 할 일{unrelated === null ? "" : ` ${unrelated.toLocaleString("ko-KR")}건`}</span>{unrelatedSelected && <MenuIcon name="check" />}<span className="task-unrelated-tag">연결</span></Button>}
  </div>}>
    <div className="product-results task-results" ref={scroll} tabIndex={0} role="group" aria-label="할 일 목록 스크롤" aria-busy={!live && !failed}>
      {home.notice && <p className="task-list-note" role="status">{home.notice}</p>}
      {!data ? failed ? unchecked(home.state.status === "error" ? home.state.error : read.state.status === "error" ? read.state.error : undefined)
        : <><Checking /><Skeleton rows={8} /></> : blankPage ? unchecked() : <>
        {(partial || stale) && <TaskRecheck time={partial ? confirmedLabel(data.asOf, now) : undefined} reading={!settled} onRetry={() => { setAsked(home.round + 1); home.retry(); }} />}
        {!any && !data.hasMore && (query ? <SearchEmpty incomplete={incomplete} /> : checking || partial ? checking && <Checking />
          : zero ? <AllClear summary={basis!} stale={stale}>{Boolean(automatic) && <Normal count={automatic!} />}</AllClear> : late ? <><Checking /><Skeleton rows={8} /></> : homeFilter && unrelated === 0 && here === 0 && <NoneHere filter={homeFilter} />)}
        {taskGroups.map(([group, label, unit]) => {
          const items = rows.filter(row => row.group === group), fold = group === "pending_dispatch" ? data.dispatchFold : null, number = count(group);
          if (!items.length && !fold?.foldedBatchCount) return null;
          return <section key={group} className="task-group"><h2>{label}{number ? ` ${number.toLocaleString("ko-KR")}${unit}` : ""}</h2>
            <ul>{items.map(row => <li key={listRowIdentity(row)}><Row row={row} now={now} selected={row === selected} onOpen={clearUnrelated} /></li>)}</ul>
            {fold !== null && fold.foldedBatchCount > 0 && <Fold fold={fold} expanded={expanded} now={now} onToggle={toggleFold} />}
          </section>;
        })}
        {checking && <Skeleton rows={any ? 2 : 8} />}
        {data.hasMore && live && <Button className="task-list-more" disabled={read.pageStatus.loading} onClick={read.loadMore}>할 일 더 보기</Button>}
        {live && read.pageStatus.error && <ReadStatus label="다음 할 일" error={read.pageStatus.error} onRetry={read.pageStatus.error.restartList ? home.retry : read.loadMore} />}
        {Boolean(automatic) && any && <Normal rest count={automatic!} />}
      </>}
    </div>
  </IndexFrame>;
}

/** 한 줄. 홈 안에서 여는 줄만 고른 표시가 생긴다. */
function Row({ row, now, selected, onOpen }: { row: TaskRow; now: number; selected: boolean; onOpen: () => void }) {
  const search = useSearchParams();
  const { unfold } = useDispatchState();
  const opens = rowOpens(row), { name, extra } = rowName(row), note = rowNote(row, now), params = new URLSearchParams(search);
  const href = opens.in === "away" ? workHref(opens.path, params, null) : opens.in === "task" ? workHref("/", params, null, { taskKey: opens.key })
    : workHref("/", params, opens.in === "product" ? opens.productId : null, { row: rowKey(row), batchId: opens.in === "batch" ? opens.batchId : undefined });
  const open = () => { onOpen(); if (opens.in === "batch") unfold(); };
  return <Link className={controlClass("row", "task-row")} data-kind={row.kind} data-claim-list-key={listRowIdentity(row)} href={href} scroll={false} aria-current={selected || undefined} onClick={opens.in === "away" ? undefined : open}>
    <span className="task-row-text"><strong>{name}{extra && <span> {extra}</span>}</strong>
      {note && <span className={note.shape === "closed" ? "task-note task-closed-badge" : "task-note"} data-shape={note.shape} data-urgent={row.urgent && note.shape !== "closed" || undefined}>{note.text}</span>}</span>
    {selected && <MenuIcon name="check" />}
    {/* 연결 필요처럼 판매 금액을 모르는 줄은 비운다. 0원으로 적지 않는다. */}
    {row.sortRevenue && <span className="task-amount">{row.sortRevenue.amount.toLocaleString("ko-KR")}원</span>}
  </Link>;
}
function Fold({ fold, expanded, now, onToggle }: { fold: NonNullable<RowPage["dispatchFold"]>; expanded: boolean; now: number; onToggle: () => void }) {
  const text = foldText(fold, now);
  // 끝의 꺾쇠는 다른 화면으로 가는 화살표가 아니라 펼침 표시다(확정 화면 663:1454). 화면 검사 F10의 예외로 둔다.
  return <Button kind="row" className="task-fold-row" data-qa-allow="F10" aria-expanded={expanded} onClick={onToggle}>
    <span>{expanded ? "접기" : <>{text.action}<span className="task-fold-note" data-urgent={fold.hasUrgent || undefined}> · {text.note}</span></>}</span><MenuIcon name="chevron" /></Button>;
}
/** 전체 할 일의 맨 아래에서 홈에 없는 상품이 잘 돌아가고 있음을 알린다. 목록에 상품이 있을 때만 "나머지"라고 한다(R372). */
function Normal({ rest = false, count }: { rest?: boolean; count: number }) {
  const search = useSearchParams();
  return <p className="task-normal"><MenuIcon name="circle-check" /><span className="task-normal-text"><span>{rest && "나머지 "}{count.toLocaleString("ko-KR")}개 상품 정상 자동 처리 중</span><span className="task-normal-dot" aria-hidden="true"> · </span><Link href={workHref("/products", new URLSearchParams(search), null)}>상품 메뉴로 가기</Link></span></p>;
}
/** 확인한 할 일이 아직 하나도 없을 때의 제목(확정 그림 782:7233). */
const Checking = () => <div className="task-list-loading" role="status"><h2>할 일을 확인하고 있어요</h2></div>;
/** 아직 확인하지 않은 줄의 자리. */
function Skeleton({ rows }: { rows: number }) {
  return <div className="task-skeleton">{Array.from({ length: rows }, (_, index) => <div key={index} aria-hidden="true"><i /><i /><i /></div>)}</div>;
}
