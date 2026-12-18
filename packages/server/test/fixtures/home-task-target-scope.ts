import type { components } from "../../../../apps/web/app/_shell/api.generated.ts";
import { fact } from "./home-filter.ts";

type S = components["schemas"];
export const unscopedConnection = {
  kind: "connection", id: "connection-same", salesSourceId: null, listingIdentity: null,
} satisfies S["HomeTaskTarget"];
const base = {
  id: "task-connection", processingAction: "connection_collection", target: unscopedConnection,
  category: "연결·실행기", urgent: false, relation: "unrelated", products: [], state: "열림",
  dueAt: null, reason: "수집 지연", affectedCount: 5, actions: ["collect_now", "check_connection"],
} satisfies S["HomeTask"];

// 기대 응답을 각각 고정한다. 같은 연결 ID·동작·원인에서도 읽기 종류마다 한 줄이다.
export const orderCollectionDelayed = {
  ...base, id: "task-order-collection-delayed",
  target: { ...unscopedConnection, scope: { kind: "read", readKind: "order.collect" } },
} satisfies S["HomeTask"];
export const claimReadDelayed = {
  ...base, id: "task-claim-read-delayed",
  target: { ...unscopedConnection, scope: { kind: "read", readKind: "claim.read" } },
} satisfies S["HomeTask"];
export const jobConfirmationTimedOut = {
  ...base, id: "task-job-confirmation-timeout", processingAction: "connection_job_retry",
  reason: "판매처 작업 사람 확인 대기 초과", actions: ["check_login", "retry_job"],
  target: { ...unscopedConnection, scope: { kind: "job", jobKind: "shipment.write" } },
} satisfies S["HomeTask"];
export const readScopeFacts = [
  fact(orderCollectionDelayed, { evidenceId: "order-delay-1", normalizedCause: "collection_delayed" }),
  fact({ ...orderCollectionDelayed, target: { ...unscopedConnection, scope: { readKind: "order.collect", kind: "read" } } }, { evidenceId: "order-delay-2", normalizedCause: "collection_delayed" }),
  fact(claimReadDelayed, { evidenceId: "claim-delay-1", normalizedCause: "collection_delayed" }),
];
