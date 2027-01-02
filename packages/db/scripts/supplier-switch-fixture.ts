import assert from "node:assert/strict";
import type pg from "pg";
import { one, stage, type Placed, type Who } from "./dispatch-calendar-fixture.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { relink, unlinkedOut } from "./order-link-fixture.ts";

// T277-206 상품의 공급처나 연결을 바꾸는 저장(DB.md §27.6)의 시험 동작. 옮기는 서버(T277-203)가 지킬 잠금 순서와 문장 순서를 흉내 내며 제품 코드가 아니다. 표마다 한 문장으로 쓴다. 격리 PG17 전용.
type Row = Record<string, unknown>;
/** 주문마다 정한 것. busy가 하나라도 있으면 저장하지 않는다. */
export type Fate = "move" | "sent" | "chosen" | "resend" | "busy";
export type Reason = "supplier_changed" | "mapping_changed" | "mapping_required";
/** options의 주문을 to의 다음 발주로 옮긴다. next가 있으면 상품 연결 변경, to가 NULL이면 연결 해제다. was는 바꾸기 전 상품의 공급처다. listings는 그 판매처 줄의 주문만 볼 때, link는 주문의 연결을 옮기는 문장을 바꿔 쓸 때 준다. */
export type Plan = { options: string[]; was: string; to: string | null; reason: Reason; next?: string; listings?: string[]; /** 규칙을 어긴 저장에서 빠뜨리는 주문 */ skip?: string[]; apply: (c: pg.Client) => Promise<unknown>; link?: (c: pg.Client, items: string[]) => Promise<unknown> };
export type Result = { fates: Record<string, Fate>; moved: number; placed: number; closed: string[] };
/** 시험이 문장 사이에 끼어들거나 한 단계를 빠뜨리는 자리. 정상 저장은 쓰지 않는다. */
export type Bend = { locked?: () => Promise<unknown>; blind?: boolean; stale?: boolean; narrow?: boolean };
const SUPPLY = "'supply_unlinked','supply_reconfirm','supply_out_of_stock'", OPEN = "'해결됨','자동해소됨'";

/** 어느 주문을 옮길지 가르는 조회(BR-025의 표). 끝나지 않은 줄이 하나라도 이미 나갔을 수 있으면 두고, 보내는 중이면 저장을 받지 않는다. 이미 나갔을 수 있는 차수에서 빠져 지금은 다른 차수에 있는 주문도 둔다. 그 주문만 다른 공급처로 정한 것은 상품의 공급처만 바꿀 때 두고, 연결을 바꾸거나 풀면 옮긴다. 내 상품을 바로 고른 주문은 연결을 따르지 않는다. 줄의 연결을 바꾸거나 풀면 새 연결과 다른 상품의 주문을 모두 고른다(R507). 앞선 변경 뒤에 옛 상품으로 들어온 주문도 든다. */
const chosen = (p: Plan) => p.listings && p.reason !== "supplier_changed" ? `$1::uuid[] IS NOT NULL AND ${p.next ? `i.sale_option_id<>'${p.next}'` : "i.sale_option_id IS NOT NULL"}` : "i.sale_option_id=ANY($1)";
const targets = (p: Plan) => `SELECT f.id run,f.order_item_id item,f.state,f.supplier_id supplier,i.sale_option_id opt,f.created_at base,a.batch_id old,CASE
  WHEN EXISTS(SELECT 1 FROM po_lines l JOIN purchase_orders p ON p.id=l.batch_id WHERE l.fulfillment_id=f.id AND l.ended_at IS NULL AND p.state IN ('전송전확인','전송중','사람확인대기','판매자발송대기','방확인대기')) THEN 'busy'
  WHEN f.kind='replacement' AND NOT so_supply_stopped(f.order_item_id) THEN 'resend'
  WHEN ${p.reason === "supplier_changed"} AND f.supplier_id IS DISTINCT FROM $2 AND EXISTS(SELECT 1 FROM state_events e WHERE e.fulfillment_id=f.id AND e.transition_id='TRN-ORD-18') THEN 'chosen'
  WHEN so_order_left_sent(f.id) THEN 'sent'
  WHEN EXISTS(SELECT 1 FROM po_lines l JOIN purchase_orders p ON p.id=l.batch_id WHERE l.fulfillment_id=f.id AND l.ended_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM po_exclusions x WHERE x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND x.override_by IS NULL)
    AND NOT (p.state IN ('차수열림','검토대기') OR p.state='전달실패' AND p.delivered_at IS NULL AND NOT EXISTS(SELECT 1 FROM batch_handoff_files w WHERE w.batch_id=p.id AND w.superseded_at IS NULL)
     AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.batch_id=p.id AND e.to_state='전달실패' AND e.from_state<>'전달실패' AND (e.transition_id='TRN-PO-07' AND e.reason_code IN ('manual_handoff','post_failed','link_inactive')) IS NOT TRUE))) THEN 'sent'
  ELSE 'move' END fate
 FROM fulfillment_runs f JOIN order_items i ON i.id=f.order_item_id LEFT JOIN po_assignments a ON a.fulfillment_id=f.id WHERE ${chosen(p)}${p.reason === "supplier_changed" ? "" : " AND i.quantity_unit='listing'"}${p.listings ? ` AND i.listing_id=ANY('{${p.listings.join()}}')` : ""}${p.skip ? ` AND i.id<>ALL('{${p.skip.join()}}')` : ""} AND f.state IN ('발주대기','발주보류') AND f.ended_at IS NULL ORDER BY f.order_item_id`;

