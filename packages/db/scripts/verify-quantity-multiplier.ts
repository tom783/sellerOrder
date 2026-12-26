import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { flush, insert } from "./g11-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import * as h from "./quantity-multiplier-fixture.ts";
import { move } from "./manual-handoff-fixture.ts";

// T277-321 연결 배수(DB.md §16.5). 칸마다 기대값을 손으로 적고, 규칙을 하나씩 뺀 변이는 적어 둔 칸만 적어 둔 값으로 바뀌는지 본다. 격리 PG17 전용.
const e = await environment("multiplier"); await e.migrate();
const db = await e.client();
const ok = (text: string) => process.stdout.write(`통과 ${text}\n`);
type Table = Record<string, string>;
const old = (await readFile(new URL("../migrations/20261228050000_quantity_multiplier.sql", import.meta.url), "utf8")).split("-- migrate:down")[1]!.match(/CREATE OR REPLACE FUNCTION[\s\S]*?END \$\$;/g)!.join("\n");
try {
  // 바탕: 판매자 둘. 같은 판매 옵션에 배수 1·2·3인 연결, 퇴역한 배수 4. 주문서 접수는 등록하기 전에 저장돼 있어야 한다.
  await db.query("BEGIN"); const b = await h.ground(db), foreign = await h.rule(db, b, 7); await db.query("COMMIT");
  await db.query("BEGIN"); const a = await h.ground(db), one = await h.rule(db, a, 1), two = await h.rule(db, a, 2), three = await h.rule(db, a, 3), four = await h.rule(db, a, 4); await h.retire(db, four);
  const other = await insert(db, "sale_options", { seller_id: a.seller, product_id: a.product, name: "다른 옵션" }); await insert(db, "option_components", { seller_id: a.seller, sale_option_id: other, sku_id: a.sku, units: 5 });
  const far = await h.rule(db, a, 3, other), plain = { ...a, supplier: a.secondSupplier }; await db.query("COMMIT");
  await db.query("BEGIN"); await h.as(db, a, "sellerorder_owner"); const form = await h.bought(db, a, [{ rule: two, quantity: 1 }, { rule: three, quantity: 1 }]), six = await h.rule(db, a, 6); await h.bought(db, a, [{ rule: six, quantity: 1 }]); await db.query("COMMIT");
  const self = await (async () => { await db.query("BEGIN"); await h.as(db, a, "sellerorder_owner"); const s = await insert(db, "suppliers", { seller_id: a.seller, name: "자체 출고", kind: "self", contact_ref: "합성", delivery_channel: "manual", send_mode: "manual", confirmation_due_rule: "합성" }); await db.query("COMMIT"); return { ...a, supplier: s }; })();

  const collected = (quantity: number, rule: h.Rule | null, unit = "listing"): h.Sale => ({ unit, quantity, rule });
  const via = (method: h.Method | null, ...sales: h.Sale[]) => async () => (await h.send(db, a, (await h.register(db, a, method ? await h.intake(db, a, method) : null, sales)).items)).seen;
  const viaForm = (before: () => Promise<h.Rule[]>) => async () => { const rules = await before(); return (await h.send(db, a, (await h.register(db, a, form, rules.map(rule => collected(1, rule)))).items)).seen; };
  const bare = (who: typeof a, more: Record<string, unknown>, finish: string, sale = collected(3, two)) => async () => {
    const { items } = await h.register(db, a, null, [sale]), { batch, placed } = await h.load(db, who, items, more); await flush(db); await move(db, a.seller, "PO-01", batch); await h.freeze(db, who, batch, null, finish); await flush(db); return h.read(db, placed, batch);
  };
  const sent = async () => { const { items } = await h.register(db, a, null, [collected(1, two)]); const s = await h.send(db, a, items); assert.equal(s.placed.length, 1); return { ...s, line: s.placed[0]!, again: () => h.read(db, s.placed, s.batch) }; };
  const unit = (method: h.Method | null, value: string) => async () => { const rule = method === "form" ? two : null; await h.register(db, a, method === "form" ? form : method ? await h.intake(db, a, method) : null, [{ unit: value, quantity: 1, rule }]); await flush(db); return "저장됨"; };
  const point = (item: string, rule: h.Rule | null, option = a.option) => db.query("UPDATE order_items SET listing_id=$2,mapping_rule_id=$3,sale_option_id=$4 WHERE id=$1", [item, rule?.listing_id ?? null, rule?.mapping_rule_id ?? null, option]);
  const plant = async (run: () => Promise<unknown>) => { await db.query("RESET ROLE; SET LOCAL session_replication_role=replica"); await run(); await db.query("SET LOCAL session_replication_role=origin"); await h.as(db, a); };

  const stale = async (rule: h.Rule) => {
    const { items } = await h.register(db, a, null, [collected(1, rule)]), { batch, placed } = await h.load(db, a, items); await flush(db); await move(db, a.seller, "PO-01", batch);
    await db.query("RESET ROLE"); const now = (await h.one(db, "SELECT pg_get_functiondef('so_create_batch_template_snapshot'::regproc)||';'||pg_get_functiondef('so_template_snapshot_guard'::regproc) d")).d as string; await db.query(old); await h.as(db, a); const snap = await h.form(db, batch);
    await db.query("RESET ROLE"); await db.query(now); await h.as(db, a); await h.freeze(db, a, batch, snap); return h.read(db, placed, batch);
  };

  /** 양식 줄 하나를 DB의 함수 없이 같은 생성 transaction에서 직접 넣는다. 재검사(so_template_snapshot_guard)만 본다. */
  const planted = (method: h.Method | null, sale: h.Sale, text: string) => async () => {
    const { items } = await h.register(db, a, method ? await h.intake(db, a, method) : null, [sale]), { batch, placed } = await h.load(db, a, items); await flush(db); await h.as(db, a, "sellerorder_owner");
    const snap = (await h.one(db, "INSERT INTO batch_template_snapshots(seller_id,batch_id,supplier_id,batch_revision,template_version_id,template_revision,rule_format_version,batch_date) SELECT b.seller_id,b.id,b.supplier_id,b.mutation_revision,v.id,v.revision,v.rule_format_version,current_date FROM purchase_orders b JOIN suppliers p ON p.id=b.supplier_id LEFT JOIN supplier_template_versions v ON v.id=p.current_template_version_id WHERE b.id=$1 RETURNING id", [batch])).id;
    await db.query("INSERT INTO batch_template_line_snapshots(seller_id,batch_id,snapshot_id,line_id,order_item_id,sale_option_id,option_revision,supplier_item_name_text,order_quantity_text,unit_quantity_text) SELECT i.seller_id,$2,$3,$4,i.id,i.sale_option_id,o.mutation_revision,n.item_name,$5,$5 FROM order_items i JOIN sale_options o ON o.id=i.sale_option_id LEFT JOIN sale_option_supplier_items n ON n.sale_option_id=o.id AND n.supplier_id=$6 WHERE i.id=$1", [placed[0]!.item, batch, snap, placed[0]!.line, text, a.supplier]);
    return "저장됨";
  };

  /** 여러 주문을 담고, 확정하기 전에 고치고, 확정하고, 확정한 뒤에 고친다. */
  type Loaded = { batch: string; placed: h.Item[] };
  const staged = (o: { sales?: h.Sale[]; who?: typeof a; more?: Record<string, unknown>; finish?: string; form?: boolean; before?: (x: Loaded) => Promise<unknown>; after?: (x: Loaded) => Promise<unknown> }) => async () => {
    const who = o.who ?? (o.form ? a : plain), x = await h.load(db, who, (await h.register(db, a, null, o.sales ?? [collected(1, two), collected(1, three)])).items, o.more ?? {}); await flush(db);
    await o.before?.(x); await flush(db); await move(db, a.seller, "PO-01", x.batch); await h.freeze(db, who, x.batch, o.form ? await h.form(db, x.batch) : null, o.finish); await flush(db);
    await o.after?.(x); await flush(db); return h.read(db, x.placed, x.batch);
  };
  const recount = (n: number, quantity: number) => (x: Loaded) => db.query("UPDATE po_lines SET quantity=$2 WHERE id=$1", [x.placed[n]!.line, quantity]);
  const ordered = (n: number, quantity: number) => (x: Loaded) => db.query("UPDATE order_items SET quantity=$2 WHERE id=$1", [x.placed[n]!.item, quantity]);
  const out = (n: number, more: Record<string, unknown> = {}) => (x: Loaded) => h.leave(db, a, x.batch, x.placed[n]!, more), back = (n: number) => (x: Loaded) => h.revive(db, a, x.placed[n]!);
  const all = (...steps: ((x: Loaded) => Promise<unknown>)[]) => async (x: Loaded) => { for (const s of steps) await s(x); };
  const ended = (n: number) => (x: Loaded) => plant(async () => { await db.query("DELETE FROM po_assignments WHERE line_id=$1", [x.placed[n]!.line]); await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [x.placed[n]!.line]); });
  const owned = (sql: string) => async () => { await flush(db); await db.query(`RESET ROLE; ${sql}`); await h.as(db, a); };
  const BLANK = "양식 필수 칸 비어 있음", overridden = { reason: BLANK, override_by: a.user, override_at: new Date() };
  /** 필수 칸이 비어 뺀 것을 되살린 행. 지금은 so_template_exclusion_identity가 막아 그 전의 자료로만 있다. */
  const blank = (n: number) => (x: Loaded) => plant(() => out(n, overridden)(x));
  const reason = (n: number) => (x: Loaded) => db.query("UPDATE po_exclusions SET reason='매칭 필요' WHERE line_id=$1", [x.placed[n]!.line]);
  const checked = (n: number) => (x: Loaded) => db.query("UPDATE po_exclusions SET checked_at=clock_timestamp() WHERE line_id=$1", [x.placed[n]!.line]);
  /** 이 판 전에 확정한 차수처럼 배수를 적지 않고 확정한다. */
  const early = owned("ALTER TABLE purchase_orders DISABLE TRIGGER template_batch_multiplier");
  const nothing = async () => "저장됨", placedOnly = (sale: h.Sale) => async () => { await h.register(db, a, null, [sale]); await flush(db); return nothing(); };

  /** 보낸 주문을 교환으로 다시 보낸다. */
  const again = (before: (x: Loaded) => Promise<unknown>) => async () => {
    const first = await sent(); let run = "";
    await plant(async () => { await db.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [first.line.run]); await db.query("DELETE FROM po_assignments WHERE order_item_id=$1", [first.line.item]); await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [first.line.line]);
      const swap = await insert(db, "claims", { seller_id: a.seller, order_item_id: first.line.item, sales_source_id: a.source, external_claim_key: "합성", origin: "channel", kind: "exchange", external_status_raw: "합성", observed_at: new Date(), return_state: "재발송대기" });
      run = await insert(db, "fulfillment_runs", { seller_id: a.seller, order_item_id: first.line.item, supplier_id: a.supplier, kind: "replacement", replacement_claim_id: swap, prior_run_id: first.line.run, option_snapshot: {}, components_snapshot: [], state: "신규" }); });
    const next = await h.load(db, a, [first.line.item], {}, [run]); await before(next); await move(db, a.seller, "PO-01", next.batch); await h.freeze(db, a, next.batch, await h.form(db, next.batch)); return `${await first.again()} ${await h.read(db, next.placed, next.batch)}`;
  };

  const RECHECK = "같은 생성 transaction의 원 행/옵션/품목명/수량 snapshot 필요";
  const cells: Record<string, [string, () => Promise<string>]> = {
    // 수집: 주문 수량 × 배수, 낱개는 × 구성 3
    "수집 배수2 주문1": ["2/6/2", via(null, collected(1, two))],
    "수집 배수2 주문3": ["6/18/2", via(null, collected(3, two))],
    "수집 배수1 주문3": ["3/9/1", via(null, collected(3, one))],
    // 내 판매 옵션을 센 수는 곱하지 않는다
    "직접 주문2 연결 없음": ["2/6/1", via("direct", collected(2, null, "sale_option"))],
    "직접 주문2 연결 배수2": ["2/6/1", via("direct", collected(2, two, "sale_option"))],
    "문구 주문2": ["2/6/1", via("paste", collected(2, null, "sale_option"))],
    "문구 주문2 연결 배수2": ["2/6/1", via("paste", collected(2, two, "sale_option"))],
    "엑셀 두 길 주문2": ["4/12/2 2/6/1", via("excel", collected(2, two), collected(2, two, "sale_option"))],
    // 주문서 링크: 살 때의 연결. 같은 옵션의 두 묶음이 한 접수에 있다
    "주문서 배수2·3": ["2/6/2 3/9/3", viaForm(async () => [two, three])],
    "주문서 산 뒤 연결 퇴역": ["2/6/2 3/9/3", viaForm(async () => { await h.retire(db, two); return [two, three]; })],
    "주문서 산 뒤 판매 목록까지 해제": ["2/6/2 3/9/3", viaForm(async () => { await h.retire(db, two); await db.query("UPDATE sales_listings SET retired_at=clock_timestamp() WHERE id=$1", [two.listing_id]); return [two, three]; })],
    "주문서 산 뒤 배수5로 다시 연결": ["2/6/2 3/9/3", viaForm(async () => { await h.retire(db, two); await h.rule(db, a, 5, a.option, two); return [two, three]; })],
    "주문서 다시 연결한 것으로 등록": ["order_items_form_mapping", viaForm(async () => { await h.retire(db, two); return [await h.rule(db, a, 5, a.option, two)]; })],
    "주문서 사지 않은 연결로 등록": ["order_items_form_mapping", viaForm(async () => [one])],
    "주문서 연결 없이 등록": ["order_items_form_mapping", async () => { await h.register(db, a, form, [collected(1, null)]); return "저장됨"; }],
    "주문서 등록 뒤 연결 옮김": ["3/9/1", async () => { const { items } = await h.register(db, a, form, [collected(3, two)]); await point(items[0]!, one); return (await h.send(db, a, items)).seen; }],
    "주문서 산 연결로 넣고 새 배수5로 옮김": ["5/15/5", async () => { await h.retire(db, two); const five = await h.rule(db, a, 5, a.option, two), { items } = await h.register(db, a, form, [collected(1, two)]); await point(items[0]!, five); return (await h.send(db, a, items)).seen; }],
    // 한 발주서에 배수가 섞이고, 퇴역한 연결을 가리키는 주문은 그 배수다
    "섞인 배수1·2·퇴역4": ["1/3/1 2/6/2 4/12/4", via(null, collected(1, one), collected(1, two), collected(1, four))],
    "연결을 다시 만든 뒤의 옛 주문": ["2/6/2 5/15/5", async () => { const x = await h.register(db, a, null, [collected(1, two)]); await h.retire(db, two); const five = await h.rule(db, a, 5, a.option, two); const y = await h.register(db, a, null, [collected(1, five)]); return (await h.send(db, a, [...x.items, ...y.items])).seen; }],
    // 알 수 없으면 멈춘다
    "연결 없는 수집, 양식": ["order_item_multiplier_known", via(null, collected(1, null))],
    "연결 없는 수집, 양식 없음": ["order_item_multiplier_known", bare(plain, {}, "PO-03", collected(1, null))],
    "연결 없는 수집, 제외": ["2/6/2 -/-/-", async () => { const { items } = await h.register(db, a, null, [collected(1, two), collected(1, null)]), { batch, placed } = await h.load(db, a, items); await insert(db, "po_exclusions", { seller_id: a.seller, batch_id: batch, order_item_id: placed[1]!.item, line_id: placed[1]!.line, reason: "연결 확인 필요", checked_at: new Date() }); await flush(db); await db.query("SELECT 1"); await move(db, a.seller, "PO-01", batch); const snap = await h.form(db, batch); await db.query("UPDATE purchase_orders SET template_snapshot_id=$2,template_revision=(SELECT template_revision FROM batch_template_snapshots WHERE id=$2),frozen_at=clock_timestamp() WHERE id=$1", [batch, snap]); await flush(db); return h.read(db, placed, batch); }],
    "범위를 넘는 곱, 양식": ["order_item_multiplier_range", via(null, collected(1073741824, two))],
    "범위 끝의 곱, 양식": ["2147483646/6442450938/2", via(null, collected(1073741823, two))],
    "범위를 넘는 곱, 양식 없음": ["order_item_multiplier_range", bare(plain, {}, "PO-03", collected(1073741824, two))],
    "다른 판매자의 연결": ["order_item_multiplier_known", async () => { const { items } = await h.register(db, a, null, [collected(1, null)]), { batch } = await h.load(db, a, items); await flush(db); await plant(() => db.query("UPDATE order_items SET mapping_rule_id=$2,listing_id=$3 WHERE id=$1", [items[0], foreign.mapping_rule_id, foreign.listing_id])); await h.form(db, batch); return "만들어짐"; }],
    // 양식 없이 확정하는 길마다 배수가 남는다
    "양식 없는 직접 전달": ["-/-/2", bare(plain, {}, "PO-03")],
    "양식 없는 거래 연결": ["-/-/2", bare(plain, { channel_snapshot: "trade_link", mode_snapshot: "automatic" }, "PO-03")],
    "양식 없는 포털": ["-/-/2", bare(plain, { channel_snapshot: "portal" }, "PO-03")],
    "자체 출고": ["-/-/2", bare(self, { channel_snapshot: "self" }, "PO-30")],
    "양식 없는 직접 입력": ["-/-/1", async () => { const { items } = await h.register(db, a, await h.intake(db, a, "direct"), [collected(3, two, "sale_option")]), { batch, placed } = await h.load(db, plain, items); await flush(db); await move(db, a.seller, "PO-01", batch); await h.freeze(db, plain, batch, null); await flush(db); return h.read(db, placed, batch); }],
    "교환 재발송": ["2/6/2 2/6/2", again(nothing)],
    "교환 재발송, 줄만 5로 고침": ["po_lines_order_quantity", again(recount(0, 5))],
    // 확정한 뒤에는 바뀌지 않는다
    "확정 뒤 연결 해제": ["2/6/2", async () => { const s = await sent(); await h.retire(db, two); await flush(db); return s.again(); }],
    "확정 뒤 새 배수5": ["2/6/2", async () => { const s = await sent(); await h.retire(db, two); await point(s.line.item, await h.rule(db, a, 5, a.option, two)); await flush(db); return s.again(); }],
    "확정 뒤 다른 상품": ["2/6/2", async () => { const s = await sent(); await point(s.line.item, await h.rule(db, a, 3, other), other); await flush(db); return s.again(); }],
    "확정 뒤 줄의 배수를 고침": ["so_freeze_guard|po_lines_mapping_multiplier_owner", async () => { const s = await sent(); await db.query("UPDATE po_lines SET mapping_multiplier=9 WHERE id=$1", [s.line.line]); return s.again(); }],
    "확정 전 줄의 배수를 적음": ["po_lines_mapping_multiplier_owner", async () => { const { placed } = await h.load(db, a, (await h.register(db, a, null, [collected(1, two)])).items); await db.query("UPDATE po_lines SET mapping_multiplier=9 WHERE id=$1", [placed[0]!.line]); return "저장됨"; }],
    "줄을 넣으며 배수를 적음": ["po_lines_mapping_multiplier_owner", async () => { const { batch, placed } = await h.load(db, a, (await h.register(db, a, null, [collected(1, two)])).items); await insert(db, "po_lines", { seller_id: a.seller, batch_id: batch, fulfillment_id: placed[0]!.run, order_item_id: placed[0]!.item, product_snapshot: "상품", option_snapshot: "옵션", sku_snapshot: [], quantity: 1, supplier_id: a.supplier, ended_at: new Date(), mapping_multiplier: 9 }); return "저장됨"; }],
    "양식을 만든 뒤 연결 바꿈": ["40001", async () => { const { items } = await h.register(db, a, null, [collected(1, two)]), { batch } = await h.load(db, a, items); await flush(db); await move(db, a.seller, "PO-01", batch); const snap = await h.form(db, batch); await point(items[0]!, three); await h.freeze(db, a, batch, snap); return "확정됨"; }],
    // 앞 판이 배수를 곱하지 않고 만들어 둔 양식. 배수가 1이면 그대로 확정된다
    "앞 판의 양식, 배수2": ["order_item_multiplier_form", () => stale(two)], "앞 판의 양식, 배수1": ["1/3/1", () => stale(one)],
    // 단위 표
    "수집 listing": ["저장됨", unit(null, "listing")], "수집 sale_option": ["order_items_quantity_unit_intake", unit(null, "sale_option")],
    "주문서 listing": ["저장됨", unit("form", "listing")], "주문서 sale_option": ["order_items_quantity_unit_intake", unit("form", "sale_option")],
    "직접 listing": ["order_items_quantity_unit_intake", unit("direct", "listing")], "직접 sale_option": ["저장됨", unit("direct", "sale_option")],
    "문구 listing": ["order_items_quantity_unit_intake", unit("paste", "listing")], "문구 sale_option": ["저장됨", unit("paste", "sale_option")],
    "엑셀 listing": ["저장됨", unit("excel", "listing")], "엑셀 sale_option": ["저장됨", unit("excel", "sale_option")],
    "엑셀 없는 값": ["order_items_quantity_unit", unit("excel", "box")],
    "단위를 적지 않음": ["23502", async () => { const order = await h.orderOf(db, a, null); await db.query("INSERT INTO order_items(seller_id,order_id,sales_source_id,external_order_item_id,quantity,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) VALUES($1,$2,$3,'합성',1,'합성','합성','합성','SALE',now())", [a.seller, order, a.source]); return "저장됨"; }],
    "수집 단위 변경": ["order_items_quantity_unit_fixed", async () => { const { items } = await h.register(db, a, null, [collected(1, two)]); await db.query("UPDATE order_items SET quantity_unit='sale_option' WHERE id=$1", items); return "저장됨"; }],
    "주문서 단위 변경": ["order_items_quantity_unit_fixed", async () => { const { items } = await h.register(db, a, form, [collected(1, two)]); await db.query("UPDATE order_items SET quantity_unit='sale_option' WHERE id=$1", items); return "저장됨"; }],
    "직접 단위 변경": ["order_items_quantity_unit_fixed", async () => { const { items } = await h.register(db, a, await h.intake(db, a, "direct"), [collected(1, null, "sale_option")]); await db.query("UPDATE order_items SET quantity_unit='listing' WHERE id=$1", items); return "저장됨"; }],
    "엑셀 단위 변경": ["order_items_quantity_unit_fixed", async () => { const { items } = await h.register(db, a, await h.intake(db, a, "excel"), [collected(1, null, "sale_option")]); await db.query("UPDATE order_items SET quantity_unit='listing' WHERE id=$1", items); return "저장됨"; }],
    "단위를 다른 주문으로 옮김": ["order_items_quantity_unit_fixed", async () => { const { items } = await h.register(db, a, null, [collected(1, two)]); await db.query("UPDATE order_items SET order_id=$2 WHERE id=$1", [items[0], await h.orderOf(db, a, null)]); return "저장됨"; }],
    "주문의 접수를 뒤에 붙임": ["order_items_quantity_unit_intake", async () => { const { order } = await h.register(db, a, null, [collected(1, two)]); await db.query("UPDATE orders SET intake_id=$2 WHERE id=$1", [order, await h.intake(db, a, "direct")]); return "저장됨"; }],
    "접수의 방법을 바꿈": ["order_items_quantity_unit_intake", async () => { const from = await h.intake(db, a, "excel"); await h.register(db, a, from, [collected(1, two)]); await db.query("UPDATE intakes SET intake_method='direct' WHERE id=$1", [from]); return "저장됨"; }],
    "주문 없는 접수의 방법을 바꿈": ["저장됨", async () => { const from = await h.intake(db, a, "excel"); await db.query("UPDATE intakes SET intake_method='direct' WHERE id=$1", [from]); return "저장됨"; }],
    "배수 0": ["mapping_rules_quantity_multiplier_check", async () => { await h.rule(db, a, 0); return "저장됨"; }],
    "배수 음수": ["mapping_rules_quantity_multiplier_check", async () => { await h.rule(db, a, -2); return "저장됨"; }],
    "배수 NULL": ["23502", async () => { await h.rule(db, a, null); return "저장됨"; }],
    // 양식 줄을 직접 넣을 때의 재검사: 배수를 곱하지 않은 수나 내 옵션에 곱한 수는 거부한다
    "양식 줄 직접, 수집 배수2 주문1에 1": [RECHECK, planted(null, collected(1, two), "1")],
    "양식 줄 직접, 수집 배수2 주문1에 2": ["저장됨", planted(null, collected(1, two), "2")],
    "양식 줄 직접, 직접 주문2에 4": [RECHECK, planted("direct", collected(2, two, "sale_option"), "4")],
    "양식 줄 직접, 직접 주문2에 2": ["저장됨", planted("direct", collected(2, two, "sale_option"), "2")],
    // 줄의 수량이 주문과 다르면 확정하지 않는다. 양식이 있든 없든, 어느 길이든 같다
    "주문만 3으로 고침, 양식": ["po_lines_order_quantity", staged({ form: true, before: ordered(0, 3) })],
    "줄만 5로 고침, 양식": ["po_lines_order_quantity", staged({ form: true, before: recount(0, 5) })],
    "줄만 5로 고침, 양식 없음": ["po_lines_order_quantity", staged({ before: recount(1, 5) })],
    "줄만 5로 고침, 거래 연결": ["po_lines_order_quantity", staged({ more: { channel_snapshot: "trade_link", mode_snapshot: "automatic" }, before: recount(1, 5) })],
    "줄만 5로 고침, 자체 출고": ["po_lines_order_quantity", staged({ who: self, more: { channel_snapshot: "self" }, finish: "PO-30", before: recount(0, 5) })],
    "줄이 다르면 40001과 상품주문 ID": ["40001 그 주문", async () => { let item = ""; const r = await outcome(staged({ before: async x => { item = x.placed[1]!.item; await recount(1, 5)(x); } })()); const x = r.error as (Error & { code: string; detail?: string }) | undefined; return x ? `${x.code} ${x.detail === `order_item_id=${item}` ? "그 주문" : x.detail}` : r.value!; }],
    "주문과 줄을 함께 3으로 고침": ["6/18/2 3/9/3", staged({ form: true, before: all(ordered(0, 3), recount(0, 3)) })],
    "줄이 다른 주문을 제외": ["2/6/2 -/-/-", staged({ form: true, before: all(recount(1, 5), out(1)) })],
    "줄이 다른 주문이 먼저 끝남": ["2/6/2 -/-/-", staged({ form: true, before: all(recount(1, 5), ended(1)) })],
    // 확정할 때 빠진 줄은 확정한 뒤에 되살리지 못한다
    "확정할 때 빠진 줄을 되살림, 양식 없음": ["po_exclusions_revive_frozen", staged({ before: out(1), after: back(1) })],
    "확정할 때 빠진 줄을 되살림, 양식 있음": ["2/6/2 -/-/-", staged({ form: true, before: out(1), after: back(1) })],
    "확정 전에 되살림": ["-/-/2 -/-/3", staged({ before: all(out(1), back(1)) })],
    "확정한 뒤 적은 제외를 풂": ["-/-/2 -/-/3", staged({ after: all(out(1), back(1)) })],
    "빠진 줄의 까닭만 고침": ["-/-/2 -/-/-", staged({ before: out(1), after: reason(1) })],
    "이 판 전에 확정, 빠진 줄을 되살림": ["po_exclusions_revive_frozen", staged({ before: all(out(1), early), after: back(1) })],
    "이 판 전에 확정, 뒤에 적은 제외를 풂": ["po_exclusions_revive_frozen", staged({ before: early, after: all(out(1), back(1)) })],
    "이 판 전에 확정, 이미 되살아난 기록을 고침": ["-/-/- -/-/-", staged({ before: all(out(1), back(1), early), after: checked(1) })],
    // 필수 칸이 비어 뺀 것은 되살린 표시가 있어도 뺀 것이다
    "필수 칸이 빈 줄에 되살린 표시": ["-/-/2 -/-/-", staged({ before: blank(1) })],
    "필수 칸이 빈 줄의 까닭을 바꿈": ["po_exclusions_revive_frozen", staged({ before: blank(1), after: reason(1) })],
    "필수 칸이 빈 줄의 다른 칸을 고침": ["-/-/2 -/-/-", staged({ before: blank(1), after: async x => { await owned("ALTER TABLE po_exclusions DISABLE TRIGGER template_exclusion_identity, DISABLE TRIGGER template_exclusion_complete")(); await checked(1)(x); } })],
    // 확정하기 전에 끝난 줄에는 적지 않는다
    "확정 전에 끝난 줄": ["2/6/2 -/-/-", staged({ form: true, before: ended(1) })],
    // 연결이 차 있으면 판매 목록과 판매 옵션도 차 있다. 비면 FK가 옵션을 보지 않아 다른 옵션의 배수를 곱한다
    "다른 옵션의 연결, 판매 목록 비움": ["order_items_mapping_complete", staged({ form: true, sales: [collected(1, { listing_id: null, mapping_rule_id: far.mapping_rule_id })] })],
    "다른 옵션의 연결, 판매 옵션 비움": ["order_items_mapping_complete", placedOnly({ ...collected(1, far), option: null })],
    "다른 옵션의 연결, 셋 다 참": ["fk_277", placedOnly(collected(1, far))],
    "연결을 두고 판매 옵션만 비움": ["order_items_mapping_complete", async () => { const { items } = await h.register(db, a, null, [collected(1, two)]); await db.query("UPDATE order_items SET sale_option_id=NULL WHERE id=$1", items); return nothing(); }],
    "세 열을 함께 비움": ["저장됨", async () => { const { items } = await h.register(db, a, null, [collected(1, two)]); await db.query("UPDATE order_items SET sale_option_id=NULL,listing_id=NULL,mapping_rule_id=NULL WHERE id=$1", items); await flush(db); return nothing(); }],
    "판매 목록만 찬 수집": ["저장됨", placedOnly({ ...collected(1, null), option: null })],
    "주문서 주문의 판매 목록 비움": ["order_items_mapping_complete", async () => { await h.register(db, a, form, [collected(1, { ...two, listing_id: null })]); return nothing(); }],
    // 같은 판매자의 다른 접수에서 산 연결
    "주문서 다른 접수에서 산 연결로 등록": ["order_items_form_mapping", viaForm(async () => [six])],
    "앱이 배수 함수를 부름": ["42501", async () => { await db.query("SELECT so_order_item_multiplier($1,$2)", [a.seller, a.item]); return "불림"; }],
  };
  /** 바탕에서 칸마다 따로 돌리고 되돌린다. 거부는 제약 이름, 없으면 부른 함수나 오류 부호로 적는다. */
  async function table(names = Object.keys(cells)): Promise<Table> {
    const out: Table = {};
    for (const name of names) {
      await db.query("SAVEPOINT cell"); await h.as(db, a);
      try { out[name] = await cells[name]![1](); } catch (error) { const x = error as Error & { code?: string; constraint?: string; where?: string }; if (!x.code) throw error; out[name] = x.constraint ?? (x.message.includes("포함 목록 수정 금지") ? "so_freeze_guard" : x.code === "23514" ? x.message : x.code); }
      await db.query("ROLLBACK TO SAVEPOINT cell");
    }
    return out;
  }
  const expected = Object.fromEntries(Object.entries(cells).map(([name, [value]]) => [name, value]));
  const either = (seen: Table) => Object.fromEntries(Object.entries(seen).map(([n, v]) => [n, expected[n]!.split("|").includes(v) ? expected[n]! : v]));
  await db.query("BEGIN"); assert.deepEqual(either(await table()), expected); await db.query("ROLLBACK");
  ok(`QM01 접수의 네 길과 수집, 섞인 배수, 퇴역한 연결, 확정하는 길, 확정 뒤 불변, 단위 표, 거부: ${Object.keys(cells).length}칸`);

  // QM02 배수가 1이면 앞 판의 함수가 만든 것과 글자까지 같다.
  await db.query("BEGIN"); await h.as(db, a);
  const { items } = await h.register(db, a, null, [collected(1, one), collected(3, one), collected(47, one)]), same = await h.load(db, a, items); await flush(db);
  const written = async () => { await db.query("SAVEPOINT made"); const snap = await h.form(db, same.batch); const rows = (await db.query("SELECT to_jsonb(l)-'id'-'snapshot_id' r FROM batch_template_line_snapshots l WHERE snapshot_id=$1 ORDER BY line_id", [snap])).rows; await db.query("ROLLBACK TO SAVEPOINT made"); return rows; };
  const fresh = await written(); await db.query("RESET ROLE"); await db.query(old); await h.as(db, a); const before = await written();
  assert.equal(before.length, 3); assert.deepEqual(fresh, before); await db.query("ROLLBACK");
  ok("QM02 배수 1의 양식 줄은 앞 판의 함수와 글자까지 같음");

  // QM03 확정이 스스로 차수와 주문의 판을 더 올리지 않는다. 배수를 적는 trigger를 끈 확정과 같은 수만 오른다.
  await db.query("BEGIN"); await h.as(db, a);
  const risen = async (off: boolean) => { await db.query("SAVEPOINT rise"); const { items } = await h.register(db, a, null, [collected(1, two), collected(1, one)]), x = await h.load(db, a, items); await move(db, a.seller, "PO-01", x.batch); const snap = await h.form(db, x.batch); const at = async () => [(await h.one(db, "SELECT mutation_revision::int r FROM purchase_orders WHERE id=$1", [x.batch])).r, ...(await db.query("SELECT mutation_revision::int r FROM order_items WHERE id=ANY($1) ORDER BY id", [items])).rows.map(r => r.r)] as number[];
    const was = await at(); if (off) { await flush(db); await db.query("RESET ROLE; ALTER TABLE purchase_orders DISABLE TRIGGER template_batch_multiplier"); await h.as(db, a); } await h.freeze(db, a, x.batch, snap); const now = await at(), seen = await h.read(db, x.placed, x.batch); await db.query("ROLLBACK TO SAVEPOINT rise"); return { by: now.map((n, i) => n - was[i]!), seen }; };
  const on = await risen(false), without = await risen(true); assert.equal(on.seen, "2/6/2 1/3/1"); assert.equal(without.seen, "2/6/- 1/3/-"); assert.deepEqual(on.by, without.by); await db.query("ROLLBACK");
  ok(`QM03 배수를 적는 것이 차수와 주문의 판을 더 올리지 않음(확정이 올린 수 ${on.by.join(",")})`);

  // 변이. 바뀌는 칸과 그 값을 먼저 적었다. 적지 않은 칸은 그대로여야 한다.
  type Edit = [name: string, from: string, to: string];
  const F = "so_create_batch_template_snapshot", M = "so_order_item_multiplier", Z = "so_freeze_multiplier", U = "so_quantity_unit_guard", W = "so_line_multiplier_guard", R = "so_exclusion_revive_guard";
  const RE = "so_template_snapshot_guard", SAME = "(i.quantity::bigint*public.so_order_item_multiplier(i.seller_id,i.id))::text";
  const LOOSE: Edit = [Z, "IF NEW.template_snapshot_id IS NOT NULL AND EXISTS", "IF false AND EXISTS"]; 
  const OPEN: Edit[] = [LOOSE, [RE, SAME, "NEW.order_quantity_text"]]; // 양식 줄의 재검사와 확정의 견주기까지 빼야 틀린 수가 보인다
  const names = Object.keys(cells), BOUGHT = names.filter(n => n.startsWith("주문서 배수") || n.startsWith("주문서 산 뒤"));
  const each = (list: string[], value: string) => Object.fromEntries(list.map(n => [n, value]));
  const formed = (map: (order: number, units: number, m: number) => string): Table => Object.fromEntries(Object.entries(expected).filter(([, v]) => /^\d+\/\d+\//.test(v)).map(([n, v]) => [n, v.split(" ").map(x => { const [o, u, m] = x.split("/").map(Number); return Number.isNaN(m) || x.startsWith("-") ? x : map(o!, u!, m!); }).join(" ")]));
  const LEFT: Table = { "앞 판의 양식, 배수2": "1/3/2" };
  const ANY: Table = { "양식 줄 직접, 수집 배수2 주문1에 1": "저장됨", "양식 줄 직접, 직접 주문2에 4": "저장됨" }; // 재검사까지 뺀 변이
  const TIMES: Table = { "양식 줄 직접, 직접 주문2에 4": "저장됨", "양식 줄 직접, 직접 주문2에 2": RECHECK };
  const HELD = "po_exclusions_revive_frozen", QTY = "po_lines_order_quantity", CHECK = "ALTER TABLE order_items DROP CONSTRAINT order_items_mapping_complete";
  const WHEN = (when: string) => `DROP TRIGGER zz_exclusion_revive ON po_exclusions; CREATE TRIGGER zz_exclusion_revive AFTER UPDATE ON po_exclusions FOR EACH ROW ${when} EXECUTE FUNCTION so_exclusion_revive_guard()`;
  const FREED: Table = { "확정할 때 빠진 줄을 되살림, 양식 없음": "-/-/2 -/-/-", "이 판 전에 확정, 빠진 줄을 되살림": "-/-/- -/-/-", "이 판 전에 확정, 뒤에 적은 제외를 풂": "-/-/- -/-/-" };
  const mutants: { label: string; edits: Edit[]; sql?: string; changed: Table }[] = [
    { label: "곱셈을 뺌", edits: [[F, "line_fact.quantity::bigint*public.so_order_item_multiplier(sid,line_fact.order_item_id)", "line_fact.quantity::bigint"], ...OPEN], changed: { ...LEFT, ...formed((o, u, m) => `${o / m}/${u / m}/${m}`), ...ANY, "다른 판매자의 연결": "만들어짐" } },
    { label: "주문 수량에만 곱함", edits: [[F, "c.units::numeric*ordered", "c.units::numeric*line_fact.quantity"]], changed: formed((o, u, m) => `${o}/${u / m}/${m}`) },
    { label: "낱개 수량에만 곱함", edits: [[F, "ordered::text", "line_fact.quantity::text"], ...OPEN], changed: { ...LEFT, ...ANY, ...formed((o, u, m) => `${o / m}/${u}/${m}`) } },
    { label: "살아 있는 연결로 읽음", edits: [[M, "AND m.id=x.mapping_rule_id", "AND m.listing_id=x.listing_id AND m.sale_option_id=x.sale_option_id AND m.retired_at IS NULL"]], changed: { "주문서 산 뒤 연결 퇴역": "order_item_multiplier_known", "주문서 산 뒤 판매 목록까지 해제": "order_item_multiplier_known", "주문서 산 뒤 배수5로 다시 연결": "5/15/5 3/9/3", "섞인 배수1·2·퇴역4": "order_item_multiplier_known", "연결을 다시 만든 뒤의 옛 주문": "5/15/5 5/15/5" } },
    { label: "내 옵션을 센 수에도 곱함", edits: [[M, "CASE x.quantity_unit WHEN 'sale_option' THEN 1 WHEN 'listing' THEN m.quantity_multiplier END", "CASE WHEN x.quantity_unit='sale_option' THEN coalesce(m.quantity_multiplier,1) ELSE m.quantity_multiplier END"]], changed: { ...TIMES, "직접 주문2 연결 배수2": "4/12/2", "문구 주문2 연결 배수2": "4/12/2", "엑셀 두 길 주문2": "4/12/2 4/12/2", "양식 없는 직접 입력": "-/-/2" } },
    { label: "곱할지를 연결이 찼는지로 가름", edits: [[M, "CASE x.quantity_unit WHEN 'sale_option' THEN 1 WHEN 'listing' THEN m.quantity_multiplier END", "CASE WHEN x.mapping_rule_id IS NULL THEN 1 ELSE m.quantity_multiplier END"]], changed: { ...TIMES, "직접 주문2 연결 배수2": "4/12/2", "문구 주문2 연결 배수2": "4/12/2", "엑셀 두 길 주문2": "4/12/2 4/12/2", "양식 없는 직접 입력": "-/-/2", "연결 없는 수집, 양식": "1/3/1", "연결 없는 수집, 양식 없음": "-/-/1" } },
    { label: "빈 연결을 1로 봄", edits: [[M, "WHEN 'listing' THEN m.quantity_multiplier", "WHEN 'listing' THEN CASE WHEN x.mapping_rule_id IS NULL THEN 1 ELSE m.quantity_multiplier END"]], changed: { "연결 없는 수집, 양식": "1/3/1", "연결 없는 수집, 양식 없음": "-/-/1" } },
    { label: "판매자 조건을 뺌", edits: [[M, "ON m.seller_id=x.seller_id AND m.id", "ON m.id"]], changed: { "다른 판매자의 연결": "만들어짐" } },
    { label: "범위 검사를 뺌", edits: [[M, "IF i.quantity::bigint*i.multiplier>2147483647 THEN", "IF false THEN"]], changed: { "범위를 넘는 곱, 양식": "2147483648/6442450944/2", "범위를 넘는 곱, 양식 없음": "-/-/2" } },
    { label: "발주 줄에 늘 1", edits: [[Z, "public.so_order_item_multiplier(l.seller_id,l.order_item_id)", "1"], LOOSE], changed: { ...Object.fromEntries(Object.entries(expected).filter(([, v]) => /^[\d-]+\/[\d-]+\/\d/.test(v)).map(([n, v]) => [n, v.replace(/\/\d+(?= |$)/g, "/1")])), "연결 없는 수집, 양식 없음": "-/-/1", "범위를 넘는 곱, 양식 없음": "-/-/1", "앞 판의 양식, 배수2": "1/3/1" } },
    { label: "양식 줄의 재검사가 곱하지 않음", edits: [[RE, SAME, "i.quantity::text"]], changed: { ...each(Object.keys(expected).filter(n => /^\d+\/\d+\//.test(expected[n]!) && expected[n]!.split(" ").some(x => !x.startsWith("-") && !x.endsWith("/1"))), RECHECK), "확정 뒤 줄의 배수를 고침": RECHECK, "양식을 만든 뒤 연결 바꿈": RECHECK, "주문만 3으로 고침, 양식": RECHECK, "줄만 5로 고침, 양식": RECHECK, "교환 재발송, 줄만 5로 고침": RECHECK, "양식 줄 직접, 수집 배수2 주문1에 1": "저장됨", "양식 줄 직접, 수집 배수2 주문1에 2": RECHECK } },
    { label: "양식과 줄을 견주지 않음", edits: [LOOSE], changed: LEFT },
    { label: "제외된 줄에도 적음", edits: [[Z, "AND NOT EXISTS", "AND true OR false AND NOT EXISTS"]], changed: { "연결 없는 수집, 제외": "order_item_multiplier_known", "줄이 다른 주문을 제외": QTY, "확정할 때 빠진 줄을 되살림, 양식 있음": "2/6/2 -/-/3", ...each(["확정할 때 빠진 줄을 되살림, 양식 없음", "빠진 줄의 까닭만 고침", "필수 칸이 빈 줄에 되살린 표시", "필수 칸이 빈 줄의 까닭을 바꿈", "필수 칸이 빈 줄의 다른 칸을 고침"], "-/-/2 -/-/3") } },
    { label: "끝난 줄에도 적음", edits: [[Z, "AND l.ended_at IS NULL ", ""]], changed: { "확정 전에 끝난 줄": "2/6/2 -/-/3", "줄이 다른 주문이 먼저 끝남": QTY } },
    { label: "필수 칸이 빈 줄을 되살린 것으로 봄", edits: [[Z, " OR e.reason='양식 필수 칸 비어 있음'", ""]], changed: each(["필수 칸이 빈 줄에 되살린 표시", "필수 칸이 빈 줄의 까닭을 바꿈", "필수 칸이 빈 줄의 다른 칸을 고침"], "-/-/2 -/-/3") },
    { label: "줄의 수량을 견주지 않음", edits: [[Z, "l.quantity<>i.quantity", "false"]], changed: { "주문만 3으로 고침, 양식": "6/18/2 3/9/3", "줄만 5로 고침, 양식": "2/6/2 3/9/3", "교환 재발송, 줄만 5로 고침": "2/6/2 2/6/2", ...each(["줄만 5로 고침, 양식 없음", "줄만 5로 고침, 거래 연결", "줄만 5로 고침, 자체 출고", "줄이 다르면 40001과 상품주문 ID"], "-/-/2 -/-/3") } },
    { label: "양식이 있을 때만 줄을 견줌", edits: [[Z, "l.quantity<>i.quantity", "l.quantity<>i.quantity AND NEW.template_snapshot_id IS NOT NULL"]], changed: each(["줄만 5로 고침, 양식 없음", "줄만 5로 고침, 거래 연결", "줄만 5로 고침, 자체 출고", "줄이 다르면 40001과 상품주문 ID"], "-/-/2 -/-/3") },
    { label: "보내지 않는 줄도 견줌", edits: [[Z, "AND l.mapping_multiplier IS NOT NULL ", ""]], changed: { "줄이 다른 주문을 제외": QTY, "줄이 다른 주문이 먼저 끝남": QTY } },
    { label: "되살리기를 막지 않음", edits: [[R, "IF EXISTS(SELECT 1 FROM public.purchase_orders", "IF false AND EXISTS(SELECT 1 FROM public.purchase_orders"]], changed: { ...FREED, "필수 칸이 빈 줄의 까닭을 바꿈": "-/-/2 -/-/-" } },
    { label: "확정 전에도 되살리기를 막음", edits: [[R, "AND p.frozen_at IS NOT NULL ", ""]], changed: each(["확정 전에 되살림", "이 판 전에 확정, 이미 되살아난 기록을 고침"], HELD) },
    { label: "양식 고정본이 있어도 막음", edits: [[R, "AND p.template_snapshot_id IS NULL", ""]], changed: { "확정할 때 빠진 줄을 되살림, 양식 있음": HELD } },
    { label: "배수가 있는 줄도 막음", edits: [[R, "AND l.mapping_multiplier IS NULL", ""]], changed: { "확정한 뒤 적은 제외를 풂": HELD } },
    { label: "아직 빠진 줄도 막음", edits: [[R, "FROM public.po_exclusions x WHERE ", "FROM public.po_exclusions x WHERE false AND "]], changed: each(["빠진 줄의 까닭만 고침", "필수 칸이 빈 줄의 다른 칸을 고침"], HELD) },
    { label: "되살리지 않은 제외를 빠진 것으로 보지 않음", edits: [[R, "x.override_by IS NULL OR ", ""]], changed: { "빠진 줄의 까닭만 고침": HELD } },
    { label: "필수 칸이 빈 제외를 빠진 것으로 보지 않음", edits: [[R, " OR x.reason='양식 필수 칸 비어 있음'", ""]], changed: { "필수 칸이 빈 줄의 다른 칸을 고침": HELD } },
    { label: "trigger가 되살리지 않은 제외를 보지 않음", edits: [], sql: WHEN("WHEN (old.reason='양식 필수 칸 비어 있음')"), changed: FREED },
    { label: "trigger가 필수 칸이 빈 제외를 보지 않음", edits: [], sql: WHEN("WHEN (old.override_by IS NULL)"), changed: { "필수 칸이 빈 줄의 까닭을 바꿈": "-/-/2 -/-/-" } },
    { label: "trigger가 이미 되살아난 제외도 봄", edits: [], sql: WHEN(""), changed: { "이 판 전에 확정, 이미 되살아난 기록을 고침": HELD } },
    { label: "연결의 세 열 CHECK를 뺌", edits: [], sql: CHECK, changed: { "다른 옵션의 연결, 판매 목록 비움": "3/9/3", ...each(["다른 옵션의 연결, 판매 옵션 비움", "연결을 두고 판매 옵션만 비움", "주문서 주문의 판매 목록 비움"], "저장됨") } },
    { label: "CHECK가 판매 목록을 보지 않음", edits: [], sql: `${CHECK}, ADD CONSTRAINT order_items_mapping_complete CHECK (mapping_rule_id IS NULL OR sale_option_id IS NOT NULL)`, changed: { "다른 옵션의 연결, 판매 목록 비움": "3/9/3", "주문서 주문의 판매 목록 비움": "저장됨" } },
    { label: "CHECK가 판매 옵션을 보지 않음", edits: [], sql: `${CHECK}, ADD CONSTRAINT order_items_mapping_complete CHECK (mapping_rule_id IS NULL OR listing_id IS NOT NULL)`, changed: each(["다른 옵션의 연결, 판매 옵션 비움", "연결을 두고 판매 옵션만 비움"], "저장됨") },
    { label: "주문서의 연결을 다른 접수에서도 찾음", edits: [[U, "AND l.intake_id=intake ", ""]], changed: { "주문서 다른 접수에서 산 연결로 등록": "6/18/6" } },
    { label: "앱이 배수를 적는 것을 막지 않음", edits: [[W, "IF TG_OP='UPDATE' AND current_user='sellerorder_owner' AND pg_trigger_depth()>1 THEN", "IF true THEN"]], changed: { "확정 전 줄의 배수를 적음": "저장됨", "줄을 넣으며 배수를 적음": "저장됨" } },
    { label: "확정 뒤 변경 거부를 뺌", edits: [[W, "IF TG_OP='UPDATE' AND current_user='sellerorder_owner' AND pg_trigger_depth()>1 THEN", "IF true THEN"], ["so_freeze_guard", "-'ended_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'ended_at'-'updated_at')", "-'ended_at'-'updated_at'-'mapping_multiplier') IS DISTINCT FROM (to_jsonb(OLD)-'ended_at'-'updated_at'-'mapping_multiplier')"]], changed: { "확정 뒤 줄의 배수를 고침": "2/6/9", "확정 전 줄의 배수를 적음": "저장됨", "줄을 넣으며 배수를 적음": "저장됨" } },
    { label: "표에서 수집을 뺌", edits: [[U, "WHEN intake IS NULL THEN NEW.quantity_unit='listing'", "WHEN intake IS NULL THEN true"]], changed: { "수집 sale_option": "저장됨" } },
    { label: "표에서 주문서를 뺌", edits: [[U, "WHEN method='form' THEN NEW.quantity_unit='listing'", "WHEN method='form' THEN true"]], changed: { "주문서 sale_option": "저장됨" } },
    { label: "표에서 직접·문구를 뺌", edits: [[U, "THEN NEW.quantity_unit='sale_option' WHEN", "THEN true WHEN"]], changed: { "직접 listing": "저장됨", "문구 listing": "저장됨" } },
    { label: "표에서 엑셀을 뺌", edits: [[U, " WHEN method='excel' THEN true END", " END"]], changed: { ...each(["엑셀 두 길 주문2", "엑셀 listing", "엑셀 sale_option", "엑셀 없는 값", "엑셀 단위 변경", "접수의 방법을 바꿈"], "order_items_quantity_unit_intake") } },
    { label: "단위 변경 거부를 뺌", edits: [[U, "IF (NEW.quantity_unit,NEW.order_id) IS DISTINCT FROM (OLD.quantity_unit,OLD.order_id) THEN", "IF false THEN"]], changed: each(["수집 단위 변경", "주문서 단위 변경", "직접 단위 변경", "엑셀 단위 변경", "단위를 다른 주문으로 옮김"], "저장됨") },
    { label: "접수를 뒤에 붙이는 거부를 뺌", edits: [[U, "WHERE x.seller_id=NEW.seller_id AND x.order_id=NEW.id", "WHERE false"]], changed: { "주문의 접수를 뒤에 붙임": "저장됨" } },
    { label: "접수의 방법을 바꾸는 거부를 뺌", edits: [[U, "WHERE o.seller_id=NEW.seller_id AND o.intake_id=NEW.id", "WHERE false"]], changed: { "접수의 방법을 바꿈": "저장됨" } },
    { label: "주문서 검사를 뺌", edits: [[U, "IF method='form' AND NOT EXISTS", "IF false AND NOT EXISTS"]], changed: { "주문서 다시 연결한 것으로 등록": "5/15/5", "주문서 사지 않은 연결로 등록": "1/3/1", "주문서 연결 없이 등록": "저장됨", "주문서 다른 접수에서 산 연결로 등록": "6/18/6" } },
    { label: "주문서 검사를 살아 있는 연결로 봄", edits: [[U, "AND f.selected_mapping_rule_id=NEW.mapping_rule_id", "AND EXISTS(SELECT 1 FROM public.mapping_rules m WHERE m.seller_id=f.seller_id AND m.listing_id=f.listing_id AND m.retired_at IS NULL AND m.id=NEW.mapping_rule_id)"]], changed: { ...each(BOUGHT.filter(n => n.startsWith("주문서 산 뒤")), "order_items_form_mapping"), "주문서 산 연결로 넣고 새 배수5로 옮김": "order_items_form_mapping", "주문서 다시 연결한 것으로 등록": "5/15/5" } },
  ];
  for (const { label, edits, sql, changed } of mutants) {
    await db.query("BEGIN"); if (sql) await db.query(sql);
    for (const [name, from, to] of edits) { const def = (await h.one(db, "SELECT pg_get_functiondef(oid) d FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [name])).d as string; assert.equal(def.split(from).length, 2, `변이 ${label}: 본문에서 바꿀 곳이 하나여야 함: ${from}`); await db.query(def.replace(from, () => to)); }
    const seen = either(await table()), want = { ...expected, ...changed }; await db.query("ROLLBACK");
    const moved = Object.keys(want).filter(n => want[n] !== expected[n]); assert(moved.length, `변이 ${label}: 바뀔 칸이 없음`);
    assert.deepEqual(seen, want, `변이 ${label}`); process.stdout.write(`변이 잡힘 ${label}: ${moved.length}칸\n`);
  }
  ok(`QM04 변이 ${mutants.length}개가 적어 둔 칸만 바꿈`);

  // QM05 확정과 되살리기가 동시에 오면 뒤의 것이 앞의 것을 기다린 뒤에 본다. trigger가 차수를 잠그기 전에 돌면 확정을 못 보고 저장된다.
  const left = await e.client(), right = await e.client(), pid = async (c: typeof db) => (await h.one(c, "SELECT pg_backend_pid() p")).p as number, [p1, p2] = [await pid(left), await pid(right)];
  type Act = (c: typeof db) => Promise<unknown>;
  async function race(order: "확정 먼저" | "되살리기 먼저") {
    await db.query("BEGIN"); await h.as(db, a); const x = await h.load(db, plain, (await h.register(db, a, null, [collected(1, two), collected(1, three)])).items); await flush(db); await h.leave(db, a, x.batch, x.placed[1]!); await move(db, a.seller, "PO-01", x.batch); await db.query("COMMIT");
    const fix: Act = c => h.freeze(c, plain, x.batch, null), revive: Act = c => h.revive(c, a, x.placed[1]!), [before1, after1] = order === "확정 먼저" ? [fix, revive] : [revive, fix];
    await left.query("BEGIN"); await h.as(left, a); await before1(left);
    const waits = outcome((async () => { await right.query("BEGIN"); await h.as(right, a); await after1(right); await right.query("COMMIT"); })()); await blocked(e.control, p2, p1); await left.query("COMMIT");
    const error = (await waits).error as (Error & { constraint?: string }) | undefined; await right.query("ROLLBACK");
    return `${error ? error.constraint ?? error.message : "저장됨"} ${await h.read(db, x.placed, x.batch)} 남은 ${(await h.one(db, "SELECT cardinality(so_handoff_open_items($1,$2)) n", [a.seller, x.batch])).n}`;
  }
  assert.equal(await race("확정 먼저"), "po_exclusions_revive_frozen -/-/2 -/-/- 남은 1"); assert.equal(await race("되살리기 먼저"), "저장됨 -/-/2 -/-/3 남은 2");
  await db.query("ALTER TRIGGER zz_exclusion_revive ON po_exclusions RENAME TO a_exclusion_revive"); assert.equal(await race("확정 먼저"), "저장됨 -/-/2 -/-/- 남은 2", "변이: 차수를 잠그기 전에 봄");
  ok("QM05 확정이 먼저면 되살리기가 기다린 뒤 거부되고, 되살리기가 먼저면 확정이 기다린 뒤 배수를 적음. 차수를 잠그기 전에 보는 변이는 배수 없는 남은 줄을 만듦");
} finally { await e.close(); }
