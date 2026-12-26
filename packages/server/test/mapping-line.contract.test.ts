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
const section = guide.slice(guide.indexOf("## 25. 연결 줄 전체의"), guide.indexOf("## 파일 검사 결과 부록"));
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
const discovered: Line = { ...base, states: ["발견됨"], names: names(false, "감귤3kg", "제주감귤3kg"), confirmedNames: null, connections: [], actions: ["connect"] };
const connected: Line = { ...base, states: ["연결됨"], names: names(true, "감귤3kg", "제주감귤3kg"), confirmedNames: confirmedNames("감귤3kg", "제주감귤3kg"), connections: [x], actions: ["connect", "unlink"] };
const recheck: Line = { ...base, states: ["재확인필요"], names: [...names(true, "감귤3kg"), ...names(false, "제주 감귤 3kg")], confirmedNames: confirmedNames("감귤3kg"), connections: [x],
  connectionCheck: { reason: "first_seen", productName: { before: "감귤3kg", now: "제주 감귤 3kg" } }, actions: ["confirm", "connect"] };
const mixed: Line = { ...recheck, states: ["연결됨", "재확인필요"], actions: ["confirm", "connect", "unlink"] };
const removed: Line = { ...recheck, connections: [{ ...x, removed: true }], connectionCheck: { reason: "product_removed", previousProduct: { productName: "감귤", optionName: "3kg" } }, actions: ["connect"] };
const target: S["MappingLineTarget"] = { saleOptionId: "option-y", quantityMultiplier: 1 };
const change: Preview = { action: "connect", revision: 7, asOf: "2026-12-26T01:00:00Z", confirmationRequired: true, impactToken: "token-1", from: [x], to: y, affectedOrderCount: 5, joiningOrderCount: 3, reroutedOrderCount: 1 };
const unlink: Preview = { ...change, action: "unlink", to: null, joiningOrderCount: 0 };
const first: Preview = { ...change, confirmationRequired: false, impactToken: null, from: [], affectedOrderCount: 0, reroutedOrderCount: 0 };
const shown = { saleOptionId: x.saleOptionId!, quantityMultiplier: x.quantityMultiplier };
const messages: Record<string, string> = {
  LINE_NAMES_CHANGED: "그사이 새 상품 이름이 들어왔어요. 이름을 확인하고 다시 눌러 주세요",
  LINE_ORDERS_CHANGED: "그사이 주문이 바뀌었어요. 확인하고 다시 눌러 주세요",
  LINE_CONNECTION_CHANGED: "그사이 상품 연결이 바뀌었어요. 확인하고 다시 눌러 주세요",
  MULTIPLE_CONNECTIONS: "연결된 상품이 여러 개예요. 상품 하나를 골라 주세요",
  OPTION_SETUP_ALREADY_SET: "그사이 이 상품에 정한 값이 생겨 저장하지 않았어요. 확인하고 다시 눌러 주세요",
  MULTIPLIER_ONLY_CHANGE: "이미 이 상품에 연결돼 있어요. 수량을 바꾸려면 연결을 해제하고 다시 연결해 주세요",
};
const problem = (code: string, path: string, extra: object = {}) => ({ type: "about:blank", title: "저장하지 않음", status: 409, code: "INVALID_TRANSITION", traceId: "t", retryable: false, errors: [{ path, code, message: messages[code] ?? "합성 문구" }], ...extra });

