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
const section = guide.slice(guide.indexOf("## 24. 발송 확인"), guide.indexOf("## 25. ")), shippedSection = guide.slice(guide.indexOf("## 22. "), guide.indexOf("## 23. "));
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
/** asked는 저장하지 못한 "이미 보냈어요"를 누르기 전에 마지막으로 물은 때의 값이다. */
type Seen = { asked?: Pick<Seen, "tracking" | "claims">; unknownState?: boolean; unsavedShipped?: boolean; replacement?: "none" | "ours" | "marketplace"; cancel?: "none" | "open" | "done"; dispatched?: boolean; ordered?: boolean; sending?: boolean; inReceivedFile?: boolean; tracking?: Tracking | null; claims?: Claim[]; answered?: Answered };
type Rule = { when: Record<string, unknown>; result: string; reason?: S["ShipCheckStatus"]["reason"]; reasonFrom?: string };
const rules = contract.judgement.rows as Rule[];
/** 위에서부터 처음 맞는 줄이다. 줄에 적힌 값을 견주지 못하면 시험이 실패한다. */
function firstRow<Row extends { when: Record<string, unknown> }>(rows: Row[], facts: Record<string, unknown>): Row {
  for (const row of rows) for (const key of Object.keys(row.when)) if (!(key in facts)) throw new Error(`판정에 쓰는 값이 없음: ${key}`);
  return rows.find(row => Object.entries(row.when).every(([key, value]) => facts[key] === value))!;
}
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
/** 저장하지 못한 답이 있으면 물을 때 보인 것도 답한 것으로 친다. */
const counted = ({ asked, answered = { trackings: [], claims: [] } }: Seen): Answered => ({ trackings: [...answered.trackings, ...(asked?.tracking ? [asked.tracking] : [])], claims: [...answered.claims, ...(asked?.claims ?? [])] });
function judge(seen: Seen): Rule {
  return firstRow(rules, { unknownState: false, unsavedShipped: false, replacement: "none", cancel: "none", dispatched: false, ordered: false, sending: false, inReceivedFile: false, ...seen, claim: (seen.claims ?? []).length > 0, tracking: seen.tracking != null, newEvidence: unanswered(seen.unsavedShipped ? { ...seen, answered: counted(seen) } : seen) });
}
type Shown = Pick<S["ShipCheckStatus"], "reason" | "tracking" | "trackingGone">;
const unsaved = contract.answers.unsavedShipped, again = unsaved.askedAgain.rows as { when: Record<string, unknown>; reason: Shown["reason"]; tracking: "asked" | "current"; trackingGone: boolean }[];
const sameClaim = (left: Claim, right: Claim) => left[claimKey] === right[claimKey];
/** 묻는 할 일에 보일 까닭과 송장. 묻지 않으면 null이다. */
function show(seen: Seen): Shown | null {
  const row = judge(seen), now = seen.tracking ?? null;
  if (row.result !== "ask") return null;
  if (row.reasonFrom === undefined) return { reason: row.reason!, tracking: now, trackingGone: false };
  expect(row.reasonFrom).toBe("answers.unsavedShipped.askedAgain");
  const { tracking = null, claims = [] } = seen.asked!;
  const how = firstRow(again, { claim: !claims.length ? "none" : claims.some(old => (seen.claims ?? []).some(item => sameClaim(old, item))) ? "present" : "gone", tracking: !tracking ? "none" : now && sameTracking(tracking, now) ? "present" : "gone" });
  return { reason: how.reason, tracking: how.tracking === "asked" ? tracking : now, trackingGone: how.trackingGone };
}
const mark = (trackingNumber: string, carrierCode: string | null = "CJ대한통운"): Tracking => ({ trackingNumber, carrierCode });
const claim = (externalClaimId: string | null, rawState = "REQUESTED_EXCHANGE", kind: Claim["kind"] = "EXCHANGE"): Claim => ({ externalClaimId, kind, rawState });
const answeredWith = (tracking: Tracking | null, ...claims: Claim[]): Answered => ({ trackings: tracking ? [tracking] : [], claims });

// ── 두 답을 접수하고 저장하는 표를 푸는 참조 함수 ──────────────────────────────────
type Given = "already_shipped" | "not_shipped";
type Now = Seen & { selfShip?: boolean };
type Pressed = Now & { given: Given; answered?: Answered; answeredAs?: "none" | "shipped" | "not_shipped"; task?: "open" | "closed" | "never"; inProgress?: boolean; ended?: boolean; staleRevision?: boolean };
const accepts = contract.answers.accept.rows as { when: Record<string, unknown>; reason?: string; accepted?: boolean }[], decides = contract.answers.decide.rows as { when: Record<string, unknown>; result: string }[];
/** 요청을 받은 때의 값으로 접수할지 본다. 접수하면 null, 아니면 사유다. */
function receive({ given, answeredAs = "none", ...seen }: Pressed) {
  const row = firstRow(accepts, { cancel: "none", ordered: false, sending: false, inReceivedFile: false, selfShip: false, task: "open", inProgress: false, ended: false, staleRevision: false, ...seen, answer: given, answered: answeredAs });
  return row.accepted ? null : row.reason!;
}
/** 다시 읽은 값으로 저장할지 정한다. null은 읽지 못했거나 제한 시각을 넘긴 것이다. before는 저장하지 못한 답으로 다시 물은 때 판매처에 있던 값이다. */
function decide(asked: Seen, reread: Now | null, given: Given, before: Seen = asked) {
  const now = reread ?? {}, past = now.answered ?? { trackings: [], claims: [] };
  const known: Answered = { trackings: [...past.trackings, ...(asked.tracking ? [asked.tracking] : [])], claims: [...past.claims, ...(asked.claims ?? [])] };
  // 예전에 답한 다른 송장으로 바뀐 것도 물을 때 보인 송장은 사라진 것이다.
  const has = (seen: Seen, tracking: Tracking) => !!seen.tracking && sameTracking(seen.tracking, tracking);
  const lost = (from: Seen, to: Seen) => !!from.tracking && !has(to, from.tracking) || (from.claims ?? []).some(old => !(to.claims ?? []).some(item => sameClaim(old, item)));
  // 다시 물을 때 이미 사라져 있던 것은 세지 않고, 그것이 다시 나타났으면 물을 때와 다르다.
  const back = !!asked.tracking && !has(before, asked.tracking) && has(now, asked.tracking) || (asked.claims ?? []).some(old => !(before.claims ?? []).some(item => sameClaim(old, item)) && (now.claims ?? []).some(item => sameClaim(old, item)));
  const gone = lost(before, now) || back;
  return firstRow(decides, { ordered: false, sending: false, inReceivedFile: false, selfShip: false, ...now, answer: given, read: reread ? "ok" : "failed", judgement: judge({ ...now, unsavedShipped: false }).result, evidence: unanswered({ ...now, answered: known }) ? "new" : gone ? "gone" : "same" }).result;
}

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
    ["모르는 판매처 상태와 송장", { unknownState: true, tracking: mark("1") }, "stop"], ["모르는 판매처 상태", { unknownState: true }, "stop"], ["모르는 판매처 상태와 재발송의 교환", { unknownState: true, replacement: "marketplace", claims: [claim("c1")] }, "stop"], ["발주한 뒤 모르는 판매처 상태", { unknownState: true, ordered: true }, "stop"], ["우리 재발송의 모르는 상태", { unknownState: true, replacement: "ours" }, "not_applicable"],
    ["받은 파일의 송장만", { inReceivedFile: true, tracking: mark("1") }, "ask_received_file", "tracking_only"], ["받은 파일의 재발송 교환", { inReceivedFile: true, replacement: "marketplace", claims: [claim("c1")] }, "ask_received_file", "exchange_replacement_claim"], ["받은 파일의 발송된 주문", { inReceivedFile: true, dispatched: true }, "dispatched"],
  ];
  it("경우마다 판정과 까닭이 맞고 물으면 할 일, 아니면 없다", () => {
    for (const [label, seen, result, why] of cases) expect([judge(seen).result, judge(seen).reason], label).toEqual([result, why]);
    expect(new Set(rules.map(row => row.result))).toEqual(new Set(["not_applicable", "cancel_rules", "claim_hold", "wait_batch_result", "dispatched", "continue", "ask", "ask_received_file", "stop"]));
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
    const words: Record<string, string> = { not_applicable: "쓰지 않는다", cancel_rules: "지금의 취소 규칙", claim_hold: "클레임 보류", stop: "자동 진행을 멈춘다", wait_batch_result: "보내기 결과가 나온 뒤", dispatched: "발송됨으로 끝낸다", continue: "종전 흐름", ask: "**묻는다**", ask_received_file: "받은 파일의 물음" };
    expect(rows.map(row => Number(row[1]))).toEqual(rules.map((_, index) => index + 1));
    rules.forEach((rule, index) => { expect(rows[index]![3], `${index + 1}`).toContain(words[rule.result]); if (rule.result === "ask") expect(rows[index]![3]).toContain(rule.reasonFrom ? "저장하지 못한 답으로 다시 묻는 때" : `\`${rule.reason}\``); });
  });
});

