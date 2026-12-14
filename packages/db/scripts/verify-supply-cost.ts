import assert from "node:assert/strict";
import { costContext, costSubject, revision, writeCost } from "./cost-test-fixture.ts";
import { flush, insert } from "./g11-fixture.ts";
import { environment, guard, outcome } from "./g11-test-env.ts";

const e = await environment("supplycost");
try {
  await e.migrate(); const root = await e.client();
  await root.query("BEGIN"); const a = await costSubject(root), b = await costSubject(root); await root.query("COMMIT");
  const db = await e.client("sellerorder_app"); await db.query("BEGIN"); await costContext(db, a);
  const before = await revision(db, a.option);
  const productBefore = (await db.query("SELECT mutation_revision FROM products WHERE id=$1", [a.product])).rows[0].mutation_revision;
  assert.equal((await db.query("SELECT * FROM so_option_cost_at($1,clock_timestamp())", [a.option])).rowCount, 0);
  const empty = await writeCost(db, a.option, before, null);
  assert.deepEqual(empty, { cost_version_id: null, mutation_revision: before, changed: false, amount_krw: null, value_state: null, recorded_at: null, effective_from: null });
  assert.deepEqual(await writeCost(db, a.option, before, null), empty);
  const first = await writeCost(db, a.option, before, 9000); assert(first.changed); assert.equal(first.effective_from, null);
  assert.equal(first.mutation_revision, String(BigInt(before) + 1n)); assert.match(first.recorded_at!, /\.\d{6}Z$/);
  assert.deepEqual(await writeCost(db, a.option, first.mutation_revision, 9000), { ...first, changed: false });
  assert.equal((await db.query("SELECT NOT EXISTS(SELECT 1 FROM option_cost_versions WHERE value_state='cleared') compatible")).rows[0].compatible, true);
  const next = await writeCost(db, a.option, first.mutation_revision, 9500);
  const clear = await writeCost(db, a.option, next.mutation_revision, null); assert.equal(clear.value_state, "cleared"); assert.equal(clear.effective_from, clear.recorded_at);
  assert.equal((await db.query("SELECT NOT EXISTS(SELECT 1 FROM option_cost_versions WHERE value_state='cleared') compatible")).rows[0].compatible, false);
  assert.deepEqual(await writeCost(db, a.option, clear.mutation_revision, null), { ...clear, changed: false });
  const reentry = await writeCost(db, a.option, clear.mutation_revision, 9500); assert(reentry.changed); assert.notEqual(reentry.cost_version_id, next.cost_version_id);
  const zero = await writeCost(db, a.option, reentry.mutation_revision, 0); assert.equal(zero.amount_krw, "0");
  assert.deepEqual(await writeCost(db, a.option, zero.mutation_revision, 0), { ...zero, changed: false });
  assert.equal(BigInt(zero.mutation_revision) - BigInt(before), 5n);
  assert.equal(BigInt((await db.query("SELECT mutation_revision FROM products WHERE id=$1", [a.product])).rows[0].mutation_revision) - BigInt(productBefore), 5n);
  assert.deepEqual((await db.query("SELECT count(*)::int n,count(*) FILTER(WHERE initial_backfill)::int initial,bool_and(cost_contract_revision='SUPPLY-COST-1') stamped FROM option_cost_versions WHERE sale_option_id=$1", [a.option])).rows[0], { n: 5, initial: 1, stamped: true });
  process.stdout.write("통과 SC03/R67 미입력·반복 clear·동일 숫자(0원 포함) 무변경, 비움 뒤 같은 숫자는 새 판, 옵션 단일 증분\n");

  for (const [at, delta, expected] of [[first.recorded_at, "-1 day", "9000"], [first.recorded_at, "0", "9000"], [next.recorded_at, "-1 microsecond", "9000"], [next.recorded_at, "0", "9500"], [clear.recorded_at, "-1 microsecond", "9500"], [clear.recorded_at, "0", null], [reentry.recorded_at, "-1 microsecond", null], [reentry.recorded_at, "0", "9500"], [zero.recorded_at, "-1 microsecond", "9500"], [zero.recorded_at, "0", "0"], [zero.recorded_at, "1 day", "0"]] as const) {
    const row = (await db.query("SELECT * FROM so_option_cost_at($1,$2::timestamptz+$3::interval)", [a.option, at, delta])).rows[0];
    assert(row); assert.equal(row.amount_krw, expected, `${at} ${delta}`);
  }
  assert.equal((await db.query("SELECT * FROM so_option_cost_at($1,NULL)", [a.option])).rowCount, 0);
  assert.equal((await db.query("SELECT * FROM so_option_cost_at($1,clock_timestamp())", [b.option])).rowCount, 0);
  const totals = (await db.query(`WITH sales(paid,amount) AS (VALUES ($2::timestamptz,15000),($3::timestamptz,12000),($4::timestamptz,10000))
    SELECT count(*) FILTER(WHERE c.amount_krw IS NULL)::int missing,sum(c.amount_krw)::text cost,sum(s.amount-c.amount_krw)::text difference
    FROM sales s LEFT JOIN LATERAL so_option_cost_at($1,s.paid) c ON true`, [a.option, first.recorded_at, clear.recorded_at, zero.recorded_at])).rows[0];
  assert.deepEqual(totals, { missing: 1, cost: "9000", difference: "16000" });
  const plan = (await db.query("EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) SELECT id,amount_krw FROM option_cost_versions WHERE seller_id=$1 AND sale_option_id=$2 AND (initial_backfill OR effective_from<=$3) ORDER BY effective_from DESC NULLS LAST LIMIT 1", [a.seller, a.option, clear.recorded_at])).rows[0];
  process.stdout.write(`SC04 작은 합성5판 조회 실행계획(운영 성능 보장 아님): ${JSON.stringify(plan)}\n`);
  process.stdout.write("통과 SC04/SC11 결제 µs 직전·정각·직후/과거 소급·비움·재입력·0원 및 같은 판매 부분집합 차액\n");
  async function negative(label: string, run: () => Promise<unknown>, code: string, name?: string, message?: string) {
    await db.query("SAVEPOINT bad"); const r = await outcome(run()); await db.query("ROLLBACK TO SAVEPOINT bad");
    if (name) guard(r.error, code, name, message!); else { assert(r.error, label); assert.equal(r.error.code, code); }
    process.stdout.write(`통과 ${label}: ${code}\n`);
  }
  await negative("SC09 오래된 clear도 CAS 먼저", () => writeCost(db, a.option, clear.mutation_revision, null), "40001", "so_write_option_cost", "옵션 CAS 충돌");
  await negative("SC10 음수", () => writeCost(db, a.option, zero.mutation_revision, -1), "23514", "so_write_option_cost", "안전 정수");
  await negative("SC10 안전 정수 초과", () => writeCost(db, a.option, zero.mutation_revision, "9007199254740992"), "23514", "so_write_option_cost", "안전 정수");
  await negative("SC10 타 seller 옵션", () => writeCost(db, b.option, 0, 100), "42501", "so_write_option_cost", "문맥 불일치");
  await negative("SC10 app 직접 INSERT", () => insert(db, "option_cost_versions", { seller_id: a.seller, sale_option_id: a.option, amount_krw: 1, recorded_at: new Date(), initial_backfill: true, approved_by: a.user }), "42501");
  await negative("SC10 UPDATE 불변", () => db.query("UPDATE option_cost_versions SET amount_krw=1 WHERE id=$1", [first.cost_version_id]), "42501");
  await negative("SC10 app 내부 경계 함수 불가", () => db.query("SELECT so_cost_boundary(NULL,clock_timestamp())"), "42501");
  const replayReference = { revision: clear.mutation_revision, cost: clear.cost_version_id };
  const original = (await db.query("SELECT amount_krw,value_state,to_char(recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') stamp FROM option_cost_versions WHERE id=$1", [replayReference.cost])).rows[0];
  assert.deepEqual(original, { amount_krw: null, value_state: "cleared", stamp: clear.recorded_at });
  assert.notEqual(replayReference.revision, zero.mutation_revision); assert.equal(empty.cost_version_id, null);
  await flush(db); await db.query("COMMIT");
  // New first-zero option and zero-backfill are independent of reentry.
  await db.query("BEGIN"); await costContext(db, b); const firstZero = await writeCost(db, b.option, await revision(db, b.option), 0);
  assert.equal(firstZero.effective_from, null);
  assert.equal((await db.query("SELECT amount_krw FROM so_option_cost_at($1,'1900-01-01Z')", [b.option])).rows[0].amount_krw, "0"); await db.query("COMMIT");
  assert.equal((await db.query("SELECT nullif(current_setting('app.seller_id',true),'') seller")).rows[0].seller, null);
  await root.query("BEGIN; SET LOCAL ROLE sellerorder_owner");
  await root.query("CREATE TEMP TABLE cost_shape_probe (LIKE public.option_cost_versions INCLUDING CONSTRAINTS INCLUDING DEFAULTS) ON COMMIT DROP");
  for (const [state, amount, initial, contract] of [["value", null, false, "SUPPLY-COST-1"], ["cleared", 0, false, "SUPPLY-COST-1"], ["cleared", null, true, "SUPPLY-COST-1"], ["value", -1, false, "SUPPLY-COST-1"], ["value", 1, false, "wrong"], ["cleared", null, false, null]] as const) {
    await root.query("SAVEPOINT shape");
    const r = await outcome(root.query("INSERT INTO cost_shape_probe(seller_id,sale_option_id,approved_by,amount_krw,value_state,cost_contract_revision,recorded_at,effective_from,initial_backfill) VALUES($1,$2,$3,$4,$5,$6,'2020-01-01Z',CASE WHEN $7 THEN NULL ELSE '2020-01-01Z'::timestamptz END,$7)", [a.seller, a.option, a.user, amount, state, contract, initial]));
    assert.equal(r.error?.code, "23514"); await root.query("ROLLBACK TO SAVEPOINT shape");
  }
  for (const at of ["2020-01-01T00:00:00Z", "2019-12-31T23:59:59Z"]) {
    await root.query("SAVEPOINT equal"); const r = await outcome(root.query("SELECT so_cost_boundary('2020-01-01Z',$1)", [at]));
    guard(r.error, "40001", "so_cost_boundary", "서버 시각 경계 재시도"); await root.query("ROLLBACK TO SAVEPOINT equal");
  }
  await root.query("SELECT so_cost_boundary('2020-01-01Z','2020-01-01T00:00:00.000001Z')");
  const denied = await outcome(insert(root, "option_cost_versions", { seller_id: a.seller, sale_option_id: a.option, amount_krw: 10, recorded_at: new Date(), initial_backfill: true, approved_by: a.user }));
  guard(denied.error, "23514", "so_option_cost_insert_guard", "제한 쓰기 문맥"); await root.query("ROLLBACK");
  await db.query("BEGIN"); await costContext(db, a); await db.query("CREATE TEMP TABLE so_cost_write_context(cost_id uuid) ON COMMIT DROP");
  const spoofed = await outcome(writeCost(db, a.option, zero.mutation_revision, 123)); guard(spoofed.error, "42501", "so_write_option_cost", "owner 쓰기 문맥"); await db.query("ROLLBACK");
  process.stdout.write("통과 SC08/SC09/SEC01 내부 동률·역행 거부·정밀 경계, 원 결과 참조 보존·원 무기록, owner 직접 우회 거부·문맥 소멸. HTTP/BE receipt 저장 미실행\n");
} finally { await e.close(); }
