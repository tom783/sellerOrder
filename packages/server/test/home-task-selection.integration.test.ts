import { randomBytes, randomUUID } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { S } from "../src/read-model.ts";
import { homeValues, hours, when } from "./fixtures/home-values.ts";
import { problemResponseErrors, schemaErrors } from "./fixtures/openapi-schema.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { closePendingDispatch, seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { fixture } from "./pg-fixture.ts";
import { StateChanges } from "../src/state-changes.ts";
import { TenantTransactions } from "../src/transaction.ts";
import { homeTargetClosureEvents } from "../src/home-task-state.ts";
import { OwnerSessions } from "../src/auth.ts";
import { OwnerApi } from "../src/owner-api.ts";
import { routeWebApi } from "../src/routing.ts";
import { move, now, tx } from "../../db/scripts/manual-handoff-fixture.ts";
import { insert } from "../../db/scripts/g11-fixture.ts";
import { columns, publish } from "../../db/scripts/supplier-template-test.ts";

type Selection = S["HomeTaskSelection"];
type Page = S["HomeTaskPage"];
type Owner = Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
beforeAll(async () => { pg = await fixture(); http = await readProviderHttp(pg); });
afterAll(async () => { await http?.close(); await pg?.close(); });

const params = (homeSnapshot: string, selection?: Selection, extra: Record<string, string> = {}) =>
  new URLSearchParams({ homeSnapshot, ...(selection ? { taskSelection: JSON.stringify(selection) } : {}), ...extra });
const byIds = (...ids: string[]): Selection => ({ kind: "task_ids", ids });
const byTarget = (task: Pick<S["HomeTask"], "processingAction" | "target">): Selection =>
  ({ kind: "processing_target", processingAction: task.processingAction, target: task.target });

async function read<T>(owner: Owner, path: string, schema: string): Promise<T> {
  const response = await http.get(path, owner.token), body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(schemaErrors(schema, body)).toEqual([]);
  return body as T;
}
const summary = (owner: Owner) => read<S["HomeSummary"]>(owner, "/home/summary", "HomeSummary");
const page = (owner: Owner, query: URLSearchParams) => read<Page>(owner, `/home/tasks?${query}`, "HomeTaskPage");
const rootId = async (snapshot: string) =>
  (await pg.setup.query<{ snapshot_id: string }>("SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1", [snapshot])).rows[0]!.snapshot_id;

async function rejects(owner: Owner, query: URLSearchParams, code: string, status = 400) {
  const response = await http.get(`/home/tasks?${query}`, owner.token), body = await response.json();
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(body.code).toBe(code);
  expect(problemResponseErrors(`Error${status}`, body)).toEqual([]);
}

async function addClaim(v: ReturnType<typeof homeValues>, listing: string | null, option: string | null = null) {
  const { item } = await v.order(option, "출고중지됨", { item: { listing_id: listing } });
  const claim = await v.claim(item, "cancel", "판매처처리가능");
  const exception = await v.exception("claim", claim, "클레임", null, false);
  return { claim, exception };
}

it("예외를 저장한 뒤에도 같은 기준의 줄과 수를 유지하고 열린 근거와 마지막 종료를 읽는다", async () => {
  const owner = await pg.owner("이어 읽기 예외"), other = await pg.owner("다른 판매자의 이어 읽기");
  const v = homeValues(pg, owner);
  const { first, second, another } = await v.build(async () => {
    await v.source();
    const { option } = await v.product("우선 볼 합성 상품");
    const first = await addClaim(v, null, option);
    const second = await v.exception("claim", first.claim, "클레임", null, false, { kind: "독립 근거" });
    return { first, second, another: await addClaim(v, null, option) };
  });
  const start = await summary(owner);
  const current = () => page(owner, params(start.snapshot));
  const rows = () => read<S["HomeTaskRowPage"]>(owner, `/home/tasks?${params(start.snapshot, undefined, { view: "rows" })}`, "HomeTaskRowPage");
  const menu = () => read<S["HomeMenuSummary"]>(owner, "/home/menu-summary", "HomeMenuSummary");
  const startPage = await current(), startRows = await rows(), taskId = startPage.items.find(task => task.target.id === first.claim)!.id;
  expect(startPage.items).toHaveLength(2);
  expect(startRows.items).toMatchObject([{ taskCount: 2 }]);
  const before = await page(owner, params(start.snapshot, undefined, { limit: "1" }));
  await rejects(other, params(start.snapshot, byIds(taskId)), "INVALID_CURSOR");

  const changes = new StateChanges(), transactions = new TenantTransactions(pg.db);
  async function transition(id: string, transitionId: string, { system = false, close = false } = {}) {
    await transactions.run({ sellerId: owner.sellerId, actor: { type: "owner", id: owner.userId } }, async context => {
      const { tx } = context;
      const exception = await tx.selectFrom("exceptions").select("version").where("id", "=", id).executeTakeFirstOrThrow();
      const input = { targetId: id, expectedRevision: exception.version, transitionId, policyRevision: "합성 이어 읽기", correlationId: randomUUID(), reasonCode: "합성 재검증", outbox: [] };
      const revision = system ? await changes.transitionAsSystem(context, input) : await changes.transition(context, input);
      if (close) await sql`update exceptions x set resolved_at=e.occurred_at,snoozed_until=null,assignee_id=e.actor_id
        from state_events e where x.seller_id=${owner.sellerId}::uuid and x.id=${id}::uuid and e.seller_id=x.seller_id
        and e.exception_id=x.id and e.aggregate_version=${revision}::bigint`.execute(tx);
    });
  }
  const assertState = async (state: S["HomeTask"]["state"]) => {
    const live = await current();
    expect(live.items.find(task => task.id === taskId)).toMatchObject({ state, actions: [] });
    expect(live.items.map(task => task.id)).toEqual(startPage.items.map(task => task.id));
    expect(live.total).toEqual(startPage.total);
    expect(live.coverage).toBe("complete");
  };
  await assertState("열림");
  await transition(first.exception, "TRN-EXC-01");
  await assertState("담당중");
  await transition(first.exception, "TRN-EXC-03");
  await assertState("열림");
  await transition(first.exception, "TRN-EXC-01");
  await transition(first.exception, "TRN-EXC-02", { close: true });
  await assertState("열림");
  await transition(second, "TRN-EXC-08");
  await assertState("미룸");
  await transition(second, "TRN-EXC-09", { system: true });
  // 옛 자동 해소 저장 경로는 시각을 상태 사건에만 남긴다.
  await transition(second, "TRN-EXC-04", { system: true });
  await assertState("자동해소됨");
  expect((await rows()).items[0]).not.toHaveProperty("state");
  await transition(another.exception, "TRN-EXC-01");
  await transition(another.exception, "TRN-EXC-02", { close: true });
  const closed = await rows();
  expect(closed.items).toMatchObject([{ id: startRows.items[0]!.id, state: "해결됨", taskCount: 2 }]);
  expect(closed.groupCounts).toEqual(startRows.groupCounts);
  expect(closed.total).toEqual(startRows.total);
  const tail = await page(owner, params(start.snapshot, undefined, { cursor: before.nextCursor! }));
  expect([before.items[0]!.id, ...tail.items.map(task => task.id)]).toEqual(startPage.items.map(task => task.id));
  expect((await read<S["HomeSummary"]>(owner, `/home/summary?${params(start.snapshot)}`, "HomeSummary"))).toEqual(start);
  expect((await menu()).taskCheckState).toBe("complete");
  expect((await page(owner, params((await summary(owner)).snapshot))).items).toEqual([]);
  await transactions.run({ sellerId: owner.sellerId, actor: { type: "owner", id: owner.userId } }, ({ tx }) =>
    tx.insertInto("exceptions").values({ seller_id: owner.sellerId, kind: "합성", cause_domain: "claim", cause_id: first.claim, category: "클레임", immediate_action: false, state: "열림" }).execute());
  await assertState("열림");
  expect((await rows()).items[0]).not.toHaveProperty("state");
});

