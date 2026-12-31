import type pg from "pg";
import { insert } from "./g11-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import * as t from "./template-supplier-fixture.ts";

// T277-359 되살린 제외를 필수 칸 누락으로 다시 빼는 저장(DB.md §16.3.1)의 시험 동작. 서버(T277-215)가 지킬 문장을 흉내 내며 제품 코드가 아니다. 격리 PG17 전용.
type Row = Record<string, unknown>;
/** 되살릴 수 있는 사유. DB.md §16.3.1의 표에서 하나뿐이다. */
export const RECHECK = "재조회 실패";
export type Revived = { a: h.Batch; i: h.Item; exclusion: string; version: string };
export const revive = (db: pg.Client, x: Revived) => db.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE id=$1", [x.exclusion, x.a.user]);
/** 같은 행의 사유를 바꾸고 되살림을 비운다. set은 규칙을 어긴 저장이 바꿔 쓴다. */
export const rewrite = (db: pg.Client, x: Revived, reason: string = t.required, set = "override_by=NULL,override_at=NULL") => db.query(`UPDATE po_exclusions SET reason=$2,checked_at=clock_timestamp()${set && `,${set}`} WHERE id=$1`, [x.exclusion, reason]);
export const ground = (db: pg.Client, x: Revived, exception: string, more: Row = {}) => insert(db, "po_exclusion_template_columns", { seller_id: x.a.seller, exclusion_id: x.exclusion, batch_id: x.a.batch, supplier_id: x.a.supplier, template_version_id: x.version, exception_id: exception, column_position: 1, ...more });
/** 정상 저장: 행 고치기 → 예외와 대상 → 칸 근거. 모두 한 transaction이다. */
export async function again(db: pg.Client, x: Revived) { await rewrite(db, x); const exception = await t.exception(db, x.a, x.i.item); await ground(db, x, exception); return exception; }
/** 차수의 주문 모두에 품목명을 적는다. 남은 줄의 고정본을 만들 수 있게 한다. */
export async function names(db: pg.Client, a: h.Batch, items = a.items) { for (const r of (await db.query("SELECT DISTINCT sale_option_id o FROM order_items WHERE id=ANY($1)", [items.map(i => i.item)])).rows) await t.itemName(db, r.o, a.supplier, "합성"); }
export const fact = (db: pg.Client, exclusion: string) => h.one(db, "SELECT reason,override_by,override_at::text,last_override_by,last_override_at::text,template_transaction_id IS NOT NULL stamped,(SELECT count(*)::int FROM po_exclusion_template_columns c WHERE c.exclusion_id=e.id) columns FROM po_exclusions e WHERE id=$1", [exclusion]);
/** 재조회 실패로 뺐다가(active) 판매자가 되살린 주문 하나가 든 차수. 확정 전이다. */
export async function revived(b: Awaited<ReturnType<typeof h.bench>>, o: { active?: boolean; count?: number; upto?: "PO-01" | "PO-02"; channel?: string } = {}): Promise<Revived> {
  const a = await b.make(o.count ?? 2, { upto: "차수열림", ...(o.channel ? { channel: o.channel } : {}) }), i = a.items[0]!, version = await b.run(a, db => t.template(db, a.supplier)), exclusion = await b.run(a, db => t.exclude(db, a, i, a.batch, { reason: RECHECK })), x = { a, i, exclusion, version };
  if (!o.active) await b.run(a, db => revive(db, x)); if (o.upto) await b.run(a, async db => { await h.move(db, a.seller, "PO-01", a.batch); if (o.upto === "PO-02") await h.move(db, a.seller, "PO-02", a.batch); }); return x;
}
/** 서버의 잠금 순서: 공급처 → 상품주문 → 차수. */
export const lock = (db: pg.Client, x: Revived) => h.lock(db, x.a);
/** 양식 고정본으로 확정한다. */
export async function freeze(db: pg.Client, x: Revived) { await h.move(db, x.a.seller, "PO-01", x.a.batch); const snap = await t.save(db, x.a.batch), revision = (await h.one(db, "SELECT template_revision r FROM batch_template_snapshots WHERE id=$1", [snap])).r; await h.move(db, x.a.seller, "PO-03", x.a.batch, { set: { template_snapshot_id: snap, template_revision: revision, frozen_at: await h.now(db) } }); return snap; }
