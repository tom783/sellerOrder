import type { components } from "./api.generated.ts";
export const observationLabel = (value: string) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
export function periodLabel(period: components["schemas"]["Period"]) {
  const date = (value: string) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" }).format(new Date(value));
  return `${date(period.from)}부터 ${date(period.to)} 전까지`;
}
export function RevenueSummary({ label, revenue }: { label: string; revenue: Pick<components["schemas"]["Revenue"], "salesAmount" | "unknownAmountCount"> }) {
  return <span>{label} {revenue.salesAmount === null ? "정보 없음" : `${revenue.salesAmount.amount.toLocaleString("ko-KR")}원`}{revenue.unknownAmountCount > 0 ? ` · 미확인 ${revenue.unknownAmountCount}건 제외` : ""}</span>;
}