it("판매 줄 자체를 연결하고 다시 확인이 필요해지면 같은 홈 기준에서 상태가 오간다", async () => {
  const owner = await pg.owner("연결 필요 이어 읽기"), v = homeValues(pg, owner);
  const { listing, source, option } = await v.build(async () => {
    const source = await v.source(), { option } = await v.product("연결할 합성 상품");
    return { source, option, listing: await v.listing("연결할 합성 판매", "발견됨") };
  });
  const { snapshot } = await summary(owner);
  const current = () => page(owner, params(snapshot));
  const rows = () => read<S["HomeTaskRowPage"]>(owner, `/home/tasks?${params(snapshot, undefined, { view: "rows" })}`, "HomeTaskRowPage");
  const fresh = (await current()).items[0]!, row = (await rows()).items[0]!;
  expect(fresh).toMatchObject({ processingAction: "mapping", state: "열림" });
  expect(row).not.toHaveProperty("state");
  const changes = new StateChanges(), transactions = new TenantTransactions(pg.db);
  const transition = async (transitionId: string, expectedRevision: string, first = false) =>
    transactions.run({ sellerId: owner.sellerId, actor: { type: "owner", id: owner.userId } }, async context => {
      const input = { targetId: listing, transitionId, expectedRevision, policyRevision: "합성 이어 읽기", correlationId: randomUUID(), outbox: [] };
      if (!first) return changes.transitionAsSystem(context, input);
      const line = await context.tx.selectFrom("sales_listings").select(["external_product_id", "option_text_raw"]).where("id", "=", listing).executeTakeFirstOrThrow();
      await context.tx.insertInto("mapping_rules").values({ seller_id: owner.sellerId, listing_id: listing, sales_source_id: source,
        external_product_id: line.external_product_id!, option_text_exact: line.option_text_raw, sale_option_id: option, quantity_multiplier: 1,
        revision: "1", approved_by: owner.userId, approved_at: sql<Date>`clock_timestamp()` }).execute();
      return changes.transition(context, input);
    });
  const revision = await transition("TRN-MAP-02", "0", true);
  expect((await current()).items).toMatchObject([{ id: fresh.id, state: "해결됨", actions: [] }]);
  expect((await rows()).items).toMatchObject([{ id: row.id, state: "해결됨", taskCount: row.taskCount }]);
  expect((await page(owner, params((await summary(owner)).snapshot))).items).toEqual([]);
  await transition("TRN-MAP-05", revision);
  expect((await current()).items).toMatchObject([{ id: fresh.id, state: "열림" }]);
  expect((await rows()).items[0]).not.toHaveProperty("state");
});

