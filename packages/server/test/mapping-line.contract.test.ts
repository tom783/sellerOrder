import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components } from "../../../apps/web/app/_shell/dispatch-api.generated.ts";
import { mappingLineScenarios as scenarios, mappingLineTransitions as transitions } from "./fixtures/mapping-line-planning.ts";
import { mappingLinePaths, mappingLineSchemas, replacedOperations } from "./fixtures/mapping-line-projection.ts";

// T277-265 연결 줄 전체의 읽기, 확인, 연결, 해제. 명세 구조만 본다. 서버·DB·화면을 실행하지 않는다.
// 거절 순서, 확인값, 대상 주문은 계약의 등록부를 읽어 푸는 참조 함수로 본다. 등록부의 값이 바뀌면 기대와 달라진다.
type S = components["schemas"];
type Line = S["MappingLine"];
type Connection = S["MappingLineConnection"];
type Preview = S["MappingLineChangePreview"];
type Write = "confirmMappingLine" | "connectMappingLine" | "unlinkMappingLine";
type Example = [string, unknown];
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const api = parse(read("docs/contracts/openapi.yaml")), guide = read("docs/contracts/API.md");
const contract = api["x-mapping-line-contract"], schemas = api.components.schemas;
const section = guide.slice(guide.indexOf("## 25. 연결 줄 전체의"), guide.indexOf("## 26. 수량의 단위"));
const root = "https://sellerorder.invalid/mapping-line";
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
const writes: Write[] = ["confirmMappingLine", "connectMappingLine", "unlinkMappingLine"], all = Object.keys(mappingLinePaths) as (keyof typeof mappingLinePaths)[];
const operation = (name: keyof typeof mappingLinePaths) => { const path = api.paths[mappingLinePaths[name]]; return path.get ?? path.post; };
const conflictSchemas = (name: keyof typeof mappingLinePaths) => (operation(name).responses["409"]?.content["application/problem+json"].schema.anyOf ?? []).map((row: { $ref: string }) => row.$ref.split("/").at(-1));

const key: S["MappingLineKey"] = { salesSourceId: "source-1", identity: { kind: "external_product_id", externalProductId: "P100", productNameRaw: null, optionText: "3kg" } };
const x: Connection = { saleOptionId: "option-x", productName: "감귤", optionName: "3kg", quantityMultiplier: 1, removed: false }, y: Connection = { ...x, saleOptionId: "option-y", productName: "한라봉" };
const names = (confirmed: boolean | null, ...values: string[]) => values.map(name => ({ name, confirmed }));
const confirmedNames = (...values: string[]) => ({ revision: values.length, items: values.map(name => ({ name, confirmedAt: "2026-12-26T01:00:00Z" })) });
const base = { line: key, revision: 7, salesChannel: "토스쇼핑", memberCount: 2, joiningOrderCount: 3 };
const discovered: Line = { ...base, states: ["발견됨"], names: names(false, "감귤3kg", "제주감귤3kg"), confirmedNames: null, connections: [], previousConnection: { state: "none" }, actions: ["connect"] };
const connected: Line = { ...base, states: ["연결됨"], names: names(true, "감귤3kg", "제주감귤3kg"), confirmedNames: confirmedNames("감귤3kg", "제주감귤3kg"), connections: [x], actions: ["connect", "unlink"] };
const recheck: Line = { ...base, states: ["재확인필요"], names: [...names(true, "감귤3kg"), ...names(false, "제주 감귤 3kg")], confirmedNames: confirmedNames("감귤3kg"), connections: [x],
  connectionCheck: { reason: "first_seen", productName: { before: "감귤3kg", now: "제주 감귤 3kg" } }, actions: ["confirm", "connect"] };
const mixed: Line = { ...recheck, states: ["연결됨", "재확인필요"], actions: ["confirm", "connect", "unlink"] };
const removed: Line = { ...recheck, connections: [{ ...x, removed: true }], connectionCheck: { reason: "product_removed", previousProduct: { productName: "감귤", optionName: "3kg" } }, actions: ["connect"] };
const target: S["MappingLineTarget"] = { saleOptionId: "option-y", quantityMultiplier: 1 };
const change: Preview = { action: "connect", revision: 7, asOf: "2026-12-26T01:00:00Z", confirmationRequired: true, impactToken: "token-1", from: [x], to: y, affectedOrderCount: 5, joiningOrderCount: 3, reroutedOrderCount: 1 };
const unlink: Preview = { ...change, action: "unlink", to: null, joiningOrderCount: 0 };
const first: Preview = { ...change, confirmationRequired: false, impactToken: null, from: [], affectedOrderCount: 0, reroutedOrderCount: 0 };
/** 연결됨에 발견됨이 섞인 줄을 지금과 같은 옵션과 배수로 연결함 (R476). */
const extended: Preview = { ...first, from: [x], to: x };
const shown = { saleOptionId: x.saleOptionId!, quantityMultiplier: x.quantityMultiplier };
const messages: Record<string, string> = {
  LINE_NAMES_CHANGED: "그사이 새 상품 이름이 들어왔어요. 이름을 확인하고 다시 눌러 주세요",
  LINE_ORDERS_CHANGED: "그사이 주문이 바뀌었어요. 확인하고 다시 눌러 주세요",
  LINE_CONNECTION_CHANGED: "그사이 상품 연결이 바뀌었어요. 확인하고 다시 눌러 주세요",
  MULTIPLE_CONNECTIONS: "연결된 상품이 여러 개예요. 상품 하나를 골라 주세요",
  OPTION_SETUP_ALREADY_SET: "그사이 이 상품에 정한 값이 생겨 저장하지 않았어요. 확인하고 다시 눌러 주세요",
  STATE_NOT_ELIGIBLE: "그사이 상품 연결이 바뀌었어요. 지금 상태를 확인해 주세요",
  MAPPED_PRODUCT_REMOVED: "연결된 내 상품이 삭제됐어요. 다른 상품에 연결해 주세요",
  TARGET_PRODUCT_REMOVED: "고른 상품이 그사이 삭제되거나 보관되어 연결하지 않았어요. 다른 상품을 골라 주세요",
  MULTIPLIER_ONLY_CHANGE: "이미 이 상품에 연결돼 있어요. 수량을 바꾸려면 연결을 해제하고 다시 연결해 주세요",
};
const problem = (code: string, path: string, extra: object = {}) => ({ type: "about:blank", title: "저장하지 않음", status: 409, code: "INVALID_TRANSITION", traceId: "t", retryable: false, errors: [{ path, code, message: messages[code] ?? "합성 문구" }], ...extra });

// ── 계약의 등록부를 푸는 참조 함수 ───────────────────────────────────────────
type Order = { id: string; state: "발주대기" | "발주보류" | "매칭필요"; batch: string; redelivery?: boolean };
/** 발주서 기준으로 옮기거나 되돌릴 주문. 보내는 중이면 sending이다. */
function affected<T extends Order>(orders: T[]): T[] | "sending" {
  const { states, moves, retained } = contract.impact.affected;
  if (orders.some(order => contract.impact.blocked.states.includes(order.batch))) return "sending";
  return orders.filter(order => {
    if (order.redelivery && contract.impact.affected.fileException === "file_received_then_not_delivered_before_new_file_moves") return true;
    if (!moves.includes(order.batch) && !retained.includes(order.batch)) throw new Error(`등록부에 없는 발주서 상태: ${order.batch}`);
    return moves.includes(order.batch) && states.includes(order.state);
  });
}
type Sold = { id: string; listing: string; option: string | null; multiplier: number; ownSupplier?: boolean; unit?: "listing" | "sale_option" };
/** 줄의 대상 주문(R467·R507). 발주서의 조건은 affected가 따로 본다. */
function targets<T extends Sold>(orders: T[], listings: string[], chosen?: string) {
  const rule = contract.impact.affected.orders;
  return orders.filter(order => {
    if (rule.listing === "member_of_this_line" && !listings.includes(order.listing)) return false;
    if (rule.quantityUnit && (order.unit ?? "listing") !== rule.quantityUnit) return false;
    if (rule.option === "present" && order.option === null) return false;
    return !(chosen && rule.connectOnly === "option_differs_from_chosen" && order.option === chosen);
  });
}
/** 새 연결을 따를, 연결을 기다리던 주문. */
const joining = (orders: Sold[]) => orders.filter(order => (order.unit ?? "listing") === contract.impact.joining.quantityUnit);
type Impact = { line: unknown; action: string; from: unknown; to: unknown; affected: Order[]; joining: Order[]; rerouted: Order[] };
function token(impact: Impact) {
  const ids = (orders: Order[]) => orders.map(order => order.id).sort();
  const values: Record<string, unknown> = { ...impact, affected_order_ids: ids(impact.affected), joining_order_ids: ids(impact.joining), rerouted_order_ids: ids(impact.rerouted) };
  const digest = (part: "connection" | "orders") => createHash("sha256").update(JSON.stringify(contract.impact.boundTo[part].map((field: string) => { if (!(field in values)) throw new Error(`확인값에 쓸 값이 없음: ${field}`); return values[field]; }))).digest("hex");
  return { connection: digest("connection"), orders: digest("orders") };
}
/** 확인받은 값과 지금 값을 견줘 줄 사유. */
function changedCode(before: Impact, now: Impact): string | null {
  const a = token(before), b = token(now), connection = a.connection !== b.connection, orders = a.orders !== b.orders;
  return connection && orders ? contract.impact.changedCode.both : connection ? contract.impact.changedCode.connection : orders ? contract.impact.changedCode.orders : null;
}
type Failure = "authorization" | "line_404" | "replay" | "target_404" | "target_409" | "multiple_409" | "connection_409" | "state_409" | "setup_409" | "incomplete_422" | "sending_409" | "names_409" | "orders_409" | "revision_412";
type Slot = { localTime: string; weekdays: number[] };
/** own은 따로 정해 저장한 켜진 시각이고 null이면 공급처와 같게다. supplierTimes는 공급처의 켜진 시각이다. */
type Setup = { sku: string | null; supplierId: string | null; own: Slot[] | null; supplierTimes: Slot[] };
type Sent = { sku?: string; supplierId?: string; scheduleTimes?: string[] };
const everyDay = [1, 2, 3, 4, 5, 6, 7], daily = (...times: string[]): Slot[] => times.map(localTime => ({ localTime, weekdays: everyDay }));
/** 켜진 시각을 "요일 시각"의 집합으로 편 것. 같은 시각을 요일로 나눠 적어도 같다. */
const spread = (slots: Slot[]) => JSON.stringify([...new Set(slots.flatMap(slot => slot.weekdays.map(day => `${day} ${slot.localTime}`)))].sort());
/** 옵션의 지금 값(null은 빔)에 보낸 값을 더함. 다른 칸이 있으면 그 칸들만 준다. scheduleTimes의 []는 공급처와 같게다. */
function setup(current: Setup, sent: Sent) {
  const rule = contract.target, conflicts: string[] = [], saved: string[] = [];
  const emptyTimes = (rule.scheduleEmptyWhen as string[]).every(reason => ({ no_own_times_saved: current.own === null, no_enabled_supplier_time: !current.supplierTimes.length })[reason]);
  const sameTimes = (times: string[]) => times.length ? current.own !== null && rule.timesWithoutWeekdays === "every_day" && spread(daily(...times)) === spread(current.own) : rule.emptyScheduleTimes === "same_as_supplier" && current.own === null;
  for (const field of rule.setup as (keyof Sent)[]) {
    if (sent[field] === undefined) continue;
    const empty = field === "scheduleTimes" ? emptyTimes : current[field] === null, same = field === "scheduleTimes" ? sameTimes(sent.scheduleTimes!) : current[field] === sent[field];
    if (empty && rule.setupAccepted.includes("was_empty")) saved.push(field);
    else if (!(rule.setupAccepted.includes("same_as_current") && same)) conflicts.push(`/target/${field}`);
  }
  return conflicts.length ? { code: rule.setupRejected as string, conflicts } : { saved };
}
/** 여러 사유가 함께 걸렸을 때 먼저 주는 것. */
const outcome = (name: Write, failures: Failure[]) => (contract.checkOrder[name] as Failure[]).find(step => failures.includes(step)) ?? "saved";
/** 화면에 보인 이름으로 확인했을 때 저장되는 이름. 화면에 없던 새 이름이 있으면 저장하지 않는다. */
function confirm(shown: string[], now: string[], before: string[]) {
  if (now.some(name => !shown.includes(name))) return contract.confirmNames.unseenName as string;
  const added = { shownNames: shown, currentNames: now }[contract.confirmNames.added as string]!.filter(name => now.includes(name) || contract.confirmNames.goneName === "saved_as_confirmed");
  return [...new Set([...before, ...added])];
}

