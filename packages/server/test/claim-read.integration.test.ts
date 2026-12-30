import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { openTask } from "./fixtures/claim-web.ts";
import { homeValues, hours } from "./fixtures/home-values.ts";
import { schemaErrors } from "./fixtures/openapi-schema.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import type { S } from "../src/read-model.ts";

// T277-328. 저장된 클레임 하나를 실제 PG17과 HTTP로 읽는다. 전달함과의 비교는 manual-delivery.integration.test.ts에 있다.
vi.mock("../../../apps/web/app/_shell/use-api-read.ts", async () => ({ useApiRead: (await import("./fixtures/claim-web.ts")).useApiRead }));

type Row = Record<string, unknown>;
let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let owner: Awaited<ReturnType<typeof pg.owner>>, other: typeof owner, v: ReturnType<typeof homeValues>;
const logs: string[] = [];
/** 받는 사람과 자유 글. 응답과 로그 어디에도 나오면 안 된다. */
const secrets = ["수취인비밀", "01099998888", "비밀주소", "고객이쓴사유", "이상한결과글"];
beforeAll(async () => {
  pg = await fixture(); http = await readProviderHttp(pg);
  owner = await pg.owner("클레임 읽기"); other = await pg.owner("다른 판매자"); v = homeValues(pg, owner); await v.build(() => v.source());
  for (const name of ["error", "warn", "log", "info"] as const) vi.spyOn(console, name).mockImplementation((...values) => { logs.push(values.map(String).join(" ")); });
});
beforeEach(() => { logs.length = 0; });
afterAll(async () => { vi.restoreAllMocks(); await http?.close(); await pg?.close(); });

async function read(id: string, { query = "", token = owner.token }: { query?: string; token?: string } = {}) {
  const response = await http.get(`/claims/${id}${query}`, token), text = await response.text(), body = JSON.parse(text);
  for (const secret of secrets) expect(text + logs.join()).not.toContain(secret);
  expect(response.headers.get("cache-control")).toBe("no-store"); expect(response.headers.get("x-request-id")).toBeTruthy();
  expect(schemaErrors(response.status === 200 ? "Claim" : "Problem", body)).toEqual([]);
  return { status: response.status, body };
}
let version = 100;
const event = (claim: string, transition: string, to: string, at = hours(-2), more: Row = {}) => v.put("state_events", { domain: "return", claim_id: claim, transition_id: transition, from_state: "합성", to_state: to, actor_type: "system",
  occurred_at: at, recorded_at: at, policy_revision: "합성", correlation_id: randomUUID(), aggregate_version: ++version, ...more });
const reply = (claim: string, item: string, kind: string, result: string, at: Date, more: Row = {}) => v.put("supplier_replies", { claim_id: claim, order_item_id: item, receipt_id: randomUUID(), reply_kind: kind, reply_source: "합성",
  client_request_uuid: randomUUID(), request_digest: "합성", occurred_at: at, recorded_at: at, result, reason: "고객이쓴사유", ...more });
/** 받는 사람이 있는 주문과 그 클레임. */
async function claim(kind: "cancel" | "return" | "exchange", state: string, more: Row = {}) {
  const { item, run } = await v.order(null, "발송처리완료", { item: { name_snapshot: "제주 감귤", option_snapshot: "5kg" } });
  await v.put("order_recipients", { order_item_id: item, encrypted_name: Buffer.from("수취인비밀"), encrypted_phone: Buffer.from("01099998888"), encrypted_address: Buffer.from("비밀주소"), privacy_state: "보관" });
  return { item, run, id: await v.claim(item, kind, state, null, null, more) };
}
const empty = { reason: "", dueAt: null, supplierResponse: null, supplierRespondedAt: null, collectionTracking: null, inspection: null, photoFileIds: [], replacementOrderItemId: null, refundRawState: null, refundAmount: null, externalUrl: null };

