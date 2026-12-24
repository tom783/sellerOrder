import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "kysely";
import { fixture } from "./pg-fixture.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { StateChanges } from "../src/state-changes.ts";
import { TenantTransactions, type TenantContext } from "../src/transaction.ts";
import { Commands } from "../src/commands.ts";

let pg: Awaited<ReturnType<typeof fixture>>;
let owner: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
let other: typeof owner;
const changes = new StateChanges();
const input = (targetId: string, transitionId: string, expectedRevision: string) => ({
  targetId, transitionId, expectedRevision, policyRevision: "r7", correlationId: randomUUID(), outbox: [],
});

beforeAll(async () => { pg = await fixture(); owner = await pg.owner("시스템 전이 판매자"); other = await pg.owner("다른 판매자"); });
afterAll(async () => { await pg?.close(); });

async function batch() {
  const data = await seedReadProvider(pg, owner);
  const result = await seedTodayDispatch(pg, owner, data, { channel: "manual", mode: "automatic" });
  const run = (await pg.setup.query("SELECT fulfillment_id FROM po_lines WHERE batch_id=$1", [result.batch])).rows[0].fulfillment_id as string;
  return { ...result, run };
}

async function events(batchId: string) {
  return (await pg.setup.query("SELECT transition_id,actor_type,actor_id FROM state_events WHERE batch_id=$1 ORDER BY aggregate_version", [batchId])).rows;
}

async function confirmDelivery(context: TenantContext, id: string) {
  const attempt = (await sql<{ id: string }>`insert into delivery_attempts(seller_id,batch_id,channel,provider_app_ref,provider_event_id,confirmation_kind,confirmed_at)
    select seller_id,batch_id,'합성','합성',${randomUUID()},'webhook',occurred_at from state_events
    where seller_id=${owner.sellerId}::uuid and batch_id=${id}::uuid and transition_id='TRN-PO-06' returning id`.execute(context.tx)).rows[0]!;
  await sql`update purchase_orders b set delivered_at=e.occurred_at,delivery_attempt_id=${attempt.id}::uuid,delivery_evidence_event_id=e.id
    from state_events e where b.seller_id=${owner.sellerId}::uuid and b.id=${id}::uuid and e.seller_id=b.seller_id and e.batch_id=b.id and e.transition_id='TRN-PO-06'`.execute(context.tx);
}

