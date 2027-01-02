import { readFile } from "node:fs/promises";
import { flush } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { move } from "./manual-handoff-fixture.ts";
import * as h from "./quantity-multiplier-fixture.ts";

// T277-321 주문이 많은 발주서에서 양식을 만들고 확정하는 시간. 앞 판의 함수(배수를 곱하지 않고 줄에 남기지 않음)와 번갈아 돌린다. CI에서 돌리지 않는다. 격리 PG17 전용.
const e = await environment("multipliermeasure"); await e.migrate(); const db = await e.client(), ROUNDS = 7;
const old = (await readFile(new URL("../migrations/20261228050000_quantity_multiplier.sql", import.meta.url), "utf8")).split("-- migrate:down")[1]!.match(/CREATE OR REPLACE FUNCTION[\s\S]*?END \$\$;/g)!.join("\n");
const middle = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)]!.toFixed(0);
try {
  for (const size of [1000, 5000]) {
    await db.query("BEGIN"); const a = await h.ground(db), two = await h.rule(db, a, 2), first = await h.register(db, a, null, [{ unit: "listing", quantity: 1, rule: two }]), x = await h.load(db, a, first.items); await flush(db); await db.query("COMMIT");
    const p = x.placed[0]!, cols = async (t: string, own: string[]) => (await db.query("SELECT quote_ident(attname) c FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped AND attgenerated='' AND attname<>ALL($2)", [t, own])).rows.map(r => r.c as string).join(",");
    await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("CREATE TEMP TABLE m ON COMMIT DROP AS SELECT gen_random_uuid() item,gen_random_uuid() run,gen_random_uuid() line FROM generate_series(2,$1::int)", [size]);
    let c = await cols("order_items", ["id", "external_order_item_id"]); await db.query(`INSERT INTO order_items(id,external_order_item_id,${c}) SELECT m.item,m.item::text,${c} FROM m,order_items WHERE id=$1`, [p.item]);
    c = await cols("fulfillment_runs", ["id", "order_item_id"]); await db.query(`INSERT INTO fulfillment_runs(id,order_item_id,${c}) SELECT m.run,m.item,${c} FROM m,fulfillment_runs WHERE id=$1`, [p.run]);
    c = await cols("po_lines", ["id", "order_item_id", "fulfillment_id", "line_number"]); await db.query(`INSERT INTO po_lines(id,order_item_id,fulfillment_id,${c}) SELECT m.line,m.item,m.run,${c} FROM m,po_lines WHERE id=$1`, [p.line]);
    c = await cols("po_assignments", ["id", "order_item_id", "fulfillment_id", "line_id"]); await db.query(`INSERT INTO po_assignments(order_item_id,fulfillment_id,line_id,${c}) SELECT m.item,m.run,m.line,${c} FROM m,po_assignments WHERE order_item_id=$1`, [p.item]);
    await db.query("COMMIT; ANALYZE");
    const times: Record<string, number[]> = { "앞 양식": [], "앞 확정": [], "새 양식": [], "새 확정": [] };
    const lap = async (key: string, run: () => Promise<unknown>) => { const t = performance.now(); const r = await run(); times[key]!.push(performance.now() - t); return r; };
    for (let n = 0; n < ROUNDS; n++) for (const which of n % 2 ? ["앞", "새"] : ["새", "앞"]) {
      await db.query("BEGIN"); if (which === "앞") await db.query(`${old}; ALTER TABLE purchase_orders DISABLE TRIGGER template_batch_multiplier`);
      await h.as(db, a); await move(db, a.seller, "PO-01", x.batch); await flush(db); const snap = await lap(`${which} 양식`, () => h.form(db, x.batch)) as string;
      await lap(`${which} 확정`, async () => { await h.freeze(db, a, x.batch, snap); await flush(db); }); await db.query("ROLLBACK");
    }
    process.stdout.write(`주문 ${size}건, ${ROUNDS}번의 가운데 값(ms): ${Object.entries(times).map(([k, v]) => `${k} ${middle(v)}`).join(", ")}\n`);
  }
} finally { await e.close(); }
