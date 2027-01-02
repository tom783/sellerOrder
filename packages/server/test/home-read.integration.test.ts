import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { seedCollectionDelay, advanceHomeConnection } from "./fixtures/home-read.ts";
import { homeValues } from "./fixtures/home-values.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { expectMenuSummary } from "./fixtures/home-menu-summary.ts";
import type { S } from "../src/read-model.ts";
import { liveHomeTaskCheckRows } from "../src/home-menu-source.ts";
import { ReadProvider } from "../src/read-provider.ts";
import { storableHomeTasks } from "../src/home-task-summary.ts";
import { readQuery, type ReadQuery } from "../src/read-request.ts";
import { OwnerSessions, ownerCredential } from "../src/auth.ts";
import { inTenant } from "../src/transaction.ts";
import { homeSummarySchema, homeTaskPageSchema, homeTaskRowPageSchema, homeDispatchPageSchema, homeProductSalesPageSchema } from "../../../apps/web/app/_shell/home-api.ts";
import { columns, publish } from "../../db/scripts/supplier-template-test.ts";

let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let owner: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>, data: Awaited<ReturnType<typeof seedReadProvider>>;
let batch: string, item: string;
const contract = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const validator = new Ajv2020({ strict: false, allErrors: true, coerceTypes: false, useDefaults: false, removeAdditional: false });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(validator);
validator.addSchema({ ...contract, $id: "https://sellerorder.invalid/home-http", $schema: "https://json-schema.org/draft/2020-12/schema" });
beforeAll(async () => {
  pg = await fixture(); owner = await pg.owner("홈 실제 조회 판매자"); data = await seedReadProvider(pg, owner, 125);
  ({ batch } = await seedTodayDispatch(pg, owner, data));
  item = (await pg.setup.query("SELECT i.id FROM order_items i JOIN po_lines l ON l.order_item_id=i.id WHERE i.sale_option_id=$1 LIMIT 1", [data.optionIds[0]])).rows[0].id;
  const run = (await pg.setup.query("SELECT id FROM fulfillment_runs WHERE order_item_id=$1", [item])).rows[0].id;
  // Multiple missing cells/evidence are one processing action on the same order item.
  for (const [domain, id, urgent] of [["order_item", item, true], ["fulfillment", run, false]] as const) await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,immediate_action,due_at,state) VALUES($1,'template_required_missing',$2,$3,'발주',$4,CASE WHEN $4 THEN clock_timestamp() ELSE NULL END,'열림')", [owner.sellerId, domain, id, urgent]);
  await pg.setup.query("INSERT INTO sales_listings(seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) VALUES($1,$2,'home-unlinked','external-home','연결 전 합성 판매','','발견됨')", [owner.sellerId, data.sourceId]);
  http = await readProviderHttp(pg);
});
afterAll(async () => { await http?.close(); await pg?.close(); });
const get = (path: string, token = owner.token) => http.get(path, token);
async function body<T>(path: string, token = owner.token): Promise<T> { const r = await get(path, token); expect(r.status, await r.clone().text()).toBe(200); return r.json(); }
const summary = (token?: string) => body<S["HomeSummary"]>(`/home/summary${token ? `?homeSnapshot=${token}` : ""}`);
// 주문별 다음 발주의 조회 시각은 할 일 스냅샷과 별도다(DB.md §30.7).
const itemsWithoutDetailAsOf = (items: readonly S["HomeTask"][]) => items.map(task => {
  const nextDispatch = task.detail?.nextDispatch;
  return nextDispatch ? { ...task, detail: { ...task.detail, nextDispatch: { ...nextDispatch, asOf: undefined } } } : task;
});
// Only a synthetic privileged clock seed moves expiry; the runtime guard is unchanged.
async function expire(token: string, seconds: number) {
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("ALTER TABLE read_snapshots DISABLE TRIGGER read_snapshot_guard");
    await pg.setup.query("ALTER TABLE read_snapshot_tokens DISABLE TRIGGER read_snapshot_guard");
    await pg.setup.query("WITH t AS MATERIALIZED(SELECT clock_timestamp()+$2*interval '1 second' expiry) UPDATE read_snapshots SET as_of=t.expiry-interval '900 seconds',expires_at=t.expiry,forget_at=t.expiry+interval '86400 seconds' FROM t WHERE id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1)", [token, seconds]);
    await pg.setup.query("UPDATE read_snapshot_tokens t SET expires_at=s.expires_at,forget_at=s.forget_at FROM read_snapshots s WHERE t.snapshot_id=s.id AND s.id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1)", [token]);
    await pg.setup.query("ALTER TABLE read_snapshots ENABLE TRIGGER read_snapshot_guard");
    await pg.setup.query("ALTER TABLE read_snapshot_tokens ENABLE TRIGGER read_snapshot_guard");
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}

async function seedExceptionSnapshotCase() {
  const isolated = await pg.owner(`페이지 간 예외 해결 판매자 ${randomUUID()}`);
  const seeded = await seedReadProvider(pg, isolated, 2);
  const orderItems: { id: string }[] = (await pg.setup.query("SELECT id FROM order_items WHERE seller_id=$1 ORDER BY id", [isolated.sellerId])).rows;
  expect(orderItems).toHaveLength(2);
  await pg.setup.query("UPDATE order_items SET sale_option_id=$2 WHERE id=$1", [orderItems[1]!.id, seeded.optionIds[1]]);
  for (const item of orderItems) await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,immediate_action,state) VALUES($1,'template_required_missing','order_item',$2,'발주',false,'열림')", [isolated.sellerId, item.id]);
  return isolated;
}

async function changeSnapshotException(sellerId: string, userId: string, taskId: string, transition: "in_progress" | "resolve", salesName?: string) {
  const ids: { exception_id: string }[] = (await pg.setup.query("SELECT unnest(exception_ids) AS exception_id FROM read_snapshot_tasks WHERE seller_id=$1 AND id=$2", [sellerId, taskId])).rows;
  expect(ids).toHaveLength(1);
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [sellerId, userId]);
    const rule = transition === "in_progress" ? { from: "열림", to: "담당중", id: "TRN-EXC-01" } : { from: "담당중", to: "해결됨", id: "TRN-EXC-02" };
    const updated = await pg.setup.query("UPDATE exceptions SET state=$2,resolved_at=CASE WHEN $2='해결됨' THEN clock_timestamp() ELSE NULL END,due_at=clock_timestamp()-interval '1 day',version=version+1 WHERE id=$1 AND state=$3 RETURNING version", [ids[0]!.exception_id, rule.to, rule.from]);
    expect(updated.rowCount).toBe(1);
    await pg.setup.query("INSERT INTO state_events(seller_id,domain,exception_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,'exception',$2,$3,$4,$5,$6,'system',clock_timestamp(),'합성',gen_random_uuid())", [sellerId, ids[0]!.exception_id, rule.id, rule.from, rule.to, updated.rows[0].version]);
    if (salesName) await pg.setup.query("UPDATE sales_sources SET label=$2 WHERE seller_id=$1 AND retired_at IS NULL", [sellerId, salesName]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}

