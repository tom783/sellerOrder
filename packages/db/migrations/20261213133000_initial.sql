-- migrate:up

-- T277-16 / DB 0.1.0-draft.5 / R30. 빈 PostgreSQL 17 DB 전용.

-- NOLOGIN 그룹 역할의 사전 준비는 DevOps 소유. 이 파일은 클러스터 역할을 만들지 않는다.

DO $$
BEGIN
  IF current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999 THEN RAISE EXCEPTION 'PostgreSQL 17 전용'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S') AND c.relname<>'schema_migrations') THEN RAISE EXCEPTION '첫 migration은 빈 DB만 허용'; END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('sellerorder_owner','sellerorder_app','sellerorder_auth','sellerorder_connector','sellerorder_delivery','sellerorder_cleanup') AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcanlogin)<>6 THEN RAISE EXCEPTION 'DevOps NOLOGIN/NOBYPASSRLS 역할 사전 준비 필요'; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('sellerorder_app','sellerorder_auth','sellerorder_connector','sellerorder_delivery','sellerorder_cleanup') AND pg_has_role(oid,'sellerorder_owner','MEMBER')) THEN RAISE EXCEPTION '앱/제한 역할은 테이블 소유자에 속할 수 없음'; END IF;
END $$;

ALTER TABLE schema_migrations OWNER TO sellerorder_owner;

SET LOCAL ROLE sellerorder_owner;

SET LOCAL lock_timeout = '5s';

SET LOCAL statement_timeout = '60s';

REVOKE CREATE ON SCHEMA public FROM PUBLIC;

CREATE TABLE users (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  auth_subject text NOT NULL UNIQUE,
  display_name text NOT NULL,
  current_kakao_connection_id uuid,
  signup_completed_at timestamptz,
  kakao_disconnected_at timestamptz,
  withdrawn_at timestamptz,
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id)
);

CREATE TABLE sellers (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL UNIQUE,
  name text NOT NULL,
  timezone text NOT NULL DEFAULT 'Asia/Seoul' CHECK(timezone='Asia/Seoul'),
  role text NOT NULL DEFAULT 'owner' CHECK(role='owner'),
  registered_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(owner_user_id,id)
);

CREATE TABLE user_consent_events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK(sequence>0),
  source_signup_receipt_id uuid,
  consent_kind text NOT NULL CHECK(consent_kind IN ('terms','privacy_processing','feature_news')),
  policy_version text NOT NULL,
  action text NOT NULL CHECK(action IN ('agree','decline','withdraw')),
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(user_id,sequence),
  UNIQUE(user_id,id),
  CHECK (recorded_at>=occurred_at)
);

CREATE TABLE seller_sessions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  seller_id uuid,
  session_kind text NOT NULL CHECK(session_kind IN ('signup','owner')),
  token_hash text NOT NULL UNIQUE,
  csrf_secret_hash text NOT NULL,
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  replaced_at timestamptz,
  replaced_by_session_id uuid,
  login_transaction_id uuid UNIQUE,
  signup_receipt_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(user_id,id),
  CHECK ((session_kind='signup' AND seller_id IS NULL) OR (session_kind='owner' AND seller_id IS NOT NULL)),
  CHECK (num_nonnulls(login_transaction_id,signup_receipt_id)=1),
  CHECK (issued_at<expires_at),
  CHECK ((replaced_at IS NULL)=(replaced_by_session_id IS NULL))
);

CREATE TABLE signup_command_receipts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  operation_kind text NOT NULL CHECK(operation_kind='submitSignupConsents'),
  idempotency_key uuid NOT NULL,
  request_digest text NOT NULL,
  source_signup_session_id uuid NOT NULL,
  terms_version text NOT NULL,
  terms_accepted boolean NOT NULL,
  privacy_policy_version text NOT NULL,
  privacy_policy_accepted boolean NOT NULL,
  product_updates_notice_version text NOT NULL,
  product_updates_accepted boolean NOT NULL,
  state text NOT NULL CHECK(state IN ('processing','succeeded','rejected')),
  http_status integer,
  result_code text,
  result_seller_id uuid,
  result_session_id uuid,
  received_at timestamptz NOT NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(user_id,operation_kind,idempotency_key),
  UNIQUE(user_id,id),
  CHECK (state<>'succeeded' OR (terms_accepted AND privacy_policy_accepted AND result_seller_id IS NOT NULL AND result_session_id IS NOT NULL AND completed_at IS NOT NULL))
);

CREATE TABLE oidc_login_transactions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  provider_app_ref text NOT NULL,
  state_hash text NOT NULL UNIQUE,
  nonce_hash text NOT NULL,
  login_cookie_hash text NOT NULL,
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  state text NOT NULL CHECK(state IN ('pending','exchanging','completed','failed')),
  verified_user_id uuid,
  result_session_id uuid,
  failure_code text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  CHECK (issued_at<expires_at),
  CHECK (state='pending' OR consumed_at IS NOT NULL),
  CHECK (state<>'completed' OR (verified_user_id IS NOT NULL AND result_session_id IS NOT NULL))
);

CREATE TABLE kakao_connections (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  provider_app_ref text NOT NULL,
  generation bigint NOT NULL CHECK(generation>0),
  state text NOT NULL CHECK(state IN ('linked','unlink_pending','unlinked')),
  linked_at timestamptz NOT NULL,
  unlink_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(user_id,provider_app_ref,generation),
  UNIQUE(user_id,id,generation),
  UNIQUE(user_id,id),
  CHECK (state<>'unlinked' OR unlink_confirmed_at IS NOT NULL)
);

CREATE TABLE account_closure_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  kakao_connection_id uuid NOT NULL,
  connection_generation bigint NOT NULL CHECK(connection_generation>0),
  seller_id uuid,
  source text NOT NULL CHECK(source IN ('owner','webhook')),
  reason text,
  state text NOT NULL CHECK(state IN ('accepted','running','retry_wait','completed')),
  device_revoke_state text NOT NULL CHECK(device_revoke_state IN ('not_required','pending','draining','completed')),
  provider_unlink_state text NOT NULL CHECK(provider_unlink_state IN ('pending','uncertain','confirmed')),
  ledger_apply_state text NOT NULL CHECK(ledger_apply_state IN ('pending','applied')),
  owner_receipt_id uuid,
  requested_at timestamptz NOT NULL,
  device_revoked_at timestamptz,
  provider_confirmed_at timestamptz,
  ledger_entry_ref text,
  applied_ledger_revision text,
  completed_at timestamptz,
  attempt_sequence bigint NOT NULL DEFAULT 0 CHECK(attempt_sequence>=0),
  next_retry_at timestamptz,
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(user_id,kakao_connection_id),
  UNIQUE(user_id,id,kakao_connection_id),
  UNIQUE(user_id,id),
  CHECK ((source='owner' AND seller_id IS NOT NULL AND owner_receipt_id IS NOT NULL AND reason IN ('kakaoDisconnect','withdrawal')) OR (source='webhook' AND owner_receipt_id IS NULL AND reason IS NULL)),
  CHECK (state<>'completed' OR (completed_at IS NOT NULL AND provider_unlink_state='confirmed' AND provider_confirmed_at IS NOT NULL AND device_revoke_state IN ('not_required','completed') AND ledger_apply_state='applied' AND ledger_entry_ref IS NOT NULL AND applied_ledger_revision IS NOT NULL))
);

CREATE TABLE account_closure_attempts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  closure_request_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK(sequence>0),
  stage text NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  outcome text NOT NULL CHECK(outcome IN ('running','succeeded','failed','uncertain')),
  provider_result_code text,
  external_confirmed_at timestamptz,
  ledger_entry_ref text,
  ledger_revision text,
  error_code text,
  retry_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(closure_request_id,sequence),
  UNIQUE(user_id,id)
);

CREATE TABLE kakao_unlink_inbox (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  provider_app_ref text NOT NULL,
  user_id uuid NOT NULL,
  observed_connection_id uuid,
  observed_generation bigint NOT NULL CHECK(observed_generation>=0),
  referrer_type text NOT NULL CHECK(referrer_type IN ('ACCOUNT_DELETE','FORCED_ACCOUNT_DELETE','INCOMPLETE_SIGN_UP','UNLINK_FROM_APPS','UNLINK_FROM_ADMIN')),
  first_received_at timestamptz NOT NULL,
  last_received_at timestamptz NOT NULL,
  duplicate_count bigint NOT NULL DEFAULT 0 CHECK(duplicate_count>=0),
  assignment_state text NOT NULL CHECK(assignment_state IN ('assigned','ambiguous','ignored')),
  assigned_connection_id uuid,
  closure_request_id uuid,
  processed_at timestamptz,
  last_error_code text,
  next_retry_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(provider_app_ref,user_id,observed_generation,referrer_type),
  UNIQUE(user_id,id),
  CHECK ((observed_generation=0)=(observed_connection_id IS NULL)),
  CHECK (assignment_state<>'assigned' OR (assigned_connection_id IS NOT NULL AND closure_request_id IS NOT NULL))
);

CREATE TABLE platform_control (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  singleton_key text NOT NULL UNIQUE CHECK(singleton_key='platform'),
  recovery_epoch bigint NOT NULL CHECK(recovery_epoch>0),
  recovery_state text NOT NULL,
  applied_ledger_revision text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id)
);

CREATE TABLE sales_sources (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('toss','manual')),
  label text NOT NULL,
  retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id)
);

CREATE TABLE channel_connections (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  sales_source_id uuid NOT NULL UNIQUE,
  provider text NOT NULL CHECK(provider='toss'),
  external_account_id text NOT NULL,
  credential_ref uuid,
  credential_generation bigint NOT NULL CHECK(credential_generation>0),
  expires_at timestamptz,
  last_success_at timestamptz,
  next_collect_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version bigint NOT NULL DEFAULT 0 CHECK (version>=0),
  state_changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL,
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,provider,external_account_id),
  UNIQUE(seller_id,sales_source_id,id),
  CHECK (state IN ('미연결','확인중','연결됨','만료임박','재인증필요','연결실패','해제됨'))
);

CREATE TABLE connection_operations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  operation_kind text NOT NULL,
  method text NOT NULL,
  execution_location text NOT NULL,
  auto_ack_enabled boolean NOT NULL,
  enabled boolean NOT NULL,
  config_version bigint NOT NULL CHECK(config_version>=0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,connection_id,operation_kind)
);

CREATE TABLE credential_secrets (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  connection_id uuid,
  supplier_connection_id uuid,
  generation bigint NOT NULL CHECK(generation>0),
  ciphertext bytea NOT NULL,
  wrapped_dek bytea NOT NULL,
  kms_key_ref text NOT NULL,
  nonce bytea NOT NULL,
  algorithm_version text NOT NULL,
  rotated_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,connection_id,id),
  UNIQUE(seller_id,supplier_connection_id,id),
  CHECK (num_nonnulls(connection_id,supplier_connection_id)=1)
);

CREATE TABLE runner_registrations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  code_hash text,
  issued_at timestamptz,
  expires_at timestamptz,
  consumed_at timestamptz,
  replacement_confirmed_by uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version bigint NOT NULL DEFAULT 0 CHECK (version>=0),
  state_changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL,
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK (expires_at IS NULL OR expires_at=issued_at+interval '10 minutes'),
  CHECK (state IN ('미등록','등록대기','연결됨','꺼짐','업데이트필요','회수됨')),
  CHECK (code_hash IS NULL OR (issued_at IS NOT NULL AND expires_at IS NOT NULL))
);

CREATE TABLE runner_devices (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  public_key text NOT NULL,
  key_generation bigint NOT NULL CHECK(key_generation>0),
  device_name text NOT NULL,
  os text NOT NULL,
  app_version text NOT NULL,
  min_version_seen text NOT NULL,
  heartbeat_at timestamptz,
  revoked_at timestamptz,
  revoke_requested_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version bigint NOT NULL DEFAULT 0 CHECK (version>=0),
  state_changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL,
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,id,key_generation),
  CHECK (state IN ('미등록','등록대기','연결됨','꺼짐','업데이트필요','회수됨'))
);

CREATE TABLE suppliers (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  name text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('supplier','self','3pl')),
  contact_ref text NOT NULL,
  delivery_channel text NOT NULL,
  send_mode text NOT NULL,
  mode_enabled_at timestamptz,
  confirmed_batch_count integer NOT NULL DEFAULT 0 CHECK(confirmed_batch_count>=0),
  confirmation_due_rule text NOT NULL,
  template_asset_id uuid,
  last_room_fingerprint text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id)
);

CREATE TABLE supplier_connections (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  platform_name text NOT NULL,
  external_account_id text NOT NULL,
  credential_ref uuid,
  state text NOT NULL,
  browser_profile_ref text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id)
);

CREATE TABLE products (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  name text NOT NULL,
  default_supplier_id uuid,
  default_schedule_id uuid,
  representative_image_id uuid,
  retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id)
);

CREATE TABLE sale_options (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  product_id uuid NOT NULL,
  name text NOT NULL,
  supplier_override_id uuid,
  schedule_override_id uuid,
  retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,product_id,id)
);

CREATE TABLE skus (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  supplier_id uuid,
  supplier_item_code text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,code)
);

CREATE TABLE option_components (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  sale_option_id uuid NOT NULL,
  sku_id uuid NOT NULL,
  units integer NOT NULL CHECK(units>0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,sale_option_id,sku_id)
);

CREATE TABLE sales_listings (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  sales_source_id uuid NOT NULL,
  source_listing_key text NOT NULL,
  external_product_id text,
  external_option_id text,
  product_name_raw text NOT NULL,
  option_text_raw text NOT NULL,
  price_krw bigint CHECK(price_krw>=0),
  sale_status_raw text,
  observed_at timestamptz,
  missing_since timestamptz,
  retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version bigint NOT NULL DEFAULT 0 CHECK (version>=0),
  state_changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  mapping_state text NOT NULL,
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,sales_source_id,source_listing_key),
  UNIQUE(seller_id,sales_source_id,id),
  CHECK (mapping_state IN ('발견됨','제안있음','연결됨','재확인필요'))
);

CREATE TABLE mapping_rules (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  listing_id uuid NOT NULL,
  sales_source_id uuid NOT NULL,
  external_product_id text COLLATE "C" NOT NULL,
  option_text_exact text COLLATE "C" NOT NULL,
  sale_option_id uuid NOT NULL,
  quantity_multiplier integer NOT NULL CHECK(quantity_multiplier>0),
  revision bigint NOT NULL CHECK(revision>0),
  approved_by uuid NOT NULL,
  approved_at timestamptz NOT NULL,
  retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,id,sale_option_id),
  UNIQUE(seller_id,id,listing_id,sale_option_id)
);

CREATE TABLE mapping_proposals (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  listing_id uuid NOT NULL,
  candidate_option_id uuid NOT NULL,
  input_revision bigint NOT NULL CHECK(input_revision>=0),
  status text NOT NULL,
  origin text NOT NULL,
  confidence numeric CHECK(confidence BETWEEN 0 AND 1),
  rejected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,listing_id,candidate_option_id)
);

CREATE TABLE option_cost_versions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  sale_option_id uuid NOT NULL,
  amount_krw bigint NOT NULL CHECK(amount_krw>=0),
  recorded_at timestamptz NOT NULL,
  effective_from timestamptz,
  initial_backfill boolean NOT NULL,
  approved_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,sale_option_id,effective_from),
  UNIQUE(seller_id,sale_option_id,id),
  CHECK (initial_backfill=(effective_from IS NULL))
);

CREATE TABLE product_schedules (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  product_id uuid NOT NULL,
  timezone text NOT NULL CHECK(timezone='Asia/Seoul'),
  enabled boolean NOT NULL,
  revision bigint NOT NULL CHECK(revision>=0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,product_id,id)
);

CREATE TABLE schedule_slots (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  schedule_id uuid NOT NULL,
  local_time time NOT NULL,
  day_rule text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,schedule_id,id),
  UNIQUE(seller_id,schedule_id,local_time,day_rule)
);

CREATE TABLE schedule_occurrences (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  schedule_id uuid NOT NULL,
  slot_id uuid NOT NULL,
  scheduled_at timestamptz NOT NULL,
  collect_at timestamptz NOT NULL,
  revision bigint NOT NULL CHECK(revision>=0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,schedule_id,scheduled_at),
  CHECK (collect_at=scheduled_at-interval '45 minutes')
);

CREATE TABLE execution_scopes (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  connection_id uuid UNIQUE,
  supplier_connection_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK (num_nonnulls(connection_id,supplier_connection_id)=1)
);

CREATE TABLE execution_windows (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  scope_id uuid NOT NULL,
  start_local time NOT NULL,
  end_local time NOT NULL,
  ends_next_day boolean NOT NULL,
  timezone text NOT NULL CHECK(timezone='Asia/Seoul'),
  revision bigint NOT NULL CHECK(revision>=0),
  effective_from timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,scope_id,revision),
  CHECK (start_local<>end_local),
  CHECK (ends_next_day=(end_local<start_local))
);

CREATE TABLE browser_budget_windows (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  scope_id uuid NOT NULL,
  window_started_at timestamptz NOT NULL,
  window_ends_at timestamptz NOT NULL,
  page_count bigint NOT NULL CHECK(page_count>=0),
  minute_count bigint NOT NULL CHECK(minute_count>=0),
  hour_count bigint NOT NULL CHECK(hour_count>=0),
  blocked_until timestamptz,
  signal_count bigint NOT NULL CHECK(signal_count>=0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,scope_id,window_started_at),
  CHECK (window_started_at<window_ends_at)
);

CREATE TABLE orders (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  sales_source_id uuid NOT NULL,
  connection_id uuid,
  external_order_id text NOT NULL,
  origin text NOT NULL,
  ordered_at timestamptz NOT NULL,
  paid_at timestamptz,
  seller_confirmed_at timestamptz,
  payment_confirmed_by uuid,
  intake_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,sales_source_id,external_order_id),
  UNIQUE(seller_id,sales_source_id,id)
);

CREATE TABLE order_items (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  order_id uuid NOT NULL,
  sales_source_id uuid NOT NULL,
  external_order_item_id text NOT NULL,
  listing_id uuid,
  sale_option_id uuid,
  mapping_rule_id uuid,
  quantity integer NOT NULL CHECK(quantity>0),
  name_snapshot text NOT NULL,
  option_snapshot text NOT NULL,
  external_status_raw text NOT NULL,
  external_order_type text NOT NULL,
  external_observed_at timestamptz NOT NULL,
  dispatch_due_at timestamptz,
  gross_line_krw bigint CHECK(gross_line_krw>=0),
  discount_line_krw bigint CHECK(discount_line_krw>=0),
  price_basis text,
  cost_version_id uuid,
  cancel_confirmed_at timestamptz,
  return_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,sales_source_id,external_order_item_id)
);

CREATE TABLE order_recipients (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  order_item_id uuid NOT NULL UNIQUE,
  encrypted_name bytea,
  encrypted_phone bytea,
  phone_kind text,
  encrypted_address bytea,
  encrypted_postcode bytea,
  encrypted_memo bytea,
  privacy_state text NOT NULL,
  masked_at timestamptz,
  mask_due_at timestamptz,
  restore_reapplied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK (masked_at IS NULL OR num_nonnulls(encrypted_name,encrypted_phone,encrypted_address,encrypted_postcode,encrypted_memo)=0)
);

CREATE TABLE fulfillment_runs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  order_item_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('primary','replacement')),
  supplier_id uuid,
  option_snapshot jsonb NOT NULL,
  components_snapshot jsonb NOT NULL,
  mapping_revision bigint CHECK(mapping_revision>=0),
  replacement_claim_id uuid,
  prior_run_id uuid,
  dispatched_confirmed_at timestamptz,
  stopped_at timestamptz,
  ended_at timestamptz,
  terminal_outcome text,
  current_shipment_id uuid,
  portal_locked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version bigint NOT NULL DEFAULT 0 CHECK (version>=0),
  state_changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL,
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,order_item_id,id),
  CHECK ((kind='replacement')=(replacement_claim_id IS NOT NULL)),
  CHECK (state IN ('신규','매칭필요','발주대기','발주보류','발주전송됨','공급사확인','공급사불가','출고중지요청','출고중지됨','송장수령','송장오류','송장반영중','반영확인필요','발송처리완료','이행중단','수취인가림'))
);

CREATE TABLE purchase_orders (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  scheduled_at timestamptz NOT NULL,
  channel_snapshot text NOT NULL,
  mode_snapshot text NOT NULL,
  template_revision bigint NOT NULL CHECK(template_revision>=0),
  frozen_at timestamptz,
  completed_at timestamptz,
  confirmation_due_at timestamptz,
  locked_at timestamptz,
  expires_at timestamptz,
  send_idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version bigint NOT NULL DEFAULT 0 CHECK (version>=0),
  state_changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL,
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,supplier_id,scheduled_at),
  UNIQUE(seller_id,supplier_id,id),
  UNIQUE(seller_id,send_idempotency_key),
  CHECK (state IN ('차수열림','전송전확인','검토대기','전송중','사람확인대기','전달실패','전달됨','무응답','확인완료','취소됨','판매자발송대기','방확인대기','링크잠김','링크만료'))
);

CREATE TABLE po_lines (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  fulfillment_id uuid NOT NULL,
  order_item_id uuid NOT NULL,
  product_snapshot text NOT NULL,
  option_snapshot text NOT NULL,
  sku_snapshot jsonb NOT NULL,
  quantity integer NOT NULL CHECK(quantity>0),
  supplier_id uuid NOT NULL,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,batch_id,id),
  UNIQUE(seller_id,batch_id,order_item_id,id),
  UNIQUE(seller_id,fulfillment_id,id)
);

CREATE TABLE po_assignments (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  order_item_id uuid NOT NULL,
  fulfillment_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  line_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (seller_id,order_item_id),
  UNIQUE(id),
  UNIQUE(seller_id,id)
);

CREATE TABLE po_exclusions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  order_item_id uuid NOT NULL,
  reason text NOT NULL,
  checked_at timestamptz NOT NULL,
  override_by uuid,
  override_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,batch_id,order_item_id),
  CHECK ((override_by IS NULL)=(override_at IS NULL))
);

CREATE TABLE shipments (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  fulfillment_id uuid NOT NULL,
  revision bigint NOT NULL CHECK(revision>0),
  carrier_code text NOT NULL,
  tracking_number_raw text NOT NULL,
  tracking_number_key text NOT NULL,
  validation_result jsonb NOT NULL,
  submitted_by uuid NOT NULL,
  source text NOT NULL,
  observed_at timestamptz NOT NULL,
  superseded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,fulfillment_id,revision),
  UNIQUE(seller_id,fulfillment_id,id),
  UNIQUE(seller_id,id,tracking_number_key)
);

CREATE TABLE tracking_reservations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  order_item_id uuid NOT NULL,
  shipment_id uuid NOT NULL,
  tracking_number_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,tracking_number_key),
  UNIQUE(seller_id,order_item_id)
);

CREATE TABLE claims (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  order_item_id uuid NOT NULL,
  sales_source_id uuid NOT NULL,
  connection_id uuid,
  external_claim_group_id text,
  external_claim_key text NOT NULL,
  origin text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('cancel','return','exchange')),
  external_status_raw text NOT NULL,
  external_created_at timestamptz,
  observed_at timestamptz NOT NULL,
  cancel_state text,
  return_state text,
  deadline_at timestamptz,
  supplier_reply_due_at timestamptz,
  closed_at timestamptz,
  replacement_run_id uuid,
  original_item_ref text,
  version bigint NOT NULL DEFAULT 0 CHECK(version>=0),
  state_changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,sales_source_id,external_claim_key,order_item_id,kind),
  UNIQUE(seller_id,order_item_id,id),
  CHECK ((kind='cancel' AND cancel_state IS NOT NULL AND return_state IS NULL) OR (kind IN ('return','exchange') AND return_state IS NOT NULL AND cancel_state IS NULL)),
  CHECK (cancel_state IS NULL OR cancel_state IN ('감지됨','판매자전달대기','출고확인중','판매자확인필요','판매처처리가능','출고됨','취소완료','취소거부됨','고객철회됨','출고후취소확인')),
  CHECK (return_state IS NULL OR return_state IN ('접수감지','판매자회수안내대기','회수진행','검수대기','판매처처리대기','재발송대기','처리완료','거부완료','고객철회됨'))
);

CREATE TABLE supplier_replies (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  batch_id uuid,
  line_id uuid,
  claim_id uuid,
  order_item_id uuid NOT NULL,
  grant_id uuid,
  receipt_id uuid NOT NULL,
  reply_kind text NOT NULL,
  reply_source text NOT NULL,
  actor_user_id uuid,
  client_request_uuid uuid NOT NULL,
  request_digest text NOT NULL,
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  result text NOT NULL,
  reason text,
  shipment_id uuid,
  photo_asset_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK ((batch_id IS NOT NULL AND line_id IS NOT NULL AND claim_id IS NULL) OR (batch_id IS NULL AND line_id IS NULL AND claim_id IS NOT NULL)),
  CHECK (recorded_at>=occurred_at)
);

CREATE TABLE delivery_attempts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  batch_id uuid,
  claim_id uuid,
  share_attempt_id uuid,
  channel text NOT NULL,
  provider_app_ref text,
  provider_event_id text,
  room_fingerprint text,
  confirmation_kind text NOT NULL,
  confirmed_by uuid,
  confirmed_at timestamptz,
  file_downloaded_at timestamptz,
  failure_code text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK (num_nonnulls(batch_id,claim_id)=1)
);

