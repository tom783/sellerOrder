"use client";
import "./dispatch-summary.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, controlClass } from "../controls/button.tsx";
import { ReadFailure } from "../api.ts";
import chevronDown from "../icons/chevron-down.svg";
import { homeDispatchPageSchema, sameHomeSnapshot, samePendingDispatch } from "../home-api.ts";
import { MenuIcon } from "../menu-icon.tsx";
import { workHref } from "../navigation.ts";
import { ReadStatus } from "../read-status.tsx";
import { usePagedRead } from "../use-paged-read.ts";
import { useWorkData } from "../work-data.tsx";
import { byExcludedReason, excludedReason, type ExcludedOrder } from "./dispatch-excluded.ts";
import { DispatchPartial } from "./dispatch-partial.tsx";
import { DispatchRecheck } from "./dispatch-recheck.tsx";
import { pendingCheck, useDispatchState, useStacked, type DispatchPage, type ExclusionPage } from "./dispatch-state.tsx";
import { dayOf, dayTime, kstDate, plainTime } from "./dispatch-time.ts";
import { useHomeFilter } from "./filter-state.ts";
import { quantityText, useProductDispatches } from "./product-dispatch.tsx";
import { useTaskCheck, type DetailTask } from "./product-tasks.ts";
import { taskIdSelection } from "./task-selection.ts";
import { useHomeSelection } from "./selection-state.tsx";
import { taskIdentity, taskKey, unlinkedTaskDetailKey } from "./task-rows.ts";
import { unknown as unknownValue } from "./task-values.ts";

type Row = DispatchPage["items"][number];
/** 오늘 보낸 발주의 순서: 최근에 보낸 순, 같으면 주문이 많은 순, 그것도 같으면 공급처 이름순. 할 일 0건의 기록도 같은 순서다. */
export const bySent = (a: Row, b: Row) => Date.parse(b.deliveredAt ?? "1970-01-01T00:00:00Z") - Date.parse(a.deliveredAt ?? "1970-01-01T00:00:00Z") || b.includedOrderCount - a.includedOrderCount || a.supplierName.localeCompare(b.supplierName, "ko");
/** 판매자가 볼 것이 가려지지 않게 휴대폰에서도 접지 않는 발주. */
const needsLook = (row: Row) => row.group === "unknown_route" || row.dispatchAttention?.taskKind === "dispatch_after_due" || (row.dispatchAttention?.lateOrderCount ?? 0) > 0;

