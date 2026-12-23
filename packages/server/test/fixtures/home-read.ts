import { randomUUID } from "node:crypto";
import type { fixture } from "../pg-fixture.ts";
import { insert } from "../../../db/scripts/g11-fixture.ts";

type Pg = Awaited<ReturnType<typeof fixture>>;
type Owner = Awaited<ReturnType<Pg["owner"]>>;
/** Reuse the approved DB snapshot suite's two skip events and deferred evidence guard. */
export async function seedCollectionDelay(pg: Pg, owner: Owner, operation: "order.collect" | "claim.read") {
  const db = pg.setup;
  await db.query("BEGIN");
  try {
    await db.query("SET LOCAL ROLE sellerorder_owner");
    await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    const skipped: { job: string; event: string }[] = [];
    for (let n = 0; n < 2; n++) {
      const { deadline, scheduled } = (await db.query("SELECT transaction_timestamp() - interval '1 minute' AS deadline, transaction_timestamp() - interval '31 minutes' AS scheduled")).rows[0];
      const job = await insert(db, "jobs", { seller_id: owner.sellerId, kind: operation, read_write: "read", method: "api", execution_location: "server", connection_id: owner.channelId, scheduled_at: scheduled, available_at: scheduled, idempotency_key: randomUUID(), policy_revision: "홈 합성", state: "예약됨", input_revision: 0 });
      await insert(db, "job_input_snapshots", { seller_id: owner.sellerId, job_id: job, kind: operation, input_revision: 0, policy_revision: "홈 합성", initial_scheduled_at: scheduled, read_deadline_at: deadline, enqueue_cause: "scheduled", query_start: new Date(scheduled.getTime() - 3_600_000), query_end: scheduled, ...(operation === "order.collect" ? { status_policy_revision: "홈 합성" } : { query_scope: "accountWindow" }) });
      const changed = (await db.query("UPDATE jobs SET state='건너뜀',version=version+1 WHERE id=$1 RETURNING version", [job])).rows[0];
      const event = (await db.query("INSERT INTO state_events(seller_id,domain,job_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id,reason_code) VALUES($1,'job',$2,'TRN-JOB-20','예약됨','건너뜀',$3,'system',transaction_timestamp(),'홈 합성',$4,'read_deadline_passed') RETURNING id", [owner.sellerId, job, changed.version, randomUUID()])).rows[0].id as string;
      skipped.push({ job, event });
    }
    const exception = await insert(db, "exceptions", { seller_id: owner.sellerId, kind: "collection_delayed", cause_domain: "connection", cause_id: owner.channelId, category: "연결·실행기", read_operation_kind: operation, immediate_action: false, state: "열림" });
    for (const skip of skipped) await insert(db, "exception_job_evidence", { seller_id: owner.sellerId, exception_id: exception, job_id: skip.job, state_event_id: skip.event, role: "opening_skip" });
    await db.query("COMMIT");
  } catch (error) { await db.query("ROLLBACK"); throw error; }
}

/** Existing TRN-CON state/event pairs; no trigger or state guard is bypassed. */
export async function advanceHomeConnection(pg: Pg, owner: Owner, from: string, to: string, transition: string) {
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    const row = (await pg.setup.query("UPDATE channel_connections SET state=$1,version=version+1 WHERE id=$2 AND state=$3 RETURNING version", [to, owner.channelId, from])).rows[0];
    if (!row) throw new Error("합성 연결의 현재 전이 출발점 불일치");
    await pg.setup.query("INSERT INTO state_events(seller_id,domain,connection_id,transition_id,from_state,to_state,actor_type,actor_id,occurred_at,policy_revision,correlation_id,aggregate_version) VALUES($1,'connection',$2,$3,$4,$5,$6,$7,transaction_timestamp(),'r7-draft-2026-12-12',$8,$9)", [owner.sellerId, owner.channelId, transition, from, to, transition === "TRN-CON-01" ? "owner" : "system", transition === "TRN-CON-01" ? owner.userId : null, randomUUID(), row.version]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}
