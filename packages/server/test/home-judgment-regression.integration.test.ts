import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { OwnerSessions, ownerCredential } from "../src/auth.ts";
import { ReadSourceRepository } from "../src/read-source.ts";
import { HomeReadRepository } from "../src/read-home.ts";
import { inTenant } from "../src/transaction.ts";
import { ReadProvider } from "../src/read-provider.ts";
import { fixture } from "./pg-fixture.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { seedReadProvider } from "./fixtures/read-provider.ts";

let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
beforeAll(async () => { pg = await fixture(); http = await readProviderHttp(pg); });
afterAll(async () => { await http?.close(); await pg?.close(); });

it("종료 이행, 여러 대상, 은퇴 옵션과 미룸 순위를 실제 판정·저장·HTTP에서 지킨다", async () => {
  const owner = await pg.owner("판정 회귀 판매자"), data = await seedReadProvider(pg, owner, 3);
  const order = randomUUID(), items: string[] = Array.from({ length: 5 }, () => randomUUID());
  const ended = randomUUID(), endedOnly = randomUUID(), multi = randomUUID(), deferred = randomUUID(), retired = randomUUID();
  await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
  try {
    await pg.setup.query("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at) VALUES($1,$2,$3,'회귀','manual',now())", [order, owner.sellerId, data.sourceId]);
    for (const [index, id] of items.entries()) {
      const option = data.optionIds[index === 2 ? 2 : index === 1 ? 1 : 0]!;
      await pg.setup.query("INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) VALUES($1::uuid,$2,$3,$4,$1::text,$5,1,'합성','옵션','합성','SALE',now())", [id, owner.sellerId, order, data.sourceId, option]);
    }
    await pg.setup.query("UPDATE sale_options SET retired_at=now() WHERE id=$1", [data.optionIds[2]]);
    await pg.setup.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,option_snapshot,components_snapshot,state,ended_at) VALUES($1,$2,$3,'primary','{}','[]','공급사불가',now()-interval '1 minute')", [ended, owner.sellerId, items[0]]);
    await pg.setup.query("INSERT INTO fulfillment_runs(seller_id,order_item_id,kind,option_snapshot,components_snapshot,state,ended_at) VALUES($1,$2,'primary','{}','[]','송장오류',now()-interval '1 minute')", [owner.sellerId, items[4]]);
    for (const item of items.slice(0, 2)) await pg.setup.query("INSERT INTO fulfillment_runs(seller_id,order_item_id,kind,option_snapshot,components_snapshot,state) VALUES($1,$2,'primary','{}','[]','송장오류')", [owner.sellerId, item]);
    await pg.setup.query("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state,due_at) VALUES($1,$2,'synthetic','fulfillment',$3,'송장',false,'담당중',now()+interval '1 hour'),($4,$2,'template_required_missing','order_item',$5,'발주',false,'미룸',now()-interval '1 hour'),($6,$2,'template_required_missing','order_item',$7,'발주',false,'열림',now())", [multi, owner.sellerId, ended, deferred, items[3], retired, items[2]]);
    await pg.setup.query("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state) VALUES($1,$2,'synthetic','order_item',$3,'송장',false,'열림')", [endedOnly, owner.sellerId, items[4]]);
    for (const item of items.slice(0, 2)) await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) VALUES($1,$2,$3)", [owner.sellerId, multi, item]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  await pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
    const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(new Request("https://seller.invalid", { headers: { cookie: `so_session=${owner.token}` } })));
    await inTenant(tx, principal.sellerId, principal.actor, async context => {
      const facts = await new ReadSourceRepository().load(context), home = await new HomeReadRepository().load(context, facts);
      expect(home.tasks.filter(t => t.exceptions.includes(multi)).map(t => [t.target, t.action]).sort()).toEqual(items.slice(0, 2).map(id => [id, "tracking_input"]).sort());
      expect(home.tasks.some(t => t.exceptions.includes(retired))).toBe(false);
      expect(home.gaps.some(g => g.exceptionId === retired)).toBe(true);
      expect(home.tasks.some(t => t.exceptions.includes(endedOnly))).toBe(false);
      expect(home.gaps.some(g => g.exceptionId === endedOnly)).toBe(true);
    });
  });
  const response = await http.get("/home/tasks?limit=100", owner.token);
  expect(response.status, await response.clone().text()).toBe(200);
  const result = await response.json();
  const multiRows = result.items.filter((row: { target: { id: string } }) => items.slice(0, 2).includes(row.target.id));
  expect(multiRows).toHaveLength(2);
  expect(multiRows.map((row: { affectedCount: number }) => row.affectedCount)).toEqual([2, 2]);
  expect(multiRows.map((row: { state: string }) => row.state)).toEqual(["담당중", "담당중"]);
  expect(result.items.map((row: { state: string }) => row.state)).toEqual(["담당중", "담당중", "미룸"]);
  const reads = new ReadProvider(), load = vi.spyOn(reads.home, "load");
  const countedHttp = await readProviderHttp(pg, reads);
  try {
    const summary = await countedHttp.get("/home/summary", owner.token);
    expect(summary.status, await summary.clone().text()).toBe(200);
    expect(load).toHaveBeenCalledTimes(1);
  } finally { await countedHttp.close(); }
});