it("보낼 발주를 닫아도 같은 기준에 두고 발주 쓰기 미등록 경로는 404를 낸다", async () => {
  const owner = await pg.owner("보낼 발주 이어 읽기");
  const data = await seedReadProvider(pg, owner);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  const orderItem = (await pg.setup.query<{ order_item_id: string }>("SELECT order_item_id FROM po_lines WHERE batch_id=$1", [batch])).rows[0]!.order_item_id;
  const start = await summary(owner), current = () => page(owner, params(start.snapshot));
  const rows = () => read<S["HomeTaskRowPage"]>(owner, `/home/tasks?${params(start.snapshot, undefined, { view: "rows", selectedBatchId: batch })}`, "HomeTaskRowPage");
  const first = await rows();
  expect(first.items).toMatchObject([{ id: batch, kind: "dispatch" }]);
  const task = (await current()).items.find(row => row.target.id === batch)!;
  await closePendingDispatch(pg, owner, batch);
  expect((await current()).items).toContainEqual({ ...task, state: "해결됨" });
  const closed = await rows();
  expect(closed.items).toEqual([{ ...first.items[0]!, state: "해결됨" }]);
  expect(closed.total).toEqual(first.total);
  expect(closed.groupCounts).toEqual(first.groupCounts);
  const writes = [
    ["POST", `/batches/${batch}/dispatch`], ["POST", "/batches/dispatch"],
    ["POST", `/batches/${batch}/retry`], ["POST", `/batches/${batch}/delivered`],
    ["POST", `/batches/${batch}/handoff-resolution`], ["PUT", `/orders/${orderItem}/tracking`],
    ["POST", `/orders/${orderItem}/ship-check`], ["POST", "/mapping-line/confirm"],
  ] as const;
  for (const [method, path] of writes) {
    const response = await fetch(`${http.base}/v1${path}`, { method, headers: { cookie: `so_session=${owner.token}`,
      origin: http.base, "x-csrf-token": owner.csrf, "x-expected-revision": "1", "idempotency-key": randomUUID() } });
    expect(response.status, `${method} ${path}`).toBe(404);
    expect(await response.json()).toMatchObject({ code: "NOT_FOUND" });
  }
});

it("보낼 주문이 없어 시스템이 닫은 차수는 자동 해소로 읽는다", async () => {
  const owner = await pg.owner("자동으로 끝난 발주");
  const data = await seedReadProvider(pg, owner);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  const changes = new StateChanges();
  await new TenantTransactions(pg.db).runSystem(owner.sellerId, async context => {
    const input = { targetId: batch, policyRevision: "합성 이어 읽기", correlationId: randomUUID(), outbox: [] };
    const expectedRevision = await changes.transition(context, { ...input, expectedRevision: "0", transitionId: "TRN-PO-01" });
    await changes.transition(context, { ...input, expectedRevision, transitionId: "TRN-PO-02" });
  });
  const { snapshot } = await summary(owner);
  const first = await page(owner, params(snapshot));
  const task = first.items.find(row => row.target.id === batch)!;
  expect(task.state).toBe("긴급");
  await closePendingDispatch(pg, owner, batch, true);
  expect((await page(owner, params(snapshot))).items).toContainEqual({ ...task, state: "자동해소됨" });
});

it.each([{ human: true, state: "해결됨" }, { human: false, state: "자동해소됨" }])("전송을 시작한 주체로 끝난 차수를 읽는다 ($state)", async ({ human, state }) => {
  const owner = await pg.owner(`실제 전달 사건 ${state}`), who = { seller: owner.sellerId, user: owner.userId };
  const data = await seedReadProvider(pg, owner);
  const { batch } = await seedTodayDispatch(pg, owner, data, human ? { channel: "trade_link", mode: "review" } : { channel: "manual", mode: "automatic" });
  const first = await summary(owner), initial = await page(owner, params(first.snapshot));
  const task = initial.items.find(row => row.target.id === batch)!;
  const runIds: { fulfillment_id: string }[] = (await pg.setup.query("SELECT fulfillment_id FROM po_lines WHERE batch_id=$1", [batch])).rows;
  await tx(pg.setup, who, async () => {
    for (const row of runIds) await move(pg.setup, who.seller, "ORD-01", row.fulfillment_id);
    await move(pg.setup, who.seller, "PO-01", batch);
    if (human) await move(pg.setup, who.seller, "PO-02", batch);
    await move(pg.setup, who.seller, human ? "PO-04" : "PO-03", batch, { ...(human ? { owner: owner.userId } : {}), set: { frozen_at: await now(pg.setup) } });
    const at = await now(pg.setup), eventId = randomUUID();
    const attempt = await insert(pg.setup, "delivery_attempts", { seller_id: who.seller, batch_id: batch, channel: "portal",
      provider_app_ref: "합성", provider_event_id: randomUUID(), confirmation_kind: "webhook", confirmed_at: at });
    await move(pg.setup, who.seller, "PO-06", batch, { at, eventId,
      set: { delivered_at: at, delivery_evidence_event_id: eventId, delivery_attempt_id: attempt } });
    for (const row of runIds) await move(pg.setup, who.seller, "ORD-08", row.fulfillment_id, { at });
  });
  expect((await page(owner, params(first.snapshot))).items).toContainEqual({ ...task, state });
  expect((await read<S["HomeTaskRowPage"]>(owner, `/home/tasks?${params(first.snapshot, undefined, { view: "rows" })}`, "HomeTaskRowPage")).items)
    .toEqual(expect.arrayContaining([expect.objectContaining({ id: batch, state })]));
  expect((await page(owner, params((await summary(owner)).snapshot))).items).toEqual([]);
});

