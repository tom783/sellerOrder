"use client";
import "./task-fields.css";
import { useId, type ReactNode } from "react";
import { MenuIcon } from "../menu-icon.tsx";

/** 할 일 상세의 입력 칸(design/blocks/task-detail.md "간격과 크기"). 저장할 서버가 아직 없어 제품 화면에는 두지 않고, 서버가 생기는 종류부터 상세에 끼운다. */
type FieldProps = { label: string; /** 칸 이름 옆의 글. */ note?: string; /** 칸 아래의 안내. */ help?: string; /** 누른 뒤에 알리는 오류. 적은 값은 그대로 둔다. */ error?: string };
type Described = { id: string; "aria-describedby"?: string; "aria-invalid"?: true };
function Field({ label, note, help, error, children }: FieldProps & { children: (props: Described) => ReactNode }) {
  const id = useId(), ids = [note && `${id}-note`, help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(" ");
  return <div className="task-field">
    <div className="task-field-name"><label htmlFor={id}>{label}</label>{note && <span id={`${id}-note`}>{note}</span>}</div>
    {children({ id, "aria-describedby": ids || undefined, "aria-invalid": error ? true : undefined })}
    {help && <p id={`${id}-help`}>{help}</p>}
    {error && <p id={`${id}-error`} className="task-field-error" role="alert">{error}</p>}
  </div>;
}
export function TextField({ value, onChange, numeric, ...field }: FieldProps & { value: string; onChange: (value: string) => void; numeric?: boolean }) {
  return <Field {...field}>{props => <input {...props} type="text" inputMode={numeric ? "numeric" : undefined} autoComplete="off" value={value} onChange={event => onChange(event.target.value)} />}</Field>;
}

export type Tracking = { carrier: string; number: string };
/** 택배사와 송장번호. 두 칸은 휴대폰에서도 나란하고, 오류는 송장번호 칸 아래에 알린다. */
export function TrackingFields({ carriers, value, onChange, mismatch }: { carriers: { code: string; name: string }[]; value: Tracking; onChange: (value: Tracking) => void; mismatch?: boolean }) {
  return <div className="task-tracking">
    <Field label="택배사">{props => <span className="task-select"><select {...props} value={value.carrier} data-empty={!value.carrier || undefined} onChange={event => onChange({ ...value, carrier: event.target.value })}>
      <option value="" disabled>택배사 고르기</option>
      {carriers.map(carrier => <option key={carrier.code} value={carrier.code}>{carrier.name}</option>)}
    </select><MenuIcon name="chevron" /></span>}</Field>
    <TextField label="송장번호" numeric value={value.number} onChange={number => onChange({ ...value, number })} error={mismatch ? "택배사와 송장번호가 맞지 않아요. 다시 확인해 주세요" : undefined} />
  </div>;
}
