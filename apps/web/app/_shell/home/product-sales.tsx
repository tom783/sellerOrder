"use client";
import "./product-sales.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import { Button, controlClass } from "../controls/button.tsx";
import { workHref } from "../navigation.ts";
import { DispatchRecheck } from "./dispatch-recheck.tsx";
import { useStacked } from "./dispatch-state.tsx";
import { doubt, noProducts, optionTotal, salesNote, statusCopy } from "./empty-copy.ts";
import type { Sales, SalesRead } from "./sales-read.ts";

type Revenue = Sales["totals"];
/** 휴대폰에서 먼저 보이는 상품 수(SCR-01). */
const firstRows = 6;
const number = (value: number) => value.toLocaleString("ko-KR");
const optionText = (value: number | null | undefined) => typeof value === "number" ? number(value) : statusCopy.unknown;
const canceled = (revenue: Revenue) => revenue ? number(revenue.cancelCount + revenue.returnCount) : statusCopy.unknown;
/** 모르는 것과 하나도 없다고 확인된 것을 나눈다(R431). none은 없을 때, unknown은 모를 때의 말이다. */
const channels = (value: Sales["items"][number]["salesChannels"], none: string, unknown: string) => value ? value.map(channel => channel.name).join(", ") || none : unknown;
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
export function ProductSales({ rest: unread, data, zero, linked }: { rest: SalesRead["rest"]; data: Sales; zero: boolean; /** 연결한 판매처가 있는지. 모르면 null */ linked: boolean | null }) {
  const search = useSearchParams(), stacked = useStacked();
  const [element, table] = useWide(), [open, setOpen] = useState(false);
  const total = data.productCount.value, rows = stacked && !open ? data.items.slice(0, firstRows) : data.items, rest = (total ?? data.items.length) - firstRows;
  const scroll = useRef<HTMLDivElement>(null);
  const hasRows = rows.length > 0;
  useLayoutEffect(() => {
    const scroller = scroll.current;
    if (!table || stacked || !hasRows || !scroller) return;
    const salesTable = scroller.querySelector("table");
    const head = salesTable?.tHead, foot = salesTable?.tFoot;
    if (!head || !foot) return;

    // 열 이름이나 합계가 여러 줄이면 실제 높이만큼 초점의 스크롤 영역을 줄인다.
    const measure = () => {
      scroller.style.setProperty("--sales-head-height", `${head.getBoundingClientRect().height}px`);
      scroller.style.setProperty("--sales-foot-height", `${foot.getBoundingClientRect().height}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(head, { box: "border-box" });
    observer.observe(foot, { box: "border-box" });
    return () => {
      observer.disconnect();
      scroller.style.removeProperty("--sales-head-height");
      scroller.style.removeProperty("--sales-foot-height");
    };
  }, [table, stacked, hasRows]);
  const note = salesNote(total, zero && data.sort === "work_priority", table), name = total === null ? "합계" : `합계 · ${number(total)}개`, options = optionText(optionTotal(data));
  const href = (id: string) => workHref("/", new URLSearchParams(search), id);
  // 상품을 일부만 읽었고 그 상품이 여섯 개보다 적으면 더 펼칠 것이 없다.
  const more = stacked && rest > 0 && !(unread && data.items.length < firstRows) && <Button kind="row" className="sales-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "접기" : `나머지 ${number(rest)}개 상품 보기`}</Button>;
  // 여섯 개만 보이는 동안에는 숨긴다(R431).
  const partial = unread && (!more || open) && <div className="sales-partial"><p role="status">{statusCopy.salesPartial}</p><span aria-hidden="true"> · </span><DispatchRecheck target="sales" inline error={unread.error} busy={unread.busy} onRetry={unread.again} /></div>;
  return <section className="home-sales" ref={element} aria-labelledby="home-sales-title" data-shape={table ? "table" : "list"}>
    <header><h2 id="home-sales-title">{statusCopy.sales}</h2>{note && <p>{note}</p>}</header>
    {!hasRows ? partial || <p role="status">{noProducts(total, linked)}</p> : <>
      <div className="sales-scroll" ref={scroll} tabIndex={stacked ? undefined : 0} role={stacked ? undefined : "group"} aria-label={stacked ? undefined : `${statusCopy.sales} 스크롤`}>
        {table ? <table><thead><tr>{statusCopy.columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody onFocus={event => {
            // 초점 테두리는 링크 글자가 아니라 상품 행을 두른다.
            if (!stacked && event.target.matches(":focus-visible")) event.target.closest("tr")?.scrollIntoView({ block: "nearest", inline: "nearest" });
          }}>{rows.map(row => <tr key={row.productId}><th scope="row"><Link href={href(row.productId)} scroll={false}>{row.productName}</Link><Doubt coverage={row.coverage} revenue={row.revenue} /></th>
            <td>{optionText(row.salesOptionCount)}</td><td>{channels(row.salesChannels, statusCopy.noChannels, statusCopy.unknown)}</td><td><Amount revenue={row.revenue} /></td><td>{canceled(row.revenue)}</td></tr>)}</tbody>
          {more && <tbody><tr><td colSpan={statusCopy.columns.length}>{more}</td></tr></tbody>}
          <tfoot><tr><th scope="row">{name}<Doubt coverage={data.coverage} revenue={data.totals} /></th><td>{options}</td><td /><td><Amount revenue={data.totals} /></td><td>{canceled(data.totals)}</td></tr></tfoot>
        </table> : <ul>{rows.map(row => <li key={row.productId}><Link className={controlClass("row")} href={href(row.productId)} scroll={false}><strong>{row.productName}</strong>
          <span>{[channels(row.salesChannels, statusCopy.noChannelsNamed, statusCopy.unknownChannelsNamed), `옵션 ${optionText(row.salesOptionCount)}`, `취소·반품 ${canceled(row.revenue)}`].join(" · ")}<Doubt coverage={row.coverage} revenue={row.revenue} /></span>
          <span className="sales-amount"><Amount revenue={row.revenue} /></span></Link></li>)}</ul>}
      </div>
      {partial}
      {!table && more}
      {!table && <p className="sales-total"><strong>{name}</strong><span>옵션 {options} · 취소·반품 {canceled(data.totals)}<Doubt coverage={data.coverage} revenue={data.totals} /></span><span className="sales-amount"><Amount revenue={data.totals} /></span></p>}
    </>}
  </section>;
}
