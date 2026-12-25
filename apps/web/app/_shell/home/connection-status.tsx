"use client";
import "./connection-status.css";
import type { z } from "zod";
import type { dashboardSchema } from "../api.ts";
import { dayTime } from "./dispatch-time.ts";
import { connectionState, statusCopy } from "./empty-copy.ts";
import { useNow } from "./use-now.ts";

type Connections = z.infer<typeof dashboardSchema>["connections"];
/** 줄로 보일 판매처가 하나라도 있는지. */
export const linked = (connections: Connections) => connections.some(row => connectionState(row, new Date(0)));

/** 판매처마다 연결 상태와 마지막으로 모은 시각. */
export function ConnectionStatus({ connections }: { connections: Connections }) {
  const now = new Date(useNow());
  return <section className="connection-status" aria-labelledby="connection-status-title"><h2 id="connection-status-title">{statusCopy.connections}</h2>
    {linked(connections) ? <ul>{connections.map(row => { const state = connectionState(row, now), at = row.lastSuccessAt;
      return state && <li key={row.id}><span className="connection-name"><strong>{row.name}</strong><span className="connection-state" data-tone={state.tone}>{state.text}</span></span>
        <span className="connection-time">{at ? <>{statusCopy.lastCollected} <time dateTime={at}>{dayTime(at, now)}</time>{row.state === "재인증필요" && <> · <span>{statusCopy.stopped}</span></>}</> : statusCopy.neverCollected}</span></li>; })}</ul>
      : <p>{statusCopy.noConnections}</p>}
  </section>;
}
