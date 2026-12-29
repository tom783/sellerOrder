import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { begin, excluded, home, orderTask, shop, type Refused, type Row, type Shop } from "./home-snapshot-facts-fixture.ts";
import { migration, mismatches } from "./home-quantity-unknown-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";

// T277-355 앞 판의 홈이 있는 DB에서 올리기, 되돌리기(새 까닭이 없을 때와 있을 때), 홈을 저장하는 중의 이관(DB.md §30.12). 격리 PG17 전용.
const execute = promisify(execFile), ok = (label: string) => process.stdout.write(`통과 ${label}\n`);
const e = await environment("homequantityup"), empty = await environment("homequantityempty"), work = await mkdtemp(join(tmpdir(), "sellerorder-home-quantity-"));
const upto = async (last: boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir("migrations")).filter(f => f.endsWith(".sql") && (f < migration || last && f === migration))) await copyFile(`migrations/${f}`, join(dir, f)); return dir; };
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const X = "read_snapshot_excluded_orders", tables = ["read_snapshots", "read_snapshot_tokens", "read_snapshot_coverage", "read_snapshot_products", "read_snapshot_tasks", X];
try {
  const [before, through] = await Promise.all([upto(false), upto(true)]);
  await Promise.all([e.migrate(before), empty.migrate(through)]);
  const db = await e.client(), app = await e.client("sellerorder_app"), watch = await e.client();
  const a = await shop(db), b = await shop(db);
  const original = await dump(e.target), fresh = await dump(empty.target); assert.notEqual(original, fresh);
  const down = () => execute("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: e.env });
  const save = async (who: Shop, rows: (task: string) => Row[]) => {
    await begin(app, who); const { root } = await home(app, who, { excluded_order_count: rows("").length }, [who.product]), task = await orderTask(app, who, root);
    const done = await outcome((async () => { for (const row of rows(task)) await excluded(app, who, root, row); await app.query("COMMIT"); })());
    if (done.error) await app.query("ROLLBACK");
    return { root, error: done.error as Refused };
  };
  // 행이 다시 쓰이면 xmin이나 ctid가 달라진다.
  const rows = async (except: string[] = []) => { const found: Record<string, unknown[]> = {}; for (const t of tables) found[t] = (await db.query(`SELECT x.xmin::text,x.ctid::text,to_jsonb(x) r FROM ${t} x WHERE NOT (to_jsonb(x)->>$2=ANY($1::text[])) ORDER BY id`, [except, t === "read_snapshots" ? "id" : "snapshot_id"])).rows; return found; };
  const matrix = async (side: "before" | "after") => { await begin(app, a); const got = await mismatches(app, a, side); await app.query("ROLLBACK"); assert.deepEqual(got.wrong, [], side); return got; };
  const now = new Date().toISOString(), q = { reason: "quantity_unknown", task_state: "uncollected" };

  // QU01 앞 판: 새 까닭은 저장할 수 없고 홈 전체가 되돌려진다. 나머지 까닭의 홈을 둔 채 올린다.
  const kept = await save(a, task => [{ reason: "mapping_required", task_state: "available", task_id: task }, { reason: "recheck_failed", order_item_id: a.item }]), done = await save(a, () => [{ reason: "marketplace_canceled", ended_confirmed_at: now }]), theirs = await save(b, () => [{ reason: "template_required_empty", missing_columns: ["받는 곳"], task_state: "uncollected" }]);
  assert.deepEqual([kept.error, done.error, theirs.error], [undefined, undefined, undefined]);
  const stored = await rows(), denied = await save(a, () => [q]);
  assert.deepEqual([denied.error?.code, denied.error?.constraint], ["23514", `${X}_reason_check`]); assert.deepEqual(await rows(), stored, "실패한 홈은 남지 않음");
  const first = await matrix("before"), files = async () => (await db.query("SELECT pg_relation_filenode($1::regclass) n", [X])).rows[0].n, file = await files();
  await e.migrate(through); await e.migrate(through);
  assert.equal(await dump(e.target), fresh, "빈 DB와 upgrade의 구조"); assert.deepEqual([await rows(), await files()], [stored, file], "기존 행과 파일을 다시 쓰지 않음");
  assert.equal((await db.query("SELECT count(*)::int n FROM pg_constraint WHERE conrelid=$1::regclass AND NOT convalidated", [X])).rows[0].n, 0);
  const second = await matrix("after");
  ok(`QU01 앞 판은 새 까닭을 23514로 거부(저장 ${first.accepted}, 거부 ${first.refused}), 올린 뒤 저장(저장 ${second.accepted}, 거부 ${second.refused}). 앞 판의 까닭은 결과가 같고 기존 행은 그대로`);

  // QU02 새 까닭의 행이 없으면 되돌리기는 아무 홈도 지우지 않는다.
  await down(); assert.equal(await dump(e.target), original); assert.deepEqual(await rows(), stored); await matrix("before");
  await e.migrate(through); assert.equal(await dump(e.target), fresh); assert.deepEqual(await rows(), stored);
  ok("QU02 새 까닭이 없을 때 되돌리고 다시 올려도 홈이 그대로이고 구조가 같음");

  // QU03 새 까닭이 든 홈은 토큰까지 통째로 지운다. 같은 판매자의 다른 홈과 다른 판매자의 홈은 그대로다.
  const mixed = await save(a, task => [{ ...q, task_state: "available", task_id: task }, { reason: "recheck_failed", order_item_id: a.item }]), alone = await save(b, () => [q]);
  assert.deepEqual([mixed.error, alone.error], [undefined, undefined]);
  const survivors = await rows([mixed.root, alone.root]), business = async () => (await db.query("SELECT (SELECT jsonb_agg(to_jsonb(i)||jsonb_build_object('x',i.xmin::text) ORDER BY id) FROM order_items i) i,(SELECT jsonb_agg(to_jsonb(p)||jsonb_build_object('x',p.xmin::text) ORDER BY id) FROM po_exclusions p) p")).rows[0], work3 = await business();
  await down(); assert.equal(await dump(e.target), original); assert.deepEqual(await rows(), survivors); assert.deepEqual(await business(), work3, "주문과 제외 기록은 그대로");
  assert.equal((await db.query(`SELECT count(*)::int n FROM read_snapshots s WHERE excluded_order_count<>(SELECT count(*) FROM ${X} x WHERE x.snapshot_id=s.id)`)).rows[0].n, 0, "남은 홈의 수와 행이 맞음");
  assert.equal((await save(a, () => [q])).error?.constraint, `${X}_reason_check`); assert.equal((await save(a, () => [{ reason: "mapping_required" }])).error, undefined, "되돌린 뒤 홈을 다시 만듦");
  await e.migrate(through); assert.equal(await dump(e.target), fresh); assert.equal((await save(a, () => [q])).error, undefined); await matrix("after");
  ok("QU03 새 까닭이 든 홈 둘만 토큰까지 지우고 되돌림. 나머지 홈, 주문, 제외 기록은 그대로이고 다시 올리면 저장됨");

  // QU04 두 세션: 홈의 root를 저장한 뒤 빠진 주문을 넣기 전에 이관이 온다. 서로 기다리지 않고(40P01) 둘 다 끝난다.
  const here = (await db.query("SELECT current_database() d")).rows[0].d as string;
  const during = async (label: string, move: () => Promise<unknown>, waits: boolean, row: Row) => {
    await begin(app, a); const { root } = await home(app, a, { excluded_order_count: 1 }, [a.product]), moving = outcome(move());
    if (waits) for (let n = 0; Number((await watch.query("SELECT count(*) n FROM pg_locks l JOIN pg_database d ON d.oid=l.database WHERE d.datname=$1 AND NOT l.granted", [here])).rows[0].n) === 0; n++) { assert(n < 200, `${label}: 이관이 기다리지 않음`); await new Promise(next => setTimeout(next, 20)); }
    else assert.equal((await moving).error, undefined, `${label}: root만 잡은 홈을 기다리지 않음`);
    const saved = await outcome((async () => { await excluded(app, a, root, row); await app.query("COMMIT"); })()); if (saved.error) await app.query("ROLLBACK");
    assert.deepEqual([saved.error?.message, (await moving).error?.message], [undefined, undefined], label);
    return Number((await db.query("SELECT count(*) n FROM read_snapshots WHERE id=$1", [root])).rows[0].n);
  };
  assert.equal(await during("되돌리기", down, true, q), 0, "기다리는 사이 저장된 새 까닭의 홈도 지움"); assert.equal(await dump(e.target), original);
  assert.equal(await during("올리기", () => e.migrate(through), false, q), 1, "올린 뒤에는 이미 열린 홈도 새 까닭을 저장"); assert.equal(await dump(e.target), fresh);
  assert.equal(await during("다른 까닭의 홈을 저장하는 중의 되돌리기", down, true, { reason: "mapping_required" }), 1);
  ok("QU04 홈을 저장하는 중에 되돌리고 올려도 교착하지 않고, 그 사이 저장된 새 까닭도 앞 판에 남지 않음");
} finally { await e.close(); await empty.close(); await rm(work, { recursive: true }); }
