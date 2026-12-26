import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components } from "../../../apps/web/app/_shell/api.generated.ts";
import { fixedTracking, outsideConnectionCopy, shippedNoticeExpected, trackingCheckCopy, wrongTracking } from "./fixtures/app-dispatch-planning.ts";
import { followupProduct as product, followupSupplier as supplier } from "./fixtures/claim-followup.ts";
import { plannedTransitions as planned } from "./fixtures/marketplace-dispatch-planning.ts";

// T277-289 살아 있는 거래 연결로 올린 발주가 아니면 앱이 송장을 다시 요청하지도, 이미 발송됨을 알리지도 않는다는 계약 시험. 명세 구조만 본다.
type S = components["schemas"];
type SentBy = S["HomeTaskTrackingIssue"]["sentBy"];
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const api = parse(read("docs/contracts/openapi.yaml")), whole = read("docs/contracts/API.md");
const schemas = api.components.schemas, contract = api["x-app-dispatch-only-contract"], path = api["x-claim-followup-contract"].notifyPath, shipped = api["x-marketplace-dispatched-contract"];
const part = (from: string, to: string) => { const start = whole.indexOf(from), end = whole.indexOf(to, start + 1); expect([start, end].every(index => index >= 0), from).toBe(true); return whole.slice(start, end); };
const guide = part("### 틀린 송장의 요청과 이미 발송됨 알림 (T277-289)", "### 기한이 지난 뒤의 \"전달함\""), shippedGuide = part("### 살아 있는 연결로 올린 발주의 공급처에 알리는 것", "### 이미 있는 값과 대조");
const root = "https://sellerorder.invalid/app-dispatch-only";
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
const validate = ajv.compile({ $ref: `${root}#/components/schemas/HomeTask` });
const valid = (value: unknown) => validate(JSON.parse(JSON.stringify(value)));

type By = "app" | "seller" | "self_ship" | "unknown";
type Case = { id: string; posted: string; now: string; event?: string; by: By; sentBy: SentBy; sentOutsideConnection: boolean | null | "absent"; shippedNotice: boolean };
type Shipped = { by: By; push: boolean; receivedOrderLine: boolean; sellerNotice: boolean };
const cases = contract.cases as Case[], answers = contract.trackingCheck.answers as { by: By; sentBy: SentBy; line: string | null }[], shippedAnswers = contract.marketplaceShipped.answers as Shipped[];

/** 저장된 사실. sheets는 전한 차례대로의 발주서이고 마지막이 끝나지 않은 줄의 것이다. link가 null이면 파일로 전했고 undefined면 읽지 못했다. */
type Link = { posted_at: number; revoked_at: number | null };
type Facts = { selfShip?: boolean; sheets: (Link | null | undefined)[]; /** 그 공급처에 지금 살아 있는 연결이 있는가 */ connected: boolean; /** 그 줄의 TRN-ORD-22가 저장된 시각들. 없으면 EVENT 하나다 */ wrongAt?: number[] };
const EVENT = 5, live: Link = { posted_at: 1, revoked_at: null };
const facts: Record<string, Facts> = {
  live: { sheets: [live], connected: true },
  file_then_connected: { sheets: [null], connected: true },
  unregistered: { sheets: [null], connected: false },
  disconnected: { sheets: [{ posted_at: 1, revoked_at: 3 }], connected: false },
  reconnected: { sheets: [{ posted_at: 1, revoked_at: 3 }], connected: true },
  file_then_reposted_after: { sheets: [{ posted_at: 4, revoked_at: null }], connected: true },
  file_then_reposted_before: { sheets: [{ posted_at: 6, revoked_at: null }], connected: true },
  file_then_reposted_fixed_wrong_again: { sheets: [{ posted_at: 6, revoked_at: null }], connected: true, wrongAt: [EVENT, 8] },
  unknown: { sheets: [undefined], connected: true },
  self_ship: { selfShip: true, sheets: [null], connected: false },
  replacement_live: { sheets: [null, live], connected: true },
  replacement_file: { sheets: [live, null], connected: false },
};
// 기준은 T277-285의 등록부에서 읽는다. 여기에 같은 규칙을 다시 적지 않는다.
const { linkState, pastEvent } = path.appWhen as { linkState: string[]; pastEvent: { clock: "recorded_at"; atOrAfter: "posted_at"; before: "revoked_at" } };
const aliveNow = (link: Link | null) => link !== null && linkState.includes(link.revoked_at === null ? "활성" : "회수됨");
const aliveThen = (link: Link | null, event: { recorded_at: number }) => link !== null && event[pastEvent.clock] >= link[pastEvent.atOrAfter] && (link[pastEvent.before] === null || event[pastEvent.clock] < link[pastEvent.before]!);
/** 송장 확인을 지금 읽을 때의 답. */
function tracking({ selfShip, sheets, connected }: Facts, recorded_at = EVENT): { by: By; sentOutsideConnection: Case["sentOutsideConnection"] } {
  const link = sheets.at(-1);
  if (selfShip) return { by: "self_ship", sentOutsideConnection: "absent" };
  if (link === undefined) return { by: "unknown", sentOutsideConnection: null };
  return { by: aliveNow(link) && aliveThen(link, { recorded_at }) ? "app" : "seller", sentOutsideConnection: connected && !aliveNow(link) };
}
/** 이미 발송됨으로 끝내는 transaction에서 정하는 답. 읽지 못하면 끝내지 않는다. */
const notice = ({ selfShip, sheets }: Facts, recorded_at = EVENT): By => { const link = sheets.at(-1); return selfShip ? "self_ship" : link === undefined ? "unknown" : aliveThen(link, { recorded_at }) ? "app" : "seller"; };

