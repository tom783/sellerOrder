import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

// 격리 DB 안에서만 합성 fixture를 commit하고 실제 별도 로그인/두 세션으로 검사한다.
const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/);
assert(parsed.searchParams.get("host")?.startsWith("/tmp/"));
const db = new pg.Client({ connectionString: url });
const suffix = randomUUID().replaceAll("-", "");
const cleanupName = `g09_cleanup_${suffix}`, appName = `g09_app_${suffix}`;
const clients: pg.Client[] = [];
const id = randomUUID;
const now = new Date(Date.now() - 1000), old = new Date("2018-12-01T01:00:00Z");
let rolesCreated = false;
async function insert(table: string, values: Record<string, unknown>) {
  const keys = Object.keys(values);
  return (await db.query(`INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map((_, n) => `$${n + 1}`).join(",")}) RETURNING id`, Object.values(values))).rows[0].id as string;
}
async function scalar(sql: string, values: unknown[] = []) { return (await db.query(sql, values)).rows[0].v; }
async function failed(client: pg.Client, sql: string, values: unknown[] = [], code = "42501", pattern?: RegExp) {
  try { await client.query(sql, values); }
  catch (error) { assert.equal((error as { code: string }).code, code, (error as Error).message); if (pattern) assert.match((error as Error).message, pattern); return; }
  throw new Error(`SQLSTATE ${code} 거부가 필요합니다.`);
}
async function asLogin(user: string, role: string) {
  // authority가 빈 Unix DSN은 URL.username 대입을 무시한다. pg가 우선 읽는 query user로 고정한다.
  const loginUrl = new URL(url!); loginUrl.searchParams.set("user", user);
  const c = new pg.Client({ connectionString: loginUrl.toString() }); await c.connect(); clients.push(c);
  assert.equal((await c.query("SELECT session_user name")).rows[0].name, user);
  const identity = (await c.query(`SELECT current_user name,r.rolsuper,r.rolbypassrls,r.rolinherit,r.rolcreaterole,r.rolcreatedb,
    ARRAY(SELECT parent.rolname::text FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid WHERE m.member=r.oid ORDER BY parent.rolname) memberships
    FROM pg_roles r WHERE r.rolname=session_user`)).rows[0];
  assert.deepEqual(identity, { name: user, rolsuper: false, rolbypassrls: false, rolinherit: false, rolcreaterole: false, rolcreatedb: false, memberships: [role] });
  await c.query(`SET ROLE ${role}`); return c;
}
try {
  await db.connect();
  const engine = (await db.query("SELECT current_setting('server_version') version,current_setting('listen_addresses') listener")).rows[0];
  assert.match(engine.version, /^17\./); assert.equal(engine.listener, "");
  await db.query(`CREATE ROLE ${cleanupName} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB`);
  await db.query(`CREATE ROLE ${appName} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB`);
  rolesCreated = true;
  await db.query(`GRANT sellerorder_cleanup TO ${cleanupName}; GRANT sellerorder_app TO ${appName}`);
  await db.query("BEGIN");
  const user = await insert("users", { auth_subject: id(), display_name: "G09 세션 합성" });
  for (const [n, kind] of ["terms", "privacy_processing", "feature_news"].entries()) await insert("user_consent_events", { user_id: user, sequence: n + 1, consent_kind: kind, policy_version: "G09", action: n === 2 ? "decline" : "agree", occurred_at: now });
  const seller = await insert("sellers", { owner_user_id: user, name: "G09 세션 합성", registered_at: now });
  await db.query("UPDATE users SET signup_completed_at=$1 WHERE id=$2", [now, user]);
  await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [seller, user]);
  const source = await insert("sales_sources", { seller_id: seller, kind: "toss", label: "합성" });
  const connection = await insert("channel_connections", { seller_id: seller, sales_source_id: source, provider: "toss", external_account_id: id(), credential_generation: 1, state: "미연결" });
  const setting = await insert("connection_collection_settings", { seller_id: seller, connection_id: connection });
  await db.query("SELECT so_write_schedule_settings(NULL,0,'09:00','18:00',false,ARRAY['14:00','09:00'])");
  const common = await scalar("SELECT id v FROM schedule_settings WHERE seller_id=$1", [seller]);
  async function intake(at: Date, payment = false) {
    const i = await insert("intakes", { seller_id: seller, sales_source_id: source, intake_method: "paste", received_at: at, created_at: at, state: "접수됨", ...(payment ? { seller_confirmed_at: at, payment_due_at: new Date(at.getTime() + 86400000) } : {}) });
    await db.query("UPDATE intakes SET state=$1,version=1 WHERE id=$2", [payment ? "결제대기" : "확인필요", i]);
    await insert("state_events", { seller_id: seller, domain: "intake", intake_id: i, transition_id: payment ? "TRN-INT-07" : "TRN-INT-01", from_state: "접수됨", to_state: payment ? "결제대기" : "확인필요", aggregate_version: 1, actor_type: "system", occurred_at: at, policy_revision: "G09", correlation_id: id() });
    return i;
  }
  const pending = await intake(now), expired = await intake(old), payment = await intake(old, true);
  const job = await insert("jobs", { seller_id: seller, connection_id: connection, kind: "order.collect", read_write: "read", method: "api", execution_location: "server", scheduled_at: now, available_at: now, idempotency_key: id(), policy_revision: "G09", input_revision: 0, state: "예약됨" });
  await insert("job_input_snapshots", { seller_id: seller, job_id: job, kind: "order.collect", input_revision: 0, policy_revision: "G09", initial_scheduled_at: now, read_deadline_at: new Date(now.getTime() + 1800000), enqueue_cause: "scheduled", query_start: old, query_end: now, status_policy_revision: "G09" });
  await db.query("COMMIT");
  const cleanup = await asLogin(cleanupName, "sellerorder_cleanup");
  await cleanup.query("SELECT set_config('app.seller_id',$1,false),set_config('app.user_id',$2,false),set_config('app.role','owner',false)", [seller, user]);
  for (const sql of ["SET ROLE sellerorder_app", "SET ROLE sellerorder_owner", "SELECT set_config('role','sellerorder_app',false)", "SET SESSION AUTHORIZATION sellerorder_owner"]) await failed(cleanup, sql);
  await failed(cleanup, "SELECT so_discard_intake($1,'manual')", [pending]);
  await failed(cleanup, "SELECT so_discard_intake_manual($1)", [pending]);
  await failed(cleanup, "SELECT so_discard_intake_owner($1,'manual')", [pending]);
  assert.equal(await scalar("SELECT state v FROM intakes WHERE id=$1", [pending]), "확인필요");
  await cleanup.query("SELECT so_discard_intake($1,'auto')", [expired]);
  await cleanup.query("SELECT so_discard_intake($1,'payment')", [payment]);
  await failed(cleanup, "SELECT so_discard_intake($1,'manual')", [expired]);
  assert.equal(await scalar("SELECT discard_reason v FROM intakes WHERE id=$1", [expired]), "TRN-INT-10");
  assert.equal(await scalar("SELECT discard_reason v FROM intakes WHERE id=$1", [payment]), "TRN-INT-06");
  process.stdout.write("통과 실제 cleanup 전용 non-superuser/NOINHERIT 로그인: GUC·SET ROLE·세션 권한·owner dispatcher/manual 경계, 정상 auto/payment\n");
  const first = await asLogin(appName, "sellerorder_app"), second = await asLogin(appName, "sellerorder_app");
  for (const c of [first, second]) await c.query("SELECT set_config('app.seller_id',$1,false),set_config('app.user_id',$2,false)", [seller, user]);
  const manual = (await first.query("SELECT so_discard_intake_manual($1) v", [pending])).rows[0].v;
  assert.equal((await first.query("SELECT so_discard_intake_manual($1) v", [pending])).rows[0].v, manual);
  assert.equal(await scalar("SELECT count(*) v FROM state_events WHERE intake_id=$1 AND transition_id='TRN-INT-05'", [pending]), "1");
  process.stdout.write("통과 실제 app 로그인 수동 owner 폐기/재요청 사건1개\n");
  await failed(first, "INSERT INTO job_input_statuses(seller_id,job_id,input_revision,position,status) VALUES($1,$2,0,1,'합성')", [seller, job], "23514", /enqueue transaction/);
  process.stdout.write("통과 commit 이후 입력 child 추가 차단(실제 두 transaction)\n");
  async function revisions() {
    return [await scalar("SELECT mutation_revision v FROM schedule_settings WHERE id=$1", [common]), await scalar("SELECT mutation_revision v FROM channel_connections WHERE id=$1", [connection])];
  }
  async function snapshot() {
    return (await db.query("SELECT row_to_json(s) common,(SELECT json_agg(d ORDER BY position) FROM schedule_default_slots d WHERE d.settings_id=s.id) slots,(SELECT row_to_json(c) FROM connection_collection_settings c WHERE c.id=$2) connection,(SELECT mutation_revision FROM channel_connections WHERE id=$3) connection_revision FROM schedule_settings s WHERE s.id=$1", [common, setting, connection])).rows[0];
  }
  const before = await snapshot(), [commonRev, connRev] = await revisions();
  await first.query("BEGIN");
  await first.query("SELECT so_write_schedule_settings($1,$2,'10:00','19:00',false,ARRAY['10:00','15:00','17:00'])", [common, commonRev]);
  await failed(first, "SELECT so_assert_mutation_revisions(ARRAY['channel_connections'],ARRAY[$1::uuid],ARRAY[$2::bigint])", [connection, String(BigInt(connRev) + 1n)], "40001");
  await first.query("ROLLBACK"); assert.deepEqual(await snapshot(), before);
  await first.query("BEGIN");
  await first.query("UPDATE connection_collection_settings SET optional_collection_enabled=true,optional_collection_minutes=30 WHERE id=$1", [setting]);
  await failed(first, "SELECT so_write_schedule_settings($1,$2,'10:00','19:00',false,ARRAY['10:00'])", [common, String(BigInt(commonRev) + 1n)], "40001");
  await first.query("ROLLBACK"); assert.deepEqual(await snapshot(), before);
  process.stdout.write("통과 공통/포함 연결 어느 CAS 충돌이든 슬롯·창·설정·모든 판 전체 rollback(HTTP412 증거와 구분)\n");
  await first.query("BEGIN");
  await first.query("SELECT so_assert_mutation_revisions(ARRAY['channel_connections','schedule_settings'],ARRAY[$1::uuid,$2::uuid],ARRAY[$3::bigint,$4::bigint])", [connection, common, connRev, commonRev]);
  await second.query("BEGIN");
  const pid = (await second.query("SELECT pg_backend_pid() pid")).rows[0].pid;
  const pendingCAS = second.query("SELECT so_assert_mutation_revisions(ARRAY['schedule_settings','channel_connections'],ARRAY[$1::uuid,$2::uuid],ARRAY[$3::bigint,$4::bigint])", [common, connection, commonRev, connRev]).then(() => ({ error: undefined }), (error: unknown) => ({ error }));
  let waiting = false;
  for (let n = 0; n < 100; n++) {
    if (await scalar("SELECT wait_event_type v FROM pg_stat_activity WHERE pid=$1", [pid]) === "Lock") { waiting = true; break; }
    await db.query("SELECT pg_sleep(0.01)");
  }
  assert(waiting, "두 세션 실제 root 잠금 대기 필요");
  const changed = (await first.query("SELECT so_write_schedule_settings($1,$2,'10:00','19:00',false,ARRAY['17:00','10:00','15:00']) v", [common, commonRev])).rows[0].v;
  assert.equal(BigInt(changed), BigInt(commonRev) + 1n);
  await first.query("UPDATE connection_collection_settings SET optional_collection_enabled=true,optional_collection_minutes=30 WHERE id=$1", [setting]);
  await first.query("COMMIT");
  const conflict = await pendingCAS; assert.equal((conflict.error as { code: string }).code, "40001");
  await second.query("ROLLBACK");
  assert.equal((await revisions())[0], changed);
  process.stdout.write("통과 두 실제 app 세션의 반대 순서 root 목록 정렬 잠금·대기 후 stale CAS·공통 정확히1회\n");
  const [latestCommon, latestConn] = await revisions();
  await first.query("BEGIN");
  await first.query("SELECT so_assert_mutation_revisions(ARRAY['channel_connections','schedule_settings'],ARRAY[$1::uuid,$2::uuid],ARRAY[$3::bigint,$4::bigint])", [connection, common, latestConn, latestCommon]);
  assert.equal((await first.query("SELECT so_write_schedule_settings($1,$2,'10:00','19:00',false,ARRAY['17:00','10:00','15:00']) v", [common, latestCommon])).rows[0].v, latestCommon);
  await first.query("UPDATE connection_collection_settings SET optional_collection_minutes=45 WHERE id=$1", [setting]);
  await first.query("COMMIT");
  assert.equal((await revisions())[0], latestCommon); assert(BigInt((await revisions())[1]) > BigInt(latestConn));
  process.stdout.write("통과 동일 공통 배열+연결 행만 변경: 공통 무증분·해당 연결만 증분\n");
} finally {
  for (const c of clients) { await c.query("ROLLBACK").catch(() => undefined); await c.end(); }
  await db.query("ROLLBACK").catch(() => undefined);
  if (rolesCreated) await db.query(`DROP ROLE ${cleanupName}; DROP ROLE ${appName}`);
  await db.end();
}