export async function change(c: pg.Client, who: { seller: string | null; user: string }, p: Plan, bend: Bend = {}): Promise<Result> {
  const read = async () => (await c.query(targets(p), [p.options, p.was])).rows as { run: string; item: string; supplier: string | null; opt: string; old: string | null; fate: Fate }[];
  const batches = async (runs: string[]) => (await c.query("SELECT DISTINCT batch_id b FROM po_lines WHERE fulfillment_id=ANY($1) AND ended_at IS NULL ORDER BY 1", [runs])).rows.map(r => r.b as string);
  // 1. 대상 주문의 끝난 줄이 가리키는 옛 공급처도 함께 잠근다. commit 때 그 차수의 판이 오르며 옛 공급처를 잠가, 빠뜨리면 다른 저장과 교착한다.
  //    공급처 → 상품 → 판매 옵션 → 상품주문 → 차수를 한 번에 잠근다. 판매처 줄은 listings를 준 저장(연결 변경과 해제)만 잠근다.
  const seen = await read(), were = [...new Set([...p.options, ...seen.map(r => r.opt)])], options = p.next ? [...were, p.next] : were, products = (await c.query("SELECT DISTINCT product_id p FROM sale_options WHERE id=ANY($1)", [options])).rows.map(r => r.p as string);
  const past = bend.narrow ? [] : (await c.query("SELECT DISTINCT supplier_id s FROM po_lines WHERE fulfillment_id=ANY($1) AND ended_at IS NOT NULL", [seen.map(r => r.run)])).rows.map(r => r.s as string);
  const roots: [string, string][] = [...[...new Set([p.was, p.to, ...seen.map(r => r.supplier), ...past].filter((s): s is string => !!s))].map((s): [string, string] => ["suppliers", s]), ...products.map((s): [string, string] => ["products", s]), ...options.map((s): [string, string] => ["sale_options", s]), ...(p.listings ?? []).map((s): [string, string] => ["sales_listings", s]), ...seen.map((r): [string, string] => ["order_items", r.item]), ...(await batches(seen.map(r => r.run))).map((s): [string, string] => ["purchase_orders", s])];
  await c.query("SELECT so_lock_mutation_roots($1,$2)", [roots.map(r => r[0]), roots.map(r => r[1])]); await bend.locked?.();
  // 2. 잠근 뒤 다시 읽는다. 다르면 처음부터 다시 한다.
  const rows = await read(); if (!bend.stale && JSON.stringify(rows.map(r => [r.item, r.old, r.fate])) !== JSON.stringify(seen.map(r => [r.item, r.old, r.fate]))) throw new h.Stopped("RETRY", "잠근 뒤 대상이 다름");
  if (!bend.blind && rows.some(r => r.fate === "busy")) throw new h.Stopped("BUSY", "지금 발주를 보내는 중");
  const fates = Object.fromEntries(rows.map(r => [r.item, r.fate])), held = await batches(rows.filter(r => r.fate === "move" || bend.blind).map(r => r.run));
  // 3. 상품의 공급처나 연결을 바꾼다. 시각은 한 번만 읽는다. OFFSET 0은 대상을 고르기 전에 판매자의 모든 이행에 나갔는지를 묻지 않게 한다.
  await p.apply(c); const now = await one(c, "SELECT clock_timestamp()::text"), snap = p.to ? await h.side(c, p.to, p.next) : null;
  await c.query("DROP TABLE IF EXISTS switching"); await c.query(`CREATE TEMP TABLE switching ON COMMIT DROP AS SELECT x.*,CASE WHEN x.state='발주대기' AND $3::uuid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM claims k WHERE k.order_item_id=x.item AND k.kind='cancel' AND k.cancel_state NOT IN ('취소거부됨','고객철회됨'))
     THEN so_order_dispatch_at(so_seller_id(),$3,coalesce(o.schedule_override_id,q.default_schedule_id),x.base,$4) END at FROM (${targets(p)} OFFSET 0) x JOIN sale_options o ON o.id=coalesce($5::uuid,x.opt) JOIN products q ON q.id=o.product_id WHERE x.fate='move' OR $6`, [p.options, p.was, p.to, now, p.next ?? null, !!bend.blind]);
  // 4. 줄 끝내기, 배정 풀기, 연결 바꾸기.
  await c.query("UPDATE po_lines l SET ended_at=$1 FROM switching m WHERE l.fulfillment_id=m.run AND l.ended_at IS NULL", [now]);
  await c.query("SELECT so_release_ended_assignment(old,item) FROM switching WHERE old IS NOT NULL ORDER BY item");
  const sides = p.next ? await c.query("SELECT o.id option_id,o.name option_name,q.id product_id,q.name product_name FROM sale_options o JOIN products q ON q.id=o.product_id WHERE o.id=ANY($1)", [were]) : null;
  if (p.next || !p.to) { const items = (await c.query("SELECT item FROM switching ORDER BY item")).rows.map(r => r.item as string); await (p.link?.(c, items) ?? relink(c, items, p.next ?? null)); }
  if (!p.to) await unlinkedOut(c, (await c.query("SELECT run FROM switching")).rows.map(r => r.run as string));
  // 5. 이행의 공급처를 덮어쓰고 옮긴 기록을 남긴다. 연결 해제는 매칭필요로 돌아간다.
  await c.query("UPDATE fulfillment_runs f SET supplier_id=$1,version=f.version+1,state=CASE WHEN $1::uuid IS NULL THEN '매칭필요' ELSE f.state END FROM switching m WHERE f.id=m.run", [p.to]);
  const moved = (await c.query(`INSERT INTO state_events(seller_id,domain,fulfillment_id,transition_id,from_state,to_state,aggregate_version,actor_type,actor_id,occurred_at,policy_revision,correlation_id,reason_code,switch_snapshot)
    SELECT f.seller_id,'fulfillment',f.id,CASE WHEN $1::jsonb IS NULL THEN CASE m.state WHEN '발주대기' THEN 'TRN-ORD-35' ELSE 'TRN-ORD-36' END ELSE CASE m.state WHEN '발주대기' THEN 'TRN-ORD-46' ELSE 'TRN-ORD-47' END END,m.state,f.state,f.version,'owner',$2,$3,'T277-206',gen_random_uuid(),$4,
     CASE WHEN $1::jsonb IS NOT NULL THEN jsonb_build_object('from',jsonb_build_object('supplier_id',s.id,'supplier_name',s.name)||coalesce((SELECT to_jsonb(k) FROM jsonb_to_recordset($5::jsonb) k(option_id uuid,option_name text,product_id uuid,product_name text) WHERE k.option_id=m.opt),'{}'),'to',$1::jsonb) END
    FROM switching m JOIN fulfillment_runs f ON f.id=m.run LEFT JOIN suppliers s ON s.id=m.supplier`, [snap && JSON.stringify(snap), who.user, now, p.reason, JSON.stringify(sides?.rows ?? [])])).rowCount!;
  // 6. 옛 공급처의 거래처 상품 예외를 닫는다(§19.28.1).
  for (const e of (await c.query(`SELECT id,state FROM exceptions WHERE cause_domain='sale_option' AND cause_id=ANY($1) AND kind IN (${SUPPLY}) AND state NOT IN (${OPEN}) ORDER BY id`, [p.next || !p.to ? [] : p.options])).rows) {
    const name = { 열림: "EXC-04", 긴급: "EXC-07", 미룸: "EXC-11", 담당중: "EXC-12" }[e.state as string]!; await h.move(c, who.seller, name, e.id, { at: now, set: { resolved_at: now }, event: { reason_code: "supplier_changed" } });
  }
  // 7. 새 공급처의 다음 발주에 싣는다. 시각이 없으면 배정 없이 남는다.
  await c.query("INSERT INTO purchase_orders(seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,send_idempotency_key,state) SELECT so_seller_id(),$1,at,CASE WHEN (SELECT kind FROM suppliers WHERE id=$1)='self' THEN 'self' ELSE 'manual' END,'review',0,gen_random_uuid(),'차수열림' FROM (SELECT DISTINCT at FROM switching WHERE at IS NOT NULL) q ON CONFLICT(seller_id,supplier_id,scheduled_at) WHERE NOT slot_released DO NOTHING", [p.to]);
  const placed = (await c.query(`WITH line AS (INSERT INTO po_lines(seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) SELECT so_seller_id(),b.id,m.run,m.item,'합성','합성','[]',1,$1 FROM switching m JOIN purchase_orders b ON b.supplier_id=$1 AND b.scheduled_at=m.at AND b.state='차수열림' RETURNING seller_id,order_item_id,fulfillment_id,batch_id,id)
    INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) SELECT * FROM line`, [p.to])).rowCount!;
  // 8. 비게 된 차수를 닫는다. 차수열림만 시각을 비운다.
  const closed = (await c.query(`UPDATE purchase_orders p SET state='취소됨',version=version+1,slot_released=(p.state='차수열림') FROM (SELECT id,state was FROM purchase_orders WHERE id=ANY($1)) w WHERE w.id=p.id AND p.state IN ('차수열림','검토대기','전달실패')
    AND NOT EXISTS(SELECT 1 FROM po_lines l WHERE l.batch_id=p.id AND l.ended_at IS NULL) AND NOT EXISTS(SELECT 1 FROM po_assignments a WHERE a.batch_id=p.id) RETURNING p.id,p.version,w.was`, [held])).rows as { id: string; version: string; was: string }[];
  await c.query(`INSERT INTO state_events(seller_id,domain,batch_id,transition_id,from_state,to_state,aggregate_version,actor_type,actor_id,occurred_at,policy_revision,correlation_id,reason_code)
    SELECT so_seller_id(),'batch',x.id,CASE x.was WHEN '차수열림' THEN 'TRN-PO-42' WHEN '검토대기' THEN 'TRN-PO-35' ELSE 'TRN-PO-36' END,x.was,'취소됨',x.version,CASE x.was WHEN '차수열림' THEN 'owner' ELSE 'system' END,CASE x.was WHEN '차수열림' THEN $2::uuid END,$3::timestamptz,'T277-206',gen_random_uuid(),$4 FROM jsonb_to_recordset($1::jsonb) x(id uuid,version bigint,was text)`, [JSON.stringify(closed), who.user, now, p.reason]);
  return { fates, moved, placed, closed: closed.map(r => r.id).sort() };
}

