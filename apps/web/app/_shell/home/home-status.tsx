"use client";
import "./home-status.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ReadFailure } from "../api.ts";
import { homeProductSalesPageSchema, sameHomeSnapshot } from "../home-api.ts";
import { usePagedRead } from "../use-paged-read.ts";
import { useWorkData } from "../work-data.tsx";
import { ConnectionStatus, linked } from "./connection-status.tsx";
import { DispatchRecheck } from "./dispatch-recheck.tsx";
import { shownRead, statusCopy } from "./empty-copy.ts";
import { ProductSales } from "./product-sales.tsx";

/** 홈의 판매 현황은 한 번에 100개씩 온다. 만료돼도 저절로 다시 시작하지 않는다. 만료만 답하는 서버에서 끝없이 읽지 않게 하려는 것이다. */
const stop = () => false;
/**
 * 판매처 상태와 상품별 판매 현황(T277-233). 할 일이 0건이거나 하나도 확인하지 못했을 때와 보낼 발주를 확인하지 못했을 때만 온다.
 * 이번에 읽은 것만 보인다. 읽지 못한 쪽은 0건인 날(zero)에만 이름과 한 줄로 말하고 그쪽만 다시 읽는다(R414).
 */
export function HomeStatus({ zero }: { zero: boolean }) {
  const { dashboard } = useWorkData();
  // 기간을 보내지 않으면 서버가 오늘을 넣은 최근 30일로 준다. 주소의 기간은 다른 화면의 것이라 "최근 30일" 열에 섞지 않는다.
  const sales = usePagedRead("/v1/home/product-sales?sort=work_priority&limit=100", homeProductSalesPageSchema,
    (a, b) => sameHomeSnapshot(a, b) && JSON.stringify([a.period, a.totals, a.productCount, a.workSort, a.sort, a.coverage]) === JSON.stringify([b.period, b.totals, b.productCount, b.workSort, b.sort, b.coverage]), stop);
  // 판매처 상태는 홈을 열 때 한 번만 읽는다. 그때 실패했으면 이 자리가 열릴 때 다시 읽는다.
  const { state: shops, retry } = dashboard;
  useEffect(() => { if (shops.status === "error") retry();
    // 자리가 열릴 때 한 번만 본다. 실패할 때마다 보면 쉬지 않고 되풀이한다.
  }, []);
  const left = shownRead(shops.status, zero), right = shownRead(sales.state.status, zero);
  // 처음에는 둘을 함께 기다린다. 한 번 보인 뒤 한쪽만 다시 읽을 때는 다른 쪽을 그대로 둔다.
  const [shown, setShown] = useState(false), waiting = left === "wait" || right === "wait";
  if (!waiting && !shown) setShown(true);
  if (waiting && !(shown && zero)) return <StatusSkeleton />;
  if (left === "hide" && right === "hide") return null;
  return <div className="home-status">
    {left !== "hide" && <Side name="connection-status" title={statusCopy.connections} unread={statusCopy.connectionsUnread} error={shops.status === "error" ? shops.error : undefined} onRetry={retry}>
      {shops.status === "ready" && <ConnectionStatus connections={shops.data.connections} />}</Side>}
    {right !== "hide" && <Side name="home-sales" title={statusCopy.sales} unread={statusCopy.salesUnread} error={sales.state.status === "error" ? sales.state.error : undefined} onRetry={sales.retry}>
      {sales.state.status === "ready" && <ProductSales read={sales} data={sales.state.data} zero={zero} linked={shops.status === "ready" ? linked(shops.data.connections) : null} />}</Side>}
  </div>;
}
/** 한쪽의 자리. 읽은 것이 없으면 이름 아래에 읽지 못했다는 한 줄이나 읽는 중의 빈 줄을 둔다. */
function Side({ name, title, unread, error, onRetry, children }: { name: string; title: string; unread: string; error?: ReadFailure; onRetry: () => void; children: ReactNode }) {
  const element = useRef<HTMLDivElement>(null);
  // 누른 버튼은 읽는 동안 없어진다. 키보드로 보던 자리를 잃지 않게 이 자리에 초점을 둔다.
  const again = () => { element.current!.focus(); onRetry(); };
  return <div className="home-status-side" ref={element} tabIndex={-1}>{children || <section className={name} aria-labelledby={`${name}-title`}><h2 id={`${name}-title`}>{title}</h2>
    {error ? <div className="status-unread" role="status"><p>{unread}</p><DispatchRecheck error={error} onRetry={again} /></div> : <StatusSkeleton />}</section>}</div>;
}
/** 상세 자리가 정해지기 전의 빈 줄(782:7233). */
export function StatusSkeleton() {
  return <div className="home-status-skeleton" aria-hidden="true">{[0, 1, 2, 3].map(row => <div key={row}><i /><i /><i /></div>)}</div>;
}