describe("저장된 값", () => {
  it("취소: 상태와 시각과 공급처의 답을 저장된 그대로 낸다", async () => {
    const made = await v.build(async () => {
      const made = await claim("cancel", "판매처처리가능", { external_status_raw: "REQUESTED", external_created_at: hours(-8), version: 7, deadline_at: hours(5), deadline_date_only: false });
      await reply(made.id, made.item, "stop", "이미출고", hours(-4)); await reply(made.id, made.item, "stop", "중지함", hours(-5), { recorded_at: hours(-3) }); return made;
    });
    expect(await read(made.id)).toEqual({ status: 200, body: { ...empty, id: made.id, revision: 7, orderItemId: made.item, productName: "제주 감귤", optionName: "5kg", kind: "CANCEL", rawState: "REQUESTED", cancelState: "판매처처리가능", returnState: null,
      occurredAt: hours(-8).toISOString(), observedAt: hours(-1).toISOString(), dueAt: hours(5).toISOString(),
      // 마지막 회신은 적은 때로 고르고, 답한 시각은 그 회신이 일어난 때다.
      supplierResponse: "중지함", supplierRespondedAt: hours(-5).toISOString() } });
  });
  it("반품: 검수 결과와 사진을 낸다", async () => {
    const photos = [randomUUID(), randomUUID()], made = await v.build(async () => {
      const made = await claim("return", "판매처처리대기", { external_created_at: hours(-9), version: 1000 });
      await event(made.id, "TRN-RET-03", "판매처처리대기"); await reply(made.id, made.item, "arrival", "도착", hours(-6), { photo_asset_id: photos[0] });
      await reply(made.id, made.item, "inspection", "이상", hours(-5), { photo_asset_id: photos[1] }); await reply(made.id, made.item, "inspection", "이상", hours(-5), { photo_asset_id: photos[1] }); return made;
    });
    expect(await read(made.id)).toMatchObject({ status: 200, body: { kind: "RETURN", cancelState: null, returnState: "판매처처리대기", inspection: "이상", photoFileIds: photos, supplierResponse: "이상", supplierRespondedAt: hours(-5).toISOString(), reason: "" } });
  });
  it("같은 상품주문의 다른 클레임에서 회신, 검수, 사진을 가져오지 않는다", async () => {
    const ownPhoto = randomUUID(), otherPhoto = randomUUID();
    const made = await v.build(async () => {
      const made = await claim("return", "판매처처리대기", { version: 1000 });
      const otherClaim = await v.claim(made.item, "exchange", "판매처처리대기", null, null, { version: 1000 });
      await event(made.id, "TRN-RET-03", "판매처처리대기");
      await reply(made.id, made.item, "inspection", "정상", hours(-5), { photo_asset_id: ownPhoto });
      await event(otherClaim, "TRN-RET-03", "판매처처리대기");
      await reply(otherClaim, made.item, "inspection", "이상", hours(-3), { photo_asset_id: otherPhoto });
      return made;
    });
    expect(await read(made.id)).toMatchObject({ status: 200, body: {
      supplierResponse: "정상", supplierRespondedAt: hours(-5).toISOString(), inspection: "정상", photoFileIds: [ownPhoto],
    } });
  });
  it("같은 판매처 번호로 새 취소 회차가 열려도 이전 회차의 회신과 사진은 섞이지 않는다", async () => {
    const { first, second } = await v.build(async () => {
      const key = { external_claim_key: randomUUID() };
      const first = await claim("cancel", "고객철회됨", { ...key, closed_at: hours(-2) });
      const second = await v.claim(first.item, "cancel", "감지됨", null, null, { ...key, claim_round: 2 });
      const photo = randomUUID();
      await reply(first.id, first.item, "stop", "이미출고", hours(-3), { photo_asset_id: photo });
      return { first: first.id, second };
    });
    expect(await read(first)).toMatchObject({ status: 200, body: { supplierResponse: "이미출고", photoFileIds: [expect.any(String)] } });
    expect(await read(second)).toMatchObject({ status: 200, body: { supplierResponse: null, supplierRespondedAt: null, inspection: null, photoFileIds: [] } });
  });
  it("검수는 마지막으로 기록한 검수를 고르고, 공급처 회신은 종류와 상관없이 마지막 기록을 고른다", async () => {
    const made = await v.build(async () => {
      const made = await claim("return", "판매처처리대기", { version: 1000 });
      await event(made.id, "TRN-RET-03", "판매처처리대기");
      await reply(made.id, made.item, "inspection", "정상", hours(-4));
      await reply(made.id, made.item, "inspection", "이상", hours(-6), { recorded_at: hours(-3) });
      await reply(made.id, made.item, "arrival", "도착", hours(-5), { recorded_at: hours(-2) });
      return made;
    });
    expect(await read(made.id)).toMatchObject({ status: 200, body: {
      inspection: "이상", supplierResponse: null, supplierRespondedAt: hours(-5).toISOString(),
    } });
  });
  it("교환: 재발송이 든 상품주문을 낸다", async () => {
    const made = await v.build(async () => { const made = await claim("exchange", "재발송대기", { external_created_at: hours(-9) }); await pg.setup.query("UPDATE claims SET replacement_run_id=$2 WHERE id=$1", [made.id, made.run]); return made; });
    expect((await read(made.id)).body).toEqual({ ...empty, id: made.id, revision: 0, orderItemId: made.item, productName: "제주 감귤", optionName: "5kg", kind: "EXCHANGE", rawState: "합성", cancelState: null, returnState: "재발송대기",
      occurredAt: hours(-9).toISOString(), observedAt: hours(-1).toISOString(), replacementOrderItemId: made.item });
  });
  it.each([["cancel", "감지됨", "CANCEL"], ["return", "접수감지", "RETURN"], ["exchange", "접수감지", "EXCHANGE"]] as const)("%s: 방금 감지해 아는 것이 없으면 빈 값과 null이다", async (kind, state, word) => {
    const made = await v.build(() => claim(kind, state, { external_created_at: hours(-2) }));
    expect((await read(made.id)).body).toMatchObject({ ...empty, kind: word, revision: 0 });
  });
  it("판매처 클레임 없이 주문 상태로 안 취소만 ORDER_CANCELED다", async () => {
    const key = { external_claim_key: "order-state-cancel:1", external_created_at: hours(-2) }, [cancel, back] = await v.build(async () => [await claim("cancel", "감지됨", key), await claim("return", "접수감지", key)]);
    expect((await read(cancel!.id)).body.kind).toBe("ORDER_CANCELED"); expect((await read(back!.id)).body.kind).toBe("RETURN");
  });
  it("판매처 접수 시각이 없으면 null이고 관측 시각은 따로 응답한다", async () => {
    const made = await v.build(() => claim("cancel", "감지됨", { external_created_at: null }));
    expect(await read(made.id)).toMatchObject({ status: 200, body: { occurredAt: null, observedAt: hours(-1).toISOString() } });
  });
  it("모르는 글자의 회신은 답한 시각만 내고 글은 내지 않는다", async () => {
    const made = await v.build(async () => { const made = await claim("cancel", "판매자확인필요"); await reply(made.id, made.item, "stop", "이상한결과글", hours(-3)); return made; });
    expect((await read(made.id)).body).toMatchObject({ supplierResponse: null, supplierRespondedAt: hours(-3).toISOString() });
  });
});

