import assert from "node:assert/strict";
import { costContext } from "./cost-test-fixture.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { environment, guard, outcome } from "./g11-test-env.ts";
import { publicSubject, startSubmission, publicLine, finishSubmission } from "./public-order-fixture.ts";

const e = await environment("publicorder");
try {
  await e.migrate(); const root = await e.client();
  await root.query("BEGIN"); const a = await publicSubject(root), b = await publicSubject(root);
  await costContext(root, a, "sellerorder_owner");
  const otherForm = await insert(root, "order_forms", { seller_id: a.seller, created_by_user_id: a.user, title: "다른 주문서", token_hash: id() });
  const otherChoice = await insert(root, "order_form_lines", { seller_id: a.seller, form_id: otherForm, listing_id: a.choices[0]!.listing, sale_option_id: a.option, position: 0, selected_product_id: b.product, selected_mapping_rule_id: b.choices[0]!.mapping });
  await root.query("COMMIT");
  assert.deepEqual((await root.query("SELECT selected_mapping_rule_id,selected_mapping_revision,selected_quantity_multiplier,selected_product_id FROM order_form_lines WHERE id=$1", [otherChoice])).rows[0], { selected_mapping_rule_id: a.choices[0]!.mapping, selected_mapping_revision: "1", selected_quantity_multiplier: 1, selected_product_id: a.product });
  process.stdout.write("통과 PO01 DB가 매핑 ID/판/배수/상품 snapshot 발급·클라이언트 대입 무시\n");
  const db = await e.client("sellerorder_app");
  await db.query("BEGIN"); await costContext(db, a);
  assert.equal((await db.query("SELECT nullif(current_setting('app.user_id',true),'') u")).rows[0].u, null);
  const submitted = await startSubmission(db, a);
  const line0 = await publicLine(db, a, submitted, 0), line1 = await publicLine(db, a, submitted, 1);
  await finishSubmission(db, a, submitted); await db.query("COMMIT");
  const rows = (await root.query("SELECT source_form_line_id,sale_option_id,form_display_price_krw,submission_transaction_id::text xid FROM intake_lines WHERE intake_id=$1 ORDER BY row_number", [submitted.intake])).rows;
  assert.deepEqual(rows.map(r => [r.source_form_line_id, r.sale_option_id, r.form_display_price_krw]), [[a.choices[0]!.selection, a.option, null], [a.choices[1]!.selection, a.option, "0"]]);
  assert.equal((await root.query("SELECT c.submission_transaction_id=i.submission_transaction_id AND c.submission_transaction_id=$2::xid8 same,i.seller_confirmed_at,i.payment_confirmed_at,i.state FROM command_receipts c JOIN intakes i ON i.submission_receipt_id=c.id WHERE i.id=$1", [submitted.intake, rows[0]!.xid])).rows[0].same, true);
  assert.deepEqual((await root.query("SELECT state,seller_confirmed_at,payment_confirmed_at FROM intakes WHERE id=$1", [submitted.intake])).rows[0], { state: "확인필요", seller_confirmed_at: null, payment_confirmed_at: null });
  process.stdout.write("통과 PO02 같은 옵션의 다른 listing 두 원본·미상 NULL/실제0·receipt/접수/행 xid 일치·최초 확인필요/두확인NULL, user 없는 app commit\n");
  async function negative(label: string, run: () => Promise<unknown>, code: string, name?: string, message?: string) {
    await db.query("BEGIN"); await costContext(db, a);
    const r = await outcome((async () => { await run(); await flush(db); })()); await db.query("ROLLBACK");
    if (name) guard(r.error, code, name, message!); else { assert(r.error, label); assert.equal(r.error.code, code, r.error.message); }
    process.stdout.write(`통과 ${label}: ${code}\n`);
  }
  await negative("PO03 같은 form/UUID 재전송 UNIQUE", () => startSubmission(db, a, submitted.key), "23505");
  await db.query("BEGIN"); await costContext(db, a);
  const separate = await startSubmission(db, { ...a, form: otherForm }, submitted.key);
  await publicLine(db, { ...a, form: otherForm, choices: [{ ...a.choices[0]!, selection: otherChoice }] }, separate, 0);
  await finishSubmission(db, { ...a, form: otherForm }, separate); await db.query("COMMIT");
  process.stdout.write("통과 PO03 다른 form의 같은 UUID는 별도 제출, 기존 결과 재조회는 BE 인수\n");
  await negative("PO04 타 form 선택", async () => publicLine(db, a, await startSubmission(db, a), 0, { source_form_line_id: otherChoice }), "23514", "so_public_line_guard", "주문서 선택 변경");
  await negative("PO04 타 tenant 선택", async () => publicLine(db, a, await startSubmission(db, a), 0, { source_form_line_id: b.choices[0]!.selection }), "23514", "so_public_line_guard", "주문서 선택 변경");
  await negative("PO04 다른 옵션 소속", async () => publicLine(db, a, await startSubmission(db, a), 0, { sale_option_id: b.option }), "23514", "so_public_line_guard", "주문서 선택 변경");
  await negative("PO04 form/접수 교차", async () => publicLine(db, a, await startSubmission(db, a), 0, { order_form_id: otherForm }), "23514", "so_public_line_guard", "같은 제출/form 선택");
  await negative("PO04 source NULL", async () => publicLine(db, a, await startSubmission(db, a), 0, { source_form_line_id: null }), "23514", "so_public_line_guard", "같은 제출/form 선택");
  await negative("PO05 미상 표시가 0 대체 거부", async () => publicLine(db, a, await startSubmission(db, a), 0, { form_display_price_krw: 0 }), "23514", "so_public_line_guard", "서버 표시가 불일치");
  await negative("PO05 실제0 표시가 NULL 대체 거부", async () => publicLine(db, a, await startSubmission(db, a), 1, { form_display_price_krw: null }), "23514", "so_public_line_guard", "서버 표시가 불일치");
  await negative("PO06 같은 선택 중복", async () => { const s = await startSubmission(db, a); await publicLine(db, a, s, 0); await publicLine(db, a, s, 0, { row_number: 2 }); }, "23505");
  for (const column of ["seller_confirmed_at", "payment_confirmed_at"]) {
    await negative(`PO07 INSERT ${column} 자동 확인 거부`, () => startSubmission(db, a, id(), { [column]: new Date() }), "23514", "so_public_intake_guard", "최초 판매자/입금 확인 NULL");
    await negative(`PO07 INSERT 뒤 ${column} 변경 거부`, async () => { const s = await startSubmission(db, a); await db.query(`UPDATE intakes SET ${column}=clock_timestamp() WHERE id=$1`, [s.intake]); }, "23514", "so_public_intake_guard", "최초 판매자/입금 확인 NULL");
  }
  await negative("PO08 processing receipt 단독 commit 거부", () => db.query("SELECT so_insert_command_receipt('public_form',$1,'submitPublicOrderForm',$2,'합성')", [a.form, id()]), "23514", "so_public_submission_complete", "원자 완료");
  await negative("PO08 행 없는 성공 접수 거부", async () => finishSubmission(db, a, await startSubmission(db, a)), "23514", "so_public_submission_complete", "원자 완료");
  await negative("PO08 receipt 완료 누락 거부", async () => { const s = await startSubmission(db, a); await publicLine(db, a, s, 0); }, "23514", "so_public_submission_complete", "원자 완료");
  await negative("PO08 최초 상태 전이 누락 거부", async () => { const s = await startSubmission(db, a); await publicLine(db, a, s, 0); await db.query("UPDATE command_receipts SET status='succeeded',completed_at=clock_timestamp(),response_ref=jsonb_build_object('resourceId',$2::text) WHERE id=$1", [s.receipt, s.intake]); }, "23514", "so_public_submission_complete", "최초 확인필요");
  await negative("PO08 다른 결과 참조 거부", async () => { const s = await startSubmission(db, a); await publicLine(db, a, s, 0); await finishSubmission(db, a, s); await db.query("UPDATE command_receipts SET response_ref=jsonb_build_object('resourceId',$2::text) WHERE id=$1", [s.receipt, id()]); }, "23514", "so_public_receipt_guard", "원본/결과 변경 금지");
  await negative("PO09 선택 원본 재연결 거부", () => db.query("UPDATE order_form_lines SET listing_id=$1 WHERE id=$2", [a.choices[1]!.listing, a.choices[0]!.selection]), "23514", "so_form_selection_guard", "선택 원본 변경 금지");
  await negative("PO09 행 선택/표시가 덮기 거부", () => db.query("UPDATE intake_lines SET source_form_line_id=$1,form_display_price_krw=0 WHERE id=$2", [a.choices[1]!.selection, line0]), "23514", "so_public_line_guard", "원본 변경 금지");
  await negative("PO09 접수 form 변경 거부", () => db.query("UPDATE intakes SET order_form_id=$1 WHERE id=$2", [otherForm, submitted.intake]), "23514", "so_public_intake_guard", "원본 변경 금지");
  await negative("PO09 원 receipt 결과 변경 거부", () => db.query("UPDATE command_receipts SET response_ref='{}' WHERE id=$1", [submitted.receipt]), "23514", "so_public_receipt_guard", "원본/결과 변경 금지");
  await negative("PO10 과거 접수에 새 행 추가 거부", () => publicLine(db, a, submitted, 0, { row_number: 3 }), "23514", "so_public_line_guard", "같은 제출/form 선택");
  // 실제 owner 직접 쓰기로 삭제 제한과 복합 FK를 별도로 입증한다.
  for (const [table, key, code] of [["order_form_lines", a.choices[0]!.selection, "23503"], ["intake_lines", line1, "55000"], ["intakes", submitted.intake, "55000"], ["command_receipts", submitted.receipt, "55000"]]) {
    await root.query("BEGIN"); await costContext(root, a, "sellerorder_owner");
    const r = await outcome(root.query(`DELETE FROM ${table} WHERE id=$1`, [key])); await root.query("ROLLBACK"); assert.equal(r.error?.code, code);
  }
  await root.query("BEGIN"); await costContext(root, a, "sellerorder_owner");
  await root.query("ALTER TABLE intake_lines DISABLE TRIGGER public_line_source");
  const fk = await outcome((async () => { const s = await startSubmission(root, a); await publicLine(root, a, s, 0, { source_form_line_id: otherChoice, submission_transaction_id: (await root.query("SELECT pg_current_xact_id() x")).rows[0].x }); await root.query("SET CONSTRAINTS intake_form_choice IMMEDIATE"); })());
  await root.query("ROLLBACK"); assert.equal(fk.error?.code, "23503"); assert.equal((fk.error as Error & { constraint?: string }).constraint, "intake_form_choice");
  process.stdout.write("통과 PO11 owner 직접 삭제 제한·guard와 독립인 seller/form/선택/option 복합 FK 거부\n");
  await db.query("BEGIN"); await costContext(db, b);
  assert.equal((await db.query("SELECT id FROM intakes WHERE id=$1", [submitted.intake])).rowCount, 0);
  assert.equal((await db.query("SELECT id FROM intake_lines WHERE intake_id=$1", [submitted.intake])).rowCount, 0);
  const tenant = await outcome(insert(db, "order_form_lines", { seller_id: a.seller, form_id: a.form, listing_id: a.choices[0]!.listing, sale_option_id: a.option, position: 99 }));
  await db.query("ROLLBACK"); assert.equal(tenant.error?.code, "42501");
  process.stdout.write("통과 PO12 별도 non-superuser app 로그인·FORCE RLS·타 seller 조회0/직접 쓰기 거부\n");
  // 성공 transaction이 끝난 뒤 대표의 확인 필드·PII 가림은 원본을 유지하며 허용한다.
  await db.query("BEGIN"); await costContext(db, a);
  await db.query("UPDATE intakes SET seller_confirmed_at=clock_timestamp() WHERE id=$1", [submitted.intake]);
  await db.query("UPDATE intake_lines SET encrypted_recipient=NULL WHERE id=$1", [line0]); await db.query("COMMIT");
  assert.equal((await root.query("SELECT count(*)::int n FROM command_receipts WHERE actor_type='public_form' AND operation_kind='submitPublicOrderForm'")).rows[0].n, 2);
  process.stdout.write("통과 PO13 실패 receipt/접수/행 전부 rollback·후속 대표 확인/PII 가림 허용·최초 원본 보존\n");
} finally { await e.close(); }