/** 발주 요약(T277-232). 읽기만 한다. 보내기와 빼기 같은 버튼은 서버가 들어올 때까지 그리지 않는다(R371). */
export function DispatchSummary({ unread = null }: { /** 발주를 하나도 확인하지 못해 요약을 숨길 때 대신 보일 것(R385). */ unread?: ReactNode }) {
  const { home } = useWorkData();
  const { homeFilter } = useHomeFilter();
  const { batchId } = useHomeSelection();
  const { confirmed, confirmedExclusions, confirm, seen, foundNothing } = useDispatchState();
  const check = pendingCheck(home.state), snapshot = home.state.status === "ready" ? home.state.data.snapshot : null;
  const read = usePagedRead(snapshot === null ? null : `/v1/home/dispatches?${new URLSearchParams({ homeSnapshot: snapshot })}`, homeDispatchPageSchema, (a, b) => sameHomeSnapshot(a, b) && samePendingDispatch(a.pendingDispatch, b.pendingDispatch), home.expire);
  const loaded = read.state.status === "ready" ? read.state.data : null;
  const current = loaded && home.state.status === "ready" && sameHomeSnapshot(loaded, home.state.data) && samePendingDispatch(loaded.pendingDispatch, home.state.data.pendingDispatch) ? loaded : null;
  const { loadMore, pageStatus } = read;
  // 줄이 하나도 없는 쪽이거나 고른 발주서가 아직 없으면 다음 쪽을 이어 읽는다. 따라간 cursor가 다시 오면 멈춘다.
  const [followed, setFollowed] = useState<string[]>([]);
  if (!loaded && followed.length > 0) setFollowed([]);
  const blank = current !== null && current.hasMore && current.items.length === 0;
  const cursor = current && (blank || batchId && !current.items.some(row => row.id === batchId)) ? current.nextCursor : null;
  const follow = cursor !== null && !pageStatus.loading && !pageStatus.error, repeated = follow && followed.includes(cursor);
  useEffect(() => { if (follow && !repeated) { setFollowed(cursors => [...cursors, cursor]); void loadMore(); } }, [follow, repeated, cursor, loadMore]);
  const error = home.state.status === "error" ? home.state.error : read.state.status === "error" ? read.state.error
    : loaded && !current ? new ReadFailure("관련 목록의 조회 기준을 확인하지 못했습니다.", true)
      : blank ? pageStatus.error ?? (repeated ? new ReadFailure("다음 목록을 불러오지 못했습니다.", true) : undefined) : undefined;
  // 다 확인하지 못했어도 이번에 읽은 발주가 있으면 보인다(R389). 하나도 없으면 없다고 말하지 않게 읽은 것으로 치지 않는다.
  const exclusions = current?.excludedOrders;
  const hasExclusions = exclusions?.state === "uncollected" || Boolean(exclusions?.orderCount);
  const nothing = current !== null && check !== null && !current.hasMore && current.items.length === 0 && !hasExclusions;
  const live = !nothing && !blank ? current : null;
  useEffect(() => { if (current) confirm(current, live !== null); }, [current, live, confirm]);
  const empty = snapshot !== null && (nothing || error !== undefined);
  useEffect(() => { if (empty) foundNothing(snapshot); }, [empty, snapshot, foundNothing]);

  // 한 번이라도 읽었으면 다시 읽는 동안에도 보던 내용을 둔다. 로그인이나 권한이 없으면 예전 내용도 보이지 않는다.
  const data = live ?? (!error || error.retryable ? confirmed : null);
  const nextError = current ? pageStatus.error : undefined;
  const retryBlankPage = blank && nextError !== undefined && !nextError.restartList;
  if (!data) {
    if (home.state.status === "error") return null;
    if (retryBlankPage) return <Frame><ReadStatus label="다음 발주" error={nextError} onRetry={loadMore} /></Frame>;
    if (check === "failed" && (nothing || error)) {
      // 목록에도 읽은 줄이 없으면 확인하지 못했다는 말과 다시 확인하는 버튼은 가운데 목록에 있다(R385).
      const listed = seen?.page.homeSelection?.snapshot === snapshot && seen.page.items.length > 0;
      return homeFilter === "today_dispatch" && !listed ? unread : <Frame><h2 className="dispatch-title">보낼 발주 확인 못 함</h2><DispatchPartial /></Frame>;
    }
    // 새로 읽은 기준이 또 만료됐으면 저절로 되풀이하지 않고 판매자가 다시 확인하게 한다(R393).
    if (error?.restartList) return <Frame><div role="status"><h2 className="dispatch-title">보낼 발주 확인 못 함</h2></div><DispatchRecheck target="dispatch" error={error} onRetry={home.retry} /></Frame>;
    return error ? <Frame><ReadStatus label="보낼 발주" error={error} onRetry={home.retry} /></Frame> : <Frame busy><Skeleton /></Frame>;
  }
  const stale = !live && (nothing || error !== undefined);
  // 고른 발주서를 찾는 동안이나 나머지를 확인하는 동안에는 없다고 말하지 않는다(R393).
  const searching = check === "checking" || !live && !stale || cursor !== null && !repeated && !pageStatus.error;
  const missing = batchId !== null && !searching && !data.items.some(row => row.id === batchId);
  const whole = live !== null && check === null && live.coverage === "complete" && !live.hasMore;
  const exclusionPage = current ?? confirmedExclusions;
  const staleRetry = stale && !retryBlankPage;
  const summaryRetry = staleRetry || !!live && (check === "failed" || check === "old");
  const exclusionRetry = exclusionPage?.excludedOrders?.state === "uncollected";
  const pageRetry = nextError?.restartList ? summaryRetry || exclusionRetry ? undefined : home.retry : loadMore;
  return <Frame time={stale ? undefined : dayTime(data.asOf)}>
    {missing && <p className="dispatch-missing" role="status">{whole ? "고른 발주서가 발주 요약에 없어요" : "확인한 발주에는 고른 발주서가 없어요"}</p>}
    <h2 className="dispatch-title">{title(data, stale || check === "failed")}</h2>
    {stale && <div className="dispatch-stale"><p role="alert">{plainTime(data.asOf)}에 확인한 내용이에요</p>{staleRetry && <DispatchRecheck target="dispatch" error={error} onRetry={home.retry} />}</div>}
    {live && check && <DispatchPartial />}
    <Groups data={data} hasRecheck={summaryRetry} exclusionPage={exclusionPage} restartError={nextError?.restartList ? nextError : undefined} />
    {live?.hasMore && <Button className="dispatch-more" onClick={loadMore} disabled={pageStatus.loading}>발주 더 보기</Button>}
    {(live || retryBlankPage) && nextError && <ReadStatus label="다음 발주" error={nextError} onRetry={pageRetry} />}
  </Frame>;
}

