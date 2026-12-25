"use client";
import "./home-top.css";
import { AwayCard } from "./away-card.tsx";
import { useDayChange } from "./day-change.ts";
import { SummaryBand } from "./summary-band.tsx";

/** 홈 본문 맨 위 전체 폭 자리. */
export function HomeTop() {
  useDayChange();
  return <div className="home-top"><SummaryBand /><AwayCard /></div>;
}