const at = "2026-12-24T09:00:00Z";
const shipment: S["HomeTaskShipment"] = { carrierCode: "CJ", trackingNumber: "123456789012", receivedAt: at, shipmentRevision: 2, orderRevision: 7 };
const task = (detail: object, patch: object = {}): unknown => ({ id: "t", target: { kind: "order_item", id: "o", salesSourceId: null, listingIdentity: null }, category: "송장", group: "other", processingAction: "tracking_input", relation: "product", products: [product], badgeKind: "tracking_check", state: "열림", urgent: false,
  affectedCount: 1, actions: [], reason: "송장을 확인해 주세요.", dueAt: null, deadline: null, ...patch, detail: { orderNumber: "1", supplier, shipment, ...detail } });
const issue = (sentBy: SentBy) => ({ reason: "format", sentBy, duplicates: [] });
const outside = (value: Case["sentOutsideConnection"]) => value === "absent" ? {} : { sentOutsideConnection: value };

describe("기준은 하나다", () => {
  it("새 기준을 정하지 않고 발주를 전한 길을 가리킨다", () => {
    expect([contract.criterion.path, contract.criterion.appWhen]).toEqual(["x-claim-followup-contract.notifyPath", "x-claim-followup-contract.notifyPath.appWhen"]);
    expect(Object.keys(contract)).not.toContain("appWhen");
    expect(path.rule).toContain("틀린 송장을 다시 넣어 달라는 요청과 판매처에서 이미 발송됨 알림도 이 기준을 쓴다(T277-289, x-app-dispatch-only-contract)");
    expect(path.reasonLine.badgeKinds).toEqual(["tracking_check"]);
    expect(guide).toContain("위의 기준을 그대로 쓴다. 새 기준은 없다.");
  });
  it("기획의 두 곳이 같은 기준이다", () => {
    expect(wrongTracking.effects).toContain("그 발주를 살아 있는 거래 연결로 올린 공급사의 화면에 재입력 요청");
    expect(wrongTracking.effects).toContain("그렇게 올리지 않은 발주는(BR-024) 판매자가 고쳐 넣음");
    expect(contract.trackingCheck.event).toBe("TRN-ORD-22");
    const push = schemas.TradeMarketplaceShippedPush.properties.message.const;
    for (const id of contract.marketplaceShipped.transitions as string[]) expect(planned.get(id)!.feedback, id).toContain(`그 발주를 살아 있는 거래 연결로 올린 공급처에만 “${push}”`);
    expect([...planned].filter(([, row]) => row.feedback.includes(push)).map(([id]) => id)).toEqual(contract.marketplaceShipped.transitions);
    expect(shippedNoticeExpected[1]).toBe("연결 전에 파일로 전한 발주면 지금 연결된 공급처라도 알림을 보내지 않는다");
  });
});

