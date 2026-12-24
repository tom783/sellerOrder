import { createHash, randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { insert } from "./g11-fixture.ts";
import { blocked, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { documented } from "./snapshot-remaining-query.ts";
import { templateContext } from "./supplier-template-test.ts";

// T277-194 홈 스냅샷의 남은 주문과 오늘 보낸 주문(DB.md §24.12) 시험이 함께 쓰는 동작. 서버가 할 저장을 흉내 내며 제품 코드가 아니다. 격리 PG17 전용.
/** 문서의 조회다. $1 판매자, $2 스냅샷. */
export const counting = documented.replaceAll(":seller", "$1").replaceAll(":snapshot", "$2");
/** 차수마다 [남은 주문, 오늘 보낸 주문]. "합계"는 차수를 합친 값이다. */
export type Counts = Record<string, [number | null, number | null]>;
const shape = (rows: h.Row[]): Counts => Object.fromEntries(rows.map(r => [r.batch_id ?? "합계", [r.r, r.s].map(v => v === null ? null : Number(v))])) as Counts;
export const counts = async (db: pg.Client, seller: string | null, snapshot: string) => shape((await db.query(`SELECT batch_id,remaining_orders r,sent_today_orders s FROM (${counting}) q`, [seller, snapshot])).rows);

const day = "date_trunc('day',transaction_timestamp() AT TIME ZONE 'Asia/Seoul')";
/** 오늘(한국 시간) 성공해 전달된 사건마다 그때 나간 줄. R297의 식이다. */
const sent = `SELECT DISTINCT l.batch_id,l.order_item_id FROM state_events e JOIN po_lines l ON l.seller_id=e.seller_id AND l.batch_id=e.batch_id
 WHERE e.seller_id=$1 AND e.domain='batch' AND e.to_state='전달됨' AND e.transition_id NOT IN ('TRN-PO-37','TRN-PO-40') AND e.occurred_at>=${day} AT TIME ZONE 'Asia/Seoul' AND e.occurred_at<(${day}+interval '1 day') AT TIME ZONE 'Asia/Seoul'
 AND so_self_line_kept(l.seller_id,l.id) AND (l.ended_at IS NULL OR l.ended_at>e.occurred_at)`;
/** 다시 보낼 차수의 남은 줄. */
const left = `SELECT p.id batch_id,i.order_item_id FROM purchase_orders p CROSS JOIN LATERAL unnest(so_handoff_open_items(p.seller_id,p.id)) i(order_item_id)
 WHERE p.seller_id=$1 AND p.state<>'취소됨' AND (p.delivered_at IS NULL OR p.state='전달실패') AND p.channel_snapshot<>'self'`;
/** 스냅샷을 거치지 않고 원본 표에서 구한 두 수. */
export const original = async (db: pg.Client, seller: string | null) => shape((await db.query(`WITH s AS(${sent}),l AS(${left}),b AS(SELECT batch_id FROM s UNION SELECT batch_id FROM l
  UNION SELECT id FROM purchase_orders WHERE seller_id=$1 AND state<>'취소됨' AND (delivered_at IS NULL OR state='전달실패') AND channel_snapshot<>'self')
 SELECT b.batch_id,(SELECT count(*) FROM l WHERE l.batch_id=b.batch_id) r,(SELECT count(*) FROM s WHERE s.batch_id=b.batch_id) s FROM b
 UNION ALL SELECT NULL,(SELECT count(DISTINCT l.order_item_id) FROM l JOIN purchase_orders p ON p.id=l.batch_id WHERE p.scheduled_at<(${day}+interval '1 day') AT TIME ZONE 'Asia/Seoul'),(SELECT count(DISTINCT order_item_id) FROM s)`, [seller])).rows);

const visibility = createHash("sha256").update("남은 주문 합성 가림").digest();
/** 홈 스냅샷의 뿌리만 만든다. 부르는 쪽이 REPEATABLE READ transaction을 연다. */
export async function root(db: pg.Client, a: h.Batch, state = "complete") {
  const s = { seller_id: a.seller }, common = { ...s, actor_user_id: a.user, visibility_digest: visibility };
  const cover = (snapshot_id: string, dataset: string, to = "complete") => insert(db, "read_snapshot_coverage", { ...s, snapshot_id, dataset, state: to, observed_as_of: new Date(), stale: to !== "complete" });
  const source = await insert(db, "read_snapshots", { ...common, kind: "connection_rows", request_fingerprint_salt: randomBytes(32) }); await cover(source, "connection_rows");
  const token = await insert(db, "read_snapshot_tokens", { ...s, snapshot_id: source, kind: "listing_connection_rows" });
  const home = await insert(db, "read_snapshots", { ...common, kind: "home", request_fingerprint_salt: randomBytes(32), connection_token_id: token });
  await insert(db, "read_snapshot_tokens", { ...s, snapshot_id: home, kind: "home" }); for (const d of ["products", "tasks"]) await cover(home, d); await cover(home, "dispatches", state); return home;
}
/** 원본을 고르고 세는 동안만 owner로 바꾼다. 앱 역할은 §23.1의 함수를 부르지 못한다. superuser 연결에서만 된다. */
async function owning<R>(db: pg.Client, act: () => Promise<R>) { await db.query("SET LOCAL ROLE sellerorder_owner"); const v = await act(); await db.query("SET LOCAL ROLE sellerorder_app"); return v; }
/** 지금 서버(packages/server/src/read-snapshot.ts newHome)처럼 새 열을 모르고 차수와 상품주문을 넣는다. all이면 고르지 않고 든 줄을 모두 넣는다. */
export async function fill(db: pg.Client, a: h.Batch, home: string, all = false) {
  await db.query("INSERT INTO read_snapshot_dispatches(seller_id,snapshot_id,batch_id,scheduled_at,batch_state,sent,delivered_at,delivery_attempt_id,delivery_event_id) SELECT seller_id,$2,id,scheduled_at,state,delivered_at IS NOT NULL,delivered_at,delivery_attempt_id,delivery_evidence_event_id FROM purchase_orders WHERE seller_id=$1", [a.seller, home]);
  const chosen = (await owning(db, () => db.query(all ? "SELECT DISTINCT batch_id,order_item_id FROM po_lines WHERE seller_id=$1" : `${sent} UNION ${left}`, [a.seller]))).rows;
  await db.query("INSERT INTO read_snapshot_dispatch_items(seller_id,snapshot_id,batch_id,order_item_id,product_id,sale_option_id) SELECT $1::uuid,$2::uuid,c.b,c.i,o.product_id,o.id FROM unnest($3::uuid[],$4::uuid[]) c(b,i) JOIN order_items i ON i.id=c.i LEFT JOIN sale_options o ON o.id=i.sale_option_id", [a.seller, home, chosen.map(c => c.batch_id), chosen.map(c => c.order_item_id)]);
}
/** 앱 역할로 스냅샷을 저장하고 같은 transaction에서 원본의 두 수도 구한다. */
export async function save(db: pg.Client, a: h.Batch, o: { all?: boolean; state?: string } = {}) {
  return h.tx(db, a, async () => { const home = await root(db, a, o.state); await fill(db, a, home, o.all); return { home, source: await owning(db, () => original(db, a.seller)), stored: await counts(db, a.seller, home) }; }, "REPEATABLE READ");
}

/** 오늘 0시(한국 시간)와 지금 사이를 나눈 시각. 어느 시간에 돌려도 오늘이고 미래가 아니다. 음수면 어제다. 마이크로초까지 글자로 준다. */
export const clock = async (db: pg.Client) => {
  const wait = Number((await h.one(db, `SELECT 86400-extract(epoch FROM clock_timestamp() AT TIME ZONE 'Asia/Seoul'-date_trunc('day',clock_timestamp() AT TIME ZONE 'Asia/Seoul')) s`)).s);
  if (wait < 90) await new Promise(done => setTimeout(done, wait * 1000 + 100)); // 날짜가 시험 도중에 바뀌지 않게 한다.
  const from = (await h.one(db, "SELECT (date_trunc('day',clock_timestamp() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul')::text t")).t as string, now = await h.now(db);
  return { from, at: async (part: number) => (await h.one(db, "SELECT ($1::timestamptz+($2::timestamptz-$1::timestamptz)*$3::float8)::text t", [from, now, part])).t as string,
    shift: async (time: string, by: string) => (await h.one(db, "SELECT ($1::timestamptz+$2::interval)::text t", [time, by])).t as string };
};
/** 정한 시각에 확정해 전송중으로 만든다. */
export async function freeze(db: pg.Client, a: h.Batch, at: string) { await h.move(db, a.seller, "PO-01", a.batch, { at }); await h.move(db, a.seller, "PO-03", a.batch, { at, set: { frozen_at: at } }); }
/** 답이 없어 다시 보내는 중으로 만든다. */
export async function resend(db: pg.Client, a: h.Batch, at: string) { await h.move(db, a.seller, "PO-12", a.batch, { at }); await h.move(db, a.seller, "PO-14", a.batch, { at }); }
export const end = (db: pg.Client, i: h.Item, at: string) => db.query("UPDATE po_lines SET ended_at=$2 WHERE id=$1", [i.line, at]);
/**
 * 전송중인 차수를 보내는 transaction이 잠근 사이에 다른 세션이 첫 줄을 끝낸다. 종료 시각은 기다리기 전에 정해져 전달보다 앞선다.
 * first면 서버의 규칙대로 차수를 먼저 잠그고 시각을 읽는다. 줄을 끝낸 결과를 준다.
 */
export async function overlap(control: pg.Client, sender: pg.Client, ender: pg.Client, a: h.Batch, o: { first?: boolean; isolation?: string } = {}) {
  const pid = async (db: pg.Client) => (await h.one(db, "SELECT pg_backend_pid() p")).p as number, p1 = await pid(sender), p2 = await pid(ender);
  await sender.query("BEGIN"); await templateContext(sender, a); await h.lock(sender, a);
  const waits = outcome(h.tx(ender, a, async () => { if (o.first) await h.lock(ender, a); return ender.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1 AND ended_at IS NULL", [a.items[0]!.line]); }, o.isolation));
  try { await blocked(control, p2, p1); await h.delivered(sender, a); await sender.query("COMMIT"); } catch (error) { await sender.query("ROLLBACK"); await waits; throw error; }
  return waits;
}
/** 사건의 recorded_at까지 같은 시각으로 직접 넣는 전달. 서버는 이렇게 쓰지 않는다. */
export async function forced(db: pg.Client, a: h.Batch, at: string) {
  const event = randomUUID(), attempt = await insert(db, "delivery_attempts", { seller_id: a.seller, batch_id: a.batch, channel: "portal", provider_app_ref: "합성", provider_event_id: randomUUID(), confirmation_kind: "webhook", confirmed_at: at });
  await h.move(db, a.seller, "PO-06", a.batch, { at, eventId: event, event: { recorded_at: at }, set: { delivered_at: at, delivery_evidence_event_id: event, delivery_attempt_id: attempt } });
}
/** 처음부터 끝난 줄을 넣는다. 배정은 넣지 않는다. */
export const endedLine = (db: pg.Client, a: h.Batch, i: h.Item, at: string) => insert(db, "po_lines", { seller_id: a.seller, batch_id: a.batch, fulfillment_id: i.run, order_item_id: i.item, product_snapshot: "상품", option_snapshot: "옵션", sku_snapshot: [], quantity: 1, supplier_id: a.supplier, ended_at: at });
