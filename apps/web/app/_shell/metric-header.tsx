import type { CSSProperties } from "react";

export type MetricHeaderProps = { label: string; value: number | null; unit: string; highlighted?: boolean; urgent?: boolean; status?: "known" | "uncollected" | "unsupported" | "loading" | "error"; asOf?: string | null; stale?: boolean; note?: string };
export function MetricHeader({ label, value, unit, highlighted = false, urgent = false, status, asOf, stale, note }: MetricHeaderProps) {
  const quantity = value?.toLocaleString("ko-KR");
  const longQuantity = quantity !== undefined && quantity.length > 3;
  const size = longQuantity ? { "--metric-characters": quantity.length } as CSSProperties : undefined;
  return <section className={`metric-header${highlighted ? " metric-highlighted" : ""}${urgent && value !== null && value > 0 ? " metric-urgent" : ""}`} aria-label={label}>
    <div className={`metric-quantity${longQuantity ? " metric-quantity-long" : ""}`}>{value === null ? <span className="metric-unknown">{status === "unsupported" ? "미지원" : status === "uncollected" || status === "loading" ? "확인 중" : status === "error" ? "확인 불가" : "정보 없음"}</span> : <>
      <span className={`metric-value${longQuantity ? " metric-value-long" : ""}`} style={size}>{quantity}</span><span className="metric-unit">{unit}</span>
    </>}</div>
    <h2 className="metric-label">{label}</h2>
    {note && <p>{note}</p>}
    {asOf && <p>{stale ? "이전 확인 · " : ""}<time dateTime={asOf}>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }).format(new Date(asOf))}</time> 기준</p>}
  </section>;
}
