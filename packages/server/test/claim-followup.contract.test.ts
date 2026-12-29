import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components } from "../../../apps/web/app/_shell/api.generated.ts";
import type { components as trade } from "../../../apps/web/app/_shell/trade-api.generated.ts";
import { homeTaskPageSchema } from "../../../apps/web/app/_shell/home-api.ts";
import { plannedScenarios as scenarios, plannedTransitions as planned } from "./fixtures/claim-followup-planning.ts";
import { exchangeCheck as exchange, exchangeTrackingInput, followupProduct as product, followupSupplier as supplier, resumeNotice, sendBack } from "./fixtures/claim-followup.ts";
import { taskPage } from "./fixtures/home-filter.ts";
import { schemaErrors, webErrors } from "./fixtures/openapi-schema.ts";
import { order } from "./fixtures/work-read.ts";

// T277-168·T277-285 클레임이 끝난 뒤의 할 일의 계약 시험. 명세 구조만 본다. 서버·DB·화면을 실행하지 않는다.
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
const [resume, back] = contract.tasks as { kind: string; label: string; opens: { transition: string; from: string; to: string; with?: string | null }[]; neverOpens: string[]; closes: { operation: string; button: string }; autoCloses: { when: string }[]; supplier?: string; notifiedBy?: string; maxOpenPerOrderItem: number; recancelEndedAtOnce?: string }[];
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

// 시각은 등록부가 정한 것으로 읽는다. recorded_at은 우리가 저장한 때(적지 않으면 놓인 차례), occurred_at은 사건이 난 때(적지 않으면 저장한 때)다.
type Times = { recorded_at?: number; occurred_at?: number };
const inOrder = <T extends Times>(events: T[], by: string) => events.map((row, index) => { const recorded = row.recorded_at ?? index + 1; return { ...row, recorded_at: recorded, occurred_at: row.occurred_at ?? recorded }; }).sort((a, b) => a[by as "recorded_at"] - b[by as "recorded_at"]);
const plain = guide.replaceAll("`", "");
const orderSentence = "사건의 순서와 revoked_at 비교는 recorded_at으로 하고 occurred_at은 쓰지 않는다. occurred_at은 판매처가 준 지난 시각일 수 있다.";

