import assert from "node:assert/strict";
import type pg from "pg";
import { one, type Placed } from "./dispatch-calendar-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { intake, register } from "./quantity-multiplier-fixture.ts";
import { ground, type Bend, type Plan } from "./supplier-switch-fixture.ts";

// T277-174 연결 줄(판매처·상품 ID·옵션 정확값)을 바꾸거나 해제하는 저장(DB.md §34)의 시험 동작. 서버(T277-203)가 지킬 문장을 흉내 내며 제품 코드가 아니다. 격리 PG17 전용.
type Row = Record<string, unknown>;
export type MapState = "발견됨" | "연결됨" | "재확인필요";
export type Goods = { option: string; product: string; s: string };
export type Line = { key: string; rows: string[]; goods: Goods; rule: string };
/** 규칙을 어긴 저장을 만드는 자리. 정상 저장은 쓰지 않는다. */
export type Twist = { actor?: Row; keepRule?: boolean; skipRows?: string[]; events?: Partial<Record<MapState, string>>; after?: (c: pg.Client) => Promise<unknown> };

export async function lineGround(label: string, through?: string, o: { statistics?: boolean } = {}) {
  const t = await ground(label, through, o), { db, a } = t, owner = { actor_type: "owner", actor_id: a.user };
  const goods = async (c: pg.Client = db, kind = "supplier"): Promise<Goods> => { const s = await t.partner(c, kind); return { s, ...await t.option(c, s) }; };
  let revision = 1;
  const rule = (c: pg.Client, key: string, listing: string, option: string, multiplier = 1) => insert(c, "mapping_rules", { seller_id: a.seller, listing_id: listing, sales_source_id: a.source, external_product_id: key, option_text_exact: "합성", sale_option_id: option, quantity_multiplier: multiplier, revision: revision++, approved_by: a.user, approved_at: new Date() });
  /** 한 줄에 든 저장 행들과 연결 하나. 연결은 첫 행이 가진다. */
  async function line(c: pg.Client, g: Goods, states: MapState[] = ["연결됨"], multiplier = 1): Promise<Line> {
    const key = id(), rows: string[] = [];
    for (const s of states) {
      const row = await insert(c, "sales_listings", { seller_id: a.seller, sales_source_id: a.source, source_listing_key: id(), external_product_id: key, product_name_raw: "합성", option_text_raw: "합성", mapping_state: "발견됨" }); rows.push(row);
      if (s !== "발견됨") await t.move(c, row, "MAP-02", "", owner); if (s === "재확인필요") await t.move(c, row, "MAP-05");
    }
    return { key, rows, goods: g, rule: states.every(s => s === "발견됨") ? "" : await rule(c, key, rows[0]!, g.option, multiplier) };
  }
  type Sale = { unit?: string; quantity?: number; supplier?: string; rule?: string | null; option?: string | null; type?: string; waiting?: boolean };
  /** 줄에 들어온 주문. waiting이면 매칭필요에서 기다린다. unit이 sale_option이면 내 상품을 바로 고른 주문이다. */
  async function sale(c: pg.Client, l: Line, o: Sale = {}): Promise<Placed> {
    const linked = !o.waiting, direct = o.unit === "sale_option", who = { ...a, option: l.goods.option } as unknown as Parameters<typeof register>[1];
    // 내 상품을 바로 고른 주문은 직접 입력에서 온다. 그 줄의 연결까지 적혀 있어도 연결을 따르지 않는다.
    const item = direct ? (await register(c, who, await intake(c, who, "direct"), [{ unit: "sale_option", quantity: o.quantity ?? 1, rule: { listing_id: l.rows[0]!, mapping_rule_id: l.rule } }])).items[0]! : await insert(c, "order_items", { seller_id: a.seller, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), listing_id: l.rows[0], sale_option_id: o.option !== undefined ? o.option : linked ? l.goods.option : null, mapping_rule_id: o.rule !== undefined ? o.rule : linked ? l.rule : null,
      quantity: o.quantity ?? 1, quantity_unit: "listing", name_snapshot: "합성", option_snapshot: "합성", external_status_raw: "합성", external_order_type: o.type ?? "SALE", external_observed_at: new Date() });
    const run = await insert(c, "fulfillment_runs", { seller_id: a.seller, order_item_id: item, supplier_id: linked ? o.supplier ?? l.goods.s : null, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" });
    await t.move(c, run, linked ? "ORD-01" : "ORD-02"); return { item, run };
  }
  /** 주문들을 지난 시각의 차수에 실어 정한 상태까지 민다. */
  async function batch(c: pg.Client, s: string, items: Placed[], upto: "차수열림" | "검토대기" | "전송전확인" | "전송중" | "전달됨" | "파일" = "차수열림", more: Row = {}) {
    const x = await t.open(c, s, t.kst(-400 - hour++, "16:00"), more); for (const i of items) await t.assign(c, s, x, i); if (upto === "차수열림") return x;
    await t.move(c, x, "PO-01"); if (upto === "전송전확인") return x; await t.move(c, x, "PO-02"); if (upto === "검토대기") return x;
    await t.move(c, x, "PO-04", ",frozen_at=clock_timestamp()"); if (upto === "전송중") return x;
    if (upto === "전달됨") await h.delivered(c, await t.sheet(c, s, x)); else { await t.move(c, x, "PO-07", "", { reason_code: "manual_handoff" }); await h.download(c, await t.sheet(c, s, x)); } return x;
  }
  let hour = 0;
  /** 줄의 행과 연결을 바꾼다. to가 없으면 해제다. */
  async function turnLine(c: pg.Client, l: Line, to: Goods | null, multiplier: number, w: Twist): Promise<string | null> {
    const states = new Map((await c.query("SELECT id,mapping_state s FROM sales_listings WHERE id=ANY($1)", [l.rows])).rows.map(r => [r.id as string, r.s as MapState]));
    if (!w.keepRule) await c.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE listing_id=ANY($1) AND retired_at IS NULL", [l.rows]);
    const made = to && !w.keepRule ? await rule(c, l.key, l.rows[0]!, to.option, multiplier) : null;
    for (const row of l.rows) { if (w.skipRows?.includes(row)) continue; const s = states.get(row)!, name = w.events?.[s] ?? (to ? { 발견됨: "MAP-02", 연결됨: "MAP-08", 재확인필요: "MAP-06" } : { 발견됨: "", 연결됨: "MAP-07", 재확인필요: "MAP-09" })[s]; if (name) await t.move(c, row, name, "", { ...owner, ...w.actor }); }
    return made;
  }
  /** 주문의 연결 칸 셋을 한 문장에서 함께 바꾼다. */
  const point = (c: pg.Client, items: string[], l: Line, option: string | null, r: string | null) => c.query("UPDATE order_items SET listing_id=$2,sale_option_id=$3,mapping_rule_id=$4 WHERE id=ANY($1)", [items, l.rows[0], option, r]);
  /** 연결을 기다리던 주문을 새 연결로. 취소가 열려 있으면 보류, 반품이나 교환이 온 원 주문은 그대로 둔다. */
  const waitsOf = async (c: pg.Client, l: Line) => (await c.query(`SELECT f.id run,f.order_item_id item,f.kind,EXISTS(SELECT 1 FROM claims k WHERE k.order_item_id=i.id AND k.kind='cancel' AND k.cancel_state NOT IN ('취소완료','취소거부됨','고객철회됨','출고후취소확인')) held,
        f.kind='primary' AND EXISTS(SELECT 1 FROM claims k WHERE k.order_item_id=i.id AND k.kind<>'cancel') back FROM fulfillment_runs f JOIN order_items i ON i.id=f.order_item_id WHERE i.listing_id=ANY($1) AND i.quantity_unit='listing' AND f.state='매칭필요' AND f.ended_at IS NULL ORDER BY i.id`, [l.rows])).rows as { run: string; item: string; held: boolean; back: boolean }[];
  async function adopt(c: pg.Client, l: Line, to: Goods, r: string, waits?: Awaited<ReturnType<typeof waitsOf>>) {
    const done: Record<string, string> = {};
    for (const w of waits ?? await waitsOf(c, l)) {
      if (w.back) { done[w.item] = "그대로"; continue; }
      await point(c, [w.item], l, to.option, r); const name = w.held ? "ORD-48" : "ORD-03"; await t.move(c, w.run, name, `,supplier_id='${to.s}'`, owner); done[w.item] = name;
    }
    return done;
  }
  /** 연결된 줄을 다른 상품에 연결하거나(to) 해제한다(null). 보내지 않은 주문을 함께 옮긴다. */
  async function relink(c: pg.Client, l: Line, to: Goods | null, o: { multiplier?: number; twist?: Twist; bend?: Bend; skip?: string[] } = {}) {
    let made: string | null = null;
    const plan: Plan = { options: [l.goods.option], was: l.goods.s, to: to?.s ?? null, reason: to ? "mapping_changed" : "mapping_required", ...(to ? { next: to.option } : {}), listings: l.rows, ...(o.skip ? { skip: o.skip } : {}),
      apply: async k => { made = await turnLine(k, l, to, o.multiplier ?? 1, o.twist ?? {}); }, link: (k, items) => point(k, items, l, to?.option ?? null, made) };
    const r = await t.change(c, plan, o.bend), adopted = to && made ? await adopt(c, l, to, made) : {}; await o.twist?.after?.(c);
    return { ...r, adopted, line: { ...l, goods: to ?? l.goods, rule: made ?? "" } as Line };
  }
  /** 연결된 적이 없거나 해제한 줄을 연결한다(TRN-MAP-02). 기다리던 주문이 함께 풀린다. */
  async function connect(c: pg.Client, l: Line, to: Goods, multiplier = 1, stale = false) {
    const seen = await waitsOf(c, l), roots: [string, string][] = [["suppliers", to.s], ["products", to.product], ["sale_options", to.option], ...l.rows.map((x): [string, string] => ["sales_listings", x]), ...seen.map((w): [string, string] => ["order_items", w.item])];
    await c.query("SELECT so_lock_mutation_roots($1,$2)", [roots.map(x => x[0]), roots.map(x => x[1])]); const waits = await waitsOf(c, l);
    if (!stale && JSON.stringify(waits) !== JSON.stringify(seen)) throw new h.Stopped("RETRY", "잠근 뒤 대상이 다름"); const made = (await turnLine(c, l, to, multiplier, {}))!, adopted = await adopt(c, l, to, made, stale ? seen : waits); return { adopted, line: { ...l, goods: to, rule: made } as Line };
  }
  /** 재확인필요인 줄에서 수량 배수만 고쳐 확인한다(TRN-MAP-06). 이미 연결을 따르던 주문은 옮기지 않는다. */
  const confirm = (c: pg.Client, l: Line, multiplier: number) => connect(c, l, l.goods, multiplier);
  const claim = (c: pg.Client, item: string, kind: "cancel" | "return" | "exchange" = "cancel", more: Row = {}) => insert(c, "claims", { seller_id: a.seller, order_item_id: item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind, external_status_raw: "합성", observed_at: new Date(), ...(kind === "cancel" ? { cancel_state: "감지됨" } : { return_state: "접수감지" }), ...more });
  /** 클레임을 저장하는 쪽의 잠금. 상품주문이 가리키는 공급처, 판매 옵션, 판매처 줄을 상품주문보다 먼저 잠근다. commit 때 외래 키 검사가 그 행들을 잠그므로, 상품주문만 잠그면 해제나 연결과 교착한다. */
  async function guardClaim(c: pg.Client, i: Placed) {
    const r = (await c.query("SELECT f.supplier_id s,i.sale_option_id o,i.listing_id l,p.product_id p FROM fulfillment_runs f JOIN order_items i ON i.id=f.order_item_id LEFT JOIN sale_options p ON p.id=i.sale_option_id WHERE f.id=$1", [i.run])).rows[0];
    const roots = ([["suppliers", r.s], ["products", r.p], ["sale_options", r.o], ["sales_listings", r.l], ["order_items", i.item]] as [string, string | null][]).filter(x => x[1]); await c.query("SELECT so_lock_mutation_roots($1,$2)", [roots.map(x => x[0]), roots.map(x => x[1])]);
  }
  /** 클레임을 끝낸다. 닫은 시각과 사건의 시각을 같게 적는다. */
  async function close(c: pg.Client, key: string, name: string) { const at = await h.now(c); await h.move(c, a.seller, name, key, { at, set: { closed_at: at } }); return at; }
  /** 취소로 이행을 끝낸다(TRN-ORD-07·34). */
  const halt = (c: pg.Client, run: string, name: string, at: unknown, more: Row = {}) => h.move(c, a.seller, name, run, { at: at as string, set: { stopped_at: at }, event: { terminal_time_source: "channel", ...more } });
  const facts = async (i: Placed, c = db) => (await c.query("SELECT f.state,f.supplier_id s,i.sale_option_id o,i.mapping_rule_id r FROM fulfillment_runs f JOIN order_items i ON i.id=f.order_item_id WHERE f.id=$1", [i.run])).rows[0] as { state: string; s: string | null; o: string | null; r: string | null };
  /** 확정할 때 곱할 배수. so_order_item_multiplier와 같은 식이다(§16.5). */
  const multiplier = (i: Placed, c = db) => one(c, "SELECT CASE i.quantity_unit WHEN 'sale_option' THEN 1 ELSE (SELECT m.quantity_multiplier FROM mapping_rules m WHERE m.id=i.mapping_rule_id) END FROM order_items i WHERE i.id=$1", [i.item]) as Promise<number>;
  const mapped = async (l: Line, c = db) => (await c.query("SELECT mapping_state s FROM sales_listings WHERE id=ANY($1) ORDER BY array_position($1,id)", [l.rows])).rows.map(r => r.s as string);
  const reasons = async (i: Placed, c = db) => (await c.query("SELECT reason r FROM po_exclusions WHERE order_item_id=$1 AND override_by IS NULL ORDER BY created_at", [i.item])).rows.map(r => r.r as string);
  const last = async (i: Placed, c = db) => (await t.events(i.run, c)).at(-1);
  const step = async () => { await db.query("COMMIT"); await t.begin(); };
  assert(owner.actor_id);
  return { ...t, owner, goods, rule, line, sale, batch, turnLine, point, adopt, relink, connect, confirm, claim, guardClaim, close, halt, facts, multiplier, mapped, reasons, last, step };
}
export type LineGround = Awaited<ReturnType<typeof lineGround>>;
