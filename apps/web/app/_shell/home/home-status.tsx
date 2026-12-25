"use client";
import "./home-status.css";
import { useEffect } from "react";
import { homeProductSalesPageSchema, sameHomeSnapshot } from "../home-api.ts";
import { usePagedRead } from "../use-paged-read.ts";
import { useWorkData } from "../work-data.tsx";
import { ConnectionStatus } from "./connection-status.tsx";
import { shownRead } from "./empty-copy.ts";
import { ProductSales } from "./product-sales.tsx";

/** 홈의 판매 현황은 한 번에 100개씩 온다. 만료돼도 저절로 다시 시작하지 않는다. 만료만 답하는 서버에서 끝없이 읽지 않게 하려는 것이다. */
const stop = () => false;
/**
 * 판매처 상태와 상품별 판매 현황(T277-233). 할 일이 0건이거나 하나도 확인하지 못했을 때와 보낼 발주를 확인하지 못했을 때만 온다.
 * 이번에 읽은 것만 보이고, 읽지 못한 쪽은 숨긴다.
 */
export function HomeStatus({ zero }: { zero: boolean }) {
  const { dashboard } = useWorkData();
  // 기간을 보내지 않으면 서버가 오늘을 넣은 최근 30일로 준다. 주소의 기간은 다른 화면의 것이라 "최근 30일" 열에 섞지 않는다.
  const sales = usePagedRead("/v1/home/product-sales?sort=work_priority&limit=100", homeProductSalesPageSchema,
    (a, b) => sameHomeSnapshot(a, b) && JSON.stringify([a.period, a.totals, a.productCount, a.workSort, a.sort, a.coverage]) === JSON.stringify([b.period, b.totals, b.productCount, b.workSort, b.sort, b.coverage]), stop);
  // 판매처 상태는 홈을 열 때 한 번만 읽는다. 그때 실패했으면 이 자리가 열릴 때 다시 읽는다.
  const { state: { status: connections }, retry } = dashboard;
  useEffect(() => { if (connections === "error") retry();
    // 자리가 열릴 때 한 번만 본다. 실패할 때마다 보면 쉬지 않고 되풀이한다.
  }, []);
  const left = shownRead(connections), right = shownRead(sales.state.status);
  if (left === "wait" || right === "wait") return <StatusSkeleton />;
  if (left === "hide" && right === "hide") return null;
  return <div className="home-status">
    {dashboard.state.status === "ready" && <ConnectionStatus connections={dashboard.state.data.connections} />}
    {sales.state.status === "ready" && <ProductSales read={sales} data={sales.state.data} zero={zero} />}
  </div>;
}
/** 상세 자리가 정해지기 전의 빈 줄(782:7233). */
export function StatusSkeleton() {
  return <div className="home-status-skeleton" aria-hidden="true">{[0, 1, 2, 3].map(row => <div key={row}><i /><i /><i /></div>)}</div>;
}
