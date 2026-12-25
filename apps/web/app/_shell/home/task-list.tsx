"use client";
import "./task-list.css";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { homeTaskRowPageSchema, sameHomeSnapshot } from "../home-api.ts";
import { IndexFrame, ProductIndexContent, productFrame, type ProductIndexProps } from "../product-index.tsx";
import { observationLabel } from "../read-format.tsx";
import { ReadStatus } from "../read-status.tsx";
import { usePagedRead } from "../use-paged-read.ts";
import { useWorkData } from "../work-data.tsx";
import { workHref } from "../navigation.ts";
import { ReadFailure } from "../api.ts";
import { AllClear } from "./all-clear.tsx";
import { useDispatchState } from "./dispatch-state.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { SearchEmpty } from "./search-empty.tsx";
import { useHomeSelection } from "./selection-state.tsx";
import { useHomeTaskCheck } from "./task-check.tsx";

const groups = [
  ["shipping_deadline", "발송 마감 임박"], ["pending_dispatch", "보낼 발주"], ["stock_claim", "품절 · 취소·반품"],
  ["connection_inventory", "연결 · 안전재고 확인"], ["other", "그 밖에 확인할 일"],
] as const;

/** 손대야 할 일 목록(T277-230). */
export function TaskList({ products }: { products: ProductIndexProps }) {
  const { home, productQuery: query } = useWorkData();
  const { homeFilter } = useHomeFilter();
  const { selectUnrelated } = useHomeSelection();
  const { batchId, selectBatch } = useDispatchState();
  const { reportTasks } = useHomeTaskCheck();
  const search = useSearchParams();
  const [expanded, setExpanded] = useState(false);
  const params = new URLSearchParams({ view: "rows", expandDispatch: String(expanded) });
  if (home.state.status === "ready") params.set("homeSnapshot", home.state.data.snapshot);
  if (homeFilter === "urgent" || homeFilter === "remaining_todos") params.set("filter", homeFilter);
  if (query) params.set("q", query);
  const read = usePagedRead(home.state.status === "ready" ? `/v1/home/tasks?${params}` : null, homeTaskRowPageSchema,
    (a, b) => sameHomeSnapshot(a, b) && a.filter === b.filter && a.coverage === b.coverage
      && JSON.stringify([a.total, a.groupCounts, a.dispatchFold]) === JSON.stringify([b.total, b.groupCounts, b.dispatchFold]), home.retry);
  const checked = read.state.status === "ready" ? read.state.data : null;
  useEffect(() => { if (checked) reportTasks(checked.snapshot, checked.unsupported); }, [checked, reportTasks]);
  if (read.state.status === "error" && read.state.error.code === "BAD_REQUEST") return <IndexFrame {...productFrame(products)}><ProductIndexContent {...products} /></IndexFrame>;
  const data = read.state.status === "ready" ? read.state.data : null;
  const expectedFilter = homeFilter === "urgent" || homeFilter === "remaining_todos" ? homeFilter : "all";
  if (data && home.state.status === "ready" && (data.snapshot !== home.state.data.snapshot || data.asOf !== home.state.data.asOf || data.filter !== expectedFilter)) {
    return <section className="product-index" aria-label="할 일 표시줄"><ReadStatus label="할 일" error={new ReadFailure("할 일의 조회 기준을 확인하지 못했습니다.", true)} onRetry={home.retry} /></section>;
  }
  const incomplete = data?.coverage !== "complete" || data.unsupported;
  const unrelated = home.state.status !== "ready" ? null : homeFilter === "urgent" ? home.state.data.unrelatedUrgent.value
    : homeFilter === "remaining_todos" ? home.state.data.unrelatedRemaining.value
      : home.state.data.unrelatedUrgent.value === null || home.state.data.unrelatedRemaining.value === null ? null
        : home.state.data.unrelatedUrgent.value + home.state.data.unrelatedRemaining.value;
  return <IndexFrame label="할 일 표시줄" title="할 일" search={products.search}>
    {data && home.state.status === "ready" && unrelated !== 0 && <button type="button" className="unrelated-tasks" onClick={selectUnrelated}>상품과 무관한 할 일 {unrelated === null ? "확인 못 함" : `${unrelated}건`}</button>}
    {read.state.status !== "ready" ? <ReadStatus label="할 일" error={home.state.status === "error" ? home.state.error : read.state.status === "error" ? read.state.error : undefined} onRetry={home.retry} /> : <div className="product-results" tabIndex={0}>
      {incomplete && <p role="status">할 일을 다 확인하지 못했어요. <button type="button" onClick={home.retry}>다시 확인하기</button></p>}
      {!data!.items.length && (query ? <SearchEmpty incomplete={incomplete} /> : <AllClear incomplete={incomplete} />)}
      {groups.map(([group, label]) => {
        const rows = data!.items.filter(row => !row.unsupported && row.group === group);
        if (!rows.length && !(group === "pending_dispatch" && data!.dispatchFold?.foldedBatchCount)) return null;
        const count = data!.groupCounts?.[group];
        return <section key={group}><h3>{label}{count?.value ? ` ${count.value}건` : ""}</h3><ul>{rows.map(row => {
          if (row.unsupported) return null;
          const href = row.kind === "dispatch" ? workHref("/", new URLSearchParams(search), null)
            : row.kind === "unlinked_sale" ? workHref("/products/mapping", new URLSearchParams(search), null)
              : workHref("/", new URLSearchParams(search), row.representativeProductId);
          return <li key={row.id}><Link className="product-index-row" href={href} scroll={false} {...row.kind === "dispatch" && { onClick: () => selectBatch(row.dispatch!.id), "aria-current": row.dispatch!.id === batchId || undefined }}><span className="product-text"><strong>{row.displayName}</strong>
            <span>{row.kind === "dispatch" ? `주문 ${row.dispatch!.includedOrderCount}건 · ${observationLabel(row.dispatch!.scheduledAt)} 발주` : `할 일 ${row.taskCount}건`}</span>
            {row.kind === "shared" && <span>외 상품 {row.productCount - 1}개</span>}{row.optionName && <span>{row.optionName}</span>}
          </span>{row.urgent && <span className="urgent">긴급</span>}</Link></li>;
        })}</ul>{group === "pending_dispatch" && !!data!.dispatchFold?.foldedBatchCount && <button type="button" onClick={() => setExpanded(value => !value)}>
          {expanded ? "발주 접기" : `나머지 발주 ${data!.dispatchFold.foldedBatchCount}장 더 보기`}</button>}</section>;
      })}
      {data!.hasMore && <button type="button" disabled={read.pageStatus.loading} onClick={read.loadMore}>할 일 더 보기</button>}
      {read.notice && <p role="status">{read.notice}</p>}
      {read.pageStatus.error && <ReadStatus label="다음 할 일" error={read.pageStatus.error} onRetry={read.loadMore} />}
    </div>}
  </IndexFrame>;
}
