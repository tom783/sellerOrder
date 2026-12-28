import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { setTimeout } from "node:timers/promises";
import pg from "pg";

const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/);
assert(parsed.searchParams.get("host")?.startsWith("/tmp/sellerorder-t27726-"));
const env = { ...process.env, DATABASE_URL: url };
const execute = promisify(execFile);
const db = new pg.Client({ connectionString: url });
const writer = new pg.Client({ connectionString: url });
const baseline = await mkdtemp(join(tmpdir(), "sellerorder-t27726-baseline-"));
const retentionOnly = await mkdtemp(join(tmpdir(), "sellerorder-t27726-through-retention-"));
const bad = process.argv.includes("--ambiguous");
const initial = "20261213133000_initial.sql", security = "20261213140000_snapshot_context_and_function_defaults.sql";
const id = randomUUID;
async function command(binary: string, args: string[]) {
  const result = await execute(binary, args, { env, maxBuffer: 4 * 1024 * 1024 });
  process.stdout.write(result.stdout);
}
async function insert(table: string, values: Record<string, unknown>) {
  const keys = Object.keys(values);
  return (await db.query(`INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map((_, n) => `$${n + 1}`).join(",")}) RETURNING id`, Object.values(values))).rows[0].id as string;
}
try {
  await db.connect();
  assert.equal((await db.query("SELECT count(*)::integer n FROM pg_tables WHERE schemaname='public' AND tablename<>'schema_migrations'")).rows[0].n, 0);
  const engine = (await db.query("SELECT current_setting('server_version') v,current_setting('listen_addresses') listener")).rows[0];
  assert.match(engine.v, /^17\./); assert.equal(engine.listener, "");
  for (const [file, checksum] of [[initial, "1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939"], [security, "4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da"]] as const) {
    assert.equal(createHash("sha256").update(await readFile(`migrations/${file}`)).digest("hex"), checksum);
    await copyFile(`migrations/${file}`, join(baseline, file));
    await copyFile(`migrations/${file}`, join(retentionOnly, file));
  }
  await copyFile("migrations/20261213143000_order_retention.sql", join(retentionOnly, "20261213143000_order_retention.sql"));
  await command("dbmate", ["--migrations-dir", baseline, "--no-dump-schema", "migrate", "--strict"]);
  const metadataSql = "SELECT proname,proacl,prosecdef,proconfig,pg_get_userbyid(proowner) owner FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY proname";
  const beforeFunctions = (await db.query(metadataSql)).rows;
  await db.query("BEGIN; SET LOCAL TimeZone='UTC'");
  const user = await insert("users", { auth_subject: id(), display_name: "upgrade 합성" });
  for (const [n, kind] of ["terms", "privacy_processing", "feature_news"].entries()) {
    await insert("user_consent_events", { user_id: user, sequence: n + 1, consent_kind: kind, policy_version: "old", action: n === 2 ? "decline" : "agree", occurred_at: new Date() });
  }
  const seller = await insert("sellers", { owner_user_id: user, name: "upgrade 합성", registered_at: new Date() });
  await db.query("UPDATE users SET signup_completed_at=clock_timestamp() WHERE id=$1", [user]);
  const source = await insert("sales_sources", { seller_id: seller, kind: "manual", label: "upgrade 합성" });
  const asset = await insert("file_assets", { seller_id: seller, purpose: "intake", object_key: "synthetic", contains_pii: true, content_hash: "synthetic", inspection_state: "사용가능", verified_media_type: "text/plain", verified_byte_size: "1", checked_at: new Date() });
  const manual = await insert("intakes", { seller_id: seller, sales_source_id: source, intake_method: "paste", state: "접수됨", received_at: "2018-12-01T01:00Z", created_at: "2018-12-01T01:00Z", original_asset_id: asset, encrypted_original_text: Buffer.from("합성") });
  const payment = await insert("intakes", { seller_id: seller, sales_source_id: source, intake_method: "paste", state: "접수됨", received_at: "2018-12-01T01:00Z", created_at: "2018-12-01T01:00Z", payment_due_at: "2018-12-03T01:00Z", seller_confirmed_at: "2018-12-01T01:00Z" });
  async function event(target: string, transition: string, from: string, to: string, version: number, at: string) {
    await db.query("UPDATE intakes SET state=$1,version=$2 WHERE id=$3", [to, version, target]);
    return insert("state_events", { seller_id: seller, domain: "intake", intake_id: target, transition_id: transition, from_state: from, to_state: to, actor_type: transition === "TRN-INT-05" ? "owner" : "system", actor_id: transition === "TRN-INT-05" ? user : null, occurred_at: at, policy_revision: "보존할 원 사건 판", correlation_id: id(), aggregate_version: version });
  }
  await event(manual, "TRN-INT-01", "접수됨", "확인필요", 1, "2018-12-01T01:00Z");
  const originalEvent = await event(manual, "TRN-INT-05", "확인필요", "폐기됨", 2, "2018-12-08T01:00Z");
  await event(payment, "TRN-INT-07", "접수됨", "결제대기", 1, "2018-12-01T01:00Z");
  await event(payment, "TRN-INT-06", "결제대기", "폐기됨", 2, bad ? "2018-12-03T01:00Z" : "2018-12-05T01:00Z");
  await insert("intake_lines", { seller_id: seller, intake_id: manual, row_number: 1, quantity: 2, encrypted_recipient: Buffer.from("합성"), field_errors: {}, field_confidence: {} });
  const order = await insert("orders", { seller_id: seller, sales_source_id: source, external_order_id: id(), origin: "manual", ordered_at: "2018-12-01T01:00Z" });
  const item = await insert("order_items", { seller_id: seller, sales_source_id: source, order_id: order, external_order_item_id: id(), quantity: 2, name_snapshot: "감귤", option_snapshot: "합성", external_status_raw: "SYNTHETIC", external_order_type: "SALE", external_observed_at: "2018-12-01T01:00Z", gross_line_krw: null });
  const run = await insert("fulfillment_runs", { seller_id: seller, order_item_id: item, kind: "primary", state: "신규", option_snapshot: {}, components_snapshot: [] });
  await db.query("UPDATE fulfillment_runs SET state='발주보류',version=1 WHERE id=$1", [run]);
  await insert("state_events", { seller_id: seller, domain: "fulfillment", fulfillment_id: run, transition_id: "TRN-ORD-04", from_state: "신규", to_state: "발주보류", actor_type: "system", occurred_at: "2018-12-01T01:00Z", policy_revision: "old", correlation_id: id(), aggregate_version: 1 });
  await db.query("UPDATE fulfillment_runs SET state='이행중단',version=2,stopped_at='2018-12-01T01:00Z' WHERE id=$1", [run]);
  await insert("state_events", { seller_id: seller, domain: "fulfillment", fulfillment_id: run, transition_id: "TRN-ORD-07", from_state: "발주보류", to_state: "이행중단", actor_type: "system", occurred_at: "2018-12-01T01:00Z", policy_revision: "old", correlation_id: id(), aggregate_version: 2 });
  await insert("order_recipients", { seller_id: seller, order_item_id: item, privacy_state: "보관", encrypted_name: Buffer.from("합성"), mask_due_at: "2018-12-31T01:00Z" });
  await db.query("INSERT INTO intakes(seller_id,sales_source_id,intake_method,received_at,created_at,state) SELECT $1,$2,'direct','2018-12-01T01:00Z','2018-12-01T01:00Z','접수됨' FROM generate_series(1,300)", [seller, source]);
  await db.query("WITH changed AS (UPDATE intakes SET state='확인필요',version=1 WHERE seller_id=$1 AND intake_method='direct' RETURNING *) INSERT INTO state_events(seller_id,domain,intake_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version) SELECT seller_id,'intake',id,'TRN-INT-01','접수됨','확인필요','system',created_at,'원 배치 판',id,1 FROM changed", [seller]);
  await db.query("WITH changed AS (UPDATE intakes SET state='폐기됨',version=2 WHERE seller_id=$1 AND intake_method='direct' RETURNING *) INSERT INTO state_events(seller_id,domain,intake_id,transition_id,from_state,to_state,actor_type,actor_id,occurred_at,policy_revision,correlation_id,aggregate_version) SELECT seller_id,'intake',id,'TRN-INT-05','확인필요','폐기됨','owner',$2::uuid,'2018-12-08T01:00Z','원 배치 판',id,2 FROM changed", [seller, user]);
  await db.query("COMMIT");
  const originalBytes = (await db.query("SELECT row_to_json(e) original FROM state_events e WHERE id=$1", [originalEvent])).rows[0].original;
  if (bad) {
    await assert.rejects(command("dbmate", ["--migrations-dir", "./migrations", "--no-dump-schema", "migrate", "--strict"]), (error: unknown) => String((error as { stdout: string; stderr: string }).stdout + (error as { stderr: string }).stderr).includes("보관 이관 차단"));
    assert.equal((await db.query("SELECT count(*)::integer n FROM schema_migrations")).rows[0].n, 2);
    assert.equal((await db.query("SELECT count(*)::integer n FROM information_schema.columns WHERE table_schema='public' AND table_name='intakes' AND column_name='discarded_at'")).rows[0].n, 0);
    assert.equal((await db.query("SELECT count(*)::integer n FROM intake_lines WHERE intake_id=$1", [manual])).rows[0].n, 1);
    process.stdout.write("통과 입금 초과 원 사건의 정각 모순은 임의 분류 없이 55000 차단·새 DDL/history/backfill 전부 rollback·원 자료 보존\n");
  } else {
    await db.query("BEGIN");
    await db.query("SELECT id FROM intakes WHERE id=$1 FOR UPDATE", [manual]);
    // 이 잠금 시험은 보관 revision의 DDL/writer 경계다. 후속 ALTER는 writer commit 뒤 적용한다.
    const migrating = command("dbmate", ["--migrations-dir", retentionOnly, "--no-dump-schema", "migrate", "--strict"]);
    let waiting = false;
    for (let count = 0; count < 200; count++) {
      waiting = (await db.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE relation='intakes'::regclass AND mode='AccessExclusiveLock' AND NOT granted) waiting")).rows[0].waiting;
      if (waiting) break;
      await setTimeout(10);
    }
    assert(waiting, "migration의 실제 DDL lock 대기 확인 필요");
    await writer.connect();
    await writer.query("BEGIN; SET LOCAL ROLE sellerorder_app");
    await writer.query("SELECT set_config('app.seller_id',$1,true)", [seller]);
    const writerPid = (await writer.query("SELECT pg_backend_pid() pid")).rows[0].pid as number;
    const writing = writer.query("UPDATE intakes SET updated_at=clock_timestamp() WHERE id=$1", [manual]);
    let writerWaiting = false;
    for (let count = 0; count < 200; count++) {
      writerWaiting = (await db.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting", [writerPid])).rows[0].waiting;
      if (writerWaiting) break;
      await setTimeout(10);
    }
    assert(writerWaiting, "대기 DDL 뒤 신규 writer의 실제 table lock 대기 확인 필요");
    await db.query("COMMIT");
    await migrating; await writing; await writer.query("COMMIT");
    await command("dbmate", ["--migrations-dir", "./migrations", "--no-dump-schema", "migrate", "--strict"]);
    const manualRow = (await db.query("SELECT discarded_at,pii_purge_due_at,record_purge_due_at,discard_event_id FROM intakes WHERE id=$1", [manual])).rows[0];
    assert.equal(manualRow.discarded_at.toISOString(), "2018-12-08T01:00:00.000Z");
    assert.equal(manualRow.record_purge_due_at.toISOString(), "2024-01-07T01:00:00.000Z");
    assert.equal(manualRow.discard_event_id, originalEvent);
    assert.equal((await db.query("SELECT discarded_at FROM intakes WHERE id=$1", [payment])).rows[0].discarded_at.toISOString(), "2018-12-03T01:00:00.000Z");
    assert.equal((await db.query("SELECT record_purge_due_at FROM order_items WHERE id=$1", [item])).rows[0].record_purge_due_at.toISOString(), "2023-12-31T01:00:00.000Z");
    assert.equal((await db.query("SELECT count(*)::integer n FROM asset_intakes WHERE intake_id=$1 AND asset_id=$2", [manual, asset])).rows[0].n, 1);
    const { terminal_time_source: terminalTimeSource, switch_snapshot: switchSnapshot,
      stop_delivery_event_id: stopDeliveryEventId, ...preservedEvent } = (await db.query(
      "SELECT row_to_json(e) original FROM state_events e WHERE id=$1", [originalEvent],
    )).rows[0].original;
    assert.equal(terminalTimeSource, null, "기존 사건의 typed 종결 출처를 추정하지 않음");
    assert.equal(switchSnapshot, null, "기존 사건에 옮긴 기록을 만들지 않음");
    assert.equal(stopDeliveryEventId, null, "기존 사건의 중지 요청을 추정하지 않음");
    assert.deepEqual(preservedEvent, originalBytes);
    assert.equal((await db.query("SELECT gross_line_krw FROM order_items WHERE id=$1", [item])).rows[0].gross_line_krw, null);
    assert.equal((await db.query("SELECT count(*)::integer n FROM intakes WHERE seller_id=$1 AND intake_method='direct' AND record_purge_due_at='2024-01-07T01:00Z'", [seller])).rows[0].n, 300);
    const after = (await db.query(metadataSql)).rows;
    assert.deepEqual(after.filter((row) => beforeFunctions.some((before) => before.proname === row.proname)), beforeFunctions);
    await command("dbmate", ["--migrations-dir", "./migrations", "--no-dump-schema", "migrate", "--strict"]);
    await command(process.execPath, ["scripts/schema-snapshot.ts"]);
    await command(process.execPath, ["scripts/generate-types.ts", "--check"]);
    process.stdout.write("통과 직전 보안 revision의 원 사건→시계/정책 backfill·입금 초과 원 기한·사본 소속·NULL 금액/원 사건 bytes·기존 함수 보안 metadata·migration/writer 잠금 직렬화·재실행/history/schema/type 일치\n");
  }
} finally { await writer.end(); await db.end(); await rm(baseline, { recursive: true }); await rm(retentionOnly, { recursive: true }); }