describe("실제 PG17 시스템 전이 행위자", () => {
  it.each(["TRN-PO-06", "TRN-PO-07"])("스케줄러 시작 후 판매자 요청이 이어 처리한 %s도 system으로 남긴다", async terminal => {
    const { batch: id, run } = await batch();
    const tenants = new TenantTransactions(pg.db);
    await tenants.runSystem(owner.sellerId, async context => {
      expect((await sql<{ role: string; seller: string }>`select current_user as role, so_seller_id() seller`.execute(context.tx)).rows[0]).toEqual({ role: "sellerorder_app", seller: owner.sellerId });
      await changes.transition(context, input(run, "TRN-ORD-01", "0"));
      await changes.transition(context, input(id, "TRN-PO-01", "0"));
    });
    await tenants.run({ sellerId: owner.sellerId, actor: { type: "owner", id: owner.userId } }, async context => {
      await sql`update purchase_orders set frozen_at=clock_timestamp() where seller_id=${owner.sellerId}::uuid and id=${id}::uuid`.execute(context.tx);
      await changes.transitionAsSystem(context, input(id, "TRN-PO-03", "1"));
      if (terminal === "TRN-PO-06") await changes.transitionAsSystem(context, input(run, "TRN-ORD-08", "1"));
      await changes.transitionAsSystem(context, input(id, terminal, "2"));
      if (terminal === "TRN-PO-06") await confirmDelivery(context, id);
    });
    expect(await events(id)).toEqual(["TRN-PO-01", "TRN-PO-03", terminal].map(transition_id => ({ transition_id, actor_type: "system", actor_id: null })));
    if (terminal === "TRN-PO-06") {
      const same = await pg.setup.query("SELECT (SELECT transaction_id FROM state_events WHERE batch_id=$1 AND transition_id='TRN-PO-06')=(SELECT transaction_id FROM state_events WHERE fulfillment_id=$2 AND transition_id='TRN-ORD-08') same", [id, run]);
      expect(same.rows[0].same).toBe(true);
    }
  });

  it.each(["TRN-PO-06", "TRN-PO-07"])("판매자가 시작한 차수의 %s은 기본 요청 행위자를 유지한다", async terminal => {
    const { batch: id, run } = await batch();
    await new TenantTransactions(pg.db).run({ sellerId: owner.sellerId, actor: { type: "owner", id: owner.userId } }, async context => {
      await changes.transition(context, input(run, "TRN-ORD-01", "0"));
      await changes.transition(context, input(id, "TRN-PO-01", "0"));
      await sql`update purchase_orders set frozen_at=clock_timestamp() where seller_id=${owner.sellerId}::uuid and id=${id}::uuid`.execute(context.tx);
      await changes.transition(context, input(id, "TRN-PO-03", "1"));
      if (terminal === "TRN-PO-06") await changes.transition(context, input(run, "TRN-ORD-08", "1"));
      await changes.transition(context, input(id, terminal, "2"));
      if (terminal === "TRN-PO-06") await confirmDelivery(context, id);
    });
    expect(await events(id)).toEqual(["TRN-PO-01", "TRN-PO-03", terminal].map(transition_id => ({ transition_id, actor_type: "owner", actor_id: owner.userId })));
  });

  it("한 트랜잭션의 owner와 system 전이를 함께 커밋하고 오류에는 함께 되돌린다", async () => {
    for (const rollback of [false, true]) {
      const first = await batch(), second = await batch();
      const work = new TenantTransactions(pg.db).run({ sellerId: owner.sellerId, actor: { type: "owner", id: owner.userId } }, async context => {
        await changes.transition(context, input(first.batch, "TRN-PO-01", "0"));
        await changes.transitionAsSystem(context, input(second.batch, "TRN-PO-01", "0"));
        if (rollback) throw new Error("합성 롤백");
      });
      if (rollback) await expect(work).rejects.toThrow("합성 롤백"); else await work;
      expect(await events(first.batch)).toEqual(rollback ? [] : [{ transition_id: "TRN-PO-01", actor_type: "owner", actor_id: owner.userId }]);
      expect(await events(second.batch)).toEqual(rollback ? [] : [{ transition_id: "TRN-PO-01", actor_type: "system", actor_id: null }]);
      if (rollback) expect((await pg.setup.query("SELECT version FROM purchase_orders WHERE id=ANY($1::uuid[])", [[first.batch, second.batch]])).rows.map(row => row.version)).toEqual(["0", "0"]);
    }
  });

  it("시스템 작업도 다른 판매자 행에 접근하지 못한다", async () => {
    const { batch: id } = await batch();
    await expect(new TenantTransactions(pg.db).runSystem(other.sellerId, context => changes.transition(context, input(id, "TRN-PO-01", "0")))).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await events(id)).toEqual([]);
  });

  it("명시적 시스템 전이가 있어도 접수 기록은 인증된 owner이며 재생은 효과를 반복하지 않는다", async () => {
    const { batch: id } = await batch(), tenants = new TenantTransactions(pg.db), commands = new Commands();
    const key = randomUUID(); let executed = 0;
    const run = () => tenants.run({ sellerId: owner.sellerId, actor: { type: "owner", id: owner.userId } }, context => commands.execute(context,
      { operationId: "systemTransitionFixture", key, digest: "a".repeat(64) }, async () => {
        executed++; await changes.transitionAsSystem(context, input(id, "TRN-PO-01", "0"));
        return { httpStatus: 202, state: "accepted", resourceId: id, jobIds: [], errors: [] };
      }));
    expect((await run()).replayed).toBe(false); expect((await run()).replayed).toBe(true); expect(executed).toBe(1);
    expect((await pg.setup.query("SELECT actor_type,actor_id FROM command_receipts WHERE idempotency_key=$1", [key])).rows).toEqual([{ actor_type: "owner", actor_id: owner.userId }]);
    expect(await events(id)).toEqual([{ transition_id: "TRN-PO-01", actor_type: "system", actor_id: null }]);
  });
});
