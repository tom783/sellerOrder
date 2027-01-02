// 같은 나쁜 저장을 main과 시제품 DB에 넣고 (SQLSTATE, 문구, 거부한 함수)를 견준다.
// 바탕은 앱이 만든 정상 홈의 행이다. 새 root 아래에 그 행을 그대로 옮기면 통과하고, 줄 하나만 바꾸면 거부돼야 한다.
// 앱 역할(sellerorder_app)로 저장한다. 역할과 판매자 설정은 서버와 같다.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const pg = createRequire(new URL("../../../packages/server/package.json", import.meta.url))("pg");
type Row = Record<string, unknown>; type Client = { query(sql: string, values?: unknown[]): Promise<{ rows: Row[] }>; connect(): Promise<void>; end(): Promise<void> };
const config = JSON.parse(readFileSync(process.env.PERF_REJECT_STATE!, "utf8")) as { adminUrl: string; arms: Record<string, string>; sellers: { sellerId: string; userId: string }[] };
const at = (name: string) => { const url = new URL(config.adminUrl); url.pathname = "/" + name; return url.href; };
const [A, B] = config.sellers as [{ sellerId: string; userId: string }, { sellerId: string; userId: string }];
const TABLES = ["read_snapshot_products", "read_snapshot_tasks", "read_snapshot_dispatches", "read_snapshot_dispatch_items"] as const, LIST = "read_snapshot_product_list_items", KEPT = [...TABLES, LIST];
const salt = "sha256(convert_to(gen_random_uuid()::text,'UTF8'))", visible = "decode(repeat('cd',32),'hex')", period = ["'2026-11-01T00:00:00Z'::timestamptz", "'2026-12-01T00:00:00Z'::timestamptz"] as const;
const ORDER: Record<string, string> = { read_snapshot_dispatches: "batch_id", read_snapshot_dispatch_items: "batch_id,order_item_id", read_snapshot_products: "product_id", read_snapshot_product_list_items: "product_id", read_snapshot_tasks: "position" };

interface Base { home: string; columns: Record<string, string[]> }
type Verdict = "통과" | "거부";
/**
 * before: 앱이 읽기 전에 소유자가 바꾸는 원천, mid: 바탕 행을 넣고 나쁜 줄을 넣기 직전에 바꾸는 것. $PICK은 고른 줄의 바탕 행, $HOME·$CONNECTION·$PRODUCTS는 이번 root, $BASE는 이미 저장한 홈이다.
 */
type Case = { name: string; table: string; set?: Record<string, string>; where?: string; before?: string[]; mid?: string[]; temp?: string[]; extra?: string; big?: boolean; late?: boolean; bare?: boolean; root?: "home" | "connection" | "products"; actor?: string; seller?: string; expect?: Verdict | Record<string, Verdict> };
const quiet = (...sql: string[]) => ["SET LOCAL session_replication_role=replica", ...sql, "SET LOCAL session_replication_role=origin"];

