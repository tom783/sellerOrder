"use client";
import "./home-status.css";
import { useEffect, useState, type ReactNode } from "react";
import type { ReadFailure } from "../api.ts";
import { useWorkData } from "../work-data.tsx";
import { ConnectionStatus, linked } from "./connection-status.tsx";
import { DispatchRecheck } from "./dispatch-recheck.tsx";
import type { RecheckTarget } from "./recheck-copy.ts";
import { shownRead, statusCopy } from "./empty-copy.ts";
import { ProductSales } from "./product-sales.tsx";

/**
 * 판매처 상태와 상품별 판매 현황(T277-233). 할 일이 0건이거나 하나도 확인하지 못했을 때와 보낼 발주를 확인하지 못했을 때만 온다.
 * 이번에 읽은 것만 보인다. 읽지 못한 쪽은 0건인 날(zero)에만 이름과 한 줄로 말하고 그쪽만 다시 읽는다(R414).
 */
export function HomeStatus({ zero }: { zero: boolean }) {
  const { dashboard: { state: shops, retry, open: openShops }, sales, home: { round } } = useWorkData(), { open } = sales;
  useEffect(() => { openShops(); open(); }, [openShops, open]);
  const left = shownRead(shops.status, zero), right = shownRead(sales.state.status, zero);
  // 홈을 읽은 회차마다 처음에는 둘을 함께 기다린다. 한 번 보인 뒤 한쪽만 다시 읽을 때는 다른 쪽을 그대로 둔다.
  const [shown, setShown] = useState<number | null>(null), waiting = left === "wait" || right === "wait";
  if (!waiting && shown !== round) setShown(round);
  const confirming = "판매처 상태와 상품별 판매 현황 확인 중";
  if (waiting && !(shown === round && zero)) return <div role="status" aria-label={confirming}>{zero && <span className="sr-only">{confirming}</span>}<StatusSkeleton /></div>;
  if (left === "hide" && right === "hide") return null;
  return <div className="home-status">
    {left !== "hide" && <Side name="connection-status" target="shops" title={statusCopy.connections} unread={statusCopy.connectionsUnread} error={shops.status === "error" ? shops.error : undefined} onRetry={retry}>
      {shops.status === "ready" && <ConnectionStatus connections={shops.data.connections} />}</Side>}
    {right !== "hide" && <Side name="home-sales" target="sales" title={statusCopy.sales} unread={statusCopy.salesUnread} error={sales.state.status === "error" ? sales.state.error : undefined} onRetry={sales.retry}>
      {sales.state.status === "ready" && <ProductSales rest={sales.rest} data={sales.state.data} zero={zero} linked={shops.status === "ready" ? linked(shops.data.connections) : null} />}</Side>}
  </div>;
}
/** 한쪽의 자리. 읽은 것이 없으면 이름 아래에 읽지 못했다는 한 줄이나 읽는 중의 빈 줄을 둔다. */
function Side({ name, target, title, unread, error, onRetry, children }: { name: string; target: RecheckTarget; title: string; unread: string; error?: ReadFailure; onRetry: () => void; children: ReactNode }) {
  // 누른 버튼은 읽는 동안 없어지고 초점은 이 자리로 온다(DispatchRecheck).
  return <div className="home-status-side" tabIndex={-1}>{children || <section className={name} aria-labelledby={`${name}-title`}><h2 id={`${name}-title`}>{title}</h2>
    {error ? <div className="status-unread"><p role="status">{unread}</p><DispatchRecheck target={target} error={error} onRetry={onRetry} /></div> : <StatusSkeleton />}</section>}</div>;
}
/** 상세 자리가 정해지기 전의 빈 줄(782:7233). */
export function StatusSkeleton() {
  return <div className="home-status-skeleton" aria-hidden="true">{[0, 1, 2, 3].map(row => <div key={row}><i /><i /><i /></div>)}</div>;
}
