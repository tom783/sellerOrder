import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { stage } from "./dispatch-calendar-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { bound, changed, readyKnown, readyOnly, written } from "./schedule-count-fixture.ts";

// T277-301 자료가 있는 앞 판에서 올리기, 옛 서버의 INSERT, 되돌리기와 다시 적용(DB.md §22.9). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const MINE = "20261228040000_home_dispatch_ready.sql", source = new URL("../migrations/", import.meta.url), execute = promisify(execFile), work = await mkdtemp(join(tmpdir(), "sellerorder-ready-")), ok = (text: string) => process.stdout.write(`통과 ${text}\n`);
const upto = async (last: (file: string) => boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && last(f))) await copyFile(new URL(f, source), join(dir, f)); return dir; };
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const before = await upto(f => f < MINE), after = await upto(f => f <= MINE), t = await stage("readyup", before), empty = await environment("readyempty"), { db, app, a } = t;
type Refused = (Error & { stdout?: string; stderr?: string }) | undefined;
type Sale = [on_sale: boolean | null, ready?: boolean | null];
const now = written("remaining"), past = changed(now, readyKnown, readyOnly);
try {
  await t.begin(db); const goods = [a.product, await t.supplier().then(s => t.option(db, s)).then(g => g.product), await t.supplier().then(s => t.option(db, s)).then(g => g.product)].toSorted(); await db.query("COMMIT");
  const product = (c: pg.Client, root: string, n: number, [on_sale, ready]: Sale) => insertProduct(c, root, n, { on_sale, ...(ready === undefined ? {} : { dispatch_ready: ready }) });
  const insertProduct = (c: pg.Client, root: string, n: number, more: Record<string, unknown>) => t.insert(c, "read_snapshot_products", { seller_id: a.seller, snapshot_id: root, product_id: goods[n], product_name: "합성", normalized_name: "합성", registered_position: n + 1, urgent_position: n + 1, work_position: n + 1, ...more });
  const save = async (...sale: Sale[]) => { await t.begin(app, a, "REPEATABLE READ"); const root = await t.home(app); for (const [n, x] of sale.entries()) await product(app, root, n, x); await app.query("COMMIT"); return root; };
  const count = async (root: string, sql = now) => { await t.begin(app); const n = (await app.query(bound(sql, { seller: a.seller, snapshot: root }))).rows[0].remaining as string | null; await app.query("COMMIT"); return n; };
  const rows = async () => (await db.query("SELECT to_jsonb(p)-'dispatch_ready' r,xmin::text FROM read_snapshot_products p ORDER BY id")).rows;
  const policies = async () => (await db.query("SELECT (SELECT jsonb_agg(to_jsonb(p) ORDER BY policyname) FROM pg_policies p WHERE tablename='read_snapshot_products') p,(SELECT relacl::text FROM pg_class WHERE oid='read_snapshot_products'::regclass) acl,(SELECT jsonb_agg(indexrelid::text ORDER BY indexrelid) FROM pg_index WHERE indrelid='read_snapshot_products'::regclass) i,(SELECT jsonb_agg(tgname ORDER BY tgname) FROM pg_trigger WHERE tgrelid='read_snapshot_products'::regclass) t")).rows[0];
  const rollback = async () => { const r = (await outcome(execute("dbmate", ["--migrations-dir", after, "--no-dump-schema", "rollback"], { env: t.e.env }))).error as Refused; return r ? `${r.stdout ?? ""}${r.stderr ?? ""}` : "됨"; };

  // RU01 앞 판의 홈 셋: 판매 중 둘, 판매 중이 아닌 것만, 판매 중을 모름. 앞 판의 식으로는 2, 0, 모름이다.
  const sold = await save([true], [true], [false]), stopped = await save([false], [false]), unknown = await save([null]);
  assert.deepEqual([await count(sold, past), await count(stopped, past), await count(unknown, past)], ["2", "0", null]);
  const schema = await dump(t.e.target), kept = await rows(), rules = await policies();
  // 홈이 상품을 저장하는 중이면 5초 뒤 실패하고 남는 것이 없다. 뿌리만 저장한 홈은 막지도 막히지도 않는다.
  await t.begin(app, a, "REPEATABLE READ"); const slow = await t.home(app); await product(app, slow, 0, [true]); const busy = (await outcome(t.e.migrate(after))).error as Refused; assert(busy?.stderr?.includes("lock timeout"), busy?.stderr); await app.query("ROLLBACK"); assert.equal(await dump(t.e.target), schema);
  await t.begin(app, a, "REPEATABLE READ"); const open = await t.home(app); await t.e.migrate(after); await product(app, open, 0, [true]); await app.query("COMMIT");
  await empty.migrate(after); const bare = await empty.client(); await bare.query("SET ROLE sellerorder_owner"); await bare.query(await readFile(new URL("./dispatch-calendar-ref.sql", import.meta.url), "utf8")); // 시험 기반이 심는 참조 함수
  const upgraded = await dump(t.e.target); assert.equal(upgraded, await dump(empty.target), "빈 DB와 upgrade의 구조");
  assert.deepEqual((await rows()).filter(r => r.r.snapshot_id !== open), kept, "있던 행은 다시 쓰지 않음"); assert.deepEqual(await policies(), rules, "정책·권한·색인·trigger 그대로");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_products WHERE dispatch_ready IS NOT NULL")).rows[0].n, 0);
  assert.deepEqual([await count(sold), await count(stopped), await count(unknown), await count(open)], [null, "0", null, null]);
  ok("RU01 자료가 있는 앞 판에서 올려도 있던 행은 그대로이고 준비됨은 NULL. 앞 판에서 만든 홈의 N은 판매 중 상품이 있으면 모름, 없으면 0. 상품을 저장하는 중이면 lock_timeout으로 실패하고 남는 것이 없음");

  // RU02 옛 서버의 INSERT는 새 열 없이 저장되고 모름이다. 새 서버의 홈은 숫자다. 옛 서버의 식은 새 홈을 전과 같이 읽는다.
  const legacy = await save([true], [false]), fresh = await save([true, true], [true, false], [false, null]);
  assert.deepEqual([await count(legacy), await count(legacy, past), await count(fresh), await count(fresh, past)], [null, "1", "1", "2"]);
  ok("RU02 새 열을 모르는 서버의 INSERT는 그대로 저장되고 N은 모름, 새 서버의 홈은 숫자");

  // RU03 되돌리기. 값이 있어도 되돌아가고 열만 잃는다. 상품을 저장하는 중이면 되돌리지 못한다. 다시 올리면 남아 있던 홈은 모름이다.
  await t.begin(app, a, "REPEATABLE READ"); await product(app, await t.home(app), 0, [true, true]); const waiting = await rollback(); assert(waiting.includes("lock timeout"), waiting); await app.query("ROLLBACK"); assert.equal(await dump(t.e.target), upgraded);
  const held = await rows(); assert.equal(await rollback(), "됨"); assert.equal(await dump(t.e.target), schema); assert.deepEqual(await rows(), held); assert.deepEqual([await count(fresh, past), await count(sold, past)], ["2", "2"]);
  await save([true]); await t.e.migrate(after); assert.equal(await dump(t.e.target), upgraded); assert.deepEqual([await count(fresh), await count(await save([true, true], [true, false]))], [null, "1"]);
  ok("RU03 되돌리면 구조가 앞 판과 글자까지 같고 행은 남음. 다시 올리면 처음과 같고 남아 있던 홈은 모름, 새 홈은 숫자");
} finally { await t.e.close(); await empty.close(); await rm(work, { recursive: true }); }
