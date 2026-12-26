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
const target: S["MappingLineTarget"] = { saleOptionId: "option-y", sku: "SKU-Y", supplierId: "supplier-1", scheduleTimes: ["16:00"], quantityMultiplier: 1 };
const change: Preview = { action: "connect", revision: 7, asOf: "2026-12-26T01:00:00Z", confirmationRequired: true, impactToken: "token-1", from: [x], to: y, affectedOrderCount: 5, joiningOrderCount: 3 };
const unlink: Preview = { ...change, action: "unlink", to: null, joiningOrderCount: 0 };
const first: Preview = { ...change, confirmationRequired: false, impactToken: null, from: [], affectedOrderCount: 0 };
const problem = (code: string, path: string, extra: object = {}) => ({ type: "about:blank", title: "저장하지 않음", status: 409, code: "INVALID_TRANSITION", traceId: "t", retryable: false, errors: [{ path, code, message: "합성 문구" }], ...extra });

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
type Impact = { line: unknown; action: string; from: unknown; to: unknown; orders: Order[]; joiningOrderCount?: number };
function token(impact: Impact) {
  const values: Record<string, unknown> = { ...impact, affected_order_ids: impact.orders.map(order => order.id).sort() };
  return createHash("sha256").update(JSON.stringify(contract.impact.boundTo.map((field: string) => { if (!(field in values)) throw new Error(`확인값에 쓸 값이 없음: ${field}`); return values[field]; }))).digest("hex");
}
type Failure = "authorization" | "line_404" | "replay" | "state_409" | "sending_409" | "names_409" | "impact_409" | "revision_412";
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
    expect(contract.confirmNames).toMatchObject({ added: "shownNames", keepsFirstConfirmedAt: true, inheritedOnReconnect: false });
    accept("MappingLineConfirm", [["둘", { line: key, shownNames: ["감귤3kg", "제주 감귤 3kg"] }], ["빈 상품명", { line: key, shownNames: [""] }]]);
    reject("MappingLineConfirm", [["이름을 보내지 않음", { line: key }], ["빈 목록", { line: key, shownNames: [] }], ["겹침", { line: key, shownNames: ["가", "가"] }], ["다른 상품", { line: key, shownNames: ["가"], target }]]);
  });
  it("이름이 바뀌었으면 지금 줄을 함께 준다", () => {
    const changed = problem("LINE_NAMES_CHANGED", "/shownNames", { current: recheck });
    accept("MappingLineNamesChanged", [["지금 줄", changed]]);
    reject("MappingLineNamesChanged", [["지금 줄이 없음", without(changed, "current")], ["다른 사유", problem("STATE_NOT_ELIGIBLE", "/shownNames", { current: recheck })], ["다시 보내도 됨", { ...changed, retryable: true }]]);
    expect(conflictSchemas("confirmMappingLine")).toEqual(["MappingLineConflict", "MappingLineNamesChanged"]);
    expect(conflictSchemas("connectMappingLine")).toContain("MappingLineNamesChanged");
  });
  it("결과는 연결됨인 줄과 다음 발주에 들어간 주문 수다", () => {
    accept("MappingLineConfirmResult", [["세 건", { line: connected, nextDispatchOrderCount: 3 }], ["0건", { line: connected, nextDispatchOrderCount: 0 }]]);
    reject("MappingLineConfirmResult", [["수가 없음", { line: connected }], ["아직 재확인필요", { line: recheck, nextDispatchOrderCount: 3 }], ["일부만 바뀜", { line: { ...mixed, names: connected.names }, nextDispatchOrderCount: 3 }], ["확인하지 않은 이름", { line: { ...connected, names: names(false, "가") }, nextDispatchOrderCount: 0 }]]);
    expect(contract.feedback.confirmMappingLine).toEqual({ count: "nextDispatchOrderCount", zero: "앞 문장만" });
  });
  it("삭제된 상품과 둘 이상의 연결에는 쓸 수 없고, 보내는 중이어도 받는다", () => {
    accept("MappingLineConflict", [...["STATE_NOT_ELIGIBLE", "MAPPED_PRODUCT_REMOVED", "MULTIPLE_CONNECTIONS"].map((code): Example => [code, problem(code, "/line")]), ["멱등 충돌", { ...without(problem("", ""), "errors"), code: "IDEMPOTENCY_KEY_REUSED" }]]);
    reject("MappingLineConflict", [["사유가 없음", without(problem("", ""), "errors")], ["모르는 사유", problem("OTHER", "/line")], ["사유가 둘", { ...problem("", ""), errors: ["STATE_NOT_ELIGIBLE", "MULTIPLE_CONNECTIONS"].map(code => ({ path: "/line", code, message: "합성" })) }]]);
    expect(contract.impact.blocked.operations).not.toContain("confirmMappingLine");
    expect(conflictSchemas("confirmMappingLine")).not.toContain("DispatchInProgressProblem");
  });
});

