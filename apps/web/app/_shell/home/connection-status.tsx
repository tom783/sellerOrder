"use client";
import "./connection-status.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { workHref } from "../navigation.ts";
import { ReadStatus } from "../read-status.tsx";
import { useWorkData } from "../work-data.tsx";

/** 판매처 상태(T277-233). */
export function ConnectionStatus() {
  const search = useSearchParams();
  const { dashboard: { state, retry } } = useWorkData();
  if (state.status !== "ready") return <ReadStatus label="판매처 상태" error={state.status === "error" ? state.error : undefined} onRetry={retry} />;
  return <section className="connection-status" aria-labelledby="connection-status-title"><h2 id="connection-status-title">판매처 상태</h2>
    {state.data.connections.length === 0 ? <p>연결된 판매처가 없습니다.</p> : <ul>{state.data.connections.map(connection => <li key={connection.id}><strong>{connection.name}</strong><span>{connection.state}</span><span>마지막 수집 {connection.lastSuccessAt ? <time dateTime={connection.lastSuccessAt}>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(new Date(connection.lastSuccessAt))}</time> : "기록 없음"}</span></li>)}</ul>}
    <Link href={workHref("/settings/connections", new URLSearchParams(search), search.get("product"))}>판매처 연결</Link>
  </section>;
}
