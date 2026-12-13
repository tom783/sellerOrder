-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- R61: 불명 최초 효력은 과거 requested/completed/이관 시각으로 채우지 않는다.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM account_closure_requests)
  OR EXISTS(SELECT 1 FROM users WHERE withdrawn_at IS NOT NULL OR disabled_at IS NOT NULL OR kakao_disconnected_at IS NOT NULL) THEN
  RAISE EXCEPTION 'G11 사전점검: 기존 종료의 최초 유효 T 미확인, 원 사건 조사 후 재개' USING ERRCODE='55000';
 END IF;
END $$;

CREATE TABLE auth_consent_snapshots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), deployment_revision text NOT NULL CHECK(length(deployment_revision)>0),
 manifest_digest text NOT NULL UNIQUE CHECK(manifest_digest ~ '^[0-9a-f]{64}$'),
 terms_version text NOT NULL CHECK(length(terms_version)>0), privacy_version text NOT NULL CHECK(length(privacy_version)>0),
 news_version text NOT NULL CHECK(length(news_version)>0),
 terms_digest text NOT NULL CHECK(terms_digest ~ '^[0-9a-f]{64}$'),
 privacy_digest text NOT NULL CHECK(privacy_digest ~ '^[0-9a-f]{64}$'),
 news_digest text NOT NULL CHECK(news_digest ~ '^[0-9a-f]{64}$'), registered_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE auth_consent_head (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 current_snapshot_id uuid NOT NULL REFERENCES auth_consent_snapshots(id), activated_at timestamptz NOT NULL
);
CREATE TRIGGER auth_snapshot_immutable BEFORE UPDATE OR DELETE ON auth_consent_snapshots FOR EACH ROW EXECUTE FUNCTION so_immutable_guard();
CREATE FUNCTION so_consent_head_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF TG_OP='DELETE' OR to_regclass('pg_temp.so_consent_activation') IS NULL THEN
  RAISE EXCEPTION 'so_consent_head_guard: 활성화 함수만 head 변경 가능' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='pg_temp.so_consent_activation'::regclass AND relowner='sellerorder_owner'::regrole)
  OR NOT EXISTS(SELECT 1 FROM pg_temp.so_consent_activation WHERE snapshot_id=NEW.current_snapshot_id) THEN
  RAISE EXCEPTION 'so_consent_head_guard: 활성화 근거 불일치' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER consent_head_only_function BEFORE INSERT OR UPDATE OR DELETE ON auth_consent_head FOR EACH ROW EXECUTE FUNCTION so_consent_head_guard();
