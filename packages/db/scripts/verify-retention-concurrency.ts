import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import pg from "pg";
import { linkedOption } from "./order-link-fixture.ts";

const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/);
assert(parsed.searchParams.get("host")?.startsWith("/tmp/sellerorder-t27726-"));
const control = new pg.Client({ connectionString: url });
const left = new pg.Client({ connectionString: url });
const right = new pg.Client({ connectionString: url });
const user = randomUUID(), seller = randomUUID(), source = randomUUID();
const fixture = randomUUID();
let checks = 0;
async function begin(client: pg.Client, role: string) {
  await client.query(`BEGIN; SET LOCAL ROLE sellerorder_${role}`);
  await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [seller, user]);
}
async function blockedOnLock(pid: number) {
  for (let count = 0; count < 200; count++) {
    if ((await control.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting", [pid])).rows[0].waiting) return;
    await setTimeout(10);
  }
  assert.fail("다른 세션의 실제 lock 대기를 확인하지 못했습니다.");
}
async function intake(created: string) {
  const target = randomUUID();
  await control.query("BEGIN");
  await control.query("INSERT INTO intakes(id,seller_id,sales_source_id,intake_method,received_at,created_at,state) VALUES($1,$2,$3,'paste',$4,$4,'접수됨')", [target, seller, source, created]);
  await control.query("UPDATE intakes SET state='확인필요',version=1 WHERE id=$1", [target]);
  await control.query("INSERT INTO state_events(seller_id,domain,intake_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version) VALUES($1,'intake',$2,'TRN-INT-01','접수됨','확인필요','system',$3,'합성 경합',$2,1)", [seller, target, created]);
  await control.query("COMMIT");
  return target;
}
async function rejected(code: string, promise: Promise<unknown>) {
  await assert.rejects(promise, (error: unknown) => (error as { code: string }).code === code);
}
try {
  await Promise.all([control.connect(), left.connect(), right.connect()]);
  const engine = (await control.query("SELECT current_setting('server_version') version,current_setting('listen_addresses') listener")).rows[0];
  assert.match(engine.version, /^17\./); assert.equal(engine.listener, "");
  await control.query("BEGIN");
  await control.query("INSERT INTO users(id,auth_subject,display_name) VALUES($1,$2,'경합 합성')", [user, fixture]);
  await control.query("INSERT INTO user_consent_events(user_id,sequence,consent_kind,policy_version,action,occurred_at) SELECT $1,n,kind,'합성',action,clock_timestamp() FROM (VALUES(1,'terms','agree'),(2,'privacy_processing','agree'),(3,'feature_news','decline')) x(n,kind,action)", [user]);
  await control.query("INSERT INTO sellers(id,owner_user_id,name,registered_at) VALUES($1,$2,'경합 합성',clock_timestamp())", [seller, user]);
  await control.query("UPDATE users SET signup_completed_at=clock_timestamp() WHERE id=$1", [user]);
  await control.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'manual','경합 합성')", [source, seller]);
  await control.query("COMMIT");
  const pid = (await right.query("SELECT pg_backend_pid() pid")).rows[0].pid as number;

  const expired = await intake("2020-01-01T01:00:00Z");
  await begin(left, "cleanup"); await begin(right, "cleanup");
  const first = (await left.query("SELECT so_discard_intake($1,'auto') id", [expired])).rows[0].id;
  const competing = right.query("SELECT so_discard_intake($1,'auto') id", [expired]);
  await blockedOnLock(pid);
  await left.query("COMMIT");
  assert.equal((await competing).rows[0].id, first);
  await right.query("COMMIT");
  assert.equal((await control.query("SELECT count(*)::integer n FROM state_events WHERE intake_id=$1 AND transition_id='TRN-INT-10'", [expired])).rows[0].n, 1);
  assert.equal((await control.query("SELECT count(*)::integer n FROM outbox_events WHERE event_id=$1", [first])).rows[0].n, 1);
  process.stdout.write(`통과 ${++checks} 동시 폐기: 실제 lock 대기·최초 event/outbox 하나·같은 identity\n`);

  const future = await intake(new Date().toISOString());
  await begin(left, "app"); await begin(right, "cleanup");
  await left.query("UPDATE intakes SET state='결제대기',version=version+1,seller_confirmed_at=clock_timestamp(),payment_due_at=clock_timestamp()+interval '48 hours' WHERE id=$1", [future]);
  await left.query("INSERT INTO state_events(seller_id,domain,intake_id,transition_id,from_state,to_state,actor_type,actor_id,occurred_at,policy_revision,correlation_id,aggregate_version) VALUES($1,'intake',$2,'TRN-INT-02','확인필요','결제대기','owner',$3,clock_timestamp(),'합성 경합',$2,2)", [seller, future, user]);
  const losing = rejected("23514", right.query("SELECT so_discard_intake($1,'auto')", [future]));
  await blockedOnLock(pid); await left.query("COMMIT"); await losing; await right.query("ROLLBACK");
  assert.equal((await control.query("SELECT state FROM intakes WHERE id=$1", [future])).rows[0].state, "결제대기");
  process.stdout.write(`통과 ${++checks} 기한 전 확인이 잠금 선점: 대기하던 자동 폐기가 현재 상태를 재검사\n`);

  const crossingCreated = (await control.query("SELECT clock_timestamp()-interval '168 hours'+interval '500 milliseconds' t")).rows[0].t as Date;
  const crossing = await intake(crossingCreated.toISOString());
  await begin(left, "owner"); await begin(right, "cleanup");
  await left.query("SELECT id FROM intakes WHERE id=$1 FOR UPDATE", [crossing]);
  const afterDeadline = right.query("SELECT so_discard_intake($1,'auto') id", [crossing]);
  await blockedOnLock(pid); await control.query("SELECT pg_sleep(0.6)"); await left.query("COMMIT");
  await afterDeadline; await right.query("COMMIT");
  const clocks = (await control.query("SELECT discarded_at=auto_discard_due_at same,discarded_at<clock_timestamp() past FROM intakes WHERE id=$1", [crossing])).rows[0];
  assert.equal(clocks.same, true); assert.equal(clocks.past, true);
  process.stdout.write(`통과 ${++checks} 기한 전 시작 transaction이 잠금 후 정각을 넘기면 fresh DB 시각으로 폐기\n`);

  const order = randomUUID(), item = randomUUID(), run = randomUUID(), claim = randomUUID();
  await control.query("SELECT set_config('app.seller_id',$1,false)", [seller]);
  await control.query("BEGIN");
  await control.query("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at) VALUES($1,$2,$3,$1::uuid::text,'manual','2020-01-01T00:00:00Z')", [order, seller, source]);
  const link = await linkedOption(control, seller, source);
  await control.query("INSERT INTO order_items(id,seller_id,order_id,sales_source_id,sale_option_id,listing_id,mapping_rule_id,external_order_item_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$1::uuid::text,1,'listing','감귤','합성','SYNTHETIC','SALE','2020-01-01T00:00:00Z')", [item, seller, order, source, link.sale_option_id, link.listing_id, link.mapping_rule_id]);
  await control.query("INSERT INTO order_recipients(seller_id,order_item_id,encrypted_name,privacy_state) VALUES($1,$2,decode('00','hex'),'보관')", [seller, item]);
  await control.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,option_snapshot,components_snapshot,state) VALUES($1,$2,$3,'primary','{}','[]','신규')", [run, seller, item]);
  await control.query("UPDATE fulfillment_runs SET state='발주보류',version=1 WHERE id=$1", [run]);
  await control.query("INSERT INTO state_events(seller_id,domain,fulfillment_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version) VALUES($1,'fulfillment',$2,'TRN-ORD-04','신규','발주보류','system','2020-01-01T00:00:00Z','합성 경합',$2,1)", [seller, run]);
  await control.query("UPDATE fulfillment_runs SET state='이행중단',version=2,stopped_at='2020-01-01T00:00:00Z' WHERE id=$1", [run]);
  await control.query("INSERT INTO state_events(seller_id,domain,fulfillment_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version,terminal_time_source) VALUES($1,'fulfillment',$2,'TRN-ORD-07','발주보류','이행중단','system','2020-01-01T00:00:00Z','합성 경합',$2,2,'channel')", [seller, run]);
  await control.query("COMMIT");
  await begin(left, "app"); await begin(right, "cleanup");
  await left.query("INSERT INTO claims(id,seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,return_state) VALUES($1,$2,$3,$4,$1::uuid::text,'manual','return','SYNTHETIC',clock_timestamp(),'접수감지')", [claim, seller, item, source]);
  const masking = rejected("23514", right.query("SELECT so_purge_pii('order_item',$1)", [item]));
  await blockedOnLock(pid); await left.query("COMMIT"); await masking; await right.query("ROLLBACK");
  const protectedPii = (await control.query("SELECT r.encrypted_name IS NOT NULL present,i.retention_base_at IS NULL paused FROM order_recipients r JOIN order_items i ON i.id=r.order_item_id WHERE i.id=$1", [item])).rows[0];
  assert.equal(protectedPii.present, true); assert.equal(protectedPii.paused, true);
  process.stdout.write(`통과 ${++checks} claim 생성과 가림 경합: 같은 부모 lock·열린 claim 재검사·PII 보존\n`);
  await control.query("BEGIN");
  await control.query("UPDATE claims SET return_state='고객철회됨',version=1,closed_at='2020-01-03T00:00:00Z' WHERE id=$1", [claim]);
  await control.query("INSERT INTO state_events(seller_id,domain,claim_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version) VALUES($1,'return',$2,'TRN-RET-15','접수감지','고객철회됨','system','2020-01-03T00:00:00Z','합성 경합',$2,1)", [seller, claim]);
  await control.query("COMMIT");
  assert.equal((await control.query("SELECT retention_base_at t FROM order_items WHERE id=$1", [item])).rows[0].t.toISOString(), "2020-02-02T00:00:00.000Z");
  await begin(right, "cleanup");
  await right.query("SELECT so_purge_pii('order_item',$1)", [item]); await right.query("COMMIT");
  process.stdout.write(`통과 ${++checks} 최종 claim 종결 사건+720시간 재산정·지연 가림의 5년 기준 불변\n`);
  process.stdout.write(`경합 ${checks}개 그룹 통과. 전용 격리 DB에만 합성 자료가 남으며 클러스터 폐기로 정리합니다.\n`);
} finally {
  await Promise.allSettled([left.query("ROLLBACK"), right.query("ROLLBACK")]);
  await Promise.allSettled([control.end(), left.end(), right.end()]);
}