it.each([
  { label: "기다리는 주문이 없는 연결 필요", mapping: true, state: "열림", urgent: false },
  { label: "취소 주문 출고", mapping: false, state: "긴급", urgent: true },
])("$label의 근거 하나가 끝나도 종류별 긴급 규칙을 함께 적용한다", async ({ label, mapping, state, urgent }) => {
  const owner = await pg.owner(label), v = homeValues(pg, owner);
  const exception = await v.build(async () => {
    await v.source();
    let cause: string;
    if (mapping) cause = await v.listing("연결 안 한 합성 판매", "발견됨");
    else {
      const { option } = await v.product("취소 주문의 상품");
      const { item } = await v.order(option, "발송처리완료", { item: { cancel_confirmed_at: hours(-1) } });
      cause = await v.claim(item, "cancel", "출고됨");
    }
    const a = await v.exception(mapping ? "listing" : "claim", cause, mapping ? "발주" : "클레임", null, mapping, { kind: "근거 A" });
    await v.exception(mapping ? "listing" : "claim", cause, mapping ? "발주" : "클레임", null, mapping, { kind: "근거 B" });
    return a;
  });
  const { snapshot } = await summary(owner);
  const initial = await page(owner, params(snapshot));
  expect(initial.items).toMatchObject([{ state, urgent }]);
  await tx(pg.setup, { seller: owner.sellerId, user: owner.userId }, async () => {
    const at = await now(pg.setup);
    await move(pg.setup, owner.sellerId, mapping ? "EXC-07" : "EXC-04", exception, { at, set: { resolved_at: at } });
  });
  expect((await page(owner, params(snapshot))).items).toMatchObject([{ id: initial.items[0]!.id, state, urgent }]);
  expect((await page(owner, params((await summary(owner)).snapshot))).items).toMatchObject([{ state, urgent }]);
});

it("앱 역할에서 차수와 판매 줄의 종료 조회는 판매자의 다른 사건 이력을 읽지 않는다", async () => {
  const owner = await pg.owner("종료 조회 실행 계획"), data = await seedReadProvider(pg, owner);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  const v = homeValues(pg, owner);
  const listing = await v.build(async () => v.put("sales_listings", { sales_source_id: data.sourceId, source_listing_key: "plan",
    external_product_id: "plan", product_name_raw: "합성 판매", option_text_raw: "", mapping_state: "발견됨" }));
  const snapshot = (await pg.setup.query<{ snapshot: string }>("SELECT pg_current_snapshot()::text AS snapshot")).rows[0]!.snapshot;
  await closePendingDispatch(pg, owner, batch);
  await tx(pg.setup, { seller: owner.sellerId, user: owner.userId }, () => move(pg.setup, owner.sellerId, "MAP-02", listing, { owner: owner.userId }));
  type Node = { "Relation Name"?: string; "Index Cond"?: string; "Actual Rows": number; "Actual Loops": number;
    "Rows Removed by Filter"?: number; "Shared Hit Blocks": number; "Shared Read Blocks": number; Plans?: Node[] };
  const nodes = (plan: Node): Node[] => [plan, ...(plan.Plans ?? []).flatMap(nodes)];
  for (const added of [1_000, 49_000]) {
    await v.build(async () => {
      await pg.setup.query(`INSERT INTO state_events(seller_id,domain,batch_id,listing_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id)
        SELECT $1,v.domain,CASE WHEN v.domain='batch' THEN gen_random_uuid() END,CASE WHEN v.domain='listing' THEN gen_random_uuid() END,
          '합성','a','b',1,'system',clock_timestamp(),'합성',gen_random_uuid()
        FROM generate_series(1,$2::integer) CROSS JOIN (VALUES ('batch'),('listing')) v(domain)`, [owner.sellerId, added]);
    });
    await pg.setup.query("ANALYZE state_events");
    await new TenantTransactions(pg.db).run({ sellerId: owner.sellerId, actor: { type: "owner", id: owner.userId } }, async context => {
      const query = homeTargetClosureEvents(owner.sellerId, snapshot, [batch], [{ id: listing, version: "1" }]);
      const role = await sql<{ role: string; rls: boolean }>`SELECT current_user AS role,row_security_active('state_events') AS rls`.execute(context.tx);
      expect(role.rows[0]).toEqual({ role: "sellerorder_app", rls: true });
      const result = await sql<{ "QUERY PLAN": { Plan: Node }[] }>`EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) ${query}`.execute(context.tx);
      expect((await query.execute(context.tx)).rows.map(row => row.target).sort()).toEqual([batch, listing].sort());
      const reads = nodes(result.rows[0]!["QUERY PLAN"][0]!.Plan).filter(node => node["Relation Name"] === "state_events" && node["Actual Loops"] > 0);
      for (const column of ["batch_id", "listing_id"]) {
        const read = reads.find(node => node["Index Cond"]?.includes(column));
        expect(read, column).toBeDefined();
        expect(read!["Actual Rows"] + (read!["Rows Removed by Filter"] ?? 0)).toBe(1);
        expect(read!["Shared Hit Blocks"] + read!["Shared Read Blocks"]).toBeLessThan(12);
      }
      expect(reads.every(node => node["Index Cond"] !== undefined)).toBe(true);
      console.log(JSON.stringify({ historyAddedPerKind: added, reads }));
    });
  }
});