/** 정상 홈을 만든다. 표 하나를 옮길 때 고른 줄 하나의 열만 식으로 바꾼다. 바꾼 줄은 언제나 마지막에 넣는다. 바탕 행은 판매자 설정과 상관없이 읽히는 perf_src에서 읽는다. */
async function attempt(db: Client, base: Base, c: Case, sends: boolean) {
  let stage = "준비"; const app = () => db.query("SET LOCAL ROLE sellerorder_app");
  const pick = `(SELECT id FROM perf_src.${c.table} t WHERE ${c.where ?? "true"} ORDER BY ${ORDER[c.table] ?? "id"} LIMIT 1)`;
  const fill = (sql: string) => sql.replaceAll("$PICK", `perf_src.${c.table} t WHERE t.id=${pick}`).replaceAll("$BASE", `'${base.home}'::uuid`);
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    for (const sql of c.before ?? []) await db.query(fill(sql));
    await app(); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [A.sellerId, A.userId]);
    for (const sql of c.temp ?? []) await db.query(sql);
    const root = async (kind: string, token: string | null) => (await db.query(`INSERT INTO public.read_snapshots(seller_id,actor_user_id,kind,visibility_digest,connection_token_id,request_fingerprint_salt,display_from,display_to) VALUES($1,$2,$3,${visible},$4,${salt},${kind === "products" ? period.join(",") : "NULL,NULL"}) RETURNING id`, [A.sellerId, A.userId, kind, token])).rows[0]!.id as string;
    const connection = await root("connection_rows", null);
    const token = (await db.query("INSERT INTO public.read_snapshot_tokens(seller_id,snapshot_id,kind) VALUES($1,$2,'listing_connection_rows') RETURNING id", [A.sellerId, connection])).rows[0]!.id as string;
    await db.query("INSERT INTO public.read_snapshot_coverage(seller_id,snapshot_id,dataset,state,stale) VALUES($1,$2,'connection_rows','uncollected',true)", [A.sellerId, connection]);
    const home = await root("home", token), products = c.root === "products" || c.table === LIST ? await root("products", token) : null;
    const target = c.root === "connection" ? connection : c.root === "products" || c.table === LIST && c.root !== "home" ? products! : home;
    const copy = (table: string, bad: Case | null) => {
      const skip = new Set(["id", "snapshot_id", ...(!sends && table === "read_snapshot_dispatch_items" ? ["remaining"] : []), ...(!sends && table === "read_snapshot_products" ? ["archived"] : [])]);
      const columns = base.columns[table]!.filter(x => !skip.has(x)), list = columns.map(x => `"${x}"`).join(","), from = `perf_src.${table} t`;
      const values = (set: Record<string, string>, shift: boolean) => columns.map(x => set[x] ?? (shift && x === "action_key" ? "action_key||'.b'" : shift && x === "position" ? "position+1000" : `"${x}"`)).join(",");
      if (!bad) return `INSERT INTO public.${table}(snapshot_id,${list}) SELECT '${table === c.table ? target : home}'::uuid,${list} FROM ${from} ORDER BY ${ORDER[table]}`;
      return `INSERT INTO public.${table}(snapshot_id,${list}) SELECT * FROM (
        SELECT '${target}'::uuid,${values({}, false)} FROM ${from} WHERE id<>${pick}
        ${bad.big ? `UNION ALL SELECT '${target}'::uuid,${values({}, true)} FROM ${from} WHERE action_key<>'supplier_item_name_missing'` : ""}
        ) good UNION ALL (SELECT ${bad.set?.snapshot_id ?? `'${target}'::uuid`},${values(bad.set ?? {}, false)} FROM ${from} WHERE id=${pick})`;
    };
    if (target === home && !c.bare && !c.extra) for (const table of c.table === "read_snapshot_tasks" ? ["read_snapshot_products"] : c.table === "read_snapshot_dispatch_items" ? ["read_snapshot_dispatches"] : []) await db.query(copy(table, null));
    if (c.late) {
      const list = c.table === LIST;
      for (const dataset of ["products", "tasks", "dispatches"]) await db.query("INSERT INTO public.read_snapshot_coverage(seller_id,snapshot_id,dataset,state,stale) VALUES($1,$2,$3,'uncollected',true)", [A.sellerId, home, dataset]);
      await db.query("INSERT INTO public.read_snapshot_tokens(seller_id,snapshot_id,kind) VALUES($1,$2,'home')", [A.sellerId, home]);
      if (list) { for (const dataset of ["products", "sales"]) await db.query("INSERT INTO public.read_snapshot_coverage(seller_id,snapshot_id,dataset,state,stale) VALUES($1,$2,$3,'uncollected',true)", [A.sellerId, products, dataset]);
        await db.query(`INSERT INTO public.read_snapshot_tokens(seller_id,snapshot_id,kind,request_digest,sort) VALUES($1,$2,'product_list',${salt},'work_priority')`, [A.sellerId, products]); }
      await db.query("COMMIT"); await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ"); await app();
    }
    if (c.mid) { await db.query("RESET ROLE"); for (const sql of c.mid) await db.query(fill(sql).replaceAll("$HOME", target)); await app(); }
    await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [c.seller ?? A.sellerId, c.actor ?? A.userId]);
    stage = "저장"; let rows = -1;
    if (c.extra) await db.query(fill(c.extra).replaceAll("$HOME", home).replaceAll("$CONNECTION", connection).replaceAll("$PRODUCTS", products ?? home));
    else { rows = (await db.query(copy(c.table, c.set || c.where ? c : null)) as { rowCount?: number }).rowCount ?? 0; if (!rows) throw new Error("저장한 행이 없음"); }
    await db.query("SET CONSTRAINTS ALL IMMEDIATE").catch(() => undefined);
    return { code: "통과", message: "", fn: "", stage, rows };
  } catch (error) {
    const e = error as { code?: string; message: string; where?: string; detail?: string };
    return { code: e.code ?? "?", message: e.message, fn: e.where?.match(/function (?:public\.)?(\w+)\(/)?.[1] ?? "-", stage: e.code ? stage : "준비", detail: /합성|옵션|상품 \d/.test(e.detail ?? "") ? "원문 남음" : "" };
  } finally { await db.query("ROLLBACK").catch(() => undefined); }
}

