import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type pg from "pg";
import { one } from "./dispatch-calendar-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import type { Ground } from "./supplier-switch-fixture.ts";

// so_state_event_required가 색인을 타게 한 판(T277-245, DB.md §27.11)의 시험과 측정이 함께 쓴다. 제품 코드가 아니다. 격리 PG17 전용.
export const MINE = "20261225030000_state_event_index.sql";
/** migration의 본문. 병합한 파일은 바뀌지 않으므로 전의 함수는 언제나 되돌리기 쪽에 있다. */
export const body = async (way: "전" | "뒤") => { const parts = (await readFile(new URL(`../migrations/${MINE}`, import.meta.url), "utf8")).split("-- migrate:down"); assert.equal(parts.length, 2); return parts[way === "전" ? 1 : 0]!; };
/** 이 DB의 함수를 전이나 뒤의 것으로 바꾼다. superuser 연결에서 쓴다. */
export async function install(c: pg.Client, way: "전" | "뒤") { await c.query("BEGIN"); await c.query(await body(way)); await c.query("COMMIT"); }

/** 주문 하나를 정상 문장으로 출고완료까지 보낸 뒤, 그 상품주문·이행·줄·송장·사건을 표마다 한 문장으로 베껴 옛 사건을 count건까지 쌓는다. 베끼는 동안에는 검사(trigger와 외래 키)를 끈다. */
export async function finished(t: Ground, count: number) {
  const { db, app, a } = t; await t.begin(app); const g = await t.shop(app), { x, items } = await t.past(app, g.s, g.option, 1, "전달됨"), i = items[0]!, sheet = await t.sheet(app, g.s, x);
  await h.ship(app, sheet, sheet.items[0]!); await h.move(app, a.seller, "ORD-10", i.run); await h.move(app, a.seller, "ORD-20", i.run); const at = await h.now(app);
  await h.move(app, a.seller, "ORD-24", i.run, { at, set: { dispatched_confirmed_at: at }, event: { terminal_time_source: "shipment_confirmation" } }); await h.release(app, sheet, sheet.items[0]!); await app.query("COMMIT");
  const per = await one(db, "SELECT count(*)::int FROM state_events WHERE fulfillment_id=$1", [i.run]) as number, copies = Math.ceil(count / per) - 1;
  await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("CREATE TEMP TABLE made ON COMMIT DROP AS SELECT gen_random_uuid() item,gen_random_uuid() run FROM generate_series(1,$1)", [copies]);
  for (const [table, own, where] of [["order_items", { id: "m.item", external_order_item_id: "m.item::text" }, `id='${i.item}'`], ["fulfillment_runs", { id: "m.run", order_item_id: "m.item" }, `id='${i.run}'`], ["po_lines", { id: "gen_random_uuid()", order_item_id: "m.item", fulfillment_id: "m.run" }, `fulfillment_id='${i.run}'`], ["shipments", { id: "gen_random_uuid()", fulfillment_id: "m.run", tracking_number_key: "m.run::text" }, `fulfillment_id='${i.run}'`], ["state_events", { id: "gen_random_uuid()", fulfillment_id: "m.run", transaction_id: "pg_current_xact_id()" }, `fulfillment_id='${i.run}'`]] as const) {
    const rest = (await db.query("SELECT quote_ident(attname) c FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped AND attgenerated='' AND attname<>ALL($2)", [table, Object.keys(own)])).rows.map(r => `s.${r.c as string}`);
    await db.query(`INSERT INTO ${table}(${[...Object.keys(own), ...rest.map(c => c.slice(2))].join(",")}) SELECT ${[...Object.values(own), ...rest].join(",")} FROM made m,${table} s WHERE s.${where}`);
  }
  await db.query("COMMIT"); return { per, runs: copies + 1 };
}
/** 판매자의 사건을 종류마다 센다. */
export const spread = async (c: pg.Client) => (await c.query("SELECT domain,count(*)::int n FROM state_events GROUP BY 1 ORDER BY 2 DESC,1")).rows.map(r => `${r.domain} ${r.n}`).join(", ");