function Frame({ time, busy, children }: { time?: string; busy?: boolean; children: ReactNode }) {
  const { returning } = useDispatchState();
  const name = useRef<HTMLParagraphElement>(null);
  // 상품 내역의 "발주 요약 보기"는 누르면 사라지므로 초점을 요약으로 옮긴다.
  useEffect(() => { if (returning.current) name.current?.focus({ preventScroll: true }); returning.current = false; }, [returning]);
  return <section className="dispatch-summary" aria-labelledby="dispatch-summary-name" aria-busy={busy}>
    <header><p id="dispatch-summary-name" ref={name} tabIndex={-1}>발주 요약</p>{time && <p className="dispatch-time">{time}</p>}</header>
    {children}
  </section>;
}
function Skeleton() {
  return <div className="dispatch-skeleton" aria-hidden="true">{[0, 1, 2].map(row => <div key={row}><span /><span /><span /></div>)}</div>;
}
function title({ pendingDispatch: count }: DispatchPage, failed: boolean) {
  if (count.pendingBatchCount === null) return failed ? "보낼 발주 확인 못 함" : "보낼 발주 확인 중";
  if (count.pendingBatchCount > 0) return `보낼 발주 ${count.pendingBatchCount}장`;
  // 오늘 보낸 것이 없거나 보내는 방법을 확인하지 못한 발주가 남았으면 모두 보냈다고 말하지 않는다.
  return count.sentTodayOrderCount && !count.unknownRouteBatchCount ? "보낼 발주를 모두 보냈어요" : "보낼 발주가 없어요";
}

