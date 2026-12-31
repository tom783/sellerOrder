import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { S } from "../src/read-model.ts";
import { homeValues, hours, when } from "./fixtures/home-values.ts";
import { problemResponseErrors, schemaErrors } from "./fixtures/openapi-schema.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { fixture } from "./pg-fixture.ts";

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
