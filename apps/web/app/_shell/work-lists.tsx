"use client";
import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { z } from "zod";
import { connectionSummarySchema, normalizeSearch, ReadFailure, type ReadQuery } from "./api.ts";
import { usePagedRead } from "./use-paged-read.ts";
import { useProductIndex } from "./use-product-index.ts";
import { useWorkData } from "./work-data.tsx";
import { ReadStatus } from "./read-status.tsx";
import { indexQuery, workHref } from "./navigation.ts";
import { RevenueSummary, observationLabel } from "./read-format.tsx";
import { NextDispatchRead } from "./next-dispatch.tsx";

const count = z.number().int().nonnegative().safe();
const fields = { nextCursor: z.string().min(1).nullable(), hasMore: z.boolean(), asOf: z.iso.datetime() };
const validPage = (p: { nextCursor: string | null; hasMore: boolean }) => p.hasMore === (p.nextCursor !== null);
const order = z.object({ id: z.string(), productId: z.string().nullable(), productName: z.string(), optionName: z.string(), externalOrderId: z.string().nullable(), externalOrderProductId: z.string().nullable(), fulfillmentState: z.string(), quantity: count,
  recipient: z.object({ masked: z.boolean(), name: z.string().nullable() }).refine(value => !value.masked || value.name === null) });
const orderPage = z.object({ ...fields, items: z.array(order).max(100) }).refine(validPage);
const batchPage = z.object({ ...fields, items: z.array(z.object({ id: z.string(), supplierName: z.string(), state: z.string(), scheduledAt: z.iso.datetime(), includedCount: count,
  lines: z.array(z.object({ orderItemId: z.string(), productId: z.string().nullable(), productName: z.string(), optionName: z.string(), quantity: count, included: z.boolean() })) })).max(100) }).refine(validPage);
const exceptionPage = z.object({ ...fields, items: z.array(z.object({ id: z.string(), productId: z.string().nullable(), productName: z.string().nullable(), optionName: z.string(), category: z.enum(["발주·상품", "송장", "연결·실행기", "클레임"]), state: z.string(), reason: z.string(), affectedCount: count })).max(100) }).refine(validPage);
const connectionPage = z.object({ ...fields, connectionSummary: connectionSummarySchema, items: z.array(z.object({ id: z.string(), displayProductName: z.string(), salesChannel: z.string(), mappingStates: z.array(z.string()), memberCount: count, waitingOrderCount: count,
  identity: z.object({ optionText: z.string() }) })).max(100) }).refine(validPage).refine(value => value.asOf === value.connectionSummary.asOf);
const sameConnections = (a: z.infer<typeof connectionPage>, b: z.infer<typeof connectionPage>) => a.asOf === b.asOf && JSON.stringify(a.connectionSummary) === JSON.stringify(b.connectionSummary);

const orderKeys = ["productId", "salesOptionId", "connectionId", "supplierId", "fulfillmentState", "hasClaim", "dueToday"] satisfies (keyof ReadQuery<"listOrders">)[];
const batchKeys = ["productId", "salesOptionId", "connectionId", "supplierId", "state"] satisfies (keyof ReadQuery<"listBatches">)[];
const exceptionKeys = ["productId", "salesOptionId", "connectionId", "supplierId", "category", "state"] satisfies (keyof ReadQuery<"listExceptions">)[];
function queryFor(search: URLSearchParams, keys: readonly string[], query?: string) {
  const params = new URLSearchParams();
  for (const key of keys) if (search.get(key)) params.set(key, search.get(key)!);
  if (query) params.set("q", query);
  return params;
}

