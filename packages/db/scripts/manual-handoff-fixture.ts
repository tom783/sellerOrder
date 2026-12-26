import assert from "node:assert/strict";
import type pg from "pg";
import { usableFile } from "./file-asset-test.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { additionalLine, fixture, snapshot, templateContext, type TemplateSubject } from "./supplier-template-test.ts";
import { relink } from "./order-link-fixture.ts";

// T277-157 직접 전달 발주(DB.md §23)의 시험 동작. 서버가 지킬 순서를 흉내 내며 제품 코드가 아니다. 격리 PG17 전용.
export type Row = Record<string, unknown>;
export type Item = { item: string; run: string; line: string };
export type Batch = TemplateSubject & { items: Item[] };
export type Failure = Error & { code: string; where?: string; constraint?: string };
export type Cancel = { id: string; item: string; raw: string; at: string };
type Extra = { set?: Row; event?: Row; owner?: string; at?: string; eventId?: string };
export class Stopped extends Error { code: string; constructor(code: string, message: string) { super(message); this.code = code; } }
export const one = async (db: pg.Client, sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows[0];
export const now = async (db: pg.Client) => (await one(db, "SELECT clock_timestamp()::text t")).t as string;
const domains = { batch: ["purchase_orders", "state", "batch_id"], cancel: ["claims", "cancel_state", "claim_id"], return: ["claims", "return_state", "claim_id"], fulfillment: ["fulfillment_runs", "state", "fulfillment_id"], exception: ["exceptions", "state", "exception_id"], listing: ["sales_listings", "mapping_state", "listing_id"] } as const;

/** 상태를 옮기고 사건을 남긴다. TRN-을 뺀 이름을 받는다. */
export async function move(db: pg.Client, seller: string | null, name: string, key: string, x: Extra = {}) {
  const rule = await one(db, "SELECT * FROM so_transition_rules() WHERE transition_id=$1", [`TRN-${name}`]); assert(rule, name);
  const [table, column, fk] = domains[rule.domain as keyof typeof domains], at = x.at ?? await now(db), set = Object.entries(x.set ?? {});
  const row = await one(db, `UPDATE ${table} SET ${column}=$2,version=version+1${set.map(([k], i) => `,${k}=$${i + 3}`).join("")} WHERE id=$1 RETURNING version`, [key, rule.to_state, ...set.map(s => s[1])]); assert(row, `${name}: 행 없음`);
  return insert(db, "state_events", { id: x.eventId ?? id(), seller_id: seller, domain: rule.domain, [fk]: key, transition_id: rule.transition_id, from_state: rule.from_state, to_state: rule.to_state, actor_type: x.owner ? "owner" : "system", actor_id: x.owner ?? null, occurred_at: at, policy_revision: "T277-157", correlation_id: id(), aggregate_version: row.version, ...x.event });
}
/** 옮긴 기록의 한쪽: 공급처와(상품 연결을 바꿨으면) 상품·옵션의 ID와 지금 이름. */
export const side = async (db: pg.Client, supplier: string | null, option?: string) => ({ supplier_id: supplier, supplier_name: supplier ? (await one(db, "SELECT name FROM suppliers WHERE id=$1", [supplier]))?.name ?? "없음" : null,
  ...(option ? await one(db, "SELECT p.id product_id,p.name product_name,o.id option_id,o.name option_name FROM sale_options o JOIN products p ON p.id=o.product_id WHERE o.id=$1", [option]) : {}) });
/** 보내지 않은 주문의 공급처나 상품 연결을 바꾸고 옮긴 기록(TRN-ORD-46·47)을 남긴다. option을 주면 상품 연결 변경이다. */
export async function switched(db: pg.Client, a: { seller: string | null; user: string }, run: string, to: string | null, o: { option?: string; event?: Row } = {}) {
  const f = await one(db, "SELECT f.state,f.supplier_id s,f.order_item_id item,i.sale_option_id opt FROM fulfillment_runs f JOIN order_items i ON i.id=f.order_item_id WHERE f.id=$1", [run]);
  // 옛 판(upgrade 시험)에는 옮긴 기록이 없다. 그때처럼 공급처만 바꾼다.
  if (!await one(db, "SELECT 1 FROM so_transition_rules() WHERE transition_id='TRN-ORD-46'")) return void await db.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [run, to]);
  const snap = { from: await side(db, f.s, o.option && f.opt), to: await side(db, to, o.option) }; if (o.option) await relink(db, [f.item], o.option);
  return move(db, a.seller, f.state === "발주보류" ? "ORD-47" : "ORD-46", run, { owner: a.user, set: { supplier_id: to }, event: { reason_code: o.option ? "mapping_changed" : "supplier_changed", switch_snapshot: snap, ...o.event } });
}
/** 앱 역할의 한 transaction. 오류면 되돌리고 던진다. */
export async function tx<R>(db: pg.Client, a: { seller: string | null; user: string }, run: () => Promise<R>, isolation = "READ COMMITTED") {
  await db.query(`BEGIN ISOLATION LEVEL ${isolation}`);
  try { await templateContext(db, a); const r = await run(); await db.query("COMMIT"); return r; } catch (e) { await db.query("ROLLBACK"); throw e; }
}