describe("연결 줄을 읽음 (완료 기준 ①)", () => {
  it("상품명 원문 전부, 이름마다 확인했는지, 확인한 이름 목록과 판, 지금 연결, 까닭을 준다", () => {
    accept("MappingLine", [["연결 없음", discovered], ["연결됨", connected], ["처음 보는 이름", recheck], ["섞임", mixed], ["내 상품이 삭제됨", removed], ["까닭을 모름", { ...recheck, connectionCheck: null }],
      ["이름 기록이 없는 옛 연결", { ...connected, names: names(null, "감귤3kg"), confirmedNames: null }], ["지금 연결이 둘", { ...mixed, connections: [x, y], actions: ["connect", "unlink"] }],
      ["빈 상품명", { ...discovered, names: names(false, "") }], ["이름 300개", { ...discovered, names: names(false, ...Array.from({ length: 300 }, (_, index) => `이름${index}`)) }]]);
    for (const field of ["names", "confirmedNames", "revision", "connections", "actions"]) check("MappingLine", without(connected, field), false, field);
    expect(schemas.MappingLine.properties.names.maxItems, "이름을 자르지 않는다").toBeUndefined();
    expect(schemas.MappingLine.properties.names.description).toContain("자르지 않는다");
  });
  it("모르는 것을 확인한 것이나 확인하지 않은 것으로 주지 않는다", () => {
    reject("MappingLine", [["기록이 없는데 확인함", { ...connected, confirmedNames: null }], ["기록이 없는데 확인하지 않음", { ...connected, confirmedNames: null, names: names(false, "감귤3kg") }],
      ["기록이 있는데 모름", { ...connected, names: names(null, "감귤3kg") }], ["연결이 없는데 확인함", { ...discovered, names: names(true, "감귤3kg") }], ["연결이 없는데 모름", { ...discovered, names: names(null, "감귤3kg") }],
      ["까닭이 빠짐", without(recheck, "connectionCheck")], ["다시 볼 것이 없는데 까닭", { ...connected, connectionCheck: null }]]);
  });
  it("상태와 연결과 할 수 있는 일이 맞지 않으면 거부한다", () => {
    reject("MappingLine", [["연결됨인데 연결이 없음", { ...connected, connections: [], confirmedNames: null, names: names(false, "가") }], ["발견됨뿐인데 연결", { ...discovered, connections: [x] }],
      ["다시 볼 것이 없는데 확인", { ...connected, actions: ["confirm", "connect", "unlink"] }], ["삭제된 상품을 확인", { ...removed, actions: ["confirm", "connect"] }],
      ["연결이 둘인데 확인", { ...mixed, connections: [x, y] }], ["재확인필요뿐인데 해제", { ...recheck, actions: ["confirm", "connect", "unlink"] }], ["연결됨인데 해제가 없음", { ...connected, actions: ["connect"] }],
      ["연결이 없음", { ...recheck, actions: ["confirm"] }]]);
  });
  it("새 ID 없이 홈과 목록이 이미 주는 두 값으로 찾고 원문을 바꾸지 않는다", () => {
    const parameters = operation("getMappingLine").parameters as { name: string; required: boolean; allowEmptyValue?: boolean }[];
    expect(parameters.map(row => [row.name, row.required])).toEqual([["salesSourceId", true], ["identityKind", true], ["externalProductId", false], ["productNameRaw", false], ["optionText", true]]);
    expect(parameters.filter(row => row.allowEmptyValue).map(row => row.name)).toEqual(["externalProductId", "productNameRaw", "optionText"]);
    expect(contract.lineKey.fields).toEqual(schemas.MappingLineKey.required);
    for (const field of ["salesSourceId", "listingIdentity"]) expect(schemas.HomeTaskTarget.required).toContain(field);
    for (const field of ["salesSourceId", "identity"]) expect(schemas.ListingConnectionRow.required).toContain(field);
    accept("MappingLineKey", [["상품 ID", key], ["상품명", { salesSourceId: "s", identity: { kind: "product_name", externalProductId: null, productNameRaw: "감귤 ", optionText: "" } }]]);
    reject("MappingLineKey", [["조회 ID", { ...key, id: "row-1" }], ["저장 행", { ...key, listingId: "listing-1" }], ["섞인 영역", { ...key, identity: { ...key.identity, productNameRaw: "감귤" } }]]);
  });
});

describe("연결이 맞아요 (완료 기준 ②)", () => {
  it("보인 이름만 더하고, 보이지 않은 새 이름이 있으면 아무것도 저장하지 않는다 (SCN-MAP-09)", () => {
    expect(confirm(["감귤3kg", "제주 감귤 3kg"], ["제주 감귤 3kg", "감귤3kg"], ["감귤3kg"])).toEqual(["감귤3kg", "제주 감귤 3kg"]);
    expect(confirm(["감귤3kg"], ["감귤3kg", "새 이름"], ["감귤3kg"])).toBe("LINE_NAMES_CHANGED");
    expect(confirm(["감귤3kg", "사라진 이름"], ["감귤3kg"], []), "사라지기만 함 (R476)").toEqual(["감귤3kg", "사라진 이름"]);
    expect(confirm(["감귤3kg", "사라진 이름"], ["감귤3kg", "새 이름"], []), "하나가 사라지고 하나가 들어옴").toBe("LINE_NAMES_CHANGED");
    expect(confirm(["가", "나"], ["가", "나"], ["지금은 팔지 않는 이름"])).toEqual(["지금은 팔지 않는 이름", "가", "나"]);
    expect(confirm(["감귤3kg"], ["감귤3kg "], []), "빈칸도 다른 이름").toBe("LINE_NAMES_CHANGED");
    expect(contract.confirmNames).toMatchObject({ added: "shownNames", keepsFirstConfirmedAt: "multiplier_not_changed", inheritedOnReconnect: false });
    accept("MappingLineConfirm", [["둘", { line: key, shownConnection: shown, shownNames: ["감귤3kg", "제주 감귤 3kg"] }], ["빈 상품명", { line: key, shownConnection: shown, shownNames: [""] }]]);
    reject("MappingLineConfirm", [["이름을 보내지 않음", { line: key, shownConnection: shown }], ["보인 연결을 보내지 않음", { line: key, shownNames: ["가"] }], ["빈 목록", { line: key, shownConnection: shown, shownNames: [] }], ["겹침", { line: key, shownConnection: shown, shownNames: ["가", "가"] }], ["다른 상품", { line: key, shownConnection: shown, shownNames: ["가"], target }]]);
  });
  it("이름이나 연결이 바뀌었으면 COPY의 글과 지금 줄을 함께 준다", () => {
    const current = { line: recheck, preview: null };
    accept("MappingLineChanged", [["이름", problem("LINE_NAMES_CHANGED", "/shownNames", { current })], ["연결", problem("LINE_CONNECTION_CHANGED", "/shownConnection", { current })]]);
    const changed = problem("LINE_NAMES_CHANGED", "/shownNames", { current });
    reject("MappingLineChanged", [["지금 값이 없음", without(changed, "current")], ["지금 줄이 없음", { ...changed, current: { preview: null } }], ["다른 사유", problem("STATE_NOT_ELIGIBLE", "/shownNames", { current })], ["다시 보내도 됨", { ...changed, retryable: true }],
      ["글이 다름", { ...changed, errors: [{ ...changed.errors[0], message: messages.LINE_ORDERS_CHANGED }] }]]);
    expect(conflictSchemas("confirmMappingLine")).toEqual(["MappingLineConflict", "MappingLineChanged"]);
  });
  it("재확인필요인 줄은 배수만 고쳐 확인하고, 기다리던 주문과 새 주문부터 쓴다 (SCN-MAP-04, R466)", () => {
    const send = { line: key, shownConnection: shown, shownNames: ["2상자"] };
    accept("MappingLineConfirm", [["배수를 보내지 않음", send], ["1에서 2로", { ...send, quantityMultiplier: 2 }], ["끝 값", { ...send, quantityMultiplier: 2147483647 }]]);
    reject("MappingLineConfirm", [["0", { ...send, quantityMultiplier: 0 }], ["소수", { ...send, quantityMultiplier: 1.5 }], ["모름", { ...send, quantityMultiplier: null }], ["저장 범위를 넘음", { ...send, quantityMultiplier: 2147483648 }], ["확인값", { ...send, impactToken: "t" }]]);
    const rule = contract.multiplier, orders = [{ id: "waiting", kind: "joining_orders" }, { id: "new", kind: "new_orders" }, { id: "following", kind: "orders_following_current_connection" }];
    const after = (sent?: number) => Object.fromEntries(orders.map(order => [order.id, rule.confirmAppliesTo.includes(order.kind) && !rule.confirmKeepsPrevious.includes(order.kind) ? sent ?? 1 : 1]));
    expect(after(2)).toEqual({ waiting: 2, new: 2, following: 1 });
    expect(after()).toEqual({ waiting: 1, new: 1, following: 1 });
    expect(rule).toMatchObject({ meaning: "내 판매 옵션 수량 = 판매처 주문 수량 × quantityMultiplier", default: 1, changeOnly: { withRecheck: "confirmMappingLine", withoutRecheck: "MULTIPLIER_ONLY_CHANGE" }, confirmPreview: false });
    for (const name of ["MappingLineConnection", "MappingLineTarget"]) expect(schemas[name].properties.quantityMultiplier.description, name).toContain("내 판매 옵션 수량 = 판매처 주문 수량 × 이 배수");
    for (const name of ["previewMappingLineChange", "connectMappingLine"] as const) expect(operation(name).description, name).toContain("재확인필요가 없는 줄은 409 MULTIPLIER_ONLY_CHANGE");
    expect(schemas.MappingLineConfirmedNames.properties.items.items.properties.confirmedAt.description).toContain("배수를 고쳐 확인하면 목록이 새로 시작하므로 그때가 된다");
    expect(section).toContain("배수를 고쳤으면 목록이 `shownNames`만으로 새로 시작하고 `confirmedAt`도 그때다");
    expect(contract.serverRules).toMatchObject({ multiplier: "order_mapping_rule_id", onMove: ["sale_option_id", "mapping_rule_id"], onUnlink: expect.stringContaining("함께 비운다") });
    expect(rule.readFrom).toContain("살아 있는 적용으로 읽지 않는다");
    accept("MappingLineConfirmResult", [["새 배수 하나", { line: { ...connected, connections: [{ ...x, quantityMultiplier: 2 }] }, nextDispatchOrderCount: 1 }]]);
    reject("MappingLineConfirmResult", [["배수가 둘", { line: { ...connected, connections: [x, { ...x, quantityMultiplier: 2 }] }, nextDispatchOrderCount: 1 }]]);
  });
  it("결과는 연결됨인 줄과 다음 발주에 들어간 주문 수다", () => {
    accept("MappingLineConfirmResult", [["세 건", { line: connected, nextDispatchOrderCount: 3 }], ["0건", { line: connected, nextDispatchOrderCount: 0 }]]);
    reject("MappingLineConfirmResult", [["수가 없음", { line: connected }], ["아직 재확인필요", { line: recheck, nextDispatchOrderCount: 3 }], ["일부만 바뀜", { line: { ...mixed, names: connected.names }, nextDispatchOrderCount: 3 }], ["확인하지 않은 이름", { line: { ...connected, names: names(false, "가") }, nextDispatchOrderCount: 0 }]]);
    expect(contract.feedback.confirmMappingLine).toEqual({ count: "nextDispatchOrderCount", zero: "앞 문장만" });
  });
  it("삭제된 상품과 둘 이상의 연결에는 쓸 수 없고, 보내는 중이어도 받는다", () => {
    accept("MappingLineConflict", [...["STATE_NOT_ELIGIBLE", "MAPPED_PRODUCT_REMOVED", "MULTIPLE_CONNECTIONS", "MULTIPLIER_ONLY_CHANGE"].map((code): Example => [code, problem(code, "/line")]), ["고른 상품이 삭제됨", problem("TARGET_PRODUCT_REMOVED", "/target/saleOptionId")], ["멱등 충돌", { ...without(problem("", ""), "errors"), code: "IDEMPOTENCY_KEY_REUSED" }]]);
    reject("MappingLineConflict", [...["STATE_NOT_ELIGIBLE", "MAPPED_PRODUCT_REMOVED", "TARGET_PRODUCT_REMOVED"].map((code): Example => [`${code}의 글이 다름`, { ...problem("", ""), errors: [{ path: "/target/saleOptionId", code, message: "합성" }] }]), ["고른 상품의 자리가 다름", problem("TARGET_PRODUCT_REMOVED", "/line")], ["연결 둘의 글이 다름", { ...problem("", ""), errors: [{ path: "/line", code: "MULTIPLE_CONNECTIONS", message: "합성" }] }], ["배수만 바꿈의 글이 다름", { ...problem("", ""), errors: [{ path: "/target/quantityMultiplier", code: "MULTIPLIER_ONLY_CHANGE", message: "합성" }] }], ["사유가 없음", without(problem("", ""), "errors")], ["모르는 사유", problem("OTHER", "/line")], ["사유가 둘", { ...problem("", ""), errors: ["STATE_NOT_ELIGIBLE", "MULTIPLE_CONNECTIONS"].map(code => ({ path: "/line", code, message: "합성" })) }]]);
    expect(contract.impact.blocked.operations).not.toContain("confirmMappingLine");
    expect(conflictSchemas("confirmMappingLine")).not.toContain("DispatchInProgressProblem");
  });
});