/** 두 공급처와 상품 하나. 앞으로 사흘을 쉬게 해 다음 발주는 늘 나흘 뒤 16:00이다. */
export async function ground(label: string, through?: string, o: { statistics?: boolean } = {}) {
  const t = await stage(label, through, o), { db, a } = t, NEXT = `${t.day(4)} 16:00`;
  // 거래처 상품 예외의 원인 sale_option은 T277-155가 등록한다. 여기서는 그 한 줄만 더한 함수로 본다.
  const def = await one(db, "SELECT pg_get_functiondef('so_relational_guard()'::regprocedure)") as string, from = "WHEN 'supplier' THEN 'suppliers'"; assert.equal(def.split(from).length, 2); await db.query(def.replace(from, `${from} WHEN 'sale_option' THEN 'sale_options'`));
  let n = 0;
  async function partner(c: pg.Client, kind = "supplier", who: Who = a, timed = true) { const s = await t.supplier(c, kind, who); await c.query("UPDATE suppliers SET name=$2 WHERE id=$1", [s, `공급처 ${++n}`]); if (!timed) return s; if (kind === "self") { if (!await one(c, "SELECT 1 FROM product_schedules WHERE workplace")) { await t.hours(c, { workplace: true }, [["16:00", 127]], who); await t.closed(c, t.dates(0, 3, { scope: "workplace" }), who); } } else { await t.hours(c, { supplier_id: s }, [["16:00", 127]], who); const k = await t.closed(c, t.dates(0, 3), who); await t.target(c, k, s, who); } return s; }
  async function shop(c: pg.Client = db, o: { from?: string; to?: string; timed?: boolean } = {}, who: Who = a) { const s = await partner(c, o.from, who), to = await partner(c, o.to, who, o.timed !== false), g = await t.option(c, s, who); await c.query("UPDATE products SET name=$2 WHERE id=$1", [g.product, `상품 ${++n}`]); return { s, to, ...g }; }
  type Shop = Awaited<ReturnType<typeof shop>>;
  const supplierPlan = (g: { s: string; to: string; option: string; product: string }, to = g.to, was = g.s): Plan => ({ options: [g.option], was, to, reason: "supplier_changed", apply: c => c.query("UPDATE products SET default_supplier_id=$2 WHERE id=$1", [g.product, to]) });
  const mappingPlan = (g: Shop, next: string, to: string): Plan => ({ options: [g.option], was: g.s, to, reason: "mapping_changed", next, apply: async () => undefined });
  const unlinkPlan = (g: Shop): Plan => ({ options: [g.option], was: g.s, to: null, reason: "mapping_required", apply: async () => undefined });
  /** manual-handoff-fixture의 동작에 넘길 발주서 모양 */
  async function sheet(c: pg.Client, supplier: string, batch: string): Promise<h.Batch> { const items = (await c.query("SELECT order_item_id item,fulfillment_id run,id line FROM po_lines WHERE batch_id=$1 AND ended_at IS NULL ORDER BY 1", [batch])).rows as h.Item[]; return { ...a, supplier, batch, items } as unknown as h.Batch; }
  /** 지난 16:00의 차수를 정한 상태까지 민다. 확정은 frozen_at과 함께 한다. beside는 함께 든 다른 상품의 주문이고 마지막에 온다. */
  async function past(c: pg.Client, s: string, opt: string, count = 1, upto: "차수열림" | "전송전확인" | "검토대기" | "전송중" | "전달실패" | "전달됨" = "차수열림", reason: string | null = "manual_handoff", more: Row = {}, beside?: string) {
    const x = await t.open(c, s, t.kst(-1 - n++ % 300, "16:00"), more), items: Placed[] = []; for (let k = 0; k < count; k++) items.push(await t.order(c, s, x, opt)); if (beside) items.push(await t.order(c, s, x, beside)); if (upto === "차수열림") return { x, items };
    await t.move(c, x, "PO-01"); if (upto === "전송전확인") return { x, items }; await t.move(c, x, "PO-02"); if (upto === "검토대기") return { x, items };
    await t.move(c, x, "PO-04", ",frozen_at=clock_timestamp()"); if (upto === "전송중") return { x, items }; if (upto === "전달됨") await h.delivered(c, await sheet(c, s, x)); else await t.move(c, x, "PO-07", "", { reason_code: reason }); return { x, items };
  }
  const lines = async (i: Placed, c = db) => (await c.query("SELECT l.batch_id b,l.supplier_id s FROM po_lines l WHERE l.fulfillment_id=$1 AND l.ended_at IS NULL ORDER BY 1", [i.run])).rows as { b: string; s: string }[];
  const supplierOf = (i: Placed, c = db) => one(c, "SELECT supplier_id FROM fulfillment_runs WHERE id=$1", [i.run]) as Promise<string | null>;
  const events = async (key: string, c = db) => (await c.query("SELECT transition_id t FROM state_events WHERE fulfillment_id=$1 OR batch_id=$1 ORDER BY aggregate_version", [key])).rows.map(r => (r.t as string).replace("TRN-", ""));
  const stop = (c: pg.Client, option: string, kind = "supply_unlinked") => insert(c, "exceptions", { seller_id: a.seller, kind, cause_domain: "sale_option", cause_id: option, category: "발주", immediate_action: true, state: "열림" });
  /** 끝난 주문에 교환 재발송 이행을 만든다. */
  async function replacement(c: pg.Client, s: string, opt: string): Promise<Placed & { claim: string }> {
    const { x, items } = await past(c, s, opt, 1, "전달됨"), i = items[0]!; await h.ship(c, await sheet(c, s, x), (await sheet(c, s, x)).items[0]!); await h.move(c, a.seller, "ORD-10", i.run); await h.move(c, a.seller, "ORD-20", i.run); const at = await h.now(c); await h.move(c, a.seller, "ORD-24", i.run, { at, set: { dispatched_confirmed_at: at }, event: { terminal_time_source: "shipment_confirmation" } }); await h.release(c, await sheet(c, s, x), (await sheet(c, s, x)).items[0]!); await flush(c); await c.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [i.run]);
    const claim = await insert(c, "claims", { seller_id: a.seller, order_item_id: i.item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind: "exchange", external_status_raw: "합성", observed_at: new Date(), return_state: "접수감지" });
    const run = await insert(c, "fulfillment_runs", { seller_id: a.seller, order_item_id: i.item, supplier_id: s, kind: "replacement", replacement_claim_id: claim, prior_run_id: i.run, option_snapshot: {}, components_snapshot: [], state: "신규" }); await t.move(c, run, "ORD-01"); return { item: i.item, run, claim };
  }
  /** T277-256의 두 검사(DB.md §31)가 없던 때의 저장. 보내는 중이나 까닭을 모르는 실패에서 보류하거나 뺀 자료는 이제 새로 생기지 않지만, 이미 저장된 것의 판정(§27.6.1)은 남으므로 그 자료를 이렇게 만든다. 안에서 거부되면 부른 쪽의 savepoint가 함수도 되돌린다. */
  async function before<R>(run: () => Promise<R>): Promise<R> {
    const names = ["so_send_result_guard", "so_send_start_guard"], defs: string[] = []; for (const n of names) defs.push(await one(db, "SELECT pg_get_functiondef(oid) FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [n]) as string);
    const swap = async (sql: string[]) => { const role = await one(db, "SELECT current_user") as string; await db.query("RESET ROLE"); for (const s of sql) await db.query(s); await db.query(`SET LOCAL ROLE ${role}`); };
    await swap(defs.map(d => d.replace(/AS \$function\$[\s\S]*\$function\$/, () => "AS $function$ BEGIN RETURN NULL; END $function$"))); const r = await run(); await swap(defs); return r;
  }
  return { ...t, NEXT, before, partner, shop, supplierPlan, mappingPlan, unlinkPlan, sheet, past, lines, supplierOf, events, stop, replacement, change: (c: pg.Client, p: Plan, bend?: Bend) => change(c, a, p, bend) };
}
export type Ground = Awaited<ReturnType<typeof ground>>;
export type Edit = [name: string, from: string, to: string];
/** 규칙을 뺀 변이와 옛 자료 심기. 거부와 통과를 함께 보는 시험들이 같이 쓴다. */
export function tools(t: Ground) {
  type Act = () => Promise<unknown>;
  const { db } = t; let kills = 0;
  /** 규칙 하나(함수 여러 곳일 수 있음)를 뺀 채로 돌린다. */
  const without = (edits: Edit[], run: Act): Promise<unknown> => edits.length ? t.mutant(...edits[0]!, () => without(edits.slice(1), run)) : run();
  /** 규칙을 빼면 거부되던 것이 저장된다. */
  async function killed(label: string, edits: Edit[], run: Act) { const r = await without(edits, () => t.attempt(db, run)) as { error?: Error }; assert.equal(r.error, undefined, `변이 ${label}: 여전히 거부 ${r.error?.message}`); kills++; process.stdout.write(`변이 ${label}: 저장됨\n`); }
  /** 통과시키는 예외를 빼면 정상 저장이 거부된다. rule을 주면 거부한 함수와 문구까지 견주어, 다른 검사가 대신 거부한 것을 통과로 세지 않는다. */
  async function needed(label: string, edits: Edit[], run: Act, rule?: h.Rule) { const r = await without(edits, () => t.attempt(db, run)) as { error?: Error & { code?: string } }; assert(r.error, `변이 ${label}: 그대로 저장됨`); assert.equal(r.error.code, "23514", `변이 ${label}: 검사가 아닌 오류 ${r.error.message}`); if (rule) h.rejected(r.error, `변이 ${label}`, rule); kills++; process.stdout.write(`변이 ${label}: 정상 저장이 거부됨\n`); }
  /** 줄을 끝낼 때 DB가 적은 근거(T277-295)가 대신 열어 주지 않는 판에서 본다. 그 근거가 없어도 저장되고, 예외까지 빼면 거부된다. */
  async function alone(label: string, edits: Edit[], run: Act, rule: h.Rule = { message: "보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음" }) { const unmarked: Edit = ["so_run_left_sent", "l.left_unsent IS TRUE", "false"], r = await without([unmarked], () => t.attempt(db, run)) as { error?: Error }; assert.equal(r.error, undefined, `변이 ${label}: 줄에 적은 근거 없이는 거부됨 ${r.error?.message}`); await needed(label, [unmarked, ...edits], run, rule); }
  /** 소유자가 trigger 없이 값을 심는다. */
  const plant = async (sql: string, args: unknown[]) => { await db.query("RESET ROLE; SET LOCAL session_replication_role=replica"); await db.query(sql, args); await db.query("SET LOCAL session_replication_role=origin"); await t.as("app"); };
  return { killed, needed, alone, plant, tally: () => kills };
}
