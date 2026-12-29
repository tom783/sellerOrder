import assert from "node:assert/strict";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import { begin, excluded, home, orderTask, shop, type Refused, type Row } from "./home-snapshot-facts-fixture.ts";
import { ground, migration, mismatches } from "./home-quantity-unknown-fixture.ts";
import { environment, guard, outcome } from "./g11-test-env.ts";

// T277-355 홈 스냅샷이 quantity_unknown을 받는다(DB.md §30.12). 격리 PG17 전용. upgrade와 되돌리기는 verify-home-quantity-unknown-upgrade.ts.
const e = await environment("homequantity"), through = await mkdtemp(join(tmpdir(), "sellerorder-home-quantity-"));
const ok = (label: string) => process.stdout.write(`통과 ${label}\n`);
const X = "read_snapshot_excluded_orders", x = "read_snapshot_excluded";
try {
  // 뒤의 이관이 다른 까닭을 열어도 이 판의 기대를 그대로 본다.
  for (const file of (await readdir("migrations")).filter(f => f.endsWith(".sql") && f <= migration)) await copyFile(`migrations/${file}`, join(through, file));
  await e.migrate(through);
  const db = await e.client(), app = await e.client("sellerorder_app"), reader = await e.client("sellerorder_app");
  const a = await shop(db);

  // QN01 까닭마다의 짝
  await begin(app, a); const whole = await mismatches(app, a, "after"); await app.query("ROLLBACK");
  assert.deepEqual(whole.wrong, []);
  ok(`QN01 까닭 열둘의 상품·할 일 짝과 열지 않은 까닭: 저장 ${whole.accepted}종, 거부 ${whole.refused}종`);

  // QN02 앱 역할로 COMMIT까지. 미룬 수 검사와 FK는 COMMIT에서 돈다.
  const save = async (count: number, rows: (task: string) => Row[]) => {
    await begin(app, a); const { root } = await home(app, a, { excluded_order_count: count }, [a.product]), task = await orderTask(app, a, root);
    const done = await outcome((async () => { for (const row of rows(task)) await excluded(app, a, root, row); await app.query("COMMIT"); })());
    if (done.error) await app.query("ROLLBACK");
    return { root, task, error: done.error as Refused };
  };
  const q = { reason: "quantity_unknown", task_state: "uncollected" };
  const saved = await save(2, task => [{ ...q, task_state: "available", task_id: task, batch_id: a.today }, { ...q, order_item_id: a.item }]);
  assert.equal(saved.error, undefined);
  await begin(reader, a);
  assert.deepEqual((await reader.query(`SELECT order_item_id,reason,product_id,task_state,task_id,batch_id,missing_columns,ended_confirmed_at,listing_product_name FROM ${X} WHERE snapshot_id=$1 ORDER BY order_item_id=$2 DESC`, [saved.root, a.linked])).rows, [
    { order_item_id: a.linked, reason: "quantity_unknown", product_id: a.product, task_state: "available", task_id: saved.task, batch_id: a.today, missing_columns: null, ended_confirmed_at: null, listing_product_name: null },
    { order_item_id: a.item, reason: "quantity_unknown", product_id: a.product, task_state: "uncollected", task_id: null, batch_id: null, missing_columns: null, ended_confirmed_at: null, listing_product_name: null },
  ]);
  await reader.query("ROLLBACK");
  guard((await save(2, () => [q])).error, "23514", "so_read_snapshot_excluded_total", "행 수 불일치");
  assert.equal((await save(1, () => [{ ...q, order_item_id: a.moved, product_id: a.other }])).error?.constraint, `${x}_product_fk`, "이 스냅샷에 없는 상품");
  assert.equal((await save(1, () => [{ ...q, task_state: "available", task_id: saved.task }])).error?.constraint, `${x}_task_fk`, "다른 스냅샷의 할 일");
  ok("QN02 새 까닭 두 건을 앱 역할로 COMMIT하고 다른 연결에서 읽음. 수가 다르거나 이 스냅샷에 없는 상품·할 일이면 COMMIT에서 거부");

  // QN03 변이. 바뀐 것을 먼저 확인하고, 걸린 줄의 이름까지 본다. 한 transaction에서 바꾸고 되돌린다.
  const definition = async (name: string) => (await db.query("SELECT pg_get_constraintdef(oid) d FROM pg_constraint WHERE conrelid=$1::regclass AND conname=$2", [X, name])).rows[0]?.d as string | undefined;
  const body = async () => (await db.query("SELECT pg_get_functiondef('so_read_snapshot_excluded_guard'::regproc) d")).rows[0].d as string;
  // QN02가 저장한 행이 있어 새로 넣는 행만 보게 바꾼다(NOT VALID).
  const swap = (name: string, from: string, to: string) => async () => {
    const now = await definition(name) ?? ""; assert(now.includes(from), `${name}에 ${from} 없음`);
    await db.query(`ALTER TABLE ${X} DROP CONSTRAINT ${name}, ADD CONSTRAINT ${name} ${now.replace(from, to)} NOT VALID`); assert.notEqual(await definition(name), now);
  };
  const drop = (name: string) => async () => { assert(await definition(name)); await db.query(`ALTER TABLE ${X} DROP CONSTRAINT ${name}`); assert.equal(await definition(name), undefined); };
  const edit = (from: string, to: string) => async () => { const now = await body(); assert(now.includes(from), from); await db.query(now.replace(from, to)); assert.notEqual(await body(), now); };
  const reasons = `${X}_reason_check`, item = "'quantity_unknown'::text, ";
  const mutants: [label: string, change: () => Promise<unknown>, caught: string[]][] = [
    ["허용 값에서 quantity_unknown을 뺌", swap(reasons, item, ""), ["quantity_unknown, 상품 있음, available", "quantity_unknown, 상품 있음, uncollected", "새 까닭, 차수"]],
    ["ship_check도 엶", swap(reasons, item, `${item}'ship_check'::text, `), ['까닭 "ship_check"']],
    ["recipient_unavailable도 엶", swap(reasons, item, `${item}'recipient_unavailable'::text, `), ['까닭 "recipient_unavailable"']],
    ["까닭의 CHECK를 뺌", drop(reasons), ['까닭 ""', '까닭 "etc"', '까닭 "QUANTITY_UNKNOWN"']],
    ["상품이 있어야 하는 까닭에서 quantity_unknown을 뺌", swap(`${x}_product`, item, ""), ["quantity_unknown, 상품 모름, available", "quantity_unknown, 상품 모름, uncollected"]],
    ["할 일이 없음일 수 없다는 CHECK를 뺌", drop(`${x}_task_required`), ["quantity_unknown, 상품 있음, none"]],
    ["할 일 CHECK가 모든 까닭에 걸림", swap(`${x}_task_required`, " OR (reason <> 'quantity_unknown'::text)", ""), ["recheck_failed, 상품 있음, none", "cancel_requested, 상품 있음, none"]],
    ["빠진 칸의 CHECK를 뺌", drop(`${x}_columns`), ["새 까닭, 빠진 칸"]],
    ["끝난 때의 CHECK를 뺌", drop(`${x}_ended`), ["새 까닭, 끝난 때"]],
    ["할 일 ID의 CHECK를 뺌", drop(`${x}_task`), ["새 까닭, 할 일 없이 있음", "새 까닭, 읽지 못했는데 할 일"]],
    ["guard가 연결된 주문의 상품을 묻지 않음", edit("RAISE EXCEPTION '연결된 주문의 상품 필요' USING ERRCODE='23514'", "NULL"), ["새 까닭, 연결된 주문에 상품 없음", "새 까닭, 옵션 없이 연결만 있는데 상품 없음"]],
    ["guard가 상품과 주문을 견주지 않음", edit("RAISE EXCEPTION '빠진 주문과 상품 불일치' USING ERRCODE='23514'", "NULL"), ["새 까닭, 옵션도 연결도 아닌 상품"]],
    ["guard가 새 까닭에 주문의 옵션 상품을 받지 않음", edit("NEW.reason<>'mapping_required' AND", "NEW.reason NOT IN ('mapping_required','quantity_unknown') AND"), ["새 까닭, 연결을 바꾼 주문의 옵션 상품", "새 까닭, 연결을 끊은 주문의 옵션 상품"]],
  ];
  const trial = async (client: pg.Client, change?: () => Promise<unknown>) => {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    try {
      if (change) await change();
      await client.query("SET LOCAL ROLE sellerorder_app"); await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]);
      return (await mismatches(client, a, "after")).wrong;
    } finally { await client.query("ROLLBACK"); }
  };
  assert.deepEqual(await trial(db), [], "바꾸지 않은 판");
  for (const [label, change, caught] of mutants) {
    const wrong = await trial(db, change);
    for (const name of caught) assert(wrong.some(w => w.startsWith(`${name}: `)), `${label}: "${name}"이 걸리지 않음\n${wrong.join("\n")}`);
    process.stdout.write(`  변이 "${label}": ${wrong.length}줄이 걸림\n`);
  }
  assert.deepEqual(await trial(db), [], "되돌린 판");
  await begin(app, a); await ground(app, a); await app.query("ROLLBACK");
  ok(`QN03 변이 ${mutants.length}종이 모두 적힌 줄에서 걸림`);
} finally { await e.close(); await rm(through, { recursive: true }); }
