import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components } from "../../../apps/web/app/_shell/api.generated.ts";
import type { components as trade } from "../../../apps/web/app/_shell/trade-api.generated.ts";
import { plannedTransitions as planned } from "./fixtures/claim-followup-planning.ts";
import { followupProduct as product, followupSupplier as supplier, resumeNotice, sendBack } from "./fixtures/claim-followup.ts";
import { order } from "./fixtures/work-read.ts";

// T277-168 클레임이 끝난 뒤의 할 일의 계약 시험. 명세 구조만 본다. 서버·DB·화면을 실행하지 않는다.
type S = components["schemas"];
type Example = [string, unknown];
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const api = parse(read("docs/contracts/openapi.yaml")), whole = read("docs/contracts/API.md");
const guide = whole.slice(whole.indexOf("## 23. 클레임이 끝난 뒤의 할 일"), whole.indexOf("## 파일 검사 결과 부록"));
const schemas = api.components.schemas, contract = api["x-claim-followup-contract"];
const root = "https://sellerorder.invalid/claim-followup";
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
const validators = new Map<string, ReturnType<typeof ajv.compile>>();
function check(name: string, value: unknown, valid = true, label = "") {
  const validate = validators.get(name) ?? ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  validators.set(name, validate);
  expect(validate(JSON.parse(JSON.stringify(value))), `${label} ${JSON.stringify(validate.errors?.slice(0, 5))}`).toBe(valid);
}
const accept = (name: string, examples: Example[]) => { for (const [label, value] of examples) check(name, value, true, label); };
const reject = (name: string, examples: Example[]) => { for (const [label, value] of examples) check(name, value, false, label); };