describe("경우표", () => {
  it("모든 경우의 답이 저장된 연결과 시각으로 계산한 답과 같다", () => {
    expect(cases.map(row => row.id)).toEqual(Object.keys(facts));
    for (const row of cases) {
      const fact = facts[row.id]!, last = fact.wrongAt?.at(-1), answer = tracking(fact, last), told = notice(fact, last);
      expect([row.by, row.sentOutsideConnection], row.id).toEqual([answer.by, answer.sentOutsideConnection]);
      expect(row.sentBy, row.id).toBe(answers.find(item => item.by === row.by)!.sentBy);
      expect(row.shippedNotice, row.id).toBe(shippedAnswers.find(item => item.by === told)?.push ?? false);
    }
  });
  it("API.md의 표가 같은 차례와 같은 값이다", () => {
    const rows = [...part("| 경우 | 알리는 쪽 |", "**송장 확인의 뒤 문장**").matchAll(/^\| (.+?) \| (.+?) \| (.+?) \| (.+?) \| (.+?) \|$/gm)].slice(2);
    const by = { app: "앱", seller: "판매자", self_ship: "이 표를 쓰지 않음", unknown: "모름" };
    expect(rows.map(row => row.slice(2))).toEqual(cases.map(row => [by[row.by], row.sentBy === null ? "null" : `\`${row.sentBy}\``, row.sentOutsideConnection === "absent" ? "필드 없음" : `${row.sentOutsideConnection}`, row.shippedNotice ? "있음" : "없음"]));
    expect(rows.map(row => row[1])).toEqual(["살아 있는 연결로 올림", "연결하기 전에 파일로 전했고 지금은 연결됨", "미가입 공급처에 파일로 전함", "연결로 올렸는데 그 연결이 끊김", "끊긴 옛 연결로 올렸고 새로 연결됨", "파일로 전한 뒤 같은 차수를 연결로 다시 올림. 사건이 올린 뒤", "파일로 전한 뒤 같은 차수를 연결로 다시 올림. 사건이 올리기 전",
      "파일로 전한 뒤 같은 차수를 연결로 다시 올림. 올린 뒤 공급처가 고쳐 넣은 송장이 또 틀림", "전한 길을 모름", "직접 출고", "대체 공급처로 바뀌었고 새 줄을 살아 있는 연결로 올림", "대체 공급처로 바뀌었고 새 줄을 미가입 공급처에 파일로 전함"]);
  });
  it("T277-285의 표와 겹치는 경우는 답이 같다", () => {
    const earlier = path.cases as { posted: string; now: string; by: string; reasonLine?: boolean }[];
    for (const old of earlier) {
      const row = cases.find(item => item.posted === old.posted && item.now === old.now)!;
      expect([row.by, row.sentOutsideConnection], `${old.posted} ${old.now}`).toEqual([old.by, old.reasonLine ?? false]);
    }
  });
});

