import assert from "node:assert/strict";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import { begin, claimTask, home, shop, type Refused, type Row } from "./home-snapshot-facts-fixture.ts";
import { check, CLAIM, fresh, migration, mismatches, resend, SUPPLIER, VALUES } from "./home-self-ship-resend-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";

// T277-375 홈 스냅샷이 직접 출고 재발송의 두 값을 받는다(DB.md §30.13). 격리 PG17 전용. upgrade와 되돌리기는 verify-home-self-ship-resend-upgrade.ts.
const e = await environment("homeselfship"), through = await mkdtemp(join(tmpdir(), "sellerorder-home-self-ship-"));
const ok = (label: string) => process.stdout.write(`통과 ${label}\n`);
const T = "read_snapshot_tasks";
try {
  // 뒤의 이관이 다른 값을 열어도 이 판의 기대를 그대로 본다.
  for (const file of (await readdir("migrations")).filter(f => f.endsWith(".sql") && f <= migration)) await copyFile(`migrations/${file}`, join(through, file));
  await e.migrate(through);
  const db = await e.client(), app = await e.client("sellerorder_app"), reader = await e.client("sellerorder_app");
  const a = await resend(db, await shop(db));

  // SR01 값마다의 짝
  await begin(app, a); const whole = await mismatches(app, a, "after"); await app.query("ROLLBACK");
  assert.deepEqual(whole.wrong, []);
  ok(`SR01 재발송 상태의 값, 교환의 claim_check 짝, 공급처 짝: 저장 ${whole.accepted}종, 거부 ${whole.refused}종`);

  // SR02 앱 역할로 COMMIT하고 다른 연결에서 읽는다. 한 줄이 거부되면 홈 전체가 남지 않는다.
  const save = async (row: Row) => {
    await begin(app, a); const { root } = await home(app, a, {}, [a.product]);
    const done = await outcome((async () => { await claimTask(app, a, root, check(a, row)); await app.query("COMMIT"); })());
    if (done.error) await app.query("ROLLBACK");
    return { root, error: done.error as Refused };
  };
  const read = async (root: string) => {
    await begin(reader, a); const rows = (await reader.query(`SELECT target_id,claim_type,claim_task,claim_state,replacement_state,detail_supplier_id FROM ${T} WHERE snapshot_id=$1`, [root])).rows, roots = (await reader.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [root])).rows[0].n;
    await reader.query("ROLLBACK"); return { rows, roots };
  };
  for (const [replacement_state, detail_supplier_id] of [["none", null], ["stopped", null], ["shipped", a.supplier], ["self_ship_shipped", null], ["self_ship_tracking_pending", null], [null, null]] as const) {
    const saved = await save({ replacement_state, detail_supplier_id }); assert.equal(saved.error, undefined, `${replacement_state}`);
    assert.deepEqual(await read(saved.root), { rows: [{ target_id: a.exchange, claim_type: "exchange", claim_task: "claim_check", claim_state: "재발송대기", replacement_state, detail_supplier_id }], roots: 1 });
  }
  for (const [row, constraint] of [[{ replacement_state: "self_ship" }, VALUES], [{ replacement_state: "" }, VALUES], ...fresh.flatMap(replacement_state => [[{ replacement_state, detail_supplier_id: a.supplier }, SUPPLIER], [{ replacement_state, claim_task: "collection_notice" }, CLAIM]])] as [Row, string][]) {
    const refused = await save(row); assert.deepEqual([refused.error?.code, refused.error?.constraint], ["23514", constraint]);
    assert.deepEqual(await read(refused.root), { rows: [], roots: 0 });
  }
  ok("SR02 값 다섯과 NULL을 앱 역할로 COMMIT하고 다른 연결에서 같은 값으로 읽음. 거부한 홈은 남지 않음");

  // SR03 변이. 바뀐 것을 먼저 확인하고, 걸린 줄의 이름까지 본다. 한 transaction에서 바꾸고 되돌린다.
  const definition = async (name: string) => (await db.query("SELECT pg_get_constraintdef(oid) d FROM pg_constraint WHERE conrelid=$1::regclass AND conname=$2", [T, name])).rows[0]?.d as string | undefined;
  // SR02가 저장한 행이 있어 새로 넣는 행만 보게 바꾼다(NOT VALID).
  const swap = (name: string, from: string, to: string) => async () => {
    const now = await definition(name) ?? ""; assert(now.includes(from), `${name}에 ${from} 없음: ${now}`);
    await db.query(`ALTER TABLE ${T} DROP CONSTRAINT ${name}, ADD CONSTRAINT ${name} ${now.replace(from, to)} NOT VALID`); assert.notEqual((await definition(name))!.replace(" NOT VALID", ""), now);
  };
  const drop = (name: string) => async () => { assert(await definition(name)); await db.query(`ALTER TABLE ${T} DROP CONSTRAINT ${name}`); assert.equal(await definition(name), undefined); };
  const pending = "'self_ship_tracking_pending'::text", shipped = "'self_ship_shipped'::text";
  const mutants: [label: string, change: () => Promise<unknown>, caught: string[]][] = [
    ["허용 값에서 self_ship_shipped를 뺌", swap(VALUES, `${shipped}, `, ""), ["연결됨, self_ship_shipped", "연결되지 않음, self_ship_shipped"]],
    ["허용 값에서 self_ship_tracking_pending을 뺌", swap(VALUES, `, ${pending}`, ""), ["연결됨, self_ship_tracking_pending", "연결되지 않음, self_ship_tracking_pending"]],
    ["정해지지 않은 etc도 받음", swap(VALUES, pending, `${pending}, 'etc'::text`), ['값 "etc"']],
    ["정해지지 않은 self_ship도 받음", swap(VALUES, pending, `${pending}, 'self_ship'::text`), ['값 "self_ship"']],
    ["값의 CHECK를 뺌", drop(VALUES), ['값 ""', '값 "SELF_SHIP_SHIPPED"', '값 "self_ship_tracking_pending "']],
    ["claim_task 짝을 뺌", drop(CLAIM), fresh.flatMap(v => [`${v}, 취소의 클레임 확인`, `${v}, 교환의 collection_notice`, `${v}, 클레임이 아닌 할 일`])],
    ["claim_task 짝에서 claim_check를 묻지 않음", swap(CLAIM, "(NOT (claim_task IS DISTINCT FROM 'claim_check'::text))", "true"), fresh.flatMap(v => [`${v}, 교환의 collection_notice`, `${v}, 교환의 null`])],
    ["claim_task 짝에서 교환을 묻지 않음", swap(CLAIM, "(NOT (claim_type IS DISTINCT FROM 'exchange'::text))", "true"), fresh.flatMap(v => [`${v}, 취소의 클레임 확인`, `${v}, 반품의 클레임 확인`])],
    ["claim_task 짝을 새 두 값에는 풂", swap(CLAIM, "(replacement_state IS NULL)", `(replacement_state IS NULL) OR (replacement_state = ANY (ARRAY[${shipped}, ${pending}]))`), fresh.map(v => `${v}, 클레임이 아닌 할 일`)],
    ["공급처 짝을 뺌", drop(SUPPLIER), fresh.flatMap(v => [`${v}와 공급처`, `연결되지 않음, ${v}와 공급처`])],
    ["공급처 짝에서 self_ship_shipped를 뺌", swap(SUPPLIER, `${shipped}, `, ""), ["self_ship_shipped와 공급처"]],
    ["공급처 짝에서 self_ship_tracking_pending을 뺌", swap(SUPPLIER, `, ${pending}`, ""), ["self_ship_tracking_pending와 공급처"]],
    ["공급처 짝이 shipped에도 걸림", swap(SUPPLIER, shipped, `'shipped'::text, ${shipped}`), ["연결됨, shipped와 공급처"]],
    ["공급처 짝이 모든 할 일에 걸림", swap(SUPPLIER, "(replacement_state IS NULL) OR ", "(replacement_state IS NOT NULL) AND "), ["cancel_before_shipping의 공급처", "클레임이 아닌 할 일의 공급처"]],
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
  ok(`SR03 변이 ${mutants.length}종이 모두 적힌 줄에서 걸림`);
} finally { await e.close(); await rm(through, { recursive: true }); }
