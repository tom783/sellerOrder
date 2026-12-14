import assert from "node:assert/strict";
import type pg from "pg";
import { environment } from "./g11-test-env.ts";
import { columns, fixture, name, publish, reject, snapshot, templateContext, type TemplateSubject } from "./supplier-template-test.ts";
import { flush } from "./g11-fixture.ts";
type Probe = { root: pg.Client; db: pg.Client; a: TemplateSubject; v1: string; snap: string };
const cases: { label: string; signature: string; mutate: (x: string) => string; probe: (p: Probe) => Promise<void> }[] = [
  { label: "CODEC-VERSION", signature: "so_template_codec_valid(integer,jsonb,jsonb)", mutate: x => x.replace("v IS DISTINCT FROM 1", "false"), probe: async ({ db, a }) => {
    await db.query("BEGIN"); await templateContext(db, a); try { await reject(db, "변이 미지원 codec 판", "23514", () => publish(db, a.supplier, undefined, columns(), 2)); } finally { await db.query("ROLLBACK"); }
  } },
  { label: "CODEC-CLOSED-KEYS", signature: "so_template_style_valid(jsonb)", mutate: x => x.replace("IF NOT coalesce(public.so_template_keys(p,ARRAY['font','fill','border','alignment']),false) THEN", "IF false THEN"), probe: async ({ db, a }) => {
    await db.query("BEGIN"); await templateContext(db, a); const c = columns(); Object.assign(c[0]!.style.header, { payload: "원본 행 금지" });
    try { await reject(db, "변이 알 수 없는 중첩 key", "23514", () => publish(db, a.supplier, undefined, c)); } finally { await db.query("ROLLBACK"); }
  } },
  { label: "CURRENT-POINTER", signature: "so_template_pointer_guard()", mutate: x => x.replace("RAISE EXCEPTION '같은 저장 transaction의 새 양식판만 현재 참조 가능' USING ERRCODE='23514';", "RETURN NEW;"), probe: async ({ db, a, v1 }) => {
    await db.query("BEGIN"); await templateContext(db, a); try { await reject(db, "변이 과거판 재지정", "23514", () => db.query("UPDATE suppliers SET current_template_version_id=$1 WHERE id=$2", [v1, a.supplier])); } finally { await db.query("ROLLBACK"); }
  } },
  { label: "SNAPSHOT-IMMUTABLE", signature: "so_template_immutable()", mutate: x => x.replace("RAISE EXCEPTION '양식판/생성 snapshot/제외 원본 변경 금지; 파기는 별도 제한 경로 필요' USING ERRCODE='23514';", "RETURN OLD;"), probe: async ({ root, a, snap }) => {
    await root.query("BEGIN"); await templateContext(root, a, "sellerorder_owner");
    try { await reject(root, "변이 생성 행 삭제", "23514", () => root.query("DELETE FROM batch_template_line_snapshots WHERE snapshot_id=$1", [snap])); } finally { await root.query("ROLLBACK"); }
  } },
  { label: "KST-BATCH-DATE", signature: "so_template_snapshot_guard()", mutate: x => x.replace("NEW.batch_date:=(b.scheduled_at AT TIME ZONE 'Asia/Seoul')::date", "NEW.batch_date:=(b.scheduled_at AT TIME ZONE 'UTC')::date"), probe: async ({ db, a }) => {
    await db.query("BEGIN"); await templateContext(db, a);
    try { const s = await snapshot(db, a); assert.equal((await db.query("SELECT batch_date::text d FROM batch_template_snapshots WHERE id=$1", [s])).rows[0].d, "2026-12-15"); await flush(db); } finally { await db.query("ROLLBACK"); }
  } },
];
for (const [index, test] of cases.entries()) {
  const e = await environment(`templatemutation${String.fromCharCode(97 + index)}`);
  try {
    await e.migrate(); const root = await e.client(), db = await e.client("sellerorder_app");
    await root.query("BEGIN"); const a = await fixture(root); await templateContext(root, a, "sellerorder_owner"); const v1 = await publish(root, a.supplier); await name(root, a, "변이 품목"); const snap = await snapshot(root, a); await publish(root, a.supplier); await root.query("COMMIT");
    const probe = { root, db, a, v1, snap };
    const catalog = async () => (await root.query("SELECT pg_get_functiondef(oid) definition,to_jsonb(p)-'prosrc' metadata FROM pg_proc p WHERE oid=$1::regprocedure", [test.signature])).rows[0];
    const original = await catalog(); await test.probe(probe);
    const mutated = test.mutate(original.definition); assert.notEqual(mutated, original.definition, test.label);
    await root.query("SET ROLE sellerorder_owner"); await root.query(mutated); await root.query("RESET ROLE");
    let detected = false;
    try { await test.probe(probe); } catch { detected = true; process.stdout.write(`변이 검출 ${test.label}\n`); }
    finally { await db.query("ROLLBACK"); await root.query("ROLLBACK; SET ROLE sellerorder_owner"); await root.query(original.definition); await root.query("RESET ROLE"); assert.deepEqual(await catalog(), original); }
    assert(detected, `${test.label}: 변이를 검출하지 못함`); await test.probe(probe);
  } finally { await e.close(); }
}
process.stdout.write(`통과 양식 표적 변이 ${cases.length}/${cases.length} 검출·원 함수 OID/ACL/본문 복원·정상 대조 재확인\n`);