describe("다른 상품에 연결과 해제 (완료 기준 ③)", () => {
  it("있던 연결은 0건이어도 확인받고, 첫 연결은 확인 없이 받는다 (SCN-MAP-06·10)", () => {
    accept("MappingLineChangePreview", [["바꾸기", change], ["해제", unlink], ["첫 연결", first], ["0건이어도 확인", { ...change, affectedOrderCount: 0 }], ["지금 연결이 둘", { ...change, from: [x, y] }], ["삭제된 상품에서", { ...change, from: [{ ...x, removed: true }] }]]);
    reject("MappingLineChangePreview", [["확인값이 없음", { ...change, impactToken: null }], ["지금 연결을 숨김", { ...change, from: [] }], ["첫 연결에 확인값", { ...first, impactToken: "t" }], ["첫 연결인데 옮길 주문", { ...first, affectedOrderCount: 1 }], ["확인 없는 해제", { ...unlink, confirmationRequired: false, impactToken: null, from: [], affectedOrderCount: 0 }],
      ["해제에 새 연결", { ...unlink, to: y }], ["해제로 들어갈 주문", { ...unlink, joiningOrderCount: 1 }], ["새 연결이 없음", { ...change, to: null }], ["삭제된 상품으로", { ...change, to: { ...y, removed: true } }], ["돌아갈 수가 없음", without(unlink, "affectedOrderCount")]]);
    accept("MappingLineChange", [["연결", { line: key, action: "connect", target }], ["해제", { line: key, action: "unlink" }]]);
    reject("MappingLineChange", [["상품이 없음", { line: key, action: "connect" }], ["해제에 상품", { line: key, action: "unlink", target }]]);
  });
  it("미발주 수는 옮기는 발주서의 발주대기와 발주보류만 세고 보낸 것과 파일을 받은 것은 두지 않는다", () => {
    const order = (id: string, batch: string, state: Order["state"] = "발주대기", redelivery = false): Order => ({ id, batch, state, redelivery });
    const five = [order("1", "open_including_elapsed"), order("2", "review_pending"), order("3", "failed_confirmed_not_received"), order("4", "unassigned"), order("5", "claim_held", "발주보류")];
    const kept = [order("6", "sent"), order("7", "file_received"), order("8", "unassigned", "매칭필요")];
    expect((affected([...five, ...kept]) as Order[]).map(row => row.id)).toEqual(["1", "2", "3", "4", "5"]);
    expect((affected([order("9", "file_received", "발주대기", true)]) as Order[]).length, "아직 안 전했어요").toBe(1);
    for (const batch of ["pre_dispatch_check", "dispatching"]) expect(affected([...five, order("10", batch)]), batch).toBe("sending");
    const supplier = api["x-dispatch-supplier-change-contract"], own = contract.impact.affected;
    expect([own.moves, own.retained, own.fileException, contract.impact.blocked.states, contract.impact.blocked.reason]).toEqual([supplier.moves, supplier.retained, supplier.fileException, supplier.blockedStates, supplier.blockedReasonCode]);
    for (const name of contract.impact.blocked.operations) expect(conflictSchemas(name), name).toContain("DispatchInProgressProblem");
    expect(contract.impact.blocked.operations).toEqual(["previewMappingLineChange", "connectMappingLine", "unlinkMappingLine"]);
  });
  it("수가 같아도 주문이나 연결이 다르면 확인값이 달라지고, 새로 기다리는 주문만 늘면 그대로다", () => {
    const orders = (...ids: string[]): Order[] => ids.map(id => ({ id, state: "발주대기", batch: "unassigned" })), one = { line: key, action: "connect", from: [x], to: y, orders: orders("1", "2"), joiningOrderCount: 3 };
    expect(token({ ...one, orders: orders("2", "1") }), "순서만 다름").toBe(token(one));
    expect(token({ ...one, joiningOrderCount: 4 })).toBe(token(one));
    for (const [label, other] of [["다른 주문", { orders: orders("1", "3") }], ["줄어듦", { orders: orders("1") }], ["지금 연결", { from: [y] }], ["새 연결의 배수", { to: { ...y, quantityMultiplier: 2 } }], ["하려는 일", { action: "unlink" }], ["다른 줄", { line: { ...key, salesSourceId: "source-2" } }]] as const)
      expect(token({ ...one, ...other } as Impact), label).not.toBe(token(one));
    expect(contract.impact).toMatchObject({ sameCountDifferentOrders: "changed", stored: false, notBoundTo: ["joiningOrderCount"] });
  });
  it("확인받지 않았거나 확인받은 뒤 바뀌었으면 지금 미리보기를 준다", () => {
    for (const code of ["CHANGE_CONFIRMATION_REQUIRED", "CHANGE_IMPACT_CHANGED"]) {
      check("MappingLineImpactChanged", problem(code, "/impactToken", { current: change }), true, code);
      check("MappingLineImpactChanged", problem(code, "/impactToken"), false, `${code} 미리보기가 없음`);
    }
    for (const name of ["connectMappingLine", "unlinkMappingLine"] as const) expect(conflictSchemas(name)).toContain("MappingLineImpactChanged");
  });
  it("연결은 이름과 확인값을 늘 보내고 applyFuture를 받지 않으며, 해제는 확인값이 있어야 한다", () => {
    const connect = { line: key, shownNames: ["감귤3kg"], target, impactToken: "token-1" };
    accept("MappingLineConnect", [["바꾸기", connect], ["첫 연결", { ...connect, impactToken: null }]]);
    reject("MappingLineConnect", [["확인값을 생략함", without(connect, "impactToken")], ["이름을 보내지 않음", without(connect, "shownNames")], ["이번만 연결", { ...connect, target: { ...target, applyFuture: false } }], ["공급처가 빔", { ...connect, target: without(target, "supplierId") }]]);
    accept("MappingLineUnlink", [["확인함", { line: key, impactToken: "token-1" }]]);
    reject("MappingLineUnlink", [["확인하지 않음", { line: key }], ["확인하지 않음", { line: key, impactToken: null }]]);
    const old = api.paths["/listings/{listingId}/mapping"].put.requestBody.content["application/json"].schema, now = schemas.MappingLineTarget;
    expect([...now.required, "applyFuture"]).toEqual(old.required);
    for (const field of now.required) for (const rule of ["type", "minimum", "minItems", "maxItems", "minLength", "maxLength"]) expect(now.properties[field][rule], `${field}.${rule}`).toEqual(old.properties[field][rule]);
  });
  it("결과는 줄 전체이고 옮긴 수, 새로 들어간 수, 다음 발주에 가는 수를 따로 준다", () => {
    const line = { ...connected, connections: [y] }, result = { line, change: "changed", movedOrderCount: 5, joinedOrderCount: 2, nextDispatchOrderCount: 6 };
    accept("MappingLineConnectResult", [["바꿈", result], ["첫 연결", { ...result, change: "first", movedOrderCount: 0, nextDispatchOrderCount: 2 }]]);
    reject("MappingLineConnectResult", [["첫 연결인데 옮긴 주문", { ...result, change: "first" }], ["일부만 바뀜", { ...result, line: { ...mixed, names: connected.names } }], ["연결이 둘", { ...result, line: { ...line, connections: [x, y] } }], ...["movedOrderCount", "joinedOrderCount", "nextDispatchOrderCount"].map((field): Example => [field, without(result, field)])]);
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
    expect(outcome("connectMappingLine", ["sending_409", "names_409", "impact_409", "revision_412"])).toBe("sending_409");
    expect(outcome("connectMappingLine", ["impact_409", "names_409"])).toBe("names_409");
    expect(outcome("unlinkMappingLine", ["impact_409", "revision_412"])).toBe("impact_409");
  });
  it("줄의 판은 이름과 연결이 바뀌면 오르고 주문이 들어온 것만으로는 오르지 않는다", () => {
    expect(contract.revision).toEqual({ read: "MappingLine.revision", write: "X-Expected-Revision", monotonic: true, risesOn: ["member_added", "member_removed", "name", "state", "connection", "confirmed_name"], notOn: ["order_arrived"] });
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
    expect(contract.storage).toMatchObject({ documentOnly: { mapping_approvals: "T277-318", mapping_approval_names: "T277-318" }, missingTransitions: { "TRN-MAP-08": "T277-174", "TRN-ORD-48": "T277-174" }, lastConfirmedValues: "T277-272" });
    expect(contract.storage.beforeReady).toContain("404");
    expect(contract.enableOrder).toEqual(["contract", "storage", "server_read", "web", "server_writes"]);
    expect(section).toContain("저장이 준비되기 전에는 다섯을 모두 켜지 않는다(404)");
  });
  it("답을 기다리는 것은 추천안이라고 적는다 (R462, R463)", () => {
    expect(contract.pendingPlanning).toMatchObject({ question: "R463", status: expect.stringContaining("확정된 정책이 아니다") });
    expect(Object.keys(contract.pendingPlanning.provisional)).toHaveLength(7);
    expect(contract.pendingStorage.question).toBe("R462");
    for (const name of writes) expect(operation(name).description, name).toContain("R463의 답을 기다린다");
    expect(section).toContain("추천안이고 확정된 정책이 아니다");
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
    for (const code of ["STATE_NOT_ELIGIBLE", "MAPPED_PRODUCT_REMOVED", "MULTIPLE_CONNECTIONS", "DISPATCH_IN_PROGRESS", "LINE_NAMES_CHANGED", "CHANGE_CONFIRMATION_REQUIRED", "CHANGE_IMPACT_CHANGED"]) expect(section.split("\n").some(line => line.startsWith(`| \`${code}\` |`)), code).toBe(true);
    expect(guide.split("\n").some(line => line.startsWith("| 연결이 맞아요 | **`confirmMappingLine`**"))).toBe(true);
  });
});