-- 배포 원본의 수용 fence만 등록/활성화한다. 실제 본문/문서 편집/실사용 seed는 없다.
CREATE FUNCTION so_activate_consent_snapshot(p_revision text,p_manifest text,p_terms text,p_privacy text,p_news text,p_terms_digest text,p_privacy_digest text,p_news_digest text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE result uuid; old auth_consent_snapshots;
BEGIN
 LOCK TABLE auth_consent_head IN EXCLUSIVE MODE;
 IF EXISTS(SELECT 1 FROM auth_consent_snapshots WHERE
  (terms_version=p_terms AND terms_digest<>p_terms_digest) OR (privacy_version=p_privacy AND privacy_digest<>p_privacy_digest)
  OR (news_version=p_news AND news_digest<>p_news_digest)) THEN
  RAISE EXCEPTION 'so_activate_consent_snapshot: 동일 문서 판의 본문 digest 변경 금지' USING ERRCODE='23514'; END IF;
 SELECT * INTO old FROM auth_consent_snapshots WHERE manifest_digest=p_manifest;
 IF FOUND THEN
  IF (old.deployment_revision,old.terms_version,old.privacy_version,old.news_version,old.terms_digest,old.privacy_digest,old.news_digest)
   IS DISTINCT FROM (p_revision,p_terms,p_privacy,p_news,p_terms_digest,p_privacy_digest,p_news_digest) THEN
   RAISE EXCEPTION 'so_activate_consent_snapshot: 동일 manifest 의미 변경 금지' USING ERRCODE='23514'; END IF;
  result:=old.id;
 ELSE
  INSERT INTO auth_consent_snapshots(deployment_revision,manifest_digest,terms_version,privacy_version,news_version,terms_digest,privacy_digest,news_digest)
   VALUES(p_revision,p_manifest,p_terms,p_privacy,p_news,p_terms_digest,p_privacy_digest,p_news_digest) RETURNING id INTO result;
 END IF;
 CREATE TEMP TABLE so_consent_activation(snapshot_id uuid NOT NULL) ON COMMIT DROP;
 INSERT INTO pg_temp.so_consent_activation VALUES(result);
 INSERT INTO auth_consent_head(singleton,current_snapshot_id,activated_at) VALUES(true,result,clock_timestamp())
  ON CONFLICT(singleton) DO UPDATE SET current_snapshot_id=excluded.current_snapshot_id,activated_at=excluded.activated_at;
 DROP TABLE pg_temp.so_consent_activation;
 RETURN result;
END $$;

CREATE FUNCTION so_lock_consent_fence(p_manifest text) RETURNS auth_consent_snapshots
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE h auth_consent_head; s auth_consent_snapshots;
BEGIN
 SELECT * INTO h FROM auth_consent_head WHERE singleton FOR SHARE;
 SELECT * INTO s FROM auth_consent_snapshots WHERE id=h.current_snapshot_id;
 IF s.id IS NULL OR p_manifest IS NULL OR s.manifest_digest IS DISTINCT FROM p_manifest THEN
  RAISE EXCEPTION 'so_lock_consent_fence: 배포 manifest/fence 불일치 또는 부재' USING ERRCODE='55000'; END IF;
 RETURN s;
END $$;

CREATE TABLE reconsent_command_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id), seller_id uuid NOT NULL,
 operation_kind text NOT NULL DEFAULT 'submitReconsents' CHECK(operation_kind='submitReconsents'),
 idempotency_key uuid NOT NULL, request_digest text NOT NULL, source_reconsent_session_id uuid NOT NULL,
 policy_snapshot_id uuid NOT NULL REFERENCES auth_consent_snapshots(id), terms_version text NOT NULL, terms_accepted boolean NOT NULL,
 privacy_policy_version text NOT NULL, privacy_policy_accepted boolean NOT NULL,
 state text NOT NULL CHECK(state IN ('processing','succeeded','rejected')), http_status integer, result_code text,
 result_session_id uuid, received_at timestamptz NOT NULL DEFAULT clock_timestamp(), completed_at timestamptz,
 UNIQUE(user_id,operation_kind,idempotency_key), UNIQUE(user_id,id), UNIQUE(user_id,seller_id,id),
 FOREIGN KEY(user_id,seller_id) REFERENCES sellers(owner_user_id,id) DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(user_id,source_reconsent_session_id) REFERENCES seller_sessions(user_id,id) DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(user_id,result_session_id) REFERENCES seller_sessions(user_id,id) DEFERRABLE INITIALLY DEFERRED,
 CHECK(state<>'succeeded' OR (terms_accepted AND privacy_policy_accepted AND result_session_id IS NOT NULL AND completed_at IS NOT NULL))
);
ALTER TABLE signup_command_receipts ADD COLUMN policy_snapshot_id uuid REFERENCES auth_consent_snapshots(id);
ALTER TABLE seller_sessions ADD COLUMN policy_snapshot_id uuid REFERENCES auth_consent_snapshots(id);
ALTER TABLE seller_sessions ADD COLUMN kakao_connection_id uuid;
ALTER TABLE seller_sessions ADD COLUMN connection_generation bigint;
ALTER TABLE seller_sessions ADD COLUMN reconsent_receipt_id uuid UNIQUE;
ALTER TABLE seller_sessions ADD COLUMN auth_contract_revision text;
ALTER TABLE seller_sessions ALTER COLUMN auth_contract_revision SET DEFAULT 'G11-R61';
ALTER TABLE seller_sessions DROP CONSTRAINT seller_sessions_session_kind_check, DROP CONSTRAINT seller_sessions_check, DROP CONSTRAINT seller_sessions_check1;
ALTER TABLE seller_sessions ADD CHECK(session_kind IN ('signup','reconsent','owner')),
 ADD CHECK((session_kind='signup' AND seller_id IS NULL) OR (session_kind IN ('owner','reconsent') AND seller_id IS NOT NULL)),
 ADD CHECK(num_nonnulls(login_transaction_id,signup_receipt_id,reconsent_receipt_id)=1),
 ADD FOREIGN KEY(user_id,kakao_connection_id,connection_generation) REFERENCES kakao_connections(user_id,id,generation) DEFERRABLE INITIALLY DEFERRED,
 ADD FOREIGN KEY(user_id,seller_id,reconsent_receipt_id) REFERENCES reconsent_command_receipts(user_id,seller_id,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE user_consent_events ADD COLUMN source_reconsent_receipt_id uuid;
ALTER TABLE user_consent_events ADD CHECK(num_nonnulls(source_signup_receipt_id,source_reconsent_receipt_id)<=1),
 ADD CHECK(source_reconsent_receipt_id IS NULL OR consent_kind IN ('terms','privacy_processing')),
 ADD FOREIGN KEY(user_id,source_reconsent_receipt_id) REFERENCES reconsent_command_receipts(user_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE UNIQUE INDEX reconsent_event_once ON user_consent_events(user_id,source_reconsent_receipt_id,consent_kind) WHERE source_reconsent_receipt_id IS NOT NULL;
CREATE INDEX reconsent_source_fk ON reconsent_command_receipts(user_id,source_reconsent_session_id);
CREATE INDEX reconsent_result_fk ON reconsent_command_receipts(user_id,result_session_id);
CREATE INDEX reconsent_owner_fk ON seller_sessions(user_id,seller_id,reconsent_receipt_id);
CREATE INDEX reconsent_events_fk ON user_consent_events(user_id,source_reconsent_receipt_id);
CREATE INDEX session_connection_fk ON seller_sessions(user_id,kakao_connection_id,connection_generation);

ALTER TABLE users ADD COLUMN first_effective_closure_request_id uuid;
ALTER TABLE account_closure_requests ADD COLUMN accepted_at timestamptz;
ALTER TABLE account_closure_requests ADD COLUMN purge_due_at timestamptz;
ALTER TABLE account_closure_requests ADD COLUMN closure_policy_revision text;
ALTER TABLE account_closure_requests ADD CHECK(accepted_at IS NOT NULL AND purge_due_at IS NOT NULL AND closure_policy_revision IS NOT NULL AND purge_due_at=accepted_at+interval '720 hours' AND closure_policy_revision='SCR11-R61');
ALTER TABLE users ADD FOREIGN KEY(id,first_effective_closure_request_id) REFERENCES account_closure_requests(user_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX user_closure_fk ON users(id,first_effective_closure_request_id);
ALTER TABLE kakao_unlink_inbox ALTER COLUMN assignment_state SET DEFAULT 'ambiguous';
ALTER TABLE kakao_unlink_inbox ADD COLUMN association_evidence_ref text;
ALTER TABLE kakao_unlink_inbox ADD COLUMN verified_at timestamptz;
ALTER TABLE kakao_unlink_inbox ADD COLUMN verification_revision text CHECK(verification_revision IN ('synthetic_fixture_v1'));
ALTER TABLE kakao_unlink_inbox ADD CHECK(assignment_state<>'assigned' OR
 (association_evidence_ref IS NOT NULL AND length(association_evidence_ref)>0 AND verified_at IS NOT NULL AND verification_revision IS NOT NULL));

CREATE FUNCTION so_auth_lock_user(p_user uuid) RETURNS users LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u users; BEGIN
 IF current_setting('role') IN ('sellerorder_auth','sellerorder_app') AND p_user IS DISTINCT FROM so_user_id() THEN
  RAISE EXCEPTION 'so_auth_lock_user: 다른 user 문맥' USING ERRCODE='42501'; END IF;
 SELECT * INTO u FROM users WHERE id=p_user FOR UPDATE;
 IF u.id IS NULL THEN RAISE EXCEPTION 'so_auth_lock_user: user 없음' USING ERRCODE='42501'; END IF;
 RETURN u;
END $$;
CREATE FUNCTION so_auth_current_connection(p_user uuid) RETURNS kakao_connections LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u users; c kakao_connections; BEGIN
 u:=so_auth_lock_user(p_user);
 SELECT * INTO c FROM kakao_connections WHERE user_id=u.id AND id=u.current_kakao_connection_id FOR UPDATE;
 IF u.disabled_at IS NOT NULL OR u.withdrawn_at IS NOT NULL OR u.kakao_disconnected_at IS NOT NULL
  OR u.first_effective_closure_request_id IS NOT NULL OR c.id IS NULL OR c.state<>'linked'
  OR EXISTS(SELECT 1 FROM account_closure_requests WHERE user_id=u.id)
  OR EXISTS(SELECT 1 FROM kakao_unlink_inbox WHERE user_id=u.id AND assignment_state='ambiguous') THEN
  RAISE EXCEPTION 'so_auth_current_connection: 종료/연결 불명 또는 무효' USING ERRCODE='23514'; END IF;
 RETURN c;
END $$;
CREATE FUNCTION so_auth_required_agree(p_user uuid,p_snapshot uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT count(*)=2 FROM (
  SELECT DISTINCT ON(consent_kind) consent_kind,policy_version,action FROM user_consent_events
  WHERE user_id=p_user AND consent_kind IN ('terms','privacy_processing') ORDER BY consent_kind,sequence DESC
 ) e JOIN auth_consent_snapshots s ON s.id=p_snapshot
 WHERE action='agree' AND policy_version=CASE consent_kind WHEN 'terms' THEN s.terms_version ELSE s.privacy_version END
$$;

CREATE FUNCTION so_auth_session_snapshot() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE c kakao_connections; s auth_consent_snapshots;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF (NEW.user_id,NEW.seller_id,NEW.session_kind,NEW.token_hash,NEW.csrf_secret_hash,NEW.issued_at,NEW.expires_at,NEW.login_transaction_id,NEW.signup_receipt_id,NEW.reconsent_receipt_id,NEW.policy_snapshot_id,NEW.kakao_connection_id,NEW.connection_generation,NEW.auth_contract_revision)
   IS DISTINCT FROM (OLD.user_id,OLD.seller_id,OLD.session_kind,OLD.token_hash,OLD.csrf_secret_hash,OLD.issued_at,OLD.expires_at,OLD.login_transaction_id,OLD.signup_receipt_id,OLD.reconsent_receipt_id,OLD.policy_snapshot_id,OLD.kakao_connection_id,OLD.connection_generation,OLD.auth_contract_revision)
   OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at)
   OR (OLD.replaced_at IS NOT NULL AND (NEW.replaced_at,NEW.replaced_by_session_id) IS DISTINCT FROM (OLD.replaced_at,OLD.replaced_by_session_id)) THEN
   RAISE EXCEPTION 'so_auth_session_snapshot: 발급/회수/교체 snapshot 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.auth_contract_revision IS DISTINCT FROM 'G11-R61' OR NEW.issued_at>clock_timestamp()
  OR NEW.expires_at>NEW.issued_at+(CASE WHEN NEW.session_kind='owner' THEN interval '12 hours' ELSE interval '15 minutes' END)
  OR NEW.expires_at<=clock_timestamp() OR NEW.revoked_at IS NOT NULL OR NEW.replaced_at IS NOT NULL THEN
  RAISE EXCEPTION 'so_auth_session_snapshot: 새 발급 TTL/상태 위반' USING ERRCODE='23514'; END IF;
 c:=so_auth_current_connection(NEW.user_id);
 s:=so_lock_consent_fence(current_setting('app.consent_manifest_digest',true));
 IF NEW.expires_at<=clock_timestamp() THEN
  RAISE EXCEPTION 'so_auth_session_snapshot: 잠금 후 TTL 만료' USING ERRCODE='23514'; END IF;
 IF NEW.policy_snapshot_id IS NOT NULL AND NEW.policy_snapshot_id<>s.id THEN
  RAISE EXCEPTION 'so_auth_session_snapshot: 발급 현재 판 불일치' USING ERRCODE='23514'; END IF;
 NEW.policy_snapshot_id:=s.id;
 IF (NEW.kakao_connection_id IS NOT NULL AND NEW.kakao_connection_id<>c.id)
  OR (NEW.connection_generation IS NOT NULL AND NEW.connection_generation<>c.generation) THEN
  RAISE EXCEPTION 'so_auth_session_snapshot: 다른 연결 판' USING ERRCODE='23514'; END IF;
 NEW.kakao_connection_id:=c.id; NEW.connection_generation:=c.generation;
 RETURN NEW;
END $$;
CREATE TRIGGER auth_session_snapshot BEFORE INSERT OR UPDATE ON seller_sessions FOR EACH ROW EXECUTE FUNCTION so_auth_session_snapshot();

CREATE OR REPLACE FUNCTION so_session_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u users; s seller_sessions; f auth_consent_snapshots; c kakao_connections;
BEGIN
 SELECT * INTO s FROM seller_sessions WHERE id=NEW.id;
 IF s.revoked_at IS NOT NULL OR s.replaced_at IS NOT NULL THEN RETURN NULL; END IF;
 u:=so_auth_lock_user(s.user_id); c:=so_auth_current_connection(u.id);
 IF c.id<>s.kakao_connection_id OR c.generation<>s.connection_generation THEN
  RAISE EXCEPTION 'so_session_guard: 현재 연결 판 불일치' USING ERRCODE='23514'; END IF;
 f:=so_lock_consent_fence(current_setting('app.consent_manifest_digest',true));
 IF s.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'so_session_guard: 만료 세션 발급 금지' USING ERRCODE='23514'; END IF;
 IF s.policy_snapshot_id<>f.id THEN RAISE EXCEPTION 'so_session_guard: 발급 판 교체 경합' USING ERRCODE='23514'; END IF;
 IF s.session_kind='signup' THEN
  IF u.signup_completed_at IS NOT NULL OR EXISTS(SELECT 1 FROM sellers WHERE owner_user_id=u.id) THEN
   RAISE EXCEPTION 'so_session_guard: 완료 user의 signup 금지' USING ERRCODE='23514'; END IF;
 ELSE
  IF u.signup_completed_at IS NULL OR NOT EXISTS(SELECT 1 FROM sellers WHERE id=s.seller_id AND owner_user_id=u.id) THEN
   RAISE EXCEPTION 'so_session_guard: 기존 seller/완료 근거 없음' USING ERRCODE='23514'; END IF;
  IF s.session_kind='owner' AND NOT so_auth_required_agree(u.id,f.id) THEN
   RAISE EXCEPTION 'so_session_guard: 현재 필수판 최신 agree 필요' USING ERRCODE='23514'; END IF;
 END IF;
 IF s.login_transaction_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM oidc_login_transactions WHERE id=s.login_transaction_id AND state='completed' AND verified_user_id=u.id AND result_session_id=s.id) THEN
  RAISE EXCEPTION 'so_session_guard: 검증 완료 OIDC 결과 귀속 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;

CREATE FUNCTION so_auth_oidc_snapshot() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.state<>'pending' OR NEW.consumed_at IS NOT NULL OR NEW.result_session_id IS NOT NULL OR NEW.verified_user_id IS NOT NULL
   OR NEW.issued_at>clock_timestamp() OR NEW.expires_at>NEW.issued_at+interval '10 minutes' OR NEW.expires_at<=clock_timestamp() THEN
   RAISE EXCEPTION 'so_auth_oidc_snapshot: 새 거래 TTL/초기 상태 위반' USING ERRCODE='23514'; END IF;
 ELSE
  IF (NEW.provider_app_ref,NEW.state_hash,NEW.nonce_hash,NEW.login_cookie_hash,NEW.issued_at,NEW.expires_at)
   IS DISTINCT FROM (OLD.provider_app_ref,OLD.state_hash,OLD.nonce_hash,OLD.login_cookie_hash,OLD.issued_at,OLD.expires_at)
   OR (OLD.verified_user_id IS NOT NULL AND NEW.verified_user_id IS DISTINCT FROM OLD.verified_user_id)
   OR (OLD.state IN ('completed','failed') AND (NEW.state,NEW.result_session_id,NEW.failure_code) IS DISTINCT FROM (OLD.state,OLD.result_session_id,OLD.failure_code)) THEN
   RAISE EXCEPTION 'so_auth_oidc_snapshot: 거래 snapshot/최종 결과 변경 금지' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.consumed_at IS NOT NULL AND (NEW.consumed_at<NEW.issued_at OR NEW.consumed_at>clock_timestamp()) THEN
  RAISE EXCEPTION 'so_auth_oidc_snapshot: 소비 시각은 발급 이후 현재 DB 시각 이내' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER auth_oidc_snapshot BEFORE INSERT OR UPDATE ON oidc_login_transactions FOR EACH ROW EXECUTE FUNCTION so_auth_oidc_snapshot();
CREATE FUNCTION so_auth_oidc_result() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE t oidc_login_transactions; BEGIN
 SELECT * INTO t FROM oidc_login_transactions WHERE id=NEW.id;
 IF t.state='completed' AND NOT EXISTS(SELECT 1 FROM seller_sessions WHERE id=t.result_session_id AND user_id=t.verified_user_id AND login_transaction_id=t.id) THEN
  RAISE EXCEPTION 'so_auth_oidc_result: 같은 거래 원인/검증 user의 결과 세션 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER auth_oidc_result AFTER INSERT OR UPDATE ON oidc_login_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_auth_oidc_result();

CREATE FUNCTION so_auth_consent_source() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 PERFORM so_auth_lock_user(NEW.user_id);
 IF current_setting('role')='sellerorder_auth' AND NEW.action IN ('agree','decline')
  AND num_nonnulls(NEW.source_signup_receipt_id,NEW.source_reconsent_receipt_id)<>1 THEN
  RAISE EXCEPTION 'so_auth_consent_source: 신규 동의의 전용 접수 원인 필요' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER auth_consent_source BEFORE INSERT ON user_consent_events FOR EACH ROW EXECUTE FUNCTION so_auth_consent_source();

CREATE FUNCTION so_auth_receipt_snapshot() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE c kakao_connections; s seller_sessions; p auth_consent_snapshots; j jsonb:=to_jsonb(NEW); oldj jsonb;
BEGIN
 IF TG_OP='UPDATE' THEN
  oldj:=to_jsonb(OLD);
  IF (j-'state'-'http_status'-'result_code'-'result_session_id'-'result_seller_id'-'completed_at'-'updated_at')
   IS DISTINCT FROM (oldj-'state'-'http_status'-'result_code'-'result_session_id'-'result_seller_id'-'completed_at'-'updated_at')
   OR (OLD.state IN ('succeeded','rejected') AND j-'updated_at' IS DISTINCT FROM oldj-'updated_at') THEN
   RAISE EXCEPTION 'so_auth_receipt_snapshot: 요청/완료 결과 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 c:=so_auth_current_connection(NEW.user_id);
 SELECT * INTO s FROM seller_sessions WHERE user_id=NEW.user_id AND id=coalesce((j->>'source_signup_session_id')::uuid,(j->>'source_reconsent_session_id')::uuid) FOR UPDATE;
 IF s.id IS NULL OR s.revoked_at IS NOT NULL OR s.replaced_at IS NOT NULL OR clock_timestamp()>=s.expires_at
  OR (TG_TABLE_NAME='signup_command_receipts' AND s.session_kind<>'signup')
  OR (TG_TABLE_NAME='reconsent_command_receipts' AND (s.session_kind<>'reconsent' OR s.seller_id<>(j->>'seller_id')::uuid))
  OR s.kakao_connection_id<>c.id OR s.connection_generation<>c.generation THEN
  RAISE EXCEPTION 'so_auth_receipt_snapshot: 유효한 원 제한 문맥 필요' USING ERRCODE='23514'; END IF;
 p:=so_lock_consent_fence(current_setting('app.consent_manifest_digest',true));
 IF clock_timestamp()>=s.expires_at THEN RAISE EXCEPTION 'so_auth_receipt_snapshot: 잠금 후 원 제한 문맥 TTL 만료' USING ERRCODE='23514'; END IF;
 IF NEW.policy_snapshot_id IS NOT NULL AND NEW.policy_snapshot_id<>p.id THEN
  RAISE EXCEPTION 'so_auth_receipt_snapshot: 수용 fence 불일치' USING ERRCODE='23514'; END IF;
 NEW.policy_snapshot_id:=p.id;
 RETURN NEW;
END $$;
CREATE TRIGGER signup_receipt_snapshot BEFORE INSERT OR UPDATE ON signup_command_receipts FOR EACH ROW EXECUTE FUNCTION so_auth_receipt_snapshot();
CREATE TRIGGER reconsent_receipt_snapshot BEFORE INSERT OR UPDATE ON reconsent_command_receipts FOR EACH ROW EXECUTE FUNCTION so_auth_receipt_snapshot();

CREATE FUNCTION so_auth_receipt_result() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE j jsonb; p auth_consent_snapshots; source seller_sessions; target seller_sessions; receipt uuid:=NEW.id;
 receipt_table text:=TG_TABLE_NAME; required_events integer; actual_events integer; versions_ok boolean; mandatory boolean; uid uuid:=NEW.user_id;
BEGIN
 IF TG_TABLE_NAME='user_consent_events' THEN
  IF NEW.source_signup_receipt_id IS NULL AND NEW.source_reconsent_receipt_id IS NULL THEN RETURN NULL; END IF;
  IF NEW.source_signup_receipt_id IS NOT NULL THEN receipt:=NEW.source_signup_receipt_id; receipt_table:='signup_command_receipts';
  ELSE receipt:=NEW.source_reconsent_receipt_id; receipt_table:='reconsent_command_receipts'; END IF;
 END IF;
 IF receipt_table='signup_command_receipts' THEN SELECT to_jsonb(r) INTO j FROM signup_command_receipts r WHERE id=receipt;
 ELSE SELECT to_jsonb(r) INTO j FROM reconsent_command_receipts r WHERE id=receipt; END IF;
 PERFORM so_auth_current_connection(uid);
 SELECT * INTO source FROM seller_sessions WHERE user_id=uid AND id=coalesce((j->>'source_signup_session_id')::uuid,(j->>'source_reconsent_session_id')::uuid) FOR UPDATE;
 p:=so_lock_consent_fence(current_setting('app.consent_manifest_digest',true));
 versions_ok:=(j->>'terms_version'=p.terms_version AND j->>'privacy_policy_version'=p.privacy_version
  AND (receipt_table='reconsent_command_receipts' OR j->>'product_updates_notice_version'=p.news_version));
 mandatory:=(j->>'terms_accepted')::boolean AND (j->>'privacy_policy_accepted')::boolean;
 SELECT count(*) INTO actual_events FROM user_consent_events WHERE user_id=uid AND (source_signup_receipt_id=receipt OR source_reconsent_receipt_id=receipt);
 IF j->>'state'='processing' THEN
  IF actual_events<>0 OR j->>'result_session_id' IS NOT NULL OR source.replaced_at IS NOT NULL THEN
   RAISE EXCEPTION 'so_auth_receipt_result: processing 부분 성공 금지' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 IF j->>'completed_at' IS NULL OR source.revoked_at IS NOT NULL OR clock_timestamp()>=source.expires_at THEN
  RAISE EXCEPTION 'so_auth_receipt_result: 완료 시각/유효 source 필요' USING ERRCODE='23514'; END IF;
 IF NOT versions_ok THEN
  IF j->>'state'<>'rejected' OR j->>'result_code' IS DISTINCT FROM 'CONSENT_VERSION_CONFLICT' OR (j->>'http_status')::integer IS DISTINCT FROM 409 OR actual_events<>0 OR j->>'result_session_id' IS NOT NULL THEN
   RAISE EXCEPTION 'so_auth_receipt_result: 낡은 판은 사건 없는 거절만' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 required_events:=CASE WHEN receipt_table='signup_command_receipts' THEN 3 ELSE 2 END;
 IF actual_events<>required_events OR EXISTS(
  SELECT 1 FROM user_consent_events e WHERE e.user_id=uid AND (e.source_signup_receipt_id=receipt OR e.source_reconsent_receipt_id=receipt)
   AND (e.policy_version IS DISTINCT FROM CASE e.consent_kind WHEN 'terms' THEN j->>'terms_version' WHEN 'privacy_processing' THEN j->>'privacy_policy_version' ELSE j->>'product_updates_notice_version' END
    OR e.action IS DISTINCT FROM CASE WHEN (j->>CASE e.consent_kind WHEN 'terms' THEN 'terms_accepted' WHEN 'privacy_processing' THEN 'privacy_policy_accepted' ELSE 'product_updates_accepted' END)::boolean THEN 'agree' ELSE 'decline' END)
 ) THEN RAISE EXCEPTION 'so_auth_receipt_result: 실제 제출 판/값 사건 불일치' USING ERRCODE='23514'; END IF;
 IF NOT mandatory THEN
  IF j->>'state'<>'rejected' OR j->>'result_code' IS DISTINCT FROM (CASE WHEN receipt_table='signup_command_receipts' THEN 'SIGNUP_CONSENT_REQUIRED' ELSE 'RECONSENT_CONSENT_REQUIRED' END)
   OR (j->>'http_status')::integer IS DISTINCT FROM 422 OR j->>'result_session_id' IS NOT NULL OR source.replaced_at IS NOT NULL THEN
   RAISE EXCEPTION 'so_auth_receipt_result: 필수 false는 제한 상태/거절만' USING ERRCODE='23514'; END IF;
 ELSE
  SELECT * INTO target FROM seller_sessions WHERE user_id=uid AND id=(j->>'result_session_id')::uuid;
  IF j->>'state'<>'succeeded' OR target.id IS NULL OR target.session_kind<>'owner' OR NOT so_auth_required_agree(uid,p.id)
   OR source.replaced_at IS NULL OR source.replaced_by_session_id IS DISTINCT FROM target.id
   OR (receipt_table='reconsent_command_receipts' AND (target.seller_id IS DISTINCT FROM source.seller_id OR target.reconsent_receipt_id IS DISTINCT FROM receipt))
   OR (receipt_table='signup_command_receipts' AND target.signup_receipt_id IS DISTINCT FROM receipt) THEN
   RAISE EXCEPTION 'so_auth_receipt_result: 성공 사건/기존 seller/owner/교체 원자성 위반' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER auth_signup_result AFTER INSERT OR UPDATE ON signup_command_receipts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_auth_receipt_result();
CREATE CONSTRAINT TRIGGER auth_reconsent_result AFTER INSERT OR UPDATE ON reconsent_command_receipts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_auth_receipt_result();
CREATE CONSTRAINT TRIGGER auth_consent_result AFTER INSERT ON user_consent_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_auth_receipt_result();

CREATE FUNCTION so_assert_auth_access(p_session uuid,p_purpose text) RETURNS seller_sessions
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s seller_sessions; c kakao_connections; p auth_consent_snapshots;
BEGIN
 IF p_purpose IS NULL OR p_purpose NOT IN ('owner','documents','logout') THEN RAISE EXCEPTION 'so_assert_auth_access: 목적 오류' USING ERRCODE='22023'; END IF;
 c:=so_auth_current_connection(so_user_id());
 SELECT * INTO s FROM seller_sessions WHERE user_id=so_user_id() AND id=p_session FOR UPDATE;
 IF s.id IS NULL OR s.revoked_at IS NOT NULL OR s.replaced_at IS NOT NULL OR clock_timestamp()>=s.expires_at
  OR s.kakao_connection_id IS DISTINCT FROM c.id OR s.connection_generation IS DISTINCT FROM c.generation
  OR (p_purpose='documents' AND s.session_kind NOT IN ('signup','reconsent'))
  OR (p_purpose IN ('owner','logout') AND s.session_kind<>'owner') THEN
  RAISE EXCEPTION 'so_assert_auth_access: 목적/현재 세션/TTL 무효' USING ERRCODE='42501'; END IF;
 p:=so_lock_consent_fence(current_setting('app.consent_manifest_digest',true));
 IF clock_timestamp()>=s.expires_at THEN RAISE EXCEPTION 'so_assert_auth_access: 잠금 후 TTL 무효' USING ERRCODE='42501'; END IF;
 IF s.session_kind='owner' AND NOT so_auth_required_agree(s.user_id,p.id) THEN
  RAISE EXCEPTION 'so_assert_auth_access: 현재 필수판 재동의 필요' USING ERRCODE='42501'; END IF;
 RETURN s;
END $$;
CREATE FUNCTION so_confirm_consent_receipt(p_session uuid,p_kind text,p_key uuid,p_digest text)
RETURNS TABLE(receipt_id uuid,state text,http_status integer,result_code text,seller_id uuid,result_session_id uuid,auth_action text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s seller_sessions; c kakao_connections; p auth_consent_snapshots; j jsonb; source_id uuid;
BEGIN
 IF p_kind IS NULL OR p_kind NOT IN ('signup','reconsent') THEN RAISE EXCEPTION 'so_confirm_consent_receipt: 문맥 종류 오류' USING ERRCODE='22023'; END IF;
 c:=so_auth_current_connection(so_user_id());
 SELECT * INTO s FROM seller_sessions WHERE user_id=so_user_id() AND id=p_session FOR UPDATE;
 IF s.id IS NULL OR s.revoked_at IS NOT NULL OR clock_timestamp()>=s.expires_at
  OR s.kakao_connection_id IS DISTINCT FROM c.id OR s.connection_generation IS DISTINCT FROM c.generation
  OR s.session_kind NOT IN (p_kind,'owner') OR (s.session_kind='owner' AND s.replaced_at IS NOT NULL) THEN
  RAISE EXCEPTION 'so_confirm_consent_receipt: proof/현재 권한 무효' USING ERRCODE='42501'; END IF;
 p:=so_lock_consent_fence(current_setting('app.consent_manifest_digest',true));
 IF clock_timestamp()>=s.expires_at THEN RAISE EXCEPTION 'so_confirm_consent_receipt: 잠금 후 proof TTL 무효' USING ERRCODE='42501'; END IF;
 IF s.session_kind='owner' AND NOT so_auth_required_agree(s.user_id,p.id) THEN
  RAISE EXCEPTION 'so_confirm_consent_receipt: 현재 owner 재동의 필요' USING ERRCODE='42501'; END IF;
 IF p_kind='signup' THEN SELECT to_jsonb(r) INTO j FROM signup_command_receipts r WHERE r.user_id=s.user_id AND r.operation_kind='submitSignupConsents' AND r.idempotency_key=p_key;
 ELSE SELECT to_jsonb(r) INTO j FROM reconsent_command_receipts r WHERE r.user_id=s.user_id AND r.operation_kind='submitReconsents' AND r.idempotency_key=p_key; END IF;
 source_id:=coalesce((j->>'source_signup_session_id')::uuid,(j->>'source_reconsent_session_id')::uuid);
 IF j IS NULL OR (s.session_kind<>'owner' AND source_id<>s.id) OR (p_kind='reconsent' AND (j->>'seller_id')::uuid IS DISTINCT FROM s.seller_id) THEN
  RAISE EXCEPTION 'so_confirm_consent_receipt: 기존 동일 source 접수만 확인 가능' USING ERRCODE='42501'; END IF;
 IF j->>'request_digest' IS DISTINCT FROM p_digest THEN RAISE EXCEPTION 'so_confirm_consent_receipt: 동일 키 digest 불일치' USING ERRCODE='23514'; END IF;
 IF j->>'state'='succeeded' AND NOT so_auth_required_agree(s.user_id,p.id) THEN
  RAISE EXCEPTION 'so_confirm_consent_receipt: 성공 재확인의 현재 필수판 불충족' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT (j->>'id')::uuid,j->>'state',(j->>'http_status')::integer,j->>'result_code',
  coalesce((j->>'result_seller_id')::uuid,(j->>'seller_id')::uuid),(j->>'result_session_id')::uuid,
  CASE WHEN s.session_kind='owner' THEN 'useCurrentSession' ELSE 'loginRequired' END;
END $$;
CREATE FUNCTION so_logout_owner_session(p_session uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM so_assert_auth_access(p_session,'logout');
 UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=p_session AND user_id=so_user_id();
END $$;

CREATE FUNCTION so_auth_user_snapshot() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF TG_OP='INSERT' THEN
  IF current_setting('role')='sellerorder_auth' AND (NEW.signup_completed_at IS NOT NULL OR NEW.first_effective_closure_request_id IS NOT NULL) THEN
   RAISE EXCEPTION 'so_auth_user_snapshot: 신규 user의 가입/종료 사실 직접 생성 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.signup_completed_at IS NULL AND NEW.signup_completed_at IS NOT NULL AND current_setting('role')='sellerorder_auth'
  AND NOT EXISTS(SELECT 1 FROM public.signup_command_receipts r WHERE r.user_id=NEW.id AND r.state IN ('processing','succeeded')
   AND r.terms_accepted AND r.privacy_policy_accepted
   AND (SELECT count(*) FROM public.user_consent_events e WHERE e.user_id=NEW.id AND e.source_signup_receipt_id=r.id)=3) THEN
  RAISE EXCEPTION 'so_auth_user_snapshot: 최초 가입의 전용 접수/세 제출 사건 필요' USING ERRCODE='23514'; END IF;
 IF NEW.auth_subject IS DISTINCT FROM OLD.auth_subject
  OR (OLD.signup_completed_at IS NOT NULL AND NEW.signup_completed_at IS DISTINCT FROM OLD.signup_completed_at)
  OR (OLD.withdrawn_at IS NOT NULL AND NEW.withdrawn_at IS DISTINCT FROM OLD.withdrawn_at)
  OR (OLD.disabled_at IS NOT NULL AND NEW.disabled_at IS DISTINCT FROM OLD.disabled_at)
  OR (OLD.kakao_disconnected_at IS NOT NULL AND NEW.kakao_disconnected_at IS DISTINCT FROM OLD.kakao_disconnected_at)
  OR (OLD.first_effective_closure_request_id IS NOT NULL AND (NEW.first_effective_closure_request_id,NEW.current_kakao_connection_id,NEW.withdrawn_at,NEW.disabled_at)
      IS DISTINCT FROM (OLD.first_effective_closure_request_id,OLD.current_kakao_connection_id,OLD.withdrawn_at,OLD.disabled_at)) THEN
  RAISE EXCEPTION 'so_auth_user_snapshot: 신원/과거 가입/첫 종료 효력 변경 금지' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER auth_user_snapshot BEFORE INSERT OR UPDATE ON users FOR EACH ROW EXECUTE FUNCTION so_auth_user_snapshot();
CREATE FUNCTION so_auth_connection_snapshot() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u users; BEGIN
 u:=so_auth_lock_user(NEW.user_id);
 IF TG_OP='INSERT' THEN
  IF u.first_effective_closure_request_id IS NOT NULL OR u.withdrawn_at IS NOT NULL OR u.disabled_at IS NOT NULL THEN
   RAISE EXCEPTION 'so_auth_connection_snapshot: 종료 중 재연결 금지' USING ERRCODE='23514'; END IF;
 ELSE
  IF (NEW.user_id,NEW.provider_app_ref,NEW.generation,NEW.linked_at) IS DISTINCT FROM (OLD.user_id,OLD.provider_app_ref,OLD.generation,OLD.linked_at)
   OR (OLD.state<>'linked' AND NEW.state='linked') OR (OLD.state='unlinked' AND NEW.state<>'unlinked')
   OR (OLD.unlink_confirmed_at IS NOT NULL AND NEW.unlink_confirmed_at IS DISTINCT FROM OLD.unlink_confirmed_at) THEN
   RAISE EXCEPTION 'so_auth_connection_snapshot: 연결 판/해제 사실 부활 금지' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER auth_connection_snapshot BEFORE INSERT OR UPDATE ON kakao_connections FOR EACH ROW EXECUTE FUNCTION so_auth_connection_snapshot();

CREATE FUNCTION so_auth_closure_accept() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u users; c kakao_connections; previous account_closure_requests;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF (NEW.user_id,NEW.kakao_connection_id,NEW.connection_generation,NEW.seller_id,NEW.source,NEW.reason,NEW.owner_receipt_id,NEW.requested_at,NEW.accepted_at,NEW.purge_due_at,NEW.closure_policy_revision)
   IS DISTINCT FROM (OLD.user_id,OLD.kakao_connection_id,OLD.connection_generation,OLD.seller_id,OLD.source,OLD.reason,OLD.owner_receipt_id,OLD.requested_at,OLD.accepted_at,OLD.purge_due_at,OLD.closure_policy_revision)
   OR NEW.attempt_sequence<OLD.attempt_sequence OR NEW.attempt_sequence>OLD.attempt_sequence+1
   OR (OLD.state='completed' AND to_jsonb(NEW)-'updated_at' IS DISTINCT FROM to_jsonb(OLD)-'updated_at') THEN
   RAISE EXCEPTION 'so_auth_closure_accept: 첫 접수/완료/시도 snapshot 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 u:=so_auth_lock_user(NEW.user_id);
 SELECT * INTO c FROM kakao_connections WHERE user_id=u.id AND id=NEW.kakao_connection_id FOR UPDATE;
 IF c.id IS NULL OR c.id IS DISTINCT FROM u.current_kakao_connection_id OR c.generation<>NEW.connection_generation THEN
  RAISE EXCEPTION 'so_auth_closure_accept: 현재 연결 판 귀속 필요' USING ERRCODE='23514'; END IF;
 IF NEW.source='webhook' AND current_setting('role') IS DISTINCT FROM 'sellerorder_owner' THEN
  RAISE EXCEPTION 'so_auth_closure_accept: 실제 카카오 대조 검증 전 배정 실행 차단' USING ERRCODE='55000'; END IF;
 IF NEW.source='owner' AND NOT EXISTS(SELECT 1 FROM command_receipts r JOIN sellers s ON s.id=r.seller_id
   WHERE r.id=NEW.owner_receipt_id AND r.seller_id=NEW.seller_id AND s.owner_user_id=u.id
    AND r.actor_type='owner' AND r.actor_id=u.id AND r.operation_kind='requestAccountClosure') THEN
  RAISE EXCEPTION 'so_auth_closure_accept: 같은 owner 종료 접수 근거 필요' USING ERRCODE='23514'; END IF;
 IF NEW.accepted_at IS NOT NULL OR NEW.purge_due_at IS NOT NULL OR NEW.state<>'accepted' THEN
  RAISE EXCEPTION 'so_auth_closure_accept: 최초 효력은 서버 유효 접수에서만 생성' USING ERRCODE='23514'; END IF;
 IF u.first_effective_closure_request_id IS NOT NULL THEN
  SELECT * INTO previous FROM account_closure_requests WHERE user_id=u.id AND id=u.first_effective_closure_request_id;
  IF previous.kakao_connection_id IS DISTINCT FROM c.id THEN
   RAISE EXCEPTION 'so_auth_closure_accept: 첫 종료의 다른 연결 재사용 금지' USING ERRCODE='23514'; END IF;
  NEW.accepted_at:=previous.accepted_at; NEW.purge_due_at:=previous.purge_due_at; NEW.closure_policy_revision:=previous.closure_policy_revision;
  RETURN NEW;
 END IF;
 IF u.withdrawn_at IS NOT NULL OR u.disabled_at IS NOT NULL OR u.kakao_disconnected_at IS NOT NULL THEN
  RAISE EXCEPTION 'so_auth_closure_accept: 불명 최초 효력 경로 차단, 원 사건 확인 필요' USING ERRCODE='55000'; END IF;
 NEW.accepted_at:=clock_timestamp(); NEW.purge_due_at:=NEW.accepted_at+interval '720 hours'; NEW.closure_policy_revision:='SCR11-R61';
 UPDATE users SET first_effective_closure_request_id=NEW.id,withdrawn_at=NEW.accepted_at,disabled_at=NEW.accepted_at WHERE id=u.id;
 UPDATE seller_sessions SET revoked_at=coalesce(revoked_at,NEW.accepted_at) WHERE user_id=u.id;
 UPDATE oidc_login_transactions SET state='failed',consumed_at=coalesce(consumed_at,NEW.accepted_at),failure_code='account_closure'
  WHERE verified_user_id=u.id AND state IN ('pending','exchanging');
 UPDATE kakao_connections SET state='unlink_pending' WHERE user_id=u.id AND id=c.id AND state='linked';
 UPDATE runner_devices SET revoke_requested_at=coalesce(revoke_requested_at,NEW.accepted_at) WHERE seller_id=NEW.seller_id AND revoked_at IS NULL;
 UPDATE account_leases SET expires_at=least(expires_at,NEW.accepted_at)
  WHERE seller_id IN(SELECT id FROM sellers WHERE owner_user_id=u.id) AND expires_at>NEW.accepted_at;
 UPDATE ai_claims SET ended_at=NEW.accepted_at,end_reason='account_closure'
  WHERE seller_id IN(SELECT id FROM sellers WHERE owner_user_id=u.id) AND ended_at IS NULL;
 RETURN NEW;
END $$;
CREATE TRIGGER auth_closure_accept BEFORE INSERT OR UPDATE ON account_closure_requests FOR EACH ROW EXECUTE FUNCTION so_auth_closure_accept();
CREATE FUNCTION so_auth_closure_atomic() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND first_effective_closure_request_id=NEW.id AND withdrawn_at=NEW.accepted_at AND disabled_at=NEW.accepted_at)
  OR EXISTS(SELECT 1 FROM seller_sessions WHERE user_id=NEW.user_id AND revoked_at IS NULL)
  OR EXISTS(SELECT 1 FROM oidc_login_transactions WHERE verified_user_id=NEW.user_id AND state IN ('pending','exchanging'))
  OR (NEW.source='webhook' AND NOT EXISTS(SELECT 1 FROM kakao_unlink_inbox WHERE user_id=NEW.user_id AND closure_request_id=NEW.id AND assignment_state='assigned' AND assigned_connection_id=NEW.kakao_connection_id)) THEN
  RAISE EXCEPTION 'so_auth_closure_atomic: 첫 효력/회수/배정 원자성 위반' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER auth_closure_atomic AFTER INSERT OR UPDATE ON account_closure_requests DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_auth_closure_atomic();

CREATE FUNCTION so_auth_inbox_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u users; c kakao_connections; BEGIN
 u:=so_auth_lock_user(NEW.user_id);
 SELECT * INTO c FROM kakao_connections WHERE user_id=u.id AND id=u.current_kakao_connection_id FOR UPDATE;
 IF TG_OP='UPDATE' THEN
  IF (NEW.user_id,NEW.provider_app_ref,NEW.observed_connection_id,NEW.observed_generation,NEW.referrer_type,NEW.first_received_at)
   IS DISTINCT FROM (OLD.user_id,OLD.provider_app_ref,OLD.observed_connection_id,OLD.observed_generation,OLD.referrer_type,OLD.first_received_at)
   OR NEW.duplicate_count<OLD.duplicate_count OR NEW.last_received_at<OLD.last_received_at
   OR (OLD.assignment_state='assigned' AND (NEW.assignment_state,NEW.assigned_connection_id,NEW.closure_request_id,NEW.association_evidence_ref,NEW.verified_at,NEW.verification_revision)
       IS DISTINCT FROM (OLD.assignment_state,OLD.assigned_connection_id,OLD.closure_request_id,OLD.association_evidence_ref,OLD.verified_at,OLD.verification_revision)) THEN
   RAISE EXCEPTION 'so_auth_inbox_guard: 관찰/확정 배정 이동 금지' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.assignment_state='assigned' AND (TG_OP='INSERT' OR OLD.assignment_state<>'assigned') THEN
  IF current_setting('role') IS DISTINCT FROM 'sellerorder_owner' OR current_database() !~ '^sellerorder_verify[a-z_]*$'
   OR NEW.verification_revision IS DISTINCT FROM 'synthetic_fixture_v1' THEN
   RAISE EXCEPTION 'so_auth_inbox_guard: 실제 대조 미검증 배정 경로 차단' USING ERRCODE='55000'; END IF;
  IF c.id IS NULL OR NEW.assigned_connection_id IS DISTINCT FROM c.id OR NEW.observed_connection_id IS DISTINCT FROM c.id
   OR NEW.observed_generation IS DISTINCT FROM c.generation OR NEW.provider_app_ref IS DISTINCT FROM c.provider_app_ref
   OR NEW.association_evidence_ref IS NULL OR NEW.verified_at IS NULL OR NEW.verified_at>clock_timestamp() THEN
   RAISE EXCEPTION 'so_auth_inbox_guard: 같은 user/연결/generation 검증 근거 필요' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER auth_inbox_guard BEFORE INSERT OR UPDATE ON kakao_unlink_inbox FOR EACH ROW EXECUTE FUNCTION so_auth_inbox_guard();

CREATE FUNCTION so_account_admission_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u users; BEGIN
 IF TG_OP='UPDATE' THEN
  IF TG_TABLE_NAME='jobs' THEN
   IF NEW.state<>'실행중' OR (NEW.state,NEW.attempt_count,NEW.lease_generation) IS NOT DISTINCT FROM (OLD.state,OLD.attempt_count,OLD.lease_generation) THEN RETURN NEW; END IF;
  ELSIF TG_TABLE_NAME='account_leases' THEN
   IF NEW.generation=OLD.generation AND NEW.expires_at<=OLD.expires_at THEN RETURN NEW; END IF;
  ELSIF TG_TABLE_NAME='ai_claims' THEN
   IF NEW.ended_at IS NOT NULL THEN RETURN NEW; END IF;
  END IF;
 END IF;
 IF NEW.seller_id IS NULL OR so_seller_id() IS DISTINCT FROM NEW.seller_id THEN
  RAISE EXCEPTION 'so_account_admission_guard: seller 문맥 누락/불일치' USING ERRCODE='42501'; END IF;
 -- R64: background actor는 seller 문맥이다. owner user로 위장하지 않는다.
 -- SHARE끼리는 호환되고 종료의 FOR UPDATE와 충돌한다(KEY SHARE 금지).
 SELECT owner.* INTO u FROM users owner JOIN sellers s ON s.owner_user_id=owner.id WHERE s.id=NEW.seller_id FOR SHARE OF owner;
 IF u.id IS NULL THEN RETURN NEW; END IF; -- 없는 부모는 기존 FK가 거부한다.
 IF u.first_effective_closure_request_id IS NOT NULL OR u.withdrawn_at IS NOT NULL OR u.disabled_at IS NOT NULL
  OR EXISTS(SELECT 1 FROM kakao_unlink_inbox WHERE user_id=u.id AND assignment_state='ambiguous') THEN
  RAISE EXCEPTION 'so_account_admission_guard: 종료/연결 불명 신규 인수 차단' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; trigger_name text; BEGIN FOREACH t IN ARRAY ARRAY['jobs','runner_devices','runner_registrations','runner_commands','ai_claims','account_leases','job_attempts','human_checks','job_write_permits'] LOOP
 trigger_name:=CASE WHEN t IN ('runner_commands','ai_claims','job_attempts','human_checks','job_write_permits') THEN 'zz_auth_account_admission' ELSE 'auth_account_admission' END;
 EXECUTE format('CREATE TRIGGER %I BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION so_account_admission_guard()',trigger_name,t);
END LOOP; END $$;
CREATE TRIGGER auth_account_claim_update BEFORE UPDATE ON jobs FOR EACH ROW EXECUTE FUNCTION so_account_admission_guard();
CREATE TRIGGER auth_account_lease_update BEFORE UPDATE ON account_leases FOR EACH ROW EXECUTE FUNCTION so_account_admission_guard();
CREATE TRIGGER auth_account_ai_update BEFORE UPDATE ON ai_claims FOR EACH ROW EXECUTE FUNCTION so_account_admission_guard();

-- 실제 source 진위와 외부 호출은 BE 책임. DB 진입점은 현재 sequence/연결 판의 결과만 반영한다.
CREATE FUNCTION so_claim_closure_attempt(p_id uuid,p_generation bigint,p_expected bigint,p_stage text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE c account_closure_requests; result uuid;
BEGIN
 PERFORM so_auth_lock_user(so_user_id());
 SELECT * INTO c FROM account_closure_requests WHERE user_id=so_user_id() AND id=p_id FOR UPDATE;
 IF c.id IS NULL OR p_generation IS DISTINCT FROM c.connection_generation OR p_expected IS DISTINCT FROM c.attempt_sequence OR c.state='completed' THEN RETURN NULL; END IF;
 IF p_stage IS NULL OR p_stage NOT IN ('provider','device','ledger') THEN RAISE EXCEPTION 'so_claim_closure_attempt: 단계 오류' USING ERRCODE='22023'; END IF;
 UPDATE account_closure_requests SET attempt_sequence=attempt_sequence+1,state='running' WHERE id=c.id;
 INSERT INTO account_closure_attempts(user_id,closure_request_id,sequence,stage,started_at,outcome)
  VALUES(c.user_id,c.id,c.attempt_sequence+1,p_stage,clock_timestamp(),'running') RETURNING id INTO result;
 RETURN result;
END $$;
CREATE FUNCTION so_finish_closure_attempt(p_attempt uuid,p_generation bigint,p_expected bigint,p_outcome text,p_error text,p_ledger_ref text,p_ledger_revision text,p_retry_at timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE a account_closure_attempts; c account_closure_requests; t timestamptz;
BEGIN
 PERFORM so_auth_lock_user(so_user_id());
 SELECT * INTO a FROM account_closure_attempts WHERE user_id=so_user_id() AND id=p_attempt;
 SELECT * INTO c FROM account_closure_requests WHERE user_id=so_user_id() AND id=a.closure_request_id FOR UPDATE;
 IF a.id IS NULL OR c.id IS NULL OR p_generation IS DISTINCT FROM c.connection_generation OR p_expected IS DISTINCT FROM c.attempt_sequence
  OR a.sequence<>c.attempt_sequence OR a.outcome<>'running' OR c.state='completed' THEN RETURN false; END IF;
 IF p_outcome IS NULL OR p_outcome NOT IN ('succeeded','failed','uncertain') THEN RAISE EXCEPTION 'so_finish_closure_attempt: 결과 오류' USING ERRCODE='22023'; END IF;
 IF p_outcome='succeeded' AND a.stage='ledger' AND (nullif(btrim(p_ledger_ref),'') IS NULL OR nullif(btrim(p_ledger_revision),'') IS NULL) THEN
  RAISE EXCEPTION 'so_finish_closure_attempt: 원장 내구 근거 필요' USING ERRCODE='23514'; END IF;
 IF p_outcome='succeeded' AND a.stage='device' AND EXISTS(SELECT 1 FROM runner_devices WHERE seller_id=c.seller_id AND revoked_at IS NULL) THEN
  RAISE EXCEPTION 'so_finish_closure_attempt: 기기 키 회수 근거 필요' USING ERRCODE='23514'; END IF;
 t:=clock_timestamp();
 UPDATE account_closure_attempts SET outcome=p_outcome,finished_at=t,error_code=p_error,ledger_entry_ref=p_ledger_ref,ledger_revision=p_ledger_revision,retry_at=p_retry_at WHERE id=a.id;
 UPDATE account_closure_requests SET state=CASE WHEN p_outcome='succeeded' THEN 'running' ELSE 'retry_wait' END,
  provider_unlink_state=CASE WHEN a.stage='provider' AND p_outcome='succeeded' THEN 'confirmed' WHEN a.stage='provider' AND p_outcome='uncertain' THEN 'uncertain' ELSE provider_unlink_state END,
  provider_confirmed_at=CASE WHEN a.stage='provider' AND p_outcome='succeeded' THEN coalesce(provider_confirmed_at,t) ELSE provider_confirmed_at END,
  device_revoke_state=CASE WHEN a.stage='device' AND p_outcome='succeeded' THEN 'completed' ELSE device_revoke_state END,
  device_revoked_at=CASE WHEN a.stage='device' AND p_outcome='succeeded' THEN coalesce(device_revoked_at,t) ELSE device_revoked_at END,
  ledger_apply_state=CASE WHEN a.stage='ledger' AND p_outcome='succeeded' THEN 'applied' ELSE ledger_apply_state END,
  ledger_entry_ref=CASE WHEN a.stage='ledger' AND p_outcome='succeeded' THEN p_ledger_ref ELSE ledger_entry_ref END,
  applied_ledger_revision=CASE WHEN a.stage='ledger' AND p_outcome='succeeded' THEN p_ledger_revision ELSE applied_ledger_revision END,
  last_error_code=p_error,next_retry_at=p_retry_at WHERE id=c.id;
 IF a.stage='provider' AND p_outcome='succeeded' THEN UPDATE kakao_connections SET state='unlinked',unlink_confirmed_at=coalesce(unlink_confirmed_at,t) WHERE user_id=c.user_id AND id=c.kakao_connection_id; END IF;
 RETURN true;
END $$;

CREATE FUNCTION so_complete_account_closure(p_id uuid,p_expected bigint) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE c account_closure_requests; BEGIN
 PERFORM so_auth_lock_user(so_user_id());
 SELECT * INTO c FROM account_closure_requests WHERE user_id=so_user_id() AND id=p_id FOR UPDATE;
 IF c.id IS NULL OR p_expected IS DISTINCT FROM c.attempt_sequence THEN RETURN false; END IF;
 IF c.state='completed' THEN RETURN true; END IF;
 UPDATE account_closure_requests SET state='completed',completed_at=clock_timestamp() WHERE id=c.id;
 RETURN true;
END $$;

DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['auth_consent_snapshots','auth_consent_head','reconsent_command_receipts'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY migration_owner ON %I TO sellerorder_owner USING(true) WITH CHECK(true)',t);
 EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,sellerorder_app,sellerorder_auth,sellerorder_cleanup,sellerorder_connector,sellerorder_delivery',t);
END LOOP; END $$;
CREATE POLICY auth_fence_read ON auth_consent_snapshots TO sellerorder_auth,sellerorder_app USING(true);
CREATE POLICY auth_head_read ON auth_consent_head TO sellerorder_auth,sellerorder_app USING(true);
CREATE POLICY auth_reconsent_user ON reconsent_command_receipts TO sellerorder_auth USING(user_id=so_user_id()) WITH CHECK(user_id=so_user_id());
GRANT SELECT ON auth_consent_snapshots,auth_consent_head TO sellerorder_auth,sellerorder_app;
GRANT SELECT,INSERT,UPDATE ON reconsent_command_receipts TO sellerorder_auth;
REVOKE UPDATE ON account_closure_requests,account_closure_attempts FROM sellerorder_auth;
REVOKE INSERT ON account_closure_attempts FROM sellerorder_auth;
REVOKE INSERT,UPDATE ON kakao_unlink_inbox FROM sellerorder_auth;
GRANT INSERT(user_id,provider_app_ref,observed_connection_id,observed_generation,referrer_type,first_received_at,last_received_at) ON kakao_unlink_inbox TO sellerorder_auth;
GRANT UPDATE(last_received_at,duplicate_count,last_error_code,next_retry_at,processed_at) ON kakao_unlink_inbox TO sellerorder_auth;
REVOKE ALL ON FUNCTION so_activate_consent_snapshot(text,text,text,text,text,text,text,text) FROM PUBLIC,sellerorder_auth,sellerorder_app;
GRANT EXECUTE ON FUNCTION so_lock_consent_fence(text) TO sellerorder_auth,sellerorder_app;
GRANT EXECUTE ON FUNCTION so_assert_auth_access(uuid,text),so_confirm_consent_receipt(uuid,text,uuid,text),so_logout_owner_session(uuid),so_claim_closure_attempt(uuid,bigint,bigint,text),so_finish_closure_attempt(uuid,bigint,bigint,text,text,text,text,timestamptz),so_complete_account_closure(uuid,bigint) TO sellerorder_auth;

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION 'G11 인증 생애 계약은 roll-forward만 허용' USING ERRCODE='55000'; END $$;