describe("공급처가 멈춘 상태", () => {
  type Event = Times & { id: string; run?: number; task?: string };
  /** 그 발주서를 올린 거래 연결. 파일로 전했으면 null이다. */
  type Link = { posted_at: number; revoked_at: number | null } | null;
  type AppWhen = { row: string; linkState: string[]; pastEvent: { clock: "recorded_at"; atOrAfter: "posted_at"; before: "revoked_at"; neverUse: string } };
  const appWhen = contract.notifyPath.appWhen as AppWhen;
  /** 지금 앱이 알릴 수 있는 발주인가. */
  const appNow = (link: Link) => link !== null && appWhen.linkState.includes(link.revoked_at === null ? "활성" : "회수됨");
  /** 지난 사건 때 앱이 알렸는가. */
  const appThen = (event: Required<Times>, link: Link) => { const { clock, atOrAfter, before } = appWhen.pastEvent; return link !== null && event[clock] >= link[atOrAfter] && (link[before] === null || event[clock] < link[before]); };
  type Scope = { unit: string; startsAfter: string; pick: string; sameRunOnly: boolean; notNewLine: string[] };
  const rule = contract.supplierStopped as { stoppedBy: string[]; releasedBy: { by: string; transitions: string[]; exceptionKind?: string; onlyWhen?: string }[]; notReleasedBy: string[]; withinRun: string; withinRunEvents: Scope; orderBy: string; rule: string; judgedBefore: string };
  // 공급처에 전한 지금 발주 줄의 사건만 남긴다. 아직 전하지 않았으면 볼 사건이 없다. run은 이행(1은 원래 주문, 2는 교환 재발송)이다.
  const currentLine = <T extends Event>(events: T[], scope = rule.withinRunEvents) => {
    const run = events.at(-1)?.run ?? 1, seen = scope.sameRunOnly ? events.filter(row => (row.run ?? 1) === run) : events;
    const match = (row: Event) => row.id === scope.startsAfter, start = scope.pick === "last" ? seen.findLastIndex(match) : seen.findIndex(match);
    return start < 0 ? [] : seen.slice(start + 1);
  };
  // 등록부의 규칙을 그대로 계산한다. 앱이 알렸는지는 올린 연결, 끊긴 시각, 사건의 시각으로 계산한다.
  const releases = (event: Event & Required<Times>, link: Link) => rule.releasedBy.some(row => row.transitions.includes(event.id) && (!row.exceptionKind || row.exceptionKind === event.task) && (row.onlyWhen !== "notifyPath가 app" || appThen(event, link)));
  const stopped = (all: Event[], link: Link = null) => { const events = currentLine(inOrder(all, rule.orderBy)); return events.findLastIndex(row => rule.stoppedBy.includes(row.id)) > events.findLastIndex(row => releases(row, link)); };
  const lifted = { id: "TRN-EXC-02", task: kinds[0] }, autoClosed = { id: "TRN-EXC-04", task: kinds[0] };
  const e = (id: string, run = 1): Event => ({ id, run }), sent = e("TRN-ORD-08"), resent = e("TRN-ORD-08", 2);
  // 사건의 recorded_at은 발주 전송이 1이고 그 뒤로 2, 3, 4다.
  const live: Link = { posted_at: 1, revoked_at: null }, cut = (revoked_at: number): Link => ({ posted_at: 1, revoked_at });
  const cases: [string, Event[], boolean, Link?][] = [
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
    ["기한이 지난 뒤 전달함(SCN-CAN-46)", [e("TRN-CAN-23"), e("TRN-CAN-27"), e("TRN-CAN-47")], true],
    ["앱이 중지를 요청하고 답이 없음(SCN-CAN-47)", [e("TRN-CAN-03")], true],
    ["판매처에서 이미 취소된 주문에 앱이 중지를 요청함", [e("TRN-CAN-20")], true],
    ["앱이 철회를 알림", [e("TRN-CAN-03"), e("TRN-ORD-30")], false, live],
    ["앱이 재개를 알림", [e("TRN-CAN-03"), e("TRN-ORD-29")], false, live],
    ["앱이 철회를 알린 뒤 연결이 끊기고 취소가 다시 와 전하지 않음", [e("TRN-CAN-03"), e("TRN-ORD-30"), e("TRN-CAN-23")], false, cut(3.5)],
    ["연결이 끊긴 뒤 철회를 읽음", [e("TRN-CAN-03"), e("TRN-ORD-30")], true, cut(2.5)],
    ["판매처에서 철회한 뒤 연결이 끊기고 그다음에 읽어 저장함, 취소가 다시 와 바로 철회됨(R427 가)", [e("TRN-CAN-03"), { ...e("TRN-ORD-30"), occurred_at: 2.2 }, autoClosed, { ...e("TRN-CAN-17"), occurred_at: 4.5 }], true, cut(2.5)],
    ["파일로 전하고 멈춘 뒤 나중에 연결로 다시 보냄: 올리기 전의 철회", [e("TRN-CAN-24"), e("TRN-ORD-30"), e("TRN-CAN-23")], true, { posted_at: 3.5, revoked_at: null }],
    ["올린 때와 같은 때의 사건은 올린 뒤로 봄", [e("TRN-CAN-03"), e("TRN-ORD-30")], false, { posted_at: 3, revoked_at: null }],
    ["판매자가 알릴 발주는 이행만 되돌아가고 멈춤이 남음", [e("TRN-CAN-24"), e("TRN-ORD-30")], true],
    ["송장이 들어옴(10)", [e("TRN-CAN-24"), e("TRN-ORD-30"), e("TRN-ORD-10")], false],
    ["중지 요청 중에 송장이 들어옴(15)", [e("TRN-CAN-24"), e("TRN-ORD-15")], false],
    ["판매처에서 이미 발송됨(53)", [e("TRN-CAN-24"), e("TRN-ORD-30"), e("TRN-ORD-53")], false],
    ["품절로 답함: 멈춤은 남음", [e("TRN-CAN-24"), e("TRN-ORD-30"), e("TRN-ORD-16")], true],
    ["품절을 보낼 수 있어요로 고침(R425)", [e("TRN-CAN-24"), e("TRN-ORD-30"), e("TRN-ORD-16"), e("TRN-ORD-40")], false],
    ["고친 뒤 취소가 새로 와 전하지 않음(R425)", [e("TRN-CAN-24"), e("TRN-ORD-30"), e("TRN-ORD-16"), e("TRN-ORD-40"), e("TRN-CAN-23")], false],
    ["고친 뒤 취소가 새로 와 중지를 전함(R425)", [e("TRN-CAN-24"), e("TRN-ORD-30"), e("TRN-ORD-16"), e("TRN-ORD-40"), e("TRN-CAN-23"), e("TRN-CAN-24")], true],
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
  it("저장된 사건만으로 기획과 같게 갈린다", () => { for (const [label, events, expected, link] of cases) expect(stopped([sent, ...events], link), label).toBe(expected); });
  it("순서와 앱이 알렸는지는 저장한 시각으로 정하고 판매처가 준 시각을 쓰지 않는다", () => {
    expect(rule.orderBy).toBe("recorded_at");
    expect(appWhen).toEqual({ row: "trade_link_batches", linkState: ["활성"], pastEvent: { clock: "recorded_at", atOrAfter: "posted_at", before: "revoked_at", neverUse: "occurred_at" } });
    const past = "지난 사건 때 앱이 알렸는지는 그 사건의 recorded_at이 그 발주서를 그 연결로 올린 posted_at과 같거나 뒤이고 그 연결의 revoked_at보다 앞인지로 안다. 파일로 전한 차수를 나중에 연결로 다시 보냈으면 posted_at 앞의 사건은 앱이 알린 것이 아니다.";
    const now = "그 발주서의 trade_link_batches 행이 있고 그 행이 가리키는 trade_links.state가 활성이면 앱이다. 행이 없거나 회수됐으면 판매자다.";
    expect(contract.notifyPath.storedAs).toBe(`${now} 새 열을 만들지 않는다. 이 표가 생기기 전(T277-144)에는 연결로 올린 발주가 없으므로 모두 판매자다. 공급처 카드의 지금 연결로 가리지 않는다. ${past} ${orderSentence}`);
    expect(plain).toContain(`- ${past}\n- ${orderSentence} 멈춘 상태, 아직 돌려보내지 않은 물건, 앞 물건의 한 줄도 같다.`);
    expect(rule.rule.endsWith(orderSentence)).toBe(true);
    expect(plain).toContain("푸는 사건이 없으면 멈추는 사건이 하나라도 있으면 멈춘 상태다. 순서는 recorded_at이다.");
  });
  it("할 일을 열지는 취소를 끝내는 사건 바로 앞까지로 정한다", () => {
    // 끝내는 사건과 함께 저장되는 TRN-ORD-30을 넣으면 앱이 방금 푼 것까지 세어 답이 달라진다.
    expect([stopped([sent, e("TRN-CAN-03")], live), stopped([sent, e("TRN-CAN-03"), e("TRN-ORD-30")], live)]).toEqual([true, false]);
    expect(rule.judgedBefore).toBe("할 일을 열지는 취소를 끝내는 사건 바로 앞까지로 정한다. TRN-ORD-29·30은 앱이 알릴 때만 푼 것이다. 판매자가 알려야 하는 발주에서는 이행만 되돌린 것이라 멈춘 상태가 남는다.");
    expect(guide).toContain("- 할 일을 열지는 취소를 끝내는 사건 **바로 앞까지**로 정한다. 판매자가 알려야 하는 발주의 TRN-ORD-29·30은 이행만 되돌린 것이라 멈춘 상태가 남는다.\n");
  });
  it("연결 끊기와 겹쳐도 앱과 할 일 가운데 하나만 하고, 견주는 시각은 연결을 잠근 뒤에 적는다", () => {
    const race = "앱이 알릴지는 취소를 끝내는 transaction에서 그 발주서의 연결을 잠그고 정한다.", both = "둘 다 하거나 둘 다 빠뜨리지 않는다. 사건의 recorded_at과 연결의 posted_at·revoked_at은 그 연결을 잠근 뒤의 clock_timestamp()로 적는다. now()는 transaction이 시작한 때라 잠금을 기다린 쪽의 앞뒤가 뒤집힌다.";
    expect(contract.serverRules.connectionRace).toBe(`${race} 연결 끊기가 먼저면 할 일을 열고, 나중이면 앱이 알린다. ${both}`);
    expect(plain).toContain(`${race} 끊기가 먼저면 할 일을 열고 나중이면 앱이 알린다. ${both}\n`);
    // 끊기가 먼저 저장됐으면 할 일, 나중이면 앱이다. 어느 때나 하나다.
    for (const revoked_at of [2.5, 3.5]) { const appTold = appThen({ recorded_at: 3, occurred_at: 2.2 }, cut(revoked_at)); expect([appTold, stopped([sent, e("TRN-CAN-03"), { ...e("TRN-ORD-30"), occurred_at: 2.2 }], cut(revoked_at))], `${revoked_at}`).toEqual(revoked_at < 3 ? [false, true] : [true, false]); }
  });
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
  it("알리는 쪽은 지금 연결이 아니라 발주를 전한 길로 가르고, 멈춘 채 끝날 때 판매자 쪽만 할 일을 연다", () => {
    const path = contract.notifyPath as { cases: { posted: string; now: string; by: string; reasonLine?: boolean }[]; transitions: Record<string, Record<string, string[]>>; reasonLine: { line: string; claimTasks: string[] } };
    const by = (posted: string, now: string) => path.cases.find(row => row.posted === posted && row.now === now)!.by;
    expect(path.cases.map(row => [row.posted, row.now, row.by, row.reasonLine ?? false])).toEqual([["live_connection", "connected", "app", false], ["live_connection", "disconnected", "seller", false], ["revoked_connection", "reconnected", "seller", true], ["file", "connected", "seller", true], ["file", "unregistered", "seller", false]]);
    // 표의 답은 저장된 행으로 계산한 답과 같아야 한다. 새로 생긴 연결은 이 발주서를 올린 연결이 아니라 계산에 들어오지 않는다.
    const stored: Record<string, (now: string) => Link> = { live_connection: now => now === "disconnected" ? cut(9) : live, revoked_connection: () => cut(9), file: () => null };
    for (const row of path.cases) expect(appNow(stored[row.posted]!(row.now)) ? "app" : "seller", `${row.posted} ${row.now}`).toBe(row.by);
    const opens = (events: Event[], posted: string, now: string) => resume!.notifiedBy === by(posted, now) && stopped([sent, ...events]);
    expect(opens([e("TRN-CAN-03")], "live_connection", "disconnected"), "SCN-CAN-47 끊김").toBe(true);
    expect(opens([e("TRN-CAN-03")], "live_connection", "connected"), "SCN-CAN-47 살아 있음").toBe(false);
    expect(opens([e("TRN-CAN-23"), e("TRN-CAN-24")], "file", "connected"), "SCN-CAN-48").toBe(true);
    expect(opens([e("TRN-CAN-23")], "file", "connected"), "전하지 않음").toBe(false);
    for (const id of [...path.transitions.app!.stop!, ...path.transitions.app!.collection!].filter(id => id !== "TRN-CAN-20")) expect(planned.get(id)!.condition, id).toContain("살아 있는 거래 연결로 올린 공급처");
    for (const id of path.transitions.app!.stop!) expect(rule.stoppedBy, id).toContain(id);
    expect(path.transitions.app!.resume).toEqual(rule.releasedBy.find(row => row.by === "app")!.transitions);
    expect(path.transitions.seller).toEqual({ stop: ["TRN-CAN-23"], resume: [kinds[0]], collection: ["TRN-RET-17"] });
    expect(scenarios.get("SCN-CAN-48")!.expected[0]).toContain("연결로 보낸 발주가 아니라 앱으로 알릴 수 없다는 한 줄");
    expect(path.reasonLine.claimTasks).toEqual(["cancel_before_shipping", kinds[0], "collection_notice"]);
    for (const text of [path.reasonLine.line, "지금 연결됐는지가 아니라 그 발주를 전한 길로 정한다", "공급처 카드의 지금 연결로 가리지 않는다", "| 파일로 직접 전함 | 그 뒤 연결됨 | 판매자 | 보임(true) |", "| 끊긴 옛 연결로 올림 | 새로 연결됨 | 판매자 | 보임(true) |"]) expect(guide).toContain(text);
  });
  it("기획의 시나리오를 그대로 따라가면 적힌 결과가 나온다", () => {
    for (const [id, expected] of [["SCN-CAN-46", true], ["SCN-CAN-47", true], ["SCN-CAN-48", true]] as const) {
      const { steps, expectedState } = scenarios.get(id)!, last = steps.at(-1)!;
      expect(planned.get(last)!.to, id).toBe(expectedState);
      expect(resume!.opens.map(row => row.transition), id).toContain(last);
      expect(stopped([sent, ...steps.slice(0, -1).map(step => e(step))]), id).toBe(expected);
    }
    const back20 = scenarios.get("SCN-RET-20")!.steps;
    expect(back!.opens.map(row => row.transition)).toContain(back20.at(-1));
    // R425를 옮긴 글이다. 멈춘 상태와 앞 물건의 계산은 아래와 위의 사례가 본다.
    expect(planned.get("TRN-ORD-40")!.effects).toContain("출고 중지로 멈춘 상태였으면 풀린 것으로 보고 “다시 보내 달라고 알리기”를 다시 열지 않음");
    for (const text of ["새 반품의 물건이 도착하면 앞 물건이 아직 있을 수 있다는 한 줄이 사라진다", "금지: 처리완료로 끝난 교환의 원래 물건을 고객에게 돌려보내라고 안내함"]) expect(scenarios.get("SCN-RET-20")!.expected).toContain(text);
  });
  it("클레임 상태로는 가를 수 없다는 근거와 푸는 것을 적는다", () => {
    expect(rule.stoppedBy).toEqual(["TRN-CAN-03", "TRN-CAN-20", "TRN-CAN-24", "TRN-CAN-47", "TRN-CAN-07"]);
    expect(rule.releasedBy.map(row => [row.by, row.transitions])).toEqual([["seller", ["TRN-EXC-02"]], ["app", ["TRN-ORD-29", "TRN-ORD-30"]], ["tracking", ["TRN-ORD-10", "TRN-ORD-11", "TRN-ORD-15", "TRN-ORD-41"]], ["marketplace", ["TRN-ORD-53", "TRN-ORD-54", "TRN-ORD-56", "TRN-ORD-57"]], ["supplier", ["TRN-ORD-40"]]]);
    for (const row of rule.releasedBy) { const to = { seller: "해결됨", app: "발주전송됨", tracking: "송장수령", marketplace: "발송처리완료", supplier: "공급사확인" }[row.by]; for (const id of row.transitions) expect(planned.get(id)!.to, id).toBe(to); }
    for (const text of ["앱이 출고 중지 요청을 전한 것(TRN-CAN-03·20)", "| 송장이 들어옴 | TRN-ORD-10·11·15·41 |", "| 판매처에서 이미 발송됨 | TRN-ORD-53·54·56·57 |", "할 일을 다시 열지 않는다(R425) | TRN-ORD-40 |", "**앱이 알리는 발주일 때만**"]) expect(guide).toContain(text);
    expect(planned.get("TRN-CAN-06")!.to).toBe(planned.get("TRN-CAN-27")!.to);
    expect(rule.notReleasedBy).toEqual([...planned].filter(([id, row]) => id.startsWith("TRN-EXC") && row.to === "자동해소됨").map(([id]) => id).sort());
    expect(rule.notReleasedBy).toHaveLength(4);
    expect(guide).toContain(`저절로 닫힌 것(${rule.notReleasedBy.map((id, index) => index ? id.replace("TRN-EXC-", "") : id).join("·")})은 푼 것이 아니다`);
    for (const text of ["저장된 사건으로 정하고 새 열을 만들지 않는다", "클레임 상태만 보고 가리지 않는다"]) expect(guide).toContain(text);
    for (const text of ["(TRN-CAN-27·07, SCN-CAN-44) | 예 | 할 일 1건", "(TRN-CAN-35·37) | 아니요 | 할 일 없이 한 줄", "(TRN-CAN-27 뒤 30·36) | 아니요 | 할 일 없이 한 줄", "(SCN-CAN-45) | 예 | 할 일을 다시 만듦"]) expect(guide).toContain(text);
  });
  it("여는 전이는 기획이 이 할 일을 적은 전이와 같고 철회와 거부를 함께 담는다", () => {
    // 다시 온 취소가 감지됨에서 바로 끝나는 둘은 이행이 움직이지 않는다(R417 2번, R421). 빼면 멈춘 물건이 끝내 나가지 않는다.
    const direct = ["TRN-CAN-17", "TRN-CAN-32"], worded = [...planned].filter(([, row]) => row.effects.includes("“다시 보내 달라고 알리기” 할 일")).map(([id]) => id);
    expect(resume!.opens.map(row => row.transition)).toEqual(worded.sort());
    expect(planned.get("TRN-CAN-32")!.condition).toContain("멈춘 상태로 남은 주문에 다시 온 취소가 출고 중지를 묻기 전에 거부됨");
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
    expect(resume!.notifiedBy).toBe("seller"); expect(resume!.supplier).toBeUndefined();
    expect(resume!.neverOpens).toEqual(["지금 살아 있는 거래 연결로 올린 발주", "자체 출고", "멈춘 상태가 아님", "판매처에서 이미 발송되어 끝난 주문(TRN-ORD-53·54·56·57)", "발주하기 전 주문", "공급처가 품절로 답한 주문"]);
    const line = guide.split("\n").find(row => row.startsWith("- **열지 않는 때.** 지금 살아 있는 거래 연결로 올린 발주(앱이 알림)"))!;
    for (const text of [ "직접 출고", "발주하기 전 주문", "멈춘 상태가 아닌 주문", "판매처에서 이미 발송되어 끝난 주문(TRN-ORD-53·54·56·57)", "공급처가 품절로 답한 주문"]) expect(line).toContain(text);
    for (const id of ["TRN-ORD-56", "TRN-ORD-57"]) { expect(planned.get(id)!.effects, id).toContain("출고 재개를 요청하지 않음"); expect(resume!.opens.map(row => row.with), id).not.toContain(id); }
  });
  it("송장, 발송, 품절 답이면 저절로 닫고, 주문에 1건만 둔다", () => {
    expect(resume!.autoCloses).toEqual([
      { when: "같은 상품주문에 취소가 다시 옴", supplierStillStopped: true, basis: "R398" },
      { when: "송장이 들어옴(TRN-ORD-10·11)", supplierStillStopped: false, basis: "R418" },
      { when: "판매처에서 이미 발송되어 주문이 끝남(TRN-ORD-53·54)", supplierStillStopped: false, basis: "R418" },
      { when: "그 공급처가 품절로 답함(TRN-ORD-16·17)", supplierStillStopped: true, basis: "R418", remains: "품절 할 일만" },
    ]);
    expect(scenarios.get("SCN-CAN-46")!.expected[2]).toContain("송장을 넣거나 공급처가 품절이라고 답하면 저절로 닫히고");
    // 닫힌 뒤 멈춘 상태가 남는지는 멈춘 상태의 규칙이 낸 답과 같아야 한다.
    for (const row of resume!.autoCloses as { when: string; supplierStillStopped: boolean }[]) for (const id of row.when.match(/TRN-ORD-\d+/g) ?? []) expect(stopped([sent, e("TRN-CAN-24"), e("TRN-ORD-30"), autoClosed, e(id)]), id).toBe(row.supplierStillStopped);
    for (const text of ["**송장이 들어오면**(TRN-ORD-10·11) 저절로 닫고 멈춘 상태도 풀린다(R418)", "(TRN-ORD-53·54) 저절로 닫고 멈춘 상태도 풀린다", "(TRN-ORD-16·17) 저절로 닫고 품절 할 일만 남긴다(R418)", "**닫는 사건과 같은 transaction에서 닫는다.**", "**연결 끊기와 겹쳐도 하나만 한다.**"]) expect(guide).toContain(text);
    for (const task of [resume!, back!]) expect(task.maxOpenPerOrderItem, task.kind).toBe(1);
    expect(contract.serverRules.onePerOrderItem).toBe("열린 원인의 UNIQUE는 클레임마다라 막지 못한다. 서버가 상품주문을 잠그고 확인한다.");
    for (const text of ["**주문에 1건은 서버가 지킨다.**", "상품주문을 잠그고 확인한다"]) expect(guide).toContain(text);
  });
  it("취소가 다시 오면 닫되 멈춘 상태는 남고, 새 취소를 원인으로 다시 만든다", () => {
    expect(resume!.autoCloses[0]).toMatchObject({ when: "같은 상품주문에 취소가 다시 옴", supplierStillStopped: true });
    expect(back!.autoCloses).toEqual([{ when: "같은 상품주문에 반품이나 교환이 다시 들어옴", itemStillHeld: true, basis: "R421" }]);
    expect(contract.serverRules.reopened).toContain("새 취소를 원인으로 새 행을 만든다");
    for (const id of ["TRN-ORD-53", "TRN-ORD-54"]) expect(planned.get(id)!.effects).toContain("열린 할 일을 닫음");
    for (const text of ["멈춘 상태는 남는다", "닫힌 행을 되살리지 않고 새 취소를 원인으로 새 행을 만든다", "둘 다 주문에 1건이다"]) expect(guide).toContain(text);
  });
});

describe("아직 돌려보내지 않은 물건", () => {
  type Event = Times & { id: string; claim: number; type?: "return" | "exchange"; task?: string };
  const rule = (back as unknown as { itemHeld: { heldBy: string[]; releasedBy: { transitions: string[]; exceptionKind?: string }[]; orderBy: string; rule: string } }).itemHeld;
  const held = (all: Event[]) => { const events = inOrder(all, rule.orderBy); return events.findLastIndex(row => rule.heldBy.includes(row.id)) > events.findLastIndex(row => rule.releasedBy.some(item => item.transitions.includes(row.id) && (!item.exceptionKind || item.exceptionKind === row.task))); };
  // 새 클레임(가장 큰 번호)이 열려 있을 때 앞 물건의 줄을 보이는지. 새 클레임의 도착·검수 기록이 있으면 보이지 않는다.
  const prior = (events: Event[], now: number) => !events.some(row => row.claim === now && rule.heldBy.includes(row.id)) && held(events) ? events.findLast(row => rule.heldBy.includes(row.id))!.type ?? "return" : null;
  const e = (id: string, claim = 1, type: Event["type"] = "return"): Event => ({ id, claim, type }), done = { id: "TRN-EXC-02", claim: 1, task: kinds[1] }, closed = { id: "TRN-EXC-04", claim: 1, task: kinds[1] };
  const first = [e("TRN-RET-01"), e("TRN-RET-02"), e("TRN-RET-24")];
  const cases: [string, Event[], boolean, string | null][] = [
    ["도착한 앞 반품이 철회되고 다시 들어옴(SCN-RET-20)", [...first, closed, e("TRN-RET-01", 2)], true, "return"],
    ["저절로 닫힌 것이 두 번 이어짐", [...first, closed, e("TRN-RET-15", 2), { ...closed, claim: 2 }, e("TRN-RET-17", 3)], true, "return"],
    ["돌려보냈어요를 누른 뒤 다시 들어옴", [...first, done, e("TRN-RET-01", 2)], false, null],
    ["누른 뒤 새 반품이 도착함", [...first, done, e("TRN-RET-01", 2), e("TRN-RET-02", 2)], true, null],
    ["누르지 않은 채 새 반품도 도착함", [...first, closed, e("TRN-RET-01", 2), e("TRN-RET-02", 2)], true, null],
    ["앞 물건이 교환으로 온 것", [e("TRN-RET-17", 1, "exchange"), e("TRN-RET-19", 1, "exchange"), e("TRN-RET-25", 1, "exchange"), closed, e("TRN-RET-01", 2)], true, "exchange"],
    ["앞 교환이 처리완료로 끝남(R425)", [e("TRN-RET-02", 1, "exchange"), e("TRN-RET-03", 1, "exchange"), e("TRN-RET-07", 1, "exchange"), e("TRN-RET-01", 2)], false, null],
    ["처리완료보다 앞의 클레임도 보지 않음(R425)", [...first, closed, e("TRN-RET-02", 2), e("TRN-RET-05", 2), e("TRN-RET-01", 3)], false, null],
    ["검수를 적은 뒤 그보다 앞선 판매처 시각의 처리완료를 저장함(R427 나)", [e("TRN-RET-01"), e("TRN-RET-02"), e("TRN-RET-03"), { ...e("TRN-RET-05"), occurred_at: 1.5 }, e("TRN-RET-17", 2)], false, null],
    ["앞 반품이 도착하지 않음", [e("TRN-RET-01"), e("TRN-RET-16"), e("TRN-RET-17", 2)], false, null],
    ["다른 할 일의 해결은 돌려보낸 것이 아님", [...first, { ...done, task: "claim_check" }, e("TRN-RET-01", 2)], true, "return"],
  ];
  it("앞 클레임까지 보아 다시 열고, 처리완료와 돌려보냈어요 앞은 보지 않는다", () => {
    for (const [label, events, expected] of cases) expect(held(events), label).toBe(expected);
    expect(rule.orderBy).toBe("recorded_at");
    expect(rule.rule.endsWith("사건의 순서는 recorded_at으로 하고 occurred_at은 쓰지 않는다. occurred_at은 판매처가 준 지난 시각일 수 있다.")).toBe(true);
    expect(plain).toContain("지금 끝난 클레임과 앞 클레임을 함께 본다. 순서는 recorded_at이다.");
    for (const id of ["TRN-RET-05", "TRN-RET-07"]) expect(planned.get(id)!.to, id).toBe("처리완료");
    for (const id of ["TRN-RET-15", "TRN-RET-16", "TRN-RET-23"]) expect(planned.get(id)!.effects, id).toContain("앞 클레임으로 받은 물건을 아직 돌려보냈다고 표시하지 않았으면");
    expect(back!.opens.map(row => row.transition)).toEqual(["TRN-RET-09", "TRN-RET-15", "TRN-RET-16", "TRN-RET-23", "TRN-RET-24", "TRN-RET-25"]);
    expect(rule.heldBy).toEqual(["TRN-RET-02", "TRN-RET-03", "TRN-RET-19", "TRN-RET-20"]);
    for (const text of ["(TRN-RET-15·16·23·24·25)", "그 클레임과 그보다 앞의 기록은 보지 않는다(R425)", "**앞 기록을 이어받지 않는다.**", "저절로 닫힌 것은 돌려보낸 것이 아니므로"]) expect(guide).toContain(text);
    expect((back as unknown as { noCarryOver: string }).noCarryOver).toContain("이어받지 않는다");
  });
  it("앞 물건의 한 줄은 새 클레임에 도착이나 검수 기록이 생기기 전까지이고 앞 클레임의 종류를 준다", () => {
    for (const [label, events, , expected] of cases) expect(prior(events, events.at(-1)!.claim), label).toBe(expected);
    const line = contract.priorReturn as { claimTasks: string[]; countedAsTask: boolean; until: { rule: string }; lines: Record<string, Record<string, string>> };
    expect([line.claimTasks, line.countedAsTask]).toEqual([["collection_notice", "collection_delayed"], false]);
    expect(line.until.rule).toBe("새 클레임이 끝나거나 그 클레임에 도착이나 검수 기록이 생길 때까지. 주문 상세와 회수 안내·회수 지연의 상세가 같다");
    expect(guide).toContain("- 새 클레임이 끝나거나 그 클레임에 도착이나 검수 기록이 생기면 null이다(R425). 주문 상세와 회수 안내, 회수 지연이 같다.\n");
    for (const type of schemas.PriorReturn.properties.claimType.enum) for (const who of ["supplier", "selfShip"]) expect(guide).toContain(line.lines[who]![type]);
  });
  it("앞 물건의 값은 회수 안내와 회수 지연, 주문에만 있고 종류와 공급처만 담는다", () => {
    accept("PriorReturn", [["공급처", { claimType: "return", supplier }], ["직접 출고", { claimType: "exchange" }]]);
    reject("PriorReturn", [["종류 없음", { supplier }], ["취소", { claimType: "cancel" }], ["공급처를 모름", { claimType: "return", supplier: null }], ["받은 시각", { claimType: "return", receivedAt: at }]]);
    const row = { ...order, claimIds: ["c1", "c2"], priorReturn: { claimType: "return", supplier } };
    accept("OrderItem", [["앞 물건", row], ["보일 줄 없음", { ...row, claimIds: [], priorReturn: null }], ["옛 서버", { ...row, priorReturn: undefined }]]);
    reject("OrderItem", [["클레임이 하나뿐", { ...row, claimIds: ["c1"] }]]);
    expect(schemas.OrderItem.required).not.toContain("priorReturn");
    const collect = (task: string, detail: object) => { const { recipientMasked: _, ...rest } = sendBack.detail!; void _; return { ...sendBack, processingAction: "claim_confirmation", detail: { ...rest, claimTask: task, claimState: null, ...detail } }; };
    for (const task of contract.priorReturn.claimTasks as string[]) for (const value of [null, { claimType: "return", supplier }]) expect(only(collect(task, { priorReturn: value })), task).toEqual([]);
    for (const task of ["claim_check", "cancel_before_shipping"]) expect(only(collect(task, { priorReturn: null })), task).not.toEqual([]);
    reject("HomeTask", [["돌려보내기", set(sendBack, { priorReturn: null })], ["다시 보내 달라고 알리기", set(resumeNotice, { priorReturn: null })]]);
  });
  // 이 할 일들의 나머지 조건은 task-detail 시험이 본다. 여기서는 T277-168·285·289가 더한 조건만 견준다.
  const extra = ajv.compile({ $id: "https://sellerorder.invalid/followup-guards", allOf: schemas.HomeTask.allOf.filter((row: Record<string, unknown>) => row["x-claim-followup-guard"]) });
  const only = (value: unknown) => extra(JSON.parse(JSON.stringify(value))) ? [] : extra.errors!.map(row => row.schemaPath);
  it("앱으로 알릴 수 없는 까닭은 알리는 할 일 셋과 송장 확인에만 있고, 있으면 공급처도 있다(송장 확인은 app-dispatch-only 시험)", () => {
    accept("HomeTask", [true, false, null].map(value => [`${value}`, set(resumeNotice, { sentOutsideConnection: value })]));
    reject("HomeTask", [["자리 없음", set(resumeNotice, { sentOutsideConnection: undefined })], ["글자", set(resumeNotice, { sentOutsideConnection: "true" })], ["공급처를 모르는데 까닭", set(resumeNotice, { sentOutsideConnection: true, supplier: null })], ["돌려보내기", set(sendBack, { sentOutsideConnection: false })]]);
    const stop = (detail: object) => ({ ...resumeNotice, processingAction: "claim_confirmation", badgeKind: "cancel_block", detail: { claimTask: "cancel_before_shipping", supplier, ...detail } });
    for (const task of ["cancel_before_shipping", "collection_notice"]) expect(only(stop({ claimTask: task, sentOutsideConnection: true })), task).toEqual([]);
    expect(only(stop({})), "옛 서버").toEqual([]);
    for (const state of ["before_order", "self_ship"]) expect(only(stop({ sentOutsideConnection: true, supplierAnswer: { state } })), state).not.toEqual([]);
    expect(only(stop({ claimTask: "collection_delayed", sentOutsideConnection: false }))).not.toEqual([]);
  });
  it("돌려보내기의 받는 사람 글은 가져오지 않음, 가림 순서로 하나만 고른다", () => {
    const task = back as unknown as Record<string, { line: string; position: string; [key: string]: unknown }> & { recipientLineOrder: { lines: string[] } };
    const applies: Record<string, (order: { notCollected?: boolean }, masked: boolean | null) => boolean> = { recipientNotCollected: row => row.notCollected === true, recipient: (_, masked) => masked === true };
    const line = (row: { notCollected?: boolean }, masked: boolean | null) => { const key = task.recipientLineOrder.lines.find(name => applies[name]!(row, masked)); return key ? task[key]!.line : null; };
    const missing = "이미 발송된 주문이라 받는 사람 정보를 가져오지 않았어요. 주소는 판매처에서 확인해 주세요", hidden = "받는 사람 정보를 가렸어요. 주소는 판매처에서 확인해 주세요";
    expect([line({ notCollected: true }, false), line({ notCollected: true }, true), line({}, true), line({}, false), line({}, null)]).toEqual([missing, missing, hidden, null, null]);
    expect(task.recipientNotCollected).toMatchObject({ position: task.recipient!.position, recipientMasked: false, selfShip: "같음" });
    // 30일이 지나 수취인가림이 되어도 화면이 읽는 주문은 가져오지 않았다고 말하고 가렸다고 말하지 않는다.
    const empty = { masked: false, name: null, phone: null, phoneKind: null, postalCode: null, address1: null, address2: null, maskAt: null, notCollected: true };
    accept("RecipientView", [["가져오지 않음", empty]]); reject("RecipientView", [["가져오지 않고 가림", { ...empty, masked: true }]]);
    expect(schemas.HomeTaskDetail.properties.recipientMasked.description).toContain(missing);
    for (const text of [`| 1 | \`getOrder\`(\`target.id\`)의 \`recipient.notCollected=true\` | ${missing} |`, `| 2 | \`detail.recipientMasked=true\` | ${hidden} |`, "직접 출고한 상품도 같다", "30일이 지나 이행이 `수취인가림`이 되어도 1번 글이다"]) expect(guide).toContain(text);
  });
  it("직접 출고면 공급처 필드가 없는 것으로 가리고 문구가 두 문서에 같다", () => {
    const lines = (back as unknown as { lines: Record<string, { summary: Record<string, string>; detail: Record<string, string>; labels: string[] }> }).lines;
    expect([lines.supplier!.labels, lines.selfShip!.labels]).toEqual([["주문번호", "공급처", "연락처"], ["주문번호"]]);
    for (const row of [lines.supplier!, lines.selfShip!]) { expect(guide).toContain(row.summary.고객철회됨); expect(guide).toContain(row.detail.고객철회됨); expect(row.summary.거부완료).toBe(row.summary.고객철회됨!.replace("고객이 철회했어요", "판매처에서 거부됐어요")); expect(row.detail.거부완료).toBe(row.detail.고객철회됨!.replace("고객이 철회했어요", "판매처에서 거부됐어요")); }
    for (const text of ["`detail.supplier` 필드가 없음", "null은 공급처를 모르는 것이라 직접 출고로 보지 않는다"]) expect(guide).toContain(text);
  });
});

describe("할 일이 아닌 한 줄", () => {
  const sent = { ...order, fulfillmentState: "발주전송됨", supplierId: "supplier-1" } satisfies S["OrderItem"];
  const notice = { id: "n1", eventId: "ev1", kind: "seller_action", productId: "p1", productName: "사과", targetType: "order_item", targetId: "order-1", title: "합성 제목", occurredAt: at, dueAt: null, readAt: null, resolvedAt: null, claimEndNotice: "stop_unsent_withdrawn" satisfies S["ClaimEndNotice"] };
  it("까닭 셋을 주문 상세와 알림에 같은 값으로 준다", () => {
    expect(schemas.ClaimEndNotice.enum).toEqual(contract.endNotice.reasons.map((row: { reason: string }) => row.reason));
    for (const row of contract.endNotice.reasons as { reason: S["ClaimEndNotice"]; transitions: string[]; line: string }[]) {
      check("OrderItem", { ...sent, claimEndNotice: row.reason }); check("Notification", { ...notice, claimEndNotice: row.reason });
      expect(guide).toContain(`| \`${row.reason}\` |`); expect(guide).toContain(row.line);
      for (const id of row.transitions) expect(planned.get(id)!.to, id).toBe(row.reason === "stop_unsent_rejected" ? "취소거부됨" : "고객철회됨");
      expect(row.transitions.map(id => planned.get(id)!.from)).toEqual(row.reason === "collection_unsent_withdrawn" ? ["판매자회수안내대기"] : ["판매자전달대기", "판매자확인필요"]);
    }
    expect(contract.endNotice.reasons).toHaveLength(3);
    expect(planned.get("TRN-RET-23")!.feedback).toContain(contract.endNotice.reasons[2].line);
    expect(contract.endNotice.notifiedBy).toBe("seller");
    expect(contract.endNotice.withSendBack).toBe("TRN-RET-23에서 앞 물건 때문에 돌려보내기를 다시 열어도 이 줄은 그대로 준다. 서로 다른 사실이다");
    expect(guide).toContain("- TRN-RET-23에서 앞 물건 때문에 돌려보내기를 다시 열어도 이 줄은 그대로 준다.");
    expect(planned.get("TRN-CAN-35")!.feedback).toContain(contract.endNotice.reasons[1].line);
  });
  it("원천은 멈춘 상태의 규칙이라 할 일과 한 줄이 함께 나오지 않는다", () => {
    const tail = "x-claim-followup-contract의 supplierStopped·notifyPath에서 파생. stop_unsent_*는 supplierStopped가 아닐 때만이라 할 일과 함께 나오지 않는다";
    expect(schemas.OrderItem.properties.claimEndNotice["x-db-source"]).toBe(`그 주문의 마지막 클레임 종결 사건과 ${tail}`);
    expect(schemas.Notification.properties.claimEndNotice["x-db-source"]).toBe(`notifications.event_id가 가리키는 클레임 종결 사건(TRN-CAN-30·35·36·37, TRN-RET-23), 비어 있는 exception_id, ${tail}`);
    expect(whole).toContain("| Notification.claimEndNotice | event_id의 클레임 종결 사건(TRN-CAN-30·35·36·37, TRN-RET-23), 비어 있는 exception_id, `supplierStopped`·`notifyPath`에서 파생(§23). `stop_unsent_*`는 멈춘 상태가 아닐 때만이라 할 일과 함께 나오지 않음 |");
    expect(contract.endNotice.when).toContain("멈춘 상태가 아닌데 전했다고 표시하지 않은 취소가 없어지거나(stop_unsent_*)");
  });
  it("필드가 없는 옛 응답과 null을 받고, 어긋난 자리는 거부한다", () => {
    const { claimEndNotice: _, ...old } = notice; void _;
    accept("OrderItem", [["옛 서버", sent], ["보일 줄 없음", { ...sent, claimEndNotice: null }], ["다른 상태의 null", { ...order, claimEndNotice: null }], ["회수 안내 전 철회는 발송이 끝난 주문", { ...order, supplierId: "supplier-1", claimEndNotice: "collection_unsent_withdrawn" }]]);
    accept("Notification", [["옛 서버", old], ["보일 줄 없음", { ...notice, claimEndNotice: null }], ["다른 알림", { ...old, kind: "urgent", targetType: "exception", dueAt: at }]]);
    reject("OrderItem", [["발주하기 전", { ...sent, fulfillmentState: "발주대기", claimEndNotice: "stop_unsent_rejected" }], ["송장 받음", { ...sent, fulfillmentState: "송장수령", claimEndNotice: "stop_unsent_rejected" }], ["공급처 없음", { ...sent, supplierId: null, claimEndNotice: "stop_unsent_rejected" }], ["모르는 까닭", { ...sent, claimEndNotice: "collection_unsent" }], ["공급처 없는 회수 안내", { ...order, supplierId: null, claimEndNotice: "collection_unsent_withdrawn" }]]);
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
    for (const id of ["TRN-CAN-06", "TRN-CAN-28", "TRN-CAN-47"]) expect(judge("판매자확인필요", id).status, id).toBe(409);
    // 판매자확인필요로 가는 전이는 넷뿐이고 표가 넷을 한 번씩 가른다.
    const entries = [...planned].filter(([, row]) => row.to === "판매자확인필요").map(([id]) => id);
    expect(message.answers.flatMap(row => row.enteredBy ?? []).sort()).toEqual(entries.sort());
    expect(content.overdueWhen).toEqual({ claimState: "판매자확인필요", enteredBy: "TRN-CAN-27", fields: "cancellationFields" });
    expect(planned.get("TRN-CAN-27")!.from).toBe("판매자전달대기");
    for (const text of ["판매자확인필요는 전하지 않은 채 기한이 지나 들어온 때(TRN-CAN-27)에만", "전한 뒤 기한이 지난 때(TRN-CAN-06), 기한이 지난 뒤 전달함을 누른 때(TRN-CAN-47), 직접 출고(TRN-CAN-28)는 409", "마지막 상태 전이 사건으로 가린다"]) expect(get.description).toContain(text);
  });
  it("다시 보내 달라는 글은 그 할 일이 열려 있을 때만, 나머지는 409다", () => {
    for (const state of ["고객철회됨", "취소거부됨"]) {
      expect(judge(state, undefined, kinds[0]), state).toMatchObject({ status: 200, fields: "resumeFields" });
      expect(judge(state).status).toBe(409); expect(judge(state, undefined, kinds[1]).status).toBe(409);
    }
    for (const state of ["감지됨", "출고확인중", "판매처처리가능", "출고됨", "취소완료", "출고후취소확인", "거부완료", "처리완료"]) expect(judge(state).status, state).toBe(409);
    for (const row of message.answers.filter(item => item.status === 200)) expect(content[row.fields!], row.fields).toEqual(expect.arrayContaining(["store_name", "order_number", "product", "sale_option", "supplier_item_name", "quantity"]));
    expect(content.resumeFields).toEqual(content.cancellationFields);
    expect(content.excluded).toEqual(expect.arrayContaining(["recipient_name", "recipient_contact", "recipient_address", "customer_free_text_reason"]));
    const table = guide.slice(guide.indexOf("### 공급처에 전할 글을 주는 때"), guide.indexOf("### 회수한 물건을 고객에게"));
    for (const row of message.answers) expect(table.split("\n").some(line => row.claimStates.every(state => line.includes(`\`${state}\``)) && line.includes(`| ${row.status}`) && (row.enteredBy ?? []).every(id => line.includes(id)) && line.includes(row.openTask ?? "")), JSON.stringify(row)).toBe(true);
    expect(table).toContain((resume as unknown as { message: { template: string } }).message.template);
  });
  it("기한이 지난 뒤의 전달함을 한 번 받고, 글을 주는 때와 받는 때가 같다", () => {
    expect(get["x-state-changing"]).toBe(false);
    expect(message.readOnly).toContain("바꾸지 않는다");
    const mark = operation("markClaimManualDelivered"), late = contract.lateDelivered as { operation: string; transition: string; from: string; to: string; lastEvent: string[]; once: boolean; deadline: string; detailAfter: { sameAs: string; supplierAnswerState: string; line: string; buttons: string[] }; withoutMark: string };
    const listed = mark["x-state-transitions"] as { id: string; from: string; to: string }[];
    expect(listed.map(row => [row.id, row.from])).toEqual([["TRN-CAN-24", "판매자전달대기"], ["TRN-CAN-47", "판매자확인필요"], ["TRN-RET-18", "판매자회수안내대기"]]);
    expect(late).toMatchObject({ operation: mark.operationId, transition: "TRN-CAN-47", from: "판매자확인필요", to: "판매자확인필요", lastEvent: ["TRN-CAN-27"], once: true });
    expect([planned.get("TRN-CAN-47")!.from, planned.get("TRN-CAN-47")!.to]).toEqual([late.from, late.to]);
    // 한 번 누르면 마지막 사건이 47이 되어 다시 받지 않는다. 글을 주는 표와 같은 답이다.
    const accepts = (state: string, event?: string) => listed.some(row => row.from === state) && (state !== late.from || late.lastEvent.includes(event!));
    for (const [state, event] of [["판매자전달대기", "TRN-CAN-23"], ["판매자회수안내대기", "TRN-RET-17"], ...["TRN-CAN-06", "TRN-CAN-27", "TRN-CAN-28", "TRN-CAN-47"].map(id => ["판매자확인필요", id]), ["출고확인중", "TRN-CAN-24"], ["판매처처리가능", "TRN-CAN-07"]] as [string, string][]) expect(accepts(state, event), `${state} ${event}`).toBe(judge(state, event).status === 200);
    for (const text of late.detailAfter.buttons) expect(planned.get("TRN-CAN-47")!.feedback).toContain(text);
    expect(planned.get("TRN-CAN-47")!.effects).toContain("새 기한은 세지 않음. 누르지 않고 온 TRN-CAN-07·08·29도 받음");
    expect(late.detailAfter).toMatchObject({ sameAs: "TRN-CAN-06", supplierAnswerState: "waiting" });
    expect(schemas.HomeTaskSupplierAnswer.properties.state.description).toContain("TRN-CAN-47도 같음");
    const guards = operation("recordClaimSupplierFact")["x-cancel-answer-guards"];
    expect([guards.withoutDeliveredMark, guards.alsoAccepted.notifiedBy]).toEqual(["accepted", "seller"]);
    for (const text of [late.detailAfter.line, "새 기한은 세지 않고 할 일은 급한 일로 남는다", "\"전달함\"을 누르지 않고 온 TRN-CAN-07·08·29도 받는다", "표시할 수 없는 상태(409 `INVALID_TRANSITION`) → 판(412)"]) expect(guide).toContain(text);
    for (const text of ["(TRN-CAN-47, R416)", "상태가 맞지 않으면 판이 달라도 409를 먼저 낸다", "지금 연결된 공급처인지로 거절하지 않는다"]) expect(mark.description).toContain(text);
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
    expect(contract.writes.sameCheckOrder).toEqual(["markClaimManualDelivered"]);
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
    expect(second).toEqual(first);
    accept("ClaimFollowupConflict", [...first!.map(code => [code, { ...problem, errors: [error(code)] }] as Example), ["다른 입력의 같은 키", { ...problem, code: "IDEMPOTENCY_KEY_REUSED" }]]);
    reject("ClaimFollowupConflict", [["사유 없음", problem], ["빈 사유", { ...problem, errors: [] }], ["모르는 사유", { ...problem, errors: [error("CLAIM_OPEN")] }], ["사유 둘", { ...problem, errors: first!.map(error) }], ["다른 자리", { ...problem, errors: [{ ...error(first![0]!), path: "/orderItemId" }] }],
      ["다른 상태", { ...problem, status: 412, errors: [error(first![0]!)] }], ["다른 코드", { ...problem, code: "CLAIM_OPEN", errors: [error(first![0]!)] }]]);
    for (const code of first!) expect(guide).toContain(`\`errors[0].code=${code}\``);
    // 사유마다 화면이 보일 글이 있고(R418) 두 문서가 같다. 홈을 다시 읽은 뒤에도 보인다.
    const lines = contract.writes.reasonLines as { keepAfterReload: boolean } & Record<string, Record<string, string>>;
    expect(lines.keepAfterReload).toBe(true);
    for (const name of contract.writes.operations as string[]) expect(Object.keys(lines[name]!), name).toEqual(first);
    for (const [code, text] of [...Object.entries(lines.markClaimResumeDelivered!), ...Object.entries(lines.markClaimItemSentBack!)]) expect(guide.split("\n").some(row => row.startsWith(`| \`${code}\` |`) && row.includes(text)), text).toBe(true);
    expect(guide).toContain("**다시 읽은 뒤에도 이 글을 보인다.**");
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
  it("공급처가 보냈을 때의 글과 줄은 공급처의 세 모양으로 갈린다 (R484)", () => {
    const { whenShipped } = contract.exchangeCheck.supplier, rows = { absent: "필드 없음", unread: "null", named: "값" };
    expect(Object.keys(whenShipped)).toEqual(Object.keys(rows));
    for (const [name, first] of Object.entries(rows)) {
      const row = guide.split("\n").find(line => line.startsWith(`| ${first} |`) && line.includes("재발송을 이미 보냈어요"))!.split("|").map(cell => cell.trim());
      expect(row[3], name).toBe(whenShipped[name].line);
      expect([row[4] === "숨김", row[5] === "숨김"], name).toEqual([whenShipped[name].supplierRow === "hidden", whenShipped[name].contactRow === "hidden"]);
    }
    expect(whenShipped.named.line).toBe(contract.exchangeCheck.replacement.shipped);
    expect(guide).toContain("**발주한 뒤에 상품 연결을 해제한 주문은 `unlinked_claim`이 아니다.**");
  });
  const listing: S["HomeTaskListing"] = { salesSourceId: "source-1", productName: "제주 감귤", optionName: "3kg", listingIdentity: { kind: "external_product_id", externalProductId: "sale-1", productNameRaw: null, optionText: "3kg" } };
  const relations = { linked: exchange, unlinked: { ...exchange, relation: "unlinked_claim", products: [], listing } as S["HomeTask"] };
  const replacements = { none: "none", stopped: "stopped", shipped: "shipped", self_ship_shipped: "self_ship_shipped", self_ship_tracking_pending: "self_ship_tracking_pending", unknown: null } as const;
  const suppliers = { absent: undefined, unread: null, named: supplier };
  const page = (value: unknown) => ({ ...taskPage("all"), items: [value], nextCursor: null, hasMore: false });
  // T277-334·342. 각 재발송 값에 허용되는 공급처의 모양을 연결 여부별로 검사한다.
  it.each([
    ["linked", "none", ["absent"]], ["linked", "stopped", ["absent"]], ["linked", "shipped", ["unread", "named"]], ["linked", "unknown", ["absent"]],
    ["linked", "self_ship_shipped", ["absent"]], ["linked", "self_ship_tracking_pending", ["absent"]],
    ["unlinked", "none", ["absent"]], ["unlinked", "stopped", ["absent"]], ["unlinked", "shipped", ["absent"]], ["unlinked", "unknown", ["absent"]],
    ["unlinked", "self_ship_shipped", ["absent"]], ["unlinked", "self_ship_tracking_pending", ["absent"]],
  ] as const)("%s × %s이면 공급처는 %j만 맞고 지금 웹도 읽는다", (relation, replacement, allowed) => {
    for (const [name, value] of Object.entries(suppliers)) {
      const task = set(relations[relation], { replacement: replacements[replacement], supplier: value }), valid = (allowed as readonly string[]).includes(name);
      check("HomeTask", task, valid, name);
      if (valid) expect([...schemaErrors("HomeTaskPage", page(task)), ...webErrors("HomeTaskPage", page(task))], name).toEqual([]);
    }
    expect(contract.exchangeCheck.supplier[relation][replacement]).toBe(allowed[0] === "absent" ? "absent" : "required");
    const words = { absent: "필드 없음", required: "꼭 있음. 보낸 공급처를 읽지 못하면 null" } as Record<string, string>, cell = (side: string) => words[contract.exchangeCheck.supplier[side][replacement]];
    expect(guide).toContain(`| ${replacement === "unknown" ? "null" : `\`${replacement}\``} | ${cell("linked")} | ${cell("unlinked")} |`);
  });

  it.each([
    ["공급사확인", "self_ship_tracking_pending", "재발송을 아직 안 보냈으면 보내지 마세요"],
    ["송장수령", "self_ship_shipped", "재발송을 이미 보냈어요"],
    ["송장오류", "self_ship_shipped", "재발송을 이미 보냈어요"],
    ["발송처리완료", "self_ship_shipped", "재발송을 이미 보냈어요"],
    ["송장반영중", "self_ship_shipped", "재발송을 이미 보냈어요"],
    ["반영확인필요", "self_ship_shipped", "재발송을 이미 보냈어요"],
  ] as const)("직접 출고 이행 상태 %s의 값은 %s이고 웹의 클레임 상세에도 남는다", (state, replacement, line) => {
    const { senderProjection } = contract.exchangeCheck;
    expect(senderProjection.selfShip[state]).toBe(replacement);
    expect(senderProjection.forbiddenForSelfShip).toEqual(["shipped"]);
    expect(contract.exchangeCheck.replacement[replacement]).toBe(line);
    const row = guide.split("\n").find(text => text.startsWith("| ") && text.includes(`\`${state}\``));
    expect(row).toContain(`\`${replacement}\` | ${line}`);
    const copy = read("docs/COPY.md").split("\n");
    for (const heading of ["클레임 확인 필요의 상세", "교환을 승인한 뒤 판매처에서 다른 결과로 끝남"]) {
      expect(copy.find(row => row.startsWith(`| ${heading} |`))).toContain(line);
    }
    expect(schemas.HomeTaskDetail.properties.replacement.enum).toContain(replacement);
    expect(schemaErrors("HomeTaskDetail", { replacement, supplier: null })).not.toEqual([]);
    expect(schemaErrors("HomeTaskDetail", { replacement, contact: "연락처" })).not.toEqual([]);
    const web = homeTaskPageSchema.parse(page(set(exchange, { replacement })));
    expect(web.items).toHaveLength(1);
    expect(web.items[0]).toMatchObject({ id: exchange.id, unsupported: false, detail: { claimTask: "claim_check", replacement, orderNumber: "1" } });
  });

  it("송장오류의 공급처 발송은 shipped이고 직접 출고 재발송에 송장 반영 상태는 생기지 않는다", () => {
    const { senderProjection } = contract.exchangeCheck;
    expect(senderProjection.nonSelfShipSent).toBe("shipped");
    check("HomeTask", set(exchange, { replacement: senderProjection.nonSelfShipSent, supplier }));
    expect(guide).toContain("공급처가 보낸 재발송은 `송장오류`여도 `shipped`다.");
    expect(schemas.HomeTaskDetail.properties.replacement.description).toContain("송장수령·송장오류·발송처리완료");
    expect(senderProjection.selfShipUnreachable).toEqual({ transition: "TRN-ORD-20", states: ["송장반영중", "반영확인필요"] });
    expect(guide).toContain("TRN-ORD-20에 따라 생기지 않음. 해당 상태를 읽으면 `self_ship_shipped`");
  });

  it("직접 출고의 옛 스냅샷을 만료시키면서 공급처 조회 실패의 같은 JSON은 받는다 (R486)", () => {
    const { senderProjection } = contract.exchangeCheck;
    expect(senderProjection.rollout).toEqual({
      bridge: "T277-343", bridgeSelfShipValue: null, beforeBridgeSnapshots: "expire", ttlSeconds: 900, enableOrder: ["web", "server"],
    });
    expect(guide).toContain("이전 토큰 전체를 이 경계에서 제외하고 공급처 조회 실패의 `shipped + supplier: null`은 정상 응답으로 받는다.");
    const supplierUnread = set(exchange, { replacement: "shipped", supplier: null });
    expect(schemaErrors("HomeTaskPage", page(supplierUnread))).toEqual([]);
    expect(homeTaskPageSchema.parse(page(supplierUnread)).items[0]).toMatchObject({ detail: { replacement: "shipped", supplier: null } });
    const bridge = set(exchange, { replacement: null });
    expect(schemaErrors("HomeTaskPage", page(bridge))).toEqual([]);
    expect(homeTaskPageSchema.parse(page(bridge)).items[0]).toMatchObject({ detail: { replacement: null } });
  });

  it("웹은 송장 입력의 경고와 승인 복귀를 구분하고 옛 서버 응답도 읽는다 (SCN-ORD-28)", () => {
    const tracking = api["x-self-ship-task-contract"].exchangeEndedDifferently;
    const { warning, default: original } = tracking;
    const copy = read("docs/COPY.md").split("\n").find(line => line.startsWith("| 송장 입력의 상세 |"));
    for (const text of [warning, original]) {
      expect(copy).toContain(text);
      expect(guide).toContain(text);
    }
    expect(tracking.keepTaskOpen).toBe(true);
    const recovered = set(exchangeTrackingInput, { exchangeEndedDifferently: false });
    const legacy = set(exchangeTrackingInput, { exchangeEndedDifferently: undefined });
    accept("HomeTask", [["교환이 다른 결과", exchangeTrackingInput], ["교환 승인 복귀·일반 주문", recovered], ["옛 서버", legacy]]);
    reject("HomeTask", [
      ["송장 입력의 null", set(exchangeTrackingInput, { exchangeEndedDifferently: null })],
      ["송장 입력의 문자열", set(exchangeTrackingInput, { exchangeEndedDifferently: "true" })],
      ["일반 송장 입력", { ...exchangeTrackingInput, taskKind: undefined, processingAction: "tracking_input" }],
      ["클레임 확인 필요의 true", set(exchange, { exchangeEndedDifferently: true })],
      ["클레임 확인 필요의 false", set(exchange, { exchangeEndedDifferently: false })],
    ]);
    for (const [task, expected] of [[exchangeTrackingInput, true], [recovered, false], [legacy, undefined]] as const) {
      const item = homeTaskPageSchema.parse(page(task)).items[0];
      expect(item).toMatchObject({ id: exchangeTrackingInput.id, unsupported: false, taskKind: "self_ship_tracking_required", detail: { orderNumber: "1" } });
      expect(item?.unsupported === false && item.detail?.exchangeEndedDifferently).toBe(expected);
    }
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
    // 규칙이 쓰지만 지금 DB가 받지 않는 전이와 맡는 작업.
    const rows = contract.storage.needed as { what: string; owner: string }[];
    for (const [text, owner] of [["TRN-CAN-41·TRN-ORD-40·TRN-ORD-41·TRN-RET-20", "T277-144"], ["TRN-ORD-53·54·56·57", "T277-242"], ["TRN-ORD-45", "T277-253"], ["나중에 연결로 다시 보낼 때", "T277-155"]] as const) expect(rows.filter(row => row.what.includes(text)).map(row => row.owner), text).toEqual([owner]);
    for (const [text, owner] of [["TRN-CAN-41, TRN-ORD-40·41, TRN-RET-20", "T277-144"], ["TRN-ORD-53·54·56·57", "T277-242"], ["TRN-ORD-45", "T277-253"], ["나중에 연결로 다시 보낼 때", "T277-155"]] as const) expect(guide.split("\n").some(row => row.startsWith("| ") && row.includes(text) && row.endsWith(`| ${owner} |`)), text).toBe(true);
    for (const name of ["read_snapshot_tasks_claim_task_check", "read_snapshot_task_facts_known", "so_confirmation_started_at", "so_confirmation_wait_guard"]) expect(guide).toContain(`\`${name}\``);
  });
});