const quote = (v: unknown) => `'${String(v)}'`;
async function facts(db: Client): Promise<Record<string, string>> {
  const one = async (name: string, sql: string, values: unknown[] = []) => { const row = (await db.query(sql, values)).rows[0]; if (!row) throw new Error("바탕 자료에 없음: " + name); return quote(Object.values(row)[0]); };
  const b = B.sellerId, a = A.sellerId, f: Record<string, string> = {};
  for (const [key, table] of Object.entries({ product: "products", item: "order_items", claim: "claims", batch: "purchase_orders", exception: "exceptions", listing: "sales_listings", option: "sale_options", supplier: "suppliers", shipment: "shipments", source: "sales_sources", connection: "channel_connections" })) {
    f["b_" + key] = await one(key, `SELECT id FROM ${table} WHERE seller_id=$1 ORDER BY id LIMIT 1`, [b]); f["a_" + key] = await one(key, `SELECT id FROM ${table} WHERE seller_id=$1 ORDER BY id LIMIT 1`, [a]);
  }
  f.b_home = await one("다른 판매자의 홈", "SELECT id FROM read_snapshots WHERE seller_id=$1 AND kind='home' ORDER BY as_of DESC LIMIT 1", [b]);
  f.otherListing = await one("열쇠가 다른 판매 줄", "SELECT l.id FROM sales_listings l WHERE l.seller_id=$1 AND NOT EXISTS(SELECT 1 FROM perf_src.read_snapshot_tasks t WHERE l.id=ANY(t.listing_ids)) ORDER BY l.id LIMIT 1", [a]);
  f.looseProduct = await one("어디에도 없는 상품", "SELECT gen_random_uuid()");
  return f;
}

