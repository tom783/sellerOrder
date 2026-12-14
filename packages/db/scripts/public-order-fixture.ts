import type pg from "pg";
import { costContext, costSubject } from "./cost-test-fixture.ts";
import { id, insert } from "./g11-fixture.ts";

export async function publicSubject(db: pg.Client, selections = true) {
  const who = await costSubject(db); await costContext(db, who, "sellerorder_owner");
  const source = await insert(db, "sales_sources", { seller_id: who.seller, kind: "manual", label: "공개 합성" });
  const choices: { listing: string; mapping: string; selection: string; price: number | null }[] = [];
  const form = await insert(db, "order_forms", { seller_id: who.seller, created_by_user_id: who.user, title: "공개 합성", token_hash: id() });
  for (const [position, price] of [null, 0].entries()) {
    const listing = await insert(db, "sales_listings", { seller_id: who.seller, sales_source_id: source, source_listing_key: id(), external_product_id: `공개 합성 ${position}`, product_name_raw: "합성 상품", option_text_raw: "합성 옵션", price_krw: price, sale_status_raw: "판매중", mapping_state: "발견됨" });
    const mapping = await insert(db, "mapping_rules", { seller_id: who.seller, listing_id: listing, sales_source_id: source, external_product_id: `공개 합성 ${position}`, option_text_exact: "합성 옵션", sale_option_id: who.option, quantity_multiplier: 1, revision: 1, approved_by: who.user, approved_at: new Date() });
    const selection = selections ? await insert(db, "order_form_lines", { seller_id: who.seller, form_id: form, listing_id: listing, sale_option_id: who.option, position }) : id();
    choices.push({ listing, mapping, selection, price });
  }
  return { ...who, source, form, choices };
}
export type PublicSubject = Awaited<ReturnType<typeof publicSubject>>;

export async function startSubmission(db: pg.Client, who: PublicSubject, key = id(), extra: Record<string, unknown> = {}) {
  const receipt = (await db.query("SELECT so_insert_command_receipt('public_form',$1,'submitPublicOrderForm',$2,'공개-합성-digest') id", [who.form, key])).rows[0].id as string;
  const intake = await insert(db, "intakes", { seller_id: who.seller, sales_source_id: who.source, order_form_id: who.form, submission_receipt_id: receipt, intake_method: "form", received_at: new Date(), state: "접수됨", ...extra });
  return { receipt, intake, key };
}
export type Submission = Awaited<ReturnType<typeof startSubmission>>;
export async function publicLine(db: pg.Client, who: PublicSubject, submission: Submission, index: number, extra: Record<string, unknown> = {}) {
  return insert(db, "intake_lines", { seller_id: who.seller, intake_id: submission.intake, order_form_id: who.form, source_form_line_id: who.choices[index]!.selection, sale_option_id: who.option, row_number: index + 1, quantity: 2, form_display_price_krw: who.choices[index]!.price, field_errors: {}, field_confidence: {}, ...extra });
}
export async function finishSubmission(db: pg.Client, who: PublicSubject, submission: Submission) {
  await db.query("UPDATE intakes SET state='확인필요',version=1 WHERE id=$1", [submission.intake]);
  await db.query("INSERT INTO state_events(seller_id,domain,intake_id,transition_id,from_state,to_state,aggregate_version,actor_type,actor_id,occurred_at,policy_revision,correlation_id) VALUES($1,'intake',$2,'TRN-INT-01','접수됨','확인필요',1,'public_form',$3,clock_timestamp(),'공개-합성',$4)", [who.seller, submission.intake, who.form, id()]);
  await db.query("UPDATE command_receipts SET status='succeeded',completed_at=clock_timestamp(),response_ref=jsonb_build_object('httpStatus',201,'resourceId',$2::text,'jobIds','[]'::jsonb,'errors','[]'::jsonb) WHERE id=$1", [submission.receipt, submission.intake]);
}

// BE가 인수할 canonical root 잠금과 재검사를 PG에서 재현하는 DB 검증 전용 함수다.
export async function lockPublicRoots(db: pg.Client, who: PublicSubject) {
  await db.query("SELECT so_lock_mutation_roots(ARRAY['products','sale_options','sales_listings','sales_listings'],ARRAY[$1::uuid,$2::uuid,$3::uuid,$4::uuid])", [who.product, who.option, who.choices[0]!.listing, who.choices[1]!.listing]);
}
