import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/);
assert(parsed.searchParams.get("host")?.startsWith("/tmp/sellerorder-t27726-"));
const db = new pg.Client({ connectionString: url });
try {
  await db.connect();
  assert.match((await db.query("SHOW server_version")).rows[0].server_version, /^17\./);
  await db.query("BEGIN");
  const user = randomUUID(), seller = randomUUID(), source = randomUUID();
  await db.query("INSERT INTO users(id,auth_subject,display_name) VALUES($1,$1::uuid::text,'계획 합성')", [user]);
  await db.query("INSERT INTO user_consent_events(user_id,sequence,consent_kind,policy_version,action,occurred_at) SELECT $1,n,kind,'합성',action,clock_timestamp() FROM (VALUES(1,'terms','agree'),(2,'privacy_processing','agree'),(3,'feature_news','decline')) x(n,kind,action)", [user]);
  await db.query("INSERT INTO sellers(id,owner_user_id,name,registered_at) VALUES($1,$2,'계획 합성',clock_timestamp())", [seller, user]);
  await db.query("UPDATE users SET signup_completed_at=clock_timestamp() WHERE id=$1", [user]);
  await db.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'manual','계획 합성')", [source, seller]);
  await db.query("INSERT INTO intakes(seller_id,sales_source_id,intake_method,received_at,created_at,state) SELECT $1,$2,'paste','2018-01-01T00:00Z','2018-01-01T00:00Z'::timestamptz+n*interval '1 hour','접수됨' FROM generate_series(1,6000) n", [seller, source]);
  await db.query("WITH changed AS (UPDATE intakes SET state='확인필요',version=1 WHERE id IN (SELECT id FROM intakes WHERE seller_id=$1 ORDER BY id LIMIT 600) RETURNING *) INSERT INTO state_events(seller_id,domain,intake_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version) SELECT seller_id,'intake',id,'TRN-INT-01','접수됨','확인필요','system',created_at,'합성 계획',id,1 FROM changed", [seller]);
  await db.query("SELECT set_config('app.seller_id',$1,true)", [seller]);
  const targets = (await db.query("SELECT id FROM intakes WHERE seller_id=$1 AND state='확인필요' ORDER BY id LIMIT 300", [seller])).rows;
  for (const target of targets) await db.query("SELECT so_discard_intake($1,'auto')", [target.id]);
  await db.query("SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED; ANALYZE intakes");
  await db.query("SET LOCAL ROLE sellerorder_cleanup");
  const fresh = (await db.query("SELECT clock_timestamp() instant")).rows[0].instant;
  for (const [kind, due, condition] of [
    ["auto", "auto_discard_due_at", "state='확인필요' AND seller_confirmed_at IS NULL"],
    ["pii", "pii_purge_due_at", "pii_purged_at IS NULL AND pii_purge_due_at IS NOT NULL"],
    ["record-gated", "record_purge_due_at", "record_purge_due_at IS NOT NULL"],
  ] as const) {
    const plan = (await db.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT id,${due} FROM intakes WHERE seller_id=$1 AND ${condition} AND ${due}<=$2 ORDER BY ${due},id LIMIT 50`, [seller, fresh])).rows[0]["QUERY PLAN"];
    const text = JSON.stringify(plan);
    assert(text.includes("q21_"), `${kind}: 후보 색인 사용 필요`);
    process.stdout.write(`${kind} 합성6000/대상300/제한50: ${text}\n`);
  }
  await db.query("RESET ROLE; ROLLBACK");
  process.stdout.write("Q21 실제 tenant 후보 조회 3종의 자연 실행계획·BUFFERS 확인, 합성 자료 rollback. 운영 부하/지연 보장 아님.\n");
} finally { await db.end(); }
