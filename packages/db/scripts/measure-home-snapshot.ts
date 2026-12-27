import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import { insert } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-140 홈 snapshot 저장 시간(DB.md §24.7). 격리 PG17 전용이며 db:verify에는 넣지 않는다.
// 실행: node scripts/measure-home-snapshot.ts [마지막 migration 파일 이름의 앞부분]
// MEASURE_ONLY=batch이면 발주 할 일(차수 MEASURE_BATCHES개, 기본 1000)의 저장 시간과 그 자료에서의 나머지 N만 잰다.
// MEASURE_ONLY=remaining이면 저장 시간은 재지 않고 나머지 N개의 식(DB.md §22.7)만 잰다. 준비됨을 고정하는 열(20261228040000)이 있는 판에서만 된다. MEASURE_BASE에 견줄 DB.md의 경로를 주면 그 식과 번갈아 돌린다.
// MEASURE_ONLY=facts이면 새 홈 조회 값(DB.md §30)을 채운 할 일과 빠진 주문의 저장 시간을 재고, 규칙을 하나씩 뺀 시간과 견준다.
// MEASURE_ONLY=guard MEASURE_CASE=blank|mixed|held MEASURE_STATISTICS=off|on은 T277-332의 자료 하나를 재고 각 trigger를 나눈다.
// MEASURE_RUNS는 종류마다 재는 횟수다(기본 3). 앞뒤를 번갈아 여러 번 부를 때 줄인다.
// 앞뒤 비교는 같은 자료에서 마지막 migration만 바꿔 두 번 실행한다.
type Row = Record<string, unknown>;
const through = process.argv[2] ?? "99999999999999", size = Number(process.env.MEASURE_PRODUCTS ?? 5000), chunk = 500, only = process.env.MEASURE_ONLY, batches = Number(process.env.MEASURE_BATCHES ?? (only === "batch" ? 1000 : 50));
const repeat = Number(process.env.MEASURE_RUNS ?? 3);
const guard = only === "guard", statistics = process.env.MEASURE_STATISTICS !== "off";
assert(Number.isInteger(batches) && batches > 0, "MEASURE_BATCHES");
const e = await environment("homespeed"), directory = await mkdtemp(join(tmpdir(), "sellerorder-home-speed-"));
const load = () => loadavg().map(x => x.toFixed(1)).join("/");
try {
  const files = (await readdir("migrations")).filter(x => x.endsWith(".sql") && x.slice(0, through.length) <= through).sort();
  for (const file of files) await copyFile(`migrations/${file}`, join(directory, file));
  await e.migrate(directory);
  // 준비됨을 고정하는 열(T277-301)이 있는 판에서만 넣는다. 비우면 나머지 N이 모름이 되어 세는 시간을 재지 못한다.
  const readiness = files.some(x => x.startsWith("20261228040000"));
  const db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT");
  // 자료는 trigger 없이 한 번에 넣는다. 재는 것은 snapshot 저장뿐이다.
  await db.query("BEGIN; SET LOCAL session_replication_role=replica");
  const toss = await insert(db, "sales_sources", { seller_id: a.seller, kind: "toss", label: "토스" });
  await db.query("CREATE TABLE measure(n int PRIMARY KEY, product uuid, option uuid, listing uuid, item uuid, exception uuid, batch uuid, run uuid)");
  await db.query("INSERT INTO measure SELECT n,NULL,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),NULL,gen_random_uuid() FROM generate_series(1,$1::int*2) n", [size]);
  await db.query("WITH p AS MATERIALIZED(SELECT k,gen_random_uuid() id FROM generate_series(1,$1::int) k) UPDATE measure SET product=p.id FROM p WHERE p.k=(n+1)/2", [size]);
  await db.query("WITH p AS MATERIALIZED(SELECT k,gen_random_uuid() id FROM generate_series(0,$1::int-1) k) UPDATE measure SET batch=p.id FROM p WHERE p.k=n%$1::int", [batches]);
  for (const sql of [
    "INSERT INTO products(id,seller_id,name) SELECT DISTINCT product,$1::uuid,'상품 '||((n+1)/2) FROM measure",
    "INSERT INTO sale_options(id,seller_id,product_id,name) SELECT option,$1,product,'옵션 '||n FROM measure",
    "INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) SELECT item,$1,$2,$3,'측정-'||n,option,1,'listing','상품','옵션','합성','SALE',now() FROM measure",
    "INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state) SELECT exception,$1,'template_required_missing','order_item',item,'발주',false,'열림' FROM measure",
    "INSERT INTO sales_listings(id,seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) SELECT listing,$1,$4,'줄-'||n,'외부-'||n,'판매 상품 '||n,'판매 옵션 '||n,'연결됨' FROM measure",
    "INSERT INTO mapping_rules(seller_id,listing_id,sales_source_id,external_product_id,option_text_exact,sale_option_id,quantity_multiplier,revision,approved_by,approved_at) SELECT $1,listing,$4,'외부-'||n,'판매 옵션 '||n,option,1,1,$5,now() FROM measure",
    `INSERT INTO purchase_orders(id,seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,send_idempotency_key,state) SELECT DISTINCT batch,$1::uuid,$6::uuid,now()+(n%${batches})*interval '1 minute','manual','review',0,'측정-'||n%${batches},'차수열림' FROM measure`,
    "INSERT INTO po_lines(seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) SELECT $1,batch,run,item,'상품','옵션','[]',1,$6 FROM measure",
  ]) {
    const values = [a.seller, a.order, a.source, toss, a.user, a.supplier], used = [...new Set([...sql.matchAll(/\$(\d)/g)].map(m => Number(m[1])))].sort();
    await db.query(sql.replace(/\$(\d)/g, (_, n: string) => `$${used.indexOf(Number(n)) + 1}`), used.map(n => values[n - 1]));
  }
  await db.query("COMMIT");
  if (!guard) await db.query("ANALYZE");
  const facts = (await db.query("SELECT * FROM measure ORDER BY n")).rows as Record<"product" | "option" | "listing" | "item" | "exception" | "batch", string>[];
  const products = [...new Set(facts.map(x => x.product))], s = { seller_id: a.seller! };
  async function many(client: pg.Client, table: string, rows: Row[], profile?: Record<string, number>) {
    for (let at = 0; at < rows.length; at += chunk) {
      const part = rows.slice(at, at + chunk), keys = Object.keys(part[0]!);
      const explain = profile ? "EXPLAIN (ANALYZE, FORMAT JSON) " : "";
      const result = await client.query(`${explain}INSERT INTO ${table}(${keys.join(",")}) VALUES ${part.map((_, i) => `(${keys.map((__, k) => `$${i * keys.length + k + 1}`).join(",")})`).join(",")}`, part.flatMap(row => keys.map(k => row[k])));
      if (profile) {
        const plan = result.rows[0]["QUERY PLAN"][0];
        profile["실행"] = (profile["실행"] ?? 0) + plan["Execution Time"];
        for (const trigger of plan.Triggers) {
          const name = (trigger["Constraint Name"] ?? trigger["Trigger Name"]) as string;
          profile[name] = (profile[name] ?? 0) + trigger.Time;
        }
      }
    }
  }
  const visibility = createHash("sha256").update("측정").digest();
  const common = (x: typeof facts[number]) => ({ category: "발주·상품", relation: "product", urgent: false, product_ids: [x.product] });
  const kinds: Record<string, (x: typeof facts[number]) => Row> = {
    order_item: x => ({ ...common(x), action_key: "template_input", target_kind: "order_item", target_id: x.item, exception_ids: [x.exception], listing_ids: [], derived_on_read: false }),
    mapping_group: x => ({ ...common(x), action_key: "mapping", target_kind: "mapping_group", target_id: null, exception_ids: [], listing_ids: [x.listing], derived_on_read: false }),
    "sale_option(근거 있음)": x => ({ ...common(x), action_key: "mapping_missing_fields", target_kind: "sale_option", target_id: x.option, exception_ids: [], listing_ids: [x.listing], derived_on_read: false }),
    "sale_option(읽기 판정)": x => ({ ...common(x), action_key: "inventory_reconfirmation", target_kind: "sale_option", target_id: x.option, exception_ids: [], listing_ids: [], derived_on_read: true }),
  };
  const mixed = Object.values(kinds);
  const runs: [string, (x: typeof facts[number], n: number) => Row][] = [...Object.entries(kinds).map(([k, f]) => [k, f] as [string, typeof f]), ["네 종류 섞음", (x, n) => mixed[n % mixed.length]!(x)]];
  // 작은 판매자가 먼저 쓴 연결을 큰 판매자가 이어 쓰는 경우까지 보려고, 같은 연결에서 작은 snapshot을 먼저 만든다.
  async function home(client: pg.Client, count: number, make: ((x: typeof facts[number], n: number) => Row) | null, sending: Row[] = [], blocked: Row[] | null = null,
    profiles?: { tasks: Record<string, number>; excluded: Record<string, number> }) {
    const time: Record<string, number> = {}, began = performance.now();
    const step = async (name: string, run: () => Promise<unknown>) => { const at = performance.now(); await run(); time[name] = performance.now() - at; };
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL ROLE sellerorder_app");
    await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]);
    const root = { ...s, actor_user_id: a.user, visibility_digest: visibility };
    const source = await insert(client, "read_snapshots", { ...root, kind: "connection_rows", request_fingerprint_salt: randomBytes(32) });
    await insert(client, "read_snapshot_coverage", { ...s, snapshot_id: source, dataset: "connection_rows", state: "complete", observed_as_of: new Date(), stale: false });
    const token = await insert(client, "read_snapshot_tokens", { ...s, snapshot_id: source, kind: "listing_connection_rows" });
    const snapshot = await insert(client, "read_snapshots", { ...root, kind: "home", request_fingerprint_salt: randomBytes(32), connection_token_id: token, ...(blocked ? { excluded_order_count: blocked.length } : {}) });
    const chosen = facts.slice(0, count), owned = products.slice(0, Math.ceil(count / 2));
    await step("상품", () => many(client, "read_snapshot_products", owned.map((p, n) => ({ ...s, snapshot_id: snapshot, product_id: p, product_name: "상품", normalized_name: "상품", registered_position: n + 1, urgent_position: n + 1, work_position: n + 1, on_sale: true, ...(readiness ? { dispatch_ready: true } : {}) }))));
    await step("할 일", () => many(client, "read_snapshot_tasks", make ? chosen.map((x, n) => ({ ...s, snapshot_id: snapshot, position: n + 1, ...make(x, n) })) : [], profiles?.tasks));
    if (sending.length > 0) await step("발주 할 일", () => many(client, "read_snapshot_tasks", sending.map((row, n) => ({ ...s, snapshot_id: snapshot, position: count + n + 1, ...row }))));
    await step("차수", () => client.query("INSERT INTO read_snapshot_dispatches(seller_id,snapshot_id,batch_id,scheduled_at,batch_state,sent) SELECT seller_id,$1,id,scheduled_at,state,false FROM purchase_orders WHERE id=ANY($2)", [snapshot, [...new Set(chosen.map(x => x.batch))]]));
    await step("차수의 상품주문", () => many(client, "read_snapshot_dispatch_items", chosen.map(x => ({ ...s, snapshot_id: snapshot, batch_id: x.batch, order_item_id: x.item, product_id: x.product, sale_option_id: x.option }))));
    if (blocked) await step("빠진 주문", () => many(client, "read_snapshot_excluded_orders", blocked.map(row => ({ ...s, snapshot_id: snapshot, ...row })), profiles?.excluded));
    if (profiles) {
      const { rows } = await client.query("SELECT calls,total_time FROM pg_stat_xact_user_functions WHERE funcname='so_read_ids_valid'");
      if (rows[0]) Object.assign(time, { so_read_ids_valid: rows[0].total_time, "so_read_ids_valid 호출": Number(rows[0].calls) });
    }
    for (const dataset of ["products", "tasks", "dispatches"]) await insert(client, "read_snapshot_coverage", { ...s, snapshot_id: snapshot, dataset, state: "complete", observed_as_of: new Date(), stale: false });
    await insert(client, "read_snapshot_tokens", { ...s, snapshot_id: snapshot, kind: "home" });
    await step("commit", () => client.query("COMMIT"));
    time["전체"] = performance.now() - began;
    assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_tasks WHERE snapshot_id=$1", [snapshot])).rows[0].n, (make ? count : 0) + sending.length);
    return time;
  }
  const show = (label: string, t: Record<string, number>) => process.stdout.write(`${label}\t${Object.entries(t).map(([k, v]) => `${k} ${Math.round(v)}ms`).join(" · ")}\t부하 ${load()}\n`);
  process.stdout.write(`마지막 migration ${files.at(-1)} · 상품 ${products.length} · 옵션 ${facts.length} · 할 일 ${facts.length} · 차수 ${batches} · 앱 역할(RLS 적용) · ${chunk}줄씩\n`);
  if (only === "remaining" || only === "batch") {
    const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
    const take = (doc: string) => doc.split("<!-- sql:remaining -->\n```sql\n")[1]!.split("\n```")[0]!.replaceAll(":seller", "$1").replaceAll(":snapshot", "$2");
    const base = process.env.MEASURE_BASE, sources: [string, string][] = [...(base ? [["견줄 식", take(await readFile(base, "utf8"))] as [string, string]] : []), ["나머지 N", take(contract)]];
    await db.query("ALTER TABLE read_snapshot_products SET (autovacuum_enabled=false); ALTER TABLE read_snapshot_tasks SET (autovacuum_enabled=false); ALTER TABLE read_snapshot_dispatches SET (autovacuum_enabled=false); ALTER TABLE read_snapshot_dispatch_items SET (autovacuum_enabled=false)");
    const members = new Map<string, Set<string>>(); for (const x of facts) members.set(x.batch, (members.get(x.batch) ?? new Set()).add(x.product));
    const sending: Row[] = only === "batch" ? [...members].map(([batch, owned]) => ({ action_key: "send_batch", target_kind: "batch", target_id: batch, category: "발주·상품", relation: "product", urgent: false, product_ids: [...owned], exception_ids: [], listing_ids: [], derived_on_read: true })) : [];
    if (only === "batch") for (let n = 1; n <= 3; n++) {
      show(`발주 할 일 ${sending.length}건만 #${n}`, await home(app, facts.length, null, sending)); show(`네 종류 섞음 + 발주 할 일 ${sending.length}건 #${n}`, await home(app, facts.length, runs.at(-1)![1], sending));
      await db.query("TRUNCATE read_snapshots CASCADE");
    }
    await home(app, facts.length, runs.at(-1)![1], sending);
    const root = (await db.query("SELECT id FROM read_snapshots WHERE kind='home'")).rows[0].id;
    await app.query("BEGIN; SET LOCAL ROLE sellerorder_app"); await app.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]);
    for (const label of ["통계 없음", "통계 있음"]) {
      for (let n = 1; n <= repeat; n++) for (const [name, sql] of sources) { const at = performance.now(); const { rows } = await app.query(sql, [a.seller, root]); show(`${name}, ${label} #${n} ${JSON.stringify(rows[0])}`, { 조회: performance.now() - at }); }
      await db.query("ANALYZE read_snapshot_products; ANALYZE read_snapshot_tasks; ANALYZE read_snapshot_dispatches; ANALYZE read_snapshot_dispatch_items");
    }
    await app.query("ROLLBACK"); runs.length = 0;
  }
  if (guard) {
    const scenario = process.env.MEASURE_CASE;
    assert(scenario === "blank" || scenario === "mixed" || scenario === "held", "MEASURE_CASE");
    assert.equal((await db.query("SHOW autovacuum")).rows[0].autovacuum, "off");
    const cancel = (n: number) => scenario === "held" || scenario === "mixed" && n >= size;
    await db.query(`BEGIN; SET LOCAL session_replication_role=replica;
      ALTER TABLE measure ADD claim uuid DEFAULT gen_random_uuid(), ADD shipment uuid DEFAULT gen_random_uuid();
      UPDATE exceptions e SET kind='synthetic',cause_domain='claim',cause_id=m.claim
        FROM measure m WHERE e.id=m.exception AND ${scenario === "held" ? "true" : scenario === "mixed" ? `m.n>${size}` : "false"}`);
    await db.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,supplier_id,kind,option_snapshot,components_snapshot,state) SELECT run,$1,item,$2,'primary','{}','[]','신규' FROM measure", [a.seller, a.supplier]);
    await db.query("INSERT INTO claims(id,seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,cancel_state) SELECT claim,$1,item,$2,'측정-'||n,'manual','cancel','합성',now(),'판매처처리가능' FROM measure WHERE $3 OR ($4 AND n>$5)", [a.seller, a.source, scenario === "held", scenario === "mixed", size]);
    await db.query("INSERT INTO shipments(id,seller_id,fulfillment_id,revision,carrier_code,tracking_number_raw,tracking_number_key,validation_result,submitted_by,source,observed_at) SELECT shipment,$1,run,1,'합성',n::text,n::text,'{}',$2,'manual',now() FROM measure WHERE $3 AND n<=$4", [a.seller, a.user, scenario === "mixed", size]);
    await db.query("UPDATE purchase_orders SET scheduled_at=scheduled_at-interval '1 day' WHERE id IN (SELECT batch FROM measure)");
    await db.query("COMMIT");
    const rows = (await db.query("SELECT m.claim,m.shipment,i.mutation_revision FROM measure m JOIN order_items i ON i.id=m.item ORDER BY m.n")).rows;
    const ids = facts.map(() => randomUUID());
    const make = (x: typeof facts[number], n: number): Row => {
      const common = { ...kinds.order_item!(x), id: ids[n], facts_version: 1, claim_type: null, claim_state: null, shipment_id: null, order_revision: null, detail_supplier_id: null };
      if (cancel(n)) return { ...common, action_key: "cancel_check", target_kind: "claim", target_id: rows[n].claim, category: "클레임", badge_kind: "cancel_block", claim_type: "cancel", claim_state: "판매처처리가능", detail_supplier_id: a.supplier };
      if (scenario === "mixed") return { ...common, action_key: "tracking_check", category: "송장", badge_kind: "tracking_check", shipment_id: rows[n].shipment, order_revision: rows[n].mutation_revision, detail_supplier_id: a.supplier };
      return { ...common, badge_kind: "order_sheet_blank" };
    };
    const excluded = facts.flatMap<Row>((x, n) => {
      if (cancel(n)) return [{ order_item_id: x.item, product_id: x.product, reason: "cancel_requested", batch_id: null, missing_columns: null, task_id: ids[n], task_state: "available" }];
      if (scenario === "blank") return [{ order_item_id: x.item, product_id: x.product, reason: "template_required_empty", batch_id: x.batch, missing_columns: ["받는 곳", "수량"], task_id: ids[n], task_state: "available" }];
      return [];
    });
    if (statistics) {
      await home(app, facts.length, make, [], excluded);
      await db.query("ANALYZE");
      await db.query("TRUNCATE read_snapshots CASCADE");
    }
    for (let n = 1; n <= repeat; n++) {
      const profiles = { tasks: {}, excluded: {} };
      const timing = await home(app, facts.length, make, [], excluded, profiles);
      console.log(JSON.stringify({ scenario, statistics, round: n, timing, ...profiles, load: load() }));
      await db.query("TRUNCATE read_snapshots CASCADE");
    }
    runs.length = 0;
  }
  if (only === "facts") {
    // 주문마다 클레임과 송장을 하나씩 둔다. 연결은 판매 줄의 규칙으로 찾게 한다.
    await db.query("BEGIN; SET LOCAL session_replication_role=replica; ALTER TABLE measure ADD claim uuid DEFAULT gen_random_uuid(),ADD shipment uuid DEFAULT gen_random_uuid()");
    await db.query("UPDATE order_items i SET listing_id=m.listing FROM measure m WHERE m.item=i.id");
    await db.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,supplier_id,kind,option_snapshot,components_snapshot,state) SELECT run,$1,item,$2,'primary','{}','[]','신규' FROM measure", [a.seller, a.supplier]);
    await db.query("INSERT INTO claims(id,seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,cancel_state) SELECT claim,$1,item,$2,'측정-'||n,'channel','cancel','합성',now(),'출고됨' FROM measure", [a.seller, toss]);
    await db.query("INSERT INTO shipments(id,seller_id,fulfillment_id,revision,carrier_code,tracking_number_raw,tracking_number_key,validation_result,submitted_by,source,observed_at) SELECT shipment,$1,run,1,'합성',n::text,n::text,'{}',$2,'manual',now() FROM measure", [a.seller, a.user]);
    await db.query("COMMIT"); await db.query("ANALYZE");
    const extra = new Map((await db.query("SELECT m.item,m.claim,m.shipment,i.mutation_revision r FROM measure m JOIN order_items i ON i.id=m.item")).rows.map(x => [x.item as string, x]));
    const at = new Date(Math.floor(Date.now() / 1000) * 1000), bare = kinds.order_item!, plain: Row = { facts_version: 1, badge_kind: "cancel_check", deadline_kind: "cancel_claim", due_date_only: false, due_at: at, missing_fields: ["supplier", "sku"], ordered_at: at, claim_type: "cancel", claim_state: "출고됨", claim_shipped: true, claim_task: "already_shipped", marketplace_dispatched: false, supplier_answer_state: "answered", supplier_answer_result: "stopped", supplier_answered_at: at, waiting_order_count: 1, earliest_shipping_due_at: at, last_collected_at: at };
    const values = (x: typeof facts[number]) => ({ ...bare(x), ...plain }), full = (x: typeof facts[number]) => ({ ...values(x), detail_supplier_id: a.supplier, claim_id: extra.get(x.item)!.claim, shipment_id: extra.get(x.item)!.shipment, order_revision: extra.get(x.item)!.r });
    const left = (n: number): Row[] => facts.slice(0, n).map(x => ({ order_item_id: x.item, reason: "template_required_empty", product_id: x.product, batch_id: x.batch, missing_columns: ["받는 곳", "수량"], task_state: "uncollected" }));
    const names = async (table: string, type: string, like = "%") => (await db.query("SELECT conname FROM pg_constraint WHERE conrelid=$1::regclass AND contype=$2 AND conname LIKE $3", [table, type, like])).rows.map(x => `DROP CONSTRAINT ${x.conname}`).join(",");
    const T = "read_snapshot_tasks", X = "read_snapshot_excluded_orders", checks = await names(T, "c", "read_snapshot_task\\_%"), keys = await names(T, "f", "read_snapshot_task\\_%"), excludedKeys = await names(X, "f", "read_snapshot_excluded\\_%\\_fk");
    // 할 일의 id를 미리 정해 빠진 주문이 가리키게 한다. 재고 나면 스냅샷을 비우므로 같은 id를 다시 쓴다.
    const ids = new Map(facts.map(x => [x.item, randomUUID() as string])), owned = (x: typeof facts[number]) => ({ id: ids.get(x.item), ...bare(x) });
    type Case = [string, (x: typeof facts[number]) => Row, Row[] | null, string?];
    const pointing = left(10000).map(x => ({ ...x, task_state: "available", task_id: ids.get(x.order_item_id as string) }));
    // ANALYZE를 부르는 "통계 있음"은 맨 뒤에 둔다. TRUNCATE해도 통계가 남아 뒤의 값이 달라지기 때문이다.
    const all: Case[] = [["새 열 비움", bare, null], ["값만 채움", values, null], ["모두 채움(공급처·클레임·송장)", full, null], ["모두 채움, 새 trigger 없음", full, null, `ALTER TABLE ${T} DISABLE TRIGGER read_snapshot_task_facts`], ["모두 채움, 새 FK 없음", full, null, `ALTER TABLE ${T} ${keys}`], ["모두 채움, 새 CHECK 없음", full, null, `ALTER TABLE ${T} ${checks}`],
      ["빠진 주문 1000", bare, left(1000)], ["빠진 주문 10000", bare, left(10000)], ["빠진 주문 10000, 할 일을 가리킴", owned, pointing], ["빠진 주문 10000, guard 없음", bare, left(10000).map(x => ({ ...x, scheduled_at: at })), `ALTER TABLE ${X} DISABLE TRIGGER read_snapshot_guard`], ["빠진 주문 10000, 이름 있는 FK 없음", bare, left(10000), `ALTER TABLE ${X} ${excludedKeys}`], ...["order", "batch", "product", "task"].map((k): Case => [`빠진 주문 10000, ${k} FK 없음`, bare, left(10000), `ALTER TABLE ${X} DROP CONSTRAINT read_snapshot_excluded_${k}_fk`]),
      ["빠진 주문 10000, 통계 있음", bare, left(10000)], ["빠진 주문 10000, 할 일을 가리킴, 통계 있음", owned, pointing]];
    const cases = all.filter(x => !process.env.MEASURE_CASE || x[0].includes(process.env.MEASURE_CASE));
    // 규칙을 뺀 판은 그 스냅샷을 비운 뒤 원래 정의로 되돌린다.
    const restore = async (table: string, type: string) => (await db.query("SELECT conname,pg_get_constraintdef(oid) d FROM pg_constraint WHERE conrelid=$1::regclass AND contype=$2", [table, type])).rows as { conname: string; d: string }[];
    const defined = new Map<string, { table: string; d: string }>(); for (const [table, type] of [[T, "c"], [T, "f"], [X, "f"]] as const) for (const x of await restore(table, type)) defined.set(x.conname, { table, d: x.d });
    for (const [label, make, blocked, without] of cases) for (let n = 1; n <= repeat; n++) {
      if (without) await db.query(without);
      // 앞 스냅샷이 남아 있고 통계를 낸 표에서 새 연결로 잰다. 운영에서 autovacuum이 돈 뒤와 같다.
      const analyzed = label.endsWith("통계 있음"); if (analyzed) { await home(app, facts.length, bare, [], left(10000)); await db.query("ANALYZE"); }
      show(`${label} #${n}`, await home(analyzed ? await e.client("sellerorder_app") : app, facts.length, make, [], blocked));
      await db.query("TRUNCATE read_snapshots CASCADE");
      if (without) { await db.query(`ALTER TABLE ${T} ENABLE TRIGGER USER; ALTER TABLE ${X} ENABLE TRIGGER USER`); for (const [name, x] of defined) if (without.split(/[ ,]+/).includes(name)) await db.query(`ALTER TABLE ${x.table} ADD CONSTRAINT ${name} ${x.d}`); }
    }
    runs.length = 0;
  }
  for (const [label, make] of runs) for (let n = 1; n <= repeat; n++) show(`${label} #${n}`, await home(app, facts.length, make));
  if (runs.length > 0) {
    const pooled = await e.client("sellerorder_app");
    await db.query("TRUNCATE read_snapshot_tasks,read_snapshot_products,read_snapshot_dispatches,read_snapshot_dispatch_items; ANALYZE read_snapshot_products; ANALYZE read_snapshot_tasks");
    for (let n = 1; n <= 3; n++) await home(pooled, 20, runs.at(-1)![1]);
    await db.query("ANALYZE read_snapshot_products; ANALYZE read_snapshot_tasks");
    for (let n = 1; n <= 3; n++) await home(pooled, 20, runs.at(-1)![1]);
    show("작은 snapshot 여섯 번 뒤 같은 연결", await home(pooled, facts.length, runs.at(-1)![1]));
  }
} finally { await e.close(); await rm(directory, { recursive: true }); }
