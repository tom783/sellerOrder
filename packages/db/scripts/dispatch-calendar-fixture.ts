import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import type pg from "pg";
import { flush, id, insert } from "./g11-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { rejected, type Row, type Rule } from "./manual-handoff-fixture.ts";
import { fixture } from "./supplier-template-test.ts";
import { linked } from "./order-link-fixture.ts";

// T277-184 발주 달력(DB.md §27)의 시험 동작. 서버(T277-196·199)가 지킬 순서를 흉내 내며 제품 코드가 아니다. 격리 PG17 전용.
export type Who = Awaited<ReturnType<typeof fixture>>;
export type Line = [time: string, weekdays: number, enabled?: boolean];
export type Placed = { item: string; run: string };
export const ALL = 127;
export const one = async (c: pg.Client, sql: string, args: unknown[] = []) => Object.values((await c.query(sql, args)).rows[0] ?? { x: null })[0] as never;
export const pid = (c: pg.Client) => one(c, "SELECT pg_backend_pid()") as Promise<number>;
const OWN = "JOIN order_items i ON i.id=x.item JOIN sale_options o ON o.id=i.sale_option_id JOIN products p ON p.id=o.product_id JOIN fulfillment_runs f ON f.id=x.run";
const KST = "'YYYY-MM-DD HH24:MI'";
/** 앞선 쪽이 commit해야 뒤가 나아간다. 실제로 기다린 것을 본 뒤 앞을 commit하고 뒤의 결과를 준다. */
export type Session = (c: pg.Client) => Promise<unknown>;

/** 홈 스냅샷의 뿌리. 부르는 쪽이 REPEATABLE READ transaction을 연다. */
export async function homeRoot(c: pg.Client, who: { seller: string; user: string }) {
  const s = { seller_id: who.seller }, common = { ...s, actor_user_id: who.user, visibility_digest: createHash("sha256").update("T277-184").digest() }, cover = (snapshot_id: string, dataset: string) => insert(c, "read_snapshot_coverage", { ...s, snapshot_id, dataset, state: "complete", observed_as_of: new Date(), stale: false });
  const source = await insert(c, "read_snapshots", { ...common, kind: "connection_rows", request_fingerprint_salt: randomBytes(32) }); await cover(source, "connection_rows"); const token = await insert(c, "read_snapshot_tokens", { ...s, snapshot_id: source, kind: "listing_connection_rows" });
  const root = await insert(c, "read_snapshots", { ...common, kind: "home", request_fingerprint_salt: randomBytes(32), connection_token_id: token }); await insert(c, "read_snapshot_tokens", { ...s, snapshot_id: root, kind: "home" }); for (const d of ["products", "tasks", "dispatches"]) await cover(root, d); return root;
}

/** 판을 올리는 trigger를 T277-226 앞의 모양(네 표 모두 행마다 so_mutation_propagate 하나)으로 바꾼다. superuser 연결에서 쓴다. 되돌리기는 부르는 쪽의 ROLLBACK이나 사본 DB가 맡는다. */
export async function everyRow(c: pg.Client) {
  const rows = (await c.query("SELECT c.relname rel,array_agg(t.tgname::text) names,array_agg(DISTINCT substring(pg_get_triggerdef(t.oid) from '\\(''([^'']*)''\\)$')) cols FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE t.tgname LIKE 'z\\_mutation\\_%' AND c.relname=ANY(ARRAY['po_lines','po_assignments','order_items','purchase_orders']) GROUP BY 1 ORDER BY 1")).rows as { rel: string; names: string[]; cols: string[] }[];
  assert.equal(rows.length, 4); for (const r of rows) { assert.equal(r.cols.length, 1, `${r.rel}의 고정한 열이 trigger마다 다름`); for (const n of r.names) await c.query(`DROP TRIGGER ${n} ON ${r.rel}`); await c.query(`CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON ${r.rel} FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('${r.cols[0]}')`); }
}