describe("T277-87 정상 인증 HTTP·격리 PG17 홈 조회", () => {
  it("일곱 HTTP 작업만 스냅숏 예외를 쓰고 이어 읽기는 REPEATABLE READ를 유지한다", async () => {
    const read = http.api.read.bind(http.api);
    const observed = new Map<string, [string, string]>();
    const authenticate = vi.spyOn(http.api.sessions, "authenticate");
    const audit = vi.spyOn(http.api, "read").mockImplementation((request, operation, work) => read(request, operation, async (context, query) => {
      const response = await work(context, query);
      const { rows } = await sql<{ name: string }>`
        select relname as name from pg_stat_xact_user_tables where schemaname='public'
          and n_tup_ins+n_tup_upd+n_tup_del>0
      `.execute(context.tx);
      expect(rows.filter(row => !row.name.startsWith("read_snapshot")), operation).toEqual([]);
      const { rows: [settings] } = await sql<{ mode: string; isolation: string }>`select
        current_setting('transaction_read_only') as mode, current_setting('transaction_isolation') as isolation`.execute(context.tx);
      observed.set(query.taskSelection?.kind ?? operation, [settings!.mode, settings!.isolation]);
      return response;
    }));
    try {
      const first = await summary();
      const tasks = await body<S["HomeTaskPage"]>(`/home/tasks?homeSnapshot=${first.snapshot}&limit=1`);
      expect(tasks.nextCursor).toBeTruthy();
      await body(`/home/tasks?homeSnapshot=${first.snapshot}&limit=1&cursor=${tasks.nextCursor}`);
      const task = tasks.items[0]!;
      for (const selection of [
        { kind: "task_ids", ids: [task.id] },
        { kind: "listing", relation: "unlinked_claim", salesSourceId: data.sourceId,
          listingIdentity: { kind: "external_product_id", externalProductId: "external-home", productNameRaw: null, optionText: "" } },
        { kind: "processing_target", processingAction: "template_input",
          target: { kind: "order_item", id: item, salesSourceId: null, listingIdentity: null } },
      ]) {
        const query = new URLSearchParams({ homeSnapshot: first.snapshot, taskSelection: JSON.stringify(selection) });
        await body(`/home/tasks?${query}`);
      }
      const product = data.productIds[0]!;
      for (const path of [`/home/dispatches?homeSnapshot=${first.snapshot}`,
        `/home/products/${product}/dispatches?homeSnapshot=${first.snapshot}`, "/home/product-sales", "/listing-connection-rows",
        "/products", `/products/${product}`, "/dashboard", "/home/menu-summary"]) await body(path);
      expect(authenticate.mock.calls.map(([, , operation]) => operation)).toEqual([
        "getHomeSummary", "listHomeTasks", "listHomeTasks", "listHomeTasks", "listHomeTasks", "listHomeTasks",
        "listHomeDispatches", "listHomeProductDispatches", "listHomeProductSales", "listListingConnectionRows",
        "listProducts", "getProduct", "getDashboard", "getHomeMenuSummary",
      ]);
      expect(Object.fromEntries(observed)).toEqual({
        getHomeSummary: ["off", "repeatable read"], listHomeTasks: ["off", "repeatable read"],
        task_ids: ["off", "repeatable read"], listing: ["off", "repeatable read"], processing_target: ["off", "repeatable read"],
        listHomeDispatches: ["off", "repeatable read"], listHomeProductDispatches: ["off", "repeatable read"],
        listHomeProductSales: ["off", "repeatable read"], listListingConnectionRows: ["off", "repeatable read"],
        listProducts: ["off", "repeatable read"], getProduct: ["on", "repeatable read"], getDashboard: ["on", "repeatable read"],
        getHomeMenuSummary: ["on", "repeatable read"],
      });
    } finally { audit.mockRestore(); authenticate.mockRestore(); }
  });

  it("메뉴 읽기는 같은 DB 시점의 홈 수를 주고 저장된 스냅숏이나 토큰을 늘리지 않는다", async () => {
    const request = new Request("http://localhost/v1/home/summary", { headers: { cookie: `so_session=${owner.token}` } });
    const reads = new ReadProvider();
    const home = await pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
      const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(request));
      return inTenant(tx, principal.sellerId, principal.actor, async context => {
        const menu = await reads.getHomeMenuSummary(context);
        const summary = await reads.getHomeSummary(context, readQuery(request, "getHomeSummary"));
        expect(summary.urgent.value).toBeGreaterThan(0);
        expect(menu).toEqual({ urgent: summary.urgent, taskCheckState: summary.taskCheckState });
        return summary;
      });
    });
    const stored = async () => (await pg.setup.query(`select
      (select count(*) from read_snapshots where seller_id=$1) as snapshots,
      (select count(*) from read_snapshot_tokens where seller_id=$1) as tokens`, [owner.sellerId])).rows[0];
    const before = await stored();
    await expectMenuSummary(http, owner.token, home);
    expect(await stored()).toEqual(before);
    const another = await pg.owner("메뉴 권한 확인 다른 판매자");
    const empty = await body<S["HomeMenuSummary"]>("/home/menu-summary", another.token);
    expect(empty.urgent.state).toBe("uncollected");
    expect(empty.urgent.value).toBeNull();
    const values = homeValues(pg, another);
    await values.build(() => values.source());
    const checked = await body<S["HomeMenuSummary"]>("/home/menu-summary", another.token);
    expect(checked).toMatchObject({ taskCheckState: "complete", urgent: { state: "known", value: 0, stale: false } });
  });

  it("상품 번호가 있는 201자 연결 줄과 클레임의 원천 칸과 수집 시각은 홈과 메뉴가 같다", async () => {
    const isolated = await pg.owner("상품 번호가 있는 긴 이름");
    const collectedAt = new Date(Date.now() - 3_600_000);
    const values = homeValues(pg, isolated, () => collectedAt);
    const listingName = "긴".repeat(201), externalId = "external-long-listing", optionName = "판매 줄 옵션";
    const source = await values.build(async () => {
      const source = await values.source();
      await values.remote("수집한 판매처");
      const listingId = await values.listing(listingName, "발견됨", undefined, { external_product_id: externalId, option_text_raw: optionName });
      const { item } = await values.order(null, "신규", { item: { listing_id: listingId, name_snapshot: "주문 이름", option_snapshot: "주문 옵션" } });
      const claimId = await values.claim(item, "return", "접수감지");
      await values.exception("claim", claimId, "클레임", null, true);
      return source;
    });
    const home = await body<S["HomeSummary"]>("/home/summary", isolated.token);
    expect(home).toMatchObject({ taskCheckState: "complete", urgent: { value: 1, asOf: collectedAt.toISOString() }, remainingTodos: { value: 1 } });
    await expectMenuSummary(http, isolated.token, home);

    const rows = await pg.setup.query(`select t.relation, t.listing_source_id, t.listing_external_product_id, t.listing_product_name, t.option_name
      from read_snapshot_tasks t join read_snapshot_tokens k on k.snapshot_id=t.snapshot_id
      where k.id=$1 order by t.relation`, [home.snapshot]);
    expect(rows.rows).toEqual(["unlinked_claim", "unlinked_sale"].map(relation => ({
      relation, listing_source_id: source, listing_external_product_id: externalId, listing_product_name: listingName, option_name: optionName,
    })));
    const request = new Request("http://localhost/v1/home/menu-summary", { headers: { cookie: `so_session=${isolated.token}` } });
    const reads = new ReadProvider();
    const live = await pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
      const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(request), "getHomeMenuSummary");
      return inTenant(tx, principal.sellerId, principal.actor, async context => {
        const { facts, home } = await reads.current(context, { includeExcluded: false });
        return liveHomeTaskCheckRows(context, facts, storableHomeTasks(home).tasks);
      });
    });
    expect(live.map(({ relation, listing_source_id, listing_external_product_id, listing_product_name, option_name }) => ({
      relation, listing_source_id, listing_external_product_id, listing_product_name, option_name,
    })).sort((a, b) => a.relation.localeCompare(b.relation))).toEqual(rows.rows);
  });

  it("메뉴 읽기는 세션을 요구하고 본문과 쿼리를 거절한다", async () => {
    const unauthenticated = await fetch(`${http.base}/v1/home/menu-summary`);
    expect(unauthenticated.status).toBe(401);
    const query = await get("/home/menu-summary?limit=1");
    expect(query.status).toBe(400);
    expect(await query.json()).toMatchObject({ code: "BAD_REQUEST" });
    const request = new Request(`${http.base}/v1/home/menu-summary`, { headers: { cookie: `so_session=${owner.token}`, "content-length": "2" } });
    const withBody = await http.api.getHomeMenuSummary(request);
    expect(withBody.status).toBe(400);
    expect(await withBody.json()).toMatchObject({ code: "BAD_REQUEST" });
  });

  it("매칭 요청과 같은 주문에 생긴 클레임은 연결 근거에 합치지 않는다", async () => {
    const isolated = await pg.owner("매칭 클레임 판매자"), seeded = await seedReadProvider(pg, isolated);
    const batch = await seedTodayDispatch(pg, isolated, seeded);
    const item: { id: string; run_id: string } = (await pg.setup.query("SELECT l.order_item_id id,l.fulfillment_id run_id FROM po_lines l WHERE l.batch_id=$1", [batch.batch])).rows[0];
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
      await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [isolated.sellerId, isolated.userId]);
      const listing = (await pg.setup.query("INSERT INTO sales_listings(seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) VALUES($1,$2,'claim-match','claim-match','매칭할 판매','','발견됨') RETURNING id", [isolated.sellerId, seeded.sourceId])).rows[0].id;
      await pg.setup.query("UPDATE order_items SET listing_id=$2,mapping_rule_id=NULL WHERE id=$1", [item.id, listing]);
      const run = (await pg.setup.query("UPDATE fulfillment_runs SET state='매칭필요',version=version+1 WHERE id=$1 RETURNING version", [item.run_id])).rows[0];
      await pg.setup.query("INSERT INTO state_events(seller_id,domain,fulfillment_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,'fulfillment',$2,'TRN-ORD-02','신규','매칭필요',$3,'system',clock_timestamp(),'합성',gen_random_uuid())", [isolated.sellerId, item.run_id, run.version]);
      const claim = (await pg.setup.query("INSERT INTO claims(seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,return_state) VALUES($1,$2,$3,gen_random_uuid()::text,'manual','return','합성',clock_timestamp(),'접수감지') RETURNING id", [isolated.sellerId, item.id, seeded.sourceId])).rows[0].id;
      const exception = (await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,immediate_action,state) VALUES($1,'claim_check','claim',$2,'클레임',false,'열림') RETURNING id", [isolated.sellerId, claim])).rows[0].id;
      await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) VALUES($1,$2,$3)", [isolated.sellerId, exception, item.id]);
      await pg.setup.query("COMMIT");
    } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
    const result = await body<S["HomeTaskPage"]>("/home/tasks", isolated.token);
    expect(result.coverage).toBe("complete");
    expect(result.items.filter(task => task.processingAction === "mapping")).toHaveLength(1);
    expect(result.items.filter(task => task.processingAction === "claim_confirmation")).toMatchObject([{ group: "stock_claim", target: { kind: "claim" } }]);
  });
  it("공급처 품목명과 주문 칸 누락은 각각 옵션별·주문별로 센다", async () => {
    const isolated = await pg.owner("필수 칸 종류 판매자"), seeded = await seedReadProvider(pg, isolated, 3);
    const batch = await seedTodayDispatch(pg, isolated, seeded);
    const lines: { order_item_id: string; sale_option_id: string }[] = (await pg.setup.query("SELECT l.order_item_id,i.sale_option_id FROM po_lines l JOIN order_items i ON i.id=l.order_item_id WHERE l.batch_id=$1", [batch.batch])).rows;
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
      await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [isolated.sellerId, isolated.userId]);
      const specs = columns(); specs[3] = { ...specs[3]!, binding: "recipient_name" };
      const version = await publish(pg.setup, batch.supplier, undefined, specs);
      for (let index = 0; index < 3; index++) {
        const item = lines.find(line => line.sale_option_id === seeded.optionIds[index])!.order_item_id;
        const exclusion = (await pg.setup.query("INSERT INTO po_exclusions(seller_id,batch_id,order_item_id,reason,checked_at) VALUES($1,$2,$3,'양식 필수 칸 비어 있음',clock_timestamp()) RETURNING id", [isolated.sellerId, batch.batch, item])).rows[0].id;
        const exception = (await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,immediate_action,due_at,state) VALUES($1,'template_required_missing','order_item',$2,'발주',false,clock_timestamp()+interval '1 hour','열림') RETURNING id", [isolated.sellerId, item])).rows[0].id;
        await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) VALUES($1,$2,$3)", [isolated.sellerId, exception, item]);
        for (const position of index === 0 ? [1] : index === 1 ? [4] : [1, 4]) await pg.setup.query("INSERT INTO po_exclusion_template_columns(seller_id,exclusion_id,batch_id,supplier_id,template_version_id,exception_id,column_position) VALUES($1,$2,$3,$4,$5,$6,$7)", [isolated.sellerId, exclusion, batch.batch, batch.supplier, version, exception, position]);
      }
      await pg.setup.query("COMMIT");
    } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
    const result = await body<S["HomeTaskPage"]>("/home/tasks", isolated.token);
    expect(result.coverage).toBe("complete");
    expect(homeTaskPageSchema.safeParse(result).success).toBe(true);
    const supplierTasks = result.items.filter(task => task.processingAction === "supplier_item_name_missing");
    const orderTasks = result.items.filter(task => task.processingAction === "template_input");
    expect(supplierTasks).toHaveLength(2); expect(orderTasks).toHaveLength(2);
    expect(new Set(supplierTasks.map(task => task.target.id))).toEqual(new Set([seeded.optionIds[0], seeded.optionIds[2]]));
    expect(supplierTasks.every(task => task.target.kind === "sale_option" && task.group === "connection_inventory")).toBe(true);
    expect(orderTasks.every(task => task.target.kind === "order_item" && task.group === "other")).toBe(true);
    const line = lines.find(value => value.sale_option_id === seeded.optionIds[0])!;
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
      await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [isolated.sellerId, isolated.userId]);
      const run = (await pg.setup.query("UPDATE fulfillment_runs SET state='매칭필요',version=version+1 WHERE order_item_id=$1 AND state='신규' RETURNING id,version", [line.order_item_id])).rows[0];
      await pg.setup.query("INSERT INTO state_events(seller_id,domain,fulfillment_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,'fulfillment',$2,'TRN-ORD-02','신규','매칭필요',$3,'system',clock_timestamp(),'합성',gen_random_uuid())", [isolated.sellerId, run.id, run.version]);
      await pg.setup.query("COMMIT");
    } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
    const matching = await body<S["HomeTaskPage"]>("/home/tasks", isolated.token);
    expect(matching.items.filter(task => task.processingAction === "supplier_item_name_missing").map(task => task.target.id)).toEqual([seeded.optionIds[2]]);
  });
  it("스냅샷에 미지 action이 있으면 확인한 줄만 주고 확인 상태는 실패다", async () => {
    const isolated = await seedExceptionSnapshotCase();
    const reads = new ReadProvider(), load = reads.home.load.bind(reads.home);
    reads.home.load = async (...args) => {
      const result = await load(...args);
      result.tasks[0]!.action = "unknown_action";
      return result;
    };
    const probe = await readProviderHttp(pg, reads);
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const summaryResponse = await probe.get("/home/summary", isolated.token);
      expect(summaryResponse.status).toBe(200);
      const value = await summaryResponse.json();
      expect(value).toMatchObject({ taskCheckState: "failed", taskCoverage: "partial", urgent: { state: "uncollected", value: null }, remainingTodos: { state: "uncollected", value: null } });
      for (const breakdown of [value.todoBreakdown, value.remainingTodoBreakdown]) for (const entry of Object.values(breakdown)) expect(entry).toMatchObject({ state: "uncollected", value: null });
      expect(value.pendingDispatch.state).toBe("known"); expect(value.pendingDispatch.pendingBatchCount).toBe(0);
      const taskResponse = await probe.get(`/home/tasks?homeSnapshot=${value.snapshot}`, isolated.token);
      expect(taskResponse.status).toBe(200);
      const tasks = await taskResponse.json();
      expect(tasks.coverage).toBe("partial"); expect(tasks.total.value).toBeNull();
      expect(tasks.items).toHaveLength(1); expect(tasks.items[0].processingAction).toBe("template_input");
      expect(JSON.stringify(warnings.mock.calls)).not.toContain("가 합성 상품");
    } finally { warnings.mockRestore(); await probe.close(); }
  });
  it("예외 해결 후에도 기존 snapshot의 처리 줄은 유지하고 새 snapshot에서는 제외한다", async () => {
    const isolated = await seedExceptionSnapshotCase();
    const first = await body<S["HomeTaskPage"]>("/home/tasks?limit=1", isolated.token);
    expect(first.hasMore).toBe(true); expect(first.nextCursor).toBeTruthy();
    const path = `/home/tasks?homeSnapshot=${first.snapshot}&limit=1&cursor=${first.nextCursor}`;
    const before = await body<S["HomeTaskPage"]>(path, isolated.token);
    expect(before.items).toHaveLength(1);
    const read = http.api.read.bind(http.api), started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    const pause = vi.spyOn(http.api, "read").mockImplementationOnce((request, operation, work) => read(request, operation, async (...args) => {
      started.resolve();
      await release.promise;
      return work(...args);
    }));
    const pending = body<S["HomeTaskPage"]>(path, isolated.token);
    try {
      await Promise.race([started.promise, pending.then(() => { throw new Error("홈 조회가 경합 지점에 이르지 않았습니다."); })]);
      await changeSnapshotException(isolated.sellerId, isolated.userId, before.items[0]!.id, "in_progress", "바뀐 판매처 이름");
      release.resolve();
      const whole = await pending;
      expect({ ...whole, items: itemsWithoutDetailAsOf(whole.items) }).toEqual({ ...before, items: itemsWithoutDetailAsOf(before.items) });
    } finally {
      release.resolve();
      await Promise.allSettled([pending]);
      pause.mockRestore();
    }
    const current = await body<S["HomeTaskPage"]>(path, isolated.token);
    expect(current.items[0]!.state).toBe("담당중");
    expect(current.items[0]!.salesChannels).toMatchObject([{ name: "바뀐 판매처 이름" }]);
    expect(itemsWithoutDetailAsOf(current.items)).toEqual(itemsWithoutDetailAsOf(before.items.map(task => ({
      ...task, state: "담당중", salesChannels: current.items[0]!.salesChannels,
    }))));
    await pg.setup.query("UPDATE sales_sources SET label='합성 직접 판매' WHERE seller_id=$1 AND retired_at IS NULL", [isolated.sellerId]);
    await changeSnapshotException(isolated.sellerId, isolated.userId, before.items[0]!.id, "resolve");
    const after = await body<S["HomeTaskPage"]>(path, isolated.token);
    expect(itemsWithoutDetailAsOf(after.items)).toEqual(itemsWithoutDetailAsOf(before.items.map(task => ({ ...task, state: "해결됨" }))));
    expect(Date.parse(after.items[0]!.detail!.nextDispatch!.asOf)).toBeGreaterThan(Date.parse(before.items[0]!.detail!.nextDispatch!.asOf));
    expect(after.total).toEqual(before.total);
    const fresh = await body<S["HomeTaskPage"]>("/home/tasks", isolated.token);
    expect(fresh.items).toHaveLength(1);
  });
  it("R345 표시줄 첫 페이지 뒤 근거를 해결해도 같은 snapshot의 뒤 페이지와 묶음 건수는 고정된다", async () => {
    const isolated = await seedExceptionSnapshotCase();
    const first = await body<S["HomeTaskRowPage"]>("/home/tasks?view=rows&limit=1", isolated.token);
    expect(first.hasMore).toBe(true); expect(first.nextCursor).toBeTruthy();
    const path = `/home/tasks?view=rows&homeSnapshot=${first.snapshot}&limit=1&cursor=${first.nextCursor}`;
    const before = await body<S["HomeTaskRowPage"]>(path, isolated.token);
    expect(before.items).toHaveLength(1);
    const productId = before.items[0]!.representativeProductId;
    expect(productId).toBeTruthy();
    const tasks: { id: string }[] = (await pg.setup.query("SELECT id FROM read_snapshot_tasks WHERE seller_id=$1 AND snapshot_id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$2) AND product_ids @> ARRAY[$3::uuid] AND cardinality(exception_ids)=1", [isolated.sellerId, first.snapshot, productId])).rows;
    expect(tasks).toHaveLength(1);
    await changeSnapshotException(isolated.sellerId, isolated.userId, tasks[0]!.id, "in_progress");
    const inProgress = await body<S["HomeTaskRowPage"]>(path, isolated.token);
    expect(inProgress.items).toEqual(before.items); expect(inProgress.groupCounts).toEqual(first.groupCounts);
    await changeSnapshotException(isolated.sellerId, isolated.userId, tasks[0]!.id, "resolve");
    const after = await body<S["HomeTaskRowPage"]>(path, isolated.token);
    expect(after.items).toEqual(before.items.map(row => ({ ...row, state: "해결됨" })));
    expect(after.groupCounts).toEqual(before.groupCounts);
    expect(after.groupCounts).toEqual(first.groupCounts); expect(after.total).toEqual(first.total);
    const fresh = await body<S["HomeTaskRowPage"]>("/home/tasks?view=rows", isolated.token);
    expect(fresh.total.value).toBe(first.total.value! - 1);
  });
  it("표시줄 HTTP의 실제 cursor·묶음 수·선택별 건수와 조건 결합을 지킨다", async () => {
    const s = await summary();
    expect(s.todoBreakdown).toBeDefined(); expect(s.remainingTodoBreakdown).toBeDefined();
    expect(Object.values(s.todoBreakdown!).reduce((sum, value) => sum + value.value!, 0)).toBe(s.urgent.value! + s.remainingTodos.value!);
    expect(Object.values(s.remainingTodoBreakdown!).reduce((sum, value) => sum + value.value!, 0)).toBe(s.remainingTodos.value);
    expect(s.todoBreakdown!.dispatch.value).toBe(s.pendingDispatch.pendingBatchCount);
    const base = `/home/tasks?view=rows&homeSnapshot=${s.snapshot}&limit=1`;
    const first = await body<S["HomeTaskRowPage"]>(base);
    expect(first.hasMore).toBe(true); expect(first.nextCursor).toBeTruthy();
    const pages = [first];
    while (pages.at(-1)!.hasMore) {
      const next = await body<S["HomeTaskRowPage"]>(`${base}&cursor=${pages.at(-1)!.nextCursor}&expandDispatch=false`);
      expect(next.groupCounts).toEqual(first.groupCounts); expect(next.total).toEqual(first.total);
      pages.push(next);
    }
    for (const page of pages) expect(homeTaskRowPageSchema.safeParse(page).success).toBe(true);
    const items = pages.flatMap(page => page.items), folded = first.dispatchFold?.foldedBatchCount ?? 0;
    expect(items.reduce((sum, row) => sum + row.taskCount, 0) + folded + s.unrelatedUrgent.value! + s.unrelatedRemaining.value!)
      .toBe(s.urgent.value! + s.remainingTodos.value!);
    expect(Object.values(first.groupCounts!).reduce((sum, count) => sum + count!.value!, 0)).toBe(items.reduce((sum, row) => sum + row.taskCount, 0) + folded);
    const tasks = await body<S["HomeTaskPage"]>(`/home/tasks?homeSnapshot=${s.snapshot}&limit=1`);
    for (const path of [`${base}&cursor=${tasks.nextCursor}`, `/home/tasks?cursor=${first.nextCursor}`,
      `${base}&cursor=${first.nextCursor}&q=가`, `${base}&cursor=${first.nextCursor}&filter=urgent`,
      `${base}&cursor=${first.nextCursor}&expandDispatch=true`, `${base}&cursor=${first.nextCursor}&selectedBatchId=${randomUUID()}`]) {
      const response = await get(path); expect(response.status).toBe(400); expect(await response.json()).toMatchObject({ code: "INVALID_CURSOR" });
    }
    await expire(first.nextCursor!, -1);
    const expired = await get(`${base}&cursor=${first.nextCursor}`);
    expect(expired.status).toBe(410); expect(await expired.json()).toMatchObject({ code: "CURSOR_EXPIRED" });
    const mismatch = await get(`${base}&cursor=${first.nextCursor}&expandDispatch=true`);
    expect(mismatch.status).toBe(400); expect(await mismatch.json()).toMatchObject({ code: "INVALID_CURSOR" });
  });
  it("R341 기존에 발급한 처리 줄 커서와 표시줄 커서의 요청 지문을 같은 PG 잠금 경로에서 구분한다", async () => {
    const s = await summary();
    const first = await body<S["HomeTaskPage"]>(`/home/tasks?homeSnapshot=${s.snapshot}&limit=1`);
    expect(first.nextCursor).toBeTruthy();
    const tasks = readQuery(new Request("https://seller.invalid/v1/home/tasks"), "listHomeTasks");
    const rows: ReadQuery = { ...tasks, view: "rows", scope: undefined, q: "상품", expandDispatch: true,
      selectedBatchId: "22222222-2222-4222-8222-222222222222", snapshot: s.snapshot };
    const withContext = async <T>(run: (context: Parameters<Parameters<typeof inTenant>[3]>[0]) => Promise<T>) => pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
      const request = new Request("https://seller.invalid", { headers: { cookie: `so_session=${owner.token}` } });
      const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(request));
      return inTenant(tx, principal.sellerId, principal.actor, run);
    });
    const select = (query: ReadQuery) => withContext(async context => {
      const { facts, home } = await http.api.reads.current(context);
      return http.api.reads.snapshots.select(context, facts, query, home);
    });
    const rowsCursor = await withContext(async context => {
      const { facts, home } = await http.api.reads.current(context);
      const selection = await http.api.reads.snapshots.select(context, facts, rows, home);
      return http.api.reads.snapshots.cursor(context, selection, rows, 2);
    });
    const defaultRows = { ...rows, q: undefined, expandDispatch: undefined, selectedBatchId: undefined };
    const defaultRowsCursor = await withContext(async context => {
      const { facts, home } = await http.api.reads.current(context);
      const selection = await http.api.reads.snapshots.select(context, facts, defaultRows, home);
      return http.api.reads.snapshots.cursor(context, selection, defaultRows, 1);
    });
    const explicitFalseCursor = await withContext(async context => {
      const { facts, home } = await http.api.reads.current(context);
      const explicitFalse = { ...defaultRows, expandDispatch: false };
      const selection = await http.api.reads.snapshots.select(context, facts, explicitFalse, home);
      return http.api.reads.snapshots.cursor(context, selection, explicitFalse, 1);
    });
    expect((await select({ ...rows, cursor: rowsCursor })).after).toBe(2);
    expect((await select({ ...defaultRows, expandDispatch: false, cursor: defaultRowsCursor })).after).toBe(1);
    expect((await select({ ...defaultRows, cursor: explicitFalseCursor })).after).toBe(1);
    expect((await select({ ...tasks, view: "tasks", cursor: first.nextCursor! })).after).toBe(1);
    for (const query of [{ ...rows, cursor: first.nextCursor! }, { ...tasks, cursor: rowsCursor },
      { ...rows, cursor: rowsCursor, q: "다른 상품" }, { ...rows, cursor: rowsCursor, filter: "urgent" as const },
      { ...rows, cursor: rowsCursor, expandDispatch: false }, { ...rows, cursor: rowsCursor, selectedBatchId: undefined }]) {
      await expect(select(query)).rejects.toMatchObject({ code: "INVALID_CURSOR" });
    }
    const httpCross = await get(`/home/tasks?cursor=${rowsCursor}`);
    expect(httpCross.status).toBe(400); expect(await httpCross.json()).toMatchObject({ code: "INVALID_CURSOR" });
    await expire(rowsCursor, -1);
    await expect(select({ ...rows, cursor: rowsCursor })).rejects.toMatchObject({ code: "CURSOR_EXPIRED" });
    await expect(select({ ...rows, cursor: rowsCursor, expandDispatch: false })).rejects.toMatchObject({ code: "INVALID_CURSOR" });
  });
  it("네 공개 라우트가 no-store·401·입력400과 최종 소비 계약을 지킨다", async () => {
    for (const [path, schema, schemaName] of [["/home/summary", homeSummarySchema, "HomeSummary"], ["/home/tasks?filter=urgent", homeTaskPageSchema, "HomeTaskPage"], ["/home/dispatches", homeDispatchPageSchema, "HomeDispatchPage"], ["/home/product-sales", homeProductSalesPageSchema, "HomeProductSalesPage"]] as const) {
      const r = await get(path); expect(r.status).toBe(200); expect(r.headers.get("cache-control")).toBe("no-store"); const value = await r.json(); expect(schema.safeParse(value).success).toBe(true);
      const valid = validator.compile({ $ref: `https://sellerorder.invalid/home-http#/components/schemas/${schemaName}` });
      expect(valid(value), JSON.stringify(valid.errors?.slice(0, 3))).toBe(true);
      expect((await get(path, "")).status).toBe(401); expect((await get(`${path}${path.includes("?") ? "&" : "?"}q=금지`)).status).toBe(400);
    }
    expect((await get("/home/product-sales?from=2026-01-01T00:00:00Z")).status).toBe(400);
  });
  it("필터 생략은 전체 범위 선택과 같은 긴급·남은 할 일을 페이지 경계까지 반환한다", async () => {
    const comparable = (page: S["HomeTaskPage"]) => ({ ...page, nextCursor: null, items: itemsWithoutDetailAsOf(page.items) });
    const s = await summary();
    const base = `/home/tasks?homeSnapshot=${s.snapshot}&limit=1`;
    const urgent = await body<S["HomeTaskPage"]>(`${base}&filter=urgent`);
    const remaining = await body<S["HomeTaskPage"]>(`${base}&filter=remaining_todos`);
    expect(urgent.total.value).toBe(2); expect(remaining.total.value).toBe(1);
    const urgentNext = await body<S["HomeTaskPage"]>(`${base}&filter=urgent&cursor=${urgent.nextCursor}`);
    const urgentItems = [...urgent.items, ...urgentNext.items];
    expect(urgent.items.every(row => row.urgent)).toBe(true);
    expect(remaining.items.every(row => !row.urgent)).toBe(true);
    expect(new Set([...urgentItems, ...remaining.items].map(row => row.id)).size).toBe(3);
    const first = await body<S["HomeTaskPage"]>(base);
    const explicit = await body<S["HomeTaskPage"]>(`${base}&scope=all`);
    expect(first.filter).toBe("all"); expect(first.total.value).toBe(s.urgent.value! + s.remainingTodos.value!);
    expect(itemsWithoutDetailAsOf(first.items)).toEqual(itemsWithoutDetailAsOf(urgent.items)); expect(first.hasMore).toBe(true);
    expect(comparable(first)).toEqual(comparable(explicit));
    const next = await body<S["HomeTaskPage"]>(`${base}&scope=all&cursor=${first.nextCursor}`);
    const explicitNext = await body<S["HomeTaskPage"]>(`${base}&cursor=${explicit.nextCursor}`);
    expect(comparable(next)).toEqual(comparable(explicitNext));
    const explicitView = await body<S["HomeTaskPage"]>(`${base}&view=tasks`);
    const nextWithExplicitView = await body<S["HomeTaskPage"]>(`${base}&view=tasks&cursor=${first.nextCursor}`);
    const nextWithImplicitView = await body<S["HomeTaskPage"]>(`${base}&cursor=${explicitView.nextCursor}`);
    expect(comparable(nextWithExplicitView)).toEqual(comparable(next));
    expect(comparable(nextWithImplicitView)).toEqual(comparable(next));
    expect(itemsWithoutDetailAsOf(next.items)).toEqual(itemsWithoutDetailAsOf(urgentNext.items)); expect(next.total).toEqual(first.total);
    expect(next.hasMore).toBe(true);
    const last = await body<S["HomeTaskPage"]>(`${base}&cursor=${next.nextCursor}`);
    expect(itemsWithoutDetailAsOf(last.items)).toEqual(itemsWithoutDetailAsOf(remaining.items)); expect(last.hasMore).toBe(false); expect(last.nextCursor).toBeNull();
    const category = encodeURIComponent(urgent.items[0]!.category);
    const categorized = await body<S["HomeTaskPage"]>(`/home/tasks?homeSnapshot=${s.snapshot}&category=${category}`);
    expect(itemsWithoutDetailAsOf(categorized.items)).toEqual(itemsWithoutDetailAsOf([...urgentItems, ...remaining.items].filter(row => row.category === urgent.items[0]!.category)));
    const unrelated = await body<S["HomeTaskPage"]>(`/home/tasks?homeSnapshot=${s.snapshot}&scope=unrelated`);
    expect(itemsWithoutDetailAsOf(unrelated.items)).toEqual(itemsWithoutDetailAsOf([...urgentItems, ...remaining.items].filter(row => row.relation === "unrelated")));
    expect(homeTaskPageSchema.safeParse(first).success).toBe(true);
    const valid = validator.compile({ $ref: "https://sellerorder.invalid/home-http#/components/schemas/HomeTaskPage" });
    expect(valid(first), JSON.stringify(valid.errors?.slice(0, 3))).toBe(true);
    const otherSnapshot = await summary();
    for (const path of [`${base}&filter=urgent&cursor=${first.nextCursor}`,
      `${base}&scope=unrelated&cursor=${first.nextCursor}`,
      `${base}&category=송장&cursor=${first.nextCursor}`,
      `/home/tasks?homeSnapshot=${otherSnapshot.snapshot}&limit=1&cursor=${first.nextCursor}`]) {
      const response = await get(path);
      expect(response.status).toBe(400); expect((await response.json()).code).toBe("INVALID_CURSOR");
    }
    for (const filter of ["", "all", "today_dispatch", "invalid"]) {
      const response = await get(`${base}&filter=${filter}`);
      expect(response.status).toBe(400);
      expect((await response.json()).code).toBe("BAD_REQUEST");
    }
    const duplicate = await get(`${base}&filter=urgent&filter=remaining_todos`);
    expect(duplicate.status).toBe(400); expect((await duplicate.json()).code).toBe("BAD_REQUEST");
  });
  it("전체 조회에서 미수집은 확인된 0건이 아니다", async () => {
    const remote = await pg.owner("미수집 전체 할 일 판매자");
    const page = await body<S["HomeTaskPage"]>("/home/tasks", remote.token);
    expect(page.filter).toBe("all"); expect(page.coverage).toBe("partial");
    expect(page.total.state).toBe("uncollected"); expect(page.total.value).toBeNull();
    expect(page.items).toEqual([]); expect(page.nextCursor).toBeNull();
  });
  it("홈 생성 중 10초 제한을 넘기면 503이며 미완성 snapshot을 남기지 않는다", async () => {
    const isolated = await pg.owner("시간 초과 홈 판매자");
    await seedReadProvider(pg, isolated);
    const reads = new ReadProvider(), save = reads.snapshots.newHome.bind(reads.snapshots);
    reads.snapshots.newHome = async (...args) => {
      const result = await save(...args);
      await sql`select pg_sleep(11)`.execute(args[0].tx);
      return result;
    };
    const timeoutHttp = await readProviderHttp(pg, reads);
    try {
      const count = async () => (await pg.setup.query("SELECT count(*)::int n FROM read_snapshots WHERE seller_id=$1", [isolated.sellerId])).rows[0].n;
      const before = await count();
      const response = await timeoutHttp.get("/home/summary", isolated.token);
      expect(response.status).toBe(503);
      expect((await response.json()).code).toBe("TEMPORARILY_UNAVAILABLE");
      expect(await count()).toBe(before);
    } finally { await timeoutHttp.close(); }
  }, 25_000);
  it("직렬화 충돌 40001은 재시도하고 소진되면 확인된 0 대신 503이다", async () => {
    const isolated = await pg.owner("충돌 홈 판매자");
    await seedReadProvider(pg, isolated);
    const reads = new ReadProvider(), current = reads.current.bind(reads);
    let attempts = 0, alwaysFail = false;
    reads.current = async context => {
      attempts++;
      if (alwaysFail || attempts < 3) throw Object.assign(new Error("synthetic serialization failure"), { code: "40001" });
      return current(context);
    };
    const retryHttp = await readProviderHttp(pg, reads);
    try {
      const success = await retryHttp.get("/home/summary", isolated.token);
      expect(success.status).toBe(200); expect(attempts).toBe(3);
      attempts = 0; alwaysFail = true;
      const failed = await retryHttp.get("/home/summary", isolated.token);
      expect(failed.status).toBe(503); expect(attempts).toBe(3);
      expect((await failed.json()).code).toBe("TEMPORARILY_UNAVAILABLE");
    } finally { await retryHttp.close(); }
  });
  // 스냅샷은 업무 행을 외래 키로 잡지 않는다(DB.md §39). 읽는 사이에 끝난 저장과 충돌하지 않고, 읽기 시작한 때의 답이 통째로 온다.
  it("홈 스냅샷을 만드는 동안 다른 트랜잭션이 상품 이름을 바꾸면 이어 읽기까지 읽기 시작한 때의 값이다", async () => {
    const isolated = await pg.owner("이름 변경 경합 판매자"); await seedReadProvider(pg, isolated, 3);
    const rename = (word: string) => pg.setup.query("UPDATE products SET name=$2||' '||right(name,3) WHERE seller_id=$1", [isolated.sellerId, word]); await rename("앞");
    const reads = new ReadProvider(), products = reads.snapshots.products.bind(reads.snapshots); let attempts = 0;
    reads.snapshots.products = async (...args) => { attempts++; await rename("뒤"); return products(...args); };
    const together = await readProviderHttp(pg, reads);
    type Page = { snapshot: string; asOf: string; items: { productName: string }[]; nextCursor: string | null };
    const page = async (query: string): Promise<Page> => { const response = await together.get(`/home/product-sales?sort=registered&limit=1${query}`, isolated.token); expect(response.status, await response.clone().text()).toBe(200); return response.json(); };
    try {
      const pages = [await page("")]; expect(attempts).toBe(1);
      while (pages.at(-1)!.nextCursor) { await rename(`더 뒤 ${pages.length}`); pages.push(await page(`&cursor=${pages.at(-1)!.nextCursor}`)); }
      expect(attempts).toBe(1); expect(new Set(pages.map(p => `${p.snapshot} ${p.asOf}`)).size).toBe(1);
      expect(pages.flatMap(p => p.items.map(x => x.productName)).sort()).toEqual(["앞 000", "앞 001", "앞 002"]);
      reads.snapshots.products = products;
      expect((await page("")).items[0]!.productName).toMatch(/^더 뒤 2 /);
    } finally { await together.close(); }
  });
  it("홈을 만들 때마다 다른 상품이 보관돼도 한 번에 읽기 시작한 때의 답을 주고 이어 읽기는 끊긴다", async () => {
    const isolated = await pg.owner("반복 보관 경합 판매자"), seeded = await seedReadProvider(pg, isolated, 3);
    const reads = new ReadProvider(), products = reads.snapshots.products.bind(reads.snapshots); let attempts = 0;
    reads.snapshots.products = async (...args) => { await pg.setup.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=$1", [seeded.productIds[attempts++]]); return products(...args); };
    const together = await readProviderHttp(pg, reads);
    const stored = async (token: string) => (await pg.setup.query("SELECT p.product_id id,p.archived FROM read_snapshot_products p JOIN read_snapshot_tokens t ON t.snapshot_id=p.snapshot_id WHERE t.id=$1 ORDER BY p.registered_position", [token])).rows;
    try {
      for (let n = 0; n < 3; n++) {
        const response = await together.get("/home/summary", isolated.token); expect(response.status, await response.clone().text()).toBe(200); expect(attempts).toBe(n + 1);
        const { snapshot } = await response.json() as S["HomeSummary"], rows = await stored(snapshot);
        // 이번에 보관한 상품은 아직 보관 전이고, 앞에서 보관한 상품은 없다. 한 답에 앞뒤가 섞이지 않는다.
        expect(rows.map(row => row.id).sort()).toEqual(seeded.productIds.slice(n).sort()); expect(rows.every(row => row.archived === false)).toBe(true);
        const next = await together.get(`/home/tasks?homeSnapshot=${snapshot}`, isolated.token);
        expect(next.status).toBe(400); expect(await next.json()).toMatchObject({ code: "INVALID_CURSOR" });
      }
      // 실패해서 버린 것이 없다. 부를 때마다 홈과 연결 스냅샷 하나씩이다.
      expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshots WHERE seller_id=$1", [isolated.sellerId])).rows[0].n).toBe(6);
    } finally { await together.close(); }
  });
  it("연결이 해제된 주문의 옛 옵션은 연결 할 일에 귀속하지 않고 활성 규칙을 따른다", async () => {
    const isolated = await pg.owner("옛 옵션이 남은 연결 판매자");
    const seeded = await seedReadProvider(pg, isolated, 2);
    const listing = (await pg.setup.query("INSERT INTO sales_listings(seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) VALUES($1,$2,'former-option','former-option','연결할 상품','','발견됨') RETURNING id", [isolated.sellerId, seeded.sourceId])).rows[0].id;
    await pg.setup.query("UPDATE order_items SET listing_id=$1 WHERE seller_id=$2 AND sale_option_id=$3", [listing, isolated.sellerId, seeded.optionIds[0]]);
    const unlinked = await body<S["HomeTaskPage"]>("/home/tasks", isolated.token);
    const first = unlinked.items.find(row => row.processingAction === "mapping")!;
    expect(first).toMatchObject({ relation: "unlinked_sale", products: [] });
    await pg.setup.query("INSERT INTO mapping_rules(seller_id,listing_id,sales_source_id,external_product_id,option_text_exact,sale_option_id,quantity_multiplier,revision,approved_by,approved_at) VALUES($1,$2,$3,'former-option','',$4,1,1,$5,clock_timestamp())", [isolated.sellerId, listing, seeded.sourceId, seeded.optionIds[1], isolated.userId]);
    const linked = await body<S["HomeTaskPage"]>("/home/tasks", isolated.token);
    expect(linked.items.find(row => row.processingAction === "mapping")).toMatchObject({ relation: "product", products: [{ productId: seeded.productIds[1] }] });
  });
  it("보관 상품의 연결 일은 처리할 주문이 있을 때만 센다", async () => {
    const isolated = await pg.owner("보관 연결 판매자"), seeded = await seedReadProvider(pg, isolated);
    const listing = (await pg.setup.query("INSERT INTO sales_listings(seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) VALUES($1,$2,'archived-link','archived-link','보관 연결','','발견됨') RETURNING id", [isolated.sellerId, seeded.sourceId])).rows[0].id;
    await pg.setup.query("INSERT INTO mapping_rules(seller_id,listing_id,sales_source_id,external_product_id,option_text_exact,sale_option_id,quantity_multiplier,revision,approved_by,approved_at) VALUES($1,$2,$3,'archived-link','',$4,1,1,$5,clock_timestamp())", [isolated.sellerId, listing, seeded.sourceId, seeded.optionIds[0], isolated.userId]);
    await pg.setup.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=$1", [seeded.productIds[0]]);
    const withoutOrder = await body<S["HomeTaskPage"]>("/home/tasks", isolated.token);
    expect(withoutOrder.items.some(row => row.processingAction === "mapping")).toBe(false);
    const itemId = (await pg.setup.query("SELECT id FROM order_items WHERE seller_id=$1 LIMIT 1", [isolated.sellerId])).rows[0].id;
    await pg.setup.query("UPDATE order_items SET listing_id=$1 WHERE id=$2", [listing, itemId]);
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
      await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [isolated.sellerId, isolated.userId]);
      await pg.setup.query("INSERT INTO fulfillment_runs(seller_id,order_item_id,kind,option_snapshot,components_snapshot,state) VALUES($1,$2,'primary','{}','[]','신규')", [isolated.sellerId, itemId]);
      await pg.setup.query("COMMIT");
    } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
    const withOrder = await body<S["HomeTaskPage"]>("/home/tasks", isolated.token);
    expect(withOrder.items.find(row => row.processingAction === "mapping")).toMatchObject({ relation: "product", products: [{ productId: seeded.productIds[0] }] });
  });
  it("긴급 근거 중복과 여러 필수 칸을 한 처리 줄로 세고 기존 예외 ID 수를 보존한다", async () => {
    const s = await summary(); expect(s.urgent.value).toBe(2); expect(s.remainingTodos.value).toBe(1);
    expect(s.remainingByCategory.preparation.value).toBe(1); expect(s.connectionSummary.totalCount).toBe(1);
    const rows = await body<S["HomeTaskPage"]>(`/home/tasks?filter=urgent&homeSnapshot=${s.snapshot}`);
    expect(rows.items).toHaveLength(2);
    const template = rows.items.find(row => row.processingAction === "template_input")!;
    expect(template.affectedCount).toBe(1); expect(template).toMatchObject({ target: { kind: "order_item", id: item }, relation: "product", urgent: true });
    expect(template.products.map(p => p.productId)).toEqual([data.productIds[0]]);
    expect(rows.items.find(row => row.processingAction === "send_batch")).toMatchObject({ group: "pending_dispatch", affectedCount: 125 });
    const legacy = await body<S["Dashboard"]>("/dashboard"); expect(legacy.counts!.urgent.value).toBe(1); expect(legacy.counts!.otherTodos.value).toBe(1);
  });
  it("오늘 발주의125상품 집합·상품주문 수는limit·검색·오른쪽 페이지에 좌우되지 않는다", async () => {
    const s = await summary(); expect(s.pendingDispatch.pendingOrderCount).toBe(125);
    const first = await body<S["ProductPage"]>(`/products?homeFilter=today_dispatch&homeSnapshot=${s.snapshot}&sort=registered&limit=1`);
    expect(first.items).toHaveLength(1); expect(first.homeSelection!.total.value).toBe(125); expect(first.homeSelection!.unrelatedTodos).toBeNull();
    const rest = await body<S["ProductPage"]>(`/products?homeFilter=today_dispatch&homeSnapshot=${s.snapshot}&sort=registered&limit=100&cursor=${first.nextCursor}`);
    expect(rest.items).toHaveLength(100); expect(rest.homeSelection).toEqual(first.homeSelection);
    const searched = await body<S["ProductPage"]>(`/products?homeFilter=today_dispatch&homeSnapshot=${s.snapshot}&q=없는상품&limit=1`);
    expect(searched.items).toEqual([]); expect(searched.homeSelection!.total.value).toBe(0); expect(searched.connectionSummary).toEqual(s.connectionSummary);
    const dispatch = await body<S["HomeDispatchPage"]>(`/home/dispatches?homeSnapshot=${s.snapshot}&limit=1`);
    expect(dispatch.pendingDispatch.pendingBatchCount).toBe(1); expect(dispatch.pendingDispatch).toEqual(s.pendingDispatch); expect(dispatch.items[0]!.includedOrderCount).toBe(125); expect(dispatch.items[0]!.id).toBe(batch);
    expect(await summary(s.snapshot)).toEqual(s);
  });
  it("세 homeFilter와 해제의 모집단 및 독립 SCR 이름 공간을 유지한다", async () => {
    const s = await summary();
    for (const [filter, total] of [["urgent", 125], ["remaining_todos", 0], ["today_dispatch", 125]] as const) {
      const p = await body<S["ProductPage"]>(`/products?homeFilter=${filter}&homeSnapshot=${s.snapshot}&limit=1`);
      expect(p.homeSelection!.total.value).toBe(total); expect(p.connectionSummary).toEqual(s.connectionSummary);
    }
    const normal = await body<S["ProductPage"]>("/products?limit=1"); expect(normal.homeSelection).toBeUndefined(); expect(normal.hasMore).toBe(true);
    expect((await get(`/home/summary?homeSnapshot=${s.connectionSummary.snapshot}`)).status).toBe(400);
    expect((await get(`/home/product-sales?salesSnapshot=${s.snapshot}`)).status).toBe(400);
    expect((await get(`/listing-connection-rows?snapshot=${s.connectionSummary.snapshot}`)).status).toBe(200);
  });
  it("salesSnapshot은125상품과 합계를 고정해 현재DB 변경을 다음 페이지에 섞지 않는다", async () => {
    const first = await body<S["HomeProductSalesPage"]>("/home/product-sales?sort=registered&limit=1");
    expect(first.productCount.value).toBe(125); expect(first.items).toHaveLength(1); expect(first.totals!.unknownAmountCount).toBe(2); expect(first.totals!.salesAmount).toBeNull();
    expect(first.items[0]!.revenue).toMatchObject({ salesAmount: null, unknownAmountCount: 2 });
    const prior = await body<S["HomeProductSalesPage"]>(`/home/product-sales?salesSnapshot=${first.snapshot}&sort=registered&limit=100&cursor=${first.nextCursor}`);
    await pg.setup.query(`WITH confirmation AS (SELECT clock_timestamp() AS at)
      UPDATE orders SET paid_at=confirmation.at,seller_confirmed_at=confirmation.at,payment_confirmed_by=$2
      FROM confirmation WHERE id=(SELECT order_id FROM order_items WHERE sale_option_id=$1 ORDER BY id LIMIT 1)`, [data.optionIds[1], owner.userId]);
    const next = await body<S["HomeProductSalesPage"]>(`/home/product-sales?salesSnapshot=${first.snapshot}&sort=registered&limit=100&cursor=${first.nextCursor}`);
    expect({ ...next, nextCursor: null }).toEqual({ ...prior, nextCursor: null }); expect(next.totals).toEqual(first.totals); expect(next.items[0]!.revenue!.salesAmount).toEqual({ amount: 0, currency: "KRW" });
    const fresh = await body<S["HomeProductSalesPage"]>("/home/product-sales?sort=registered&limit=2"); expect(fresh.totals!.unknownAmountCount).toBe(3);
    expect((await get(`/home/product-sales?salesSnapshot=${first.snapshot}&sort=work_priority&cursor=${first.nextCursor}`)).status).toBe(400);
  });
  it("homeSnapshot은 처리 집합과 순서를 고정하고 표시기간 매출과asOf는 현재 읽는다", async () => {
    const s = await summary(), path = `/products?homeFilter=today_dispatch&homeSnapshot=${s.snapshot}&sort=registered&limit=1`;
    const before = await body<S["ProductPage"]>(path);
    const old = await body<S["ProductPage"]>(`${path}&from=2020-01-01T00:00:00Z&to=2020-02-01T00:00:00Z`);
    expect(old.items[0]!.id).toBe(before.items[0]!.id); expect(old.items[0]!.revenue.salesAmount).toEqual({ amount: 0, currency: "KRW" });
    expect(Date.parse(old.asOf)).toBeGreaterThan(Date.parse(before.asOf)); expect(old.homeSelection).toEqual(before.homeSelection);
    const changed = await body<S["ProductPage"]>(`${path}&cursor=${before.nextCursor}`); expect(changed.homeSelection).toEqual(before.homeSelection);
  });
  it("각home namespace의900초 비연장·만료410·24시간후400과 같은 조건 재동기화를 지킨다", async () => {
    const s = await summary(), tasks = await body<S["HomeTaskPage"]>(`/home/tasks?filter=remaining_todos&homeSnapshot=${s.snapshot}`);
    const sales = await body<S["HomeProductSalesPage"]>("/home/product-sales?limit=1");
    const before = (await pg.setup.query("SELECT expires_at-as_of ttl,forget_at-expires_at memory FROM read_snapshots WHERE id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1)", [s.snapshot])).rows[0];
    expect(before).toEqual({ ttl: { minutes: 15 }, memory: { days: 1 } }); expect(tasks.snapshot).toBe(s.snapshot);
    await expire(s.snapshot, -1); await expire(sales.snapshot, -1);
    const paths = [`/home/summary?homeSnapshot=${s.snapshot}`, `/home/tasks?filter=urgent&homeSnapshot=${s.snapshot}`, `/home/dispatches?homeSnapshot=${s.snapshot}`, `/products?homeFilter=today_dispatch&homeSnapshot=${s.snapshot}`, `/home/product-sales?salesSnapshot=${sales.snapshot}`];
    for (const path of paths) expect((await get(path)).status).toBe(410);
    expect((await get(`/home/product-sales?salesSnapshot=${sales.snapshot}&sort=registered`)).status).toBe(400);
    await expire(s.snapshot, -86401); await expire(sales.snapshot, -86401);
    for (const path of paths) expect((await get(path)).status).toBe(400);
    const fresh = await summary(); expect(fresh.snapshot).not.toBe(s.snapshot); expect(fresh.pendingDispatch.pendingOrderCount).toBe(125);
  });
  it("실제 수집 근거의 미수집·부분·완전 빈 판매0과 읽기 종류별 무관 줄을 구분한다", async () => {
    const remote = await pg.owner("수집 상태 홈 판매자");
    await pg.setup.query("INSERT INTO products(seller_id,name) VALUES($1,'수집 대상 합성 상품')", [remote.sellerId]);
    const uncollected = await body<S["HomeProductSalesPage"]>("/home/product-sales", remote.token);
    expect(uncollected.coverage).toBe("uncollected"); expect(uncollected.totals).toBeNull(); expect(uncollected.items[0]!.revenue).toBeNull();
    const scope = (await pg.setup.query("INSERT INTO execution_scopes(seller_id,connection_id) VALUES($1,$2) RETURNING id", [remote.sellerId, remote.channelId])).rows[0].id;
    await pg.setup.query("INSERT INTO collection_checkpoints(seller_id,scope_id,operation_kind,last_success_at,window_to) VALUES($1,$2,'order.collect',clock_timestamp(),clock_timestamp())", [remote.sellerId, scope]);
    const partial = await body<S["HomeProductSalesPage"]>("/home/product-sales", remote.token);
    expect(partial.coverage).toBe("partial"); expect(partial.totals!.salesAmount).toBeNull(); expect(partial.totals!.stale).toBe(true);
    for (const operation of ["order.collect", "claim.read", "product.list"]) {
      await pg.setup.query(`WITH completed AS (SELECT clock_timestamp()-interval '1 day' AS at)
        INSERT INTO collection_checkpoints(seller_id,scope_id,operation_kind,last_success_at,last_complete_until,window_to)
        SELECT $1,$2,$3,at,at,at FROM completed
        ON CONFLICT(seller_id,scope_id,operation_kind) DO UPDATE SET
          last_success_at=excluded.last_success_at,last_complete_until=excluded.last_complete_until,window_to=excluded.window_to`,
      [remote.sellerId, scope, operation]);
    }
    const empty = await body<S["HomeProductSalesPage"]>("/home/product-sales", remote.token);
    expect(empty.coverage).toBe("complete"); expect(empty.totals!.salesAmount).toEqual({ amount: 0, currency: "KRW" }); expect(empty.totals!.unknownAmountCount).toBe(0);
    for (const operation of ["order.collect", "claim.read"] as const) await seedCollectionDelay(pg, remote, operation);
    const s = await body<S["HomeSummary"]>("/home/summary", remote.token);
    expect(s.unrelatedRemaining.value).toBe(2); expect(s.remainingTodos.value).toBe(2);
    const tasks = await body<S["HomeTaskPage"]>(`/home/tasks?filter=remaining_todos&scope=unrelated&homeSnapshot=${s.snapshot}&limit=1`, remote.token);
    const allFirst = await body<S["HomeTaskPage"]>(`/home/tasks?scope=unrelated&homeSnapshot=${s.snapshot}&limit=1`, remote.token);
    expect(tasks.nextCursor).toBeTruthy(); expect(allFirst.nextCursor).toBeTruthy();
    for (const path of [`/home/tasks?filter=remaining_todos&scope=unrelated&homeSnapshot=${s.snapshot}&limit=1&cursor=${allFirst.nextCursor}`,
      `/home/tasks?scope=unrelated&homeSnapshot=${s.snapshot}&limit=1&cursor=${tasks.nextCursor}`]) {
      const response = await get(path, remote.token);
      expect(response.status).toBe(400); expect((await response.json()).code).toBe("INVALID_CURSOR");
    }
    const next = await body<S["HomeTaskPage"]>(`/home/tasks?filter=remaining_todos&scope=unrelated&homeSnapshot=${s.snapshot}&cursor=${tasks.nextCursor}&limit=1`, remote.token);
    expect(tasks.total.value).toBe(2); expect(next.total).toEqual(tasks.total);
    expect(new Set([...tasks.items, ...next.items].map(t => t.target.scope?.kind === "read" ? t.target.scope.readKind : null))).toEqual(new Set(["order.collect", "claim.read"]));
    expect(tasks.items[0]!.processingAction).toBe(next.items[0]!.processingAction); expect(tasks.items[0]!.target.id).toBe(remote.channelId);
    expect(tasks.items[0]!.id < next.items[0]!.id).toBe(true);
    const products = await body<S["ProductPage"]>(`/products?homeFilter=remaining_todos&homeSnapshot=${s.snapshot}`, remote.token);
    expect(products.homeSelection!.unrelatedTodos).toEqual(s.unrelatedRemaining);
    await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,state,immediate_action) VALUES($1,'미정의 합성 연결 원인','connection',$2,'연결·실행기','열림',false)", [remote.sellerId, remote.channelId]);
    await advanceHomeConnection(pg, remote, "미연결", "확인중", "TRN-CON-01");
    await advanceHomeConnection(pg, remote, "확인중", "연결됨", "TRN-CON-02");
    for (const [from, state, transition] of [["연결됨", "만료임박", "TRN-CON-05"], ["만료임박", "재인증필요", "TRN-CON-07"]]) {
      await advanceHomeConnection(pg, remote, from!, state!, transition!);
      const gap = await body<S["HomeSummary"]>("/home/summary", remote.token);
      expect(gap.taskCoverage).toBe("partial"); expect(gap.taskCheckState).toBe("failed"); expect(gap.remainingTodos.value).toBeNull();
      const observed = await body<S["HomeTaskPage"]>(`/home/tasks?filter=remaining_todos&homeSnapshot=${gap.snapshot}`, remote.token);
      expect(observed.items).toHaveLength(2); expect(observed.total.value).toBeNull();
      expect(observed.items.every(row => row.processingAction === "collection_retry")).toBe(true);
      const all = await body<S["HomeTaskPage"]>(`/home/tasks?homeSnapshot=${gap.snapshot}&limit=1`, remote.token);
      const allNext = await body<S["HomeTaskPage"]>(`/home/tasks?homeSnapshot=${gap.snapshot}&limit=1&cursor=${all.nextCursor}`, remote.token);
      expect(all.filter).toBe("all"); expect(all.coverage).toBe("partial"); expect(all.total.state).toBe("uncollected");
      expect(all.total.value).toBeNull(); expect(allNext.total).toEqual(all.total);
      expect([...all.items, ...allNext.items]).toEqual(observed.items);
    }

  });
  it("미지 연결 예외만 있는 완전 수집 모집단도 두 상태에서 빈 partial이며 확인0이 아니다", async () => {
    const isolated = await pg.owner("미지 원인만 있는 홈 판매자");
    await seedReadProvider(pg, isolated);
    const before = await body<S["HomeSummary"]>("/home/summary", isolated.token);
    expect(before.taskCoverage).toBe("complete"); expect(before.remainingTodos.value).toBe(0);
    await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,state,immediate_action) VALUES($1,'미정의 합성 연결 원인','connection',$2,'연결·실행기','열림',false)", [isolated.sellerId, isolated.channelId]);
    await advanceHomeConnection(pg, isolated, "미연결", "확인중", "TRN-CON-01");
    await advanceHomeConnection(pg, isolated, "확인중", "연결됨", "TRN-CON-02");
    for (const [from, state, transition] of [["연결됨", "만료임박", "TRN-CON-05"], ["만료임박", "재인증필요", "TRN-CON-07"]] as const) {
      await advanceHomeConnection(pg, isolated, from, state, transition);
      const gap = await body<S["HomeSummary"]>("/home/summary", isolated.token);
      expect(gap.taskCoverage).toBe("partial"); expect(gap.taskCheckState).toBe("failed"); expect(gap.urgent.value).toBeNull(); expect(gap.remainingTodos.value).toBeNull();
      const tasks = await body<S["HomeTaskPage"]>(`/home/tasks?filter=remaining_todos&homeSnapshot=${gap.snapshot}`, isolated.token);
      expect(tasks.coverage).toBe("partial"); expect(tasks.items).toEqual([]); expect(tasks.total.value).toBeNull();
      const products = await body<S["ProductPage"]>(`/products?homeFilter=remaining_todos&homeSnapshot=${gap.snapshot}`, isolated.token);
      expect(products.items).toEqual([]); expect(products.homeSelection!.coverage).toBe("partial"); expect(products.homeSelection!.total.value).toBeNull();
      expect(products.homeSelection!.unrelatedTodos!.value).toBeNull();
    }
  });
  it("분류 불가 근거는 종류별 건수만 기록하고 자유 문자열과 개별 식별자를 남기지 않는다", async () => {
    const isolated = await pg.owner("기록 검증 판매자");
    await seedReadProvider(pg, isolated);
    const unknownKind = "구매자 합성 정보 포함 미지 종류";
    const exception = (await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,state,immediate_action) VALUES($1,$2,'connection',$3,'연결·실행기','열림',false) RETURNING id", [isolated.sellerId, unknownKind, isolated.channelId])).rows[0].id;
    const logger = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const result = await body<S["HomeSummary"]>("/home/summary", isolated.token);
      expect(result).toMatchObject({ taskCheckState: "failed", taskCoverage: "partial", remainingTodos: { state: "uncollected", value: null } });
      const entry = logger.mock.calls.map(call => String(call[0])).find(value => value.includes("home_unclassified_evidence"))!;
      for (const sensitive of [unknownKind, exception, isolated.sellerId, isolated.channelId]) expect(entry).not.toContain(sensitive);
      expect(JSON.parse(entry)).toEqual({ event: "home_unclassified_evidence", count: 1, counts: { "unclassified:connection": 1 } });
    } finally { logger.mockRestore(); }
  });
  it("현재 사용자·활성 변경을 재검사하고 다른 주문의 가림·파기 뒤에도 홈과 매출을 유지한다", async () => {
    const s = await summary(), other = await pg.owner("다른 홈 판매자");
    expect((await get(`/home/summary?homeSnapshot=${s.snapshot}`, other.token)).status).toBe(400);
    await pg.setup.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=$1", [data.productIds[124]]);
    for (const path of [`/home/summary?homeSnapshot=${s.snapshot}`, `/home/tasks?filter=urgent&homeSnapshot=${s.snapshot}`, `/home/dispatches?homeSnapshot=${s.snapshot}`]) expect((await get(path)).status).toBe(400);
    const maskItem = (await pg.setup.query("SELECT id FROM order_items i WHERE sale_option_id=$1 AND NOT EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.order_item_id=i.id) LIMIT 1", [data.optionIds[0]])).rows[0].id;
    // 주문보다 일찍 끝난 이행은 저장되지 않는다(DB.md §29.5). 가림만 시험하도록 주문한 때를 snapshot보다 먼저 옮긴다.
    await pg.setup.query("UPDATE orders SET ordered_at='2025-01-01T00:00:00Z' WHERE id=(SELECT order_id FROM order_items WHERE id=$1)", [maskItem]);
    // 연결되지 않은 주문은 발주보류가 될 수 없다(DB.md §34.3). 같은 상품의 연결을 가리키게 한다.
    expect((await pg.setup.query("UPDATE order_items i SET listing_id=r.listing_id,mapping_rule_id=r.id FROM mapping_rules r WHERE i.id=$1 AND r.seller_id=i.seller_id AND r.sale_option_id=i.sale_option_id AND r.retired_at IS NULL", [maskItem])).rowCount).toBe(1);
    const fresh = await summary(); expect(fresh.snapshot).not.toBe(s.snapshot);
    const sales = await body<S["HomeProductSalesPage"]>("/home/product-sales?limit=1");
    const salesPath = `/home/product-sales?salesSnapshot=${sales.snapshot}&limit=1&cursor=${sales.nextCursor}`;
    const salesBefore = await body<S["HomeProductSalesPage"]>(salesPath);
    // Reuse the retention suite's original terminal-event path; do not forge mask_due_at.
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
      await pg.setup.query("INSERT INTO order_recipients(seller_id,order_item_id,privacy_state) VALUES($1,$2,'보관')", [owner.sellerId, maskItem]);
      const run = (await pg.setup.query("INSERT INTO fulfillment_runs(seller_id,order_item_id,kind,state,option_snapshot,components_snapshot) VALUES($1,$2,'primary','신규','{}','[]') RETURNING id", [owner.sellerId, maskItem])).rows[0].id;
      for (const [version, transition, from, to] of [[1,"TRN-ORD-04","신규","발주보류"],[2,"TRN-ORD-07","발주보류","이행중단"]] as const) {
        await pg.setup.query("UPDATE fulfillment_runs SET state=$1,version=$2 WHERE id=$3", [to, version, run]);
        await pg.setup.query("INSERT INTO state_events(seller_id,domain,fulfillment_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version,terminal_time_source) VALUES($1,'fulfillment',$2,$3,$4,$5,'system','2025-01-01T00:00:00Z','격리 가림 원 사건',$6,$7,$8)", [owner.sellerId, run, transition, from, to, randomUUID(), version, version === 2 ? "channel" : null]);
      }
      await pg.setup.query("UPDATE fulfillment_runs SET stopped_at='2025-01-01T00:00:00Z' WHERE id=$1", [run]);
      await pg.setup.query("SELECT so_purge_pii('order_item',$1)", [maskItem]);
      await pg.setup.query("COMMIT");
    } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
    expect(await summary(fresh.snapshot)).toEqual(fresh);
    const salesAfter = await body<S["HomeProductSalesPage"]>(salesPath);
    expect({ ...salesAfter, nextCursor: !!salesAfter.nextCursor }).toEqual({ ...salesBefore, nextCursor: !!salesBefore.nextCursor });
    await pg.setup.query("UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=$1", [owner.sessionId]);
    expect((await get("/home/summary")).status).toBe(401);
  });
});
