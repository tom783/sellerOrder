import "./home-top.css";
import { AwayCard } from "./away-card.tsx";
import { HomeUnconfirmed } from "./home-unconfirmed.tsx";
import { SummaryBand } from "./summary-band.tsx";

/** 홈 본문 맨 위 전체 폭 자리. */
export function HomeTop() {
  return <div className="home-top"><SummaryBand /><HomeUnconfirmed /><AwayCard /></div>;
}