export async function stage(label: string, through?: string, o: { statistics?: boolean } = {}) {
  const e = await environment(label, o); await e.migrate(through);
  const db = await e.client(), app = await e.client("sellerorder_app"), rival = await e.client("sellerorder_app");
  await db.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); await db.query(await readFile(new URL("./dispatch-calendar-ref.sql", import.meta.url), "utf8")); await db.query("COMMIT");
  await db.query("BEGIN"); const a = await fixture(db), b = await fixture(db); await db.query("COMMIT");
  // 날짜는 DB 시계로 한 번만 읽는다. 시험 도중 자정을 넘어도 맞도록 오늘과 내일을 쉬게 한 뒤 모레부터의 시각을 견준다.
  const today = await one(db, "SELECT to_char(clock_timestamp() AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD')") as string;
  const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10), kst = (n: number, time: string) => `${day(n)} ${time}+09`;
  const rules = new Map<string, Record<string, string>>(); for (const r of (await db.query("SELECT * FROM so_transition_rules()")).rows) rules.set(r.transition_id, r);
  let passed = 0;

  const as = (role: "app" | "owner", c = db) => c.query(`SET LOCAL ROLE sellerorder_${role}`);
  const begin = async (c: pg.Client = db, who: Who = a, isolation = "READ COMMITTED") => { await c.query(`BEGIN ISOLATION LEVEL ${isolation}; SET LOCAL ROLE sellerorder_app`); await c.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]); };
  const ok = (name: string) => { passed++; process.stdout.write(`통과 ${name}\n`); };
  const same = (name: string, expected: unknown, got: unknown) => { assert.deepEqual(got, expected, name); passed++; };
  /** 열린 transaction 안에서 돌리고 commit 검사까지 당긴 뒤 되돌린다. */
  const attempt = async (c: pg.Client, run: () => Promise<unknown>) => { await c.query("SAVEPOINT attempt"); const r = await outcome((async () => { const v = await run(); await flush(c); return v; })()); await c.query("ROLLBACK TO SAVEPOINT attempt; RELEASE SAVEPOINT attempt"); return r; };
  const deny = async (name: string, rule: Rule, run: () => Promise<unknown>, c = db) => { rejected((await attempt(c, run)).error, name, rule); passed++; };
  const allow = async (name: string, run: () => Promise<unknown>, c = db) => { const r = await attempt(c, run); assert.equal(r.error, undefined, `${name}: ${r.error?.message}`); passed++; return r.value; };
  /** 설치된 함수에서 한 곳을 바꾼 채 돌리고 되돌린다. 그 규칙이 정말로 막고 있었는지 본다. superuser 연결의 열린 transaction 안에서만 쓴다. */
  async function mutant<R>(name: string, from: string, to: string, run: () => Promise<R>): Promise<R> {
    await db.query("SAVEPOINT mutant"); const role = await one(db, "SELECT current_user"); await db.query("RESET ROLE");
    const def = await one(db, "SELECT pg_get_functiondef(oid) FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [name]) as string; assert.equal(def.split(from).length, 2, `${name}의 변이 위치 하나 필요: ${from}`);
    await db.query(def.replace(from, () => to)); await db.query(`SET LOCAL ROLE ${role}`);
    try { return await run(); } finally { await db.query("ROLLBACK TO SAVEPOINT mutant; RELEASE SAVEPOINT mutant"); }
  }
  /** 규칙 하나를 빼면 거부되던 것이 저장된다. */
  const killed = async (label: string, name: string, from: string, to: string, run: () => Promise<unknown>) => { const r = await mutant(name, from, to, () => attempt(db, run)); assert.equal(r.error, undefined, `변이 ${label}: 여전히 거부 ${r.error?.message}`); passed++; process.stdout.write(`변이 ${label}: 저장됨\n`); };

  async function move(c: pg.Client, key: string, name: string, set = "", more: Row = {}, who: Who = a) { await turn(c, key, name, set, who).then(version => event(c, key, name, version, more, who)); }
  async function turn(c: pg.Client, key: string, name: string, set = "", who: Who = a) { void who; const r = rules.get(`TRN-${name}`)!, x = await c.query(`UPDATE ${r.target_table} SET ${r.state_column}=$2,version=version+1${set} WHERE id=$1 AND ${r.state_column}=$3 RETURNING version`, [key, r.to_state, r.from_state]); assert.equal(x.rowCount, 1, `${name}: 앞 상태가 아님`); return x.rows[0].version as string; }
  async function event(c: pg.Client, key: string, name: string, version: string | number, more: Row = {}, who: Who = a) { const r = rules.get(`TRN-${name}`)!; return insert(c, "state_events", { seller_id: who.seller, domain: r.domain, [r.event_column!]: key, transition_id: r.transition_id, from_state: r.from_state, to_state: r.to_state, aggregate_version: version, actor_type: "system", occurred_at: new Date(), policy_revision: "T277-184", correlation_id: id(), ...more }); }
  const change41 = (c: pg.Client, key: string, more: Row = {}, who: Who = a) => move(c, key, "PO-41", ",slot_released=true", { reason_code: "schedule_changed", ...more }, who);

  const supplier = (c: pg.Client = db, kind = "supplier", who: Who = a) => insert(c, "suppliers", { seller_id: who.seller, name: "합성", kind, contact_ref: "합성", delivery_channel: "manual", send_mode: "review", confirmation_due_rule: "합성" });
  const slot = (c: pg.Client, schedule: string, [time, weekdays, enabled = true]: Line, who: Who = a) => insert(c, "schedule_slots", { seller_id: who.seller, schedule_id: schedule, local_time: time, weekdays, enabled });
  async function hours(c: pg.Client, owner: Row, lines: Line[], who: Who = a) { const s = await insert(c, "product_schedules", { seller_id: who.seller, timezone: "Asia/Seoul", enabled: true, revision: 0, ...owner }); for (const l of lines) await slot(c, s, l, who); return s; }
  const closed = (c: pg.Client, v: Row, who: Who = a) => insert(c, "supplier_closed_days", { seller_id: who.seller, scope: "suppliers", ...v });
  const target = (c: pg.Client, closedDay: string, s: string, who: Who = a) => insert(c, "supplier_closed_day_targets", { seller_id: who.seller, closed_day_id: closedDay, supplier_id: s });
  const dates = (from: number, to = from, more: Row = {}) => ({ day_rule: "dates", starts_on: day(from), ends_on: day(to), ...more });
  const rest = async (c: pg.Client, s: string, from: number, to = from) => { const k = await closed(c, dates(from, to)); await target(c, k, s); return k; };
  const retire = (c: pg.Client, table: "supplier_closed_days" | "supplier_closed_day_targets" | "schedule_slots", where: string, args: unknown[]) => c.query(`UPDATE ${table} SET retired_at=clock_timestamp() WHERE retired_at IS NULL AND ${where}`, args).then(r => r.rowCount);
  const enable = (c: pg.Client, schedule: string, on: boolean) => c.query("UPDATE schedule_slots SET enabled=$2 WHERE schedule_id=$1 AND retired_at IS NULL", [schedule, on]);
  const open = (c: pg.Client, s: string, at: string, more: Row = {}, who: Who = a) => insert(c, "purchase_orders", { seller_id: who.seller, supplier_id: s, scheduled_at: at, channel_snapshot: "manual", mode_snapshot: "review", template_revision: 0, send_idempotency_key: id(), state: "차수열림", ...more });
  async function option(c: pg.Client, s: string, who: Who = a) { const product = await insert(c, "products", { seller_id: who.seller, name: "합성", default_supplier_id: s }); return { product, option: await insert(c, "sale_options", { seller_id: who.seller, product_id: product, name: "합성" }) }; }
  const own = async (c: pg.Client, product: string, lines: Line[]) => { const h = await hours(c, { product_id: product }, lines); await c.query("UPDATE products SET default_schedule_id=$1 WHERE id=$2", [h, product]); return h; };
  async function order(c: pg.Client, s: string, batch: string | null, opt: string, due: string | null = null, who: Who = a): Promise<Placed> {
    const item = await insert(c, "order_items", { seller_id: who.seller, order_id: who.order, sales_source_id: who.source, external_order_item_id: id(), sale_option_id: opt, ...await linked(c, who.seller, who.source, opt), quantity: 1, name_snapshot: "합성", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date(), dispatch_due_at: due });
    const run = await insert(c, "fulfillment_runs", { seller_id: who.seller, order_item_id: item, supplier_id: s, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" }); await move(c, run, "ORD-01", "", {}, who);
    if (batch) await assign(c, s, batch, { item, run }, who); return { item, run };
  }
  async function assign(c: pg.Client, s: string, batch: string, { item, run }: Placed, who: Who = a) {
    const line = await insert(c, "po_lines", { seller_id: who.seller, batch_id: batch, fulfillment_id: run, order_item_id: item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: "[]", quantity: 1, supplier_id: s });
    await insert(c, "po_assignments", { seller_id: who.seller, order_item_id: item, fulfillment_id: run, batch_id: batch, line_id: line }); return line;
  }
  const lock = (c: pg.Client, table: string, ids: string[]) => ids.length ? c.query("SELECT so_lock_mutation_roots($1,$2)", [ids.map(() => table), ids]) : undefined;
  /** 옛 줄을 끝내고 배정을 푼다. 차수를 잠근 뒤에 부르므로 종료 시각이 앞선 전달보다 이르지 않다(§24.12). */
  const release = async (c: pg.Client, batch: string, item: string) => { assert.equal((await c.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE batch_id=$1 AND order_item_id=$2 AND ended_at IS NULL", [batch, item])).rowCount, 1); await c.query("SELECT so_release_ended_assignment($1,$2)", [batch, item]); };
  /** 그 시각의 열린 차수에 넣고 없으면 만든다. 만드는 쪽은 부분 UNIQUE와 같은 조건을 쓴다. */
  async function place(c: pg.Client, s: string, at: string, i: Placed, channel = "manual") {
    await c.query("INSERT INTO purchase_orders(seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,send_idempotency_key,state) VALUES(so_seller_id(),$1,$2,$3,'review',0,$4,'차수열림') ON CONFLICT(seller_id,supplier_id,scheduled_at) WHERE NOT slot_released DO NOTHING", [s, at, channel, id()]);
    const batch = await one(c, "SELECT id FROM purchase_orders WHERE supplier_id=$1 AND scheduled_at=$2 AND state='차수열림'", [s, at]) as string; assert(batch, "이미 쓴 시각"); await assign(c, s, batch, i); return batch;
  }
  const channelOf = (c: pg.Client, s: string, fallback: string) => one(c, "SELECT CASE WHEN kind='self' THEN 'self' ELSE $2 END FROM suppliers WHERE id=$1", [s, fallback === "self" ? "manual" : fallback]) as Promise<string>;
  type Save = { reload?: boolean; stopped?: boolean; narrow?: boolean; slow?: (batch: string) => Promise<unknown> };
  /**
   * 설정 저장(§27.6). 공급처 → 상품주문 → 차수로 잠그고, 설정을 바꾸고, 열린 차수의 주문을 옮기고, 배정 없는 주문을 싣는다. 옮긴 주문 수를 준다.
   * 옮긴 적이 있는 주문은 끝난 줄이 가리키는 옛 공급처도 함께 잠근다. commit 때 그 차수의 판이 오르며 옛 공급처를 잠가, 빠뜨리면 다른 저장과 교착한다.
   * 여러 공급처에 걸리는 저장은 부르는 쪽이 달력을 먼저 배타로 잠근다. 만들 때의 자체 출고 구분이 지금 종류와 다른 차수는 옮기지 않는다(R279).
   */
  async function save(c: pg.Client, suppliers: string | string[], change: () => Promise<unknown> = async () => {}, o: Save = {}) {
    const list = [...new Set([suppliers].flat())].sort(); const past = async () => o.narrow ? [] : (await c.query("SELECT DISTINCT l.supplier_id s FROM fulfillment_runs f JOIN po_lines l ON l.fulfillment_id=f.id WHERE f.supplier_id=ANY($1) AND f.state IN ('발주대기','발주보류') AND f.ended_at IS NULL AND l.ended_at IS NOT NULL ORDER BY 1", [list])).rows.map(r => r.s as string);
    const old = await past(); await lock(c, "suppliers", [...new Set([...list, ...old])].sort()); assert.deepEqual((await past()).filter(s => !old.includes(s) && !list.includes(s)), [], "잠근 뒤 옛 공급처가 다름: 처음부터 다시"); await change();
    const batches = (await c.query("SELECT b.id,b.supplier_id s,b.scheduled_at::text at,b.channel_snapshot channel FROM purchase_orders b JOIN suppliers s ON s.id=b.supplier_id WHERE b.supplier_id=ANY($1) AND b.state='차수열림' AND b.frozen_at IS NULL AND b.scheduled_at>clock_timestamp() AND (b.channel_snapshot='self')=(s.kind='self') ORDER BY b.id", [list])).rows;
    const items = (await c.query(`SELECT x.batch_id,x.item,x.run,coalesce(o.schedule_override_id,p.default_schedule_id) own,f.created_at::text base FROM (SELECT batch_id,order_item_id item,fulfillment_id run FROM po_assignments WHERE batch_id=ANY($1)) x ${OWN} ORDER BY 2`, [batches.map(x => x.id)])).rows;
    const waiting = async () => o.reload === false ? [] : (await c.query(`SELECT x.supplier_id s,x.item,x.run,coalesce(o.schedule_override_id,p.default_schedule_id) own,f.created_at::text base FROM so_unplaced_orders($1) x ${OWN} ORDER BY 2`, [list])).rows;
    const free = await waiting(); await lock(c, "order_items", [...items, ...free].map(x => x.item).sort()); await lock(c, "purchase_orders", batches.map(x => x.id));
    assert.deepEqual((await waiting()).map(x => x.item), free.map(x => x.item), "잠근 뒤 대상이 다름: 처음부터 다시");
    const now = await one(c, "SELECT clock_timestamp()::text"); let moved = 0;
    for (const x of batches) {
      const mine = items.filter(i => i.batch_id === x.id); let left = 0;
      for (const i of mine) {
        const next = await one(c, "SELECT so_next_open_dispatch(so_seller_id(),$1,$2,$3,$4)::text", [x.s, i.own, i.base, now]) as string | null; if (next === x.at) { left++; continue; }
        const stopped = await one(c, "SELECT so_supply_stopped($1)", [i.item]); await release(c, x.id, i.item); moved++; if (next && !stopped) await place(c, x.s, next, i, x.channel);
      }
      if (o.slow) await o.slow(x.id); if (!left) await change41(c, x.id, { actor_type: "owner", actor_id: a.user });
    }
    for (const i of free) { const next = await one(c, "SELECT so_order_dispatch_at(so_seller_id(),$1,$2,$3,$4)::text", [i.s, i.own, i.base, now]) as string | null; if (next) { await place(c, i.s, next, i, await channelOf(c, i.s, "manual")); moved++; } }
    return moved;
  }
  /** 누른 순간의 보내기. 뒤 날짜면 지금 시각의 발주로 바꾼다. 잠근 뒤 DB 시계를 한 번 읽는다. */
  async function press(c: pg.Client, s: string, batch: string) {
    await lock(c, "suppliers", [s]); await lock(c, "order_items", (await c.query("SELECT order_item_id i FROM po_assignments WHERE batch_id=$1 ORDER BY 1", [batch])).rows.map(x => x.i)); await lock(c, "purchase_orders", [batch]);
    const x = (await c.query("SELECT state,clock_timestamp()::text now,(scheduled_at AT TIME ZONE 'Asia/Seoul')::date>(clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date later FROM purchase_orders WHERE id=$1", [batch])).rows[0]; if (x.state !== "차수열림") return x.state as string;
    await move(c, batch, "PO-01", x.later ? `,advanced_from_at=scheduled_at,scheduled_at='${x.now}'` : ""); return "보냄";
  }
  /** 발주 파일 받기: 확정하고 전달실패에서 "전달함"을 기다린다. */
  const receive = async (c: pg.Client, batch: string) => { await move(c, batch, "PO-02"); await move(c, batch, "PO-04", ",frozen_at=clock_timestamp()"); await move(c, batch, "PO-07"); };
  /** 새 주문 모으기: 공급처를 잠근 뒤 다음 발주에 넣는다. */
  const collect = async (c: pg.Client, s: string, opt: string, due: string | null = null) => { await lock(c, "suppliers", [s]); const i = await order(c, s, null, opt, due); await place(c, s, await one(c, "SELECT so_order_dispatch_at(so_seller_id(),$1,NULL,clock_timestamp(),clock_timestamp())::text", [s]), i, await channelOf(c, s, "manual")); return i; };

  const state = (batch: string, c = db) => one(c, "SELECT state FROM purchase_orders WHERE id=$1", [batch]) as Promise<string>;
  const batchOf = (item: string, c = db) => one(c, "SELECT batch_id FROM po_assignments WHERE order_item_id=$1", [item]) as Promise<string | null>;
  const where = (item: string, c = db) => one(c, `SELECT to_char(b.scheduled_at AT TIME ZONE 'Asia/Seoul',${KST}) FROM po_assignments a JOIN purchase_orders b ON b.id=a.batch_id WHERE a.order_item_id=$1`, [item]) as Promise<string | null>;
  const next = (s: string, c = db) => one(c, `SELECT to_char(so_next_open_dispatch(so_seller_id(),$1,NULL,clock_timestamp(),clock_timestamp()) AT TIME ZONE 'Asia/Seoul',${KST})`, [s]) as Promise<string | null>;
  const uses = async (s: string, c = db) => { const r = await one(c, "SELECT so_dispatch_rules(so_seller_id(),$1,NULL)", [s]) as { supplier: { time: string }[] | null; closed: { starts_on?: string; day_rule: string }[] }; return { source: await one(c, "SELECT source FROM supplier_dispatch_sources WHERE supplier_id=$1", [s]) as string, times: r.supplier?.map(x => x.time) ?? null, closed: r.closed.map(x => x.starts_on ?? x.day_rule).sort() }; };
  /** 공급처의 등록을 받아 적음(T277-195의 함수 대역). 소유자 역할로만 된다. */
  async function register(s: string, lines: Line[], rests: Row[]) {
    await as("owner"); const h = await one(db, "SELECT id FROM product_schedules WHERE supplier_id=$1", [s]) as string | null, made: string[] = []; await retire(db, "supplier_closed_day_targets", "supplier_id=$1", [s]);
    if (h) { await retire(db, "schedule_slots", "schedule_id=$1", [h]); await db.query("UPDATE product_schedules SET set_by='counterparty' WHERE id=$1", [h]); for (const l of lines) await slot(db, h, l); } else await hours(db, { supplier_id: s, set_by: "counterparty" }, lines);
    for (const v of rests) { const k = await closed(db, { ...v, set_by: "counterparty" }); await target(db, k, s); made.push(k); } await as("app"); return made;
  }
  /** 연결을 끊음(대역). 쓰던 값이 판매자의 값이 된다. */
  async function disconnect(s: string) { await as("owner"); await db.query("UPDATE supplier_closed_days c SET set_by='seller' WHERE set_by='counterparty' AND retired_at IS NULL AND EXISTS(SELECT 1 FROM supplier_closed_day_targets t WHERE t.closed_day_id=c.id AND t.supplier_id=$1)", [s]); await db.query("UPDATE product_schedules SET set_by='seller' WHERE supplier_id=$1", [s]); await as("app"); }
  const home = (c: pg.Client, who: Who = a) => homeRoot(c, { seller: who.seller!, user: who.user });
  /** 두 세션. 앞이 commit하기 전에 뒤가 실제로 잠금을 기다리는지 보고, 뒤도 commit한 결과를 준다. 교착(40P01)은 오류로 남는다. */
  async function race<A = unknown, B = unknown>(first: (c: pg.Client) => Promise<A>, second: (c: pg.Client) => Promise<B>, who: Who = a, waits = true) {
    await begin(app, who); await begin(rival, who); const p1 = await pid(app), p2 = await pid(rival);
    try { const value = await first(app), later = outcome((async () => { const v = await second(rival); await rival.query("COMMIT"); return v; })()); if (waits) await blocked(e.control, p2, p1); await app.query("COMMIT"); const r = await later; return { first: value, second: r.value, error: r.error }; }
    finally { await app.query("ROLLBACK"); await rival.query("ROLLBACK"); }
  }
  return { e, db, app, rival, a, b, rules, day, kst, as, begin, ok, same, attempt, deny, allow, mutant, killed, move, turn, event, change41, supplier, slot, hours, closed, target, dates, rest, retire, enable, open, option, own, order, assign, lock, release, place, save, press, receive, collect, state, batchOf, where, next, uses, register, disconnect, home, race, flush, insert, total: () => passed };
}
export type Stage = Awaited<ReturnType<typeof stage>>;