CREATE TABLE portal_grants (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  batch_id uuid,
  claim_id uuid,
  order_item_id uuid,
  purpose text NOT NULL CHECK(purpose IN ('order','return')),
  token_hash text NOT NULL UNIQUE,
  verified_phone_ref text NOT NULL,
  verified_at timestamptz,
  locked_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK ((purpose='order' AND batch_id IS NOT NULL AND claim_id IS NULL AND order_item_id IS NULL) OR (purpose='return' AND batch_id IS NULL AND claim_id IS NOT NULL AND order_item_id IS NOT NULL))
);

CREATE TABLE intakes (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  sales_source_id uuid NOT NULL,
  order_form_id uuid,
  submission_receipt_id uuid UNIQUE,
  intake_method text NOT NULL CHECK(intake_method IN ('direct','excel','form','paste')),
  received_at timestamptz NOT NULL,
  seller_confirmed_at timestamptz,
  payment_confirmed_at timestamptz,
  payment_due_at timestamptz,
  discard_reason text,
  encrypted_original_text bytea,
  original_asset_id uuid,
  registered_order_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version bigint NOT NULL DEFAULT 0 CHECK (version>=0),
  state_changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL,
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK (intake_method<>'form' OR (order_form_id IS NOT NULL AND submission_receipt_id IS NOT NULL)),
  CHECK (state<>'등록됨' OR (registered_order_id IS NOT NULL AND seller_confirmed_at IS NOT NULL AND payment_confirmed_at IS NOT NULL)),
  CHECK (state IN ('접수됨','확인필요','결제대기','등록됨','폐기됨'))
);

CREATE TABLE intake_lines (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  intake_id uuid NOT NULL,
  batch_id uuid,
  source_row_number integer CHECK(source_row_number>0),
  row_number integer NOT NULL CHECK(row_number>0),
  sale_option_id uuid,
  quantity integer CHECK(quantity>0),
  encrypted_recipient bytea,
  field_errors jsonb NOT NULL,
  field_confidence jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,intake_id,row_number)
);

CREATE TABLE intake_batches (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  file_hash text NOT NULL,
  form_version text NOT NULL,
  original_asset_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,file_hash,form_version)
);

CREATE TABLE ai_tasks (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  intake_id uuid,
  listing_id uuid,
  kind text NOT NULL,
  kind_version text NOT NULL,
  redacted_input jsonb,
  input_revision bigint NOT NULL CHECK(input_revision>=0),
  candidate_snapshot jsonb,
  output_schema_version text NOT NULL,
  current_claim_id uuid,
  claimed_runner_id uuid,
  claim_attempt_id uuid,
  claim_generation bigint NOT NULL DEFAULT 0 CHECK(claim_generation>=0),
  claim_expires_at timestamptz,
  claim_device_key_generation bigint CHECK(claim_device_key_generation>0),
  claim_recovery_epoch bigint CHECK(claim_recovery_epoch>0),
  validated_proposal jsonb,
  confidence numeric CHECK(confidence BETWEEN 0 AND 1),
  provider text,
  cli_version text,
  template_version text,
  rejection_code text,
  proposal_arrived_at timestamptz,
  expires_at timestamptz NOT NULL,
  applied_by uuid,
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version bigint NOT NULL DEFAULT 0 CHECK (version>=0),
  state_changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL,
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK (num_nonnulls(intake_id,listing_id)=1),
  CHECK (num_nonnulls(current_claim_id,claimed_runner_id,claim_attempt_id,claim_expires_at,claim_device_key_generation,claim_recovery_epoch) IN (0,6)),
  CHECK (state<>'만료' OR (redacted_input IS NULL AND candidate_snapshot IS NULL AND validated_proposal IS NULL)),
  CHECK (state IN ('대기','제안도착','반영됨','폐기됨','만료')),
  CHECK (state<>'대기' OR expires_at=created_at+interval '7 days'),
  CHECK (state<>'제안도착' OR (proposal_arrived_at IS NOT NULL AND expires_at=proposal_arrived_at+interval '7 days'))
);

CREATE TABLE ai_claims (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  task_id uuid NOT NULL,
  runner_device_id uuid NOT NULL,
  attempt_id uuid NOT NULL UNIQUE,
  generation bigint NOT NULL CHECK(generation>0),
  device_key_generation bigint NOT NULL CHECK(device_key_generation>0),
  recovery_epoch bigint NOT NULL CHECK(recovery_epoch>0),
  local_run_id uuid NOT NULL,
  trigger text NOT NULL CHECK(trigger IN ('seller_button','local_schedule','local_ai_tool')),
  input_revision bigint NOT NULL CHECK(input_revision>=0),
  claimed_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  lease_token_hash text NOT NULL,
  ended_at timestamptz,
  end_reason text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,task_id,generation),
  UNIQUE(seller_id,task_id,id,runner_device_id),
  UNIQUE(seller_id,task_id,id,runner_device_id,attempt_id,generation,expires_at,device_key_generation,recovery_epoch),
  CHECK (claimed_at<expires_at)
);

CREATE TABLE ai_submissions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  task_id uuid NOT NULL,
  claim_id uuid NOT NULL,
  runner_device_id uuid NOT NULL,
  client_submission_id uuid NOT NULL,
  request_digest text NOT NULL,
  validation_result jsonb NOT NULL,
  rejection_code text,
  provider text NOT NULL,
  cli_version text NOT NULL,
  model text NOT NULL,
  template_version text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,task_id,client_submission_id)
);

CREATE TABLE exceptions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  kind text NOT NULL,
  cause_domain text NOT NULL,
  cause_id uuid NOT NULL,
  category text NOT NULL,
  due_at timestamptz,
  urgent_at timestamptz,
  immediate_action boolean NOT NULL,
  assignee_id uuid,
  snoozed_until timestamptz,
  resolved_at timestamptz,
  validation_result jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version bigint NOT NULL DEFAULT 0 CHECK (version>=0),
  state_changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL,
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK (snoozed_until IS NULL OR snoozed_until<urgent_at),
  CHECK (state IN ('열림','긴급','담당중','미룸','해결됨','자동해소됨'))
);

CREATE TABLE exception_targets (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  exception_id uuid NOT NULL,
  order_item_id uuid,
  connection_id uuid,
  runner_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK (num_nonnulls(order_item_id,connection_id,runner_id)=1)
);

CREATE TABLE jobs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  kind text NOT NULL,
  read_write text NOT NULL CHECK(read_write IN ('read','write')),
  method text NOT NULL,
  execution_location text NOT NULL,
  connection_id uuid,
  supplier_connection_id uuid,
  runner_id uuid,
  scheduled_at timestamptz NOT NULL,
  available_at timestamptz NOT NULL,
  deadline_at timestamptz,
  not_after timestamptz,
  recovery_epoch bigint CHECK(recovery_epoch>0),
  idempotency_key text NOT NULL,
  policy_revision text NOT NULL,
  lease_owner uuid,
  lease_generation bigint NOT NULL DEFAULT 0 CHECK(lease_generation>=0),
  lease_expires_at timestamptz,
  attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
  confirmed_absent_retry_count integer NOT NULL DEFAULT 0 CHECK(confirmed_absent_retry_count BETWEEN 0 AND 1),
  procedure_version text,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version bigint NOT NULL DEFAULT 0 CHECK (version>=0),
  state_changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL,
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,kind,idempotency_key),
  CHECK (num_nonnulls(connection_id,supplier_connection_id)<=1),
  CHECK ((not_after IS NULL)=(recovery_epoch IS NULL)),
  CHECK (state IN ('예약됨','에이전트대기','실행중','재시도대기','사람확인대기','결과확인필요','성공','부분성공','실패','건너뜀'))
);

CREATE TABLE job_targets (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  job_id uuid NOT NULL,
  order_item_id uuid,
  batch_id uuid,
  claim_id uuid,
  target_revision bigint NOT NULL CHECK(target_revision>=0),
  result jsonb,
  observed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK (num_nonnulls(order_item_id,batch_id,claim_id)=1)
);

CREATE TABLE account_leases (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  connection_id uuid UNIQUE,
  supplier_connection_id uuid UNIQUE,
  job_id uuid NOT NULL,
  generation bigint NOT NULL CHECK(generation>0),
  recovery_epoch bigint NOT NULL CHECK(recovery_epoch>0),
  lease_token_hash text,
  expires_at timestamptz NOT NULL,
  external_write_uncertain boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,id,job_id,generation,recovery_epoch),
  CHECK (num_nonnulls(connection_id,supplier_connection_id)=1)
);

CREATE TABLE job_attempts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  job_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK(sequence>0),
  lease_id uuid NOT NULL,
  runner_device_id uuid,
  lease_generation bigint NOT NULL CHECK(lease_generation>0),
  device_key_generation bigint CHECK(device_key_generation>0),
  recovery_epoch bigint NOT NULL CHECK(recovery_epoch>0),
  not_after timestamptz NOT NULL,
  started_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,job_id,sequence),
  UNIQUE(seller_id,id,job_id,lease_id,lease_generation,recovery_epoch,not_after),
  UNIQUE(seller_id,id,runner_device_id,device_key_generation),
  CHECK ((runner_device_id IS NULL)=(device_key_generation IS NULL)),
  CHECK (started_at<not_after)
);

CREATE TABLE job_attempt_events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  event_kind text NOT NULL,
  progress_sequence bigint CHECK(progress_sequence>=1),
  request_digest text,
  occurred_at timestamptz NOT NULL,
  result_code text,
  masked_evidence_asset_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id)
);

CREATE TABLE collection_checkpoints (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  scope_id uuid NOT NULL,
  operation_kind text NOT NULL,
  last_complete_until timestamptz,
  page_cursor text,
  window_from timestamptz,
  window_to timestamptz,
  last_success_at timestamptz,
  last_observed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,scope_id,operation_kind)
);

CREATE TABLE command_receipts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  actor_type text NOT NULL CHECK(actor_type IN ('owner','portal_grant','runner_device','public_form')),
  actor_id uuid NOT NULL,
  operation_kind text NOT NULL,
  idempotency_key uuid NOT NULL,
  request_digest text NOT NULL,
  status text NOT NULL,
  response_ref jsonb,
  received_at timestamptz NOT NULL,
  completed_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,actor_type,actor_id,operation_kind,idempotency_key)
);

CREATE TABLE state_events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  domain text NOT NULL,
  connection_id uuid,
  job_id uuid,
  fulfillment_id uuid,
  batch_id uuid,
  claim_id uuid,
  exception_id uuid,
  intake_id uuid,
  listing_id uuid,
  ai_task_id uuid,
  device_id uuid,
  registration_id uuid,
  sale_option_id uuid,
  transition_id text NOT NULL,
  from_state text NOT NULL,
  to_state text NOT NULL,
  actor_type text NOT NULL,
  actor_id uuid,
  reason_code text,
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  policy_revision text NOT NULL,
  correlation_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  transaction_id xid8 NOT NULL DEFAULT pg_current_xact_id(),
  aggregate_version bigint CHECK(aggregate_version>0),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK (num_nonnulls(connection_id,job_id,fulfillment_id,batch_id,claim_id,exception_id,intake_id,listing_id,ai_task_id,device_id,registration_id,sale_option_id)=1),
  CHECK (recorded_at>=occurred_at),
  CHECK ((actor_type='system' AND actor_id IS NULL) OR (actor_type IN ('owner','portal_grant','runner_device','public_form') AND actor_id IS NOT NULL))
);

CREATE TABLE outbox_events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  event_id uuid NOT NULL,
  topic text NOT NULL,
  payload_version text NOT NULL,
  payload_redacted jsonb NOT NULL,
  published_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,event_id,topic)
);

CREATE TABLE notifications (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  event_id uuid NOT NULL,
  recipient_user_id uuid NOT NULL,
  kind text NOT NULL,
  product_id uuid,
  order_item_id uuid,
  exception_id uuid,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,event_id,recipient_user_id,kind),
  UNIQUE(seller_id,recipient_user_id,id)
);

CREATE TABLE notification_deliveries (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  notification_id uuid NOT NULL,
  channel text NOT NULL,
  subscription_id uuid,
  runner_device_id uuid,
  client_event_id uuid NOT NULL,
  delivered_at timestamptz,
  failure_code text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK (num_nonnulls(subscription_id,runner_device_id)<=1)
);

CREATE TABLE image_assets (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  thumbnail_object_key text,
  original_url text NOT NULL,
  source_listing_id uuid,
  fetched_at timestamptz,
  content_hash text,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id)
);

CREATE TABLE file_assets (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  purpose text NOT NULL,
  object_key text,
  local_temp_ref text,
  contains_pii boolean NOT NULL,
  delete_due_at timestamptz,
  deleted_at timestamptz,
  content_hash text NOT NULL,
  inspection_state text NOT NULL,
  verified_media_type text,
  verified_byte_size bigint CHECK(verified_byte_size>=0),
  checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK (inspection_state<>'사용가능' OR (num_nonnulls(object_key,local_temp_ref)>0 AND verified_media_type IS NOT NULL AND verified_byte_size IS NOT NULL AND checked_at IS NOT NULL))
);

CREATE TABLE asset_order_items (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  asset_id uuid NOT NULL,
  order_item_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,asset_id,order_item_id)
);

CREATE TABLE job_write_permits (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  job_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  lease_id uuid NOT NULL,
  lease_generation bigint NOT NULL CHECK(lease_generation>0),
  runner_device_id uuid,
  device_key_generation bigint CHECK(device_key_generation>0),
  recovery_epoch bigint NOT NULL CHECK(recovery_epoch>0),
  receipt_id uuid NOT NULL UNIQUE,
  guard_revision bigint NOT NULL CHECK(guard_revision>=0),
  shipment_revision bigint CHECK(shipment_revision>0),
  pre_observation_refs jsonb NOT NULL,
  write_started_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  not_after timestamptz NOT NULL,
  confirmation_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,attempt_id),
  CHECK (write_started_at<expires_at AND expires_at<=not_after),
  CHECK (confirmation_until=not_after+interval '5 minutes'),
  CHECK ((runner_device_id IS NULL)=(device_key_generation IS NULL))
);

CREATE TABLE runner_commands (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  runner_device_id uuid NOT NULL,
  device_key_generation bigint NOT NULL CHECK(device_key_generation>0),
  recovery_epoch bigint NOT NULL CHECK(recovery_epoch>0),
  kind text NOT NULL CHECK(kind IN ('session_check','focus_browser','share_kakao_excel','share_claim_message')),
  scope_id uuid,
  job_id uuid,
  share_attempt_id uuid,
  human_check_id uuid,
  issued_receipt_id uuid,
  issuance_key text NOT NULL,
  state text NOT NULL CHECK(state IN ('pending','received','completed','failed')),
  issued_at timestamptz NOT NULL,
  not_after timestamptz NOT NULL,
  received_at timestamptz,
  completed_at timestamptz,
  result_code text,
  retired_at timestamptz,
  retire_reason text,
  effect_uncertain boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,issuance_key),
  UNIQUE(seller_id,runner_device_id,device_key_generation,recovery_epoch,issuance_key),
  CHECK (issued_at<not_after),
  CHECK (kind NOT IN ('share_kakao_excel','share_claim_message') OR share_attempt_id IS NOT NULL),
  CHECK ((retired_at IS NULL)=(retire_reason IS NULL))
);

CREATE TABLE human_checks (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  job_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  lease_id uuid NOT NULL,
  runner_device_id uuid NOT NULL,
  scope_id uuid NOT NULL,
  lease_generation bigint NOT NULL CHECK(lease_generation>0),
  device_key_generation bigint NOT NULL CHECK(device_key_generation>0),
  recovery_epoch bigint NOT NULL CHECK(recovery_epoch>0),
  gate text NOT NULL CHECK(gate IN ('captcha','authentication','login','unexpected_screen')),
  state text NOT NULL CHECK(state IN ('waiting','resume_requested','rechecking','resolved','failed')),
  expires_at timestamptz NOT NULL,
  evidence_asset_id uuid,
  requested_at timestamptz NOT NULL,
  resume_requested_at timestamptz,
  rechecked_at timestamptz,
  resolved_at timestamptz,
  failure_code text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  CHECK (requested_at<expires_at),
  CHECK (state<>'resolved' OR (rechecked_at IS NOT NULL AND resolved_at IS NOT NULL))
);

CREATE TABLE share_attempts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  batch_id uuid,
  claim_id uuid,
  kind text NOT NULL CHECK(kind IN ('kakao_link','kakao_excel','claim_message')),
  created_by_user_id uuid NOT NULL,
  issued_receipt_id uuid NOT NULL,
  message_template_version text NOT NULL,
  message_args_redacted jsonb NOT NULL,
  file_asset_id uuid,
  portal_grant_id uuid,
  expires_at timestamptz NOT NULL,
  superseded_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,batch_id,id),
  UNIQUE(seller_id,claim_id,id),
  CHECK (num_nonnulls(batch_id,claim_id)=1)
);

CREATE TABLE desktop_push_subscriptions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  user_id uuid NOT NULL,
  endpoint_hash text NOT NULL,
  encrypted_endpoint bytea,
  encrypted_p256dh bytea,
  encrypted_auth bytea,
  device_type text NOT NULL CHECK(device_type='pc'),
  consented_at timestamptz NOT NULL,
  revoked_at timestamptz,
  provider_invalidated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,user_id,endpoint_hash),
  UNIQUE(seller_id,user_id,id),
  CHECK ((revoked_at IS NULL AND provider_invalidated_at IS NULL AND num_nonnulls(encrypted_endpoint,encrypted_p256dh,encrypted_auth)=3) OR ((revoked_at IS NOT NULL OR provider_invalidated_at IS NOT NULL) AND num_nonnulls(encrypted_endpoint,encrypted_p256dh,encrypted_auth)=0))
);

CREATE TABLE order_forms (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  created_by_user_id uuid NOT NULL,
  title text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id)
);

CREATE TABLE order_form_lines (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  form_id uuid NOT NULL,
  listing_id uuid NOT NULL,
  sale_option_id uuid NOT NULL,
  position integer NOT NULL CHECK(position>=0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id),
  UNIQUE(seller_id,id),
  UNIQUE(seller_id,form_id,listing_id),
  UNIQUE(seller_id,form_id,position)
);