const at = "2026-12-24T09:00:00Z", kinds = ["shipment_resume_notice", "send_back_to_customer"] as const;
const time = (kind: S["HomeTaskDeadline"]["kind"]) => ({ dueAt: at, deadline: { kind, when: { precision: "datetime", date: "2026-12-24", at } } });
const none = { dueAt: null, deadline: null }, urgent = { urgent: true, state: "긴급" };
const set = (task: S["HomeTask"], detail: object, patch: object = {}): unknown => ({ ...task, ...patch, detail: { ...task.detail, ...detail } });
const [resume, back] = contract.tasks as { kind: string; label: string; opens: { transition: string; from: string; to: string; with?: string | null }[]; neverOpens: string[]; closes: { operation: string; button: string }; autoCloses: { when: string }[]; supplier: string; maxOpenPerOrderItem: number; recancelEndedAtOnce?: string }[];
const operation = (name: string) => Object.values(api.paths as Record<string, Record<string, { operationId?: string }>>).flatMap(path => Object.values(path)).find(row => row?.operationId === name) as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe("할 일 두 종류의 이름과 모양", () => {
  it("네 자리가 같은 문자열을 쓰고 API.md의 표와 맞는다", () => {
    expect([resume!.kind, back!.kind]).toEqual(kinds);
    expect(schemas.HomeTaskClaimKind.enum.slice(-2)).toEqual(kinds);
    expect(schemas.ClaimFollowupResult.properties.taskKind.enum).toEqual(kinds);
    expect(contract.sameString).toEqual(["HomeTaskDetail.claimTask", "HomeTask.processingAction", "Exception.kind", "ClaimFollowupResult.taskKind"]);
    for (const task of [resume!, back!]) expect(guide).toContain(`| ${task.label} | \`${task.kind}\` |`);
    for (const task of [resume!, back!]) expect(guide).toMatch(new RegExp(`\\| ${task.label} \\| .+${task.closes.button}\\. \`${task.closes.operation}\` \\|`));
  });
  it("다시 보내 달라고 알리기는 끝난 취소가 원인이고 상품주문이 대상이다", () => {
    accept("HomeTask", [["철회", resumeNotice], ["거부", set(resumeNotice, { claimState: "취소거부됨" })], ["긴급", { ...resumeNotice, ...urgent }], ["기한을 모름", { ...resumeNotice, ...none }], ["교환 재발송", { ...resumeNotice, ...time("exchange_claim") }],
      ["물건이 나갔는지 모름", { ...resumeNotice, claim: { type: "cancel", shipped: null } }], ["상태를 모름", set(resumeNotice, { claimState: null })], ["공급처를 모름", set(resumeNotice, { supplier: null })], ["맡음", { ...resumeNotice, state: "담당중" }], ["미룸", { ...resumeNotice, state: "미룸" }]]);
    reject("HomeTask", [["클레임이 대상", { ...resumeNotice, target: { ...resumeNotice.target, kind: "claim" } }], ["발주서가 대상", { ...resumeNotice, target: { ...resumeNotice.target, kind: "batch" } }], ["클레임 ID 없음", set(resumeNotice, { claimId: undefined })],
      ["공급처 자리 없음", set(resumeNotice, { supplier: undefined })], ["클레임 상태 자리 없음", set(resumeNotice, { claimState: undefined })], ["아직 열린 취소", set(resumeNotice, { claimState: "판매자확인필요" })], ["완료된 취소", set(resumeNotice, { claimState: "취소완료" })], ["반품의 거부", set(resumeNotice, { claimState: "거부완료" })],
      ["반품", { ...resumeNotice, badgeKind: "return_check", claim: { type: "return", shipped: null } }], ["물건이 나감", { ...resumeNotice, claim: { type: "cancel", shipped: true } }], ["기한 없이 급함", { ...resumeNotice, ...none, ...urgent }], ["취소 처리 기한", { ...resumeNotice, ...time("cancel_claim") }],
      ["기한만 있고 종류 없음", { ...resumeNotice, deadline: null }], ["기한 자리 없음", { ...resumeNotice, deadline: undefined }], ["다른 묶음", { ...resumeNotice, group: "other" }], ["취소 차단 배지", { ...resumeNotice, badgeKind: "cancel_block" }], ["공급처의 답", set(resumeNotice, { supplierAnswer: { state: "waiting", result: null, answeredAt: null, reasonCode: null, reasonText: null } })],
      ["다른 처리 이름", { ...resumeNotice, processingAction: "claim_confirmation" }], ["종류를 빠뜨림", set(resumeNotice, { claimTask: undefined })], ["종류가 null", set(resumeNotice, { claimTask: null })], ["돌려보내기의 종류", set(resumeNotice, { claimTask: "send_back_to_customer" })],
      ["연결되지 않은 주문", { ...resumeNotice, relation: "unlinked_claim", products: [] }], ["상세 없음", { ...resumeNotice, detail: undefined }], ["묶음 자리 없음", { ...resumeNotice, group: undefined }], ["클레임 구분 없음", { ...resumeNotice, claim: undefined, badgeKind: undefined }]]);
  });
  it("돌려보내기는 기한이 없고 어떤 때에도 급하지 않다", () => {
    accept("HomeTask", [["반품 거부", sendBack], ["반품 철회", set(sendBack, { claimState: "고객철회됨" })], ["교환", { ...sendBack, badgeKind: "exchange_check", claim: { type: "exchange", shipped: true } }], ["맡음", { ...sendBack, state: "담당중" }], ["미룸", { ...sendBack, state: "미룸" }],
      ["직접 출고라 공급처 없음", set(sendBack, { supplier: undefined })], ["공급처를 모름", set(sendBack, { supplier: null })]]);
    reject("HomeTask", [["급함", { ...sendBack, ...urgent }], ["급하지 않은 긴급", { ...sendBack, state: "긴급" }], ["처리 기한", { ...sendBack, ...time("return_claim") }], ["발송 기한", { ...sendBack, ...time("shipping") }], ["기한 시각만", { ...sendBack, dueAt: at }],
      ["취소", { ...sendBack, badgeKind: "cancel_check", claim: { type: "cancel", shipped: true } }], ["클레임이 대상", { ...sendBack, target: { ...sendBack.target, kind: "claim" } }], ["클레임 ID 없음", set(sendBack, { claimId: undefined })], ["아직 열린 반품", set(sendBack, { claimState: "판매처처리대기" })],
      ["취소의 거부", set(sendBack, { claimState: "취소거부됨" })], ["물건이 안 나감", { ...sendBack, claim: { type: "return", shipped: false } }], ["다른 처리 이름", { ...sendBack, processingAction: "claim_confirmation" }], ["종류가 null", set(sendBack, { claimTask: null, recipientMasked: undefined })], ["종류를 빠뜨림", set(sendBack, { claimTask: undefined, recipientMasked: undefined })], ["상세 없음", { ...sendBack, detail: undefined }],
      ["클레임 상태 자리 없음", set(sendBack, { claimState: undefined })], ["기한 자리 없음", { ...sendBack, deadline: undefined }], ["묶음 자리 없음", { ...sendBack, group: undefined }], ["다른 묶음", { ...sendBack, group: "other" }], ["클레임 구분 없음", { ...sendBack, claim: undefined, badgeKind: undefined }]]);
  });
  it("받는 사람 정보는 가렸는지만 주고 돌려보내기에만 있다", () => {
    accept("HomeTask", [true, false, null].map(value => [`${value}`, set(sendBack, { recipientMasked: value })]));
    reject("HomeTask", [["자리 없음", set(sendBack, { recipientMasked: undefined })], ["시각", set(sendBack, { recipientMasked: at })], ["가린 시각", set(sendBack, { recipientMaskedAt: at })], ["가릴 시각", set(sendBack, { maskAt: at })], ["주소", set(sendBack, { recipient: { address1: "합성 주소" } })],
      ["다시 보내 달라고 알리기", set(resumeNotice, { recipientMasked: false })], ["종류를 모르는 할 일", { ...sendBack, processingAction: "claim_confirmation", detail: { claimTask: null, recipientMasked: null } }], ["종류 자리가 없는 할 일", { ...sendBack, processingAction: "claim_confirmation", detail: { recipientMasked: null } }]]);
    const field = schemas.HomeTaskDetail.properties.recipientMasked;
    expect(field.type).toEqual(["boolean", "null"]);
    expect(field.description).toContain("null은");
    expect((back as unknown as { recipient: Record<string, string> }).recipient).toMatchObject({ field: "HomeTaskDetail.recipientMasked", line: "받는 사람 정보를 가렸어요. 주소는 판매처에서 확인해 주세요", position: "돌려보냈어요 버튼 바로 위" });
    for (const text of ["할 일이 열려 있어도 **클레임이 끝나고 30일이 지나면**", "이행이 더 늦게 끝났으면 그때부터 30일이다", "주소를 볼 수 없다", "버튼 **바로 위**", "가린 시각, 가릴 시각, 이름·연락처·주소는 주지 않는다", "| `null` | 모른다. 글을 보이지 않는다 |"]) expect(guide).toContain(text);
  });
  it("예외 한 행은 끝난 클레임이 원인인 한 건이고 돌려보내기는 긴급이 될 수 없다", () => {
    const row: S["Exception"] = { id: "e1", revision: 1, category: "클레임", kind: kinds[0], state: "열림", ...product, causeType: "claim", causeId: "claim-1", affectedCount: 1, dueAt: at, urgentAt: "2026-12-24T06:00:00Z", immediate: false,
      deferredUntil: null, reason: "합성 근거", actions: [], collectionScope: null, resolvedAt: null, resolutionReason: null };
    const sent = { ...row, kind: kinds[1], dueAt: null, urgentAt: null };
    accept("Exception", [["기한 있음", row], ["긴급", { ...row, state: "긴급" }], ["기한을 모름", { ...row, dueAt: null, urgentAt: null }], ["돌려보내기", sent]]);
    reject("Exception", [["기한만", { ...row, urgentAt: null }], ["긴급 시각만", { ...row, dueAt: null }], ["기한 없는 긴급", { ...row, dueAt: null, urgentAt: null, state: "긴급" }], ["상품주문이 원인", { ...row, causeType: "order_item" }], ["송장 구분", { ...row, category: "송장" }], ["두 건", { ...row, affectedCount: 2 }], ["상품 없음", { ...row, productId: null }], ["판매 옵션 없음", { ...row, salesOptionId: null }],
      ["생길 때부터 긴급", { ...row, immediate: true }], ["돌려보내기의 기한", { ...sent, dueAt: at, urgentAt: at }], ["긴급인 돌려보내기", { ...sent, state: "긴급" }]]);
  });
});

