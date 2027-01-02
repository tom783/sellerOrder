// PostgreSQL catalog에서 생성. 수정: 마이그레이션 → db:types. 직접 편집하지 않는다.
import type { ColumnType, Generated } from "kysely";
import type { Buffer } from "node:buffer";

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
// pg 기본 codec: bigint/numeric/xid8는 string, timestamptz는 Date. Number 변환 금지.

export interface AccountClosureAttemptsTable {
  id: Generated<string>;
  user_id: string;
  closure_request_id: string;
  sequence: string;
  stage: string;
  started_at: Date;
  finished_at: Date | null;
  outcome: "running" | "succeeded" | "failed" | "uncertain";
  provider_result_code: string | null;
  external_confirmed_at: Date | null;
  ledger_entry_ref: string | null;
  ledger_revision: string | null;
  error_code: string | null;
  retry_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface AccountClosureRequestsTable {
  id: Generated<string>;
  user_id: string;
  kakao_connection_id: string;
  connection_generation: string;
  seller_id: string | null;
  source: "owner" | "webhook";
  reason: string | null;
  state: "accepted" | "running" | "retry_wait" | "completed";
  device_revoke_state: "not_required" | "pending" | "draining" | "completed";
  provider_unlink_state: "pending" | "uncertain" | "confirmed";
  ledger_apply_state: "pending" | "applied";
  owner_receipt_id: string | null;
  requested_at: Date;
  device_revoked_at: Date | null;
  provider_confirmed_at: Date | null;
  ledger_entry_ref: string | null;
  applied_ledger_revision: string | null;
  completed_at: Date | null;
  attempt_sequence: Generated<string>;
  next_retry_at: Date | null;
  last_error_code: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  accepted_at: Date | null;
  purge_due_at: Date | null;
  closure_policy_revision: string | null;
}

export interface AccountLeasesTable {
  id: Generated<string>;
  seller_id: string;
  connection_id: string | null;
  supplier_connection_id: string | null;
  job_id: string;
  generation: string;
  recovery_epoch: string;
  lease_token_hash: string | null;
  expires_at: Date;
  external_write_uncertain: boolean;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface AiClaimsTable {
  id: Generated<string>;
  seller_id: string;
  task_id: string;
  runner_device_id: string;
  attempt_id: string;
  generation: string;
  device_key_generation: string;
  recovery_epoch: string;
  local_run_id: string;
  trigger: "seller_button" | "local_schedule" | "local_ai_tool";
  input_revision: string;
  claimed_at: Date;
  expires_at: Date;
  lease_token_hash: string;
  ended_at: Date | null;
  end_reason: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface AiSubmissionsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  task_id: ColumnType<string, string, never>;
  claim_id: ColumnType<string, string, never>;
  runner_device_id: ColumnType<string, string, never>;
  client_submission_id: ColumnType<string, string, never>;
  request_digest: ColumnType<string, string, never>;
  validation_result: ColumnType<JsonValue, JsonValue, never>;
  rejection_code: ColumnType<string | null, string | null | undefined, never>;
  provider: ColumnType<string, string, never>;
  cli_version: ColumnType<string, string, never>;
  model: ColumnType<string, string, never>;
  template_version: ColumnType<string, string, never>;
  recorded_at: ColumnType<Date, Date | undefined, never>;
  created_at: ColumnType<Date, Date | undefined, never>;
  updated_at: ColumnType<Date, Date | undefined, never>;
}

export interface AiTasksTable {
  id: Generated<string>;
  seller_id: string;
  intake_id: string | null;
  listing_id: string | null;
  kind: string;
  kind_version: string;
  redacted_input: JsonValue | null;
  input_revision: string;
  candidate_snapshot: JsonValue | null;
  output_schema_version: string;
  current_claim_id: string | null;
  claimed_runner_id: string | null;
  claim_attempt_id: string | null;
  claim_generation: Generated<string>;
  claim_expires_at: Date | null;
  claim_device_key_generation: string | null;
  claim_recovery_epoch: string | null;
  validated_proposal: JsonValue | null;
  confidence: string | null;
  provider: string | null;
  cli_version: string | null;
  template_version: string | null;
  rejection_code: string | null;
  proposal_arrived_at: Date | null;
  expires_at: Date;
  applied_by: string | null;
  applied_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  version: Generated<string>;
  state_changed_at: Generated<Date>;
  state: "대기" | "제안도착" | "반영됨" | "폐기됨" | "만료";
}

export interface AssetIntakesTable {
  id: Generated<string>;
  seller_id: string;
  asset_id: string;
  intake_id: string;
}

export interface AssetOrderItemsTable {
  id: Generated<string>;
  seller_id: string;
  asset_id: string;
  order_item_id: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface AuthAccessGatesTable {
  user_id: string;
  revision: Generated<string>;
}

export interface AuthConsentHeadTable {
  singleton: ColumnType<boolean, boolean | undefined, never>;
  current_snapshot_id: ColumnType<string, string, never>;
  activated_at: ColumnType<Date, Date, never>;
}

export interface AuthConsentSnapshotsTable {
  id: ColumnType<string, string | undefined, never>;
  deployment_revision: ColumnType<string, string, never>;
  manifest_digest: ColumnType<string, string, never>;
  terms_version: ColumnType<string, string, never>;
  privacy_version: ColumnType<string, string, never>;
  news_version: ColumnType<string, string, never>;
  terms_digest: ColumnType<string, string, never>;
  privacy_digest: ColumnType<string, string, never>;
  news_digest: ColumnType<string, string, never>;
  registered_at: ColumnType<Date, Date | undefined, never>;
}

export interface AuthLocalTestGateTable {
  singleton: Generated<boolean>;
  database_name: string;
  database_oid: number;
  registered_at: Generated<Date>;
  registered_by: Generated<string>;
  gate_revision: Generated<string>;
}

export interface BatchHandoffDownloadsTable {
  id: Generated<string>;
  seller_id: string;
  batch_id: string;
  file_id: string;
  downloaded_by: string;
  downloaded_at: Generated<Date>;
}

export interface BatchHandoffFilesTable {
  id: Generated<string>;
  seller_id: string;
  batch_id: string;
  file_no: number;
  prior_file_id: string | null;
  asset_id: string;
  created_at: Generated<Date>;
  superseded_at: Date | null;
  superseded_event_id: string | null;
}

export interface BatchHandoffQuestionReasonsTable {
  seller_id: ColumnType<string | null, never, never>;
  batch_id: ColumnType<string | null, never, never>;
  file_id: ColumnType<string | null, never, never>;
  order_item_id: ColumnType<string | null, never, never>;
  reason: ColumnType<string | null, never, never>;
}

export interface BatchPreviewAssetsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  batch_id: ColumnType<string, string, never>;
  batch_revision: ColumnType<string, string, never>;
  asset_id: ColumnType<string, string, never>;
  created_at: ColumnType<Date, Date | undefined, never>;
  template_snapshot_id: ColumnType<string | null, string | null | undefined, never>;
}

export interface BatchTemplateLineSnapshotsTable {
  id: ColumnType<string, never, never>;
  seller_id: ColumnType<string, never, never>;
  batch_id: ColumnType<string, never, never>;
  snapshot_id: ColumnType<string, never, never>;
  line_id: ColumnType<string, never, never>;
  order_item_id: ColumnType<string, never, never>;
  sale_option_id: ColumnType<string | null, never, never>;
  option_revision: ColumnType<string | null, never, never>;
  supplier_item_name_text: ColumnType<string | null, never, never>;
  order_quantity_text: ColumnType<string, never, never>;
  unit_quantity_text: ColumnType<string | null, never, never>;
}

export interface BatchTemplateSnapshotsTable {
  id: ColumnType<string, never, never>;
  seller_id: ColumnType<string, never, never>;
  batch_id: ColumnType<string, never, never>;
  supplier_id: ColumnType<string, never, never>;
  batch_revision: ColumnType<string, never, never>;
  template_version_id: ColumnType<string | null, never, never>;
  template_revision: ColumnType<string | null, never, never>;
  rule_format_version: ColumnType<number | null, never, never>;
  batch_date: ColumnType<Date, never, never>;
  created_at: ColumnType<Date, never, never>;
  generation_transaction_id: ColumnType<string, never, never>;
}

export interface BrowserBudgetWindowsTable {
  id: Generated<string>;
  seller_id: string;
  scope_id: string;
  window_started_at: Date;
  window_ends_at: Date;
  page_count: string;
  minute_count: string;
  hour_count: string;
  blocked_until: Date | null;
  signal_count: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ChannelConnectionsTable {
  id: Generated<string>;
  seller_id: string;
  sales_source_id: string;
  provider: string;
  external_account_id: string;
  credential_ref: string | null;
  credential_generation: string;
  expires_at: Date | null;
  last_success_at: Date | null;
  next_collect_at: Date | null;
  revoked_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  version: Generated<string>;
  state_changed_at: Generated<Date>;
  state: "미연결" | "확인중" | "연결됨" | "만료임박" | "재인증필요" | "연결실패" | "해제됨";
  mutation_revision: ColumnType<string, undefined, never>;
}

export interface ClaimExchangeOutcomesTable {
  id: Generated<string>;
  seller_id: string;
  claim_id: string;
  outcome: string | null;
  outcome_at: Date | null;
  recorded_at: Generated<Date>;
  transaction_id: Generated<string>;
}

export interface ClaimsTable {
  id: Generated<string>;
  seller_id: string;
  order_item_id: string;
  sales_source_id: string;
  connection_id: string | null;
  external_claim_group_id: string | null;
  external_claim_key: string;
  origin: string;
  kind: "cancel" | "return" | "exchange";
  external_status_raw: string;
  external_created_at: Date | null;
  observed_at: Date;
  cancel_state: "감지됨" | "판매자전달대기" | "출고확인중" | "판매자확인필요" | "판매처처리가능" | "출고됨" | "취소완료" | "취소거부됨" | "고객철회됨" | "출고후취소확인" | null;
  return_state: "접수감지" | "판매자회수안내대기" | "회수진행" | "검수대기" | "판매처처리대기" | "재발송대기" | "처리완료" | "거부완료" | "고객철회됨" | null;
  deadline_at: Date | null;
  supplier_reply_due_at: Date | null;
  closed_at: Date | null;
  replacement_run_id: string | null;
  original_item_ref: string | null;
  version: Generated<string>;
  state_changed_at: Generated<Date>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  claim_round: Generated<number>;
  deadline_date_only: boolean | null;
  exchange_outcome: string | null;
  exchange_outcome_at: Date | null;
  return_observed_state: "received" | "processing" | "completed" | "withdrawn" | "rejected" | "unknown" | null;
  cancel_replacement_run_id: string | null;
  replacement_cancel_confirmed_at: Date | null;
}

export interface CollectionCheckpointsTable {
  id: Generated<string>;
  seller_id: string;
  scope_id: string;
  operation_kind: string;
  last_complete_until: Date | null;
  page_cursor: string | null;
  window_from: Date | null;
  window_to: Date | null;
  last_success_at: Date | null;
  last_observed_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CommandReceiptsTable {
  id: Generated<string>;
  seller_id: string;
  actor_type: "owner" | "portal_grant" | "runner_device" | "public_form";
  actor_id: string;
  operation_kind: string;
  idempotency_key: string;
  request_digest: string;
  status: string;
  response_ref: JsonValue | null;
  received_at: Date;
  completed_at: Date | null;
  expires_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  submission_transaction_id: ColumnType<string | null, undefined, never>;
}

export interface ConnectionCollectionSettingsTable {
  id: Generated<string>;
  seller_id: string;
  connection_id: string;
  optional_collection_enabled: Generated<boolean>;
  optional_collection_minutes: string | null;
}

export interface ConnectionOperationsTable {
  id: Generated<string>;
  seller_id: string;
  connection_id: string;
  operation_kind: string;
  method: string;
  execution_location: string;
  auto_ack_enabled: boolean;
  enabled: boolean;
  config_version: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CredentialSecretsTable {
  id: Generated<string>;
  seller_id: string;
  connection_id: string | null;
  supplier_connection_id: string | null;
  generation: string;
  ciphertext: Buffer;
  wrapped_dek: Buffer;
  kms_key_ref: string;
  nonce: Buffer;
  algorithm_version: string;
  rotated_at: Date | null;
  revoked_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface DeliveryAttemptsTable {
  id: Generated<string>;
  seller_id: string;
  batch_id: string | null;
  claim_id: string | null;
  share_attempt_id: string | null;
  channel: string;
  provider_app_ref: string | null;
  provider_event_id: string | null;
  room_fingerprint: string | null;
  confirmation_kind: string;
  confirmed_by: string | null;
  confirmed_at: Date | null;
  file_downloaded_at: Date | null;
  failure_code: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  mark_event_id: string | null;
  handoff_file_id: string | null;
}

export interface DesktopPushSubscriptionsTable {
  id: Generated<string>;
  seller_id: string;
  user_id: string;
  endpoint_hash: string;
  encrypted_endpoint: Buffer | null;
  encrypted_p256dh: Buffer | null;
  encrypted_auth: Buffer | null;
  device_type: string;
  consented_at: Date;
  revoked_at: Date | null;
  provider_invalidated_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ExceptionJobEvidenceTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  exception_id: ColumnType<string, string, never>;
  job_id: ColumnType<string, string, never>;
  state_event_id: ColumnType<string, string, never>;
  role: ColumnType<"opening_skip" | "resolving_success", "opening_skip" | "resolving_success", never>;
}

export interface ExceptionTargetsTable {
  id: Generated<string>;
  seller_id: string;
  exception_id: string;
  order_item_id: string | null;
  connection_id: string | null;
  runner_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ExceptionsTable {
  id: Generated<string>;
  seller_id: string;
  kind: string;
  cause_domain: string;
  cause_id: string;
  category: string;
  due_at: Date | null;
  urgent_at: Date | null;
  immediate_action: boolean;
  assignee_id: string | null;
  snoozed_until: Date | null;
  resolved_at: Date | null;
  validation_result: JsonValue | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  version: Generated<string>;
  state_changed_at: Generated<Date>;
  state: "열림" | "긴급" | "담당중" | "미룸" | "해결됨" | "자동해소됨";
  read_operation_kind: string | null;
  supplier_id: string | null;
}

export interface ExecutionScopesTable {
  id: Generated<string>;
  seller_id: string;
  connection_id: string | null;
  supplier_connection_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ExecutionWindowsTable {
  id: Generated<string>;
  seller_id: string;
  scope_id: string;
  start_local: string;
  end_local: string;
  ends_next_day: boolean;
  timezone: string;
  revision: string;
  effective_from: Date;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface FileAssetsTable {
  id: Generated<string>;
  seller_id: string;
  purpose: string;
  object_key: string | null;
  local_temp_ref: string | null;
  contains_pii: boolean;
  delete_due_at: Date | null;
  deleted_at: Date | null;
  content_hash: string;
  inspection_state: string;
  verified_media_type: string | null;
  verified_byte_size: string | null;
  checked_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  retention_fixed_at: Date | null;
  inspection_error_catalog_ref: "file-inspection-v1" | "file-inspection-v2" | null;
  preview_object_key: string | null;
}

export interface FileInspectionErrorsTable {
  id: Generated<string>;
  seller_id: string;
  asset_id: string;
  position: number;
  code: "INSPECTION_CONTENT_TYPE_UNSUPPORTED" | "INSPECTION_UNREADABLE" | "INSPECTION_EXPANDED_LIMIT" | "INSPECTION_MACRO" | "INSPECTION_FORMULA" | "INSPECTION_UNSAFE" | "INSPECTION_IMAGE_METADATA" | "INSPECTION_MORE_ERRORS" | "INSPECTION_IMAGE_TOO_LARGE";
  path: string;
}

export interface FulfillmentRunsTable {
  id: Generated<string>;
  seller_id: string;
  order_item_id: string;
  kind: "primary" | "replacement";
  supplier_id: string | null;
  option_snapshot: JsonValue;
  components_snapshot: JsonValue;
  mapping_revision: string | null;
  replacement_claim_id: string | null;
  prior_run_id: string | null;
  dispatched_confirmed_at: Date | null;
  stopped_at: Date | null;
  ended_at: Date | null;
  terminal_outcome: string | null;
  current_shipment_id: string | null;
  portal_locked_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  version: Generated<string>;
  state_changed_at: Generated<Date>;
  state: "신규" | "매칭필요" | "발주대기" | "발주보류" | "발주전송됨" | "공급사확인" | "공급사불가" | "출고중지요청" | "출고중지됨" | "송장수령" | "송장오류" | "송장반영중" | "반영확인필요" | "발송처리완료" | "이행중단" | "수취인가림";
  confirmation_wait_until: Date | null;
  marketplace_dispatched_at: Date | null;
  marketplace_close_basis: "dispatch_status" | "dispatched_at" | "claim" | null;
}

export interface HumanChecksTable {
  id: Generated<string>;
  seller_id: string;
  job_id: string;
  attempt_id: string;
  lease_id: string;
  runner_device_id: string;
  scope_id: string;
  lease_generation: string;
  device_key_generation: string;
  recovery_epoch: string;
  gate: "captcha" | "authentication" | "login" | "unexpected_screen";
  state: "waiting" | "resume_requested" | "rechecking" | "resolved" | "failed";
  expires_at: Date;
  evidence_asset_id: string | null;
  requested_at: Date;
  resume_requested_at: Date | null;
  rechecked_at: Date | null;
  resolved_at: Date | null;
  failure_code: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ImageAssetsTable {
  id: Generated<string>;
  seller_id: string;
  thumbnail_object_key: string | null;
  original_url: string;
  source_listing_id: string | null;
  fetched_at: Date | null;
  content_hash: string | null;
  status: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface IntakeBatchesTable {
  id: Generated<string>;
  seller_id: string;
  file_hash: string;
  form_version: string;
  original_asset_id: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface IntakeLinesTable {
  id: Generated<string>;
  seller_id: string;
  intake_id: string;
  batch_id: string | null;
  source_row_number: number | null;
  row_number: number;
  sale_option_id: string | null;
  quantity: number | null;
  encrypted_recipient: Buffer | null;
  field_errors: JsonValue;
  field_confidence: JsonValue;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  order_form_id: string | null;
  source_form_line_id: string | null;
  form_display_price_krw: string | null;
  submission_transaction_id: ColumnType<string | null, undefined, never>;
}

export interface IntakesTable {
  id: Generated<string>;
  seller_id: string;
  sales_source_id: string;
  order_form_id: string | null;
  submission_receipt_id: string | null;
  intake_method: "direct" | "excel" | "form" | "paste";
  received_at: Date;
  seller_confirmed_at: Date | null;
  payment_confirmed_at: Date | null;
  payment_due_at: Date | null;
  discard_reason: string | null;
  encrypted_original_text: Buffer | null;
  original_asset_id: string | null;
  registered_order_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  version: Generated<string>;
  state_changed_at: Generated<Date>;
  state: "접수됨" | "확인필요" | "결제대기" | "등록됨" | "폐기됨";
  auto_discard_due_at: ColumnType<Date, never, never>;
  discarded_at: Date | null;
  discard_event_id: string | null;
  pii_purge_due_at: Date | null;
  pii_purged_at: Date | null;
  retention_base_at: Date | null;
  record_purge_due_at: Date | null;
  retention_policy_revision: Generated<string>;
  submission_transaction_id: ColumnType<string | null, undefined, never>;
}

export interface JobAttemptEventsTable {
  id: Generated<string>;
  seller_id: string;
  attempt_id: string;
  event_kind: string;
  progress_sequence: string | null;
  request_digest: string | null;
  occurred_at: Date;
  result_code: string | null;
  masked_evidence_asset_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  stage: string | null;
  completed_items: number | null;
  total_items: number | null;
}

export interface JobAttemptsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  job_id: ColumnType<string, string, never>;
  sequence: ColumnType<string, string, never>;
  lease_id: ColumnType<string, string, never>;
  runner_device_id: ColumnType<string | null, string | null | undefined, never>;
  lease_generation: ColumnType<string, string, never>;
  device_key_generation: ColumnType<string | null, string | null | undefined, never>;
  recovery_epoch: ColumnType<string, string, never>;
  not_after: ColumnType<Date, Date, never>;
  started_at: ColumnType<Date, Date, never>;
  created_at: ColumnType<Date, Date | undefined, never>;
  updated_at: ColumnType<Date, Date | undefined, never>;
  input_revision: ColumnType<string | null, string | null | undefined, never>;
}

export interface JobInputSnapshotsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  job_id: ColumnType<string, string, never>;
  input_revision: ColumnType<string, string, never>;
  kind: ColumnType<"order.collect" | "order.ack" | "shipment.write" | "shipment.update" | "claim.read" | "product.list" | "supplier.upload" | "supplier.tracking", "order.collect" | "order.ack" | "shipment.write" | "shipment.update" | "claim.read" | "product.list" | "supplier.upload" | "supplier.tracking", never>;
  policy_revision: ColumnType<string, string, never>;
  initial_scheduled_at: ColumnType<Date, Date, never>;
  read_deadline_at: ColumnType<Date | null, Date | null | undefined, never>;
  enqueue_cause: ColumnType<"scheduled" | "accountWindow" | "selectedItems", "scheduled" | "accountWindow" | "selectedItems", never>;
  query_start: ColumnType<Date | null, Date | null | undefined, never>;
  query_end: ColumnType<Date | null, Date | null | undefined, never>;
  status_policy_revision: ColumnType<string | null, string | null | undefined, never>;
  query_scope: ColumnType<"accountWindow" | "selectedItems" | null, "accountWindow" | "selectedItems" | null | undefined, never>;
  full_scan: ColumnType<boolean | null, boolean | null | undefined, never>;
  batch_id: ColumnType<string | null, string | null | undefined, never>;
  batch_revision: ColumnType<string | null, string | null | undefined, never>;
  template_file_id: ColumnType<string | null, string | null | undefined, never>;
  template_revision: ColumnType<string | null, string | null | undefined, never>;
  frozen_at: ColumnType<Date | null, Date | null | undefined, never>;
  created_at: ColumnType<Date, Date | undefined, never>;
  enqueue_transaction_id: ColumnType<string, undefined, never>;
  template_snapshot_id: ColumnType<string | null, string | null | undefined, never>;
}

export interface JobInputStatusesTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  job_id: ColumnType<string, string, never>;
  input_revision: ColumnType<string, string, never>;
  position: ColumnType<number, number, never>;
  status: ColumnType<string, string, never>;
}

export interface JobInputTargetsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  job_id: ColumnType<string, string, never>;
  input_revision: ColumnType<string, string, never>;
  order_item_id: ColumnType<string, string, never>;
  item_revision: ColumnType<string, string, never>;
  fulfillment_id: ColumnType<string | null, string | null | undefined, never>;
  shipment_id: ColumnType<string | null, string | null | undefined, never>;
  batch_id: ColumnType<string | null, string | null | undefined, never>;
}

export interface JobTargetObservationsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  job_id: ColumnType<string, string, never>;
  input_revision: ColumnType<string, string, never>;
  attempt_id: ColumnType<string, string, never>;
  target_id: ColumnType<string, string, never>;
  stage: ColumnType<"preflight" | "result" | "reconcile", "preflight" | "result" | "reconcile", never>;
  replay_key: ColumnType<string, string, never>;
  request_digest: ColumnType<string, string, never>;
  observed_at: ColumnType<Date, Date, never>;
  recorded_at: ColumnType<Date, Date | undefined, never>;
  external_state: ColumnType<string | null, string | null | undefined, never>;
  carrier_code: ColumnType<string | null, string | null | undefined, never>;
  tracking_number: ColumnType<string | null, string | null | undefined, never>;
  result: ColumnType<"applied" | "not_applied" | "unknown", "applied" | "not_applied" | "unknown", never>;
  evidence_asset_id: ColumnType<string | null, string | null | undefined, never>;
}

export interface JobTargetsTable {
  id: Generated<string>;
  seller_id: string;
  job_id: string;
  order_item_id: string | null;
  batch_id: string | null;
  claim_id: string | null;
  target_revision: string;
  result: JsonValue | null;
  observed_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface JobWritePermitsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  job_id: ColumnType<string, string, never>;
  attempt_id: ColumnType<string, string, never>;
  lease_id: ColumnType<string, string, never>;
  lease_generation: ColumnType<string, string, never>;
  runner_device_id: ColumnType<string | null, string | null | undefined, never>;
  device_key_generation: ColumnType<string | null, string | null | undefined, never>;
  recovery_epoch: ColumnType<string, string, never>;
  receipt_id: ColumnType<string, string, never>;
  guard_revision: ColumnType<string, string, never>;
  shipment_revision: ColumnType<string | null, string | null | undefined, never>;
  pre_observation_refs: ColumnType<JsonValue, JsonValue, never>;
  write_started_at: ColumnType<Date, Date, never>;
  expires_at: ColumnType<Date, Date, never>;
  not_after: ColumnType<Date, Date, never>;
  confirmation_until: ColumnType<Date, Date, never>;
  created_at: ColumnType<Date, Date | undefined, never>;
  updated_at: ColumnType<Date, Date | undefined, never>;
}

export interface JobsTable {
  id: Generated<string>;
  seller_id: string;
  kind: string;
  read_write: "read" | "write";
  method: string;
  execution_location: string;
  connection_id: string | null;
  supplier_connection_id: string | null;
  runner_id: string | null;
  scheduled_at: Date;
  available_at: Date;
  deadline_at: Date | null;
  not_after: Date | null;
  recovery_epoch: string | null;
  idempotency_key: string;
  policy_revision: string;
  lease_owner: string | null;
  lease_generation: Generated<string>;
  lease_expires_at: Date | null;
  attempt_count: Generated<number>;
  confirmed_absent_retry_count: Generated<number>;
  procedure_version: string | null;
  finished_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  version: Generated<string>;
  state_changed_at: Generated<Date>;
  state: "예약됨" | "에이전트대기" | "실행중" | "재시도대기" | "사람확인대기" | "결과확인필요" | "성공" | "부분성공" | "실패" | "건너뜀";
  enqueue_transaction_id: ColumnType<string | null, undefined, never>;
  input_revision: string | null;
}

export interface KakaoConnectionsTable {
  id: Generated<string>;
  user_id: string;
  provider_app_ref: string;
  generation: string;
  state: "linked" | "unlink_pending" | "unlinked";
  linked_at: Date;
  unlink_confirmed_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface KakaoUnlinkInboxTable {
  id: Generated<string>;
  provider_app_ref: string;
  user_id: string;
  observed_connection_id: string | null;
  observed_generation: string;
  referrer_type: "ACCOUNT_DELETE" | "FORCED_ACCOUNT_DELETE" | "INCOMPLETE_SIGN_UP" | "UNLINK_FROM_APPS" | "UNLINK_FROM_ADMIN";
  first_received_at: Date;
  last_received_at: Date;
  duplicate_count: Generated<string>;
  assignment_state: Generated<"assigned" | "ambiguous" | "ignored">;
  assigned_connection_id: string | null;
  closure_request_id: string | null;
  processed_at: Date | null;
  last_error_code: string | null;
  next_retry_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  association_evidence_ref: string | null;
  verified_at: Date | null;
  verification_revision: string | null;
}

export interface LocalIdentityVerificationsTable {
  id: ColumnType<string, string | undefined, never>;
  user_id: ColumnType<string, string, never>;
  provider_app_ref: ColumnType<string, string, never>;
  auth_subject: ColumnType<string, string, never>;
  connection_id: ColumnType<string, string, never>;
  connection_generation: ColumnType<string, string, never>;
  verified_at: ColumnType<Date, undefined, never>;
  consumed_at: ColumnType<Date, undefined, never>;
  transaction_id: ColumnType<string, undefined, never>;
  result_session_id: ColumnType<string, string, never>;
  verification_revision: ColumnType<string, undefined, never>;
}

export interface MappingProposalsTable {
  id: Generated<string>;
  seller_id: string;
  listing_id: string;
  candidate_option_id: string;
  input_revision: string;
  status: string;
  origin: string;
  confidence: string | null;
  rejected_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface MappingRulesTable {
  id: Generated<string>;
  seller_id: string;
  listing_id: string;
  sales_source_id: string;
  external_product_id: string;
  option_text_exact: string;
  sale_option_id: string;
  quantity_multiplier: number;
  revision: string;
  approved_by: string;
  approved_at: Date;
  retired_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface NotificationDeliveriesTable {
  id: Generated<string>;
  seller_id: string;
  notification_id: string;
  channel: string;
  subscription_id: string | null;
  runner_device_id: string | null;
  client_event_id: string;
  delivered_at: Date | null;
  failure_code: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface NotificationsTable {
  id: Generated<string>;
  seller_id: string;
  event_id: string;
  recipient_user_id: string;
  kind: string;
  product_id: string | null;
  order_item_id: string | null;
  exception_id: string | null;
  read_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface OidcLoginTransactionsTable {
  id: Generated<string>;
  provider_app_ref: string;
  state_hash: string;
  nonce_hash: string;
  login_cookie_hash: string;
  issued_at: Date;
  expires_at: Date;
  consumed_at: Date | null;
  state: "pending" | "exchanging" | "completed" | "failed";
  verified_user_id: string | null;
  result_session_id: string | null;
  failure_code: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface OptionComponentsTable {
  id: Generated<string>;
  seller_id: string;
  sale_option_id: string;
  sku_id: string;
  units: number;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface OptionCostVersionsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  sale_option_id: ColumnType<string, string, never>;
  amount_krw: ColumnType<string | null, string | null | undefined, never>;
  recorded_at: ColumnType<Date, Date, never>;
  effective_from: ColumnType<Date | null, Date | null | undefined, never>;
  initial_backfill: ColumnType<boolean, boolean, never>;
  approved_by: ColumnType<string, string, never>;
  created_at: ColumnType<Date, Date | undefined, never>;
  updated_at: ColumnType<Date, Date | undefined, never>;
  value_state: ColumnType<string, string | undefined, never>;
  cost_contract_revision: ColumnType<string | null, string | null | undefined, never>;
}

export interface OrderFormLinesTable {
  id: Generated<string>;
  seller_id: string;
  form_id: string;
  listing_id: string;
  sale_option_id: string;
  position: number;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  selected_mapping_rule_id: ColumnType<string | null, undefined, never>;
  selected_mapping_revision: ColumnType<string | null, undefined, never>;
  selected_quantity_multiplier: ColumnType<number | null, undefined, never>;
  selected_product_id: ColumnType<string | null, undefined, never>;
}

export interface OrderFormsTable {
  id: Generated<string>;
  seller_id: string;
  created_by_user_id: string;
  title: string;
  token_hash: string;
  expires_at: Date | null;
  revoked_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface OrderItemsTable {
  id: Generated<string>;
  seller_id: string;
  order_id: string;
  sales_source_id: string;
  external_order_item_id: string;
  listing_id: string | null;
  sale_option_id: string | null;
  mapping_rule_id: string | null;
  quantity: number;
  name_snapshot: string;
  option_snapshot: string;
  external_status_raw: string;
  external_order_type: string;
  external_observed_at: Date;
  dispatch_due_at: Date | null;
  gross_line_krw: string | null;
  discount_line_krw: string | null;
  price_basis: string | null;
  cost_version_id: string | null;
  cancel_confirmed_at: Date | null;
  return_confirmed_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  retention_base_at: Date | null;
  record_purge_due_at: Date | null;
  retention_fixed_at: Date | null;
  retention_basis: JsonValue | null;
  retention_policy_revision: Generated<string>;
  mutation_revision: ColumnType<string, undefined, never>;
  dispatch_wait_chosen_at: Date | null;
  quantity_unit: "listing" | "sale_option";
  last_unshipped_at: Date | null;
  undispatched_read_at: Date | null;
  recipient_not_collected: Generated<boolean>;
}

export interface OrderRecipientsTable {
  id: Generated<string>;
  seller_id: string;
  order_item_id: string;
  encrypted_name: Buffer | null;
  encrypted_phone: Buffer | null;
  phone_kind: string | null;
  encrypted_address: Buffer | null;
  encrypted_postcode: Buffer | null;
  encrypted_memo: Buffer | null;
  privacy_state: string;
  masked_at: Date | null;
  mask_due_at: Date | null;
  restore_reapplied_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface OrdersTable {
  id: Generated<string>;
  seller_id: string;
  sales_source_id: string;
  connection_id: string | null;
  external_order_id: string;
  origin: string;
  ordered_at: Date;
  paid_at: Date | null;
  seller_confirmed_at: Date | null;
  payment_confirmed_by: string | null;
  intake_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface OutboxEventsTable {
  id: Generated<string>;
  seller_id: string;
  event_id: string;
  topic: string;
  payload_version: string;
  payload_redacted: JsonValue;
  published_at: Date | null;
  attempts: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PlatformControlTable {
  id: Generated<string>;
  singleton_key: string;
  recovery_epoch: string;
  recovery_state: string;
  applied_ledger_revision: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PoAssignmentsTable {
  id: Generated<string>;
  seller_id: string;
  order_item_id: string;
  fulfillment_id: string;
  batch_id: string;
  line_id: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PoExclusionTemplateColumnsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  exclusion_id: ColumnType<string, string, never>;
  batch_id: ColumnType<string, string, never>;
  supplier_id: ColumnType<string, string, never>;
  template_version_id: ColumnType<string, string, never>;
  exception_id: ColumnType<string, string, never>;
  column_position: ColumnType<number, number, never>;
}

export interface PoExclusionsTable {
  id: Generated<string>;
  seller_id: string;
  batch_id: string;
  order_item_id: string;
  reason: "재조회 실패" | "클레임 보류" | "ORDER_CANCELED" | "매칭 필요" | "quantity_unknown" | "양식 필수 칸 비어 있음" | "발송 확인" | "받는 사람 없음" | "판매처에서 이미 발송됨" | "거래처 상품 연결 끊김" | "거래처 상품 바뀜" | "거래처 품절" | "교환 중복 의심";
  checked_at: Date;
  override_by: string | null;
  override_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  template_transaction_id: ColumnType<string | null, undefined, never>;
  line_id: string | null;
  last_override_by: ColumnType<string | null, undefined, never>;
  last_override_at: ColumnType<Date | null, undefined, never>;
  write_transaction_id: ColumnType<string | null, undefined, never>;
}

export interface PoLinesTable {
  id: Generated<string>;
  seller_id: string;
  batch_id: string;
  fulfillment_id: string;
  order_item_id: string;
  product_snapshot: string;
  option_snapshot: string;
  sku_snapshot: JsonValue;
  quantity: number;
  supplier_id: string;
  ended_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  mapping_multiplier: number | null;
  left_unsent: ColumnType<boolean | null, undefined, never>;
  line_number: ColumnType<string, undefined, never>;
}

export interface PortalGrantsTable {
  id: Generated<string>;
  seller_id: string;
  supplier_id: string;
  batch_id: string | null;
  claim_id: string | null;
  order_item_id: string | null;
  purpose: "order" | "return";
  token_hash: string;
  verified_phone_ref: string;
  verified_at: Date | null;
  locked_at: Date | null;
  expires_at: Date | null;
  revoked_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ProductSchedulesTable {
  id: Generated<string>;
  seller_id: string;
  product_id: string | null;
  timezone: string;
  enabled: boolean;
  revision: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  supplier_id: string | null;
  workplace: Generated<boolean>;
  set_by: Generated<string>;
}

export interface ProductsTable {
  id: Generated<string>;
  seller_id: string;
  name: string;
  default_supplier_id: string | null;
  default_schedule_id: string | null;
  representative_image_id: string | null;
  retired_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  mutation_revision: ColumnType<string, undefined, never>;
}

export interface PurchaseOrdersTable {
  id: Generated<string>;
  seller_id: string;
  supplier_id: string;
  scheduled_at: Date;
  channel_snapshot: string;
  mode_snapshot: string;
  template_revision: string;
  frozen_at: Date | null;
  completed_at: Date | null;
  confirmation_due_at: Date | null;
  locked_at: Date | null;
  expires_at: Date | null;
  send_idempotency_key: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  version: Generated<string>;
  state_changed_at: Generated<Date>;
  state: "차수열림" | "전송전확인" | "검토대기" | "전송중" | "사람확인대기" | "전달실패" | "전달됨" | "무응답" | "확인완료" | "취소됨" | "판매자발송대기" | "방확인대기" | "링크잠김" | "링크만료";
  delivered_at: Date | null;
  delivery_evidence_event_id: string | null;
  delivery_attempt_id: string | null;
  confirmed_at: Date | null;
  mutation_revision: ColumnType<string, undefined, never>;
  template_snapshot_id: string | null;
  slot_released: Generated<boolean>;
  advanced_from_at: Date | null;
}

export interface ReadSnapshotConnectionRowsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  snapshot_id: ColumnType<string, string, never>;
  sales_source_id: ColumnType<string, string, never>;
  key_domain: ColumnType<"external_id" | "raw_name", "external_id" | "raw_name", never>;
  key_digest: ColumnType<Buffer, undefined, never>;
  representative_listing_id: ColumnType<string, string, never>;
  display_product_name: ColumnType<string, string, never>;
  option_text: ColumnType<string, string, never>;
  position: ColumnType<string, string, never>;
  waiting_order_count: ColumnType<string, string, never>;
  members: ColumnType<JsonValue, JsonValue, never>;
  external_product_id: ColumnType<string | null, string | null, never>;
}

export interface ReadSnapshotCoverageTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  snapshot_id: ColumnType<string, string, never>;
  dataset: ColumnType<"products" | "tasks" | "dispatches" | "sales" | "connection_rows", "products" | "tasks" | "dispatches" | "sales" | "connection_rows", never>;
  state: ColumnType<"complete" | "partial" | "uncollected", "complete" | "partial" | "uncollected", never>;
  observed_as_of: ColumnType<Date | null, Date | null | undefined, never>;
  stale: ColumnType<boolean, boolean, never>;
  checkpoint_id: ColumnType<string | null, string | null | undefined, never>;
  scope_id: ColumnType<string | null, string | null | undefined, never>;
  operation_kind: ColumnType<string | null, string | null | undefined, never>;
  last_complete_until: ColumnType<Date | null, Date | null | undefined, never>;
  last_success_at: ColumnType<Date | null, Date | null | undefined, never>;
}

export interface ReadSnapshotDispatchItemsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  snapshot_id: ColumnType<string, string, never>;
  batch_id: ColumnType<string, string, never>;
  order_item_id: ColumnType<string, string, never>;
  product_id: ColumnType<string | null, string | null | undefined, never>;
  sale_option_id: ColumnType<string | null, string | null | undefined, never>;
  remaining: ColumnType<boolean | null, boolean | null | undefined, never>;
}

export interface ReadSnapshotDispatchesTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  snapshot_id: ColumnType<string, string, never>;
  batch_id: ColumnType<string, string, never>;
  scheduled_at: ColumnType<Date, Date, never>;
  batch_state: ColumnType<string, string, never>;
  sent: ColumnType<boolean, boolean, never>;
  delivery_attempt_id: ColumnType<string | null, string | null | undefined, never>;
  delivery_event_id: ColumnType<string | null, string | null | undefined, never>;
  delivered_at: ColumnType<Date | null, Date | null | undefined, never>;
  channel_snapshot: ColumnType<string | null, string | null | undefined, never>;
  earliest_dispatch_due_at: ColumnType<Date | null, Date | null | undefined, never>;
  late_order_count: ColumnType<number | null, number | null | undefined, never>;
  urgent_again_at: ColumnType<Date | null, Date | null | undefined, never>;
}

export interface ReadSnapshotExcludedOrdersTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  snapshot_id: ColumnType<string, string, never>;
  order_item_id: ColumnType<string, string, never>;
  reason: ColumnType<"marketplace_canceled" | "marketplace_shipped" | "cancel_requested" | "exchange_check" | "mapping_required" | "quantity_unknown" | "missing_supplier" | "supply_connection_removed" | "supply_product_changed" | "supply_out_of_stock" | "template_required_empty" | "recheck_failed", "marketplace_canceled" | "marketplace_shipped" | "cancel_requested" | "exchange_check" | "mapping_required" | "quantity_unknown" | "missing_supplier" | "supply_connection_removed" | "supply_product_changed" | "supply_out_of_stock" | "template_required_empty" | "recheck_failed", never>;
  batch_id: ColumnType<string | null, string | null | undefined, never>;
  scheduled_at: ColumnType<Date | null, Date | null | undefined, never>;
  ended_confirmed_at: ColumnType<Date | null, Date | null | undefined, never>;
  product_id: ColumnType<string | null, string | null | undefined, never>;
  listing_source_id: ColumnType<string | null, undefined, never>;
  listing_external_product_id: ColumnType<string | null, undefined, never>;
  listing_product_name: ColumnType<string | null, undefined, never>;
  option_name: ColumnType<string | null, undefined, never>;
  missing_columns: ColumnType<string[] | null, string[] | null | undefined, never>;
  task_state: ColumnType<"available" | "none" | "uncollected", "available" | "none" | "uncollected", never>;
  task_id: ColumnType<string | null, string | null | undefined, never>;
}

export interface ReadSnapshotProductListItemsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  snapshot_id: ColumnType<string, string, never>;
  product_id: ColumnType<string, string, never>;
  product_name: ColumnType<string, string, never>;
  normalized_name: ColumnType<string, string, never>;
  last_checked_at: ColumnType<Date | null, Date | null | undefined, never>;
  registered_position: ColumnType<string, string, never>;
  urgent_position: ColumnType<string, string, never>;
  work_position: ColumnType<string, string, never>;
  todo_count: ColumnType<string, string, never>;
  urgent_count: ColumnType<string, string, never>;
  work_revenue: ColumnType<JsonValue, JsonValue, never>;
  display_revenue: ColumnType<JsonValue, JsonValue, never>;
}

export interface ReadSnapshotProductsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  snapshot_id: ColumnType<string, string, never>;
  product_id: ColumnType<string, string, never>;
  product_name: ColumnType<string, string, never>;
  normalized_name: ColumnType<string, string, never>;
  last_checked_at: ColumnType<Date | null, Date | null | undefined, never>;
  registered_position: ColumnType<string, string, never>;
  urgent_position: ColumnType<string, string, never>;
  work_position: ColumnType<string, string, never>;
  work_revenue: ColumnType<JsonValue | null, JsonValue | null | undefined, never>;
  display_revenue: ColumnType<JsonValue | null, JsonValue | null | undefined, never>;
  on_sale: ColumnType<boolean | null, boolean | null | undefined, never>;
  archived: ColumnType<boolean | null, undefined, never>;
  dispatch_ready: ColumnType<boolean | null, boolean | null | undefined, never>;
}

export interface ReadSnapshotTasksTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  snapshot_id: ColumnType<string, string, never>;
  action_key: ColumnType<string, string, never>;
  target_kind: ColumnType<"mapping_group" | "order_item" | "batch" | "claim" | "connection" | "device" | "collection_scope" | "operation_scope" | "product" | "sale_option" | "supplier", "mapping_group" | "order_item" | "batch" | "claim" | "connection" | "device" | "collection_scope" | "operation_scope" | "product" | "sale_option" | "supplier", never>;
  target_id: ColumnType<string | null, string | null | undefined, never>;
  target_key: ColumnType<Buffer, undefined, never>;
  operation_kind: ColumnType<string | null, string | null | undefined, never>;
  category: ColumnType<"발주·상품" | "송장" | "연결·실행기" | "클레임", "발주·상품" | "송장" | "연결·실행기" | "클레임", never>;
  relation: ColumnType<"product" | "unlinked_sale" | "unlinked_claim" | "unrelated", "product" | "unlinked_sale" | "unlinked_claim" | "unrelated", never>;
  urgent: ColumnType<boolean, boolean, never>;
  due_at: ColumnType<Date | null, Date | null | undefined, never>;
  position: ColumnType<string, string, never>;
  product_ids: ColumnType<string[], string[] | undefined, never>;
  exception_ids: ColumnType<string[], string[] | undefined, never>;
  listing_ids: ColumnType<string[], string[] | undefined, never>;
  job_ids: ColumnType<string[], string[] | undefined, never>;
  derived_on_read: ColumnType<boolean, boolean | undefined, never>;
  listing_source_id: ColumnType<string | null, undefined, never>;
  listing_external_product_id: ColumnType<string | null, undefined, never>;
  listing_product_name: ColumnType<string | null, undefined, never>;
  option_name: ColumnType<string | null, undefined, never>;
  supplier_id: ColumnType<string | null, string | null | undefined, never>;
  facts_version: ColumnType<number | null, number | null | undefined, never>;
  badge_kind: ColumnType<"out_of_stock" | "cancel_block" | "cancel_check" | "return_check" | "exchange_check" | "connection_required" | "connection_check" | "missing_supplier" | "missing_order_time" | "missing_item_name" | "missing_sku" | "supply_connection_removed" | "supply_product_changed" | "low_stock" | "stock_discrepancy" | "stock_check" | "tracking_check" | "tracking_input" | "tracking_apply_check" | "order_sheet_blank" | "supplier_no_response" | null, "out_of_stock" | "cancel_block" | "cancel_check" | "return_check" | "exchange_check" | "connection_required" | "connection_check" | "missing_supplier" | "missing_order_time" | "missing_item_name" | "missing_sku" | "supply_connection_removed" | "supply_product_changed" | "low_stock" | "stock_discrepancy" | "stock_check" | "tracking_check" | "tracking_input" | "tracking_apply_check" | "order_sheet_blank" | "supplier_no_response" | null | undefined, never>;
  deadline_kind: ColumnType<"shipping" | "dispatch_schedule" | "cancel_claim" | "return_claim" | "exchange_claim" | null, "shipping" | "dispatch_schedule" | "cancel_claim" | "return_claim" | "exchange_claim" | null | undefined, never>;
  due_date_only: ColumnType<boolean | null, boolean | null | undefined, never>;
  missing_fields: ColumnType<string[] | null, string[] | null | undefined, never>;
  ordered_at: ColumnType<Date | null, Date | null | undefined, never>;
  claim_type: ColumnType<"cancel" | "return" | "exchange" | null, "cancel" | "return" | "exchange" | null | undefined, never>;
  claim_state: ColumnType<string | null, string | null | undefined, never>;
  claim_shipped: ColumnType<boolean | null, boolean | null | undefined, never>;
  supplier_answer_state: ColumnType<"before_order" | "self_ship" | "needs_delivery" | "waiting" | "answered" | "not_asked" | null, "before_order" | "self_ship" | "needs_delivery" | "waiting" | "answered" | "not_asked" | null | undefined, never>;
  supplier_answer_result: ColumnType<"out_of_stock" | "stopped" | "already_shipped" | null, "out_of_stock" | "stopped" | "already_shipped" | null | undefined, never>;
  supplier_answered_at: ColumnType<Date | null, Date | null | undefined, never>;
  detail_supplier_id: ColumnType<string | null, string | null | undefined, never>;
  waiting_order_count: ColumnType<string | null, string | null | undefined, never>;
  earliest_shipping_due_at: ColumnType<Date | null, Date | null | undefined, never>;
  last_collected_at: ColumnType<Date | null, Date | null | undefined, never>;
  claim_task: ColumnType<"cancel_before_shipping" | "cancel_while_sending" | "already_shipped" | "canceled_shipment" | "claim_check" | "collection_notice" | "collection_delayed" | "marketplace_processing" | "shipment_resume_notice" | "send_back_to_customer" | null, "cancel_before_shipping" | "cancel_while_sending" | "already_shipped" | "canceled_shipment" | "claim_check" | "collection_notice" | "collection_delayed" | "marketplace_processing" | "shipment_resume_notice" | "send_back_to_customer" | null | undefined, never>;
  claim_id: ColumnType<string | null, string | null | undefined, never>;
  marketplace_dispatched: ColumnType<boolean | null, boolean | null | undefined, never>;
  replacement_state: ColumnType<"none" | "stopped" | "shipped" | "self_ship_shipped" | "self_ship_tracking_pending" | null, "none" | "stopped" | "shipped" | "self_ship_shipped" | "self_ship_tracking_pending" | null | undefined, never>;
  connection_check_reason: ColumnType<"renamed" | "first_seen" | "sales_stopped" | "product_removed" | null, "renamed" | "first_seen" | "sales_stopped" | "product_removed" | null | undefined, never>;
  shipment_id: ColumnType<string | null, string | null | undefined, never>;
  order_revision: ColumnType<string | null, string | null | undefined, never>;
  stock_causes: ColumnType<string[] | null, string[] | null | undefined, never>;
  recipient_masked: ColumnType<boolean | null, boolean | null | undefined, never>;
  sent_outside_connection: ColumnType<boolean | null, boolean | null | undefined, never>;
  prior_return_type: ColumnType<"none" | "return" | "exchange" | null, "none" | "return" | "exchange" | null | undefined, never>;
  prior_return_supplier_id: ColumnType<string | null, string | null | undefined, never>;
  prior_return_self_ship: ColumnType<boolean | null, boolean | null | undefined, never>;
  send_back_self_ship: ColumnType<boolean | null, boolean | null | undefined, never>;
  unfinished_order_count: ColumnType<string | null, string | null | undefined, never>;
}

export interface ReadSnapshotTokensTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  snapshot_id: ColumnType<string | null, string | null | undefined, never>;
  kind: ColumnType<"home" | "listing_connection_rows" | "product_sales" | "product_list" | "listProducts" | "listListingConnectionRows" | "listHomeTasks" | "listHomeDispatches" | "listHomeProductSales", "home" | "listing_connection_rows" | "product_sales" | "product_list" | "listProducts" | "listListingConnectionRows" | "listHomeTasks" | "listHomeDispatches" | "listHomeProductSales", never>;
  expires_at: ColumnType<Date, undefined, never>;
  forget_at: ColumnType<Date, undefined, never>;
  scope_digest: ColumnType<Buffer, undefined, never>;
  scope_token_id: ColumnType<string | null, string | null | undefined, never>;
  request_digest: ColumnType<Buffer | null, Buffer | null | undefined, never>;
  period_from: ColumnType<Date | null, Date | null | undefined, never>;
  period_to: ColumnType<Date | null, Date | null | undefined, never>;
  sort: ColumnType<"urgent_first" | "registered" | "work_priority" | null, "urgent_first" | "registered" | "work_priority" | null | undefined, never>;
  after_position: ColumnType<string | null, string | null | undefined, never>;
  request_fingerprint_version: ColumnType<number, undefined, never>;
}

export interface ReadSnapshotsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  actor_user_id: ColumnType<string | null, string, never>;
  kind: ColumnType<"home" | "sales" | "connection_rows" | "products", "home" | "sales" | "connection_rows" | "products", never>;
  visibility_digest: ColumnType<Buffer | null, Buffer, never>;
  as_of: ColumnType<Date, undefined, never>;
  expires_at: ColumnType<Date, undefined, never>;
  work_from: ColumnType<Date | null, undefined, never>;
  work_to: ColumnType<Date | null, undefined, never>;
  display_from: ColumnType<Date | null, Date | null | undefined, never>;
  display_to: ColumnType<Date | null, Date | null | undefined, never>;
  connection_token_id: ColumnType<string | null, string | null | undefined, never>;
  connection_row_count: ColumnType<string | null, undefined, never>;
  build_xid: ColumnType<string | null, undefined, never>;
  mvcc_snapshot: ColumnType<string | null, undefined, never>;
  request_fingerprint_salt: ColumnType<Buffer | null, Buffer, never>;
  request_fingerprint_version: ColumnType<number, undefined, never>;
  forget_at: ColumnType<Date, undefined, never>;
  payload_purged_at: ColumnType<Date | null, undefined, never>;
  excluded_order_count: ColumnType<string | null, string | null | undefined, never>;
  next_dispatch_state: ColumnType<string | null, string | null | undefined, never>;
  next_dispatch_at: ColumnType<Date | null, Date | null | undefined, never>;
  next_dispatch_reason: ColumnType<string | null, string | null | undefined, never>;
}

export interface ReconsentCommandReceiptsTable {
  id: Generated<string>;
  user_id: string;
  seller_id: string;
  operation_kind: Generated<string>;
  idempotency_key: string;
  request_digest: string;
  source_reconsent_session_id: string;
  policy_snapshot_id: string;
  terms_version: string;
  terms_accepted: boolean;
  privacy_policy_version: string;
  privacy_policy_accepted: boolean;
  state: "processing" | "succeeded" | "rejected";
  http_status: number | null;
  result_code: string | null;
  result_session_id: string | null;
  received_at: Generated<Date>;
  completed_at: Date | null;
}

export interface RetentionStepsTable {
  id: Generated<string>;
  seller_id: string;
  target_kind: "intake" | "order_item" | "asset";
  target_id: string;
  stage: "pii_db" | "object" | "record_db";
  basis_at: Date;
  due_at: Date;
  basis_event_key: string;
  policy_revision: Generated<string>;
  state: "pending" | "failed" | "completed";
  attempts: Generated<number>;
  error_code: string | null;
  completed_at: Date | null;
  restore_reapplied_at: Date | null;
}

export interface RunnerCommandsTable {
  id: Generated<string>;
  seller_id: string;
  runner_device_id: string;
  device_key_generation: string;
  recovery_epoch: string;
  kind: "session_check" | "focus_browser" | "share_kakao_excel" | "share_claim_message";
  scope_id: string | null;
  job_id: string | null;
  share_attempt_id: string | null;
  human_check_id: string | null;
  issued_receipt_id: string | null;
  issuance_key: string;
  state: "pending" | "received" | "completed" | "failed";
  issued_at: Date;
  not_after: Date;
  received_at: Date | null;
  completed_at: Date | null;
  result_code: string | null;
  retired_at: Date | null;
  retire_reason: string | null;
  effect_uncertain: boolean;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  check_sequence: ColumnType<string | null, undefined, never>;
  session_check_state: "로그인됨" | "로그인필요" | "확인못함" | null;
}

export interface RunnerDevicesTable {
  id: Generated<string>;
  seller_id: string;
  public_key: string;
  key_generation: string;
  device_name: string;
  os: string;
  app_version: string;
  min_version_seen: string;
  heartbeat_at: Date | null;
  revoked_at: Date | null;
  revoke_requested_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  version: Generated<string>;
  state_changed_at: Generated<Date>;
  state: "미등록" | "등록대기" | "연결됨" | "꺼짐" | "업데이트필요" | "회수됨";
}

export interface RunnerRegistrationsTable {
  id: Generated<string>;
  seller_id: string;
  code_hash: string | null;
  issued_at: Date | null;
  expires_at: Date | null;
  consumed_at: Date | null;
  replacement_confirmed_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  version: Generated<string>;
  state_changed_at: Generated<Date>;
  state: "미등록" | "등록대기" | "연결됨" | "꺼짐" | "업데이트필요" | "회수됨";
}

export interface RunnerScopeLoginReportsTable {
  id: Generated<string>;
  seller_id: string;
  scope_id: string;
  device_id: string;
  key_generation: string;
  recovery_epoch: string;
  command_id: string;
  check_sequence: string;
  state: "로그인됨" | "로그인필요" | "확인못함";
  accepted_at: Generated<Date>;
}

export interface SaleOptionSupplierItemsTable {
  id: ColumnType<string, never, never>;
  seller_id: ColumnType<string, never, never>;
  sale_option_id: ColumnType<string, never, never>;
  supplier_id: ColumnType<string, never, never>;
  item_name: ColumnType<string, never, never>;
  confirmed_by_user_id: ColumnType<string, never, never>;
  confirmed_at: ColumnType<Date, never, never>;
}

export interface SaleOptionsTable {
  id: Generated<string>;
  seller_id: string;
  product_id: string;
  name: string;
  supplier_override_id: string | null;
  schedule_override_id: string | null;
  retired_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  mutation_revision: ColumnType<string, undefined, never>;
}

export interface SalesListingsTable {
  id: Generated<string>;
  seller_id: string;
  sales_source_id: string;
  source_listing_key: string;
  external_product_id: string | null;
  external_option_id: string | null;
  product_name_raw: string;
  option_text_raw: string;
  price_krw: string | null;
  sale_status_raw: string | null;
  observed_at: Date | null;
  missing_since: Date | null;
  retired_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  version: Generated<string>;
  state_changed_at: Generated<Date>;
  mapping_state: "발견됨" | "제안있음" | "연결됨" | "재확인필요";
  mutation_revision: ColumnType<string, undefined, never>;
}

export interface SalesSourcesTable {
  id: Generated<string>;
  seller_id: string;
  kind: "toss" | "manual";
  label: string;
  retired_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ScheduleDefaultSlotsTable {
  id: Generated<string>;
  seller_id: string;
  settings_id: string;
  position: number;
  local_time: string;
}

export interface ScheduleOccurrencesTable {
  id: Generated<string>;
  seller_id: string;
  schedule_id: string | null;
  slot_id: string | null;
  scheduled_at: Date;
  collect_at: Date;
  revision: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  kind: Generated<string>;
}

export interface ScheduleSettingsTable {
  id: Generated<string>;
  seller_id: string;
  timezone: string;
  start_local: string;
  end_local: string;
  ends_next_day: boolean;
  mutation_revision: ColumnType<string, undefined, never>;
}

export interface ScheduleSlotsTable {
  id: Generated<string>;
  seller_id: string;
  schedule_id: string;
  local_time: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  weekdays: number;
  enabled: Generated<boolean>;
  retired_at: Date | null;
}

export interface SellerHomeVisitsTable {
  seller_id: string;
  last_opened_at: Date;
  period_start_at: Date | null;
  period_end_at: Date | null;
  sent_day_counts: number[] | null;
  shipped_day_counts: number[] | null;
  confirmed_at: Date | null;
}

export interface SellerSessionsTable {
  id: Generated<string>;
  user_id: string;
  seller_id: string | null;
  session_kind: "signup" | "reconsent" | "owner";
  token_hash: string;
  csrf_secret_hash: string;
  issued_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  replaced_at: Date | null;
  replaced_by_session_id: string | null;
  login_transaction_id: string | null;
  signup_receipt_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  policy_snapshot_id: string | null;
  kakao_connection_id: string | null;
  connection_generation: string | null;
  reconsent_receipt_id: string | null;
  auth_contract_revision: Generated<string | null>;
  local_identity_verification_id: string | null;
}

export interface SellersTable {
  id: Generated<string>;
  owner_user_id: string;
  name: string | null;
  timezone: Generated<string>;
  role: Generated<string>;
  registered_at: Date;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  business_name: string | null;
}

export interface ShareAttemptsTable {
  id: Generated<string>;
  seller_id: string;
  batch_id: string | null;
  claim_id: string | null;
  kind: "kakao_link" | "kakao_excel" | "claim_message";
  created_by_user_id: string;
  issued_receipt_id: string;
  message_template_version: string;
  message_args_redacted: JsonValue;
  file_asset_id: string | null;
  portal_grant_id: string | null;
  expires_at: Date;
  superseded_at: Date | null;
  closed_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ShipmentsTable {
  id: Generated<string>;
  seller_id: string;
  fulfillment_id: string;
  revision: string;
  carrier_code: string | null;
  tracking_number_raw: string;
  tracking_number_key: string;
  validation_result: JsonValue;
  submitted_by: string | null;
  source: string;
  observed_at: Date;
  superseded_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SignupCommandReceiptsTable {
  id: Generated<string>;
  user_id: string;
  operation_kind: string;
  idempotency_key: string;
  request_digest: string;
  source_signup_session_id: string;
  terms_version: string;
  terms_accepted: boolean;
  privacy_policy_version: string;
  privacy_policy_accepted: boolean;
  product_updates_notice_version: string;
  product_updates_accepted: boolean;
  state: "processing" | "succeeded" | "rejected";
  http_status: number | null;
  result_code: string | null;
  result_seller_id: string | null;
  result_session_id: string | null;
  received_at: Date;
  completed_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  policy_snapshot_id: string | null;
}

export interface SkusTable {
  id: Generated<string>;
  seller_id: string;
  code: string;
  name: string;
  supplier_id: string | null;
  supplier_item_code: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface StateEventsTable {
  id: ColumnType<string, string | undefined, never>;
  seller_id: ColumnType<string, string, never>;
  domain: ColumnType<string, string, never>;
  connection_id: ColumnType<string | null, string | null | undefined, never>;
  job_id: ColumnType<string | null, string | null | undefined, never>;
  fulfillment_id: ColumnType<string | null, string | null | undefined, never>;
  batch_id: ColumnType<string | null, string | null | undefined, never>;
  claim_id: ColumnType<string | null, string | null | undefined, never>;
  exception_id: ColumnType<string | null, string | null | undefined, never>;
  intake_id: ColumnType<string | null, string | null | undefined, never>;
  listing_id: ColumnType<string | null, string | null | undefined, never>;
  ai_task_id: ColumnType<string | null, string | null | undefined, never>;
  device_id: ColumnType<string | null, string | null | undefined, never>;
  registration_id: ColumnType<string | null, string | null | undefined, never>;
  sale_option_id: ColumnType<string | null, string | null | undefined, never>;
  transition_id: ColumnType<string, string, never>;
  from_state: ColumnType<string, string, never>;
  to_state: ColumnType<string, string, never>;
  actor_type: ColumnType<string, string, never>;
  actor_id: ColumnType<string | null, string | null | undefined, never>;
  reason_code: ColumnType<string | null, string | null | undefined, never>;
  occurred_at: ColumnType<Date, Date, never>;
  recorded_at: ColumnType<Date, Date | undefined, never>;
  policy_revision: ColumnType<string, string, never>;
  correlation_id: ColumnType<string, string, never>;
  created_at: ColumnType<Date, Date | undefined, never>;
  updated_at: ColumnType<Date, Date | undefined, never>;
  transaction_id: ColumnType<string, string | undefined, never>;
  aggregate_version: ColumnType<string | null, string | null | undefined, never>;
  terminal_time_source: ColumnType<"channel" | "collection_confirmation" | "shipment_confirmation" | null, "channel" | "collection_confirmation" | "shipment_confirmation" | null | undefined, never>;
  switch_snapshot: ColumnType<JsonValue | null, JsonValue | null | undefined, never>;
  stop_delivery_event_id: ColumnType<string | null, string | null | undefined, never>;
}

export interface SupplierClosedDayTargetsTable {
  id: Generated<string>;
  seller_id: string;
  closed_day_id: string;
  supplier_id: string;
  scope: Generated<string>;
  retired_at: Date | null;
  created_at: Generated<Date>;
}

export interface SupplierClosedDaysTable {
  id: Generated<string>;
  seller_id: string;
  name: string | null;
  scope: "workplace" | "all_suppliers" | "suppliers";
  set_by: Generated<string>;
  day_rule: string;
  month_day: number | null;
  week_ordinal: number | null;
  weekday: number | null;
  starts_on: Date | null;
  ends_on: Date | null;
  retired_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SupplierConnectionsTable {
  id: Generated<string>;
  seller_id: string;
  supplier_id: string;
  platform_name: string;
  external_account_id: string | null;
  credential_ref: string | null;
  state: string;
  browser_profile_ref: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  method: "browser" | "manual" | null;
  retired_at: Date | null;
  mutation_revision: ColumnType<string, undefined, never>;
}

export interface SupplierContactsTable {
  id: Generated<string>;
  seller_id: string;
  supplier_id: string;
  encrypted_name: Buffer;
  encrypted_phone: Buffer;
  encrypted_email: Buffer | null;
  key_reference: string;
}

export interface SupplierDispatchClosedDaysTable {
  seller_id: ColumnType<string | null, never, never>;
  supplier_id: ColumnType<string | null, never, never>;
  closed_day_id: ColumnType<string | null, never, never>;
}

export interface SupplierDispatchSourcesTable {
  seller_id: ColumnType<string | null, never, never>;
  supplier_id: ColumnType<string | null, never, never>;
  source: ColumnType<string | null, never, never>;
  schedule_id: ColumnType<string | null, never, never>;
}

export interface SupplierRepliesTable {
  id: Generated<string>;
  seller_id: string;
  batch_id: string | null;
  line_id: string | null;
  claim_id: string | null;
  order_item_id: string;
  grant_id: string | null;
  receipt_id: string;
  reply_kind: string;
  reply_source: string;
  actor_user_id: string | null;
  client_request_uuid: string;
  request_digest: string;
  occurred_at: Date;
  recorded_at: Generated<Date>;
  result: string;
  reason: string | null;
  shipment_id: string | null;
  photo_asset_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SupplierTemplateVersionsTable {
  id: ColumnType<string, never, never>;
  seller_id: ColumnType<string, never, never>;
  supplier_id: ColumnType<string, never, never>;
  revision: ColumnType<string, never, never>;
  previous_version_id: ColumnType<string | null, never, never>;
  rule_format_version: ColumnType<number, never, never>;
  layout_spec: ColumnType<JsonValue, never, never>;
  column_specs: ColumnType<JsonValue, never, never>;
  created_by_user_id: ColumnType<string, never, never>;
  created_at: ColumnType<Date, never, never>;
  publish_transaction_id: ColumnType<string, never, never>;
}

export interface SuppliersTable {
  id: Generated<string>;
  seller_id: string;
  name: string;
  kind: "supplier" | "self" | "3pl";
  contact_ref: string;
  delivery_channel: string;
  send_mode: string;
  mode_enabled_at: Date | null;
  confirmed_batch_count: Generated<number>;
  confirmation_due_rule: string;
  template_asset_id: string | null;
  last_room_fingerprint: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  confirmation_due_minutes: number | null;
  mutation_revision: ColumnType<string, undefined, never>;
  current_template_version_id: string | null;
}

export interface TrackingReservationsTable {
  id: Generated<string>;
  seller_id: string;
  order_item_id: string;
  shipment_id: string;
  tracking_number_key: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface UserConsentEventsTable {
  id: ColumnType<string, string | undefined, never>;
  user_id: ColumnType<string, string, never>;
  sequence: ColumnType<string, string, never>;
  source_signup_receipt_id: ColumnType<string | null, string | null | undefined, never>;
  consent_kind: ColumnType<"terms" | "privacy_processing" | "feature_news", "terms" | "privacy_processing" | "feature_news", never>;
  policy_version: ColumnType<string, string, never>;
  action: ColumnType<"agree" | "decline" | "withdraw", "agree" | "decline" | "withdraw", never>;
  occurred_at: ColumnType<Date, Date, never>;
  recorded_at: ColumnType<Date, Date | undefined, never>;
  created_at: ColumnType<Date, Date | undefined, never>;
  updated_at: ColumnType<Date, Date | undefined, never>;
  source_reconsent_receipt_id: ColumnType<string | null, string | null | undefined, never>;
}

export interface UsersTable {
  id: Generated<string>;
  auth_subject: string;
  display_name: string;
  current_kakao_connection_id: string | null;
  signup_completed_at: Date | null;
  kakao_disconnected_at: Date | null;
  withdrawn_at: Date | null;
  disabled_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  first_effective_closure_request_id: string | null;
}

export interface Database {
  account_closure_attempts: AccountClosureAttemptsTable;
  account_closure_requests: AccountClosureRequestsTable;
  account_leases: AccountLeasesTable;
  ai_claims: AiClaimsTable;
  ai_submissions: AiSubmissionsTable;
  ai_tasks: AiTasksTable;
  asset_intakes: AssetIntakesTable;
  asset_order_items: AssetOrderItemsTable;
  auth_access_gates: AuthAccessGatesTable;
  auth_consent_head: AuthConsentHeadTable;
  auth_consent_snapshots: AuthConsentSnapshotsTable;
  auth_local_test_gate: AuthLocalTestGateTable;
  batch_handoff_downloads: BatchHandoffDownloadsTable;
  batch_handoff_files: BatchHandoffFilesTable;
  batch_handoff_question_reasons: BatchHandoffQuestionReasonsTable;
  batch_preview_assets: BatchPreviewAssetsTable;
  batch_template_line_snapshots: BatchTemplateLineSnapshotsTable;
  batch_template_snapshots: BatchTemplateSnapshotsTable;
  browser_budget_windows: BrowserBudgetWindowsTable;
  channel_connections: ChannelConnectionsTable;
  claim_exchange_outcomes: ClaimExchangeOutcomesTable;
  claims: ClaimsTable;
  collection_checkpoints: CollectionCheckpointsTable;
  command_receipts: CommandReceiptsTable;
  connection_collection_settings: ConnectionCollectionSettingsTable;
  connection_operations: ConnectionOperationsTable;
  credential_secrets: CredentialSecretsTable;
  delivery_attempts: DeliveryAttemptsTable;
  desktop_push_subscriptions: DesktopPushSubscriptionsTable;
  exception_job_evidence: ExceptionJobEvidenceTable;
  exception_targets: ExceptionTargetsTable;
  exceptions: ExceptionsTable;
  execution_scopes: ExecutionScopesTable;
  execution_windows: ExecutionWindowsTable;
  file_assets: FileAssetsTable;
  file_inspection_errors: FileInspectionErrorsTable;
  fulfillment_runs: FulfillmentRunsTable;
  human_checks: HumanChecksTable;
  image_assets: ImageAssetsTable;
  intake_batches: IntakeBatchesTable;
  intake_lines: IntakeLinesTable;
  intakes: IntakesTable;
  job_attempt_events: JobAttemptEventsTable;
  job_attempts: JobAttemptsTable;
  job_input_snapshots: JobInputSnapshotsTable;
  job_input_statuses: JobInputStatusesTable;
  job_input_targets: JobInputTargetsTable;
  job_target_observations: JobTargetObservationsTable;
  job_targets: JobTargetsTable;
  job_write_permits: JobWritePermitsTable;
  jobs: JobsTable;
  kakao_connections: KakaoConnectionsTable;
  kakao_unlink_inbox: KakaoUnlinkInboxTable;
  local_identity_verifications: LocalIdentityVerificationsTable;
  mapping_proposals: MappingProposalsTable;
  mapping_rules: MappingRulesTable;
  notification_deliveries: NotificationDeliveriesTable;
  notifications: NotificationsTable;
  oidc_login_transactions: OidcLoginTransactionsTable;
  option_components: OptionComponentsTable;
  option_cost_versions: OptionCostVersionsTable;
  order_form_lines: OrderFormLinesTable;
  order_forms: OrderFormsTable;
  order_items: OrderItemsTable;
  order_recipients: OrderRecipientsTable;
  orders: OrdersTable;
  outbox_events: OutboxEventsTable;
  platform_control: PlatformControlTable;
  po_assignments: PoAssignmentsTable;
  po_exclusion_template_columns: PoExclusionTemplateColumnsTable;
  po_exclusions: PoExclusionsTable;
  po_lines: PoLinesTable;
  portal_grants: PortalGrantsTable;
  product_schedules: ProductSchedulesTable;
  products: ProductsTable;
  purchase_orders: PurchaseOrdersTable;
  read_snapshot_connection_rows: ReadSnapshotConnectionRowsTable;
  read_snapshot_coverage: ReadSnapshotCoverageTable;
  read_snapshot_dispatch_items: ReadSnapshotDispatchItemsTable;
  read_snapshot_dispatches: ReadSnapshotDispatchesTable;
  read_snapshot_excluded_orders: ReadSnapshotExcludedOrdersTable;
  read_snapshot_product_list_items: ReadSnapshotProductListItemsTable;
  read_snapshot_products: ReadSnapshotProductsTable;
  read_snapshot_tasks: ReadSnapshotTasksTable;
  read_snapshot_tokens: ReadSnapshotTokensTable;
  read_snapshots: ReadSnapshotsTable;
  reconsent_command_receipts: ReconsentCommandReceiptsTable;
  retention_steps: RetentionStepsTable;
  runner_commands: RunnerCommandsTable;
  runner_devices: RunnerDevicesTable;
  runner_registrations: RunnerRegistrationsTable;
  runner_scope_login_reports: RunnerScopeLoginReportsTable;
  sale_option_supplier_items: SaleOptionSupplierItemsTable;
  sale_options: SaleOptionsTable;
  sales_listings: SalesListingsTable;
  sales_sources: SalesSourcesTable;
  schedule_default_slots: ScheduleDefaultSlotsTable;
  schedule_occurrences: ScheduleOccurrencesTable;
  schedule_settings: ScheduleSettingsTable;
  schedule_slots: ScheduleSlotsTable;
  seller_home_visits: SellerHomeVisitsTable;
  seller_sessions: SellerSessionsTable;
  sellers: SellersTable;
  share_attempts: ShareAttemptsTable;
  shipments: ShipmentsTable;
  signup_command_receipts: SignupCommandReceiptsTable;
  skus: SkusTable;
  state_events: StateEventsTable;
  supplier_closed_day_targets: SupplierClosedDayTargetsTable;
  supplier_closed_days: SupplierClosedDaysTable;
  supplier_connections: SupplierConnectionsTable;
  supplier_contacts: SupplierContactsTable;
  supplier_dispatch_closed_days: SupplierDispatchClosedDaysTable;
  supplier_dispatch_sources: SupplierDispatchSourcesTable;
  supplier_replies: SupplierRepliesTable;
  supplier_template_versions: SupplierTemplateVersionsTable;
  suppliers: SuppliersTable;
  tracking_reservations: TrackingReservationsTable;
  user_consent_events: UserConsentEventsTable;
  users: UsersTable;
}
