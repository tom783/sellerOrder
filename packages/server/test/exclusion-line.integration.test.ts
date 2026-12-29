import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { publish, revision } from "../../db/scripts/supplier-template-test.ts";
import { fixture } from "./pg-fixture.ts";
import { businessDay } from "./fixtures/business-day.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";

// T277-214 제외는 줄마다(DB.md §16.2·§23.1), 구성 SKU의 공급처는 서로 갈렸을 때만(§16.2·§22.6).
let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let startDay: Awaited<ReturnType<typeof businessDay>>;
beforeAll(async () => { pg = await fixture(); startDay = await businessDay(pg); http = await readProviderHttp(pg); });
afterAll(async () => { await http?.close(); await pg?.close(); });
type Owner = Awaited<ReturnType<typeof pg.owner>>;
type Line = { id: string; item: string; run: string; product: string };

async function write<T>(owner: Owner, run: () => Promise<T>) {
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    const result = await run(); await pg.setup.query("COMMIT"); return result;
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}
async function seed(label: string, count = 2) {
  await startDay();
  const owner = await pg.owner(label), data = await seedReadProvider(pg, owner, count), { batch, supplier } = await seedTodayDispatch(pg, owner, data);
  const lines: Line[] = (await pg.setup.query("SELECT l.id,l.order_item_id item,l.fulfillment_id run,o.product_id product FROM po_lines l JOIN order_items i ON i.id=l.order_item_id JOIN sale_options o ON o.id=i.sale_option_id WHERE l.batch_id=$1 ORDER BY o.product_id", [batch])).rows;
  return { owner, data, batch, supplier, lines };
}
type Seed = Awaited<ReturnType<typeof seed>>;
/** line_id를 비우면 DB가 그 차수의 지금 줄로 채운다. */
const exclude = (s: Seed, line: Line) => write(s.owner, async () => (await pg.setup.query("INSERT INTO po_exclusions(seller_id,batch_id,order_item_id,reason,checked_at) VALUES($1,$2,$3,'클레임 보류',clock_timestamp()) RETURNING line_id", [s.owner.sellerId, s.batch, line.item])).rows[0].line_id as string);
const revive = (s: Seed, line: Line) => write(s.owner, () => pg.setup.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE line_id=$1", [line.id, s.owner.userId]));
const leave = (s: Seed, line: Line) => write(s.owner, async () => {
  await pg.setup.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [line.id]);
  await pg.setup.query("SELECT so_release_ended_assignment($1,$2)", [s.batch, line.item]);
});
/** 떠난 주문이 같은 발주서에 새 줄로 돌아온다(DB.md §24.11의 5번). */
const comeBack = (s: Seed, line: Line) => write(s.owner, async () => {
  const id = randomUUID();
  await pg.setup.query("INSERT INTO po_lines(id,seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) VALUES($1,$2,$3,$4,$5,'가 합성 상품','기본 옵션','[]',1,$6)", [id, s.owner.sellerId, s.batch, line.run, line.item, s.supplier]);
  await pg.setup.query("INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) VALUES($1,$2,$3,$4,$5)", [s.owner.sellerId, line.item, line.run, s.batch, id]);
  return { ...line, id };
});
/** 홈 요약, 스냅샷에 저장한 상품주문과 할 일의 상품, 대시보드의 오늘 발주와 발주서가 모두 같은 주문을 세는지 본다. */
async function counted(s: Seed, expected: Line[], excluded: number) {
  const response = await http.get("/home/summary", s.owner.token);
  expect(response.status, await response.clone().text()).toBe(200);
  const summary = await response.json();
  expect(summary).toMatchObject({ dispatchCoverage: "complete", pendingDispatch: { state: "known", pendingBatchCount: expected.length ? 1 : 0, pendingOrderCount: expected.length } });
  const snapshot = "(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1)";
  const items = await pg.setup.query(`SELECT order_item_id v,remaining FROM read_snapshot_dispatch_items WHERE snapshot_id=${snapshot} AND batch_id=$2`, [summary.snapshot, s.batch]);
  expect(items.rows.map(row => row.v).sort()).toEqual(expected.map(line => line.item).sort());
  expect(items.rows.every(row => row.remaining)).toBe(true);
  const tasks = await pg.setup.query(`SELECT product_ids FROM read_snapshot_tasks WHERE snapshot_id=${snapshot} AND action_key='send_batch' AND target_id=$2`, [summary.snapshot, s.batch]);
  expect(tasks.rows.flatMap(row => row.product_ids).sort()).toEqual(expected.map(line => line.product).sort());
  const dashboard = await http.get("/dashboard", s.owner.token);
  expect(dashboard.status, await dashboard.clone().text()).toBe(200);
  const body = await dashboard.json();
  expect(body.counts.todayDispatch).toMatchObject({ state: "known", total: expected.length, toSend: expected.length });
  expect(body.openBatches.find((value: { id: string }) => value.id === s.batch).excludedCount).toBe(excluded);
}