describe("다른 상품에 연결과 해제 (완료 기준 ③)", () => {
  it("있던 연결은 0건이어도 확인받고, 첫 연결은 확인 없이 받는다 (SCN-MAP-06·10)", () => {
    accept("MappingLineChangePreview", [["바꾸기", change], ["해제", unlink], ["첫 연결", first], ["바뀌는 것이 없는 연결", extended], ["0건이어도 확인", { ...change, affectedOrderCount: 0, reroutedOrderCount: 0 }], ["지금 연결이 둘", { ...change, from: [x, y] }], ["삭제된 상품에서", { ...change, from: [{ ...x, removed: true }] }]]);
    reject("MappingLineChangePreview", [["확인값이 없음", { ...change, impactToken: null }], ["지금 연결을 숨김", { ...change, from: [] }], ["확인 없이 연결 둘을 하나로", { ...first, from: [x, y], to: x }], ["첫 연결에 확인값", { ...first, impactToken: "t" }], ["첫 연결인데 옮길 주문", { ...first, affectedOrderCount: 1 }], ["첫 연결인데 공급처를 따로 정한 주문", { ...first, reroutedOrderCount: 1 }], ["옮길 주문이 없는데 공급처를 따로 정한 주문", { ...change, affectedOrderCount: 0 }], ["공급처를 따로 정한 수가 없음", without(change, "reroutedOrderCount")], ["확인 없는 해제", { ...unlink, confirmationRequired: false, impactToken: null, from: [], affectedOrderCount: 0, reroutedOrderCount: 0 }],
      ["해제에 새 연결", { ...unlink, to: y }], ["해제로 들어갈 주문", { ...unlink, joiningOrderCount: 1 }], ["새 연결이 없음", { ...change, to: null }], ["삭제된 상품으로", { ...change, to: { ...y, removed: true } }], ["돌아갈 수가 없음", without(unlink, "affectedOrderCount")]]);
    accept("MappingLineChange", [["연결", { line: key, action: "connect", target }], ["해제", { line: key, action: "unlink" }]]);
    reject("MappingLineChange", [["상품이 없음", { line: key, action: "connect" }], ["해제에 상품", { line: key, action: "unlink", target }]]);
  });
  it("미발주 수는 옮기는 발주서의 발주대기와 발주보류만 세고 보낸 것과 파일을 받은 것은 두지 않는다", () => {
    const order = (id: string, batch: string, state: Order["state"] = "발주대기", redelivery = false): Order => ({ id, batch, state, redelivery });
    const five = [order("1", "open_including_elapsed"), order("2", "review_pending"), order("3", "failed_confirmed_not_received"), order("4", "unassigned"), order("5", "claim_held", "발주보류")];
    const kept = [order("6", "sent"), order("7", "file_received"), order("8", "unassigned", "매칭필요"), order("11", "self_ship_listed"), order("12", "failed_unknown_received"), order("13", "left_possibly_sent_batch"), order("14", "left_possibly_sent_batch", "발주보류"), order("15", "exchange_resend"), order("16", "supplier_unavailable_undecided")];
    expect((affected([...five, ...kept]) as Order[]).map(row => row.id)).toEqual(["1", "2", "3", "4", "5"]);
    expect((affected([order("9", "file_received", "발주대기", true)]) as Order[]).length, "아직 안 전했어요").toBe(1);
    for (const batch of ["pre_dispatch_check", "dispatching"]) expect(affected([...five, order("10", batch)]), batch).toBe("sending");
    const supplier = api["x-dispatch-supplier-change-contract"], own = contract.impact.affected;
    expect(own.retained).toEqual([...supplier.retained, "failed_unknown_received", "left_possibly_sent_batch", "exchange_resend", "supplier_unavailable_undecided", "self_ship_listed"]);
    expect(supplier.exchangeResend).toBe("retain_original_unless_disconnected");
    expect(own.moves, "거래처 상품 연결이 끊긴 교환 재발송").toContain("stopped_disconnected");
    expect(own.orders).toEqual({ listing: "member_of_this_line", quantityUnit: "listing", option: "present", multiplier: "not_compared", connectOnly: "option_differs_from_chosen" });
    expect(section).toContain("시각만 지났고 아직 열린 발주서면 세고, 재확인 중이면 409다");
    expect([own.moves, own.fileException, contract.impact.blocked.states, contract.impact.blocked.reason]).toEqual([supplier.moves, supplier.fileException, supplier.blockedStates, supplier.blockedReasonCode]);
    for (const name of contract.impact.blocked.operations) expect(conflictSchemas(name), name).toContain("DispatchInProgressProblem");
    expect(contract.impact.blocked.operations).toEqual(["previewMappingLineChange", "connectMappingLine", "unlinkMappingLine"]);
  });
  it("이 줄에서 판매 옵션이 있는 주문을 세고, 배수는 견주지 않는다 (R467·R507)", () => {
    const sold = (id: string, listing: string, option: string | null, multiplier = 1, ownSupplier = false): Sold => ({ id, listing, option, multiplier, ownSupplier }), ids = (orders: Sold[]) => orders.map(order => order.id);
    const orders = [sold("새 배수", "a", "X", 2), sold("전 배수", "a", "X", 1), sold("옛 상품", "a", "W"), sold("기다림", "a", null), sold("다른 줄", "z", "X", 2)];
    expect(ids(targets(orders, ["a"], "Y")), "다른 상품에 연결").toEqual(["새 배수", "전 배수", "옛 상품"]);
    expect(ids(targets(orders, ["a"])), "해제").toEqual(["새 배수", "전 배수", "옛 상품"]);
    const mixedLine = [sold("x1", "a", "X"), sold("x2", "a", "X"), sold("x3", "a", "X", 1, true), sold("y1", "b", "Y"), sold("y2", "b", "Y", 1, true)];
    const chosen = targets(mixedLine, ["a", "b"], "X");
    expect([chosen.length, chosen.filter(order => order.ownSupplier).length], "문서의 예: X를 고름").toEqual([2, 1]);
    expect(targets(mixedLine, ["a", "b"]).length, "해제는 둘 다").toBe(5);
    expect(section).toContain("| Y 2건 | X, 배수 2 | `affectedOrderCount` 2, `reroutedOrderCount` 1 |");
    expect(section).toContain("| X 3건 | X, 배수 1 그대로 | 없음 |");
  });
  it("X → Y 뒤 남은 두 주문을 Y → Z와 해제에 세고 X로 돌아갈 때는 둔다 (R507)", () => {
    type Candidate = Sold & Order & { option: string; supplier: string; supplierEvents: string[] };
    const earlier: Candidate = { id: "늦게 등록한 주문서 링크", listing: "a", option: "X", multiplier: 2, state: "발주대기", batch: "unassigned", supplier: "공급처 X", supplierEvents: [] };
    const returned: Candidate = { ...earlier, id: "대체 공급처를 정해 돌아온 주문", multiplier: 1, supplier: "공급처 Y", supplierEvents: ["TRN-ORD-18"] };
    const current: Candidate = { ...earlier, id: "지금 연결의 주문", option: "Y", supplier: "공급처 Y", state: "발주보류", batch: "claim_held" };
    const kept: Candidate = { ...returned, id: "이미 나갔을 수 있는 주문", batch: "left_possibly_sent_batch" };
    const candidates = [earlier, returned, current, kept];
    const suppliersByOption = new Map([["X", "공급처 X"], ["Y", "공급처 Y"]]);
    const rule = contract.impact.rerouted;
    expect(rule).toEqual({ within: "affected", selectedBy: "TRN-ORD-18", noLaterTransition: ["TRN-ORD-35", "TRN-ORD-36", "TRN-ORD-46", "TRN-ORD-47"], compare: { actual: "fulfillment_supplier", expected: "supplier_for_orders_stored_sale_option" } });
    const counts = (orders: Candidate[], chosen?: string) => {
      const moved = affected(targets(orders, ["a"], chosen));
      if (moved === "sending") throw new Error("보내는 중인 주문");
      const rerouted = moved.filter(order => {
        const selected = order.supplierEvents.lastIndexOf(rule.selectedBy);
        return selected >= 0 && !order.supplierEvents.slice(selected + 1).some(event => rule.noLaterTransition.includes(event)) &&
          order.supplier !== suppliersByOption.get(order.option);
      });
      return { affected: moved, rerouted };
    };
    for (const chosen of ["Z", undefined]) {
      const impact: Impact = { line: key, action: chosen ? "connect" : "unlink", from: [y], to: chosen ?? null, joining: [], ...counts(candidates, chosen) };
      expect(impact.affected.map(order => order.id)).toEqual([earlier.id, returned.id, current.id]);
      expect(impact.rerouted.map(order => order.id)).toEqual([returned.id]);
      const sameCount = candidates.map(order => order === earlier ? { ...order, id: "다른 옛 주문" } : order);
      expect(changedCode(impact, { ...impact, ...counts(sameCount, chosen) })).toBe("LINE_ORDERS_CHANGED");
      const sameSupplier = candidates.map(order => order === returned ? { ...order, supplier: "공급처 X" } : order);
      expect(counts(sameSupplier, chosen).rerouted).toEqual([]);
      const laterMove = candidates.map(order => order === returned ? { ...order, supplierEvents: ["TRN-ORD-18", "TRN-ORD-46"] } : order);
      expect(counts(laterMove, chosen).rerouted).toEqual([]);
    }
    const back = counts(candidates, "X");
    expect(back).toEqual({ affected: [current], rerouted: [] });
    expect(section).toContain("Y → X로 돌아가면 두 주문은 이미 X이므로 옮기지 않는다. 각 주문의 `mapping_rule_id`와 배수를 유지");
    const preview = schemas.MappingLineChangePreview.properties;
    expect(preview.affectedOrderCount.description).toContain("새 옵션과 이미 같은 주문은 옮기지 않고 전 배수 그대로이며 세지 않는다");
    expect(preview.reroutedOrderCount.description).toContain("그 주문에 저장된 판매 옵션의 발주 설정이 가리키는 공급처");
    expect(schemas.MappingLineConnectResult.properties.movedOrderCount.description).toContain("확인받은 affectedOrderCount와 같은 주문을 센다");
    expect(schemas.MappingLineImpactToken.description).toContain("affectedOrderCount, joiningOrderCount, reroutedOrderCount 각각에 해당하는 주문 집합");
    for (const name of ["connectMappingLine", "unlinkMappingLine"] as const) expect(operation(name).description, name).toContain("옛 주문서 링크로 뒤늦게 등록된 주문과 옛 상품에서 대체 공급처를 정해 발주대기가 된 주문도 포함");
  });
  it("내 상품을 직접 고른 주문은 연결을 바꾸거나 해제해도 그대로이고 어느 수에도 세지 않는다 (R478)", () => {
    const followed: Sold = { id: "판매처 주문", listing: "a", option: "X", multiplier: 2 }, rerouted: Sold = { ...followed, id: "공급처를 따로 정함", ownSupplier: true };
    const picked: Sold[] = [{ ...followed, id: "직접 입력", unit: "sale_option" }, { ...rerouted, id: "직접 입력하고 공급처를 따로 정함", unit: "sale_option" }];
    for (const chosen of ["Y", undefined]) {
      const moved = targets([followed, rerouted, ...picked], ["a"], chosen);
      expect([moved.map(order => order.id), moved.filter(order => order.ownSupplier).length], chosen ?? "해제").toEqual([["판매처 주문", "공급처를 따로 정함"], 1]);
      expect(targets(picked, ["a"], chosen)).toEqual([]);
    }
    // 배수를 읽지 못해 매칭 필요가 된 주문은 판매 옵션이 차 있어도 새 연결을 따른다.
    const unread: Sold = { ...followed, id: "수량을 모름" }, waiting: Sold = { ...followed, id: "기다림", option: null };
    expect(joining([unread, waiting, ...picked]).map(order => order.id)).toEqual(["수량을 모름", "기다림"]);
    expect(contract.impact.joining.quantityUnknown).toBe("counted_and_follows_new_connection");
    const own = contract.impact.ownProductPicked, units = api["x-quantity-unit-contract"].intake as { from: string; unit: string }[];
    expect(own).toEqual({ quantityUnit: "sale_option", from: ["direct_entry", "conversation_paste", "excel_own_product"], onConnect: "stays", onUnlink: "stays", onRecheck: "keeps_dispatching", countedIn: [], boundToImpactToken: false, decision: "R478" });
    expect(units.filter(row => row.unit === own.quantityUnit).map(row => row.from)).toEqual(own.from);
    for (const [name, field] of [["MappingLine", "joiningOrderCount"], ["MappingLineChangePreview", "affectedOrderCount"]] as const) expect(schemas[name].properties[field].description, field).toContain("내 상품을 직접 고른 주문");
    for (const text of ["5. 수량의 단위가 판매처 주문 수량이다", "새 연결로 옮기지 않고, 해제해도 매칭 필요로 돌리지 않는다. 줄이 재확인필요가 돼도 멈추지 않는다"]) expect(section).toContain(text);
  });
  it("확인 창에 보인 세 수의 주문이나 연결이 다르면 다시 확인받고, 둘 다 바뀌면 연결이 바뀐 것만 알린다", () => {
    const orders = (...ids: string[]): Order[] => ids.map(id => ({ id, state: "발주대기", batch: "unassigned" }));
    const one: Impact = { line: key, action: "connect", from: [x], to: y, affected: orders("1", "2"), joining: orders("3"), rerouted: orders("2") };
    expect(changedCode(one, { ...one, affected: orders("2", "1") }), "순서만 다름").toBeNull();
    for (const [label, other] of [["같은 수의 다른 주문", { affected: orders("2", "4") }], ["줄어듦", { affected: orders("2") }], ["기다리는 주문이 늘어남", { joining: orders("3", "5") }], ["기다리는 주문이 바뀜", { joining: orders("5") }], ["공급처를 따로 정한 주문이 바뀜", { rerouted: orders("1") }], ["공급처를 따로 정한 주문이 없어짐", { rerouted: [] }]] as [string, Partial<Impact>][])
      expect(changedCode(one, { ...one, ...other }), label).toBe("LINE_ORDERS_CHANGED");
    for (const [label, other] of [["지금 연결", { from: [y] }], ["새 연결의 배수", { to: { ...y, quantityMultiplier: 2 } }], ["하려는 일", { action: "unlink" }], ["다른 줄", { line: { ...key, salesSourceId: "source-2" } }], ["연결과 주문이 함께", { from: [y], affected: orders("9") }]] as [string, Partial<Impact>][])
      expect(changedCode(one, { ...one, ...other }), label).toBe("LINE_CONNECTION_CHANGED");
    expect(contract.impact).toMatchObject({ sameCountDifferentOrders: "changed", stored: false });
    expect(contract.impact.notBoundTo).toBeUndefined();
  });
  it("바꾸거나 해제하기 전에 바뀌었으면 사유마다 다른 글과 지금 미리보기를 준다", () => {
    const current = { line: connected, preview: change };
    accept("MappingLineChanged", [["주문", problem("LINE_ORDERS_CHANGED", "/impactToken", { current })], ["연결", problem("LINE_CONNECTION_CHANGED", "/impactToken", { current })], ["이미 풀려 더 할 수 없음", problem("LINE_CONNECTION_CHANGED", "/impactToken", { current: { line: discovered, preview: null } })]]);
    reject("MappingLineChanged", [["주문이 바뀌었는데 지금 수가 없음", problem("LINE_ORDERS_CHANGED", "/impactToken", { current: { ...current, preview: null } })], ["미리보기를 생략함", problem("LINE_CONNECTION_CHANGED", "/impactToken", { current: { line: connected } })], ["옛 사유", problem("CHANGE_IMPACT_CHANGED", "/impactToken", { current })]]);
    for (const name of ["connectMappingLine", "unlinkMappingLine"] as const) expect(conflictSchemas(name)).toContain("MappingLineChanged");
  });
  it("그 주문만 다른 공급처로 정한 주문은 새 상품의 공급처로 가고, 상품의 공급처를 바꿀 때와 다르다 (R463)", () => {
    expect(contract.impact.affected.differs.individuallyRerouted).toContain("새 상품의 공급처로 옮기고 센다");
    expect(api["x-dispatch-supplier-change-contract"].alternateSupplier).toContain("otherwise_retained");
    expect(operation("connectMappingLine").description).toContain("다른 공급처로 정해 둔 주문도 새 상품의 공급처로 간다");
    expect(operation("unlinkMappingLine").description).toContain("다시 연결하면 연결한 상품의 공급처로 간다");
    expect(contract.storage.orderScope).toContain("기획 PR #404의 R507 확인과 DB.md §16.5·§27.6.1·§34가 일치한다");
    expect(section).toContain("DB.md §27.6.1의 변경·해제 기준과 같다");
  });
  it("빠뜨린 주문이 남으면 DB가 거부하고, 서버가 줄의 사건을 함께 적는다 (R509)", () => {
    const { rejected, withoutLineEvents, record } = contract.serverRules.missedOrders;
    for (const source of [rejected, section]) {
      expect(source).toContain("새 옵션과 다른 안 보낸 주문");
      expect(source).toContain("해제 뒤 판매 옵션이 남은 안 보낸 주문");
      expect(source).toContain("23514로 저장 전체를 거부한다");
    }
    for (const source of [withoutLineEvents, section]) {
      expect(source).toContain("TRN-MAP-07·08");
      expect(source).toContain("규칙만 바꾸거나 퇴역시키면");
      expect(source).toContain("남은 주문을 보지 않는다");
      expect(source).toContain("TRN-MAP-02만 적어도 같다");
    }
    for (const source of [record, section]) {
      expect(source).toContain("같은 트랜잭션에서 바뀐 행마다 해당 사건을 적");
      expect(source).toContain("TRN-MAP-07과 TRN-MAP-09를 함께 적는다");
    }
  });
  it("연결은 이름과 확인값을 늘 보내고 applyFuture를 받지 않으며, 해제는 확인값이 있어야 한다", () => {
    const connect = { line: key, shownNames: ["감귤3kg"], target, impactToken: "token-1" };
    accept("MappingLineConnect", [["바꾸기", connect], ["첫 연결", { ...connect, impactToken: null }]]);
    reject("MappingLineConnect", [["확인값을 생략함", without(connect, "impactToken")], ["이름을 보내지 않음", without(connect, "shownNames")], ["이번만 연결", { ...connect, target: { ...target, applyFuture: false } }], ["배수가 없음", { ...connect, target: without(target, "quantityMultiplier") }], ["배수가 저장 범위를 넘음", { ...connect, target: { ...target, quantityMultiplier: 2147483648 } }], ["공급처가 빈 글", { ...connect, target: { ...target, supplierId: "" } }], ["시각이 아님", { ...connect, target: { ...target, scheduleTimes: ["24:00"] } }]]);
    accept("MappingLineConnect", [["비어 있던 값을 함께 정함", { ...connect, target: { ...target, sku: "SKU-Y", supplierId: "supplier-1", scheduleTimes: ["16:00"] } }], ["공급처와 같게", { ...connect, target: { ...target, scheduleTimes: [] } }], ["배수의 끝", { ...connect, target: { ...target, quantityMultiplier: 2147483647 } }]]);
    accept("MappingLineUnlink", [["확인함", { line: key, impactToken: "token-1" }]]);
    reject("MappingLineUnlink", [["확인하지 않음", { line: key }], ["확인하지 않음", { line: key, impactToken: null }]]);
    expect(schemas.MappingLineTarget.required).toEqual(contract.target.required);
    expect(Object.keys(schemas.MappingLineTarget.properties).sort()).toEqual([...contract.target.required, ...contract.target.setup].sort());
    for (const name of ["MappingLineTarget", "MappingLineConnection"]) expect(schemas[name].properties.quantityMultiplier.maximum, name).toBe(2147483647);
    expect(schemas.MappingLineConfirm.properties.shownConnection.properties.quantityMultiplier.maximum).toBe(2147483647);
  });
  it("SKU, 공급처, 발주 시각은 비어 있던 값만 정하고, 있는 값과 다르면 다른 칸을 모두 준다 (R462)", () => {
    const empty: Setup = { sku: null, supplierId: null, own: null, supplierTimes: [] }, full: Setup = { sku: "S", supplierId: "A", own: daily("10:00", "16:00"), supplierTimes: daily("09:00") };
    expect(setup(empty, { sku: "S", supplierId: "A", scheduleTimes: [] })).toEqual({ saved: ["sku", "supplierId", "scheduleTimes"] });
    expect(setup(full, {}), "보내지 않으면 그대로").toEqual({ saved: [] });
    expect(setup(full, { sku: "S", supplierId: "A", scheduleTimes: ["16:00", "10:00"] }), "같은 값").toEqual({ saved: [] });
    expect(setup(full, { sku: "S", supplierId: "B", scheduleTimes: [] })).toEqual({ code: "OPTION_SETUP_ALREADY_SET", conflicts: ["/target/supplierId", "/target/scheduleTimes"] });
    const follows: Setup = { ...full, own: null };
    expect(setup(follows, { scheduleTimes: [] }), "이미 공급처와 같게").toEqual({ saved: [] });
    expect(setup(follows, { scheduleTimes: ["16:00"] }), "공급처의 시각으로 나가는 옵션을 따로 정하지 않음").toEqual({ code: "OPTION_SETUP_ALREADY_SET", conflicts: ["/target/scheduleTimes"] });
    expect(setup({ ...follows, supplierTimes: [] }, { scheduleTimes: ["16:00"] }), "공급처에도 켜진 시각이 없음").toEqual({ saved: ["scheduleTimes"] });
    const refused = { code: "OPTION_SETUP_ALREADY_SET", conflicts: ["/target/scheduleTimes"] }, hidden: Setup = { ...full, supplierTimes: [] };
    expect(setup(hidden, { scheduleTimes: ["11:00"] }), "공급처의 시각이 모두 꺼져도 따로 정한 시각을 덮지 않음").toEqual(refused);
    expect(setup(hidden, { scheduleTimes: [] }), "공급처와 같게로도 덮지 않음").toEqual(refused);
    expect(setup({ ...hidden, own: [] }, { scheduleTimes: ["11:00"] }), "따로 정하고 모두 꺼 둔 것도 있는 값").toEqual(refused);
    expect(setup({ ...full, own: [{ localTime: "10:00", weekdays: [1, 2, 3, 4, 5] }] }, { scheduleTimes: ["10:00"] }), "요일 없는 시각은 매일이라 평일만과 다름").toEqual(refused);
    expect(setup({ ...full, own: [{ localTime: "10:00", weekdays: [1, 2, 3, 4, 5] }, { localTime: "10:00", weekdays: [6, 7] }] }, { scheduleTimes: ["10:00"] }), "나눠 적은 매일").toEqual({ saved: [] });
    expect(contract.target.incompleteWhenEmpty, "발주 시각은 비어도 422가 아님").toEqual(["sku", "supplierId"]);
    expect(contract.target.otherLines).toContain("화면에도 알리지 않는다");
  });
  it("이미 정한 값과 달라 거절하면 다른 칸과 그 옵션의 지금 값 셋을 COPY의 글 하나와 함께 준다 (R472)", () => {
    const slot = { localTime: "10:00", weekdays: [1, 2, 3, 4, 5], enabled: true };
    const full: S["MappingLineOptionSetup"] = { saleOptionId: "option-y", skus: ["SKU-Y"], supplier: { id: "supplier-1", name: "제주농장" }, schedule: { mode: "same_as_supplier", slots: [slot] } };
    const none: S["MappingLineOptionSetup"] = { saleOptionId: "option-y", skus: [], supplier: null, schedule: { mode: "same_as_supplier", slots: [] } };
    const conflict = (currentSetup: object, ...fields: string[]) => ({ ...problem("OPTION_SETUP_ALREADY_SET", ""), errors: fields.map(field => ({ path: `/target/${field}`, code: "OPTION_SETUP_ALREADY_SET", message: messages.OPTION_SETUP_ALREADY_SET })), currentSetup });
    accept("MappingLineOptionSetup", [["모두 있음", full], ["모두 빔", none], ["따로 정함", { ...full, schedule: { mode: "own", slots: [slot] } }], ["따로 정한 시각을 모두 끔", { ...full, schedule: { mode: "own", slots: [] } }], ["묶음", { ...full, skus: ["A", "B"] }]]);
    reject("MappingLineOptionSetup", [...["skus", "supplier", "schedule", "saleOptionId"].map((field): Example => [`${field} 없음`, without(full, field)]), ["공급처 이름 없음", { ...full, supplier: { id: "supplier-1" } }], ["가르지 않은 시각", { ...full, schedule: { slots: [slot] } }], ["꺼진 시각", { ...full, schedule: { mode: "own", slots: [{ ...slot, enabled: false }] } }]]);
    accept("MappingLineSetupConflict", [["세 칸", conflict(full, ...contract.target.setup)], ["공급처만 있음", conflict({ ...none, supplier: full.supplier }, "supplierId")], ["따로 정하고 모두 꺼 둠", conflict({ ...none, schedule: { mode: "own", slots: [] } }, "scheduleTimes")], ["상품 코드만 있음", conflict({ ...none, skus: ["SKU-Y"] }, "sku")]]);
    reject("MappingLineSetupConflict", [["지금 값이 없음", without(conflict(full, "sku"), "currentSetup")], ["어느 칸인지 없음", conflict(full)], ["모르는 칸", conflict(full, "quantityMultiplier")], ["줄의 current와 섞임", { ...conflict(full, "sku"), current: { line: connected, preview: null } }],
      ...contract.target.setup.map((field: string): Example => [`${field}이 비었는데 다르다고 함`, conflict(none, field)]), ["다른 글", { ...conflict(full, "sku"), errors: [{ path: "/target/sku", code: "OPTION_SETUP_ALREADY_SET", message: "합성" }] }], ["다른 사유", { ...problem("STATE_NOT_ELIGIBLE", "/target/sku"), currentSetup: full }]]);
    check("MappingLineChanged", { ...problem("LINE_NAMES_CHANGED", "/shownNames", { current: { line: recheck, preview: null } }), currentSetup: full }, false, "LINE_*에 옵션의 값");
    expect(contract.target.setupCurrent).toBe("currentSetup");
    for (const name of ["previewMappingLineChange", "connectMappingLine"] as const) expect(operation(name).description, name).toContain("지금 값 셋(currentSetup)");
    for (const text of ["거절은 그사이 다른 곳에서 값이 정해진 때만 생긴다(R472)", "화면에도 알리지 않는다(R472)"]) expect(section).toContain(text);
    for (const name of ["previewMappingLineChange", "connectMappingLine"] as const) expect(conflictSchemas(name), name).toContain("MappingLineSetupConflict");
    for (const name of ["confirmMappingLine", "unlinkMappingLine"] as const) expect(conflictSchemas(name), name).not.toContain("MappingLineSetupConflict");
    expect(contract.target.otherLines).toContain("세 수와 결과의 수와 확인값에 넣지 않고");
    expect(section).toContain("이미 발주서에 든 주문을 옮기는 일은 없다");
  });
  it("결과는 줄 전체이고 옮긴 수와 새로 들어간 수를 따로 주며 바꾼 뒤의 글은 둘을 더한다 (SCN-MAP-06)", () => {
    const line = { ...connected, connections: [y] }, result = { line, change: "changed", movedOrderCount: 5, joinedOrderCount: 2 };
    expect(contract.feedback.connectMappingLine).toEqual({ before: ["affectedOrderCount", "joiningOrderCount", "reroutedOrderCount"], first: ["joinedOrderCount"], changed: ["movedOrderCount", "joinedOrderCount"], extended: ["joinedOrderCount"] });
    expect(contract.feedback.connectMappingLine.changed.reduce((sum: number, field: "movedOrderCount" | "joinedOrderCount") => sum + result[field], 0)).toBe(7);
    expect(contract.feedback.unlinkMappingLine).toEqual({ before: ["affectedOrderCount", "reroutedOrderCount"] });
    accept("MappingLineConnectResult", [["바꿈", result], ["첫 연결", { ...result, change: "first", movedOrderCount: 0 }], ["나머지 판매까지 이음", { ...result, change: "extended", movedOrderCount: 0 }]]);
    reject("MappingLineConnectResult", [["첫 연결인데 옮긴 주문", { ...result, change: "first" }], ["바뀌는 것이 없는데 옮긴 주문", { ...result, change: "extended" }], ["일부만 바뀜", { ...result, line: { ...mixed, names: connected.names } }], ["연결이 둘", { ...result, line: { ...line, connections: [x, y] } }], ...["movedOrderCount", "joinedOrderCount"].map((field): Example => [field, without(result, field)])]);
    accept("MappingLineUnlinkResult", [["다섯 건", { line: discovered, returnedOrderCount: 5 }]]);
    reject("MappingLineUnlinkResult", [["수가 없음", { line: discovered }], ["일부만 풀림", { line: recheck, returnedOrderCount: 5 }], ["아직 연결됨", { line: connected, returnedOrderCount: 5 }]]);
  });
});

