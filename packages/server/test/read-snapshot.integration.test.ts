import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { fixture } from "./pg-fixture.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import type { S } from "../src/read-model.ts";
import { ReadProvider } from "../src/read-provider.ts";
import { readQuery, kstPeriod } from "../src/read-request.ts";
import { OwnerSessions, ownerCredential } from "../src/auth.ts";
import { inTenant } from "../src/transaction.ts";
import { storedRevenue } from "../src/read-model.ts";
import { sql } from "kysely";

let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let owner: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
let data: Awaited<ReturnType<typeof seedReadProvider>>;
let rejectedRoots: string[] = [], rejectedCode: string | undefined, rejectedConstraint: string | undefined;
beforeAll(async () => {
  pg = await fixture(); owner = await pg.owner("snapshot 합성 판매자"); data = await seedReadProvider(pg, owner, 125);
  await seedTodayDispatch(pg, owner, data);
  http = await readProviderHttp(pg, new ReadProvider(), async (request, api) => {
    if (new URL(request.url).pathname === "/v1/invalid-detail-probe") return api.read(request, "listProducts", async context => {
      const product = await context.tx.selectFrom("products").select("name").executeTakeFirstOrThrow();
      await sql`select set_config('test.private_error',${JSON.stringify({ product: product.name, revenue: { unknown_amount_count: 2 } })},true)`.execute(context.tx);
      // A native PostgreSQL fault with real seeded payload; no Response/Error mock.
      await sql`DO $$ BEGIN RAISE EXCEPTION USING ERRCODE='23502',MESSAGE=current_setting('test.private_error'),DETAIL=current_setting('test.private_error'); END $$`.execute(context.tx);
    });
    if (new URL(request.url).pathname !== "/v1/invalid-count-probe") return undefined;
    return api.read(request, "listProducts", async (context, query) => {
      const { facts } = await api.reads.current(context), connection = await api.reads.snapshots.connectionRows(context, facts);
      const root = await api.reads.snapshots.createRoot(context, facts, "products", connection.token);
      rejectedRoots = [root.id, connection.root.id];
      await api.reads.source.workRevenue(context, facts);
      const product = facts.products[0]!, period = kstPeriod(root.as_of.toISOString());
      const display = (await api.reads.source.revenue(context, facts, period, [product.id])).get(product.id)!;
      try {
        await context.tx.insertInto("read_snapshot_product_list_items").values({ seller_id: owner.sellerId, snapshot_id: root.id, product_id: product.id,
          product_name: product.name, normalized_name: product.name.normalize("NFC").toLowerCase(), registered_position: "1", urgent_position: "1", work_position: "1",
          todo_count: "-1", urgent_count: "0", work_revenue: storedRevenue(product.workRevenue!), display_revenue: storedRevenue(display) }).execute();
      } catch (error) {
        const e = error as { code: string; constraint?: string }; rejectedCode = e.code; rejectedConstraint = e.constraint; throw error;
      }
      await api.reads.snapshots.coverage(context, root, "products", facts.coverage.products); await api.reads.snapshots.coverage(context, root, "sales", facts.coverage.sales);
      const token = await api.reads.snapshots.namespace(context, root, query), selection = { root, token, period, sort: query.sort ?? "urgent_first" as const, after: 0 };
      const cursor = await api.reads.snapshots.cursor(context, selection, query, 0);
      return api.reads.listProducts(context, { ...query, cursor });
    });
  });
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
    const positions = (await pg.setup.query("SELECT count(*)::int n,min(registered_position)::int first,max(registered_position)::int last,count(DISTINCT registered_position)::int distinct_count FROM read_snapshot_product_list_items WHERE snapshot_id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1)", [first.nextCursor])).rows[0];
    expect(positions).toEqual({ n: 125, first: 1, last: 125, distinct_count: 125 });
  });
  it("일반 cursor는 페이지 사이 주문·확인 취소·긴급 예외가 바뀌어도 최초 표시 집계와 두 할 일 수를 유지한다", async () => {
    const first = await body("/products?sort=registered&limit=1");
    const work = await body("/products?sort=work_priority&limit=1");
    const previousWork = await body(`/products?sort=work_priority&limit=100&cursor=${work.nextCursor}`);
    const path = `/products?sort=registered&limit=1&cursor=${first.nextCursor}`;
    const before = await body(path), id = before.items[0]!.id;
    const target = (await pg.setup.query("SELECT i.id,i.order_id FROM order_items i JOIN sale_options o ON o.id=i.sale_option_id WHERE o.product_id=$1 ORDER BY i.id LIMIT 1", [id])).rows[0];
    expect(before.items[0]!.todoCount).toBe(0); expect(before.items[0]!.urgentCount).toBe(0);
    await pg.setup.query(`WITH confirmation AS (SELECT clock_timestamp() AS at)
      UPDATE orders SET paid_at=confirmation.at,seller_confirmed_at=confirmation.at,payment_confirmed_by=$2
      FROM confirmation WHERE id=$1`, [target.order_id, owner.userId]);
    const e = (await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,immediate_action,state) VALUES($1,'template_required_missing','order_item',$2,'발주',true,'열림') RETURNING id", [owner.sellerId, target.id])).rows[0].id;
    await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) VALUES($1,$2,$3)", [owner.sellerId, e, target.id]);
    const changed = await body(path);
    expect(changed.asOf).toBe(first.asOf); expect(changed.items[0]!.revenue).toEqual(before.items[0]!.revenue);
    expect(changed.items[0]!.todoCount).toBe(0); expect(changed.items[0]!.urgentCount).toBe(0);
    const fresh = await body(`/products?q=${encodeURIComponent(before.items[0]!.name)}`);
    expect(fresh.items[0]!.revenue.unknownAmountCount).toBe(1); expect(fresh.items[0]!.todoCount).toBe(1); expect(fresh.items[0]!.urgentCount).toBe(1);
    const oldWork = await body(`/products?sort=work_priority&limit=100&cursor=${work.nextCursor}`);
    expect(oldWork.items).toEqual(previousWork.items); expect(oldWork.asOf).toBe(work.asOf);
    expect((await body("/products?sort=work_priority&limit=1")).items[0]!.id).toBe(id);
    await pg.setup.query("UPDATE order_items SET cancel_confirmed_at=clock_timestamp() WHERE id=$1", [target.id]);
    const canceled = await body(path); expect(canceled.items[0]!.revenue).toEqual(before.items[0]!.revenue); expect(canceled.asOf).toBe(first.asOf);
  });
  it("리터럴 검색·정규화 q·cursor 범위와 token 이름 공간을 검사한다", async () => {
    const first = await body("/products?q=%20가%20&limit=1");
    expect(first.items).toHaveLength(1);
    const next = await get(`/products?q=가&cursor=${first.nextCursor}&limit=100`); expect(next.status).toBe(200);
    const period = first.items[0]!.revenue.period;
    expect((await get(`/products?q=가&cursor=${first.nextCursor}&from=${period.from}&to=${period.to}&sort=urgent_first`)).status).toBe(200);
    for (const suffix of [`q=다름&cursor=${first.nextCursor}`, `cursor=${first.nextCursor}`, `q=가&cursor=${first.nextCursor}&sort=registered`,
      `q=가&cursor=${first.nextCursor}&salesChannel=바뀐판매처`, `q=가&cursor=${first.nextCursor}&groupBy=product`,
      `q=가&cursor=${first.nextCursor}&from=2020-01-01T00:00:00Z&to=2020-02-01T00:00:00Z`,
      `q=가&cursor=${first.nextCursor}&homeFilter=urgent`, `cursor=${randomUUID()}`, `homeFilter=urgent&homeSnapshot=${first.connectionSummary.snapshot}`]) {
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
  it("R168은 같은 listProducts operation의 양방향 root 교환을 payload 조회 전에400으로 거부한다", async () => {
    async function crossCursor(productsRoot: boolean) {
      return pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
        const request = new Request(`https://seller.invalid/products?sort=registered${productsRoot ? "&homeFilter=today_dispatch" : ""}`, { headers: { cookie: `so_session=${owner.token}` } });
        const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(request));
        return inTenant(tx, principal.sellerId, principal.actor, async context => {
          const { facts } = await http.api.reads.current(context), query = readQuery(request, "listProducts");
          const created = productsRoot ? await http.api.reads.snapshots.newProducts(context, facts, query) : await http.api.reads.snapshots.newHome(context, facts);
          const selection = { ...created, period: kstPeriod(created.root.as_of.toISOString()), sort: "registered" as const, after: 0 };
          return http.api.reads.snapshots.cursor(context, selection, query, 0);
        });
      });
    }
    const homeAsNormal = await crossCursor(false), productsAsHome = await crossCursor(true);
    for (const path of [`/products?sort=registered&cursor=${homeAsNormal}`, `/products?homeFilter=today_dispatch&sort=registered&cursor=${productsAsHome}`]) {
      const response = await get(path); expect(response.status).toBe(400); expect(await response.json()).toMatchObject({ code: "INVALID_CURSOR" });
    }
  });
  it("R168의 실제 count CHECK23514를 안전하게 매핑하고 상품명/집계 행을 HTTP와 로그에 복사하지 않는다", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await get("/invalid-count-probe"); expect(response.status).toBe(503);
      expect(rejectedCode).toBe("23514"); expect(rejectedConstraint).toBe("read_snapshot_product_list_items_todo_count_check");
      expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshots WHERE id=ANY($1::uuid[])", [rejectedRoots])).rows[0].n).toBe(0);
      const text = await response.text(); expect(JSON.parse(text)).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
      for (const output of [text, JSON.stringify(errors.mock.calls)]) {
        expect(output).not.toContain("가 합성"); expect(output).not.toContain("변경된 현재 이름"); expect(output).not.toContain("sales_amount"); expect(output).not.toContain("Failing row");
      }
      expect(errors).toHaveBeenCalledTimes(1);
      const detailed = await get("/invalid-detail-probe"); expect(detailed.status).toBe(503);
      expect(await detailed.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
      expect(JSON.stringify(errors.mock.calls)).not.toContain("unknown_amount_count");
      expect(JSON.stringify(errors.mock.calls)).not.toContain("가 합성"); expect(JSON.stringify(errors.mock.calls)).not.toContain("변경된 현재 이름");
      expect(errors).toHaveBeenCalledTimes(2);
    } finally { errors.mockRestore(); }
  });
  it("부분·미수집 SCR 요약을 가진 일반/홈 root는 확인된0 대신 기존503을 반환한다", async () => {
    for (const state of ["partial", "uncollected"] as const) for (const products of [true, false]) {
      const queryString = products ? "q=없는상품&sort=registered" : "homeFilter=urgent&sort=registered";
      const token = await pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
        const request = new Request(`https://seller.invalid/products?${queryString}`, { headers: { cookie: `so_session=${owner.token}` } });
        const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(request));
        return inTenant(tx, principal.sellerId, principal.actor, async context => {
          const reads = http.api.reads, { facts } = await reads.current(context), query = readQuery(request, "listProducts");
          const scr = await reads.snapshots.createRoot(context, facts, "connection_rows");
          await reads.snapshots.coverage(context, scr, "connection_rows", { state, asOf: state === "uncollected" ? null : facts.asOf, stale: true });
          const scrToken = await reads.snapshots.namespace(context, scr), period = kstPeriod(facts.asOf);
          const root = await reads.snapshots.createRoot(context, facts, products ? "products" : "home", scrToken, period);
          await reads.snapshots.coverage(context, root, "products", facts.coverage.products);
          if (products) await reads.snapshots.coverage(context, root, "sales", facts.coverage.sales);
          else { await reads.snapshots.coverage(context, root, "tasks", facts.coverage.tasks); await reads.snapshots.coverage(context, root, "dispatches", facts.coverage.dispatches); }
          const namespace = await reads.snapshots.namespace(context, root, query);
          return products ? reads.snapshots.cursor(context, { root, token: namespace, period, sort: "registered", after: 0 }, query, 0) : namespace;
        });
      });
      const response = await get(`/products?${queryString}&${products ? "cursor" : "homeSnapshot"}=${token}`);
      expect(response.status).toBe(503); expect(await response.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
    }
  });
  it("현재 활성 범위가 바뀌면 이미 발급한 cursor를 차단한다", async () => {
    const first = await body("/products?limit=1");
    await pg.setup.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=$1", [data.productIds.at(-1)]);
    const response = await get(`/products?cursor=${first.nextCursor}`); expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_CURSOR" });
  });
  it("다른 주문의 가림·파기 뒤에도 이전 상품 cursor의 페이지를 유지한다", async () => {
    const item = (await pg.setup.query("SELECT id FROM order_items i WHERE sale_option_id=$1 AND NOT EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.order_item_id=i.id) LIMIT 1", [data.optionIds[0]])).rows[0].id;
    // 주문보다 일찍 끝난 이행은 저장되지 않는다(DB.md §29.5). 가림만 시험하도록 주문한 때를 snapshot보다 먼저 옮긴다.
    await pg.setup.query("UPDATE orders SET ordered_at='2025-01-01T00:00:00Z' WHERE id=(SELECT order_id FROM order_items WHERE id=$1)", [item]);
    // 연결되지 않은 주문은 발주보류가 될 수 없다(DB.md §34.3). 같은 상품의 연결을 가리키게 한다.
    expect((await pg.setup.query("UPDATE order_items i SET listing_id=r.listing_id,mapping_rule_id=r.id FROM mapping_rules r WHERE i.id=$1 AND r.seller_id=i.seller_id AND r.sale_option_id=i.sale_option_id AND r.retired_at IS NULL", [item])).rowCount).toBe(1);
    const first = await body("/products?limit=1");
    const path = `/products?limit=1&cursor=${first.nextCursor}`, before = await body(path);
    // Reuse the retention suite's original terminal-event path; do not forge mask_due_at.
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
      await pg.setup.query("INSERT INTO order_recipients(seller_id,order_item_id,privacy_state) VALUES($1,$2,'보관')", [owner.sellerId, item]);
      const run = (await pg.setup.query("INSERT INTO fulfillment_runs(seller_id,order_item_id,kind,state,option_snapshot,components_snapshot) VALUES($1,$2,'primary','신규','{}','[]') RETURNING id", [owner.sellerId, item])).rows[0].id;
      for (const [version, transition, from, to] of [[1,"TRN-ORD-04","신규","발주보류"],[2,"TRN-ORD-07","발주보류","이행중단"]] as const) {
        await pg.setup.query("UPDATE fulfillment_runs SET state=$1,version=$2 WHERE id=$3", [to, version, run]);
        await pg.setup.query("INSERT INTO state_events(seller_id,domain,fulfillment_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version,terminal_time_source) VALUES($1,'fulfillment',$2,$3,$4,$5,'system','2025-01-01T00:00:00Z','격리 가림 원 사건',$6,$7,$8)", [owner.sellerId, run, transition, from, to, randomUUID(), version, version === 2 ? "channel" : null]);
      }
      await pg.setup.query("UPDATE fulfillment_runs SET stopped_at='2025-01-01T00:00:00Z' WHERE id=$1", [run]);
      await pg.setup.query("SELECT so_purge_pii('order_item',$1)", [item]);
      await pg.setup.query("COMMIT");
    } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
    const after = await body(path);
    expect({ ...after, nextCursor: !!after.nextCursor }).toEqual({ ...before, nextCursor: !!before.nextCursor });
  });
  it("coverage의 현재 모집단이 바뀌면 예전 전체 수와 새 부분 자료를 섞지 않는다", async () => {
    const first = await body("/products?limit=1");
    const source = randomUUID();
    await pg.setup.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'toss','미수집 원천 추가')", [source, owner.sellerId]);
    await pg.setup.query("INSERT INTO channel_connections(seller_id,sales_source_id,provider,external_account_id,credential_generation,state) VALUES($1,$2,'toss',$3,1,'미연결')", [owner.sellerId, source, randomUUID()]);
    const response = await get(`/products?cursor=${first.nextCursor}`); expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_CURSOR" });
  });
  it("기존 상품 cursor도 현재 세션이 회수되면 매 호출 인증에서 차단한다", async () => {
    const first = await body("/products?limit=1");
    await pg.setup.query("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", [owner.sessionId]);
    const response = await get(`/products?cursor=${first.nextCursor}`); expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "UNAUTHENTICATED" });
  });
});