describe("제외는 발주 줄마다 읽는다", () => {
  it("제외한 줄을 끝내고 같은 발주서에 돌아온 주문은 홈 요약이 200이고 세어진다", async () => {
    const s = await seed("돌아온 주문 판매자"), [line, other] = s.lines as [Line, Line];
    expect(await exclude(s, line)).toBe(line.id);
    await leave(s, line);
    const back = await comeBack(s, line);
    await counted(s, [back, other], 0);
  });

  it("지금 줄의 제외는 빠지고, 돌아온 줄을 다시 제외하면 다시 빠지며, 옛 줄을 되살려도 새 줄의 제외는 남는다", async () => {
    const s = await seed("다시 제외한 판매자"), [line, other] = s.lines as [Line, Line];
    await exclude(s, line);
    await counted(s, [other], 1);
    await leave(s, line);
    const back = await comeBack(s, line);
    expect(await exclude(s, back)).toBe(back.id);
    await counted(s, [other], 1);
    await revive(s, line);
    await counted(s, [other], 1);
  });

  it("줄을 먼저 끝내고 제외를 적은 주문은 빠지고, 돌아오면 다시 세어진다", async () => {
    const s = await seed("끝낸 뒤 제외한 판매자"), [line, other] = s.lines as [Line, Line];
    await leave(s, line);
    expect(await exclude(s, line)).toBe(line.id);
    await counted(s, [other], 1);
    await counted(s, [await comeBack(s, line), other], 0);
  });

  it("양식 없이 확정한 발주서도 돌아온 줄은 세고 지금 줄의 제외는 뺀다", async () => {
    const s = await seed("확정한 발주서 판매자", 3), [line, held, other] = s.lines as [Line, Line, Line];
    await exclude(s, line); await exclude(s, held); await leave(s, line);
    const back = await comeBack(s, line);
    await write(s.owner, () => pg.setup.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [s.batch]));
    await counted(s, [back, other], 1);
  });
});

describe("발주 준비는 구성 SKU가 있어야 하고, 그 공급처는 서로 갈렸을 때만 빠진 것으로 본다", () => {
  type Place = "new" | "old" | "third" | null;
  const split = "구성 SKU의 다른 공급처로 분할 발주 불가";
  /** 마지막 값은 준비되지 않은 경우 DB의 양식 저장이 거부하는 문구다. */
  const cases: [string, Place[], string | null][] = [
    ["하나, 상품과 같은 곳", ["new"], null],
    ["하나, 옛 공급처", ["old"], null],
    ["여럿, 모두 옛 공급처", ["old", "old"], null],
    ["옛 공급처와 NULL", ["old", null], null],
    ["NULL과, 차수·상품과 다른 한 곳", [null, "third"], null],
    ["모두 NULL", [null, null], null],
    ["옛 공급처와 새 공급처", ["old", "new"], split],
    ["상품과 다른 두 곳", ["old", "third"], split],
    ["갈린 두 곳과 NULL", ["old", null, "third"], split],
    ["구성 SKU가 없음", [], "구성 없는 주문은 MAPPING_INCOMPLETE로 먼저 제외 필요"],
  ];
  it.each(cases)("%s", async (label, places, refusal) => {
    const s = await seed(`SKU ${label}`, 1), option = s.data.optionIds[0]!, product = s.data.productIds[0]!;
    const suppliers = { new: s.supplier, old: randomUUID(), third: randomUUID() };
    await write(s.owner, async () => {
      for (const id of [suppliers.old, suppliers.third]) await pg.setup.query("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) VALUES($1::uuid,$2,$1::text,'supplier','합성 불투명 참조','manual','manual','기존 규칙')", [id, s.owner.sellerId]);
      const schedule = randomUUID();
      await pg.setup.query("INSERT INTO product_schedules(id,seller_id,product_id,timezone,enabled,revision) VALUES($1,$2,$3,'Asia/Seoul',true,0)", [schedule, s.owner.sellerId, product]);
      await pg.setup.query("INSERT INTO schedule_slots(seller_id,schedule_id,local_time,weekdays) VALUES($1,$2,'10:00',127)", [s.owner.sellerId, schedule]);
      await pg.setup.query("UPDATE products SET default_supplier_id=$2,default_schedule_id=$3 WHERE id=$1", [product, s.supplier, schedule]);
      for (const place of places) {
        const sku = randomUUID();
        await pg.setup.query("INSERT INTO skus(id,seller_id,code,name,supplier_id) VALUES($1::uuid,$2,$1::text,'구성',$3)", [sku, s.owner.sellerId, place && suppliers[place]]);
        await pg.setup.query("INSERT INTO option_components(seller_id,sale_option_id,sku_id,units) VALUES($1,$2,$3,1)", [s.owner.sellerId, option, sku]);
      }
      await publish(pg.setup, s.supplier);
      await pg.setup.query("SELECT so_set_supplier_item_name($1,$2,$3,'품목')", [option, s.supplier, await revision(pg.setup, "sale_options", option)]);
    });
    const count = async () => {
      const response = await http.get("/dashboard", s.owner.token);
      expect(response.status, await response.clone().text()).toBe(200);
      return (await response.json()).preparation;
    };
    expect(await count()).toMatchObject({ activeProductCount: 1, readyProductCount: refusal === null ? 1 : 0 });
    // 같은 자료로 DB의 양식 저장도 같은 판정이다.
    const save = write(s.owner, async () => pg.setup.query("SELECT so_create_batch_template_snapshot($1,$2)", [s.batch, await revision(pg.setup, "purchase_orders", s.batch)]));
    if (refusal === null) await save; else await expect(save).rejects.toMatchObject({ code: "23514", message: refusal });
    // 상품과 옵션의 공급처가 모두 비면 SKU와 상관없이 준비되지 않는다.
    await write(s.owner, () => pg.setup.query("UPDATE products SET default_supplier_id=NULL WHERE id=$1", [product]));
    expect(await count()).toMatchObject({ readyProductCount: 0 });
  });
});