// ── 계약의 등록부를 푸는 참조 함수 ───────────────────────────────────────────
type Order = { id: string; state: "발주대기" | "발주보류" | "매칭필요"; batch: string; redelivery?: boolean };
/** 지금 연결을 따르던, 아직 발주 안 된 주문. 보내는 중이면 sending이다. */
function affected(orders: Order[]): Order[] | "sending" {
  const { states, moves, retained } = contract.impact.affected;
  if (orders.some(order => contract.impact.blocked.states.includes(order.batch))) return "sending";
  return orders.filter(order => {
    if (order.redelivery && contract.impact.affected.fileException === "file_received_then_not_delivered_before_new_file_moves") return true;
    if (!moves.includes(order.batch) && !retained.includes(order.batch)) throw new Error(`등록부에 없는 발주서 상태: ${order.batch}`);
    return moves.includes(order.batch) && states.includes(order.state);
  });
}
type Sold = { id: string; listing: string; option: string | null; multiplier: number; ownSupplier?: boolean };
/** 줄의 대상 주문(R467). live는 줄의 저장 행마다 지금 연결된 옵션, chosen은 다른 상품에 연결할 때 고른 옵션이다. 발주서의 조건은 affected가 따로 본다. */
function targets(orders: Sold[], live: Record<string, { option: string; multiplier: number }>, chosen?: string) {
  const rule = contract.impact.affected.orders;
  return orders.filter(order => {
    if (rule.listing === "member_of_this_line" && !(order.listing in live)) return false;
    const now = live[order.listing];
    if (rule.option === "same_as_live_connection_of_its_listing" && order.option !== now?.option) return false;
    if (rule.multiplier !== "not_compared" && order.multiplier !== now?.multiplier) return false;
    return !(chosen && rule.connectOnly === "option_differs_from_chosen" && order.option === chosen);
  });
}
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
type Failure = "authorization" | "line_404" | "replay" | "multiple_409" | "connection_409" | "state_409" | "setup_409" | "incomplete_422" | "sending_409" | "names_409" | "orders_409" | "revision_412";
type Setup = Partial<Record<"sku" | "supplierId", string | null>> & { scheduleTimes?: string[] | null; effectiveTime?: boolean };
/** 옵션의 지금 값(null은 빔)에 보낸 값을 더함. 다른 칸이 있으면 그 칸들만 준다. scheduleTimes의 []는 공급처와 같게다. */
function setup(current: Setup, sent: Omit<Setup, "effectiveTime">) {
  const rule = contract.target, conflicts: string[] = [], saved: string[] = [];
  for (const field of rule.setup as ("sku" | "supplierId" | "scheduleTimes")[]) {
    if (sent[field] === undefined) continue;
    const now = current[field], text = (value: unknown) => JSON.stringify(Array.isArray(value) ? [...value].sort() : value);
    const empty = field === "scheduleTimes" && rule.scheduleEmptyWhen === "no_effective_time" ? !current.effectiveTime : now == null;
    if (empty && rule.setupAccepted.includes("was_empty")) saved.push(field);
    else if (!(rule.setupAccepted.includes("same_as_current") && text(now) === text(sent[field]))) conflicts.push(`/target/${field}`);
  }
  return conflicts.length ? { code: rule.setupRejected as string, conflicts } : { saved };
}
/** 여러 사유가 함께 걸렸을 때 먼저 주는 것. */
const outcome = (name: Write, failures: Failure[]) => (contract.checkOrder[name] as Failure[]).find(step => failures.includes(step)) ?? "saved";
/** 화면에 보인 이름으로 확인했을 때 저장되는 이름. 다르면 저장하지 않는다. */
function confirm(shown: string[], now: string[], before: string[]) {
  if ([...shown].sort().join("\n") !== [...now].sort().join("\n")) return contract.confirmNames.unseenName as string;
  const added = { shownNames: shown, currentNames: now }[contract.confirmNames.added as string]!;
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
    expect(confirm(["감귤3kg", "없는 이름"], ["감귤3kg"], [])).toBe("LINE_NAMES_CHANGED");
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
    accept("MappingLineConflict", [...["STATE_NOT_ELIGIBLE", "MAPPED_PRODUCT_REMOVED", "MULTIPLE_CONNECTIONS", "MULTIPLIER_ONLY_CHANGE"].map((code): Example => [code, problem(code, "/line")]), ["멱등 충돌", { ...without(problem("", ""), "errors"), code: "IDEMPOTENCY_KEY_REUSED" }]]);
    reject("MappingLineConflict", [["연결 둘의 글이 다름", { ...problem("", ""), errors: [{ path: "/line", code: "MULTIPLE_CONNECTIONS", message: "합성" }] }], ["배수만 바꿈의 글이 다름", { ...problem("", ""), errors: [{ path: "/target/quantityMultiplier", code: "MULTIPLIER_ONLY_CHANGE", message: "합성" }] }], ["사유가 없음", without(problem("", ""), "errors")], ["모르는 사유", problem("OTHER", "/line")], ["사유가 둘", { ...problem("", ""), errors: ["STATE_NOT_ELIGIBLE", "MULTIPLE_CONNECTIONS"].map(code => ({ path: "/line", code, message: "합성" })) }]]);
    expect(contract.impact.blocked.operations).not.toContain("confirmMappingLine");
    expect(conflictSchemas("confirmMappingLine")).not.toContain("DispatchInProgressProblem");
  });
});

