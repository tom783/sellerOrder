import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";

// 기존3개 실제 migration의 합성 자료 upgrade와 위반 사전 차단. 운영 자료를 가져오지 않는다.
const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/);
assert(parsed.searchParams.get("host")?.startsWith("/tmp/"));
const control = new pg.Client({ connectionString: url });
const exec = promisify(execFile);
const baseline = await mkdtemp(join(tmpdir(), "sellerorder-g09-baseline-"));
const oldFiles = [
  ["20261213133000_initial.sql", "1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939"],
  ["20261213140000_snapshot_context_and_function_defaults.sql", "4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da"],
  ["20261213143000_order_retention.sql", "c070122fd40c005b856214e7e4c8f09fa8a885b323800f92c9212aaffe93543a"],
] as const;
async function run(command: string, args: string[], target: string) {
  const result = await exec(command, args, { env: { ...process.env, DATABASE_URL: target, DB_VERIFY_DATABASE_URL: target }, maxBuffer: 8 * 1024 * 1024 });
  process.stdout.write(result.stdout); return result;
}
try {
  await control.connect();
  assert.match((await control.query("SHOW server_version")).rows[0].server_version, /^17\./);
  assert.equal((await control.query("SHOW listen_addresses")).rows[0].listen_addresses, "");
  for (const [file, checksum] of oldFiles) {
    assert.equal(createHash("sha256").update(await readFile(`migrations/${file}`)).digest("hex"), checksum);
    await copyFile(`migrations/${file}`, join(baseline, file));
  }
  for (const invalid of [false, true]) {
    const name = `sellerorder_verifyg_${randomUUID().replace(/[^a-f]/g, "")}_${invalid ? "invalid" : "upgrade"}`;
    assert.match(name, /^sellerorder_verify[a-z_]*$/);
    await control.query(`CREATE DATABASE ${name} OWNER sellerorder_owner`);
    const target: URL = new URL(url); target.pathname = `/${name}`;
    await run(process.execPath, ["scripts/prepare-isolated.ts"], target.toString());
    await run("dbmate", ["--migrations-dir", baseline, "--no-dump-schema", "migrate", "--strict"], target.toString());
    const db: pg.Client = new pg.Client({ connectionString: target.toString() }); await db.connect();
    try {
      const id = randomUUID, at = new Date("2018-12-01T01:00:00Z");
      async function insert(table: string, values: Record<string, unknown>) {
        const keys = Object.keys(values);
        return (await db.query(`INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map((_, n) => `$${n + 1}`).join(",")}) RETURNING id`, Object.values(values))).rows[0].id as string;
      }
      await db.query("BEGIN");
      const user = await insert("users", { auth_subject: id(), display_name: "G09 upgrade 합성" });
      for (const [n, kind] of ["terms", "privacy_processing", "feature_news"].entries()) await insert("user_consent_events", { user_id: user, sequence: n + 1, consent_kind: kind, policy_version: "원 판", action: n === 2 ? "decline" : "agree", occurred_at: at });
      const seller = await insert("sellers", { owner_user_id: user, name: "G09 upgrade 합성", registered_at: at });
      await db.query("UPDATE users SET signup_completed_at=$1 WHERE id=$2", [at, user]);
      await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [seller, user]);
      const source = await insert("sales_sources", { seller_id: seller, kind: "manual", label: "합성" });
      const supplier = await insert("suppliers", { seller_id: seller, name: "합성 공급처", kind: "supplier", contact_ref: "조사 전 원 참조", confirmation_due_rule: "조사 전 원 규칙", delivery_channel: "portal", send_mode: "manual" });
      await insert("supplier_connections", { seller_id: seller, supplier_id: supplier, platform_name: "옛 원 값", external_account_id: "옛 계정", state: "미확인" });
      const order = await insert("orders", { seller_id: seller, sales_source_id: source, external_order_id: id(), origin: "manual", ordered_at: at });
      const item = await insert("order_items", { seller_id: seller, order_id: order, sales_source_id: source, external_order_item_id: id(), quantity: 1, name_snapshot: "합성", option_snapshot: "합성", external_status_raw: "CANCELLED", external_order_type: "SALE", external_observed_at: at, gross_line_krw: null });
      const runId = await insert("fulfillment_runs", { seller_id: seller, order_item_id: item, kind: "primary", state: "신규", option_snapshot: {}, components_snapshot: [] });
      let sourceEvent = "";
      for (const [version, code, from, to] of [[1, "TRN-ORD-04", "신규", "발주보류"], [2, "TRN-ORD-07", "발주보류", "이행중단"]] as const) {
        await db.query("UPDATE fulfillment_runs SET state=$1,version=$2,stopped_at=$3 WHERE id=$4", [to, version, version === 2 && !invalid ? at : null, runId]);
        sourceEvent = await insert("state_events", { seller_id: seller, domain: "fulfillment", fulfillment_id: runId, transition_id: code, from_state: from, to_state: to, aggregate_version: version, actor_type: "system", occurred_at: at, policy_revision: "원 판", correlation_id: id() });
      }
      await insert("platform_control",{singleton_key:"platform",recovery_epoch:1,recovery_state:"ready",applied_ledger_revision:"원 판"});
      const device = await insert("runner_devices",{seller_id:seller,public_key:"합성",key_generation:1,device_name:"합성",os:"mac",app_version:"합성",min_version_seen:"합성",state:"연결됨"});
      const connection = (await db.query("SELECT id FROM supplier_connections WHERE supplier_id=$1",[supplier])).rows[0].id;
      const scope = await insert("execution_scopes",{seller_id:seller,supplier_connection_id:connection});
      const legacyCommand = await insert("runner_commands",{seller_id:seller,runner_device_id:device,device_key_generation:1,recovery_epoch:1,kind:"session_check",scope_id:scope,issuance_key:id(),state:"pending",issued_at:new Date(),not_after:new Date(Date.now()+3600000),effect_uncertain:false});
      const legacyJob = await insert("jobs", { seller_id: seller, kind: "order.collect", read_write: "read", method: "api", execution_location: "server", scheduled_at: at, available_at: at, idempotency_key: id(), policy_revision: "원 입력 미상 판", state: "예약됨" });
      await db.query("COMMIT");
      const original = (await db.query("SELECT to_jsonb(e) bytes FROM state_events e WHERE id=$1", [sourceEvent])).rows[0].bytes;
      const fks = (await db.query("SELECT oid,conrelid,conname,confdeltype,condeferrable,condeferred FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace ORDER BY oid")).rows;
      if (invalid) {
        await assert.rejects(run("dbmate", ["--migrations-dir", "./migrations", "--no-dump-schema", "migrate", "--strict"], target.toString()), (error: unknown) => {
          const e = error as { stdout?: string; stderr?: string }; const output = (e.stdout ?? "") + (e.stderr ?? "");
          process.stdout.write(output); return output.includes("R51 적용 중단") && output.includes("55000");
        });
        assert.equal((await db.query("SELECT count(*) n FROM schema_migrations")).rows[0].n, "3");
        assert.equal((await db.query("SELECT to_regclass('public.job_input_snapshots') t")).rows[0].t, null);
        assert.equal((await db.query("SELECT stopped_at FROM fulfillment_runs WHERE id=$1", [runId])).rows[0].stopped_at, null);
        process.stdout.write(`통과 ${name}: 기존 종결 시각 NULL 사전 조사55000·DDL/history 전체 rollback·now backfill 없음\n`);
      } else {
        await run("dbmate", ["--migrations-dir", "./migrations", "--no-dump-schema", "migrate", "--strict"], target.toString());
        const migratedEvent = (await db.query(
          "SELECT to_jsonb(e)-'terminal_time_source'-'switch_snapshot' bytes FROM state_events e WHERE id=$1", [sourceEvent],
        )).rows[0].bytes;
        assert.deepEqual(migratedEvent, { ...original, stop_delivery_event_id: null });
        const ids = fks.map((r) => r.oid);
        assert.deepEqual((await db.query("SELECT oid,conrelid,conname,confdeltype,condeferrable,condeferred FROM pg_constraint WHERE oid=ANY($1::oid[]) ORDER BY oid", [ids])).rows, fks);
        const row = (await db.query("SELECT contact_ref,confirmation_due_rule,confirmation_due_minutes,mutation_revision FROM suppliers WHERE id=$1", [supplier])).rows[0];
        assert.deepEqual(row, { contact_ref: "조사 전 원 참조", confirmation_due_rule: "조사 전 원 규칙", confirmation_due_minutes: null, mutation_revision: "0" });
        assert.equal((await db.query("SELECT method FROM supplier_connections WHERE supplier_id=$1", [supplier])).rows[0].method, null);
        assert.equal((await db.query("SELECT check_sequence FROM runner_commands WHERE id=$1",[legacyCommand])).rows[0].check_sequence,null);
        await db.query("UPDATE runner_commands SET state='completed',completed_at=clock_timestamp(),session_check_state='로그인됨' WHERE id=$1",[legacyCommand]);
        await assert.rejects(db.query("INSERT INTO runner_scope_login_reports(seller_id,scope_id,device_id,key_generation,recovery_epoch,command_id,check_sequence,state) VALUES($1,$2,$3,1,1,$4,1,'로그인됨')",[seller,scope,device,legacyCommand]),(e:unknown)=>(e as {code:string}).code==='23514');
        const legacy = (await db.query("SELECT input_revision,enqueue_transaction_id FROM jobs WHERE id=$1", [legacyJob])).rows[0];
        assert.deepEqual(legacy, { input_revision: null, enqueue_transaction_id: null });
        // R64의 정상 seller background 문맥으로 원래의 미상 입력 guard에 도달한다.
        await db.query("SELECT set_config('app.seller_id',$1,false),set_config('app.user_id','',false)", [seller]);
        await assert.rejects(db.query("UPDATE jobs SET state='실행중',version=1,not_after=clock_timestamp()+interval '5 minutes',recovery_epoch=1 WHERE id=$1", [legacyJob]), (e: unknown) => {
          const error = e as Error & { code: string; where?: string };
          return error.code === "23514" && error.message === "실제 인수의 유한 snapshot 필요" && Boolean(error.where?.includes("function so_job_input_identity("));
        });
        assert.equal((await db.query("SELECT gross_line_krw FROM order_items WHERE id=$1", [item])).rows[0].gross_line_krw, null);
        await run("dbmate", ["--migrations-dir", "./migrations", "--no-dump-schema", "migrate", "--strict"], target.toString());
        await run(process.execPath, ["scripts/schema-snapshot.ts"], target.toString());
        await run(process.execPath, ["scripts/generate-types.ts", "--check"], target.toString());
        process.stdout.write(`통과 ${name}: 선행3개→G09 upgrade·원 사건/NULL/참조/기존FK OID 및 동작 보존·미상 입력 인수 차단·재실행/schema/type 일치\n`);
      }
    } finally { await db.end(); }
  }
} finally { await control.end(); await rm(baseline, { recursive: true }); }
