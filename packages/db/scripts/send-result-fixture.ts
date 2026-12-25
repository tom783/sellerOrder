import assert from "node:assert/strict";
import type pg from "pg";
import { type bench, day, flush, without, type C, type Kind, type Order, type Run, type Who } from "./cancel-close-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { reply, type Batch, type Item } from "./manual-handoff-fixture.ts";

// T277-256 발주서를 보내는 중에 알게 된 취소(DB.md §30)의 시험 자료. 격리 PG17 전용.
export const words = {
  hold: "보내기의 결과가 나오기 전에는 발주를 보류할 수 없음", leave: "보내기의 결과가 나오기 전에는 발주서에서 뺄 수 없음", cancel: "보내기의 결과가 나오기 전에는 취소를 진행할 수 없음",
  file: "받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음", start: "보류됐거나 연결되지 않은 주문이 남은 발주서는 보낼 수 없음", stopped: "보내지 않고 이행이 중단된 주문이 남은 발주서는 보낼 수 없음", excluded: "제외한 주문의 줄을 끝내기 전에는 발주서를 다시 보낼 수 없음", notSent: "발주를 보내기 전에는 출고 중지를 확인하지 않음", sent: "발주를 보낸 주문의 취소는 발주 전 취소로 처리할 수 없음",
};
export const sure = ["manual_handoff", "post_failed", "link_inactive"] as const;
export const refused = (message: string) => `23514 ${message}`;
export function sender(db: pg.Client, b: ReturnType<typeof bench>, who: Who) {
  const at = day(1), s = { seller_id: who.seller };
  /** 차수를 한 번 옮긴다. PO-06은 전달 근거를 함께 적고, "PO-07:까닭"은 까닭을 적는다. PO-07은 까닭이 없다. 처음 보내기는 확정 시각을 함께 쓴다. */
  async function batch(c: C, o: { batch: string }, step: string, when: Date = at) {
    const [name, reason] = step.split(":") as [string, string?];
    if (name === "PO-06") { const ev = id(), attempt = await insert(c, "delivery_attempts", { ...s, batch_id: o.batch, channel: "portal", provider_app_ref: "합성", provider_event_id: id(), confirmation_kind: "webhook", confirmed_at: when }); return b.move(c, who, o.batch, name, when, { delivered_at: when, delivery_evidence_event_id: ev, delivery_attempt_id: attempt }, { id: ev }); }
    return b.move(c, who, o.batch, name, when, name === "PO-03" || name === "PO-04" ? { frozen_at: when } : name === "PO-11" ? { confirmed_at: when } : {}, reason ? { reason_code: reason } : {});
  }
  /** 새 줄과 배정으로 차수에 넣는다. */
  async function put(c: C, o: { item: string; run: string }, to: string, supplier: string) {
    const line = await insert(c, "po_lines", { ...s, batch_id: to, fulfillment_id: o.run, order_item_id: o.item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: [], quantity: 1, supplier_id: supplier });
    await insert(c, "po_assignments", { ...s, order_item_id: o.item, fulfillment_id: o.run, batch_id: to, line_id: line }); return line;
  }
  const line = (o: { line: string }): Run => c => c.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [o.line]);
  const drop = (o: { line: string; batch: string; item: string }): Run => async c => { await line(o)(c); await c.query("SELECT so_release_ended_assignment($1,$2)", [o.batch, o.item]); };
  const exclude = (o: { batch: string; item: string; line: string }): Run => c => insert(c, "po_exclusions", { ...s, batch_id: o.batch, order_item_id: o.item, line_id: o.line, reason: "재조회 실패", checked_at: new Date() });
  /** 이름을 차례로 저장한다. "빼기", "제외", "당김"(그때까지의 검사를 먼저 돌림), "확인"(취소 완료를 읽음), "회신"(공급사가 확인했다고 적음)과 전이 이름. CAN은 처음 쓸 때 취소를 연다. */
  const play = (o: Order, ...names: string[]): Run => async c => {
    let key = o.claim;
    for (const n of names) {
      if (n === "감지" || n.startsWith("CAN") && !key) key = await b.claim(c, who, o, at);
      if (n === "감지") continue; if (n === "당김") await flush(c); else if (n === "빼기") await drop(o)(c); else if (n === "제외") await exclude(o)(c); else if (n === "확인") await b.collect(c, o.item, at, true);
      else if (n === "회신") await reply(c, { seller: who.seller, user: who.user, batch: o.batch } as Batch, o as unknown as Item); else if (n.startsWith("PO")) await batch(c, o, n); else await b.move(c, who, n.startsWith("ORD") ? o.run : key, n, at);
    }
    return key;
  };
  /** ORD-05는 앞 상태를 묻지 않고 쓴다. 이미 보낸 이행이면 전이 표가 거부한다. */
  const hold = (o: Order): Run => async c => { const r = (await c.query("UPDATE fulfillment_runs SET state='발주보류',version=version+1 WHERE id=$1 RETURNING version", [o.run])).rows[0]; await insert(c, "state_events", { seller_id: who.seller, domain: "fulfillment", fulfillment_id: o.run, transition_id: "TRN-ORD-05", from_state: "발주대기", to_state: "발주보류", aggregate_version: r.version, actor_type: "system", occurred_at: at, policy_revision: "T277-256", correlation_id: id() }); };
  /** 전이 표와 trigger를 지나지 않고 옛 자료를 심는다. */
  async function plant(sql: string, args: unknown[] = []) { await db.query("BEGIN; SET LOCAL session_replication_role=replica"); try { await db.query(sql, args); await db.query("COMMIT"); } catch (e) { await db.query("ROLLBACK"); throw e; } }
  async function make(kind: Kind, ...names: string[]): Promise<Order> { const o = await b.make(who, kind, "발주대기"); for (const n of names) await b.save(who, play(o, n)); return o; }
  return { at, batch, put, hold, line, drop, exclude, play, plant, make };
}
/** 정한 함수에서 조각을 바꾼 채 돌릴 변이. 조각이 하나가 아니면 실패한다(문자열이 하나도 바뀌지 않는 변이를 막는다). */
export async function swapped(db: pg.Client, name: string, from: string, to: string) { const read = async () => (await db.query("SELECT prosrc p FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [name])).rows[0].p as string, was = await read(); await without(db, name, from, to); assert.notEqual(await read(), was, `${name}: 바뀐 것이 없음`); }
