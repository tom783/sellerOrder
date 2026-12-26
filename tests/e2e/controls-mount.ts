/** 누르는 것의 종류를 모두 실제 부품과 실제 CSS로 늘어놓는다. 발주 시각과 쉬는 날처럼 아직 없는 화면이 쓸 스위치도 여기서 본다. */
export const mount = `
import "/app/tokens.css"; import "/app/globals.css"; import "/app/_shell/work-shell.css"; import "/app/_shell/home/task-fields.css";
import { createElement as h, useState } from "react"; import { createRoot } from "react-dom/client";
import { Button, controlClass } from "/app/_shell/controls/button.tsx";
import { Switch } from "/app/_shell/controls/switch.tsx";
import { TextField, TrackingFields } from "/app/_shell/home/task-fields.tsx";
window.pressed = [];
const press = name => () => window.pressed.push(name);
function Toggle({ id, start, blocked }) { const [on, setOn] = useState(start); return h("p", { style: { padding: 12 } }, h(Switch, { id, "aria-label": id, checked: on, blocked, onChange: next => { press(id)(); setOn(next); } })); }
function Blocking() { const [blocked, setBlocked] = useState(false); return h("p", null, h(Button, { id: "blocking", kind: "primary", blocked, onClick: () => { press("blocking")(); setBlocked(true); } }, "저장")); }
function Fields() { const [value, setValue] = useState({ carrier: "", number: "" }), [text, setText] = useState(""); return h("div", null,
  h(TrackingFields, { carriers: [{ code: "a", name: "예시택배" }], value, mismatch: true, onChange: setValue }), h(TextField, { label: "우편번호", value: text, onChange: setText })); }
const line = (id, props) => h("p", { style: { padding: "4px 24px" } }, h(Button, { id, onClick: press(id), ...props }, "글자"));
createRoot(document.getElementById("root")).render(h("div", { className: "work-area" },
  ["primary", "outline", "text", "row", "line"].map(kind => h("div", { key: kind }, line(kind, { kind }), line(kind + "-blocked", { kind, blocked: true }), line(kind + "-disabled", { kind, disabled: true }))),
  line("current", { kind: "row", "aria-current": "true" }),
  h("p", { style: { padding: "4px 24px" } }, h("a", { id: "link", href: "#here", className: controlClass("primary") }, "글자")),
  h(Toggle, { id: "switch-on", start: true }), h(Toggle, { id: "switch-off", start: false }), h(Toggle, { id: "switch-on-blocked", start: true, blocked: true }), h(Toggle, { id: "switch-off-blocked", start: false, blocked: true }),
  h(Blocking), h(Fields)));
window.ready = true;`;
