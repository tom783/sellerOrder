import assert from "node:assert/strict";
import type pg from "pg";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { columns, components, fixture, name, preview, publish, requiredExclusion, snapshot, templateContext, upload, type TemplateSubject } from "./supplier-template-test.ts";
import { flush, insert } from "./g11-fixture.ts";
type Probe = { root: pg.Client; db: pg.Client; control: pg.Client; a: TemplateSubject; v1: string; snap: string };
class MutationDetected extends Error {}
async function denied(db: pg.Client, label: string, code: string, run: () => Promise<unknown>) {
  await db.query("SAVEPOINT mutation_negative");
  const result = await outcome((async () => { await run(); await flush(db); })());
  await db.query("ROLLBACK TO SAVEPOINT mutation_negative");
  if (!result.error) throw new MutationDetected(`${label}: 금지 SQL 효과가 지연 제약까지 통과`);
  assert.equal(result.error.code, code, result.error.message);
}
function equal(actual: unknown, expected: unknown, label: string) {
  if (actual !== expected) throw new MutationDetected(`${label}: 실제 ${String(actual)}, 기대 ${String(expected)}`);
}

const cases: { label: string; signature: string; mutate: (x: string) => string; probe: (p: Probe) => Promise<void> }[] = [
  { label: "CODEC-VERSION", signature: "so_template_codec_valid(integer,jsonb,jsonb)", mutate: x => x.replace("v IS DISTINCT FROM 1", "false"), probe: async ({ db, a }) => {
    await db.query("BEGIN"); await templateContext(db, a); try { await denied(db, "변이 미지원 codec 판", "23514", () => publish(db, a.supplier, undefined, columns(), 2)); } finally { await db.query("ROLLBACK"); }
  } },
  { label: "CODEC-CLOSED-KEYS", signature: "so_template_style_valid(jsonb)", mutate: x => x.replace("IF NOT coalesce(public.so_template_keys(p,ARRAY['font','fill','border','alignment']),false) THEN", "IF false THEN"), probe: async ({ db, a }) => {
    await db.query("BEGIN"); await templateContext(db, a); const c = columns(); Object.assign(c[0]!.style.header, { payload: "원본 행 금지" });
    try { await denied(db, "변이 알 수 없는 중첩 key", "23514", () => publish(db, a.supplier, undefined, c)); } finally { await db.query("ROLLBACK"); }
  } },
  { label: "CURRENT-POINTER", signature: "so_template_pointer_guard()", mutate: x => x.replace("RAISE EXCEPTION '같은 저장 transaction의 새 양식판만 현재 참조 가능' USING ERRCODE='23514';", "RETURN NEW;"), probe: async ({ db, a, v1 }) => {
    await db.query("BEGIN"); await templateContext(db, a); try { await denied(db, "변이 과거판 재지정", "23514", () => db.query("UPDATE suppliers SET current_template_version_id=$1 WHERE id=$2", [v1, a.supplier])); } finally { await db.query("ROLLBACK"); }
  } },
  { label: "SNAPSHOT-IMMUTABLE", signature: "so_template_immutable()", mutate: x => x.replace("RAISE EXCEPTION '양식판/생성 snapshot/제외 원본 변경 금지; 파기는 별도 제한 경로 필요' USING ERRCODE='23514';", "RETURN OLD;"), probe: async ({ root, a, snap }) => {
    await root.query("BEGIN"); await templateContext(root, a, "sellerorder_owner");
    try { await denied(root, "변이 생성 행 삭제", "23514", () => root.query("DELETE FROM batch_template_line_snapshots WHERE snapshot_id=$1", [snap])); } finally { await root.query("ROLLBACK"); }
  } },
  { label: "KST-BATCH-DATE", signature: "so_template_snapshot_guard()", mutate: x => x.replace("NEW.batch_date:=(b.scheduled_at AT TIME ZONE 'Asia/Seoul')::date", "NEW.batch_date:=(b.scheduled_at AT TIME ZONE 'UTC')::date"), probe: async ({ db, a }) => {
    await db.query("BEGIN"); await templateContext(db, a);
    try { const s = await snapshot(db, a); await flush(db); equal((await db.query("SELECT batch_date::text d FROM batch_template_snapshots WHERE id=$1", [s])).rows[0].d, "2026-12-15", "KST 날짜"); } finally { await db.query("ROLLBACK"); }
  } },
  { label: "DATE-FIFTH-FORMAT", signature: "so_template_codec_valid(integer,jsonb,jsonb)", mutate: x => x.replace("'yyyyMMdd','yyyy/MM/dd') THEN RETURN false", "'yyyyMMdd','yyyy/MM/dd','yyyy-MM') THEN RETURN false"), probe: async ({ db, a }) => {
    await db.query("BEGIN"); await templateContext(db, a); const c = columns(); c[5]!.date_display = "yyyy-MM";
    try { await denied(db, "다섯 번째 날짜 형식 저장", "23514", () => publish(db, a.supplier, undefined, c)); } finally { await db.query("ROLLBACK"); }
  } },
  { label: "UNIT-OPTIONAL-BLANK", signature: "so_create_batch_template_snapshot(uuid,bigint)", mutate: x => x.replace("ELSE units:=NULL; END IF;", "ELSE units:=line_fact.quantity; END IF;"), probe: async ({ db, a }) => {
    await db.query("BEGIN"); await templateContext(db, a);
    try { await components(db, a, 2); const s = await snapshot(db, a); await flush(db); equal((await db.query("SELECT unit_quantity_text v FROM batch_template_line_snapshots WHERE snapshot_id=$1 AND order_item_id=$2", [s, a.item])).rows[0].v, null, "묶음 선택 낱개 수량 빈칸"); } finally { await db.query("ROLLBACK"); }
  } },
  { label: "UNIT-REQUIRED-EXCLUSION", signature: "so_create_batch_template_snapshot(uuid,bigint)", mutate: x => x.replace("IF need_units_required AND units IS NULL THEN", "IF false THEN"), probe: async ({ db, a }) => {
    await db.query("BEGIN"); await templateContext(db, a);
    try { await components(db, a, 2); const c = columns(); c[2]!.required = true; await publish(db, a.supplier, undefined, c); await denied(db, "필수 묶음 행을 제외 없이 생성", "23514", () => snapshot(db, a)); } finally { await db.query("ROLLBACK"); }
  } },
  { label: "ZERO-COMPONENT-MAPPING", signature: "so_create_batch_template_snapshot(uuid,bigint)", mutate: x => x.replace("IF component_count=0 THEN", "IF false THEN"), probe: async ({ root, db, a }) => {
    await root.query("BEGIN"); await templateContext(root, a, "sellerorder_owner"); await components(root, a, 0); await root.query("COMMIT");
    await db.query("BEGIN"); await templateContext(db, a);
    try { await denied(db, "구성0개를 선택 빈칸으로 전송", "23514", () => snapshot(db, a)); } finally { await db.query("ROLLBACK"); }
  } },
  { label: "ROOT-SET-REREAD", signature: "so_create_batch_template_snapshot(uuid,bigint)", mutate: x => x.replace("IF (root_tables,root_ids) IS DISTINCT FROM (check_tables,check_ids) THEN", "IF false THEN"), probe: async ({ root, db, control, a }) => {
    await root.query("BEGIN"); await templateContext(root, a, "sellerorder_owner");
    const product = await insert(root, "products", { seller_id: a.seller, name: "잠금 대기 중 이동한 상품", default_supplier_id: a.supplier }); await root.query("COMMIT");
    await root.query("BEGIN"); await templateContext(root, a, "sellerorder_owner");
    await root.query("SELECT id FROM suppliers WHERE id=$1 FOR UPDATE", [a.supplier]);
    await db.query("BEGIN"); await templateContext(db, a);
    const p1 = (await root.query("SELECT pg_backend_pid() p")).rows[0].p, p2 = (await db.query("SELECT pg_backend_pid() p")).rows[0].p;
    try {
      const before = (await root.query("SELECT mutation_revision FROM purchase_orders WHERE id=$1", [a.batch])).rows[0].mutation_revision;
      const waiting = outcome(snapshot(db, a)); await blocked(control, p2, p1);
      await root.query("UPDATE sale_options SET product_id=$1 WHERE id=$2", [product, a.option]); await root.query("COMMIT");
      assert.equal((await root.query("SELECT mutation_revision FROM purchase_orders WHERE id=$1", [a.batch])).rows[0].mutation_revision, before, "batch CAS로 root 검사가 가려지면 안 됨");
      const result = await waiting;
      if (!result.error) { await flush(db); throw new MutationDetected("실제 잠금 대기 중 상품 root 변경 뒤 잠그지 않은 집합으로 생성 허용"); }
      assert.equal(result.error.code, "40001"); assert.equal(result.error.message, "생성 root 집합 변경");
    } finally { await root.query("ROLLBACK"); await db.query("ROLLBACK"); }
  } },
  { label: "STALE-SNAPSHOT-FREEZE", signature: "so_template_binding_guard()", mutate: x => x.replace("IF TG_OP='UPDATE' AND OLD.frozen_at IS NULL AND x.batch_revision IS DISTINCT FROM OLD.mutation_revision THEN", "IF false THEN"), probe: async ({ db, a, snap }) => {
    await db.query("BEGIN"); await templateContext(db, a);
    try { await db.query("UPDATE purchase_orders SET expires_at=clock_timestamp()+interval '1 day' WHERE id=$1", [a.batch]);
      await denied(db, "같은 KST 날짜의 오래된 snapshot 직접 동결", "40001", () => db.query("UPDATE purchase_orders SET template_snapshot_id=$1,template_revision=1,frozen_at=clock_timestamp() WHERE id=$2", [snap, a.batch]));
    } finally { await db.query("ROLLBACK"); }
  } },
  { label: "M08-JOB-OTHER-PREVIEW", signature: "so_template_binding_guard()", mutate: x => x.replace("p.template_snapshot_id=v AND p.asset_id=NEW.template_file_id", "p.asset_id=NEW.template_file_id"), probe: async ({ root, db }) => {
    await root.query("BEGIN"); const a = await fixture(root); await publish(root, a.supplier); await name(root, a, "Job 비교 품목");
    const snap = await snapshot(root, a), correct = await preview(root, a, snap);
    const otherSnapshot = await snapshot(root, a), wrong = await preview(root, a, otherSnapshot);
    await root.query("COMMIT");
    await db.query("BEGIN"); await templateContext(db, a);
    try {
      await db.query("UPDATE purchase_orders SET template_snapshot_id=$1,template_revision=1,frozen_at=clock_timestamp() WHERE id=$2", [snap, a.batch]);
      await upload(db, a, snap, correct, "1"); await flush(db);
      await denied(db, "같은 batch의 다른 snapshot 미리보기 파일로 Job 연결", "23514", () => upload(db, a, snap, wrong, "1"));
    } finally { await db.query("ROLLBACK"); }
  } },
  { label: "M17-INSERT-EXCLUSION-OVERRIDE", signature: "so_template_exclusion_identity()", mutate: x => x.replace("IF NEW.reason='양식 필수 칸 비어 있음' AND NEW.override_by IS NOT NULL THEN", "IF false THEN"), probe: async ({ db, a }) => {
    await db.query("BEGIN"); await templateContext(db, a);
    try {
      const version = (await db.query("SELECT current_template_version_id v FROM suppliers WHERE id=$1", [a.supplier])).rows[0].v;
      await denied(db, "유효한 칸/예외/target과 함께 INSERT 강제 포함", "23514", () => requiredExclusion(db, a, version, 1, { override_by: a.user, override_at: new Date() }));
    } finally { await db.query("ROLLBACK"); }
  } },

];
for (const [index, test] of cases.entries()) {
  const e = await environment(`templatemutation${String.fromCharCode(97 + index)}`);
  try {
    await e.migrate(); const root = await e.client(), db = await e.client("sellerorder_app");
    await root.query("BEGIN"); const a = await fixture(root); await templateContext(root, a, "sellerorder_owner"); const v1 = await publish(root, a.supplier); await name(root, a, "변이 품목"); const snap = await snapshot(root, a); await publish(root, a.supplier); await root.query("COMMIT");
    const probe = { root, db, control: e.control, a, v1, snap };
    const catalog = async () => (await root.query("SELECT pg_get_functiondef(oid) definition,to_jsonb(p)-'prosrc' metadata FROM pg_proc p WHERE oid=$1::regprocedure", [test.signature])).rows[0];
    const original = await catalog(); await test.probe(probe);
    const mutated = test.mutate(original.definition); assert.notEqual(mutated, original.definition, test.label);
    await root.query("SET ROLE sellerorder_owner"); await root.query(mutated); await root.query("RESET ROLE");
    let detected = false;
    try { await test.probe(probe); } catch (error) { if (!(error instanceof MutationDetected)) throw error; detected = true; process.stdout.write(`변이 검출 ${test.label}: ${error.message}\n`); }
    finally { await db.query("ROLLBACK"); await root.query("ROLLBACK; SET ROLE sellerorder_owner"); await root.query(original.definition); await root.query("RESET ROLE"); assert.deepEqual(await catalog(), original); }
    assert(detected, `${test.label}: 변이를 검출하지 못함`); await test.probe(probe);
  } finally { await e.close(); }
}
process.stdout.write(`통과 양식 표적 변이 ${cases.length}/${cases.length} 검출·원 함수 OID/ACL/본문 복원·정상 대조 재확인\n`);