function cases(f: Record<string, string>): Case[] {
  const T = "read_snapshot_tasks", I = "read_snapshot_dispatch_items", P = "read_snapshot_products", item = "target_kind='order_item'", claim = "target_kind='claim'", ship = "shipment_id IS NOT NULL", map = "target_kind='mapping_group'", batch = "target_kind='batch'";
  const task = (name: string, where: string, set: Record<string, string>, rest: Partial<Case> = {}): Case => ({ name, table: T, where, set, ...rest });
  // 대상을 바꾸는 사례는 그 대상에 맞지 않는 값을 먼저 비운다. CHECK가 먼저 거부하면 원천 검사를 시험하지 못한다.
  const shape = { claim_id: "NULL", claim_type: "NULL", claim_state: "NULL", claim_shipped: "NULL", claim_task: "NULL", facts_version: "NULL", badge_kind: "NULL", deadline_kind: "NULL", due_date_only: "NULL", missing_fields: "NULL", ordered_at: "NULL", supplier_answer_state: "NULL", supplier_answer_result: "NULL", supplier_answered_at: "NULL",
    detail_supplier_id: "NULL", waiting_order_count: "NULL", unfinished_order_count: "NULL", earliest_shipping_due_at: "NULL", replacement_state: "NULL", shipment_id: "NULL", order_revision: "NULL", sent_outside_connection: "NULL", prior_return_type: "NULL", prior_return_supplier_id: "NULL", prior_return_self_ship: "NULL", send_back_self_ship: "NULL", due_at: "NULL", urgent: "false", operation_kind: "NULL" };
  const product1 = "product_ids[1]", opt = `(SELECT o.id FROM sale_options o WHERE o.product_id=t.${product1} ORDER BY o.id LIMIT 1)`, onOption = { ...shape, target_kind: "'sale_option'", product_ids: "t.product_ids[1:1]", action_key: "'option.check'" }, onProduct = { ...shape, target_kind: "'product'", target_id: `t.${product1}`, product_ids: "t.product_ids[1:1]", action_key: "'product.check'" };
  const scope = { ...shape, relation: "'unrelated'", category: "'연결·실행기'", product_ids: "'{}'::uuid[]", target_kind: "'collection_scope'", operation_kind: "'order.collect'", target_id: `${f.a_connection}::uuid`, action_key: "'collection.retry'" };
  const both = (c: Case): Case[] => [c, { ...c, name: c.name + " · 600줄 중 마지막", big: true }];
  const seller = `${quote(B.sellerId)}::uuid`, mine = quote(A.sellerId), cause = (set: string) => quiet(`UPDATE exceptions SET ${set} WHERE id=(SELECT t.exception_ids[1] FROM $PICK)`);
  const bare = { ...shape, facts_version: "1" }, otherItem = "(SELECT l.order_item_id FROM po_lines l WHERE l.seller_id=t.seller_id AND l.order_item_id NOT IN (SELECT m.order_item_id FROM po_lines m WHERE m.batch_id=t.batch_id) ORDER BY l.id LIMIT 1)", twin = (column: string) => `(SELECT x.${column} FROM perf_src.${I} x WHERE x.batch_id=t.batch_id AND x.id<>t.id ORDER BY x.order_item_id LIMIT 1)`;
  const expired = quiet("UPDATE read_snapshots SET as_of=now()-interval '901 seconds',expires_at=now()-interval '1 second',forget_at=now()+interval '86399 seconds' WHERE id='$HOME'");
  const actors = ([["할 일", T], ["발주 주문", I], ["상품", P], ["상품 목록", LIST]] as const).flatMap(([label, table]): Case[] => [
    { name: `행위자 · ${label}`, table, actor: B.userId }, { name: `판매자 · 설정만 다른 판매자(${label})`, table, seller: B.sellerId }, { name: `판매자 · 다른 판매자의 행(${label})`, table, set: { seller_id: seller } },
    { name: `늦은 추가 · ${label}`, table, late: true }, { name: `만료된 홈 · ${label}`, table, mid: expired }, { name: `없는 root · ${label}`, table, set: { snapshot_id: "gen_random_uuid()" } }, { name: `다른 판매자의 root · ${label}`, table, set: { snapshot_id: `${f.b_home}::uuid` } }]);
  return [
    { name: "정상 할 일", table: T, expect: "통과" }, { name: "정상 차수", table: "read_snapshot_dispatches", expect: "통과" }, { name: "정상 발주 주문", table: I, expect: "통과" }, { name: "정상 상품", table: P, expect: "통과" }, { name: "정상 상품 목록", table: LIST, expect: "통과" }, task("정상 할 일 · 600줄", "true", {}, { big: true, expect: "통과" }),
    task("정상 · 옵션 대상", batch, { ...onOption, target_id: opt }, { expect: "통과" }), task("정상 · 상품 대상", batch, onProduct, { expect: "통과" }), task("정상 · 주문에 붙인 클레임", claim, { ...bare, claim_type: "claim_type", claim_state: "claim_state", target_kind: "'order_item'", target_id: "(SELECT c.order_item_id FROM claims c WHERE c.id=t.target_id)", claim_id: "t.target_id", action_key: "'claim.beside'", product_ids: "product_ids" }, { expect: "통과" }),
    // 판매자 격리, 같은 토큰의 같은 답(늦은 추가·만료)
    ...actors, ...both(task("판매자 · 다른 판매자의 상품", item, { product_ids: `ARRAY[${f.b_product}]::uuid[]` })), ...both(task("판매자 · 다른 판매자의 예외", item, { exception_ids: `ARRAY[${f.b_exception}]::uuid[]` })), ...both(task("판매자 · 다른 판매자의 주문이 대상", item, { ...shape, target_id: `${f.b_item}::uuid` })),
    task("판매자 · 다른 판매자의 클레임이 대상", item, { ...shape, target_kind: "'claim'", target_id: `${f.b_claim}::uuid` }), task("판매자 · 다른 판매자의 차수가 대상", batch, { target_id: `${f.b_batch}::uuid` }), task("판매자 · 다른 판매자의 공급처가 대상", item, { ...shape, target_kind: "'supplier'", target_id: `${f.b_supplier}::uuid` }), task("판매자 · 다른 판매자의 연결이 대상", item, { ...scope, target_id: `${f.b_connection}::uuid` }),
    task("판매자 · 다른 판매자의 판매 줄", map, { listing_ids: `ARRAY[${f.b_listing}]::uuid[]` }), task("판매자 · 섞인 판매 줄", map, { listing_ids: `listing_ids||${f.b_listing}::uuid` }), task("판매자 · 다른 판매자의 송장", ship, { shipment_id: `${f.b_shipment}::uuid` }), task("판매자 · 다른 판매자의 클레임 값", item, { ...bare, claim_type: "'cancel'", claim_id: `${f.b_claim}::uuid` }),
    { name: "판매자 · 다른 판매자의 주문(발주 주문)", table: I, set: { order_item_id: `${f.b_item}::uuid` } }, { name: "판매자 · 다른 판매자의 상품(상품)", table: P, set: { product_id: `${f.b_product}::uuid` } }, { name: "판매자 · 다른 판매자의 상품(상품 목록)", table: LIST, set: { product_id: `${f.b_product}::uuid` } },
    { name: "수정 · 할 일(소유자)", table: T, extra: "RESET ROLE; UPDATE read_snapshot_tasks SET urgent=NOT urgent WHERE snapshot_id=$BASE" }, { name: "수정 · 발주 주문(소유자)", table: I, extra: "RESET ROLE; UPDATE read_snapshot_dispatch_items SET remaining=NOT remaining WHERE snapshot_id=$BASE" }, { name: "수정 · 상품(소유자)", table: P, extra: "RESET ROLE; UPDATE read_snapshot_products SET product_name='바뀜' WHERE snapshot_id=$BASE" },
    { name: "수정 · 앱 역할", table: T, extra: "UPDATE public.read_snapshot_tasks SET urgent=true" }, { name: "삭제 · 앱 역할", table: T, extra: "DELETE FROM public.read_snapshot_tasks" },
    { name: "이름공간 · 연결 root에 할 일", table: T, root: "connection" }, { name: "이름공간 · 상품 목록 root에 상품", table: P, root: "products" }, { name: "이름공간 · 홈 root에 상품 목록", table: LIST, root: "home" }, { name: "홈에 표시 매출", table: P, set: { display_revenue: "work_revenue" } },
    { name: "겹친 차례", table: T, where: "position=2", set: { position: "1" } }, { name: "겹친 발주 주문", table: I, set: { order_item_id: twin("order_item_id"), product_id: twin("product_id"), sale_option_id: twin("sale_option_id"), remaining: twin("remaining") } },
    // 원천 확인
    task("원천 · 겹친 상품", item, { product_ids: "product_ids||product_ids" }), task("원천 · 겹친 예외", item, { exception_ids: "exception_ids||exception_ids" }), task("원천 · 빈 값이 든 배열", item, { product_ids: "product_ids||NULL::uuid" }), task("원천 · 두 차원 배열", item, { product_ids: "ARRAY[product_ids]" }), task("원천 · 없는 상품", item, { product_ids: `ARRAY[${f.looseProduct}]::uuid[]` }), task("원천 · 없는 작업", item, { job_ids: "ARRAY[gen_random_uuid()]" }), task("원천 · 없는 판매 줄", item, { listing_ids: "ARRAY[gen_random_uuid()]" }),
    ...both(task("원천 · 없는 대상", item, { ...shape, target_id: "gen_random_uuid()" })), task("원천 · 상품 대상 불일치", batch, { ...onProduct, target_id: `(SELECT p.id FROM products p WHERE p.id<>t.${product1} ORDER BY p.id LIMIT 1)` }), task("원천 · 옵션 대상 불일치", batch, { ...onOption, target_id: `(SELECT o.id FROM sale_options o WHERE o.product_id<>t.${product1} ORDER BY o.id LIMIT 1)` }),
    task("원천 · 옵션에 연결되지 않은 판매 줄", batch, { ...onOption, target_id: opt, derived_on_read: "false", listing_ids: `ARRAY[${f.otherListing}]::uuid[]` }), task("원천 · 보관한 상품의 읽기 판정", batch, onProduct, { mid: quiet(`UPDATE products SET retired_at=now() WHERE id=(SELECT t.${product1} FROM $PICK)`) }),
    task("원천 · 보낼 발주에서 빠진 상품", `${batch} AND cardinality(product_ids)>1`, { product_ids: "product_ids[1:1]" }), ...([["자체 출고 차수", "channel_snapshot='self'"], ["전달 경로를 모르는 차수", "channel_snapshot='unset'"], ["취소한 차수", "state='취소됨'"], ["이미 보낸 차수", "delivered_at=now(),delivery_evidence_event_id=gen_random_uuid(),delivery_attempt_id=gen_random_uuid(),state='전달됨'"]] as const).map(([label, set]) => task("원천 · " + label, batch, {}, { before: quiet(`UPDATE purchase_orders SET ${set} WHERE id=(SELECT t.target_id FROM $PICK)`) })),
    task("원천 · 열쇠가 다른 판매 줄을 섞음", map, { listing_ids: `listing_ids||${f.otherListing}::uuid` }), task("원천 · 연결 줄의 판매 줄 없음", map, { listing_ids: "'{}'::uuid[]" }), task("원천 · 연결 줄의 잘못된 묶음 값", map, { category: "'없는 분류'" }),
    ...both(task("클레임 · 종류 불일치", claim, { ...bare, claim_type: "CASE claim_type WHEN 'cancel' THEN 'return' ELSE 'cancel' END" })), task("클레임 · 상태 불일치", `${claim} AND claim_type='cancel'`, { ...bare, claim_type: "claim_type", claim_state: "'판매자확인필요'" }), task("클레임 · 다른 주문의 클레임", item, { ...bare, claim_type: "(SELECT c.kind FROM claims c WHERE c.order_item_id<>t.target_id ORDER BY c.id LIMIT 1)", claim_id: "(SELECT c.id FROM claims c WHERE c.order_item_id<>t.target_id ORDER BY c.id LIMIT 1)" }),
    task("클레임 · 상품에 연결된 주문을 연결 안 됨으로", claim, { ...bare, claim_type: "claim_type", relation: "'unlinked_claim'", category: "'클레임'", product_ids: "'{}'::uuid[]" }), task("송장 · 판 불일치", ship, { order_revision: "order_revision+1" }), ...both(task("송장 · 다른 주문의 송장", ship, { shipment_id: "(SELECT h.id FROM shipments h WHERE h.id<>t.shipment_id AND h.superseded_at IS NULL ORDER BY h.id LIMIT 1)" })),
    task("예외 · 수집 지연을 주문에 붙임", item, {}, { before: cause("kind='collection_delayed',cause_domain='connection',read_operation_kind='order.collect',category='연결·실행기',supplier_id=NULL") }), task("예외 · 발송 기한을 주문에 붙임", item, {}, { before: cause("kind='dispatch_after_due',supplier_id=NULL") }), task("예외 · 발주 시각 없음을 주문에 붙임", item, {}, { before: cause("kind='dispatch_time_missing',supplier_id=NULL") }),
    task("예외 · 수집 범위의 예외 없음", item, { ...scope, exception_ids: "'{}'::uuid[]", listing_ids: `ARRAY[${f.a_listing}]::uuid[]` }), task("예외 · 수집 지연이 아닌 원천", item, scope), task("예외 · 작업 범위의 다른 원천", item, { ...scope, target_kind: "'operation_scope'" }),
    ...([["차수에 없는 주문", { order_item_id: otherItem, sale_option_id: `(SELECT i.sale_option_id FROM order_items i WHERE i.id=${otherItem})`, product_id: `(SELECT o.product_id FROM order_items i JOIN sale_options o ON o.id=i.sale_option_id WHERE i.id=${otherItem})` }], ["다른 상품", { product_id: "(SELECT p.id FROM products p WHERE p.id<>t.product_id ORDER BY p.id LIMIT 1)" }], ["상품 비움", { product_id: "NULL" }], ["다른 옵션", { sale_option_id: "(SELECT o.id FROM sale_options o WHERE o.id<>t.sale_option_id ORDER BY o.id LIMIT 1)" }], ["남은 줄 표시가 다름", { remaining: "NOT remaining" }]] as [string, Record<string, string>][]).map(([label, set]) => ({ name: "발주 주문 · " + label, table: I, set })),
    { name: "발주 주문 · 차수 행 없음", table: I, bare: true }, { name: "상품 · 보관 표시가 다름", table: P, set: { archived: "NOT archived" }, expect: { main: "통과", p1: "통과" } },
    // 이름 가로채기: 앱이 같은 이름의 임시 표를 만들어도 결과가 같다.
    ...["added", "products", "order_items", "exceptions", "read_snapshots", "po_lines"].map((name): Case => ({ name: `임시 표 ${name} · 다른 판매자의 상품`, table: T, where: item, set: { product_ids: `ARRAY[${f.b_product}]::uuid[]` }, temp: [`CREATE TEMP TABLE ${name}(id uuid,seller_id uuid,snapshot_id uuid,product_ids uuid[],target_kind text)`, ...(name === "products" ? [`INSERT INTO pg_temp.products(id,seller_id) VALUES(${f.b_product}::uuid,${mine}::uuid)`] : [])] })),
  ];
}