it("닫힌 품목명 할 일과 별개로 설정을 저장하고 같은 접수를 재생한다", async () => {
  const owner = await pg.owner("품목명 설정"), who = { seller: owner.sellerId, user: owner.userId };
  const data = await seedReadProvider(pg, owner);
  const { batch, supplier } = await seedTodayDispatch(pg, owner, data);
  const option = data.optionIds[0]!;
  const app = new OwnerApi(pg.db, new OwnerSessions(pg.manifestDigest, http.base));
  const item = (await pg.setup.query<{ order_item_id: string }>("SELECT order_item_id FROM po_lines WHERE batch_id=$1", [batch])).rows[0]!.order_item_id;
  await homeValues(pg, owner).build(() => pg.setup.query("UPDATE products SET default_supplier_id=$1 WHERE id=$2", [supplier, data.productIds[0]]));
  const exception = await tx(pg.setup, who, async () => {
    const version = await publish(pg.setup, supplier, undefined, columns());
    const exclusion = await insert(pg.setup, "po_exclusions", { seller_id: who.seller, batch_id: batch, order_item_id: item,
      reason: "양식 필수 칸 비어 있음", checked_at: await now(pg.setup) });
    const exception = await insert(pg.setup, "exceptions", { seller_id: who.seller, kind: "template_required_missing", cause_domain: "order_item",
      cause_id: item, category: "발주", immediate_action: false, due_at: hours(1), state: "열림" });
    await insert(pg.setup, "exception_targets", { seller_id: who.seller, exception_id: exception, order_item_id: item });
    await insert(pg.setup, "po_exclusion_template_columns", { seller_id: who.seller, exclusion_id: exclusion, batch_id: batch,
      supplier_id: supplier, template_version_id: version, exception_id: exception, column_position: 1 });
    return exception;
  });
  const { snapshot } = await summary(owner);
  const itemTask = async (basis: string) => (await page(owner, params(basis))).items.find(task => task.taskKind === "supplier_item_name_missing");
  expect(await itemTask(snapshot)).toMatchObject({ state: "열림" });
  await tx(pg.setup, who, async () => {
    const at = await now(pg.setup);
    await move(pg.setup, who.seller, "EXC-04", exception, { at, set: { resolved_at: at } });
  });
  const closedTask = await itemTask(snapshot);
  expect(closedTask).toMatchObject({ state: "자동해소됨", actions: [] });
  const closure = async () => (await pg.setup.query(`SELECT x.state,x.resolved_at::text,x.version,e.transition_id,e.actor_type,e.occurred_at::text
    FROM exceptions x JOIN state_events e ON e.seller_id=x.seller_id AND e.exception_id=x.id AND e.aggregate_version=x.version
    WHERE x.seller_id=$1 AND x.id=$2`, [who.seller, exception])).rows;
  const before = await closure();
  expect(before).toMatchObject([{ state: "자동해소됨", transition_id: "TRN-EXC-04", actor_type: "system" }]);

  const path = `/sales-options/${option}/supplier-item-names/${supplier}`, key = randomUUID();
  const settings = await (await http.get(path, owner.token)).json();
  const save = () => routeWebApi(new Request(`${http.base}/v1${path}`, { method: "PUT",
    headers: { cookie: `so_session=${owner.token}`, origin: http.base, "x-csrf-token": owner.csrf, "idempotency-key": key,
      "x-expected-revision": String(settings.optionRevision), "content-type": "application/json" },
    body: JSON.stringify({ itemName: "확정 품목명" }) }), () => app);
  const response = await save();
  expect(response.status).toBe(200);
  const saved = await response.json();
  expect(saved).toMatchObject({ itemName: "확정 품목명", optionRevision: settings.optionRevision + 1 });
  const replay = await save();
  expect(replay.status).toBe(200);
  expect(replay.headers.get("idempotency-replayed")).toBe("true");
  expect(await replay.json()).toEqual(saved);
  expect(await (await http.get(path, owner.token)).json()).toEqual(saved);
  expect(await closure()).toEqual(before);
  expect(await itemTask(snapshot)).toMatchObject({ id: closedTask!.id, state: "자동해소됨" });
  expect(await itemTask((await summary(owner)).snapshot)).toBeUndefined();
});

it("원문 판매 줄, 정본 처리 대상, 섞인 ID를 판매자 범위의 같은 스냅숏에서 고른다", async () => {
  const owner = await pg.owner("선택 조회"), other = await pg.owner("별도 판매자");
  const local = homeValues(pg, owner), foreign = homeValues(pg, other);
  const productNameRaw = `  가나 원문 ${"📦".repeat(150)}`, optionText = " ";
  const { source, first, second, linked, mapping } = await local.build(async () => {
    const source = await local.source(), { option } = await local.product("연결한 상품");
    const listing = await local.listing(productNameRaw, "재확인필요", undefined, { external_product_id: null, option_text_raw: optionText });
    const different = await local.listing(productNameRaw.normalize("NFC"), "발견됨", undefined, { external_product_id: null, option_text_raw: optionText });
    const linked = await addClaim(local, null, option);
    await addClaim(local, different);
    const mapping = await local.listing("외부 ID의 상품", "재확인필요");
    return { source, first: await addClaim(local, listing), second: await addClaim(local, listing), linked, mapping };
  });
  await foreign.build(async () => { await foreign.source(); await foreign.listing("다른 판매자 판매 줄", "발견됨"); });
  const { snapshot } = await summary(owner), foreignSnapshot = (await summary(other)).snapshot;
  const whole = await page(owner, params(snapshot)), foreignTask = (await page(other, params(foreignSnapshot))).items[0]!;
  const selected: Selection = { kind: "listing", relation: "unlinked_claim", salesSourceId: source,
    listingIdentity: { kind: "product_name", externalProductId: null, productNameRaw, optionText } };
  const picked = await page(owner, params(snapshot, selected));
  expect(picked).toMatchObject({ taskSelection: selected, coverage: "complete", total: { value: 2 } });
  expect(new Set(picked.items.map(task => task.target.id))).toEqual(new Set([first.claim, second.claim]));
  expect(picked).not.toHaveProperty("supplierTask");
  const mappingTasks = whole.items.filter(task => task.processingAction === "mapping");
  const mappingTarget = (await pg.setup.query<{ listing_external_product_id: string }>(
    "SELECT external_product_id AS listing_external_product_id FROM sales_listings WHERE id=$1", [mapping])).rows[0]!.listing_external_product_id;
  const connection = mappingTasks.find(task => task.target.listingIdentity?.externalProductId === mappingTarget)!;
  expect((await page(owner, params(snapshot, byTarget(connection)))).items.map(task => task.id)).toEqual([connection.id]);
  expect((await page(owner, params(snapshot, byTarget(picked.items[0]!)))).items.map(task => task.id)).toEqual([picked.items[0]!.id]);
  const linkedTask = whole.items.find(task => task.target.id === linked.claim)!;
  const missing = randomUUID(), ids = [foreignTask.id, linkedTask.id.toUpperCase(), missing, picked.items[0]!.id];
  const mixed = await page(owner, params(snapshot, byIds(...ids)));
  expect(mixed.taskSelection).toEqual(byIds(...ids.map(id => id.toLowerCase()).sort()));
  expect(mixed.items.map(task => task.id)).toEqual(whole.items.filter(task => [linkedTask.id, picked.items[0]!.id].includes(task.id)).map(task => task.id));
  expect(mixed.total.value).toBe(2);
  for (const [hidden, absent] of [[byIds(foreignTask.id), byIds(missing)], [
    byTarget(foreignTask), byTarget({ ...foreignTask, target: { ...foreignTask.target, salesSourceId: missing } }),
  ]] as const) {
    const hiddenPage = await page(owner, params(snapshot, hidden)), absentPage = await page(owner, params(snapshot, absent));
    expect(hiddenPage).toMatchObject({ coverage: "complete", items: [], total: { state: "known", value: 0 } });
    expect({ ...hiddenPage, taskSelection: absent }).toEqual(absentPage);
  }
  await rejects(owner, params(foreignSnapshot, byIds(foreignTask.id)), "INVALID_CURSOR");
  await rejects(other, params(snapshot, selected), "INVALID_CURSOR");
});

