import assert from "node:assert/strict";
import { costContext, costSubject, revision, writeCost } from "./cost-test-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { blocked, guard, outcome, type environment } from "./g11-test-env.ts";

type Environment = Awaited<ReturnType<typeof environment>>;

// 대기자가 함수에 진입한 뒤 승자가 사건 시각을 잡아야 잠금 전 시각 변이를 구분한다.
export async function verifyCostLockTime(e: Environment) {
  const root = await e.client(), winner = await e.client("sellerorder_app"), waiter = await e.client("sellerorder_app");
  await root.query("BEGIN"); const who = await costSubject(root); await root.query("COMMIT");
  const expected = await revision(root, who.option);
  await winner.query("BEGIN"); await costContext(winner, who);
  await winner.query("SELECT so_lock_mutation_roots(ARRAY['products'],ARRAY[$1::uuid])", [who.product]);
  await waiter.query("BEGIN"); await costContext(waiter, who);
  const wp = (await winner.query("SELECT pg_backend_pid() pid")).rows[0].pid;
  const tp = (await waiter.query("SELECT pg_backend_pid() pid")).rows[0].pid;
  const waiting = outcome(writeCost(waiter, who.option, String(BigInt(expected) + 1n), 200));
  await blocked(e.control, tp, wp);
  const first = await writeCost(winner, who.option, expected, 100);
  await winner.query("COMMIT"); const second = await waiting;
  if (second.error) await waiter.query("ROLLBACK"); else await waiter.query("COMMIT");
  assert.ifError(second.error);
  assert.equal((await root.query("SELECT $1::timestamptz>$2::timestamptz increasing", [second.value!.recorded_at, first.recorded_at])).rows[0].increasing, true);
  process.stdout.write("통과 SC07-LOCK-TIME 대기자 함수 진입/실제 root 대기→승자 사건 시각→승자 commit→대기자 잠금 뒤 시각\n");
}

export async function verifyCostLockOrder(e: Environment) {
  const root = await e.client(), first = await e.client("sellerorder_app"), second = await e.client("sellerorder_app");
  await root.query("BEGIN"); const who = await costSubject(root); await root.query("COMMIT");
  await first.query("BEGIN"); await costContext(first, who);
  await first.query("SET LOCAL statement_timeout='2s'");
  await first.query("SELECT so_lock_mutation_roots(ARRAY['products'],ARRAY[$1::uuid])", [who.product]);
  await second.query("BEGIN"); await costContext(second, who);
  const fp = (await first.query("SELECT pg_backend_pid() pid")).rows[0].pid;
  const sp = (await second.query("SELECT pg_backend_pid() pid")).rows[0].pid;
  const waiting = outcome(writeCost(second, who.option, await revision(root, who.option), 100));
  await blocked(e.control, sp, fp);
  const acquired = await outcome(first.query("SELECT id FROM sale_options WHERE id=$1 FOR UPDATE", [who.option]));
  await first.query(acquired.error ? "ROLLBACK" : "COMMIT");
  const result = await waiting; await second.query(result.error ? "ROLLBACK" : "COMMIT");
  assert.ifError(acquired.error); assert.ifError(result.error);
  process.stdout.write("통과 SC13-ROOT-BEFORE-OPTION root 보유 A→공급가 B 실제 대기→A 옵션 잠금→commit, 교차 경합 순서 역전 없음\n");
}

export async function verifyCostInsertGuard(e: Environment) {
  const db = await e.client();
  try {
  await db.query("BEGIN"); const who = await costSubject(db); await costContext(db, who, "sellerorder_owner");
  await db.query("CREATE TEMP TABLE so_cost_write_context(cost_id uuid PRIMARY KEY,seller_id uuid,option_id uuid,approved_by uuid,amount_krw bigint,event_at timestamptz,initial_backfill boolean,transaction_id xid8) ON COMMIT DROP");
  const cost = id(), stamp = "2020-01-01T00:00:00Z";
  await db.query("INSERT INTO pg_temp.so_cost_write_context VALUES($1,$2,$3,$4,100,$5,true,pg_current_xact_id())", [cost, who.seller, who.option, who.user, stamp]);
  for (const field of ["amount", "time"] as const) {
    await db.query("SAVEPOINT mismatch");
    const r = await outcome(insert(db, "option_cost_versions", { id: cost, seller_id: who.seller, sale_option_id: who.option, approved_by: who.user, amount_krw: field === "amount" ? 200 : 100, recorded_at: field === "time" ? "2020-01-01T00:00:00.000001Z" : stamp, initial_backfill: true, value_state: "value" }));
    await db.query("ROLLBACK TO SAVEPOINT mismatch");
    guard(r.error, "23514", "so_option_cost_insert_guard", "서버 사건/승인 대표/값 불일치");
    process.stdout.write(`통과 SC14-INSERT-GUARD-${field.toUpperCase()} owner 직접 INSERT: 유효 owner 문맥의 ${field === "amount" ? "값" : "시각"}만 다른 행 거부\n`);
  }
  await insert(db, "option_cost_versions", { id: cost, seller_id: who.seller, sale_option_id: who.option, approved_by: who.user, amount_krw: 100, recorded_at: stamp, initial_backfill: true, value_state: "value" });
  await db.query("DELETE FROM pg_temp.so_cost_write_context WHERE cost_id=$1", [cost]);
  await db.query("COMMIT");
  assert.equal((await db.query("SELECT cost_contract_revision FROM option_cost_versions WHERE id=$1", [cost])).rows[0].cost_contract_revision, "SUPPLY-COST-1");
  process.stdout.write("통과 SC14-INSERT-GUARD 정상 owner 문맥/값/시각 대조군 commit\n");
  } finally { await db.query("ROLLBACK"); }
}