const connectionCases = (f: Record<string, string>): Case[] => {
  const good = { seller_id: `${quote(A.sellerId)}::uuid`, snapshot_id: "'$CONNECTION'::uuid", sales_source_id: "l.sales_source_id", key_domain: "CASE WHEN l.external_product_id IS NULL THEN 'raw_name' ELSE 'external_id' END", external_product_id: "l.external_product_id", key_digest: "decode(repeat('00',32),'hex')", representative_listing_id: "l.id", display_product_name: "l.product_name_raw", option_text: "l.option_text_raw", position: "row_number() OVER(ORDER BY l.id)", waiting_order_count: "0", members: "jsonb_build_array(jsonb_build_object('listing_id',l.id,'mapping_state',l.mapping_state))" };
  const from = `FROM (SELECT l.*,row_number() OVER(ORDER BY l.id DESC) n FROM sales_listings l WHERE l.seller_id=${quote(A.sellerId)} AND l.mapping_state IN ('발견됨','제안있음')) l`;
  const make = (name: string, bad: Partial<Record<keyof typeof good, string>> | null, expect?: string): Case => ({ name: "연결 행 · " + name, table: "read_snapshot_connection_rows", expect,
    extra: `INSERT INTO public.read_snapshot_connection_rows(${Object.keys(good).map(k => `"${k}"`).join(",")}) SELECT ${Object.entries(good).map(([k, v]) => bad && k in bad ? `CASE WHEN l.n=1 THEN ${bad[k as keyof typeof good]} ELSE ${v} END` : v).join(",")} ${from}` });
  return [make("정상", null, "통과"), make("상품명 불일치", { display_product_name: "'다른 이름'" }), make("옵션 불일치", { option_text: "'다른 옵션'" }), make("판매처 불일치", { sales_source_id: `${f.b_source}::uuid` }), make("열쇠 종류 불일치", { key_domain: "CASE WHEN l.external_product_id IS NULL THEN 'external_id' ELSE 'raw_name' END" }), make("구성에 다른 칸", { members: "jsonb_build_array(jsonb_build_object('listing_id',l.id,'mapping_state',l.mapping_state,'recipient','원문 금지'))" }),
    make("구성 상태 불일치", { members: "jsonb_build_array(jsonb_build_object('listing_id',l.id,'mapping_state','연결됨'))" }), make("구성 UUID 깨짐", { members: "jsonb_build_array(jsonb_build_object('listing_id','원문','mapping_state',l.mapping_state))" }), make("구성 비움", { members: "'[]'::jsonb" }), make("구성이 배열 아님", { members: "'{}'::jsonb" }), make("구성 겹침", { members: "jsonb_build_array(jsonb_build_object('listing_id',l.id,'mapping_state',l.mapping_state),jsonb_build_object('listing_id',l.id,'mapping_state',l.mapping_state))" }),
    make("다른 판매자의 판매 줄", { representative_listing_id: `${f.b_listing}::uuid`, members: `jsonb_build_array(jsonb_build_object('listing_id',${f.b_listing}::uuid,'mapping_state','발견됨'))` }), make("홈 root에 연결 행", { snapshot_id: "'$HOME'::uuid" }), make("차례 0", { position: "0" }), make("다른 판매자의 행", { seller_id: `${quote(B.sellerId)}::uuid` })];
};

