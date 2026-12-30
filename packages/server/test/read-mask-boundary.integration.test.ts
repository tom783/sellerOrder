import { sql, type CompiledQuery } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { unknownValues } from "../src/home-task-facts.ts";
import { HomeReadRepository, type HomeFacts, type TaskFact } from "../src/read-home.ts";
import type { S } from "../src/read-model.ts";
import { ReadProvider } from "../src/read-provider.ts";
import { fixture } from "./pg-fixture.ts";
import { homeValues, hours } from "./fixtures/home-values.ts";
import { schemaErrors } from "./fixtures/openapi-schema.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";

type Owner = Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
type Page = { items: unknown[]; nextCursor: string | null; valueAsOf?: string };
const personal = ["합성 수취인 387", "010-0000-0387", "합성 배송주소 387", "합성 배송메모 387", "합성 수취인 387.xlsx"];
let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;

class StoredFollowup extends HomeReadRepository {
  readonly rows = new Map<string, TaskFact[]>();
  override async load(...args: Parameters<HomeReadRepository["load"]>): Promise<HomeFacts> {
    const home = await super.load(...args);
    return { ...home, tasks: [...home.tasks, ...(this.rows.get(args[0].sellerId) ?? [])] };
  }
}

class BoundaryReads extends ReadProvider {
  checkedAt?: string;
  override async listHomeTasks(...args: Parameters<ReadProvider["listHomeTasks"]>) {
    if (this.checkedAt) {
      const { tx } = args[0];
      // 시험 세션의 함수 이름 해석만 바꾼다. DB 서버의 시계, 보존 함수, 토큰 만료는 그대로다.
      await sql`select set_config('search_path','mask_test,pg_catalog,public',true),
        set_config('mask_test.checked_at',${this.checkedAt},true)`.execute(tx);
    }
    return super.listHomeTasks(...args);
  }
}

const followupSource = new StoredFollowup();
const reads = new BoundaryReads(undefined, followupSource);
let queries: CompiledQuery[] = [];
beforeAll(async () => {
  pg = await fixture();
  await pg.setup.query(`CREATE SCHEMA mask_test;
    CREATE FUNCTION mask_test.clock_timestamp() RETURNS timestamptz LANGUAGE sql VOLATILE
      AS $$ SELECT current_setting('mask_test.checked_at')::timestamptz $$;
    GRANT USAGE ON SCHEMA mask_test TO sellerorder_app`);
  const executor = pg.db.getExecutor();
  const db = pg.db.withPlugin({
    transformQuery({ node, queryId }) { queries.push(executor.compileQuery(node, queryId)); return node; },
    async transformResult({ result }) { return result; },
  });
  http = await readProviderHttp({ ...pg, db }, reads);
});
afterAll(async () => { await http?.close(); await pg?.close(); });

async function get<T>(owner: Owner, schema: string, path: string): Promise<T> {
  const response = await http.get(path, owner.token);
  const data = await response.json();
  expect(response.status, JSON.stringify(data)).toBe(200);
  expect(schemaErrors(schema, data), path).toEqual([]);
  for (const value of personal) expect(JSON.stringify(data), path).not.toContain(value);
  return data;
}

function withoutCursor<T extends { nextCursor: string | null }>(page: T) {
  return { ...page, nextCursor: page.nextCursor !== null };
}