function PageStatus({ read, label }: { read: { state: { status: string }; notice: string; pageStatus: { loading: boolean; error?: ReadFailure }; retry: () => void; loadMore: () => void }; label: string }) {
  return <>{read.notice && <p role="status">{read.notice}</p>}{read.pageStatus.error && <ReadStatus label={label} error={read.pageStatus.error} onRetry={read.retry} />}</>;
}
export function OrdersRead({ query }: { query?: string }) {
  const search = useSearchParams();
  const params = queryFor(new URLSearchParams(search), orderKeys, query);
  const read = usePagedRead(`/v1/orders?${params}`, orderPage);
  if (read.state.status !== "ready") return <ReadStatus label="주문 목록" error={read.state.status === "error" ? read.state.error : undefined} onRetry={read.retry} />;
  const data = read.state.data;
  if (params.has("productId") && data.items.some(row => row.productId !== params.get("productId"))) return <ReadStatus label="상품 주문" error={new ReadFailure("상품 범위의 응답을 확인하지 못했습니다.", true)} onRetry={read.retry} />;
  return <section className="read-list" aria-label="주문 결과"><h2>주문</h2>{params.get("productId") && <p>선택 상품의 주문</p>}
    {data.items.length === 0 ? <p>조건에 맞는 주문이 없습니다.</p> : <table><thead><tr><th>상품</th><th>주문번호</th><th>수취인</th><th>상태</th><th>수량</th></tr></thead><tbody>{data.items.map(row => <tr key={row.id}><td>{row.productName} · {row.optionName}</td><td>{row.externalOrderId ?? row.externalOrderProductId ?? "정보 없음"}</td><td>{row.recipient.masked ? "가려짐" : row.recipient.name ?? "정보 없음"}</td><td>{row.fulfillmentState}</td><td>{row.quantity}</td></tr>)}</tbody></table>}
    {data.hasMore && <button disabled={read.pageStatus.loading} onClick={read.loadMore}>주문 더 보기</button>}<PageStatus read={read} label="다음 주문" /></section>;
}
export function BatchesRead() {
  const search = useSearchParams(); const params = queryFor(new URLSearchParams(search), batchKeys); const productId = params.get("productId");
  const read = usePagedRead(`/v1/batches?${params}`, batchPage);
  if (read.state.status !== "ready") return <>{productId && <NextDispatchRead productId={productId} />}<ReadStatus label="발주 내역" error={read.state.status === "error" ? read.state.error : undefined} onRetry={read.retry} /></>;
  const data = read.state.data;
  if (productId && data.items.some(row => !row.lines.some(line => line.productId === productId))) return <ReadStatus label="상품 발주" error={new ReadFailure("상품 범위의 응답을 확인하지 못했습니다.", true)} onRetry={read.retry} />;
  return <>{productId && <NextDispatchRead productId={productId} />}<section className="read-list" aria-label="발주 결과"><h2>발주 내역</h2>{data.items.length === 0 ? <p>조건에 맞는 발주 내역이 없습니다.</p> : <ul>{data.items.map(row => <li key={row.id}><strong>{row.supplierName}</strong><p>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }).format(new Date(row.scheduledAt))} · {row.state}</p><p>차수 전체 포함 {row.includedCount}건</p><ul>{row.lines.filter(line => !productId || line.productId === productId).map(line => <li key={line.orderItemId}>{line.productName} · {line.optionName} · {line.quantity}개 · {line.included ? "포함" : "제외"}</li>)}</ul></li>)}</ul>}
    {data.hasMore && <button disabled={read.pageStatus.loading} onClick={read.loadMore}>발주 더 보기</button>}<PageStatus read={read} label="다음 발주" /></section></>;
}
export function ExceptionsRead() {
  const search = useSearchParams(); const params = queryFor(new URLSearchParams(search), exceptionKeys);
  const read = usePagedRead(`/v1/exceptions?${params}`, exceptionPage);
  if (read.state.status !== "ready") return <ReadStatus label="예외 목록" error={read.state.status === "error" ? read.state.error : undefined} onRetry={read.retry} />;
  const data = read.state.data;
  if (params.has("productId") && data.items.some(row => row.productId !== params.get("productId"))) return <ReadStatus label="상품 예외" error={new ReadFailure("상품 범위의 응답을 확인하지 못했습니다.", true)} onRetry={read.retry} />;
  return <section className="read-list" aria-label="예외 결과"><h2>예외</h2>{data.items.length === 0 ? <p>조건에 맞는 예외가 없습니다.</p> : <ul>{data.items.map(row => <li key={row.id}><strong>{row.productName ?? "상품 정보 없음"}</strong><p>{row.category}</p><p>{row.optionName} · {row.state} · 영향 주문 {row.affectedCount}건</p><p>{row.reason}</p></li>)}</ul>}{data.hasMore && <button disabled={read.pageStatus.loading} onClick={read.loadMore}>예외 더 보기</button>}<PageStatus read={read} label="다음 예외" /></section>;
}
export function ListingConnectionsRead() {
  const { connectionSnapshot, setConnectionSnapshot } = useWorkData();
  const clearSnapshot = useCallback(() => setConnectionSnapshot(undefined), [setConnectionSnapshot]);
  const params: ReadQuery<"listListingConnectionRows"> = { snapshot: connectionSnapshot };
  const query = new URLSearchParams(); if (params.snapshot) query.set("snapshot", params.snapshot);
  const read = usePagedRead(`/v1/listing-connection-rows?${query}`, connectionPage, sameConnections, clearSnapshot);
  if (read.state.status !== "ready") return <ReadStatus label="연결 필요 목록" error={read.state.status === "error" ? read.state.error : undefined} onRetry={() => { clearSnapshot(); read.retry(); }} />;
  const data = read.state.data;
  if (connectionSnapshot && data.connectionSummary.snapshot !== connectionSnapshot) return <ReadStatus label="연결 필요 목록" error={new ReadFailure("목록 기준이 일치하지 않습니다.", true)} onRetry={clearSnapshot} />;
  return <section className="read-list" aria-label="연결 필요 결과"><h2>연결 필요 {data.connectionSummary.totalCount}개</h2><p>목록 기준 <time dateTime={data.connectionSummary.asOf}>{observationLabel(data.connectionSummary.asOf)}</time></p><p>전체 조회 집합 기준이며 미수집 자료의 연결 완료를 뜻하지 않습니다.</p><p>묶음 연결은 아직 할 수 없습니다.</p>
    {data.items.length === 0 ? <p>이 조회 기준에 연결이 필요한 항목이 없습니다.</p> : <ul>{data.items.map(row => <li key={row.id}><strong>{row.displayProductName}</strong><p>{row.salesChannel} · {row.identity.optionText || "옵션 없음"}</p><p>{row.mappingStates.join(" · ")}</p><p>구성 판매 {row.memberCount}개 · 영향 주문 {row.waitingOrderCount}건</p></li>)}</ul>}
    {data.hasMore && <button disabled={read.pageStatus.loading} onClick={read.loadMore}>연결 필요 더 보기</button>}<PageStatus read={read} label="다음 연결 필요" /></section>;
}
function ProductSearchResults({ query }: { query: string }) {
  const search = useSearchParams(); const read = useProductIndex(indexQuery(new URLSearchParams(search), query).toString());
  if (read.state.status !== "ready") return <ReadStatus label="상품 검색" error={read.state.status === "error" ? read.state.error : undefined} onRetry={read.retry} />;
  return <section className="read-list" aria-label="상품 검색 결과"><h2>상품</h2>{read.state.data.items.length === 0 ? <p>검색한 상품이 없습니다.</p> : <ul>{read.state.data.items.map(row => <li key={row.id}><Link href={workHref(`/products/${encodeURIComponent(row.id)}`, new URLSearchParams(search), row.id)}>{row.name}</Link><p><RevenueSummary label="판매 금액" revenue={row.revenue} /></p></li>)}</ul>}{read.state.data.hasMore && <button disabled={read.pageStatus.loading} onClick={read.loadMore}>검색 상품 더 보기</button>}<PageStatus read={read} label="다음 상품 검색" /></section>;
}
export function WorkSearch() {
  const [draft, setDraft] = useState(""); const [query, setQuery] = useState<string>(); const [error, setError] = useState("");
  return <><form role="search" aria-label="작업 검색" onSubmit={event => { event.preventDefault(); const q = normalizeSearch(draft); if (Array.from(q).length > 200) { setError("검색어는 200자 이내로 입력해 주세요."); return; } if (!q) { setError("검색어를 입력해 주세요."); return; } setError(""); setQuery(q); }}><label>상품명·주문번호·열람 가능한 수취인 이름<input type="search" maxLength={200} value={draft} onChange={event => setDraft(event.target.value)} /></label><button>검색</button>{error && <p role="alert">{error}</p>}</form>
    {query !== undefined && <><ProductSearchResults query={query} /><OrdersRead query={query} /></>}</>;
}