describe("판, 같은 요청, 남의 줄 (완료 기준 ④)", () => {
  it("쓰기마다 멱등 키와 판이 필요하고 재생은 권한 뒤, 거절보다 앞이다", () => {
    for (const name of writes) {
      const row = operation(name);
      expect(row.parameters.map((item: { $ref: string }) => item.$ref), name).toEqual(["#/components/parameters/IdempotencyKey", "#/components/parameters/ExpectedRevision"]);
      for (const status of ["404", "412", "428"]) expect(row.responses[status].$ref, name).toBe(`#/components/responses/Error${status}`);
      expect(row["x-idempotency"]).toMatchObject({ required: true, conflictCode: "IDEMPOTENCY_KEY_REUSED" });
      expect(row["x-atomicity"]).toContain("모두 바꾸거나 하나도 바꾸지 않는다");
      expect(row.responses["200"].headers["Idempotency-Replayed"], name).toBeDefined();
      expect(outcome(name, ["revision_412"]), "판만 다름").toBe("revision_412");
      expect(outcome(name, ["replay", "state_409", "revision_412"]), "이미 저장한 같은 요청").toBe("replay");
      expect(outcome(name, ["authorization", "replay"])).toBe("authorization");
      expect(outcome(name, ["line_404", "state_409", "revision_412"])).toBe("line_404");
      expect(outcome(name, ["state_409", "revision_412"])).toBe("state_409");
      expect(outcome(name, [])).toBe("saved");
    }
    expect(outcome("confirmMappingLine", ["names_409", "revision_412"]), "새 이름이 들어와 판도 다름").toBe("names_409");
    expect(outcome("confirmMappingLine", ["multiple_409", "connection_409", "state_409"]), "연결이 둘 이상").toBe("multiple_409");
    for (const name of writes) expect(outcome(name, ["connection_409", "state_409", "sending_409", "names_409", "orders_409", "revision_412"]), `${name} 연결이 먼저`).toBe("connection_409");
    expect(outcome("connectMappingLine", ["sending_409", "names_409", "orders_409", "revision_412"])).toBe("sending_409");
    expect(outcome("connectMappingLine", ["setup_409", "incomplete_422", "sending_409"]), "있는 값과 다름").toBe("setup_409");
    expect(outcome("connectMappingLine", ["state_409", "setup_409"])).toBe("state_409");
    expect(outcome("connectMappingLine", ["incomplete_422", "orders_409"])).toBe("incomplete_422");
    expect(outcome("connectMappingLine", ["orders_409", "names_409"])).toBe("names_409");
    for (const name of ["connectMappingLine", "unlinkMappingLine"] as const) expect(outcome(name, ["orders_409", "revision_412"])).toBe("orders_409");
  });
  it("줄의 판은 이름과 연결이 바뀌면 오르고 주문이 들어온 것만으로는 오르지 않는다", () => {
    expect(contract.revision).toEqual({ read: ["MappingLine.revision", "MappingLineChangePreview.revision"], write: "X-Expected-Revision", monotonic: true, step: "at_least_1", risesOn: ["member_added", "member_removed", "name", "state", "connection", "confirmed_name"], notOn: ["order_arrived_without_new_member"] });
    expect(contract.confirmNames).toMatchObject({ revisionRestartsOn: ["new_connection", "multiplier_changed"], nullWhen: ["no_connection", "connected_before_names_were_kept", "option_text_changed_into_new_line"] });
    for (const [name, words] of [["MappingLine", ["2 이상 오를 수 있으므로", "새 저장 행이 생기면 오른다"]], ["MappingLineConfirmedNames", ["배수를 고쳐 확인하면 새로 시작하므로 앞의 값보다 작을 수 있다"]]] as const) for (const word of words) expect(schemas[name].properties.revision.description, name).toContain(word);
    for (const name of ["MappingLine", "MappingLineChangePreview"]) expect(schemas[name].properties.revision.$ref, name).toBe("#/components/schemas/Revision");
  });
  it("읽기 둘은 바꾸지 않고, 모두 대표만 쓰며 주문 ID나 받는 사람 정보를 주지 않는다", () => {
    for (const name of all) {
      const row = operation(name);
      expect(row.operationId).toBe(name);
      expect(row["x-state-changing"], name).toBe(writes.includes(name as Write));
      expect(row.security, name).toEqual([name === "getMappingLine" ? { SellerSession: [] } : { SellerSession: [], SellerCsrf: [] }]);
      expect(row.responses["200"].headers["Cache-Control"].schema.const, name).toBe("no-store");
      expect(row["x-privacy"]).toContain("주문 ID");
      for (const screen of row["x-screen-ids"]) expect(api["x-screen-operations"][screen], `${screen} ${name}`).toContain(name);
    }
    for (const name of mappingLineSchemas) expect(JSON.stringify(Object.keys(schemas[name].properties ?? {})), name).not.toMatch(/orderId|orderItemId|recipient|phone|address/i);
  });
});

