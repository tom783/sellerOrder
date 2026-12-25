import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { type Command, commandSchema } from "@sellerorder/contracts";
import type { components } from "../../../apps/web/app/_shell/api.generated.ts";
import type { components as policy } from "../../../apps/web/app/_shell/policy-api.generated.ts";
import type { components as trade } from "../../../apps/web/app/_shell/trade-api.generated.ts";
import { shipCheckScenarios as scenarios, shipCheckTransitions as transitions } from "./fixtures/ship-check-planning.ts";
import { shipCheckFields, shipCheckOperations } from "./fixtures/ship-check-projection.ts";
import { answeredOrder, askingOrder, checkedAt, listing, nextAt, observed, shipCheckDetail, shipCheckTask, unknownRecipient, unlinkedOrderRow, unlinkedShipCheckTask } from "./fixtures/ship-check.ts";
import { order } from "./fixtures/work-read.ts";

// T277-276 발송 확인과 "공급처가 보낸 것이 아니에요"의 확인 금액. 명세 구조만 본다. 서버·DB·화면을 실행하지 않는다.
// 판정과 다시 묻기, 물음의 수, 저장 여부는 계약의 등록부를 읽어 푸는 참조 함수로 본다. 등록부의 값이 바뀌면 기대와 달라진다.
type S = components["schemas"];
type Result = NonNullable<Command["shipCheck"]>;
type Next = NonNullable<Result["next"]>;
type Example = [string, unknown];
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const api = parse(read("docs/contracts/openapi.yaml")), guide = read("docs/contracts/API.md");
const schemas = api.components.schemas, contract = api["x-ship-check-contract"], handoff = api["x-manual-handoff-contract"], shipped = api["x-marketplace-dispatched-contract"];
const section = guide.slice(guide.indexOf("## 24. 발송 확인"), guide.indexOf("## 파일 검사 결과 부록")), shippedSection = guide.slice(guide.indexOf("## 22. "), guide.indexOf("## 23. "));
const root = "https://sellerorder.invalid/ship-check";
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
const validators = new Map<string, ReturnType<typeof ajv.compile>>();
function check(name: string, value: unknown, valid = true, label = "") {
  const validate = validators.get(name) ?? ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  validators.set(name, validate);
  expect(validate(JSON.parse(JSON.stringify(value))), `${name} ${label} ${JSON.stringify(validate.errors?.slice(0, 5))}`).toBe(valid);
}
const accept = (name: string, examples: Example[]) => { for (const [label, value] of examples) check(name, value, true, label); };
const reject = (name: string, examples: Example[]) => { for (const [label, value] of examples) check(name, value, false, label); };
const without = (value: object, key: string) => Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
const operation = (name: string) => Object.values(api.paths as Record<string, Record<string, { operationId?: string }>>).flatMap(path => Object.values(path)).find(item => item?.operationId === name) as unknown as {
  description: string; requestBody?: unknown; responses: Record<string, { headers: Record<string, unknown>; content: Record<string, { schema: unknown }> }>; "x-state-transitions": { id: string; from: string; to: string }[]; "x-error-codes": Record<string, string[]>; "x-contract-availability": string; "x-privacy": string } & Record<string, unknown>;
const problem = { type: "about:blank", title: "받을 수 없음", status: 409, code: "INVALID_TRANSITION", traceId: "t", retryable: false };
const reason = (code: string, path = "/orderItemId") => ({ ...problem, errors: [{ path, code, message: "합성 문구" }] });

// ── 계약의 판정 표를 푸는 참조 함수 ─────────────────────────────────────────────
type Tracking = { trackingNumber: string; carrierCode: string | null };
type Claim = { externalClaimId: string | null; kind: "RETURN" | "EXCHANGE"; rawState: string; dueAt?: string; ended?: "withdrawn" | "rejected" | "completed" };
type Answered = { trackings: Tracking[]; claims: Claim[] };
type Seen = { replacement?: "none" | "ours" | "marketplace"; cancel?: "none" | "open" | "done"; dispatched?: boolean; ordered?: boolean; sending?: boolean; inReceivedFile?: boolean; tracking?: Tracking | null; claims?: Claim[]; answered?: Answered };
type Rule = { when: Record<string, unknown>; result: string; reason?: S["ShipCheckStatus"]["reason"] };
const rules = contract.judgement.rows as Rule[];
const claimKey = contract.reask.claim.key as "externalClaimId", reopenedAfter = contract.reask.claim.reopenedAfter as unknown[];
/** 답한 반품·교환이 철회나 거부로 끝난 뒤 같은 번호가 다시 접수됐는지. 같은 철회나 거부를 다시 읽은 것은 아니다. */
const reopened = (old: Claim, now: Claim) => reopenedAfter.includes(old.ended) && !reopenedAfter.includes(now.ended);
const sameTracking = (left: Tracking, right: Tracking) => left.trackingNumber === right.trackingNumber && (left.carrierCode === right.carrierCode || left.carrierCode === null || right.carrierCode === null);
function unanswered({ tracking, claims = [], answered = { trackings: [], claims: [] } }: Seen) {
  const loose = answered.claims.filter(claim => claim[claimKey] === null).map(claim => claim.kind);
  const newClaim = claims.some(claim => {
    const old = answered.claims.findLast(item => item[claimKey] !== null && item[claimKey] === claim[claimKey]);
    if (old) return reopened(old, claim);
    const index = loose.indexOf(claim.kind);
    if (index >= 0) loose.splice(index, 1);
    return index < 0;
  });
  return newClaim || tracking != null && !answered.trackings.some(old => sameTracking(old, tracking));
}
function judge(seen: Seen): Rule {
  const facts: Record<string, unknown> = { replacement: "none", cancel: "none", dispatched: false, ordered: false, sending: false, inReceivedFile: false, ...seen, claim: (seen.claims ?? []).length > 0, tracking: seen.tracking != null, newEvidence: unanswered(seen) };
  return rules.find(row => Object.entries(row.when).every(([key, value]) => facts[key] === value))!;
}
const mark = (trackingNumber: string, carrierCode: string | null = "CJ대한통운"): Tracking => ({ trackingNumber, carrierCode });
const claim = (externalClaimId: string | null, rawState = "REQUESTED_EXCHANGE", kind: Claim["kind"] = "EXCHANGE"): Claim => ({ externalClaimId, kind, rawState });
const answeredWith = (tracking: Tracking | null, ...claims: Claim[]): Answered => ({ trackings: tracking ? [tracking] : [], claims });

