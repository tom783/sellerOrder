import { asOf } from "./work-read.ts";

// R146/R147의 합성 시간표다. 실제 DB·token 보존 구현으로 내보내지 않는다.
export const snapshotTimes = {
  initial: asOf,
  current: new Date(Date.parse(asOf) + 120_000).toISOString(),
  beforeExpiry: new Date(Date.parse(asOf) + 899_000).toISOString(),
  expiry: new Date(Date.parse(asOf) + 900_000).toISOString(),
  beforeTombstoneEnd: new Date(Date.parse(asOf) + (900 + 86400 - 1) * 1000).toISOString(),
  afterTombstone: new Date(Date.parse(asOf) + (900 + 86400 + 1) * 1000).toISOString(),
};
export function snapshotFailure(readAt: string, initialAsOf: string) {
  const elapsed = Date.parse(readAt) - Date.parse(initialAsOf);
  if (elapsed >= (900 + 86400) * 1000) return { status: 400, code: "INVALID_CURSOR" };
  if (elapsed >= 900_000) return { status: 410, code: "CURSOR_EXPIRED" };
  return null;
}
