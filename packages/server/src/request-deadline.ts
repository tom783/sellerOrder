import { ApiError } from "./problem.ts";

export interface RequestDeadline {
  signal: AbortSignal;
  remaining(): number;
}

export async function withRequestDeadline<T>(timeoutMs: number, parent: AbortSignal | undefined,
  work: (deadline: RequestDeadline) => Promise<T>): Promise<T> {
  const expiresAt = performance.now() + timeoutMs;
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = parent ? AbortSignal.any([parent, timeout]) : timeout;
  const unavailable = () => new ApiError("TEMPORARILY_UNAVAILABLE");
  const remaining = () => {
    const ms = Math.floor(expiresAt - performance.now());
    if (signal.aborted || ms < 1) throw unavailable();
    return ms;
  };
  remaining();
  const { promise: aborted, reject } = Promise.withResolvers<never>();
  const abort = () => reject(unavailable());
  signal.addEventListener("abort", abort, { once: true });
  try {
    const result = await Promise.race([aborted, work({ signal, remaining })]);
    remaining();
    return result;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

// Leave two seconds for transport and response reading within the web's 12s reference budget.
export function withWriteDeadline<T>(request: Request | undefined, work: (deadline: RequestDeadline) => Promise<T>): Promise<T> {
  return withRequestDeadline(10_000, request?.signal, work);
}
