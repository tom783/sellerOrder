import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type pg from "pg";
import { ALL, one, type Placed, type Stage, type Who } from "./dispatch-calendar-fixture.ts";

// "발주 시각이 없어 기다리는 주문"과 발주 준비의 시험 자료(DB.md §22.6·§27.14). verify-schedule-count.ts와 verify-ready-count.ts가 함께 쓴다. 격리 PG17 전용.
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
/** 계약 문서의 식을 글자 그대로 준다. */
export function written(label: string) { const parts = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(parts.length, 2, label); return parts[1]!.split("\n```")[0]!; }
/** 문서의 :이름을 값으로 묶는다. */
export function bound(source: string, values: Record<string, unknown>) {
  const used: string[] = [], text = source.replace(/(?<!:):([a-z_]+)/g, (_, key: string) => { assert(key in values, key); if (!used.includes(key)) used.push(key); return `$${used.indexOf(key) + 1}`; });
  return { text, values: used.map(k => values[k]) };
}
/** 바꿀 곳이 꼭 하나일 때만 바꾼다. 맞지 않은 변이는 식을 그대로 두고 통과한 척한다. */
export function changed(source: string, ...edits: [from: string, to: string][]) {
  for (const [from, to] of edits) { assert.equal(source.split(from).length, 2, `바꿀 자리 하나 필요: ${from}`); const next = source.replace(from, () => to); assert.notEqual(next, source, `식이 바뀌지 않음: ${from}`); source = next; } return source;
}
/** 나머지 N에서 준비됨을 보는 두 곳. dispatch_ready 열(T277-301)이 없는 앞 판에서 돌 때와, 그 조건을 뺀 변이에 쓴다. */
export const readyKnown: [string, string] = [" OR p.on_sale AND p.dispatch_ready IS NULL", ""], readyOnly: [string, string] = [" AND p.on_sale AND p.dispatch_ready\n", " AND p.on_sale\n"];
export type Goods = { product: string; option: string };
export function shelf(t: Stage) {
  const { db, a, insert, flush } = t;
  /** 서버의 대역: 열린 할 일마다 지금의 대상 주문을 구해 합친다. 조건은 dispatch-calendar-ref.sql의 so_missing_dispatch_items 하나로 정한다. */
  const waitingItems = async (c: pg.Client = db) => (await c.query("SELECT DISTINCT i.order_item_id FROM exceptions e CROSS JOIN LATERAL so_missing_dispatch_items(e.cause_id,clock_timestamp()) i WHERE e.seller_id=so_seller_id() AND e.kind='dispatch_time_missing' AND e.state NOT IN ('해결됨','자동해소됨')")).rows.map(r => r.order_item_id as string);
  const seller = { seller_id: a.seller! }, OFF: [string, number, boolean] = ["17:00", ALL, false], ON: [string, number] = ["16:00", ALL];
  /** 공급처. on은 켜진 16:00, off는 정했다가 모두 끔, never는 정한 적 없음. */
  async function vendor(state: "on" | "off" | "never", who: Who = a) { const s = await t.supplier(db, "supplier", who); if (state !== "never") await t.hours(db, { supplier_id: s }, [state === "on" ? ON : ["16:00", ALL, false]], who); return s; }
  /** 상품. off는 따로 정한 시각을 모두 끔, on은 따로 정한 시각이 켜짐, same은 공급처와 같게. */
  async function goods(s: string, own: "off" | "on" | "same", who: Who = a): Promise<Goods> {
    const g = await t.option(db, s, who); if (own !== "same") { const h = await t.hours(db, { product_id: g.product }, [own === "off" ? OFF : ["15:00", ALL]], who); await db.query("UPDATE products SET default_schedule_id=$1 WHERE id=$2", [h, g.product]); } return g;
  }
  const task = async (s: string, items: Placed[], who: Who = a) => { const e = await insert(db, "exceptions", { seller_id: who.seller, kind: "dispatch_time_missing", cause_domain: "supplier", cause_id: s, category: "발주", immediate_action: false, state: "열림" }); for (const i of items) await target(e, i, who); return e; };
  const target = (e: string, i: Placed, who: Who = a) => insert(db, "exception_targets", { seller_id: who.seller, exception_id: e, order_item_id: i.item });
  const order = (s: string, g: Goods, who: Who = a) => t.order(db, s, null, g.option, null, who);
  /** 정상 문장으로 만들기 긴 모습은 trigger를 끄고 결과만 넣는다. */
  async function forced(run: () => Promise<unknown>) { await flush(db); await db.query("RESET ROLE; SET LOCAL session_replication_role=replica"); await run(); await db.query("SET LOCAL session_replication_role=origin"); await t.as("app"); }
  const close = async (e: string) => { const at = await one(db, "SELECT clock_timestamp()::text"); await t.move(db, e, "EXC-04", `,resolved_at='${at}'`, { occurred_at: at }); };
  return { waitingItems, seller, OFF, ON, vendor, goods, task, target, order, forced, close };
}