describe("여는 조건과 옛 쓰기 (완료 기준 ⑤)", () => {
  it("저장과 서버가 준비되기 전에는 다섯을 모두 켜지 않는다", () => {
    for (const name of all) {
      for (const text of ["T277-318", "T277-319", "비개방"]) expect(operation(name)["x-contract-availability"], name).toContain(text);
      expect(operation(name)["x-db-status"], name).toContain("수렴 필요");
    }
    expect(contract.storage).toMatchObject({ documentOnly: { mapping_approvals: "T277-318", mapping_approval_names: "T277-318" }, mappingTransitions: { transitions: ["TRN-MAP-08", "TRN-ORD-48", "TRN-MAP-09"], source: "DB PR #395, DB.md §34" }, lastConfirmedValues: "T277-272" });
    expect(contract.storage.beforeReady).toContain("404");
    expect(contract.enableOrder).toEqual(["contract", "storage", "multiplied_quantities", "server_read", "web", "server_writes"]);
    expect(section).toContain("저장이 준비되기 전에는 다섯을 모두 켜지 않는다(404)");
  });
  it("기다리는 질문이 없고 받은 답을 확정으로 적는다 (R462~R467, R472, R475, R476)", () => {
    expect(contract.pendingPlanning).toBeUndefined();
    expect(contract.pendingStorage).toBeUndefined();
    for (const word of ["R462의 답을", "R463의 답을", "R466의 답을", "R473", "답을 기다린다", "추천안"]) { expect(section).not.toContain(word); for (const name of all) expect(JSON.stringify(operation(name)), name).not.toContain(word); }
    expect(section).toContain("공급처를 따로 정한 교환 재발송도 그대로 두고 어느 수에도 세지 않는다(R466)");
    for (const word of ["기획 PR 345", "기획 PR 348", "기획 PR 350", "기획 PR 351", "기획 PR 352", "기획 PR 404", "R462", "R463", "R464", "R466", "R467", "R468", "R472", "R475", "R476", "R507", "R509"]) expect(contract.planning).toContain(word);
  });
  it("옛 쓰기 셋은 요청을 그대로 두고 갈 곳을 적는다", () => {
    for (const [path, method, name] of replacedOperations) {
      expect(api.paths[path][method]["x-mapping-line-replacement"]).toBe(`x-mapping-line-contract.legacy.${name}`);
      const words = name === "savePreparationRows" ? "연결을 새로 만들거나 바꾸는 행은 받지 않는다. 연결이 그대로인 행의 SKU, 공급처, 발주 시각은 저장한다" : "열지 않는다";
      expect(contract.legacy[name].server, name).toContain(words);
      expect(section.split("\n").some(line => line.startsWith(`| \`${name}\` |`) && line.includes(words)), name).toBe(true);
    }
    expect([contract.legacy.updateMapping.replacedBy, contract.legacy.unlinkMapping.replacedBy, contract.legacy.savePreparationRows.replacedBy]).toEqual(["connectMappingLine", "unlinkMappingLine", null]);
  });
});