describe("① 묻는 주문과 묻지 않는 주문", () => {
  const cases: [string, Seen, string, Rule["reason"]?][] = [
    ["송장만 있음", { tracking: mark("1") }, "ask", "tracking_only"], ["택배사를 모르는 송장만 있음", { tracking: mark("1", null) }, "ask", "tracking_only"], ["아무것도 없음", {}, "continue"],
    ["발주한 뒤 송장만 있음", { ordered: true, tracking: mark("1") }, "continue"], ["발주한 뒤 교환 재발송의 반품", { ordered: true, replacement: "marketplace", claims: [claim("c1")] }, "continue"], ["발주한 뒤 발송됨", { ordered: true, dispatched: true }, "dispatched"],
    ["열린 취소와 송장", { cancel: "open", tracking: mark("1") }, "claim_hold"], ["열린 취소와 교환 재발송의 반품", { cancel: "open", replacement: "marketplace", claims: [claim("c1")] }, "claim_hold"], ["취소 완료와 송장", { cancel: "done", tracking: mark("1") }, "cancel_rules"],
    ["취소가 철회된 뒤 송장만 있음", { cancel: "none", tracking: mark("1") }, "ask", "tracking_only"], ["발송 시각이 생김", { dispatched: true, tracking: mark("1") }, "dispatched"],
    ["보통 주문의 반품", { claims: [claim("c1", "REQUESTED_RETURN", "RETURN")] }, "dispatched"], ["보통 주문의 끝난 교환과 송장", { tracking: mark("1"), claims: [claim("c1", "COMPLETED_EXCHANGE")] }, "dispatched"],
    ["판매처가 만든 재발송의 열린 교환", { replacement: "marketplace", claims: [claim("c1")] }, "ask", "exchange_replacement_claim"], ["판매처가 만든 재발송의 끝난 교환과 송장", { replacement: "marketplace", tracking: mark("1"), claims: [claim("c1", "COMPLETED_EXCHANGE")] }, "ask", "exchange_replacement_claim"],
    ["판매처가 만든 재발송, 반품·교환 없음", { replacement: "marketplace" }, "continue"], ["판매처가 만든 재발송, 송장만 있음", { replacement: "marketplace", tracking: mark("1") }, "ask", "tracking_only"], ["판매처가 만든 재발송이 발송됨", { replacement: "marketplace", dispatched: true, claims: [claim("c1")] }, "dispatched"],
    ["우리가 만든 재발송의 송장", { replacement: "ours", tracking: mark("1") }, "not_applicable"], ["우리가 만든 재발송의 교환", { replacement: "ours", claims: [claim("c1")] }, "not_applicable"],
    ["보내는 중", { sending: true, tracking: mark("1") }, "wait_batch_result"], ["보내는 중에 발송됨", { sending: true, dispatched: true }, "wait_batch_result"], ["보내는 중에 취소", { sending: true, cancel: "open" }, "claim_hold"],
    ["받은 파일의 송장만", { inReceivedFile: true, tracking: mark("1") }, "ask_received_file", "tracking_only"], ["받은 파일의 재발송 교환", { inReceivedFile: true, replacement: "marketplace", claims: [claim("c1")] }, "ask_received_file", "exchange_replacement_claim"], ["받은 파일의 발송된 주문", { inReceivedFile: true, dispatched: true }, "dispatched"],
  ];
  it("경우마다 판정과 까닭이 맞고 물으면 할 일, 아니면 없다", () => {
    for (const [label, seen, result, why] of cases) expect([judge(seen).result, judge(seen).reason], label).toEqual([result, why]);
    expect(new Set(rules.map(row => row.result))).toEqual(new Set(["not_applicable", "cancel_rules", "claim_hold", "wait_batch_result", "dispatched", "continue", "ask", "ask_received_file"]));
    expect(rules.at(-1)).toEqual({ when: {}, result: "continue" });
    for (const row of rules) for (const key of Object.keys(row.when)) expect(Object.keys(contract.judgement.inputs), key).toContain(key);
  });
  it("모든 조합에서 발송 판정(§22)과 어긋나지 않는다", () => {
    // 발송 판정의 줄을 같은 사실로 옮긴 것이다. 줄이 바뀌면 이 표도 함께 본다.
    const when: Record<string, (seen: Seen) => boolean> = { our_reshipment: seen => seen.replacement === "ours", cancel_done: seen => seen.cancel === "done", cancel_open: seen => seen.cancel === "open", shipped_state: seen => !!seen.dispatched, dispatched_at: seen => !!seen.dispatched,
      replacement_returned: seen => seen.replacement === "marketplace" && !!seen.claims!.length, return_or_exchange: seen => !!seen.claims!.length, tracking_only: seen => !!seen.tracking, ordered_without_dispatch: seen => !!seen.claims!.length || !!seen.tracking, none: () => true };
    const same: Record<string, string> = { excluded: "not_applicable", cancel_rules: "cancel_rules", wait: "claim_hold", dispatched: "dispatched", hold: "ask", continue: "continue" };
    let asked = 0;
    for (const replacement of ["none", "ours", "marketplace"] as const) for (const cancel of ["none", "open", "done"] as const) for (const dispatched of [true, false]) for (const ordered of [true, false]) for (const tracking of [mark("1"), null]) for (const claims of [[claim("c1")], []]) {
      const seen: Seen = { replacement, cancel, dispatched, ordered, tracking, claims };
      const row = (shipped.dispatchedState.table as { case: string; result: string; scope?: string }[]).find(item => (!item.scope || (item.scope === "after_order") === ordered) && when[item.case]!(seen))!;
      expect(judge(seen).result, JSON.stringify(seen)).toBe(same[row.result]);
      if (judge(seen).result === "ask") asked++;
      // 이미 답했거나 보내는 중이거나 받은 파일에 있으면 따로 묻지 않는다.
      for (const extra of [{ answered: { trackings: tracking ? [tracking] : [], claims } }, { sending: true }, { inReceivedFile: true }] as Seen[]) expect(judge({ ...seen, ...extra }).result, JSON.stringify(extra)).not.toBe("ask");
    }
    expect(asked).toBe(4);
  });
  it("새 이행 상태를 만들지 않고, 재발송의 반품·교환으로 발주보류에 보내지 않는다", () => {
    expect(schemas.OrderState.enum).toEqual(["신규", "매칭필요", "발주대기", "발주보류", "발주전송됨", "공급사확인", "공급사불가", "출고중지요청", "출고중지됨", "송장수령", "송장오류", "송장반영중", "반영확인필요", "발송처리완료", "이행중단", "수취인가림"]);
    expect(contract.judgement.exchangeReplacementClaim).toContain("발주보류로 보내지 않는다");
    expect(contract.judgement.originalOrder).toContain("원 주문은 발주대기로 가지 않는다");
    for (const id of ["TRN-ORD-66", "TRN-ORD-67", "TRN-ORD-68", "TRN-ORD-69"]) expect(transitions.get(id)!.condition).toContain("판매처에 송장만 있거나 판매처가 새로 만든 교환 재발송 주문에 반품·교환이 있음");
  });
  it("API.md의 판정 표가 등록부와 같은 순서와 결과다", () => {
    const rows = [...section.slice(0, section.indexOf("### 다시 묻는 때")).matchAll(/^\| (\d+) \| (.+?) \| (.+?) \|$/gm)];
    const words: Record<string, string> = { not_applicable: "쓰지 않는다", cancel_rules: "지금의 취소 규칙", claim_hold: "클레임 보류", wait_batch_result: "보내기 결과가 나온 뒤", dispatched: "발송됨으로 끝낸다", continue: "종전 흐름", ask: "**묻는다**", ask_received_file: "받은 파일의 물음" };
    expect(rows.map(row => Number(row[1]))).toEqual(rules.map((_, index) => index + 1));
    rules.forEach((rule, index) => { expect(rows[index]![3], `${index + 1}`).toContain(words[rule.result]); if (rule.result === "ask") expect(rows[index]![3]).toContain(`\`${rule.reason}\``); });
  });
});

describe("③ 다시 묻는 때", () => {
  const replacement = { replacement: "marketplace" } as const;
  it("같은 송장과 같은 반품·교환으로는 다시 묻지 않고 바뀌면 묻는다", () => {
    const cases: [string, Seen, boolean][] = [
      ["같은 송장", { tracking: mark("1"), answered: answeredWith(mark("1")) }, false], ["다른 번호", { tracking: mark("2"), answered: answeredWith(mark("1")) }, true], ["같은 번호, 다른 택배사", { tracking: mark("1", "우체국"), answered: answeredWith(mark("1")) }, true],
      ["택배사를 새로 앎", { tracking: mark("1"), answered: answeredWith(mark("1", null)) }, false], ["택배사를 모르게 됨", { tracking: mark("1", null), answered: answeredWith(mark("1")) }, false], ["송장이 없어짐", { tracking: null, answered: answeredWith(mark("1")) }, false],
      ["예전에 답한 송장이 돌아옴", { tracking: mark("1"), answered: { trackings: [mark("1"), mark("2")], claims: [] } }, false],
      ["같은 교환이 완료됨", { ...replacement, claims: [claim("c1", "COMPLETED_EXCHANGE")], answered: answeredWith(null, claim("c1")) }, false], ["같은 교환의 기한만 바뀜", { ...replacement, claims: [{ ...claim("c1"), dueAt: nextAt }], answered: answeredWith(null, claim("c1")) }, false],
      ...(["withdrawn", "rejected"] as const).flatMap(ended => { const old = { ...claim("c1", "ENDED"), ended }; return [
        [`${ended} 뒤 같은 번호가 다시 접수됨`, { ...replacement, claims: [claim("c1")], answered: answeredWith(null, old) }, true], [`${ended} 뒤 같은 번호가 바로 완료로 옴`, { ...replacement, claims: [{ ...claim("c1"), ended: "completed" }], answered: answeredWith(null, old) }, true],
        [`${ended}를 다시 읽음`, { ...replacement, claims: [old], answered: answeredWith(null, old) }, false], [`답한 교환이 ${ended}로 끝남`, { ...replacement, claims: [old], answered: answeredWith(null, claim("c1")) }, false]] as [string, Seen, boolean][]; }),
      ["처리완료 뒤 같은 번호가 옴", { ...replacement, claims: [claim("c1")], answered: answeredWith(null, { ...claim("c1"), ended: "completed" }) }, false],
      ["새 교환", { ...replacement, claims: [claim("c1"), claim("c2")], answered: answeredWith(null, claim("c1")) }, true], ["같은 교환에 송장이 생김", { ...replacement, tracking: mark("1"), claims: [claim("c1")], answered: answeredWith(null, claim("c1")) }, true],
      ["같은 교환과 답한 송장", { ...replacement, tracking: mark("1"), claims: [claim("c1")], answered: answeredWith(mark("1"), claim("c1")) }, false], ["같은 교환에서 송장이 바뀜", { ...replacement, tracking: mark("2"), claims: [claim("c1")], answered: answeredWith(mark("1"), claim("c1")) }, true],
      ["번호를 모른 채 답한 교환의 번호가 옴", { ...replacement, claims: [claim("c1")], answered: answeredWith(null, claim(null)) }, false], ["번호를 모른 채 답한 뒤 교환이 둘", { ...replacement, claims: [claim("c1"), claim("c2")], answered: answeredWith(null, claim(null)) }, true], ["번호를 모른 채 답한 것과 다른 종류", { ...replacement, claims: [claim("c1", "REQUESTED_RETURN", "RETURN")], answered: answeredWith(null, claim(null)) }, true],
    ];
    for (const [label, seen, asks] of cases) expect(judge(seen).result, label).toBe(asks ? "ask" : "continue");
    expect(contract.reask.claim.ignores).toEqual(["rawState", "occurredAt", "dueAt"]);
    expect(schemas.ClaimSnapshot.properties[claimKey]).toBeDefined();
    expect(contract.reask.tracking.same).toBe("송장번호가 같고 택배사가 같거나 한쪽을 모름");
    expect(scenarios.get("SCN-ORD-39")!.join()).toContain("같은 송장을 다시 읽어도 또 묻지 않고, 송장이 다른 번호로 바뀌면 다시 묻는다");
    expect(scenarios.get("SCN-ORD-40")!.join()).toContain("그 교환이 완료로 바뀌어도 다시 묻지 않는다");
  });
  it("답한 뒤에도 발송이 확인되면 끝내고 취소가 열리면 보류한다", () => {
    const answered = answeredWith(mark("1"));
    expect(judge({ tracking: mark("1"), answered, dispatched: true }).result).toBe("dispatched");
    expect(judge({ tracking: mark("1"), answered, cancel: "open" }).result).toBe("claim_hold");
    expect(judge({ tracking: mark("1"), answered, cancel: "none" }).result).toBe("continue");
  });
});

