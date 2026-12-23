import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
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
// MEASURE_ONLY=remaining이면 저장 시간은 재지 않고 나머지 N개의 식(DB.md §22.7)만 잰다. 전달 경로 열이 있는 판에서만 된다.
// 앞뒤 비교는 같은 자료에서 마지막 migration만 바꿔 두 번 실행한다.
type Row = Record<string, unknown>;
const through = process.argv[2] ?? "99999999999999", size = Number(process.env.MEASURE_PRODUCTS ?? 5000), chunk = 500, only = process.env.MEASURE_ONLY, batches = Number(process.env.MEASURE_BATCHES ?? (only === "batch" ? 1000 : 50));
assert(Number.isInteger(batches) && batches > 0, "MEASURE_BATCHES");
const e = await environment("homespeed"), directory = await mkdtemp(join(tmpdir(), "sellerorder-home-speed-"));
const load = () => loadavg().map(x => x.toFixed(1)).join("/");
try {
  const files = (await readdir("migrations")).filter(x => x.endsWith(".sql") && x.slice(0, through.length) <= through).sort();
  for (const file of files) await copyFile(`migrations/${file}`, join(directory, file));
  await e.migrate(directory);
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
    "INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) SELECT item,$1,$2,$3,'측정-'||n,option,1,'상품','옵션','합성','SALE',now() FROM measure",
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
  await db.query("ANALYZE");
  const facts = (await db.query("SELECT * FROM measure ORDER BY n")).rows as Record<"product" | "option" | "listing" | "item" | "exception" | "batch", string>[];
  const products = [...new Set(facts.map(x => x.product))], s = { seller_id: a.seller! };
  async function many(client: pg.Client, table: string, rows: Row[]) {
    for (let at = 0; at < rows.length; at += chunk) {
      const part = rows.slice(at, at + chunk), keys = Object.keys(part[0]!);
      await client.query(`INSERT INTO ${table}(${keys.join(",")}) VALUES ${part.map((_, i) => `(${keys.map((__, k) => `$${i * keys.length + k + 1}`).join(",")})`).join(",")}`, part.flatMap(row => keys.map(k => row[k])));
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
  async function home(client: pg.Client, count: number, make: ((x: typeof facts[number], n: number) => Row) | null, sending: Row[] = []) {
    const time: Record<string, number> = {}, began = performance.now();
    const step = async (name: string, run: () => Promise<unknown>) => { const at = performance.now(); await run(); time[name] = performance.now() - at; };
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL ROLE sellerorder_app");
    await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]);
    const root = { ...s, actor_user_id: a.user, visibility_digest: visibility };
    const source = await insert(client, "read_snapshots", { ...root, kind: "connection_rows", request_fingerprint_salt: randomBytes(32) });
    await insert(client, "read_snapshot_coverage", { ...s, snapshot_id: source, dataset: "connection_rows", state: "complete", observed_as_of: new Date(), stale: false });
    const token = await insert(client, "read_snapshot_tokens", { ...s, snapshot_id: source, kind: "listing_connection_rows" });
    const snapshot = await insert(client, "read_snapshots", { ...root, kind: "home", request_fingerprint_salt: randomBytes(32), connection_token_id: token });
    const chosen = facts.slice(0, count), owned = products.slice(0, Math.ceil(count / 2));
    await step("상품", () => many(client, "read_snapshot_products", owned.map((p, n) => ({ ...s, snapshot_id: snapshot, product_id: p, product_name: "상품", normalized_name: "상품", registered_position: n + 1, urgent_position: n + 1, work_position: n + 1, on_sale: true }))));
    await step("할 일", () => many(client, "read_snapshot_tasks", make ? chosen.map((x, n) => ({ ...s, snapshot_id: snapshot, position: n + 1, ...make(x, n) })) : []));
    if (sending.length > 0) await step("발주 할 일", () => many(client, "read_snapshot_tasks", sending.map((row, n) => ({ ...s, snapshot_id: snapshot, position: count + n + 1, ...row }))));
    await step("차수", () => client.query("INSERT INTO read_snapshot_dispatches(seller_id,snapshot_id,batch_id,scheduled_at,batch_state,sent) SELECT seller_id,$1,id,scheduled_at,state,false FROM purchase_orders WHERE id=ANY($2)", [snapshot, [...new Set(chosen.map(x => x.batch))]]));
    await step("차수의 상품주문", () => many(client, "read_snapshot_dispatch_items", chosen.map(x => ({ ...s, snapshot_id: snapshot, batch_id: x.batch, order_item_id: x.item, product_id: x.product, sale_option_id: x.option }))));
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
    const sql = contract.split("<!-- sql:remaining -->\n```sql\n")[1]!.split("\n```")[0]!.replaceAll(":seller", "$1").replaceAll(":snapshot", "$2");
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
      for (let n = 1; n <= 3; n++) { const at = performance.now(); const { rows } = await app.query(sql, [a.seller, root]); show(`나머지 N, ${label} #${n} ${JSON.stringify(rows[0])}`, { 조회: performance.now() - at }); }
      await db.query("ANALYZE read_snapshot_products; ANALYZE read_snapshot_tasks; ANALYZE read_snapshot_dispatches; ANALYZE read_snapshot_dispatch_items");
    }
    await app.query("ROLLBACK"); runs.length = 0;
  }
  for (const [label, make] of runs) for (let n = 1; n <= 3; n++) show(`${label} #${n}`, await home(app, facts.length, make));
  if (runs.length > 0) {
    const pooled = await e.client("sellerorder_app");
    await db.query("TRUNCATE read_snapshot_tasks,read_snapshot_products,read_snapshot_dispatches,read_snapshot_dispatch_items; ANALYZE read_snapshot_products; ANALYZE read_snapshot_tasks");
    for (let n = 1; n <= 3; n++) await home(pooled, 20, runs.at(-1)![1]);
    await db.query("ANALYZE read_snapshot_products; ANALYZE read_snapshot_tasks");
    for (let n = 1; n <= 3; n++) await home(pooled, 20, runs.at(-1)![1]);
    show("작은 snapshot 여섯 번 뒤 같은 연결", await home(pooled, facts.length, runs.at(-1)![1]));
  }
} finally { await e.close(); await rm(directory, { recursive: true }); }