describe("송장 확인", () => {
  it("앱이 요청한 것, 판매자가 확인할 것, 앱으로 알릴 수 없는 까닭을 값으로 가른다", () => {
    for (const row of cases) expect(valid(task({ trackingIssue: issue(row.sentBy), ...outside(row.sentOutsideConnection) })), `${row.id} ${JSON.stringify(validate.errors?.slice(0, 3))}`).toBe(true);
    const kinds = (["live", "unregistered", "file_then_connected"] as const).map(id => { const row = cases.find(item => item.id === id)!; return `${row.sentBy} ${row.sentOutsideConnection}`; });
    expect(new Set(kinds).size).toBe(3);
  });
  it("두 값의 짝이 맞지 않으면 받지 않고 옛 서버의 응답은 그대로 받는다", () => {
    const pairs: Record<string, SentBy[]> = { true: ["unregistered_supplier"], false: ["connected_supplier", "unregistered_supplier"], null: [null], absent: ["connected_supplier", "unregistered_supplier", "seller", null] };
    for (const value of [true, false, null, "absent"] as const) for (const sentBy of ["connected_supplier", "unregistered_supplier", "seller", null] as const) expect(valid(task({ trackingIssue: issue(sentBy), ...outside(value) })), `${value} ${sentBy}`).toBe(pairs[`${value}`]!.includes(sentBy));
    expect([null, true, false].map(value => valid(task({ trackingIssue: null, sentOutsideConnection: value })))).toEqual([true, false, false]);
    expect(valid(task({ sentOutsideConnection: false }))).toBe(false);
    expect(valid(task({ sentOutsideConnection: null }))).toBe(false);
    expect(valid(task({ trackingIssue: issue("unregistered_supplier"), sentOutsideConnection: true, supplier: null }))).toBe(false);
    expect(valid(task({ sentOutsideConnection: false }, { badgeKind: "tracking_apply_check", processingAction: "tracking_confirmation" }))).toBe(false);
  });
  it("값을 늘리지 않고 뜻을 설명에 적는다", () => {
    const { sentBy } = schemas.HomeTaskTrackingIssue.properties, { sentOutsideConnection } = schemas.HomeTaskDetail.properties;
    expect(sentBy.enum).toEqual(["connected_supplier", "unregistered_supplier", "seller", null]);
    for (const text of ["지금 연결됐는지가 아니라 그 발주를 전한 길로 정한다", "지금 연결된 공급처여도 같다", "null은 모르는 것이고 화면은 요청했다고 말하지 않는다"]) expect(sentBy.description).toContain(text);
    expect(sentOutsideConnection.description).toContain("회수 안내와 송장 확인(T277-289)에만 준다");
    for (const row of answers) if (row.line) { expect(sentBy.description, row.by).toContain(`"${row.line}"`); expect(guide, row.by).toMatch(new RegExp(`\\| \`${row.sentBy}\` \\| ${row.line}`)); }
    expect(guide).toContain("| null | 어느 문장도 쓰지 않고 서버가 준 `reason`을 보인다 |");
  });
  it("문장은 기획의 글 그대로다", () => {
    const line = (by: By) => answers.find(row => row.by === by)!.line;
    expect(trackingCheckCopy).toBe(`연결된 공급처: ${line("app")} · 미가입 공급처이거나 연결로 보낸 발주가 아니면: ${line("seller")} · 직접 보낸 주문: ${line("self_ship")}`);
    expect(outsideConnectionCopy).toEqual({ where: "취소 차단, 다시 보내 달라고 알리기, 회수 안내, 송장 확인의 상세(지금 연결된 공급처일 때만)", line: path.reasonLine.line });
    expect(contract.trackingCheck.reasonLine.shownWhen).toBe(true);
    expect(whole).toContain(`| 취소 차단, 다시 보내 달라고 알리기, 회수 안내, 송장 확인 | 지금 연결된 공급처인데 앱으로 알릴 수 없는 까닭 |`);
  });
  it("올리기 전에 난 틀린 송장은 요청하지 않고, 올린 뒤 고쳐 넣은 송장이 또 틀리면 요청한다", () => {
    const { sheets, connected, wrongAt } = facts.file_then_reposted_fixed_wrong_again!, [before, after] = wrongAt!;
    expect([tracking({ sheets, connected }, before), tracking({ sheets, connected }, after)]).toEqual([{ by: "seller", sentOutsideConnection: false }, { by: "app", sentOutsideConnection: false }]);
    expect(contract.trackingCheck.whichEvent).toBe("그 발주 줄의 마지막 TRN-ORD-22");
    const fix = contract.trackingCheck.supplierFix;
    expect(fix.transition).toBe("TRN-ORD-23");
    expect([fixedTracking.from, fixedTracking.to, fixedTracking.effects]).toEqual(["송장오류", "송장수령", "재검증"]);
    expect(fixedTracking.condition).toContain("공급사: 송장 수정 입력");
    expect([fix.valid, fix.wrongAgain]).toEqual(["다시 검사해 맞으면 송장 확인이 닫힌다", "또 틀리면 새 TRN-ORD-22이고 올린 뒤에 난 일이므로 앱이 요청한다"]);
    expect(fix.who).toContain("연결로 올린 뒤에는 공급처가 받은 발주에서 스스로 송장을 고쳐 넣을 수 있다");
    expect(contract.trackingCheck.beforePosted).toContain("올리기 전에 난 틀린 송장은 앱이 새로 요청하지 않는다(R453)");
    for (const text of ["**올리기 전에 난 틀린 송장은 앱이 새로 요청하지 않는다**(R453)", "공급처가 받은 발주에서 스스로 송장을 고쳐 넣을 수 있고, 다시 검사해 맞으면 \"송장 확인\"이 닫힌다(TRN-ORD-23)", "또 틀리면 올린 뒤에 난 일이므로 앱이 요청한다. `sentBy`는 `connected_supplier`, `sentOutsideConnection`은 false다"]) expect(guide).toContain(text);
  });
  it("요청한 뒤 연결이 끊기면 요청했다고 말하지 않는다", () => {
    const cut = (connected: boolean): Facts => ({ sheets: [{ posted_at: 1, revoked_at: 7 }], connected });
    expect(tracking(cut(false))).toEqual({ by: "seller", sentOutsideConnection: false });
    expect(tracking(cut(true))).toEqual({ by: "seller", sentOutsideConnection: true });
    expect(contract.trackingCheck.asked).toContain("둘 다 맞아야 한다");
    expect(guide).toContain("그 발주서를 올린 연결이 **지금** 살아 있고, 그 줄의 마지막 TRN-ORD-22가 그 연결로 올린 뒤에 저장됐다.");
    for (const text of [contract.trackingCheck.serverReason, guide.replaceAll("`", "")]) expect(text).toContain("HomeTask.reason");
  });
});