describe("② 할 일 \"발송 확인\"", () => {
  const detail = (patch: object, task: S["HomeTask"] = shipCheckTask) => ({ ...task, detail: { ...task.detail, shipCheck: { ...shipCheckDetail, ...patch } } });
  const exchange = { reason: "exchange_replacement_claim", tracking: null };
  const urgent = { group: "shipping_deadline", urgent: true, state: "긴급" };
  it("상품주문 하나가 1건이고 두 까닭과 세 단계를 가른다", () => {
    accept("HomeTask", [["송장만", shipCheckTask], ["택배사 모름", detail({ tracking: { ...observed, carrierCode: null } })], ["교환 재발송, 송장 없음", detail(exchange)], ["교환 재발송, 송장 있음", detail({ reason: "exchange_replacement_claim" })], ["급함", { ...shipCheckTask, ...urgent }],
      ["직접 주문", { ...shipCheckTask, detail: { ...shipCheckTask.detail, orderNumber: null } }], ["발송 기한 모름", detail({ shippingDeadline: null })], ["기한을 모두 모름", { ...detail({ shippingDeadline: null }), deadline: null, dueAt: null }],
      ["가져오는 중", detail({ stage: "fetching_recipient" })], ["가져오지 못함", detail({ stage: "recipient_unavailable" })], ["까닭이 사라진 뒤 가져오는 중", detail({ stage: "fetching_recipient", reason: null, tracking: null })]]);
    reject("HomeTask", [["묻는데 까닭이 없음", detail({ reason: null })], ["송장만인데 송장이 없음", detail({ tracking: null })], ["모르는 단계", detail({ stage: "waiting" })], ["판이 없음", { ...shipCheckTask, detail: { ...shipCheckTask.detail, shipCheck: without(shipCheckDetail, "orderRevision") } }],
      ["받는 사람", detail({ recipient: unknownRecipient })], ["받는 사람 이름", detail({ recipientName: "합성수취인" })], ["상세가 없음", without(shipCheckTask, "detail")], ["상태를 읽은 시각이 없음", detail({ marketplaceCheckedAt: null })],
      ["두 건", { ...shipCheckTask, affectedCount: 2 }], ["발주서로 묶음", { ...shipCheckTask, target: { ...shipCheckTask.target, kind: "batch" } }], ["클레임으로 묶음", { ...shipCheckTask, target: { ...shipCheckTask.target, kind: "claim" } }], ["클레임 분류", { ...shipCheckTask, category: "클레임" }],
      ["상품과 무관", { ...shipCheckTask, relation: "unrelated", products: [] }], ["상품 없음", { ...shipCheckTask, products: [] }], ["다른 배지", { ...shipCheckTask, badgeKind: "tracking_check" }], ["배지 모름", { ...shipCheckTask, badgeKind: null }], ["다른 처리 동작", { ...shipCheckTask, processingAction: "tracking_input" }],
      ["종류 없이 배지만", without(shipCheckTask, "taskKind")], ["다른 종류의 상세", { ...shipCheckTask, taskKind: "self_ship_tracking_required", processingAction: "self_ship_tracking_required", badgeKind: "tracking_input" }],
      ["공급처의 답", { ...shipCheckTask, detail: { ...shipCheckTask.detail, supplierAnswer: null } }], ["우리 송장", { ...shipCheckTask, detail: { ...shipCheckTask.detail, shipment: null } }]]);
  });
  it("주문 상세의 물음도 까닭과 송장이 맞아야 한다", () => {
    const status: S["ShipCheckStatus"] = { stage: "asking", reason: "tracking_only", tracking: observed };
    accept("ShipCheckStatus", [["송장만", status], ["교환 재발송, 송장 없음", { ...status, reason: "exchange_replacement_claim", tracking: null }], ["까닭이 사라짐", { stage: "recipient_unavailable", reason: null, tracking: null }]]);
    reject("ShipCheckStatus", [["송장만인데 송장이 없음", { ...status, tracking: null }], ["묻는데 까닭이 없음", { ...status, reason: null }], ["모르는 까닭", { ...status, reason: "closed_claim" }], ["송장이 빠짐", without(status, "tracking")]]);
  });
  it("묶음은 급하면 발송 마감 임박, 아니면 그 밖에 확인할 일이다", () => {
    for (const group of schemas.HomeTaskGroup.enum as string[]) {
      check("HomeTask", { ...shipCheckTask, group }, group === "other", `급하지 않음 ${group}`);
      check("HomeTask", { ...shipCheckTask, ...urgent, group }, group === "shipping_deadline", `급함 ${group}`);
    }
    reject("HomeTask", [["급한데 기한을 모름", { ...shipCheckTask, ...urgent, deadline: null, dueAt: null }], ["기한이 있는데 종류를 모름", { ...shipCheckTask, deadline: null }], ["클레임 기한", { ...shipCheckTask, deadline: { ...shipCheckTask.deadline, kind: "exchange_claim" } }]]);
    const badges = api["x-home-v2-contract"].badges as { kind: string; order: number; label: string }[], index = badges.findIndex(row => row.kind === "ship_check");
    expect(badges[index]!.label).toBe(contract.label);
    expect([badges[index - 1]!.kind, badges[index + 1]!.kind]).toEqual(["tracking_apply_check", "order_sheet_blank"]);
  });
  it("연결되지 않은 주문은 따로 한 줄이고 판매 금액을 비운다", () => {
    check("HomeTask", unlinkedShipCheckTask); check("HomeTaskRow", unlinkedOrderRow);
    check("HomeTaskRow", { ...unlinkedOrderRow, group: "shipping_deadline", urgent: true, badge: { ...unlinkedOrderRow.badge!, deadline: unlinkedShipCheckTask.deadline } }, true, "급한 줄");
    reject("HomeTask", [["연결 줄이 없음", without(unlinkedShipCheckTask, "listing")], ["상품이 있음", { ...unlinkedShipCheckTask, products: shipCheckTask.products }], ["갈 발주가 없는데 발주 시각", { ...unlinkedShipCheckTask, dueAt: nextAt, deadline: shipCheckTask.deadline }],
      ["연결 전에 가져오는 중", detail({ stage: "fetching_recipient" }, unlinkedShipCheckTask)], ["연결 전에 가져오지 못함", detail({ stage: "recipient_unavailable" }, unlinkedShipCheckTask)],
      ["다른 할 일의 관계", { ...unlinkedShipCheckTask, taskKind: undefined, processingAction: "tracking_confirmation", badgeKind: "tracking_check", detail: { orderNumber: "1" } }]]);
    reject("HomeTaskRow", [["판매 금액 0원", { ...unlinkedOrderRow, sortRevenue: { amount: 0, currency: "KRW" } }], ["상품 ID", { ...unlinkedOrderRow, representativeProductId: "p1" }], ["상품 수", { ...unlinkedOrderRow, productCount: 1 }], ["다른 배지", { ...unlinkedOrderRow, badge: { ...unlinkedOrderRow.badge!, kind: "tracking_check" } }],
      ["클레임 묶음", { ...unlinkedOrderRow, group: "stock_claim" }], ["옵션 자리 없음", without(unlinkedOrderRow, "optionName")], ["연결 줄 없음", without(unlinkedOrderRow, "listing")]]);
    expect(unlinkedOrderRow.listing).toEqual(listing);
    expect(contract.homeTask.unlinkedOrder).toMatchObject({ decision: "R376과 같다", sortRevenue: null, optionName: "판매처 옵션", rowKey: ["listing", "group"] });
    expect(api["x-home-v2-contract"].waitingOrders.excludes).toContain("ship_check_unanswered");
  });
  it("예외함의 값도 상품주문 하나이고 기한 둘이 함께 있다", () => {
    const exception: S["Exception"] = { id: "e", revision: 1, category: "송장", kind: "ship_check", state: "열림", productId: null, salesOptionId: null, productName: "사과", optionName: "3kg", causeType: "order_item", causeId: "order-1", affectedCount: 1, dueAt: nextAt, urgentAt: checkedAt, immediate: false,
      deferredUntil: null, reason: "이미 보냈는지 확인해 주세요.", actions: [], collectionScope: null, resolvedAt: null, resolutionReason: null };
    accept("Exception", [["기한 있음", exception], ["기한 모름", { ...exception, dueAt: null, urgentAt: null }]]);
    reject("Exception", [["기한만", { ...exception, urgentAt: null }], ["급한 때만", { ...exception, dueAt: null }], ["모르는데 긴급", { ...exception, dueAt: null, urgentAt: null, state: "긴급" }], ["클레임이 원인", { ...exception, causeType: "claim" }], ["두 건", { ...exception, affectedCount: 2 }]]);
  });
  it("기한은 다음 발주와 발송 기한 가운데 이른 것이고 예시가 계산과 같다", () => {
    type Point = { date: string; at: string | null } | null;
    const { candidates, pick, urgentAt, examples } = contract.deadline as { candidates: string[]; pick: string; urgentAt: { dispatchScheduleMinutesBefore: number; pick: string }; examples: { nextDispatch: string | null; shipping: Point; kind: string | null; urgentAt: string | null }[] };
    expect([candidates, pick, urgentAt.pick]).toEqual([["dispatch_schedule", "shipping"], "earliest", "earliest"]);
    const kst = (date: string, time: string) => Date.parse(`${date}T${time}+09:00`), due = (point: NonNullable<Point>) => point.at ? Date.parse(point.at) : kst(point.date, "23:59:59.999");
    // BR-014: 날짜만 알거나 18시 이후면 그날 15시, 12시부터 18시 전이면 09시, 12시 전이면 전날 15시다.
    const urgentShipping = (point: NonNullable<Point>) => { if (!point.at) return kst(point.date, "15:00:00"); const hour = new Date(Date.parse(point.at) + 9 * 3_600_000).getUTCHours(); return hour >= 18 ? kst(point.date, "15:00:00") : hour >= 12 ? kst(point.date, "09:00:00") : kst(point.date, "15:00:00") - 86_400_000; };
    for (const example of examples) {
      const { nextDispatch, shipping } = example;
      const list = [...(nextDispatch ? [{ kind: "dispatch_schedule", due: Date.parse(nextDispatch), urgent: Date.parse(nextDispatch) - urgentAt.dispatchScheduleMinutesBefore * 60_000 }] : []), ...(shipping ? [{ kind: "shipping", due: due(shipping), urgent: urgentShipping(shipping) }] : [])];
      const first = [...list].sort((a, b) => a.due - b.due)[0];
      expect([first?.kind ?? null, list.length ? new Date(Math.min(...list.map(item => item.urgent))).toISOString() : null], JSON.stringify(example)).toEqual([example.kind, example.urgentAt]);
    }
    expect(new Set(examples.map(row => row.kind))).toEqual(new Set(["dispatch_schedule", "shipping", null]));
  });
});