describe("검수 결과를 읽지 못하면 없음이라고 하지 않는다", () => {
  const cases: [string, string, (made: { id: string; item: string }) => Promise<unknown>][] = [
    ["결과가 없음", "result_missing", async made => { await event(made.id, "TRN-RET-19", "판매처처리대기"); await reply(made.id, made.item, "arrival", "정상", hours(-3)); }],
    ["정한 글자가 아님", "result_unrecognized", async made => { await event(made.id, "TRN-RET-03", "판매처처리대기"); await reply(made.id, made.item, "inspection", "이상한결과글", hours(-3)); }],
    // 판이 큰 사건이 최신이다. 일어난 시각은 거꾸로다.
    ["거래 상대가 고친 검수", "corrected_by_trade_reply", async made => { await event(made.id, "TRN-RET-03", "판매처처리대기", hours(-2)); await event(made.id, "TRN-RET-20", "판매처처리대기", hours(-9)); await reply(made.id, made.item, "inspection", "정상", hours(-3)); }],
  ];
  it.each(cases)("%s: 503이고 클레임과 까닭만 적는다", async (_name, reason, build) => {
    const made = await v.build(async () => { const made = await claim("return", "판매처처리대기", { version: 1000 }); await build(made); return made; });
    expect(await read(made.id)).toMatchObject({ status: 503, body: { code: "TEMPORARILY_UNAVAILABLE", retryable: true } });
    expect(logs.map(line => JSON.parse(line))).toEqual([{ event: "claim_inspection_unreadable", claimId: made.id, reason }]);
  });
  it("검수 사건이 없으면 회신이 있어도 null이다", async () => {
    const made = await v.build(async () => { const made = await claim("return", "판매처처리대기", { version: 1000 }); await event(made.id, "TRN-RET-04", "판매처처리대기"); await reply(made.id, made.item, "inspection", "정상", hours(-3)); return made; });
    expect(await read(made.id)).toMatchObject({ status: 200, body: { inspection: null } });
  });
});

