import assert from "node:assert/strict";
import type pg from "pg";
import { one, type Placed } from "./dispatch-calendar-fixture.ts";
import { unsentGround } from "./line-left-unsent-fixture.ts";

// T277-365 발주 줄의 우리 번호(po_lines.line_number, DB.md §16.6)의 시험 동작. 서버가 쓸 문장을 흉내 내며 제품 코드가 아니다. 격리 PG17 전용.
/** 허용 글자. DB나 계약에서 읽지 않고 확정한 값(R512)을 옮겨 적는다. */
export const LETTERS = "CDFGHJKMNPQRTVWXY", DIGITS = "23456789", CHARS = LETTERS + DIGITS;
export const ONCE = "po_lines_line_number_once", SHAPE = "po_lines_line_number", OWNER = "po_lines_line_number_owner", SUPPLIER = "po_lines_supplier_fixed";
export const ASSIGN = "so_line_number_assign", GUARD = "so_line_number_guard";
/** 줄 하나를 넣는 문장. 번호는 적지 않는다. */
export const COLUMNS = "seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id";
/** 번호로 찾는 문장(DB.md §16.6). 전체와 앞 네 글자 이상을 같은 문장으로 찾는다. 'Z'는 허용 글자보다 뒤에 온다. */
export const FIND = "SELECT l.id,i.order_id FROM po_lines l JOIN order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id WHERE l.seller_id=$1 AND l.line_number>=$2 AND l.line_number<$2||'Z' ORDER BY l.line_number";

export async function numberGround(label: string, through?: string) {
  const t = await unsentGround(label, through), { db, a } = t;
  type Shop = Awaited<ReturnType<typeof t.shop>>;
  const numberOf = (line: string, c: pg.Client = db) => one(c, "SELECT line_number FROM po_lines WHERE id=$1", [line]) as Promise<string>;
  /** 열린 차수 하나와 아직 싣지 않은 주문 n건. */
  async function waiting(n: number) {
    const g: Shop = await t.shop(), x = await t.open(db, g.s, t.past()), items: Placed[] = [];
    for (let k = 0; k < n; k++) items.push(await t.order(db, g.s, null, g.option));
    return { g, x, items };
  }
  type Waiting = Awaited<ReturnType<typeof waiting>>;
  /** 주문을 한 문장으로 싣는다. more는 줄마다 더 적는 열과 값이다. 넣은 차례대로 번호를 준다. */
  async function put(w: Waiting, c: pg.Client = db, more: [column: string, value: string] | null = null, items = w.items, who = a) {
    const r = await c.query(`WITH line AS (INSERT INTO po_lines(${COLUMNS}${more ? `,${more[0]}` : ""}) SELECT $1,$2,x.run,x.item,'합성','합성','[]',1,$3${more ? `,${more[1]}` : ""} FROM unnest($4::uuid[],$5::uuid[]) WITH ORDINALITY x(run,item,n) ORDER BY x.n RETURNING *),
      held AS (INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) SELECT seller_id,order_item_id,fulfillment_id,batch_id,id FROM line) SELECT to_jsonb(line)->>'line_number' n,id,order_item_id item FROM line`, [who.seller, w.x, w.g.s, items.map(i => i.run), items.map(i => i.item)]);
    const at = new Map(items.map((i, n) => [i.item, n])); return (r.rows as { n: string; id: string; item: string }[]).sort((p, q) => at.get(p.item)! - at.get(q.item)!);
  }
  return { ...t, numberOf, waiting, put };
}
export type Numbered = Awaited<ReturnType<typeof numberGround>>;

/** 번호 하나를 뽑는 함수를 정한 번호를 차례로 주는 것으로 바꾼다. 다 쓰면 마지막 것을 되풀이한다. superuser 연결에서 쓰고, 되돌리기는 부르는 쪽의 ROLLBACK이 맡는다. */
export async function drawing(c: pg.Client, list: string[]) {
  for (const n of list) assert.match(n, new RegExp(`^[${LETTERS}][${CHARS}]{7}$`));
  const role = await one(c, "SELECT current_user"); await c.query("RESET ROLE; DROP SEQUENCE IF EXISTS verify_line_draw; CREATE SEQUENCE verify_line_draw; ALTER SEQUENCE verify_line_draw OWNER TO sellerorder_owner; GRANT SELECT ON SEQUENCE verify_line_draw TO sellerorder_app");
  await c.query(`CREATE OR REPLACE FUNCTION so_line_number_draw() RETURNS text LANGUAGE sql SET search_path TO 'pg_catalog', 'public', 'pg_temp' AS $$ SELECT (ARRAY['${list.join("','")}'])[least(nextval('verify_line_draw'),${list.length})] $$`);
  await c.query(`SET LOCAL ROLE ${role}`);
}
/** 바꾼 함수가 몇 번 불렸는지. */
export const drawn = (c: pg.Client) => one(c, "SELECT CASE WHEN is_called THEN last_value::int ELSE 0 END FROM verify_line_draw") as Promise<number>;