function Groups({ data, exclusionPage, hasRecheck, restartError }: { data: DispatchPage; exclusionPage: ExclusionPage | null; hasRecheck: boolean; restartError?: ReadFailure }) {
  const { batchId } = useHomeSelection();
  const { open } = useDispatchState();
  const stacked = useStacked();
  const { items, asOf, pendingDispatch: count } = data, day = dayOf(count.date);
  const place = (row: Row) => { const date = kstDate(row.scheduledAt); return row.group !== "unknown_route" ? row.group : date < count.date ? "overdue" : date === count.date ? "today" : "future"; };
  const rows = (group: Row["group"], ...order: ((row: Row) => boolean)[]) => {
    const rank = (row: Row) => order.findLastIndex(last => last(row));
    return items.filter(row => place(row) === group).sort((a, b) => rank(a) - rank(b));
  };
  const unknown = (row: Row) => row.group === "unknown_route", file = (row: Row) => row.route === "manual";
  const overdue = rows("overdue", unknown), today = rows("today", file, unknown), automatic = rows("automatic"), future = rows("future");
  const sent = rows("sent_today").sort(bySent);
  const sentRows = sent.map(row => <Sent key={row.id} row={row} day={day} selected={row.id === batchId} />);
  // 고른 발주서가 접힌 묶음에 있으면 그 묶음을 편다(R393).
  const holds = (rows: Row[]) => rows.some(row => row.id === batchId);
  // 접은 줄은 장 수와 주문 수를 말하므로 그 묶음을 끝까지 읽었을 때만 접는다.
  const foldAutomatic = stacked && automatic.length === count.automaticBatchCount && !automatic.some(needsLook);
  const foldFuture = stacked && !data.hasMore && data.coverage === "complete" && !future.some(needsLook);
  const sheet = (row: Row) => <Sheet key={row.id} row={row} day={day} asOf={asOf} snapshot={data.snapshot} selected={row.id === batchId} />;
  const wait = (rows: Row[], orders: number) => `${dayTime(rows[0]!.scheduledAt, day)}${rows.some(row => row.scheduledAt !== rows[0]!.scheduledAt) ? "부터" : ""} · 지금까지 주문 ${orders}건`;
  return <>
    {overdue.length > 0 && <Group name="밀린 발주">{overdue.map(sheet)}</Group>}
    {today.length > 0 && <Group name="오늘 보낼 발주">{today.map(sheet)}</Group>}
    {automatic.length > 0 && (foldAutomatic
      ? <Fold id="automatic" name={`저절로 나갈 발주 ${automatic.length}장`} note={wait(automatic, count.automaticOrderCount!)} open={open.automatic ?? (count.pendingBatchCount === 0 || holds(automatic))}>{automatic.map(sheet)}</Fold>
      : <Group name="저절로 나갈 발주">{automatic.map(sheet)}</Group>)}
    {exclusionPage && <ExcludedGroup data={exclusionPage} hasRecheck={hasRecheck} restartError={restartError} />}
    {future.length > 0 && (foldFuture
      ? <Fold id="future" name={`내일 이후 발주 ${future.length}장`} note={wait(future, future.reduce((sum, row) => sum + row.includedOrderCount, 0))} open={open.future ?? holds(future)}>{future.map(sheet)}</Fold>
      : <Group name="내일 이후">{future.map(sheet)}</Group>)}
    {sent.length > 0 && (stacked && count.sentTodayOrderCount === null
      ? <Group name="오늘 보낸 발주">{sentRows}</Group>
      : <Fold id="sent" name={`오늘 보낸 발주${count.sentTodayOrderCount === null ? "" : ` · 주문 ${count.sentTodayOrderCount}건`}`} open={open.sent ?? holds(sent)}>{sentRows}</Fold>)}
  </>;
}

/** 발주서가 없어도 빠진 주문은 요약 전체에서 확인한다(R381, R489). */
function ExcludedGroup({ data, hasRecheck, restartError }: { data: ExclusionPage; hasRecheck: boolean; restartError?: ReadFailure }) {
  const { home } = useWorkData(), { open } = useDispatchState(), stacked = useStacked();
  const excluded = data.excludedOrders, title = "이번 발주에서 빠진 주문";
  if (!excluded || excluded.orderCount === 0) return null;
  if (excluded.state === "uncollected") return <section className="dispatch-group">
    <h3>{title}</h3>
    <div className="dispatch-excluded-unread dispatch-partial">
      <p role="status">이번 발주에서 빠진 주문을 확인하지 못했어요</p>
      {!hasRecheck && <DispatchRecheck target="dispatch" error={restartError} onRetry={home.retry} />}
    </div>
  </section>;
  const name = `${title} ${excluded.orderCount}건`;
  const children = <>
    {excluded.items.some(row => row.taskState === "available" && row.taskId !== null)
      ? <LinkedExcludedRows rows={excluded.items} basis={data} />
      : <ExcludedRows rows={excluded.items} />}
    {excluded.omittedOrderCount > 0 && <li className="dispatch-excluded-more">외 주문 {excluded.omittedOrderCount}건</li>}
  </>;
  return stacked ? <Fold id="excluded" name={name} open={open.excluded ?? false}>{children}</Fold> : <Group name={name}>{children}</Group>;
}