it("거래 검수 회신은 물었을 때만 빈 목록이다. 회신 표가 생기면 이 시험이 실패하고 readClaim이 그 표를 읽어야 한다", async () => {
  const made = await v.build(() => claim("return", "접수감지"));
  expect((await pg.setup.query("SELECT to_regclass('public.trade_replies') t")).rows).toEqual([{ t: null }]);
  expect((await read(made.id, { query: "?includeTradeInspectionReplies=true" })).body.tradeInspectionReplies).toEqual([]);
  for (const query of ["", "?includeTradeInspectionReplies=false"]) expect((await read(made.id, { query })).body).not.toHaveProperty("tradeInspectionReplies");
  for (const query of ["?includeTradeInspectionReplies=1", "?includeTradeInspectionReplies=true&includeTradeInspectionReplies=true", "?other=true"]) expect(await read(made.id, { query })).toMatchObject({ status: 400, body: { code: "BAD_REQUEST" } });
});

it("다른 판매자의 클레임과 없는 클레임은 같은 404이고, 로그인과 권한은 계약대로다", async () => {
  const made = await v.build(() => claim("cancel", "감지됨")), same = ({ status, body }: Awaited<ReturnType<typeof read>>) => ({ status, body: { ...body, traceId: "" } });
  const missing = same(await read(randomUUID())); expect(missing).toMatchObject({ status: 404, body: { code: "NOT_FOUND" } });
  expect(same(await read(made.id, { token: other.token }))).toEqual(missing); expect(same(await read("없는-클레임"))).toEqual(missing);
  expect((await read(made.id.toUpperCase())).body.id).toBe(made.id);
  for (const token of ["", `${owner.userId}.${"a".repeat(43)}`]) expect(await read(made.id, { token })).toMatchObject({ status: 401, body: { code: "UNAUTHENTICATED" } });
  const left = await pg.owner("연결을 끊은 판매자");
  await v.build(() => pg.setup.query("UPDATE users SET current_kakao_connection_id=NULL WHERE id=$1", [left.userId]));
  expect(await read(made.id, { token: left.token })).toMatchObject({ status: 403, body: { code: "OWNER_REQUIRED" } });
});

