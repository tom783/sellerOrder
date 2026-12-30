import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { environment, outcome, blocked } from "./g11-test-env.ts";
import { fixture, templateContext } from "./supplier-template-test.ts";
import { id, insert as baseInsert } from "./g11-fixture.ts";
import * as access from "./auth-read-access-fixture.ts";

const { f } = access, e = await environment("readsnapshot");
const insert: typeof baseInsert = (db, table, values) => baseInsert(db, table, table === "read_snapshots" ? { request_fingerprint_salt: randomBytes(32), ...values } : values);
const saltedHash = (salt: Buffer, value: string) => createHash("sha256").update("sellerOrder.read-request.v2\0").update(salt).update(value, "utf8").digest();
const hash = (v: string) => createHash("sha256").update(v).digest();
const revenue = (amount: number | null, cost: number | null = null) => ({ sales_amount: amount, supply_cost_amount: cost, sales_less_supply_cost: cost === null || amount === null ? null : amount - cost, unknown_amount_count: amount === null ? 1 : 0, missing_cost_sale_count: cost === null ? 1 : 0, cancel_count: 0, return_count: 0, stale: false });
const salesFingerprint = (from: Date, to: Date, sort: string, salt: Buffer) => saltedHash(salt,JSON.stringify(["sellerOrder.read-request", 2, "listHomeProductSales", null, null, from.toISOString(), to.toISOString(), null, null, sort, null, null, null, null]));
try {
  await e.migrate();
  const db = await e.client(), app = await e.client("sellerorder_app"), cleanup = await e.client("sellerorder_cleanup");
  const cleanupIndexes = (await db.query("SELECT indexname,indexdef FROM pg_indexes WHERE indexname IN ('read_snapshots_expiry','read_snapshot_tokens_forget') ORDER BY indexname")).rows;
  assert.match(cleanupIndexes.find(x => x.indexname === "read_snapshots_expiry")!.indexdef, /\(seller_id, expires_at, id\)/);
  assert.match(cleanupIndexes.find(x => x.indexname === "read_snapshot_tokens_forget")!.indexdef, /\(seller_id, forget_at, id\)/);
  const appPid = (await app.query("SELECT pg_backend_pid() pid")).rows[0].pid as number;
  const controlPid = (await db.query("SELECT pg_backend_pid() pid")).rows[0].pid as number;
  await db.query("BEGIN"); const a = await fixture(db), b = await fixture(db); await templateContext(db, a, "sellerorder_owner");
  const listing = await insert(db, "sales_listings", { seller_id: a.seller, sales_source_id: a.source, source_listing_key: id(), product_name_raw: "상품", option_text_raw: "", mapping_state: "발견됨" });
  const channelSource = await insert(db, "sales_sources", { seller_id: a.seller, kind: "toss", label: "수집 범위 합성" });
  const connection = await insert(db, "channel_connections", { seller_id: a.seller, sales_source_id: channelSource, provider: "toss", external_account_id: id(), credential_generation: 1, state: "미연결" });
  const skipped: { job: string; event: string }[] = [];
  for (let n = 0; n < 2; n++) {
    const deadline = new Date(Date.now() - 60000), scheduled = new Date(deadline.getTime() - 1800000);
    const job = await insert(db, "jobs", { seller_id: a.seller, kind: "order.collect", read_write: "read", method: "api", execution_location: "server", connection_id: connection, scheduled_at: scheduled, available_at: scheduled, idempotency_key: id(), policy_revision: "RS", state: "예약됨", input_revision: 0 });
    await insert(db, "job_input_snapshots", { seller_id: a.seller, job_id: job, kind: "order.collect", input_revision: 0, policy_revision: "RS", initial_scheduled_at: scheduled, read_deadline_at: deadline, enqueue_cause: "scheduled", query_start: new Date(scheduled.getTime() - 3600000), query_end: scheduled, status_policy_revision: "RS" });
    const changed = (await db.query("UPDATE jobs SET state='건너뜀',version=version+1 WHERE id=$1 RETURNING version", [job])).rows[0];
    const event = await insert(db, "state_events", { seller_id: a.seller, domain: "job", job_id: job, transition_id: "TRN-JOB-20", from_state: "예약됨", to_state: "건너뜀", aggregate_version: changed.version, actor_type: "system", occurred_at: new Date(), policy_revision: "RS", correlation_id: id(), reason_code: "read_deadline_passed" });
    skipped.push({ job, event });
  }
  const delayed = await insert(db, "exceptions", { seller_id: a.seller, kind: "collection_delayed", cause_domain: "connection", cause_id: connection, category: "연결·실행기", read_operation_kind: "order.collect", immediate_action: false, state: "열림" });
  for (const skip of skipped) await insert(db, "exception_job_evidence", { seller_id: a.seller, exception_id: delayed, job_id: skip.job, state_event_id: skip.event, role: "opening_skip" });
  const jobException = await insert(db, "exceptions", { seller_id: a.seller, kind: "human_check_timeout", cause_domain: "job", cause_id: skipped[0]!.job, category: "연결·실행기", immediate_action: false, state: "열림" });
  const bulk = (await db.query("INSERT INTO products(seller_id,name) SELECT $1,'크기 합성 '||n FROM generate_series(1,1000) n RETURNING id", [a.seller])).rows.map(x => x.id as string);
  await db.query("COMMIT");
  async function begin(client = app, role = "sellerorder_app", who = a, isolation = "REPEATABLE READ") {
    assert(["REPEATABLE READ", "READ COMMITTED"].includes(isolation));
    await client.query(`BEGIN ISOLATION LEVEL ${isolation}`); await client.query(`SET LOCAL ROLE ${role}`);
    await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]);
  }
  async function negative(code: string, f: () => Promise<unknown>) {
    await app.query("SAVEPOINT rejected"); const result = await outcome(f());
    assert.equal(result.error?.code, code, result.error?.message ?? "거부가 없음"); await app.query("ROLLBACK TO SAVEPOINT rejected");
  }
  async function header(kind = "home", period: Record<string, unknown> = {}) {
    let connectionToken: string | undefined;
    if (kind === "home") {
      const source = await insert(app, "read_snapshots", { seller_id: a.seller, actor_user_id: a.user, kind: "connection_rows", visibility_digest: hash("인가판") });
      connectionToken = await insert(app, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: source, kind: "listing_connection_rows" });
      await insert(app, "read_snapshot_coverage", { seller_id: a.seller, snapshot_id: source, dataset: "connection_rows", state: "uncollected", stale: true });
    }
    return insert(app, "read_snapshots", { seller_id: a.seller, actor_user_id: a.user, kind, visibility_digest: hash("인가판"), connection_token_id: connectionToken, ...period });
  }
  async function complete(snapshot: string, sales = false) {
    const tokens: Record<string, string> = {};
    for (const kind of sales ? ["product_sales"] : ["home"]) {
      const period = sales ? (await app.query("SELECT display_from,display_to,request_fingerprint_salt FROM read_snapshots WHERE id=$1", [snapshot])).rows[0] : null;
      tokens[kind] = await insert(app, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: snapshot, kind, ...(period ? { request_digest: salesFingerprint(period.display_from, period.display_to, "urgent_first", period.request_fingerprint_salt), sort: "urgent_first" } : {}) });
    }
    if (!sales) tokens.listing_connection_rows = (await app.query("SELECT connection_token_id FROM read_snapshots WHERE id=$1", [snapshot])).rows[0].connection_token_id;
    for (const dataset of sales ? ["products", "sales"] : ["products", "tasks", "dispatches"])
      await insert(app, "read_snapshot_coverage", { seller_id: a.seller, snapshot_id: snapshot, dataset, state: "uncollected", stale: true });
    return tokens;
  }
  const lock = (token: string, kind = "home", visibility = hash("인가판"), request: Buffer | null = null) => app.query("SELECT * FROM so_lock_read_snapshot($1,$2,$3,$4)", [token, kind, visibility, request]);
  const productRow = (snapshot: string, extra: Record<string, unknown> = {}) => ({ seller_id: a.seller, snapshot_id: snapshot, product_id: a.product, product_name: "공급가 상품", normalized_name: "공급가 상품", registered_position: 1, urgent_position: 1, work_position: 1, work_revenue: revenue(0, 0), ...extra });
  // 격리 owner만 합성 과거 시각을 만든다. 런타임에 TTL override/테스트 우회 함수는 없다.
  async function clockBoundary(snapshot: string | string[], secondsUntilExpiry: number) {
    const roots = Array.isArray(snapshot) ? snapshot : [snapshot];
    await db.query("BEGIN"); await db.query("ALTER TABLE read_snapshots DISABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens DISABLE TRIGGER read_snapshot_guard");
    await db.query("WITH t AS MATERIALIZED(SELECT clock_timestamp()+$2*interval '1 second' v) UPDATE read_snapshots SET as_of=t.v-interval '900 seconds',expires_at=t.v,forget_at=t.v+interval '86400 seconds' FROM t WHERE id=ANY($1::uuid[])", [roots, secondsUntilExpiry]);
    await db.query("UPDATE read_snapshot_tokens t SET expires_at=s.expires_at,forget_at=s.expires_at+interval '86400 seconds' FROM read_snapshots s WHERE s.id=ANY($1::uuid[]) AND t.snapshot_id=s.id", [roots]);
    await db.query("ALTER TABLE read_snapshots ENABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens ENABLE TRIGGER read_snapshot_guard"); await db.query("COMMIT");
  }
  await app.query("BEGIN"); await templateContext(app, a); await negative("25001", () => header()); await app.query("ROLLBACK");
  await begin(); const snapshot = await header(); const tokens = await complete(snapshot);
  const connectionSnapshot = (await app.query("SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1", [tokens.listing_connection_rows])).rows[0].snapshot_id as string;
  assert.notEqual(connectionSnapshot, snapshot);
  assert.deepEqual((await app.query("SELECT count(DISTINCT as_of)::int n,count(DISTINCT build_xid)::int x FROM read_snapshots WHERE id=ANY($1::uuid[])", [[snapshot, connectionSnapshot]])).rows[0], { n: 1, x: 1 });
  await insert(app, "read_snapshot_products", productRow(snapshot));
  await app.query("INSERT INTO read_snapshot_products(seller_id,snapshot_id,product_id,product_name,normalized_name,registered_position,urgent_position,work_position,work_revenue) SELECT $1,$2,p.id,p.name,p.name,1+row_number() OVER(ORDER BY p.id),1+row_number() OVER(ORDER BY p.id),1+row_number() OVER(ORDER BY p.id),$4 FROM products p WHERE p.id=ANY($3::uuid[])", [a.seller, snapshot, bulk, revenue(0, 0)]);
  await negative("23503", () => insert(app, "read_snapshot_products", productRow(snapshot, { product_id: b.product, registered_position: 2000, urgent_position: 2000, work_position: 2000 })));
  await negative("23505", () => insert(app, "read_snapshot_products", productRow(snapshot)));
  await negative("23514", () => insert(app, "read_snapshot_products", productRow(snapshot, { display_revenue: revenue(1000) })));
  const task = { seller_id: a.seller, snapshot_id: snapshot, action_key: "mapping.confirm", target_kind: "mapping_group", target_key: hash("정확키"), category: "발주·상품", relation: "product", urgent: false, position: 1, product_ids: [a.product], listing_ids: [listing] };
  await insert(app, "read_snapshot_tasks", task);
  const collectionTask = { ...task, action_key: "collection.retry", target_kind: "collection_scope", target_id: connection, target_key: hash("연결/읽기종류"), operation_kind: "order.collect", category: "연결·실행기", relation: "unrelated", position: 2, product_ids: [], listing_ids: [], exception_ids: [delayed] };
  await insert(app, "read_snapshot_tasks", collectionTask);
  await negative("23505", () => insert(app, "read_snapshot_tasks", { ...collectionTask, position: 4, target_key: hash("임의 키로 분할 불가") }));
  await negative("23514", () => insert(app, "read_snapshot_tasks", { ...collectionTask, position: 4, operation_kind: "claim.read", target_key: hash("잘못된 읽기종류") }));
  const jobTask = { ...collectionTask, action_key: "connection.resume", target_kind: "operation_scope", target_key: hash("연결/작업종류"), position: 3, exception_ids: [jobException], job_ids: [skipped[0]!.job] };
  await insert(app, "read_snapshot_tasks", jobTask);
  await negative("23514", () => insert(app, "read_snapshot_tasks", { ...jobTask, target_key: hash("원천 없는 작업종류"), position: 4, operation_kind: "claim.read" }));
  await negative("23514", () => insert(app, "read_snapshot_tasks", { ...task, target_key: hash("다른키"), position: 2, product_ids: [b.product] }));
  await negative("23514", () => insert(app, "read_snapshot_tasks", { ...task, target_key: hash("중복키"), position: 2, product_ids: [a.product, a.product] }));
  await insert(app, "read_snapshot_dispatches", { seller_id: a.seller, snapshot_id: snapshot, batch_id: a.batch, scheduled_at: "2026-12-14T15:00:00Z", batch_state: "차수열림", sent: false });
  const member = { seller_id: a.seller, snapshot_id: snapshot, batch_id: a.batch, order_item_id: a.item, product_id: a.product, sale_option_id: a.option };
  await insert(app, "read_snapshot_dispatch_items", member);
  await negative("23505", () => insert(app, "read_snapshot_dispatch_items", member));
  await negative("23503", () => insert(app, "read_snapshot_dispatch_items", { ...member, order_item_id: b.item }));
  const group = { seller_id: a.seller, snapshot_id: connectionSnapshot, sales_source_id: a.source, key_domain: "raw_name", key_digest: hash("source/상품/빈옵션"), representative_listing_id: listing, display_product_name: "상품", option_text: "", position: 1, waiting_order_count: 0, members: [{ listing_id: listing, mapping_state: "발견됨" }] };
  await insert(app, "read_snapshot_connection_rows", { ...group, members: JSON.stringify(group.members) });
  await negative("23514", () => insert(app, "read_snapshot_connection_rows", { ...group, key_digest: hash("잘못된 구성"), position: 2, members: JSON.stringify([{ ...group.members[0], recipient: "원문 금지" }]) }));
  await app.query("COMMIT");
  await db.query("ANALYZE read_snapshot_products");
  const plan = (await db.query("EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) SELECT product_id FROM read_snapshot_products WHERE seller_id=$1 AND snapshot_id=$2 AND work_position>900 ORDER BY work_position LIMIT 50", [a.seller, snapshot])).rows[0]["QUERY PLAN"];
  assert.equal(plan[0].Plan["Actual Rows"], 50);
  const storage = (await db.query("SELECT count(*)::int rows,round(avg(pg_column_size(p)))::text row_bytes,pg_total_relation_size('read_snapshot_products')::text total_bytes FROM read_snapshot_products p")).rows[0];
  process.stdout.write(`참고 1001상품 저장/후반 페이지 실제 계획: ${JSON.stringify({ storage, plan })}; 운영 분포 보장 아님\n`);
  process.stdout.write("통과 RS01 MVCC·tenant FK/배열 소속·중복·home 매출 비복제·정확키/닫힌 구성 JSON\n");

  await begin(); await negative("23514", () => insert(app, "read_snapshot_products", productRow(snapshot)));
  const requestFrom = new Date("2026-11-01T00:00:00Z"), requestTo = new Date("2026-12-01T00:00:00Z");
  const requestSalt = (await app.query("SELECT request_fingerprint_salt FROM read_snapshots WHERE id=$1", [snapshot])).rows[0].request_fingerprint_salt as Buffer;
  const fingerprint = (scope: string, from: Date, to: Date, q = "상품") => saltedHash(requestSalt, JSON.stringify(["sellerOrder.read-request", 2, "listProducts", scope, q, from.toISOString(), to.toISOString(), null, null, "work_priority", "urgent", null, null, null]));
  const request = fingerprint(tokens.home!, requestFrom, requestTo);
  const cursor = await insert(app, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: snapshot, kind: "listProducts", scope_token_id: tokens.home, request_digest: request, period_from: requestFrom, period_to: requestTo, sort: "work_priority", after_position: 1 });
  const scrSalt = (await app.query("SELECT request_fingerprint_salt FROM read_snapshots WHERE id=$1", [connectionSnapshot])).rows[0].request_fingerprint_salt as Buffer;
  const scrRequest = saltedHash(scrSalt, JSON.stringify(["sellerOrder.read-request", 2, "listListingConnectionRows", tokens.listing_connection_rows, null, null, null, null, null, null, null, null, null, null]));
  const scrCursor = await insert(app, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: connectionSnapshot, kind: "listListingConnectionRows", scope_token_id: tokens.listing_connection_rows, request_digest: scrRequest, after_position: 1 });
  assert.equal((await lock(scrCursor, "listListingConnectionRows", hash("인가판"), scrRequest)).rows[0].snapshot_id, connectionSnapshot);
  const original = (await lock(tokens.home!)).rows[0];
  assert.equal(original.expires_at.getTime() - original.as_of.getTime(), 900000);
  const period = (await app.query("SELECT extract(epoch FROM work_to-work_from)::int seconds,to_char(work_from AT TIME ZONE 'Asia/Seoul','HH24:MI:SS') local_start FROM read_snapshots WHERE id=$1", [snapshot])).rows[0];
  assert.deepEqual(period, { seconds: 30 * 86400, local_start: "00:00:00" });
  assert.equal((await lock(cursor, "listProducts", hash("인가판"), request)).rows[0].after_position, "1");
  await negative("22023", () => lock(cursor, "listProducts", hash("인가판"), hash("다른 q")));
  await negative("22023", () => lock(tokens.home!, "product_sales"));
  await negative("22023", () => lock(tokens.home!, "home", hash("가림 변경")));
  await negative("42501", () => app.query("UPDATE read_snapshots SET expires_at=expires_at+interval '1 second'")); await app.query("COMMIT");
  await begin(app, "sellerorder_app", b); assert.equal((await app.query("SELECT count(*)::int n FROM read_snapshots")).rows[0].n, 0); await negative("22023", () => lock(tokens.home!)); await app.query("ROLLBACK");
  await begin(); await app.query("SELECT set_config('app.user_id',$1,true)", [b.user]); await negative("22023", () => lock(tokens.home!)); await app.query("ROLLBACK");
  process.stdout.write("통과 RS02 최초900초 비연장·cursor operation/요청 지문·namespace·권한/가림/actor·다른 seller\n");

  await begin(); const invalid = await header(); const rejected = await outcome(app.query("COMMIT")); assert.equal(rejected.error?.code, "23514");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [invalid])).rows[0].n, 0);
  await begin(); const sales = await header("sales", { display_from: "2026-11-01T00:00:00Z", display_to: "2026-12-01T00:00:00Z" }); const salesTokens = await complete(sales, true);
  await insert(app, "read_snapshot_products", productRow(sales, { display_revenue: { ...revenue(15000, 6000), sales_less_supply_cost: 4000, missing_cost_sale_count: 1 } }));
  await negative("23514", () => insert(app, "read_snapshot_products", productRow(sales, { work_revenue: { ...revenue(0), phone: "금지" } })));
  await app.query("COMMIT");
  await db.query("BEGIN"); await templateContext(db, a, "sellerorder_owner"); await db.query("UPDATE products SET name='현재 상품명' WHERE id=$1", [a.product]); await db.query("COMMIT");
  await begin();
  assert.equal((await app.query("SELECT product_name FROM read_snapshot_products WHERE snapshot_id=$1", [snapshot])).rows[0].product_name, "공급가 상품");
  assert.equal((await app.query("SELECT sum((display_revenue->>'sales_less_supply_cost')::numeric)::text n FROM read_snapshot_products WHERE snapshot_id=$1", [sales])).rows[0].n, "4000");
  const firstSales = (await app.query("SELECT * FROM so_read_cursor_binding($1,'product_sales',$2)", [salesTokens.product_sales, hash("인가판")])).rows[0];
  await lock(salesTokens.product_sales!, "product_sales", hash("인가판"), salesFingerprint(firstSales.period_from, firstSales.period_to, firstSales.sort, firstSales.request_fingerprint_salt)); assert.equal((await lock(tokens.home!)).rows[0].expires_at.getTime(), original.expires_at.getTime()); await app.query("ROLLBACK");
  process.stdout.write("통과 RS03 완결 누락 commit 원자 거부·요청 기간 sales 행/합계 고정·home 순서와 별도 읽기 시계\n");

  await begin();
  const standalone = await header("connection_rows");
  await insert(app, "read_snapshot_connection_rows", { ...group, snapshot_id: standalone, members: JSON.stringify(group.members) });
  await app.query("INSERT INTO read_snapshot_coverage(seller_id,snapshot_id,dataset,state,observed_as_of,stale) VALUES($1,$2,'connection_rows','complete',transaction_timestamp(),false)", [a.seller, standalone]);
  const standaloneToken = await insert(app, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: standalone, kind: "listing_connection_rows" });
  await negative("23514", () => insert(app, "read_snapshots", { seller_id: a.seller, actor_user_id: a.user, kind: "home", visibility_digest: hash("다른 가림판"), connection_token_id: standaloneToken }));
  const pairedHome = await insert(app, "read_snapshots", { seller_id: a.seller, actor_user_id: a.user, kind: "home", visibility_digest: hash("인가판"), connection_token_id: standaloneToken });
  await complete(pairedHome);
  assert.equal((await app.query("SELECT connection_row_count FROM read_snapshots WHERE id=$1", [pairedHome])).rows[0].connection_row_count, "1");
  await app.query("COMMIT");
  await begin();
  await negative("23514", () => insert(app, "read_snapshots", { seller_id: a.seller, actor_user_id: a.user, kind: "home", visibility_digest: hash("인가판"), connection_token_id: standaloneToken }));
  await app.query("ROLLBACK");
  process.stdout.write("통과 RS03-SCR 독립 SRC payload/token·같은 최초 asOf/MVCC의 home 요약 복사·다른 생성판 연결 거부\n");

  await clockBoundary([snapshot, connectionSnapshot], 1); await begin(); const live = (await lock(tokens.listing_connection_rows!, "listing_connection_rows")).rows[0];
  await db.query("SELECT pg_sleep(greatest(0,extract(epoch FROM $1::timestamptz-clock_timestamp()))+0.02)", [live.expires_at]);
  await negative("22023", () => lock(tokens.home!, "home", hash("정리 전 만료 범위 변경")));
  await negative("22023", () => lock(cursor, "listProducts", hash("인가판"), hash("정리 전 다른 q")));
  await begin(cleanup, "sellerorder_cleanup"); assert.equal((await cleanup.query("SELECT so_cleanup_read_snapshots(1) n")).rows[0].n, 1); await cleanup.query("COMMIT");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_products WHERE snapshot_id=$1", [snapshot])).rows[0].n, 0);
  assert.equal((await app.query("SELECT count(*)::int n FROM read_snapshot_connection_rows WHERE snapshot_id=$1", [connectionSnapshot])).rows[0].n, 1);
  assert.equal((await db.query("SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1", [scrCursor])).rows[0].snapshot_id, connectionSnapshot);
  await app.query("COMMIT");
  await begin(); await negative("P0002", () => lock(tokens.home!));
  await negative("22023", () => lock(tokens.home!, "home", hash("만료 뒤 가림 변경")));
  await negative("22023", () => lock(cursor, "listProducts", hash("인가판"), hash("만료 뒤 다른 q"))); await app.query("ROLLBACK");
  await begin(); await app.query("SELECT set_config('app.user_id',$1,true)", [b.user]); await negative("22023", () => lock(tokens.home!)); await app.query("ROLLBACK");
  await begin(cleanup, "sellerorder_cleanup"); assert.equal((await cleanup.query("SELECT so_cleanup_read_snapshots(1) n")).rows[0].n, 1); await cleanup.query("COMMIT");
  const tombstone = (await db.query("SELECT snapshot_id,scope_token_id,request_digest,period_from,period_to,sort,after_position,octet_length(scope_digest) digest_bytes FROM read_snapshot_tokens WHERE id=$1", [cursor])).rows[0];
  assert.deepEqual(tombstone, { snapshot_id: snapshot, scope_token_id: tokens.home, request_digest: request, period_from: requestFrom, period_to: requestTo, sort: "work_priority", after_position: null, digest_bytes: 32 });
  await begin();
  const binding = (await app.query("SELECT * FROM so_read_cursor_binding($1,'listProducts',$2)", [cursor, hash("인가판")])).rows[0];
  const restored = fingerprint(binding.scope_token_id, binding.period_from, binding.period_to);
  assert.deepEqual(restored, request);
  await negative("P0002", () => lock(tokens.home!)); await negative("P0002", () => lock(cursor, "listProducts", hash("인가판"), restored));
  await negative("22023", () => lock(cursor, "listProducts", hash("인가판"), fingerprint(binding.scope_token_id, binding.period_from, binding.period_to, "바뀐 상품 검색")));
  await negative("22023", () => app.query("SELECT * FROM so_read_cursor_binding($1,'listProducts',$2)", [cursor, hash("가림 변경")]));
  await negative("P0002", () => lock(scrCursor, "listListingConnectionRows", hash("인가판"), scrRequest));
  await negative("22023", () => lock(id())); await app.query("ROLLBACK");
  process.stdout.write("통과 RS04 SCR-05 별도 root/asOf 공유·home payload 정리와 SCR pin/독립 정리·만료 전 범위400·올바른 범위410\n");

  // 24시간 끝단의 바로 전후를 DB clock으로 검증. 정리 지연이 계약을 늘리지 않는다.
  await db.query("BEGIN; ALTER TABLE read_snapshot_tokens DISABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshots DISABLE TRIGGER read_snapshot_guard");
  await db.query("WITH t AS MATERIALIZED(SELECT statement_timestamp()+interval '1 second' v) UPDATE read_snapshots SET as_of=t.v-interval '87300 seconds',expires_at=t.v-interval '86400 seconds',forget_at=t.v FROM t WHERE id=$1", [snapshot]);
  await db.query("UPDATE read_snapshot_tokens t SET expires_at=s.expires_at,forget_at=s.forget_at FROM read_snapshots s WHERE s.id=$1 AND t.snapshot_id=s.id", [snapshot]);
  await db.query("ALTER TABLE read_snapshot_tokens ENABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshots ENABLE TRIGGER read_snapshot_guard; COMMIT");
  await begin(); await negative("P0002", () => lock(tokens.home!)); await app.query("ROLLBACK");
  await db.query("SELECT pg_sleep(greatest(0,extract(epoch FROM forget_at-clock_timestamp()))+0.01) FROM read_snapshot_tokens WHERE id=$1", [tokens.home]);
  await begin(); await negative("22023", () => lock(tokens.home!)); await negative("22023", () => lock(cursor, "listProducts", hash("인가판"), request)); await app.query("ROLLBACK");
  await begin(cleanup, "sellerorder_cleanup"); assert.equal((await cleanup.query("SELECT so_cleanup_read_snapshots(10) n")).rows[0].n, 1); await cleanup.query("COMMIT");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_tokens WHERE id=ANY($1::uuid[])", [[tokens.home, cursor]])).rows[0].n, 0);
  process.stdout.write("통과 RS05 expires+24h 직전410/도달후400·남은 tombstone도400·제한 물리 정리\n");

  // 실제 row lock 대기 중 만료/cleanup이 먼저 commit하는 두 격리수준의 경합.
  for (const isolation of ["READ COMMITTED", "REPEATABLE READ"]) {
    await begin(); const race = await header(); const raceTokens = await complete(race); await app.query("COMMIT");
    await clockBoundary(race, 3);
    const until = (await db.query("SELECT expires_at FROM read_snapshots WHERE id=$1", [race])).rows[0].expires_at as Date;
    await db.query("BEGIN"); await templateContext(db, a, "sellerorder_owner");
    await db.query("SELECT 1 FROM read_snapshots WHERE id=$1 FOR UPDATE", [race]);
    await begin(app, "sellerorder_app", a, isolation);
    const pending = outcome(lock(raceTokens.home!)); await blocked(e.control, appPid, controlPid);
    await e.control.query("SELECT pg_sleep(greatest(0,extract(epoch FROM $1::timestamptz-clock_timestamp()))+0.02)", [until]);
    await db.query("SELECT so_cleanup_read_snapshots(1)"); await db.query("COMMIT");
    const result = await pending; assert.equal(result.error?.code, isolation === "READ COMMITTED" ? "P0002" : "40001", result.error?.message); await app.query("ROLLBACK");
    await begin(); await negative("P0002", () => lock(raceTokens.home!)); await app.query("ROLLBACK");
  }
  process.stdout.write("통과 RS06 실제 정리 우선 잠금 경합·READ COMMITTED410/RR40001·전체 재시도 뒤410\n");

  // RS07 읽는 사이에 상품이 바뀐 생성(R152, DB.md §39). 업무 행을 잠그지 않으므로 충돌하지 않고, 읽기 시작한 때의 값이 통째로 남는다.
  const writer = await e.client(); const roots = bulk.slice().sort().slice(0, 2); assert.equal(roots.length, 2);
  const change = async (word: string) => { await writer.query("BEGIN"); await templateContext(writer, a, "sellerorder_owner"); for (const root of roots) await writer.query("SELECT id FROM products WHERE id=$1 FOR UPDATE", [root]); await writer.query("UPDATE products SET name=$2,retired_at=CASE WHEN id=$3 THEN clock_timestamp() END WHERE id=ANY($1::uuid[])", [roots, word, roots[1]]); };
  const seen = async () => (await app.query("SELECT id,name FROM products WHERE id=ANY($1::uuid[]) ORDER BY id", [roots])).rows as { id: string; name: string }[];
  const frozen = async (snapshot: string) => (await db.query("SELECT product_name n,archived a FROM read_snapshot_products WHERE snapshot_id=$1 ORDER BY product_id", [snapshot])).rows;
  const fill = async (snapshot: string, rows: { id: string; name: string }[], from = 0) => { for (const [n, row] of rows.entries()) await insert(app, "read_snapshot_products", productRow(snapshot, { product_id: row.id, product_name: row.name, normalized_name: row.name, registered_position: from + n + 1, urgent_position: from + n + 1, work_position: from + n + 1 })); };
  await app.query("SET lock_timeout='2s'"); await writer.query("SET lock_timeout='2s'"); let round = 0;
  for (const order of ["저장이 먼저 끝남", "저장이 아직 안 끝남", "만드는 가운데 저장이 끝남"] as const) {
    await db.query("UPDATE products SET retired_at=NULL,name='앞 '||$2 WHERE id=ANY($1::uuid[])", [roots, String(++round)]); const before = `앞 ${round}`, after = `뒤 ${round}`;
    await begin(); const rows = await seen(), made = await header(), madeTokens = await complete(made); assert(rows.every(r => r.name === before));
    if (order === "만드는 가운데 저장이 끝남") { await fill(made, rows.slice(0, 1)); await change(after); await writer.query("COMMIT"); await fill(made, rows.slice(1), 1); }
    else { await change(after); if (order === "저장이 먼저 끝남") await writer.query("COMMIT"); await fill(made, rows); }
    await app.query("COMMIT"); if (order === "저장이 아직 안 끝남") await writer.query("COMMIT");
    assert.deepEqual(await frozen(made), [{ n: before, a: false }, { n: before, a: false }], order);
    // 이어 읽는 새 transaction도 같은 스냅숏의 값이고, 새로 만들면 모두 뒤의 값이다.
    await begin(); assert.equal((await lock(madeTokens.home!)).rows[0].snapshot_id, made); assert.deepEqual((await app.query("SELECT DISTINCT product_name n FROM read_snapshot_products WHERE snapshot_id=$1", [made])).rows, [{ n: before }]); await app.query("ROLLBACK");
    await begin(); const again = await header(); await complete(again); await fill(again, await seen()); await app.query("COMMIT"); assert.deepEqual(await frozen(again), [{ n: after, a: false }, { n: after, a: true }], order);
  }
  process.stdout.write("통과 RS07 읽는 사이에 상품이 바뀌거나 보관돼도 세 순서 모두 40001·40P01 없이 읽기 시작한 때의 값이 통째로 남고 이어 읽기도 같음. 새로 만들면 뒤의 값\n");

  // RS07 실패한 생성. 남은 원인은 권한을 빼앗는 일이다(DB.md §38). 스냅숏을 뜬 뒤 빼앗기면 확인이 40001이고, 처음부터 다시 하면 거부된다.
  await db.query("BEGIN"); const policy = await f.activate(db, "합성-판-1"); await db.query("COMMIT"); const reader = await e.client("sellerorder_auth"), logout = await e.client("sellerorder_auth");
  const count = async (seller: string) => (await db.query("SELECT (SELECT count(*) FROM read_snapshots WHERE seller_id=$1)::int s,(SELECT count(*) FROM read_snapshot_tokens WHERE seller_id=$1)::int t,(SELECT count(*) FROM read_snapshot_coverage WHERE seller_id=$1)::int c", [seller])).rows[0];
  for (const when of ["확인하기 전", "만드는 가운데"] as const) {
    const p = await f.person(db, policy), seller = p.u.seller!; await access.begin(reader, "RR"); let half: string | undefined;
    await reader.query("SELECT count(*) FROM pg_class"); if (when === "만드는 가운데") { await f.context(reader, p.u, policy); await access.issue(reader, p); half = (await reader.query("SELECT id FROM read_snapshot_tokens")).rows[0].id; await reader.query("RESET ROLE"); }
    await logout.query("BEGIN"); await access.revokes(policy)["로그아웃"]!.run(logout, p); await logout.query("COMMIT");
    const refused = await outcome(access.check(reader, p, access.SNAPSHOT)); assert.equal(refused.error?.code, "40001", refused.error?.message); await reader.query("ROLLBACK");
    assert.deepEqual(await count(seller), { s: 0, t: 0, c: 0 }, when); if (half) assert.equal((await db.query("SELECT 1 FROM read_snapshot_tokens WHERE id=$1", [half])).rowCount, 0);
    await access.begin(reader, "RR"); assert.equal((await outcome(access.check(reader, p, access.SNAPSHOT))).error?.code, "42501"); await reader.query("ROLLBACK"); assert.deepEqual(await count(seller), { s: 0, t: 0, c: 0 });
  }
  // 서버의 순서는 확인이 먼저다. 확인을 마치면 빼앗는 일이 기다리므로 만드는 가운데 이 원인으로 실패하지 않는다.
  { const p = await f.person(db, policy), seller = p.u.seller!; await access.begin(reader, "RR"); await access.check(reader, p, access.SNAPSHOT); await logout.query("BEGIN"); const gone = outcome(access.revokes(policy)["로그아웃"]!.run(logout, p));
    await blocked(e.control, await f.pid(logout), await f.pid(reader)); await access.issue(reader, p); await reader.query("COMMIT"); assert.equal((await gone).error, undefined); await logout.query("COMMIT"); assert.deepEqual(await count(seller), { s: 1, t: 1, c: 1 }); }
  process.stdout.write("통과 RS07 권한을 빼앗긴 생성은 40001로 스냅숏·토큰·범위가 하나도 남지 않고 다시 하면 거부됨. 확인을 마친 생성은 빼앗는 일이 기다려 끝까지 저장됨\n");
  await clockBoundary(sales, -1);
  await begin();
  const expiredSales = (await app.query("SELECT * FROM so_read_cursor_binding($1,'product_sales',$2)", [salesTokens.product_sales, hash("인가판")])).rows[0];
  const salesRequest = salesFingerprint(expiredSales.period_from, expiredSales.period_to, expiredSales.sort, expiredSales.request_fingerprint_salt);
  await negative("P0002", () => lock(salesTokens.product_sales!, "product_sales", hash("인가판"), salesRequest));
  await negative("22023", () => lock(salesTokens.product_sales!, "product_sales", hash("인가판"), salesFingerprint(expiredSales.period_from, expiredSales.period_to, "registered", expiredSales.request_fingerprint_salt)));
  await app.query("ROLLBACK");
  await begin(cleanup, "sellerorder_cleanup"); assert.equal((await cleanup.query("SELECT so_cleanup_read_snapshots(1) n")).rows[0].n, 1); await cleanup.query("COMMIT");
  await begin();
  const retiredSales = (await app.query("SELECT * FROM so_read_cursor_binding($1,'product_sales',$2)", [salesTokens.product_sales, hash("인가판")])).rows[0];
  assert.equal(retiredSales.period_from.getTime(), expiredSales.period_from.getTime());
  await negative("P0002", () => lock(salesTokens.product_sales!, "product_sales", hash("인가판"), salesFingerprint(retiredSales.period_from, retiredSales.period_to, retiredSales.sort, retiredSales.request_fingerprint_salt)));
  await negative("22023", () => lock(salesTokens.product_sales!, "product_sales", hash("인가판"), salesFingerprint(new Date("2026-10-01T00:00:00Z"), retiredSales.period_to, retiredSales.sort, retiredSales.request_fingerprint_salt)));
  await app.query("ROLLBACK");
  process.stdout.write("통과 RS08 sales token 만료 전후 범위 우선·payload 정리 뒤 최초 기간/정렬 생략 복원·변경400/정상410\n");
  const sizes = (await db.query("SELECT count(*)::int rows,pg_total_relation_size('read_snapshot_products')::text bytes FROM read_snapshot_products")).rows[0];
  process.stdout.write(`참고 합성 소형 크기: ${JSON.stringify(sizes)}; 운영 성능/분포 보장 아님\n`);
} finally { await e.close(); }