describe("이미 발송됨", () => {
  it("앱이 알리는 발주가 아니면 웹 푸시, 받은 발주 줄, 판매자 알림이 모두 없다", () => {
    const none = { push: false, receivedOrderLine: false, sellerNotice: false };
    expect(shippedAnswers).toEqual([{ by: "app", push: true, receivedOrderLine: true, sellerNotice: false }, { by: "seller", ...none }, { by: "self_ship", ...none }]);
    const table = [...shippedGuide.matchAll(/^\| (웹 푸시|공급처의 받은 발주 줄|판매자 알림과 할 일).*? \| (.+?) \| (.+?) \|$/gm)].map(row => [row[2]!.startsWith("없음"), row[3]!.startsWith("없음")]);
    expect(table).toEqual([[false, true], [false, true], [true, true]]);
    expect(shippedGuide).toContain("**셋 다 생기지 않는다.**");
    expect(contract.marketplaceShipped.noSellerNotice).toContain("판매자에게 따로 알리지 않고 할 일도 만들지 않는다(R425)");
  });
  it("전이 묶음과 받은 파일의 답이 같은 규칙을 가리킨다", () => {
    const group = (shipped.transitions as { ids: string[]; supplierNotice: false | string; selfShip?: { supplierNotice: boolean } }[]).filter(row => row.supplierNotice !== false);
    expect(group.map(row => [row.ids, row.supplierNotice, row.selfShip!.supplierNotice])).toEqual([[contract.marketplaceShipped.transitions, "app_only", false]]);
    expect(shipped.supplierNotice.appOnly).toBe("x-app-dispatch-only-contract.marketplaceShipped");
    // 받은 파일은 전달 이력이 없는 발주서라 연결로 올린 적이 없다.
    const file = api["x-manual-handoff-contract"].marketplaceShipped;
    expect(file.question).toContain("전달 이력 없음");
    expect((file.outcomes as { supplierNotice: unknown }[]).map(row => row.supplierNotice)).toEqual([false, false, false, false]);
    expect(shippedAnswers.find(row => row.by === notice({ sheets: [null], connected: true }))!.push).toBe(false);
    expect(whole).toContain("| TRN-ORD-53으로 끝냄. 파일로 전한 발주라 알림 없음 |");
    expect(JSON.stringify(api)).not.toContain("connected_only");
    expect(whole).not.toContain("연결된 공급처면 알림");
  });
  it("받은 발주 줄과 푸시의 설명이 지금 연결이 아니라 전한 길을 적는다", () => {
    const line = schemas.TradeOrderDetailLine.properties.sellerShippedOnMarketplace.description, push = schemas.TradeMarketplaceShippedPush.description;
    for (const text of ["끝날 때 살아 있는 거래 연결로 올린 발주의 줄에만 준다", "올리기 전에 끝난 주문에는 true를 주지 않는다"]) expect(line).toContain(text);
    for (const text of ["살아 있는 거래 연결로 올린 발주의 공급처에만 보내는 웹 푸시 본문", "파일로 전했거나 끊긴 옛 연결로 올린 발주, 직접 출고에는 보내지 않는다. 지금 연결된 공급처라도 같다"]) expect(push).toContain(text);
  });
  it("끊기와 겹치면 먼저 잠근 쪽대로이고, 정한 뒤 끊겨도 판매자에게 돌리지 않는다", () => {
    const cut = (revoked_at: number): Facts => ({ sheets: [{ posted_at: 1, revoked_at }], connected: false });
    expect([notice(cut(EVENT - 1)), notice(cut(EVENT)), notice(cut(EVENT + 1))]).toEqual(["seller", "seller", "app"]);
    const rule = contract.marketplaceShipped;
    expect(rule.judgedIn).toContain("끊기가 먼저면 알리지 않고 나중이면 알린다");
    expect(rule.beforeSend).toContain("그사이 끊겼으면 보내지 않고 판매자에게도 알리지 않는다");
    expect(rule.unknownPath).toContain("모른 채 끝내고 알림만 빠뜨리지 않는다");
    for (const text of ["끊기가 먼저면 알리지 않고 나중이면 알린다", "그사이 끊겼으면 보내지 않고 판매자에게도 알리지 않는다", "연결을 읽지 못하면 그 transaction을 저장하지 않는다"]) expect(shippedGuide).toContain(text);
  });
});

