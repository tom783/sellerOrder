import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { fixture } from "./pg-fixture.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import type { S } from "../src/read-model.ts";

let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let owner: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
let data: Awaited<ReturnType<typeof seedReadProvider>>;
beforeAll(async () => {
  pg = await fixture(); owner = await pg.owner("snapshot 합성 판매자"); data = await seedReadProvider(pg, owner, 125);
  await seedTodayDispatch(pg, owner, data);
  http = await readProviderHttp(pg);
});
afterAll(async () => { await http?.close(); await pg?.close(); });
const get = (path: string, token = owner.token) => http.get(path, token);
async function body(path: string, token = owner.token): Promise<Required<S["ProductPage"]>> {
  const response = await get(path, token);
  expect(response.status, await response.clone().text()).toBe(200);
  return response.json();
}

describe("T277-88 상품 snapshot 실제 HTTP", () => {
  it("125상품을50/75페이지로 중복·누락 없이 읽고 SCR-05 전체 요약을 유지한다", async () => {
    const first = await body("/products?sort=work_priority&limit=50");
    expect(first.items).toHaveLength(50); expect(first.hasMore).toBe(true); expect(first.connectionSummary.totalCount).toBe(0);
    expect(first.workSort.sort).toBe("work_priority");
    const second = await body(`/products?sort=work_priority&limit=75&cursor=${first.nextCursor}`);
    expect(second.items).toHaveLength(75); expect(second.hasMore).toBe(false); expect(second.nextCursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map(p => p.id)).size).toBe(125);
    expect(second.connectionSummary).toEqual(first.connectionSummary);
    expect(second.workSort).toEqual(first.workSort);
    expect(second.asOf).toBe(first.asOf);
  });
  it("일반 cursor는 페이지 사이 주문·확인 취소·긴급 예외가 바뀌어도 최초 표시 집계와 두 할 일 수를 유지한다", async () => {
    const first = await body("/products?sort=registered&limit=1");
    const path = `/products?sort=registered&limit=1&cursor=${first.nextCursor}`;
    const before = await body(path), id = before.items[0]!.id;
    const target = (await pg.setup.query("SELECT i.id,i.order_id FROM order_items i JOIN sale_options o ON o.id=i.sale_option_id WHERE o.product_id=$1 ORDER BY i.id LIMIT 1", [id])).rows[0];
    expect(before.items[0]!.todoCount).toBe(0); expect(before.items[0]!.urgentCount).toBe(0);
    await pg.setup.query("UPDATE orders SET paid_at=clock_timestamp(),seller_confirmed_at=clock_timestamp(),payment_confirmed_by=$2 WHERE id=$1", [target.order_id, owner.userId]);
    const e = (await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,immediate_action,state) VALUES($1,'template_required_missing','order_item',$2,'발주',true,'열림') RETURNING id", [owner.sellerId, target.id])).rows[0].id;
    await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) VALUES($1,$2,$3)", [owner.sellerId, e, target.id]);
    const changed = await body(path);
    expect(changed.asOf).toBe(first.asOf); expect(changed.items[0]!.revenue).toEqual(before.items[0]!.revenue);
    expect(changed.items[0]!.todoCount).toBe(0); expect(changed.items[0]!.urgentCount).toBe(0);
    const fresh = await body(`/products?q=${encodeURIComponent(before.items[0]!.name)}`);
    expect(fresh.items[0]!.revenue.unknownAmountCount).toBe(1); expect(fresh.items[0]!.todoCount).toBe(1); expect(fresh.items[0]!.urgentCount).toBe(1);
    await pg.setup.query("UPDATE order_items SET cancel_confirmed_at=clock_timestamp() WHERE id=$1", [target.id]);
    const canceled = await body(path); expect(canceled.items[0]!.revenue).toEqual(before.items[0]!.revenue); expect(canceled.asOf).toBe(first.asOf);
  });
  it("리터럴 검색·정규화 q·cursor 범위와 token 이름 공간을 검사한다", async () => {
    const first = await body("/products?q=%20가%20&limit=1");
    expect(first.items).toHaveLength(1);
    const next = await get(`/products?q=가&cursor=${first.nextCursor}&limit=100`); expect(next.status).toBe(200);
    for (const suffix of [`q=다름&cursor=${first.nextCursor}`, `q=가&cursor=${first.nextCursor}&sort=registered`, `q=가&cursor=${first.nextCursor}&homeFilter=urgent`, `cursor=${randomUUID()}`, `homeFilter=urgent&homeSnapshot=${first.connectionSummary.snapshot}`]) {
      const response = await get(`/products?${suffix}`); expect(response.status).toBe(400); expect(await response.json()).toMatchObject({ code: "INVALID_CURSOR" });
    }
    expect((await body("/products?q=%25")).items).toEqual([]);
  });
  it("home snapshot의 카탈로그·구성·순서를 지키면서 표시 기간은 현재 요청으로 읽는다", async () => {
    const home = await body("/products?homeFilter=urgent&sort=registered&limit=1");
    const token = home.homeSelection.snapshot;
    const before = await body(`/products?homeFilter=today_dispatch&homeSnapshot=${token}&sort=registered&limit=100`);
    const firstId = before.items[0]!.id, oldName = before.items[0]!.name;
    await pg.setup.query("UPDATE products SET name='변경된 현재 이름' WHERE id=$1", [firstId]);
    await pg.setup.query("INSERT INTO products(seller_id,name) VALUES($1,'나중에 생긴 상품')", [owner.sellerId]);
    const after = await body(`/products?homeFilter=today_dispatch&homeSnapshot=${token}&sort=registered&limit=100&from=2025-01-01T00:00:00Z&to=2025-02-01T00:00:00Z`);
    expect(after.items.map(p => p.id)).toEqual(before.items.map(p => p.id));
    expect(after.items.find(p => p.id === firstId)!.name).toBe(oldName);
    expect(after.items[0]!.revenue.period.from).toBe("2025-01-01T00:00:00.000Z");
    expect(after.items[0]!.revenue.salesAmount).toEqual({ amount: 0, currency: "KRW" });
    expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshot_products WHERE snapshot_id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1)", [token])).rows[0].n).toBe(125);
  });
  it("저장 지문을 현재 요청 대신 쓸 수 없고 앱은 token 지문을 SELECT할 수 없다", async () => {
    const first = await body("/products?q=가&limit=1");
    const cursor = first.nextCursor;
    const stored = (await pg.setup.query("SELECT encode(request_digest,'hex') digest FROM read_snapshot_tokens WHERE id=$1", [cursor])).rows[0].digest;
    const substituted = await get(`/products?q=${stored}&cursor=${cursor}`); expect(substituted.status).toBe(400);
    expect(await substituted.json()).toMatchObject({ code: "INVALID_CURSOR" });
    const injected = await get(`/products?q=가&cursor=${cursor}&request_digest=${stored}`); expect(injected.status).toBe(400);
    const client = await pg.pool.connect();
    try {
      await client.query("BEGIN"); await client.query("SET LOCAL ROLE sellerorder_app");
      await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
      await expect(client.query("SELECT request_digest,scope_digest FROM read_snapshot_tokens WHERE id=$1", [cursor])).rejects.toMatchObject({ code: "42501" });
    } finally { await client.query("ROLLBACK"); client.release(); }
    const serialized = JSON.stringify(first); expect(serialized).not.toContain(stored); expect(serialized).not.toContain("request_fingerprint");
  });
  it("다른 판매자가 원 token을 재사용할 수 없다", async () => {
    const first = await body("/products?limit=1"), other = await pg.owner("다른 snapshot 판매자");
    await seedReadProvider(pg, other, 3);
    const response = await get(`/products?cursor=${first.nextCursor}`, other.token); expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_CURSOR" });
  });
  it("현재 활성 범위가 바뀌면 이미 발급한 cursor를 차단한다", async () => {
    const first = await body("/products?limit=1");
    await pg.setup.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=$1", [data.productIds.at(-1)]);
    const response = await get(`/products?cursor=${first.nextCursor}`); expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_CURSOR" });
  });
  it("현재 가림 경계가 바뀌면 이전 snapshot을 재사용하지 않는다", async () => {
    const first = await body("/products?limit=1");
    const item = (await pg.setup.query("SELECT id FROM order_items WHERE sale_option_id=$1 LIMIT 1", [data.optionIds[0]])).rows[0].id;
    await pg.setup.query("INSERT INTO order_recipients(seller_id,order_item_id,privacy_state,masked_at) VALUES($1,$2,'가림',clock_timestamp())", [owner.sellerId, item]);
    const response = await get(`/products?cursor=${first.nextCursor}`); expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_CURSOR" });
  });
  it("coverage의 현재 모집단이 바뀌면 예전 전체 수와 새 부분 자료를 섞지 않는다", async () => {
    const first = await body("/products?limit=1");
    const source = randomUUID();
    await pg.setup.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'toss','미수집 원천 추가')", [source, owner.sellerId]);
    await pg.setup.query("INSERT INTO channel_connections(seller_id,sales_source_id,provider,external_account_id,credential_generation,state) VALUES($1,$2,'toss',$3,1,'미연결')", [owner.sellerId, source, randomUUID()]);
    const response = await get(`/products?cursor=${first.nextCursor}`); expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_CURSOR" });
  });
});