/** 제목 아래 첫 표의 줄. 칸마다 앞뒤 빈칸을 뗀다. */
function table(header: string) {
  const lines = section.split("\n"), start = lines.findIndex(line => line.startsWith(header));
  if (start < 0) throw new Error(`표가 없음: ${header}`);
  const end = lines.findIndex((line, index) => index > start && !line.startsWith("|"));
  return lines.slice(start + 2, end).map(line => line.split("|").slice(1, -1).map(cell => cell.trim()));
}

describe("글과 표가 등록부와 같다 (검수 8번)", () => {
  const steps: Record<Failure, string> = { authorization: "현재 권한", line_404: "줄을 찾음(404)", replay: "같은 요청의 재생(멱등)", target_404: "고른 옵션을 찾음(404)", multiple_409: "연결이 둘 이상(409)", connection_409: "연결의 바뀜(409)", target_409: "고른 옵션이 삭제되거나 보관됨(409)",
    state_409: "받아들일 수 없는 사유(409)", setup_409: "이미 있는 값과 다름(409)", incomplete_422: "빈 칸(422)", sending_409: "보내는 중(409)", names_409: "보이지 않은 새 이름(409)", orders_409: "주문의 바뀜(409)", revision_412: "판(412)" };
  it("검사 순서의 글과 API.md의 표가 checkOrder와 같다", () => {
    const rows = table("| operation | 보는 차례 |");
    expect(rows.map(row => row[0])).toEqual(Object.keys(contract.checkOrder).map(name => `\`${name}\``));
    for (const [name, order] of Object.entries(contract.checkOrder) as [keyof typeof mappingLinePaths, Failure[]][]) {
      const labels = order.map(step => steps[step]);
      expect(operation(name).description.match(/순서는 (.+?)이다\./g), name).toEqual([`순서는 ${labels.join(", ")}이다.`]);
      expect(rows.find(row => row[0] === `\`${name}\``)![1], name).toBe(labels.join(" → "));
    }
  });
  it("할 수 있는 일의 표가 등록부와 스키마와 같다", () => {
    type Row = { states: string[]; count?: number; gone?: boolean };
    const shapes: Record<string, Row[]> = {
      "발견됨, 제안있음뿐": [{ states: ["발견됨"] }, { states: ["제안있음"] }, { states: ["발견됨", "제안있음"] }], "재확인필요뿐": [{ states: ["재확인필요"] }], "연결됨뿐": [{ states: ["연결됨"] }],
      "연결됨에 발견됨이나 제안있음이 섞이고 재확인필요가 없음": [{ states: ["연결됨", "발견됨"] }, { states: ["연결됨", "제안있음"] }], "연결됨과 재확인필요가 섞임": [{ states: ["연결됨", "재확인필요"] }], "발견됨과 재확인필요가 섞임": [{ states: ["발견됨", "재확인필요"] }],
      "재확인필요이고 내 상품이 삭제됨": [{ states: ["재확인필요"], gone: true }], "재확인필요이고 지금 연결이 둘 이상": [{ states: ["재확인필요"], count: 2 }, { states: ["연결됨", "재확인필요"], count: 2 }] };
    const rule = contract.actions, rows = table("| 줄의 모습 | `confirm`");
    expect(rows.map(row => row[0])).toEqual(Object.keys(shapes));
    const yes = (cell: string, states: string[]) => cell.startsWith("예") || (cell === "연결됨이 있으면 예" && states.includes("연결됨"));
    for (const [label, confirmCell, connectCell, unlinkCell] of rows) for (const { states, count = 1, gone = false } of shapes[label!]!) {
      const linked = states.some(state => state === "연결됨" || state === "재확인필요"), recheckable = states.includes("재확인필요"), blocked = [...(count > 1 ? ["two_or_more_connections"] : []), ...(gone ? ["connected_product_removed"] : [])];
      const written = [...(yes(confirmCell!, states) ? ["confirm"] : []), ...(yes(connectCell!, states) ? ["connect"] : []), ...(yes(unlinkCell!, states) ? ["unlink"] : [])];
      const registered = [...(states.includes(rule.confirm.needs) && !blocked.some(reason => rule.confirm.blockedBy.includes(reason)) ? ["confirm"] : []), "connect", ...(states.includes(rule.unlink.needs) ? ["unlink"] : [])];
      expect(written, `${label} ${states}`).toEqual(registered);
      const line = { ...base, states, names: names(linked ? null : false, "가"), confirmedNames: null, connections: linked ? [x, y].slice(0, count).map(row => ({ ...row, removed: gone })) : [], ...(linked ? {} : { previousConnection: { state: "none" } }), ...(recheckable ? { connectionCheck: null } : {}) };
      for (const actions of [["connect"], ["confirm", "connect"], ["connect", "unlink"], ["confirm", "connect", "unlink"]]) check("MappingLine", { ...line, actions }, JSON.stringify(actions) === JSON.stringify(registered), `${label} ${states}: ${actions}`);
      const nothing = contract.nothingChanges.states, canStay = states.includes(nothing.needs) && nothing.needsOneOf.some((state: string) => states.includes(state)) && !states.includes(nothing.without);
      expect(connectCell, label).toBe(!linked && rule.connect.withoutConfirmation.includes("no_connection") ? "예(확인 없음)" : canStay && rule.connect.withoutConfirmation.includes("nothing_changes") ? "예. 지금과 같은 옵션과 배수면 확인 없음, 다른 상품이면 확인받음" : "예(확인받음)");
    }
  });
  it("발주서의 표가 옮김, 둠, 막음과 같다", () => {
    const { moves, retained, fileException } = contract.impact.affected, blocked = contract.impact.blocked.states;
    const counted = "센다", kept = "세지 않고 그대로 둔다", stopped = "아무것도 저장하지 않고 409 `DISPATCH_IN_PROGRESS`";
    const expected: [string, string, string[]][] = [
      ["발주 시각 전, 시각이 지남, 검토를 기다림, 발주서 없음, 공급처가 받지 못한 것이 확실함, 클레임 보류", counted, ["open_including_elapsed", "review_pending", "unassigned", "failed_confirmed_not_received", "claim_held"]],
      ["받은 파일을 \"아직 안 전했어요\"라고 답했고 새 파일을 받기 전", counted, ["file_received_then_not_delivered_before_new_file_moves"]], ["재확인 중, 보내는 중", stopped, ["pre_dispatch_check", "dispatching"]], ["보냄, 파일을 받음, 이미 발주됨", kept, ["sent", "file_received"]],
      ["그 주문만 다른 공급처로 정함", counted, []], ["공급처가 받았는지 모르는 전송 실패", kept, ["failed_unknown_received"]], ["이미 나갔을 수 있는 발주서에서 빠져 지금은 발주대기나 발주보류", kept, ["left_possibly_sent_batch"]],
      ["교환 재발송", `${kept}. 거래처 상품 연결이 끊긴 것은 센다`, ["exchange_resend", "stopped_disconnected"]], ["품절로 답했고 대체 공급처를 아직 정하지 않음", kept, ["supplier_unavailable_undecided"]], ["자체 출고이고 출고할 목록이 됨(TRN-PO-30)", "이미 발주한 것으로 보고 세지 않고 그대로 둔다", ["self_ship_listed"]]];
    const rows = table("| 발주서 | 그 주문 |");
    expect(rows.map(row => row[0])).toEqual(expected.map(row => row[0]));
    for (const [index, [label, start, keys]] of expected.entries()) {
      expect(rows[index]![1]!.startsWith(start), label).toBe(true);
      for (const key of keys) expect([moves.includes(key) || fileException === key, retained.includes(key), blocked.includes(key)], `${label} ${key}`).toEqual(key === "stopped_disconnected" ? [true, false, false] : [start === counted, start.includes(kept), start === stopped]);
    }
    expect(expected.flatMap(row => row[2]).sort(), "표에 없는 상태가 없음").toEqual([...moves, ...retained, ...blocked, fileException].sort());
  });
});

