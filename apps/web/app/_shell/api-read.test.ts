import { getEventListeners } from "node:events";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { readApi, ReadFailure } from "./api.ts";

const schema = z.object({ id: z.string() });
const url = "/v1/home/summary";
const readTimeout = 12_000;

const anyDescriptor = Object.getOwnPropertyDescriptor(AbortSignal, "any");
beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(AbortSignal, "any", { configurable: true, value: undefined });
});
afterEach(() => {
  if (anyDescriptor) Object.defineProperty(AbortSignal, "any", anyDescriptor);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("AbortSignal.any 없이 정상 응답을 읽고 타이머와 취소 연결을 정리한다", async () => {
  const caller = new AbortController();
  vi.stubGlobal("fetch", vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json({ id: "첫 응답" })));

  await expect(readApi(url, schema, caller.signal)).resolves.toEqual({ id: "첫 응답" });
  expect(vi.getTimerCount()).toBe(0);
  expect(getEventListeners(caller.signal, "abort")).toHaveLength(0);
});

for (const stage of ["헤더", "본문"] as const) {
  test(`AbortSignal.any 없이 ${stage}에서 답이 멈추면 12초에 요청을 끊고 다시 시도할 수 있다`, async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
      const signal = init!.signal!;
      if (stage === "헤더") return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
      return new Response(new ReadableStream({ start(stream) {
        signal.addEventListener("abort", () => stream.error(signal.reason), { once: true });
      } }));
    });
    vi.stubGlobal("fetch", fetch);
    const caller = new AbortController();

    const result = readApi(url, schema, caller.signal).catch((error: unknown) => error);
    expect(fetch).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(readTimeout - 1);
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(await result).toBeInstanceOf(ReadFailure);
    expect(await result).toMatchObject({ retryable: true, retryAfterSeconds: 0, restartList: false });
    expect(caller.signal.aborted).toBe(false);
    expect(fetch).toHaveBeenCalledOnce();
    expect(getEventListeners(caller.signal, "abort")).toHaveLength(0);

    fetch.mockResolvedValueOnce(Response.json({ id: "다시 읽은 값" }));
    await expect(readApi(url, schema, caller.signal)).resolves.toEqual({ id: "다시 읽은 값" });
    expect(vi.getTimerCount()).toBe(0);
  });
}

test("AbortSignal.any 없이 화면을 떠나 본문을 끊으면 오류 안내 대신 호출자의 취소 사유를 돌려준다", async () => {
  const caller = new AbortController(), reason = new DOMException("화면을 떠남", "AbortError");
  const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => new Response(new ReadableStream({ start(stream) {
    const signal = init!.signal!;
    signal.addEventListener("abort", () => stream.error(signal.reason), { once: true });
  } })));
  vi.stubGlobal("fetch", fetch);
  const result = readApi(url, schema, caller.signal).catch((error: unknown) => error);
  caller.abort(reason);
  expect(await result).toBe(reason);
  expect(fetch.mock.calls[0]?.[1]?.signal?.reason).toBe(reason);
  expect(vi.getTimerCount()).toBe(0);
  expect(getEventListeners(caller.signal, "abort")).toHaveLength(0);
});