function LinkedExcludedRows({ rows, basis }: { rows: ExcludedOrder[]; basis: Pick<DispatchPage, "snapshot" | "asOf"> }) {
  const { home } = useWorkData(), search = useSearchParams();
  const current = home.state.status === "ready" && sameHomeSnapshot(home.state.data, basis);
  const selection = taskIdSelection(rows.flatMap(row => row.taskState === "available" && row.taskId ? [row.taskId] : []));
  const { check } = useTaskCheck({ active: current && selection !== null, selection: selection ?? undefined });
  const tasks = new Map(check?.items.filter(task => !task.newer).map(task => [task.id.toLowerCase(), task]));
  const params = new URLSearchParams(search);
  params.delete("homeFilter");
  const link = (row: ExcludedOrder) => {
    const task = row.taskState === "available" && row.taskId ? tasks.get(row.taskId.toLowerCase()) : undefined;
    return task ? excludedTaskHref(task, row.productId, params) : null;
  };
  return <ExcludedRows rows={rows} link={link} />;
}

/** 응답의 할 일 ID는 조회 기준 안에서만 쓰고, 주소에는 기존 처리 대상 키를 담는다. */
function excludedTaskHref(task: DetailTask, productId: string | null, params: URLSearchParams) {
  const key = taskKey(task), taskDetail = taskIdentity(task);
  if (key !== null) return workHref("/", params, null, { taskKey: key, taskDetail });
  if (task.relation === "unlinked_sale") return workHref("/", params, null, { taskKey: unlinkedTaskDetailKey(task), taskDetail });
  if (productId !== null && task.products.some(product => product.productId === productId)) return workHref("/", params, productId, { taskDetail });
  return null;
}

function ExcludedRows({ rows, link }: { rows: ExcludedOrder[]; link?: (row: ExcludedOrder) => string | null }) {
  return rows.toSorted(byExcludedReason).map((row, index) => {
    const href = link?.(row);
    const count = <span className="dispatch-count">주문 {row.orderCount}건</span>;
    return <li key={index} className="dispatch-excluded">
      {href ? <Link className={controlClass("line", "dispatch-excluded-name")} href={href} scroll={false}>
        <span>{row.displayName}<MenuIcon name="chevron" /></span>{count}
      </Link> : <div className="dispatch-excluded-name"><span>{row.displayName}</span>{count}</div>}
      <p>{excludedReason(row) ?? unknownValue}</p>
    </li>;
  });
}
function Group({ name, children }: { name: string; children: ReactNode }) {
  return <section className="dispatch-group"><h3>{name}</h3><ul>{children}</ul></section>;
}
function Fold({ id, name, note, open, children }: { id: string; name: string; note?: string; open: boolean; children: ReactNode }) {
  const { setOpen } = useDispatchState();
  return <section className="dispatch-group dispatch-fold" data-open={open} data-fold={id}>
    <div className="dispatch-fold-row"><div><h3>{name}</h3>{note && <p>{note}</p>}</div>
      <Button kind="text" aria-expanded={open} aria-label={`${name} ${open ? "접기" : "펼치기"}`} onClick={() => setOpen(id, !open)}>{open ? "접기" : "펼치기"}</Button></div>
    {open && <div className="dispatch-unfold"><ul>{children}</ul></div>}
  </section>;
}