describe("공급처가 멈춘 상태", () => {
  type Event = { id: string; run?: number; task?: string };
  type Scope = { unit: string; startsAfter: string; pick: string; sameRunOnly: boolean; notNewLine: string[] };
  const rule = contract.supplierStopped as { stoppedBy: string[]; releasedBy: { exceptionKind: string; transition: string }; notReleasedBy: string[]; withinRun: string; withinRunEvents: Scope };
  // 공급처에 전한 지금 발주 줄의 사건만 남긴다. 아직 전하지 않았으면 볼 사건이 없다. run은 이행(1은 원래 주문, 2는 교환 재발송)이다.
  const currentLine = (events: Event[], scope = rule.withinRunEvents) => {
    const run = events.at(-1)?.run ?? 1, seen = scope.sameRunOnly ? events.filter(row => (row.run ?? 1) === run) : events;
    const match = (row: Event) => row.id === scope.startsAfter, start = scope.pick === "last" ? seen.findLastIndex(match) : seen.findIndex(match);
    return start < 0 ? [] : seen.slice(start + 1);
  };
  // 등록부의 규칙을 그대로 계산한다. 사건은 일어난 순서다.
  const stopped = (all: Event[]) => { const events = currentLine(all); return events.findLastIndex(row => rule.stoppedBy.includes(row.id)) > events.findLastIndex(row => row.id === rule.releasedBy.transition && row.task === rule.releasedBy.exceptionKind); };
  const lifted = { id: "TRN-EXC-02", task: kinds[0] }, autoClosed = { id: "TRN-EXC-04", task: kinds[0] };
  const e = (id: string, run = 1): Event => ({ id, run }), sent = e("TRN-ORD-08"), resent = e("TRN-ORD-08", 2);
  const cases: [string, Event[], boolean][] = [
    ["전달함 뒤 철회(SCN-CAN-29)", [e("TRN-CAN-23"), e("TRN-CAN-24")], true],
    ["전달함 뒤 기한이 지남(06)", [e("TRN-CAN-23"), e("TRN-CAN-24"), e("TRN-CAN-06")], true],
    ["전하지 않고 출고 중지됨으로 표시(SCN-CAN-44)", [e("TRN-CAN-23"), e("TRN-CAN-27"), e("TRN-CAN-07")], true],
    ["전하지 않음(35·37)", [e("TRN-CAN-23")], false],
    ["기한만 지남(27)", [e("TRN-CAN-23"), e("TRN-CAN-27")], false],
    ["할 일의 전달함을 누름", [e("TRN-CAN-24"), lifted], false],
    ["누른 뒤 취소가 다시 와 전하지 않음", [e("TRN-CAN-24"), lifted, e("TRN-CAN-23")], false],
    ["누른 뒤 다시 와 또 전함", [e("TRN-CAN-24"), lifted, e("TRN-CAN-23"), e("TRN-CAN-24")], true],
    ["저절로 닫힌 뒤 다시 와 전하지 않음(SCN-CAN-45)", [e("TRN-CAN-24"), autoClosed, e("TRN-CAN-23")], true],
    ["저절로 닫힌 뒤 다시 와 기한만 지남", [e("TRN-CAN-24"), autoClosed, e("TRN-CAN-23"), e("TRN-CAN-27")], true],
    ["다른 할 일을 해결한 것은 푼 것이 아님", [e("TRN-CAN-24"), { id: "TRN-EXC-02", task: "claim_check" }], true],
    ["저절로 닫힌 뒤 다시 와 바로 철회됨(17)", [e("TRN-CAN-24"), autoClosed, e("TRN-CAN-17")], true],
    ["저절로 닫힌 뒤 다시 와 바로 거부됨(32)", [e("TRN-CAN-24"), autoClosed, e("TRN-CAN-32")], true],
  ];
  const lines: [string, Event[], boolean][] = [
    ["공급처가 바뀜: 앞 공급처의 멈춤", [sent, e("TRN-CAN-24"), e("TRN-CAN-18"), e("TRN-ORD-16"), e("TRN-ORD-18"), sent, e("TRN-CAN-23")], false],
    ["공급처가 바뀜: 새로 전한 줄을 멈춤", [sent, e("TRN-CAN-24"), e("TRN-CAN-18"), e("TRN-ORD-16"), e("TRN-ORD-18"), sent, e("TRN-CAN-23"), e("TRN-CAN-24")], true],
    ["공급처가 바뀜: 아직 새로 전하지 않음", [e("TRN-CAN-24"), e("TRN-ORD-18")], false],
    ["교환 재발송: 원래 주문의 멈춤", [sent, e("TRN-CAN-24"), resent, e("TRN-CAN-23", 2)], false],
    ["교환 재발송: 아직 전하지 않음", [sent, e("TRN-CAN-24"), e("TRN-RET-06", 2)], false],
    ["교환 재발송: 재발송을 멈춤", [sent, resent, e("TRN-CAN-23", 2), e("TRN-CAN-24", 2)], true],
    ["같은 줄을 다시 보냄(PO-14)", [sent, e("TRN-CAN-24"), e("TRN-PO-14")], true],
    ["같은 줄을 다시 보냄(PO-17)", [sent, e("TRN-CAN-24"), e("TRN-PO-14"), e("TRN-PO-17")], true],
  ];
  it("저장된 사건만으로 기획과 같게 갈린다", () => { for (const [label, events, expected] of cases) expect(stopped([sent, ...events]), label).toBe(expected); });
  it("공급처에 전한 발주 줄마다 따로 본다", () => {
    for (const [label, events, expected] of lines) expect(stopped(events), label).toBe(expected);
    const scope = rule.withinRunEvents;
    expect([scope.startsAfter, scope.pick, scope.sameRunOnly]).toEqual(["TRN-ORD-08", "last", true]);
    expect(planned.get(scope.startsAfter)!.to).toBe("발주전송됨");
    // 대체 공급처는 발주대기로 돌아가 다시 TRN-ORD-08을 지난다. 다시 보내기는 발주서만 옮긴다.
    expect(planned.get("TRN-ORD-18")!.to).toBe(planned.get(scope.startsAfter)!.from);
    expect(scope.notNewLine).toEqual(["TRN-PO-14", "TRN-PO-17"]);
    const sentence = "멈춘 상태는 공급처에 전한 발주 줄마다 따로 본다(R419). 지금 끝나지 않은 발주 줄의 주문이 발주전송됨이 된 사건(그 이행의 마지막 TRN-ORD-08) 뒤의 사건만 본다. 원래 주문의 멈춤은 교환 재발송에, 앞 공급처의 멈춤은 대체 공급처(TRN-ORD-18)로 새로 전한 줄에 이어지지 않는다. 같은 줄을 다시 보낸 것(TRN-PO-14·17)은 새 줄이 아니므로 멈춤이 남는다.";
    expect(rule.withinRun).toBe(sentence); expect(guide).toContain(`- ${sentence}\n`);
    for (const text of ["대체 공급처로 새로 전하고(TRN-ORD-18·08) 새 줄은 멈추지 않음 | 아니요 | 할 일을 열지 않음", "교환 재발송을 새로 전하고 재발송은 멈추지 않음 | 아니요 | 할 일을 열지 않음", "새로 전한 뒤 그 줄을 멈춤 | 예 | 할 일 1건", "같은 줄을 다시 보냄(TRN-PO-14·17) | 예 | 할 일 1건"]) expect(guide).toContain(text);
  });
  it("클레임 상태로는 가를 수 없다는 근거와 푸는 것이 하나라는 것을 적는다", () => {
    expect(rule.stoppedBy).toEqual(["TRN-CAN-24", "TRN-CAN-07"]);
    expect(planned.get("TRN-CAN-06")!.to).toBe(planned.get("TRN-CAN-27")!.to);
    expect(rule.notReleasedBy).toEqual([...planned].filter(([id, row]) => id.startsWith("TRN-EXC") && row.to === "자동해소됨").map(([id]) => id).sort());
    expect(rule.notReleasedBy).toHaveLength(4);
    expect(guide).toContain(`저절로 닫힌 것(${rule.notReleasedBy.map((id, index) => index ? id.replace("TRN-EXC-", "") : id).join("·")})은 푼 것이 아니다`);
    expect(planned.get(rule.releasedBy.transition)!.to).toBe("해결됨");
    for (const text of ["저장된 사건으로 정하고 새 열을 만들지 않는다", "클레임 상태만 보고 가리지 않는다"]) expect(guide).toContain(text);
    for (const text of ["(TRN-CAN-27·07, SCN-CAN-44) | 예 | 할 일 1건", "(TRN-CAN-35·37) | 아니요 | 할 일 없이 한 줄", "(TRN-CAN-27 뒤 30·36) | 아니요 | 할 일 없이 한 줄", "(SCN-CAN-45) | 예 | 할 일을 다시 만듦"]) expect(guide).toContain(text);
  });
  it("여는 전이는 기획이 이 할 일을 적은 전이와 같고 철회와 거부를 함께 담는다", () => {
    // 다시 온 취소가 감지됨에서 바로 끝나는 둘은 기획의 전이 글에 이 할 일이 없다(R417 2번. 글은 기획에 물음). 빼면 멈춘 물건이 끝내 나가지 않는다. 기획이 글을 넣으면 이 예외를 지운다.
    const direct = ["TRN-CAN-17", "TRN-CAN-32"], worded = [...planned].filter(([, row]) => row.effects.includes("“다시 보내 달라고 알리기” 할 일")).map(([id]) => id);
    for (const id of direct) expect(worded, id).not.toContain(id);
    expect(resume!.opens.map(row => row.transition)).toEqual([...worded, ...direct].sort());
    const kept = resume!.opens.filter(row => !row.with), moved = resume!.opens.filter(row => row.with);
    expect(kept).toEqual(direct.map(id => ({ transition: id, from: "감지됨", to: planned.get(id)!.to, with: null, fulfillment: "발주전송됨 그대로" })));
    const once = "새 취소가 감지됨에서 바로 철회(TRN-CAN-17)되거나 거부(TRN-CAN-32)되어도, 이미 전달된 발주 줄이고 멈춘 상태면 새 취소를 원인으로 연다. 이행은 발주전송됨 그대로다.";
    expect(resume!.recancelEndedAtOnce).toBe(once); expect(guide).toContain(once);
    for (const row of [...resume!.opens, ...back!.opens]) expect([row.from, row.to], row.transition).toEqual([planned.get(row.transition)!.from, planned.get(row.transition)!.to]);
    for (const row of moved) expect(planned.get(row.with!)!.to, row.transition).toBe("발주전송됨");
    for (const row of moved) expect(planned.get(row.with!)!.from, row.transition).toBe(row.from === "판매처처리가능" ? "출고중지됨" : "출고중지요청");
    expect(new Set(resume!.opens.map(row => row.to))).toEqual(new Set(["고객철회됨", "취소거부됨"]));
    expect(back!.opens.map(row => row.transition).sort()).toEqual([...planned].filter(([id, row]) => id.startsWith("TRN-RET") && /회수한 물건을 고객에게 돌려보내기|TRN-RET-24와 같음/.test(row.effects)).map(([id]) => id).sort());
    const numbers = (ids: string[]) => ids.map((id, index) => index ? id.replace("TRN-CAN-", "") : id).join("·");
    for (const to of ["고객철회됨", "취소거부됨"]) expect(guide).toContain(`(${numbers(resume!.opens.filter(row => row.to === to).map(row => row.transition))})`);
  });
  it("열지 않는 때를 빠짐없이 적고 두 문서가 같다", () => {
    expect(resume!.supplier).toBe("unregistered_only");
    expect(resume!.neverOpens).toEqual(["연결된 공급처", "자체 출고", "멈춘 상태가 아님", "판매처에서 이미 발송되어 끝난 주문(TRN-ORD-56·57)", "발주하기 전 주문", "공급처가 품절로 답한 주문"]);
    const line = guide.split("\n").find(row => row.startsWith("- **열지 않는 때.** 연결된 공급처"))!;
    for (const text of ["연결된 공급처", "직접 출고", "발주하기 전 주문", "멈춘 상태가 아닌 주문", "판매처에서 이미 발송되어 끝난 주문(TRN-ORD-56·57)", "공급처가 품절로 답한 주문"]) expect(line).toContain(text);
    for (const id of ["TRN-ORD-56", "TRN-ORD-57"]) { expect(planned.get(id)!.effects, id).toContain("출고 재개를 요청하지 않음"); expect(resume!.opens.map(row => row.with), id).not.toContain(id); }
  });
  it("판매처에서 이미 발송되면 저절로 닫고, 주문에 1건만 둔다", () => {
    expect(resume!.autoCloses).toEqual([
      { when: "같은 상품주문에 취소가 다시 옴", supplierStillStopped: true, basis: "R398" },
      { when: "판매처에서 이미 발송되어 주문이 끝남(TRN-ORD-53·54)", supplierStillStopped: null, basis: "열린 할 일을 닫음" },
    ]);
    expect(guide).toContain("- 판매처에서 이미 발송되어 주문이 끝나면(TRN-ORD-53·54) 열린 할 일을 닫는다.\n");
    for (const task of [resume!, back!]) expect(task.maxOpenPerOrderItem, task.kind).toBe(1);
    expect(contract.serverRules.onePerOrderItem).toBe("열린 원인의 UNIQUE는 클레임마다라 막지 못한다. 서버가 상품주문을 잠그고 확인한다.");
    for (const text of ["**주문에 1건은 서버가 지킨다.**", "상품주문을 잠그고 확인한다"]) expect(guide).toContain(text);
  });
  it("취소가 다시 오면 닫되 멈춘 상태는 남고, 새 취소를 원인으로 다시 만든다", () => {
    expect(resume!.autoCloses[0]).toMatchObject({ when: "같은 상품주문에 취소가 다시 옴", supplierStillStopped: true });
    expect(back!.autoCloses).toEqual([]);
    expect(contract.serverRules.reopened).toContain("새 취소를 원인으로 새 행을 만든다");
    for (const id of ["TRN-ORD-53", "TRN-ORD-54"]) expect(planned.get(id)!.effects).toContain("열린 할 일을 닫음");
    for (const text of ["멈춘 상태는 남는다", "닫힌 행을 되살리지 않고 새 취소를 원인으로 새 행을 만든다", "둘 다 주문에 1건이다"]) expect(guide).toContain(text);
  });
});

