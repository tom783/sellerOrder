import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { S } from "../src/read-model.ts";
import { homeValues, hours } from "./fixtures/home-values.ts";
import { problemResponseErrors, schemaErrors } from "./fixtures/openapi-schema.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { fixture } from "./pg-fixture.ts";

let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
beforeAll(async () => { pg = await fixture(); http = await readProviderHttp(pg); });
afterAll(async () => { await http?.close(); await pg?.close(); });

async function get<T>(schema: string, path: string, token: string): Promise<T> {
  const response = await http.get(path, token), body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  expect(schemaErrors(schema, body)).toEqual([]);
  return body as T;
}
const summaryOf = (token: string) => get<S["HomeSummary"]>("HomeSummary", "/home/summary", token);
const pageOf = (query: string, token: string) => get<S["HomeTaskPage"]>("HomeTaskPage", `/home/tasks?${query}`, token);

async function problem(query: string, token: string, status: number, code: string) {
  const response = await http.get(`/home/tasks?${query}`, token), body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  expect(body.code).toBe(code);
  expect(problemResponseErrors(`Error${status}`, body)).toEqual([]);
  return body;
}

async function addClaim(v: ReturnType<typeof homeValues>, option: string | null, urgent = false) {
  const { item } = await v.order(option, "발주대기");
  const due = urgent ? hours(3) : null;
  const claim = await v.claim(item, "cancel", "판매처처리가능", due, urgent ? false : null);
  await v.exception("claim", claim, "클레임", due, urgent);
  return claim;
}

it("상품별 102건을 두 쪽으로 끝까지 읽고 공유 일은 한 번 포함한다", async () => {
  const owner = await pg.owner("102건 합성 판매자"), v = homeValues(pg, owner);
  const { product, other, shared, pending, claims } = await v.build(async () => {
    await v.source();
    const a = await v.product("고른 상품"), b = await v.product("다른 상품"), supplier = await v.supplier("합성 공급처");
    const claims: string[] = [];
    for (let i = 0; i < 101; i++) claims.push(await addClaim(v, a.option, i === 0));
    await addClaim(v, b.option, true);
    await v.listing("미연결 판매", "발견됨");
    const sent = { delivered_at: hours(-40), delivery_evidence_event_id: randomUUID(), delivery_attempt_id: randomUUID(), frozen_at: hours(-41) };
    const shared = await v.batch(supplier, [await v.order(a.option, "발주전송됨"), await v.order(b.option, "발주전송됨")], hours(-42), "무응답", sent);
    await v.exception("batch", shared, "발주", null, false);
    const pending = await v.batch(supplier, [await v.order(a.option, "발주대기", { due: hours(-3) })], hours(-2));
    return { product: a.product, other: b.product, shared, pending, claims };
  });
  const { snapshot, asOf } = await summaryOf(owner.token), home = `homeSnapshot=${snapshot}`;
  const selected = `${home}&productId=${product}&limit=100`;
  const first = await pageOf(`${home}&productId=${product.toUpperCase()}&limit=100`, owner.token);
  expect(first).toMatchObject({ productId: product, snapshot, asOf, coverage: "complete", total: { state: "known", value: 102 }, hasMore: true });
  expect(first.items).toHaveLength(100);
  expect(first.nextCursor).toBeTruthy();
  const last = await pageOf(`${selected}&cursor=${first.nextCursor}`, owner.token);
  expect(last).toMatchObject({ productId: product, snapshot, asOf, coverage: first.coverage, total: first.total, hasMore: false, nextCursor: null });
  expect(last.items).toHaveLength(2);
  const tasks = [...first.items, ...last.items];
  expect(new Set(tasks.map(task => task.id)).size).toBe(102);
  expect(new Set(tasks.filter(task => task.category === "클레임").map(task => task.target.id))).toEqual(new Set(claims));
  expect(tasks.filter(task => task.target.id === shared)).toEqual([expect.objectContaining({ products: expect.arrayContaining([
    expect.objectContaining({ productId: product }), expect.objectContaining({ productId: other }),
  ]) })]);

  const whole = await pageOf(`${home}&limit=100`, owner.token);
  expect(whole).not.toHaveProperty("productId");
  expect(whole.items).toContainEqual(expect.objectContaining({ group: "pending_dispatch", target: expect.objectContaining({ id: pending }) }));
  expect(whole.nextCursor).toBeTruthy();
  const tail = await pageOf(`${home}&limit=100&cursor=${whole.nextCursor}`, owner.token);
  const matching = [...whole.items, ...tail.items].filter(task => task.group !== "pending_dispatch" && task.products.some(p => p.productId === product));
  expect(tasks).toEqual(matching);
  const filtered = await pageOf(`${selected}&category=${encodeURIComponent("클레임")}&filter=remaining_todos`, owner.token);
  expect(filtered).toMatchObject({ productId: product, total: { state: "known", value: 100 }, hasMore: false });
  expect(filtered.items.every(task => task.category === "클레임" && !task.urgent)).toBe(true);

  await problem(`${selected}&view=rows`, owner.token, 400, "BAD_REQUEST");
  await problem(`productId=${product}&cursor=${first.nextCursor}`, owner.token, 400, "BAD_REQUEST");
  await problem(`${home}&productId=${other}&cursor=${first.nextCursor}`, owner.token, 400, "INVALID_CURSOR");
  await problem(`${home}&cursor=${first.nextCursor}`, owner.token, 400, "INVALID_CURSOR");
  await problem(`${selected}&cursor=${whole.nextCursor}`, owner.token, 400, "INVALID_CURSOR");
  await problem(`${selected}&filter=urgent&cursor=${first.nextCursor}`, owner.token, 400, "INVALID_CURSOR");
});

