import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";

const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/);
assert(parsed.searchParams.get("host")?.startsWith("/tmp/"));
const db = new pg.Client({ connectionString: url });
const execute = promisify(execFile);
const old = [
  ["20261213133000_initial.sql", "1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939"],
  ["20261213140000_snapshot_context_and_function_defaults.sql", "4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da"],
  ["20261213143000_order_retention.sql", "c070122fd40c005b856214e7e4c8f09fa8a885b323800f92c9212aaffe93543a"],
  ["20261214021000_g09_core.sql", "5a5fc3d443f7a0babaef1aa579d02fbd6c6b807440980d5e8aa8b88734f64187"],
  ["20261214043600_unmatched_cancel.sql", "dbab15553033d14f1c861422b3276a1302e6de824596e32e527e9b0098110bc7"],
] as const;
const work = await mkdtemp(join(tmpdir(), "sellerorder-r59-five-"));
const latestHistory=(await readdir("./migrations")).filter(file=>file.endsWith(".sql")).length;
let upgraded: pg.Client | undefined;
try {
  await db.connect();
  assert.match((await db.query("SHOW server_version")).rows[0].server_version, /^17\./);
  assert.equal((await db.query("SHOW listen_addresses")).rows[0].listen_addresses, "");
  for (const [file, hash] of old) {
    assert.equal(createHash("sha256").update(await readFile(`migrations/${file}`)).digest("hex"), hash, file);
    await copyFile(`migrations/${file}`, join(work, file));
  }
  const name = `sellerorder_verify_cancel_${randomUUID().replace(/[^a-f]/g, "")}`;
  await db.query(`CREATE DATABASE ${name} OWNER sellerorder_owner`);
  const target = new URL(url); target.pathname = `/${name}`;
  const env = { ...process.env, DATABASE_URL: target.toString(), DB_VERIFY_DATABASE_URL: target.toString() };
  async function run(directory: string) {
    const r = await execute("dbmate", ["--migrations-dir", directory, "--no-dump-schema", "--migration-lock", "migrate", "--strict"], { env });
    process.stdout.write(r.stdout);
  }
  await run(work);
  upgraded = new pg.Client({ connectionString: target.toString() });
  await upgraded.connect();
  assert.equal((await upgraded.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, 5);
  const user = randomUUID(), connection = randomUUID();
  await upgraded.query("INSERT INTO users(id,auth_subject,display_name) VALUES($1,$2,'R59 upgrade 합성')", [user, randomUUID()]);
  await upgraded.query("INSERT INTO kakao_connections(id,user_id,provider_app_ref,generation,state,linked_at) VALUES($1,$2,'합성',1,'linked',clock_timestamp())", [connection, user]);
  const facts = "SELECT to_jsonb(u)-'first_effective_closure_request_id' original,to_jsonb(k) connection FROM users u JOIN kakao_connections k ON k.user_id=u.id ORDER BY u.id,k.id";
  const functions = "SELECT oid,proname,proowner,proacl,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid";
  const trigger = "SELECT oid,tgfoid,tgtype,tgenabled,tgdeferrable,tginitdeferred FROM pg_trigger WHERE tgname='unmatched_cancel_event'";
  const catalog = "SELECT * FROM so_transition_rules() ORDER BY transition_id,domain,from_state,to_state,target_table,state_column,event_column";
  const before = { facts: (await upgraded.query(facts)).rows, functions: (await upgraded.query(functions)).rows, trigger: (await upgraded.query(trigger)).rows, catalog: (await upgraded.query(catalog)).rows };
  const original = (await upgraded.query("SELECT prosrc FROM pg_proc WHERE oid='so_unmatched_cancel_event()'::regprocedure")).rows[0].prosrc;
  await run("./migrations");
  assert.equal((await upgraded.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, latestHistory);
  assert.deepEqual((await upgraded.query(facts)).rows, before.facts);
  const oldFunctionIds = new Set(before.functions.map(row => row.oid));
  assert.deepEqual((await upgraded.query(functions)).rows.filter(row => oldFunctionIds.has(row.oid)), before.functions, "기존 함수 OID/ACL/owner/search_path/SECURITY DEFINER 변경");
  assert.deepEqual((await upgraded.query(trigger)).rows, before.trigger, "기존 deferred trigger 변경");
  const rules = (await upgraded.query(catalog)).rows, known = new Set(before.catalog.map(r => r.transition_id));
  assert.deepEqual(rules.filter(r => known.has(r.transition_id)), before.catalog, "기존 전이 카탈로그 변경");
  // T277-140(DB.md §24.4)과 T277-157(§23.2), T277-184·T277-206(§27.6), T277-171(§29.3), T277-242(§36.1)가 더한 전이
  assert.deepEqual(rules.filter(r => !known.has(r.transition_id)).map(r => r.transition_id).sort(), ["TRN-CAN-28", "TRN-CAN-29", "TRN-CAN-30", "TRN-CAN-32", "TRN-CAN-33", "TRN-CAN-34", "TRN-CAN-35", "TRN-CAN-36", "TRN-CAN-37", "TRN-CAN-38", "TRN-CAN-39", "TRN-CAN-40", "TRN-CAN-42", "TRN-CAN-43", "TRN-CAN-44", "TRN-CAN-45", "TRN-CAN-47", "TRN-CAN-48", "TRN-CAN-49", "TRN-CAN-50", "TRN-CAN-51", "TRN-MAP-08", "TRN-MAP-09", "TRN-ORD-35", "TRN-ORD-36", "TRN-ORD-37", "TRN-ORD-38", "TRN-ORD-39", "TRN-ORD-42", "TRN-ORD-43", "TRN-ORD-44", "TRN-ORD-45", "TRN-ORD-46", "TRN-ORD-47", "TRN-ORD-48", "TRN-ORD-49", "TRN-ORD-50", "TRN-ORD-51", "TRN-ORD-52", "TRN-ORD-53", "TRN-ORD-54", "TRN-ORD-55", "TRN-ORD-56", "TRN-ORD-57", "TRN-ORD-58", "TRN-ORD-59", "TRN-ORD-60", "TRN-ORD-61", "TRN-ORD-62", "TRN-PO-30", "TRN-PO-33", "TRN-PO-34", "TRN-PO-35", "TRN-PO-36", "TRN-PO-37", "TRN-PO-38", "TRN-PO-39", "TRN-PO-40", "TRN-PO-41", "TRN-PO-42", "TRN-RET-21", "TRN-RET-23", "TRN-RET-24", "TRN-RET-25", "TRN-RET-27", "TRN-RET-28"]);
  const changed = (await upgraded.query("SELECT prosrc FROM pg_proc WHERE oid='so_unmatched_cancel_event()'::regprocedure")).rows[0].prosrc;
  assert.notEqual(changed, original, "보강 guard 본문 미적용");
  assert.equal((await upgraded.query("SELECT has_function_privilege('sellerorder_app','so_unmatched_cancel_event()','EXECUTE') allowed")).rows[0].allowed, false);
  await run("./migrations");
  assert.equal((await upgraded.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, latestHistory);
  for (const script of ["schema-snapshot.ts", "generate-types.ts"]) {
    const args = script === "generate-types.ts" ? ["--check"] : [];
    const r = await execute(process.execPath, [`scripts/${script}`, ...args], { env });
    process.stdout.write(r.stdout);
  }
  process.stdout.write(`통과 R59 직전5→${latestHistory} upgrade·기존 파일5개 hash·사실2행·함수${before.functions.length}개 OID/ACL/owner/search_path·deferred trigger·전이${before.catalog.length}행·재실행·schema/types 보존\n`);
} finally {
  await upgraded?.end();
  await db.end();
  await rm(work, { recursive: true });
}