describe("③ 두 답", () => {
  const answer = operation("answerShipCheck"), refetch = operation("refetchOrderRecipient");
  const command = (shipCheck: unknown, state = "succeeded", extra: object = {}) => ({ id: "c", state, resourceId: "order-1", jobIds: [], acceptedAt: checkedAt, completedAt: checkedAt, errors: [], ...(shipCheck ? { shipCheck } : {}), ...extra });
  const next: Record<string, Next> = { next_dispatch: { kind: "next_dispatch", supplier: { supplierId: "s", name: "온담푸드" }, nextDispatch: { state: "scheduled", at: nextAt, asOf: checkedAt } }, self_dispatch: { kind: "self_dispatch", nextDispatch: { state: "scheduled", at: nextAt, asOf: checkedAt } },
    waiting_dispatch_time: { kind: "waiting_dispatch_time" }, mapping_required: { kind: "mapping_required" }, blocked: { kind: "blocked", reason: "recipient_unavailable" } };
  /** 다시 읽은 값으로 저장할지 정한다. 물을 때의 송장과 반품·교환이 같아야 한다. */
  const press = (asked: Seen, reread: Seen | null, given: "already_shipped" | "not_shipped") => {
    if (!reread) return "unconfirmed";
    const now = judge(reread).result;
    if (now === "dispatched") return "dispatched";
    if (now !== "ask") return "closed";
    const same = !unanswered({ ...reread, answered: { trackings: asked.tracking ? [asked.tracking] : [], claims: asked.claims ?? [] } }) && !!asked.tracking === !!reread.tracking;
    return same ? given === "already_shipped" ? "answered_shipped" : "answered_not_shipped" : "changed";
  };
  it("권한, CSRF, 멱등, 판, 오류 응답이 기존 주문 쓰기와 같다", () => {
    const sibling = operation("saveOrderTemplateValues");
    for (const item of [answer, refetch]) {
      for (const key of ["security", "tags", "parameters", "x-actor", "x-state-changing"]) expect(item[key], key).toEqual(sibling[key]);
      for (const status of ["400", "401", "403", "404", "412", "428", "429", "503"]) expect(item.responses[status], status).toEqual(sibling.responses[status]);
      expect(item["x-error-codes"]).toEqual({ "409": ["IDEMPOTENCY_KEY_REUSED", "INVALID_TRANSITION"], "412": ["VERSION_CONFLICT"] });
      expect(item.responses["202"]!.content["application/json"]!.schema).toEqual({ $ref: "#/components/schemas/CommandReceipt" });
      expect(item.responses["200"]).toBeUndefined();
      for (const status of ["202", "409"]) expect(item.responses[status]!.headers["Cache-Control"]).toEqual({ schema: { const: "no-store" } });
      expect(item.responses["202"]!.headers["Idempotency-Replayed"]).toBeDefined();
      expect(item["x-contract-availability"]).toContain("비개방");
      expect(item["x-privacy"]).toContain("받는 사람 정보를 응답, 결과, 오류, 로그에 싣지 않는다");
      expect(item.description).toContain("남의 주문과 없는 주문은 모두 404다");
      expect(item["x-idempotency"]).toMatchObject({ required: true, replay: "현재 권한 확인 뒤 처음 접수한 commandId 재생", conflictCode: "IDEMPOTENCY_KEY_REUSED" });
    }
    expect(answer.description).toContain("같은 키의 재전송은 처음 접수한 명령을 재생하고 판매처를 다시 읽지 않는다");
    expect(contract.answers.checkOrder).toEqual(["authorization", "replay", "reason_409", "revision_412", "marketplace_reread", "evidence_compare", "save"]);
    expect(answer.requestBody).toEqual({ required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ShipCheckAnswer" } } } });
    expect(refetch.requestBody).toBeUndefined();
    accept("ShipCheckAnswer", [["이미 보냄", { answer: "already_shipped" }], ["아직", { answer: "not_shipped" }]]);
    reject("ShipCheckAnswer", [["없음", {}], ["모르는 답", { answer: "unknown" }], ["송장을 적음", { answer: "already_shipped", trackingNumber: "1" }]]);
    for (const screen of ["SCR-01", "SCR-02"]) expect(api["x-screen-operations"][screen]).toEqual(expect.arrayContaining(shipCheckOperations));
  });
  it("전이가 기획과 같고 이미 보냈다는 답은 발송 시각을 모름으로 남긴다", () => {
    const listed = new Map(answer["x-state-transitions"].map(row => [row.id, row]));
    for (const [given, to] of [["already_shipped", "발송처리완료"], ["not_shipped", null]] as const) for (const [from, id] of Object.entries(contract.answers[given].transitions as Record<string, string>)) {
      const planned = transitions.get(id)!;
      expect([planned.from, planned.to], id).toEqual([from, to ?? from]);
      expect([listed.get(id)!.from, listed.get(id)!.to], id).toEqual([planned.from, planned.to]);
    }
    expect(contract.answers.already_shipped).toMatchObject({ dispatchedAt: null, payout: false, supplierNotice: false, excludedOrders: false });
    expect(transitions.get("TRN-ORD-67")!.effects).toContain("발송 시각은 모름으로 남김");
    expect(transitions.get("TRN-ORD-67")!.effects).toContain("송금할 금액에 넣지 않음");
    expect(contract.answers.stock.when).toContain("발송 전(발송 시각도 송장도 없음)이라고 확인한 시각이 수량을 센 시각보다 뒤일 때만");
  });
  it("누르는 순간의 판매처 값이 물을 때와 같을 때만 저장한다", () => {
    const asked: Seen = { tracking: mark("1") }, exchanged: Seen = { replacement: "marketplace", claims: [claim("c1")] };
    const cases: [string, Seen, Seen | null, string][] = [["같음", asked, asked, "saved"], ["같은 교환이 진행됨", exchanged, { ...exchanged, claims: [claim("c1", "COMPLETED_EXCHANGE")] }, "saved"], ["송장이 바뀜", asked, { tracking: mark("2") }, "changed"], ["새 교환이 옴", exchanged, { ...exchanged, claims: [claim("c1"), claim("c2")] }, "changed"],
      ["교환에 송장이 생김", exchanged, { ...exchanged, tracking: mark("1") }, "changed"], ["교환에서 송장이 없어짐", { ...exchanged, tracking: mark("1") }, exchanged, "changed"], ["발송이 확인됨", asked, { ...asked, dispatched: true }, "dispatched"], ["취소가 들어옴", asked, { ...asked, cancel: "open" }, "closed"], ["송장이 없어짐", asked, { tracking: null }, "closed"], ["읽지 못함", asked, null, "unconfirmed"]];
    const results = new Map((contract.results as { result: string; commandState: string; saved: boolean; taskAfter: string; operations: string[] }[]).map(row => [row.result, row]));
    for (const given of ["already_shipped", "not_shipped"] as const) for (const [label, before, now, expected] of cases) {
      const result = press(before, now, given), row = results.get(result)!;
      expect(result, label).toBe(expected === "saved" ? given === "already_shipped" ? "answered_shipped" : "answered_not_shipped" : expected);
      expect(row.saved, label).toBe(expected === "saved");
      expect(row.operations, label).toContain("answerShipCheck");
      check("Command", command({ result, checkedAt: result === "unconfirmed" ? null : checkedAt, ...(result === "answered_not_shipped" ? { next: next.next_dispatch } : {}) }, row.commandState), true, label);
    }
    expect([...results.keys()]).toEqual(schemas.ShipCheckResult.properties.result.enum);
    const table = [...section.matchAll(/^\| `(\w+)` \| `(succeeded|failed)` \| (함|안 함) \|/gm)];
    expect(table.map(row => [row[1], row[2], row[3] === "함"])).toEqual([...results.values()].map(row => [row.result, row.commandState, row.saved]));
  });
  it("결과의 값이 맞지 않으면 명세와 공용 스키마가 같이 거부한다", () => {
    const good: Example[] = [["이미 보냄", command({ result: "answered_shipped", checkedAt })], ...Object.entries(next).map(([kind, value]) => [`다음 ${kind}`, command({ result: "answered_not_shipped", checkedAt, next: value })] as Example), ["시각을 모르는 다음 발주", command({ result: "answered_not_shipped", checkedAt, next: { ...next.next_dispatch, nextDispatch: { state: "unknown", at: null, asOf: checkedAt } } })],
      ["빈칸으로 이어짐", command({ result: "recipient_fetched", checkedAt, next: { kind: "blocked", reason: "template_required_empty", missingColumnNames: ["받는분우편번호"] } })], ["공급처는 있고 시각이 없음", command({ result: "recipient_fetched", checkedAt, next: { kind: "waiting_dispatch_time", supplier: next.next_dispatch!.supplier } })],
      ["읽지 못함", command({ result: "unconfirmed", checkedAt: null }, "failed")], ["그 밖의 실패", command(null, "failed")], ["접수함", command(null, "accepted", { completedAt: null })]];
    const bad: Example[] = [["접수했는데 결과", command({ result: "changed", checkedAt }, "accepted", { completedAt: null })], ["실패인데 저장함", command({ result: "answered_shipped", checkedAt }, "failed")], ["읽지 못했는데 성공", command({ result: "unconfirmed", checkedAt: null })], ["읽지 못했는데 확인 시각", command({ result: "unconfirmed", checkedAt }, "failed")], ["확인 시각 없음", command({ result: "changed", checkedAt: null })],
      ["아직이라는 답에 갈 곳이 없음", command({ result: "answered_not_shipped", checkedAt })], ["이미 보냈는데 갈 곳", command({ result: "answered_shipped", checkedAt, next: next.next_dispatch })], ["바뀌었는데 갈 곳", command({ result: "changed", checkedAt, next: next.next_dispatch })], ["가져왔는데 정보를 모름", command({ result: "recipient_fetched", checkedAt, next: next.blocked })],
      ["공급처 없는 다음 발주", command({ result: "answered_not_shipped", checkedAt, next: without(next.next_dispatch!, "supplier") })], ["예정이 없는 다음 발주", command({ result: "answered_not_shipped", checkedAt, next: { ...next.next_dispatch, nextDispatch: { state: "none", at: null, asOf: checkedAt } } })], ["막혔는데 까닭이 없음", command({ result: "answered_not_shipped", checkedAt, next: { kind: "blocked" } })],
      ["칸 이름이 없는 양식 까닭", command({ result: "answered_not_shipped", checkedAt, next: { kind: "blocked", reason: "template_required_empty" } })], ["직접 출고에 공급처", command({ result: "answered_not_shipped", checkedAt, next: { ...next.self_dispatch, supplier: next.next_dispatch!.supplier } })], ["지금 확인의 결과와 함께", command({ result: "changed", checkedAt }, "succeeded", { marketplaceCheck: { result: "confirmed", checkedAt } })],
      ["받는 사람", command({ result: "recipient_fetched", checkedAt, next: next.next_dispatch, recipient: { name: "합성수취인" } })], ["송장번호", command({ result: "changed", checkedAt, tracking: observed })]];
    for (const [label, value] of good) { check("Command", value, true, label); expect(commandSchema.safeParse(value).success, label).toBe(true); }
    for (const [label, value] of bad) { check("Command", value, false, label); expect(commandSchema.safeParse(value).success, label).toBe(false); }
    expect(schemas.ShipCheckNext.properties.kind.enum).toEqual(Object.keys(next));
    for (const value of schemas.ShipCheckNext.properties.reason.enum) expect(schemas.HomeExcludedReason.enum).toContain(value);
  });
  it("받을 수 없는 사유를 하나씩 가르고 우선순위가 문서와 같다", () => {
    accept("ShipCheckConflict", [...contract.answers.reasons.map((code: string) => [code, reason(code)] as Example), ["다른 입력의 같은 키", { ...problem, code: "IDEMPOTENCY_KEY_REUSED" }]]);
    reject("ShipCheckConflict", [["사유 없음", problem], ["사유 둘", { ...problem, errors: [...reason("BATCH_SENDING").errors, ...reason("SHIP_CHECK_CLOSED").errors] }], ["모르는 사유", reason("CLAIM_OPEN")], ["판 충돌의 상태", { ...reason("BATCH_SENDING"), status: 412 }]]);
    accept("RecipientRefetchConflict", contract.refetch.reasons.map((code: string) => [code, reason(code)] as Example));
    reject("RecipientRefetchConflict", ["SHIP_CHECK_ANSWERED_SHIPPED", "BATCH_SENDING"].map(code => [code, reason(code)] as Example));
    const table = [...section.matchAll(/^\| (\d) \| `([A-Z_]+)` \|/gm)];
    expect(table.map(row => row[2])).toEqual(contract.answers.reasons);
    expect(table.map(row => Number(row[1]))).toEqual([1, 1, 2, 3, 4, 5]);
    expect(answer.description).toContain("이미 답함, 판매처를 읽는 중, 보내는 중, 닫힘, 대상 아님이다");
  });
  it("COPY의 글이 갈리는 경우마다 값이 다르다", () => {
    // 합성 문구 함수. 응답의 값만 받는다. 실제 화면 구현이 아니다. 글은 COPY(기획 PR #328)를 옮겨 적었다.
    const text = (value: { status?: number; errors?: { code: string }[]; state?: string; shipCheck?: Result }) => {
      if (value.status) return { SHIP_CHECK_ANSWERED_SHIPPED: "이미 보냈다고 답한 주문이에요", SHIP_CHECK_ANSWERED_NOT_SHIPPED: "아직 안 보냈다고 답한 주문이에요", SHIP_CHECK_IN_PROGRESS: "판매처에서 확인하는 중", BATCH_SENDING: "이 주문이 든 발주를 보내고 있어요. 결과가 나온 뒤 다시 확인해 주세요", SHIP_CHECK_CLOSED: "그사이 주문이 바뀌어 이 할 일은 닫혔어요. 지금 할 일을 확인해 주세요" }[value.errors![0]!.code];
      if (!value.shipCheck) return value.state === "failed" ? "저장하지 못했어요. 다시 눌러 주세요" : "판매처에서 확인하는 중";
      const { result, next: to } = value.shipCheck;
      if (to) return { next_dispatch: `${to.supplier?.name}의 다음 발주에 넣었어요${to.nextDispatch?.at ? ` · ${to.nextDispatch.at}` : ""}`, self_dispatch: `직접 출고할 주문에 넣었어요 · ${to.nextDispatch?.at}`, waiting_dispatch_time: "아직 안 보낸 주문으로 남겼어요. 발주 시각이 없어 기다려요", mapping_required: "아직 안 보낸 주문으로 남겼어요. 상품을 연결해 주세요", blocked: `아직 안 보낸 주문으로 남겼어요 · ${to.reason}` }[to.kind];
      return { answered_shipped: "발주하지 않고 끝냈어요", changed: "그사이 판매처의 내용이 바뀌었어요. 확인하고 다시 눌러 주세요", dispatched: "판매처에서 발송된 것을 확인했어요. 발주하지 않고 끝냈어요", closed: "그사이 주문이 바뀌어 이 할 일은 닫혔어요. 지금 할 일을 확인해 주세요", unconfirmed: "판매처에서 확인하지 못해 저장하지 않았어요. 잠시 뒤 다시 눌러 주세요" }[result as "changed"];
    };
    const simple = (result: string) => command({ result, checkedAt: result === "unconfirmed" ? null : checkedAt }, result === "unconfirmed" ? "failed" : "succeeded") as never;
    const finished = [...["answered_shipped", "changed", "dispatched", "closed", "unconfirmed"].map(simple), ...Object.values(next).map(value => command({ result: "answered_not_shipped", checkedAt, next: value }) as never), command({ result: "answered_not_shipped", checkedAt, next: { ...next.next_dispatch, nextDispatch: { state: "unknown", at: null, asOf: checkedAt } } }) as never, command(null, "failed") as never];
    for (const value of finished) check("Command", value);
    const texts = [...finished.map(text), ...["SHIP_CHECK_ANSWERED_SHIPPED", "SHIP_CHECK_ANSWERED_NOT_SHIPPED", "BATCH_SENDING"].map(code => text(reason(code)))];
    expect(texts).not.toContain(undefined);
    expect(new Set(texts).size).toBe(5 + 5 + 1 + 1 + 3);
    expect(text(reason("SHIP_CHECK_CLOSED"))).toBe(text(simple("closed")));
    expect(text(reason("SHIP_CHECK_IN_PROGRESS"))).toBe(text(command(null, "running") as never));
  });
});

describe("받는 사람 정보를 모를 때", () => {
  it("상품이 연결된 주문만 단계를 가지고 연결되지 않은 주문은 매칭 필요 하나다", () => {
    const stage = (value: string, patch: object = {}) => ({ ...askingOrder, recipient: unknownRecipient, shipCheck: { stage: value, reason: "tracking_only", tracking: observed }, ...patch });
    accept("OrderItem", [["묻는 중", askingOrder], ["정보를 모른 채 묻는 중", stage("asking")], ["연결되지 않은 주문을 묻는 중", stage("asking", { productId: null, fulfillmentState: "매칭필요" })], ["가져오는 중", stage("fetching_recipient")], ["가져오지 못함", stage("recipient_unavailable")], ["까닭이 사라진 뒤", stage("recipient_unavailable", { shipCheck: { stage: "recipient_unavailable", reason: null, tracking: null } })], ["열려 있지 않음", { ...askingOrder, shipCheck: null }], ["옛 서버", order]]);
    reject("OrderItem", [...["fetching_recipient", "recipient_unavailable"].flatMap(value => [[`${value} 정보를 앎`, stage(value, { recipient: order.recipient })], [`${value} 가린 정보`, stage(value, { recipient: { ...unknownRecipient, masked: true, maskAt: checkedAt } })], [`${value} 연결되지 않음`, stage(value, { productId: null })], [`${value} 매칭필요`, stage(value, { fulfillmentState: "매칭필요" })]] as Example[]),
      ...["신규", "발주보류", "발주전송됨", "발송처리완료", "이행중단"].map(fulfillmentState => [`${fulfillmentState}에서 물음`, { ...askingOrder, fulfillmentState }] as Example), ["우리 송장이 있음", { ...askingOrder, tracking: { ...answeredOrder.tracking, source: "seller" } }]]);
    expect(contract.recipient).toMatchObject({ appliesTo: { linked: true }, neverDispatchWhileUnknown: true, stages: { fetching: "fetching_recipient", failed: "recipient_unavailable" } });
    expect(scenarios.get("SCN-ORD-39")!.at(-1)).toContain("연결한 뒤에도 받는 사람 정보가 없으면 그때 “발송 확인” 1건으로 알린다");
  });
  it("빠진 까닭 둘이 클레임 보류 다음, 매칭 필요 앞이고 연결되지 않은 주문에는 가져오지 못함을 쓰지 않는다", () => {
    const reasons = (api["x-home-v2-contract"].excludedOrders.reasons as { reason: string; order: number }[]).map(row => row.reason);
    expect(reasons.slice(2, 7)).toEqual(["cancel_requested", "exchange_check", "ship_check", "recipient_unavailable", "mapping_required"]);
    const row: S["HomeExcludedOrderRow"] = { displayName: "사과", productId: "p1", reason: "ship_check", orderCount: 1, taskState: "available", taskId: "task-ship-check" };
    accept("HomeExcludedOrderRow", [["묻는 중", row], ["연결되지 않은 주문을 묻는 중", { ...row, productId: null }], ["가져오지 못함", { ...row, reason: "recipient_unavailable" }], ["할 일을 읽지 못함", { ...row, taskState: "uncollected", taskId: null }], ["연결되지 않고 정보도 없음", { ...row, productId: null, reason: "mapping_required" }]]);
    reject("HomeExcludedOrderRow", [["연결되지 않았는데 가져오지 못함", { ...row, productId: null, reason: "recipient_unavailable" }], ["묻는 중인데 할 일이 없음", { ...row, taskState: "none", taskId: null }], ["가져오지 못했는데 할 일이 없음", { ...row, reason: "recipient_unavailable", taskState: "none", taskId: null }], ["칸 이름", { ...row, missingColumnNames: ["우편번호"] }]]);
    expect(contract.excludedReasons).toEqual({ asking: "ship_check", fetching_recipient: "recipient_unavailable", recipient_unavailable: "recipient_unavailable", receivedFile: "세지 않음" });
    expect(api["x-home-v2-contract"].excludedOrders.notCounted).toContain("이미 보냈다고 답해 끝난 주문");
  });
});

describe("이미 보냈다고 답해 끝난 주문", () => {
  it("답한 시각만 있고 발송을 확인한 주문과 섞이지 않는다", () => {
    const absent = { ...unknownRecipient, notCollected: true }, closure = { phase: "before_order", confirmedAt: checkedAt, dispatchedAt: null, supplierDidNotShip: null };
    accept("OrderItem", [["판매처 송장", answeredOrder], ["송장 없음", { ...answeredOrder, tracking: null }], ["받는 사람을 받은 적 없음", { ...answeredOrder, recipient: absent }], ["가린 뒤", { ...answeredOrder, fulfillmentState: "수취인가림" }], ["가린 뒤에도 받은 적 없음", { ...answeredOrder, fulfillmentState: "수취인가림", recipient: absent }]]);
    reject("OrderItem", [["발송 확인 시각", { ...answeredOrder, tracking: { ...answeredOrder.tracking, confirmedAt: checkedAt } }], ["우리 송장", { ...answeredOrder, tracking: { ...answeredOrder.tracking, source: "seller" } }], ["판매처에서도 끝남", { ...answeredOrder, closedByMarketplace: closure }], ["아직 발주대기", { ...answeredOrder, fulfillmentState: "발주대기" }],
      ["물음이 남음", { ...answeredOrder, shipCheck: askingOrder.shipCheck }], ["답한 시각이 없음", { ...answeredOrder, closedByShipCheck: { answeredAt: null } }], ["누른 사람", { ...answeredOrder, closedByShipCheck: { answeredAt: checkedAt, answeredBy: "합성" } }], ["답한 주문이 아닌데 확인 시각이 없음", { ...answeredOrder, closedByShipCheck: null, closedByMarketplace: closure }]]);
  });
});

describe("받은 파일의 물음 (TRN-ORD-70, TRN-RET-26)", () => {
  type Counts = { canceled: number; shipped: number; heldReplacement: number; shipCheck: number };
  const fields = handoff.marketplaceShipped.counts as Record<keyof Counts | "overlap", string>;
  const kinds = ["canceled", "shipped", "heldReplacement", "shipCheck"] as const;
  const words = { canceled: "취소된 주문", shipped: "이미 발송된 주문", heldReplacement: "멈춰야 할 재발송", shipCheck: "이미 보냈는지 확인할 주문" };
  /** 받은 파일의 주문을 처음 맞는 하나에만 센다. held는 교환이 거부, 반품 전환, 철회로 끝난 우리 재발송이다. */
  const count = (orders: (Seen & { held?: boolean })[]) => {
    const counts: Counts = { canceled: 0, shipped: 0, heldReplacement: 0, shipCheck: 0 };
    // 우리 재발송도 취소가 오면 취소로 센다(TRN-CAN-31). 멈춰야 할 재발송보다 먼저다.
    for (const item of orders) { const result = judge({ ...item, inReceivedFile: true }).result; const kind = item.cancel && item.cancel !== "none" || result === "claim_hold" || result === "cancel_rules" ? "canceled" : result === "dispatched" ? "shipped" : item.held ? "heldReplacement" : result === "ask_received_file" ? "shipCheck" : null; if (kind) counts[kind]++; }
    return counts;
  };
  const batch = { id: "batch", revision: 1, supplierId: "supplier", supplierName: "공급처", scheduledAt: nextAt, state: "전달실패", channel: "manual", includedCount: 3, excludedCount: 0, lines: [], confirmationDueAt: null, deliveredAt: null, confirmedAt: null, lockedAt: null, expiresAt: null, previewFileId: null, deliveryEvidence: null, previewBatchRevision: null, deliveryPresentation: "file_delivery_required" };
  const asking = (counts: Partial<Counts>, patch: object = {}) => { const full = { canceled: 0, shipped: 0, heldReplacement: 0, shipCheck: 0, ...counts }, any = Object.values(full).some(value => value > 0);
    return { ...batch, manualHandoff: { currentFileId: "file", requiresDecision: any, canMarkDelivered: !any, kind: "file_delivery_required", dueAt: nextAt, urgentAt: nextAt, ...Object.fromEntries(kinds.map(kind => [fields[kind], full[kind]])), ...patch } }; };
  // COPY의 물음과 뺀 뒤의 말이다. 수만 받는다.
  const question = (counts: Counts) => { const present = kinds.filter(kind => counts[kind] > 0).map(kind => `${words[kind]} ${counts[kind]}건`); return present.length ? `받은 파일에 ${present.join(", ")}이 있어요. 파일을 이미 전했나요?` : null; };
  const plain: Seen = {}, held: Seen & { held: boolean } = { replacement: "ours", held: true }, sent: Seen = { tracking: mark("1") };
  it("넷을 겹치지 않게 세고 한 번만 묻는다", () => {
    expect(Object.values(fields).slice(0, 4)).toEqual(["cancelledOrderCount", "marketplaceShippedOrderCount", "heldReplacementOrderCount", "shipCheckOrderCount"]);
    const mixed = count([plain, { ...sent, cancel: "open" }, { ...sent, dispatched: true }, held, sent, { replacement: "marketplace", claims: [claim("c1")] }]);
    expect(mixed).toEqual({ canceled: 1, shipped: 1, heldReplacement: 1, shipCheck: 2 });
    expect(question(mixed)).toBe("받은 파일에 취소된 주문 1건, 이미 발송된 주문 1건, 멈춰야 할 재발송 1건, 이미 보냈는지 확인할 주문 2건이 있어요. 파일을 이미 전했나요?");
    expect(count([{ ...held, cancel: "open" }, held])).toEqual({ canceled: 1, shipped: 0, heldReplacement: 1, shipCheck: 0 });
    expect(question(count([plain, plain, sent]))).toBe("받은 파일에 이미 보냈는지 확인할 주문 1건이 있어요. 파일을 이미 전했나요?");
    accept("Batch", [["넷이 섞임", asking(mixed)], ...kinds.map(kind => [`${kind}만`, asking({ [kind]: 1 })] as Example), ["없음", asking({})]]);
    for (const kind of kinds.slice(1)) reject("Batch", [[`${kind} 있는데 묻지 않음`, asking({ [kind]: 1 }, { requiresDecision: false })], [`${kind} 묻는 중 전달함`, asking({ [kind]: 1 }, { canMarkDelivered: true })], [`${kind} 파일 없음`, asking({ [kind]: 1 }, { currentFileId: null })], [`${kind} null`, asking({ canceled: 1 }, { [fields[kind]]: null })]]);
    reject("Batch", [["까닭 없이 물음", asking({}, { requiresDecision: true, canMarkDelivered: false })]]);
  });
  it("묻는 동안 조건이 사라지거나 발송이 확인되거나 취소되면 물음이 바뀐다", () => {
    const changes = new Map((handoff.shipCheck.beforeAnswer as { change: string; countedAs: string | null }[]).map(row => [row.change, row.countedAs]));
    const to = (seen: Seen) => { const counts = count([plain, seen]), kind = kinds.find(key => counts[key] > 0); return kind ? fields[kind] : null; };
    expect(to(sent)).toBe("shipCheckOrderCount");
    expect(to({ tracking: null })).toBe(changes.get("condition_gone"));
    expect(to({ ...sent, dispatched: true })).toBe(changes.get("dispatched"));
    expect(to({ ...sent, cancel: "open" })).toBe(changes.get("cancel_opened"));
    expect([...changes.keys()]).toEqual(["condition_gone", "dispatched", "cancel_opened"]);
    // 다른 까닭이 남아 있으면 물음은 남고 그 수만 빠진다.
    expect(count([{ tracking: null }, { cancel: "open" }])).toEqual({ canceled: 1, shipped: 0, heldReplacement: 0, shipCheck: 0 });
    // 물음이 사라지면 같은 파일로 "전달함"을 다시 보인다.
    check("Batch", asking({}, { currentFileId: "file", canMarkDelivered: true }));
    expect(count([{ ...sent, answered: answeredWith(mark("1")) }])).toEqual({ canceled: 0, shipped: 0, heldReplacement: 0, shipCheck: 0 });
    for (const text of ["답하기 전에 조건이 사라지면 물음을 없애고 “전달함”을 다시 보이며", "발송된 것이 확인되면 TRN-ORD-61"]) expect(transitions.get("TRN-ORD-70")!.effects).toContain(text);
  });
  it("이미 전했으면 묻지 않고, 아직이면 빼서 묻고, 남는 주문이 없으면 발주서를 취소한다", () => {
    type Outcome = { answer: string; empty?: boolean; transitions: string[]; state: string; shipCheckTask: boolean; later: string };
    const [delivered, removed, empty] = handoff.shipCheck.outcomes as Outcome[];
    expect([delivered!.answer, delivered!.transitions, delivered!.state, delivered!.shipCheckTask]).toEqual(["already_delivered", ["TRN-PO-17", "TRN-ORD-08"], "발주전송됨", false]);
    // 이미 전한 주문은 발주한 뒤라 송장만으로 다시 묻지 않고, 발송이 확인되면 TRN-ORD-53이다.
    expect(judge({ ...sent, ordered: true }).result).toBe("continue");
    expect(judge({ ...sent, ordered: true, dispatched: true }).result).toBe("dispatched");
    expect(delivered!.later).toContain("TRN-ORD-53");
    expect([removed!.answer, removed!.transitions, removed!.state, removed!.shipCheckTask]).toEqual(["not_delivered", ["TRN-PO-33"], "발주대기", true]);
    expect([empty!.answer, empty!.empty, empty!.transitions, empty!.shipCheckTask]).toEqual(["not_delivered", true, ["TRN-PO-34"], true]);
    expect(judge(sent).result).toBe("ask");
    const answer = operation(handoff.shipCheck.answer);
    for (const id of [...delivered!.transitions, ...removed!.transitions, ...empty!.transitions, ...handoff.heldReplacement.notDelivered]) expect(answer["x-state-transitions"].map(row => row.id)).toContain(id);
    for (const id of ["TRN-PO-17", "TRN-ORD-53", "TRN-PO-33·34"]) expect(transitions.get("TRN-ORD-70")!.effects).toContain(id);
    expect(transitions.get("TRN-RET-26")!.effects).toContain("TRN-PO-33·34 뒤 TRN-ORD-05");
    expect(handoff.shipCheck.whilePending.markDelivered).toEqual({ status: 409, code: "INVALID_TRANSITION", reason: "HANDOFF_ANSWER_REQUIRED" });
    expect(handoff.shipCheck.task).toContain("만들지 않는다");
  });
  it("뺀 뒤의 말은 종류별 수로 고르고 새 파일을 받기 전까지만 온다", () => {
    const text = (counts: Record<string, number>) => { const names: Record<string, string> = { canceled: words.canceled, marketplaceShipped: words.shipped, heldReplacement: words.heldReplacement, shipCheck: words.shipCheck }, present = Object.entries(counts).filter(([, value]) => value > 0);
      return `${present.length === 1 ? names[present[0]![0]] : "주문"} ${present.reduce((sum, [, value]) => sum + value, 0)}건을 뺐어요. 파일을 새로 받아 전해 주세요`; };
    const none = { canceled: 0, marketplaceShipped: 0, heldReplacement: 0, shipCheck: 0 }, after = { currentFileId: null, canMarkDelivered: false };
    expect(text({ ...none, shipCheck: 2 })).toBe("이미 보냈는지 확인할 주문 2건을 뺐어요. 파일을 새로 받아 전해 주세요");
    expect(text({ ...none, canceled: 1, shipCheck: 2 })).toBe("주문 3건을 뺐어요. 파일을 새로 받아 전해 주세요");
    accept("Batch", [["하나를 뺌", asking({}, { ...after, removedByAnswer: { ...none, shipCheck: 2 } })], ["둘 이상을 뺌", asking({}, { ...after, removedByAnswer: { ...none, canceled: 1, shipCheck: 2 } })], ["옛 서버", asking({}, after)]]);
    reject("Batch", [["모두 0", asking({}, { ...after, removedByAnswer: none })], ["수가 빠짐", asking({}, { ...after, removedByAnswer: { shipCheck: 1 } })], ["새 파일을 받은 뒤", asking({}, { removedByAnswer: { ...none, shipCheck: 1 } })], ["묻는 중", asking({ shipCheck: 1 }, { ...after, removedByAnswer: { ...none, shipCheck: 1 } })]]);
  });
});

describe("⑤ 공급처가 보낸 것이 아니에요의 확인", () => {
  const mark = operation("markSupplierDidNotShip"), rule = shipped.supplierDidNotShip.confirmation as { compare: ("amountKrw" | "payoutCompleted")[]; changed: { status: number; code: string; reason: string; after: string; saves: string; returns: string }; path: Record<string, string>; unknownAmount: string; zeroAmount: { allowed: boolean; beforeCompletion: string; afterCompletion: string } };
  type Deduction = S["SupplierDidNotShipDeduction"];
  /** 본 값과 지금 값을 견준다. 다르면 저장하지 않고 409의 path를 준다. */
  const press = (seen: Deduction, now: Deduction) => { const changed = rule.compare.filter(key => seen[key] !== now[key]); return changed.length === 0 ? null : changed.length > 1 ? rule.path.both : rule.path[changed[0]!]; };
  const before = (amountKrw: number | null): Deduction => ({ amountKrw, payoutCompleted: false }), done = (amountKrw: number): Deduction => ({ amountKrw, payoutCompleted: true });
  it("금액이나 송금 완료 여부가 바뀌면 저장하지 않고 새 값을 준다", () => {
    const cases: [string, Deduction, Deduction, string | null][] = [["같음", before(10000), before(10000), null], ["모르는 채로 같음", before(null), before(null), null], ["0원으로 같음", before(0), before(0), null], ["금액이 바뀜", before(10000), before(12000), "/amountKrw"], ["알게 됨", before(null), before(10000), "/amountKrw"], ["모르게 됨", before(10000), before(null), "/amountKrw"], ["모름과 0원", before(null), before(0), "/amountKrw"],
      ["송금을 마침", before(10000), done(10000), "/payoutCompleted"], ["송금을 마치며 금액도 바뀜", before(null), done(9000), "/payoutCompleted"], ["송금 완료가 취소됨", done(10000), before(10000), "/payoutCompleted"], ["마친 뒤 일부를 조정함", done(10000), done(4000), "/amountKrw"]];
    for (const [label, seen, now, path] of cases) {
      check("SupplierDidNotShipDeduction", seen, true, label);
      expect(press(seen, now), label).toBe(path);
      if (path) check("SupplierDidNotShipPayoutChanged", { ...reason("PAYOUT_CHANGED", path), current: { orderRevision: 4, deduction: now } }, true, label);
    }
    expect(rule.changed).toMatchObject({ status: 409, code: "INVALID_TRANSITION", reason: "PAYOUT_CHANGED", after: "reasons", saves: "nothing", returns: "current" });
    const good = { ...reason("PAYOUT_CHANGED", "/amountKrw"), current: { orderRevision: 4, deduction: before(1) } };
    reject("SupplierDidNotShipPayoutChanged", [["새 값이 없음", without(good, "current")], ["새 판이 없음", { ...good, current: { deduction: before(1) } }], ["다른 사유", { ...good, errors: reason("STATE_NOT_ELIGIBLE").errors }], ["다른 상태", { ...good, status: 412 }], ["둘로 가름", { ...good, errors: [...good.errors, ...reason("PAYOUT_CHANGED", "/payoutCompleted").errors] }]]);
    expect(mark.responses["409"]!.content["application/problem+json"]!.schema).toEqual({ anyOf: [{ $ref: "#/components/schemas/SupplierDidNotShipConflict" }, { $ref: "#/components/schemas/SupplierDidNotShipPayoutChanged" }] });
    // 두 409는 서로의 모양으로 읽히지 않는다.
    check("SupplierDidNotShipConflict", good, false); check("SupplierDidNotShipPayoutChanged", reason("STATE_NOT_ELIGIBLE"), false);
    expect(mark.description).toContain("누를 수 없는 사유(409), 금액과 송금 완료 여부(409), 판(412)이다");
    expect(transitions.get("TRN-ORD-60")!.condition).toContain("그 사이 송금을 마쳤거나 금액이 바뀌었으면 다시 확인받음");
  });
  it("모름, 0원, 송금 완료를 다른 말로 가르고 0원이어도 완료 전이면 줄을 뺀다", () => {
    const text = ({ amountKrw, payoutCompleted }: Deduction) => amountKrw === null ? "이 주문을 빼요" : amountKrw === 0 ? "빠지는 돈은 없어요" : payoutCompleted ? `다음에 송금할 금액에서 ${amountKrw}원을 빼요` : `송금할 금액에서 ${amountKrw}원을 빼요`;
    expect(new Set([before(10000), before(0), before(null), done(10000)].map(text)).size).toBe(4);
    reject("SupplierDidNotShipDeduction", [["완료했는데 금액을 모름", { amountKrw: null, payoutCompleted: true }], ["음수", before(-1)], ["금액이 빠짐", { payoutCompleted: false }], ["완료 여부가 빠짐", { amountKrw: 1 }], ["완료 여부 모름", { amountKrw: 1, payoutCompleted: null }], ["소수", before(1.5)], ["다른 칸", { ...before(1), orderRevision: 1 }]]);
    expect(rule.zeroAmount).toEqual({ allowed: true, beforeCompletion: "줄을 뺀다", afterCompletion: "조정 행을 만들지 않는다" });
    expect(shippedSection).toMatch(/\| false \| 0 \| 확인된 0원 \| 0원이어도 그 줄을 뺀다 \|/);
    expect(shippedSection).toMatch(/\| true \| 0 \| .+ \| 조정 행을 만들지 않는다/);
    expect(rule.unknownAmount).toContain("0과 다르고");
  });
  it("주문 상세와 송금 줄이 같은 확인 값을 주고 이미 눌렀으면 주지 않는다", () => {
    const closure: S["MarketplaceClosure"] = { phase: "after_order", confirmedAt: checkedAt, dispatchedAt: null, supplierDidNotShip: { markedAt: null, deduction: before(10000) } };
    const line = { lineId: "l", productId: null, optionId: null, amountKrw: 10000, marketplaceTracking: { orderItemId: "o", orderRevision: 3, trackingKnown: true, supplierDidNotShip: { markedAt: null, deduction: before(10000) } } } satisfies policy["schemas"]["PayoutLine"];
    accept("MarketplaceClosure", [["누를 수 있음", closure], ["옛 서버", { ...closure, supplierDidNotShip: { markedAt: null } }]]);
    accept("PayoutLine", [["누를 수 있음", line]]);
    check("MarketplaceClosure", { ...closure, supplierDidNotShip: { markedAt: checkedAt, deduction: before(1) } }, false, "이미 누름");
    check("PayoutLine", { ...line, marketplaceTracking: { ...line.marketplaceTracking, supplierDidNotShip: { markedAt: checkedAt, deduction: before(1) } } }, false, "이미 누름");
  });
});

describe("송장 반영 확인의 다른 송장", () => {
  const absent = { state: "absent", tracking: null, checkedAt }, different = { state: "different", tracking: observed, checkedAt };
  it("다시 올리기를 보일지와 두 송장, 확인한 시각을 값으로 안다", () => {
    accept("MarketplaceTrackingObservation", [["없음", absent], ["다름", different], ["택배사 모름", { ...different, tracking: { ...observed, carrierCode: null } }]]);
    reject("MarketplaceTrackingObservation", [["다른데 송장이 없음", { ...different, tracking: null }], ["없는데 송장이 있음", { ...absent, tracking: observed }], ["확인 시각 없음", { ...absent, checkedAt: null }], ["모름", { ...absent, state: "unknown" }], ["번호 모름", { ...different, tracking: { ...observed, trackingNumber: null } }]]);
    const found = { result: "not_reflected", checkedAt, retryAfterSeconds: 0, observedMarketplaceTracking: different };
    accept("MarketplaceCheck", [["다름", found], ["없음", { ...found, observedMarketplaceTracking: absent }], ["옛 서버", without(found, "observedMarketplaceTracking")]]);
    reject("MarketplaceCheck", [["확인됨", { result: "confirmed", checkedAt, observedMarketplaceTracking: different }], ["읽지 못함", { ...found, result: "unconfirmed", checkedAt: null }]]);
    const shipment = { carrierCode: "CJ대한통운", trackingNumber: "9", receivedAt: checkedAt, uploadedAt: checkedAt, shipmentRevision: 1, orderRevision: 1 };
    const task = (badgeKind: string) => ({ ...shipCheckTask, processingAction: "tracking_apply_confirmation", taskKind: undefined, dueAt: null, deadline: null, badgeKind, detail: { orderNumber: "1", shipment: { ...shipment, observedMarketplaceTracking: different } } });
    check("HomeTask", task("tracking_apply_check")); check("HomeTask", task("tracking_check"), false, "다른 할 일");
    expect(shipped.trackingApply.observed.retryButton).toBe("absent일 때만. 필드가 없거나 different면 보이지 않는다");
  });
  it("올리지 않은 까닭 둘을 오류로 가른다", () => {
    const { retryConfirmedAbsent, recheckFailedBeforeRetry } = shipped.trackingApply, sync = operation("requestShipmentSync");
    expect([retryConfirmedAbsent, recheckFailedBeforeRetry].map(row => [row.status, row.code, row.reason])).toEqual([[409, "INVALID_TRANSITION", "MARKETPLACE_TRACKING_DIFFERS"], [409, "PREFLIGHT_FAILED", "MARKETPLACE_RECHECK_FAILED"]]);
    expect(recheckFailedBeforeRetry.uploaded).toBe(false);
    for (const row of [retryConfirmedAbsent, recheckFailedBeforeRetry]) { expect(sync["x-error-codes"]["409"]).toContain(row.code); expect(sync.description).toContain(row.reason); expect(shippedSection).toContain(`\`${row.reason}\``); check("Problem", { ...reason(row.reason, "/orderItemId"), code: row.code }); }
  });
});

describe("⑥ 공급처에 주는 것", () => {
  const entry: trade["schemas"]["InventoryLedgerEntry"] = { id: "l", optionId: "o", kind: "reversal", quantity: 2, balanceAfter: 5, sourceType: "trade_inbound_line", sourceId: "inbound-1", recordedAt: checkedAt, reversalReason: "supplier_did_not_ship" };
  it("되돌린 까닭은 공급처가 받은 발주 줄을 되돌린 줄에만 있고 판매자 이름, 금액, 누른 사람이 없다", () => {
    accept("InventoryLedgerEntry", [["보내지 않은 주문이라 되돌림", entry], ["그 밖의 되돌림", without(entry, "reversalReason")]]);
    reject("InventoryLedgerEntry", [["출고", { ...entry, kind: "dispatch", quantity: -2 }], ["취소 복원", { ...entry, kind: "cancel_restoration" }], ["직접 조정", { ...entry, sourceType: "manual", sourceId: null }], ["판매자의 주문줄", { ...entry, sourceType: "order_item" }], ["빠지는 줄", { ...entry, quantity: -2 }], ["0개", { ...entry, quantity: 0 }], ["null", { ...entry, reversalReason: null }], ["모르는 까닭", { ...entry, reversalReason: "other" }],
      ...["sellerName", "amountKrw", "amount", "actor", "markedBy", "markedAt", "orderNumber", "recipient"].map(field => [field, { ...entry, [field]: "합성" }] as Example)]);
    expect(transitions.get("TRN-ORD-60")!.effects).toContain("새 줄 “보내지 않은 주문이라 되돌림”으로 되돌림");
  });
  it("공급처가 읽는 스키마 어디에도 판매자만 보는 새 값이 없다", () => {
    const names = Object.keys(schemas).filter(name => /^(Trade|Portal)/.test(name)), seen = new Set<string>(), fields = new Set<string>();
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) return value.forEach(walk);
      if (!value || typeof value !== "object") return;
      for (const [key, child] of Object.entries(value)) {
        if (key === "$ref" && typeof child === "string") { const name = child.split("/")[3]!; if (child.startsWith("#/components/schemas/") && !seen.has(name)) { seen.add(name); walk(schemas[name]); } }
        else { if (key === "properties" && child && typeof child === "object") for (const field of Object.keys(child)) fields.add(field); walk(child); }
      }
    };
    for (const name of names) { seen.add(name); walk(schemas[name]); }
    expect(names.length).toBeGreaterThan(20); expect(fields).toContain("sellerShippedOnMarketplace");
    for (const field of ["shipCheck", "closedByShipCheck", "answeredAt", "deduction", "payoutCompleted", "observedMarketplaceTracking", "removedByAnswer", "shipCheckOrderCount", "heldReplacementOrderCount"]) expect(fields, field).not.toContain(field);
    for (const name of ["OrderItem", "HomeTask", "ShipCheckClosure", "ShipCheckStatus", "SupplierDidNotShipDeduction"]) expect(seen, name).not.toContain(name);
    expect(contract.supplierSees.never).toEqual(["판매자 이름", "금액", "누른 사람", "판매자의 답", "판매처 송장"]);
    const line = { id: "l", productName: "사과", optionName: "3kg", quantity: 1, recipient: { state: "redacted" }, revision: null, ownReplyIds: [], canConfirmNotShipped: false };
    check("TradeOrderDetailLine", line); reject("TradeOrderDetailLine", [["물음", { ...line, shipCheck: askingOrder.shipCheck }], ["답", { ...line, closedByShipCheck: { answeredAt: checkedAt } }], ["금액", { ...line, deduction: { amountKrw: 1, payoutCompleted: false } }]]);
  });
});