describe("할 일이 아닌 한 줄", () => {
  const sent = { ...order, fulfillmentState: "발주전송됨", supplierId: "supplier-1" } satisfies S["OrderItem"];
  const notice = { id: "n1", eventId: "ev1", kind: "seller_action", productId: "p1", productName: "사과", targetType: "order_item", targetId: "order-1", title: "합성 제목", occurredAt: at, dueAt: null, readAt: null, resolvedAt: null, claimEndNotice: "stop_unsent_withdrawn" satisfies S["ClaimEndNotice"] };
  it("까닭 둘을 주문 상세와 알림에 같은 값으로 준다", () => {
    expect(schemas.ClaimEndNotice.enum).toEqual(contract.endNotice.reasons.map((row: { reason: string }) => row.reason));
    for (const row of contract.endNotice.reasons as { reason: S["ClaimEndNotice"]; transitions: string[]; line: string }[]) {
      check("OrderItem", { ...sent, claimEndNotice: row.reason }); check("Notification", { ...notice, claimEndNotice: row.reason });
      expect(guide).toContain(`| \`${row.reason}\` |`); expect(guide).toContain(row.line);
      for (const id of row.transitions) expect(planned.get(id)!.to, id).toBe(row.reason === "stop_unsent_withdrawn" ? "고객철회됨" : "취소거부됨");
      expect(row.transitions.map(id => planned.get(id)!.from)).toEqual(["판매자전달대기", "판매자확인필요"]);
    }
    expect(planned.get("TRN-CAN-35")!.feedback).toContain(contract.endNotice.reasons[1].line);
  });
  it("필드가 없는 옛 응답과 null을 받고, 어긋난 자리는 거부한다", () => {
    const { claimEndNotice: _, ...old } = notice; void _;
    accept("OrderItem", [["옛 서버", sent], ["보일 줄 없음", { ...sent, claimEndNotice: null }], ["다른 상태의 null", { ...order, claimEndNotice: null }]]);
    accept("Notification", [["옛 서버", old], ["보일 줄 없음", { ...notice, claimEndNotice: null }], ["다른 알림", { ...old, kind: "urgent", targetType: "exception", dueAt: at }]]);
    reject("OrderItem", [["발주하기 전", { ...sent, fulfillmentState: "발주대기", claimEndNotice: "stop_unsent_rejected" }], ["송장 받음", { ...sent, fulfillmentState: "송장수령", claimEndNotice: "stop_unsent_rejected" }], ["공급처 없음", { ...sent, supplierId: null, claimEndNotice: "stop_unsent_rejected" }], ["모르는 까닭", { ...sent, claimEndNotice: "collection_unsent" }]]);
    reject("Notification", [["할 일의 기한", { ...notice, dueAt: at }], ["해결됨", { ...notice, resolvedAt: at }], ["할 일이 대상", { ...notice, targetType: "exception" }], ["긴급 알림", { ...notice, kind: "urgent" }], ["모르는 까닭", { ...notice, claimEndNotice: "x" }]]);
    for (const name of ["OrderItem", "Notification"]) expect(schemas[name].required).not.toContain("claimEndNotice");
    expect(contract.endNotice.countedAsTask).toBe(false);
  });
});

