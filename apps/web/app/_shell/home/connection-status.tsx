"use client";
import "./connection-status.css";
import type { z } from "zod";
import type { dashboardSchema } from "../api.ts";
import { dayTime } from "./dispatch-time.ts";
import { connected, statusCopy } from "./empty-copy.ts";
import { useNow } from "./use-now.ts";

/** 판매처마다 연결 상태와 마지막으로 모은 시각. */
export function ConnectionStatus({ connections }: { connections: z.infer<typeof dashboardSchema>["connections"] }) {
  const now = new Date(useNow());
  return <section className="connection-status" aria-labelledby="connection-status-title"><h2 id="connection-status-title">{statusCopy.connections}</h2>
    {connections.length === 0 ? <p>{statusCopy.noConnections}</p> : <ul>{connections.map(({ id, name, state, lastSuccessAt }) => <li key={id}>
      <strong>{name}</strong><span className="connection-state" data-ok={connected(state) || undefined}>{state}</span>
      <span className="connection-time">{statusCopy.lastCollected} {lastSuccessAt ? <time dateTime={lastSuccessAt}>{dayTime(lastSuccessAt, now)}</time> : statusCopy.neverCollected}</span></li>)}</ul>}
  </section>;
}