describe("다른 상품에 연결과 해제 (완료 기준 ③)", () => {
  it("있던 연결은 0건이어도 확인받고, 첫 연결은 확인 없이 받는다 (SCN-MAP-06·10)", () => {
    accept("MappingLineChangePreview", [["바꾸기", change], ["해제", unlink], ["첫 연결", first], ["0건이어도 확인", { ...change, affectedOrderCount: 0, reroutedOrderCount: 0 }], ["지금 연결이 둘", { ...change, from: [x, y] }], ["삭제된 상품에서", { ...change, from: [{ ...x, removed: true }] }]]);
    reject("MappingLineChangePreview", [["확인값이 없음", { ...change, impactToken: null }], ["지금 연결을 숨김", { ...change, from: [] }], ["첫 연결에 확인값", { ...first, impactToken: "t" }], ["첫 연결인데 옮길 주문", { ...first, affectedOrderCount: 1 }], ["첫 연결인데 공급처를 따로 정한 주문", { ...first, reroutedOrderCount: 1 }], ["옮길 주문이 없는데 공급처를 따로 정한 주문", { ...change, affectedOrderCount: 0 }], ["공급처를 따로 정한 수가 없음", without(change, "reroutedOrderCount")], ["확인 없는 해제", { ...unlink, confirmationRequired: false, impactToken: null, from: [], affectedOrderCount: 0, reroutedOrderCount: 0 }],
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
    expect(own.orders).toEqual({ listing: "member_of_this_line", option: "same_as_live_connection_of_its_listing", multiplier: "not_compared", connectOnly: "option_differs_from_chosen" });
    expect(section).toContain("시각만 지났고 아직 열린 발주서면 세고, 재확인 중이면 409다");
    expect([own.moves, own.fileException, contract.impact.blocked.states, contract.impact.blocked.reason]).toEqual([supplier.moves, supplier.fileException, supplier.blockedStates, supplier.blockedReasonCode]);
    for (const name of contract.impact.blocked.operations) expect(conflictSchemas(name), name).toContain("DispatchInProgressProblem");
    expect(contract.impact.blocked.operations).toEqual(["previewMappingLineChange", "connectMappingLine", "unlinkMappingLine"]);
  });
  it("대상은 이 줄에서 팔렸고 판매 옵션이 지금 연결과 같은 주문이고, 배수는 견주지 않는다 (R467)", () => {
    const sold = (id: string, listing: string, option: string | null, multiplier = 1, ownSupplier = false): Sold => ({ id, listing, option, multiplier, ownSupplier }), ids = (orders: Sold[]) => orders.map(order => order.id);
    const one = { a: { option: "X", multiplier: 2 } }, orders = [sold("새 배수", "a", "X", 2), sold("전 배수", "a", "X", 1), sold("옛 상품", "a", "W"), sold("기다림", "a", null), sold("다른 줄", "z", "X", 2)];
    expect(ids(targets(orders, one, "Y")), "다른 상품에 연결").toEqual(["새 배수", "전 배수"]);
    expect(ids(targets(orders, one)), "해제").toEqual(["새 배수", "전 배수"]);
    const two = { a: { option: "X", multiplier: 1 }, b: { option: "Y", multiplier: 1 } }, mixedLine = [sold("x1", "a", "X"), sold("x2", "a", "X"), sold("x3", "a", "X", 1, true), sold("y1", "b", "Y"), sold("y2", "b", "Y", 1, true)];
    const chosen = targets(mixedLine, two, "X");
    expect([chosen.length, chosen.filter(order => order.ownSupplier).length], "문서의 예: X를 고름").toEqual([2, 1]);
    expect(targets(mixedLine, two).length, "해제는 둘 다").toBe(5);
    expect(section).toContain("| Y 2건 | X, 배수 2 | `affectedOrderCount` 2, `reroutedOrderCount` 1 |");
    expect(section).toContain("| X 3건 | X, 배수 1 그대로 | 없음 |");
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
    expect(contract.storage.mustReconcile).toContain("connectMappingLine을 켜지 않는다");
    expect(section).toContain("표를 나누고 시험하기 전에는 `connectMappingLine`을 켜지 않는다");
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
    const empty: Setup = { sku: null, supplierId: null, scheduleTimes: null, effectiveTime: false }, full: Setup = { sku: "S", supplierId: "A", scheduleTimes: ["10:00", "16:00"], effectiveTime: true };
    expect(setup(empty, { sku: "S", supplierId: "A", scheduleTimes: [] })).toEqual({ saved: ["sku", "supplierId", "scheduleTimes"] });
    expect(setup(full, {}), "보내지 않으면 그대로").toEqual({ saved: [] });
    expect(setup(full, { sku: "S", supplierId: "A", scheduleTimes: ["16:00", "10:00"] }), "같은 값").toEqual({ saved: [] });
    expect(setup(full, { sku: "S", supplierId: "B", scheduleTimes: [] })).toEqual({ code: "OPTION_SETUP_ALREADY_SET", conflicts: ["/target/supplierId", "/target/scheduleTimes"] });
    const follows: Setup = { ...full, scheduleTimes: [] };
    expect(setup(follows, { scheduleTimes: [] }), "이미 공급처와 같게").toEqual({ saved: [] });
    expect(setup(follows, { scheduleTimes: ["16:00"] }), "공급처의 시각으로 나가는 옵션을 따로 정하지 않음").toEqual({ code: "OPTION_SETUP_ALREADY_SET", conflicts: ["/target/scheduleTimes"] });
    expect(setup({ ...follows, effectiveTime: false }, { scheduleTimes: ["16:00"] }), "공급처에도 켜진 시각이 없음").toEqual({ saved: ["scheduleTimes"] });
    expect(contract.target.otherLines).toContain("화면에도 알리지 않는다");
  });
  it("이미 정한 값과 달라 거절하면 다른 칸과 그 옵션의 지금 값 셋을 COPY의 글 하나와 함께 준다 (R472)", () => {
    const slot = { localTime: "10:00", weekdays: [1, 2, 3, 4, 5], enabled: true };
    const full: S["MappingLineOptionSetup"] = { saleOptionId: "option-y", skus: ["SKU-Y"], supplier: { id: "supplier-1", name: "제주농장" }, schedule: { mode: "same_as_supplier", slots: [slot] } };
    const none: S["MappingLineOptionSetup"] = { saleOptionId: "option-y", skus: [], supplier: null, schedule: { mode: "same_as_supplier", slots: [] } };
    const conflict = (currentSetup: object, ...fields: string[]) => ({ ...problem("OPTION_SETUP_ALREADY_SET", ""), errors: fields.map(field => ({ path: `/target/${field}`, code: "OPTION_SETUP_ALREADY_SET", message: messages.OPTION_SETUP_ALREADY_SET })), currentSetup });
    accept("MappingLineOptionSetup", [["모두 있음", full], ["모두 빔", none], ["따로 정함", { ...full, schedule: { mode: "own", slots: [slot] } }], ["따로 정한 시각을 모두 끔", { ...full, schedule: { mode: "own", slots: [] } }], ["묶음", { ...full, skus: ["A", "B"] }]]);
    reject("MappingLineOptionSetup", [...["skus", "supplier", "schedule", "saleOptionId"].map((field): Example => [`${field} 없음`, without(full, field)]), ["공급처 이름 없음", { ...full, supplier: { id: "supplier-1" } }], ["가르지 않은 시각", { ...full, schedule: { slots: [slot] } }], ["꺼진 시각", { ...full, schedule: { mode: "own", slots: [{ ...slot, enabled: false }] } }]]);
    accept("MappingLineSetupConflict", [["세 칸", conflict(full, ...contract.target.setup)], ["공급처만 있음", conflict({ ...none, supplier: full.supplier }, "supplierId")], ["상품 코드만 있음", conflict({ ...none, skus: ["SKU-Y"] }, "sku")]]);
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
    expect(contract.feedback.connectMappingLine).toEqual({ before: ["affectedOrderCount", "joiningOrderCount", "reroutedOrderCount"], first: ["joinedOrderCount"], changed: ["movedOrderCount", "joinedOrderCount"] });
    expect(contract.feedback.connectMappingLine.changed.reduce((sum: number, field: "movedOrderCount" | "joinedOrderCount") => sum + result[field], 0)).toBe(7);
    expect(contract.feedback.unlinkMappingLine).toEqual({ before: ["affectedOrderCount", "reroutedOrderCount"] });
    accept("MappingLineConnectResult", [["바꿈", result], ["첫 연결", { ...result, change: "first", movedOrderCount: 0 }]]);
    reject("MappingLineConnectResult", [["첫 연결인데 옮긴 주문", { ...result, change: "first" }], ["일부만 바뀜", { ...result, line: { ...mixed, names: connected.names } }], ["연결이 둘", { ...result, line: { ...line, connections: [x, y] } }], ...["movedOrderCount", "joinedOrderCount"].map((field): Example => [field, without(result, field)])]);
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
    expect(contract.storage).toMatchObject({ documentOnly: { mapping_approvals: "T277-318", mapping_approval_names: "T277-318" }, missingTransitions: { "TRN-MAP-08": "T277-174", "TRN-ORD-48": "T277-174", "TRN-MAP-09": "T277-174" }, lastConfirmedValues: "T277-272" });
    expect(contract.storage.beforeReady).toContain("404");
    expect(contract.enableOrder).toEqual(["contract", "storage", "server_read", "web", "server_writes"]);
    expect(section).toContain("저장이 준비되기 전에는 다섯을 모두 켜지 않는다(404)");
  });
  it("기다리는 질문이 없고 받은 답을 확정으로 적는다 (R462, R463, R464, R466, R467)", () => {
    expect(contract.pendingPlanning).toBeUndefined();
    expect(contract.pendingStorage).toBeUndefined();
    for (const word of ["R462의 답을", "R463의 답을", "R466의 답을", "답을 기다린다", "추천안"]) { expect(section).not.toContain(word); for (const name of all) expect(JSON.stringify(operation(name)), name).not.toContain(word); }
    expect(section).toContain("공급처를 따로 정한 교환 재발송도 그대로 두고 어느 수에도 세지 않는다(R466)");
    for (const word of ["기획 PR 345", "기획 PR 348", "R462", "R463", "R464", "R466", "R467", "R472"]) expect(contract.planning).toContain(word);
  });
  it("옛 쓰기 셋은 요청을 그대로 두고 갈 곳을 적는다", () => {
    for (const [path, method, name] of replacedOperations) {
      expect(api.paths[path][method]["x-mapping-line-replacement"]).toBe(`x-mapping-line-contract.legacy.${name}`);
      expect(contract.legacy[name].server, name).toContain("열지 않는다");
      expect(section.split("\n").some(line => line.startsWith(`| \`${name}\` |`) && line.includes("열지 않는다")), name).toBe(true);
    }
    expect([contract.legacy.updateMapping.replacedBy, contract.legacy.unlinkMapping.replacedBy, contract.legacy.savePreparationRows.replacedBy]).toEqual(["connectMappingLine", "unlinkMappingLine", null]);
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
    for (const code of ["STATE_NOT_ELIGIBLE", "MAPPED_PRODUCT_REMOVED", "MULTIPLE_CONNECTIONS", "MULTIPLIER_ONLY_CHANGE", "OPTION_SETUP_ALREADY_SET", "DISPATCH_IN_PROGRESS", "LINE_NAMES_CHANGED", "LINE_CONNECTION_CHANGED", "LINE_ORDERS_CHANGED"]) expect(section.split("\n").some(line => line.startsWith(`| \`${code}\` |`) && line.includes(messages[code] ?? "")), code).toBe(true);
    expect(guide.split("\n").some(line => line.startsWith("| 연결이 맞아요 | **`confirmMappingLine`**"))).toBe(true);
  });
});
