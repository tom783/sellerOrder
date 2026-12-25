"use client";
import "./product-sales.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { z } from "zod";
import type { homeProductSalesPageSchema } from "../home-api.ts";
import { workHref } from "../navigation.ts";
import { ReadStatus } from "../read-status.tsx";
import type { usePagedRead } from "../use-paged-read.ts";
import { useStacked } from "./dispatch-state.tsx";
import { doubt, noProducts, optionTotal, salesNote, statusCopy } from "./empty-copy.ts";

type Sales = z.infer<typeof homeProductSalesPageSchema>;
type Revenue = Sales["totals"];
/** 휴대폰에서 먼저 보이는 상품 수(SCR-01). */
const firstRows = 6;
const number = (value: number) => value.toLocaleString("ko-KR");
const optionText = (value: number | null | undefined) => typeof value === "number" ? number(value) : statusCopy.unknown;
const canceled = (revenue: Revenue) => revenue ? number(revenue.cancelCount + revenue.returnCount) : statusCopy.unknown;
const channels = (value: Sales["items"][number]["salesChannels"]) => value ? value.map(channel => channel.name).join(", ") : statusCopy.unknown;
/** 금액과, 그 금액에 들지 않은 주문이 있으면 그 수. */
function Amount({ revenue }: { revenue: Revenue }) {
  return <>{revenue?.salesAmount ? `${number(revenue.salesAmount.amount)}원` : statusCopy.unknown}{revenue && revenue.unknownAmountCount > 0 && <small>{statusCopy.someUnknown(revenue.unknownAmountCount)}</small>}</>;
}
function Doubt({ coverage, revenue }: { coverage: Sales["coverage"]; revenue: Revenue }) {
  const text = doubt(coverage, revenue?.stale ?? false);
  return text && <small>{text}</small>;
}

/** 칸의 안쪽 폭이 표를 담지 못하면 두 줄 목록으로 바꾼다. 창 폭이 아니라 칸 폭이다(1034:12434). */
function useWide() {
  const element = useRef<HTMLElement>(null), [wide, setWide] = useState(true);
  useLayoutEffect(() => {
    const target = element.current!, least = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--layout-sales-table-min"));
    const measure = () => setWide(target.clientWidth >= least);
    measure();
    const observer = new ResizeObserver(measure); observer.observe(target);
    return () => observer.disconnect();
  }, []);
  return [element, wide] as const;
}

/** 상품별 판매 현황. 넓은 화면에서는 이 자리 안에서 끝까지 넘겨 보고, 쌓는 폭에서는 여섯 개만 먼저 보인다. */
export function ProductSales({ read, data, zero, linked }: { read: ReturnType<typeof usePagedRead<Sales>>; data: Sales; zero: boolean; /** 연결한 판매처가 있는지. 모르면 null */ linked: boolean | null }) {
  const search = useSearchParams(), stacked = useStacked();
  const [element, table] = useWide(), [open, setOpen] = useState(false);
  const { loadMore, pageStatus } = read;
  // 합계의 옵션 수는 모든 쪽을 읽어야 안다. 따라간 cursor가 다시 오면 멈춘다.
  const [followed, setFollowed] = useState<string[]>([]);
  const cursor = data.hasMore && !pageStatus.loading && !pageStatus.error ? data.nextCursor : null, repeated = cursor !== null && followed.includes(cursor);
  useEffect(() => { if (cursor !== null && !repeated) { setFollowed(cursors => [...cursors, cursor]); void loadMore(); } }, [cursor, repeated, loadMore]);
  const total = data.productCount.value, rows = stacked && !open ? data.items.slice(0, firstRows) : data.items, rest = (total ?? data.items.length) - firstRows;
  const note = salesNote(total, zero && data.sort === "work_priority", table), name = total === null ? "합계" : `합계 · ${number(total)}개`, options = optionText(optionTotal(data));
  const href = (id: string) => workHref("/", new URLSearchParams(search), id);
  const error = pageStatus.error && <ReadStatus label={statusCopy.sales} error={pageStatus.error} onRetry={pageStatus.error.restartList ? read.retry : loadMore} />;
  const more = stacked && rest > 0 && <button type="button" className="sales-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "접기" : `나머지 ${number(rest)}개 상품 보기`}</button>;
  return <section className="home-sales" ref={element} aria-labelledby="home-sales-title" data-shape={table ? "table" : "list"}>
    <header><h2 id="home-sales-title">{statusCopy.sales}</h2>{note && <p>{note}</p>}</header>
    {data.items.length === 0 ? <p role="status">{noProducts(total, linked)}</p> : <>
      <div className="sales-scroll" tabIndex={stacked ? undefined : 0} role={stacked ? undefined : "group"} aria-label={stacked ? undefined : `${statusCopy.sales} 스크롤`}>
        {table ? <table><thead><tr>{statusCopy.columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.productId}><th scope="row"><Link href={href(row.productId)} scroll={false}>{row.productName}</Link><Doubt coverage={row.coverage} revenue={row.revenue} /></th>
            <td>{optionText(row.salesOptionCount)}</td><td>{channels(row.salesChannels)}</td><td><Amount revenue={row.revenue} /></td><td>{canceled(row.revenue)}</td></tr>)}</tbody>
          {more && <tbody><tr><td colSpan={statusCopy.columns.length}>{more}</td></tr></tbody>}
          <tfoot><tr><th scope="row">{name}<Doubt coverage={data.coverage} revenue={data.totals} /></th><td>{options}</td><td /><td><Amount revenue={data.totals} /></td><td>{canceled(data.totals)}</td></tr></tfoot>
        </table> : <ul>{rows.map(row => <li key={row.productId}><Link href={href(row.productId)} scroll={false}><strong>{row.productName}</strong>
          <span>{[channels(row.salesChannels), `옵션 ${optionText(row.salesOptionCount)}`, `취소·반품 ${canceled(row.revenue)}`].filter(Boolean).join(" · ")}<Doubt coverage={row.coverage} revenue={row.revenue} /></span>
          <span className="sales-amount"><Amount revenue={row.revenue} /></span></Link></li>)}</ul>}
      </div>
      {error}
      {!table && more}
      {!table && <p className="sales-total"><strong>{name}</strong><span>옵션 {options} · 취소·반품 {canceled(data.totals)}<Doubt coverage={data.coverage} revenue={data.totals} /></span><span className="sales-amount"><Amount revenue={data.totals} /></span></p>}
    </>}
  </section>;
}
