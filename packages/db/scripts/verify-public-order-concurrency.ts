import assert from "node:assert/strict";
import { costContext } from "./cost-test-fixture.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { environment, blocked, guard, outcome } from "./g11-test-env.ts";
import { publicSubject, startSubmission, publicLine, finishSubmission, lockPublicRoots } from "./public-order-fixture.ts";

const e = await environment("publicrace");
try {
  await e.migrate(); const root = await e.client(), left = await e.client("sellerorder_app"), right = await e.client("sellerorder_app");
  const lp = (await left.query("SELECT pg_backend_pid() pid")).rows[0].pid, rp = (await right.query("SELECT pg_backend_pid() pid")).rows[0].pid;
  for (const mode of ["mappingfirst", "submissionfirst", "retry", "commitfailure", "duplicate"] as const) {
    await root.query("BEGIN"); const who = await publicSubject(root); await root.query("COMMIT");
    await left.query("BEGIN"); await costContext(left, who); await right.query("BEGIN"); await costContext(right, who);
    if (mode === "mappingfirst") {
      await lockPublicRoots(left, who);
      await left.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE id=$1", [who.choices[0]!.mapping]);
      await insert(left, "mapping_rules", { seller_id: who.seller, listing_id: who.choices[0]!.listing, sales_source_id: who.source, external_product_id: "공개 합성 0", option_text_exact: "합성 옵션", sale_option_id: who.option, quantity_multiplier: 1, revision: 1, approved_by: who.user, approved_at: new Date() });
      const waiting = outcome((async () => { await lockPublicRoots(right, who); const s = await startSubmission(right, who); await publicLine(right, who, s, 0); })());
      await blocked(e.control, rp, lp); await left.query("COMMIT");
      guard((await waiting).error, "23514", "so_public_line_guard", "주문서 선택 변경"); await right.query("ROLLBACK");
      assert.equal((await root.query("SELECT count(*)::int n FROM intakes WHERE order_form_id=$1", [who.form])).rows[0].n, 0);
      process.stdout.write("통과 PO14-MAPPING-FIRST 같은 옵션으로 새 매핑 교체→root 실제 대기→재검사 거부·receipt/접수0행\n");
    } else if (mode === "submissionfirst") {
      await lockPublicRoots(left, who); const s = await startSubmission(left, who); await publicLine(left, who, s, 0); await finishSubmission(left, who, s);
      const waiting = outcome((async () => { await lockPublicRoots(right, who); await right.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE id=$1", [who.choices[0]!.mapping]); await insert(right, "mapping_rules", { seller_id: who.seller, listing_id: who.choices[0]!.listing, sales_source_id: who.source, external_product_id: "공개 합성 0", option_text_exact: "합성 옵션", sale_option_id: who.option, quantity_multiplier: 2, revision: 2, approved_by: who.user, approved_at: new Date() }); })());
      await blocked(e.control, rp, lp); await left.query("COMMIT"); assert.ifError((await waiting).error); await right.query("COMMIT");
      const original = (await root.query("SELECT l.form_display_price_krw,f.selected_mapping_revision,f.selected_quantity_multiplier FROM intake_lines l JOIN order_form_lines f ON f.id=l.source_form_line_id WHERE l.intake_id=$1", [s.intake])).rows[0];
      assert.deepEqual(original, { form_display_price_krw: null, selected_mapping_revision: "1", selected_quantity_multiplier: 1 });
      process.stdout.write("통과 PO14-SUBMISSION-FIRST 제출 root 보유→매핑 writer 실제 대기→접수 commit 뒤 현재 매핑 변경 허용·원본 snapshot 보존\n");
    } else {
      const key = id(), first = await startSubmission(left, who, key); await publicLine(left, who, first, 0);
      if (mode !== "commitfailure") await finishSubmission(left, who, first);
      const waiting = outcome(startSubmission(right, who, key)); await blocked(e.control, rp, lp);
      if (mode === "commitfailure") {
        const failed = await outcome(left.query("COMMIT")); guard(failed.error, "23514", "so_public_submission_complete", "원자 완료");
      } else await left.query(mode === "retry" ? "ROLLBACK" : "COMMIT");
      const second = await waiting;
      if (mode === "retry" || mode === "commitfailure") {
        assert.ifError(second.error); await publicLine(right, who, second.value!, 1); await finishSubmission(right, who, second.value!); await right.query("COMMIT");
      } else { assert.equal(second.error?.code, "23505"); await right.query("ROLLBACK"); }
      assert.equal((await root.query("SELECT count(*)::int n FROM intakes WHERE order_form_id=$1", [who.form])).rows[0].n, 1);
      process.stdout.write(`통과 PO15-${mode.toUpperCase()} 같은 key 실제 UNIQUE 대기·${mode === "commitfailure" ? "deferred COMMIT 실패/전체 rollback 뒤 인계" : mode === "retry" ? "rollback 뒤 새 접수 인계" : "단일 효과/기존 결과 참조"}\n`);
    }
  }
  // 네 snapshot 비교 항목을 각각 바꿔도 현재 재연결로 조용히 대체하지 않는다.
  for (const mode of ["revision", "multiplier", "product", "retired", "price"] as const) {
    await root.query("BEGIN"); const who = await publicSubject(root); await root.query("COMMIT");
    await root.query("BEGIN"); await costContext(root, who, "sellerorder_owner");
    // 승인 매핑 판은 기존 guard가 불변으로 보호한다. 개별 비교의 독립 검증만을 위한 격리 snapshot 손상 주입이다.
    if (mode === "revision" || mode === "multiplier") {
      await root.query("ALTER TABLE order_form_lines DISABLE TRIGGER form_selection_source");
      const column = mode === "revision" ? "selected_mapping_revision" : "selected_quantity_multiplier";
      await root.query(`UPDATE order_form_lines SET ${column}=2 WHERE id=$1`, [who.choices[0]!.selection]);
      await flush(root);
      await root.query("ALTER TABLE order_form_lines ENABLE TRIGGER form_selection_source");
    }
    if (mode === "product") { const next = await insert(root, "products", { seller_id: who.seller, name: "다른 상품" }); await root.query("UPDATE sale_options SET product_id=$1 WHERE id=$2", [next, who.option]); }
    if (mode === "retired") await root.query("UPDATE sales_listings SET retired_at=clock_timestamp() WHERE id=$1", [who.choices[0]!.listing]);
    if (mode === "price") await root.query("UPDATE sales_listings SET price_krw=300 WHERE id=$1", [who.choices[0]!.listing]);
    await root.query("COMMIT");
    await left.query("BEGIN"); await costContext(left, who);
    const result = await outcome((async () => { const s = await startSubmission(left, who); await publicLine(left, who, s, 0); })());
    await left.query("ROLLBACK");
    guard(result.error, "23514", "so_public_line_guard", mode === "price" ? "서버 표시가 불일치" : "주문서 선택 변경");
    process.stdout.write(`통과 PO16-${mode.toUpperCase()} 옛 선택/가격과 현재값의 차이를 거부(판/배수는 개별 비교용 격리 손상 주입)\n`);
  }
} finally { await e.close(); }