ALTER TABLE sellers ADD CONSTRAINT fk_000 FOREIGN KEY (owner_user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE user_consent_events ADD CONSTRAINT fk_001 FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE seller_sessions ADD CONSTRAINT fk_002 FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE signup_command_receipts ADD CONSTRAINT fk_003 FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE kakao_connections ADD CONSTRAINT fk_004 FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE account_closure_requests ADD CONSTRAINT fk_005 FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE account_closure_attempts ADD CONSTRAINT fk_006 FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE kakao_unlink_inbox ADD CONSTRAINT fk_007 FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE sales_sources ADD CONSTRAINT fk_008 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE channel_connections ADD CONSTRAINT fk_009 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE channel_connections ADD CONSTRAINT fk_010 FOREIGN KEY (seller_id,sales_source_id) REFERENCES sales_sources (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE channel_connections ADD CONSTRAINT fk_011 FOREIGN KEY (seller_id,credential_ref) REFERENCES credential_secrets (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE connection_operations ADD CONSTRAINT fk_012 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE connection_operations ADD CONSTRAINT fk_013 FOREIGN KEY (seller_id,connection_id) REFERENCES channel_connections (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE credential_secrets ADD CONSTRAINT fk_014 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE credential_secrets ADD CONSTRAINT fk_015 FOREIGN KEY (seller_id,connection_id) REFERENCES channel_connections (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE credential_secrets ADD CONSTRAINT fk_016 FOREIGN KEY (seller_id,supplier_connection_id) REFERENCES supplier_connections (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE runner_registrations ADD CONSTRAINT fk_017 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE runner_registrations ADD CONSTRAINT fk_018 FOREIGN KEY (replacement_confirmed_by) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE runner_devices ADD CONSTRAINT fk_019 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE suppliers ADD CONSTRAINT fk_020 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE suppliers ADD CONSTRAINT fk_021 FOREIGN KEY (seller_id,template_asset_id) REFERENCES file_assets (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_connections ADD CONSTRAINT fk_022 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_connections ADD CONSTRAINT fk_023 FOREIGN KEY (seller_id,supplier_id) REFERENCES suppliers (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_connections ADD CONSTRAINT fk_024 FOREIGN KEY (seller_id,credential_ref) REFERENCES credential_secrets (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE products ADD CONSTRAINT fk_025 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE products ADD CONSTRAINT fk_026 FOREIGN KEY (seller_id,default_supplier_id) REFERENCES suppliers (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE products ADD CONSTRAINT fk_027 FOREIGN KEY (seller_id,default_schedule_id) REFERENCES product_schedules (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE products ADD CONSTRAINT fk_028 FOREIGN KEY (seller_id,representative_image_id) REFERENCES image_assets (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE sale_options ADD CONSTRAINT fk_029 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE sale_options ADD CONSTRAINT fk_030 FOREIGN KEY (seller_id,product_id) REFERENCES products (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE sale_options ADD CONSTRAINT fk_031 FOREIGN KEY (seller_id,supplier_override_id) REFERENCES suppliers (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE sale_options ADD CONSTRAINT fk_032 FOREIGN KEY (seller_id,schedule_override_id) REFERENCES product_schedules (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE skus ADD CONSTRAINT fk_033 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE skus ADD CONSTRAINT fk_034 FOREIGN KEY (seller_id,supplier_id) REFERENCES suppliers (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE option_components ADD CONSTRAINT fk_035 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE option_components ADD CONSTRAINT fk_036 FOREIGN KEY (seller_id,sale_option_id) REFERENCES sale_options (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE option_components ADD CONSTRAINT fk_037 FOREIGN KEY (seller_id,sku_id) REFERENCES skus (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE sales_listings ADD CONSTRAINT fk_038 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE sales_listings ADD CONSTRAINT fk_039 FOREIGN KEY (seller_id,sales_source_id) REFERENCES sales_sources (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE mapping_rules ADD CONSTRAINT fk_040 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE mapping_rules ADD CONSTRAINT fk_041 FOREIGN KEY (seller_id,listing_id) REFERENCES sales_listings (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE mapping_rules ADD CONSTRAINT fk_042 FOREIGN KEY (seller_id,sales_source_id) REFERENCES sales_sources (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE mapping_rules ADD CONSTRAINT fk_043 FOREIGN KEY (seller_id,sale_option_id) REFERENCES sale_options (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE mapping_rules ADD CONSTRAINT fk_044 FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE mapping_proposals ADD CONSTRAINT fk_045 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE mapping_proposals ADD CONSTRAINT fk_046 FOREIGN KEY (seller_id,listing_id) REFERENCES sales_listings (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE mapping_proposals ADD CONSTRAINT fk_047 FOREIGN KEY (seller_id,candidate_option_id) REFERENCES sale_options (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE option_cost_versions ADD CONSTRAINT fk_048 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE option_cost_versions ADD CONSTRAINT fk_049 FOREIGN KEY (seller_id,sale_option_id) REFERENCES sale_options (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE option_cost_versions ADD CONSTRAINT fk_050 FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE product_schedules ADD CONSTRAINT fk_051 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE product_schedules ADD CONSTRAINT fk_052 FOREIGN KEY (seller_id,product_id) REFERENCES products (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE schedule_slots ADD CONSTRAINT fk_053 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE schedule_slots ADD CONSTRAINT fk_054 FOREIGN KEY (seller_id,schedule_id) REFERENCES product_schedules (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE schedule_occurrences ADD CONSTRAINT fk_055 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE schedule_occurrences ADD CONSTRAINT fk_056 FOREIGN KEY (seller_id,schedule_id) REFERENCES product_schedules (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE schedule_occurrences ADD CONSTRAINT fk_057 FOREIGN KEY (seller_id,slot_id) REFERENCES schedule_slots (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE execution_scopes ADD CONSTRAINT fk_058 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE execution_scopes ADD CONSTRAINT fk_059 FOREIGN KEY (seller_id,connection_id) REFERENCES channel_connections (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE execution_scopes ADD CONSTRAINT fk_060 FOREIGN KEY (seller_id,supplier_connection_id) REFERENCES supplier_connections (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE execution_windows ADD CONSTRAINT fk_061 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE execution_windows ADD CONSTRAINT fk_062 FOREIGN KEY (seller_id,scope_id) REFERENCES execution_scopes (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE browser_budget_windows ADD CONSTRAINT fk_063 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE browser_budget_windows ADD CONSTRAINT fk_064 FOREIGN KEY (seller_id,scope_id) REFERENCES execution_scopes (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE orders ADD CONSTRAINT fk_065 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE orders ADD CONSTRAINT fk_066 FOREIGN KEY (seller_id,sales_source_id) REFERENCES sales_sources (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE orders ADD CONSTRAINT fk_067 FOREIGN KEY (seller_id,connection_id) REFERENCES channel_connections (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE orders ADD CONSTRAINT fk_068 FOREIGN KEY (payment_confirmed_by) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE orders ADD CONSTRAINT fk_069 FOREIGN KEY (seller_id,intake_id) REFERENCES intakes (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT fk_070 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT fk_071 FOREIGN KEY (seller_id,order_id) REFERENCES orders (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT fk_072 FOREIGN KEY (seller_id,sales_source_id) REFERENCES sales_sources (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT fk_073 FOREIGN KEY (seller_id,listing_id) REFERENCES sales_listings (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT fk_074 FOREIGN KEY (seller_id,sale_option_id) REFERENCES sale_options (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT fk_075 FOREIGN KEY (seller_id,mapping_rule_id) REFERENCES mapping_rules (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT fk_076 FOREIGN KEY (seller_id,cost_version_id) REFERENCES option_cost_versions (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_recipients ADD CONSTRAINT fk_077 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_recipients ADD CONSTRAINT fk_078 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_079 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_080 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_081 FOREIGN KEY (seller_id,supplier_id) REFERENCES suppliers (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_082 FOREIGN KEY (seller_id,replacement_claim_id) REFERENCES claims (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_083 FOREIGN KEY (seller_id,prior_run_id) REFERENCES fulfillment_runs (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_084 FOREIGN KEY (seller_id,current_shipment_id) REFERENCES shipments (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE purchase_orders ADD CONSTRAINT fk_085 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE purchase_orders ADD CONSTRAINT fk_086 FOREIGN KEY (seller_id,supplier_id) REFERENCES suppliers (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_lines ADD CONSTRAINT fk_087 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_lines ADD CONSTRAINT fk_088 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_lines ADD CONSTRAINT fk_089 FOREIGN KEY (seller_id,fulfillment_id) REFERENCES fulfillment_runs (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_lines ADD CONSTRAINT fk_090 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_lines ADD CONSTRAINT fk_091 FOREIGN KEY (seller_id,supplier_id) REFERENCES suppliers (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_assignments ADD CONSTRAINT fk_092 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_assignments ADD CONSTRAINT fk_093 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_assignments ADD CONSTRAINT fk_094 FOREIGN KEY (seller_id,fulfillment_id) REFERENCES fulfillment_runs (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_assignments ADD CONSTRAINT fk_095 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_assignments ADD CONSTRAINT fk_096 FOREIGN KEY (seller_id,line_id) REFERENCES po_lines (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_exclusions ADD CONSTRAINT fk_097 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_exclusions ADD CONSTRAINT fk_098 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_exclusions ADD CONSTRAINT fk_099 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_exclusions ADD CONSTRAINT fk_100 FOREIGN KEY (override_by) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE shipments ADD CONSTRAINT fk_101 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE shipments ADD CONSTRAINT fk_102 FOREIGN KEY (seller_id,fulfillment_id) REFERENCES fulfillment_runs (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE shipments ADD CONSTRAINT fk_103 FOREIGN KEY (submitted_by) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE tracking_reservations ADD CONSTRAINT fk_104 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE tracking_reservations ADD CONSTRAINT fk_105 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE tracking_reservations ADD CONSTRAINT fk_106 FOREIGN KEY (seller_id,shipment_id) REFERENCES shipments (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE claims ADD CONSTRAINT fk_107 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE claims ADD CONSTRAINT fk_108 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE claims ADD CONSTRAINT fk_109 FOREIGN KEY (seller_id,sales_source_id) REFERENCES sales_sources (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE claims ADD CONSTRAINT fk_110 FOREIGN KEY (seller_id,connection_id) REFERENCES channel_connections (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE claims ADD CONSTRAINT fk_111 FOREIGN KEY (seller_id,replacement_run_id) REFERENCES fulfillment_runs (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_replies ADD CONSTRAINT fk_112 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_replies ADD CONSTRAINT fk_113 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_replies ADD CONSTRAINT fk_114 FOREIGN KEY (seller_id,line_id) REFERENCES po_lines (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_replies ADD CONSTRAINT fk_115 FOREIGN KEY (seller_id,claim_id) REFERENCES claims (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_replies ADD CONSTRAINT fk_116 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_replies ADD CONSTRAINT fk_117 FOREIGN KEY (seller_id,grant_id) REFERENCES portal_grants (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_replies ADD CONSTRAINT fk_118 FOREIGN KEY (seller_id,receipt_id) REFERENCES command_receipts (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_replies ADD CONSTRAINT fk_119 FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_replies ADD CONSTRAINT fk_120 FOREIGN KEY (seller_id,shipment_id) REFERENCES shipments (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_replies ADD CONSTRAINT fk_121 FOREIGN KEY (seller_id,photo_asset_id) REFERENCES file_assets (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE delivery_attempts ADD CONSTRAINT fk_122 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE delivery_attempts ADD CONSTRAINT fk_123 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE delivery_attempts ADD CONSTRAINT fk_124 FOREIGN KEY (seller_id,claim_id) REFERENCES claims (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE delivery_attempts ADD CONSTRAINT fk_125 FOREIGN KEY (seller_id,share_attempt_id) REFERENCES share_attempts (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE delivery_attempts ADD CONSTRAINT fk_126 FOREIGN KEY (confirmed_by) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE portal_grants ADD CONSTRAINT fk_127 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE portal_grants ADD CONSTRAINT fk_128 FOREIGN KEY (seller_id,supplier_id) REFERENCES suppliers (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE portal_grants ADD CONSTRAINT fk_129 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE portal_grants ADD CONSTRAINT fk_130 FOREIGN KEY (seller_id,claim_id) REFERENCES claims (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE portal_grants ADD CONSTRAINT fk_131 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE intakes ADD CONSTRAINT fk_132 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE intakes ADD CONSTRAINT fk_133 FOREIGN KEY (seller_id,sales_source_id) REFERENCES sales_sources (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE intakes ADD CONSTRAINT fk_134 FOREIGN KEY (seller_id,order_form_id) REFERENCES order_forms (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE intakes ADD CONSTRAINT fk_135 FOREIGN KEY (seller_id,submission_receipt_id) REFERENCES command_receipts (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE intakes ADD CONSTRAINT fk_136 FOREIGN KEY (seller_id,original_asset_id) REFERENCES file_assets (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE intakes ADD CONSTRAINT fk_137 FOREIGN KEY (seller_id,registered_order_id) REFERENCES orders (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE intake_lines ADD CONSTRAINT fk_138 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE intake_lines ADD CONSTRAINT fk_139 FOREIGN KEY (seller_id,intake_id) REFERENCES intakes (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE intake_lines ADD CONSTRAINT fk_140 FOREIGN KEY (seller_id,batch_id) REFERENCES intake_batches (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE intake_lines ADD CONSTRAINT fk_141 FOREIGN KEY (seller_id,sale_option_id) REFERENCES sale_options (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE intake_batches ADD CONSTRAINT fk_142 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE intake_batches ADD CONSTRAINT fk_143 FOREIGN KEY (seller_id,original_asset_id) REFERENCES file_assets (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_tasks ADD CONSTRAINT fk_144 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_tasks ADD CONSTRAINT fk_145 FOREIGN KEY (seller_id,intake_id) REFERENCES intakes (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_tasks ADD CONSTRAINT fk_146 FOREIGN KEY (seller_id,listing_id) REFERENCES sales_listings (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_tasks ADD CONSTRAINT fk_147 FOREIGN KEY (seller_id,current_claim_id) REFERENCES ai_claims (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_tasks ADD CONSTRAINT fk_148 FOREIGN KEY (seller_id,claimed_runner_id) REFERENCES runner_devices (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_tasks ADD CONSTRAINT fk_149 FOREIGN KEY (applied_by) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_claims ADD CONSTRAINT fk_150 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_claims ADD CONSTRAINT fk_151 FOREIGN KEY (seller_id,task_id) REFERENCES ai_tasks (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_claims ADD CONSTRAINT fk_152 FOREIGN KEY (seller_id,runner_device_id) REFERENCES runner_devices (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_submissions ADD CONSTRAINT fk_153 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_submissions ADD CONSTRAINT fk_154 FOREIGN KEY (seller_id,task_id) REFERENCES ai_tasks (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_submissions ADD CONSTRAINT fk_155 FOREIGN KEY (seller_id,claim_id) REFERENCES ai_claims (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_submissions ADD CONSTRAINT fk_156 FOREIGN KEY (seller_id,runner_device_id) REFERENCES runner_devices (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE exceptions ADD CONSTRAINT fk_157 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE exceptions ADD CONSTRAINT fk_158 FOREIGN KEY (assignee_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE exception_targets ADD CONSTRAINT fk_159 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE exception_targets ADD CONSTRAINT fk_160 FOREIGN KEY (seller_id,exception_id) REFERENCES exceptions (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE exception_targets ADD CONSTRAINT fk_161 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE exception_targets ADD CONSTRAINT fk_162 FOREIGN KEY (seller_id,connection_id) REFERENCES channel_connections (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE exception_targets ADD CONSTRAINT fk_163 FOREIGN KEY (seller_id,runner_id) REFERENCES runner_devices (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE jobs ADD CONSTRAINT fk_164 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE jobs ADD CONSTRAINT fk_165 FOREIGN KEY (seller_id,connection_id) REFERENCES channel_connections (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE jobs ADD CONSTRAINT fk_166 FOREIGN KEY (seller_id,supplier_connection_id) REFERENCES supplier_connections (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE jobs ADD CONSTRAINT fk_167 FOREIGN KEY (seller_id,runner_id) REFERENCES runner_devices (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_targets ADD CONSTRAINT fk_168 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_targets ADD CONSTRAINT fk_169 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_targets ADD CONSTRAINT fk_170 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_targets ADD CONSTRAINT fk_171 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_targets ADD CONSTRAINT fk_172 FOREIGN KEY (seller_id,claim_id) REFERENCES claims (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE account_leases ADD CONSTRAINT fk_173 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE account_leases ADD CONSTRAINT fk_174 FOREIGN KEY (seller_id,connection_id) REFERENCES channel_connections (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE account_leases ADD CONSTRAINT fk_175 FOREIGN KEY (seller_id,supplier_connection_id) REFERENCES supplier_connections (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE account_leases ADD CONSTRAINT fk_176 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_attempts ADD CONSTRAINT fk_177 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_attempts ADD CONSTRAINT fk_178 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_attempts ADD CONSTRAINT fk_179 FOREIGN KEY (seller_id,lease_id) REFERENCES account_leases (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_attempts ADD CONSTRAINT fk_180 FOREIGN KEY (seller_id,runner_device_id) REFERENCES runner_devices (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_attempt_events ADD CONSTRAINT fk_181 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_attempt_events ADD CONSTRAINT fk_182 FOREIGN KEY (seller_id,attempt_id) REFERENCES job_attempts (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_attempt_events ADD CONSTRAINT fk_183 FOREIGN KEY (seller_id,masked_evidence_asset_id) REFERENCES file_assets (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE collection_checkpoints ADD CONSTRAINT fk_184 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE collection_checkpoints ADD CONSTRAINT fk_185 FOREIGN KEY (seller_id,scope_id) REFERENCES execution_scopes (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE command_receipts ADD CONSTRAINT fk_186 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE state_events ADD CONSTRAINT fk_187 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE state_events ADD CONSTRAINT fk_188 FOREIGN KEY (seller_id,connection_id) REFERENCES channel_connections (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE state_events ADD CONSTRAINT fk_189 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE state_events ADD CONSTRAINT fk_190 FOREIGN KEY (seller_id,fulfillment_id) REFERENCES fulfillment_runs (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE state_events ADD CONSTRAINT fk_191 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE state_events ADD CONSTRAINT fk_192 FOREIGN KEY (seller_id,claim_id) REFERENCES claims (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE state_events ADD CONSTRAINT fk_193 FOREIGN KEY (seller_id,exception_id) REFERENCES exceptions (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE state_events ADD CONSTRAINT fk_194 FOREIGN KEY (seller_id,intake_id) REFERENCES intakes (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE state_events ADD CONSTRAINT fk_195 FOREIGN KEY (seller_id,listing_id) REFERENCES sales_listings (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE state_events ADD CONSTRAINT fk_196 FOREIGN KEY (seller_id,ai_task_id) REFERENCES ai_tasks (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE state_events ADD CONSTRAINT fk_197 FOREIGN KEY (seller_id,device_id) REFERENCES runner_devices (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE state_events ADD CONSTRAINT fk_198 FOREIGN KEY (seller_id,registration_id) REFERENCES runner_registrations (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE state_events ADD CONSTRAINT fk_199 FOREIGN KEY (seller_id,sale_option_id) REFERENCES sale_options (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE outbox_events ADD CONSTRAINT fk_200 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE outbox_events ADD CONSTRAINT fk_201 FOREIGN KEY (seller_id,event_id) REFERENCES state_events (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE notifications ADD CONSTRAINT fk_202 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE notifications ADD CONSTRAINT fk_203 FOREIGN KEY (seller_id,event_id) REFERENCES state_events (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE notifications ADD CONSTRAINT fk_204 FOREIGN KEY (recipient_user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE notifications ADD CONSTRAINT fk_205 FOREIGN KEY (seller_id,product_id) REFERENCES products (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE notifications ADD CONSTRAINT fk_206 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE notifications ADD CONSTRAINT fk_207 FOREIGN KEY (seller_id,exception_id) REFERENCES exceptions (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE notification_deliveries ADD CONSTRAINT fk_208 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE notification_deliveries ADD CONSTRAINT fk_209 FOREIGN KEY (seller_id,notification_id) REFERENCES notifications (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE notification_deliveries ADD CONSTRAINT fk_210 FOREIGN KEY (seller_id,subscription_id) REFERENCES desktop_push_subscriptions (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE notification_deliveries ADD CONSTRAINT fk_211 FOREIGN KEY (seller_id,runner_device_id) REFERENCES runner_devices (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE image_assets ADD CONSTRAINT fk_212 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE image_assets ADD CONSTRAINT fk_213 FOREIGN KEY (seller_id,source_listing_id) REFERENCES sales_listings (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE file_assets ADD CONSTRAINT fk_214 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE asset_order_items ADD CONSTRAINT fk_215 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE asset_order_items ADD CONSTRAINT fk_216 FOREIGN KEY (seller_id,asset_id) REFERENCES file_assets (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE asset_order_items ADD CONSTRAINT fk_217 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_write_permits ADD CONSTRAINT fk_218 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_write_permits ADD CONSTRAINT fk_219 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_write_permits ADD CONSTRAINT fk_220 FOREIGN KEY (seller_id,attempt_id) REFERENCES job_attempts (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_write_permits ADD CONSTRAINT fk_221 FOREIGN KEY (seller_id,lease_id) REFERENCES account_leases (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_write_permits ADD CONSTRAINT fk_222 FOREIGN KEY (seller_id,runner_device_id) REFERENCES runner_devices (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_write_permits ADD CONSTRAINT fk_223 FOREIGN KEY (seller_id,receipt_id) REFERENCES command_receipts (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE runner_commands ADD CONSTRAINT fk_224 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE runner_commands ADD CONSTRAINT fk_225 FOREIGN KEY (seller_id,runner_device_id) REFERENCES runner_devices (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE runner_commands ADD CONSTRAINT fk_226 FOREIGN KEY (seller_id,scope_id) REFERENCES execution_scopes (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE runner_commands ADD CONSTRAINT fk_227 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE runner_commands ADD CONSTRAINT fk_228 FOREIGN KEY (seller_id,share_attempt_id) REFERENCES share_attempts (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE runner_commands ADD CONSTRAINT fk_229 FOREIGN KEY (seller_id,human_check_id) REFERENCES human_checks (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE runner_commands ADD CONSTRAINT fk_230 FOREIGN KEY (seller_id,issued_receipt_id) REFERENCES command_receipts (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE human_checks ADD CONSTRAINT fk_231 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE human_checks ADD CONSTRAINT fk_232 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE human_checks ADD CONSTRAINT fk_233 FOREIGN KEY (seller_id,attempt_id) REFERENCES job_attempts (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE human_checks ADD CONSTRAINT fk_234 FOREIGN KEY (seller_id,lease_id) REFERENCES account_leases (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE human_checks ADD CONSTRAINT fk_235 FOREIGN KEY (seller_id,runner_device_id) REFERENCES runner_devices (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE human_checks ADD CONSTRAINT fk_236 FOREIGN KEY (seller_id,scope_id) REFERENCES execution_scopes (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE human_checks ADD CONSTRAINT fk_237 FOREIGN KEY (seller_id,evidence_asset_id) REFERENCES file_assets (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE share_attempts ADD CONSTRAINT fk_238 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE share_attempts ADD CONSTRAINT fk_239 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE share_attempts ADD CONSTRAINT fk_240 FOREIGN KEY (seller_id,claim_id) REFERENCES claims (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE share_attempts ADD CONSTRAINT fk_241 FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE share_attempts ADD CONSTRAINT fk_242 FOREIGN KEY (seller_id,issued_receipt_id) REFERENCES command_receipts (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE share_attempts ADD CONSTRAINT fk_243 FOREIGN KEY (seller_id,file_asset_id) REFERENCES file_assets (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE desktop_push_subscriptions ADD CONSTRAINT fk_244 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE desktop_push_subscriptions ADD CONSTRAINT fk_245 FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_forms ADD CONSTRAINT fk_246 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_forms ADD CONSTRAINT fk_247 FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_form_lines ADD CONSTRAINT fk_248 FOREIGN KEY (seller_id) REFERENCES sellers (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_form_lines ADD CONSTRAINT fk_249 FOREIGN KEY (seller_id,form_id) REFERENCES order_forms (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_form_lines ADD CONSTRAINT fk_250 FOREIGN KEY (seller_id,listing_id) REFERENCES sales_listings (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_form_lines ADD CONSTRAINT fk_251 FOREIGN KEY (seller_id,sale_option_id) REFERENCES sale_options (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE users ADD CONSTRAINT fk_252 FOREIGN KEY (id,current_kakao_connection_id) REFERENCES kakao_connections (user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE seller_sessions ADD CONSTRAINT fk_253 FOREIGN KEY (user_id,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE seller_sessions ADD CONSTRAINT fk_254 FOREIGN KEY (user_id,replaced_by_session_id) REFERENCES seller_sessions (user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE seller_sessions ADD CONSTRAINT fk_255 FOREIGN KEY (user_id,signup_receipt_id) REFERENCES signup_command_receipts (user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE seller_sessions ADD CONSTRAINT fk_256 FOREIGN KEY (login_transaction_id) REFERENCES oidc_login_transactions (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE signup_command_receipts ADD CONSTRAINT fk_257 FOREIGN KEY (user_id,source_signup_session_id) REFERENCES seller_sessions (user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE signup_command_receipts ADD CONSTRAINT fk_258 FOREIGN KEY (user_id,result_session_id) REFERENCES seller_sessions (user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE signup_command_receipts ADD CONSTRAINT fk_259 FOREIGN KEY (user_id,result_seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE user_consent_events ADD CONSTRAINT fk_260 FOREIGN KEY (user_id,source_signup_receipt_id) REFERENCES signup_command_receipts (user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE oidc_login_transactions ADD CONSTRAINT fk_261 FOREIGN KEY (verified_user_id) REFERENCES users (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE oidc_login_transactions ADD CONSTRAINT fk_262 FOREIGN KEY (verified_user_id,result_session_id) REFERENCES seller_sessions (user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE account_closure_requests ADD CONSTRAINT fk_263 FOREIGN KEY (user_id,kakao_connection_id,connection_generation) REFERENCES kakao_connections (user_id,id,generation) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE account_closure_requests ADD CONSTRAINT fk_264 FOREIGN KEY (user_id,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE account_closure_requests ADD CONSTRAINT fk_265 FOREIGN KEY (seller_id,owner_receipt_id) REFERENCES command_receipts (seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE account_closure_attempts ADD CONSTRAINT fk_266 FOREIGN KEY (user_id,closure_request_id) REFERENCES account_closure_requests (user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE kakao_unlink_inbox ADD CONSTRAINT fk_267 FOREIGN KEY (user_id,observed_connection_id,observed_generation) REFERENCES kakao_connections (user_id,id,generation) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE kakao_unlink_inbox ADD CONSTRAINT fk_268 FOREIGN KEY (user_id,assigned_connection_id) REFERENCES kakao_connections (user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE kakao_unlink_inbox ADD CONSTRAINT fk_269 FOREIGN KEY (user_id,closure_request_id,assigned_connection_id) REFERENCES account_closure_requests (user_id,id,kakao_connection_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE products ADD CONSTRAINT fk_270 FOREIGN KEY (seller_id,id,default_schedule_id) REFERENCES product_schedules (seller_id,product_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE sale_options ADD CONSTRAINT fk_271 FOREIGN KEY (seller_id,product_id,schedule_override_id) REFERENCES product_schedules (seller_id,product_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE schedule_occurrences ADD CONSTRAINT fk_272 FOREIGN KEY (seller_id,schedule_id,slot_id) REFERENCES schedule_slots (seller_id,schedule_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE mapping_rules ADD CONSTRAINT fk_273 FOREIGN KEY (seller_id,sales_source_id,listing_id) REFERENCES sales_listings (seller_id,sales_source_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE orders ADD CONSTRAINT fk_274 FOREIGN KEY (seller_id,sales_source_id,connection_id) REFERENCES channel_connections (seller_id,sales_source_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT fk_275 FOREIGN KEY (seller_id,sales_source_id,order_id) REFERENCES orders (seller_id,sales_source_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT fk_276 FOREIGN KEY (seller_id,sales_source_id,listing_id) REFERENCES sales_listings (seller_id,sales_source_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT fk_277 FOREIGN KEY (seller_id,mapping_rule_id,listing_id,sale_option_id) REFERENCES mapping_rules (seller_id,id,listing_id,sale_option_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_items ADD CONSTRAINT fk_278 FOREIGN KEY (seller_id,sale_option_id,cost_version_id) REFERENCES option_cost_versions (seller_id,sale_option_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_279 FOREIGN KEY (seller_id,id,current_shipment_id) REFERENCES shipments (seller_id,fulfillment_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_280 FOREIGN KEY (seller_id,order_item_id,replacement_claim_id) REFERENCES claims (seller_id,order_item_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_lines ADD CONSTRAINT fk_281 FOREIGN KEY (seller_id,supplier_id,batch_id) REFERENCES purchase_orders (seller_id,supplier_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_lines ADD CONSTRAINT fk_282 FOREIGN KEY (seller_id,order_item_id,fulfillment_id) REFERENCES fulfillment_runs (seller_id,order_item_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_assignments ADD CONSTRAINT fk_283 FOREIGN KEY (seller_id,batch_id,order_item_id,line_id) REFERENCES po_lines (seller_id,batch_id,order_item_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_assignments ADD CONSTRAINT fk_284 FOREIGN KEY (seller_id,fulfillment_id,line_id) REFERENCES po_lines (seller_id,fulfillment_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_replies ADD CONSTRAINT fk_285 FOREIGN KEY (seller_id,batch_id,order_item_id,line_id) REFERENCES po_lines (seller_id,batch_id,order_item_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_replies ADD CONSTRAINT fk_286 FOREIGN KEY (seller_id,order_item_id,claim_id) REFERENCES claims (seller_id,order_item_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE portal_grants ADD CONSTRAINT fk_287 FOREIGN KEY (seller_id,supplier_id,batch_id) REFERENCES purchase_orders (seller_id,supplier_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE portal_grants ADD CONSTRAINT fk_288 FOREIGN KEY (seller_id,order_item_id,claim_id) REFERENCES claims (seller_id,order_item_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE claims ADD CONSTRAINT fk_289 FOREIGN KEY (seller_id,sales_source_id,connection_id) REFERENCES channel_connections (seller_id,sales_source_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE claims ADD CONSTRAINT fk_290 FOREIGN KEY (seller_id,order_item_id,replacement_run_id) REFERENCES fulfillment_runs (seller_id,order_item_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE tracking_reservations ADD CONSTRAINT fk_291 FOREIGN KEY (seller_id,shipment_id,tracking_number_key) REFERENCES shipments (seller_id,id,tracking_number_key) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE delivery_attempts ADD CONSTRAINT fk_292 FOREIGN KEY (seller_id,batch_id,share_attempt_id) REFERENCES share_attempts (seller_id,batch_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE delivery_attempts ADD CONSTRAINT fk_293 FOREIGN KEY (seller_id,claim_id,share_attempt_id) REFERENCES share_attempts (seller_id,claim_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_tasks ADD CONSTRAINT fk_294 FOREIGN KEY (seller_id,id,current_claim_id,claimed_runner_id,claim_attempt_id,claim_generation,claim_expires_at,claim_device_key_generation,claim_recovery_epoch) REFERENCES ai_claims (seller_id,task_id,id,runner_device_id,attempt_id,generation,expires_at,device_key_generation,recovery_epoch) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_submissions ADD CONSTRAINT fk_295 FOREIGN KEY (seller_id,task_id,claim_id,runner_device_id) REFERENCES ai_claims (seller_id,task_id,id,runner_device_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_write_permits ADD CONSTRAINT fk_296 FOREIGN KEY (seller_id,attempt_id,job_id,lease_id,lease_generation,recovery_epoch,not_after) REFERENCES job_attempts (seller_id,id,job_id,lease_id,lease_generation,recovery_epoch,not_after) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE job_write_permits ADD CONSTRAINT fk_297 FOREIGN KEY (seller_id,attempt_id,runner_device_id,device_key_generation) REFERENCES job_attempts (seller_id,id,runner_device_id,device_key_generation) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE human_checks ADD CONSTRAINT fk_298 FOREIGN KEY (seller_id,attempt_id,runner_device_id,device_key_generation) REFERENCES job_attempts (seller_id,id,runner_device_id,device_key_generation) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE desktop_push_subscriptions ADD CONSTRAINT fk_299 FOREIGN KEY (user_id,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE notifications ADD CONSTRAINT fk_300 FOREIGN KEY (recipient_user_id,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_forms ADD CONSTRAINT fk_301 FOREIGN KEY (created_by_user_id,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE runner_registrations ADD CONSTRAINT fk_302 FOREIGN KEY (replacement_confirmed_by,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE mapping_rules ADD CONSTRAINT fk_303 FOREIGN KEY (approved_by,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE option_cost_versions ADD CONSTRAINT fk_304 FOREIGN KEY (approved_by,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE orders ADD CONSTRAINT fk_305 FOREIGN KEY (payment_confirmed_by,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE po_exclusions ADD CONSTRAINT fk_306 FOREIGN KEY (override_by,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE shipments ADD CONSTRAINT fk_307 FOREIGN KEY (submitted_by,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_replies ADD CONSTRAINT fk_308 FOREIGN KEY (actor_user_id,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE delivery_attempts ADD CONSTRAINT fk_309 FOREIGN KEY (confirmed_by,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ai_tasks ADD CONSTRAINT fk_310 FOREIGN KEY (applied_by,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE exceptions ADD CONSTRAINT fk_311 FOREIGN KEY (assignee_id,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE notifications ADD CONSTRAINT fk_312 FOREIGN KEY (recipient_user_id,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE share_attempts ADD CONSTRAINT fk_313 FOREIGN KEY (created_by_user_id,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE order_forms ADD CONSTRAINT fk_314 FOREIGN KEY (created_by_user_id,seller_id) REFERENCES sellers (owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE channel_connections ADD CONSTRAINT fk_315 FOREIGN KEY (seller_id,id,credential_ref) REFERENCES credential_secrets (seller_id,connection_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE supplier_connections ADD CONSTRAINT fk_316 FOREIGN KEY (seller_id,id,credential_ref) REFERENCES credential_secrets (seller_id,supplier_connection_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

CREATE UNIQUE INDEX consent_receipt_kind ON user_consent_events (user_id,source_signup_receipt_id,consent_kind) WHERE source_signup_receipt_id IS NOT NULL;

CREATE UNIQUE INDEX kakao_one_live ON kakao_connections (user_id,provider_app_ref) WHERE state IN ('linked','unlink_pending');

CREATE UNIQUE INDEX registration_one_code ON runner_registrations (seller_id) WHERE code_hash IS NOT NULL AND consumed_at IS NULL;

CREATE UNIQUE INDEX device_one_unrevoked ON runner_devices (seller_id) WHERE revoked_at IS NULL;

CREATE UNIQUE INDEX mapping_exact_active ON mapping_rules (seller_id,sales_source_id,external_product_id,option_text_exact) WHERE retired_at IS NULL;

CREATE UNIQUE INDEX cost_one_initial ON option_cost_versions (seller_id,sale_option_id) WHERE initial_backfill;

CREATE UNIQUE INDEX fulfillment_one_active ON fulfillment_runs (seller_id,order_item_id) WHERE ended_at IS NULL;

CREATE UNIQUE INDEX replacement_one_valid ON fulfillment_runs (seller_id,replacement_claim_id) WHERE replacement_claim_id IS NOT NULL AND stopped_at IS NULL;

CREATE UNIQUE INDEX reply_batch_once ON supplier_replies (seller_id,grant_id,client_request_uuid,reply_kind,line_id) WHERE grant_id IS NOT NULL AND line_id IS NOT NULL;

CREATE UNIQUE INDEX reply_claim_once ON supplier_replies (seller_id,grant_id,client_request_uuid,reply_kind,claim_id,order_item_id) WHERE grant_id IS NOT NULL AND claim_id IS NOT NULL;

CREATE UNIQUE INDEX delivery_provider_event ON delivery_attempts (provider_app_ref,provider_event_id) WHERE provider_event_id IS NOT NULL;

CREATE UNIQUE INDEX exception_open_cause ON exceptions (seller_id,kind,cause_domain,cause_id) WHERE state NOT IN ('해결됨','자동해소됨');

CREATE UNIQUE INDEX job_progress_once ON job_attempt_events (seller_id,attempt_id,progress_sequence) WHERE progress_sequence IS NOT NULL;

CREATE UNIQUE INDEX notification_delivery_once ON notification_deliveries (seller_id,notification_id,channel,subscription_id,runner_device_id,client_event_id) NULLS NOT DISTINCT;

CREATE UNIQUE INDEX command_share_active ON runner_commands (seller_id,share_attempt_id) WHERE kind IN ('share_kakao_excel','share_claim_message') AND state IN ('pending','received') AND retired_at IS NULL;

CREATE UNIQUE INDEX human_gate_active ON human_checks (seller_id,attempt_id,gate) WHERE state NOT IN ('resolved','failed');

CREATE UNIQUE INDEX share_batch_active ON share_attempts (seller_id,batch_id,kind) WHERE batch_id IS NOT NULL AND superseded_at IS NULL AND closed_at IS NULL;

CREATE UNIQUE INDEX share_claim_active ON share_attempts (seller_id,claim_id,kind) WHERE claim_id IS NOT NULL AND superseded_at IS NULL AND closed_at IS NULL;

CREATE UNIQUE INDEX state_event_version_once ON state_events (seller_id,domain,COALESCE(connection_id,job_id,fulfillment_id,batch_id,claim_id,exception_id,intake_id,listing_id,ai_task_id,device_id,registration_id,sale_option_id),aggregate_version) WHERE aggregate_version IS NOT NULL;

CREATE INDEX fk_ai_tasks_19 ON ai_tasks (seller_id,id,current_claim_id,claimed_runner_id,claim_attempt_id,claim_generation,claim_expires_at,claim_device_key_generation,claim_recovery_epoch);

CREATE INDEX fk_job_write_permits_20 ON job_write_permits (seller_id,attempt_id,job_id,lease_id,lease_generation,recovery_epoch,not_after);

CREATE INDEX fk_order_items_21 ON order_items (seller_id,mapping_rule_id,listing_id,sale_option_id);

CREATE INDEX fk_po_assignments_22 ON po_assignments (seller_id,batch_id,order_item_id,line_id);

CREATE INDEX fk_supplier_replies_23 ON supplier_replies (seller_id,batch_id,order_item_id,line_id);

CREATE INDEX fk_ai_submissions_24 ON ai_submissions (seller_id,task_id,claim_id,runner_device_id);

CREATE INDEX fk_job_write_permits_25 ON job_write_permits (seller_id,attempt_id,runner_device_id,device_key_generation);

CREATE INDEX fk_human_checks_26 ON human_checks (seller_id,attempt_id,runner_device_id,device_key_generation);

CREATE INDEX fk_account_closure_requests_27 ON account_closure_requests (user_id,kakao_connection_id,connection_generation);

CREATE INDEX fk_kakao_unlink_inbox_28 ON kakao_unlink_inbox (user_id,observed_connection_id,observed_generation);

CREATE INDEX fk_kakao_unlink_inbox_29 ON kakao_unlink_inbox (user_id,closure_request_id,assigned_connection_id);

CREATE INDEX fk_products_30 ON products (seller_id,id,default_schedule_id);

CREATE INDEX fk_sale_options_31 ON sale_options (seller_id,product_id,schedule_override_id);

CREATE INDEX fk_schedule_occurrences_32 ON schedule_occurrences (seller_id,schedule_id,slot_id);

CREATE INDEX fk_mapping_rules_33 ON mapping_rules (seller_id,sales_source_id,listing_id);

CREATE INDEX fk_orders_34 ON orders (seller_id,sales_source_id,connection_id);

CREATE INDEX fk_order_items_35 ON order_items (seller_id,sales_source_id,order_id);

CREATE INDEX fk_order_items_36 ON order_items (seller_id,sales_source_id,listing_id);

CREATE INDEX fk_order_items_37 ON order_items (seller_id,sale_option_id,cost_version_id);

CREATE INDEX fk_fulfillment_runs_38 ON fulfillment_runs (seller_id,id,current_shipment_id);

CREATE INDEX fk_fulfillment_runs_39 ON fulfillment_runs (seller_id,order_item_id,replacement_claim_id);

CREATE INDEX fk_po_lines_40 ON po_lines (seller_id,supplier_id,batch_id);

CREATE INDEX fk_po_lines_41 ON po_lines (seller_id,order_item_id,fulfillment_id);

CREATE INDEX fk_po_assignments_42 ON po_assignments (seller_id,fulfillment_id,line_id);

CREATE INDEX fk_supplier_replies_43 ON supplier_replies (seller_id,order_item_id,claim_id);

CREATE INDEX fk_portal_grants_44 ON portal_grants (seller_id,supplier_id,batch_id);

CREATE INDEX fk_portal_grants_45 ON portal_grants (seller_id,order_item_id,claim_id);

CREATE INDEX fk_claims_46 ON claims (seller_id,sales_source_id,connection_id);

CREATE INDEX fk_claims_47 ON claims (seller_id,order_item_id,replacement_run_id);

CREATE INDEX fk_tracking_reservations_48 ON tracking_reservations (seller_id,shipment_id,tracking_number_key);

CREATE INDEX fk_delivery_attempts_49 ON delivery_attempts (seller_id,batch_id,share_attempt_id);

CREATE INDEX fk_delivery_attempts_50 ON delivery_attempts (seller_id,claim_id,share_attempt_id);

CREATE INDEX fk_channel_connections_51 ON channel_connections (seller_id,id,credential_ref);

CREATE INDEX fk_supplier_connections_52 ON supplier_connections (seller_id,id,credential_ref);

CREATE INDEX fk_channel_connections_53 ON channel_connections (seller_id,credential_ref);

CREATE INDEX fk_suppliers_54 ON suppliers (seller_id,template_asset_id);

CREATE INDEX fk_supplier_connections_55 ON supplier_connections (seller_id,supplier_id);

CREATE INDEX fk_supplier_connections_56 ON supplier_connections (seller_id,credential_ref);

CREATE INDEX fk_products_57 ON products (seller_id,default_supplier_id);

CREATE INDEX fk_products_58 ON products (seller_id,default_schedule_id);

CREATE INDEX fk_products_59 ON products (seller_id,representative_image_id);

CREATE INDEX fk_sale_options_60 ON sale_options (seller_id,supplier_override_id);

CREATE INDEX fk_sale_options_61 ON sale_options (seller_id,schedule_override_id);

CREATE INDEX fk_skus_62 ON skus (seller_id,supplier_id);

CREATE INDEX fk_option_components_63 ON option_components (seller_id,sku_id);

CREATE INDEX fk_mapping_rules_64 ON mapping_rules (seller_id,listing_id);

CREATE INDEX fk_mapping_rules_65 ON mapping_rules (seller_id,sale_option_id);

CREATE INDEX fk_mapping_proposals_66 ON mapping_proposals (seller_id,candidate_option_id);

CREATE INDEX fk_schedule_occurrences_67 ON schedule_occurrences (seller_id,slot_id);

CREATE INDEX fk_execution_scopes_68 ON execution_scopes (seller_id,connection_id);

CREATE INDEX fk_execution_scopes_69 ON execution_scopes (seller_id,supplier_connection_id);

CREATE INDEX fk_orders_70 ON orders (seller_id,connection_id);

CREATE INDEX fk_orders_71 ON orders (seller_id,intake_id);

CREATE INDEX fk_order_items_72 ON order_items (seller_id,order_id);

CREATE INDEX fk_order_items_73 ON order_items (seller_id,listing_id);

CREATE INDEX fk_order_items_74 ON order_items (seller_id,cost_version_id);

CREATE INDEX fk_order_recipients_75 ON order_recipients (seller_id,order_item_id);

CREATE INDEX fk_fulfillment_runs_76 ON fulfillment_runs (seller_id,supplier_id);

CREATE INDEX fk_fulfillment_runs_77 ON fulfillment_runs (seller_id,replacement_claim_id);

CREATE INDEX fk_fulfillment_runs_78 ON fulfillment_runs (seller_id,prior_run_id);

CREATE INDEX fk_fulfillment_runs_79 ON fulfillment_runs (seller_id,current_shipment_id);

CREATE INDEX fk_po_assignments_80 ON po_assignments (seller_id,line_id);

CREATE INDEX fk_po_exclusions_81 ON po_exclusions (seller_id,order_item_id);

CREATE INDEX fk_claims_82 ON claims (seller_id,connection_id);

CREATE INDEX fk_claims_83 ON claims (seller_id,replacement_run_id);

CREATE INDEX fk_supplier_replies_84 ON supplier_replies (seller_id,line_id);

CREATE INDEX fk_supplier_replies_85 ON supplier_replies (seller_id,claim_id);

CREATE INDEX fk_supplier_replies_86 ON supplier_replies (seller_id,grant_id);

CREATE INDEX fk_supplier_replies_87 ON supplier_replies (seller_id,receipt_id);

CREATE INDEX fk_supplier_replies_88 ON supplier_replies (seller_id,shipment_id);

CREATE INDEX fk_supplier_replies_89 ON supplier_replies (seller_id,photo_asset_id);

CREATE INDEX fk_delivery_attempts_90 ON delivery_attempts (seller_id,share_attempt_id);

CREATE INDEX fk_portal_grants_91 ON portal_grants (seller_id,batch_id);

CREATE INDEX fk_portal_grants_92 ON portal_grants (seller_id,claim_id);

CREATE INDEX fk_intakes_93 ON intakes (seller_id,sales_source_id);

CREATE INDEX fk_intakes_94 ON intakes (seller_id,order_form_id);

CREATE INDEX fk_intakes_95 ON intakes (seller_id,submission_receipt_id);

CREATE INDEX fk_intakes_96 ON intakes (seller_id,original_asset_id);

CREATE INDEX fk_intakes_97 ON intakes (seller_id,registered_order_id);

CREATE INDEX fk_intake_lines_98 ON intake_lines (seller_id,batch_id);

CREATE INDEX fk_intake_lines_99 ON intake_lines (seller_id,sale_option_id);

CREATE INDEX fk_intake_batches_100 ON intake_batches (seller_id,original_asset_id);

CREATE INDEX fk_ai_tasks_101 ON ai_tasks (seller_id,intake_id);

CREATE INDEX fk_ai_tasks_102 ON ai_tasks (seller_id,listing_id);

CREATE INDEX fk_ai_tasks_103 ON ai_tasks (seller_id,current_claim_id);

CREATE INDEX fk_ai_tasks_104 ON ai_tasks (seller_id,claimed_runner_id);

CREATE INDEX fk_ai_claims_105 ON ai_claims (seller_id,runner_device_id);

CREATE INDEX fk_ai_submissions_106 ON ai_submissions (seller_id,claim_id);

CREATE INDEX fk_ai_submissions_107 ON ai_submissions (seller_id,runner_device_id);

CREATE INDEX fk_exception_targets_108 ON exception_targets (seller_id,exception_id);

CREATE INDEX fk_exception_targets_109 ON exception_targets (seller_id,order_item_id);

CREATE INDEX fk_exception_targets_110 ON exception_targets (seller_id,connection_id);

CREATE INDEX fk_exception_targets_111 ON exception_targets (seller_id,runner_id);

CREATE INDEX fk_jobs_112 ON jobs (seller_id,connection_id);

CREATE INDEX fk_jobs_113 ON jobs (seller_id,supplier_connection_id);

CREATE INDEX fk_jobs_114 ON jobs (seller_id,runner_id);

CREATE INDEX fk_job_targets_115 ON job_targets (seller_id,job_id);

CREATE INDEX fk_job_targets_116 ON job_targets (seller_id,order_item_id);

CREATE INDEX fk_job_targets_117 ON job_targets (seller_id,batch_id);

CREATE INDEX fk_job_targets_118 ON job_targets (seller_id,claim_id);

CREATE INDEX fk_account_leases_119 ON account_leases (seller_id,connection_id);

CREATE INDEX fk_account_leases_120 ON account_leases (seller_id,supplier_connection_id);

CREATE INDEX fk_account_leases_121 ON account_leases (seller_id,job_id);

CREATE INDEX fk_job_attempts_122 ON job_attempts (seller_id,lease_id);

CREATE INDEX fk_job_attempts_123 ON job_attempts (seller_id,runner_device_id);

CREATE INDEX fk_job_attempt_events_124 ON job_attempt_events (seller_id,attempt_id);

CREATE INDEX fk_job_attempt_events_125 ON job_attempt_events (seller_id,masked_evidence_asset_id);

CREATE INDEX fk_state_events_126 ON state_events (seller_id,connection_id);

CREATE INDEX fk_state_events_127 ON state_events (seller_id,job_id);

CREATE INDEX fk_state_events_128 ON state_events (seller_id,fulfillment_id);

CREATE INDEX fk_state_events_129 ON state_events (seller_id,batch_id);

CREATE INDEX fk_state_events_130 ON state_events (seller_id,claim_id);

CREATE INDEX fk_state_events_131 ON state_events (seller_id,exception_id);

CREATE INDEX fk_state_events_132 ON state_events (seller_id,intake_id);

CREATE INDEX fk_state_events_133 ON state_events (seller_id,listing_id);

CREATE INDEX fk_state_events_134 ON state_events (seller_id,ai_task_id);

CREATE INDEX fk_state_events_135 ON state_events (seller_id,device_id);

CREATE INDEX fk_state_events_136 ON state_events (seller_id,registration_id);

CREATE INDEX fk_state_events_137 ON state_events (seller_id,sale_option_id);

CREATE INDEX fk_notifications_138 ON notifications (seller_id,product_id);

CREATE INDEX fk_notifications_139 ON notifications (seller_id,order_item_id);

CREATE INDEX fk_notifications_140 ON notifications (seller_id,exception_id);

CREATE INDEX fk_notification_deliveries_141 ON notification_deliveries (seller_id,notification_id);

CREATE INDEX fk_notification_deliveries_142 ON notification_deliveries (seller_id,subscription_id);

CREATE INDEX fk_notification_deliveries_143 ON notification_deliveries (seller_id,runner_device_id);

CREATE INDEX fk_image_assets_144 ON image_assets (seller_id,source_listing_id);

CREATE INDEX fk_asset_order_items_145 ON asset_order_items (seller_id,order_item_id);

CREATE INDEX fk_job_write_permits_146 ON job_write_permits (seller_id,job_id);

CREATE INDEX fk_job_write_permits_147 ON job_write_permits (seller_id,lease_id);

CREATE INDEX fk_job_write_permits_148 ON job_write_permits (seller_id,runner_device_id);

CREATE INDEX fk_job_write_permits_149 ON job_write_permits (seller_id,receipt_id);

CREATE INDEX fk_runner_commands_150 ON runner_commands (seller_id,scope_id);

CREATE INDEX fk_runner_commands_151 ON runner_commands (seller_id,job_id);

CREATE INDEX fk_runner_commands_152 ON runner_commands (seller_id,share_attempt_id);

CREATE INDEX fk_runner_commands_153 ON runner_commands (seller_id,human_check_id);

CREATE INDEX fk_runner_commands_154 ON runner_commands (seller_id,issued_receipt_id);

CREATE INDEX fk_human_checks_155 ON human_checks (seller_id,job_id);

CREATE INDEX fk_human_checks_156 ON human_checks (seller_id,lease_id);

CREATE INDEX fk_human_checks_157 ON human_checks (seller_id,runner_device_id);

CREATE INDEX fk_human_checks_158 ON human_checks (seller_id,scope_id);

CREATE INDEX fk_human_checks_159 ON human_checks (seller_id,evidence_asset_id);

CREATE INDEX fk_share_attempts_160 ON share_attempts (seller_id,issued_receipt_id);

CREATE INDEX fk_share_attempts_161 ON share_attempts (seller_id,file_asset_id);

CREATE INDEX fk_order_form_lines_162 ON order_form_lines (seller_id,listing_id);

CREATE INDEX fk_order_form_lines_163 ON order_form_lines (seller_id,sale_option_id);

CREATE INDEX fk_users_164 ON users (id,current_kakao_connection_id);

CREATE INDEX fk_seller_sessions_165 ON seller_sessions (user_id,seller_id);

CREATE INDEX fk_seller_sessions_166 ON seller_sessions (user_id,replaced_by_session_id);

CREATE INDEX fk_seller_sessions_167 ON seller_sessions (user_id,signup_receipt_id);

CREATE INDEX fk_signup_command_receipts_168 ON signup_command_receipts (user_id,source_signup_session_id);

CREATE INDEX fk_signup_command_receipts_169 ON signup_command_receipts (user_id,result_session_id);

CREATE INDEX fk_signup_command_receipts_170 ON signup_command_receipts (user_id,result_seller_id);

CREATE INDEX fk_user_consent_events_171 ON user_consent_events (user_id,source_signup_receipt_id);

CREATE INDEX fk_oidc_login_transactions_172 ON oidc_login_transactions (verified_user_id,result_session_id);

CREATE INDEX fk_account_closure_requests_173 ON account_closure_requests (user_id,seller_id);

CREATE INDEX fk_account_closure_requests_174 ON account_closure_requests (seller_id,owner_receipt_id);

CREATE INDEX fk_account_closure_attempts_175 ON account_closure_attempts (user_id,closure_request_id);

CREATE INDEX fk_kakao_unlink_inbox_176 ON kakao_unlink_inbox (user_id,assigned_connection_id);

CREATE INDEX fk_desktop_push_subscription_177 ON desktop_push_subscriptions (user_id,seller_id);

CREATE INDEX fk_notifications_178 ON notifications (recipient_user_id,seller_id);

CREATE INDEX fk_order_forms_179 ON order_forms (created_by_user_id,seller_id);

CREATE INDEX fk_runner_registrations_180 ON runner_registrations (replacement_confirmed_by,seller_id);

CREATE INDEX fk_mapping_rules_181 ON mapping_rules (approved_by,seller_id);

CREATE INDEX fk_option_cost_versions_182 ON option_cost_versions (approved_by,seller_id);

CREATE INDEX fk_orders_183 ON orders (payment_confirmed_by,seller_id);

CREATE INDEX fk_po_exclusions_184 ON po_exclusions (override_by,seller_id);

CREATE INDEX fk_shipments_185 ON shipments (submitted_by,seller_id);

CREATE INDEX fk_supplier_replies_186 ON supplier_replies (actor_user_id,seller_id);

CREATE INDEX fk_delivery_attempts_187 ON delivery_attempts (confirmed_by,seller_id);

CREATE INDEX fk_ai_tasks_188 ON ai_tasks (applied_by,seller_id);

CREATE INDEX fk_exceptions_189 ON exceptions (assignee_id,seller_id);

CREATE INDEX fk_share_attempts_190 ON share_attempts (created_by_user_id,seller_id);

CREATE INDEX fk_seller_sessions_191 ON seller_sessions (login_transaction_id);

CREATE INDEX q01_products ON products (seller_id,retired_at,name,id);

CREATE INDEX q02_options ON sale_options (seller_id,product_id,id);

CREATE INDEX q02_rules ON mapping_rules (seller_id,sale_option_id) WHERE retired_at IS NULL;

CREATE INDEX q03_listings ON sales_listings (seller_id,mapping_state,observed_at,id);

CREATE INDEX q04_paid ON orders (seller_id,paid_at,id);

CREATE INDEX q04_option_orders ON order_items (seller_id,sale_option_id,order_id);

CREATE INDEX q05_due ON order_items (seller_id,dispatch_due_at,id);

CREATE INDEX q05_fulfillments ON fulfillment_runs (seller_id,state,order_item_id);

CREATE INDEX q05_claims ON claims (seller_id,order_item_id,closed_at);

CREATE INDEX q06_exclusions ON po_exclusions (seller_id,batch_id,reason);

CREATE INDEX q07_claims ON claims (seller_id,kind,closed_at,deadline_at,id);

CREATE INDEX q07_replies ON supplier_replies (seller_id,claim_id,recorded_at,id);

CREATE INDEX q08_open ON exceptions (seller_id,category,urgent_at,due_at,id) WHERE state NOT IN ('해결됨','자동해소됨');

CREATE INDEX q08_urgent ON exceptions (seller_id,urgent_at,id) WHERE state='긴급';

CREATE INDEX q09_number ON shipments (seller_id,tracking_number_key);

CREATE INDEX q09_carrier ON shipments (seller_id,carrier_code,tracking_number_key);

CREATE INDEX q10_queue ON jobs (available_at,id) WHERE state IN ('예약됨','재시도대기');

CREATE INDEX q10_deadline ON jobs (seller_id,deadline_at,id) WHERE finished_at IS NULL;

CREATE INDEX q11_ai ON ai_tasks (seller_id,state,expires_at,id);

CREATE INDEX q11_intake ON intakes (seller_id,state,payment_due_at,id);

CREATE INDEX q13_notifications ON notifications (seller_id,recipient_user_id,created_at,id);

CREATE INDEX q13_outbox ON outbox_events (id) WHERE published_at IS NULL;

CREATE INDEX q14_mask ON order_recipients (mask_due_at,order_item_id) WHERE masked_at IS NULL;

CREATE INDEX q14_files ON file_assets (delete_due_at,id) WHERE deleted_at IS NULL;

CREATE INDEX q14_grants ON portal_grants (expires_at,id) WHERE revoked_at IS NULL;

CREATE INDEX q15_commands ON runner_commands (seller_id,runner_device_id,device_key_generation,recovery_epoch,state,not_after,id) WHERE retired_at IS NULL;

CREATE INDEX q15_human ON human_checks (seller_id,runner_device_id,state,expires_at,id);

CREATE INDEX q16_ai_claim ON ai_claims (seller_id,runner_device_id,expires_at,id);

CREATE INDEX q17_push ON desktop_push_subscriptions (seller_id,user_id,revoked_at);

CREATE INDEX q17_share ON share_attempts (seller_id,expires_at,id);

CREATE INDEX q17_form_intakes ON intakes (seller_id,order_form_id,received_at,id);

CREATE INDEX q18_consent ON user_consent_events (user_id,consent_kind,sequence DESC);

CREATE INDEX q18_session ON seller_sessions (user_id,revoked_at,expires_at);

CREATE INDEX q19_signup ON signup_command_receipts (user_id,received_at,id);

CREATE INDEX q19_session ON seller_sessions (user_id,session_kind,expires_at);

CREATE INDEX q19_oidc ON oidc_login_transactions (expires_at,id) WHERE consumed_at IS NULL;

CREATE INDEX q20_closure ON account_closure_requests (state,next_retry_at,id);

CREATE INDEX q20_inbox ON kakao_unlink_inbox (assignment_state,next_retry_at,id);

CREATE FUNCTION so_transition_rules() RETURNS TABLE(transition_id text,domain text,from_state text,to_state text,target_table text,state_column text,event_column text) LANGUAGE sql IMMUTABLE AS $$ VALUES
('TRN-CON-01','connection','미연결','확인중','channel_connections','state','connection_id'),
('TRN-CON-02','connection','확인중','연결됨','channel_connections','state','connection_id'),
('TRN-CON-03','connection','확인중','연결실패','channel_connections','state','connection_id'),
('TRN-CON-04','connection','연결실패','확인중','channel_connections','state','connection_id'),
('TRN-CON-05','connection','연결됨','만료임박','channel_connections','state','connection_id'),
('TRN-CON-06','connection','만료임박','연결됨','channel_connections','state','connection_id'),
('TRN-CON-07','connection','만료임박','재인증필요','channel_connections','state','connection_id'),
('TRN-CON-08','connection','연결됨','재인증필요','channel_connections','state','connection_id'),
('TRN-CON-09','connection','재인증필요','확인중','channel_connections','state','connection_id'),
('TRN-CON-10','connection','연결됨','해제됨','channel_connections','state','connection_id'),
('TRN-CON-11','connection','재인증필요','해제됨','channel_connections','state','connection_id'),
('TRN-JOB-01','job','예약됨','실행중','jobs','state','job_id'),
('TRN-JOB-02','job','예약됨','건너뜀','jobs','state','job_id'),
('TRN-JOB-03','job','예약됨','에이전트대기','jobs','state','job_id'),
('TRN-JOB-04','job','에이전트대기','실행중','jobs','state','job_id'),
('TRN-JOB-05','job','에이전트대기','건너뜀','jobs','state','job_id'),
('TRN-JOB-06','job','에이전트대기','실패','jobs','state','job_id'),
('TRN-JOB-07','job','실행중','성공','jobs','state','job_id'),
('TRN-JOB-08','job','실행중','부분성공','jobs','state','job_id'),
('TRN-JOB-09','job','실행중','재시도대기','jobs','state','job_id'),
('TRN-JOB-10','job','재시도대기','실행중','jobs','state','job_id'),
('TRN-JOB-11','job','재시도대기','실패','jobs','state','job_id'),
('TRN-JOB-12','job','실행중','사람확인대기','jobs','state','job_id'),
('TRN-JOB-13','job','사람확인대기','실행중','jobs','state','job_id'),
('TRN-JOB-14','job','사람확인대기','실패','jobs','state','job_id'),
('TRN-JOB-15','job','실행중','결과확인필요','jobs','state','job_id'),
('TRN-JOB-16','job','결과확인필요','성공','jobs','state','job_id'),
('TRN-JOB-17','job','결과확인필요','실행중','jobs','state','job_id'),
('TRN-JOB-18','job','결과확인필요','실패','jobs','state','job_id'),
('TRN-JOB-19','job','실행중','재시도대기','jobs','state','job_id'),
('TRN-ORD-01','fulfillment','신규','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-02','fulfillment','신규','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-03','fulfillment','매칭필요','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-04','fulfillment','신규','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-05','fulfillment','발주대기','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-06','fulfillment','발주보류','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-07','fulfillment','발주보류','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-08','fulfillment','발주대기','발주전송됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-09','fulfillment','발주전송됨','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-10','fulfillment','발주전송됨','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-11','fulfillment','공급사확인','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-12','fulfillment','발주전송됨','출고중지요청','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-13','fulfillment','공급사확인','출고중지요청','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-14','fulfillment','출고중지요청','출고중지됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-15','fulfillment','출고중지요청','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-16','fulfillment','발주전송됨','공급사불가','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-17','fulfillment','공급사확인','공급사불가','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-18','fulfillment','공급사불가','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-19','fulfillment','공급사불가','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-20','fulfillment','송장수령','송장반영중','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-21','fulfillment','송장수령','송장반영중','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-22','fulfillment','송장수령','송장오류','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-23','fulfillment','송장오류','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-24','fulfillment','송장반영중','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-25','fulfillment','송장반영중','반영확인필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-26','fulfillment','반영확인필요','송장반영중','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-27','fulfillment','반영확인필요','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-28','fulfillment','출고중지됨','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-29','fulfillment','출고중지됨','발주전송됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-30','fulfillment','출고중지요청','발주전송됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-31','fulfillment','송장수령','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-32','fulfillment','발송처리완료','수취인가림','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-33','fulfillment','이행중단','수취인가림','fulfillment_runs','state','fulfillment_id'),
('TRN-PO-01','batch','차수열림','전송전확인','purchase_orders','state','batch_id'),
('TRN-PO-02','batch','전송전확인','검토대기','purchase_orders','state','batch_id'),
('TRN-PO-03','batch','전송전확인','전송중','purchase_orders','state','batch_id'),
('TRN-PO-04','batch','검토대기','전송중','purchase_orders','state','batch_id'),
('TRN-PO-05','batch','검토대기','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-06','batch','전송중','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-07','batch','전송중','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-08','batch','전달실패','전송중','purchase_orders','state','batch_id'),
('TRN-PO-09','batch','전송중','사람확인대기','purchase_orders','state','batch_id'),
('TRN-PO-10','batch','사람확인대기','전송중','purchase_orders','state','batch_id'),
('TRN-PO-11','batch','전달됨','확인완료','purchase_orders','state','batch_id'),
('TRN-PO-12','batch','전달됨','무응답','purchase_orders','state','batch_id'),
('TRN-PO-13','batch','무응답','확인완료','purchase_orders','state','batch_id'),
('TRN-PO-14','batch','무응답','전송중','purchase_orders','state','batch_id'),
('TRN-PO-15','batch','전송전확인','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-16','batch','사람확인대기','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-17','batch','전달실패','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-18','batch','전송중','판매자발송대기','purchase_orders','state','batch_id'),
('TRN-PO-19','batch','판매자발송대기','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-20','batch','판매자발송대기','방확인대기','purchase_orders','state','batch_id'),
('TRN-PO-21','batch','방확인대기','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-22','batch','방확인대기','판매자발송대기','purchase_orders','state','batch_id'),
('TRN-PO-23','batch','판매자발송대기','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-24','batch','방확인대기','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-25','batch','전달실패','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-26','batch','확인완료','링크잠김','purchase_orders','state','batch_id'),
('TRN-PO-27','batch','링크잠김','링크만료','purchase_orders','state','batch_id'),
('TRN-PO-28','batch','전송중','판매자발송대기','purchase_orders','state','batch_id'),
('TRN-PO-29','batch','판매자발송대기','전달됨','purchase_orders','state','batch_id'),
('TRN-CAN-01','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-02','cancel','감지됨','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-03','cancel','감지됨','출고확인중','claims','cancel_state','claim_id'),
('TRN-CAN-04','cancel','출고확인중','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-05','cancel','출고확인중','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-06','cancel','출고확인중','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-CAN-07','cancel','판매자확인필요','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-08','cancel','판매자확인필요','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-09','cancel','판매처처리가능','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-10','cancel','출고됨','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-17','cancel','감지됨','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-18','cancel','판매처처리가능','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-19','cancel','출고확인중','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-20','cancel','감지됨','출고확인중','claims','cancel_state','claim_id'),
('TRN-CAN-21','cancel','출고확인중','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-22','cancel','출고됨','출고후취소확인','claims','cancel_state','claim_id'),
('TRN-CAN-23','cancel','감지됨','판매자전달대기','claims','cancel_state','claim_id'),
('TRN-CAN-24','cancel','판매자전달대기','출고확인중','claims','cancel_state','claim_id'),
('TRN-CAN-25','cancel','출고확인중','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-26','cancel','출고확인중','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-27','cancel','판매자전달대기','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-RET-01','return','접수감지','회수진행','claims','return_state','claim_id'),
('TRN-RET-02','return','회수진행','검수대기','claims','return_state','claim_id'),
('TRN-RET-03','return','검수대기','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-04','return','회수진행','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-05','return','판매처처리대기','처리완료','claims','return_state','claim_id'),
('TRN-RET-06','return','판매처처리대기','재발송대기','claims','return_state','claim_id'),
('TRN-RET-07','return','재발송대기','처리완료','claims','return_state','claim_id'),
('TRN-RET-08','return','재발송대기','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-09','return','판매처처리대기','거부완료','claims','return_state','claim_id'),
('TRN-RET-15','return','접수감지','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-16','return','회수진행','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-17','return','접수감지','판매자회수안내대기','claims','return_state','claim_id'),
('TRN-RET-18','return','판매자회수안내대기','회수진행','claims','return_state','claim_id'),
('TRN-RET-19','return','회수진행','판매처처리대기','claims','return_state','claim_id'),
('TRN-EXC-01','exception','열림','담당중','exceptions','state','exception_id'),
('TRN-EXC-02','exception','담당중','해결됨','exceptions','state','exception_id'),
('TRN-EXC-03','exception','담당중','열림','exceptions','state','exception_id'),
('TRN-EXC-04','exception','열림','자동해소됨','exceptions','state','exception_id'),
('TRN-EXC-05','exception','열림','긴급','exceptions','state','exception_id'),
('TRN-EXC-06','exception','긴급','담당중','exceptions','state','exception_id'),
('TRN-EXC-07','exception','긴급','자동해소됨','exceptions','state','exception_id'),
('TRN-EXC-08','exception','열림','미룸','exceptions','state','exception_id'),
('TRN-EXC-09','exception','미룸','열림','exceptions','state','exception_id'),
('TRN-EXC-10','exception','미룸','긴급','exceptions','state','exception_id'),
('TRN-EXC-11','exception','미룸','자동해소됨','exceptions','state','exception_id'),
('TRN-INT-01','intake','접수됨','확인필요','intakes','state','intake_id'),
('TRN-INT-02','intake','확인필요','결제대기','intakes','state','intake_id'),
('TRN-INT-03','intake','결제대기','등록됨','intakes','state','intake_id'),
('TRN-INT-04','intake','확인필요','등록됨','intakes','state','intake_id'),
('TRN-INT-05','intake','확인필요','폐기됨','intakes','state','intake_id'),
('TRN-INT-06','intake','결제대기','폐기됨','intakes','state','intake_id'),
('TRN-INT-07','intake','접수됨','결제대기','intakes','state','intake_id'),
('TRN-INT-08','intake','접수됨','등록됨','intakes','state','intake_id'),
('TRN-INT-09','intake','접수됨','확인필요','intakes','state','intake_id'),
('TRN-MAP-01','listing','발견됨','제안있음','sales_listings','mapping_state','listing_id'),
('TRN-MAP-02','listing','발견됨','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-03','listing','제안있음','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-04','listing','제안있음','발견됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-05','listing','연결됨','재확인필요','sales_listings','mapping_state','listing_id'),
('TRN-MAP-06','listing','재확인필요','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-07','listing','연결됨','발견됨','sales_listings','mapping_state','listing_id'),
('TRN-AI-01','ai_task','대기','제안도착','ai_tasks','state','ai_task_id'),
('TRN-AI-02','ai_task','대기','대기','ai_tasks','state','ai_task_id'),
('TRN-AI-03','ai_task','제안도착','반영됨','ai_tasks','state','ai_task_id'),
('TRN-AI-04','ai_task','제안도착','폐기됨','ai_tasks','state','ai_task_id'),
('TRN-AI-05','ai_task','대기','만료','ai_tasks','state','ai_task_id'),
('TRN-AI-06','ai_task','제안도착','만료','ai_tasks','state','ai_task_id'),
('TRN-AI-07','ai_task','대기','대기','ai_tasks','state','ai_task_id'),
('TRN-PRD-11','sale_option','판매옵션상세','판매옵션상세','sale_options','name','sale_option_id'),
('TRN-DEV-01','device','미등록','등록대기','runner_devices','state','device_id'),
('TRN-DEV-01','registration','미등록','등록대기','runner_registrations','state','registration_id'),
('TRN-DEV-02','device','등록대기','연결됨','runner_devices','state','device_id'),
('TRN-DEV-02','registration','등록대기','연결됨','runner_registrations','state','registration_id'),
('TRN-DEV-03','device','등록대기','미등록','runner_devices','state','device_id'),
('TRN-DEV-03','registration','등록대기','미등록','runner_registrations','state','registration_id'),
('TRN-DEV-04','device','연결됨','꺼짐','runner_devices','state','device_id'),
('TRN-DEV-05','device','꺼짐','연결됨','runner_devices','state','device_id'),
('TRN-DEV-06','device','연결됨','업데이트필요','runner_devices','state','device_id'),
('TRN-DEV-07','device','연결됨','회수됨','runner_devices','state','device_id'),
('TRN-DEV-08','device','업데이트필요','연결됨','runner_devices','state','device_id'),
('TRN-DEV-09','device','꺼짐','회수됨','runner_devices','state','device_id'),
('TRN-DEV-10','device','업데이트필요','회수됨','runner_devices','state','device_id'),
('TRN-DEV-11','device','꺼짐','업데이트필요','runner_devices','state','device_id')
$$;

-- 보안 경계: 접속 역할과 아래 NOLOGIN 그룹의 연결은 DevOps가 별도로 승인한다.
-- 인증된 서버만 transaction-local app.seller_id / app.user_id를 설정한다.
CREATE FUNCTION so_seller_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.seller_id',true),'')::uuid
$$;
CREATE FUNCTION so_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id',true),'')::uuid
$$;

CREATE FUNCTION so_command_actor_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ok boolean;
BEGIN
  IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN
    RAISE EXCEPTION '판매자 문맥 불일치' USING ERRCODE='42501';
  END IF;
  CASE NEW.actor_type
    WHEN 'owner' THEN SELECT EXISTS(SELECT 1 FROM sellers WHERE id=NEW.seller_id AND owner_user_id=NEW.actor_id) INTO ok;
    WHEN 'portal_grant' THEN SELECT EXISTS(SELECT 1 FROM portal_grants WHERE seller_id=NEW.seller_id AND id=NEW.actor_id AND verified_at IS NOT NULL AND locked_at IS NULL AND revoked_at IS NULL AND (expires_at IS NULL OR clock_timestamp()<expires_at)) INTO ok;
    WHEN 'runner_device' THEN SELECT EXISTS(SELECT 1 FROM runner_devices WHERE seller_id=NEW.seller_id AND id=NEW.actor_id AND revoked_at IS NULL AND revoke_requested_at IS NULL) INTO ok;
    WHEN 'public_form' THEN SELECT EXISTS(SELECT 1 FROM order_forms WHERE seller_id=NEW.seller_id AND id=NEW.actor_id AND revoked_at IS NULL AND (expires_at IS NULL OR clock_timestamp()<expires_at)) INTO ok;
    ELSE ok:=false;
  END CASE;
  IF NOT ok THEN RAISE EXCEPTION '행위자 존재/판매자/유효 범위 위반' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER command_actor BEFORE INSERT ON command_receipts FOR EACH ROW EXECUTE FUNCTION so_command_actor_guard();

-- receipt 직접 INSERT를 주지 않고 typed actor 검사를 거치는 최소 삽입 경로만 공개한다.
-- digest 재생/충돌 HTTP 처리, 현재 세션·scope 검사와 업무 transaction은 BE 소유다.
CREATE FUNCTION so_insert_command_receipt(p_actor_type text,p_actor_id uuid,p_operation_kind text,p_key uuid,p_digest text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE result uuid;
BEGIN
  INSERT INTO command_receipts(seller_id,actor_type,actor_id,operation_kind,idempotency_key,request_digest,status,received_at)
  VALUES(public.so_seller_id(),p_actor_type,p_actor_id,p_operation_kind,p_key,p_digest,'processing',clock_timestamp()) RETURNING id INTO result;
  RETURN result;
END $$;

CREATE FUNCTION so_state_change_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE before_value text; after_value text;
BEGIN
  before_value:=to_jsonb(OLD)->>TG_ARGV[0]; after_value:=to_jsonb(NEW)->>TG_ARGV[0];
  IF before_value IS NULL AND after_value IS NULL THEN RETURN NEW; END IF;
  IF before_value IS DISTINCT FROM after_value OR NEW.version IS DISTINCT FROM OLD.version THEN
    IF NEW.version<>OLD.version+1 OR NOT EXISTS(SELECT 1 FROM public.so_transition_rules() r WHERE r.domain=TG_ARGV[1] AND r.from_state=before_value AND r.to_state=after_value) THEN
      RAISE EXCEPTION '허용 전이/버전 증분 위반' USING ERRCODE='23514';
    END IF;
    NEW.state_changed_at:=clock_timestamp();
  END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION so_initial_state_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.version<>0 OR NOT ((to_jsonb(NEW)->>TG_ARGV[0])=ANY(string_to_array(TG_ARGV[1],','))) THEN
    RAISE EXCEPTION '최초 상태/버전 위반' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION so_state_event_required() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE before_value text; after_value text;
BEGIN
  before_value:=to_jsonb(OLD)->>TG_ARGV[0]; after_value:=to_jsonb(NEW)->>TG_ARGV[0];
  IF before_value IS NULL AND after_value IS NULL THEN RETURN NULL; END IF;
  IF before_value IS DISTINCT FROM after_value OR NEW.version IS DISTINCT FROM OLD.version THEN
    IF NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=NEW.seller_id
      AND e.domain=TG_ARGV[1] AND to_jsonb(e)->>TG_ARGV[2]=NEW.id::text
      AND e.from_state=before_value AND e.to_state=after_value AND e.aggregate_version=NEW.version
      AND e.transaction_id=pg_current_xact_id()) THEN
      RAISE EXCEPTION '상태 변경과 같은 transaction의 사건 필요' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE FUNCTION so_event_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE target_table text; target_col text; target_id uuid; current_state text; current_version bigint; r record;
BEGIN
  SELECT * INTO r FROM public.so_transition_rules() WHERE transition_id=NEW.transition_id AND domain=NEW.domain AND from_state=NEW.from_state AND to_state=NEW.to_state;
  IF NOT FOUND OR NEW.transaction_id<>pg_current_xact_id() THEN RAISE EXCEPTION '사건 전이/transaction 위반' USING ERRCODE='23514'; END IF;
  target_table:=r.target_table; target_col:=r.state_column; target_id:=(to_jsonb(NEW)->>r.event_column)::uuid;
  IF target_id IS NULL THEN RAISE EXCEPTION '사건 도메인/대상 불일치' USING ERRCODE='23514'; END IF;
  IF NEW.domain='sale_option' THEN
    IF NOT EXISTS(SELECT 1 FROM option_cost_versions c WHERE c.seller_id=NEW.seller_id AND c.sale_option_id=target_id AND c.created_at>=transaction_timestamp()) THEN
      RAISE EXCEPTION '공급가 새 판 없는 사건' USING ERRCODE='23514'; END IF;
  ELSE
    EXECUTE format('SELECT %I,version FROM %I WHERE seller_id=$1 AND id=$2',target_col,target_table) INTO current_state,current_version USING NEW.seller_id,target_id;
    -- 한 transaction의 다단계 전이는 최종 version 이하의 사건을 허용한다.
    IF current_version IS NULL OR NEW.aggregate_version IS NULL OR NEW.aggregate_version>current_version THEN
      RAISE EXCEPTION '사건 대상/버전 불일치' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER state_event_valid AFTER INSERT ON state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_event_guard();

CREATE FUNCTION so_snapshot_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE d record; a record; l record; t record; p record; instant timestamptz;
BEGIN
  IF TG_TABLE_NAME IN ('ai_claims','runner_commands','job_attempts','human_checks','job_write_permits') THEN
    SELECT * INTO p FROM platform_control WHERE singleton_key='platform' FOR SHARE;
    instant:=clock_timestamp();
    IF p.recovery_epoch IS NULL OR p.recovery_state<>'ready' OR NEW.recovery_epoch<>p.recovery_epoch THEN
      RAISE EXCEPTION '복구 세대/원장 적용 상태 불일치' USING ERRCODE='23514'; END IF;
    IF NEW.runner_device_id IS NOT NULL THEN
      SELECT * INTO d FROM runner_devices WHERE seller_id=NEW.seller_id AND id=NEW.runner_device_id FOR SHARE;
      IF d.id IS NULL OR d.revoked_at IS NOT NULL OR d.revoke_requested_at IS NOT NULL OR d.key_generation<>NEW.device_key_generation THEN
        RAISE EXCEPTION '기기 회수/키 세대 불일치' USING ERRCODE='23514'; END IF;
    END IF;
    IF TG_TABLE_NAME='runner_commands' THEN
      IF clock_timestamp()>=NEW.not_after THEN RAISE EXCEPTION '만료 명령 발급 금지' USING ERRCODE='23514'; END IF;
    END IF;
    IF TG_TABLE_NAME='job_attempts' THEN
      SELECT * INTO l FROM account_leases WHERE seller_id=NEW.seller_id AND id=NEW.lease_id FOR SHARE;
      instant:=clock_timestamp();
      IF l.id IS NULL OR l.job_id<>NEW.job_id OR l.generation<>NEW.lease_generation OR l.recovery_epoch<>NEW.recovery_epoch OR instant>=l.expires_at THEN
        RAISE EXCEPTION '현재 임대 snapshot 불일치/만료' USING ERRCODE='23514'; END IF;
      SELECT * INTO t FROM jobs WHERE seller_id=NEW.seller_id AND id=NEW.job_id FOR SHARE;
      IF t.not_after IS DISTINCT FROM NEW.not_after OR t.recovery_epoch IS DISTINCT FROM NEW.recovery_epoch OR t.state<>'실행중' THEN
        RAISE EXCEPTION 'Job 인수 snapshot 불일치' USING ERRCODE='23514'; END IF;
    ELSIF TG_TABLE_NAME='ai_claims' THEN
      SELECT * INTO t FROM ai_tasks WHERE seller_id=NEW.seller_id AND id=NEW.task_id FOR UPDATE;
      instant:=clock_timestamp();
      IF t.id IS NULL OR t.state<>'대기' OR NEW.expires_at>t.expires_at OR instant>=NEW.expires_at OR NEW.input_revision<>t.input_revision OR NEW.generation<>t.claim_generation+1 THEN
        RAISE EXCEPTION 'AI 인수 snapshot/만료 불일치' USING ERRCODE='23514'; END IF;
      IF t.current_claim_id IS NOT NULL AND t.claim_expires_at>instant AND EXISTS(SELECT 1 FROM ai_claims WHERE id=t.current_claim_id AND ended_at IS NULL) THEN
        RAISE EXCEPTION '이미 유효한 AI 인수' USING ERRCODE='23514'; END IF;
    ELSIF TG_TABLE_NAME IN ('human_checks','job_write_permits') THEN
      SELECT * INTO a FROM job_attempts WHERE seller_id=NEW.seller_id AND id=NEW.attempt_id;
      SELECT * INTO l FROM account_leases WHERE seller_id=NEW.seller_id AND id=NEW.lease_id FOR SHARE;
      instant:=clock_timestamp();
      IF a.id IS NULL OR l.id IS NULL OR a.job_id<>NEW.job_id OR a.lease_id<>NEW.lease_id OR a.lease_generation<>NEW.lease_generation OR a.recovery_epoch<>NEW.recovery_epoch OR l.generation<>NEW.lease_generation OR instant>=l.expires_at THEN
        RAISE EXCEPTION '현재 시도/임대 snapshot 불일치' USING ERRCODE='23514'; END IF;
      IF TG_TABLE_NAME='job_write_permits' THEN
        IF instant>=NEW.expires_at OR NEW.not_after<>a.not_after THEN
          RAISE EXCEPTION '쓰기 허가 만료/상한 불일치' USING ERRCODE='23514'; END IF;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION so_relational_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE p record; c record; s record; value uuid; row_data jsonb; target text; instant timestamptz;
BEGIN
  row_data:=to_jsonb(NEW); instant:=clock_timestamp();
  IF TG_TABLE_NAME='account_leases' THEN
    IF NOT EXISTS(SELECT 1 FROM jobs WHERE seller_id=NEW.seller_id AND id=NEW.job_id AND connection_id IS NOT DISTINCT FROM NEW.connection_id AND supplier_connection_id IS NOT DISTINCT FROM NEW.supplier_connection_id) THEN
      RAISE EXCEPTION '계정 임대/Job 소속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='channel_connections' THEN
    IF NOT EXISTS(SELECT 1 FROM sales_sources WHERE seller_id=NEW.seller_id AND id=NEW.sales_source_id AND kind='toss') THEN
      RAISE EXCEPTION '연결은 토스 판매 경로만 허용' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='tracking_reservations' THEN
    IF NOT EXISTS(SELECT 1 FROM shipments sh JOIN fulfillment_runs f ON f.seller_id=sh.seller_id AND f.id=sh.fulfillment_id WHERE sh.seller_id=NEW.seller_id AND sh.id=NEW.shipment_id AND f.order_item_id=NEW.order_item_id) THEN
      RAISE EXCEPTION '송장/상품주문 소속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='exceptions' THEN
    target:=CASE NEW.cause_domain WHEN 'connection' THEN 'channel_connections' WHEN 'job' THEN 'jobs' WHEN 'fulfillment' THEN 'fulfillment_runs' WHEN 'batch' THEN 'purchase_orders' WHEN 'claim' THEN 'claims' WHEN 'intake' THEN 'intakes' WHEN 'listing' THEN 'sales_listings' WHEN 'ai_task' THEN 'ai_tasks' WHEN 'device' THEN 'runner_devices' WHEN 'order_item' THEN 'order_items' END;
    IF target IS NULL THEN RAISE EXCEPTION '알 수 없는 예외 도메인' USING ERRCODE='23514'; END IF;
    EXECUTE format('SELECT id FROM %I WHERE seller_id=$1 AND id=$2',target) INTO value USING NEW.seller_id,NEW.cause_id;
    IF value IS NULL THEN RAISE EXCEPTION '예외 원인 소속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='supplier_replies' THEN
    IF NEW.grant_id IS NOT NULL THEN
      SELECT * INTO p FROM portal_grants WHERE seller_id=NEW.seller_id AND id=NEW.grant_id;
      IF p.id IS NULL OR p.batch_id IS DISTINCT FROM NEW.batch_id OR p.claim_id IS DISTINCT FROM NEW.claim_id OR (p.order_item_id IS NOT NULL AND p.order_item_id<>NEW.order_item_id)
        OR p.verified_at IS NULL OR p.locked_at IS NOT NULL OR p.revoked_at IS NOT NULL OR (p.expires_at IS NOT NULL AND clock_timestamp()>=p.expires_at) THEN
        RAISE EXCEPTION '회신/grant 대상 불일치' USING ERRCODE='23514'; END IF;
      IF NEW.line_id IS NOT NULL AND EXISTS(SELECT 1 FROM po_lines line JOIN fulfillment_runs f ON f.seller_id=line.seller_id AND f.id=line.fulfillment_id WHERE line.seller_id=NEW.seller_id AND line.id=NEW.line_id AND f.portal_locked_at IS NOT NULL) THEN
        RAISE EXCEPTION '잠긴 상품주문 포털 회신 금지' USING ERRCODE='23514'; END IF;
    END IF;
    SELECT * INTO c FROM command_receipts WHERE seller_id=NEW.seller_id AND id=NEW.receipt_id;
    IF c.id IS NULL OR c.idempotency_key<>NEW.client_request_uuid OR c.request_digest<>NEW.request_digest OR (NEW.grant_id IS NOT NULL AND (c.actor_type<>'portal_grant' OR c.actor_id<>NEW.grant_id)) THEN
      RAISE EXCEPTION '회신/receipt 귀속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='share_attempts' THEN
    IF NEW.portal_grant_id IS NOT NULL THEN
      SELECT * INTO p FROM portal_grants WHERE seller_id=NEW.seller_id AND id=NEW.portal_grant_id;
      IF p.id IS NULL OR p.batch_id IS DISTINCT FROM NEW.batch_id OR p.claim_id IS DISTINCT FROM NEW.claim_id OR (p.expires_at IS NOT NULL AND NEW.expires_at>p.expires_at) THEN
        RAISE EXCEPTION '공유/grant 소속·기한 불일치' USING ERRCODE='23514'; END IF;
    END IF;
    IF NEW.file_asset_id IS NOT NULL AND EXISTS(SELECT 1 FROM file_assets WHERE id=NEW.file_asset_id AND delete_due_at IS NOT NULL AND NEW.expires_at>delete_due_at) THEN
      RAISE EXCEPTION '파일 기한을 넘는 공유' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='order_form_lines' THEN
    IF NOT EXISTS(SELECT 1 FROM mapping_rules WHERE seller_id=NEW.seller_id AND listing_id=NEW.listing_id AND sale_option_id=NEW.sale_option_id AND retired_at IS NULL) THEN
      RAISE EXCEPTION '선택 목록/옵션 소속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='notification_deliveries' THEN
    IF NEW.subscription_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM notifications n JOIN desktop_push_subscriptions d ON d.seller_id=n.seller_id AND d.user_id=n.recipient_user_id WHERE n.seller_id=NEW.seller_id AND n.id=NEW.notification_id AND d.id=NEW.subscription_id) THEN
      RAISE EXCEPTION '알림/구독 대표 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='intakes' THEN
    IF NEW.submission_receipt_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM command_receipts WHERE seller_id=NEW.seller_id AND id=NEW.submission_receipt_id AND actor_type='public_form' AND actor_id=NEW.order_form_id) THEN
      RAISE EXCEPTION '공개 접수/form receipt 불일치' USING ERRCODE='23514'; END IF;
  END IF;
  -- 참조되는 파일은 검사 통과·미삭제 객체만 허용한다. 가림 후 감사 참조는 그대로 보존한다.
  FOR target,value IN SELECT e.key,(e.value#>>'{}')::uuid FROM jsonb_each(row_data) e WHERE e.key IN ('file_asset_id','original_asset_id','photo_asset_id','template_asset_id','evidence_asset_id','masked_evidence_asset_id') AND e.value<>'null'::jsonb LOOP
    IF NOT EXISTS(SELECT 1 FROM file_assets WHERE seller_id=NEW.seller_id AND id=value AND inspection_state='사용가능' AND deleted_at IS NULL AND verified_media_type IS NOT NULL AND verified_byte_size IS NOT NULL AND checked_at IS NOT NULL) THEN
      RAISE EXCEPTION '검사하지 않은/삭제된 파일 참조' USING ERRCODE='23514'; END IF;
  END LOOP;
  RETURN NULL;
END $$;

CREATE FUNCTION so_signup_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u record; required_count integer;
BEGIN
  SELECT * INTO u FROM users WHERE id=NEW.id FOR UPDATE;
  IF u.signup_completed_at IS NOT NULL AND (TG_OP='INSERT' OR OLD.signup_completed_at IS NULL) THEN
    SELECT count(*) INTO required_count FROM (
      SELECT DISTINCT ON(consent_kind) consent_kind,action FROM user_consent_events WHERE user_id=u.id AND consent_kind IN ('terms','privacy_processing') ORDER BY consent_kind,sequence DESC
    ) latest WHERE action='agree';
    IF required_count<>2 OR NOT EXISTS(SELECT 1 FROM sellers WHERE owner_user_id=u.id) THEN
      RAISE EXCEPTION '가입 완료에는 최신 필수 동의와 판매자 필요' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER signup_complete AFTER INSERT OR UPDATE ON users DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_signup_guard();
CREATE FUNCTION so_seller_signup_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.owner_user_id AND signup_completed_at IS NOT NULL) THEN
    RAISE EXCEPTION '판매자 생성과 가입 완료는 같은 transaction 필요' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER seller_signup_complete AFTER INSERT ON sellers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_seller_signup_guard();

CREATE FUNCTION so_closure_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.state='completed' THEN
    IF NOT EXISTS(SELECT 1 FROM kakao_connections WHERE user_id=NEW.user_id AND id=NEW.kakao_connection_id AND generation=NEW.connection_generation AND state='unlinked' AND unlink_confirmed_at IS NOT NULL)
      OR EXISTS(SELECT 1 FROM seller_sessions WHERE user_id=NEW.user_id AND revoked_at IS NULL)
      OR EXISTS(SELECT 1 FROM runner_devices WHERE seller_id=NEW.seller_id AND revoked_at IS NULL)
      OR (NEW.device_revoke_state='completed' AND NEW.device_revoked_at IS NULL) THEN
      RAISE EXCEPTION '종료 완료의 연결/세션/기기 회수 근거 부족' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER closure_complete AFTER INSERT OR UPDATE ON account_closure_requests DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_closure_guard();

CREATE FUNCTION so_session_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u record; s record; consent_count integer;
BEGIN
  -- 같은 transaction에서 가입 성공으로 교체된 source signup 행은 감사로 남긴다.
  SELECT * INTO s FROM seller_sessions WHERE id=NEW.id;
  IF s.revoked_at IS NOT NULL OR s.replaced_at IS NOT NULL THEN RETURN NULL; END IF;
  SELECT * INTO u FROM users WHERE id=s.user_id;
  IF u.disabled_at IS NOT NULL OR u.withdrawn_at IS NOT NULL OR u.kakao_disconnected_at IS NOT NULL
    OR NOT EXISTS(SELECT 1 FROM kakao_connections WHERE user_id=u.id AND id=u.current_kakao_connection_id AND state='linked')
    OR EXISTS(SELECT 1 FROM account_closure_requests WHERE user_id=u.id AND kakao_connection_id=u.current_kakao_connection_id) THEN
    RAISE EXCEPTION '현재 연결/종료 상태에서 세션 발급 불가' USING ERRCODE='23514'; END IF;
  IF s.session_kind='signup' THEN
    IF u.signup_completed_at IS NOT NULL OR EXISTS(SELECT 1 FROM sellers WHERE owner_user_id=u.id) THEN
      RAISE EXCEPTION '완료 사용자에게 가입 전 세션 발급 금지' USING ERRCODE='23514'; END IF;
  ELSE
    SELECT count(*) INTO consent_count FROM (
      SELECT DISTINCT ON(consent_kind) consent_kind,action FROM user_consent_events WHERE user_id=u.id AND consent_kind IN ('terms','privacy_processing') ORDER BY consent_kind,sequence DESC
    ) latest WHERE action='agree';
    IF u.signup_completed_at IS NULL OR consent_count<>2 THEN RAISE EXCEPTION '대표 세션의 완료/동의 근거 부족' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER session_issuance AFTER INSERT ON seller_sessions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_session_guard();

CREATE FUNCTION so_signup_receipt_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE r record; s record; event_count integer;
BEGIN
  SELECT * INTO r FROM signup_command_receipts WHERE id=NEW.id;
  IF r.state='succeeded' OR (r.state='rejected' AND r.result_code='SIGNUP_CONSENT_REQUIRED') THEN
    SELECT count(*) INTO event_count FROM user_consent_events e WHERE e.user_id=r.user_id AND e.source_signup_receipt_id=r.id AND
      ((e.consent_kind='terms' AND e.policy_version=r.terms_version AND e.action=CASE WHEN r.terms_accepted THEN 'agree' ELSE 'decline' END) OR
       (e.consent_kind='privacy_processing' AND e.policy_version=r.privacy_policy_version AND e.action=CASE WHEN r.privacy_policy_accepted THEN 'agree' ELSE 'decline' END) OR
       (e.consent_kind='feature_news' AND e.policy_version=r.product_updates_notice_version AND e.action=CASE WHEN r.product_updates_accepted THEN 'agree' ELSE 'decline' END));
    IF event_count<>3 THEN RAISE EXCEPTION '가입 receipt의 세 판/값에 대응하는 사건 필요' USING ERRCODE='23514'; END IF;
  END IF;
  IF r.state='succeeded' THEN
    SELECT * INTO s FROM seller_sessions WHERE id=r.source_signup_session_id;
    IF s.session_kind<>'signup' OR s.replaced_at IS NULL OR s.replaced_by_session_id IS DISTINCT FROM r.result_session_id
      OR NOT EXISTS(SELECT 1 FROM users WHERE id=r.user_id AND signup_completed_at IS NOT NULL)
      OR NOT EXISTS(SELECT 1 FROM seller_sessions WHERE id=r.result_session_id AND user_id=r.user_id AND seller_id=r.result_seller_id AND session_kind='owner' AND signup_receipt_id=r.id) THEN
      RAISE EXCEPTION '가입 receipt의 사용자/판매자/세션 교체 불일치' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER signup_receipt_atomic AFTER INSERT OR UPDATE ON signup_command_receipts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_signup_receipt_guard();

CREATE FUNCTION so_snapshot_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='ai_claims' THEN
    IF (to_jsonb(NEW)-'ended_at'-'end_reason'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'ended_at'-'end_reason'-'updated_at') THEN
      RAISE EXCEPTION 'AI 인수 발급 snapshot 변경 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='jobs' THEN
    IF OLD.lease_generation=NEW.lease_generation AND OLD.attempt_count=NEW.attempt_count AND OLD.not_after IS NOT NULL AND (NEW.not_after,NEW.recovery_epoch) IS DISTINCT FROM (OLD.not_after,OLD.recovery_epoch) THEN
      RAISE EXCEPTION '현재 Job 인수 상한/복구 세대 변경 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='browser_budget_windows' THEN
    IF (NEW.scope_id,NEW.window_started_at,NEW.window_ends_at) IS DISTINCT FROM (OLD.scope_id,OLD.window_started_at,OLD.window_ends_at) THEN
      RAISE EXCEPTION '진행 창 시작/끝 snapshot 변경 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='platform_control' THEN
    IF NEW.recovery_epoch<OLD.recovery_epoch THEN RAISE EXCEPTION '복구 세대 감소 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='purchase_orders' THEN
    IF OLD.frozen_at IS NOT NULL AND (NEW.supplier_id,NEW.scheduled_at,NEW.channel_snapshot,NEW.mode_snapshot,NEW.template_revision,NEW.frozen_at) IS DISTINCT FROM (OLD.supplier_id,OLD.scheduled_at,OLD.channel_snapshot,OLD.mode_snapshot,OLD.template_revision,OLD.frozen_at) THEN
      RAISE EXCEPTION '발송 확정 차수 snapshot 변경 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='mapping_rules' THEN
    IF (to_jsonb(NEW)-'retired_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'retired_at'-'updated_at') THEN
      RAISE EXCEPTION '매칭 승인 판 수정 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='shipments' THEN
    IF (to_jsonb(NEW)-'superseded_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'superseded_at'-'updated_at') THEN
      RAISE EXCEPTION '송장 revision 수정 금지' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION so_immutable_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '불변 기록 수정/삭제 금지' USING ERRCODE='23514'; END $$;
CREATE FUNCTION so_freeze_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE parent uuid; seller uuid; frozen boolean;
BEGIN
  IF TG_OP='DELETE' THEN parent:=OLD.batch_id; seller:=OLD.seller_id; ELSE parent:=NEW.batch_id; seller:=NEW.seller_id; END IF;
  SELECT frozen_at IS NOT NULL INTO frozen FROM purchase_orders WHERE seller_id=seller AND id=parent FOR SHARE;
  IF frozen AND (TG_OP<>'UPDATE' OR (to_jsonb(NEW)-'ended_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'ended_at'-'updated_at')) THEN
    RAISE EXCEPTION '전송 확정 차수의 포함 목록 수정 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
CREATE TRIGGER po_line_freeze BEFORE INSERT OR UPDATE OR DELETE ON po_lines FOR EACH ROW EXECUTE FUNCTION so_freeze_guard();

CREATE FUNCTION so_command_terminal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.state IN ('completed','failed') AND (NEW.state,NEW.result_code) IS DISTINCT FROM (OLD.state,OLD.result_code)) OR (OLD.state='received' AND NEW.state='pending')
    OR (NEW.runner_device_id,NEW.device_key_generation,NEW.recovery_epoch,NEW.issuance_key,NEW.issued_at,NEW.not_after) IS DISTINCT FROM (OLD.runner_device_id,OLD.device_key_generation,OLD.recovery_epoch,OLD.issuance_key,OLD.issued_at,OLD.not_after) THEN
    RAISE EXCEPTION '명령 발급 snapshot/terminal 결과 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER command_terminal BEFORE UPDATE ON runner_commands FOR EACH ROW EXECUTE FUNCTION so_command_terminal_guard();

CREATE FUNCTION so_oidc_consume_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.state='pending' AND NEW.state NOT IN ('pending','exchanging','failed')) OR (OLD.state IN ('completed','failed') AND NEW.state<>OLD.state)
    OR (OLD.state<>'pending' AND NEW.state='pending') OR (OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at)
    OR (OLD.state='pending' AND NEW.state='exchanging' AND (NEW.consumed_at IS NULL OR clock_timestamp()>=OLD.expires_at)) THEN
    RAISE EXCEPTION 'OIDC 거래 재소비/만료 위반' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER oidc_consume BEFORE UPDATE ON oidc_login_transactions FOR EACH ROW EXECUTE FUNCTION so_oidc_consume_guard();


CREATE TRIGGER connection_initial BEFORE INSERT ON channel_connections FOR EACH ROW EXECUTE FUNCTION so_initial_state_guard('state','미연결');

CREATE TRIGGER connection_state BEFORE UPDATE ON channel_connections FOR EACH ROW EXECUTE FUNCTION so_state_change_guard('state','connection');

CREATE CONSTRAINT TRIGGER connection_event AFTER UPDATE ON channel_connections DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_state_event_required('state','connection','connection_id');

CREATE TRIGGER job_initial BEFORE INSERT ON jobs FOR EACH ROW EXECUTE FUNCTION so_initial_state_guard('state','예약됨');

CREATE TRIGGER job_state BEFORE UPDATE ON jobs FOR EACH ROW EXECUTE FUNCTION so_state_change_guard('state','job');

CREATE CONSTRAINT TRIGGER job_event AFTER UPDATE ON jobs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_state_event_required('state','job','job_id');

CREATE TRIGGER fulfillment_initial BEFORE INSERT ON fulfillment_runs FOR EACH ROW EXECUTE FUNCTION so_initial_state_guard('state','신규');

CREATE TRIGGER fulfillment_state BEFORE UPDATE ON fulfillment_runs FOR EACH ROW EXECUTE FUNCTION so_state_change_guard('state','fulfillment');

CREATE CONSTRAINT TRIGGER fulfillment_event AFTER UPDATE ON fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_state_event_required('state','fulfillment','fulfillment_id');

CREATE TRIGGER batch_initial BEFORE INSERT ON purchase_orders FOR EACH ROW EXECUTE FUNCTION so_initial_state_guard('state','차수열림');

CREATE TRIGGER batch_state BEFORE UPDATE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION so_state_change_guard('state','batch');

CREATE CONSTRAINT TRIGGER batch_event AFTER UPDATE ON purchase_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_state_event_required('state','batch','batch_id');

CREATE TRIGGER cancel_state BEFORE UPDATE ON claims FOR EACH ROW EXECUTE FUNCTION so_state_change_guard('cancel_state','cancel');

CREATE CONSTRAINT TRIGGER cancel_event AFTER UPDATE ON claims DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_state_event_required('cancel_state','cancel','claim_id');

CREATE TRIGGER return_state BEFORE UPDATE ON claims FOR EACH ROW EXECUTE FUNCTION so_state_change_guard('return_state','return');

CREATE CONSTRAINT TRIGGER return_event AFTER UPDATE ON claims DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_state_event_required('return_state','return','claim_id');

CREATE TRIGGER exception_initial BEFORE INSERT ON exceptions FOR EACH ROW EXECUTE FUNCTION so_initial_state_guard('state','열림');

CREATE TRIGGER exception_state BEFORE UPDATE ON exceptions FOR EACH ROW EXECUTE FUNCTION so_state_change_guard('state','exception');

CREATE CONSTRAINT TRIGGER exception_event AFTER UPDATE ON exceptions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_state_event_required('state','exception','exception_id');

CREATE TRIGGER intake_initial BEFORE INSERT ON intakes FOR EACH ROW EXECUTE FUNCTION so_initial_state_guard('state','접수됨');

CREATE TRIGGER intake_state BEFORE UPDATE ON intakes FOR EACH ROW EXECUTE FUNCTION so_state_change_guard('state','intake');

CREATE CONSTRAINT TRIGGER intake_event AFTER UPDATE ON intakes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_state_event_required('state','intake','intake_id');

CREATE TRIGGER listing_initial BEFORE INSERT ON sales_listings FOR EACH ROW EXECUTE FUNCTION so_initial_state_guard('mapping_state','발견됨');

CREATE TRIGGER listing_state BEFORE UPDATE ON sales_listings FOR EACH ROW EXECUTE FUNCTION so_state_change_guard('mapping_state','listing');

CREATE CONSTRAINT TRIGGER listing_event AFTER UPDATE ON sales_listings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_state_event_required('mapping_state','listing','listing_id');

CREATE TRIGGER ai_task_initial BEFORE INSERT ON ai_tasks FOR EACH ROW EXECUTE FUNCTION so_initial_state_guard('state','대기');

CREATE TRIGGER ai_task_state BEFORE UPDATE ON ai_tasks FOR EACH ROW EXECUTE FUNCTION so_state_change_guard('state','ai_task');

CREATE CONSTRAINT TRIGGER ai_task_event AFTER UPDATE ON ai_tasks DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_state_event_required('state','ai_task','ai_task_id');

CREATE TRIGGER device_initial BEFORE INSERT ON runner_devices FOR EACH ROW EXECUTE FUNCTION so_initial_state_guard('state','연결됨');

CREATE TRIGGER device_state BEFORE UPDATE ON runner_devices FOR EACH ROW EXECUTE FUNCTION so_state_change_guard('state','device');

CREATE CONSTRAINT TRIGGER device_event AFTER UPDATE ON runner_devices DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_state_event_required('state','device','device_id');

CREATE TRIGGER registration_state BEFORE UPDATE ON runner_registrations FOR EACH ROW EXECUTE FUNCTION so_state_change_guard('state','registration');

CREATE TRIGGER registration_initial BEFORE INSERT ON runner_registrations FOR EACH ROW EXECUTE FUNCTION so_initial_state_guard('state','미등록');

CREATE TRIGGER cancel_initial BEFORE INSERT ON claims FOR EACH ROW WHEN(NEW.cancel_state IS NOT NULL) EXECUTE FUNCTION so_initial_state_guard('cancel_state','감지됨');

CREATE TRIGGER return_initial BEFORE INSERT ON claims FOR EACH ROW WHEN(NEW.return_state IS NOT NULL) EXECUTE FUNCTION so_initial_state_guard('return_state','접수감지');

CREATE CONSTRAINT TRIGGER registration_event AFTER UPDATE ON runner_registrations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_state_event_required('state','registration','registration_id');

CREATE TRIGGER ai_claims_snapshot BEFORE INSERT ON ai_claims FOR EACH ROW EXECUTE FUNCTION so_snapshot_guard();

CREATE TRIGGER runner_commands_snapshot BEFORE INSERT ON runner_commands FOR EACH ROW EXECUTE FUNCTION so_snapshot_guard();

CREATE TRIGGER job_attempts_snapshot BEFORE INSERT ON job_attempts FOR EACH ROW EXECUTE FUNCTION so_snapshot_guard();

CREATE TRIGGER human_checks_snapshot BEFORE INSERT ON human_checks FOR EACH ROW EXECUTE FUNCTION so_snapshot_guard();

CREATE TRIGGER job_write_permits_snapshot BEFORE INSERT ON job_write_permits FOR EACH ROW EXECUTE FUNCTION so_snapshot_guard();

CREATE CONSTRAINT TRIGGER channel_connections_relations AFTER INSERT OR UPDATE ON channel_connections DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_relational_guard();

CREATE CONSTRAINT TRIGGER tracking_reservations_relations AFTER INSERT OR UPDATE ON tracking_reservations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_relational_guard();

CREATE CONSTRAINT TRIGGER exceptions_relations AFTER INSERT OR UPDATE ON exceptions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_relational_guard();

CREATE CONSTRAINT TRIGGER supplier_replies_relations AFTER INSERT OR UPDATE ON supplier_replies DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_relational_guard();

CREATE CONSTRAINT TRIGGER share_attempts_relations AFTER INSERT OR UPDATE ON share_attempts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_relational_guard();

CREATE CONSTRAINT TRIGGER order_form_lines_relations AFTER INSERT OR UPDATE ON order_form_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_relational_guard();

CREATE CONSTRAINT TRIGGER notification_deliveries_relations AFTER INSERT OR UPDATE ON notification_deliveries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_relational_guard();

CREATE CONSTRAINT TRIGGER intakes_relations AFTER INSERT OR UPDATE ON intakes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_relational_guard();

CREATE CONSTRAINT TRIGGER suppliers_relations AFTER INSERT OR UPDATE ON suppliers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_relational_guard();

CREATE CONSTRAINT TRIGGER intake_batches_relations AFTER INSERT OR UPDATE ON intake_batches DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_relational_guard();

CREATE CONSTRAINT TRIGGER job_attempt_events_relations AFTER INSERT OR UPDATE ON job_attempt_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_relational_guard();

CREATE CONSTRAINT TRIGGER human_checks_relations AFTER INSERT OR UPDATE ON human_checks DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_relational_guard();

CREATE CONSTRAINT TRIGGER account_leases_relations AFTER INSERT OR UPDATE ON account_leases DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_relational_guard();

CREATE TRIGGER state_events_immutable BEFORE UPDATE OR DELETE ON state_events FOR EACH ROW EXECUTE FUNCTION so_immutable_guard();

CREATE TRIGGER user_consent_events_immutable BEFORE UPDATE OR DELETE ON user_consent_events FOR EACH ROW EXECUTE FUNCTION so_immutable_guard();

CREATE TRIGGER option_cost_versions_immutable BEFORE UPDATE OR DELETE ON option_cost_versions FOR EACH ROW EXECUTE FUNCTION so_immutable_guard();

CREATE TRIGGER job_attempts_immutable BEFORE UPDATE OR DELETE ON job_attempts FOR EACH ROW EXECUTE FUNCTION so_immutable_guard();

CREATE TRIGGER job_write_permits_immutable BEFORE UPDATE OR DELETE ON job_write_permits FOR EACH ROW EXECUTE FUNCTION so_immutable_guard();

CREATE TRIGGER ai_submissions_immutable BEFORE UPDATE OR DELETE ON ai_submissions FOR EACH ROW EXECUTE FUNCTION so_immutable_guard();

CREATE TRIGGER supplier_replies_immutable BEFORE UPDATE OR DELETE ON supplier_replies FOR EACH ROW EXECUTE FUNCTION so_immutable_guard();

CREATE TRIGGER job_attempt_events_immutable BEFORE UPDATE OR DELETE ON job_attempt_events FOR EACH ROW EXECUTE FUNCTION so_immutable_guard();

CREATE TRIGGER ai_claims_immutable_snapshot BEFORE UPDATE ON ai_claims FOR EACH ROW EXECUTE FUNCTION so_snapshot_immutable();

CREATE TRIGGER jobs_immutable_snapshot BEFORE UPDATE ON jobs FOR EACH ROW EXECUTE FUNCTION so_snapshot_immutable();

CREATE TRIGGER browser_budget_windows_immutable_snapshot BEFORE UPDATE ON browser_budget_windows FOR EACH ROW EXECUTE FUNCTION so_snapshot_immutable();

CREATE TRIGGER platform_control_immutable_snapshot BEFORE UPDATE ON platform_control FOR EACH ROW EXECUTE FUNCTION so_snapshot_immutable();

CREATE TRIGGER purchase_orders_immutable_snapshot BEFORE UPDATE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION so_snapshot_immutable();

CREATE TRIGGER mapping_rules_immutable_snapshot BEFORE UPDATE ON mapping_rules FOR EACH ROW EXECUTE FUNCTION so_snapshot_immutable();

CREATE TRIGGER shipments_immutable_snapshot BEFORE UPDATE ON shipments FOR EACH ROW EXECUTE FUNCTION so_snapshot_immutable();

ALTER TABLE users ENABLE ROW LEVEL SECURITY;

ALTER TABLE users FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON users TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY user_scope ON users TO sellerorder_auth USING(id=so_user_id()) WITH CHECK(id=so_user_id());

REVOKE ALL ON users FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON users TO sellerorder_auth;

ALTER TABLE sellers ENABLE ROW LEVEL SECURITY;

ALTER TABLE sellers FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON sellers TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY seller_scope ON sellers TO sellerorder_app USING(id=so_seller_id());

CREATE POLICY seller_user_scope ON sellers TO sellerorder_auth USING(owner_user_id=so_user_id()) WITH CHECK(owner_user_id=so_user_id());

REVOKE ALL ON sellers FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON sellers TO sellerorder_auth;

ALTER TABLE user_consent_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE user_consent_events FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON user_consent_events TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY user_scope ON user_consent_events TO sellerorder_auth USING(user_id=so_user_id()) WITH CHECK(user_id=so_user_id());

REVOKE ALL ON user_consent_events FROM PUBLIC;

GRANT SELECT,INSERT ON user_consent_events TO sellerorder_auth;

ALTER TABLE seller_sessions ENABLE ROW LEVEL SECURITY;

ALTER TABLE seller_sessions FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON seller_sessions TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY user_scope ON seller_sessions TO sellerorder_auth USING(user_id=so_user_id()) WITH CHECK(user_id=so_user_id());

REVOKE ALL ON seller_sessions FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON seller_sessions TO sellerorder_auth;

ALTER TABLE signup_command_receipts ENABLE ROW LEVEL SECURITY;

ALTER TABLE signup_command_receipts FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON signup_command_receipts TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY user_scope ON signup_command_receipts TO sellerorder_auth USING(user_id=so_user_id()) WITH CHECK(user_id=so_user_id());

REVOKE ALL ON signup_command_receipts FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON signup_command_receipts TO sellerorder_auth;

ALTER TABLE oidc_login_transactions ENABLE ROW LEVEL SECURITY;

ALTER TABLE oidc_login_transactions FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON oidc_login_transactions TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY transaction_scope ON oidc_login_transactions TO sellerorder_auth USING(state_hash=nullif(current_setting('app.oidc_state_hash',true),'') AND login_cookie_hash=nullif(current_setting('app.oidc_cookie_hash',true),'')) WITH CHECK(state_hash=nullif(current_setting('app.oidc_state_hash',true),'') AND login_cookie_hash=nullif(current_setting('app.oidc_cookie_hash',true),''));

REVOKE ALL ON oidc_login_transactions FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON oidc_login_transactions TO sellerorder_auth;

ALTER TABLE kakao_connections ENABLE ROW LEVEL SECURITY;

ALTER TABLE kakao_connections FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON kakao_connections TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY user_scope ON kakao_connections TO sellerorder_auth USING(user_id=so_user_id()) WITH CHECK(user_id=so_user_id());

REVOKE ALL ON kakao_connections FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON kakao_connections TO sellerorder_auth;

ALTER TABLE account_closure_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE account_closure_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON account_closure_requests TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY user_scope ON account_closure_requests TO sellerorder_auth USING(user_id=so_user_id()) WITH CHECK(user_id=so_user_id());

REVOKE ALL ON account_closure_requests FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON account_closure_requests TO sellerorder_auth;

ALTER TABLE account_closure_attempts ENABLE ROW LEVEL SECURITY;

ALTER TABLE account_closure_attempts FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON account_closure_attempts TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY user_scope ON account_closure_attempts TO sellerorder_auth USING(user_id=so_user_id()) WITH CHECK(user_id=so_user_id());

REVOKE ALL ON account_closure_attempts FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON account_closure_attempts TO sellerorder_auth;

ALTER TABLE kakao_unlink_inbox ENABLE ROW LEVEL SECURITY;

ALTER TABLE kakao_unlink_inbox FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON kakao_unlink_inbox TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY user_scope ON kakao_unlink_inbox TO sellerorder_auth USING(user_id=so_user_id()) WITH CHECK(user_id=so_user_id());

REVOKE ALL ON kakao_unlink_inbox FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON kakao_unlink_inbox TO sellerorder_auth;

ALTER TABLE platform_control ENABLE ROW LEVEL SECURITY;

ALTER TABLE platform_control FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON platform_control TO sellerorder_owner USING(true) WITH CHECK(true);

REVOKE ALL ON platform_control FROM PUBLIC;

ALTER TABLE sales_sources ENABLE ROW LEVEL SECURITY;

ALTER TABLE sales_sources FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON sales_sources TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON sales_sources TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON sales_sources FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON sales_sources TO sellerorder_app;

ALTER TABLE channel_connections ENABLE ROW LEVEL SECURITY;

ALTER TABLE channel_connections FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON channel_connections TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON channel_connections TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON channel_connections FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON channel_connections TO sellerorder_app;

ALTER TABLE connection_operations ENABLE ROW LEVEL SECURITY;

ALTER TABLE connection_operations FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON connection_operations TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON connection_operations TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON connection_operations FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON connection_operations TO sellerorder_app;

ALTER TABLE credential_secrets ENABLE ROW LEVEL SECURITY;

ALTER TABLE credential_secrets FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON credential_secrets TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON credential_secrets TO sellerorder_connector USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON credential_secrets FROM PUBLIC;

ALTER TABLE runner_registrations ENABLE ROW LEVEL SECURITY;

ALTER TABLE runner_registrations FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON runner_registrations TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON runner_registrations TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON runner_registrations FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON runner_registrations TO sellerorder_app;

ALTER TABLE runner_devices ENABLE ROW LEVEL SECURITY;

ALTER TABLE runner_devices FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON runner_devices TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON runner_devices TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON runner_devices FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON runner_devices TO sellerorder_app;

ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;

ALTER TABLE suppliers FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON suppliers TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON suppliers TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON suppliers FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON suppliers TO sellerorder_app;

ALTER TABLE supplier_connections ENABLE ROW LEVEL SECURITY;

ALTER TABLE supplier_connections FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON supplier_connections TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON supplier_connections TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON supplier_connections FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON supplier_connections TO sellerorder_app;

ALTER TABLE products ENABLE ROW LEVEL SECURITY;

ALTER TABLE products FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON products TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON products TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON products FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON products TO sellerorder_app;

ALTER TABLE sale_options ENABLE ROW LEVEL SECURITY;

ALTER TABLE sale_options FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON sale_options TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON sale_options TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON sale_options FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON sale_options TO sellerorder_app;

ALTER TABLE skus ENABLE ROW LEVEL SECURITY;

ALTER TABLE skus FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON skus TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON skus TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON skus FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON skus TO sellerorder_app;

ALTER TABLE option_components ENABLE ROW LEVEL SECURITY;

ALTER TABLE option_components FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON option_components TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON option_components TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON option_components FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON option_components TO sellerorder_app;

ALTER TABLE sales_listings ENABLE ROW LEVEL SECURITY;

ALTER TABLE sales_listings FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON sales_listings TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON sales_listings TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON sales_listings FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON sales_listings TO sellerorder_app;

ALTER TABLE mapping_rules ENABLE ROW LEVEL SECURITY;

ALTER TABLE mapping_rules FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON mapping_rules TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON mapping_rules TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON mapping_rules FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON mapping_rules TO sellerorder_app;

ALTER TABLE mapping_proposals ENABLE ROW LEVEL SECURITY;

ALTER TABLE mapping_proposals FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON mapping_proposals TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON mapping_proposals TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON mapping_proposals FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON mapping_proposals TO sellerorder_app;

ALTER TABLE option_cost_versions ENABLE ROW LEVEL SECURITY;

ALTER TABLE option_cost_versions FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON option_cost_versions TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON option_cost_versions TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON option_cost_versions FROM PUBLIC;

GRANT SELECT,INSERT ON option_cost_versions TO sellerorder_app;

ALTER TABLE product_schedules ENABLE ROW LEVEL SECURITY;

ALTER TABLE product_schedules FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON product_schedules TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON product_schedules TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON product_schedules FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON product_schedules TO sellerorder_app;

ALTER TABLE schedule_slots ENABLE ROW LEVEL SECURITY;

ALTER TABLE schedule_slots FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON schedule_slots TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON schedule_slots TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON schedule_slots FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON schedule_slots TO sellerorder_app;

ALTER TABLE schedule_occurrences ENABLE ROW LEVEL SECURITY;

ALTER TABLE schedule_occurrences FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON schedule_occurrences TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON schedule_occurrences TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON schedule_occurrences FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON schedule_occurrences TO sellerorder_app;

ALTER TABLE execution_scopes ENABLE ROW LEVEL SECURITY;

ALTER TABLE execution_scopes FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON execution_scopes TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON execution_scopes TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON execution_scopes FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON execution_scopes TO sellerorder_app;

ALTER TABLE execution_windows ENABLE ROW LEVEL SECURITY;

ALTER TABLE execution_windows FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON execution_windows TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON execution_windows TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON execution_windows FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON execution_windows TO sellerorder_app;

ALTER TABLE browser_budget_windows ENABLE ROW LEVEL SECURITY;

ALTER TABLE browser_budget_windows FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON browser_budget_windows TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON browser_budget_windows TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON browser_budget_windows FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON browser_budget_windows TO sellerorder_app;

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;

ALTER TABLE orders FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON orders TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON orders TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON orders FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON orders TO sellerorder_app;

ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE order_items FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON order_items TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON order_items TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON order_items FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON order_items TO sellerorder_app;

ALTER TABLE order_recipients ENABLE ROW LEVEL SECURITY;

ALTER TABLE order_recipients FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON order_recipients TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON order_recipients TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON order_recipients FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON order_recipients TO sellerorder_app;

ALTER TABLE fulfillment_runs ENABLE ROW LEVEL SECURITY;

ALTER TABLE fulfillment_runs FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON fulfillment_runs TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON fulfillment_runs TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON fulfillment_runs FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON fulfillment_runs TO sellerorder_app;

ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;

ALTER TABLE purchase_orders FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON purchase_orders TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON purchase_orders TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON purchase_orders FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON purchase_orders TO sellerorder_app;

ALTER TABLE po_lines ENABLE ROW LEVEL SECURITY;

ALTER TABLE po_lines FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON po_lines TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON po_lines TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON po_lines FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON po_lines TO sellerorder_app;

ALTER TABLE po_assignments ENABLE ROW LEVEL SECURITY;

ALTER TABLE po_assignments FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON po_assignments TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON po_assignments TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON po_assignments FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON po_assignments TO sellerorder_app;

ALTER TABLE po_exclusions ENABLE ROW LEVEL SECURITY;

ALTER TABLE po_exclusions FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON po_exclusions TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON po_exclusions TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON po_exclusions FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON po_exclusions TO sellerorder_app;

ALTER TABLE shipments ENABLE ROW LEVEL SECURITY;

ALTER TABLE shipments FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON shipments TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON shipments TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON shipments FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON shipments TO sellerorder_app;

ALTER TABLE tracking_reservations ENABLE ROW LEVEL SECURITY;

ALTER TABLE tracking_reservations FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON tracking_reservations TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON tracking_reservations TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON tracking_reservations FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON tracking_reservations TO sellerorder_app;

ALTER TABLE claims ENABLE ROW LEVEL SECURITY;

ALTER TABLE claims FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON claims TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON claims TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON claims FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON claims TO sellerorder_app;

ALTER TABLE supplier_replies ENABLE ROW LEVEL SECURITY;

ALTER TABLE supplier_replies FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON supplier_replies TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON supplier_replies TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON supplier_replies FROM PUBLIC;

GRANT SELECT,INSERT ON supplier_replies TO sellerorder_app;

ALTER TABLE delivery_attempts ENABLE ROW LEVEL SECURITY;

ALTER TABLE delivery_attempts FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON delivery_attempts TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON delivery_attempts TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON delivery_attempts FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON delivery_attempts TO sellerorder_app;

ALTER TABLE portal_grants ENABLE ROW LEVEL SECURITY;

ALTER TABLE portal_grants FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON portal_grants TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON portal_grants TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON portal_grants FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON portal_grants TO sellerorder_app;

ALTER TABLE intakes ENABLE ROW LEVEL SECURITY;

ALTER TABLE intakes FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON intakes TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON intakes TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON intakes FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON intakes TO sellerorder_app;

ALTER TABLE intake_lines ENABLE ROW LEVEL SECURITY;

ALTER TABLE intake_lines FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON intake_lines TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON intake_lines TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON intake_lines FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON intake_lines TO sellerorder_app;

ALTER TABLE intake_batches ENABLE ROW LEVEL SECURITY;

ALTER TABLE intake_batches FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON intake_batches TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON intake_batches TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON intake_batches FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON intake_batches TO sellerorder_app;

ALTER TABLE ai_tasks ENABLE ROW LEVEL SECURITY;

ALTER TABLE ai_tasks FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON ai_tasks TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON ai_tasks TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON ai_tasks FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON ai_tasks TO sellerorder_app;

ALTER TABLE ai_claims ENABLE ROW LEVEL SECURITY;

ALTER TABLE ai_claims FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON ai_claims TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON ai_claims TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON ai_claims FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON ai_claims TO sellerorder_app;

ALTER TABLE ai_submissions ENABLE ROW LEVEL SECURITY;

ALTER TABLE ai_submissions FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON ai_submissions TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON ai_submissions TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON ai_submissions FROM PUBLIC;

GRANT SELECT,INSERT ON ai_submissions TO sellerorder_app;

ALTER TABLE exceptions ENABLE ROW LEVEL SECURITY;

ALTER TABLE exceptions FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON exceptions TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON exceptions TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON exceptions FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON exceptions TO sellerorder_app;

ALTER TABLE exception_targets ENABLE ROW LEVEL SECURITY;

ALTER TABLE exception_targets FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON exception_targets TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON exception_targets TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON exception_targets FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON exception_targets TO sellerorder_app;

ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;

ALTER TABLE jobs FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON jobs TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON jobs TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON jobs FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON jobs TO sellerorder_app;

ALTER TABLE job_targets ENABLE ROW LEVEL SECURITY;

ALTER TABLE job_targets FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON job_targets TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON job_targets TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON job_targets FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON job_targets TO sellerorder_app;

ALTER TABLE account_leases ENABLE ROW LEVEL SECURITY;

ALTER TABLE account_leases FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON account_leases TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON account_leases TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON account_leases FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON account_leases TO sellerorder_app;

ALTER TABLE job_attempts ENABLE ROW LEVEL SECURITY;

ALTER TABLE job_attempts FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON job_attempts TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON job_attempts TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON job_attempts FROM PUBLIC;

GRANT SELECT,INSERT ON job_attempts TO sellerorder_app;

ALTER TABLE job_attempt_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE job_attempt_events FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON job_attempt_events TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON job_attempt_events TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON job_attempt_events FROM PUBLIC;

GRANT SELECT,INSERT ON job_attempt_events TO sellerorder_app;

ALTER TABLE collection_checkpoints ENABLE ROW LEVEL SECURITY;

ALTER TABLE collection_checkpoints FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON collection_checkpoints TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON collection_checkpoints TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON collection_checkpoints FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON collection_checkpoints TO sellerorder_app;

ALTER TABLE command_receipts ENABLE ROW LEVEL SECURITY;

ALTER TABLE command_receipts FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON command_receipts TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON command_receipts TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON command_receipts FROM PUBLIC;

ALTER TABLE state_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE state_events FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON state_events TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON state_events TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON state_events FROM PUBLIC;

GRANT SELECT,INSERT ON state_events TO sellerorder_app;

ALTER TABLE outbox_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE outbox_events FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON outbox_events TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON outbox_events TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON outbox_events FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON outbox_events TO sellerorder_app;

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

ALTER TABLE notifications FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON notifications TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON notifications TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON notifications FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON notifications TO sellerorder_app;

ALTER TABLE notification_deliveries ENABLE ROW LEVEL SECURITY;

ALTER TABLE notification_deliveries FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON notification_deliveries TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON notification_deliveries TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON notification_deliveries FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON notification_deliveries TO sellerorder_app;

ALTER TABLE image_assets ENABLE ROW LEVEL SECURITY;

ALTER TABLE image_assets FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON image_assets TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON image_assets TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON image_assets FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON image_assets TO sellerorder_app;

ALTER TABLE file_assets ENABLE ROW LEVEL SECURITY;

ALTER TABLE file_assets FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON file_assets TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON file_assets TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON file_assets FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON file_assets TO sellerorder_app;

ALTER TABLE asset_order_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE asset_order_items FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON asset_order_items TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON asset_order_items TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON asset_order_items FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON asset_order_items TO sellerorder_app;

ALTER TABLE job_write_permits ENABLE ROW LEVEL SECURITY;

ALTER TABLE job_write_permits FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON job_write_permits TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON job_write_permits TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON job_write_permits FROM PUBLIC;

GRANT SELECT,INSERT ON job_write_permits TO sellerorder_app;

ALTER TABLE runner_commands ENABLE ROW LEVEL SECURITY;

ALTER TABLE runner_commands FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON runner_commands TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON runner_commands TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON runner_commands FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON runner_commands TO sellerorder_app;

ALTER TABLE human_checks ENABLE ROW LEVEL SECURITY;

ALTER TABLE human_checks FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON human_checks TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON human_checks TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON human_checks FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON human_checks TO sellerorder_app;

ALTER TABLE share_attempts ENABLE ROW LEVEL SECURITY;

ALTER TABLE share_attempts FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON share_attempts TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON share_attempts TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON share_attempts FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON share_attempts TO sellerorder_app;

ALTER TABLE desktop_push_subscriptions ENABLE ROW LEVEL SECURITY;

ALTER TABLE desktop_push_subscriptions FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON desktop_push_subscriptions TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON desktop_push_subscriptions TO sellerorder_app,sellerorder_delivery USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON desktop_push_subscriptions FROM PUBLIC;

ALTER TABLE order_forms ENABLE ROW LEVEL SECURITY;

ALTER TABLE order_forms FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON order_forms TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON order_forms TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON order_forms FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON order_forms TO sellerorder_app;

ALTER TABLE order_form_lines ENABLE ROW LEVEL SECURITY;

ALTER TABLE order_form_lines FORCE ROW LEVEL SECURITY;

CREATE POLICY migration_owner ON order_form_lines TO sellerorder_owner USING(true) WITH CHECK(true);

CREATE POLICY tenant_scope ON order_form_lines TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON order_form_lines FROM PUBLIC;

GRANT SELECT,INSERT,UPDATE ON order_form_lines TO sellerorder_app;

GRANT USAGE ON SCHEMA public TO sellerorder_app,sellerorder_auth,sellerorder_connector,sellerorder_delivery,sellerorder_cleanup;

GRANT SELECT ON sellers TO sellerorder_app;

GRANT SELECT,UPDATE(status,response_ref,completed_at) ON command_receipts TO sellerorder_app;

GRANT SELECT,INSERT,UPDATE ON credential_secrets TO sellerorder_connector;

GRANT INSERT,UPDATE ON desktop_push_subscriptions TO sellerorder_app;

GRANT SELECT(id,seller_id,user_id,endpoint_hash,device_type,consented_at,created_at,updated_at,revoked_at,provider_invalidated_at) ON desktop_push_subscriptions TO sellerorder_app;

GRANT SELECT ON desktop_push_subscriptions TO sellerorder_delivery;

GRANT UPDATE(encrypted_endpoint,encrypted_p256dh,encrypted_auth,provider_invalidated_at,updated_at) ON desktop_push_subscriptions TO sellerorder_delivery;

GRANT SELECT ON order_recipients,file_assets,ai_tasks TO sellerorder_cleanup;

GRANT UPDATE(encrypted_name,encrypted_phone,encrypted_address,encrypted_postcode,encrypted_memo,phone_kind,privacy_state,masked_at,mask_due_at,restore_reapplied_at,updated_at) ON order_recipients TO sellerorder_cleanup;

GRANT UPDATE(object_key,local_temp_ref,deleted_at,delete_due_at,updated_at) ON file_assets TO sellerorder_cleanup;

GRANT UPDATE(state,version,redacted_input,candidate_snapshot,validated_proposal,updated_at) ON ai_tasks TO sellerorder_cleanup;

GRANT SELECT,INSERT ON state_events TO sellerorder_cleanup;

CREATE POLICY cleanup_recipients ON order_recipients TO sellerorder_cleanup USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

CREATE POLICY cleanup_assets ON file_assets TO sellerorder_cleanup USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

CREATE POLICY cleanup_ai ON ai_tasks TO sellerorder_cleanup USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

CREATE POLICY cleanup_events ON state_events TO sellerorder_cleanup USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

GRANT EXECUTE ON FUNCTION so_seller_id(),so_user_id(),so_transition_rules(),so_state_change_guard(),so_command_terminal_guard(),so_oidc_consume_guard() TO sellerorder_app,sellerorder_auth,sellerorder_connector,sellerorder_delivery,sellerorder_cleanup;

GRANT EXECUTE ON FUNCTION so_insert_command_receipt(text,uuid,text,uuid,text) TO sellerorder_app;

-- migrate:down

SET LOCAL ROLE sellerorder_owner;

SET LOCAL lock_timeout='5s';

-- down은 빈 격리 DB만 허용한다. 기존 데이터 복구는 backup/PITR·별도 승인 대상이다.
DO $$ DECLARE t record; nonempty boolean; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename<>'schema_migrations' LOOP
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I LIMIT 1)',t.tablename) INTO nonempty;
    IF nonempty THEN RAISE EXCEPTION '데이터 있는 DB의 down 금지: %',t.tablename; END IF;
  END LOOP;
END $$;

ALTER TABLE supplier_connections DROP CONSTRAINT fk_316;

ALTER TABLE channel_connections DROP CONSTRAINT fk_315;

ALTER TABLE order_forms DROP CONSTRAINT fk_314;

ALTER TABLE share_attempts DROP CONSTRAINT fk_313;

ALTER TABLE notifications DROP CONSTRAINT fk_312;

ALTER TABLE exceptions DROP CONSTRAINT fk_311;

ALTER TABLE ai_tasks DROP CONSTRAINT fk_310;

ALTER TABLE delivery_attempts DROP CONSTRAINT fk_309;

ALTER TABLE supplier_replies DROP CONSTRAINT fk_308;

ALTER TABLE shipments DROP CONSTRAINT fk_307;

ALTER TABLE po_exclusions DROP CONSTRAINT fk_306;

ALTER TABLE orders DROP CONSTRAINT fk_305;

ALTER TABLE option_cost_versions DROP CONSTRAINT fk_304;

ALTER TABLE mapping_rules DROP CONSTRAINT fk_303;

ALTER TABLE runner_registrations DROP CONSTRAINT fk_302;

ALTER TABLE order_forms DROP CONSTRAINT fk_301;

ALTER TABLE notifications DROP CONSTRAINT fk_300;

ALTER TABLE desktop_push_subscriptions DROP CONSTRAINT fk_299;

ALTER TABLE human_checks DROP CONSTRAINT fk_298;

ALTER TABLE job_write_permits DROP CONSTRAINT fk_297;

ALTER TABLE job_write_permits DROP CONSTRAINT fk_296;

ALTER TABLE ai_submissions DROP CONSTRAINT fk_295;

ALTER TABLE ai_tasks DROP CONSTRAINT fk_294;

ALTER TABLE delivery_attempts DROP CONSTRAINT fk_293;

ALTER TABLE delivery_attempts DROP CONSTRAINT fk_292;

ALTER TABLE tracking_reservations DROP CONSTRAINT fk_291;

ALTER TABLE claims DROP CONSTRAINT fk_290;

ALTER TABLE claims DROP CONSTRAINT fk_289;

ALTER TABLE portal_grants DROP CONSTRAINT fk_288;

ALTER TABLE portal_grants DROP CONSTRAINT fk_287;

ALTER TABLE supplier_replies DROP CONSTRAINT fk_286;

ALTER TABLE supplier_replies DROP CONSTRAINT fk_285;

ALTER TABLE po_assignments DROP CONSTRAINT fk_284;

ALTER TABLE po_assignments DROP CONSTRAINT fk_283;

ALTER TABLE po_lines DROP CONSTRAINT fk_282;

ALTER TABLE po_lines DROP CONSTRAINT fk_281;

ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_280;

ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_279;

ALTER TABLE order_items DROP CONSTRAINT fk_278;

ALTER TABLE order_items DROP CONSTRAINT fk_277;

ALTER TABLE order_items DROP CONSTRAINT fk_276;

ALTER TABLE order_items DROP CONSTRAINT fk_275;

ALTER TABLE orders DROP CONSTRAINT fk_274;

ALTER TABLE mapping_rules DROP CONSTRAINT fk_273;

ALTER TABLE schedule_occurrences DROP CONSTRAINT fk_272;

ALTER TABLE sale_options DROP CONSTRAINT fk_271;

ALTER TABLE products DROP CONSTRAINT fk_270;

ALTER TABLE kakao_unlink_inbox DROP CONSTRAINT fk_269;

ALTER TABLE kakao_unlink_inbox DROP CONSTRAINT fk_268;

ALTER TABLE kakao_unlink_inbox DROP CONSTRAINT fk_267;

ALTER TABLE account_closure_attempts DROP CONSTRAINT fk_266;

ALTER TABLE account_closure_requests DROP CONSTRAINT fk_265;

ALTER TABLE account_closure_requests DROP CONSTRAINT fk_264;

ALTER TABLE account_closure_requests DROP CONSTRAINT fk_263;

ALTER TABLE oidc_login_transactions DROP CONSTRAINT fk_262;

ALTER TABLE oidc_login_transactions DROP CONSTRAINT fk_261;

ALTER TABLE user_consent_events DROP CONSTRAINT fk_260;

ALTER TABLE signup_command_receipts DROP CONSTRAINT fk_259;

ALTER TABLE signup_command_receipts DROP CONSTRAINT fk_258;

ALTER TABLE signup_command_receipts DROP CONSTRAINT fk_257;

ALTER TABLE seller_sessions DROP CONSTRAINT fk_256;

ALTER TABLE seller_sessions DROP CONSTRAINT fk_255;

ALTER TABLE seller_sessions DROP CONSTRAINT fk_254;

ALTER TABLE seller_sessions DROP CONSTRAINT fk_253;

ALTER TABLE users DROP CONSTRAINT fk_252;

ALTER TABLE order_form_lines DROP CONSTRAINT fk_251;

ALTER TABLE order_form_lines DROP CONSTRAINT fk_250;

ALTER TABLE order_form_lines DROP CONSTRAINT fk_249;

ALTER TABLE order_form_lines DROP CONSTRAINT fk_248;

ALTER TABLE order_forms DROP CONSTRAINT fk_247;

ALTER TABLE order_forms DROP CONSTRAINT fk_246;

ALTER TABLE desktop_push_subscriptions DROP CONSTRAINT fk_245;

ALTER TABLE desktop_push_subscriptions DROP CONSTRAINT fk_244;

ALTER TABLE share_attempts DROP CONSTRAINT fk_243;

ALTER TABLE share_attempts DROP CONSTRAINT fk_242;

ALTER TABLE share_attempts DROP CONSTRAINT fk_241;

ALTER TABLE share_attempts DROP CONSTRAINT fk_240;

ALTER TABLE share_attempts DROP CONSTRAINT fk_239;

ALTER TABLE share_attempts DROP CONSTRAINT fk_238;

ALTER TABLE human_checks DROP CONSTRAINT fk_237;

ALTER TABLE human_checks DROP CONSTRAINT fk_236;

ALTER TABLE human_checks DROP CONSTRAINT fk_235;

ALTER TABLE human_checks DROP CONSTRAINT fk_234;

ALTER TABLE human_checks DROP CONSTRAINT fk_233;

ALTER TABLE human_checks DROP CONSTRAINT fk_232;

ALTER TABLE human_checks DROP CONSTRAINT fk_231;

ALTER TABLE runner_commands DROP CONSTRAINT fk_230;

ALTER TABLE runner_commands DROP CONSTRAINT fk_229;

ALTER TABLE runner_commands DROP CONSTRAINT fk_228;

ALTER TABLE runner_commands DROP CONSTRAINT fk_227;

ALTER TABLE runner_commands DROP CONSTRAINT fk_226;

ALTER TABLE runner_commands DROP CONSTRAINT fk_225;

ALTER TABLE runner_commands DROP CONSTRAINT fk_224;

ALTER TABLE job_write_permits DROP CONSTRAINT fk_223;

ALTER TABLE job_write_permits DROP CONSTRAINT fk_222;

ALTER TABLE job_write_permits DROP CONSTRAINT fk_221;

ALTER TABLE job_write_permits DROP CONSTRAINT fk_220;

ALTER TABLE job_write_permits DROP CONSTRAINT fk_219;

ALTER TABLE job_write_permits DROP CONSTRAINT fk_218;

ALTER TABLE asset_order_items DROP CONSTRAINT fk_217;

ALTER TABLE asset_order_items DROP CONSTRAINT fk_216;

ALTER TABLE asset_order_items DROP CONSTRAINT fk_215;

ALTER TABLE file_assets DROP CONSTRAINT fk_214;

ALTER TABLE image_assets DROP CONSTRAINT fk_213;

ALTER TABLE image_assets DROP CONSTRAINT fk_212;

ALTER TABLE notification_deliveries DROP CONSTRAINT fk_211;

ALTER TABLE notification_deliveries DROP CONSTRAINT fk_210;

ALTER TABLE notification_deliveries DROP CONSTRAINT fk_209;

ALTER TABLE notification_deliveries DROP CONSTRAINT fk_208;

ALTER TABLE notifications DROP CONSTRAINT fk_207;

ALTER TABLE notifications DROP CONSTRAINT fk_206;

ALTER TABLE notifications DROP CONSTRAINT fk_205;

ALTER TABLE notifications DROP CONSTRAINT fk_204;

ALTER TABLE notifications DROP CONSTRAINT fk_203;

ALTER TABLE notifications DROP CONSTRAINT fk_202;

ALTER TABLE outbox_events DROP CONSTRAINT fk_201;

ALTER TABLE outbox_events DROP CONSTRAINT fk_200;

ALTER TABLE state_events DROP CONSTRAINT fk_199;

ALTER TABLE state_events DROP CONSTRAINT fk_198;

ALTER TABLE state_events DROP CONSTRAINT fk_197;

ALTER TABLE state_events DROP CONSTRAINT fk_196;

ALTER TABLE state_events DROP CONSTRAINT fk_195;

ALTER TABLE state_events DROP CONSTRAINT fk_194;

ALTER TABLE state_events DROP CONSTRAINT fk_193;

ALTER TABLE state_events DROP CONSTRAINT fk_192;

ALTER TABLE state_events DROP CONSTRAINT fk_191;

ALTER TABLE state_events DROP CONSTRAINT fk_190;

ALTER TABLE state_events DROP CONSTRAINT fk_189;

ALTER TABLE state_events DROP CONSTRAINT fk_188;

ALTER TABLE state_events DROP CONSTRAINT fk_187;

ALTER TABLE command_receipts DROP CONSTRAINT fk_186;

ALTER TABLE collection_checkpoints DROP CONSTRAINT fk_185;

ALTER TABLE collection_checkpoints DROP CONSTRAINT fk_184;

ALTER TABLE job_attempt_events DROP CONSTRAINT fk_183;

ALTER TABLE job_attempt_events DROP CONSTRAINT fk_182;

ALTER TABLE job_attempt_events DROP CONSTRAINT fk_181;

ALTER TABLE job_attempts DROP CONSTRAINT fk_180;

ALTER TABLE job_attempts DROP CONSTRAINT fk_179;

ALTER TABLE job_attempts DROP CONSTRAINT fk_178;

ALTER TABLE job_attempts DROP CONSTRAINT fk_177;

ALTER TABLE account_leases DROP CONSTRAINT fk_176;

ALTER TABLE account_leases DROP CONSTRAINT fk_175;

ALTER TABLE account_leases DROP CONSTRAINT fk_174;

ALTER TABLE account_leases DROP CONSTRAINT fk_173;

ALTER TABLE job_targets DROP CONSTRAINT fk_172;

ALTER TABLE job_targets DROP CONSTRAINT fk_171;

ALTER TABLE job_targets DROP CONSTRAINT fk_170;

ALTER TABLE job_targets DROP CONSTRAINT fk_169;

ALTER TABLE job_targets DROP CONSTRAINT fk_168;

ALTER TABLE jobs DROP CONSTRAINT fk_167;

ALTER TABLE jobs DROP CONSTRAINT fk_166;

ALTER TABLE jobs DROP CONSTRAINT fk_165;

ALTER TABLE jobs DROP CONSTRAINT fk_164;

ALTER TABLE exception_targets DROP CONSTRAINT fk_163;

ALTER TABLE exception_targets DROP CONSTRAINT fk_162;

ALTER TABLE exception_targets DROP CONSTRAINT fk_161;

ALTER TABLE exception_targets DROP CONSTRAINT fk_160;

ALTER TABLE exception_targets DROP CONSTRAINT fk_159;

ALTER TABLE exceptions DROP CONSTRAINT fk_158;

ALTER TABLE exceptions DROP CONSTRAINT fk_157;

ALTER TABLE ai_submissions DROP CONSTRAINT fk_156;

ALTER TABLE ai_submissions DROP CONSTRAINT fk_155;

ALTER TABLE ai_submissions DROP CONSTRAINT fk_154;

ALTER TABLE ai_submissions DROP CONSTRAINT fk_153;

ALTER TABLE ai_claims DROP CONSTRAINT fk_152;

ALTER TABLE ai_claims DROP CONSTRAINT fk_151;

ALTER TABLE ai_claims DROP CONSTRAINT fk_150;

ALTER TABLE ai_tasks DROP CONSTRAINT fk_149;

ALTER TABLE ai_tasks DROP CONSTRAINT fk_148;

ALTER TABLE ai_tasks DROP CONSTRAINT fk_147;

ALTER TABLE ai_tasks DROP CONSTRAINT fk_146;

ALTER TABLE ai_tasks DROP CONSTRAINT fk_145;

ALTER TABLE ai_tasks DROP CONSTRAINT fk_144;

ALTER TABLE intake_batches DROP CONSTRAINT fk_143;

ALTER TABLE intake_batches DROP CONSTRAINT fk_142;

ALTER TABLE intake_lines DROP CONSTRAINT fk_141;

ALTER TABLE intake_lines DROP CONSTRAINT fk_140;

ALTER TABLE intake_lines DROP CONSTRAINT fk_139;

ALTER TABLE intake_lines DROP CONSTRAINT fk_138;

ALTER TABLE intakes DROP CONSTRAINT fk_137;

ALTER TABLE intakes DROP CONSTRAINT fk_136;

ALTER TABLE intakes DROP CONSTRAINT fk_135;

ALTER TABLE intakes DROP CONSTRAINT fk_134;

ALTER TABLE intakes DROP CONSTRAINT fk_133;

ALTER TABLE intakes DROP CONSTRAINT fk_132;

ALTER TABLE portal_grants DROP CONSTRAINT fk_131;

ALTER TABLE portal_grants DROP CONSTRAINT fk_130;

ALTER TABLE portal_grants DROP CONSTRAINT fk_129;

ALTER TABLE portal_grants DROP CONSTRAINT fk_128;

ALTER TABLE portal_grants DROP CONSTRAINT fk_127;

ALTER TABLE delivery_attempts DROP CONSTRAINT fk_126;

ALTER TABLE delivery_attempts DROP CONSTRAINT fk_125;

ALTER TABLE delivery_attempts DROP CONSTRAINT fk_124;

ALTER TABLE delivery_attempts DROP CONSTRAINT fk_123;

ALTER TABLE delivery_attempts DROP CONSTRAINT fk_122;

ALTER TABLE supplier_replies DROP CONSTRAINT fk_121;

ALTER TABLE supplier_replies DROP CONSTRAINT fk_120;

ALTER TABLE supplier_replies DROP CONSTRAINT fk_119;

ALTER TABLE supplier_replies DROP CONSTRAINT fk_118;

ALTER TABLE supplier_replies DROP CONSTRAINT fk_117;

ALTER TABLE supplier_replies DROP CONSTRAINT fk_116;

ALTER TABLE supplier_replies DROP CONSTRAINT fk_115;

ALTER TABLE supplier_replies DROP CONSTRAINT fk_114;

ALTER TABLE supplier_replies DROP CONSTRAINT fk_113;

ALTER TABLE supplier_replies DROP CONSTRAINT fk_112;

ALTER TABLE claims DROP CONSTRAINT fk_111;

ALTER TABLE claims DROP CONSTRAINT fk_110;

ALTER TABLE claims DROP CONSTRAINT fk_109;

ALTER TABLE claims DROP CONSTRAINT fk_108;

ALTER TABLE claims DROP CONSTRAINT fk_107;

ALTER TABLE tracking_reservations DROP CONSTRAINT fk_106;

ALTER TABLE tracking_reservations DROP CONSTRAINT fk_105;

ALTER TABLE tracking_reservations DROP CONSTRAINT fk_104;

ALTER TABLE shipments DROP CONSTRAINT fk_103;

ALTER TABLE shipments DROP CONSTRAINT fk_102;

ALTER TABLE shipments DROP CONSTRAINT fk_101;

ALTER TABLE po_exclusions DROP CONSTRAINT fk_100;

ALTER TABLE po_exclusions DROP CONSTRAINT fk_099;

ALTER TABLE po_exclusions DROP CONSTRAINT fk_098;

ALTER TABLE po_exclusions DROP CONSTRAINT fk_097;

ALTER TABLE po_assignments DROP CONSTRAINT fk_096;

ALTER TABLE po_assignments DROP CONSTRAINT fk_095;

ALTER TABLE po_assignments DROP CONSTRAINT fk_094;

ALTER TABLE po_assignments DROP CONSTRAINT fk_093;

ALTER TABLE po_assignments DROP CONSTRAINT fk_092;

ALTER TABLE po_lines DROP CONSTRAINT fk_091;

ALTER TABLE po_lines DROP CONSTRAINT fk_090;

ALTER TABLE po_lines DROP CONSTRAINT fk_089;

ALTER TABLE po_lines DROP CONSTRAINT fk_088;

ALTER TABLE po_lines DROP CONSTRAINT fk_087;

ALTER TABLE purchase_orders DROP CONSTRAINT fk_086;

ALTER TABLE purchase_orders DROP CONSTRAINT fk_085;

ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_084;

ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_083;

ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_082;

ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_081;

ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_080;

ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_079;

ALTER TABLE order_recipients DROP CONSTRAINT fk_078;

ALTER TABLE order_recipients DROP CONSTRAINT fk_077;

ALTER TABLE order_items DROP CONSTRAINT fk_076;

ALTER TABLE order_items DROP CONSTRAINT fk_075;

ALTER TABLE order_items DROP CONSTRAINT fk_074;

ALTER TABLE order_items DROP CONSTRAINT fk_073;

ALTER TABLE order_items DROP CONSTRAINT fk_072;

ALTER TABLE order_items DROP CONSTRAINT fk_071;

ALTER TABLE order_items DROP CONSTRAINT fk_070;

ALTER TABLE orders DROP CONSTRAINT fk_069;

ALTER TABLE orders DROP CONSTRAINT fk_068;

ALTER TABLE orders DROP CONSTRAINT fk_067;

ALTER TABLE orders DROP CONSTRAINT fk_066;

ALTER TABLE orders DROP CONSTRAINT fk_065;

ALTER TABLE browser_budget_windows DROP CONSTRAINT fk_064;

ALTER TABLE browser_budget_windows DROP CONSTRAINT fk_063;

ALTER TABLE execution_windows DROP CONSTRAINT fk_062;

ALTER TABLE execution_windows DROP CONSTRAINT fk_061;

ALTER TABLE execution_scopes DROP CONSTRAINT fk_060;

ALTER TABLE execution_scopes DROP CONSTRAINT fk_059;

ALTER TABLE execution_scopes DROP CONSTRAINT fk_058;

ALTER TABLE schedule_occurrences DROP CONSTRAINT fk_057;

ALTER TABLE schedule_occurrences DROP CONSTRAINT fk_056;

ALTER TABLE schedule_occurrences DROP CONSTRAINT fk_055;

ALTER TABLE schedule_slots DROP CONSTRAINT fk_054;

ALTER TABLE schedule_slots DROP CONSTRAINT fk_053;

ALTER TABLE product_schedules DROP CONSTRAINT fk_052;

ALTER TABLE product_schedules DROP CONSTRAINT fk_051;

ALTER TABLE option_cost_versions DROP CONSTRAINT fk_050;

ALTER TABLE option_cost_versions DROP CONSTRAINT fk_049;

ALTER TABLE option_cost_versions DROP CONSTRAINT fk_048;

ALTER TABLE mapping_proposals DROP CONSTRAINT fk_047;

ALTER TABLE mapping_proposals DROP CONSTRAINT fk_046;

ALTER TABLE mapping_proposals DROP CONSTRAINT fk_045;

ALTER TABLE mapping_rules DROP CONSTRAINT fk_044;

ALTER TABLE mapping_rules DROP CONSTRAINT fk_043;

ALTER TABLE mapping_rules DROP CONSTRAINT fk_042;

ALTER TABLE mapping_rules DROP CONSTRAINT fk_041;

ALTER TABLE mapping_rules DROP CONSTRAINT fk_040;

ALTER TABLE sales_listings DROP CONSTRAINT fk_039;

ALTER TABLE sales_listings DROP CONSTRAINT fk_038;

ALTER TABLE option_components DROP CONSTRAINT fk_037;

ALTER TABLE option_components DROP CONSTRAINT fk_036;

ALTER TABLE option_components DROP CONSTRAINT fk_035;

ALTER TABLE skus DROP CONSTRAINT fk_034;

ALTER TABLE skus DROP CONSTRAINT fk_033;

ALTER TABLE sale_options DROP CONSTRAINT fk_032;

ALTER TABLE sale_options DROP CONSTRAINT fk_031;

ALTER TABLE sale_options DROP CONSTRAINT fk_030;

ALTER TABLE sale_options DROP CONSTRAINT fk_029;

ALTER TABLE products DROP CONSTRAINT fk_028;

ALTER TABLE products DROP CONSTRAINT fk_027;

ALTER TABLE products DROP CONSTRAINT fk_026;

ALTER TABLE products DROP CONSTRAINT fk_025;

ALTER TABLE supplier_connections DROP CONSTRAINT fk_024;

ALTER TABLE supplier_connections DROP CONSTRAINT fk_023;

ALTER TABLE supplier_connections DROP CONSTRAINT fk_022;

ALTER TABLE suppliers DROP CONSTRAINT fk_021;

ALTER TABLE suppliers DROP CONSTRAINT fk_020;

ALTER TABLE runner_devices DROP CONSTRAINT fk_019;

ALTER TABLE runner_registrations DROP CONSTRAINT fk_018;

ALTER TABLE runner_registrations DROP CONSTRAINT fk_017;

ALTER TABLE credential_secrets DROP CONSTRAINT fk_016;

ALTER TABLE credential_secrets DROP CONSTRAINT fk_015;

ALTER TABLE credential_secrets DROP CONSTRAINT fk_014;

ALTER TABLE connection_operations DROP CONSTRAINT fk_013;

ALTER TABLE connection_operations DROP CONSTRAINT fk_012;

ALTER TABLE channel_connections DROP CONSTRAINT fk_011;

ALTER TABLE channel_connections DROP CONSTRAINT fk_010;

ALTER TABLE channel_connections DROP CONSTRAINT fk_009;

ALTER TABLE sales_sources DROP CONSTRAINT fk_008;

ALTER TABLE kakao_unlink_inbox DROP CONSTRAINT fk_007;

ALTER TABLE account_closure_attempts DROP CONSTRAINT fk_006;

ALTER TABLE account_closure_requests DROP CONSTRAINT fk_005;

ALTER TABLE kakao_connections DROP CONSTRAINT fk_004;

ALTER TABLE signup_command_receipts DROP CONSTRAINT fk_003;

ALTER TABLE seller_sessions DROP CONSTRAINT fk_002;

ALTER TABLE user_consent_events DROP CONSTRAINT fk_001;

ALTER TABLE sellers DROP CONSTRAINT fk_000;

DROP TABLE order_form_lines;

DROP TABLE order_forms;

DROP TABLE desktop_push_subscriptions;

DROP TABLE share_attempts;

DROP TABLE human_checks;

DROP TABLE runner_commands;

DROP TABLE job_write_permits;

DROP TABLE asset_order_items;

DROP TABLE file_assets;

DROP TABLE image_assets;

DROP TABLE notification_deliveries;

DROP TABLE notifications;

DROP TABLE outbox_events;

DROP TABLE state_events;

DROP TABLE command_receipts;

DROP TABLE collection_checkpoints;

DROP TABLE job_attempt_events;

DROP TABLE job_attempts;

DROP TABLE account_leases;

DROP TABLE job_targets;

DROP TABLE jobs;

DROP TABLE exception_targets;

DROP TABLE exceptions;

DROP TABLE ai_submissions;

DROP TABLE ai_claims;

DROP TABLE ai_tasks;

DROP TABLE intake_batches;

DROP TABLE intake_lines;

DROP TABLE intakes;

DROP TABLE portal_grants;

DROP TABLE delivery_attempts;

DROP TABLE supplier_replies;

DROP TABLE claims;

DROP TABLE tracking_reservations;

DROP TABLE shipments;

DROP TABLE po_exclusions;

DROP TABLE po_assignments;

DROP TABLE po_lines;

DROP TABLE purchase_orders;

DROP TABLE fulfillment_runs;

DROP TABLE order_recipients;

DROP TABLE order_items;

DROP TABLE orders;

DROP TABLE browser_budget_windows;

DROP TABLE execution_windows;

DROP TABLE execution_scopes;

DROP TABLE schedule_occurrences;

DROP TABLE schedule_slots;

DROP TABLE product_schedules;

DROP TABLE option_cost_versions;

DROP TABLE mapping_proposals;

DROP TABLE mapping_rules;

DROP TABLE sales_listings;

DROP TABLE option_components;

DROP TABLE skus;

DROP TABLE sale_options;

DROP TABLE products;

DROP TABLE supplier_connections;

DROP TABLE suppliers;

DROP TABLE runner_devices;

DROP TABLE runner_registrations;

DROP TABLE credential_secrets;

DROP TABLE connection_operations;

DROP TABLE channel_connections;

DROP TABLE sales_sources;

DROP TABLE platform_control;

DROP TABLE kakao_unlink_inbox;

DROP TABLE account_closure_attempts;

DROP TABLE account_closure_requests;

DROP TABLE kakao_connections;

DROP TABLE oidc_login_transactions;

DROP TABLE signup_command_receipts;

DROP TABLE seller_sessions;

DROP TABLE user_consent_events;

DROP TABLE sellers;

DROP TABLE users;

DROP FUNCTION so_insert_command_receipt(text,uuid,text,uuid,text);

DROP FUNCTION so_command_actor_guard();

DROP FUNCTION so_state_change_guard();

DROP FUNCTION so_initial_state_guard();

DROP FUNCTION so_state_event_required();

DROP FUNCTION so_event_guard();

DROP FUNCTION so_snapshot_guard();

DROP FUNCTION so_relational_guard();

DROP FUNCTION so_signup_guard();

DROP FUNCTION so_seller_signup_guard();

DROP FUNCTION so_closure_guard();

DROP FUNCTION so_session_guard();

DROP FUNCTION so_signup_receipt_guard();

DROP FUNCTION so_snapshot_immutable();

DROP FUNCTION so_immutable_guard();

DROP FUNCTION so_freeze_guard();

DROP FUNCTION so_command_terminal_guard();

DROP FUNCTION so_oidc_consume_guard();

DROP FUNCTION so_transition_rules();

DROP FUNCTION so_user_id();

DROP FUNCTION so_seller_id();
