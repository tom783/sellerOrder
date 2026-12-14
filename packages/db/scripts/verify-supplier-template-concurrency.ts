import assert from "node:assert/strict";
import { environment, blocked, outcome } from "./g11-test-env.ts";
import { fixture, name, publish, revision, snapshot, templateContext } from "./supplier-template-test.ts";
const e = await environment("templateconcurrency");
try {
  await e.migrate(); const root = await e.client(), first = await e.client("sellerorder_app"), second = await e.client("sellerorder_app");
  for (const rollback of [false, true]) {
    await root.query("BEGIN"); const a = await fixture(root); await root.query("COMMIT");
    const expected = await revision(root, "suppliers", a.supplier);
    await first.query("BEGIN"); await templateContext(first, a); const v = await publish(first, a.supplier, expected);
    await second.query("BEGIN"); await templateContext(second, a);
    const p1 = (await first.query("SELECT pg_backend_pid() p")).rows[0].p, p2 = (await second.query("SELECT pg_backend_pid() p")).rows[0].p;
    const waiting = outcome(publish(second, a.supplier, expected)); await blocked(e.control, p2, p1);
    await first.query(rollback ? "ROLLBACK" : "COMMIT"); const result = await waiting;
    if (rollback) { assert.ifError(result.error); await second.query("COMMIT"); }
    else { assert.equal(result.error?.code, "40001"); await second.query("ROLLBACK"); }
    const current = (await root.query("SELECT current_template_version_id FROM suppliers WHERE id=$1", [a.supplier])).rows[0].current_template_version_id;
    assert.equal(current, rollback ? result.value : v);
    assert.equal((await root.query("SELECT count(*)::int n FROM supplier_template_versions WHERE supplier_id=$1", [a.supplier])).rows[0].n, 1);
    process.stdout.write(`통과 FORM-CONCURRENT-PUBLISH-${rollback ? "ROLLBACK" : "COMMIT"}: 실제 pg_blocking_pids·단일 현재판/연속 revision\n`);
  }
  await root.query("BEGIN"); const a = await fixture(root); await templateContext(root, a, "sellerorder_owner"); await publish(root, a.supplier); await name(root, a, "경합 품목"); await root.query("COMMIT");
  await first.query("BEGIN"); await templateContext(first, a); const newVersion = await publish(first, a.supplier);
  await second.query("BEGIN"); await templateContext(second, a);
  const p1 = (await first.query("SELECT pg_backend_pid() p")).rows[0].p, p2 = (await second.query("SELECT pg_backend_pid() p")).rows[0].p;
  const creating = outcome(snapshot(second, a)); await blocked(e.control, p2, p1); await first.query("COMMIT");
  const captured = await creating; assert.ifError(captured.error); await second.query("COMMIT");
  assert.equal((await root.query("SELECT template_version_id FROM batch_template_snapshots WHERE id=$1", [captured.value])).rows[0].template_version_id, newVersion);
  // 소비자의 정렬 root 잠금 → 다시 읽기 → freeze 순서를 실제 제한 연결 두 개에서 재현한다.
  await first.query("BEGIN"); await templateContext(first, a);
  await first.query("SELECT so_lock_mutation_roots(ARRAY['suppliers','purchase_orders'],ARRAY[$1::uuid,$2::uuid])", [a.supplier, a.batch]);
  const saved = (await first.query("SELECT template_revision FROM batch_template_snapshots WHERE id=$1", [captured.value])).rows[0].template_revision;
  await first.query("UPDATE purchase_orders SET template_snapshot_id=$1,template_revision=$2,frozen_at=clock_timestamp() WHERE id=$3", [captured.value, saved, a.batch]);
  await second.query("BEGIN"); await templateContext(second, a); const editing = outcome(publish(second, a.supplier));
  await blocked(e.control, p2, p1); await first.query("COMMIT"); const edited = await editing; assert.ifError(edited.error); await second.query("COMMIT");
  assert.notEqual(edited.value, newVersion);
  assert.equal((await root.query("SELECT s.template_version_id FROM purchase_orders b JOIN batch_template_snapshots s ON s.id=b.template_snapshot_id WHERE b.id=$1", [a.batch])).rows[0].template_version_id, newVersion);
  process.stdout.write("통과 FORM-CONCURRENT-GENERATION/FREEZE: 판 저장↔생성 실제 대기 뒤 재조회·정렬 잠금 freeze↔변경 이후 과거 선택 불변\n");
} finally { await e.close(); }
