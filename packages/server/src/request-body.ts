import { ApiError } from "./problem.ts";

export const bodyLimits: Readonly<{ maxBytes: number; readTimeoutMs: number }> = Object.freeze({ maxBytes: 1024 * 1024, readTimeoutMs: 10_000 });

/** Bound actual bytes and total read time before checking out a database connection. */
export async function readJsonBody(request: Request, limits = bodyLimits): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError("BAD_REQUEST");
  let complete = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort!: () => void;
  const interrupted = new Promise<never>((_resolve, reject) => {
    abort = () => reject(new ApiError("BAD_REQUEST"));
    timer = setTimeout(abort, limits.readTimeoutMs);
    request.signal.addEventListener("abort", abort, { once: true });
  });
  try {
    if (request.signal.aborted) throw new ApiError("BAD_REQUEST");
    const length = request.headers.get("content-length");
    if (length !== null) {
      if (!/^(0|[1-9][0-9]*)$/.test(length)) throw new ApiError("BAD_REQUEST");
      if (BigInt(length) > BigInt(limits.maxBytes)) throw new ApiError("PAYLOAD_TOO_LARGE");
    }
    // Fixed storage also bounds overhead from arbitrarily many tiny/empty chunks.
    const buffer = new Uint8Array(limits.maxBytes);
    let bytes = 0;
    for (;;) {
      const chunk = await Promise.race([reader.read(), interrupted]);
      if (chunk.done) { complete = true; break; }
      if (bytes + chunk.value.byteLength > limits.maxBytes) throw new ApiError("PAYLOAD_TOO_LARGE");
      buffer.set(chunk.value, bytes);
      bytes += chunk.value.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, bytes)));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("BAD_REQUEST");
  } finally {
    clearTimeout(timer);
    request.signal.removeEventListener("abort", abort);
    // A peer's cancel callback may itself stall; release our lock without waiting for it.
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