it("보관 상품의 할 일과 확인된 0을 주고 다른 판매자 상품은 없는 상품과 같은 404를 준다", async () => {
  const owner = await pg.owner("내 상품 판매자"), another = await pg.owner("별도 상품 판매자");
  const v = homeValues(pg, owner), external = homeValues(pg, another);
  const { archived, empty, claim } = await v.build(async () => {
    await v.source();
    const archived = await v.product("보관 상품", { retired_at: hours(-1) });
    return { archived: archived.product, empty: (await v.product("일 없는 상품")).product, claim: await addClaim(v, archived.option) };
  });
  const foreign = (await external.product("다른 판매자 상품")).product;
  const { snapshot } = await summaryOf(owner.token);
  const query = (id: string) => `homeSnapshot=${snapshot}&productId=${id}`;
  const page = await pageOf(query(archived), owner.token);
  expect(page).toMatchObject({ productId: archived, coverage: "complete", total: { state: "known", value: 1 }, items: [{ target: { id: claim } }] });
  expect(await pageOf(query(empty), owner.token)).toMatchObject({ productId: empty, coverage: "complete", total: { state: "known", value: 0 }, items: [], hasMore: false, nextCursor: null });
  const notFound = await problem(query(randomUUID()), owner.token, 404, "NOT_FOUND");
  const hidden = await problem(query(foreign), owner.token, 404, "NOT_FOUND");
  // 요청별 추적 ID 외의 문제 내용은 상품 존재를 드러내지 않는다.
  expect({ ...hidden, traceId: undefined }).toEqual({ ...notFound, traceId: undefined });
});

it("부분 확인은 모든 쪽에서 유지하고 빈 쪽도 확인된 0으로 만들지 않는다", async () => {
  const owner = await pg.owner("부분 확인 판매자"), v = homeValues(pg, owner);
  const { product, unknown } = await v.build(async () => {
    await v.source();
    const { product, option } = await v.product("확인 중인 상품");
    await addClaim(v, option); await addClaim(v, option);
    const unknown = await v.product("확인된 줄이 없는 상품");
    const { item } = await v.order(null, "발주대기");
    await v.exception("order_item", item, "송장", null, false);
    return { product, unknown: unknown.product };
  });
  const { snapshot } = await summaryOf(owner.token);
  const query = `homeSnapshot=${snapshot}&productId=${product}&limit=1`;
  const first = await pageOf(query, owner.token);
  expect(first).toMatchObject({ coverage: "partial", total: { state: "uncollected", value: null }, hasMore: true });
  const last = await pageOf(`${query}&cursor=${first.nextCursor}`, owner.token);
  expect(last).toMatchObject({ productId: product, coverage: first.coverage, total: first.total, hasMore: false, nextCursor: null });
  expect(last.items).toHaveLength(1);
  expect(await pageOf(`homeSnapshot=${snapshot}&productId=${unknown}`, owner.token)).toMatchObject({ productId: unknown, coverage: "partial", total: first.total, items: [] });
});

it("확인되는 만료는 410이고 만료되어도 범위가 다르면 400이 우선한다", async () => {
  const owner = await pg.owner("커서 만료 판매자"), v = homeValues(pg, owner);
  const product = await v.build(async () => {
    await v.source();
    const { product, option } = await v.product("이어 읽을 상품");
    await addClaim(v, option); await addClaim(v, option);
    return product;
  });
  const { snapshot } = await summaryOf(owner.token);
  const home = `homeSnapshot=${snapshot}`, selected = `${home}&productId=${product}`;
  const { nextCursor } = await pageOf(`${selected}&limit=1`, owner.token);
  expect(nextCursor).toBeTruthy();
  const root = (await pg.setup.query("SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1", [snapshot])).rows[0].snapshot_id;
  const expire = (daysAgo: number) => v.build(async () => {
    await pg.setup.query(`WITH t AS MATERIALIZED (SELECT clock_timestamp()-interval '1 second'-$2*interval '1 day' expiry)
      UPDATE read_snapshots SET as_of=t.expiry-interval '900 seconds',expires_at=t.expiry,forget_at=t.expiry+interval '1 day' FROM t WHERE id=$1`, [root, daysAgo]);
    await pg.setup.query("UPDATE read_snapshot_tokens t SET expires_at=s.expires_at,forget_at=s.forget_at FROM read_snapshots s WHERE t.snapshot_id=s.id AND s.id=$1", [root]);
  });
  await expire(0);
  await problem(`${selected}&cursor=${nextCursor}`, owner.token, 410, "CURSOR_EXPIRED");
  await problem(`${home}&productId=${randomUUID()}&cursor=${nextCursor}`, owner.token, 400, "INVALID_CURSOR");
  await expire(1);
  await problem(`${selected}&cursor=${nextCursor}`, owner.token, 400, "INVALID_CURSOR");
});