export type Stage = "차수열림" | "검토대기" | "전송중" | "전달실패" | "전달됨";
type Options = { channel?: string; mode?: string; reason?: string; bare?: boolean; upto?: Stage; prepare?: (a: Batch) => Promise<unknown> };
/** 상품주문 count건이 든 발주서. 확정(전송중)은 frozen_at과 상태를 한 UPDATE로 쓴다. */
export async function batch(root: pg.Client, count: number, o: Options = {}): Promise<Batch> {
  await root.query("BEGIN");
  const f = await fixture(root), items: Item[] = [{ item: f.item, run: f.fulfillment, line: f.line }];
  for (let i = 1; i < count; i++) { const n = await additionalLine(root, f); items.push({ item: n.item, run: n.fulfillment, line: n.line }); }
  for (const i of items) { await move(root, f.seller, "ORD-01", i.run); await insert(root, "po_assignments", { seller_id: f.seller, order_item_id: i.item, fulfillment_id: i.run, batch_id: f.batch, line_id: i.line }); }
  // 경로와 전송 방식은 만들 때 정해져 고칠 수 없다. 공용 자료의 값을 이 시험의 값으로 바꿔 놓는다.
  if (o.channel || o.mode) { await flush(root); await root.query("RESET ROLE; SET LOCAL session_replication_role=replica"); await root.query("UPDATE purchase_orders SET channel_snapshot=$2,mode_snapshot=$3 WHERE id=$1", [f.batch, o.channel ?? "manual", o.mode ?? "manual"]); await root.query("SET LOCAL session_replication_role=origin"); }
  items.sort((p, q) => p.item < q.item ? -1 : 1); const a = { ...f, items }; await root.query("COMMIT");
  const upto = o.upto ?? "전달실패"; if (upto === "차수열림") return a;
  await root.query("BEGIN"); await templateContext(root, a, "sellerorder_owner"); await o.prepare?.(a);
  await move(root, a.seller, "PO-01", a.batch);
  if (upto === "검토대기") await move(root, a.seller, "PO-02", a.batch);
  else {
    const snap = o.bare ? null : await snapshot(root, a);
    await move(root, a.seller, "PO-03", a.batch, { set: { template_snapshot_id: snap, frozen_at: await now(root) } });
  }
  await root.query("COMMIT");
  if (upto === "전달실패") await tx(root, a, () => fail(root, a, o.reason)); if (upto === "전달됨") await tx(root, a, () => delivered(root, a));
  return a;
}
/** 다른 발주서. 같은 판매자, 정한 공급처. */
export const another = (db: pg.Client, a: Batch, supplier: string, hour = 1) => insert(db, "purchase_orders", { seller_id: a.seller, supplier_id: supplier, scheduled_at: new Date(Date.UTC(2026, 11, 20, hour, 0, 0)), channel_snapshot: "manual", mode_snapshot: "manual", template_revision: 0, send_idempotency_key: id(), state: "차수열림" });
export async function assign(db: pg.Client, a: Batch, i: Item, target: string, supplier: string, more: Row = {}) {
  const line = await insert(db, "po_lines", { seller_id: a.seller, batch_id: target, fulfillment_id: i.run, order_item_id: i.item, product_snapshot: "상품", option_snapshot: "옵션", sku_snapshot: [], quantity: 1, supplier_id: supplier, ...more });
  await insert(db, "po_assignments", { seller_id: a.seller, order_item_id: i.item, fulfillment_id: i.run, batch_id: target, line_id: line }); return line;
}
/** 줄을 끝내고 배정을 푼다. 이미 끝난 줄의 시각은 그대로 둔다. */
export async function release(db: pg.Client, a: Batch, i: Item) { await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1 AND ended_at IS NULL", [i.line]); await db.query("SELECT so_release_ended_assignment($1,$2)", [a.batch, i.item]); }
/** 남은 주문을 같은 공급처의 다음 차수로 넘긴다(정상 이월). 닫기 전에 부른다. */
export async function carry(db: pg.Client, a: Batch, hour = 9) { const next = await another(db, a, a.supplier, hour); for (const i of a.items) { await release(db, a, i); await assign(db, a, i, next, a.supplier); } return next; }
export const fail = (db: pg.Client, a: Batch, reason = "manual_handoff") => move(db, a.seller, "PO-07", a.batch, { event: { reason_code: reason } });
/** 공급처로 보내기가 성공함: 전송중 → 전달됨. 발주대기인 줄은 발주전송됨이 된다. */
export async function delivered(db: pg.Client, a: Batch, wait: string | null = null, time?: string) {
  const at = time ?? await now(db), ev = id(), attempt = await insert(db, "delivery_attempts", { seller_id: a.seller, batch_id: a.batch, channel: "portal", provider_app_ref: "합성", provider_event_id: id(), confirmation_kind: "webhook", confirmed_at: at });
  await move(db, a.seller, "PO-06", a.batch, { at, eventId: ev, set: { delivered_at: at, delivery_evidence_event_id: ev, delivery_attempt_id: attempt } });
  for (const r of (await db.query("SELECT f.id FROM fulfillment_runs f JOIN po_lines l ON l.fulfillment_id=f.id WHERE l.batch_id=$1 AND l.ended_at IS NULL AND f.state='발주대기' ORDER BY f.id", [a.batch])).rows) await move(db, a.seller, "ORD-08", r.id, { at, set: { confirmation_wait_until: wait } });
  return at;
}

/** 정해진 순서로 잠근다: 공급처 → 상품주문(UUID 순) → 차수. 화면이 본 판이 있으면 견준다. */
export async function lock(db: pg.Client, a: Batch, expected?: string) {
  const rows = [["suppliers", a.supplier], ...a.items.map(i => ["order_items", i.item]), ["purchase_orders", a.batch]];
  await db.query("SELECT so_lock_mutation_roots($1,$2)", [rows.map(r => r[0]), rows.map(r => r[1])]);
  const b = await one(db, "SELECT * FROM purchase_orders WHERE id=$1", [a.batch]);
  if (expected !== undefined && b.mutation_revision !== expected) throw new Stopped("40001", "차수 판 충돌"); return b;
}
export const current = (db: pg.Client, a: Batch) => one(db, "SELECT * FROM batch_handoff_files WHERE batch_id=$1 AND superseded_at IS NULL", [a.batch]);
export const open = async (db: pg.Client, a: Batch) => (await db.query("SELECT l.order_item_id i FROM po_lines l WHERE batch_id=$1 AND ended_at IS NULL AND NOT EXISTS(SELECT 1 FROM po_exclusions x WHERE x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND x.override_by IS NULL) ORDER BY 1", [a.batch])).rows.map(r => r.i as string);
/** 답을 기다리는 취소(§23.5). 차수가 전달된 적이 없고 현재 판에 들었고 발주대기이며 감지됨. */
export const waiting = async (db: pg.Client, a: Batch) => (await db.query(`SELECT c.id,c.order_item_id item,c.external_status_raw raw,c.observed_at::text at FROM purchase_orders b JOIN batch_handoff_files h ON h.batch_id=b.id AND h.superseded_at IS NULL JOIN asset_order_items m ON m.asset_id=h.asset_id
 JOIN fulfillment_runs f ON f.order_item_id=m.order_item_id AND f.state='발주대기' JOIN claims c ON c.order_item_id=m.order_item_id AND c.kind='cancel' AND c.cancel_state='감지됨' WHERE b.id=$1 AND b.delivered_at IS NULL ORDER BY 2`, [a.batch])).rows as Cancel[];
export const asking = async (db: pg.Client, a: Batch) => (await one(db, "SELECT state FROM purchase_orders WHERE id=$1", [a.batch])).state === "전달실패" ? (await waiting(db, a)).length : 0;

export async function asset(db: pg.Client, a: Batch, items: string[], more: Row = {}) {
  const file = await usableFile(db, more); for (const item of items) await insert(db, "asset_order_items", { seller_id: a.seller, asset_id: file, order_item_id: item }); return file;
}
export const again = (db: pg.Client, a: Batch, file: string) => insert(db, "batch_handoff_downloads", { seller_id: a.seller, batch_id: a.batch, file_id: file, downloaded_by: a.user });
/** 확인 없이 판을 저장한다. 거부 시험이 여기로 DB 규칙만 두드린다. */
export async function addFile(db: pg.Client, a: Batch, items: string[], more: Row = {}, download = true) {
  const last = await one(db, "SELECT * FROM batch_handoff_files WHERE batch_id=$1 ORDER BY file_no DESC LIMIT 1", [a.batch]);
  const file = await insert(db, "batch_handoff_files", { seller_id: a.seller, batch_id: a.batch, file_no: (last?.file_no ?? 0) + 1, prior_file_id: last?.id ?? null, asset_id: more.asset_id ?? await asset(db, a, items), ...more });
  if (download) await again(db, a, file); return file;
}
/** 발주 파일 받기. 현재 판이 있으면 판만 잠그고 다시 받는다. */
export async function download(db: pg.Client, a: Batch) {
  const c = await current(db, a); if (c) { await again(db, a, c.id); return c.id as string; }
  await lock(db, a); const c2 = await current(db, a); if (c2) { await again(db, a, c2.id); return c2.id as string; }
  return addFile(db, a, await open(db, a));
}
/** 전달함(PO-17). 답을 기다리던 취소는 출고 중지 요청으로 잇는다. */
export async function mark(db: pg.Client, a: Batch, o: { expected?: string; check?: boolean; follow?: boolean; wait?: string | null; attempt?: Row; event?: Row } = {}) {
  const b = await lock(db, a, o.expected), f = await current(db, a); if (o.check !== false && b.state !== "전달실패") throw new Stopped("REPLAY", `이미 ${b.state}`);
  const cancels = await waiting(db, a), at = await now(db), ev = id();
  const attempt = await insert(db, "delivery_attempts", { seller_id: a.seller, batch_id: a.batch, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: a.user, confirmed_at: at, handoff_file_id: f?.id, mark_event_id: ev, ...o.attempt });
  await move(db, a.seller, "PO-17", a.batch, { owner: a.user, at, eventId: ev, set: { delivered_at: at, delivery_evidence_event_id: ev, delivery_attempt_id: attempt }, event: o.event ?? {} });
  for (const r of (await db.query("SELECT f.id FROM fulfillment_runs f JOIN po_lines l ON l.fulfillment_id=f.id WHERE l.batch_id=$1 AND l.ended_at IS NULL AND f.state='발주대기' ORDER BY l.order_item_id", [a.batch])).rows) await move(db, a.seller, "ORD-08", r.id, { at, set: { confirmation_wait_until: o.wait ?? null } });
  if (o.follow !== false) for (const c of cancels) await stop(db, a, c); return ev;
}
const runOf = (a: Batch, item: string) => a.items.find(i => i.item === item)!;
/** 전달된 뒤의 취소: 직접 전할 공급처라 판매자가 출고 중지를 전한다. */
export async function stop(db: pg.Client, a: Batch, c: { id: string; item: string }) { await move(db, a.seller, "ORD-12", runOf(a, c.item).run); await move(db, a.seller, "CAN-23", c.id); }
/** 보내기 전의 취소: ORD-05와 CAN-02(판매처가 이미 끝냈으면 CAN-01과 ORD-07), 줄 종료와 배정 해제. ended_at은 ORD-05의 시각과 같은 문자열이다. */
export async function drop(db: pg.Client, a: Batch, c: Cancel, o: { ended?: string | null; release?: boolean } = {}) {
  const i = runOf(a, c.item), at = await now(db); await move(db, a.seller, "ORD-05", i.run, { at });
  if (c.raw === "취소완료") {
    await move(db, a.seller, "CAN-01", c.id, { at: c.at, set: { closed_at: c.at } });
    await move(db, a.seller, "ORD-07", i.run, { at: c.at, set: { stopped_at: c.at }, event: { terminal_time_source: "channel" } });
  } else await move(db, a.seller, "CAN-02", c.id);
  if (o.ended !== null) await db.query("UPDATE po_lines SET ended_at=$2 WHERE id=$1", [i.line, o.ended ?? at]);
  if (o.release !== false && o.ended !== null) await db.query("SELECT so_release_ended_assignment($1,$2)", [a.batch, i.item]);
}
/** "아직 안 전했어요"(PO-33·34). dropping을 바꾸면 규칙을 어긴 답을 만든다. */
export async function notYet(db: pg.Client, a: Batch, o: { expected?: string; name?: string; dropping?: (c: Cancel) => Promise<unknown>; owner?: string | undefined; event?: Row } = {}) {
  const b = await lock(db, a, o.expected), f = await current(db, a), cancels = await waiting(db, a);
  if (o.name === undefined && (b.state !== "전달실패" || !f || !cancels.length)) throw new Stopped("NOT_ASKING", "묻는 중이 아님");
  const ev = id(); await db.query("UPDATE batch_handoff_files SET superseded_event_id=$2 WHERE id=$1", [f?.id, ev]);
  for (const c of cancels) await (o.dropping ? o.dropping(c) : drop(db, a, c));
  const left = (await open(db, a)).length; await move(db, a.seller, o.name ?? (left ? "PO-33" : "PO-34"), a.batch, { owner: "owner" in o ? o.owner as string : a.user, eventId: ev, ...(o.event ? { event: o.event } : {}) }); return left;
}
export const claim = async (db: pg.Client, a: Batch, item: string, raw = "취소요청", kind = "cancel") => insert(db, "claims", { seller_id: a.seller, order_item_id: item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind, external_status_raw: raw, observed_at: await now(db), ...(kind === "cancel" ? { cancel_state: "감지됨" } : { return_state: "접수감지" }) });
/** 수집이 취소를 저장한다. 답을 기다리게 되면 감지됨에 둔다. */
export async function detect(db: pg.Client, a: Batch, item: string, raw = "취소요청") {
  const b = await lock(db, a), key = await claim(db, a, item, raw), row = await one(db, "SELECT id,order_item_id item,external_status_raw raw,observed_at::text at FROM claims WHERE id=$1", [key]) as Cancel;
  const run = (await one(db, "SELECT state FROM fulfillment_runs WHERE id=$1", [runOf(a, item).run])).state;
  if (run === "발주전송됨") await stop(db, a, row); else if (run === "발주대기" && b.state !== "전송중" && !(await waiting(db, a)).some(c => c.id === key)) await drop(db, a, row); return key;
}
/** 고객 철회. 감지됨이면 CAN-17, 이미 뺀 뒤면 CAN-18과 ORD-06, 출고 중지를 전하기 전이면 CAN-37과 ORD-30이다. */
export async function withdraw(db: pg.Client, a: Batch, key: string) {
  await lock(db, a); const c = await one(db, "SELECT cancel_state s,order_item_id item FROM claims WHERE id=$1", [key]), at = await now(db);
  if (c.s === "감지됨") await move(db, a.seller, "CAN-17", key, { at, set: { closed_at: at } });
  else if (c.s === "판매처처리가능") { await move(db, a.seller, "CAN-18", key, { at, set: { closed_at: at } }); await move(db, a.seller, "ORD-06", runOf(a, c.item).run); }
  else if (c.s === "판매자전달대기") { await move(db, a.seller, "CAN-37", key, { at, set: { closed_at: at } }); await move(db, a.seller, "ORD-30", runOf(a, c.item).run); } return c.s as string;
}
/** 공급처의 확인 회신을 대표가 적는다. */
export async function reply(db: pg.Client, a: Batch, i: Item) {
  const key = id(), receipt = (await one(db, "SELECT so_insert_command_receipt('owner',$1,'recordSupplierFact',$2,'T277-157') id", [a.user, key])).id;
  return insert(db, "supplier_replies", { seller_id: a.seller, batch_id: a.batch, line_id: i.line, order_item_id: i.item, receipt_id: receipt, reply_kind: "confirm", reply_source: "owner", actor_user_id: a.user, client_request_uuid: key, request_digest: "T277-157", occurred_at: await now(db), result: "confirmed" });
}
export async function confirm(db: pg.Client, a: Batch, i: Item) { await move(db, a.seller, "ORD-09", i.run); await reply(db, a, i); }
export const ship = async (db: pg.Client, a: Batch, i: Item) => insert(db, "shipments", { seller_id: a.seller, fulfillment_id: i.run, revision: 1, carrier_code: "합성", tracking_number_raw: "1", tracking_number_key: id(), validation_result: {}, submitted_by: a.user, source: "manual", observed_at: await now(db) });

export type Rule = { code?: string; by?: string; constraint?: string; message?: string };
/** 거부한 SQLSTATE와 함수(또는 제약), 문구까지 견준다. */
export function rejected(error: unknown, label: string, r: Rule) {
  const e = error as Failure | undefined; assert(e, `${label}: 거부되지 않음`); assert.equal(e.code, r.code ?? "23514", `${label}: ${e.code} ${e.message}`);
  if (r.by) assert(new RegExp(`function (public\\.)?${r.by}\\(`).test(e.where ?? ""), `${label}: ${e.message} · ${e.where}`); if (r.constraint) assert.equal(e.constraint, r.constraint, `${label}: ${e.message}`); if (r.message) assert(e.message.includes(r.message), `${label}: ${e.message}`);
}
export async function bench(label: string) {
  const e = await environment(label); await e.migrate(); const root = await e.client(), app = await e.client("sellerorder_app"); let passed = 0;
  return { e, root, app,
    make: (n: number, o?: Options) => batch(root, n, o),
    run: <R>(a: Batch, act: (db: pg.Client) => Promise<R>) => tx(app, a, () => act(app)),
    async deny(name: string, a: Batch, rule: Rule, act: (db: pg.Client) => Promise<unknown>) { const r = await outcome(tx(app, a, () => act(app))); rejected(r.error, name, rule); passed++; },
    state: async (a: Batch) => (await one(root, "SELECT state FROM purchase_orders WHERE id=$1", [a.batch])).state as string,
    count: async (sql: string, args: unknown[] = []) => Number((await one(root, `SELECT count(*) n FROM ${sql}`, args)).n),
    /** 설치된 함수에서 한 곳을 바꾼 채 act를 되돌리는 transaction에서 돌린다. 그 규칙이 정말로 막고 있었는지 본다. */
    async mutant(a: Batch, name: string, from: string, to: string, act: (db: pg.Client) => Promise<unknown>) {
      await root.query("BEGIN"); const def = (await one(root, "SELECT pg_get_functiondef(oid) d FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [name])).d as string;
      assert.equal(def.split(from).length, 2, `변이 위치 하나 필요: ${from}`); await root.query(def.replace(from, () => to)); await templateContext(root, a);
      const r = await outcome((async () => { await act(root); await flush(root); })()); await root.query("ROLLBACK"); return r.error as Failure | undefined;
    },
    ok(name: string) { passed++; process.stdout.write(`통과 ${name}\n`); }, total: () => passed,
  };
}
