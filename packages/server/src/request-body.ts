import { ApiError } from "./problem.ts";

type BodyLimits = Readonly<{ maxBytes: number; readTimeoutMs: number; signal?: AbortSignal }>;
export const bodyLimits: BodyLimits = Object.freeze({ maxBytes: 1024 * 1024, readTimeoutMs: 10_000 });

/** For operations whose contract has no request body: anything sent is a malformed request. */
export async function readEmptyBody(request: Request, limits = bodyLimits): Promise<null> {
  if (!request.body) return null;
  try { await readBytes(request, { ...limits, maxBytes: 0 }); }
  catch { throw new ApiError("BAD_REQUEST"); }
  return null;
}

/** Bound actual bytes and total read time before checking out a database connection. */
export async function readJsonBody(request: Request, limits = bodyLimits): Promise<unknown> {
  const text = await readTextBody(request, limits);
  try { return JSON.parse(text); }
  catch { throw new ApiError("BAD_REQUEST"); }
}

export async function readTextBody(request: Request, limits: BodyLimits): Promise<string> {
  const bytes = await readBytes(request, limits);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new ApiError("BAD_REQUEST"); }
}

async function readBytes(request: Request, limits: typeof bodyLimits): Promise<Uint8Array> {
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError("BAD_REQUEST");
  let complete = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort!: () => void;
  const signal = limits.signal ?? request.signal;
  const interrupted = new Promise<never>((_resolve, reject) => {
    abort = () => reject(new ApiError("BAD_REQUEST"));
    if (!limits.signal) timer = setTimeout(abort, limits.readTimeoutMs);
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    if (signal.aborted) throw new ApiError("BAD_REQUEST");
    const length = request.headers.get("content-length");
    if (length !== null) {
      if (!/^(0|[1-9][0-9]*)$/.test(length)) throw new ApiError("BAD_REQUEST");
      if (BigInt(length) > BigInt(limits.maxBytes)) throw new ApiError("PAYLOAD_TOO_LARGE");
    }
    // Grow only on received bytes; geometric growth bounds copies and tiny-chunk overhead.
    let buffer = new Uint8Array(0);
    let bytes = 0;
    for (;;) {
      const chunk = await Promise.race([reader.read(), interrupted]);
      if (chunk.done) { complete = true; break; }
      if (bytes + chunk.value.byteLength > limits.maxBytes) throw new ApiError("PAYLOAD_TOO_LARGE");
      if (bytes + chunk.value.byteLength > buffer.byteLength) {
        const next = new Uint8Array(Math.min(limits.maxBytes, Math.max(bytes + chunk.value.byteLength, buffer.byteLength * 2)));
        next.set(buffer);
        buffer = next;
      }
      buffer.set(chunk.value, bytes);
      bytes += chunk.value.byteLength;
    }
    return buffer.subarray(0, bytes);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("BAD_REQUEST");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
    // A peer's cancel callback may itself stall; release our lock without waiting for it.
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
