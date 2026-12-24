import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "kysely";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { fixture } from "./pg-fixture.ts";
import { OwnerSessions, ownerCredential } from "../src/auth.ts";
import { inTenant } from "../src/transaction.ts";
import { ReadSourceRepository } from "../src/read-source.ts";
import { DashboardReader } from "../src/read-dashboard.ts";
import { kstPeriod } from "../src/read-request.ts";
import { seedReadProvider } from "./fixtures/read-provider.ts";
import { OwnerApi } from "../src/owner-api.ts";
import { routeWebApi } from "../src/routing.ts";
import { HomeReadRepository } from "../src/read-home.ts";
import { orderedProducts } from "../src/read-model.ts";

let pg: Awaited<ReturnType<typeof fixture>>, owner: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
let product: string, option: string, sourceId: string;
let server: Server, base: string;
let injectedFailures = 0, injectedCode: "40001" | "40P01" = "40001";
const readAttempts: string[] = [];
beforeAll(async () => {
  pg = await fixture(); owner = await pg.owner("조회 합성 판매자");
  const seed = await seedReadProvider(pg, owner);
  product = seed.productIds[0]!; option = seed.optionIds[0]!; sourceId = seed.sourceId;
  const api = new OwnerApi(pg.db, new OwnerSessions(pg.manifestDigest));
  server = createServer((incoming, outgoing) => { void (async () => {
    const request = new Request(`${base}${incoming.url}`, { method: incoming.method, headers: incoming.headers as Record<string, string> });
    const response = incoming.url === "/v1/read-retry-fixture" ? await api.read(request, "getDashboard", async (context, query) => {
      readAttempts.push((await sql<{ xid: string }>`select pg_current_xact_id()::text xid`.execute(context.tx)).rows[0]!.xid);
      if (injectedFailures-- > 0) await sql.raw(injectedCode === "40001"
        ? "DO $$ BEGIN RAISE EXCEPTION '합성 비공개 원천' USING ERRCODE='40001'; END $$"
        : "DO $$ BEGIN RAISE EXCEPTION '합성 비공개 원천' USING ERRCODE='40P01'; END $$").execute(context.tx);
      return api.reads.dashboard.get(context, query);
    }) : await routeWebApi(request, () => api);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(await response.text());
  })(); });
  server.listen(0, "127.0.0.1"); await once(server, "listening"); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { if (server) await new Promise<void>(resolve => server.close(() => resolve())); await pg?.close(); });
async function read<T>(work: Parameters<typeof inTenant<T>>[3]): Promise<T> {
  return pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
    const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(new Request("https://seller.invalid/v1/products", { headers: { cookie: `so_session=${owner.token}` } })));
    return inTenant(tx, principal.sellerId, principal.actor, work);
  });
}
async function seed(work: () => Promise<void>) {
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    await work(); await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}
const get = (path: string, cookie = `so_session=${owner.token}`) => fetch(`${base}/v1${path}`, { headers: { cookie } });
describe("T277-88 실제 PG17 조회 원천", () => {
  it("정상 인증과 RLS에서 Q01과 미승인 금액 원천을 구분한다", async () => {
    await read(async context => {
      const repository = new ReadSourceRepository(), facts = await repository.load(context);
      expect(facts.products.map(p => p.id)).toEqual([product]);
      const value = (await repository.revenue(context, facts, kstPeriod(facts.asOf))).get(product)!;
      expect(value).toMatchObject({ salesAmount: null, supplyCostAmount: null, salesLessSupplyCost: null, unknownAmountCount: 2 });
      expect(facts.coverage.sales).toMatchObject({ state: "complete", stale: false });
      expect((await sql<{ role: string }>`select current_user role`.execute(context.tx)).rows[0]!.role).toBe("sellerorder_app");
    });
  });
  it("실제 대시보드 빈 예외/차수를 확인된0으로 반환한다", async () => {
    const response = await read(context => new DashboardReader().get(context, { operation: "getDashboard", limit: 50 }));
    expect(response.counts!.urgent.value).toBe(0);
    expect(response.revenue.salesAmount).toBeNull();
    expect(response.preparation.activeProductCount).toBe(1);
  });
  it("정상 OwnerApi·routeWebApi의 실제 HTTP에서 대시보드와401/400을 검증한다", async () => {
    const ok = await get("/dashboard"); expect(ok.status).toBe(200); expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(await ok.json()).toMatchObject({ preparation: { activeProductCount: 1 }, counts: { urgent: { state: "known", value: 0 } }, revenue: { salesAmount: null, unknownAmountCount: 2 } });
    expect((await get("/dashboard", "")).status).toBe(401);
    expect((await get("/dashboard?from=2026-12-01T00:00:00Z")).status).toBe(400);
  });
  it("Q03가 source·두 ID 영역·빈 옵션·원문 NFC 차이를 보존하고 전체 구성원을 먼저 묶는다", async () => {
    await seed(async () => {
      const secondSource = randomUUID();
      await pg.setup.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'manual','같은 표시명도 별도 source')", [secondSource, owner.sellerId]);
      for (const [source, external, name, retired] of [[sourceId, "ABC", "첫 상품명", false], [sourceId, "ABC", "다른 상품명", false], [sourceId, null, "ABC", false],
        [sourceId, null, " ABC", false], [secondSource, "ABC", "첫 상품명", false], [sourceId, null, "가", false], [sourceId, null, "가", false], [sourceId, "ignored", "보관된 판매", true]] as const) {
        await pg.setup.query("INSERT INTO sales_listings(seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state,retired_at) VALUES($1,$2,$3,$4,$5,'','발견됨',case when $6::boolean then clock_timestamp() end)", [owner.sellerId, source, randomUUID(), external, name, retired]);
      }
    });
    await read(async context => {
      const repository = new ReadSourceRepository(), groups = repository.connectionRows(await repository.load(context));
      expect(groups).toHaveLength(6);
      expect(groups.find(g => g.members.length === 2)!.identity).toEqual({ kind: "external_product_id", externalProductId: "ABC", productNameRaw: null, optionText: "" });
      expect(groups.filter(g => g.identity.kind === "product_name").map(g => g.identity.productNameRaw)).toEqual(expect.arrayContaining(["가", "가", " ABC", "ABC"]));
    });
  });
  it("실제 HTTP의 대시보드 예외 ID 수가 최대100개 표시 배열과 홈 처리 줄 수에 의존하지 않는다", async () => {
    const item = (await pg.setup.query("SELECT id FROM order_items WHERE sale_option_id=$1 ORDER BY id LIMIT 1", [option])).rows[0].id;
    await seed(async () => {
      for (let n = 0; n < 107; n++) {
        const e = randomUUID();
        await pg.setup.query("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state) VALUES($1,$2,$3,'order_item',$4,'송장',true,'열림')", [e, owner.sellerId, `합성원인-${n}`, item]);
        await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) VALUES($1,$2,$3)", [owner.sellerId, e, item]);
      }
    });
    const response = await get("/dashboard"); expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.urgentItems).toHaveLength(100);
    expect(body.counts.urgent).toMatchObject({ state: "known", value: 107 });
    expect(body.counts.otherTodos.value).toBe(0);
    expect(body.exceptionGroups).toEqual([{ category: "송장", count: 107, urgentCount: 107, earliestDueAt: null }]);
  });
  it("다른 seller·미수집 원천·매 호출의 현재 세션 회수 경계를 실제 HTTP에서 재검사한다", async () => {
    const other = await pg.owner("미수집 합성 판매자"), cookie = `so_session=${other.token}`;
    const first = await get("/dashboard", cookie); expect(first.status).toBe(200);
    const body = await first.json();
    expect(body.preparation.activeProductCount).toBe(0);
    expect(body.counts.urgent).toEqual({ value: null, state: "uncollected", asOf: null, stale: true });
    expect(body.revenue.salesAmount).toBeNull();
    expect(body.urgentItems).toEqual([]);
    expect(JSON.stringify(body)).not.toContain(owner.sellerId);
    await pg.setup.query("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", [other.sessionId]);
    const revoked = await get("/dashboard", cookie); expect(revoked.status).toBe(401);
    expect(await revoked.json()).toMatchObject({ code: "UNAUTHENTICATED" });
  });
  it("실제 PostgreSQL40001은 전체 읽기를 새 transaction에서 최대3회 시도한다", async () => {
    injectedFailures = 2; injectedCode = "40001"; readAttempts.length = 0;
    const response = await get("/read-retry-fixture"); expect(response.status).toBe(200);
    expect(readAttempts).toHaveLength(3); expect(new Set(readAttempts).size).toBe(3);
  });
  it("실제 PostgreSQL40P01의3회 소진은 부분 응답 없이503으로 끝내고 DB 메시지를 숨긴다", async () => {
    injectedFailures = 10; injectedCode = "40P01"; readAttempts.length = 0;
    const response = await get("/read-retry-fixture"); expect(response.status).toBe(503);
    expect(readAttempts).toHaveLength(3); expect(new Set(readAttempts).size).toBe(3);
    const text = await response.text(); expect(text).not.toContain("합성 비공개 원천"); expect(JSON.parse(text)).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
    injectedFailures = 0;
  });
  it("R144의 typed 상품주문 대상에서 두 예외 근거를 같은 처리 줄로 합치고 다른 주문은 분리한다", async () => {
    const other = await pg.owner("typed 홈 합성 판매자"), data = await seedReadProvider(pg, other);
    const items = (await pg.setup.query("SELECT id FROM order_items WHERE sale_option_id=$1 ORDER BY id", [data.optionIds[0]])).rows.map(r => r.id as string);
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
      await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [other.sellerId, other.userId]);
      const run = randomUUID();
      await pg.setup.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,option_snapshot,components_snapshot,state) VALUES($1,$2,$3,'primary','{}','[]','신규')", [run, other.sellerId, items[0]]);
      for (const [domain, cause, target, immediate] of [["order_item", items[0], items[0], false], ["fulfillment", run, items[0], true], ["order_item", items[1], items[1], false]] as const) {
        const id = randomUUID();
        await pg.setup.query("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,due_at,state) VALUES($1,$2,'template_required_missing',$3,$4,'발주',$5,CASE WHEN $5 THEN clock_timestamp() ELSE NULL END,'열림')", [id, other.sellerId, domain, cause, immediate]);
        await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) VALUES($1,$2,$3)", [other.sellerId, id, target]);
      }
      await pg.setup.query("COMMIT");
    } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
    await pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
      const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(new Request("https://seller.invalid", { headers: { cookie: `so_session=${other.token}` } })));
      await inTenant(tx, principal.sellerId, principal.actor, async context => {
        const facts = await new ReadSourceRepository().load(context), home = await new HomeReadRepository().load(context, facts);
        expect(facts.exceptions).toHaveLength(3); expect(home.tasks).toHaveLength(2); expect(home.gaps).toEqual([]);
        expect(home.tasks.filter(t => t.urgent)).toHaveLength(1);
        expect(home.tasks.find(t => t.urgent)!.exceptions).toHaveLength(2);
        expect(new Set(home.tasks.flatMap(t => t.products))).toEqual(new Set(data.productIds));
      });
    });
  });
  it("등록 순서에서 PostgreSQL 마이크로초를 Date 밀리초로 잘라 UUID 동률로 바꾸지 않는다", async () => {
    const early = "aaaaaaaa-0000-4000-8000-000000000001", late = "11111111-0000-4000-8000-000000000002";
    await seed(async () => {
      await pg.setup.query("INSERT INTO products(id,seller_id,name,created_at) VALUES($1,$2,'정밀도 앞','2026-12-18T00:00:00.000001Z'),($3,$2,'정밀도 뒤','2026-12-18T00:00:00.000002Z')", [early, owner.sellerId, late]);
    });
    await read(async context => {
      const facts = await new ReadSourceRepository().load(context);
      expect(orderedProducts(facts.products.filter(p => p.name.startsWith("정밀도")), "registered").map(p => p.id)).toEqual([early, late]);
    });
  });
});