const results: Record<string, { expect: Case["expect"]; arms: Record<string, Awaited<ReturnType<typeof attempt>>> }> = {}, reached: Record<string, Record<string, number>> = {}, arms = Object.keys(config.arms), main = arms[0]!;
await Promise.all(Object.entries(config.arms).map(async ([arm, name]) => {
  const db = new pg.Client({ connectionString: at(name) }) as Client; await db.connect(); await db.query("SET client_min_messages=error");
  const home = (await db.query("SELECT s.id FROM read_snapshots s WHERE s.seller_id=$1 AND s.kind='home' AND s.payload_purged_at IS NULL AND EXISTS(SELECT 1 FROM read_snapshot_tasks t WHERE t.snapshot_id=s.id) ORDER BY s.as_of DESC LIMIT 1", [A.sellerId])).rows[0]!.id as string, columns: Record<string, string[]> = {};
  await db.query("DROP SCHEMA IF EXISTS perf_src CASCADE; CREATE SCHEMA perf_src; GRANT USAGE ON SCHEMA perf_src TO sellerorder_app"); await db.query(`GRANT TEMP ON DATABASE "${name}" TO sellerorder_app`);
  for (const table of TABLES) await db.query(`CREATE TABLE perf_src.${table} AS SELECT * FROM public.${table} WHERE snapshot_id='${home}'`);
  await db.query(`CREATE TABLE perf_src.${LIST} AS SELECT id,seller_id,snapshot_id,product_id,product_name,normalized_name,last_checked_at,registered_position,urgent_position,work_position,0::bigint todo_count,0::bigint urgent_count,work_revenue,work_revenue display_revenue FROM perf_src.read_snapshot_products`);
  await db.query("GRANT SELECT ON ALL TABLES IN SCHEMA perf_src TO sellerorder_app");
  for (const table of KEPT) columns[table] = (await db.query("SELECT attname::text FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped ORDER BY attnum", ["public." + table])).rows.map(x => x.attname as string);
  const f = await facts(db); reached[arm] = {};
  await db.query("ANALYZE perf_src.read_snapshot_tasks; ANALYZE perf_src.read_snapshot_dispatch_items"); const queue = [...cases(f), ...connectionCases(f)];
  // 사례마다 root를 새로 만들고 되돌리므로 한 DB에서 나눠 돌려도 서로 보지 않는다.
  await Promise.all([1, 2].map(async () => { const db = new pg.Client({ connectionString: at(name) }) as Client; await db.connect(); await db.query("SET client_min_messages=error"); for (let c: Case | undefined; (c = queue.shift());) {
    // main과 P1에는 지금 서버처럼 remaining·archived를 비워 보낸다. 그 값을 바꾸는 사례만 값을 보낸다.
    const r = await attempt(db, { home, columns }, c, /remaining|archived/.test(JSON.stringify(c.set ?? {})) || !["main", "p1", "p2old"].includes(arm));
    (results[c.name] ??= { expect: c.expect ?? "거부", arms: {} }).arms[arm] = r; if (r.fn !== "-" && r.fn) reached[arm]![r.fn] = (reached[arm]![r.fn] ?? 0) + 1;
  } await db.end(); }));
  await db.end();
}));
const count: Record<string, { same: number; words: number; code: number; intended: number }> = {}, different: string[] = [], wrong: string[] = [];
for (const [name, { expect, arms: row }] of Object.entries(results)) for (const arm of arms) {
  const r = row[arm]!, m = row[main]!, want = typeof expect === "object" ? expect[arm] ?? "거부" : expect;
  if (r.stage !== "저장") wrong.push(`${arm} 준비에서 멈춤 · ${name} · ${r.code} ${r.message}`); else if ((want === "통과") !== (r.code === "통과")) wrong.push(`${arm} 기대와 다름 · ${name} · ${r.code} ${r.message.slice(0, 120)}`);
  if ("detail" in r && r.detail) wrong.push(`${arm} 오류 상세에 원문 · ${name}`);
  if (arm === main || r.stage !== "저장" || m.stage !== "저장") continue;
  const c = count[arm] ??= { same: 0, words: 0, code: 0, intended: 0 };
  if (typeof expect === "object" && r.code !== m.code) { c.intended++; different.push(`더 엄격 ${arm} · ${name} · main ${m.code} → ${r.code} "${r.message.slice(0, 80)}"`); }
  else if (r.code === m.code && r.message === m.message) c.same++;
  else if (r.code === m.code) { c.words++; different.push(`문구만 다름 ${arm} · ${name} · ${r.code} · main "${m.message.slice(0, 80)}" → "${r.message.slice(0, 80)}"`); } else { c.code++; different.push(`SQLSTATE 다름 ${arm} · ${name} · main ${m.code} "${m.message.slice(0, 70)}" → ${r.code} "${r.message.slice(0, 70)}"`); }
}
writeFileSync(process.env.PERF_REJECT_OUT!, JSON.stringify({ arms: config.arms, results, reached, count, different, wrong }, null, 1));
console.log(`사례 ${Object.keys(results).length}개`, JSON.stringify(count)); console.log(wrong.length ? "확인할 것\n" + wrong.join("\n") : "기대와 다른 사례 없음"); console.log(different.join("\n")); console.log("거부한 함수", JSON.stringify(reached, null, 1));
