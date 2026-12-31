import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { begin, home, orderTask, shop } from "./home-snapshot-facts-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";

// T277-391 스냅숏의 외래 키를 목록으로 바꾸는 판의 올리기와 되돌리기(DB.md §39). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const MINE = "20261230040000_snapshot_source_refs.sql", execute = promisify(execFile), work = await mkdtemp(join(tmpdir(), "sellerorder-snapshot-refs-")), before = join(work, "before"), through = join(work, "through");
const e = await environment("snaprefsup"), empty = await environment("snaprefsempty"), dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
try {
  await mkdir(before); await mkdir(through); for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= MINE)) { await copyFile(join("migrations", file), join(through, file)); if (file < MINE) await copyFile(join("migrations", file), join(before, file)); }
  await Promise.all([e.migrate(before), empty.migrate(through)]); const old = await dump(e.target), fresh = await dump(empty.target), db = await e.client(), mon = await e.client(), W = await e.client(), a = await shop(db);
  const make = async () => { const h = await home(db, a, {}, [a.product]); await orderTask(db, a, h.root, { detail_supplier_id: a.supplier }); }; await begin(db, a); await make(); await db.query("COMMIT");
  const TABLES = ["read_snapshots", "read_snapshot_products", "read_snapshot_tasks", "read_snapshot_coverage"], rows = async () => { const r: Record<string, unknown> = {}; for (const t of TABLES) r[t] = (await mon.query(`SELECT to_jsonb(x)||jsonb_build_object('xmin',x.xmin::text) j FROM ${t} x ORDER BY id`)).rows; return r; }, was = await rows();
  /** 홈과 저장이 표를 쥔 동안 migration을 시작하고, 쉬며 다시 해 보는지 확인한 뒤 두 요청을 마저 끝낸다. */
  const during = async (run: () => Promise<unknown>) => {
    await begin(db, a); await db.query("SELECT 1 FROM order_items LIMIT 1"); await W.query("BEGIN"); await W.query("UPDATE suppliers SET updated_at=updated_at WHERE id=$1", [a.supplier]); const m = outcome(run()); let seen = false;
    for (let i = 0; i < 400 && !seen; i++) { seen = (await mon.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND query LIKE '%migrate:%' AND wait_event='PgSleep'")).rowCount === 1; if (!seen) await mon.query("SELECT pg_sleep(0.01)"); } assert(seen, "요청이 끝나기를 다시 해 봄");
    await W.query("SELECT 1 FROM products WHERE id=$1 FOR UPDATE", [a.product]); await W.query("COMMIT"); await make(); await db.query("ROLLBACK"); assert.ifError((await m).error);
  };
  const back = (from: string) => execute("dbmate", ["--migrations-dir", from, "--no-dump-schema", "rollback"], { env: e.env }), rollback = () => back(through);
  await during(() => e.migrate(through)); assert.equal(await dump(e.target), fresh, "빈 DB와 올린 DB의 구조"); assert.deepEqual(await rows(), was); process.stdout.write("통과 SU01 빈 DB와 직전 판 upgrade의 구조·ACL이 같고 있던 스냅숏을 다시 쓰지 않음. 홈과 저장이 표를 쥐고 있어도 서로 교착하지 않음\n");
  await during(rollback); assert.equal(await dump(e.target), old, "되돌린 구조"); assert.deepEqual(await rows(), was);
  // 파기된 원천을 가리키는 행이 남아 있으면 되돌리지 못하고 그대로다. 정리하면 된다.
  await e.migrate(through); await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("UPDATE read_snapshot_tasks SET detail_supplier_id=gen_random_uuid()"); await db.query("COMMIT"); assert.match((await outcome(rollback())).error!.message, /read_snapshot_task_detail_supplier/); assert.equal(await dump(e.target), fresh);
  await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("DELETE FROM read_snapshot_tasks"); await db.query("COMMIT"); await rollback(); assert.equal(await dump(e.target), old); await e.migrate(through); assert.equal(await dump(e.target), fresh);
  process.stdout.write("통과 SU02 되돌리면 직전 판과 글자까지 같음. 없는 원천을 가리키는 행이 남아 있으면 23503으로 그대로이고, 정리하면 되돌아가며 다시 올릴 수 있음\n");
  // autovacuum이 돌 때(DB.md §39.5). 언제 도는지에 기대지 않게 다른 연결이 같은 잠금(SHARE UPDATE EXCLUSIVE)을 쥔다. 올리기와 되돌리기는 이 잠금을 기다려야 하고(기다려야 PostgreSQL이 autovacuum을 끊는다) 그동안 요청은 멈추지 않아야 한다.
  { const hold = await e.client(), held = (await hold.query("SELECT pg_backend_pid() p")).rows[0].p as number, FRONT = /^SET LOCAL statement_timeout='30s';\nLOCK TABLE [^;]* IN SHARE UPDATE EXCLUSIVE MODE;\nSET LOCAL statement_timeout='60s';\n/gm, text = await readFile(join(through, MINE), "utf8"); assert.equal(text.match(FRONT)?.length, 2);
    const variant = async (name: string, body: string) => { const dir = join(work, name); await cp(through, dir, { recursive: true }); await writeFile(join(dir, MINE), body); return dir; }, bare = await variant("bare", text.replace(FRONT, "")), brief = await variant("brief", text.replaceAll("SET LOCAL lock_timeout='5s'", "SET LOCAL lock_timeout='300ms'"));
    const turn = async (run: () => Promise<unknown>) => { await hold.query("BEGIN; LOCK TABLE suppliers IN SHARE UPDATE EXCLUSIVE MODE"); const m = outcome(run()); let seen = "";
      for (let i = 0; i < 400 && !seen; i++) { const r = (await mon.query("SELECT $1=ANY(pg_blocking_pids(pid)) b,wait_event='PgSleep' s FROM pg_stat_activity WHERE datname=current_database() AND query LIKE '%migrate:%' AND pid<>pg_backend_pid()", [held])).rows[0]; seen = r?.b ? "기다림" : r?.s ? "쉬며 다시" : ""; if (!seen) await mon.query("SELECT pg_sleep(0.01)"); }
      const asked = await request(); await hold.query("ROLLBACK"); assert.ifError((await m).error); return `${seen} ${asked}`; };
    const request = async () => { const r = await outcome((async () => { await begin(db, a); await db.query("SET LOCAL lock_timeout='500ms'"); await make(); await db.query("ROLLBACK"); await W.query("BEGIN; SET LOCAL lock_timeout='500ms'"); await W.query("UPDATE suppliers SET updated_at=updated_at WHERE id=$1", [a.supplier]); await W.query("SELECT 1 FROM products WHERE id=$1 FOR UPDATE", [a.product]); })()); await db.query("ROLLBACK"); await W.query("ROLLBACK"); return r.error ? (r.error as { code?: string }).code : "요청됨"; };
    // 앞 잠금을 뺀 변이: 기다리지 않아 autovacuum이 비키지 않는다.
    assert.deepEqual([await turn(() => back(bare)), await turn(() => e.migrate(bare))], ["쉬며 다시 요청됨", "쉬며 다시 요청됨"]); assert.deepEqual([await turn(() => back(through)), await turn(() => e.migrate(through))], ["기다림 요청됨", "기다림 요청됨"]); assert.equal(await dump(e.target), fresh);
    // 비키지 않는 것(사람이 돌린 VACUUM 따위)이면 한도에서 55P03으로 끝나고 아무것도 남기지 않는다. 한도만 5초에서 0.3초로 줄인 판이다.
    for (const [run, left] of [[() => back(brief), fresh], [() => e.migrate(brief), old]] as const) { if (left === old) await back(through); await hold.query("BEGIN; LOCK TABLE suppliers IN SHARE UPDATE EXCLUSIVE MODE"); assert.match((await outcome(run())).error!.message, /canceling statement due to lock timeout/); await hold.query("ROLLBACK"); assert.equal(await dump(e.target), left, "실패가 남긴 것"); } await e.migrate(through); assert.equal(await dump(e.target), fresh); }
  // 잠금 목록(DB.md §39.5). 앞 잠금을 얻은 직후와 NOWAIT로 모두 얻은 직후에 멈춰 세우고 pg_locks에서 센다. 21개 표는 migration에서 읽지 않고 여기에 글자로 적는다. 한 표라도 빠지면 뒤의 문장이 그 표를 기다리며 요청과 교착할 수 있다.
  { const CHILD = "connection_rows coverage dispatch_items dispatches excluded_orders product_list_items products tasks".split(" ").map(t => `read_snapshot_${t}`), PARENT = "claims collection_checkpoints delivery_attempts execution_scopes order_items products purchase_orders sale_options sales_listings sales_sources shipments state_events suppliers".split(" "), ALL = [...PARENT, ...CHILD].sort(); assert.equal(ALL.length, 21);
    const stop = (n: number) => `SET LOCAL lock_timeout=0;\nSELECT pg_advisory_xact_lock(391,${n});\nSET LOCAL lock_timeout='5s';\n`, text = await readFile(join(through, MINE), "utf8"), FRONT = /^LOCK TABLE [^;]* IN SHARE UPDATE EXCLUSIVE MODE;\n/gm, LOOP = /^DO \$\$ DECLARE until [\s\S]*?^END \$\$;\n/gm; for (const r of [FRONT, LOOP]) assert.equal(text.match(r)?.length, 2, String(r));
    const dir = join(work, "paused"); await cp(through, dir, { recursive: true }); await writeFile(join(dir, MINE), text.replace(FRONT, x => x + stop(1)).replace(LOOP, x => x + stop(2)));
    const gate = await e.client(), held = async (n: number, modes: string[]) => { let pid = 0; for (let i = 0; i < 1000 && !pid; i++) { pid = (await mon.query("SELECT pid FROM pg_locks WHERE locktype='advisory' AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND classid=391 AND objid=$1 AND NOT granted", [n])).rows[0]?.pid ?? 0; if (!pid) await mon.query("SELECT pg_sleep(0.01)"); } assert(pid, `${n}번째 자리에서 멈춤`);
      const r = (await mon.query("SELECT l.mode m,array_agg(c.relname::text ORDER BY c.relname::text COLLATE \"C\") t FROM pg_locks l JOIN pg_class c ON c.oid=l.relation WHERE l.pid=$1 AND l.granted AND c.relkind='r' AND c.relnamespace='public'::regnamespace AND l.mode=ANY($2) GROUP BY l.mode", [pid, modes])).rows; return Object.fromEntries(r.map(x => [x.m, x.t])); };
    const walk = async (run: () => Promise<unknown>) => { await gate.query("SELECT pg_advisory_lock(391,1),pg_advisory_lock(391,2)"); const m = outcome(run()); try { const front = await held(1, ["ShareUpdateExclusiveLock"]); await gate.query("SELECT pg_advisory_unlock(391,1)"); return [front, await held(2, ["AccessExclusiveLock", "ShareRowExclusiveLock"])]; } finally { await gate.query("SELECT pg_advisory_unlock_all()"); assert.ifError((await m).error); } };
    assert.deepEqual(await walk(() => back(dir)), [{ ShareUpdateExclusiveLock: ALL }, { AccessExclusiveLock: CHILD, ShareRowExclusiveLock: PARENT }], "되돌리기의 잠금"); assert.deepEqual(await walk(() => e.migrate(dir)), [{ ShareUpdateExclusiveLock: ALL }, { AccessExclusiveLock: ALL }], "올리기의 잠금"); assert.equal(await dump(e.target), fresh); }
  process.stdout.write("통과 SU03 autovacuum과 같은 잠금을 다른 연결이 쥐고 있으면 올리기와 되돌리기가 기다렸다가 되고, 기다리는 동안 요청은 멈추지 않음. 앞 잠금을 뺀 변이는 기다리지 않음. 올리기와 되돌리기의 앞 잠금과 NOWAIT 잠금은 21개 표 모두에 걸림. 한도를 넘기면 55P03으로 아무것도 남기지 않음\n");
} finally {
  await e.close(); await empty.close(); const control = new pg.Client({ connectionString: process.env.DB_VERIFY_DATABASE_URL }); await control.connect();
  try { for (const x of [e, empty]) await control.query(`DROP DATABASE ${x.target.pathname.slice(1)}`); } finally { await control.end(); await rm(work, { recursive: true }); }
}