describe("공급처에 전할 글을 주는 때", () => {
  type Answer = { claimStates: string[]; enteredBy?: string[]; openTask?: string; status: number; fields?: string };
  const message = contract.manualMessage as { answers: Answer[]; otherwise: number; readOnly: string; markDelivered: string };
  const content = schemas.ClaimManualMessage["x-content-contract"], get = operation("getClaimManualMessage");
  const judge = (state: string, enteredBy?: string, openTask?: string) => message.answers.find(row => row.claimStates.includes(state) && (!row.enteredBy || row.enteredBy.includes(enteredBy!)) && (!row.openTask || row.openTask === openTask)) ?? { status: message.otherwise, fields: undefined };
  it("전하지 않은 채 기한이 지난 취소는 전하기 전과 같은 글을 준다", () => {
    expect(judge("판매자확인필요", "TRN-CAN-27")).toMatchObject({ status: 200, fields: judge("판매자전달대기").fields });
    for (const id of ["TRN-CAN-06", "TRN-CAN-28"]) expect(judge("판매자확인필요", id).status, id).toBe(409);
    // 판매자확인필요로 들어오는 전이는 셋뿐이고 표가 셋을 한 번씩 가른다.
    const entries = [...planned].filter(([, row]) => row.to === "판매자확인필요").map(([id]) => id);
    expect(message.answers.flatMap(row => row.enteredBy ?? []).sort()).toEqual(entries.sort());
    expect(content.overdueWhen).toEqual({ claimState: "판매자확인필요", enteredBy: "TRN-CAN-27", fields: "cancellationFields" });
    expect(planned.get("TRN-CAN-27")!.from).toBe("판매자전달대기");
    for (const text of ["판매자확인필요는 전하지 않은 채 기한이 지나 들어온 때(TRN-CAN-27)에만", "전한 뒤 기한이 지난 때(TRN-CAN-06)와 직접 출고(TRN-CAN-28)는 409", "마지막 상태 전이 사건으로 가린다"]) expect(get.description).toContain(text);
  });
  it("다시 보내 달라는 글은 그 할 일이 열려 있을 때만, 나머지는 409다", () => {
    for (const state of ["고객철회됨", "취소거부됨"]) {
      expect(judge(state, undefined, kinds[0]), state).toMatchObject({ status: 200, fields: "resumeFields" });
      expect(judge(state).status).toBe(409); expect(judge(state, undefined, kinds[1]).status).toBe(409);
    }
    for (const state of ["감지됨", "출고확인중", "판매처처리가능", "출고됨", "취소완료", "출고후취소확인", "거부완료", "처리완료"]) expect(judge(state).status, state).toBe(409);
    for (const row of message.answers.filter(item => item.status === 200)) expect(content[row.fields!], row.fields).toEqual(expect.arrayContaining(["store_name", "order_number", "product", "quantity"]));
    expect(content.resumeFields).toEqual(content.cancellationFields);
    expect(content.excluded).toEqual(["recipient_name", "recipient_contact", "recipient_address", "customer_free_text_reason"]);
    const table = guide.slice(guide.indexOf("### 공급처에 전할 글을 주는 때"), guide.indexOf("### 회수한 물건을 고객에게"));
    for (const row of message.answers) expect(table.split("\n").some(line => row.claimStates.every(state => line.includes(`\`${state}\``)) && line.includes(`| ${row.status}`) && (row.enteredBy ?? []).every(id => line.includes(id)) && line.includes(row.openTask ?? "")), JSON.stringify(row)).toBe(true);
    expect(table).toContain((resume as unknown as { message: { template: string } }).message.template);
  });
  it("읽기만 넓히고 전달함은 그대로다", () => {
    expect(get["x-state-changing"]).toBe(false);
    expect(message.readOnly).toContain("바꾸지 않는다");
    const mark = operation("markClaimManualDelivered");
    expect(mark["x-state-transitions"].map((row: { id: string; from: string }) => [row.id, row.from])).toEqual([["TRN-CAN-24", "판매자전달대기"], ["TRN-RET-18", "판매자회수안내대기"]]);
    expect(message.markDelivered).toContain("(TRN-CAN-47, R416)은 T277-285가 더한다");
  });
});