describe("검수에서 정한 동작", () => {
  type Now = { connections: { option: string; multiplier: number }[]; states: string[]; revision: number };
  const mixedLine: Now = { connections: [{ option: "X", multiplier: 1 }], states: ["연결됨", "발견됨"], revision: 7 };
  /** impactToken=null로 온 연결의 결과. 저장하면 change를 준다. */
  function connectWithoutToken(now: Now, sent: { option: string; multiplier: number; revision?: number }) {
    const rule = contract.nullToken, [only] = now.connections, needs = contract.nothingChanges.states;
    if (!only) return rule.noConnection === "pass" ? "first" : rule.otherwise;
    const same = now.connections.length === 1 && only.option === sent.option, identical = same && only.multiplier === sent.multiplier;
    if (!(identical && rule.sameAsTarget === "pass") && !(same && !identical && rule.sameOptionOtherMultiplier === "pass_if_revision_matches" && (sent.revision ?? 7) === now.revision)) return rule.otherwise as string;
    if (!identical) return now.states.includes("재확인필요") ? "STATE_NOT_ELIGIBLE" : contract.multiplier.changeOnly.withoutRecheck as string;
    return now.states.includes(needs.needs) && needs.needsOneOf.some((state: string) => now.states.includes(state)) && !now.states.includes(needs.without) ? contract.nothingChanges.change as string : "STATE_NOT_ELIGIBLE";
  }
  it("바뀌는 것이 없는 연결은 확인 없이 저장하고, 그사이 연결이 바뀌면 막는다 (R476)", () => {
    expect(connectWithoutToken({ connections: [], states: ["발견됨"], revision: 7 }, { option: "X", multiplier: 1 })).toBe("first");
    expect(connectWithoutToken(mixedLine, { option: "X", multiplier: 1 })).toBe("extended");
    expect(connectWithoutToken(mixedLine, { option: "X", multiplier: 2 }), "처음부터 배수가 다름").toBe("MULTIPLIER_ONLY_CHANGE");
    expect(connectWithoutToken({ ...mixedLine, connections: [{ option: "X", multiplier: 2 }], revision: 8 }, { option: "X", multiplier: 1 }), "그사이 배수가 바뀜").toBe("LINE_CONNECTION_CHANGED");
    expect(connectWithoutToken({ ...mixedLine, connections: [{ option: "Y", multiplier: 1 }], revision: 8 }, { option: "X", multiplier: 1 }), "그사이 다른 상품").toBe("LINE_CONNECTION_CHANGED");
    expect(connectWithoutToken(mixedLine, { option: "Y", multiplier: 1 }), "확인 없이 다른 상품으로").toBe("LINE_CONNECTION_CHANGED");
    expect(connectWithoutToken({ ...mixedLine, connections: [...mixedLine.connections, { option: "Y", multiplier: 1 }] }, { option: "X", multiplier: 1 }), "연결이 둘").toBe("LINE_CONNECTION_CHANGED");
    for (const states of [["연결됨"], ["연결됨", "발견됨", "재확인필요"], ["재확인필요"]]) expect(connectWithoutToken({ ...mixedLine, states }, { option: "X", multiplier: 1 }), `${states}`).toBe("STATE_NOT_ELIGIBLE");
    expect(contract.nothingChanges).toMatchObject({ target: "same_option_and_multiplier", impactToken: null, affectedOrderCount: 0, joining: "joiningOrderCount", confirmedNames: "keep_and_add_shown" });
    expect(table("| 지금 연결 | 결과 |")).toEqual([["없음", "첫 연결"], ["하나이고 고른 옵션과 배수가 같음", "바뀐 것이 아니다. 이을 판매가 있고 재확인필요가 없으면 저장, 아니면 409 `STATE_NOT_ELIGIBLE`"],
      ["하나이고 옵션은 같고 배수가 다름", "보낸 판이 지금 판과 같으면 바뀐 것이 아니므로 409 `MULTIPLIER_ONLY_CHANGE`(재확인필요가 있으면 `STATE_NOT_ELIGIBLE`), 판이 다르면 409 `LINE_CONNECTION_CHANGED`"], ["그 밖", "409 `LINE_CONNECTION_CHANGED`"]]);
  });
  it("다른 키로 다시 누르면 검사 순서대로 답하고, 더 할 수 없으면 화면은 지금 상태를 확인하라는 글을 쓴다 (R476)", () => {
    const again = contract.pressedAgainWithNewKey, line = { connections: [{ option: "X", multiplier: 1 }], states: ["연결됨"], revision: 8 };
    /** 저장한 뒤의 줄에 같은 내용을 다시 보낸 것. 연결이 보인 것과 다르면 연결의 바뀜, 할 일이 없으면 사유다. */
    const press = (name: Write, connectionDiffers: boolean) => outcome(name, [...(connectionDiffers ? ["connection_409" as const] : []), "state_409", "revision_412"]) === "connection_409" ? "LINE_CONNECTION_CHANGED" : "STATE_NOT_ELIGIBLE";
    expect(again.unlinkMappingLine).toBe(press("unlinkMappingLine", true));
    expect(again.confirmMappingLine).toEqual({ multiplierChanged: press("confirmMappingLine", true), multiplierKept: press("confirmMappingLine", false) });
    const same = connectWithoutToken(line, { option: "X", multiplier: 1 });
    expect(again.connectMappingLine).toEqual({ first: same, changed: press("connectMappingLine", true), extended: same });
    type Current = { line: { actions: string[] }; preview: unknown };
    const message = (name: Write, current: Current) => {
      const ended = { "current.preview_null": current.preview === null, "current.line.actions_without_confirm": !current.line.actions.includes("confirm") }[contract.noLongerPossible.when[name] as string];
      return messages[ended ? contract.noLongerPossible.showMessageOf as string : contract.noLongerPossible.code as string];
    };
    expect(message("unlinkMappingLine", { line: discovered, preview: null }), "이미 해제된 줄").toBe("그사이 상품 연결이 바뀌었어요. 지금 상태를 확인해 주세요");
    expect(message("unlinkMappingLine", { line: connected, preview: unlink })).toBe(messages.LINE_CONNECTION_CHANGED);
    expect(message("connectMappingLine", { line: connected, preview: null })).toBe(messages.STATE_NOT_ELIGIBLE);
    expect(message("confirmMappingLine", { line: recheck, preview: null }), "preview가 늘 null이어도 다시 누를 수 있음").toBe(messages.LINE_CONNECTION_CHANGED);
    expect(message("confirmMappingLine", { line: connected, preview: null })).toBe(messages.STATE_NOT_ELIGIBLE);
    expect(contract.noLongerPossible.codeAndMessage).toBe("unchanged");
  });
  it("고른 상품이 없으면 404, 삭제되거나 보관됐으면 연결된 상품의 삭제와 다른 코드다 (R476)", () => {
    expect(contract.target).toMatchObject({ missingOrForeign: 404, removedOrArchived: "TARGET_PRODUCT_REMOVED" });
    for (const name of ["previewMappingLineChange", "connectMappingLine"] as const) {
      const order = contract.checkOrder[name] as Failure[];
      for (const [before, after] of [["target_404", "target_409"], ["target_409", "state_409"], ["target_409", "setup_409"]] as const) expect(order.indexOf(before) >= 0 && order.indexOf(before) < order.indexOf(after), `${name} ${before} ${after}`).toBe(true);
      expect(operation(name).responses["404"]).toBeDefined();
    }
    expect(outcome("connectMappingLine", ["connection_409", "target_409"])).toBe("connection_409");
    expect(outcome("connectMappingLine", ["replay", "target_404"]), "이미 저장한 같은 요청").toBe("replay");
    for (const name of ["confirmMappingLine", "unlinkMappingLine"]) expect(contract.checkOrder[name].some((step: string) => step.startsWith("target_")), name).toBe(false);
  });
  it("바로 앞 연결은 없음, 모름, 앎이 갈리고 지금 연결이 없는 줄에만 있다 (R475)", () => {
    type Previous = S["MappingLinePreviousConnection"];
    type Past = { option: string; multiplier: number } | null | "unreadable";
    const known: Previous = { state: "known", connection: { ...x, quantityMultiplier: 2 } };
    accept("MappingLine", [["앎", { ...discovered, previousConnection: known }], ["모름", { ...discovered, previousConnection: { state: "unknown" } }], ["앞 상품이 삭제됨", { ...discovered, previousConnection: { state: "known", connection: { ...x, removed: true } } }]]);
    reject("MappingLine", [["생략함", without(discovered, "previousConnection")], ["지금 연결이 있는데 줌", { ...connected, previousConnection: known }], ["재확인필요인데 줌", { ...recheck, previousConnection: { state: "none" } }], ["모르는데 값", { ...discovered, previousConnection: { state: "unknown", connection: x } }], ["없는데 값", { ...discovered, previousConnection: { state: "none", connection: x } }], ["아는데 값이 없음", { ...discovered, previousConnection: { state: "known" } }], ["null", { ...discovered, previousConnection: null }]]);
    const rule = contract.previousConnection, unknown = (reason: string) => rule.unknownWhen.includes(reason) ? "unknown" : "known";
    const state = (members: Past[]) => members.includes("unreadable") ? unknown("record_unreadable") : members.every(row => row === null) ? "none" : members.includes(null) ? unknown("some_members_without_previous") : new Set(members.map(row => JSON.stringify(row))).size > 1 ? unknown("members_differ") : "known";
    const two = { option: "X", multiplier: 2 };
    expect([state([null, null]), state([two]), state([two, { ...two }])]).toEqual(["none", "known", "known"]);
    for (const members of [[two, { ...two, multiplier: 3 }], [two, { ...two, option: "Y" }], [two, null], ["unreadable"], [two, "unreadable"]] as Past[][]) expect(state(members), JSON.stringify(members)).toBe("unknown");
    expect(rule.states).toEqual(schemas.MappingLinePreviousConnection.properties.state.enum);
    const show = (previous: Previous, waiting: number, chosen: number) => previous.state === rule.showBeforeConnect.state && (rule.showBeforeConnect.joiningOrderCount !== "over_0" || waiting > 0) && (rule.showBeforeConnect.multiplier !== "differs_from_chosen" || previous.connection?.quantityMultiplier !== chosen);
    expect([show(known, 1, 3), show(known, 1, 2), show(known, 0, 3), show({ state: "unknown" }, 1, 3), show({ state: "none" }, 1, 3)]).toEqual([true, false, false, false, false]);
    expect(rule).toMatchObject({ field: "MappingLine.previousConnection", onlyWhen: "no_connection", neverFilledWith: 1 });
    expect(table("| `state` | 뜻 |").map(row => [row[0], row[2]])).toEqual([["`none`", "없음"], ["`unknown`", "없음"], ["`known`", "있음"]]);
    const copy = "연결을 기다리던 주문 {n}건도 {k}개씩 보내요. 전에는 {전 배수}개씩이었어요";
    expect(schemas.MappingLinePreviousConnection.description).toContain(copy);
    expect(section).toContain(copy);
    expect(contract.multiplier.reconnectAfterUnlink).toMatchObject({ appliesTo: "그 줄에서 기다리던 주문 모두", orderFormLink: expect.stringContaining("새 배수를 따른다(R475)"), registration: "T277-323" });
    expect(contract.multiplier.enteredDirectly).toContain("곱하지 않는다(R468)");
  });
  it("취소가 열린 채 기다리던 주문은 세지 않지만 새 연결을 따른다 (R476)", () => {
    expect(contract.impact.waitingWithOpenCancel).toEqual({ transition: "TRN-ORD-48", counted: false, followsNewConnection: true });
    for (const name of ["MappingLine", "MappingLineChangePreview"]) expect(schemas[name].properties.joiningOrderCount.description, name).toContain("취소가 열린 주문은 세지 않지만 새 연결을 따른다(R476)");
  });
  it("옛 일괄 저장은 연결이 그대로인 행만 받는다 (검수 7번)", () => {
    const rule = contract.legacy.savePreparationRows, item = api.paths["/mappings/bulk"].post.requestBody.content["application/json"].schema.properties.rows.items;
    const live = { listingState: "연결됨", saleOptionId: "X", quantityMultiplier: 1 }, row = { saleOptionId: "X", quantityMultiplier: 1, applyFuture: true };
    const saves = (now: typeof live, sent: typeof row) => now.listingState === rule.connectionUnchangedWhen.listingState && (rule.connectionUnchangedWhen.saleOptionId !== "same_as_live_connection" || now.saleOptionId === sent.saleOptionId) && (rule.connectionUnchangedWhen.quantityMultiplier !== "same_as_live_connection" || now.quantityMultiplier === sent.quantityMultiplier) && sent.applyFuture === rule.connectionUnchangedWhen.applyFuture;
    expect(saves(live, row), "공급처나 시각만 바꿈").toBe(true);
    for (const [label, now, sent] of [["다른 옵션", live, { ...row, saleOptionId: "Y" }], ["다른 배수", live, { ...row, quantityMultiplier: 2 }], ["연결이 없음", { ...live, listingState: "발견됨" }, row], ["재확인필요", { ...live, listingState: "재확인필요" }, row], ["앞으로 적용하지 않음", live, { ...row, applyFuture: false }]] as const) expect(saves(now, sent), label).toBe(false);
    for (const field of Object.keys(row)) expect(item.required, "지금 요청의 값만으로 가름").toContain(field);
    expect(rule.otherwise).toEqual({ outcome: "rejected", code: "INVALID_TRANSITION", errorCode: "STATE_NOT_ELIGIBLE", otherRows: "independent" });
    expect(rule.requestChanged).toBe(false);
    expect(item.properties.scheduleTimes.minItems, "공급처와 같게를 보낼 수 없음").toBe(1);
    expect(table("| 그 행 | 하는 일 |").map(cells => cells[1]!.slice(0, 10))).toEqual(["연결이 그대로다. ", "그 행만 `outc"]);
  });
  it("배수를 곱하는 수량을 준비한 뒤 화면과 쓰기를 켠다 (검수 4·5번)", () => {
    expect(contract.multipliedQuantities).toMatchObject({ dispatchForm: "T277-321", contract: "T277-322", otherOperations: "T277-330" });
    expect(contract.screen).toEqual({ confirm: "T277-292", connect: "T277-292" });
    const order = section.slice(section.indexOf("### 켜는 순서"), section.indexOf("### 옛 쓰기")).split("\n").filter(line => /^\d\. /.test(line));
    expect(order.map(line => line.match(/T277-\d+/g) ?? [])).toEqual([["T277-318", "T277-174", "T277-272"], ["T277-321", "T277-322", "T277-330"], ["T277-319"], ["T277-292"], []]);
    expect(order.at(-1)).toBe("5. 쓰기 셋을 켠다.");
  });
});

