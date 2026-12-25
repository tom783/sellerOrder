"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { z } from "zod";
import { ReadFailure, count } from "../api.ts";
import { productWorkHref, workHref } from "../navigation.ts";
import { observationLabel } from "../read-format.tsx";
import { ReadStatus } from "../read-status.tsx";
import { useApiRead } from "../use-api-read.ts";
import { useWorkData } from "../work-data.tsx";

const row = z.object({ batchId: z.string().min(1), salesOptionId: z.string().min(1), salesOptionName: z.string(), supplierId: z.string().min(1), supplierName: z.string(),
  scheduledAt: z.iso.datetime(), deliveredAt: z.iso.datetime().nullable(), mode: z.enum(["review", "automatic"]).nullable(),
  route: z.enum(["trade_link", "manual", "unknown"]), group: z.enum(["overdue", "today", "automatic", "sent_today", "unknown_route"]),
  orderCount: count.positive(), quantity: count.positive().nullable() });
const schema = z.object({ snapshot: z.string().min(1), snapshotAsOf: z.iso.datetime(), valueAsOf: z.iso.datetime(), productName: z.string(),
  coverage: z.enum(["complete", "partial", "uncollected"]), items: z.array(row).max(500) });
const labels = { overdue: "밀린 발주", today: "오늘 보낼 발주", automatic: "저절로 나갈 발주", sent_today: "오늘 보낸 발주", unknown_route: "보내는 방법 확인 중" } as const;

/** Product selection keeps the same home snapshot as the list. */
export function ProductDispatch({ productId }: { productId: string }) {
  const search = useSearchParams(); const { home } = useWorkData();
  const snapshot = home.state.status === "ready" ? home.state.data.snapshot : null;
  const path = snapshot ? `/v1/home/products/${encodeURIComponent(productId)}/dispatches?${new URLSearchParams({ homeSnapshot: snapshot })}` : null;
  const read = useApiRead(path, schema);
  if (home.state.status !== "ready") return <ReadStatus label="상품 발주 내역" error={home.state.status === "error" ? home.state.error : undefined} onRetry={home.retry} />;
  if (read.state.status !== "ready") return <ReadStatus label="상품 발주 내역" error={read.state.status === "error" ? read.state.error : undefined} onRetry={read.state.status === "error" && read.state.error.restartList ? home.retry : read.retry} />;
  const data = read.state.data;
  if (data.snapshot !== home.state.data.snapshot || data.snapshotAsOf !== home.state.data.asOf) return <ReadStatus label="상품 발주 내역" error={new ReadFailure("조회 기준을 확인하지 못했습니다.", true)} onRetry={home.retry} />;
  const params = new URLSearchParams(search);
  return <section className="read-list" aria-label="선택한 상품 발주 내역">
    <h1>{data.productName}</h1><h2>발주 내역</h2>
    <p>수량과 공급처 확인 <time dateTime={data.valueAsOf}>{observationLabel(data.valueAsOf)}</time></p>
    {data.coverage !== "complete" && <p role="status">일부 발주를 확인하지 못했어요.</p>}
    {data.items.length === 0 ? <p>{data.coverage === "complete" ? "보낼 발주와 오늘 보낸 발주가 없어요." : "확인된 발주 내역이 없어요."}</p> : <ul>{data.items.map(item => <li key={`${item.group}:${item.batchId}:${item.salesOptionId}`}>
      <strong>{item.salesOptionName || "옵션 이름 없음"}</strong><p>{labels[item.group]} · {item.supplierName} · 주문 {item.orderCount}건 · 수량 {item.quantity === null ? "확인 못 함" : `${item.quantity}개`}</p>
      <p>{item.group === "sent_today" && item.deliveredAt ? "보낸 시각" : "예정 시각"} <time dateTime={item.group === "sent_today" && item.deliveredAt ? item.deliveredAt : item.scheduledAt}>{observationLabel(item.group === "sent_today" && item.deliveredAt ? item.deliveredAt : item.scheduledAt)}</time></p>
      <Link href={workHref(`/sales/batches/${encodeURIComponent(item.batchId)}`, params, productId)}>발주 자세히 보기</Link>
    </li>)}</ul>}
    <Link href={productWorkHref("/sales/batches", params, productId)}>이 상품의 발주 모두 보기</Link>
  </section>;
}
