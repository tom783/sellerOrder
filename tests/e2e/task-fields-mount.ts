import { connectionRequired, timeMissing, timeMissingSupplier } from "./task-kind-data.ts";

// 제품 화면에 아직 길이 없는 부품. 입력 칸은 저장할 서버가 없어(R371), 연결 필요 상세는 줄이 상품 연결 화면으로 가서(R393) 실제 부품만 띄워 본다. 발주 시각이 없어 기다리는 주문은 줄에서 여는 길이 아직 없다.
export const mount = `
import "/app/tokens.css"; import "/app/globals.css"; import "/app/_shell/work-shell.css"; import "/app/_shell/home/product-panel.css";
import { createElement as h, useState } from "react"; import { createRoot } from "react-dom/client";
import { taskKindView } from "/app/_shell/home/task-kinds.tsx";
import { TaskHead, TaskRows } from "/app/_shell/home/task-detail.tsx";
import { DispatchTimeMissing, dispatchTimeMissingHead } from "/app/_shell/home/dispatch-time-missing.tsx";
import { TextField, TrackingFields } from "/app/_shell/home/task-fields.tsx";
function Tracking() {
  const [value, setValue] = useState({ carrier: "", number: "" }), [mismatch, setMismatch] = useState(false);
  return h("div", null, h(TaskRows, { rows: [["주문번호", "TS-100251"]] }), h(TrackingFields, { carriers: [{ code: "a", name: "예시택배" }, { code: "b", name: "이름이 아주 긴 예시 택배 회사" }], value, mismatch, onChange: next => { setMismatch(false); setValue(next); } }),
    !location.hash && h("button", { type: "button", onClick: () => setMismatch(true) }, "시험 넣기"));
}
function Blank() { const [value, setValue] = useState(""); return h("div", null, h(TaskRows, { rows: [["주문번호", "TS-100256"]] }), h(TextField, { label: "우편번호", note: "판매처에서 온 값 · 비어 있음", help: "적은 값은 이 주문의 발주서에만 써요", value, onChange: setValue })); }
const failed = { status: "failed" };
const connection = ${JSON.stringify(connectionRequired)}, view = taskKindView(connection);
const waiting = ${JSON.stringify(timeMissing)}, supplier = ${JSON.stringify(timeMissingSupplier)};
// 상세 칸의 폭으로 띄운다.
const time = (task, due) => h("div", { style: { maxWidth: "var(--size-layout-detail)" } }, h("div", { className: "home-selection" }, h("p", null, dispatchTimeMissingHead)), h(TaskHead, { name: supplier.supplierName }),
  h("div", { className: "task-single" }, h(DispatchTimeMissing, { task: { ...waiting, ...task }, supplierTask: { ...supplier, earliestDeadline: due }, now: Date.parse("2026-12-24T05:20:00Z") })));
const screens = { "time-missing": time({}, supplier.earliestDeadline), "time-missing-undated": time({ products: waiting.products.slice(0, 3) }, null),
  "time-missing-urgent": time({ urgent: true, products: waiting.products.slice(0, 2).map(({ orderCount, ...product }) => product) }, { precision: "datetime", date: "2026-12-24", at: "2026-12-24T08:00:00Z" }),
  tracking: h(Tracking), blank: h(Blank), connection: h("div", null, h("div", { className: "home-selection" }, h("p", null, view.head)), h(TaskHead, { name: "완도 자른 미역 150g" }), h("div", { className: "task-single" }, h(view.Body, { task: connection, productId: "", product: failed, recent: failed, single: true, now: Date.parse("2026-12-24T05:20:00Z"), round: 0 }))) };
const root = createRoot(document.getElementById("root"));
window.show = name => root.render(h("div", { className: "work-surface" }, h("div", { className: "work-area" }, screens[name])));
if (location.hash) window.show(location.hash.slice(1)); // 화면 검사처럼 주소로만 열 때.
window.ready = true;`;
