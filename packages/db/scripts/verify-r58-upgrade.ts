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
const parsed = new URL(url); assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/); assert(parsed.searchParams.get("host")?.startsWith("/tmp/"));
const control = new pg.Client({ connectionString: url }), execute = promisify(execFile);
const old = [
  ["20261213133000_initial.sql", "1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939"],
  ["20261213140000_snapshot_context_and_function_defaults.sql", "4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da"],
  ["20261213143000_order_retention.sql", "c070122fd40c005b856214e7e4c8f09fa8a885b323800f92c9212aaffe93543a"],
  ["20261214021000_g09_core.sql", "5a5fc3d443f7a0babaef1aa579d02fbd6c6b807440980d5e8aa8b88734f64187"],
] as const;
const latestHistory=(await readdir("./migrations")).filter(file=>file.endsWith(".sql")).length;
const four = await mkdtemp(join(tmpdir(), "sellerorder-r58-four-")), three = await mkdtemp(join(tmpdir(), "sellerorder-r58-three-"));
const clients: pg.Client[] = [], logins: string[] = [];
const id = randomUUID;
async function client(target: string) { const c = new pg.Client({ connectionString: target }); await c.connect(); clients.push(c); return c; }
async function run(args: string[], target: string) {
  const r = await execute(args[0]!, args.slice(1), { env: { ...process.env, DATABASE_URL: target, DB_VERIFY_DATABASE_URL: target }, maxBuffer: 8 * 1024 * 1024 });
  process.stdout.write(r.stdout); return r;
}
async function rejected(c: pg.Client, sql: string, code: string) {
  const pathBefore = (await c.query("SHOW search_path")).rows[0].search_path;
  await assert.rejects(c.query(sql), (e: unknown) => (e as { code: string }).code === code);
  await c.query("ROLLBACK");
  assert.equal((await c.query("SHOW row_security")).rows[0].row_security, "on");
  assert.equal((await c.query("SHOW search_path")).rows[0].search_path, pathBefore);
}
async function seed(c: pg.Client, bad: boolean, matching = false) {
  const user = id(), seller = id(), source = id(), item = id(), order = id(), fulfillment = id();
  await c.query("BEGIN");
  await c.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [seller, user]);
  await c.query("INSERT INTO users(id,auth_subject,display_name) VALUES($1,$2,'R58 합성')", [user, id()]);
  await c.query("INSERT INTO user_consent_events(user_id,sequence,consent_kind,policy_version,action,occurred_at) SELECT $1,n,kind,'R58',action,clock_timestamp() FROM (VALUES(1,'terms','agree'),(2,'privacy_processing','agree'),(3,'feature_news','decline')) x(n,kind,action)", [user]);
  await c.query("INSERT INTO sellers(id,owner_user_id,name,registered_at) VALUES($1,$2,'R58 합성',clock_timestamp())", [seller, user]);
  await c.query("UPDATE users SET signup_completed_at=clock_timestamp() WHERE id=$1", [user]);
  await c.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'manual','합성')", [source, seller]);
  if (bad || matching) {
    await c.query("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at) VALUES($1,$2,$3,$4,'manual',clock_timestamp())", [order, seller, source, id()]);
    await c.query("INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,quantity,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) VALUES($1,$2,$3,$4,$5,1,'합성','합성','SYNTHETIC','SALE',clock_timestamp())", [item, seller, order, source, id()]);
    await c.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,state,option_snapshot,components_snapshot) VALUES($1,$2,$3,'primary','신규','{}','[]')", [fulfillment, seller, item]);
    const path = matching ? [[1, "TRN-ORD-02", "신규", "매칭필요"]] as const : [[1, "TRN-ORD-04", "신규", "발주보류"], [2, "TRN-ORD-07", "발주보류", "이행중단"]] as const;
    for (const [version, code, from, to] of path) {
      await c.query("UPDATE fulfillment_runs SET state=$1,version=$2 WHERE id=$3", [to, version, fulfillment]);
      await c.query("INSERT INTO state_events(seller_id,domain,fulfillment_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,'fulfillment',$2,$3,$4,$5,$6,'system',clock_timestamp(),'R58',$7)", [seller, fulfillment, code, from, to, version, id()]);
    }
  }
  await c.query("COMMIT"); return { seller, user, item };
}
try {
  await control.connect(); assert.match((await control.query("SHOW server_version")).rows[0].server_version, /^17\./); assert.equal((await control.query("SHOW listen_addresses")).rows[0].listen_addresses, "");
  for (const [n, [file, sha]] of old.entries()) {
    assert.equal(createHash("sha256").update(await readFile(`migrations/${file}`)).digest("hex"), sha);
    await copyFile(`migrations/${file}`, join(four, file)); if (n < 3) await copyFile(`migrations/${file}`, join(three, file));
  }
  const preflight = await readFile("scripts/preflight-g09.sql", "utf8");
  const naive = await readFile("scripts/fixtures/preflight-g09-before-r58.sql", "utf8");
  assert.equal(createHash("sha256").update(naive).digest("hex"), "b210b242567cca5de6993bca409afe465234607317e6056dd3b6b6f5b618adb9");
  const catalogSql = "SELECT * FROM so_transition_rules() ORDER BY transition_id,domain,from_state,to_state,target_table,state_column,event_column";
  const suffix = id().replace(/[^a-f]/g, "");
  const urls: string[] = [];
  for (const mode of ["upgrade", "bad"] as const) {
    const name = `sellerorder_verify_rnext_${suffix}_${mode}`; await control.query(`CREATE DATABASE ${name} OWNER sellerorder_owner`);
    const target = new URL(url); target.pathname = `/${name}`; urls.push(target.toString());
    await run(["dbmate", "--migrations-dir", mode === "upgrade" ? four : three, "--no-dump-schema", "migrate", "--strict"], target.toString());
  }
  const goodUrl = urls[0]!, badUrl = urls[1]!, good = await client(goodUrl), bad = await client(badUrl);
  await seed(good, false, true); const before = (await good.query(catalogSql)).rows;
  const functionSql = "SELECT oid,proacl,prosecdef,proconfig,proowner FROM pg_proc WHERE oid='so_transition_rules()'::regprocedure";
  const functionBefore = (await good.query(functionSql)).rows[0];
  const eventsBefore = (await good.query("SELECT row_to_json(e) original FROM state_events e ORDER BY id")).rows;
  assert.equal(eventsBefore.length, 1);
  await good.query(preflight);
  await run(["dbmate", "--migrations-dir", "./migrations", "--no-dump-schema", "migrate", "--strict"], goodUrl);
  const after = (await good.query(catalogSql)).rows; const known = new Set(before.map(r => r.transition_id));
  // TRN-ORD-34는 이 판이, 나머지는 T277-140(DB.md §24.4)과 T277-157(§23.2), T277-184·T277-206(§27.6), T277-171(§29.3), T277-242(§36.1)가 더했다.
  assert.deepEqual(after.filter(r => !known.has(r.transition_id)).map(r => r.transition_id).sort(), ["TRN-CAN-28", "TRN-CAN-29", "TRN-CAN-30", "TRN-CAN-32", "TRN-CAN-33", "TRN-CAN-34", "TRN-CAN-35", "TRN-CAN-36", "TRN-CAN-37", "TRN-CAN-38", "TRN-CAN-39", "TRN-CAN-40", "TRN-CAN-42", "TRN-CAN-43", "TRN-CAN-44", "TRN-CAN-45", "TRN-CAN-47", "TRN-CAN-48", "TRN-CAN-49", "TRN-CAN-50", "TRN-CAN-51", "TRN-MAP-08", "TRN-MAP-09", "TRN-ORD-34", "TRN-ORD-35", "TRN-ORD-36", "TRN-ORD-37", "TRN-ORD-38", "TRN-ORD-39", "TRN-ORD-42", "TRN-ORD-43", "TRN-ORD-44", "TRN-ORD-45", "TRN-ORD-46", "TRN-ORD-47", "TRN-ORD-48", "TRN-ORD-49", "TRN-ORD-50", "TRN-ORD-51", "TRN-ORD-52", "TRN-ORD-53", "TRN-ORD-54", "TRN-ORD-55", "TRN-ORD-56", "TRN-ORD-57", "TRN-ORD-58", "TRN-ORD-59", "TRN-ORD-60", "TRN-ORD-61", "TRN-ORD-62", "TRN-PO-30", "TRN-PO-33", "TRN-PO-34", "TRN-PO-35", "TRN-PO-36", "TRN-PO-37", "TRN-PO-38", "TRN-PO-39", "TRN-PO-40", "TRN-PO-41", "TRN-PO-42", "TRN-RET-21", "TRN-RET-23", "TRN-RET-24", "TRN-RET-25", "TRN-RET-27", "TRN-RET-28"]);
  assert.deepEqual(after.filter(r => known.has(r.transition_id)), before);
  assert.deepEqual((await good.query(functionSql)).rows[0], functionBefore);
  assert.deepEqual((await good.query("SELECT to_jsonb(e)-'switch_snapshot' original FROM state_events e ORDER BY id")).rows,
    eventsBefore.map(({ original }) => ({ original: { ...original, stop_delivery_event_id: null } })));
  assert.equal((await good.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, latestHistory);
  await good.query(preflight); await run(["dbmate", "--migrations-dir", "./migrations", "--no-dump-schema", "migrate", "--strict"], goodUrl);
  await run([process.execPath, "scripts/schema-snapshot.ts"], goodUrl); await run([process.execPath, "scripts/generate-types.ts", "--check"], goodUrl);
  process.stdout.write(`통과 R58 직전4revision→${latestHistory} upgrade/history/재실행·기존 카탈로그${before.length}행/OID/사건 보존·새 전이 목록·schema/security/types\n`);
  const a = await seed(bad, false); await seed(bad, true);
  assert.equal((await bad.query("SELECT count(*)::int n FROM fulfillment_runs WHERE state='이행중단' AND stopped_at IS NULL")).rows[0].n, 1);
  const checkedTables = ["claims", "fulfillment_runs", "order_items", "state_events", "supplier_connections"];
  const policies = (await bad.query("SELECT tablename,qual,with_check FROM pg_policies WHERE policyname='migration_owner' AND roles=ARRAY['sellerorder_owner']::name[] AND tablename=ANY($1::text[]) ORDER BY tablename", [checkedTables])).rows;
  assert.deepEqual(policies, checkedTables.map(tablename => ({ tablename, qual: "true", with_check: "true" })));
  for (const role of ["sellerorder_app", "sellerorder_owner", "sellerorder_cleanup"]) {
    const login = `r58_${role.slice(12)}_${id().replaceAll("-", "")}`; await control.query(`CREATE ROLE ${login} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB`); logins.push(login); await control.query(`GRANT ${role} TO ${login}`);
    const loginUrl = new URL(badUrl); loginUrl.searchParams.set("user", login); const c = await client(loginUrl.toString());
    assert.equal((await c.query("SELECT session_user name")).rows[0].name, login);
    assert.deepEqual((await c.query("SELECT rolsuper,rolbypassrls,rolinherit,rolcreaterole,rolcreatedb FROM pg_roles WHERE rolname=session_user")).rows[0], { rolsuper: false, rolbypassrls: false, rolinherit: false, rolcreaterole: false, rolcreatedb: false });
    await c.query(`SET ROLE ${role}`); await c.query("SELECT set_config('app.seller_id',$1,false),set_config('app.user_id',$2,false)", [a.seller, a.user]);
    if (role !== "sellerorder_cleanup") {
      const result = await c.query(naive) as unknown as pg.QueryResult[];
      const total = result.flatMap(r => r.rows).reduce((n, r) => n + Number(r.violations), 0);
      if (role === "sellerorder_app") assert.equal(total, 0); else assert.equal(total, 1);
    }
    await rejected(c, preflight, "42501"); process.stdout.write(`통과 R58 실제 non-superuser ${role}: hardened preflight42501·row_security 복구\n`);
  }
  await rejected(bad, preflight, "55000");
  assert.equal((await bad.query("SELECT count(*)::int n FROM fulfillment_runs WHERE state='이행중단' AND stopped_at IS NULL")).rows[0].n, 1);
  try { await execute("psql", [badUrl, "-X", "-v", "ON_ERROR_STOP=1", "-f", "scripts/preflight-g09.sql"]); assert.fail("psql 위반 중단 누락"); }
  catch (e) { const error = e as { code: number; stderr: string }; assert.equal(error.code, 3); assert.match(error.stderr, /G09 사전점검 위반/); }
  process.stdout.write("통과 R58 다른 seller에만 있는 위반: 구 app 조회 가짜0 재현·전역55000/psql exit3·원 자료 보존\n");
  try { await run(["dbmate", "--migrations-dir", four, "--no-dump-schema", "migrate", "--strict"], badUrl); assert.fail("기존 G09 내부 사전조사 누락"); }
  catch (e) { assert.match((e as { stdout: string }).stdout + (e as { stderr: string }).stderr, /R51 적용 중단/); }
  assert.equal((await bad.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, 3);
  process.stdout.write("통과 R58 기존 migration 내부 owner USING(true) 정책은 타 seller 위반을 읽어55000·DDL/history rollback; 과거 파일 무변경\n");
} finally {
  for (const c of clients) { await c.query("ROLLBACK").catch(() => undefined); await c.end(); }
  for (const login of logins) await control.query(`DROP ROLE ${login}`);
  await control.end(); await rm(four, { recursive: true }); await rm(three, { recursive: true });
}