it("조건과 쪽 크기를 정규화하고 전체·상품·다른 조건 및 만료 cursor를 구별한다", async () => {
  const owner = await pg.owner("선택 cursor"), v = homeValues(pg, owner);
  const productId = await v.build(async () => {
    await v.source();
    const { product, option } = await v.product("쪽을 나누는 상품");
    for (let index = 0; index < 3; index++) await addClaim(v, null, option);
    return product;
  });
  const { snapshot, asOf } = await summary(owner), whole = await page(owner, params(snapshot, undefined, { limit: "1" }));
  const tail = await page(owner, params(snapshot, undefined, { cursor: whole.nextCursor! }));
  expect(whole).not.toHaveProperty("taskSelection");
  expect(whole).not.toHaveProperty("supplierTask");
  const ids = [whole.items[0]!, ...tail.items].map(task => task.id);
  const selected = byIds(...ids);
  const first = await page(owner, params(snapshot, selected, { limit: "1" }));
  expect(first).toMatchObject({ snapshot, asOf, total: { value: 3 }, hasMore: true, items: [{ id: ids[0] }] });
  const next = params(snapshot, undefined, { limit: "2", view: "tasks", scope: "all", cursor: first.nextCursor!,
    taskSelection: JSON.stringify({ ids: [...ids].reverse().map(id => id.toUpperCase()), kind: "task_ids" }, null, 2) });
  expect(await page(owner, next)).toMatchObject({ snapshot, asOf, coverage: first.coverage, taskSelection: byIds(...[...ids].sort()),
    total: first.total, hasMore: false, nextCursor: null, items: [{ id: ids[1] }, { id: ids[2] }] });
  expect(await page(owner, params(snapshot, selected, { category: "송장" }))).toMatchObject({ total: { value: 0 }, items: [] });
  expect(await page(owner, params(snapshot, selected, { filter: "remaining_todos", category: "클레임" }))).toMatchObject({ total: { value: 3 } });
  const productPage = await page(owner, params(snapshot, undefined, { productId, limit: "1" }));
  const firstCursor = first.nextCursor!;
  for (const query of [
    params(snapshot, selected, { cursor: whole.nextCursor! }), params(snapshot, selected, { cursor: productPage.nextCursor! }),
    params(snapshot, undefined, { cursor: firstCursor }), params(snapshot, byIds(ids[0]!), { cursor: firstCursor }),
    params(snapshot, selected, { cursor: firstCursor, filter: "urgent" }), params(snapshot, selected, { cursor: firstCursor, category: "클레임" }),
  ]) await rejects(owner, query, "INVALID_CURSOR");
  const malformed = [
    "", "[]", "{", "null", JSON.stringify({ kind: "task_ids", ids: [ids[0], ids[0]!.toUpperCase()] }),
    JSON.stringify({ kind: "task_ids", ids: [] }), JSON.stringify(byIds(...Array.from({ length: 101 }, () => randomUUID()))),
    JSON.stringify({ kind: "listing", relation: "unlinked_order", salesSourceId: randomUUID(), listingIdentity: null }),
    JSON.stringify({ kind: "processing_target", processingAction: "mapping", target: { kind: "listing_connection", id: "x", salesSourceId: null, listingIdentity: null } }),
    JSON.stringify({ kind: "processing_target", processingAction: "dispatch_time_missing", target: { kind: "supplier", id: "x", salesSourceId: null, listingIdentity: null } }),
  ];
  for (const value of malformed) await rejects(owner, params(snapshot, undefined, { taskSelection: value }), "BAD_REQUEST");
  const duplicate = params(snapshot, selected); duplicate.append("taskSelection", JSON.stringify(selected));
  const noSnapshot = params(snapshot, selected); noSnapshot.delete("homeSnapshot");
  for (const query of [duplicate, noSnapshot, params(snapshot, selected, { productId }), params(snapshot, selected, { view: "rows" }),
    params(snapshot, selected, { scope: "unrelated" })]) await rejects(owner, query, "BAD_REQUEST");
  const root = await rootId(snapshot);
  await v.build(async () => {
    await pg.setup.query(`WITH t AS MATERIALIZED (SELECT clock_timestamp()-interval '1 second' expiry)
      UPDATE read_snapshots SET as_of=t.expiry-interval '900 seconds',expires_at=t.expiry,forget_at=t.expiry+interval '1 day' FROM t WHERE id=$1`, [root]);
    await pg.setup.query("UPDATE read_snapshot_tokens t SET expires_at=s.expires_at,forget_at=s.forget_at FROM read_snapshots s WHERE t.snapshot_id=s.id AND s.id=$1", [root]);
  });
  await rejects(owner, next, "CURSOR_EXPIRED", 410);
  await rejects(owner, params(snapshot, byIds(ids[0]!), { cursor: firstCursor }), "INVALID_CURSOR");
});