describe("닫는 요청 둘", () => {
  const writes = [operation("markClaimResumeDelivered"), operation("markClaimItemSentBack")], sibling = operation("markSupplierDidNotShip"), claimWrite = operation("markClaimManualDelivered");
  it("본문 없이 끝난 클레임의 경로와 판으로 부른다", () => {
    expect(contract.writes.operations).toEqual([resume!.closes.operation, back!.closes.operation]);
    for (const row of writes) {
      expect(row.requestBody, row.operationId).toBeUndefined();
      expect(row.parameters).toEqual(claimWrite.parameters);
      for (const screen of ["SCR-01", "SCR-08"]) expect(api["x-screen-operations"][screen]).toContain(row.operationId);
      expect(row["x-contract-availability"]).toContain("비개방");
      expect(row.description).toContain("누른 것을 되돌리는 요청은 없다");
      expect(whole).toContain(`| ${row.operationId} | POST /claims/{claimId}/${row === writes[0] ? "resume-delivered" : "sent-back"} | owner | 없음 | 200:ClaimFollowupResult |`);
    }
  });
  it("권한, 멱등, 오류 응답이 기존 쓰기와 같다", () => {
    for (const row of writes) {
      for (const key of ["security", "tags", "x-idempotency", "x-actor", "x-state-changing"]) expect(row[key], key).toEqual(sibling[key]);
      for (const status of ["400", "401", "403", "404", "412", "428", "429", "503"]) expect(row.responses[status], status).toEqual(sibling.responses[status]);
      expect(row["x-error-codes"]).toEqual(sibling["x-error-codes"]);
      for (const status of ["200", "409"]) expect(row.responses[status].headers["Cache-Control"].schema.const).toBe("no-store");
      expect(row.responses["200"].headers["Idempotency-Replayed"]).toEqual(sibling.responses["200"].headers["Idempotency-Replayed"]);
    }
    expect(contract.writes.checkOrder).toEqual(["authorization", "replay", "reason_409", "revision_412"]);
    expect(guide).toContain("현재 권한 → 같은 요청의 재생 → 닫을 수 없는 사유(409) → 판(412)");
  });
  it("전이는 예외만 옮기고 돌려보내기에는 긴급에서 나가는 전이가 없다", () => {
    const listed = writes.map(row => row["x-state-transitions"].map((item: { id: string }) => item.id));
    expect(listed).toEqual([["TRN-EXC-01", "TRN-EXC-06", "TRN-EXC-09", "TRN-EXC-02"], ["TRN-EXC-01", "TRN-EXC-09", "TRN-EXC-02"]]);
    for (const row of writes) for (const item of row["x-state-transitions"]) expect([item.from, item.to], item.id).toEqual([planned.get(item.id)!.from, planned.get(item.id)!.to]);
    for (const [from, path] of Object.entries(contract.writes.transitions as Record<string, string[]>)) expect(path.reduce((state, id) => { expect(planned.get(id)!.from).toBe(state); return planned.get(id)!.to; }, from)).toBe("해결됨");
  });
  it("이미 누름, 저절로 닫힘, 열린 적 없음을 사유로 가른다", () => {
    const problem = { type: "about:blank", title: "닫을 수 없음", status: 409, code: "INVALID_TRANSITION", traceId: "t", retryable: false }, error = (code: string) => ({ path: "/claimId", code, message: "합성 문구" });
    const { markClaimResumeDelivered: first, markClaimItemSentBack: second } = contract.writes.reasons as Record<string, string[]>;
    expect(first!.filter(code => !second!.includes(code))).toEqual(["FOLLOWUP_AUTO_CLOSED"]);
    accept("ClaimFollowupConflict", [...first!.map(code => [code, { ...problem, errors: [error(code)] }] as Example), ["다른 입력의 같은 키", { ...problem, code: "IDEMPOTENCY_KEY_REUSED" }]]);
    reject("ClaimFollowupConflict", [["사유 없음", problem], ["빈 사유", { ...problem, errors: [] }], ["모르는 사유", { ...problem, errors: [error("CLAIM_OPEN")] }], ["사유 둘", { ...problem, errors: first!.map(error) }], ["다른 자리", { ...problem, errors: [{ ...error(first![0]!), path: "/orderItemId" }] }],
      ["다른 상태", { ...problem, status: 412, errors: [error(first![0]!)] }], ["다른 코드", { ...problem, code: "CLAIM_OPEN", errors: [error(first![0]!)] }]]);
    for (const code of first!) expect(guide).toContain(`\`errors[0].code=${code}\``);
  });
  it("결과에는 ID, 판, 종류, 누른 시각만 있다", () => {
    const result: trade["schemas"]["ClaimFollowupResult"] = { claimId: "c", orderItemId: "o", revision: 3, taskKind: kinds[0], completedAt: at };
    accept("ClaimFollowupResult", [["전달함", result], ["돌려보냈어요", { ...result, taskKind: kinds[1] }]]);
    reject("ClaimFollowupResult", [["시각 없음", { ...result, completedAt: null }], ["Z가 아닌 시각", { ...result, completedAt: "2026-12-24T18:00:00+09:00" }], ["다른 종류", { ...result, taskKind: "claim_check" }], ["받는 사람", { ...result, recipient: {} }], ["문구", { ...result, message: "글" }], ["연락처", { ...result, supplierContact: "0" }]]);
    expect(schemas.ClaimFollowupResult.properties.completedAt.description).toContain("확인 기한을 이 시각부터 센다");
    expect(guide).toContain("\"전달함\"을 누른 `completedAt`부터 센다");
  });
});

