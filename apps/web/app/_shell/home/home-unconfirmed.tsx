"use client";
import "./home-unconfirmed.css";
import { ReadFailure } from "../api.ts";
import { ReadStatus } from "../read-status.tsx";
import { useWorkData } from "../work-data.tsx";

/** 홈 요약을 확인하는 중이거나 확인하지 못했을 때 요약 띠 아래에 보이는 알림(T277-233). */
export function HomeUnconfirmed() {
  const { home } = useWorkData();
  if (home.state.status === "ready") return null;
  const unsupported = home.state.status === "error" && home.state.error.code === "NOT_FOUND";
  return <div className="home-unconfirmed"><ReadStatus label="지금 할 일" error={unsupported ? new ReadFailure("홈 숫자 거르기를 아직 지원하지 않습니다.", false) : home.state.status === "error" ? home.state.error : undefined} onRetry={unsupported ? undefined : home.retry} /></div>;
}
