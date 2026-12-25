"use client";
import { useEffect, useState } from "react";

/** 켜 둔 화면에서도 "오늘"과 지난 기한이 맞도록 1분마다 새로 잰 지금. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