describe("교환을 승인한 뒤 정하지 않은 결과", () => {
  const exchange = { ...sendBack, processingAction: "claim_confirmation", target: { ...sendBack.target, kind: "claim", id: "claim-1" }, badgeKind: "exchange_check", claim: { type: "exchange", shipped: true }, detail: { orderNumber: "1", claimId: "claim-1", claimTask: "claim_check", claimState: "재발송대기", replacement: "none" } } as S["HomeTask"];
  it("상태를 바꾸지 않은 채 클레임 확인 필요로 오고, 이미 보냈을 때만 공급처를 함께 준다", () => {
    expect(contract.exchangeCheck).toMatchObject({ claimTask: "claim_check", claimState: "재발송대기", stateUnchanged: true, sellerCloseButton: false });
    expect(contract.exchangeCheck.outcomes).toEqual(["철회", "거부", "반품 전환", "판매처는 교환 완료인데 검증된 송장이 없음"]);
    accept("HomeTask", [["보낸 적 없음", exchange], ["멈춤", set(exchange, { replacement: "stopped" })], ["이미 보냄", set(exchange, { replacement: "shipped", supplier })], ["모름", set(exchange, { replacement: null })]]);
    reject("HomeTask", [["멈췄는데 공급처", set(exchange, { replacement: "stopped", supplier })], ["보냈는데 공급처 자리 없음", set(exchange, { replacement: "shipped" })]]);
    expect(guide).toContain(contract.exchangeCheck.replacement.shipped);
    expect(guide).toContain("**판매자가 닫는 버튼은 없다.** 판매처 값이 교환 승인으로 돌아오면 닫히고");
    expect(planned.get("TRN-ORD-06")!.to).toBe("발주대기");
    expect(planned.get("TRN-RET-07")!.effects).toContain("“클레임 확인 필요”가 있으면 닫고");
  });
});