describe("기획과 문서", () => {
  it("전이의 처음과 끝이 기획과 같고 근거에 전이와 사례가 있다", () => {
    const used = new Set<string>();
    for (const name of writes) for (const row of operation(name)["x-state-transitions"]) { used.add(row.id); expect({ from: row.from, to: row.to }, `${name} ${row.id}`).toEqual(transitions[row.id]); }
    expect([...used].sort()).toEqual(Object.keys(transitions).sort());
    const written = (id: string) => section.slice(0, 900).includes(id) || section.slice(0, 900).includes(`·${id.slice(-2)}`);
    for (const id of Object.keys(scenarios)) { expect(contract.planning, id).toContain(id); expect(written(id), id).toBe(true); }
  });
  it("API.md의 표가 openapi와 같다", () => {
    for (const name of all) {
      const row = operation(name), body = row.requestBody?.content["application/json"].schema.$ref.split("/").at(-1) ?? "없음", result = row.responses["200"].content["application/json"].schema.$ref.split("/").at(-1);
      expect(guide.split("\n"), name).toContain(`| ${name} | ${row.requestBody ? "POST" : "GET"} ${mappingLinePaths[name]} | owner | ${body} | 200:${result} |`);
    }
    for (const code of ["STATE_NOT_ELIGIBLE", "MAPPED_PRODUCT_REMOVED", "TARGET_PRODUCT_REMOVED", "MULTIPLE_CONNECTIONS", "MULTIPLIER_ONLY_CHANGE", "OPTION_SETUP_ALREADY_SET", "DISPATCH_IN_PROGRESS", "LINE_NAMES_CHANGED", "LINE_CONNECTION_CHANGED", "LINE_ORDERS_CHANGED"]) expect(section.split("\n").some(line => line.startsWith(`| \`${code}\` |`) && line.includes(messages[code] ?? "지금 발주를 보내는 중이에요. 잠시 뒤 다시 눌러 주세요")), code).toBe(true);
    expect(guide.split("\n").some(line => line.startsWith("| 연결이 맞아요 | **`confirmMappingLine`**"))).toBe(true);
  });
});
