"use client";
import { useState } from "react";
import { recheckCopy } from "./recheck-copy.ts";

/**
 * 다시 확인했는데 또 실패한 것을 화면을 보지 않는 판매자에게 한 번 알린다(R470). 화면의 글과 버튼이 그대로라 달라진 것이 들리지 않는 자리에만 쓴다.
 * 읽는 동안 없어졌다가 다시 나온 자리는 실패의 글이 새로 나타나 읽히므로, 여기의 상태도 함께 사라져 말하지 않는다. quiet는 그 글이 읽혔거나 이번에는 확인된 때다.
 * 몇 초 뒤라고 알린 말은 그 시간이 지나면 틀린 말이라 지운다. place는 보고 있는 것이고, 바뀌면 앞의 것을 읽던 일과 말을 모두 잊는다.
 */
export function useRecheckVoice({ reading, seconds = 0, quiet = false, place = "" }: { /** 답을 기다리는 중. */ reading: boolean; /** 서버가 기다리라고 한 남은 시간. */ seconds?: number; quiet?: boolean; place?: string }) {
  const [last, setState] = useState<{ place: string; step: "idle" | "asked" | "reading"; text: string; timed?: boolean }>({ place, step: "idle", text: "" });
  let state = last.place === place ? last : { place, step: "idle" as const, text: "" };
  if (state.step === "asked" && reading) state = { ...state, step: "reading" };
  if (state.step === "reading" && !reading) state = { place, step: "idle", text: recheckCopy.again(seconds), timed: seconds > 0 };
  if (state.text && (quiet || state.timed && seconds === 0)) state = { ...state, text: "" };
  if (state !== last) setState(state);
  return { ask: () => setState({ place, step: "asked", text: "" }), voice: <span className="sr-only" role="status">{state.text}</span> };
}
