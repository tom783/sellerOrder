"use client";
import { useEffect, useState } from "react";

/** 켜 둔 화면에서도 "오늘"과 지난 기한이 맞도록 1분마다 새로 잰 지금. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    // 가려진 화면의 타이머는 늦게 돈다. 다시 보이면 바로 잰다.
    const seen = () => { if (!document.hidden) setNow(Date.now()); };
    document.addEventListener("visibilitychange", seen);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", seen); };
  }, []);
  return now;
}
