import assert from "node:assert/strict";
import { costContext, costSubject, revision, writeCost } from "./cost-test-fixture.ts";
import { environment, blocked, guard, outcome } from "./g11-test-env.ts";
import { id, insert } from "./g11-fixture.ts";

const e = await environment("costrace");
try {
  await e.migrate(); const root = await e.client(), left = await e.client("sellerorder_app"), right = await e.client("sellerorder_app");
  const lp = (await left.query("SELECT pg_backend_pid() pid")).rows[0].pid, rp = (await right.query("SELECT pg_backend_pid() pid")).rows[0].pid;
  assert.notEqual(lp, rp); process.stdout.write(`SC06 실제 app 세션 PID ${lp}/${rp}\n`);
  for (const mode of ["initial", "initialrollback", "clearfirst", "valuefirst", "noop"] as const) {
    await root.query("BEGIN"); const who = await costSubject(root); await costContext(root, who, "sellerorder_owner");
    if (["clearfirst", "valuefirst", "noop"].includes(mode)) await writeCost(root, who.option, await revision(root, who.option), 9000);
    await root.query("COMMIT");
    await left.query("BEGIN"); await costContext(left, who); await right.query("BEGIN"); await costContext(right, who);
    const expected = await revision(left, who.option);
    const first = await writeCost(left, who.option, expected, mode === "clearfirst" ? null : mode === "noop" ? 9000 : 9500);
    const waiting = outcome(writeCost(right, who.option, expected, mode === "valuefirst" ? null : mode === "noop" ? 9000 : 10000));
    await blocked(e.control, rp, lp);
    await left.query(mode === "initialrollback" ? "ROLLBACK" : "COMMIT"); const second = await waiting;
    if (mode === "initialrollback" || mode === "noop") {
      assert.ifError(second.error); assert.equal(second.value!.changed, mode !== "noop"); await right.query("COMMIT");
    } else { guard(second.error, "40001", "so_write_option_cost", "옵션 CAS 충돌"); await right.query("ROLLBACK"); }
    const actual = (await root.query("SELECT count(*)::int n,count(*) FILTER(WHERE initial_backfill)::int initial FROM option_cost_versions WHERE sale_option_id=$1", [who.option])).rows[0];
    assert.equal(actual.initial, 1); assert.equal(actual.n, mode === "clearfirst" || mode === "valuefirst" ? 2 : 1);
    assert.equal(await revision(root, who.option), mode === "noop" ? expected : String(BigInt(expected) + 1n));
    if (mode === "noop") assert.equal(first.changed, false);
    process.stdout.write(`통과 SC06 ${mode}: 실제 Lock 대기, 단일 승자/rollback 인계/무변경 및 최초판 1회\n`);
  }
  // Start the waiting transaction first, then advance the history behind its root lock.
  await root.query("BEGIN"); const who = await costSubject(root); await root.query("COMMIT");
  await right.query("BEGIN"); await costContext(right, who);
  const began = (await right.query("SELECT transaction_timestamp()::text at")).rows[0].at;
  await left.query("BEGIN"); await costContext(left, who);
  const first = await writeCost(left, who.option, await revision(left, who.option), 100);
  const waiting = outcome(writeCost(right, who.option, first.mutation_revision, 200)); await blocked(e.control, rp, lp);
  await left.query("COMMIT"); const result = await waiting; assert.ifError(result.error); await right.query("COMMIT");
  const times = (await root.query("SELECT $1::timestamptz>$2::timestamptz fresh,$1::timestamptz>$3::timestamptz increasing", [result.value!.recorded_at, began, first.recorded_at])).rows[0];
  assert.deepEqual(times, { fresh: true, increasing: true });
  process.stdout.write("통과 SC07 오래된 transaction 시작→실제 root 대기→잠금 뒤 fresh 서버 시각·증가 경계\n");
  await root.query("BEGIN"); const mapped = await costSubject(root);
  const source = await insert(root, "sales_sources", { seller_id: mapped.seller, kind: "manual", label: "합성" });
  const listing = await insert(root, "sales_listings", { seller_id: mapped.seller, sales_source_id: source, source_listing_key: id(), external_product_id: "합성", product_name_raw: "합성", option_text_raw: "합성", mapping_state: "발견됨" });
  await root.query("COMMIT");
  await left.query("BEGIN"); await costContext(left, mapped);
  await insert(left, "mapping_rules", { seller_id: mapped.seller, listing_id: listing, sales_source_id: source, external_product_id: "합성", option_text_exact: "합성", sale_option_id: mapped.option, quantity_multiplier: 1, revision: 1, approved_by: mapped.user, approved_at: new Date() });
  await right.query("BEGIN"); await costContext(right, mapped); const before = await revision(right, mapped.option);
  const changing = outcome(writeCost(right, mapped.option, before, 100)); await blocked(e.control, rp, lp); await left.query("COMMIT");
  guard((await changing).error, "40001", "so_write_option_cost", "영향 root 집합 재시도"); await right.query("ROLLBACK");
  assert.equal((await root.query("SELECT count(*)::int n FROM option_cost_versions WHERE sale_option_id=$1", [mapped.option])).rows[0].n, 0);
  await right.query("BEGIN"); await costContext(right, mapped);
  const listingBefore = (await right.query("SELECT mutation_revision FROM sales_listings WHERE id=$1", [listing])).rows[0].mutation_revision;
  await writeCost(right, mapped.option, await revision(right, mapped.option), 100); await right.query("COMMIT");
  assert.equal(BigInt((await root.query("SELECT mutation_revision FROM sales_listings WHERE id=$1", [listing])).rows[0].mutation_revision), BigInt(listingBefore) + 1n);
  process.stdout.write("통과 SC06 영향 집합 경합: 실제 대기 중 mapping 추가→명명된40001/공급가0행→재시도/의존 판매판 단일 증분\n");
} finally { await e.close(); }
