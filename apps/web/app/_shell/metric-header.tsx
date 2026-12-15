export type MetricHeaderProps = { label: string; value: number | null; unit: string; highlighted?: boolean };
export function MetricHeader({ label, value, unit, highlighted = false }: MetricHeaderProps) {
  return <section className={`metric-header${highlighted ? " metric-highlighted" : ""}`} aria-label={label}>
    <div className="metric-quantity">{value === null ? <span className="metric-unknown">정보 없음</span> : <>
      <span className="metric-value">{value.toLocaleString("ko-KR")}</span><span className="metric-unit">{unit}</span>
    </>}</div>
    <h2 className="metric-label">{label}</h2>
  </section>;
}