describe("켜는 순서와 저장", () => {
  it("하지 않은 요청을 했다고 말하지 않는 차례다", () => {
    expect(contract.supplierReentry.contract).toBe("T277-314");
    expect(contract.enableOrder).toEqual(["contract", "storage", "web", "supplier_reentry_screen", "server_read_home", "server_marketplace_close"]);
    const order = part("**송장 확인과 이미 발송됨 알림(T277-289)을 켜는 순서.**", "### 저장에 필요한 변경");
    const at = ["이 계약을 병합한다", "저장을 준비한다", "웹을 배포한다", `공급처 화면에 재입력 요청을 보인다. 계약은 ${contract.supplierReentry.contract}다`, "홈 서버(T277-228)", "알리는 서버(T277-243)"].map(text => order.indexOf(text));
    expect(at.every((index, step) => index > (step ? at[step - 1]! : -1))).toBe(true);
    for (const text of [contract.beforeStorage, order.replaceAll("`", "")]) expect(text).toContain("connected_supplier를 내지 않고 이미 발송됨을 공급처에 알리지 않는다");
  });
  it("저장에 필요한 변경과 맡는 작업을 두 문서가 같게 적는다", () => {
    const storage = part("### 저장에 필요한 변경\n\n이 계약은 DB를 고치지 않았다.", "## 24. ");
    for (const { what, owner } of contract.storage.needed as { what: string; owner: string }[]) expect(storage, what).toContain(owner);
    const rows = storage.split("\n").filter(row => row.includes("(T277-289) |")).map(row => row.split(" | ").at(-1));
    expect(rows).toEqual(["T277-313 |", "T277-313 |", "T277-273 |"]);
    const owner = (text: string) => (contract.storage.needed as { what: string; owner: string }[]).find(row => row.what.includes(text))!.owner;
    expect([owner("sent_outside_connection을 송장 확인에도"), owner("전한 길로 정함"), owner("공급처 알림의 종류")]).toEqual(["T277-313", "T277-313", "T277-273"]);
    for (const text of ["`sent_outside_connection`을 송장 확인에도 받음(T277-289)", "`sentOutsideConnection`과 같은 때의 값으로 줌(T277-289)", "받는 쪽은 살아 있는 연결로 올린 발주의 공급처뿐(T277-289)"]) expect(storage).toContain(text);
  });
});