describe("③ 다시 묻는 때", () => {
  const replacement = { replacement: "marketplace" } as const;
  it("마지막으로 읽은 상태와 견주어, 답한 뒤 철회되고 같은 번호로 다시 접수되면 묻는다", () => {
    /** 읽은 순서대로 판정한다. 묻지 않은 읽기는 답한 반품·교환의 상태를 새로 적는다. */
    const follow = (answered: Claim, ...reads: Claim[]) => { let last = answered; return reads.map(now => { const { result } = judge({ ...replacement, claims: [now], answered: answeredWith(null, last) }); if (contract.reask.claim.comparedWith === "last_read") last = now; return result; }); };
    const open = claim("c1");
    for (const ended of ["withdrawn", "rejected"] as const) {
      const over = { ...claim("c1", "ENDED"), ended };
      expect(follow(open, over, open), ended).toEqual(["continue", "ask"]);
      expect(follow(open, over, over, open), ended).toEqual(["continue", "continue", "ask"]);
      expect(follow(open, open, over), ended).toEqual(["continue", "continue"]);
    }
    expect(follow(open, { ...open, ended: "completed" }, open)).toEqual(["continue", "continue"]);
    expect(section).toContain("답한 때의 상태가 아니라 마지막으로 읽은 상태와 견준다");
    expect(section).toMatch(/\| 열린 반품·교환에 답한 뒤 철회나 거부로 끝나고, 같은 번호로 다시 접수됨 \| 묻는다 \|/);
  });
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
  /** 저장하지 못한 "이미 보냈어요"로 다시 묻는 값의 짝(R452). 홈과 주문 상세가 같은 규칙이다. */
  const reasked: [string, object, boolean][] = [
    ["까닭과 송장이 사라짐", { reason: "shipped_answer_unsaved", trackingGone: true }, true], ["반품·교환만 사라지고 송장이 남음", { reason: "shipped_answer_unsaved" }, true], ["송장만 사라지고 반품·교환이 남음", { reason: "exchange_replacement_claim", trackingGone: true }, true], ["처음부터 송장이 없던 재발송", { reason: "shipped_answer_unsaved", tracking: null }, true],
    ["송장만인데 송장이 사라짐", { trackingGone: true }, false], ["사라진 송장의 값이 없음", { reason: "shipped_answer_unsaved", tracking: null, trackingGone: true }, false], ["교환인데 사라진 송장의 값이 없음", { reason: "exchange_replacement_claim", tracking: null, trackingGone: true }, false], ["사라졌는지 모름", { trackingGone: null }, false],
    ...(["fetching_recipient", "recipient_unavailable"] as const).flatMap(stage => [[`${stage}에 저장하지 못한 답`, { stage, reason: "shipped_answer_unsaved" }, false], [`${stage}에 사라진 송장`, { stage, reason: "exchange_replacement_claim", trackingGone: true }, false], [`${stage}에 까닭 없이 사라진 송장`, { stage, reason: null, trackingGone: true }, false]] as [string, object, boolean][])];
  it("상품주문 하나가 1건이고 두 까닭과 세 단계를 가른다", () => {
    accept("HomeTask", [["송장만", shipCheckTask], ["택배사 모름", detail({ tracking: { ...observed, carrierCode: null } })], ["교환 재발송, 송장 없음", detail(exchange)], ["교환 재발송, 송장 있음", detail({ reason: "exchange_replacement_claim" })], ...reasked.map(([label, patch, valid]) => [label, detail(patch), valid] as const).filter(row => row[2]).map(([label, value]) => [label, value] as Example), ["급함", { ...shipCheckTask, ...urgent }],
      ["직접 주문", { ...shipCheckTask, detail: { ...shipCheckTask.detail, orderNumber: null } }], ["발송 기한 모름", detail({ shippingDeadline: null })], ["기한을 모두 모름", { ...detail({ shippingDeadline: null }), deadline: null, dueAt: null }],
      ["가져오는 중", detail({ stage: "fetching_recipient" })], ["가져오지 못함", detail({ stage: "recipient_unavailable" })], ["까닭이 사라진 뒤 가져오는 중", detail({ stage: "fetching_recipient", reason: null, tracking: null })]]);
    reject("HomeTask", [...reasked.filter(row => !row[2]).map(([label, patch]) => [label, detail(patch)] as Example), ["사라졌는지 빠짐", { ...shipCheckTask, detail: { ...shipCheckTask.detail, shipCheck: without(shipCheckDetail, "trackingGone") } }], ["묻는데 까닭이 없음", detail({ reason: null })], ["송장만인데 송장이 없음", detail({ tracking: null })], ["모르는 단계", detail({ stage: "waiting" })], ["판이 없음", { ...shipCheckTask, detail: { ...shipCheckTask.detail, shipCheck: without(shipCheckDetail, "orderRevision") } }],
      ["받는 사람", detail({ recipient: unknownRecipient })], ["받는 사람 이름", detail({ recipientName: "합성수취인" })], ["상세가 없음", without(shipCheckTask, "detail")], ["상태를 읽은 시각이 없음", detail({ marketplaceCheckedAt: null })],
      ["두 건", { ...shipCheckTask, affectedCount: 2 }], ["발주서로 묶음", { ...shipCheckTask, target: { ...shipCheckTask.target, kind: "batch" } }], ["클레임으로 묶음", { ...shipCheckTask, target: { ...shipCheckTask.target, kind: "claim" } }], ["클레임 분류", { ...shipCheckTask, category: "클레임" }], ["송장 분류", { ...shipCheckTask, category: "송장" }],
      ["상품과 무관", { ...shipCheckTask, relation: "unrelated", products: [] }], ["상품 없음", { ...shipCheckTask, products: [] }], ["다른 배지", { ...shipCheckTask, badgeKind: "tracking_check" }], ["배지 모름", { ...shipCheckTask, badgeKind: null }], ["다른 처리 동작", { ...shipCheckTask, processingAction: "tracking_input" }],
      ["종류 없이 배지만", without(shipCheckTask, "taskKind")], ["다른 종류의 상세", { ...shipCheckTask, taskKind: "self_ship_tracking_required", processingAction: "self_ship_tracking_required", badgeKind: "tracking_input" }],
      ["공급처의 답", { ...shipCheckTask, detail: { ...shipCheckTask.detail, supplierAnswer: null } }], ["우리 송장", { ...shipCheckTask, detail: { ...shipCheckTask.detail, shipment: null } }]]);
  });
  it("주문 상세의 물음도 까닭과 송장이 맞아야 한다", () => {
    const status: S["ShipCheckStatus"] = { stage: "asking", reason: "tracking_only", tracking: observed, trackingGone: false };
    accept("ShipCheckStatus", [["송장만", status], ["교환 재발송, 송장 없음", { ...status, reason: "exchange_replacement_claim", tracking: null }], ["까닭이 사라짐", { stage: "recipient_unavailable", reason: null, tracking: null, trackingGone: false }]]);
    for (const [label, patch, valid] of reasked) check("ShipCheckStatus", { ...status, ...patch }, valid, label);
    expect(schemas.ShipCheckStatus.properties.reason.enum).toEqual(["tracking_only", "exchange_replacement_claim", "shipped_answer_unsaved", null]);
    reject("ShipCheckStatus", [["송장만인데 송장이 없음", { ...status, tracking: null }], ["묻는데 까닭이 없음", { ...status, reason: null }], ["모르는 까닭", { ...status, reason: "closed_claim" }], ["송장이 빠짐", without(status, "tracking")], ["사라졌는지 빠짐", without(status, "trackingGone")]]);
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
    const exception: S["Exception"] = { id: "e", revision: 1, category: "발주·상품", kind: "ship_check", state: "열림", productId: null, salesOptionId: null, productName: "사과", optionName: "3kg", causeType: "order_item", causeId: "order-1", affectedCount: 1, dueAt: nextAt, urgentAt: checkedAt, immediate: false,
      deferredUntil: null, reason: "이미 보냈는지 확인해 주세요.", actions: [], collectionScope: null, resolvedAt: null, resolutionReason: null };
    expect([contract.category, contract.categoryCount, shipCheckTask.category]).toEqual(["발주·상품", "HomeCategoryCounts.preparation", exception.category]);
    expect(schemas.HomeCategoryCounts.properties.preparation.description).toBe(contract.category);
    expect(section).toMatch(/`category=발주·상품`.+분류별 건수는 `preparation`에 센다/);
    accept("Exception", [["기한 있음", exception], ["기한 모름", { ...exception, dueAt: null, urgentAt: null }]]);
    reject("Exception", [["기한만", { ...exception, urgentAt: null }], ["급한 때만", { ...exception, dueAt: null }], ["모르는데 긴급", { ...exception, dueAt: null, urgentAt: null, state: "긴급" }], ["클레임이 원인", { ...exception, causeType: "claim" }], ["두 건", { ...exception, affectedCount: 2 }], ["송장 분류", { ...exception, category: "송장" }], ["바로 처리할 것", { ...exception, immediate: true }]]);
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

describe("발송 확인의 판매처 (T277-363)", () => {
  const tasks = [shipCheckTask, unlinkedShipCheckTask];
  const channel = { salesSourceId: listing.salesSourceId, name: "토스쇼핑" };
  const anotherChannel = { salesSourceId: "source-2", name: "스마트스토어" };

  it("연결·미연결 주문은 주문의 판매처 하나 또는 null을 받는다", () => {
    for (const task of tasks) {
      check("HomeTask", { ...task, salesChannels: [channel] }, true, `${task.relation}의 판매처`);
      check("HomeTask", { ...task, salesChannels: null }, true, `${task.relation}의 판매처를 모름`);
    }
    expect(contract.homeTask.salesChannels).toMatchObject({
      field: "HomeTask.salesChannels",
      relations: ["product", "unlinked_order"],
      source: "order_items.sales_source_id",
    });
  });

  it("연결·미연결 주문 모두 빈 목록과 판매처 둘을 거부한다", () => {
    for (const task of tasks) {
      check("HomeTask", { ...task, salesChannels: [] }, false, `${task.relation}의 빈 목록`);
      check("HomeTask", { ...task, salesChannels: [channel, anotherChannel] }, false, `${task.relation}의 판매처 둘`);
    }
  });

  it("판매처 이름은 상세 맨 위와 같고 이름을 모르면 판매처라고 적는다", () => {
    const heading = "상세 맨 위 “{판매처} · 주문번호”와 같은 이름";
    const fallback = "null이거나 옛 응답에서 빠졌으면 화면은 “판매처”를 쓴다. 상품 전체의 판매처로 채우지 않는다.";
    expect(contract.homeTask.salesChannels.name).toContain(`sales_sources.label. COPY의 ${heading}`);
    expect(contract.homeTask.salesChannels.fallback).toBe(fallback);
    expect(section).toContain(`\`sales_sources.label\`이며, [COPY](../COPY.md)의 ${heading}`);
    expect(section).toContain(fallback);
    const copy = read("docs/COPY.md");
    expect(copy.split("\n").find(line => line.startsWith("| 발송 확인의 상세 |"))).toContain(`${heading}, 모르면: 판매처`);
    expect(copy.split("\n").find(line => line.startsWith("| 〃 두 답을 누른 동안과 저장하지 못함 |"))).toContain("{판매처}는 위 줄과 같음(모르면: 판매처)");
  });

  it("옛 응답의 판매처 생략을 두 관계에서 받는다", () => {
    for (const task of tasks) check("HomeTask", without(task, "salesChannels"), true, task.relation);
    expect(contract.homeTask.salesChannels.omitted).toBe("옛 응답의 필드 생략을 허용한다.");
    expect(section).toContain("필드 생략은 §21의 선택 필드 호환 관례에 따라 받는다.");
  });

  it("다른 할 일은 판매처 생략, null, 빈 목록, 여러 판매처를 계속 받는다", () => {
    const task = { ...shipCheckTask, processingAction: "tracking_confirmation", taskKind: undefined, badgeKind: "tracking_check", detail: { orderNumber: "1" } };
    accept("HomeTask", [["생략", without(task, "salesChannels")], ["모름", { ...task, salesChannels: null }],
      ["확인된 없음", { ...task, salesChannels: [] }], ["여러 판매처", { ...task, salesChannels: [channel, anotherChannel] }]]);
  });
});

describe("③ 두 답", () => {
  const answer = operation("answerShipCheck"), refetch = operation("refetchOrderRecipient");
  const command = (shipCheck: unknown, state = "succeeded", extra: object = {}) => ({ id: "c", state, resourceId: "order-1", jobIds: [], acceptedAt: checkedAt, completedAt: checkedAt, errors: [], ...(shipCheck ? { shipCheck } : {}), ...extra });
  const next: Record<string, Next> = { next_dispatch: { kind: "next_dispatch", supplier: { supplierId: "s", name: "온담푸드" }, nextDispatch: { state: "scheduled", at: nextAt, asOf: checkedAt } }, self_dispatch: { kind: "self_dispatch", nextDispatch: { state: "scheduled", at: nextAt, asOf: checkedAt } },
    waiting_dispatch_time: { kind: "waiting_dispatch_time" }, mapping_required: { kind: "mapping_required" }, blocked: { kind: "blocked", reason: "recipient_unavailable" } };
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
    expect(contract.answers.stock.when).toContain("발송 전(발송 상태도 발송 시각도 송장도 없음)이라고 확인한 시각이 수량을 센 시각보다 뒤일 때만");
  });
  const results = new Map((contract.results as { result: string; commandState: string; saved: boolean; taskAfter: string; operations: string[] }[]).map(row => [row.result, row]));
  const supplier = { supplierId: "s", name: "온담푸드" };
  const finish = (result: string) => command({ result, checkedAt: result === "unconfirmed" ? null : checkedAt, ...(["answered_not_shipped", "recipient_fetched"].includes(result) ? { next: next.next_dispatch } : {}), ...(result === "already_ordered" ? { supplier } : {}) }, results.get(result)!.commandState);
  it("다시 읽은 값으로 저장할지 정한다. 이미 보냈다는 답은 까닭이 사라져도 저장한다", () => {
    const asked: Seen = { tracking: mark("1") }, exchanged: Seen = { replacement: "marketplace", claims: [claim("c1")] }, both: Seen = { ...exchanged, tracking: mark("1") };
    // [경우, 물을 때, 다시 읽은 값, 이미 보냈어요, 아직 안 보냈어요]
    const cases: [string, Seen, Now | null, string, string][] = [["같음", asked, asked, "saved", "saved"], ["같은 교환이 진행됨", exchanged, { ...exchanged, claims: [claim("c1", "COMPLETED_EXCHANGE")] }, "saved", "saved"], ["송장이 바뀜", asked, { tracking: mark("2") }, "changed", "changed"], ["새 교환이 옴", exchanged, { ...exchanged, claims: [claim("c1"), claim("c2")] }, "changed", "changed"], ["다른 교환으로 바뀜", exchanged, { ...exchanged, claims: [claim("c2")] }, "changed", "changed"],
      ["교환에 송장이 생김", exchanged, both, "changed", "changed"], ["교환에서 송장이 없어짐", both, exchanged, "saved", "changed"], ["교환 표시만 없어지고 송장이 남음", both, { replacement: "marketplace", tracking: mark("1") }, "saved", "changed"], ["송장이 없어짐", asked, { tracking: null }, "saved", "closed"], ["교환 표시가 없어짐", exchanged, { replacement: "marketplace" }, "saved", "closed"],
      ["발송이 확인됨", asked, { ...asked, dispatched: true }, "dispatched", "dispatched"], ["취소가 들어옴", asked, { ...asked, cancel: "open" }, "closed", "closed"], ["까닭이 사라지고 취소가 들어옴", asked, { cancel: "open" }, "closed", "closed"], ["취소가 끝남", asked, { ...asked, cancel: "done" }, "closed", "closed"],
      ["보내는 중", asked, { sending: true }, "batch_sending", "closed"], ["이미 보낸 발주서에 들어감", asked, { ordered: true }, "already_ordered", "closed"], ["발주한 뒤 발송됨", asked, { ordered: true, dispatched: true }, "already_ordered", "dispatched"], ["받은 발주 파일에 들어감", asked, { ...asked, inReceivedFile: true }, "already_ordered", "closed"], ["직접 출고하는 발주에 들어감", asked, { ordered: true, selfShip: true }, "closed", "closed"],
      ["모르는 판매처 상태", asked, { ...asked, unknownState: true }, "unconfirmed", "unconfirmed"], ["까닭이 사라지고 모르는 상태", asked, { unknownState: true }, "unconfirmed", "unconfirmed"], ["읽지 못함", asked, null, "unconfirmed", "unconfirmed"]];
    for (const [label, before, now, shippedResult, notShipped] of cases) for (const [given, expected] of [["already_shipped", shippedResult], ["not_shipped", notShipped]] as const) {
      const result = decide(before, now, given), row = results.get(result)!;
      expect(result, `${label} ${given}`).toBe(expected === "saved" ? given === "already_shipped" ? "answered_shipped" : "answered_not_shipped" : expected);
      expect(row.saved, label).toBe(expected === "saved");
      expect(row.operations, label).toContain("answerShipCheck");
      check("Command", finish(result), true, label);
    }
    expect(contract.answers.tracking.gone).toContain("이력에만 남긴다. OrderItem.tracking은 null이다");
    check("OrderItem", { ...answeredOrder, tracking: null }, true, "송장이 사라진 채 끝남");
  });
  it("결과마다 저장 여부와 할 일의 뒤가 정해져 있고 API.md와 같다", () => {
    expect(Object.fromEntries([...results.values()].map(row => [row.result, [row.saved, row.taskAfter, row.operations.length === 2 ? "both" : row.operations[0]]]))).toEqual({
      answered_shipped: [true, "closed", "answerShipCheck"], answered_not_shipped: [true, "by_next", "answerShipCheck"], recipient_fetched: [true, "closed", "refetchOrderRecipient"], changed: [false, "asking", "both"], dispatched: [false, "closed", "both"],
      already_ordered: [false, "closed", "answerShipCheck"], batch_sending: [false, "closed", "answerShipCheck"], closed: [false, "closed", "both"], unconfirmed: [false, "unchanged", "both"] });
    expect([...results.keys()]).toEqual(schemas.ShipCheckResult.properties.result.enum);
    const words: Record<string, string> = { closed: "닫힘", by_next: "`next`에 따름", asking: "묻는 중", unchanged: "그대로" };
    const table = [...section.matchAll(/^\| `(\w+)` \| `(succeeded|failed)` \| (함|안 함) \| (.+?) \|/gm)];
    expect(table.map(row => [row[1], row[2], row[3] === "함", row[4]])).toEqual([...results.values()].map(row => [row.result, row.commandState, row.saved, words[row.taskAfter]]));
  });
  it("이미 보냈다고 답한 주문이 다시 발주되는 길이 없다", () => {
    const asked: Seen = { tracking: mark("1") }, gone: Seen = {}, closed = { task: "closed", staleRevision: true } as const;
    // [경우, 누를 때의 값, 접수하지 않는 사유, 다시 읽은 값, 결과, 그 뒤 판매처의 값, 그 뒤의 판정]
    const cases: [string, Omit<Pressed, "given">, string | null, Now | null, string | null, Seen, string | null][] = [
      ["까닭이 사라짐", { ...asked }, null, gone, "answered_shipped", gone, null],
      ["정기 수집이 먼저 닫음", { ...gone, ...closed }, null, gone, "answered_shipped", gone, null],
      ["먼저 닫았는데 다시 읽지 못함", { ...gone, ...closed }, null, null, "unconfirmed", gone, "ask"],
      ["다른 송장으로 바뀜", { ...asked }, null, { tracking: mark("2") }, "changed", { tracking: mark("2") }, "ask"],
      ["다른 송장으로 바뀐 뒤 그 송장도 사라짐", { ...asked }, null, { tracking: mark("2") }, "changed", gone, "ask"],
      ["취소가 들어옴", { ...asked }, null, { ...asked, cancel: "open" }, "closed", { ...asked, cancel: "open" }, "claim_hold"],
      ["취소가 들어온 뒤 까닭이 사라지고 철회됨", { ...asked }, null, { cancel: "open" }, "closed", gone, "ask"],
      ["누르기 전에 취소가 들어옴", { cancel: "open", ...closed }, "SHIP_CHECK_CLOSED", null, null, { cancel: "open" }, null],
      ["발송이 확인됨", { ...asked }, null, { ...asked, dispatched: true }, "dispatched", { ...asked, dispatched: true }, "dispatched"],
      ["누르기 전에 발송이 확인됨", { ended: true, ...closed }, "SHIP_CHECK_CLOSED", null, null, { dispatched: true }, null],
      ["누르기 전부터 보내는 중", { sending: true, ...closed }, "BATCH_SENDING", null, null, { sending: true }, null],
      ["읽는 동안 보내기 시작함", { ...gone, ...closed }, null, { sending: true }, "batch_sending", { sending: true }, "wait_batch_result"],
      ["읽는 동안 보내기 시작했고 보내지 못함", { ...gone, ...closed }, null, { sending: true }, "batch_sending", gone, "ask"],
      ["누르기 전에 이미 보낸 발주서", { ordered: true, ...closed }, "SHIP_CHECK_ALREADY_ORDERED", null, null, { ordered: true }, null],
      ["읽는 동안 이미 보낸 발주서", { ...gone, ...closed }, null, { ordered: true }, "already_ordered", { ordered: true }, "continue"],
      ["보낸 발주서가 불가로 돌아옴", { ...gone, ...closed }, null, { ordered: true }, "already_ordered", gone, "ask"],
      ["누르기 전에 받은 발주 파일", { inReceivedFile: true, ...closed }, "SHIP_CHECK_ALREADY_ORDERED", null, null, { inReceivedFile: true }, null],
      ["읽는 동안 받은 발주 파일", { ...gone, ...closed }, null, { inReceivedFile: true }, "already_ordered", { inReceivedFile: true }, "ask_received_file"],
      ["받은 파일에서 뺌", { ...gone, ...closed }, null, { inReceivedFile: true }, "already_ordered", gone, "ask"],
      ["읽지 못함", { ...asked }, null, null, "unconfirmed", gone, "ask"],
      ["모르는 판매처 상태", { ...asked }, null, { unknownState: true }, "unconfirmed", { unknownState: true }, "stop"],
    ];
    for (const [label, before, why, reread, expected, later, then] of cases) {
      expect(receive({ ...before, given: "already_shipped" }), label).toBe(why);
      if (why) continue;
      const result = decide(asked, reread, "already_shipped");
      expect(result, label).toBe(expected);
      if (results.get(result)!.saved) expect(then, label).toBeNull();
      else expect(judge({ ...later, unsavedShipped: true }).result, label).toBe(then);
    }
    // 접수했지만 저장하지 못한 주문은 발주하기 전이면 어떤 값을 읽어도 종전 흐름(다음 발주)으로 가지 않는다.
    let looked = 0;
    for (const replacement of ["none", "marketplace"] as const) for (const cancel of ["none", "open", "done"] as const) for (const dispatched of [true, false]) for (const sending of [true, false]) for (const inReceivedFile of [true, false]) for (const unknownState of [true, false]) for (const tracking of [null, mark("1"), mark("2")]) for (const claims of [[], [claim("c1")], [claim("c2")]]) for (const answered of [undefined, answeredWith(mark("1")), answeredWith(mark("1"), claim("c1")), answeredWith(mark("2"), claim("c2"))]) {
      const seen: Seen = { replacement, cancel, dispatched, sending, inReceivedFile, unknownState, tracking, claims, answered };
      expect(judge({ ...seen, unsavedShipped: true }).result, JSON.stringify(seen)).not.toBe("continue");
      const result = decide({ tracking: mark("1") }, seen, "already_shipped");
      if (!results.get(result)!.saved) expect(["changed", "unconfirmed", "closed", "dispatched", "batch_sending", "already_ordered"], JSON.stringify(seen)).toContain(result);
      if (result === "closed") expect(cancel, JSON.stringify(seen)).not.toBe("none");
      looked++;
    }
    expect(looked).toBe(2 * 3 * 2 * 2 * 2 * 2 * 3 * 3 * 4);
    expect(contract.answers.unsavedShipped).toMatchObject({ from: "already_shipped를 접수한 때", blocks: ["발주서에 넣기", "보내기 시작과 다시 보내기", "condition_gone만으로 할 일 닫기"], until: ["answered_shipped", "not_shipped를 접수함", "발송이 확인되어 끝남", "취소로 끝남"] });
    for (const text of ["`already_shipped`를 접수한 때부터 그 주문은 발주서에 넣지 않고", "정기 수집이 까닭이 사라진 것을 보아도 할 일을 닫지 않는다", "저장하지 못했으면"]) expect(section).toContain(text);
  });
  const nothing: Answered = { trackings: [], claims: [] }, one = mark("1"), c1 = claim("c1"), remade = { replacement: "marketplace" } as const;
  // [경우, 물을 때, 지금 값, 보일 까닭, 보일 송장, 지금은 없는지]
  const againCases: [string, Seen, Seen, Shown["reason"], Tracking | null, boolean][] = [
    ["송장만 있다가 사라짐", { tracking: one }, {}, "shipped_answer_unsaved", one, true], ["재발송, 반품·교환만 사라지고 송장이 남음", { ...remade, tracking: one, claims: [c1] }, { ...remade, tracking: one }, "shipped_answer_unsaved", one, false],
    ["재발송, 송장만 사라지고 반품·교환이 남음", { ...remade, tracking: one, claims: [c1] }, { ...remade, claims: [c1] }, "exchange_replacement_claim", one, true], ["재발송, 처음부터 송장이 없고 반품·교환이 사라짐", { ...remade, claims: [c1] }, { ...remade }, "shipped_answer_unsaved", null, false],
    ["재발송, 둘 다 사라짐", { ...remade, tracking: one, claims: [c1] }, { ...remade }, "shipped_answer_unsaved", one, true],
    ["송장이 그대로", { tracking: one }, { tracking: one }, "tracking_only", one, false], ["택배사를 새로 앎", { tracking: mark("1", null) }, { tracking: one }, "tracking_only", one, false], ["재발송, 둘 다 그대로", { ...remade, tracking: one, claims: [c1] }, { ...remade, tracking: one, claims: [c1] }, "exchange_replacement_claim", one, false],
    ["재발송, 교환이 끝나고 송장은 없었음", { ...remade, claims: [c1] }, { ...remade, claims: [{ ...c1, ended: "completed" }] }, "exchange_replacement_claim", null, false], ["재발송, 교환 둘 가운데 하나만 사라짐", { ...remade, claims: [c1, claim("c2")] }, { ...remade, claims: [claim("c2")] }, "exchange_replacement_claim", null, false],
    ["다른 송장이 보임", { tracking: one }, { tracking: mark("2") }, "tracking_only", mark("2"), false], ["재발송, 송장이 사라지고 새 교환이 보임", { ...remade, tracking: one }, { ...remade, claims: [c1] }, "exchange_replacement_claim", null, false], ["재발송, 교환이 사라지고 다른 송장이 보임", { ...remade, claims: [c1] }, { ...remade, tracking: mark("2") }, "tracking_only", mark("2"), false],
  ];
  it("저장하지 못한 \"이미 보냈어요\"로 다시 물을 때 까닭과 사라진 송장을 따로 정한다", () => {
    for (const [label, asked, now, why, tracking, gone] of againCases) {
      const shown = show({ ...now, asked, unsavedShipped: true });
      expect(shown, label).toEqual({ reason: why, tracking, trackingGone: gone });
      check("ShipCheckStatus", { stage: "asking", ...shown }, true, label);
      expect(judge({ ...now, asked, unsavedShipped: true, inReceivedFile: true }).result, label).toBe("ask_received_file");
      expect(judge({ ...now, asked, unsavedShipped: true, cancel: "open" }).result, label).toBe("claim_hold");
      expect(judge({ ...now, asked, unsavedShipped: true, dispatched: true }).result, label).toBe("dispatched");
    }
    // 저장하지 못한 답이 없으면 새 까닭도 사라진 송장도 오지 않는다. 모든 줄이 한 번은 쓰인다.
    for (const [label, , now] of againCases) { const shown = show(now); expect([shown?.reason === "shipped_answer_unsaved", shown?.trackingGone ?? false], label).toEqual([false, false]); }
    const used = new Set(againCases.map(([, asked, now]) => JSON.stringify(show({ ...now, asked, unsavedShipped: true }) && [show({ ...now, asked, unsavedShipped: true })!.reason, show({ ...now, asked, unsavedShipped: true })!.trackingGone])));
    for (const row of again) expect(used, JSON.stringify(row)).toContain(JSON.stringify([row.reason, row.trackingGone]));
    expect(contract.judgement.inputs.newEvidence).toContain("unsavedShipped면 물을 때 보인 것(answers.unsavedShipped.asked)도 답한 것으로 친다");
    expect(unsaved.asked).toContain("저장하지 못한 답으로 다시 물어도 바꾸지 않고, 새 값으로 물으면 그 값으로 바꾼다");
    expect(unsaved.ask).toContain("새 송장이나 새 반품·교환이 보이면 그 새 값으로 보통처럼 묻고, 없으면 askedAgain을 따른다");
  });
  it("다시 물은 할 일에 \"아직 안 보냈어요\"를 누르면 보통대로 발주하고 \"이미 보냈어요\"면 저장한다", () => {
    let nothingLeft = 0;
    for (const [label, asked, now] of againCases) {
      const fresh = unanswered({ ...now, answered: counted({ asked }) }), basis = fresh ? now : asked, press = (patch: Now | null, given: Given = "not_shipped") => decide(basis, patch && { ...now, ...patch }, given, now);
      expect(press({}), label).toBe("answered_not_shipped");
      expect(press({}, "already_shipped"), label).toBe("answered_shipped");
      // 답한 것으로 쌓은 값은 물을 때 보인 것이다. 다음 발주로 가고, 사라졌던 것이 다시 나타나도 묻지 않는다.
      const answered = counted({ asked: basis });
      expect([judge({ ...now, answered }).result, judge({ ...basis, ...remade, answered }).result], label).toEqual(["continue", "continue"]);
      if (judge(now).result === "continue") nothingLeft++;
      // 취소, 발송 확인, 보내는 중, 이미 발주함, 받은 파일, 읽지 못함은 저장보다 먼저 걸린다.
      const blocked: [Now | null, string][] = [[{ cancel: "open" }, "closed"], [{ cancel: "done" }, "closed"], [{ dispatched: true }, "dispatched"], [{ sending: true }, "closed"], [{ ordered: true }, "closed"], [{ ordered: true, selfShip: true }, "closed"], [{ ordered: true, dispatched: true }, "dispatched"], [{ inReceivedFile: true }, "closed"], [{ replacement: "ours" }, "closed"], [{ unknownState: true }, "unconfirmed"], [null, "unconfirmed"]];
      for (const [patch, expected] of blocked) { expect(press(patch), `${label} ${JSON.stringify(patch)}`).toBe(expected); expect(results.get(expected)!.saved).toBe(false); }
    }
    expect(nothingLeft).toBe(3);
    // 보통 물음에서는 판정이 묻는 것일 때만 저장한다. 누르는 순간 까닭이 모두 사라졌으면 닫는다.
    let vanished = 0;
    const evidences: Seen[] = [null, one, mark("2")].flatMap(tracking => [[], [c1], [claim("c2")], [c1, claim("c2")]].flatMap(claims => (["none", "marketplace"] as const).map(replacement => ({ replacement, tracking, claims }))));
    for (const answered of [nothing, answeredWith(one), answeredWith(null, c1)]) for (const asked of evidences) if (judge({ ...asked, answered }).result === "ask") for (const later of evidences) if (later.replacement === asked.replacement) for (const extra of [{}, { ordered: true }, { inReceivedFile: true }, { sending: true }]) {
      const seen = { ...later, ...extra, answered }, result = decide(asked, seen, "not_shipped"), label = JSON.stringify([asked, seen]);
      if (judge(seen).result !== "ask") expect(results.get(result)!.saved, label).toBe(false);
      if (judge(seen).result === "continue") { expect(result, label).toBe("closed"); vanished++; }
    }
    expect(vanished).toBeGreaterThan(0);
    expect(decide({ tracking: one }, {}, "not_shipped")).toBe("closed");
    // 저장한 답에는 next가 있고, 받는 사람 정보를 모르면 가져오기로 이어진다.
    check("Command", finish("answered_not_shipped"));
    check("Command", command({ result: "answered_not_shipped", checkedAt, next: next.blocked }), true, "받는 사람 정보를 모름");
    check("Command", command({ result: "answered_not_shipped", checkedAt }), false, "next가 없음");
    expect(contract.answers.not_shipped.record).toBe("물을 때 보인 송장과 반품·교환을 답한 것으로 쌓는다. 다시 물을 때 이미 사라져 있던 것도 들어서 다시 나타나도 묻지 않는다");
    for (const text of ["저장하고 next를 준다(R452)", "이미 발주했거나 받은 파일에 들었으면 continue여도 저장하지 않는다"]) expect(contract.answers.not_shipped.askedWithNothingLeft).toContain(text);
    expect(operation("answerShipCheck").description).toContain("까닭이 모두 사라진 채 다시 물은 주문도 저장하고 next를 준다(R452)");
    for (const text of ["answered_not_shipped는 답을 저장함(까닭이 모두 사라진 채 다시 물은 주문도 같음)", "closed는 취소가 들어오거나 물은 뒤 까닭이 모두 사라지는 등"]) expect(schemas.ShipCheckResult.properties.result.description).toContain(text);
    for (const text of ["| 물은 뒤 까닭이 모두 사라짐 | **저장**(`answered_shipped`) | `closed`. 보통 흐름으로 간다 |", "| 물을 때와 같음. 까닭이 모두 사라진 채 다시 물은 주문도 든다 | **저장**(`answered_shipped`) | **저장**(`answered_not_shipped`) |", "까닭이 남았든 모두 사라졌든 \"아직 안 보냈어요\"를 `answered_not_shipped`로 저장하고 `next`를 준다", "그때 이미 사라져 있던 것도 들어서 다시 나타나도 묻지 않는다", "답을 남겼다. 까닭이 모두 사라진 채 다시 물은 주문도 같다. `next`가 있다", "취소가 들어오거나 물은 뒤 까닭이 모두 사라지는 등 그 밖의 까닭으로 닫혔다"]) expect(section).toContain(text);
    // 사라졌다고 보인 송장이나 반품·교환이 다시 나타나면 물을 때와 다르다.
    expect(decide({ tracking: one }, { tracking: one }, "not_shipped", {})).toBe("changed");
    expect(decide({ ...remade, tracking: one, claims: [c1] }, { ...remade, tracking: one, claims: [c1] }, "not_shipped", { ...remade, tracking: one })).toBe("changed");
    expect(contract.answers.decide.inputs.evidence.gone).toBe("새것은 없고 물을 때 보인 것이 하나라도 사라짐. 저장하지 못한 답으로 다시 물을 때 이미 사라져 있던 것은 세지 않고, 그것이 다시 나타났으면 여기에 든다");
    expect(section).toContain("다시 물을 때 이미 사라져 있던 것은 \"물을 때와 같음\"을 가릴 때 세지 않는다");
  });
  it("저장하지 못한 \"아직 안 보냈어요\"는 남기지 않는다", () => {
    const asked: Seen = { tracking: one };
    expect([decide(asked, null, "not_shipped"), results.get("unconfirmed")!.saved]).toEqual(["unconfirmed", false]);
    // 까닭이 사라지면 닫고 보통대로 발주하고, 남아 있으면 지금처럼 다시 묻는다.
    expect(judge({}).result).toBe("continue");
    expect(show({ tracking: one })).toEqual({ reason: "tracking_only", tracking: one, trackingGone: false });
    expect(contract.homeTask.closes).toContain("condition_gone");
    expect([unsaved.from, unsaved.until.includes("not_shipped를 접수함")]).toEqual(["already_shipped를 접수한 때", true]);
    for (const text of ["저장하지 못한 not_shipped는 남기지 않는다", "까닭이 사라지면 할 일을 닫고 보통대로 발주한다", "까닭이 남아 있으면 다시 묻는다", "unsavedShipped가 풀렸으므로 저장된 값으로 다시 판정한다"]) expect(contract.answers.unsavedNotShipped).toContain(text);
    expect(operation("answerShipCheck").description).toContain("저장하지 못한 not_shipped는 남기지 않는다");
    expect(section).toContain("저장하지 못한 \"아직 안 보냈어요\"는 남기지 않는다(R452). 까닭이 사라지면 할 일을 닫고 보통대로 발주하고, 남아 있으면 다시 묻는다.");
  });
  it("접수한 \"아직 안 보냈어요\"는 unconfirmed로 끝나도 발주 막기를 풀고, 거절된 누름은 풀지 않는다", () => {
    const { release } = unsaved, unconfirmed = results.get("unconfirmed")! as unknown as { taskAfter: string; exception: { answer: Given; when: string; taskAfter: string } };
    /** 저장하지 못한 "이미 보냈어요"로 다시 묻던 할 일에서 누르고, 판매처를 읽지 못해 끝난 뒤의 판정. */
    const after = (asked: Seen, now: Seen, pressed: Omit<Pressed, "given">, given: Given = "not_shipped") => {
      const why = receive({ ...now, ...pressed, given }), accepted = why === null;
      if (accepted) expect(decide(asked, null, given, now)).toBe("unconfirmed");
      const released = given === release.answer && (release.when === "accepted" ? accepted : true);
      return [why, judge({ ...now, asked, unsavedShipped: !released }).result];
    };
    let closed = 0;
    for (const [label, asked, now] of againCases) {
      const left = judge(now).result;
      expect(after(asked, now, {}), label).toEqual([null, left]);
      expect(after(asked, now, {}, "already_shipped"), label).toEqual([null, "ask"]);
      for (const [pressed, why] of [[{ staleRevision: true }, "VERSION_CONFLICT"], [{ inProgress: true }, "SHIP_CHECK_IN_PROGRESS"], [{ task: "closed" }, "SHIP_CHECK_CLOSED"]] as const) expect(after(asked, now, pressed), `${label} ${why}`).toEqual([why, "ask"]);
      if (left === "continue") closed++; else expect(left, label).toBe("ask");
    }
    expect(closed).toBe(3);
    // 까닭이 모두 사라진 주문만 "그대로"의 예외다. 모르는 판매처 상태면 풀려도 발주하지 않는다.
    expect([unconfirmed.taskAfter, unconfirmed.exception]).toEqual(["unchanged", { answer: "not_shipped", when: "까닭이 모두 사라진 채 다시 묻던 할 일", taskAfter: "closed" }]);
    expect(judge({ unknownState: true }).result).toBe("stop");
    expect(contract.answers.unsavedNotShipped).toContain("까닭이 모두 사라졌으면 unconfirmed로 끝나도 닫고 보통대로 발주한다. 모르는 판매처 상태로 저장돼 있으면 판정이 stop이라 할 일을 그대로 두고 발주하지 않는다");
    expect([release.rejected, release.unconfirmed]).toEqual(["409나 412로 거절된 누름은 접수가 아니므로 발주 막기를 풀지 않는다", "접수한 뒤 unconfirmed로 끝나도 풀린다"]);
    for (const text of ["접수한 뒤 이렇게 끝나도 할 일을 닫고 보통대로 발주한다", "409나 412로 거절된 누름은 발주 막기를 풀지 않는다"]) expect(operation("answerShipCheck").description).toContain(text);
    for (const text of ["\"아직 안 보냈어요\"를 접수하면 이 규칙을 푼다. 409나 412로 거절된 누름은 풀지 않는다", "까닭이 모두 사라졌으면 `unconfirmed`로 끝나도 닫고 보통대로 발주한다", "**예외:** 까닭이 모두 사라진 채 다시 묻던 할 일에 \"아직 안 보냈어요\"를 접수했으면 닫고 보통대로 발주한다 |"]) expect(section).toContain(text);
  });
  it("API.md의 다시 묻는 표가 등록부와 같고 화면의 글을 적는다", () => {
    const start = section.indexOf("| 물을 때 보인 반품·교환 |"), rows = [...section.slice(start, section.indexOf("- `shipped_answer_unsaved`의 글은")).matchAll(/^\| (.+?) \| (.+?) \| `(\w+)` \| (.+?) \| (true|false) \|$/gm)];
    const claims: Record<string, string> = { present: "하나라도 지금 있음", gone: "지금은 모두 없", none: "처음부터 없었음" }, trackings: Record<string, string> = { present: "지금 있", gone: "지금은 없음", none: "처음부터 없었음" };
    const values = { claim: ["none", "present", "gone"], tracking: ["none", "present", "gone"] }, hit = again.map(() => [new Set<string>(), new Set<string>()] as const);
    for (const claim of values.claim) for (const tracking of values.tracking) if (claim !== "none" || tracking !== "none") { const row = again.indexOf(firstRow(again, { claim, tracking })); hit[row]![0].add(claim); hit[row]![1].add(tracking); }
    expect(rows.map(row => [row[3], row[4]!.startsWith("물을 때 보인 송장") ? "asked" : "current", row[5] === "true"])).toEqual(again.map(row => [row.reason, row.tracking, row.trackingGone]));
    rows.forEach((row, index) => { for (const key of values.claim) expect(row[1]!.includes(claims[key]!), `${index + 1} 반품·교환 ${key}`).toBe(hit[index]![0].has(key)); for (const key of values.tracking) expect(row[2]!.includes(trackings[key]!), `${index + 1} 송장 ${key}`).toBe(hit[index]![1].has(key)); });
    for (const text of ["\"이미 보냈다고 답했는데 저장하지 못했어요. 이미 보낸 주문인지 다시 알려 주세요\"", "\"{택배사} {송장번호} · 지금은 판매처에 없어요\"", "사라진 반품·교환은 화면에 따로 적지 않고 알리는 값도 없다"]) expect(section).toContain(text);
    expect(Object.keys(schemas.ShipCheckStatus.properties)).toEqual(["stage", "reason", "tracking", "trackingGone"]);
  });
  it("접수하지 않는 사유는 하나이고 이미 보냈다는 답만 닫힌 할 일에서도 받는다", () => {
    const cases: [string, Pressed, string | null][] = [
      ["묻는 중", { given: "not_shipped" }, null], ["묻는 중 판이 다름", { given: "already_shipped", staleRevision: true }, "VERSION_CONFLICT"], ["닫힌 뒤 판이 다름", { given: "already_shipped", task: "closed", staleRevision: true }, null], ["닫힌 뒤 아직이라는 답", { given: "not_shipped", task: "closed" }, "SHIP_CHECK_CLOSED"], ["닫히고 이미 보낸 발주서인데 아직이라는 답", { given: "not_shipped", task: "closed", ordered: true }, "SHIP_CHECK_CLOSED"],
      ["직접 출고하는 발주", { given: "already_shipped", task: "closed", ordered: true, selfShip: true }, "SHIP_CHECK_CLOSED"], ["보낸 뒤 취소가 옴", { given: "already_shipped", task: "closed", ordered: true, cancel: "open" }, "SHIP_CHECK_CLOSED"], ["열린 적 없음", { given: "already_shipped", task: "never" }, "STATE_NOT_ELIGIBLE"], ["열린 적 없이 발주함", { given: "already_shipped", task: "never", ordered: true }, "STATE_NOT_ELIGIBLE"],
      ["읽는 중", { given: "already_shipped", inProgress: true, task: "closed", sending: true }, "SHIP_CHECK_IN_PROGRESS"], ["보내는 중", { given: "not_shipped", task: "closed", sending: true }, "BATCH_SENDING"],
      ...(["shipped", "not_shipped"] as const).map(answeredAs => [`${answeredAs}라고 답함`, { given: "already_shipped", answeredAs, task: "closed", inProgress: true, ordered: true }, answeredAs === "shipped" ? "SHIP_CHECK_ANSWERED_SHIPPED" : "SHIP_CHECK_ANSWERED_NOT_SHIPPED"] as [string, Pressed, string])];
    for (const [label, pressed, why] of cases) expect(receive(pressed), label).toBe(why);
    expect(new Set(accepts.flatMap(row => row.reason ?? []))).toEqual(new Set([...contract.answers.reasons, "VERSION_CONFLICT"]));
    expect(contract.revisionConflict).toContain("changed와 같은 말을 쓰고 단추를 남겨 다시 누르게 한다");
    for (const [name, inputs] of [["accept", contract.answers.accept], ["decide", contract.answers.decide]] as const) for (const row of inputs.rows) for (const key of Object.keys(row.when)) expect([...Object.keys(inputs.inputs), ...Object.keys(contract.judgement.inputs), "answer"], `${name} ${key}`).toContain(key);
  });
  it("판이 오르는 때, 60초 하한 없음, 끝나지 않은 명령, 재고의 확인 시각을 정한다", () => {
    expect(contract.orderRevision).toBe("판매처의 송장, 반품·교환, 상태나 이 할 일의 단계가 바뀌면 OrderItem.revision이 올라야 한다. 오르지 않으면 보지 못한 값에 답하게 된다. 저장은 T277-310이다.");
    expect(section).toContain("판매처의 송장, 반품·교환, 상태나 이 할 일의 단계가 바뀌면 `OrderItem.revision`이 오른다");
    expect(section).toContain("| 판매처의 송장, 반품·교환, 상태, 할 일의 단계가 바뀌면 `OrderItem.revision`이 오름 | 해당 열이나 표를 더하는 작업에서 적용(T277-242·376·310) |");
    expect(contract.answers.cooldown).toMatch(/^없음\. syncClaim·syncOrder·recheck의 60초에 세지도 막히지도 않는다/);
    expect(answer.description).toContain("60초 하한은 적용하지 않는다"); expect(refetch.description).toContain("60초 하한은 적용하지 않고");
    const { deadlineSeconds, afterDeadline, appliesTo, closedBy, deadline, lateWorker, screen } = contract.inProgress;
    expect([deadlineSeconds, appliesTo, closedBy]).toEqual([60, shipCheckOperations, ["같은 주문의 다음 요청", "주기 정리"]]);
    expect(afterDeadline).toEqual({ commandState: "failed", result: "unconfirmed", checkedAt: null, inProgress: false });
    // 제한 시각이 지나면 막지 않고, 그 명령은 읽지 못한 것과 같은 결과로 끝난다.
    expect(receive({ given: "already_shipped", inProgress: afterDeadline.inProgress })).toBeNull();
    check("Command", command({ result: afterDeadline.result, checkedAt: afterDeadline.checkedAt }, afterDeadline.commandState));
    expect(decide({ tracking: mark("1") }, null, "already_shipped")).toBe(afterDeadline.result);
    expect(deadline).toContain("Command.acceptedAt에서 센 절대 시각"); expect(deadline).toContain("늘리지 않는다"); expect(lateWorker).toContain("저장하지 않는다"); expect(screen).toContain(`${deadlineSeconds}초까지`);
    for (const text of [`접수한 때(\`acceptedAt\`)부터 ${deadlineSeconds}초인 절대 시각`, `화면도 ${deadlineSeconds}초까지만 기다린다`, "제한 시각을 다시 보고 저장하지 않는다"]) expect(section).toContain(text);
    expect(contract.answers.stock.afterEvidenceGone).toContain("발송 전이라고 확인한 시각으로 치지 않는다");
    expect(contract.answers.stock.afterEvidenceGone).toContain("송장 없이 발송됨으로 보였다가 돌아온 읽기");
    expect(section).toMatch(/\| 마지막으로 발송 전\(발송 상태도 발송 시각도 송장도 없음\)이라고 확인한 시각\. .+발송 상태나 발송 시각을 처음 보기 전의 것을 남기고, 그것이 사라진 것을 본 읽기로 바꾸지 않는다\. 송장 없이 발송됨으로 보였다가 돌아온 읽기도 같은 규칙을 따른다\(R526\) \| T277-242, T277-310 \|/);
  });
  it("결과의 값이 맞지 않으면 명세와 공용 스키마가 같이 거부한다", () => {
    const good: Example[] = [["이미 보냄", command({ result: "answered_shipped", checkedAt })], ...Object.entries(next).map(([kind, value]) => [`다음 ${kind}`, command({ result: "answered_not_shipped", checkedAt, next: value })] as Example), ["시각을 모르는 다음 발주", command({ result: "answered_not_shipped", checkedAt, next: { ...next.next_dispatch, nextDispatch: { state: "unknown", at: null, asOf: checkedAt } } })],
      ["빈칸으로 이어짐", command({ result: "recipient_fetched", checkedAt, next: { kind: "blocked", reason: "template_required_empty", missingColumnNames: ["받는분우편번호"] } })], ["공급처는 있고 시각이 없음", command({ result: "recipient_fetched", checkedAt, next: { kind: "waiting_dispatch_time", supplier: next.next_dispatch!.supplier } })],
      ["읽지 못함", command({ result: "unconfirmed", checkedAt: null }, "failed")], ["그 밖의 실패", command(null, "failed")], ["접수함", command(null, "accepted", { completedAt: null })], ["이미 발주함", finish("already_ordered")], ["보내는 중", finish("batch_sending")]];
    const bad: Example[] = [["이미 발주했는데 공급처가 없음", command({ result: "already_ordered", checkedAt })], ["공급처 이름이 없음", command({ result: "already_ordered", checkedAt, supplier: { supplierId: "s" } })], ["보내는 중인데 공급처", command({ result: "batch_sending", checkedAt, supplier })], ["닫혔는데 공급처", command({ result: "closed", checkedAt, supplier })], ["이미 발주했는데 갈 곳", command({ result: "already_ordered", checkedAt, supplier, next: next.next_dispatch })], ["이미 발주했는데 실패", command({ result: "already_ordered", checkedAt, supplier }, "failed")],
      ["접수했는데 결과", command({ result: "changed", checkedAt }, "accepted", { completedAt: null })], ["실패인데 저장함", command({ result: "answered_shipped", checkedAt }, "failed")], ["읽지 못했는데 성공", command({ result: "unconfirmed", checkedAt: null })], ["읽지 못했는데 확인 시각", command({ result: "unconfirmed", checkedAt }, "failed")], ["확인 시각 없음", command({ result: "changed", checkedAt: null })],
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
    const ordered = { ...reason("SHIP_CHECK_ALREADY_ORDERED"), supplier };
    accept("ShipCheckConflict", [...contract.answers.reasons.filter((code: string) => code !== "SHIP_CHECK_ALREADY_ORDERED").map((code: string) => [code, reason(code)] as Example), ["다른 입력의 같은 키", { ...problem, code: "IDEMPOTENCY_KEY_REUSED" }]]);
    reject("ShipCheckConflict", [["사유 없음", problem], ["사유 둘", { ...problem, errors: [...reason("BATCH_SENDING").errors, ...reason("SHIP_CHECK_CLOSED").errors] }], ["모르는 사유", reason("CLAIM_OPEN")], ["판 충돌의 상태", { ...reason("BATCH_SENDING"), status: 412 }], ["공급처가 있어야 하는 사유", ordered]]);
    accept("ShipCheckAlreadyOrdered", [["이미 발주함", ordered]]);
    reject("ShipCheckAlreadyOrdered", [["공급처 없음", without(ordered, "supplier")], ["다른 사유", { ...reason("SHIP_CHECK_CLOSED"), supplier }], ["다른 상태", { ...ordered, status: 412 }], ["받는 사람", { ...ordered, recipientName: "합성" }]]);
    expect(answer.responses["409"]!.content["application/problem+json"]!.schema).toEqual({ anyOf: [{ $ref: "#/components/schemas/ShipCheckConflict" }, { $ref: "#/components/schemas/ShipCheckAlreadyOrdered" }] });
    accept("RecipientRefetchConflict", contract.refetch.reasons.map((code: string) => [code, reason(code)] as Example));
    reject("RecipientRefetchConflict", ["SHIP_CHECK_ANSWERED_SHIPPED", "BATCH_SENDING"].map(code => [code, reason(code)] as Example));
    const table = [...section.matchAll(/^\| (\d) \| `([A-Z_]+)` \|/gm)];
    expect(table.map(row => row[2])).toEqual(contract.answers.reasons);
    expect(table.map(row => Number(row[1]))).toEqual([1, 1, 2, 3, 4, 5, 6]);
    expect(answer.description).toContain("이미 답함, 판매처를 읽는 중, 보내는 중, 이미 발주함, 닫힘, 대상 아님이다");
  });
  it("COPY의 글이 갈리는 경우마다 값이 다르다", () => {
    // 합성 문구 함수. 응답의 값만 받는다. 실제 화면 구현이 아니다. 글은 COPY(기획 PR #328, #338)를 옮겨 적었다.
    const already = (name?: string) => name && `그사이 ${name} 발주에 들어갔어요. 이미 보낸 주문이면 공급처에 보내지 말라고 알려 주세요`;
    const text = (value: { status?: number; errors?: { code: string }[]; supplier?: { name: string }; state?: string; shipCheck?: Result }) => {
      if (value.status) return { SHIP_CHECK_ANSWERED_SHIPPED: "이미 보냈다고 답한 주문이에요", SHIP_CHECK_ANSWERED_NOT_SHIPPED: "아직 안 보냈다고 답한 주문이에요", SHIP_CHECK_IN_PROGRESS: "판매처에서 확인하는 중", BATCH_SENDING: "이 주문이 든 발주를 보내고 있어요. 결과가 나온 뒤 다시 확인해 주세요", SHIP_CHECK_ALREADY_ORDERED: already(value.supplier?.name), SHIP_CHECK_CLOSED: "그사이 주문이 바뀌어 이 할 일은 닫혔어요. 지금 할 일을 확인해 주세요" }[value.errors![0]!.code];
      if (!value.shipCheck) return value.state === "failed" ? "저장하지 못했어요. 다시 눌러 주세요" : "판매처에서 확인하는 중";
      const { result, next: to, supplier: into } = value.shipCheck;
      if (to) return { next_dispatch: `${to.supplier?.name}의 다음 발주에 넣었어요${to.nextDispatch?.at ? ` · ${to.nextDispatch.at}` : ""}`, self_dispatch: `직접 출고할 주문에 넣었어요 · ${to.nextDispatch?.at}`, waiting_dispatch_time: "아직 안 보낸 주문으로 남겼어요. 발주 시각이 없어 기다려요", mapping_required: "아직 안 보낸 주문으로 남겼어요. 상품을 연결해 주세요", blocked: `아직 안 보낸 주문으로 남겼어요 · ${to.reason}` }[to.kind];
      return { already_ordered: already(into?.name), batch_sending: "이 주문이 든 발주를 보내고 있어요. 결과가 나온 뒤 다시 확인해 주세요", answered_shipped: "발주하지 않고 끝냈어요", changed: "그사이 판매처의 내용이 바뀌었어요. 확인하고 다시 눌러 주세요", dispatched: "판매처에서 발송된 것을 확인했어요. 발주하지 않고 끝냈어요", closed: "그사이 주문이 바뀌어 이 할 일은 닫혔어요. 지금 할 일을 확인해 주세요", unconfirmed: "판매처에서 확인하지 못해 저장하지 않았어요. 잠시 뒤 다시 눌러 주세요" }[result as "changed"];
    };
    const finished = [...["answered_shipped", "changed", "dispatched", "already_ordered", "batch_sending", "closed", "unconfirmed"].map(result => finish(result) as never), ...Object.values(next).map(value => command({ result: "answered_not_shipped", checkedAt, next: value }) as never), command({ result: "answered_not_shipped", checkedAt, next: { ...next.next_dispatch, nextDispatch: { state: "unknown", at: null, asOf: checkedAt } } }) as never, command(null, "failed") as never];
    for (const value of finished) check("Command", value);
    const texts = [...finished.map(text), ...["SHIP_CHECK_ANSWERED_SHIPPED", "SHIP_CHECK_ANSWERED_NOT_SHIPPED", "BATCH_SENDING"].map(code => text(reason(code)))];
    expect(texts).not.toContain(undefined);
    expect(new Set(texts).size).toBe(7 + 5 + 1 + 1 + 2);
    expect(text(reason("SHIP_CHECK_CLOSED"))).toBe(text(finish("closed") as never));
    expect(text(reason("BATCH_SENDING"))).toBe(text(finish("batch_sending") as never));
    expect(text({ ...reason("SHIP_CHECK_ALREADY_ORDERED"), supplier })).toBe(text(finish("already_ordered") as never));
    expect(text(reason("SHIP_CHECK_IN_PROGRESS"))).toBe(text(command(null, "running") as never));
  });
});

describe("받는 사람 정보를 모를 때", () => {
  it("상품이 연결된 주문만 단계를 가지고 연결되지 않은 주문은 매칭 필요 하나다", () => {
    const stage = (value: string, patch: object = {}) => ({ ...askingOrder, recipient: unknownRecipient, shipCheck: { stage: value, reason: "tracking_only", tracking: observed, trackingGone: false }, ...patch });
    accept("OrderItem", [["묻는 중", askingOrder], ["정보를 모른 채 묻는 중", stage("asking")], ["연결되지 않은 주문을 묻는 중", stage("asking", { productId: null, fulfillmentState: "매칭필요" })], ["가져오는 중", stage("fetching_recipient")], ["가져오지 못함", stage("recipient_unavailable")], ["까닭이 사라진 뒤", stage("recipient_unavailable", { shipCheck: { stage: "recipient_unavailable", reason: null, tracking: null, trackingGone: false } })], ["열려 있지 않음", { ...askingOrder, shipCheck: null }], ["옛 서버", order]]);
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
    // 발주서 줄의 까닭도 홈과 같은 두 사실을 가른다.
    const line = guide.split("\n");
    for (const [code, homeReason] of [["SHIP_CHECK_REQUIRED", "ship_check"], ["RECIPIENT_UNAVAILABLE", "recipient_unavailable"]] as const) {
      expect(schemas.BatchLine.properties.exclusionReason.anyOf[0].enum).toContain(code);
      expect(schemas.HomeExcludedReason.enum).toContain(homeReason);
      expect(line.find(text => text.startsWith(`| ${code} |`)), code).toContain(`\`${homeReason}\``);
    }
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
  type HandoffOrder = Seen & { exchangeOutcome?: "rejected" | "returned" | "withdrawn" | "completed" | "approved"; verifiedReplacementTracking?: boolean };
  type FileState = "received" | "not_downloaded" | "superseded" | "marked_delivered";
  const fields = handoff.marketplaceShipped.counts as Record<keyof Counts | "overlap", string>;
  const kinds = ["canceled", "shipped", "heldReplacement", "shipCheck"] as const;
  const words = { canceled: "취소된 주문", shipped: "이미 발송된 주문", heldReplacement: "멈춰야 할 재발송", shipCheck: "이미 보냈는지 확인할 주문" };
  const heldReplacement = (item: HandoffOrder) => item.replacement === "ours" && (
    item.exchangeOutcome === "rejected" || item.exchangeOutcome === "returned" || item.exchangeOutcome === "withdrawn"
    || (item.exchangeOutcome === "completed" && !item.verifiedReplacementTracking)
  );
  const count = (orders: HandoffOrder[], fileState: FileState = "received") => {
    const counts: Counts = { canceled: 0, shipped: 0, heldReplacement: 0, shipCheck: 0 };
    if (fileState !== "received") return counts;
    for (const item of orders) {
      const result = judge({ ...item, inReceivedFile: true }).result;
      if (item.cancel && item.cancel !== "none" || result === "claim_hold" || result === "cancel_rules") counts.canceled++;
      else if (result === "dispatched") counts.shipped++;
      else if (heldReplacement(item)) counts.heldReplacement++;
      else if (result === "ask_received_file") counts.shipCheck++;
    }
    return counts;
  };
  const batch = { id: "batch", revision: 1, supplierId: "supplier", supplierName: "공급처", scheduledAt: nextAt, state: "전달실패", channel: "manual", includedCount: 3, excludedCount: 0, lines: [], confirmationDueAt: null, deliveredAt: null, confirmedAt: null, lockedAt: null, expiresAt: null, previewFileId: null, deliveryEvidence: null, previewBatchRevision: null, deliveryPresentation: "file_delivery_required" };
  const asking = (counts: Partial<Counts>, patch: object = {}) => { const full = { canceled: 0, shipped: 0, heldReplacement: 0, shipCheck: 0, ...counts }, any = Object.values(full).some(value => value > 0);
    return { ...batch, manualHandoff: { currentFileId: "file", requiresDecision: any, canMarkDelivered: !any, kind: "file_delivery_required", dueAt: nextAt, urgentAt: nextAt, ...Object.fromEntries(kinds.map(kind => [fields[kind], full[kind]])), ...patch } }; };
  // COPY의 물음과 뺀 뒤의 말이다. 수만 받는다.
  const question = (counts: Counts) => { const present = kinds.filter(kind => counts[kind] > 0).map(kind => `${words[kind]} ${counts[kind]}건`); return present.length ? `받은 파일에 ${present.join(", ")}이 있어요. 파일을 이미 전했나요?` : null; };
  const plain: Seen = {}, sent: Seen = { tracking: mark("1") };
  const completedExchange = { replacement: "ours", exchangeOutcome: "completed" } satisfies HandoffOrder;
  it("저장하지 못한 \"이미 보냈어요\"가 받은 파일에 들었으면 까닭이 사라져도 그 물음에 센다", () => {
    expect(count([{ unsavedShipped: true }, {}])).toEqual({ canceled: 0, shipped: 0, heldReplacement: 0, shipCheck: 1 });
    expect(count([{ unsavedShipped: true, dispatched: true }])).toEqual({ canceled: 0, shipped: 1, heldReplacement: 0, shipCheck: 0 });
  });
  it("넷을 겹치지 않게 세고 한 번만 묻는다", () => {
    expect(Object.values(fields).slice(0, 4)).toEqual(["cancelledOrderCount", "marketplaceShippedOrderCount", "heldReplacementOrderCount", "shipCheckOrderCount"]);
    const mixed = count([plain, { ...sent, cancel: "open" }, { ...sent, dispatched: true }, completedExchange, sent, { replacement: "marketplace", claims: [claim("c1")] }]);
    expect(mixed).toEqual({ canceled: 1, shipped: 1, heldReplacement: 1, shipCheck: 2 });
    expect(question(mixed)).toBe("받은 파일에 취소된 주문 1건, 이미 발송된 주문 1건, 멈춰야 할 재발송 1건, 이미 보냈는지 확인할 주문 2건이 있어요. 파일을 이미 전했나요?");
    expect(count([{ ...completedExchange, cancel: "open" }, completedExchange])).toEqual({ canceled: 1, shipped: 0, heldReplacement: 1, shipCheck: 0 });
    expect(question(count([plain, plain, sent]))).toBe("받은 파일에 이미 보냈는지 확인할 주문 1건이 있어요. 파일을 이미 전했나요?");
    accept("Batch", [["넷이 섞임", asking(mixed)], ...kinds.map(kind => [`${kind}만`, asking({ [kind]: 1 })] as Example), ["없음", asking({})]]);
    for (const kind of kinds.slice(1)) reject("Batch", [[`${kind} 있는데 묻지 않음`, asking({ [kind]: 1 }, { requiresDecision: false })], [`${kind} 묻는 중 전달함`, asking({ [kind]: 1 }, { canMarkDelivered: true })], [`${kind} 파일 없음`, asking({ [kind]: 1 }, { currentFileId: null })], [`${kind} null`, asking({ canceled: 1 }, { [fields[kind]]: null })]]);
    reject("Batch", [["까닭 없이 물음", asking({}, { requiresDecision: true, canMarkDelivered: false })]]);
  });
  it("SCN-RET-17의 네 교환 결과를 현재 받은 파일에서만 같은 필드에 센다", () => {
    const field = schemas.Batch.properties.manualHandoff.properties.heldReplacementOrderCount;
    const planning = scenarios.get("SCN-RET-17")!.join("\n");
    const counted = handoff.heldReplacement.counted as string;
    expect(field.description).toContain(counted);
    for (const phrase of ["우리가 만든 재발송", "검증된 재발송 송장이 없는 경우"]) {
      for (const source of [planning, section, counted]) expect(source).toContain(phrase);
    }
    for (const source of [section, counted]) expect(source).toContain("거부, 반품 전환, 철회로 끝났거나 판매처에서 “교환 완료”");
    expect(counted).toContain("내려받은 현재 확정 발주 파일의 전달 표시 전");
    expect(handoff.marketplaceShipped.single).toContain("물음 하나, 할 일 하나, 답 하나");
    expect(section).toContain("취소됨 → 이미 발송됨 → 멈춰야 할 재발송 → 발송 확인");

    expect(count([completedExchange]).heldReplacement).toBe(1);
    expect(count([{ ...completedExchange, tracking: mark("원주문-송장") }]).heldReplacement).toBe(1);
    expect(count([{ ...completedExchange, replacement: "marketplace" }]).heldReplacement).toBe(0);
    for (const state of ["not_downloaded", "superseded", "marked_delivered"] as const) {
      expect(count([completedExchange], state).heldReplacement, state).toBe(0);
    }
    for (const exchangeOutcome of ["rejected", "returned", "withdrawn"] as const) {
      expect(count([{ ...completedExchange, exchangeOutcome, verifiedReplacementTracking: true }]).heldReplacement, exchangeOutcome).toBe(1);
    }
  });
  it("재발송 사유 재확인 뒤 남은 물음을 유지하고 생략과 0건을 구별한다", () => {
    const approved = { ...completedExchange, exchangeOutcome: "approved" } satisfies HandoffOrder;
    expect(count([approved, sent])).toEqual({ canceled: 0, shipped: 0, heldReplacement: 0, shipCheck: 1 });
    expect(count([{ ...completedExchange, verifiedReplacementTracking: true }]).heldReplacement).toBe(0);
    expect(handoff.heldReplacement.withdrawn).toContain("기존 파일을 유지한 채 “전달함”을 다시 보인다");
    for (const phrase of ["현재 판과 최신 사유를 다시 확인", "TRN-RET-07·TRN-ORD-45의 기존 조건", "거부·반품 전환·철회의 확인 필요는 늦은 송장만으로 닫지 않는다"]) {
      expect(section).toContain(phrase);
    }

    const zero = asking(count([approved]));
    const omitted = { ...zero, manualHandoff: without(zero.manualHandoff, fields.heldReplacement) };
    expect(zero.manualHandoff).toMatchObject({ currentFileId: "file", heldReplacementOrderCount: 0, requiresDecision: false, canMarkDelivered: true });
    expect(omitted.manualHandoff).not.toHaveProperty(fields.heldReplacement);
    accept("Batch", [["확인 0건", zero], ["옛 응답에서 필드 생략", omitted]]);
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
  it("누른 뒤 이 주문 때문에 줄 돈이 0원이 되는 금액이고 송금 완료를 취소한 줄의 남은 조정도 센다", () => {
    const amount = shipped.supplierDidNotShip.confirmation.amount as { dueAfterPress: number; keptAdjustments: string; examples: { line: number | null; adjustments: number[]; completed: boolean; completionCanceled?: boolean; amountKrw: number | null }[] };
    for (const example of amount.examples) {
      const due = example.line === null ? null : example.adjustments.reduce((sum, value) => sum + value, example.line);
      expect(example.amountKrw, JSON.stringify(example)).toBe(due);
      if (due !== null) expect(due - example.amountKrw!, JSON.stringify(example)).toBe(amount.dueAfterPress);
      check("SupplierDidNotShipDeduction", { amountKrw: example.amountKrw, payoutCompleted: example.completed });
    }
    expect(amount.dueAfterPress).toBe(0);
    const canceled = amount.examples.filter(row => row.completionCanceled && row.adjustments.length > 0);
    expect(canceled.length).toBeGreaterThan(0);
    for (const example of canceled) {
      check("PayoutLine", { lineId: "l", productId: null, optionId: null, amountKrw: example.line, marketplaceTracking: { orderItemId: "o", orderRevision: 3, trackingKnown: true, supplierDidNotShip: { markedAt: null, deduction: before(example.amountKrw) } } }, true, "줄의 금액과 뺄 금액이 다름");
      expect(shippedSection).toContain(`나머지도 조정돼 있음 | ${example.line!.toLocaleString("ko-KR")}원 | −10,000원 | 0 |`);
    }
    expect(shippedSection).toMatch(/그 뒤 송금 완료를 취소함 \| 10,000원 \| −4,000원 \| 6,000\./);
    for (const text of [amount.keptAdjustments, shippedSection]) expect(text).toContain("T277-115가 정한다");
    expect(schemas.SupplierDidNotShipDeduction.properties.amountKrw.description).toContain("0원이 되게 하는 금액");
  });
  it("그사이 송금을 마친 것과 완료가 취소된 것과 금액만 바뀐 것을 값으로 가른다", () => {
    const text = (seen: Deduction, now: Deduction) => ({ "/amountKrw": "그사이 금액이 바뀌었어요", "/payoutCompleted": now.payoutCompleted ? "그사이 송금을 마쳤어요" : "그사이 송금 완료가 취소됐어요" })[press(seen, now)!];
    expect([text(before(10000), before(9000)), text(before(10000), done(9000)), text(done(10000), before(9000))]).toEqual(["그사이 금액이 바뀌었어요", "그사이 송금을 마쳤어요", "그사이 송금 완료가 취소됐어요"]);
    for (const words of ["그사이 송금을 마쳤어요", "그사이 송금 완료가 취소됐어요"]) expect(shippedSection).toContain(words);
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
    expect(contract.enabledWith["SupplierDidNotShip.deduction"]).toBe("server_actions");
    // 뺄 금액은 누르는 요청을 켜는 단계와 함께 준다. 읽는 서버가 먼저 주면 버튼이 보이고 누르면 404다.
    const steps = section.slice(section.indexOf("### 호환과 켜는 순서")).split("\n").filter(line => /^\d\. /.test(line));
    expect(steps.findIndex(line => line.includes("`deduction`은 이때 `markSupplierDidNotShip`과 함께 준다"))).toBe(steps.findIndex(line => line.includes("본문을 받는 `markSupplierDidNotShip`")));
    expect(steps.find(line => line.includes("읽는 서버를 배포한다"))).toContain("`supplierDidNotShip.deduction`은 아직 주지 않는다");
    expect(shippedSection).toContain("`supplierDidNotShip.deduction`은 `markSupplierDidNotShip`과 함께 준다");
    expect(contract.owners).toEqual({ storage: ["T277-242", "T277-304", "T277-310", "T277-376", "T277-115"], server: ["T277-243", "T277-311"] });
    const owned = section.slice(section.indexOf("### 저장에 필요한 변경"));
    expect(owned).toMatch(/\| 받는 사람 정보를 가져오는 중과 가져오지 못함 \| T277-310 \|/);
    expect(owned).not.toContain("맡을 작업 없음");
    for (const text of ["T277-310", "T277-311", "#338", "#341", "R456", "R449", "R450", "R452", "T277-242", "T277-243", "T277-277", "T277-304", "T277-115", "#304", "#320", "#322", "#328", "#330", "R438", "R444", "TRN-ORD-66~70"]) expect(section).toContain(text);
    for (const text of [section, JSON.stringify(contract), JSON.stringify(handoff)]) expect(text).not.toMatch(/기획 답 대기|이 계약에 아직 없다/);
    expect(shippedSection).not.toMatch(/고를 값이 없다|이 계약에 없다|이 계약에 아직 없다/);
  });
  it("기존 할 일과 주문은 새 필드 없이 그대로 맞는다", () => {
    check("OrderItem", order);
    check("HomeTask", { ...shipCheckTask, processingAction: "tracking_confirmation", taskKind: undefined, badgeKind: "tracking_check", dueAt: null, deadline: null, detail: { orderNumber: "1" } });
    check("Command", { id: "c", state: "succeeded", resourceId: null, jobIds: [], acceptedAt: checkedAt, completedAt: checkedAt, errors: [] });
  });
});
