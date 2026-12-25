import { useId, type CSSProperties } from "react";
import type { HomeMetric } from "../home-api.ts";

export type MetricHeaderProps = HomeMetric & { selected: boolean; onSelect: () => void };
/** 요약 띠의 칸 하나. */
export function MetricHeader({ label, value, unit, status, note, selected, onSelect }: MetricHeaderProps) {
  const id = useId();
  const quantity = value?.toLocaleString("ko-KR");
  const longQuantity = quantity !== undefined && quantity.length > 3;
  const size = longQuantity ? { "--metric-characters": quantity.length } as CSSProperties : undefined;
  return <section className={`metric-header${selected ? " metric-selected" : ""}`} aria-label={label}>
    <button className="metric-choice" type="button" aria-label={`${label}로 상품 거르기`} aria-describedby={`${id}-quantity${note.length ? ` ${id}-note` : ""}`} aria-pressed={selected} onClick={onSelect}>
      <span className="metric-label">{label}</span>
      <span id={`${id}-quantity`} className={`metric-quantity${longQuantity ? " metric-quantity-long" : ""}${quantity === undefined ? " metric-quantity-unknown" : ""}`}>{quantity === undefined ? <span className="metric-unknown">{status === "checking" ? "확인 중" : "확인 못 함"}</span> : <>
        <span className={`metric-value${longQuantity ? " metric-value-long" : ""}`} style={size}>{quantity}</span><span className="metric-unit">{unit}</span>
      </>}</span>
      {note.length > 0 && <span id={`${id}-note`} className="metric-note"><span className="metric-note-items">{note.map((item, index) => <span key={item} className="metric-note-item">{index > 0 && <span className="metric-note-separator"> · </span>}{item}</span>)}</span></span>}
    </button>
  </section>;
}