it("읽어도 어떤 표의 어떤 행도 바뀌지 않는다", async () => {
  const made = await v.build(async () => { const made = await claim("return", "판매처처리대기", { version: 1000 }); await event(made.id, "TRN-RET-03", "판매처처리대기"); await reply(made.id, made.item, "inspection", "정상", hours(-3)); return made; });
  const tables = (await pg.setup.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1")).rows.map(row => row.tablename as string);
  const stored = async () => (await pg.setup.query(tables.map(name => `SELECT '${name}' t,count(*)::int n,md5(coalesce(string_agg(x::text,'|' ORDER BY x::text),'')) h FROM public."${name}" x`).join(" UNION ALL ") + " ORDER BY t")).rows;
  const before = await stored(); expect(before.find(row => row.t === "claims").n).toBeGreaterThan(0);
  expect((await read(made.id)).status).toBe(200); expect((await read(made.id, { query: "?includeTradeInspectionReplies=true" })).status).toBe(200);
  expect((await read(randomUUID())).status).toBe(404);
  expect(await stored()).toEqual(before);
});

describe("지금 웹의 클레임 상세가 이 서버의 응답으로 열린다", () => {
  it("홈 서버가 준 할 일을 열면 까닭, 회수 송장, 주문을 이 응답에서 읽는다", async () => {
    const seller = await pg.owner("웹으로 여는 판매자"), w = homeValues(pg, seller), ids: Record<string, { item: string; id: string }> = {};
    await w.build(async () => {
      await w.source(); const farm = await w.supplier("감귤 농장");
      const make = async (name: string, run: string, kind: "cancel" | "return" | "exchange", state: string, more: Row = {}, linked = true) => {
        const order = await w.order(linked ? (await w.product(name)).option : null, run, { item: { name_snapshot: name } });
        const id = await w.claim(order.item, kind, state, hours(6), false, more); await w.exception("claim", id, "클레임", hours(6), false); ids[name] = { item: order.item, id };
        return order;
      };
      await make("연결 안 된 반품", "발송처리완료", "return", "판매처처리대기", { version: 1000 }, false);
      // 판매처에서 처리할 차례인 반품은 검수를 마친 것이다.
      const { item, id } = ids["연결 안 된 반품"]!, by = { seller_id: seller.sellerId }; await event(id, "TRN-RET-03", "판매처처리대기", hours(-2), by); await reply(id, item, "inspection", "정상", hours(-3), by);
      const back = await make("회수 안내", "발송처리완료", "return", "판매자회수안내대기");
      await w.batch(farm, [back], hours(-42), "전달됨", { delivered_at: hours(-40), delivery_evidence_event_id: randomUUID(), delivery_attempt_id: randomUUID(), frozen_at: hours(-41) });
      await make("교환 확인", "발송처리완료", "exchange", "재발송대기");
      await make("주문 상태로 안 취소", "이행중단", "cancel", "감지됨", { external_claim_key: "order-state-cancel:2" });
    });
    const get = async <T>(path: string) => { const response = await http.get(path, seller.token); expect(response.status).toBe(200); return await response.json() as T; };
    const { snapshot } = await get<S["HomeSummary"]>("/home/summary"), { items } = await get<S["HomeTaskPage"]>(`/home/tasks?homeSnapshot=${snapshot}&limit=100`);
    const open = async (name: string) => { const task = items.find(item => item.target.id === ids[name]!.id); expect(task, name).toBeDefined(); return openTask(http.base, seller.token, task); };
    const url = (name: string) => `/v1/claims/${ids[name]!.id}`, order = (name: string) => `/v1/orders/${ids[name]!.item}`;

    const back = await open("연결 안 된 반품");
    // 사유를 저장할 자리가 없어 읽었지만 모르는 것이다. 읽기에 실패한 것이 아니라 "다시 확인하기"가 없다.
    expect(back).toMatchObject({ view: "ReturnCheck", reads: { [url("연결 안 된 반품")]: "ready" }, rows: { "반품 까닭": "확인 못 함" }, recheck: false });
    const notice = await open("회수 안내");
    expect(notice).toMatchObject({ view: "CollectionNotice", reads: { [url("회수 안내")]: "ready" }, rows: { 공급처: "감귤 농장" }, recheck: false }); expect(notice.rows).not.toHaveProperty("회수 송장");
    // 주문을 읽는 서버(getOrder)는 아직 없다. 클레임에서 읽은 주문 번호로 묻는 것까지 본다.
    for (const name of ["교환 확인", "주문 상태로 안 취소"]) expect(await open(name), name).toMatchObject({ view: "ClaimCheck", reads: { [url(name)]: "ready", [order(name)]: "error" } });
    expect((await get<{ kind: string }>(url("주문 상태로 안 취소").slice(3))).kind).toBe("ORDER_CANCELED");
  });
});