describe("⑦ 겹침과 켜는 순서", () => {
  it("새 필드는 모두 선택이고 없음의 뜻과 켜는 순서를 문서가 적는다", () => {
    for (const [name, fields] of Object.entries(shipCheckFields)) for (const field of fields) {
      expect(schemas[name].required ?? [], `${name}.${field}`).not.toContain(field);
      expect(`${schemas[name].properties[field].description}`, `${name}.${field}`).toMatch(/없으면|다른 할 일에는 없다/);
      expect(section + shippedSection, field).toContain(field);
    }
    for (const field of ["heldReplacementOrderCount", "shipCheckOrderCount", "removedByAnswer"]) { expect(schemas.Batch.properties.manualHandoff.required).not.toContain(field); expect(section).toContain(field); }
    expect(contract.enableOrder).toEqual(["contract", "storage", "web", "server_read", "server_actions", "collect"]);
    for (const text of ["맡을 작업 없음", "T277-242", "T277-243", "T277-277", "T277-304", "T277-115", "#304", "#320", "#322", "#328", "#330", "R438", "R444", "TRN-ORD-66~70"]) expect(section).toContain(text);
    for (const text of [section, JSON.stringify(contract), JSON.stringify(handoff)]) expect(text).not.toMatch(/기획 답 대기|이 계약에 아직 없다/);
    expect(shippedSection).not.toMatch(/고를 값이 없다|이 계약에 없다|이 계약에 아직 없다/);
  });
  it("기존 할 일과 주문은 새 필드 없이 그대로 맞는다", () => {
    check("OrderItem", order);
    check("HomeTask", { ...shipCheckTask, processingAction: "tracking_confirmation", taskKind: undefined, badgeKind: "tracking_check", dueAt: null, deadline: null, detail: { orderNumber: "1" } });
    check("Command", { id: "c", state: "succeeded", resourceId: null, jobIds: [], acceptedAt: checkedAt, completedAt: checkedAt, errors: [] });
  });
});
