import assert from "node:assert/strict";
import type pg from "pg";
import { insert } from "./g11-fixture.ts";
import { lineGround } from "./mapping-line-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { tools } from "./supplier-switch-fixture.ts";

// T277-359·T277-358 연결을 풀며 쓴 제외의 사유(DB.md §34.3)를 보는 시험 동작. 연결을 푸는 서버(T277-203)가 지킬 문장을 흉내 내며 제품 코드가 아니다. 격리 PG17 전용.
export const R = "재조회 실패", CLAIM = "클레임 보류", name = "so_unlink_exclusion_guard";
export const RULE: h.Rule = { constraint: "po_exclusions_unlink_reason", message: "연결을 풀며 다시 쓴 제외의 사유는 매칭 필요" };
export const to = (reason: string, more = "") => `UPDATE po_exclusions SET reason='${reason}',override_by=NULL,override_at=NULL${more} WHERE line_id=$1`;
export type Scene = { g: { s: string; option: string; product: string }; l: Awaited<ReturnType<Awaited<ReturnType<typeof lineGround>>["line"]>>; i: { item: string; run: string }; exclusion: string; line: string; batch: string };
/** bare면 제외를 넣지 않고 해제한다. immediate는 당길 검사의 이름이고 true면 모두다. more는 당긴 뒤, after 앞의 저장이다. */
export type Steps = { rewrite?: string; after?: string; more?: () => Promise<unknown>; immediate?: boolean | string; inner?: boolean; bare?: boolean };
export async function unlinkGround(label: string) {
  const t = await lineGround(label), { db, a, step } = t, kit = tools(t);
  /** 제외를 넣는 문장만 빼고 그대로 보내는 연결. 제외 없이 해제한 뒤 따로 넣는 저장을 만든다. */
  const bare = new Proxy(db, { get: (o, k) => { const value = Reflect.get(o, k) as unknown; return k === "query" ? (sql: unknown, ...rest: unknown[]) => typeof sql === "string" && sql.startsWith("INSERT INTO po_exclusions") ? Promise.resolve({ rows: [], rowCount: 0 }) : (value as (...x: unknown[]) => unknown).call(o, sql, ...rest) : typeof value === "function" ? value.bind(o) : value; } }) as pg.Client;
  /** revived면 재조회 실패로 뺐다가 되살린 주문, 아니면 뺀 적 없는 주문이 든 확정 전 차수. held면 취소로 보류했다. alone이면 함께 실린 주문은 다른 판매처 줄이라 같이 풀리지 않는다. */
  async function scene(o: { revived?: boolean; upto?: "차수열림" | "검토대기"; held?: boolean; alone?: boolean } = {}): Promise<Scene> {
    const g = await t.goods(), l = await t.line(db, g), i = await t.sale(db, l), batch = await t.batch(db, g.s, [i, await t.sale(db, o.alone ? await t.line(db, g) : l)]); await step(); const line = (await db.query("SELECT id FROM po_lines WHERE fulfillment_id=$1", [i.run])).rows[0].id as string; let exclusion = "";
    if (o.revived !== false) { exclusion = await insert(db, "po_exclusions", { seller_id: a.seller, batch_id: batch, order_item_id: i.item, line_id: line, reason: R, checked_at: new Date() }); await step(); await db.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE id=$1", [exclusion, a.user]); await step(); }
    if (o.upto === "검토대기") { await t.move(db, batch, "PO-01"); await t.move(db, batch, "PO-02"); await step(); } if (o.held) { await t.claim(db, i.item); await t.move(db, i.run, "ORD-05"); await step(); } return { g, l, i, exclusion, line, batch };
  }
  /** 앱 역할로 할 수 없는 준비를 관리 역할로 하고 돌아온다. */
  const admin = async (...sql: string[]) => { const role = (await db.query("SELECT current_user u")).rows[0].u as string; await db.query("RESET ROLE"); for (const x of sql) await db.query(x); await db.query(`SET LOCAL ROLE ${role}`); };
  const tableOf = (x: string) => x === "unlink_exclusion_event" ? "state_events" : "po_exclusions";
  const drop = (...names: string[]) => admin(...names.map(x => `DROP TRIGGER ${x} ON ${tableOf(x)}`));
  /** 해제한다. rewrite는 되살린 행을 다시 쓰는 문장, after는 다 적은 뒤의 문장이다. immediate면 그 앞에서 검사를 당겨 통과시킨다. */
  const unlink = (v: Scene, o: Steps = {}) => async () => {
    const put = async (sql: string) => { if (o.inner) await db.query("SAVEPOINT inner_step"); await db.query(sql, [v.line]); if (o.inner) await db.query("RELEASE SAVEPOINT inner_step"); };
    await t.relink(o.bare ? bare : db, v.l, null, { ...(o.rewrite ? { bend: { locked: () => put(o.rewrite!) } } : {}), twist: { after: async () => { if (o.immediate) await db.query(`SET CONSTRAINTS ${o.immediate === true ? "ALL" : o.immediate} IMMEDIATE`); if (o.more) await o.more(); if (o.after) await put(o.after); } } }); return (await db.query("SELECT reason r,override_by o FROM po_exclusions WHERE line_id=$1", [v.line])).rows;
  };
  const refuse = async (label: string, v: Scene, o: Steps, rule = RULE) => { h.rejected((await t.attempt(db, unlink(v, o))).error, label, rule); process.stdout.write(`거부 ${label}\n`); };
  const save = async (label: string, v: Scene, o: Steps, want: unknown) => { const r = await t.attempt(db, unlink(v, o)); assert.equal(r.error, undefined, `${label}: ${r.error?.message}`); assert.deepEqual(r.value, want, label); process.stdout.write(`저장 ${label}\n`); };
  /** 제외 하나를 넣는다. */
  const put = (x: { item: string }, line: string, batch: string, reason: string, more: Record<string, unknown> = {}) => insert(db, "po_exclusions", { seller_id: a.seller, batch_id: batch, order_item_id: x.item, line_id: line, reason, checked_at: new Date(), ...more });
  /** trigger의 조건 글을 바꾼 채 돌린다. 되돌리기는 부른 쪽의 savepoint가 한다. */
  const rewire = async (trigger: string, from: string, into: string) => { const def = await h.one(db, "SELECT pg_get_triggerdef(oid) d FROM pg_trigger WHERE tgname=$1", [trigger]), text = def.d as string; assert.equal(text.split(from).length, 2, `${trigger} 조건 ${from}: ${text}`); await admin(`DROP TRIGGER ${trigger} ON ${tableOf(trigger)}`, text.replace(from, into)); };
  /** 시스템이 배수 미상으로 푼다. without은 먼저 뺄 trigger, bend는 그 밖의 바꾸기, after는 그 뒤의 문장이다. */
  const system = (x: Scene, o: { without?: string[]; bend?: () => Promise<unknown>; after?: string } = {}) => async () => { if (o.without) await drop(...o.without); await o.bend?.();
    await admin("SET LOCAL session_replication_role=replica", `UPDATE order_items SET mapping_rule_id=NULL WHERE id='${x.i.item}'`, "SET LOCAL session_replication_role=origin");
    const got = (await db.query("SELECT cardinality(p.excluded_order_item_ids) n FROM purchase_orders b CROSS JOIN LATERAL so_exclude_unknown_order_quantities(b.id,b.mutation_revision,'T277-359',gen_random_uuid()) p WHERE b.id=$1", [x.batch])).rows[0].n; if (o.after) await db.query(o.after, [x.line]);
    return { got, rows: (await db.query("SELECT e.reason,e.override_by,f.state,v.transition_id,v.actor_type FROM po_exclusions e JOIN po_lines l ON l.id=e.line_id JOIN fulfillment_runs f ON f.id=l.fulfillment_id JOIN state_events v ON v.fulfillment_id=f.id AND v.transition_id='TRN-ORD-35' WHERE e.line_id=$1", [x.line])).rows }; };
  return { ...t, ...kit, scene, admin, drop, unlink, refuse, save, put, rewire, system };
}
