"use client";
import "./product-sales.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { z } from "zod";
import { homeProductSalesPageSchema, sameHomeSnapshot } from "../home-api.ts";
import { workHref } from "../navigation.ts";
import { observationLabel, periodLabel } from "../read-format.tsx";
import { ReadStatus } from "../read-status.tsx";
import { usePagedRead } from "../use-paged-read.ts";

const money = (value: { amount: number } | null) => value === null ? "정보 없음" : `${value.amount.toLocaleString("ko-KR")}원`;
const coverageLabel = { complete: "확인된 자료", partial: "일부 자료만 확인", uncollected: "판매 자료 확인 전" };
type Revenue = z.infer<typeof homeProductSalesPageSchema>["totals"];
function RevenueCells({ revenue }: { revenue: Revenue }) {
  return <><td>{money(revenue?.salesAmount ?? null)}{revenue && revenue.unknownAmountCount > 0 && <small>미확인 {revenue.unknownAmountCount}건 제외</small>}{revenue && (revenue.cancelCount > 0 || revenue.returnCount > 0) && <small>취소 {revenue.cancelCount}건 · 반품 {revenue.returnCount}건</small>}</td>
    <td>{money(revenue?.salesLessSupplyCost ?? null)}{revenue && revenue.missingCostSaleCount > 0 && <small>공급가 모름 {revenue.missingCostSaleCount}건</small>}</td></>;
}
/** 상품별 판매 현황(T277-233). */
export function ProductSales() {
  const search = useSearchParams();
  const query = new URLSearchParams();
  for (const name of ["from", "to"]) if (search.get(name)) query.set(name, search.get(name)!);
  // Right-hand population deliberately has no q, product, channel or homeFilter.
  const read = usePagedRead(`/v1/home/product-sales?${query}`, homeProductSalesPageSchema, (a, b) => sameHomeSnapshot(a, b) && JSON.stringify([a.period, a.totals, a.productCount, a.workSort, a.sort, a.coverage]) === JSON.stringify([b.period, b.totals, b.productCount, b.workSort, b.sort, b.coverage]));
  if (read.state.status !== "ready") return <section className="home-sales"><h2>상품별 판매 현황</h2><ReadStatus label="상품별 판매 현황" error={read.state.status === "error" ? read.state.error : undefined} onRetry={read.retry} /></section>;
  const data = read.state.data;
  return <section className="home-sales" aria-labelledby="home-sales-title"><h2 id="home-sales-title">상품별 판매 현황</h2>
    <p>{periodLabel(data.period)} · {coverageLabel[data.coverage]} · {data.productCount.state === "known" ? `전체 상품 ${data.productCount.value}개` : "전체 상품 수 확인 중"}</p>
    <p>판매 금액 − 공급가 · 수수료·배송비 빼기 전</p>
    <table><thead><tr><th scope="col">상품</th><th scope="col">판매 금액</th><th scope="col">판매 금액 − 공급가</th></tr></thead>
      <tbody>{data.items.map(row => <tr key={row.productId}><th scope="row"><Link href={workHref("/", new URLSearchParams(search), row.productId)} scroll={false}>{row.productName}</Link>
        {(row.coverage !== "complete" || row.revenue?.stale) && <small>{coverageLabel[row.coverage]}{row.revenue?.stale ? " · 최근 정보 확인 필요" : ""}</small>}
        {(row.coverage !== "complete" || row.revenue?.stale) && <small>마지막 확인 {row.lastCheckedAt ? <time dateTime={row.lastCheckedAt}>{observationLabel(row.lastCheckedAt)}</time> : "기록 없음"}</small>}
      </th><RevenueCells revenue={row.revenue} /></tr>)}</tbody>
      <tfoot><tr><th scope="row">전체 상품 합계</th><RevenueCells revenue={data.totals} /></tr></tfoot>
    </table>
    {data.items.length === 0 && <p role="status">{data.productCount.state === "known" && data.productCount.value === 0 ? "이 조회 기준에 상품이 없습니다." : "확인된 상품이 없습니다."}</p>}
    <p className="as-of">집계 기준 <time dateTime={data.asOf}>{observationLabel(data.asOf)}</time>{data.totals?.stale ? " · 최근 정보 확인 필요" : ""}</p>
    {data.hasMore && <button type="button" onClick={read.loadMore} disabled={read.pageStatus.loading}>판매 현황 더 보기</button>}
    {read.notice && <p role="status">{read.notice}</p>}
    {read.pageStatus.error && <ReadStatus label="다음 판매 현황" error={read.pageStatus.error} onRetry={read.pageStatus.error.restartList ? read.retry : read.loadMore} />}
  </section>;
}
