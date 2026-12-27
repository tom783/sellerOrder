"use client";
import "./product-dispatch.css";
import { Fragment } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { z } from "zod";
import { Button, controlClass } from "../controls/button.tsx";
import { ReadFailure, count, productSchema } from "../api.ts";
import { workHref } from "../navigation.ts";
import { ReadStatus } from "../read-status.tsx";
import { useApiRead } from "../use-api-read.ts";
import { useWorkData } from "../work-data.tsx";
import { DispatchPartial } from "./dispatch-partial.tsx";
import { useDispatchState, useStacked } from "./dispatch-state.tsx";
import { dayTime } from "./dispatch-time.ts";

const row = z.object({ batchId: z.string().min(1), salesOptionId: z.string().min(1), salesOptionName: z.string(), supplierId: z.string().min(1), supplierName: z.string(),
  scheduledAt: z.iso.datetime(), deliveredAt: z.iso.datetime().nullable(), mode: z.enum(["review", "automatic"]).nullable(),
  route: z.enum(["trade_link", "manual", "unknown"]), group: z.enum(["overdue", "today", "automatic", "sent_today", "unknown_route"]),
  orderCount: count.positive(),
  /** 내 판매 옵션 수량의 합. 더한 주문 하나라도 수량을 모르면 null이다(R478). 읽을 수 없는 값도 모르는 것으로 읽어 줄을 남긴다. */ quantity: count.positive().nullable().catch(null) });
const schema = z.object({ snapshot: z.string().min(1), snapshotAsOf: z.iso.datetime(), valueAsOf: z.iso.datetime(), productName: z.string(),
  coverage: z.enum(["complete", "partial", "uncollected"]), items: z.array(row).max(500) });
type Row = z.infer<typeof row>;

/** 수량을 모를 때 수량 자리에 적는 글(COPY "수량을 확인하지 못함"). */
export const quantityText = (quantity: number | null) => quantity === null ? "수량 확인 못 함" : `${quantity}개`;

/** 홈과 같은 기준의 상품별 발주. 발주 요약에서 펼친 발주서의 수량도 여기서 읽는다. */
export function useProductDispatches(productId: string, snapshot: string | null) {
  return useApiRead(snapshot ? `/v1/home/products/${encodeURIComponent(productId)}/dispatches?${new URLSearchParams({ homeSnapshot: snapshot })}` : null, schema);
}

/** 보낼 발주에서 고른 상품의 발주 내역(T277-232). 목록과 같은 홈 기준을 지킨다. */
export function ProductDispatch({ productId }: { productId: string }) {
  const { home } = useWorkData();
  const read = useProductDispatches(productId, home.state.status === "ready" ? home.state.data.snapshot : null);
  const content = () => {
    if (home.state.status !== "ready") return <ReadStatus label="상품 발주 내역" error={home.state.status === "error" ? home.state.error : undefined} onRetry={home.retry} />;
    if (read.state.status !== "ready") return <ReadStatus label="상품 발주 내역" error={read.state.status === "error" ? read.state.error : undefined} onRetry={read.state.status === "error" && read.state.error.restartList ? home.retry : read.retry} />;
    const data = read.state.data;
    if (data.snapshot !== home.state.data.snapshot || data.snapshotAsOf !== home.state.data.asOf) return <ReadStatus label="상품 발주 내역" error={new ReadFailure("조회 기준을 확인하지 못했습니다.", true)} onRetry={home.retry} />;
    return <Dispatches productId={productId} name={data.productName} items={data.items} complete={data.coverage === "complete"} />;
  };
  return <section className="product-dispatch" aria-label="선택한 상품 발주 내역">
    <SummaryLink />
    <p className="product-dispatch-name">선택한 상품 / 발주 내역</p>
    {content()}
  </section>;
}

/** 넓은 폭은 같은 자리를 요약으로 바꾸고, 쌓는 폭은 고른 표시를 남긴 채 위에 있는 요약 카드로 올라간다. */
function SummaryLink() {
  const search = useSearchParams();
  const { returning } = useDispatchState();
  const toCard = () => { const card = document.getElementById("dispatch-summary-name"); card?.closest("section")?.scrollIntoView({ block: "start" }); card?.focus({ preventScroll: true }); };
  return useStacked() ? <Button kind="text" className="to-dispatch-summary" onClick={toCard}>발주 요약 보기</Button>
    : <Link className={controlClass("text", "to-dispatch-summary")} href={workHref("/", new URLSearchParams(search), null)} scroll={false} onNavigate={() => { returning.current = true; }}>발주 요약 보기</Link>;
}

function Dispatches({ productId, name, items, complete }: { productId: string; name: string; items: Row[]; complete: boolean }) {
  // 사진과 최근 30일 판매는 상품 상세에서 읽는다. 읽지 못하거나 모르는 값이면 그 자리를 두지 않는다.
  const { state } = useApiRead(`/v1/products/${encodeURIComponent(productId)}`, productSchema);
  const product = state.status === "ready" ? state.data : null;
  const optionKey = (item: Row) => JSON.stringify([item.salesOptionId, item.supplierId]);
  const options = [...new Set(items.map(optionKey))].map(key => ({ key, rows: items.filter(item => optionKey(item) === key) }));
  return <>
    <header className="product-dispatch-head">{product?.thumbnailUrl && <img src={product.thumbnailUrl} alt="" />}<h1>{name}</h1></header>
    {!complete && <DispatchPartial />}
    {complete && items.length === 0 && <p>보낼 발주와 오늘 보낸 발주가 없어요</p>}
    <dl>
      {options.map(({ key, rows }) => <Fragment key={key}>
        <div><dt>판매 옵션</dt><dd>{rows[0]!.salesOptionName || "옵션 이름 없음"}</dd></div>
        <div><dt>공급처</dt><dd>{rows[0]!.supplierName}</dd></div>
        {rows.map(item => { const at = item.group === "sent_today" ? item.deliveredAt : item.scheduledAt; // 보낸 시각을 모르면 예정 시각으로 채우지 않는다.
          return <div key={`${item.group}:${item.batchId}`}><dt>{at && <time dateTime={at}>{dayTime(at)}</time>}</dt><dd>{amount(item)}</dd></div>; })}
      </Fragment>)}
      {product?.revenue.salesAmount && <div><dt>최근 30일 판매</dt><dd>{product.revenue.salesAmount.amount.toLocaleString("ko-KR")}원{product.revenue.unknownAmountCount > 0 && ` · 미확인 ${product.revenue.unknownAmountCount}건 제외`}</dd></div>}
    </dl>
  </>;
}
function amount({ group, orderCount, quantity }: Row) {
  const label = group === "automatic" ? "저절로" : group === "sent_today" ? "보냄" : group === "unknown_route" ? "보내는 방법 확인 중 · 주문" : "보낼 주문";
  return <>{label} {orderCount}건<span className="product-dispatch-quantity">({quantityText(quantity)})</span></>;
}