it("read·job 범위를 정본의 일부로 비교한다", async () => {
  const owner = await pg.owner("연결 범위"), v = homeValues(pg, owner);
  await v.build(async () => { await v.source(); await v.remote("수집하는 판매처"); });
  const { snapshot } = await summary(owner), root = await rootId(snapshot);
  const connection = (await pg.setup.query<{ id: string }>("SELECT id FROM channel_connections WHERE seller_id=$1 AND state='연결됨'", [owner.sellerId])).rows[0]!.id;
  await v.build(async () => {
    for (const [position, kind, action, operation] of [[100, "collection_scope", "collection_retry", "order.collect"], [101, "collection_scope", "collection_retry", "claim.read"],
      [102, "operation_scope", "job_confirmation", "shipment.write"], [103, "operation_scope", "job_confirmation", "shipment.update"]] as const) {
      const evidence = await v.exception("connection", connection, "연결", null, false, { kind: `합성 ${position}` });
      await v.put("read_snapshot_tasks", { snapshot_id: root, position, target_kind: kind, target_id: connection, target_key: randomBytes(32),
        operation_kind: operation, action_key: action, category: "연결·실행기", urgent: false, relation: "unrelated", exception_ids: [evidence] });
    }
  });
  const whole = await page(owner, params(snapshot));
  const scoped = whole.items.filter(task => task.target.scope !== undefined);
  expect(scoped).toHaveLength(4);
  for (const task of scoped) {
    expect((await page(owner, params(snapshot, byTarget(task)))).items).toMatchObject([{ id: task.id, target: task.target }]);
    const unscoped = { ...task.target };
    delete unscoped.scope;
    expect((await page(owner, params(snapshot, byTarget({ ...task, target: unscoped })))).items).toEqual([]);
  }
});

it("저장된 미분류 줄이 상품·category·taskSelection 범위 밖이어도 세 응답을 모두 부분 확인으로 낮춘다", async () => {
  const owner = await pg.owner("저장된 미분류"), v = homeValues(pg, owner);
  const { product, outside } = await v.build(async () => {
    await v.source();
    const { product, option } = await v.product("확인된 상품"), outside = await v.product("미분류 상품");
    await addClaim(v, null, option);
    return { product, outside: outside.product };
  });
  const { snapshot, taskCoverage } = await summary(owner), root = await rootId(snapshot);
  expect(taskCoverage).toBe("complete");
  const before = await page(owner, params(snapshot));
  const taskId = before.items[0]!.id;
  await v.build(() => v.put("read_snapshot_tasks", { snapshot_id: root, action_key: "unclassified", target_kind: "product",
    target_id: outside, target_key: randomBytes(32), category: "발주·상품", relation: "product", urgent: false, position: 2, product_ids: [outside], derived_on_read: true }));
  expect((await pg.setup.query("SELECT state FROM read_snapshot_coverage WHERE snapshot_id=$1 AND dataset='tasks' AND checkpoint_id IS NULL", [root])).rows).toEqual([{ state: "complete" }]);
  for (const query of [params(snapshot, undefined, { productId: product }), params(snapshot, undefined, { category: "클레임" }), params(snapshot, byIds(taskId))]) {
    expect(await page(owner, query)).toMatchObject({ coverage: "partial", total: { value: null, state: "uncollected" }, items: [{ id: taskId }] });
  }
});

it.each([["외부 상품 ID", { external_product_id: "9".repeat(101) }], ["옵션", { option_text_raw: "옵".repeat(501) }]] as const)(
  "긴 연결 줄도 조건 없는 홈에서 함께 반환한다 (%s)", async (label, longField) => {
    const owner = await pg.owner(`긴 연결 줄 ${label}`), v = homeValues(pg, owner);
    await v.build(async () => {
      await v.source();
      await v.listing("긴 판매 줄", "재확인필요", undefined, longField);
      await v.listing("보통 판매 줄", "재확인필요");
    });
    const home = await summary(owner);
    expect(home.taskCoverage).toBe("complete");
    // 기존 소비자는 이 원문을 표시한다. 이번 회귀 시험은 조건 없는 응답의 기존 동작을 확인한다.
    const response = await http.get(`/home/tasks?${params(home.snapshot)}`, owner.token);
    expect(response.status).toBe(200);
    const all: Page = await response.json();
    expect(all).toMatchObject({ coverage: "complete", total: { value: 2 } });
    expect(all.items.every(task => task.relation === "unlinked_sale")).toBe(true);
    const key = "external_product_id" in longField ? { externalProductId: longField.external_product_id } : { optionText: longField.option_text_raw };
    expect(all.items).toContainEqual(expect.objectContaining({ target: expect.objectContaining({ listingIdentity: expect.objectContaining(key) }) }));
    const rowsResponse = await http.get(`/home/tasks?${params(home.snapshot, undefined, { view: "rows" })}`, owner.token);
    expect(rowsResponse.status).toBe(200);
    const rows: S["HomeTaskRowPage"] = await rowsResponse.json();
    expect(rows).toMatchObject({ coverage: "complete", total: { value: 2 } });
    expect(rows.items.map(row => row.displayName).sort()).toEqual(["긴 판매 줄", "보통 판매 줄"]);
  },
);

