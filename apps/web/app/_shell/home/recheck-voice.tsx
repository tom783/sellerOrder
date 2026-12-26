"use client";
import { useState } from "react";
import { recheckCopy } from "./recheck-copy.ts";

/**
 * 다시 확인했는데 또 실패한 것을 화면을 보지 않는 판매자에게 한 번 알린다(R470). 화면의 글과 버튼이 그대로라 달라진 것이 들리지 않는 자리에만 쓴다.
 * 읽는 동안 없어졌다가 다시 나온 자리는 실패의 글이 새로 나타나 읽히므로, 여기의 상태도 함께 사라져 말하지 않는다. quiet는 그 글이 읽혔거나 이번에는 확인된 때다.
 */
export function useRecheckVoice({ reading, seconds = 0, quiet = false }: { /** 답을 기다리는 중. */ reading: boolean; /** 서버가 기다리라고 한 남은 시간. */ seconds?: number; quiet?: boolean }) {
  const [step, setStep] = useState<"idle" | "asked" | "reading">("idle"), [text, setText] = useState("");
  if (step === "asked" && reading) setStep("reading");
  if (step === "reading" && !reading) { setStep("idle"); setText(recheckCopy.again(seconds)); }
  if (quiet && text) setText("");
  return { ask: () => { setStep("asked"); setText(""); }, voice: <span className="sr-only" role="status">{text}</span> };
}
