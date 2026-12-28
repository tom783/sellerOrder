import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { id, insert } from "./g11-fixture.ts";
import { environment, guard, outcome } from "./g11-test-env.ts";
import { attempt, begin, claimTask, excluded, expire, home, orderTask, shop } from "./home-snapshot-facts-fixture.ts";

const migration = "20261228060000_home_snapshot_next_dispatch.sql";
const execute = promisify(execFile);
const work = await mkdtemp(join(tmpdir(), "sellerorder-next-dispatch-"));
const before = join(work, "before"), through = join(work, "through");
const e = await environment("homenext"), empty = await environment("homenextempty");
const dump = async (url: URL) => (await execute("pg_dump", ["--schema-only", "-d", url.toString()], { maxBuffer: 16e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const values = (state: string | null, at: string | null = null, reason: string | null = null) => ({
  next_dispatch_state: state, next_dispatch_at: at, next_dispatch_reason: reason,
});
const stored = (db: pg.Client, root: string) => db.query("SELECT next_dispatch_state,next_dispatch_at::text,next_dispatch_reason FROM read_snapshots WHERE id=$1", [root]).then(x => x.rows[0]);
const safe = "2030-01-01 00:00:00+00";
try {
  await mkdir(before);
  await mkdir(through);
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= migration)) {
    await copyFile(`migrations/${file}`, join(through, file));
    if (file < migration) await copyFile(`migrations/${file}`, join(before, file));
  }
  await e.migrate(before);
  await empty.migrate(through);
  const original = await dump(e.target), upgraded = await dump(empty.target);
  const db = await e.client(), app = await e.client("sellerorder_app"), cleanup = await e.client("sellerorder_cleanup");
  const a = await shop(db), b = await shop(db);
  const oldWriter = async () => {
    await begin(app, a);
    const { root } = await home(app, a, {}, [a.product]);
    await orderTask(app, a, root);
    await app.query("COMMIT");
    return root;
  };
  const oldRoot = await oldWriter();
  const rowStamp = async () => (await db.query("SELECT xmin::text,as_of::text FROM read_snapshots WHERE id=$1", [oldRoot])).rows[0];
  const node = async () => (await db.query("SELECT pg_relation_filenode('read_snapshots'::regclass) node")).rows[0].node;
  const kept = await rowStamp(), fileNode = await node();
  // 잠금·검증 시간용 합성 root. 실제 호환 확인은 앱이 완결한 oldRoot와 아래 root들에서 한다.
  await db.query("BEGIN; SET LOCAL session_replication_role=replica");
  await db.query(`INSERT INTO read_snapshots(seller_id,kind,as_of,expires_at,forget_at,request_fingerprint_version,request_fingerprint_salt,payload_purged_at)
    SELECT seller_id,kind,as_of-interval '2 days',expires_at-interval '2 days',forget_at-interval '2 days',request_fingerprint_version,sha256(convert_to('측정-'||n,'UTF8')),expires_at-interval '2 days'
    FROM read_snapshots CROSS JOIN generate_series(1,10000) n WHERE id=$1`, [oldRoot]);
  await db.query("COMMIT");

  // 같은 자료·SQL·역할로 앞뒤에서 guard의 SQLSTATE와 실패 근거를 대조한다.
  async function guards() {
    const missing = id();
    await begin(app, a);
    const { root, source } = await home(app, a, { excluded_order_count: 1 }, [a.product, a.other]);
    const good = () => orderTask(app, a, root);
    const task = (more: Record<string, unknown>) => orderTask(app, a, root, more);
    const x = (more: Record<string, unknown> = {}) => excluded(app, a, root, more);
    assert.equal(await attempt(app, good), undefined);
    assert.equal(await attempt(app, () => task({ product_ids: [a.product, a.other] })), undefined);
    assert.equal(await attempt(app, () => task({ product_ids: `[0:0]={${a.product}}`, exception_ids: `[-1:-1]={${a.cause}}` })), undefined);
    const cases = [
      ["23514", "처리 줄 전체 근거/상품 tenant 불일치", () => task({ snapshot_id: source })],
      ["23503", "같은 seller snapshot 필요", () => task({ snapshot_id: missing })],
      ["42501", "현재 seller snapshot 필요", () => task({ seller_id: b.seller })],
      ["23514", "처리 줄 전체 근거/상품 tenant 불일치", () => task({ product_ids: [b.product] })],
      ["23514", "처리 줄 전체 근거/상품 tenant 불일치", () => task({ product_ids: [a.product, a.product] })],
      ["23514", "처리 줄 전체 근거/상품 tenant 불일치", () => task({ product_ids: [a.third] })],
      ["23514", "처리 줄 전체 근거/상품 tenant 불일치", () => task({ product_ids: [null] })],
      ["23514", "처리 줄 전체 근거/상품 tenant 불일치", () => task({ exception_ids: null })],
      ["23514", "처리 줄 전체 근거/상품 tenant 불일치", () => task({ exception_ids: [b.cause] })],
      ["23514", "처리 줄 전체 근거/상품 tenant 불일치", () => task({ exception_ids: [a.cause, a.cause] })],
      ["0A000", "multidimensional", () => task({ exception_ids: [[a.cause]] })],
      ["23514", "처리 줄 전체 근거/상품 tenant 불일치", () => task({ listing_ids: [b.linkedListing] })],
      ["23514", "처리 줄 전체 근거/상품 tenant 불일치", () => task({ job_ids: [missing] })],
      ["23514", "처리 줄 전체 근거/상품 tenant 불일치", () => task({ product_ids: [b.product], target_id: b.linked })],
      ["23503", "처리 대상 tenant 불일치", () => task({ target_id: b.linked })],
      ["23503", "처리 대상 tenant 불일치", () => claimTask(app, a, root, { target_id: b.cancel })],
      ["23514", "할 일의 클레임 값과 원천 불일치", () => claimTask(app, a, root, { claim_state: "취소완료" })],
      ["23514", "할 일의 송장과 상품주문의 판 불일치", () => task({ shipment_id: a.shipment, order_revision: 999 })],
      ["23503", "빠진 상품주문 없음", () => x({ order_item_id: b.linked })],
      ["23514", "빠진 주문과 상품 불일치", () => x({ product_id: a.other })],
      ["23514", "연결된 주문의 상품 필요", () => x({ product_id: null })],
      ["23514", "이 주문이 들었던 차수 필요", () => x({ batch_id: b.today })],
      ["23514", "내일 이후 차수", () => x({ batch_id: a.tomorrow })],
      ["23514", "빠진 차수의 예정 시각 불일치", () => x({ batch_id: a.today, scheduled_at: safe })],
      ["23514", "빠진 칸 이름 위반", () => x({ reason: "template_required_empty", missing_columns: [" ", "수량"] })],
      ["23503", "read_snapshot_excluded_task_fk", () => x({ task_state: "available", task_id: missing })],
    ] as const;
    const found = [];
    for (const [code, message, run] of cases) {
      const err = await attempt(app, run);
      assert.equal(err?.code, code, message);
      assert((err.constraint ?? err.message).includes(message), err.message);
      found.push([err.code, err.constraint ?? err.message]);
    }
    for (const [order_item_id, product_id] of [[a.linked, a.product], [a.moved, a.other], [a.unset, null], [a.bare, null]]) {
      assert.equal(await attempt(app, () => x({ order_item_id, product_id })), undefined);
    }
    await app.query("ROLLBACK");
    return found;
  }
  const originalFailures = await guards();
  await begin(app, a);
  const inFlight = await home(app, a, {}, [a.product]);
  const waitingAt = performance.now();
  const moving = outcome(e.migrate(through));
  // 열린 홈이 root 잠금을 가진 동안 DDL이 실제로 기다렸는지 본다.
  for (let step = 0; ; step++) {
    const waiting = await db.query("SELECT 1 FROM pg_locks WHERE relation='read_snapshots'::regclass AND mode='AccessExclusiveLock' AND NOT granted");
    if (waiting.rowCount) break;
    assert(step < 150, "root DDL 잠금 대기 미검출");
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  const wait = performance.now() - waitingAt;
  await orderTask(app, a, inFlight.root);
  await app.query("COMMIT");
  const result = await moving;
  if (result.error) throw result.error;
  assert.equal(await dump(e.target), upgraded, "빈 DB와 앞 판에서 올린 DB의 스키마");
  assert.deepEqual(await rowStamp(), kept, "기존 행을 다시 쓰지 않음");
  assert.equal(await node(), fileNode, "root heap 파일을 다시 쓰지 않음");
  assert.deepEqual(await guards(), originalFailures);
  assert.deepEqual(await stored(db, oldRoot), values(null));
  assert.deepEqual(await stored(db, await oldWriter()), values(null));
  process.stdout.write(`통과 DDL root AccessExclusiveLock 대기 ${Math.round(wait)}ms 관측, 홈 저장과 DDL 모두 완료, root 10,000여 행 heap 유지, guard 전후 ${originalFailures.length}종\n`);

  const good = [values(null), values("unknown"), values("scheduled", safe), values("none", null, "no_enabled_time"), values("none", null, "none_within_year")];
  const roots: string[] = [];
  await db.query("SET TIME ZONE 'UTC'");
  for (const value of good) {
    await begin(app, a);
    const { root } = await home(app, a, { ...value, as_of: safe });
    const clock = await app.query("SELECT as_of=transaction_timestamp() same FROM read_snapshots WHERE id=$1", [root]);
    assert.equal(clock.rows[0].same, true);
    await app.query("COMMIT");
    roots.push(root);
    assert.deepEqual(await stored(db, root), value);
  }
  await begin(app, a);
  const invalid = [
    values(null, safe), values(null, null, "no_enabled_time"),
    values("unknown", safe), values("unknown", null, "no_enabled_time"),
    values("scheduled"), values("scheduled", "infinity"), values("scheduled", "-infinity"), values("scheduled", safe, "no_enabled_time"),
    values("none"), values("none", null, "other"), values("none", safe, "no_enabled_time"), values("other"),
  ];
  const reject = async (run: () => Promise<unknown>) => {
    const err = await attempt(app, run);
    assert.deepEqual([err?.code, err?.constraint], ["23514", "read_snapshots_next_dispatch"]);
  };
  for (const value of invalid) await reject(() => home(app, a, value));
  for (const value of good.slice(1)) {
    for (const kind of ["connection_rows", "sales"]) {
      await reject(() => insert(app, "read_snapshots", {
        ...a.s, kind, actor_user_id: a.user, visibility_digest: randomBytes(32), request_fingerprint_salt: randomBytes(32), ...value,
      }));
    }
    await reject(() => home(app, a, { kind: "products", ...value }));
  }
  const change = (client: pg.Client, root: string) => client.query("UPDATE read_snapshots SET next_dispatch_state='unknown',next_dispatch_at=NULL,next_dispatch_reason=NULL WHERE id=$1", [root]);
  assert.equal((await attempt(app, () => change(app, oldRoot)))?.code, "42501");
  await app.query("ROLLBACK");
  await begin(db, a, "sellerorder_owner");
  for (const root of [oldRoot, ...roots]) guard(await attempt(db, () => change(db, root)), "23514", "so_read_snapshot_guard", "읽기 snapshot 변경 금지");
  await db.query("ROLLBACK");

  await expire(db, [roots[2]!]);
  await begin(cleanup, a, "sellerorder_cleanup");
  assert.equal((await cleanup.query("SELECT so_cleanup_read_snapshots(1) n")).rows[0].n, 2);
  await cleanup.query("COMMIT");
  assert.deepEqual(await stored(db, roots[2]!), values(null));
  assert.equal((await db.query("SELECT payload_purged_at IS NOT NULL purged FROM read_snapshots WHERE id=$1", [roots[2]])).rows[0].purged, true);
  const still = roots[3]!;
  await begin(app, a);
  assert.deepEqual((await app.query("SELECT id FROM read_snapshots WHERE id=$1", [still])).rows, [{ id: still }]);
  await app.query("ROLLBACK");
  await begin(app, b);
  assert.equal(await stored(app, still), undefined);
  await app.query("ROLLBACK");

  // 서버를 먼저 옛 쓰기/읽기로 돌리고 DB를 되돌린다. 뿌리/토큰은 살고 새 값만 사라진다.
  await oldWriter();
  const tokens = (await db.query("SELECT id FROM read_snapshot_tokens WHERE snapshot_id=$1", [still])).rows;
  await execute("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: e.env });
  assert.equal(await dump(e.target), original);
  assert.equal((await outcome(stored(db, still))).error?.code, "42703");
  const afterDown = await oldWriter();
  await e.migrate(through);
  assert.equal(await dump(e.target), upgraded);
  assert.deepEqual(await stored(db, still), values(null));
  assert.deepEqual(await stored(db, afterDown), values(null));
  assert.deepEqual((await db.query("SELECT id FROM read_snapshot_tokens WHERE snapshot_id=$1", [still])).rows, tokens);
  for (const [table, key] of [["tasks", "id"], ["products", "product_id"]]) {
    const latestIndex = await db.query("SELECT indexrelid::regclass::text AS name FROM pg_index WHERE indrelid=$1::regclass ORDER BY indexrelid DESC LIMIT 1", [`read_snapshot_${table}`]);
    assert.equal(latestIndex.rows[0].name, `read_snapshot_${table}_zz_fk`);
    const plan = (await db.query(`EXPLAIN (GENERIC_PLAN) SELECT 1 FROM ONLY read_snapshot_${table} x WHERE seller_id=$1::uuid AND snapshot_id=$2::uuid AND ${key}=$3::uuid FOR KEY SHARE OF x`)).rows.map(x => x["QUERY PLAN"]).join("\n");
    assert(plan.includes(`read_snapshot_${table}_zz_fk`) && !plan.includes("Filter:"), plan);
  }
  process.stdout.write("통과 상태 조합·home 전용·공통 DB 시각·불변·만료 파기·구/신 호환·서버 우선 되돌리기·zz_fk 계획\n");
} finally {
  await e.close();
  await empty.close();
  await rm(work, { recursive: true });
}