describe("서버가 지킬 규칙과 켜는 순서", () => {
  it("같은 transaction, 한 번만, 대상, 읽는 서버 먼저를 적는다", () => {
    for (const text of ["클레임을 끝내는 사건과 같은 transaction에서 연다", "다시 읽을 때 또 만들지 않는다", "`exception_targets.order_item_id`에 그 상품주문을 적는다", "홈을 읽는 서버를 먼저 배포한 뒤 여는 서버를 켠다"]) expect(guide).toContain(text);
    const order = contract.enableOrder as string[];
    for (const [before, after] of [["contract", "storage"], ["web", "server_read_home"], ["server_read_home", "server_open_tasks"], ["server_write_actions", "server_open_tasks"]] as const) expect(order.indexOf(before), `${before} → ${after}`).toBeLessThan(order.indexOf(after));
    expect(order.every(name => order.indexOf(name) >= 0)).toBe(true);
  });
  it("저장에 필요한 변경과 맡는 작업을 API.md에도 적는다", () => {
    for (const row of contract.storage.needed as { where: string; owner: string }[]) expect(guide, row.where).toContain(row.owner);
    for (const name of ["read_snapshot_tasks_claim_task_check", "read_snapshot_task_facts_known", "so_confirmation_started_at", "so_confirmation_wait_guard"]) expect(guide).toContain(`\`${name}\``);
  });
});