/** 고른 발주서가 보이게 요약을 굴린다. 쌓는 폭에서는 누른 목록의 자리를 지킨다. */
function useReveal(selected: boolean) {
  const stacked = useStacked(), element = useRef<HTMLLIElement>(null);
  useEffect(() => { if (selected && !stacked) element.current?.scrollIntoView({ block: "nearest" }); }, [selected, stacked]);
  return element;
}
function Sent({ row, day, selected }: { row: Row; day: Date; selected: boolean }) {
  return <li ref={useReveal(selected)} className="dispatch-sent" aria-current={selected || undefined}><span>{row.supplierName}</span><span>{row.deliveredAt && <time dateTime={row.deliveredAt}>{dayTime(row.deliveredAt, day)}</time>}</span><span>주문 {row.includedOrderCount}건</span></li>;
}
/** 발주서 한 장. 밀린 발주와 오늘 보낼 발주만 접고 편다. */
function Sheet({ row, day, asOf, snapshot, selected }: { row: Row; day: Date; asOf: string; snapshot: string; selected: boolean }) {
  const { open, setOpen } = useDispatchState();
  const element = useReveal(selected);
  const preview = row.productPreview, expanded = preview !== null && (open[row.id] ?? selected);
  const name = <span className="dispatch-supplier">{row.supplierName}{preview && <span className="dispatch-chevron" aria-hidden="true" style={{ maskImage: `url("${chevronDown.src}")` }} />}</span>;
  const count = <span className="dispatch-count">주문 {row.includedOrderCount}건</span>;
  return <li ref={element} className={`dispatch-sheet dispatch-${row.group}`} data-open={expanded} aria-current={selected || undefined}>
    <h4>{preview ? <Button kind="line" aria-expanded={expanded} onClick={() => setOpen(row.id, !expanded)}>{name}{count}</Button> : <span>{name}{row.group !== "automatic" && count}</span>}</h4>
    <p className="dispatch-when"><Schedule row={row} day={day} asOf={asOf} /></p>
    {preview && <ul className="dispatch-products">
      {preview.products.map(product => <li key={product.productId}><span>{product.name}</span><span>주문 {product.orderCount}건{expanded && <Quantity row={row} product={product} snapshot={snapshot} />}</span></li>)}
      {preview.remainingProductCount > 0 && <li><span>외 상품 {preview.remainingProductCount}개</span><span>주문 {preview.remainingOrderCount}건</span></li>}
    </ul>}
  </li>;
}
function Schedule({ row, day, asOf }: { row: Row; day: Date; asOf: string }) {
  const when = <time dateTime={row.scheduledAt}>{dayTime(row.scheduledAt, day)}</time>;
  const file = row.route === "manual" ? " · 파일로 전달" : "";
  if (row.group === "automatic") return <><span>자동 · <time dateTime={row.scheduledAt}>{plainTime(row.scheduledAt, day)}</time>에 저절로 나가요 · </span><span>지금까지 주문 {row.includedOrderCount}건</span></>;
  if (row.group === "unknown_route") return row.daysOverdue === 0 ? "보내는 방법 확인 중" : <>{when} · 보내는 방법 확인 중</>;
  if (row.group === "future") return <>{when}{row.mode === "automatic" && row.route === "trade_link" && <span className="dispatch-mode">자동</span>}</>;
  if (row.group === "overdue") return <>{when} 발주 · {row.daysOverdue}일 지남{file}</>;
  return Date.parse(row.scheduledAt) <= Date.parse(asOf) ? <>{when} 발주 · 시각 지남{file}</> : <>{when}{file}</>;
}
/** 발주 요약의 응답에는 수량이 없다. 같은 홈 기준의 상품별 발주에서 이 발주서의 줄만 더하고, 주문 수가 맞지 않으면 적지 않고, 하나라도 수량을 모르면 합도 모른다(R478). */
function Quantity({ row, product, snapshot }: { row: Row; product: { productId: string; orderCount: number }; snapshot: string }) {
  const { state } = useProductDispatches(product.productId, snapshot);
  if (state.status !== "ready" || state.data.snapshot !== snapshot) return null;
  const lines = state.data.items.filter(item => item.batchId === row.id && item.group === row.group);
  if (lines.reduce((sum, line) => sum + line.orderCount, 0) !== product.orderCount) return null;
  return <> · {quantityText(lines.reduce<number | null>((sum, { quantity }) => sum === null || quantity === null ? null : sum + quantity, 0))}</>;
}