async function seed(owner: Owner, due: string) {
  const v = homeValues(pg, owner);
  return v.build(async () => {
    const source = await v.source(), products: string[] = [], items: string[] = [], followups: TaskFact[] = [];
    for (const kind of ["가림 기한", "미수집", "모름", "물리 파기 완료"]) {
      const { option, product } = await v.product(kind); products.push(product);
      const state = kind === "미수집" || kind === "물리 파기 완료" ? "수취인가림" : "발송처리완료";
      const { item } = await v.order(option, state, { run: { ended_at: hours(-2) },
        item: { recipient_not_collected: kind === "미수집" } }); items.push(item);
      const claim = await v.claim(item, "return", "거부완료", null, null, { closed_at: hours(-1) });
      const evidence = await v.exception("order_item", item, "클레임", null, false, { state: "해결됨", resolved_at: hours(-1) });
      followups.push({ action: "send_back_to_customer", kind: "order_item", target: item, operation: null, category: "클레임",
        urgent: false, dueAt: null, relation: "product", products: [product], exceptions: [evidence], listings: [], jobs: [],
        values: { ...unknownValues(), claimTask: "send_back_to_customer", claimType: "return", claimState: "거부완료", claimId: claim, claimShipped: true, badgeKind: "return_check" } });
      if (kind === "가림 기한") {
        await v.put("order_recipients", { order_item_id: item, privacy_state: "보관", mask_due_at: due,
          encrypted_name: Buffer.from(personal[0]!), encrypted_phone: Buffer.from(personal[1]!), encrypted_address: Buffer.from(personal[2]!), encrypted_memo: Buffer.from(personal[3]!) });
        const asset = await v.put("file_assets", { purpose: "order_file", object_key: personal[4], contains_pii: true,
          delete_due_at: due, content_hash: "가림 경계 합성 파일", inspection_state: "사용가능",
          verified_media_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", verified_byte_size: 1, checked_at: hours(0) });
        await v.put("asset_order_items", { asset_id: asset, order_item_id: item });
      }
      // 미수집 근거와 가림 행을 함께 넣어 어느 값을 먼저 쓰는지 시험한다.
      if (kind === "물리 파기 완료" || kind === "미수집") {
        await v.put("order_recipients", { order_item_id: item, privacy_state: "가림", mask_due_at: hours(-2), masked_at: hours(-1) });
      }
      await v.listing(kind, "발견됨");
    }
    const supplier = await v.supplier("가림과 무관한 공급처");
    await v.batch(supplier, [], hours(0));
    followupSource.rows.set(owner.sellerId, followups);
    return { source, products, items };
  });
}

async function addHistory(owner: Owner, source: string, count: number) {
  const v = homeValues(pg, owner);
  await v.build(async () => {
    await pg.setup.query(`WITH historical_orders AS (
      INSERT INTO orders(seller_id,sales_source_id,external_order_id,origin,ordered_at)
      SELECT $1,$2,gen_random_uuid()::text,'manual',now()-interval '1 year' FROM generate_series(1,$3::integer) RETURNING id
    ), historical_items AS (
      INSERT INTO order_items(seller_id,order_id,sales_source_id,external_order_item_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at)
      SELECT $1,id,$2,id::text,1,'listing','과거 주문','','합성','SALE',now()-interval '1 year' FROM historical_orders RETURNING id
    ), historical_runs AS (
      INSERT INTO fulfillment_runs(seller_id,order_item_id,kind,state,option_snapshot,components_snapshot,ended_at)
      SELECT $1,id,'primary','수취인가림','{}','[]',now()-interval '1 year' FROM historical_items
    )
    INSERT INTO order_recipients(seller_id,order_item_id,privacy_state,mask_due_at,masked_at)
    SELECT $1,id,'가림',now()-interval '1 year',now()-interval '1 year' FROM historical_items`, [owner.sellerId, source, count]);
  });
  await pg.setup.query("ANALYZE order_items, order_recipients");
}

type Plan = {
  "Relation Name"?: string; "Actual Rows": number; "Actual Loops": number; "Rows Removed by Filter"?: number;
  "Rows Removed by Index Recheck"?: number; Plans?: Plan[];
};
function readRows(plan: Plan): number {
  const visited = plan["Relation Name"] ? plan["Actual Loops"] * (plan["Actual Rows"] + (plan["Rows Removed by Filter"] ?? 0) + (plan["Rows Removed by Index Recheck"] ?? 0)) : 0;
  return visited + (plan.Plans ?? []).reduce((sum, child) => sum + readRows(child), 0);
}

async function maskingRows(owner: Owner, expectedItems: string[]) {
  const masking = queries.filter(query => /\border_recipients\b/i.test(query.sql));
  expect(masking).toHaveLength(1);
  const query = masking[0]!;
  expect(query.parameters.filter(Array.isArray)).toEqual([expectedItems]);
  expect(query.sql).not.toMatch(/encrypted_|phone_kind|privacy_state|\bselect\s+\*/i);
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_app");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    const result = await pg.setup.query<{ "QUERY PLAN": { Plan: Plan }[] }>(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query.sql}`, [...query.parameters]);
    return readRows(result.rows[0]!["QUERY PLAN"][0]!.Plan);
  } finally { await pg.setup.query("ROLLBACK"); }
}

it("기한 직전·정확히·직후에 같은 HTTP 토큰을 쓰고 그 쪽의 가림 표시만 바꾼다", async () => {
  const owner = await pg.owner("가림 경계 판매자");
  const { rows: [time] } = await pg.setup.query<{ before: string; due: string; after: string }>(`WITH t AS (SELECT clock_timestamp()+interval '1 hour' AS due)
    SELECT (due-interval '1 microsecond')::text AS before,due::text,(due+interval '1 microsecond')::text AS after FROM t`);
  const { source, products, items } = await seed(owner, time!.due);
  const history = 1_024;
  await addHistory(owner, source, history);
  const summary = await get<S["HomeSummary"]>(owner, "HomeSummary", "/home/summary");
  // 기발급 스냅샷이 갖고 있던 표시를 반대로 둬도 읽을 때의 원천만 사용한다.
  await homeValues(pg, owner).build(() => pg.setup.query(`UPDATE read_snapshot_tasks t SET recipient_masked=t.target_id=$2
    FROM read_snapshot_tokens k WHERE k.id=$1 AND t.snapshot_id=k.snapshot_id AND t.claim_task='send_back_to_customer'`, [summary.snapshot, items[0]]));

  const taskPath = `/home/tasks?homeSnapshot=${summary.snapshot}&category=${encodeURIComponent("클레임")}&limit=1`;
  const taskSchema = "HomeTaskPage";
  reads.checkedAt = time!.before;
  const pagePaths = [taskPath], before: S["HomeTaskPage"][] = [];
  for (const path of pagePaths) {
    const page = await get<S["HomeTaskPage"]>(owner, taskSchema, path);
    before.push(page);
    if (page.nextCursor) pagePaths.push(`${taskPath}&cursor=${page.nextCursor}`);
    expect(pagePaths.length).toBeLessThanOrEqual(items.length);
  }
  expect(Object.fromEntries(before.map(page => [page.items[0]!.target.id, page.items[0]!.detail?.recipientMasked])))
    .toEqual({ [items[0]!]: false, [items[1]!]: false, [items[2]!]: null, [items[3]!]: true });
  const targetPage = pagePaths[before.findIndex(page => page.items[0]?.target.id === items[0])]!;
  queries = [];
  await get(owner, taskSchema, targetPage);
  const shortRead = await maskingRows(owner, [items[0]!]);
  expect(shortRead).toBe(2);

  const sales = await get<S["HomeProductSalesPage"]>(owner, "HomeProductSalesPage", "/home/product-sales?limit=1");
  const product = await get<S["ProductPage"]>(owner, "ProductPage", "/products?limit=1");
  const connections = await get<S["ListingConnectionRowPage"]>(owner, "ListingConnectionRowPage", "/listing-connection-rows?limit=1");
  const rowsPath = `/home/tasks?view=rows&homeSnapshot=${summary.snapshot}&limit=1`;
  const rows = await get<S["HomeTaskRowPage"]>(owner, "HomeTaskRowPage", rowsPath);
  for (const page of [sales, product, connections, rows]) expect(page.nextCursor).not.toBeNull();
  const unchanged = [
    ["HomeSummary", `/home/summary?homeSnapshot=${summary.snapshot}`],
    ["HomeTaskRowPage", `${rowsPath}&cursor=${rows.nextCursor}`],
    ["HomeDispatchPage", `/home/dispatches?homeSnapshot=${summary.snapshot}`],
    ["HomeProductDispatches", `/home/products/${products[0]}/dispatches?homeSnapshot=${summary.snapshot}`],
    ["HomeProductSalesPage", `/home/product-sales?salesSnapshot=${sales.snapshot}&limit=1&cursor=${sales.nextCursor}`],
    ["ProductPage", `/products?limit=1&cursor=${product.nextCursor}`],
    ["ListingConnectionRowPage", `/listing-connection-rows?limit=1&cursor=${connections.nextCursor}`],
  ] as const;
  const frozen = ({ valueAsOf, ...data }: Page) => {
    // 상품별 발주 값의 조회 시각만 현재다. 그 목록의 구성과 수는 계속 비교한다.
    if (valueAsOf !== undefined) expect(Number.isFinite(Date.parse(valueAsOf))).toBe(true);
    return Object.hasOwn(data, "nextCursor") ? withoutCursor(data) : data;
  };
  queries = [];
  const previous = await Promise.all(unchanged.map(async ([schema, path]) => frozen(await get<Page>(owner, schema, path))));
  expect(queries.filter(query => /\border_recipients\b/i.test(query.sql))).toHaveLength(0);

  for (const checkedAt of [time!.due, time!.after]) {
    reads.checkedAt = checkedAt;
    for (const [index, path] of pagePaths.entries()) {
      const page = await get<S["HomeTaskPage"]>(owner, taskSchema, path);
      const expected = structuredClone(before[index]!);
      if (expected.items[0]!.target.id === items[0]) expected.items[0]!.detail!.recipientMasked = true;
      expect(withoutCursor(page)).toEqual(withoutCursor(expected));
      if (index === 0 && page.nextCursor) {
        const next = await get<S["HomeTaskPage"]>(owner, taskSchema, `${taskPath}&cursor=${page.nextCursor}`);
        expect(next.items.map(task => task.id)).toEqual(before[index + 1]!.items.map(task => task.id));
      }
    }
    expect(await Promise.all(unchanged.map(async ([schema, path]) => frozen(await get<Page>(owner, schema, path))))).toEqual(previous);
    const { rows: [recipient] } = await pg.setup.query("SELECT masked_at, encrypted_address IS NOT NULL AS retained FROM order_recipients WHERE order_item_id=$1", [items[0]]);
    expect(recipient).toEqual({ masked_at: null, retained: true });
  }

  await addHistory(owner, source, 11 * history);
  queries = [];
  await get(owner, taskSchema, targetPage);
  expect(await maskingRows(owner, [items[0]!])).toBe(shortRead);
  queries = [];
  expect(await Promise.all(unchanged.map(async ([schema, path]) => frozen(await get<Page>(owner, schema, path))))).toEqual(previous);
  expect(queries.filter(query => /\border_recipients\b/i.test(query.sql))).toHaveLength(0);
  reads.checkedAt = undefined;
});

it("옵션·판매 줄·판매처 보관 시 기존 토큰을 사용하는 10개 경로 모두에서 요청을 거절한다", async () => {
  const owner = await pg.owner("보관 경계 판매자"), v = homeValues(pg, owner);
  const { product, retired } = await v.build(async () => {
    await v.source();
    const products: string[] = [];
    for (let index = 0; index < 3; index++) {
      const { product, option } = await v.product(`상품 ${index}`);
      products.push(product);
      const listing = await v.listing(`연결된 판매 ${index}`, "연결됨", option);
      await v.listing(`연결할 판매 ${index}`, "발견됨");
      const order = await v.order(option, "발주대기", { due: hours(5), item: { listing_id: listing } });
      await v.batch(await v.supplier(`공급처 ${index}`), [order], hours(0));
      const tracking = await v.order(option, "송장오류", { due: hours(6), item: { listing_id: listing } });
      await v.exception("order_item", tracking.item, "송장", hours(6), true);
    }
    // 현재 읽는 상품과 무관한 행을 바꿔 토큰 지문 자체가 거절하는지 확인한다.
    const { option } = await v.product("여분 상품");
    const listing = await v.listing("여분 판매 줄", "연결됨", option);
    const source = await v.put("sales_sources", { kind: "manual", label: "여분 판매처" });
    return { product: products[0]!, retired: [["sale_options", option], ["sales_listings", listing], ["sales_sources", source]] as const };
  });
  const { snapshot } = await get<S["HomeSummary"]>(owner, "HomeSummary", "/home/summary");
  const home = `homeSnapshot=${snapshot}`;
  const sales = await get<S["HomeProductSalesPage"]>(owner, "HomeProductSalesPage", "/home/product-sales?limit=1");
  expect(sales.nextCursor).not.toBeNull();
  const salesPath = `/home/product-sales?salesSnapshot=${sales.snapshot}&limit=1`;
  const next = async (schema: string, path: string) => {
    const { nextCursor } = await get<Page>(owner, schema, path);
    expect(nextCursor, path).not.toBeNull();
    return `${path}&cursor=${nextCursor}`;
  };
  const paths = [
    `/home/summary?${home}`,
    await next("HomeTaskPage", `/home/tasks?${home}&limit=1`),
    await next("HomeTaskRowPage", `/home/tasks?view=rows&${home}&limit=1`),
    await next("HomeDispatchPage", `/home/dispatches?${home}&limit=1`),
    `/home/products/${product}/dispatches?${home}`,
    await next("ProductPage", `/products?homeFilter=urgent&${home}&limit=1`),
    await next("ProductPage", "/products?limit=1"),
    salesPath,
    `${salesPath}&cursor=${sales.nextCursor}`,
    await next("ListingConnectionRowPage", "/listing-connection-rows?limit=1"),
  ];
  for (const path of paths) {
    const response = await http.get(path, owner.token);
    expect(response.status, path).toBe(200);
    await response.json();
  }
  for (const [table, id] of retired) {
    await v.build(() => pg.setup.query(`UPDATE ${table} SET retired_at=clock_timestamp() WHERE id=$1`, [id]));
    try {
      for (const path of paths) {
        const response = await http.get(path, owner.token);
        expect.soft(response.status, `${table} ${path}`).toBe(400);
        expect.soft(await response.json(), `${table} ${path}`).toMatchObject({ code: "INVALID_CURSOR" });
      }
    } finally {
      await v.build(() => pg.setup.query(`UPDATE ${table} SET retired_at=NULL WHERE id=$1`, [id]));
    }
  }
});