it("다른 트랜잭션에서 닫히고 새로 열린 일의 부재와 재등장을 홈 기준별로 읽는다", async () => {
  const owner = await pg.owner("정본 대상 재조회"), v = homeValues(pg, owner);
  const original = await v.build(async () => {
    await v.source();
    const { option } = await v.product("다시 열리는 일의 상품");
    return addClaim(v, null, option);
  });
  const first = await summary(owner), old = (await page(owner, params(first.snapshot))).items[0]!, target = byTarget(old);
  await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
  try {
    await pg.setup.query("UPDATE exceptions SET state='해결됨',resolved_at=clock_timestamp() WHERE id=$1", [original.exception]);
    expect((await page(owner, params(first.snapshot, target))).items).toMatchObject([{ id: old.id }]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const closed = await summary(owner);
  expect(closed.asOf > first.asOf).toBe(true);
  expect(await page(owner, params(closed.snapshot, target))).toMatchObject({ coverage: "complete", total: { value: 0 }, items: [] });
  await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
  try {
    await v.exception("claim", original.claim, "클레임", null, false);
    expect((await page(owner, params(closed.snapshot, target))).items).toEqual([]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const reopened = await summary(owner);
  expect(reopened.asOf > closed.asOf).toBe(true);
  const [oldPage, closedPage, newPage, obsoleteId] = await Promise.all([
    page(owner, params(first.snapshot, target)), page(owner, params(closed.snapshot, target)), page(owner, params(reopened.snapshot, target)),
    page(owner, params(reopened.snapshot, byIds(old.id))),
  ]);
  expect(oldPage.items[0]!.id).toBe(old.id);
  expect(closedPage.items).toEqual([]);
  expect(obsoleteId.items).toEqual([]);
  expect(newPage).toMatchObject({ coverage: "complete", total: { value: 1 }, items: [{ target: old.target, processingAction: old.processingAction }] });
  expect(newPage.items[0]!.id).not.toBe(old.id);
});

it("공급처의 이름은 현재 인가로 확인하고 대기 수·기한은 같은 스냅숏의 표시줄과 일치시킨다", async () => {
  const owner = await pg.owner("발주 시각 없음"), v = homeValues(pg, owner), due = hours(10);
  const { product, supplier } = await v.build(async () => {
    await v.source();
    const { product, option } = await v.product("발주 대기 중인 상품"), supplier = await v.supplier("원래 공급처 이름");
    const batch = await v.batch(supplier, [await v.order(option, "발주대기", { due })], hours(22));
    await v.exception("batch", batch, "발주", due, true, { kind: "dispatch_after_due" });
    return { product, supplier };
  });
  const { snapshot } = await summary(owner), root = await rootId(snapshot);
  const addWaiting = async (supplierId: string, position: number, count: number | null) => {
    const evidence = await v.exception("supplier", supplierId, "발주", due, false, { kind: "dispatch_time_missing" });
    return v.put("read_snapshot_tasks", { snapshot_id: root, action_key: "dispatch_time_missing",
      target_kind: "supplier", target_id: supplierId, target_key: randomBytes(32), category: "발주·상품", relation: "product",
      urgent: false, position, product_ids: [product], exception_ids: [evidence], facts_version: 1,
      waiting_order_count: count, earliest_shipping_due_at: count ? due : null });
  };
  const taskId = await v.build(() => addWaiting(supplier, 100, 7));
  const supplySelection = (id: string): Selection => ({ kind: "processing_target", processingAction: "dispatch_time_missing",
    target: { kind: "supplier", id, salesSourceId: null, listingIdentity: null } });
  const found = await page(owner, params(snapshot, supplySelection(supplier.toUpperCase())));
  expect(found).toMatchObject({ taskSelection: supplySelection(supplier), total: { value: 1 }, coverage: "complete",
    items: [{ id: taskId, taskKind: "dispatch_time_missing" }],
    supplierTask: { taskKind: "dispatch_time_missing", supplierId: supplier, supplierName: "원래 공급처 이름", orderCount: 7, scheduledAt: null, earliestDeadline: when(due) } });
  const rows = await read<S["HomeTaskRowPage"]>(owner, `/home/tasks?homeSnapshot=${snapshot}&view=rows`, "HomeTaskRowPage");
  expect(rows.items.find(row => row.taskId === taskId)?.supplierTask).toEqual(found.supplierTask);
  await v.build(() => pg.setup.query("UPDATE suppliers SET name='바뀐 공급처 이름' WHERE id=$1", [supplier]));
  expect((await page(owner, params(snapshot, supplySelection(supplier)))).supplierTask).toEqual({ ...found.supplierTask, supplierName: "바뀐 공급처 이름" });
  expect(await page(owner, params(snapshot, supplySelection(supplier), { filter: "urgent" }))).toMatchObject({ supplierTask: null, total: { value: 0 }, items: [] });
  expect(await page(owner, params(snapshot, supplySelection(randomUUID())))).toMatchObject({ supplierTask: null, total: { value: 0 }, items: [] });
  const unknown = await v.build(async () => {
    const id = await v.supplier("대기 수 미확인 공급처");
    await addWaiting(id, 101, null);
    return id;
  });
  expect(await page(owner, params(snapshot, supplySelection(unknown)))).toMatchObject({ coverage: "partial", supplierTask: null,
    total: { value: null, state: "uncollected" }, items: [{ taskKind: "dispatch_time_missing" }] });
  expect(await read<S["HomeTaskRowPage"]>(owner, `/home/tasks?homeSnapshot=${snapshot}&view=rows`, "HomeTaskRowPage")).toMatchObject({
    coverage: "partial", total: { value: null, state: "uncollected" }, groupCounts: null,
  });
});
