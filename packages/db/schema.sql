\restrict dbmate

-- Dumped from database version 17.12
-- Dumped by pg_dump version 17.12

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: so_account_admission_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_account_admission_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_activate_consent_snapshot(text, text, text, text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_activate_consent_snapshot(p_revision text, p_manifest text, p_terms text, p_privacy text, p_news text, p_terms_digest text, p_privacy_digest text, p_news_digest text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: seller_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.seller_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    seller_id uuid,
    session_kind text NOT NULL,
    token_hash text NOT NULL,
    csrf_secret_hash text NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    replaced_at timestamp with time zone,
    replaced_by_session_id uuid,
    login_transaction_id uuid,
    signup_receipt_id uuid,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    policy_snapshot_id uuid,
    kakao_connection_id uuid,
    connection_generation bigint,
    reconsent_receipt_id uuid,
    auth_contract_revision text DEFAULT 'G11-R61'::text,
    local_identity_verification_id uuid,
    CONSTRAINT seller_sessions_check CHECK ((((session_kind = 'signup'::text) AND (seller_id IS NULL)) OR ((session_kind = ANY (ARRAY['owner'::text, 'reconsent'::text])) AND (seller_id IS NOT NULL)))),
    CONSTRAINT seller_sessions_check2 CHECK ((issued_at < expires_at)),
    CONSTRAINT seller_sessions_check3 CHECK (((replaced_at IS NULL) = (replaced_by_session_id IS NULL))),
    CONSTRAINT seller_sessions_session_kind_check CHECK ((session_kind = ANY (ARRAY['signup'::text, 'reconsent'::text, 'owner'::text]))),
    CONSTRAINT session_issuance_source_xor CHECK ((num_nonnulls(login_transaction_id, signup_receipt_id, reconsent_receipt_id, local_identity_verification_id) = 1))
);

ALTER TABLE ONLY public.seller_sessions FORCE ROW LEVEL SECURITY;


--
-- Name: so_assert_auth_access(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_assert_auth_access(p_session uuid, p_purpose text) RETURNS public.seller_sessions
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_assert_mutation_revisions(text[], uuid[], bigint[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_assert_mutation_revisions(p_tables text[], p_ids uuid[], p_expected bigint[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$ DECLARE r record; actual bigint; BEGIN
 IF p_expected IS NULL OR cardinality(p_expected) IS DISTINCT FROM cardinality(p_ids) OR EXISTS(SELECT 1 FROM unnest(p_expected) v WHERE v IS NULL OR v NOT BETWEEN 0 AND 9007199254740991) THEN
  RAISE EXCEPTION 'CAS 판 집합 위반' USING ERRCODE='23514'; END IF;
 PERFORM so_lock_mutation_roots(p_tables,p_ids);
 FOR r IN SELECT * FROM unnest(p_tables,p_ids,p_expected) x(t,id,v) LOOP
  EXECUTE format('SELECT mutation_revision FROM public.%I WHERE seller_id=$1 AND id=$2',r.t) INTO actual USING so_seller_id(),r.id;
  IF actual IS DISTINCT FROM r.v THEN RAISE EXCEPTION 'root CAS 충돌' USING ERRCODE='40001',CONSTRAINT='so_mutation_cas'; END IF;
 END LOOP;
END $_$;


--
-- Name: so_assert_retention_account_boundary(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_assert_retention_account_boundary(s uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF current_user<>'sellerorder_owner' OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('pg_temp.so_retention_delete_scope') AND relowner='sellerorder_owner'::regrole) THEN
  RAISE EXCEPTION 'owner 삭제 집합 필요' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope WHERE table_name IN ('account_closure_requests','account_closure_attempts'))
    OR EXISTS(SELECT 1 FROM account_closure_requests c JOIN pg_temp.so_retention_delete_scope x ON x.table_name='command_receipts' AND x.id=c.owner_receipt_id WHERE c.seller_id=s) THEN
    RAISE EXCEPTION '계정 종료가 공유하는 receipt/부모는 주문 파기 집합에 포함 금지' USING ERRCODE='55000'; END IF;
END $$;


--
-- Name: so_asset_has_targets(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_asset_has_targets(p_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT EXISTS(SELECT 1 FROM asset_intakes WHERE seller_id=public.so_seller_id() AND asset_id=p_id)
    OR EXISTS(SELECT 1 FROM asset_order_items WHERE seller_id=public.so_seller_id() AND asset_id=p_id)
$$;


--
-- Name: so_asset_intake_membership(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_asset_intake_membership() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE asset uuid; target uuid;
BEGIN
  IF TG_TABLE_NAME='intakes' THEN asset:=NEW.original_asset_id; target:=NEW.id;
  ELSE target:=NEW.intake_id; SELECT original_asset_id INTO asset FROM intake_batches WHERE seller_id=NEW.seller_id AND id=NEW.batch_id; END IF;
  IF asset IS NOT NULL THEN
    INSERT INTO asset_intakes(seller_id,asset_id,intake_id) VALUES(NEW.seller_id,asset,target)
      ON CONFLICT(seller_id,asset_id,intake_id) DO NOTHING;
  END IF;
  RETURN NULL;
END $$;


--
-- Name: so_asset_membership_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_asset_membership_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE fixed timestamptz;
BEGIN
  IF NEW.seller_id IS NULL OR NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN
    RAISE EXCEPTION '파일 소속 판매자 문맥 불일치' USING ERRCODE='42501'; END IF;
  IF TG_TABLE_NAME='asset_intakes' THEN
    PERFORM 1 FROM intakes WHERE seller_id=NEW.seller_id AND id=NEW.intake_id FOR KEY SHARE;
    IF EXISTS(SELECT 1 FROM asset_intakes WHERE seller_id=NEW.seller_id AND asset_id=NEW.asset_id AND intake_id=NEW.intake_id) THEN RETURN NEW; END IF;
  ELSE
    PERFORM 1 FROM order_items WHERE seller_id=NEW.seller_id AND id=NEW.order_item_id FOR KEY SHARE;
    IF EXISTS(SELECT 1 FROM asset_order_items WHERE seller_id=NEW.seller_id AND asset_id=NEW.asset_id AND order_item_id=NEW.order_item_id) THEN RETURN NEW; END IF;
  END IF;
  SELECT retention_fixed_at INTO fixed FROM file_assets WHERE seller_id=NEW.seller_id AND id=NEW.asset_id FOR KEY SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION '파일 소속 판매자 대상 없음' USING ERRCODE='42501'; END IF;
  IF fixed IS NOT NULL THEN RAISE EXCEPTION '파일 기한 고정 뒤 새 대상 소속 추가 차단' USING ERRCODE='55000'; END IF;
  RETURN NEW;
END $$;


--
-- Name: so_asset_membership_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_asset_membership_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$ BEGIN
  IF ROW(NEW.seller_id,NEW.asset_id,NEW.order_item_id) IS DISTINCT FROM ROW(OLD.seller_id,OLD.asset_id,OLD.order_item_id) THEN
    RAISE EXCEPTION 'PII 자산 최초 소속 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;


--
-- Name: so_asset_retention_due(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_asset_retention_due(p_id uuid) RETURNS timestamp with time zone
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
  SELECT min(t) FROM (
    SELECT coalesce(i.pii_purge_due_at,(SELECT min(retention_base_at) FROM order_items oi WHERE oi.seller_id=i.seller_id AND oi.order_id=i.registered_order_id)) t
      FROM asset_intakes a JOIN intakes i ON i.seller_id=a.seller_id AND i.id=a.intake_id WHERE a.seller_id=public.so_seller_id() AND a.asset_id=p_id
    UNION ALL SELECT CASE WHEN r.id IS NULL THEN i.retention_base_at ELSE r.mask_due_at END FROM asset_order_items a JOIN order_items i ON i.seller_id=a.seller_id AND i.id=a.order_item_id
      LEFT JOIN order_recipients r ON r.seller_id=i.seller_id AND r.order_item_id=i.id WHERE a.seller_id=public.so_seller_id() AND a.asset_id=p_id
  ) x
$$;


--
-- Name: so_attempt_input(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_attempt_input() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE j jobs; BEGIN
 SELECT * INTO j FROM jobs WHERE seller_id=NEW.seller_id AND id=NEW.job_id;
 IF NEW.input_revision IS DISTINCT FROM j.input_revision OR EXISTS(SELECT 1 FROM job_input_snapshots x WHERE x.seller_id=NEW.seller_id AND x.job_id=NEW.job_id AND x.read_deadline_at IS NOT NULL AND NEW.not_after>x.read_deadline_at) THEN
  RAISE EXCEPTION 'attempt 입력판/절대 한계 불일치' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_auth_closure_accept(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_closure_accept() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_auth_closure_atomic(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_closure_atomic() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND first_effective_closure_request_id=NEW.id AND withdrawn_at=NEW.accepted_at AND disabled_at=NEW.accepted_at)
  OR EXISTS(SELECT 1 FROM seller_sessions WHERE user_id=NEW.user_id AND revoked_at IS NULL)
  OR EXISTS(SELECT 1 FROM oidc_login_transactions WHERE verified_user_id=NEW.user_id AND state IN ('pending','exchanging'))
  OR (NEW.source='webhook' AND NOT EXISTS(SELECT 1 FROM kakao_unlink_inbox WHERE user_id=NEW.user_id AND closure_request_id=NEW.id AND assignment_state='assigned' AND assigned_connection_id=NEW.kakao_connection_id)) THEN
  RAISE EXCEPTION 'so_auth_closure_atomic: 첫 효력/회수/배정 원자성 위반' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_auth_connection_snapshot(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_connection_snapshot() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_auth_consent_source(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_consent_source() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 PERFORM so_auth_lock_user(NEW.user_id);
 IF current_setting('role')='sellerorder_auth' AND NEW.action IN ('agree','decline')
  AND num_nonnulls(NEW.source_signup_receipt_id,NEW.source_reconsent_receipt_id)<>1 THEN
  RAISE EXCEPTION 'so_auth_consent_source: 신규 동의의 전용 접수 원인 필요' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_is_local_identity(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_is_local_identity(p_value text) RETURNS boolean
    LANGUAGE sql IMMUTABLE STRICT
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT lower(btrim(p_value)) ~ '^local[-_[:space:]]*test'
$$;


--
-- Name: kakao_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kakao_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    provider_app_ref text NOT NULL,
    generation bigint NOT NULL,
    state text NOT NULL,
    linked_at timestamp with time zone NOT NULL,
    unlink_confirmed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT kakao_connections_check CHECK (((state <> 'unlinked'::text) OR (unlink_confirmed_at IS NOT NULL))),
    CONSTRAINT kakao_connections_generation_check CHECK ((generation > 0)),
    CONSTRAINT kakao_connections_state_check CHECK ((state = ANY (ARRAY['linked'::text, 'unlink_pending'::text, 'unlinked'::text]))),
    CONSTRAINT local_identity_provider_namespace CHECK (((NOT public.so_is_local_identity(provider_app_ref)) OR (provider_app_ref = 'local-test:auth-1'::text)))
);

ALTER TABLE ONLY public.kakao_connections FORCE ROW LEVEL SECURITY;


--
-- Name: so_auth_current_connection(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_current_connection(p_user uuid) RETURNS public.kakao_connections
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE u users; c kakao_connections; BEGIN
 u:=so_auth_lock_user(p_user);
 SELECT * INTO c FROM kakao_connections WHERE user_id=u.id AND id=u.current_kakao_connection_id FOR UPDATE;
 IF u.disabled_at IS NOT NULL OR u.withdrawn_at IS NOT NULL OR u.kakao_disconnected_at IS NOT NULL
  OR u.first_effective_closure_request_id IS NOT NULL OR c.id IS NULL OR c.state<>'linked'
  OR EXISTS(SELECT 1 FROM account_closure_requests WHERE user_id=u.id)
  OR EXISTS(SELECT 1 FROM kakao_unlink_inbox WHERE user_id=u.id AND assignment_state='ambiguous') THEN
  RAISE EXCEPTION 'so_auth_current_connection: 종료/연결 불명 또는 무효' USING ERRCODE='23514'; END IF;
 IF public.so_is_local_identity(u.auth_subject) THEN PERFORM public.so_lock_local_identity_gate(); END IF;
 RETURN c;
END $$;


--
-- Name: so_auth_inbox_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_inbox_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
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
END $_$;


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    auth_subject text NOT NULL,
    display_name text NOT NULL,
    current_kakao_connection_id uuid,
    signup_completed_at timestamp with time zone,
    kakao_disconnected_at timestamp with time zone,
    withdrawn_at timestamp with time zone,
    disabled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    first_effective_closure_request_id uuid,
    CONSTRAINT local_identity_user_namespace CHECK (((NOT public.so_is_local_identity(auth_subject)) OR (auth_subject = ('local-test:auth-1:'::text || (id)::text))))
);

ALTER TABLE ONLY public.users FORCE ROW LEVEL SECURITY;


--
-- Name: so_auth_lock_user(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_lock_user(p_user uuid) RETURNS public.users
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE u users; BEGIN
 IF current_setting('role') IN ('sellerorder_auth','sellerorder_app') AND p_user IS DISTINCT FROM so_user_id() THEN
  RAISE EXCEPTION 'so_auth_lock_user: 다른 user 문맥' USING ERRCODE='42501'; END IF;
 SELECT * INTO u FROM users WHERE id=p_user FOR UPDATE;
 IF u.id IS NULL THEN RAISE EXCEPTION 'so_auth_lock_user: user 없음' USING ERRCODE='42501'; END IF;
 RETURN u;
END $$;


--
-- Name: so_auth_oidc_result(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_oidc_result() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE t oidc_login_transactions; BEGIN
 SELECT * INTO t FROM oidc_login_transactions WHERE id=NEW.id;
 IF t.state='completed' AND NOT EXISTS(SELECT 1 FROM seller_sessions WHERE id=t.result_session_id AND user_id=t.verified_user_id AND login_transaction_id=t.id) THEN
  RAISE EXCEPTION 'so_auth_oidc_result: 같은 거래 원인/검증 user의 결과 세션 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_auth_oidc_snapshot(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_oidc_snapshot() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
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


--
-- Name: so_auth_receipt_result(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_receipt_result() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_auth_receipt_snapshot(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_receipt_snapshot() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_auth_required_agree(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_required_agree(p_user uuid, p_snapshot uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT count(*)=2 FROM (
  SELECT DISTINCT ON(consent_kind) consent_kind,policy_version,action FROM user_consent_events
  WHERE user_id=p_user AND consent_kind IN ('terms','privacy_processing') ORDER BY consent_kind,sequence DESC
 ) e JOIN auth_consent_snapshots s ON s.id=p_snapshot
 WHERE action='agree' AND policy_version=CASE consent_kind WHEN 'terms' THEN s.terms_version ELSE s.privacy_version END
$$;


--
-- Name: so_auth_session_snapshot(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_session_snapshot() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_auth_user_snapshot(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_auth_user_snapshot() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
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


--
-- Name: so_batch_answer_counts(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_batch_answer_counts(p_seller uuid, p_batch uuid, OUT waiting integer, OUT answered integer, OUT unproven integer) RETURNS record
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT count(*) FILTER (WHERE f.state='발주전송됨')::integer,
  count(*) FILTER (WHERE f.state IN ('공급사확인','송장수령','송장오류','송장반영중','반영확인필요','발송처리완료')
   OR (f.state IN ('이행중단','수취인가림') AND EXISTS(SELECT 1 FROM public.shipments s WHERE s.seller_id=f.seller_id AND s.fulfillment_id=f.id)))::integer,
  count(*) FILTER (WHERE f.state='공급사확인' AND NOT EXISTS(SELECT 1 FROM public.supplier_replies r WHERE r.seller_id=l.seller_id AND r.batch_id=l.batch_id AND r.line_id=l.id AND r.reply_kind='confirm' AND r.result='confirmed'))::integer
 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
 WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.ended_at IS NULL
  AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
   ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) END
$$;


--
-- Name: so_batch_delivery_time(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_batch_delivery_time() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NEW.delivered_at>clock_timestamp() THEN RAISE EXCEPTION '발주서의 전달 시각은 지금보다 뒤일 수 없음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_batch_facts(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_batch_facts() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE b purchase_orders; n record; BEGIN
 SELECT * INTO b FROM purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.id;
 IF b.delivered_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=b.seller_id AND e.id=b.delivery_evidence_event_id AND e.batch_id=b.id AND e.to_state='전달됨' AND e.occurred_at=b.delivered_at AND EXISTS(SELECT 1 FROM delivery_attempts d JOIN sellers s ON s.id=d.seller_id WHERE d.seller_id=b.seller_id AND d.id=b.delivery_attempt_id AND d.batch_id=b.id AND d.confirmed_at=b.delivered_at AND d.failure_code IS NULL AND (d.provider_event_id IS NOT NULL OR d.confirmed_by=s.owner_user_id))) THEN
  RAISE EXCEPTION '유효 전달 사건/시각 불일치' USING ERRCODE='23514'; END IF;
 IF b.confirmed_at IS NOT NULL AND (NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=b.seller_id AND e.batch_id=b.id AND e.transition_id IN ('TRN-PO-11','TRN-PO-13') AND e.occurred_at=b.confirmed_at)
  OR b.frozen_at IS NULL OR NOT EXISTS(SELECT 1 FROM po_lines WHERE seller_id=b.seller_id AND batch_id=b.id)) THEN
  RAISE EXCEPTION '전체 명시 발주 확인 근거 누락' USING ERRCODE='23514'; END IF;
 -- 줄의 지금 상태는 확인완료 뒤에도 바뀐다. 셈은 확인완료가 된 transaction에서만 본다(DB.md §19.29.1).
 IF b.confirmed_at IS NOT NULL AND EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=b.seller_id AND e.batch_id=b.id AND e.transition_id IN ('TRN-PO-11','TRN-PO-13') AND e.transaction_id=pg_current_xact_id()) THEN
  SELECT * INTO n FROM so_batch_answer_counts(b.seller_id,b.id);
  IF n.waiting>0 OR n.answered=0 OR n.unproven>0 THEN RAISE EXCEPTION '전체 명시 발주 확인 근거 누락: 기다리는 줄 %건, 확인·송장 %건, 회신 없는 확인 %건',n.waiting,n.answered,n.unproven USING ERRCODE='23514'; END IF;
 END IF;
 IF TG_OP='UPDATE' AND OLD.confirmed_at IS NOT NULL AND NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at THEN RAISE EXCEPTION '최초 전체 확인 시각 불변' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_batch_maybe_sent(uuid, uuid, uuid, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_batch_maybe_sent(p_seller uuid, p_batch uuid, p_item uuid, p_at timestamp with time zone) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RETURN coalesce((SELECT p.delivered_at<=p_at FROM public.purchase_orders p WHERE p.seller_id=p_seller AND p.id=p_batch),false)
  OR EXISTS(SELECT 1 FROM public.batch_handoff_files h WHERE h.seller_id=p_seller AND h.batch_id=p_batch AND (h.superseded_at IS NULL OR h.superseded_at>p_at)
   -- 이 주문을 뺀 새 판은 이 주문과 무관하다. 든 주문을 모르는 판은 든 것으로 본다. 끝난 시각은 앱이 적는 값이라 판을 받은 때와 견주지 않는다.
   AND (EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id AND m.order_item_id=p_item)
    OR NOT EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id)))
  OR coalesce((SELECT e.to_state NOT IN ('차수열림','전송전확인','검토대기','전달실패','취소됨') OR e.to_state IN ('전달실패','취소됨') AND (SELECT (k.transition_id='TRN-PO-07' AND k.reason_code IN ('manual_handoff','post_failed','link_inactive')) IS NOT TRUE FROM public.state_events k
     WHERE k.seller_id=p_seller AND k.batch_id=p_batch AND k.to_state='전달실패' AND k.from_state<>'전달실패' AND k.recorded_at<=p_at ORDER BY k.aggregate_version DESC LIMIT 1)
    FROM public.state_events e WHERE e.seller_id=p_seller AND e.batch_id=p_batch AND e.recorded_at<=p_at ORDER BY e.aggregate_version DESC LIMIT 1),false);
END $$;


--
-- Name: so_cancel_after_stop(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_cancel_after_stop(p_seller uuid, p_claim uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=p_seller AND e.claim_id=p_claim AND e.transition_id='TRN-CAN-43')
  OR EXISTS(SELECT 1 FROM public.claims c CROSS JOIN LATERAL public.so_original_run(c.seller_id,c.order_item_id) f WHERE c.seller_id=p_seller AND c.id=p_claim AND c.cancel_state='감지됨' AND f.stopped_at IS NOT NULL)
$$;


--
-- Name: so_cancel_confirmed_once(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_cancel_confirmed_once() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RAISE EXCEPTION '처음 확인한 취소 완료 시각 변경 금지' USING ERRCODE='23514';
END $$;


--
-- Name: so_cancel_fulfillment_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_cancel_fulfillment_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; t text:=''; leaves boolean:=false; ending boolean:=false; run_event boolean:=false; item uuid; f public.fulfillment_runs; shipping public.fulfillment_runs; stop public.state_events; confirmed timestamptz; one uuid; answers boolean:=false; began text; reached text; asked boolean; late constant text[]:=ARRAY['공급사불가','송장수령','송장오류','송장반영중','반영확인필요','발송처리완료']; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  t:=NEW.transition_id; answers:=NEW.domain='fulfillment' AND NEW.to_state IN ('공급사불가','송장수령');
  leaves:=NEW.domain='cancel' AND NEW.from_state='감지됨' AND t NOT IN ('TRN-CAN-43','TRN-CAN-44'); run_event:=NEW.domain<>'cancel';
  ending:=NEW.to_state IN ('이행중단','발송처리완료','취소완료','취소거부됨','고객철회됨','출고후취소확인');
  IF NEW.domain='cancel' THEN one:=NEW.claim_id; SELECT c.order_item_id INTO item FROM public.claims c WHERE c.seller_id=s AND c.id=one;
  ELSE SELECT r.order_item_id INTO item FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.id=NEW.fulfillment_id; END IF;
 ELSIF TG_TABLE_NAME='claims' THEN item:=NEW.order_item_id; one:=NEW.id;
 ELSE item:=NEW.id; END IF;
 -- 품절이나 송장이 들어온 사건은 같은 transaction에서 공급처에 묻기 시작한 취소가 있을 때만 다시 본다. 묻는 쪽의 검사를 먼저 당겨 지났을 수 있다.
 IF answers AND NOT EXISTS(SELECT 1 FROM public.claims c JOIN public.state_events e ON e.seller_id=c.seller_id AND e.claim_id=c.id AND e.transaction_id=pg_current_xact_id() AND e.transition_id IN ('TRN-CAN-03','TRN-CAN-20','TRN-CAN-23') WHERE c.seller_id=s AND c.order_item_id=item) THEN RETURN NULL; END IF;
 IF ending THEN
  -- 이 시각에서 가림 기한을 센다. 앞날의 시각은 state_events의 CHECK가 막는다. 주문하기 전에 끝날 수 없고, 이른 시각은 받는 사람 정보를 곧바로 지우게 한다. 판매처의 시각은 초나 날짜까지만 오기도 하므로 하루까지는 받는다.
  IF NEW.occurred_at<(SELECT o.ordered_at-interval '1 day' FROM public.order_items i JOIN public.orders o ON o.seller_id=i.seller_id AND o.id=i.order_id WHERE i.seller_id=s AND i.id=item) THEN RAISE EXCEPTION '이행과 취소의 종결 시각은 주문한 때보다 하루 넘게 이를 수 없음' USING ERRCODE='23514'; END IF;
  IF NEW.to_state='발송처리완료' THEN RETURN NULL; END IF;
 END IF;
 -- 판매처의 취소는 원 이행과 견준다. 교환 재발송이 도는 중이어도 같다.
 SELECT * INTO f FROM public.so_original_run(s,item);
 -- 이 transaction에서 원 이행이 이행중단이 됐으면 그 사건.
 SELECT * INTO stop FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.to_state='이행중단' AND e.transaction_id=pg_current_xact_id();

 IF answers OR t IN ('TRN-CAN-03','TRN-CAN-20','TRN-CAN-23') THEN
  -- 공급처에 묻는 것은 지금 보내는 이행이다.
  SELECT * INTO shipping FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.order_item_id=item ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;
  -- 품절이거나 송장을 받은 뒤면 묻지 않는다. 이 transaction에 들어올 때(began)와 끝날 때(reached)를 모두 본다. 함께 이행중단이 됐으면 그 직전 상태가 끝날 때다.
  -- 들어올 때는 아니었고 출고 중지를 요청한 답으로 바뀐 것(asked)은 묻기와 답을 한 번에 저장한 것이라 받는다.
  SELECT (array_agg(e.from_state ORDER BY e.aggregate_version))[1],max(e.from_state) FILTER (WHERE e.to_state='이행중단'),bool_or(e.from_state='출고중지요청') INTO began,reached,asked
   FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=shipping.id AND e.transaction_id=pg_current_xact_id();
  reached:=coalesce(reached,CASE WHEN shipping.state='수취인가림' AND shipping.dispatched_confirmed_at IS NOT NULL THEN '발송처리완료' ELSE shipping.state END); began:=coalesce(began,reached);
  IF began=ANY(late) OR reached=ANY(late) AND asked IS NOT TRUE THEN
   IF '공급사불가' IN (began,reached) THEN RAISE EXCEPTION '품절로 답한 주문의 취소는 출고 중지를 묻지 않음' USING ERRCODE='23514'; END IF;
   RAISE EXCEPTION '송장을 받은 주문의 취소는 출고 중지를 묻지 않음' USING ERRCODE='23514'; END IF;
  IF answers THEN RETURN NULL; END IF;
  -- 보내는 중이어도 같다. 보낸 것이 확인되면 이행이 발주전송됨이 된 뒤에 묻는다(TRN-CAN-46). 보내기의 결과를 기다리는 동안은 so_send_result_guard가 먼저 막는다.
  IF (shipping.state IN ('신규','매칭필요','발주대기','발주보류')) IS NOT FALSE THEN
   IF public.so_handoff_unanswered(s,item) THEN RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
   RAISE EXCEPTION '발주를 보내기 전에는 출고 중지를 확인하지 않음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-01','TRN-CAN-02') THEN
  -- 발주를 보내기 전의 길이다. 이력이 아니라 이행의 지금 상태를 본다. 대체 공급처를 정해 발주대기로 돌아온 주문은 지난다.
  -- 살아 있는 이행이 없으면 마지막에 끝난 이행을 본다. 발송으로 끝난 주문은 ended_at이 차도 보낸 주문이다. 재발송만 이행중단으로 끝난 주문은 지금처럼 지난다(T277-253이 정한다).
  -- 원 이행을 이 transaction에서 끝냈으면 그 직전 상태가 지금 상태다.
  SELECT * INTO shipping FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.order_item_id=item ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;
  reached:=CASE WHEN shipping.id=f.id AND stop.id IS NOT NULL THEN stop.from_state WHEN shipping.state='수취인가림' AND shipping.dispatched_confirmed_at IS NOT NULL THEN '발송처리완료' ELSE shipping.state END;
  IF reached NOT IN ('신규','매칭필요','발주대기','발주보류','이행중단','수취인가림') THEN RAISE EXCEPTION '발주를 보낸 주문의 취소는 발주 전 취소로 처리할 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-39' THEN
  IF (f.state='공급사불가') IS NOT TRUE THEN RAISE EXCEPTION '품절로 답한 주문만 바로 판매처 처리로 갈 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-40' THEN
  IF (stop.transition_id='TRN-ORD-19' AND stop.occurred_at=NEW.occurred_at) IS NOT TRUE THEN RAISE EXCEPTION '품절 주문의 취소 완료는 같은 시각의 TRN-ORD-19와 함께 저장' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-42' THEN
  -- 발송으로 끝난 뒤 가린 주문도 같다. 수취인가림의 앞 상태는 두 종결 시각이 말한다. 둘 가운데 하나만 있고 그 사건과 같아야 한다(so_terminal_integrity).
  IF (f.state IN ('송장수령','송장오류','송장반영중','반영확인필요','발송처리완료') OR f.state='수취인가림' AND f.dispatched_confirmed_at IS NOT NULL OR stop.transition_id IN ('TRN-ORD-31','TRN-ORD-43','TRN-ORD-44')) IS NOT TRUE THEN RAISE EXCEPTION '송장을 받은 주문만 바로 출고됨으로 갈 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-10','TRN-CAN-38') THEN
  IF (f.stopped_at IS NULL) IS NOT TRUE THEN RAISE EXCEPTION '취소 완료로 이행이 끝난 주문의 취소는 거부나 철회로 닫을 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-22' THEN
  IF num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)=0 THEN RAISE EXCEPTION '이행이 끝나지 않은 주문은 반송 처리로 닫을 수 없음' USING ERRCODE='23514'; END IF;
  -- 가림 기한은 이 표시부터 센다. 출고됨이 되기 전의 시각이면 기한이 짧아진다.
  IF NEW.occurred_at<(SELECT max(e.occurred_at) FROM public.state_events e WHERE e.seller_id=s AND e.claim_id=NEW.claim_id AND e.to_state='출고됨') THEN RAISE EXCEPTION '반송 처리 표시는 출고됨보다 이를 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-43','TRN-CAN-44') THEN
  IF f.stopped_at IS NULL OR stop.id IS NOT NULL THEN RAISE EXCEPTION '이미 이행중단으로 끝난 주문의 새 취소만 가능한 전이' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-ORD-31','TRN-ORD-43','TRN-ORD-44') THEN
  -- 반송 처리까지 한 transaction에 표시했으면 출고후취소확인이다.
  IF NOT EXISTS(SELECT 1 FROM public.claims c JOIN public.state_events e ON e.seller_id=c.seller_id AND e.claim_id=c.id AND e.transaction_id=pg_current_xact_id() AND e.transition_id='TRN-CAN-22' WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고후취소확인')
   AND NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고됨') THEN
   RAISE EXCEPTION '송장을 받은 주문의 이행중단에는 출고됨인 취소가 필요' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-ORD-18' THEN
  PERFORM public.so_replacement_supplier_check(s,NEW.fulfillment_id);
 END IF;
 -- 이행중단으로 끝난 주문에서 감지됨을 떠나는 길은 TRN-CAN-43뿐이다. 그 이행중단과 함께 저장하는 취소는 여기서 빼고 아래가 본다.
 IF leaves AND f.stopped_at IS NOT NULL AND stop.id IS NULL THEN RAISE EXCEPTION '이미 이행중단으로 끝난 주문의 새 취소는 TRN-CAN-43·44로만 처리' USING ERRCODE='23514'; END IF;

 IF NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN RETURN NULL; END IF;
 -- 끝난 주문에 앞의 취소가 열려 있으면(반송 처리 전, 확인 필요) 새로 열지 않고 그 기록에 잇는다.
 IF f.stopped_at IS NOT NULL AND (TG_TABLE_NAME='claims' OR t IN ('TRN-CAN-43','TRN-CAN-44')) AND (SELECT count(*) FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND (c.cancel_state<>ALL(public.so_claim_terminal_states()) OR c.id=one))>1 THEN
  RAISE EXCEPTION '앞의 취소가 열려 있으면 그 기록에 이어야 함' USING ERRCODE='23514'; END IF;
 -- 이행중단과 함께 남을 수 있는 열린 취소는 반송 처리를 기다리는 출고됨뿐이다. 감지됨이 남으면 끝난 뒤에 읽힌 취소와 가를 수 없다.
 IF stop.id IS NOT NULL AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND c.cancel_state<>'출고됨' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN
  RAISE EXCEPTION '이행중단과 함께 처리하지 않은 취소가 남음' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.fulfillment_runs r JOIN public.state_events e ON e.seller_id=r.seller_id AND e.fulfillment_id=r.id WHERE r.seller_id=s AND r.order_item_id=item AND e.transition_id='TRN-ORD-18' AND e.transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '열린 취소 요청이 있으면 대체 공급처를 정할 수 없음' USING ERRCODE='23514'; END IF;
 -- 송장반영중은 결과를 확인한 뒤에, 발송처리완료는 그대로 둔다. 결과를 저장하는 쪽은 막지 않는다.
 IF f.state IN ('송장수령','송장오류','반영확인필요') AND NOT run_event THEN
  SELECT i.cancel_confirmed_at INTO confirmed FROM public.order_items i WHERE i.seller_id=s AND i.id=item;
  IF confirmed IS NOT NULL AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고됨') THEN
   RAISE EXCEPTION '취소 완료를 확인한 주문은 이행중단과 함께 저장' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;


--
-- Name: so_claim_closure_attempt(uuid, bigint, bigint, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_claim_closure_attempt(p_id uuid, p_generation bigint, p_expected bigint, p_stage text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_claim_created_at_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_claim_created_at_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION '클레임을 처음 저장한 시각 변경 금지' USING ERRCODE='23514'; END IF;
 IF current_user='sellerorder_app' THEN NEW.created_at:=clock_timestamp(); END IF;
 RETURN NEW;
END $$;


--
-- Name: so_claim_round_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_claim_round_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE before_state text; BEGIN
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION '클레임의 판매처 번호·상품주문·종류·회차 변경 금지' USING ERRCODE='23514'; END IF;
 -- 상품주문 행을 직접 잠근 뒤에 읽는다. 앞 회차를 닫는 쪽도 같은 행을 잠가야 끝나므로, 여기서 읽은 상태는 commit까지 바뀌지 않는다. 먼저 도는 trigger의 이름 순서에 기대지 않는다.
 -- 앞 회차 줄은 잠그지 않는다. 닫는 UPDATE는 클레임 줄을 먼저 잡고 상품주문을 기다리므로 서로 기다리게 된다(40P01).
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id=NEW.order_item_id FOR UPDATE;
 SELECT c.cancel_state INTO before_state FROM public.claims c WHERE c.seller_id=NEW.seller_id AND c.sales_source_id=NEW.sales_source_id AND c.external_claim_key=NEW.external_claim_key
  AND c.order_item_id=NEW.order_item_id AND c.kind=NEW.kind AND c.claim_round=NEW.claim_round-1;
 IF before_state IS NULL OR before_state NOT IN ('고객철회됨','취소거부됨') THEN RAISE EXCEPTION '같은 번호의 새 취소는 바로 앞 회차가 철회나 거부로 끝났을 때만 가능' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_claim_terminal_states(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_claim_terminal_states() RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$ SELECT ARRAY['취소완료','취소거부됨','고객철회됨','출고후취소확인','처리완료','거부완료'] $$;


--
-- Name: so_cleanup_read_snapshots(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_cleanup_read_snapshots(p_limit integer) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE n integer:=0; m integer:=0; t timestamptz:=clock_timestamp(); r record; BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 OR public.so_seller_id() IS NULL THEN RAISE EXCEPTION '읽기 snapshot 정리 seller/제한 필요' USING ERRCODE='22023'; END IF;
 FOR r IN SELECT id FROM public.read_snapshots WHERE seller_id=public.so_seller_id() AND expires_at<=t AND payload_purged_at IS NULL ORDER BY expires_at,id FOR UPDATE SKIP LOCKED LIMIT p_limit LOOP
  -- 빠진 주문은 할 일과 상품을 가리킨다. 둘보다 먼저 지운다.
  DELETE FROM public.read_snapshot_excluded_orders WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_dispatches WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_tasks WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_product_list_items WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_products WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_connection_rows WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_coverage WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  UPDATE public.read_snapshot_tokens SET after_position=NULL WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  UPDATE public.read_snapshots SET payload_purged_at=t,actor_user_id=NULL,visibility_digest=NULL,work_from=NULL,work_to=NULL,
   display_from=NULL,display_to=NULL,connection_token_id=NULL,connection_row_count=NULL,build_xid=NULL,mvcc_snapshot=NULL,excluded_order_count=NULL
   WHERE seller_id=public.so_seller_id() AND id=r.id;
  n:=n+1;
 END LOOP;
 -- 이관 전 이미 parent를 잃은 판1 token도 같은 끝단에서 지운다. 후보 전체 중 최대 p_limit건.
 FOR r IN WITH roots AS MATERIALIZED(
   SELECT id,forget_at,false AS legacy FROM public.read_snapshots WHERE seller_id=public.so_seller_id() AND forget_at<=t AND payload_purged_at IS NOT NULL ORDER BY forget_at,id FOR UPDATE SKIP LOCKED LIMIT p_limit),
  orphans AS MATERIALIZED(
   SELECT id,forget_at,true AS legacy FROM public.read_snapshot_tokens WHERE seller_id=public.so_seller_id() AND snapshot_id IS NULL AND forget_at<=t ORDER BY forget_at,id FOR UPDATE SKIP LOCKED LIMIT p_limit)
  SELECT * FROM (SELECT * FROM roots UNION ALL SELECT * FROM orphans) candidates ORDER BY forget_at,id LIMIT p_limit LOOP
  IF r.legacy THEN DELETE FROM public.read_snapshot_tokens WHERE seller_id=public.so_seller_id() AND id=r.id;
  ELSE DELETE FROM public.read_snapshots WHERE seller_id=public.so_seller_id() AND id=r.id; END IF;
  m:=m+1;
 END LOOP;
 RETURN n+m;
END $$;


--
-- Name: so_closed_batch_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_closed_batch_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 -- 검사를 IMMEDIATE로 당기고 사건을 상태보다 먼저 쓰면 그 사이에 줄과 배정이 들어온다. 이미 취소된 차수에서만 세야 그 뒤의 넣기를 위 두 함수가 막는다.
 IF (SELECT p.state FROM public.purchase_orders p WHERE p.seller_id=NEW.seller_id AND p.id=NEW.batch_id) IS DISTINCT FROM '취소됨' THEN
  RAISE EXCEPTION '차수를 닫은 사건은 취소됨으로 바꾼 뒤에 기록' USING ERRCODE='23514'; END IF;
 IF cardinality(public.so_handoff_open_items(NEW.seller_id,NEW.batch_id))>0 THEN
  RAISE EXCEPTION '남은 발주 줄이 있는 차수는 취소할 수 없음' USING ERRCODE='23514'; END IF;
 -- 확정할 때 제외한 주문은 남은 줄이 아니지만 배정은 남아 있을 수 있다.
 IF EXISTS(SELECT 1 FROM public.po_assignments a WHERE a.seller_id=NEW.seller_id AND a.batch_id=NEW.batch_id) THEN
  RAISE EXCEPTION '배정이 남은 차수는 취소할 수 없음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_closure_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_closure_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_collection_evidence(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_collection_evidence() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE e exceptions; eid uuid; sid uuid; n integer; recovered integer; BEGIN
 eid:=(to_jsonb(NEW)->>CASE WHEN TG_TABLE_NAME='exceptions' THEN 'id' ELSE 'exception_id' END)::uuid; sid:=NEW.seller_id;
 SELECT * INTO e FROM exceptions WHERE seller_id=sid AND id=eid;
 IF e.id IS NULL THEN RETURN NULL; END IF;
 IF e.kind<>'collection_delayed' THEN
  IF EXISTS(SELECT 1 FROM exception_job_evidence WHERE seller_id=sid AND exception_id=eid) THEN RAISE EXCEPTION '수집 지연 외 Job 근거 금지' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 SELECT count(*) FILTER(WHERE role='opening_skip'),count(*) FILTER(WHERE role='resolving_success') INTO n,recovered FROM exception_job_evidence WHERE seller_id=sid AND exception_id=eid;
 IF n<>2 OR recovered<>(CASE WHEN e.state='자동해소됨' THEN 1 ELSE 0 END) THEN RAISE EXCEPTION '수집 지연 발생2/해소1 근거 필요' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM exception_job_evidence v JOIN jobs j ON j.seller_id=v.seller_id AND j.id=v.job_id JOIN state_events se ON se.seller_id=v.seller_id AND se.id=v.state_event_id
  WHERE v.seller_id=sid AND v.exception_id=eid AND (j.connection_id IS DISTINCT FROM e.cause_id OR j.kind<>e.read_operation_kind OR se.job_id IS DISTINCT FROM j.id
   OR (v.role='opening_skip' AND (se.transition_id NOT IN ('TRN-JOB-20','TRN-JOB-21') OR se.reason_code IS DISTINCT FROM 'read_deadline_passed' OR se.actor_type<>'system'))
   OR (v.role='resolving_success' AND se.to_state<>'성공'))) THEN RAISE EXCEPTION '수집 지연 Job/종류/원 사건 소속 위반' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' AND TG_TABLE_NAME='exceptions' AND NOT EXISTS(SELECT 1 FROM exception_job_evidence v JOIN state_events se ON se.seller_id=v.seller_id AND se.id=v.state_event_id
   WHERE v.seller_id=sid AND v.exception_id=eid AND v.role='opening_skip' AND se.transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '두 번째 skip과 예외 발생은 같은 transaction' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='exception_job_evidence' AND to_jsonb(NEW)->>'role'='resolving_success' AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=sid AND id=(to_jsonb(NEW)->>'state_event_id')::uuid AND transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '성공과 자동 해소 근거는 같은 transaction' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_command_actor_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_command_actor_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_command_terminal_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_command_terminal_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF (OLD.state IN ('completed','failed') AND (NEW.state,NEW.result_code) IS DISTINCT FROM (OLD.state,OLD.result_code)) OR (OLD.state='received' AND NEW.state='pending')
    OR (NEW.runner_device_id,NEW.device_key_generation,NEW.recovery_epoch,NEW.issuance_key,NEW.issued_at,NEW.not_after) IS DISTINCT FROM (OLD.runner_device_id,OLD.device_key_generation,OLD.recovery_epoch,OLD.issuance_key,OLD.issued_at,OLD.not_after) THEN
    RAISE EXCEPTION '명령 발급 snapshot/terminal 결과 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;


--
-- Name: so_complete_account_closure(uuid, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_complete_account_closure(p_id uuid, p_expected bigint) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE c account_closure_requests; BEGIN
 PERFORM so_auth_lock_user(so_user_id());
 SELECT * INTO c FROM account_closure_requests WHERE user_id=so_user_id() AND id=p_id FOR UPDATE;
 IF c.id IS NULL OR p_expected IS DISTINCT FROM c.attempt_sequence THEN RETURN false; END IF;
 IF c.state='completed' THEN RETURN true; END IF;
 UPDATE account_closure_requests SET state='completed',completed_at=clock_timestamp() WHERE id=c.id;
 RETURN true;
END $$;


--
-- Name: so_complete_file_inspection(uuid, text, text, text, text, text, bigint, text, text[], text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_complete_file_inspection(p_file uuid, p_object_key text, p_local_temp_ref text, p_content_hash text, p_state text, p_media_type text, p_byte_size bigint, p_catalog_ref text, p_codes text[], p_paths text[]) RETURNS timestamp with time zone
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_seller_id(); f public.file_assets; due timestamptz; at timestamptz; codes text[]; paths text[];
BEGIN
 IF p_catalog_ref IS NULL OR p_codes IS NULL OR p_paths IS NULL OR array_ndims(p_codes)>1 OR array_ndims(p_paths)>1 OR cardinality(p_codes)<>cardinality(p_paths)
  OR array_position(p_codes,NULL) IS NOT NULL OR array_position(p_paths,NULL) IS NOT NULL OR btrim(p_media_type)='' OR char_length(p_media_type)>100
  OR (p_state='사용가능' AND cardinality(p_codes)=0 AND p_media_type IS NOT NULL AND p_byte_size IS NOT NULL
   OR p_state='거절됨' AND cardinality(p_codes) BETWEEN 1 AND 100) IS NOT TRUE THEN
  RAISE EXCEPTION '파일 검사 결과 값 위반' USING ERRCODE='23514',CONSTRAINT='file_inspection_input'; END IF;
 SELECT * INTO f FROM public.file_assets WHERE seller_id=s AND id=p_file FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '판매자 파일 없음' USING ERRCODE='42501'; END IF;
 -- 잠금을 기다리는 사이의 만료·삭제를 다시 본다. 기한 식은 expired_asset_access와 같다.
 due:=CASE WHEN f.retention_fixed_at IS NOT NULL THEN f.delete_due_at WHEN public.so_asset_has_targets(f.id) THEN public.so_asset_retention_due(f.id) ELSE f.delete_due_at END;
 at:=clock_timestamp();
 IF f.deleted_at IS NOT NULL OR due<=at THEN RAISE EXCEPTION '만료되거나 삭제된 파일' USING ERRCODE='55000',CONSTRAINT='file_inspection_closed'; END IF;
 IF (f.object_key,f.local_temp_ref,f.content_hash) IS DISTINCT FROM (p_object_key,p_local_temp_ref,p_content_hash) THEN
  RAISE EXCEPTION '검사한 파일과 등록한 파일 불일치' USING ERRCODE='23514',CONSTRAINT='file_inspection_identity'; END IF;
 IF f.inspection_error_catalog_ref IS NOT NULL THEN
  -- 응답을 잃은 완료의 재요청. 같은 결과면 처음 시각을 돌려주고 아무것도 쓰지 않는다.
  SELECT coalesce(array_agg(code ORDER BY position),'{}'),coalesce(array_agg(path ORDER BY position),'{}') INTO codes,paths FROM public.file_inspection_errors WHERE seller_id=s AND asset_id=f.id;
  IF (f.inspection_state,f.verified_media_type,f.verified_byte_size,f.inspection_error_catalog_ref,codes,paths) IS DISTINCT FROM (p_state,p_media_type,p_byte_size,p_catalog_ref,ARRAY(SELECT unnest(p_codes)),ARRAY(SELECT unnest(p_paths))) THEN
   RAISE EXCEPTION '이미 끝난 검사와 다른 결과' USING ERRCODE='23514',CONSTRAINT='file_inspection_conflict'; END IF;
  RETURN f.checked_at;
 END IF;
 IF f.inspection_state<>'검사중' OR f.checked_at IS NOT NULL THEN
  RAISE EXCEPTION '검사 중이 아닌 파일' USING ERRCODE='55000',CONSTRAINT='file_inspection_closed'; END IF;
 INSERT INTO public.file_inspection_errors(seller_id,asset_id,position,code,path)
  SELECT s,f.id,e.position,e.code,e.path FROM unnest(p_codes,p_paths) WITH ORDINALITY e(code,path,position);
 UPDATE public.file_assets SET inspection_state=p_state,verified_media_type=p_media_type,verified_byte_size=p_byte_size,inspection_error_catalog_ref=p_catalog_ref,checked_at=at,updated_at=at WHERE seller_id=s AND id=f.id;
 RETURN at;
END $$;


--
-- Name: so_confirm_consent_receipt(uuid, text, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_confirm_consent_receipt(p_session uuid, p_kind text, p_key uuid, p_digest text) RETURNS TABLE(receipt_id uuid, state text, http_status integer, result_code text, seller_id uuid, result_session_id uuid, auth_action text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_confirmation_due_at(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_confirmation_due_at(p_run uuid) RETURNS timestamp with time zone
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT CASE WHEN x.started_at IS NOT NULL THEN least(greatest(f.confirmation_wait_until,x.started_at+make_interval(mins=>coalesce(s.confirmation_due_minutes,120))),
  (SELECT max(e.occurred_at) FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id AND p.state='무응답'
    JOIN public.state_events e ON e.seller_id=p.seller_id AND e.batch_id=p.id AND e.to_state='무응답' WHERE l.seller_id=f.seller_id AND l.order_item_id=f.order_item_id AND l.fulfillment_id=f.id AND l.ended_at IS NULL HAVING max(e.occurred_at)>=x.started_at)) END
 FROM public.fulfillment_runs f JOIN public.suppliers s ON s.seller_id=f.seller_id AND s.id=f.supplier_id CROSS JOIN LATERAL (SELECT public.so_confirmation_started_at(f.id) started_at) x
 WHERE f.id=p_run AND f.state='발주전송됨'
$$;


--
-- Name: so_confirmation_started_at(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_confirmation_started_at(p_run uuid) RETURNS timestamp with time zone
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT greatest((SELECT max(p.delivered_at) FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=f.seller_id AND l.order_item_id=f.order_item_id AND l.fulfillment_id=f.id AND l.ended_at IS NULL),
  (SELECT max(e.occurred_at) FROM public.state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND e.transition_id IN ('TRN-ORD-29','TRN-ORD-30')))
 FROM public.fulfillment_runs f WHERE f.id=p_run
$$;


--
-- Name: so_confirmation_wait_clear(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_confirmation_wait_clear() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN NEW.confirmation_wait_until:=NULL; RETURN NEW; END $$;


--
-- Name: so_confirmation_wait_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_confirmation_wait_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE r public.fulfillment_runs; started timestamptz; BEGIN
 SELECT * INTO r FROM public.fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.id;
 IF r.state IS DISTINCT FROM '발주전송됨' THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=r.seller_id AND e.fulfillment_id=r.id AND e.transition_id IN ('TRN-ORD-08','TRN-ORD-29','TRN-ORD-30') AND e.transaction_id=pg_current_xact_id())
  AND NOT EXISTS(SELECT 1 FROM public.po_lines l JOIN public.state_events e ON e.seller_id=l.seller_id AND e.batch_id=l.batch_id AND e.to_state='전달됨' AND e.transition_id NOT IN ('TRN-PO-37','TRN-PO-40') AND e.transaction_id=pg_current_xact_id()
   WHERE l.seller_id=r.seller_id AND l.order_item_id=r.order_item_id AND l.fulfillment_id=r.id AND l.ended_at IS NULL) THEN
  RAISE EXCEPTION '다음 발주 시각은 답을 기다리기 시작할 때만 정함' USING ERRCODE='23514'; END IF;
 IF r.confirmation_wait_until IS NULL THEN RETURN NULL; END IF;
 started:=public.so_confirmation_started_at(r.id);
 IF started IS NULL OR r.confirmation_wait_until<=started THEN RAISE EXCEPTION '다음 발주 시각은 기다리기 시작한 때보다 뒤여야 함' USING ERRCODE='23514'; END IF;
 IF (r.confirmation_wait_until AT TIME ZONE 'Asia/Seoul')::date>((started AT TIME ZONE 'Asia/Seoul')::date+interval '1 year')::date THEN RAISE EXCEPTION '다음 발주 시각은 KST 날짜로 1년 안이어야 함' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_consent_head_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_consent_head_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='DELETE' OR to_regclass('pg_temp.so_consent_activation') IS NULL THEN
  RAISE EXCEPTION 'so_consent_head_guard: 활성화 함수만 head 변경 가능' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='pg_temp.so_consent_activation'::regclass AND relowner='sellerorder_owner'::regrole)
  OR NOT EXISTS(SELECT 1 FROM pg_temp.so_consent_activation WHERE snapshot_id=NEW.current_snapshot_id) THEN
  RAISE EXCEPTION 'so_consent_head_guard: 활성화 근거 불일치' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_cost_boundary(timestamp with time zone, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_cost_boundary(p_previous timestamp with time zone, p_at timestamp with time zone) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF p_at IS NULL OR NOT isfinite(p_at) OR (p_previous IS NOT NULL AND (NOT isfinite(p_previous) OR p_at<=p_previous)) THEN
  RAISE EXCEPTION '공급가 서버 시각 경계 재시도' USING ERRCODE='40001';
 END IF;
END $$;


--
-- Name: so_create_batch_template_snapshot(uuid, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_create_batch_template_snapshot(p_batch uuid, p_expected bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE b public.purchase_orders; t public.supplier_template_versions; sid uuid:=public.so_seller_id(); result uuid;
 root_tables text[]; root_ids uuid[]; check_tables text[]; check_ids uuid[]; line_fact record; need_units boolean:=false; need_units_required boolean:=false; need_name boolean:=false; units numeric; component_count integer; sku_suppliers integer;
BEGIN
 SELECT * INTO b FROM public.purchase_orders WHERE seller_id=sid AND id=p_batch;
 IF b.id IS NULL THEN RAISE EXCEPTION '차수 범위 밖' USING ERRCODE='42501'; END IF;
 SELECT array_agg(tbl ORDER BY rank,id),array_agg(id ORDER BY rank,id) INTO root_tables,root_ids FROM (
  SELECT DISTINCT tbl,id,public.so_mutation_rank(tbl) rank FROM (
   SELECT 'suppliers'::text tbl,b.supplier_id id UNION SELECT 'purchase_orders',b.id
   UNION SELECT 'order_items',order_item_id FROM public.po_lines WHERE seller_id=sid AND batch_id=b.id AND ended_at IS NULL
   UNION SELECT 'sale_options',i.sale_option_id FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id WHERE l.seller_id=sid AND l.batch_id=b.id AND l.ended_at IS NULL AND i.sale_option_id IS NOT NULL
   UNION SELECT 'products',o.product_id FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id WHERE l.seller_id=sid AND l.batch_id=b.id AND l.ended_at IS NULL) q) r;
 PERFORM public.so_lock_mutation_roots(root_tables,root_ids);
 SELECT * INTO b FROM public.purchase_orders WHERE seller_id=sid AND id=p_batch;
 IF b.mutation_revision IS DISTINCT FROM p_expected OR b.frozen_at IS NOT NULL THEN RAISE EXCEPTION '차수 생성 전제 판 충돌/동결됨' USING ERRCODE='40001'; END IF;
 -- 잠금 뒤 변경된 상품/옵션 소속을 옛 root 집합으로 받아들이지 않는다.
 SELECT array_agg(tbl ORDER BY rank,id),array_agg(id ORDER BY rank,id) INTO check_tables,check_ids FROM (
  SELECT DISTINCT tbl,id,public.so_mutation_rank(tbl) rank FROM (
   SELECT 'suppliers'::text tbl,b.supplier_id id UNION SELECT 'purchase_orders',b.id
   UNION SELECT 'order_items',order_item_id FROM public.po_lines WHERE seller_id=sid AND batch_id=b.id AND ended_at IS NULL
   UNION SELECT 'sale_options',i.sale_option_id FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id WHERE l.seller_id=sid AND l.batch_id=b.id AND l.ended_at IS NULL AND i.sale_option_id IS NOT NULL
   UNION SELECT 'products',o.product_id FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id WHERE l.seller_id=sid AND l.batch_id=b.id AND l.ended_at IS NULL) q) r;
 IF (root_tables,root_ids) IS DISTINCT FROM (check_tables,check_ids) THEN RAISE EXCEPTION '생성 root 집합 변경' USING ERRCODE='40001'; END IF;
 SELECT v.* INTO t FROM public.suppliers s JOIN public.supplier_template_versions v ON v.seller_id=s.seller_id AND v.id=s.current_template_version_id WHERE s.seller_id=sid AND s.id=b.supplier_id;
 IF t.id IS NOT NULL THEN
  SELECT coalesce(bool_or(value->>'binding'='unit_quantity'),false),coalesce(bool_or(value->>'binding'='unit_quantity' AND (value->>'required')::boolean),false),coalesce(bool_or(value->>'binding'='supplier_item_name' AND (value->>'required')::boolean),false) INTO need_units,need_units_required,need_name FROM jsonb_array_elements(t.column_specs);
 END IF;
 INSERT INTO public.batch_template_snapshots(seller_id,batch_id,supplier_id,batch_revision,template_version_id,template_revision,rule_format_version,batch_date)
 VALUES(sid,b.id,b.supplier_id,b.mutation_revision,t.id,t.revision,t.rule_format_version,(b.scheduled_at AT TIME ZONE 'Asia/Seoul')::date) RETURNING id INTO result;
 FOR line_fact IN SELECT x.id line_id,x.order_item_id,i.sale_option_id,i.quantity,o.mutation_revision,n.item_name,x.supplier_id line_supplier,f.supplier_id run_supplier
 FROM public.po_lines x JOIN public.order_items i ON i.seller_id=x.seller_id AND i.id=x.order_item_id
 JOIN public.fulfillment_runs f ON f.seller_id=x.seller_id AND f.id=x.fulfillment_id
 LEFT JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
 LEFT JOIN public.sale_option_supplier_items n ON n.seller_id=o.seller_id AND n.sale_option_id=o.id AND n.supplier_id=b.supplier_id
 WHERE x.seller_id=sid AND x.batch_id=b.id AND x.ended_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=x.seller_id AND e.batch_id=x.batch_id AND e.order_item_id=x.order_item_id AND e.line_id=x.id AND (e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')) ORDER BY x.id LOOP
  SELECT count(*)::integer,max(c.units)::numeric,count(DISTINCT k.supplier_id)::integer INTO component_count,units,sku_suppliers FROM public.option_components c LEFT JOIN public.skus k ON k.seller_id=c.seller_id AND k.id=c.sku_id WHERE c.seller_id=sid AND c.sale_option_id=line_fact.sale_option_id;
  IF component_count=0 THEN RAISE EXCEPTION '구성 없는 주문은 MAPPING_INCOMPLETE로 먼저 제외 필요' USING ERRCODE='23514'; END IF;
  -- 어느 공급처에 보낼지는 이행이 정한다. 상품·옵션의 공급처는 다음 주문의 기본값이라 여기서 견주지 않는다(DB.md §16.2).
  IF line_fact.line_supplier IS DISTINCT FROM b.supplier_id OR line_fact.run_supplier IS DISTINCT FROM b.supplier_id THEN RAISE EXCEPTION '생성 행의 이행 공급처 불일치' USING ERRCODE='23514'; END IF;
  -- SKU의 공급처가 차수와 달라도 서로 같으면 한 곳에 함께 보낼 수 있다. 비어 있는 SKU는 견주지 않는다. 구성끼리 갈렸을 때만 막는다.
  IF sku_suppliers>1 THEN
   RAISE EXCEPTION '구성 SKU의 다른 공급처로 분할 발주 불가' USING ERRCODE='23514'; END IF;
  IF need_name AND line_fact.item_name IS NULL THEN RAISE EXCEPTION '양식 필수 공급처 품목명 누락: 먼저 제외/예외 원자 저장 필요' USING ERRCODE='23514'; END IF;
  units:=NULL;
  IF need_units THEN
   IF component_count=1 THEN
    SELECT c.units::numeric*line_fact.quantity INTO units FROM public.option_components c WHERE c.seller_id=sid AND c.sale_option_id=line_fact.sale_option_id;
   ELSE units:=NULL; END IF;
   IF need_units_required AND units IS NULL THEN RAISE EXCEPTION '필수 낱개 수량 미정: 해당 주문 제외/예외 원자 저장 필요' USING ERRCODE='23514'; END IF;
  END IF;
  INSERT INTO public.batch_template_line_snapshots(seller_id,batch_id,snapshot_id,line_id,order_item_id,sale_option_id,option_revision,supplier_item_name_text,order_quantity_text,unit_quantity_text)
  VALUES(sid,b.id,result,line_fact.line_id,line_fact.order_item_id,line_fact.sale_option_id,line_fact.mutation_revision,line_fact.item_name,line_fact.quantity::text,units::text);
 END LOOP;
 RETURN result;
END $$;


--
-- Name: so_discard_evidence_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_discard_evidence_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE e state_events;
BEGIN
  IF NEW.state<>'폐기됨' THEN RETURN NULL; END IF;
  SELECT * INTO e FROM state_events WHERE seller_id=NEW.seller_id AND id=NEW.discard_event_id;
  IF e.intake_id IS DISTINCT FROM NEW.id OR e.to_state<>'폐기됨' OR e.policy_revision=''
    OR e.aggregate_version<>NEW.version OR
    NOT ((e.transition_id='TRN-INT-05' AND NEW.discarded_at=e.occurred_at AND e.actor_type='owner')
      OR (e.transition_id='TRN-INT-06' AND NEW.discarded_at=NEW.payment_due_at AND e.occurred_at>=NEW.discarded_at AND e.recorded_at>NEW.payment_due_at)
      OR (e.transition_id='TRN-INT-10' AND NEW.seller_confirmed_at IS NULL AND NEW.discarded_at=NEW.auto_discard_due_at
        AND e.occurred_at=NEW.discarded_at AND e.actor_type='system' AND EXISTS(SELECT 1 FROM outbox_events WHERE seller_id=NEW.seller_id AND event_id=e.id AND topic='intake.auto_discarded')))
  THEN RAISE EXCEPTION '폐기 사건/정책/알림 시계 불일치' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;


--
-- Name: so_discard_intake(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_discard_intake(p_id uuid, p_mode text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF p_mode IS NULL OR p_mode NOT IN ('auto','payment') THEN RAISE EXCEPTION '자동 정리는 auto/payment만 허용' USING ERRCODE='42501'; END IF;
 RETURN so_discard_intake_owner(p_id,p_mode);
END $$;


--
-- Name: so_discard_intake_manual(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_discard_intake_manual(p_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM sellers WHERE id=so_seller_id() AND owner_user_id=so_user_id()) THEN RAISE EXCEPTION '판매자 owner만 수동 폐기' USING ERRCODE='42501'; END IF;
 RETURN so_discard_intake_owner(p_id,'manual');
END $$;


--
-- Name: so_discard_intake_owner(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_discard_intake_owner(p_id uuid, p_mode text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_retention_context(); i intakes; e uuid:=gen_random_uuid(); t timestamptz; effective timestamptz; tr text; actor uuid;
BEGIN
  SELECT * INTO i FROM intakes WHERE seller_id=s AND id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '판매자 대상 없음' USING ERRCODE='42501'; END IF;
  t:=clock_timestamp();
  IF i.state='폐기됨' THEN RETURN i.discard_event_id; END IF;
  IF p_mode IN ('auto','manual') AND public.so_intake_discard_rule(i.state,i.seller_confirmed_at,i.auto_discard_due_at,i.payment_due_at,t)='TRN-INT-10' THEN
    effective:=i.auto_discard_due_at; tr:='TRN-INT-10';
  ELSIF p_mode='payment' AND public.so_intake_discard_rule(i.state,i.seller_confirmed_at,i.auto_discard_due_at,i.payment_due_at,t)='TRN-INT-06' THEN effective:=i.payment_due_at; tr:='TRN-INT-06';
  ELSIF p_mode='manual' AND i.state='확인필요' AND EXISTS(SELECT 1 FROM sellers WHERE id=s AND owner_user_id=public.so_user_id()) THEN
    effective:=t; tr:='TRN-INT-05'; actor:=public.so_user_id();
  ELSE RAISE EXCEPTION '폐기 기한/현재 상태 불일치' USING ERRCODE='23514'; END IF;
  UPDATE intakes SET state='폐기됨',version=version+1,discarded_at=effective,discard_event_id=e,discard_reason=tr,updated_at=t WHERE id=i.id;
  INSERT INTO state_events(id,seller_id,domain,intake_id,transition_id,from_state,to_state,actor_type,actor_id,occurred_at,recorded_at,policy_revision,correlation_id,aggregate_version)
    VALUES(e,s,'intake',i.id,tr,i.state,'폐기됨',CASE WHEN actor IS NULL THEN 'system' ELSE 'owner' END,actor,effective,t,public.so_retention_policy(),e,i.version+1);
  IF tr='TRN-INT-10' THEN INSERT INTO outbox_events(seller_id,event_id,topic,payload_version,payload_redacted)
    VALUES(s,e,'intake.auto_discarded','1',jsonb_build_object('intake_id',i.id)); END IF;
  RETURN e;
END $$;


--
-- Name: so_dispatch_owner_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_dispatch_owner_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE o jsonb:=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) END; n jsonb:=to_jsonb(NEW); k text; c public.supplier_closed_days; copied boolean; src text; BEGIN
 IF TG_OP='UPDATE' THEN
  FOREACH k IN ARRAY ARRAY['product_id','supplier_id','workplace','schedule_id','closed_day_id','scope'] LOOP
   IF o->k IS DISTINCT FROM n->k THEN RAISE EXCEPTION '일정과 쉬는 날의 주인 변경 금지' USING ERRCODE='23514'; END IF; END LOOP;
  IF o->>'retired_at' IS NOT NULL AND o IS DISTINCT FROM n THEN RAISE EXCEPTION '끝난 발주 시각과 쉬는 날은 고치지 않음' USING ERRCODE='23514'; END IF;
 END IF;
 IF TG_TABLE_NAME='product_schedules' THEN
  copied:=NEW.set_by='counterparty' OR coalesce(o->>'set_by'='counterparty',false);
  IF TG_OP='INSERT' AND NEW.supplier_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.suppliers WHERE seller_id=NEW.seller_id AND id=NEW.supplier_id AND kind='self') THEN RAISE EXCEPTION '자체 출고는 내 발주 시각을 씀' USING ERRCODE='23514'; END IF;
  IF NEW.workplace THEN PERFORM public.so_lock_dispatch_calendar(true); END IF;
 ELSIF TG_TABLE_NAME='schedule_slots' THEN
  -- 달력을 먼저 잡고 일정 행을 잡는다. 거꾸로면 번호를 올리는 쪽과 교착이 난다. 주인은 바뀌지 않으므로 먼저 읽어도 된다.
  IF EXISTS(SELECT 1 FROM public.product_schedules WHERE seller_id=NEW.seller_id AND id=NEW.schedule_id AND workplace) THEN PERFORM public.so_lock_dispatch_calendar(true); END IF;
  SELECT h.set_by='counterparty' INTO copied FROM public.product_schedules h WHERE h.seller_id=NEW.seller_id AND h.id=NEW.schedule_id FOR SHARE;
 ELSIF TG_TABLE_NAME='supplier_closed_days' THEN
  copied:=NEW.set_by='counterparty' OR coalesce(o->>'set_by'='counterparty',false);
  IF NEW.scope<>'suppliers' THEN PERFORM public.so_lock_dispatch_calendar(true); END IF;
 ELSE
  -- 쉬는 날을 끝내는 쪽이 먼저면 기다렸다가 거부한다. 더하는 쪽이 먼저면 끝내는 쪽이 기다린다.
  SELECT * INTO c FROM public.supplier_closed_days WHERE seller_id=NEW.seller_id AND id=NEW.closed_day_id FOR SHARE; copied:=c.set_by='counterparty';
  IF TG_OP='INSERT' AND c.id IS NOT NULL THEN
   IF c.retired_at IS NOT NULL THEN RAISE EXCEPTION '끝난 쉬는 날에 공급처를 더하지 않음' USING ERRCODE='23514'; END IF;
   SELECT d.source INTO src FROM public.supplier_dispatch_sources d WHERE d.seller_id=NEW.seller_id AND d.supplier_id=NEW.supplier_id;
   IF src<>c.set_by THEN RAISE EXCEPTION '그 공급처가 쓰는 값이 아닌 쉬는 날' USING ERRCODE='23514'; END IF;
   IF copied AND EXISTS(SELECT 1 FROM public.supplier_closed_day_targets WHERE seller_id=c.seller_id AND closed_day_id=c.id) THEN RAISE EXCEPTION '받아 둔 쉬는 날의 공급처는 하나' USING ERRCODE='23514'; END IF;
  END IF;
 END IF;
 IF copied AND current_user<>'sellerorder_owner' THEN RAISE EXCEPTION '공급처가 등록한 발주 시각과 쉬는 날은 고칠 수 없음' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_dispatch_registered_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_dispatch_registered_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE j jsonb:=to_jsonb(NEW); h public.product_schedules; sups uuid[]:='{}'; BEGIN
 IF TG_TABLE_NAME='supplier_closed_day_targets' THEN sups:=ARRAY[NEW.supplier_id];
 ELSIF TG_TABLE_NAME='supplier_closed_days' AND j->>'scope'='suppliers' THEN
  SELECT coalesce(array_agg(t.supplier_id),'{}') INTO sups FROM public.supplier_closed_day_targets t WHERE t.seller_id=NEW.seller_id AND t.closed_day_id=NEW.id AND t.retired_at IS NULL;
 ELSE
  SELECT * INTO h FROM public.product_schedules x WHERE x.seller_id=NEW.seller_id AND CASE TG_TABLE_NAME WHEN 'schedule_slots' THEN x.id=(j->>'schedule_id')::uuid WHEN 'supplier_closed_days' THEN x.workplace ELSE x.id=NEW.id END;
  IF (h.id IS NULL OR h.workplace OR h.set_by='counterparty') AND NOT EXISTS(SELECT 1 FROM public.schedule_slots q WHERE q.seller_id=h.seller_id AND q.schedule_id=h.id AND q.enabled AND q.retired_at IS NULL) THEN
   RAISE EXCEPTION '등록한 발주 시각은 하나는 켜져 있어야 함' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='product_schedules' AND h.supplier_id IS NOT NULL THEN sups:=ARRAY[h.supplier_id]; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.supplier_closed_day_targets t JOIN public.supplier_closed_days c ON c.seller_id=t.seller_id AND c.id=t.closed_day_id AND c.retired_at IS NULL
   LEFT JOIN public.product_schedules p ON p.seller_id=t.seller_id AND p.supplier_id=t.supplier_id
   WHERE t.seller_id=NEW.seller_id AND t.supplier_id=ANY(sups) AND t.retired_at IS NULL AND c.set_by<>coalesce(p.set_by,'seller')) THEN RAISE EXCEPTION '발주 시각과 쉬는 날을 정한 사람이 다름' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_dispatch_slot_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_dispatch_slot_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE at timestamptz:=clock_timestamp(); today date:=(at AT TIME ZONE 'Asia/Seoul')::date; b public.purchase_orders; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  SELECT * INTO b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  -- 비운 뒤에 사건을 쓴다. 비움은 되돌릴 수 없으므로 여기서 본 것이 commit 때도 그대로다.
  IF b.slot_released IS NOT TRUE THEN RAISE EXCEPTION '일정이나 공급처를 바꿔 닫은 취소는 예정 시각을 비운 뒤에 기록' USING ERRCODE='23514'; END IF;
  -- 시각 조건은 일정 변경(41)에만 있다. 공급처나 상품 연결을 바꿔 빈 차수(42)는 시각이 지났어도 닫는다.
  IF NEW.transition_id='TRN-PO-41' AND b.scheduled_at<=at THEN RAISE EXCEPTION '발주 시각이 지난 차수는 일정 변경으로 취소하지 않음' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.slot_released OR NEW.advanced_from_at IS NOT NULL THEN RAISE EXCEPTION '새 차수의 예정 시각 표시 금지' USING ERRCODE='23514'; END IF;
  IF NOT isfinite(NEW.scheduled_at) THEN RAISE EXCEPTION '예정 시각은 유한한 시각' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.slot_released IS DISTINCT FROM OLD.slot_released AND NOT (NEW.slot_released AND OLD.state='차수열림' AND NEW.state='취소됨' AND OLD.frozen_at IS NULL AND NEW.scheduled_at=OLD.scheduled_at) THEN
  RAISE EXCEPTION '열린 차수를 취소할 때만 예정 시각을 비움' USING ERRCODE='23514'; END IF;
 IF NEW.advanced_from_at IS DISTINCT FROM OLD.advanced_from_at OR NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at THEN
  IF NOT (OLD.advanced_from_at IS NULL AND NEW.advanced_from_at IS NOT DISTINCT FROM OLD.scheduled_at AND OLD.state='차수열림' AND NEW.state='전송전확인' AND OLD.frozen_at IS NULL
   AND (OLD.scheduled_at AT TIME ZONE 'Asia/Seoul')::date>today AND NEW.scheduled_at<=at AND (NEW.scheduled_at AT TIME ZONE 'Asia/Seoul')::date=today) THEN
   RAISE EXCEPTION '예정 시각은 뒤 날짜의 발주를 미리 보낼 때만 지금으로 바꿈' USING ERRCODE='23514'; END IF;
 END IF;
 IF OLD.state='차수열림' AND NEW.state='전송전확인' AND (NEW.scheduled_at AT TIME ZONE 'Asia/Seoul')::date>today THEN
  RAISE EXCEPTION '뒤 날짜의 발주는 지금 시각의 발주로 바꿔 보냄' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_dispatch_wait_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_dispatch_wait_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN RAISE EXCEPTION '기다리기로 고른 때는 한 번만 남김' USING ERRCODE='23514'; END $$;


--
-- Name: so_event_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_event_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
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
END $_$;


--
-- Name: so_exception_supplier(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_exception_supplier() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.supplier_id IS DISTINCT FROM OLD.supplier_id THEN RAISE EXCEPTION '예외의 공급처 변경 금지' USING ERRCODE='23514'; END IF;
  -- 다른 종류로 만든 예외에는 그때의 공급처를 알 근거가 없다. 채워 넣지 않고 막는다.
  IF NEW.kind IS DISTINCT FROM OLD.kind AND 'template_required_missing' IN (OLD.kind,NEW.kind) THEN RAISE EXCEPTION '양식 누락 예외의 종류 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 -- 이 열을 모르는 서버가 비워 두면 그 주문의 진행 중인 이행에서 읽는다.
 IF NEW.kind='template_required_missing' AND NEW.supplier_id IS NULL AND NEW.cause_domain='order_item' THEN
  SELECT f.supplier_id INTO NEW.supplier_id FROM public.fulfillment_runs f WHERE f.seller_id=NEW.seller_id AND f.order_item_id=NEW.cause_id AND f.ended_at IS NULL;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: so_file_inspection_consistent(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_file_inspection_consistent() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE f public.file_assets; r jsonb:=to_jsonb(CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END); n integer; last integer;
BEGIN
 SELECT * INTO f FROM public.file_assets WHERE seller_id=(r->>'seller_id')::uuid AND id=(r->>TG_ARGV[0])::uuid;
 IF NOT FOUND THEN RETURN NULL; END IF; -- 부모 없는 자식은 FK가 거부한다.
 SELECT count(*),coalesce(max(position),0) INTO n,last FROM public.file_inspection_errors WHERE seller_id=f.seller_id AND asset_id=f.id;
 IF n<>last THEN RAISE EXCEPTION '파일 검사 오류 순서가 1부터 이어지지 않음' USING ERRCODE='23514'; END IF;
 IF (n>0) IS DISTINCT FROM (f.inspection_error_catalog_ref IS NOT NULL AND f.inspection_state='거절됨') THEN
  RAISE EXCEPTION '파일 검사 상태와 오류 불일치' USING ERRCODE='23514'; END IF;
 IF f.inspection_error_catalog_ref='file-inspection-v1' AND EXISTS(SELECT 1 FROM public.file_inspection_errors WHERE seller_id=f.seller_id AND asset_id=f.id AND code='INSPECTION_IMAGE_TOO_LARGE') THEN
  RAISE EXCEPTION '검사 목록에 없는 코드' USING ERRCODE='23514',CONSTRAINT='file_inspection_catalog_code'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_file_inspection_error_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_file_inspection_error_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NOT EXISTS(SELECT 1 FROM public.file_assets WHERE seller_id=NEW.seller_id AND id=NEW.asset_id AND inspection_state='검사중' AND checked_at IS NULL AND deleted_at IS NULL) THEN
   RAISE EXCEPTION '검사 중인 파일에만 오류 기록' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='DELETE' AND EXISTS(SELECT 1 FROM public.file_assets WHERE seller_id=OLD.seller_id AND id=OLD.asset_id AND inspection_state='파기됨' AND deleted_at IS NOT NULL) THEN RETURN OLD; END IF;
 RAISE EXCEPTION '파일 검사 오류 변경 금지' USING ERRCODE='23514';
END $$;


--
-- Name: so_file_inspection_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_file_inspection_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.inspection_error_catalog_ref IS NOT NULL THEN RAISE EXCEPTION '검사 결과를 갖춘 파일 등록 금지' USING ERRCODE='23514'; END IF;
  IF NEW.preview_object_key IS NOT NULL THEN RAISE EXCEPTION '미리보기를 갖춘 파일 등록 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF (NEW.id,NEW.seller_id,NEW.purpose,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.seller_id,OLD.purpose,OLD.created_at) THEN
  RAISE EXCEPTION '파일의 판매자·용도·등록 시각 변경 금지' USING ERRCODE='23514'; END IF;
 -- 미리보기 참조는 검사 중에 한 번 적고, 객체 삭제를 확인한 정리에서 한 번 비운다. 다른 값의 변경과 섞지 않는다.
 IF NEW.preview_object_key IS DISTINCT FROM OLD.preview_object_key THEN
  IF (NEW.object_key,NEW.local_temp_ref,NEW.content_hash,NEW.inspection_state,NEW.inspection_error_catalog_ref,NEW.verified_media_type,NEW.verified_byte_size,NEW.checked_at,NEW.deleted_at,NEW.retention_fixed_at,NEW.delete_due_at)
   IS NOT DISTINCT FROM (OLD.object_key,OLD.local_temp_ref,OLD.content_hash,OLD.inspection_state,OLD.inspection_error_catalog_ref,OLD.verified_media_type,OLD.verified_byte_size,OLD.checked_at,OLD.deleted_at,OLD.retention_fixed_at,OLD.delete_due_at)
   AND (OLD.preview_object_key IS NULL AND OLD.inspection_state='검사중' AND OLD.checked_at IS NULL AND OLD.deleted_at IS NULL AND OLD.retention_fixed_at IS NULL
    OR NEW.preview_object_key IS NULL AND OLD.retention_fixed_at IS NOT NULL
     AND EXISTS(SELECT 1 FROM public.retention_steps s WHERE s.seller_id=OLD.seller_id AND s.target_kind='asset' AND s.target_id=OLD.id AND s.stage='object' AND s.basis_at=OLD.delete_due_at AND s.state<>'completed'))
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION '미리보기 참조 변경 금지' USING ERRCODE='23514';
 END IF;
 IF (NEW.object_key,NEW.local_temp_ref,NEW.content_hash,NEW.inspection_state,NEW.inspection_error_catalog_ref,NEW.verified_media_type,NEW.verified_byte_size,NEW.checked_at)
  IS NOT DISTINCT FROM (OLD.object_key,OLD.local_temp_ref,OLD.content_hash,OLD.inspection_state,OLD.inspection_error_catalog_ref,OLD.verified_media_type,OLD.verified_byte_size,OLD.checked_at) THEN RETURN NEW; END IF;
 -- 원본 삭제를 확인한 정리. 아직 끝나지 않은 객체 단계가 있는 파일만 참조와 상세를 비운다.
 IF NEW.inspection_state='파기됨' AND NEW.deleted_at IS NOT NULL AND NEW.object_key IS NULL AND NEW.local_temp_ref IS NULL AND NEW.inspection_error_catalog_ref IS NULL
  AND (NEW.content_hash,NEW.verified_media_type,NEW.verified_byte_size,NEW.checked_at) IS NOT DISTINCT FROM (OLD.content_hash,OLD.verified_media_type,OLD.verified_byte_size,OLD.checked_at)
  AND NEW.retention_fixed_at IS NOT NULL
  AND EXISTS(SELECT 1 FROM public.retention_steps s WHERE s.seller_id=NEW.seller_id AND s.target_kind='asset' AND s.target_id=NEW.id AND s.stage='object' AND s.basis_at=NEW.delete_due_at AND s.state<>'completed')
 THEN RETURN NEW; END IF;
 IF (NEW.object_key,NEW.local_temp_ref,NEW.content_hash) IS DISTINCT FROM (OLD.object_key,OLD.local_temp_ref,OLD.content_hash) THEN
  RAISE EXCEPTION '등록한 파일 원본 교체 금지' USING ERRCODE='23514'; END IF;
 IF OLD.inspection_state<>'검사중' OR OLD.checked_at IS NOT NULL OR OLD.deleted_at IS NOT NULL OR NEW.inspection_error_catalog_ref IS NULL THEN
  RAISE EXCEPTION '파일 검사 결과 변경 금지' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_file_preview_delete_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_file_preview_delete_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
 RAISE EXCEPTION '미리보기 삭제를 확인하지 않은 파일 행 삭제 금지' USING ERRCODE='55000',CONSTRAINT='file_preview_undeleted';
END $$;


--
-- Name: so_file_retention_write_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_file_retention_write_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
  IF TG_OP='INSERT' AND current_user='sellerorder_app' THEN NEW.created_at:=clock_timestamp(); END IF;
  IF TG_OP='UPDATE' AND NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION '파일 최초 생성 시각 변경 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' AND OLD.retention_fixed_at IS NOT NULL AND ROW(NEW.retention_fixed_at,NEW.delete_due_at) IS DISTINCT FROM ROW(OLD.retention_fixed_at,OLD.delete_due_at) THEN
    RAISE EXCEPTION 'PII 완료 세대의 파일 기한 변경 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' AND OLD.retention_fixed_at IS NOT NULL AND ROW(NEW.object_key,NEW.local_temp_ref,NEW.content_hash) IS DISTINCT FROM ROW(OLD.object_key,OLD.local_temp_ref,OLD.content_hash)
    AND (current_user<>'sellerorder_owner' OR NEW.object_key IS NOT NULL OR NEW.local_temp_ref IS NOT NULL OR NEW.content_hash IS DISTINCT FROM OLD.content_hash) THEN
    RAISE EXCEPTION 'PII 완료 세대의 파일 원본 교체 금지' USING ERRCODE='23514'; END IF;
  IF current_user<>'sellerorder_owner' AND NEW.retention_fixed_at IS NOT NULL AND
    (TG_OP='INSERT' OR NEW.retention_fixed_at IS DISTINCT FROM OLD.retention_fixed_at) THEN
    RAISE EXCEPTION '파일 보관 기준 고정은 제한 PII 경로 필요' USING ERRCODE='42501'; END IF;
  IF TG_OP='UPDATE' AND OLD.deleted_at IS NOT NULL AND ROW(NEW.object_key,NEW.local_temp_ref,NEW.deleted_at) IS DISTINCT FROM ROW(OLD.object_key,OLD.local_temp_ref,OLD.deleted_at) THEN
    RAISE EXCEPTION '삭제된 객체 참조 재생성 금지' USING ERRCODE='23514'; END IF;
  IF current_user<>'sellerorder_owner' AND NEW.deleted_at IS NOT NULL AND
    (TG_OP='INSERT' OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at) THEN
    RAISE EXCEPTION '객체 완료는 제한 확인 경로 필요' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;


--
-- Name: so_finish_asset_preview_purge(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_finish_asset_preview_purge(p_step uuid, p_preview_object_key text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_retention_context(); r public.retention_steps; f public.file_assets;
BEGIN
 SELECT * INTO r FROM public.retention_steps WHERE seller_id=s AND id=p_step AND stage='object' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '판매자 객체 단계 없음' USING ERRCODE='42501'; END IF;
 IF r.state='completed' THEN RETURN; END IF;
 SELECT * INTO f FROM public.file_assets WHERE seller_id=s AND id=r.target_id AND retention_fixed_at IS NOT NULL AND delete_due_at=r.basis_at FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '객체 단계의 DB PII 완료 세대 불일치' USING ERRCODE='55000'; END IF;
 IF f.preview_object_key IS NULL THEN RETURN; END IF; -- 응답을 잃은 확인의 재요청
 IF f.preview_object_key IS DISTINCT FROM p_preview_object_key THEN
  RAISE EXCEPTION '지운 객체와 미리보기 참조 불일치' USING ERRCODE='23514',CONSTRAINT='file_preview_conflict'; END IF;
 UPDATE public.file_assets SET preview_object_key=NULL,updated_at=clock_timestamp() WHERE seller_id=s AND id=f.id;
END $$;


--
-- Name: so_finish_asset_purge(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_finish_asset_purge(p_step uuid, p_error_code text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_retention_context(); r retention_steps;
BEGIN
  SELECT * INTO r FROM retention_steps WHERE seller_id=s AND id=p_step AND stage='object' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '판매자 객체 단계 없음' USING ERRCODE='42501'; END IF;
  IF r.state='completed' THEN RETURN; END IF;
  IF NOT EXISTS(SELECT 1 FROM file_assets WHERE seller_id=s AND id=r.target_id AND retention_fixed_at IS NOT NULL AND delete_due_at=r.basis_at) THEN
    RAISE EXCEPTION '객체 단계의 DB PII 완료 세대 불일치' USING ERRCODE='55000'; END IF;
  IF p_error_code IS NULL THEN
    UPDATE file_assets SET object_key=NULL,local_temp_ref=NULL,deleted_at=coalesce(deleted_at,clock_timestamp()),inspection_state='파기됨',inspection_error_catalog_ref=NULL WHERE seller_id=s AND id=r.target_id;
    DELETE FROM file_inspection_errors WHERE seller_id=s AND asset_id=r.target_id;
    UPDATE retention_steps SET state='completed',attempts=attempts+1,error_code=NULL,completed_at=clock_timestamp() WHERE id=r.id;
  ELSE
    UPDATE retention_steps SET state='failed',attempts=attempts+1,error_code=p_error_code WHERE id=r.id;
  END IF;
END $$;


--
-- Name: so_finish_closure_attempt(uuid, bigint, bigint, text, text, text, text, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_finish_closure_attempt(p_attempt uuid, p_generation bigint, p_expected bigint, p_outcome text, p_error text, p_ledger_ref text, p_ledger_revision text, p_retry_at timestamp with time zone) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_form_selection_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_form_selection_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE chosen record; BEGIN
 IF TG_OP='UPDATE' THEN
  IF (NEW.id,NEW.seller_id,NEW.form_id,NEW.listing_id,NEW.sale_option_id,NEW.selected_mapping_rule_id,NEW.selected_mapping_revision,NEW.selected_quantity_multiplier,NEW.selected_product_id)
   IS DISTINCT FROM (OLD.id,OLD.seller_id,OLD.form_id,OLD.listing_id,OLD.sale_option_id,OLD.selected_mapping_rule_id,OLD.selected_mapping_revision,OLD.selected_quantity_multiplier,OLD.selected_product_id) THEN
   RAISE EXCEPTION 'so_form_selection_guard: 선택 원본 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN
  RAISE EXCEPTION 'so_form_selection_guard: 판매자 문맥 불일치' USING ERRCODE='42501'; END IF;
 SELECT m.id,m.revision,m.quantity_multiplier,o.product_id INTO chosen
 FROM public.mapping_rules m JOIN public.sale_options o ON (o.seller_id,o.id)=(m.seller_id,m.sale_option_id)
 JOIN public.products p ON (p.seller_id,p.id)=(o.seller_id,o.product_id)
 JOIN public.sales_listings l ON (l.seller_id,l.id)=(m.seller_id,m.listing_id)
 WHERE m.seller_id=NEW.seller_id AND m.listing_id=NEW.listing_id AND m.sale_option_id=NEW.sale_option_id
  AND m.retired_at IS NULL AND l.retired_at IS NULL AND o.retired_at IS NULL AND p.retired_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'so_form_selection_guard: 현재 선택/매핑 불일치' USING ERRCODE='23514'; END IF;
 NEW.selected_mapping_rule_id:=chosen.id; NEW.selected_mapping_revision:=chosen.revision;
 NEW.selected_quantity_multiplier:=chosen.quantity_multiplier; NEW.selected_product_id:=chosen.product_id;
 RETURN NEW;
END $$;


--
-- Name: so_freeze_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_freeze_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE parent uuid; seller uuid; frozen boolean;
BEGIN
  IF TG_OP='DELETE' AND public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN OLD; END IF;
  IF TG_OP='DELETE' THEN parent:=OLD.batch_id; seller:=OLD.seller_id; ELSE parent:=NEW.batch_id; seller:=NEW.seller_id; END IF;
  SELECT frozen_at IS NOT NULL INTO frozen FROM purchase_orders WHERE seller_id=seller AND id=parent FOR SHARE;
  IF frozen AND (TG_OP<>'UPDATE' OR (to_jsonb(NEW)-'ended_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'ended_at'-'updated_at')) THEN
    RAISE EXCEPTION '전송 확정 차수의 포함 목록 수정 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;


--
-- Name: so_g09_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_g09_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE parent_ok boolean; BEGIN
 IF TG_OP='DELETE' AND current_user='sellerorder_owner' AND so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN
  IF TG_TABLE_NAME IN ('job_input_snapshots','job_input_statuses','job_input_targets','job_target_observations') THEN
   SELECT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope WHERE table_name='jobs' AND id=OLD.job_id) INTO parent_ok;
   IF NOT parent_ok THEN RAISE EXCEPTION '공유 Job의 고정 입력 일부 삭제 금지: T277-27 관계 분리 필요' USING ERRCODE='55000'; END IF;
  END IF;
  RETURN OLD;
 END IF;
 RAISE EXCEPTION '불변 입력/근거 수정·삭제 금지' USING ERRCODE='23514';
END $$;


--
-- Name: so_handoff_direct_batch(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_handoff_direct_batch(p_seller uuid, p_batch uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=p_seller AND p.id=p_batch AND p.frozen_at IS NOT NULL AND p.channel_snapshot<>'self')
$$;


--
-- Name: so_handoff_download_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_handoff_download_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE f public.batch_handoff_files; BEGIN
 IF TG_OP<>'INSERT' THEN
  IF TG_OP='DELETE' AND public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION '발주 파일을 받은 기록 수정·삭제 금지' USING ERRCODE='23514'; END IF;
 -- 판 행만 잠근다. 대체와는 서로 기다리고 차수는 잡지 않는다.
 SELECT * INTO f FROM public.batch_handoff_files WHERE seller_id=NEW.seller_id AND batch_id=NEW.batch_id AND id=NEW.file_id FOR SHARE;
 IF f.id IS NULL THEN RAISE EXCEPTION '이 차수의 발주 파일 판 없음' USING ERRCODE='42501'; END IF;
 IF f.superseded_at IS NOT NULL THEN RAISE EXCEPTION '새 파일로 바뀐 발주 파일은 받을 수 없음' USING ERRCODE='23514',CONSTRAINT='handoff_file_superseded'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.file_assets a WHERE a.seller_id=f.seller_id AND a.id=f.asset_id AND a.deleted_at IS NULL AND num_nonnulls(a.object_key,a.local_temp_ref)>0) THEN
  RAISE EXCEPTION '보관 기간이 지난 발주 파일은 받을 수 없음' USING ERRCODE='23514',CONSTRAINT='handoff_file_expired'; END IF;
 NEW.downloaded_at:=clock_timestamp(); RETURN NEW;
END $$;


--
-- Name: so_handoff_event_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_handoff_event_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; t text:=NEW.transition_id; b public.purchase_orders; d public.delivery_attempts; h public.batch_handoff_files; items uuid[]; remaining uuid[]; item uuid; reached bigint; BEGIN
 -- 검사를 IMMEDIATE로 당기고 사건을 상태보다 먼저 쓰면 아래 조건을 본 뒤에 나머지를 바꿀 수 있다. 상태를 이미 옮긴 뒤에만 센다.
 SELECT CASE WHEN NEW.batch_id IS NOT NULL THEN (SELECT p.version FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id)
  WHEN NEW.claim_id IS NOT NULL THEN (SELECT c.version FROM public.claims c WHERE c.seller_id=s AND c.id=NEW.claim_id)
  ELSE (SELECT f.version FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=NEW.fulfillment_id) END INTO reached;
 IF (reached>=NEW.aggregate_version) IS NOT TRUE THEN RAISE EXCEPTION '사건은 상태를 바꾼 뒤에 기록' USING ERRCODE='23514'; END IF;
 -- 판매처의 거부나 철회를 조회로 확인한 결과다. 커넥터와 시스템은 모두 system으로 적는다.
 IF t IN ('TRN-CAN-32','TRN-CAN-33','TRN-CAN-34','TRN-CAN-35','TRN-CAN-36','TRN-CAN-37') THEN
  IF NEW.actor_type<>'system' THEN RAISE EXCEPTION '판매처의 취소 거부와 철회는 조회한 시스템만 기록' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 IF NEW.batch_id IS NOT NULL THEN SELECT * INTO b FROM public.purchase_orders WHERE seller_id=s AND id=NEW.batch_id; END IF;
 IF t IN ('TRN-PO-17','TRN-CAN-24','TRN-RET-18') THEN
  SELECT * INTO d FROM public.delivery_attempts WHERE seller_id=s AND mark_event_id=NEW.id;
  IF d.id IS NULL OR NEW.actor_type<>'owner' OR (d.confirmed_by,d.confirmed_at,d.batch_id,d.claim_id) IS DISTINCT FROM (NEW.actor_id,NEW.occurred_at,NEW.batch_id,NEW.claim_id) THEN
   RAISE EXCEPTION '전달함 사건과 판매자 표시 기록 불일치' USING ERRCODE='23514'; END IF;
 END IF;
 IF t='TRN-PO-17' THEN
  SELECT * INTO h FROM public.batch_handoff_files WHERE seller_id=s AND id=d.handoff_file_id;
  items:=public.so_handoff_file_items(s,h.asset_id); remaining:=public.so_handoff_open_items(s,NEW.batch_id);
  -- 다시 보내다 실패한 차수에는 전달된 뒤 끝난 줄(대체 공급처)이 있을 수 있다. 그 줄은 남은 줄이 아니지만 파일에는 들어 있다.
  IF EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.batch_id=NEW.batch_id AND e.to_state='전달됨' AND e.aggregate_version<NEW.aggregate_version) THEN
   SELECT coalesce(array_agg(x ORDER BY x),'{}') INTO items FROM unnest(items) x WHERE x=ANY(remaining) OR NOT EXISTS(SELECT 1 FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
     JOIN public.state_events e ON e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND e.to_state='발주전송됨' WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.order_item_id=x AND l.ended_at IS NOT NULL AND e.occurred_at<=l.ended_at);
  END IF;
  IF h.id IS NULL OR h.superseded_at IS NOT NULL OR items IS DISTINCT FROM remaining THEN RAISE EXCEPTION '전달함은 지금 받은 발주 파일로만 가능' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL AND l.order_item_id=ANY(items)
    AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=l.fulfillment_id AND e.to_state='발주전송됨')) THEN
   RAISE EXCEPTION '전달함에는 파일에 든 모든 주문의 발주전송됨 필요' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.state_events e ON e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.transition_id='TRN-ORD-08' AND e.transaction_id=pg_current_xact_id()
    JOIN public.claims c ON c.seller_id=l.seller_id AND c.order_item_id=l.order_item_id AND c.kind='cancel' AND c.cancel_state='감지됨' WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL) THEN
   RAISE EXCEPTION '전달함과 함께 취소의 출고 중지 요청 필요' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-25' THEN
  IF EXISTS(SELECT 1 FROM public.batch_handoff_files x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id) THEN RAISE EXCEPTION '발주 파일을 받은 차수의 전달함은 TRN-PO-17만 허용' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-08' THEN
  -- 이 사건이 나온 전달실패가 묻는 중이었는가. 같은 transaction의 뒤 단계가 조건을 지워도 앞의 상태로 본다.
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.batch_id=NEW.batch_id AND e.to_state='전달됨' AND e.aggregate_version<NEW.aggregate_version)
   AND EXISTS(SELECT 1 FROM public.batch_handoff_files x JOIN public.asset_order_items m ON m.seller_id=x.seller_id AND m.asset_id=x.asset_id
    JOIN public.fulfillment_runs f ON f.seller_id=m.seller_id AND f.order_item_id=m.order_item_id JOIN public.claims c ON c.seller_id=m.seller_id AND c.order_item_id=m.order_item_id AND c.kind='cancel'
    WHERE x.seller_id=s AND x.batch_id=NEW.batch_id
     AND (x.superseded_event_id IS NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.id=x.superseded_event_id AND e.aggregate_version>NEW.aggregate_version))
     AND (f.state='발주대기' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.from_state='발주대기' AND (e.transaction_id=pg_current_xact_id() OR e.recorded_at>=x.created_at)))
     AND (c.cancel_state='감지됨' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.claim_id=c.id AND e.from_state='감지됨' AND e.transition_id NOT IN ('TRN-CAN-17','TRN-CAN-32') AND e.transaction_id=pg_current_xact_id()))) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 다시 보낼 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-PO-33','TRN-PO-34') THEN
  SELECT * INTO h FROM public.batch_handoff_files WHERE seller_id=s AND batch_id=NEW.batch_id AND superseded_event_id=NEW.id;
  IF NEW.actor_type<>'owner' OR h.id IS NULL OR b.delivered_at IS NOT NULL THEN RAISE EXCEPTION '아직 전하지 않았다는 답은 대표가 받은 파일 하나에만 가능' USING ERRCODE='23514'; END IF;
  items:=public.so_handoff_file_items(s,h.asset_id); remaining:=public.so_handoff_open_items(s,NEW.batch_id);
  IF items<@remaining OR (t='TRN-PO-33')<>(cardinality(remaining)>0) THEN RAISE EXCEPTION '답 뒤에 남은 주문과 전이가 맞지 않음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM unnest(items) x(item) WHERE x.item<>ALL(remaining) AND NOT public.so_handoff_removed_by_cancel(s,NEW.batch_id,x.item,h.created_at,pg_current_xact_id())) THEN
   RAISE EXCEPTION '받은 파일 뒤에 줄을 끝낸 취소가 없는 주문은 뺄 수 없음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.claims c JOIN public.fulfillment_runs f ON f.seller_id=c.seller_id AND f.order_item_id=c.order_item_id AND f.state='발주대기' WHERE c.seller_id=s AND c.order_item_id=ANY(remaining) AND c.kind='cancel' AND c.cancel_state='감지됨') THEN
   RAISE EXCEPTION '취소가 감지된 주문을 모두 빼야 함' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_assignments a JOIN public.po_lines l ON l.seller_id=a.seller_id AND l.id=a.line_id WHERE a.seller_id=s AND a.batch_id=NEW.batch_id AND l.ended_at IS NOT NULL) THEN
   RAISE EXCEPTION '끝난 줄의 배정이 남아 있음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-PO-35','TRN-PO-36') THEN
  IF NEW.actor_type<>'system' OR cardinality(public.so_handoff_open_items(s,NEW.batch_id))>0 THEN RAISE EXCEPTION '보낼 상품주문이 하나도 없는 차수만 시스템이 취소' USING ERRCODE='23514'; END IF;
  -- 받은 파일이 살아 있으면 이미 전했을 수 있다. 전달된 적이 있으면 물을 것이 없다.
  IF b.delivered_at IS NULL AND EXISTS(SELECT 1 FROM public.batch_handoff_files x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id AND x.superseded_at IS NULL) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 판매자가 답해야 끝나는 차수' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-38' THEN
  IF NEW.actor_type<>'owner' OR b.channel_snapshot='self' OR b.mode_snapshot='automatic' THEN RAISE EXCEPTION '자동 발주와 자체 출고가 아닌 차수만 대표가 뺄 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-39' THEN
  -- 전달실패가 된 자동 발주는 저절로 나가지 않으므로 뺄 수 있다.
  IF NEW.actor_type<>'owner' OR NOT public.so_handoff_direct_batch(s,NEW.batch_id) THEN RAISE EXCEPTION '파일로 전할 차수만 대표가 뺄 수 있음' USING ERRCODE='23514'; END IF;
  -- 대체된 판을 받은 기록도 센다. 이미 전한 파일의 주문이 다음 발주로 또 나가지 않게 한다.
  IF b.delivered_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.batch_handoff_downloads x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id) THEN
   RAISE EXCEPTION '발주 파일을 받은 차수는 뺄 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-ORD-05' OR NEW.domain='cancel' AND NEW.from_state='감지됨' THEN
  -- 답을 기다리는 취소(DB.md §23.5). 전송중에도 같다. 차수가 전달됐거나 판이 대체됐으면 답한 것이다.
  IF NEW.claim_id IS NOT NULL THEN SELECT order_item_id INTO item FROM public.claims WHERE seller_id=s AND id=NEW.claim_id;
  ELSE SELECT order_item_id INTO item FROM public.fulfillment_runs WHERE seller_id=s AND id=NEW.fulfillment_id; END IF;
  IF EXISTS(SELECT 1 FROM public.asset_order_items m JOIN public.batch_handoff_files x ON x.seller_id=m.seller_id AND x.asset_id=m.asset_id AND x.superseded_at IS NULL
    JOIN public.purchase_orders p ON p.seller_id=x.seller_id AND p.id=x.batch_id AND p.delivered_at IS NULL JOIN public.fulfillment_runs f ON f.seller_id=m.seller_id AND f.order_item_id=m.order_item_id
    WHERE m.seller_id=s AND m.order_item_id=item
     AND (f.state='발주대기' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.from_state='발주대기' AND (e.transaction_id=pg_current_xact_id() OR e.recorded_at>=x.created_at)))) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;


--
-- Name: so_handoff_file_items(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_handoff_file_items(p_seller uuid, p_asset uuid) RETURNS uuid[]
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT coalesce(array_agg(order_item_id ORDER BY order_item_id),'{}') FROM public.asset_order_items WHERE seller_id=p_seller AND asset_id=p_asset
$$;


--
-- Name: so_handoff_file_valid(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_handoff_file_valid() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; p public.batch_handoff_files; items uuid[]; before uuid[]; BEGIN
 IF TG_OP='UPDATE' THEN
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.id=NEW.superseded_event_id AND e.batch_id=NEW.batch_id AND e.transition_id IN ('TRN-PO-33','TRN-PO-34') AND e.transaction_id=pg_current_xact_id()) THEN
   RAISE EXCEPTION '발주 파일 대체에 같은 transaction의 답 사건 필요' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 IF NOT public.so_handoff_direct_batch(s,NEW.batch_id) OR NOT EXISTS(SELECT 1 FROM public.purchase_orders b WHERE b.seller_id=s AND b.id=NEW.batch_id AND b.state='전달실패') THEN
  RAISE EXCEPTION '직접 전달을 기다리는 확정 차수만 발주 파일을 받을 수 있음' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.file_assets f WHERE f.seller_id=s AND f.id=NEW.asset_id AND f.purpose='batch_export' AND f.contains_pii AND f.inspection_state='사용가능' AND f.deleted_at IS NULL) THEN
  RAISE EXCEPTION '검사를 마친 발주 파일만 허용' USING ERRCODE='23514'; END IF;
 items:=public.so_handoff_file_items(s,NEW.asset_id);
 IF cardinality(items)=0 OR items IS DISTINCT FROM public.so_handoff_open_items(s,NEW.batch_id) THEN
  RAISE EXCEPTION '발주 파일의 상품주문이 남은 발주 줄과 다름' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
   WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL AND l.order_item_id=ANY(items) AND (f.state IN ('발주보류','이행중단')
    OR (f.state='발주대기' AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=l.order_item_id AND c.kind='cancel' AND c.cancel_state='감지됨')))) THEN
  RAISE EXCEPTION '취소가 감지됐거나 멈춘 주문은 발주 파일에 넣지 않음' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.batch_handoff_downloads d WHERE d.seller_id=s AND d.batch_id=NEW.batch_id AND d.file_id=NEW.id) THEN
  RAISE EXCEPTION '받은 기록이 없는 발주 파일 판 금지' USING ERRCODE='23514'; END IF;
 IF NEW.prior_file_id IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO p FROM public.batch_handoff_files WHERE seller_id=s AND id=NEW.prior_file_id;
 before:=public.so_handoff_file_items(s,p.asset_id);
 IF p.file_no IS DISTINCT FROM NEW.file_no-1 OR p.superseded_at IS NULL OR NOT items<@before OR cardinality(items)>=cardinality(before) THEN
  RAISE EXCEPTION '새 발주 파일은 대체된 바로 앞 판에서 주문을 뺀 것만 허용' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(before) x(item) WHERE x.item<>ALL(items) AND NOT public.so_handoff_item_removed(s,NEW.batch_id,x.item,p.created_at)) THEN
  RAISE EXCEPTION '앞 판 뒤에 취소되거나 다른 공급처로 옮긴 주문만 뺄 수 있음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_handoff_file_write(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_handoff_file_write() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='DELETE' THEN
  IF public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION '발주 파일 판 삭제 금지' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.superseded_at IS NOT NULL OR NEW.superseded_event_id IS NULL OR (to_jsonb(NEW)-'superseded_at'-'superseded_event_id') IS DISTINCT FROM (to_jsonb(OLD)-'superseded_at'-'superseded_event_id') THEN
   RAISE EXCEPTION '발주 파일 판은 대체 표시 한 번만 허용' USING ERRCODE='23514'; END IF;
  NEW.superseded_at:=clock_timestamp(); RETURN NEW; END IF;
 IF num_nonnulls(NEW.superseded_at,NEW.superseded_event_id)>0 THEN RAISE EXCEPTION '대체된 발주 파일 판으로 시작 금지' USING ERRCODE='23514'; END IF;
 -- 차수 행을 잠그지만 말고 쓴다. 잠그기만 하면 REPEATABLE READ에서 뒤에 온 "빼기"가 이 판을 보지 못한 채 지나간다.
 UPDATE public.purchase_orders SET updated_at=clock_timestamp() WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
 IF NOT FOUND THEN RAISE EXCEPTION '발주 파일 판의 차수 없음' USING ERRCODE='42501'; END IF;
 -- 파일에 상품주문을 더하는 쪽(자산 FOR KEY SHARE)과 서로 기다린다.
 PERFORM 1 FROM public.file_assets WHERE seller_id=NEW.seller_id AND id=NEW.asset_id FOR UPDATE;
 NEW.created_at:=clock_timestamp(); RETURN NEW;
END $$;


--
-- Name: so_handoff_item_removed(uuid, uuid, uuid, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_handoff_item_removed(p_seller uuid, p_batch uuid, p_item uuid, p_after timestamp with time zone) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT public.so_handoff_removed_by_cancel(p_seller,p_batch,p_item,p_after,NULL)
  OR EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
   WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.order_item_id=p_item AND l.ended_at>p_after
    AND (f.supplier_id<>p.supplier_id OR EXISTS(SELECT 1 FROM public.po_lines n WHERE n.seller_id=l.seller_id AND n.fulfillment_id=l.fulfillment_id AND n.batch_id<>l.batch_id AND n.created_at>l.ended_at)
     -- 상품 연결을 바꾸거나 풀어 뺀 주문이다. 공급처가 같고 아직 다른 차수에 들지 않았어도 근거가 된다.
     OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.recorded_at>p_after AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47'))))
$$;


--
-- Name: so_handoff_mark_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_handoff_mark_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'updated_at') THEN RAISE EXCEPTION '전달함 기록 수정 금지' USING ERRCODE='23514'; END IF;
 ELSIF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.id=NEW.mark_event_id AND e.transition_id IN ('TRN-PO-17','TRN-CAN-24','TRN-RET-18')
   AND (e.batch_id,e.claim_id) IS NOT DISTINCT FROM (NEW.batch_id,NEW.claim_id) AND e.transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '전달함 기록에 같은 transaction의 전달함 사건 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_handoff_membership_seal(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_handoff_membership_seal() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 PERFORM 1 FROM public.file_assets WHERE seller_id=NEW.seller_id AND id=NEW.asset_id FOR KEY SHARE;
 IF EXISTS(SELECT 1 FROM public.batch_handoff_files h WHERE h.seller_id=NEW.seller_id AND h.asset_id=NEW.asset_id) THEN
  RAISE EXCEPTION '내려준 발주 파일의 상품주문 추가 금지' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_handoff_open_items(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_handoff_open_items(p_seller uuid, p_batch uuid) RETURNS uuid[]
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT coalesce(array_agg(DISTINCT l.order_item_id ORDER BY l.order_item_id),'{}') FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.ended_at IS NULL
   AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
    ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) END
$$;


--
-- Name: so_handoff_removed_by_cancel(uuid, uuid, uuid, timestamp with time zone, xid8); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_handoff_removed_by_cancel(p_seller uuid, p_batch uuid, p_item uuid, p_after timestamp with time zone, p_transaction xid8) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT EXISTS(SELECT 1 FROM public.po_lines l
  JOIN public.state_events o ON o.seller_id=l.seller_id AND o.fulfillment_id=l.fulfillment_id AND o.transition_id='TRN-ORD-05' AND o.occurred_at=l.ended_at
  JOIN public.claims c ON c.seller_id=l.seller_id AND c.order_item_id=l.order_item_id AND c.kind='cancel'
  JOIN public.state_events k ON k.seller_id=c.seller_id AND k.claim_id=c.id AND k.transition_id IN ('TRN-CAN-01','TRN-CAN-02') AND k.transaction_id=o.transaction_id
  WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.order_item_id=p_item AND o.occurred_at>p_after AND (p_transaction IS NULL OR o.transaction_id=p_transaction))
$$;


--
-- Name: so_handoff_unanswered(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_handoff_unanswered(p_seller uuid, p_item uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT EXISTS(SELECT 1 FROM public.asset_order_items m JOIN public.batch_handoff_files h ON h.seller_id=m.seller_id AND h.asset_id=m.asset_id AND h.superseded_at IS NULL
  JOIN public.purchase_orders p ON p.seller_id=h.seller_id AND p.id=h.batch_id AND p.delivered_at IS NULL WHERE m.seller_id=p_seller AND m.order_item_id=p_item)
$$;


--
-- Name: so_immutable_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_immutable_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP='DELETE' AND current_user='sellerorder_owner' AND public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION '불변 기록 수정/삭제 금지' USING ERRCODE='23514';
END $$;


--
-- Name: so_initial_state_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_initial_state_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF NEW.version<>0 OR NOT ((to_jsonb(NEW)->>TG_ARGV[0])=ANY(string_to_array(TG_ARGV[1],','))) THEN
    RAISE EXCEPTION '최초 상태/버전 위반' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;


--
-- Name: so_input_child_insert(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_input_child_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM job_input_snapshots WHERE seller_id=NEW.seller_id AND job_id=NEW.job_id AND input_revision=NEW.input_revision AND enqueue_transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '입력 child는 enqueue transaction에서만 생성' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_input_referenced_value_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_input_referenced_value_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_TABLE_NAME='shipments' THEN
  IF EXISTS(SELECT 1 FROM job_input_targets WHERE seller_id=OLD.seller_id AND shipment_id=OLD.id)
   AND (NEW.fulfillment_id,NEW.revision,NEW.carrier_code,NEW.tracking_number_raw,NEW.tracking_number_key) IS DISTINCT FROM
       (OLD.fulfillment_id,OLD.revision,OLD.carrier_code,OLD.tracking_number_raw,OLD.tracking_number_key) THEN
   RAISE EXCEPTION '고정 입력이 참조하는 송장 값 불변: 새 송장 판 필요' USING ERRCODE='23514'; END IF;
 ELSE
  IF (EXISTS(SELECT 1 FROM job_input_snapshots WHERE seller_id=OLD.seller_id AND template_file_id=OLD.id) OR EXISTS(SELECT 1 FROM batch_preview_assets WHERE seller_id=OLD.seller_id AND asset_id=OLD.id))
   AND (NEW.object_key,NEW.content_hash,NEW.verified_media_type,NEW.verified_byte_size) IS DISTINCT FROM (OLD.object_key,OLD.content_hash,OLD.verified_media_type,OLD.verified_byte_size) THEN
   RAISE EXCEPTION '고정 입력/미리보기 파일 내용 identity 불변' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: so_insert_command_receipt(text, uuid, text, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_insert_command_receipt(p_actor_type text, p_actor_id uuid, p_operation_kind text, p_key uuid, p_digest text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE result uuid;
BEGIN
  INSERT INTO command_receipts(seller_id,actor_type,actor_id,operation_kind,idempotency_key,request_digest,status,received_at)
  VALUES(public.so_seller_id(),p_actor_type,p_actor_id,p_operation_kind,p_key,p_digest,'processing',clock_timestamp()) RETURNING id INTO result;
  RETURN result;
END $$;


--
-- Name: so_intake_discard_rule(text, timestamp with time zone, timestamp with time zone, timestamp with time zone, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_intake_discard_rule(p_state text, p_confirmed timestamp with time zone, p_auto timestamp with time zone, p_payment timestamp with time zone, p_now timestamp with time zone) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$
SELECT CASE WHEN p_state='확인필요' AND p_confirmed IS NULL AND p_now>=p_auto THEN 'TRN-INT-10'
  WHEN p_state='결제대기' AND p_now>p_payment THEN 'TRN-INT-06' END
$$;


--
-- Name: so_intake_line_retention_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_intake_line_retention_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
  PERFORM 1 FROM intakes WHERE seller_id=NEW.seller_id AND id=NEW.intake_id FOR UPDATE;
  IF NEW.encrypted_recipient IS NOT NULL AND EXISTS(SELECT 1 FROM intakes WHERE seller_id=NEW.seller_id AND id=NEW.intake_id AND pii_purged_at IS NOT NULL) THEN
    RAISE EXCEPTION '파기된 접수 PII 재기록 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;


--
-- Name: so_intake_order_evidence(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_intake_order_evidence() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
  IF NEW.intake_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM intakes WHERE seller_id=NEW.seller_id AND id=NEW.intake_id AND state='등록됨' AND registered_order_id=NEW.id) THEN
    RAISE EXCEPTION '접수 등록/주문 원자 연결 필요' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;


--
-- Name: so_intake_order_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_intake_order_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i intakes;
BEGIN
  IF NEW.intake_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO i FROM intakes WHERE seller_id=NEW.seller_id AND id=NEW.intake_id FOR UPDATE;
  IF i.id IS NULL OR i.state='폐기됨' OR public.so_intake_discard_rule(i.state,i.seller_confirmed_at,i.auto_discard_due_at,i.payment_due_at,clock_timestamp()) IS NOT NULL THEN
    RAISE EXCEPTION '폐기/기한 도래 접수의 주문 생성 차단' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;


--
-- Name: so_intake_retention_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_intake_retention_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF current_user<>'sellerorder_owner' AND
    ((TG_OP='INSERT' AND num_nonnulls(NEW.discarded_at,NEW.discard_event_id,NEW.pii_purge_due_at,NEW.pii_purged_at,NEW.retention_base_at,NEW.record_purge_due_at)>0)
    OR (TG_OP='UPDATE' AND ROW(NEW.discarded_at,NEW.discard_event_id,NEW.pii_purge_due_at,NEW.pii_purged_at,NEW.retention_base_at,NEW.record_purge_due_at)
      IS DISTINCT FROM ROW(OLD.discarded_at,OLD.discard_event_id,OLD.pii_purge_due_at,OLD.pii_purged_at,OLD.retention_base_at,OLD.record_purge_due_at))) THEN
    RAISE EXCEPTION '접수 파기 시계/완료 직접 변경 금지' USING ERRCODE='42501'; END IF;
  IF TG_OP='UPDATE' THEN
    IF NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.retention_policy_revision IS DISTINCT FROM OLD.retention_policy_revision
      OR (OLD.discarded_at IS NOT NULL AND ROW(NEW.discarded_at,NEW.discard_event_id,NEW.pii_purge_due_at,NEW.retention_base_at,NEW.record_purge_due_at)
        IS DISTINCT FROM ROW(OLD.discarded_at,OLD.discard_event_id,OLD.pii_purge_due_at,OLD.retention_base_at,OLD.record_purge_due_at)) THEN
      RAISE EXCEPTION '최초 생성/폐기 시계 변경 금지' USING ERRCODE='23514'; END IF;
    IF OLD.state='등록됨' AND OLD.pii_purge_due_at IS NOT NULL AND NEW.pii_purge_due_at IS DISTINCT FROM OLD.pii_purge_due_at THEN
      RAISE EXCEPTION '등록 원본의 최초 PII 기한 변경 금지' USING ERRCODE='23514'; END IF;
    IF OLD.state='확인필요' AND OLD.seller_confirmed_at IS NULL AND clock_timestamp()>=OLD.auto_discard_due_at AND NEW.state<>'폐기됨'
      AND (NEW.state IS DISTINCT FROM OLD.state OR NEW.seller_confirmed_at IS NOT NULL OR NEW.payment_confirmed_at IS NOT NULL OR NEW.registered_order_id IS NOT NULL) THEN
      RAISE EXCEPTION '미확인 7일 도래: 확인/결제/등록 차단' USING ERRCODE='23514'; END IF;
    IF OLD.state='폐기됨' AND (NEW.seller_confirmed_at IS DISTINCT FROM OLD.seller_confirmed_at OR NEW.payment_confirmed_at IS DISTINCT FROM OLD.payment_confirmed_at) THEN
      RAISE EXCEPTION '폐기 접수 재등록 금지' USING ERRCODE='23514'; END IF;
    IF OLD.state='결제대기' AND clock_timestamp()>OLD.payment_due_at AND NEW.state<>'폐기됨'
      AND (NEW.state IS DISTINCT FROM OLD.state OR NEW.payment_confirmed_at IS DISTINCT FROM OLD.payment_confirmed_at) THEN
      RAISE EXCEPTION '입금 기한 초과: 결제/등록 차단' USING ERRCODE='23514'; END IF;
  END IF;
  IF NEW.pii_purged_at IS NOT NULL AND (NEW.encrypted_original_text IS NOT NULL OR EXISTS(SELECT 1 FROM intake_lines WHERE seller_id=NEW.seller_id AND intake_id=NEW.id AND encrypted_recipient IS NOT NULL)) THEN
    -- 자식 제거를 먼저 수행해야 한다.
    RAISE EXCEPTION '접수 PII 제거/원자 순서 위반' USING ERRCODE='23514'; END IF;
  IF NEW.state='폐기됨' THEN
    IF TG_OP='UPDATE' AND OLD.state<>'폐기됨' AND current_user<>'sellerorder_owner' THEN
      RAISE EXCEPTION '폐기는 제한 함수 경로 필요: 구 writer 차단' USING ERRCODE='42501'; END IF;
    IF NEW.discarded_at IS NULL OR NEW.discard_event_id IS NULL THEN
      RAISE EXCEPTION '폐기 원 사건/시계 필요: 구 writer 차단' USING ERRCODE='23514'; END IF;
    NEW.pii_purge_due_at:=public.so_retention_hours(NEW.discarded_at,720);
    NEW.retention_base_at:=NEW.pii_purge_due_at;
    NEW.record_purge_due_at:=public.so_retention_five_years(NEW.retention_base_at);
    IF TG_OP='UPDATE' AND OLD.state<>'폐기됨' THEN NEW.state_changed_at:=NEW.discarded_at; END IF;
  END IF;
  RETURN NEW;
END $$;


--
-- Name: so_job_enqueue_stamp(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_job_enqueue_stamp() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$ BEGIN
 NEW.enqueue_transaction_id:=pg_current_xact_id(); RETURN NEW;
END $$;


--
-- Name: so_job_input_complete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_job_input_complete() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE j jobs; x job_input_snapshots; jid uuid; sid uuid; n integer; BEGIN
 jid:=(to_jsonb(NEW)->>CASE WHEN TG_TABLE_NAME='jobs' THEN 'id' ELSE 'job_id' END)::uuid; sid:=NEW.seller_id;
 SELECT * INTO j FROM jobs WHERE seller_id=sid AND id=jid;
 IF j.id IS NULL OR j.kind NOT IN ('order.collect','order.ack','shipment.write','shipment.update','claim.read','product.list','supplier.upload','supplier.tracking') THEN RETURN NULL; END IF;
 SELECT * INTO x FROM job_input_snapshots WHERE seller_id=sid AND job_id=jid;
 IF x.id IS NULL OR j.input_revision IS DISTINCT FROM x.input_revision OR j.policy_revision<>x.policy_revision OR j.scheduled_at<>x.initial_scheduled_at THEN
  RAISE EXCEPTION 'enqueue 입력/최초 예정 시각/정책판 누락·불일치' USING ERRCODE='23514'; END IF;
 IF j.read_write='read' AND j.method='api' AND j.execution_location='server' AND j.kind IN ('order.collect','claim.read','product.list') AND j.deadline_at IS NULL THEN
  IF x.read_deadline_at IS NULL THEN RAISE EXCEPTION '기한 없는 서버 읽기 절대 한계 필요' USING ERRCODE='23514'; END IF;
 ELSIF x.read_deadline_at IS NOT NULL THEN RAISE EXCEPTION '읽기 한계 대상 위반' USING ERRCODE='23514'; END IF;
 IF x.read_deadline_at IS NOT NULL AND j.not_after>x.read_deadline_at THEN RAISE EXCEPTION '현재 인수 한계 확대 금지' USING ERRCODE='23514'; END IF;
 SELECT count(*) INTO n FROM job_input_targets WHERE seller_id=sid AND job_id=jid;
 IF (j.kind IN ('order.ack','shipment.write','shipment.update','supplier.tracking') AND n=0)
 OR (j.kind IN ('shipment.write','shipment.update') AND n<>1) OR (j.kind IN ('order.ack','claim.read') AND n>100) OR (j.kind='supplier.tracking' AND n>5000)
 OR (j.kind='claim.read' AND ((x.query_scope='selectedItems' AND (n=0 OR x.enqueue_cause<>'selectedItems')) OR (x.query_scope='accountWindow' AND (n<>0 OR x.enqueue_cause='selectedItems'))))
 OR (j.kind IN ('order.collect','product.list','supplier.upload') AND n<>0) THEN RAISE EXCEPTION '고정 선택 범위/빈 대상 의미 위반' USING ERRCODE='23514'; END IF;
 IF j.kind<>'order.collect' AND EXISTS(SELECT 1 FROM job_input_statuses WHERE seller_id=sid AND job_id=jid) THEN RAISE EXCEPTION '수집 상태 필터의 kind 위반' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM job_input_targets t JOIN order_items i ON i.seller_id=t.seller_id AND i.id=t.order_item_id JOIN orders o ON o.seller_id=i.seller_id AND o.id=i.order_id
   WHERE t.seller_id=sid AND t.job_id=jid AND ((j.connection_id IS NOT NULL AND o.connection_id IS DISTINCT FROM j.connection_id)
   OR (j.kind IN ('shipment.write','shipment.update') AND (t.fulfillment_id IS NULL OR t.shipment_id IS NULL))
   OR (j.kind='supplier.tracking' AND (t.batch_id IS DISTINCT FROM x.batch_id OR NOT EXISTS(SELECT 1 FROM po_lines l WHERE l.seller_id=sid AND l.batch_id=x.batch_id AND l.order_item_id=t.order_item_id))))) THEN
  RAISE EXCEPTION '입력 target의 연결/이행/차수 소속 위반' USING ERRCODE='23514'; END IF;
 IF j.kind IN ('supplier.upload','supplier.tracking') AND NOT EXISTS(SELECT 1 FROM purchase_orders b JOIN supplier_connections c ON c.seller_id=b.seller_id AND c.supplier_id=b.supplier_id
   WHERE b.seller_id=sid AND b.id=x.batch_id AND c.id=j.supplier_connection_id AND b.mutation_revision=x.batch_revision
   AND (j.kind<>'supplier.upload' OR (b.frozen_at=x.frozen_at AND b.template_revision=x.template_revision))) THEN
  RAISE EXCEPTION '입력 공급처/동결 차수 판 불일치' USING ERRCODE='23514'; END IF;
 IF x.template_file_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM file_assets WHERE seller_id=sid AND id=x.template_file_id AND inspection_state='사용가능' AND deleted_at IS NULL) THEN
  RAISE EXCEPTION '양식 파일 사용 불가' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_job_input_identity(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_job_input_identity() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NEW.kind IN ('order.collect','order.ack','shipment.write','shipment.update','claim.read','product.list','supplier.upload','supplier.tracking') AND NEW.state='실행중' AND OLD.state<>'실행중' AND (NEW.input_revision IS NULL OR NEW.not_after IS NULL OR NEW.recovery_epoch IS NULL OR NEW.not_after<=clock_timestamp()) THEN RAISE EXCEPTION '실제 인수의 유한 snapshot 필요' USING ERRCODE='23514'; END IF;
 IF NEW.enqueue_transaction_id IS DISTINCT FROM OLD.enqueue_transaction_id THEN RAISE EXCEPTION 'Job enqueue transaction 불변' USING ERRCODE='23514'; END IF;
 IF OLD.input_revision IS NOT NULL AND (NEW.input_revision,NEW.scheduled_at,NEW.policy_revision,NEW.kind,NEW.connection_id,NEW.supplier_connection_id,NEW.read_write,NEW.method,NEW.execution_location,NEW.deadline_at) IS DISTINCT FROM (OLD.input_revision,OLD.scheduled_at,OLD.policy_revision,OLD.kind,OLD.connection_id,OLD.supplier_connection_id,OLD.read_write,OLD.method,OLD.execution_location,OLD.deadline_at) THEN
  RAISE EXCEPTION 'Job 입력판/최초 예정 시각 불변' USING ERRCODE='23514'; END IF;
 IF NEW.input_revision IS NOT NULL AND EXISTS(SELECT 1 FROM job_input_snapshots x WHERE x.seller_id=NEW.seller_id AND x.job_id=NEW.id AND x.read_deadline_at IS NOT NULL AND NEW.not_after>x.read_deadline_at) THEN
  RAISE EXCEPTION '읽기 인수 한계 확대 금지' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_line_end_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_line_end_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RAISE EXCEPTION '끝난 발주 줄의 종료 시각은 고치거나 비울 수 없음' USING ERRCODE='23514';
END $$;


--
-- Name: so_line_end_time(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_line_end_time() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NEW.ended_at>clock_timestamp() THEN RAISE EXCEPTION '발주 줄의 종료 시각은 지금보다 뒤일 수 없음' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=NEW.seller_id AND p.id=NEW.batch_id AND p.delivered_at>=NEW.ended_at) THEN
  RAISE EXCEPTION '전달된 차수의 발주 줄은 전달보다 늦은 시각으로만 끝낼 수 있음' USING ERRCODE='23514'; END IF;
 -- 차수가 움직인 뒤에 끝내면서 움직이기 전에 끝났다고 적지 못한다. so_run_left_sent가 이것을 근거로 쓴다.
 IF NEW.ended_at<(SELECT min(e.occurred_at) FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.batch_id=NEW.batch_id) THEN
  RAISE EXCEPTION '보내기를 시작한 차수의 발주 줄은 그보다 이른 시각으로 끝낼 수 없음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_line_left_out(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_line_left_out(p_seller uuid, p_line uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RETURN EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=p_seller AND l.id=p_line
  AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN NOT EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
   ELSE EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')
    -- 보내기를 시작한 뒤나 옮기면서 적은 제외는 근거가 되지 않는다.
    AND x.created_at<coalesce((SELECT min(e.recorded_at) FROM public.state_events e WHERE e.seller_id=p.seller_id AND e.batch_id=p.id AND e.to_state IN ('전송중','확인완료')),transaction_timestamp())) END);
END $$;


--
-- Name: so_line_supplier_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_line_supplier_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE run uuid; BEGIN
 IF TG_TABLE_NAME='fulfillment_runs' THEN run:=NEW.id; ELSE run:=NEW.fulfillment_id; END IF;
 IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
   WHERE l.seller_id=NEW.seller_id AND l.fulfillment_id=run AND l.ended_at IS NULL AND l.supplier_id IS DISTINCT FROM f.supplier_id) THEN
  RAISE EXCEPTION '끝나지 않은 발주 줄과 이행의 공급처가 다름' USING ERRCODE='23514'; END IF;
 -- 옮긴 기록을 먼저 검사한 뒤 줄을 더하는 길도 막는다.
 IF EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.fulfillment_id=run AND e.transaction_id=pg_current_xact_id() AND e.transition_id IN ('TRN-ORD-46','TRN-ORD-47')) AND public.so_switch_lines_stray(NEW.seller_id,run) THEN
  RAISE EXCEPTION '옮긴 주문은 아직 보내지 않은 차수 하나에만 남아야 함' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_local_identity_namespace_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_local_identity_namespace_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE u public.users; BEGIN
 IF TG_TABLE_NAME='users' THEN
  IF public.so_is_local_identity(NEW.auth_subject) THEN
   IF NEW.auth_subject IS DISTINCT FROM 'local-test:auth-1:'||NEW.id::text THEN
    RAISE EXCEPTION 'so_local_identity_namespace_guard: 비정규 시험용 subject' USING ERRCODE='23514'; END IF;
   PERFORM public.so_lock_local_identity_gate();
  END IF;
 ELSE
  u:=public.so_auth_lock_user(NEW.user_id);
  IF public.so_is_local_identity(u.auth_subject) OR public.so_is_local_identity(NEW.provider_app_ref) THEN
   IF u.auth_subject IS DISTINCT FROM 'local-test:auth-1:'||u.id::text OR NEW.provider_app_ref IS DISTINCT FROM 'local-test:auth-1' THEN
    RAISE EXCEPTION 'so_local_identity_namespace_guard: subject/provider namespace 혼용' USING ERRCODE='23514'; END IF;
   PERFORM public.so_lock_local_identity_gate();
  END IF;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: so_local_identity_oidc_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_local_identity_oidc_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF public.so_is_local_identity(NEW.provider_app_ref) OR EXISTS(
  SELECT 1 FROM public.users WHERE id=NEW.verified_user_id AND public.so_is_local_identity(auth_subject)) THEN
  RAISE EXCEPTION 'so_local_identity_oidc_guard: OIDC와 시험용 신원 교차 금지' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_local_identity_result_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_local_identity_result_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE v public.local_identity_verifications; BEGIN
 SELECT * INTO v FROM public.local_identity_verifications WHERE id=NEW.id;
 IF NOT EXISTS(SELECT 1 FROM public.seller_sessions s WHERE s.user_id=v.user_id AND s.id=v.result_session_id
  AND s.local_identity_verification_id=v.id AND s.issued_at=v.verified_at
  AND (s.kakao_connection_id,s.connection_generation)=(v.connection_id,v.connection_generation)) THEN
  RAISE EXCEPTION 'so_local_identity_result_guard: 확인 사건과 결과 세션 양방향 귀속 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_local_identity_session_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_local_identity_session_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE v public.local_identity_verifications; u public.users; BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.local_identity_verification_id IS DISTINCT FROM OLD.local_identity_verification_id THEN
   RAISE EXCEPTION 'so_local_identity_session_guard: 세션 원인 불변' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.local_identity_verification_id IS NULL THEN RETURN NEW; END IF;
 u:=public.so_auth_lock_user(NEW.user_id);
 SELECT * INTO v FROM public.local_identity_verifications WHERE user_id=NEW.user_id AND id=NEW.local_identity_verification_id;
 IF v.id IS NULL OR u.auth_subject IS DISTINCT FROM 'local-test:auth-1:'||u.id::text
 OR v.transaction_id IS DISTINCT FROM pg_current_xact_id() OR v.result_session_id IS DISTINCT FROM NEW.id
 OR (v.connection_id,v.connection_generation) IS DISTINCT FROM (NEW.kakao_connection_id,NEW.connection_generation)
 OR v.verified_at IS DISTINCT FROM NEW.issued_at THEN
  RAISE EXCEPTION 'so_local_identity_session_guard: 같은 transaction/신원/사건 시각/결과 세션 필요' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_local_identity_verification_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_local_identity_verification_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE u public.users; c public.kakao_connections; stamp timestamptz; BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'so_local_identity_verification_guard: 확인 사건 불변' USING ERRCODE='23514'; END IF;
 u:=public.so_auth_lock_user(NEW.user_id); c:=public.so_auth_current_connection(u.id);
 IF u.auth_subject IS DISTINCT FROM 'local-test:auth-1:'||u.id::text OR c.provider_app_ref IS DISTINCT FROM 'local-test:auth-1'
 OR (NEW.auth_subject,NEW.provider_app_ref,NEW.connection_id,NEW.connection_generation)
 IS DISTINCT FROM (u.auth_subject,c.provider_app_ref,c.id,c.generation) THEN
  RAISE EXCEPTION 'so_local_identity_verification_guard: 현재 시험용 user/연결 snapshot 필요' USING ERRCODE='23514'; END IF;
 stamp:=clock_timestamp(); NEW.verified_at:=stamp; NEW.consumed_at:=stamp;
 NEW.transaction_id:=pg_current_xact_id(); NEW.verification_revision:='LOCAL-TEST-1';
 RETURN NEW;
END $$;


--
-- Name: auth_consent_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auth_consent_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    deployment_revision text NOT NULL,
    manifest_digest text NOT NULL,
    terms_version text NOT NULL,
    privacy_version text NOT NULL,
    news_version text NOT NULL,
    terms_digest text NOT NULL,
    privacy_digest text NOT NULL,
    news_digest text NOT NULL,
    registered_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT auth_consent_snapshots_deployment_revision_check CHECK ((length(deployment_revision) > 0)),
    CONSTRAINT auth_consent_snapshots_manifest_digest_check CHECK ((manifest_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT auth_consent_snapshots_news_digest_check CHECK ((news_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT auth_consent_snapshots_news_version_check CHECK ((length(news_version) > 0)),
    CONSTRAINT auth_consent_snapshots_privacy_digest_check CHECK ((privacy_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT auth_consent_snapshots_privacy_version_check CHECK ((length(privacy_version) > 0)),
    CONSTRAINT auth_consent_snapshots_terms_digest_check CHECK ((terms_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT auth_consent_snapshots_terms_version_check CHECK ((length(terms_version) > 0))
);

ALTER TABLE ONLY public.auth_consent_snapshots FORCE ROW LEVEL SECURITY;


--
-- Name: so_lock_consent_fence(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_lock_consent_fence(p_manifest text) RETURNS public.auth_consent_snapshots
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE h auth_consent_head; s auth_consent_snapshots;
BEGIN
 SELECT * INTO h FROM auth_consent_head WHERE singleton FOR SHARE;
 SELECT * INTO s FROM auth_consent_snapshots WHERE id=h.current_snapshot_id;
 IF s.id IS NULL OR p_manifest IS NULL OR s.manifest_digest IS DISTINCT FROM p_manifest THEN
  RAISE EXCEPTION 'so_lock_consent_fence: 배포 manifest/fence 불일치 또는 부재' USING ERRCODE='55000'; END IF;
 RETURN s;
END $$;


--
-- Name: so_lock_dispatch_calendar(boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_lock_dispatch_calendar(p_exclusive boolean) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE k bigint:=hashtextextended('dispatch_calendar:'||public.so_seller_id()::text,0); BEGIN
 IF k IS NULL THEN RETURN; END IF;
 IF p_exclusive THEN PERFORM pg_advisory_xact_lock(k); ELSE PERFORM pg_advisory_xact_lock_shared(k); END IF;
END $$;


--
-- Name: so_lock_local_identity_gate(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_lock_local_identity_gate() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE g public.auth_local_test_gate; BEGIN
 SELECT * INTO g FROM public.auth_local_test_gate WHERE singleton FOR SHARE;
 IF g.singleton IS NULL OR g.database_name::text IS DISTINCT FROM current_database()
 OR g.database_name::text !~ '^sellerorder_verify[a-z_]*$'
 OR g.database_oid IS DISTINCT FROM (SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()) THEN
  RAISE EXCEPTION 'so_lock_local_identity_gate: 이 DB의 시험용 신원은 비활성' USING ERRCODE='42501'; END IF;
END $_$;


--
-- Name: so_lock_mutation_roots(text[], uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_lock_mutation_roots(p_tables text[], p_ids uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$ DECLARE r record; found_id uuid; BEGIN
 IF cardinality(p_tables) IS DISTINCT FROM cardinality(p_ids) OR EXISTS(SELECT 1 FROM unnest(p_tables) t WHERE so_mutation_rank(t) IS NULL) THEN
   RAISE EXCEPTION 'root 잠금 목록 위반' USING ERRCODE='23514'; END IF;
 FOR r IN SELECT DISTINCT t,id,so_mutation_rank(t) rank FROM unnest(p_tables,p_ids) x(t,id) ORDER BY rank,id LOOP
   EXECUTE format('SELECT id FROM public.%I WHERE seller_id=$1 AND id=$2 FOR UPDATE',r.t) INTO found_id USING so_seller_id(),r.id;
   IF found_id IS NULL THEN RAISE EXCEPTION '허용 root 없음' USING ERRCODE='42501'; END IF;
 END LOOP;
END $_$;


--
-- Name: so_lock_read_snapshot(uuid, text, bytea, bytea); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_lock_read_snapshot(p_token_id uuid, p_kind text, p_visibility_digest bytea, p_request_digest bytea DEFAULT NULL::bytea) RETURNS TABLE(snapshot_id uuid, as_of timestamp with time zone, expires_at timestamp with time zone, after_position bigint)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$ DECLARE tok public.read_snapshot_tokens; s public.read_snapshots; t timestamptz; BEGIN
 SELECT * INTO tok FROM public.read_snapshot_tokens WHERE seller_id=public.so_seller_id() AND id=p_token_id;
 t:=clock_timestamp();
 IF NOT FOUND OR tok.kind IS DISTINCT FROM p_kind OR tok.scope_digest IS DISTINCT FROM public.so_read_scope_digest(public.so_user_id(),p_visibility_digest,p_request_digest) OR t>=tok.forget_at THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 IF t>=tok.expires_at THEN RAISE EXCEPTION '읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
 SELECT * INTO s FROM public.read_snapshots WHERE seller_id=tok.seller_id AND id=tok.snapshot_id FOR SHARE;
 IF NOT FOUND THEN
  -- token 확인과 parent 잠금 사이 정리가 선행한 READ COMMITTED 경합. RR은40001로 전체 재시도한다.
  SELECT * INTO tok FROM public.read_snapshot_tokens WHERE seller_id=public.so_seller_id() AND id=p_token_id;
  t:=clock_timestamp();
  IF FOUND AND tok.kind=p_kind AND tok.scope_digest=public.so_read_scope_digest(public.so_user_id(),p_visibility_digest,p_request_digest) AND t>=tok.expires_at AND t<tok.forget_at THEN RAISE EXCEPTION '읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
  RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023';
 END IF;
 t:=clock_timestamp();
 IF t>=tok.forget_at THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 IF t>=s.expires_at THEN RAISE EXCEPTION '읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
 IF s.actor_user_id IS DISTINCT FROM public.so_user_id() OR s.visibility_digest IS DISTINCT FROM p_visibility_digest OR tok.request_digest IS DISTINCT FROM p_request_digest THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT s.id,s.as_of,s.expires_at,tok.after_position;
END $$;


--
-- Name: so_login_report_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_login_report_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE c runner_commands; d runner_devices; epoch bigint; ready boolean; BEGIN
 SELECT * INTO c FROM runner_commands WHERE seller_id=NEW.seller_id AND id=NEW.command_id FOR SHARE;
 SELECT * INTO d FROM runner_devices WHERE seller_id=NEW.seller_id AND id=NEW.device_id FOR SHARE;
 SELECT recovery_epoch,recovery_state='ready' INTO epoch,ready FROM platform_control WHERE singleton_key='platform';
 IF c.id IS NULL OR d.id IS NULL OR c.kind<>'session_check' OR c.state<>'completed' OR c.completed_at IS NULL
  OR c.scope_id IS DISTINCT FROM NEW.scope_id OR c.runner_device_id<>NEW.device_id OR c.device_key_generation<>NEW.key_generation
  OR c.recovery_epoch<>NEW.recovery_epoch OR c.check_sequence IS DISTINCT FROM NEW.check_sequence OR c.session_check_state IS DISTINCT FROM NEW.state
  OR d.key_generation<>NEW.key_generation OR d.revoked_at IS NOT NULL OR d.revoke_requested_at IS NOT NULL
  OR ready IS DISTINCT FROM true OR epoch IS DISTINCT FROM NEW.recovery_epoch OR c.retired_at IS NOT NULL THEN
  RAISE EXCEPTION '점검 명령/현재 기기·세대·epoch 불일치' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.seller_id,NEW.scope_id,NEW.device_id,NEW.key_generation,NEW.recovery_epoch) IS DISTINCT FROM
   (OLD.seller_id,OLD.scope_id,OLD.device_id,OLD.key_generation,OLD.recovery_epoch) OR NEW.check_sequence<=OLD.check_sequence) THEN
  RAISE EXCEPTION '점검 순서 역전/identity 변경' USING ERRCODE='23514'; END IF;
 NEW.accepted_at:=c.completed_at;
 RETURN NEW;
END $$;


--
-- Name: so_logout_owner_session(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_logout_owner_session(p_session uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
 PERFORM so_assert_auth_access(p_session,'logout');
 UPDATE seller_sessions SET revoked_at=clock_timestamp() WHERE id=p_session AND user_id=so_user_id();
END $$;


--
-- Name: so_mutation_lock_rows(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_mutation_lock_rows() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    SET jit TO 'off'
    AS $$
DECLARE a jsonb; b jsonb; s uuid; BEGIN
 IF TG_OP='UPDATE' THEN
  a:=to_jsonb(OLD); b:=to_jsonb(NEW);
  IF NOT EXISTS(SELECT 1 FROM unnest(string_to_array(TG_ARGV[0],',')) c WHERE a->c IS DISTINCT FROM b->c) THEN RETURN NULL; END IF;
 END IF;
 s:=coalesce(NEW.seller_id,OLD.seller_id);
 PERFORM 1 FROM public.order_items WHERE seller_id=s AND id IN (OLD.order_item_id,NEW.order_item_id) ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.purchase_orders WHERE seller_id=s AND id=ANY(ARRAY(
   SELECT x.root_id FROM (SELECT OLD.order_item_id i,OLD.batch_id b UNION SELECT NEW.order_item_id,NEW.batch_id) r
    CROSS JOIN LATERAL public.so_mutation_targets(TG_TABLE_NAME,jsonb_build_object('seller_id',s,'order_item_id',r.i,'batch_id',r.b),'{}') x
   WHERE r.i IS NOT NULL AND x.root_table='purchase_orders')) ORDER BY id FOR UPDATE;
 RETURN NULL;
END $$;


--
-- Name: so_mutation_next(bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_mutation_next(v bigint) RETURNS bigint
    LANGUAGE plpgsql IMMUTABLE STRICT
    SET search_path TO 'pg_catalog'
    AS $$ BEGIN
 IF v NOT BETWEEN 0 AND 9007199254740990 THEN RAISE EXCEPTION '안전 정수 revision 범위 초과' USING ERRCODE='22003'; END IF; RETURN v+1; END $$;


--
-- Name: so_mutation_propagate(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_mutation_propagate() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE a jsonb; b jsonb; col text; cols text[]:='{}'; r record; BEGIN
 a:=CASE WHEN TG_OP='INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) END;
 b:=CASE WHEN TG_OP='DELETE' THEN '{}'::jsonb ELSE to_jsonb(NEW) END;
 FOREACH col IN ARRAY string_to_array(TG_ARGV[0],',') LOOP
   IF a->col IS DISTINCT FROM b->col THEN cols:=array_append(cols,col); END IF;
 END LOOP;
 IF cardinality(cols)=0 THEN RETURN NULL; END IF;
 FOR r IN SELECT DISTINCT root_table,root_id,so_mutation_rank(root_table) rank FROM (
   SELECT * FROM so_mutation_targets(TG_TABLE_NAME,a,cols) WHERE TG_OP<>'INSERT'
   UNION SELECT * FROM so_mutation_targets(TG_TABLE_NAME,b,cols) WHERE TG_OP<>'DELETE') q
   WHERE root_id IS NOT NULL ORDER BY rank,root_id LOOP
   IF TG_OP='INSERT' AND r.root_table=TG_TABLE_NAME AND r.root_id=NEW.id THEN CONTINUE; END IF;
   EXECUTE format('SELECT id FROM public.%I WHERE seller_id=$1 AND id=$2 FOR UPDATE',r.root_table) USING coalesce((b->>'seller_id')::uuid,(a->>'seller_id')::uuid),r.root_id;
   EXECUTE format('UPDATE public.%I SET mutation_revision=so_mutation_next(mutation_revision) WHERE seller_id=$1 AND id=$2',r.root_table) USING coalesce((b->>'seller_id')::uuid,(a->>'seller_id')::uuid),r.root_id;
 END LOOP;
 RETURN NULL;
END $_$;


--
-- Name: so_mutation_propagate_rows(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_mutation_propagate_rows() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    SET jit TO 'off'
    AS $$
DECLARE cols text[]:=string_to_array(TG_ARGV[0],','); sellers uuid[]; items uuid[]; batches uuid[]; q record; BEGIN
 IF TG_OP='INSERT' THEN SELECT array_agg(seller_id),array_agg(order_item_id),array_agg(batch_id) INTO sellers,items,batches FROM new_rows;
 ELSIF TG_OP='DELETE' THEN SELECT array_agg(seller_id),array_agg(order_item_id),array_agg(batch_id) INTO sellers,items,batches FROM old_rows;
 ELSE
  -- id를 바꾼 줄은 짝이 없으므로 옛 줄과 새 줄을 저마다 바뀐 것으로 센다.
  SELECT array_agg(v.s),array_agg(v.i),array_agg(v.b) INTO sellers,items,batches FROM old_rows o FULL JOIN new_rows n ON n.id=o.id
   CROSS JOIN LATERAL (VALUES(coalesce(n.seller_id,o.seller_id),o.order_item_id,o.batch_id),(coalesce(n.seller_id,o.seller_id),n.order_item_id,n.batch_id)) v(s,i,b)
  WHERE v.i IS NOT NULL AND EXISTS(SELECT 1 FROM unnest(cols) c WHERE to_jsonb(o)->c IS DISTINCT FROM to_jsonb(n)->c);
 END IF;
 IF items IS NULL THEN RETURN NULL; END IF;
 SELECT array_agg(s) FILTER (WHERE t='order_items') item_sellers,array_agg(i) FILTER (WHERE t='order_items') items,
   array_agg(s) FILTER (WHERE t='purchase_orders') batch_sellers,array_agg(i) FILTER (WHERE t='purchase_orders') batches,
   bool_or(t NOT IN ('order_items','purchase_orders')) other INTO q
  FROM (SELECT DISTINCT r.s,x.root_table t,x.root_id i FROM (SELECT DISTINCT * FROM unnest(sellers,items,batches) u(s,i,b)) r
   CROSS JOIN LATERAL public.so_mutation_targets(TG_TABLE_NAME,jsonb_build_object('seller_id',r.s,'order_item_id',r.i,'batch_id',r.b),cols) x WHERE x.root_id IS NOT NULL) d;
 IF q.other THEN RAISE EXCEPTION '문장마다 올리는 표의 root는 상품주문과 차수뿐' USING ERRCODE='23514'; END IF;
 UPDATE public.order_items p SET mutation_revision=public.so_mutation_next(p.mutation_revision) FROM unnest(q.item_sellers,q.items) u(s,i) WHERE p.seller_id=u.s AND p.id=u.i;
 UPDATE public.purchase_orders p SET mutation_revision=public.so_mutation_next(p.mutation_revision) FROM unnest(q.batch_sellers,q.batches) u(s,i) WHERE p.seller_id=u.s AND p.id=u.i;
 RETURN NULL;
END $$;


--
-- Name: so_mutation_rank(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_mutation_rank(t text) RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$
 SELECT CASE t WHEN 'schedule_settings' THEN 10 WHEN 'channel_connections' THEN 20 WHEN 'supplier_connections' THEN 30
 WHEN 'suppliers' THEN 40 WHEN 'products' THEN 50 WHEN 'sale_options' THEN 60 WHEN 'sales_listings' THEN 70
 WHEN 'order_items' THEN 80 WHEN 'purchase_orders' THEN 90 END
$$;


--
-- Name: so_mutation_revision_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_mutation_revision_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.mutation_revision<>0 THEN RAISE EXCEPTION '새 root 판은 0' USING ERRCODE='23514'; END IF;
 ELSE
   IF (NEW.id,NEW.seller_id) IS DISTINCT FROM (OLD.id,OLD.seller_id) THEN RAISE EXCEPTION 'root identity 변경 금지' USING ERRCODE='23514'; END IF;
   IF NEW.mutation_revision IS DISTINCT FROM OLD.mutation_revision THEN
    IF current_user='sellerorder_owner' AND NEW.mutation_revision=OLD.mutation_revision+1 AND (to_jsonb(NEW)-'mutation_revision')=(to_jsonb(OLD)-'mutation_revision') THEN
     IF pg_trigger_depth()>1 THEN RETURN NEW; END IF;
     IF TG_TABLE_NAME='schedule_settings' AND so_schedule_revision_authorized(NEW.id,OLD.mutation_revision,NEW.mutation_revision) THEN RETURN NEW; END IF;
    END IF;
    RAISE EXCEPTION 'mutation_revision 직접 대입/감소/재초기화 금지' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: so_mutation_targets(text, jsonb, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_mutation_targets(t text, j jsonb, cols text[]) RETURNS TABLE(root_table text, root_id uuid)
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=(j->>'seller_id')::uuid; rid uuid:=(j->>'id')::uuid;
 opts uuid[]:='{}'; prods uuid[]:='{}'; listings uuid[]:='{}'; items uuid[]:='{}'; batches uuid[]:='{}'; sup uuid[]:='{}'; conn uuid[]:='{}'; sconn uuid[]:='{}'; settings uuid[]:='{}';
BEGIN
 CASE t
 WHEN 'schedule_settings' THEN settings:=ARRAY[rid];
 WHEN 'schedule_default_slots' THEN settings:=ARRAY[(j->>'settings_id')::uuid];
 WHEN 'channel_connections' THEN conn:=ARRAY[rid];
 WHEN 'connection_operations','connection_collection_settings' THEN conn:=ARRAY[(j->>'connection_id')::uuid];
 WHEN 'supplier_connections' THEN sconn:=ARRAY[rid]; sup:=ARRAY[(j->>'supplier_id')::uuid];
 WHEN 'suppliers' THEN sup:=ARRAY[rid];
 WHEN 'supplier_contacts' THEN sup:=ARRAY[(j->>'supplier_id')::uuid];
 WHEN 'credential_secrets' THEN conn:=array_remove(ARRAY[(j->>'connection_id')::uuid],NULL); SELECT coalesce(array_agg(id),'{}'),coalesce(array_agg(supplier_id),'{}') INTO sconn,sup FROM supplier_connections WHERE seller_id=s AND id=(j->>'supplier_connection_id')::uuid;
 WHEN 'sales_sources' THEN SELECT coalesce(array_agg(id),'{}') INTO conn FROM channel_connections WHERE seller_id=s AND sales_source_id=rid;
 WHEN 'products' THEN
   prods:=ARRAY[rid];
   SELECT coalesce(array_agg(id),'{}') INTO opts FROM sale_options o WHERE o.seller_id=s AND o.product_id=rid AND o.retired_at IS NULL AND
    (('default_supplier_id'=ANY(cols) AND o.supplier_override_id IS NULL) OR ('default_schedule_id'=ANY(cols) AND o.schedule_override_id IS NULL) OR 'retired_at'=ANY(cols));
 WHEN 'sale_options' THEN opts:=ARRAY[rid]; prods:=ARRAY[(j->>'product_id')::uuid];
 WHEN 'option_components','option_cost_versions','sale_option_supplier_items' THEN opts:=ARRAY[(j->>'sale_option_id')::uuid];
 WHEN 'skus' THEN SELECT coalesce(array_agg(sale_option_id),'{}') INTO opts FROM option_components WHERE seller_id=s AND sku_id=rid;
 WHEN 'sales_listings' THEN listings:=ARRAY[rid]; SELECT coalesce(array_agg(sale_option_id),'{}') INTO opts FROM mapping_rules WHERE seller_id=s AND listing_id=rid AND retired_at IS NULL;
 WHEN 'mapping_rules' THEN opts:=ARRAY[(j->>'sale_option_id')::uuid]; listings:=ARRAY[(j->>'listing_id')::uuid];
 WHEN 'product_schedules','schedule_slots' THEN
   SELECT coalesce(array_agg(o.id),'{}') INTO opts FROM sale_options o JOIN products p ON p.seller_id=o.seller_id AND p.id=o.product_id
   WHERE o.seller_id=s AND o.retired_at IS NULL AND coalesce(o.schedule_override_id,p.default_schedule_id)=CASE WHEN t='product_schedules' THEN rid ELSE (j->>'schedule_id')::uuid END;
   SELECT coalesce(array_agg(product_id),'{}') INTO prods FROM product_schedules WHERE seller_id=s AND id=CASE WHEN t='product_schedules' THEN rid ELSE (j->>'schedule_id')::uuid END;
   SELECT coalesce(array_agg(x.id),'{}') INTO sup FROM product_schedules h JOIN suppliers x ON x.seller_id=h.seller_id AND (x.id=h.supplier_id OR (h.workplace AND x.kind='self')) WHERE h.seller_id=s AND h.id=CASE WHEN t='product_schedules' THEN rid ELSE (j->>'schedule_id')::uuid END;
 WHEN 'supplier_closed_days' THEN
   IF j->>'scope'='suppliers' THEN SELECT coalesce(array_agg(supplier_id),'{}') INTO sup FROM supplier_closed_day_targets WHERE seller_id=s AND closed_day_id=rid AND retired_at IS NULL;
   ELSE SELECT coalesce(array_agg(supplier_id),'{}') INTO sup FROM supplier_dispatch_sources WHERE seller_id=s AND source=CASE j->>'scope' WHEN 'workplace' THEN 'workplace' ELSE 'seller' END; END IF;
 WHEN 'supplier_closed_day_targets' THEN sup:=ARRAY[(j->>'supplier_id')::uuid];
 WHEN 'order_items' THEN items:=ARRAY[rid];
 WHEN 'orders' THEN SELECT coalesce(array_agg(id),'{}') INTO items FROM order_items WHERE seller_id=s AND order_id=rid;
 WHEN 'order_recipients','fulfillment_runs','claims','tracking_reservations' THEN items:=ARRAY[(j->>'order_item_id')::uuid];
 WHEN 'shipments' THEN SELECT ARRAY[order_item_id] INTO items FROM fulfillment_runs WHERE seller_id=s AND id=(j->>'fulfillment_id')::uuid;
 WHEN 'purchase_orders' THEN
   batches:=ARRAY[rid]; SELECT coalesce(array_agg(order_item_id),'{}') INTO items FROM po_lines WHERE seller_id=s AND batch_id=rid;
 WHEN 'po_lines','po_assignments','po_exclusions' THEN items:=ARRAY[(j->>'order_item_id')::uuid]; batches:=ARRAY[(j->>'batch_id')::uuid];
 WHEN 'delivery_attempts' THEN batches:=ARRAY[(j->>'batch_id')::uuid]; SELECT coalesce(array_agg(order_item_id),'{}') INTO items FROM claims WHERE seller_id=s AND id=(j->>'claim_id')::uuid;
 WHEN 'supplier_replies' THEN
   SELECT coalesce(array_agg(order_item_id),'{}'),coalesce(array_agg(batch_id),'{}') INTO items,batches FROM po_lines WHERE seller_id=s AND id=(j->>'line_id')::uuid;
   SELECT items||coalesce(array_agg(order_item_id),'{}') INTO items FROM claims WHERE seller_id=s AND id=(j->>'claim_id')::uuid;
 ELSE RAISE EXCEPTION '미등록 revision source %',t USING ERRCODE='23514';
 END CASE;
 RETURN QUERY WITH os AS (SELECT o.id,o.product_id FROM sale_options o WHERE o.seller_id=s AND o.id=ANY(opts)),
 ls AS (SELECT unnest(listings) id UNION SELECT m.listing_id FROM mapping_rules m WHERE m.seller_id=s AND m.sale_option_id=ANY(opts) AND m.retired_at IS NULL),
 bs AS (SELECT unnest(batches) id UNION SELECT l.batch_id FROM po_lines l WHERE l.seller_id=s AND l.order_item_id=ANY(items)
   UNION SELECT e.batch_id FROM po_exclusions e WHERE e.seller_id=s AND e.order_item_id=ANY(items))
 SELECT 'schedule_settings',unnest(settings) UNION SELECT 'channel_connections',unnest(conn)
 UNION SELECT 'supplier_connections',unnest(sconn) UNION SELECT 'suppliers',unnest(sup)
 UNION SELECT 'products',unnest(prods) UNION SELECT 'products',os.product_id FROM os
 UNION SELECT 'sale_options',unnest(opts) UNION SELECT 'sales_listings',ls.id FROM ls
 UNION SELECT 'order_items',unnest(items) UNION SELECT 'purchase_orders',bs.id FROM bs;
END $$;


--
-- Name: so_observation_input(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_observation_input() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM job_attempts a WHERE a.seller_id=NEW.seller_id AND a.id=NEW.attempt_id AND a.job_id=NEW.job_id AND a.input_revision=NEW.input_revision) THEN
  RAISE EXCEPTION '결과 attempt/target 입력판 불일치' USING ERRCODE='23514'; END IF;
 IF NEW.evidence_asset_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM file_assets WHERE seller_id=NEW.seller_id AND id=NEW.evidence_asset_id AND inspection_state='사용가능' AND deleted_at IS NULL) THEN
  RAISE EXCEPTION '결과 증거 파일 사용 불가' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_oidc_consume_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_oidc_consume_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF (OLD.state='pending' AND NEW.state NOT IN ('pending','exchanging','failed')) OR (OLD.state IN ('completed','failed') AND NEW.state<>OLD.state)
    OR (OLD.state<>'pending' AND NEW.state='pending') OR (OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at)
    OR (OLD.state='pending' AND NEW.state='exchanging' AND (NEW.consumed_at IS NULL OR clock_timestamp()>=OLD.expires_at)) THEN
    RAISE EXCEPTION 'OIDC 거래 재소비/만료 위반' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;


--
-- Name: so_option_cost_at(uuid, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_option_cost_at(p_option uuid, p_paid_at timestamp with time zone) RETURNS TABLE(cost_version_id uuid, amount_krw bigint, value_state text, recorded_at text, effective_from text)
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT c.id,c.amount_krw,c.value_state,
  to_char(c.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  to_char(c.effective_from AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
 FROM public.option_cost_versions c WHERE c.seller_id=public.so_seller_id() AND c.sale_option_id=p_option
  AND p_paid_at IS NOT NULL AND (c.initial_backfill OR c.effective_from<=p_paid_at)
 ORDER BY c.effective_from DESC NULLS LAST LIMIT 1
$$;


--
-- Name: so_option_cost_insert_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_option_cost_insert_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE c record; BEGIN
 IF to_regclass('pg_temp.so_cost_write_context') IS NULL OR NOT EXISTS(
  SELECT 1 FROM pg_class WHERE oid=to_regclass('pg_temp.so_cost_write_context') AND relowner='sellerorder_owner'::regrole) THEN
  RAISE EXCEPTION 'so_option_cost_insert_guard: 제한 쓰기 문맥 필요' USING ERRCODE='23514';
 END IF;
 SELECT * INTO c FROM pg_temp.so_cost_write_context WHERE cost_id=NEW.id AND transaction_id=pg_current_xact_id();
 IF NOT FOUND OR (NEW.seller_id,NEW.sale_option_id,NEW.approved_by,NEW.amount_krw,NEW.recorded_at,NEW.effective_from,NEW.initial_backfill,NEW.value_state)
  IS DISTINCT FROM (c.seller_id,c.option_id,c.approved_by,c.amount_krw,c.event_at,CASE WHEN c.initial_backfill THEN NULL::timestamptz ELSE c.event_at END,c.initial_backfill,CASE WHEN c.amount_krw IS NULL THEN 'cleared' ELSE 'value' END) THEN
  RAISE EXCEPTION 'so_option_cost_insert_guard: 서버 사건/승인 대표/값 불일치' USING ERRCODE='23514';
 END IF;
 NEW.cost_contract_revision:='SUPPLY-COST-1';
 RETURN NEW;
END $$;


--
-- Name: so_order_left_sent(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_order_left_sent(p_run uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ SELECT public.so_run_left_sent(public.so_seller_id(),p_run) $$;


--
-- Name: so_order_retention_write_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_order_retention_write_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
  IF current_user<>'sellerorder_owner' AND
    ((TG_OP='INSERT' AND num_nonnulls(NEW.retention_base_at,NEW.record_purge_due_at,NEW.retention_basis,NEW.retention_fixed_at)>0)
    OR (TG_OP='UPDATE' AND ROW(NEW.retention_base_at,NEW.record_purge_due_at,NEW.retention_basis,NEW.retention_policy_revision,NEW.retention_fixed_at)
      IS DISTINCT FROM ROW(OLD.retention_base_at,OLD.record_purge_due_at,OLD.retention_basis,OLD.retention_policy_revision,OLD.retention_fixed_at))) THEN
    RAISE EXCEPTION '주문 보관 시계 직접 변경 금지' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;


--
-- Name: fulfillment_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fulfillment_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    kind text NOT NULL,
    supplier_id uuid,
    option_snapshot jsonb NOT NULL,
    components_snapshot jsonb NOT NULL,
    mapping_revision bigint,
    replacement_claim_id uuid,
    prior_run_id uuid,
    dispatched_confirmed_at timestamp with time zone,
    stopped_at timestamp with time zone,
    ended_at timestamp with time zone,
    terminal_outcome text,
    current_shipment_id uuid,
    portal_locked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    state_changed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    state text NOT NULL,
    confirmation_wait_until timestamp with time zone,
    CONSTRAINT fulfillment_runs_check CHECK (((kind = 'replacement'::text) = (replacement_claim_id IS NOT NULL))),
    CONSTRAINT fulfillment_runs_kind_check CHECK ((kind = ANY (ARRAY['primary'::text, 'replacement'::text]))),
    CONSTRAINT fulfillment_runs_mapping_revision_check CHECK ((mapping_revision >= 0)),
    CONSTRAINT fulfillment_runs_state_check CHECK ((state = ANY (ARRAY['신규'::text, '매칭필요'::text, '발주대기'::text, '발주보류'::text, '발주전송됨'::text, '공급사확인'::text, '공급사불가'::text, '출고중지요청'::text, '출고중지됨'::text, '송장수령'::text, '송장오류'::text, '송장반영중'::text, '반영확인필요'::text, '발송처리완료'::text, '이행중단'::text, '수취인가림'::text]))),
    CONSTRAINT fulfillment_runs_version_check CHECK ((version >= 0)),
    CONSTRAINT fulfillment_runs_wait_until CHECK (((confirmation_wait_until IS NULL) OR ((state = '발주전송됨'::text) AND isfinite(confirmation_wait_until))))
);

ALTER TABLE ONLY public.fulfillment_runs FORCE ROW LEVEL SECURITY;


--
-- Name: so_original_run(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_original_run(p_seller uuid, p_item uuid) RETURNS SETOF public.fulfillment_runs
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT r.* FROM public.fulfillment_runs r WHERE r.seller_id=p_seller AND r.order_item_id=p_item AND r.kind='primary' ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1
$$;


--
-- Name: so_out_of_stock_suppliers(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_out_of_stock_suppliers(p_seller uuid, p_run uuid) RETURNS SETOF uuid
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT answered.supplier_id FROM public.fulfillment_runs r JOIN public.state_events e ON e.seller_id=r.seller_id AND e.fulfillment_id=r.id AND e.transition_id IN ('TRN-ORD-16','TRN-ORD-17')
  LEFT JOIN LATERAL (SELECT x.supplier_id FROM (SELECT l.supplier_id,rank() OVER (ORDER BY l.created_at DESC) place FROM public.po_lines l WHERE l.seller_id=r.seller_id AND l.order_item_id=r.order_item_id AND l.fulfillment_id=r.id
    -- 그때 이미 나갔던 차수의 줄만 답할 수 있다. 품절보다 먼저 넣어 둔 대체 공급처의 줄은 세지 않는다.
    AND l.created_at<=e.recorded_at AND public.so_batch_maybe_sent(l.seller_id,l.batch_id,l.order_item_id,e.recorded_at)) x WHERE x.place=1) answered ON true
  WHERE r.seller_id=p_seller AND r.id=p_run
   -- "보낼 수 있어요"로 고친 답은 품절이 아니다. TRN-ORD-40의 행은 T277-144가 더한다.
   AND NOT EXISTS(SELECT 1 FROM public.state_events k WHERE k.seller_id=e.seller_id AND k.fulfillment_id=e.fulfillment_id AND k.transition_id='TRN-ORD-40' AND k.aggregate_version=e.aggregate_version+1)
$$;


--
-- Name: so_prepare_asset_purge(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_prepare_asset_purge(p_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_retention_context();
BEGIN
  IF NOT EXISTS(SELECT 1 FROM file_assets WHERE seller_id=s AND id=p_id AND retention_fixed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'DB PII 처리와 파일 기한 고정 전 객체 단계 개방 차단' USING ERRCODE='55000'; END IF;
  RETURN public.so_prepare_asset_purge_primitive(p_id);
END $$;


--
-- Name: so_prepare_asset_purge_primitive(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_prepare_asset_purge_primitive(p_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_retention_context(); t timestamptz; result uuid; f file_assets;
BEGIN
  SELECT * INTO f FROM file_assets WHERE seller_id=s AND id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '판매자 자산 없음' USING ERRCODE='42501'; END IF;
  t:=CASE WHEN f.retention_fixed_at IS NOT NULL THEN f.delete_due_at
    WHEN f.deleted_at IS NOT NULL AND f.delete_due_at IS NOT NULL THEN least(f.delete_due_at,public.so_asset_retention_due(p_id))
    ELSE public.so_asset_retention_due(p_id) END;
  IF t IS NULL OR clock_timestamp()<t THEN RAISE EXCEPTION '자산 파기 근거/기한 미도래' USING ERRCODE='23514'; END IF;
  UPDATE file_assets SET delete_due_at=t WHERE seller_id=s AND id=p_id;
  INSERT INTO retention_steps(seller_id,target_kind,target_id,stage,basis_at,due_at,basis_event_key,state)
    VALUES(s,'asset',p_id,'object',t,t,p_id::text,'pending') ON CONFLICT(seller_id,target_kind,target_id,stage,basis_at,basis_event_key) DO NOTHING;
  SELECT id INTO result FROM retention_steps WHERE seller_id=s AND target_kind='asset' AND target_id=p_id AND stage='object' AND basis_at=t;
  RETURN result;
END $$;


--
-- Name: so_preview_valid(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_preview_valid() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM file_assets a JOIN purchase_orders b ON b.seller_id=a.seller_id WHERE a.seller_id=NEW.seller_id AND a.id=NEW.asset_id AND b.id=NEW.batch_id
   AND a.purpose='batch_export' AND a.inspection_state='사용가능' AND a.deleted_at IS NULL AND NEW.batch_revision<=b.mutation_revision) THEN
  RAISE EXCEPTION '미리보기 파일/생성판 불일치' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_public_intake_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_public_intake_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP<>'INSERT' AND OLD.intake_method='form' THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'so_public_intake_guard: 공개 원본 삭제는 파기 후속 필요' USING ERRCODE='55000'; END IF;
  IF (NEW.id,NEW.seller_id,NEW.intake_method,NEW.order_form_id,NEW.submission_receipt_id,NEW.submission_transaction_id)
   IS DISTINCT FROM (OLD.id,OLD.seller_id,OLD.intake_method,OLD.order_form_id,OLD.submission_receipt_id,OLD.submission_transaction_id) THEN
   RAISE EXCEPTION 'so_public_intake_guard: 공개 접수 원본 변경 금지' USING ERRCODE='23514'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF NEW.intake_method='form' THEN
  IF TG_OP='INSERT' THEN
   NEW.submission_transaction_id:=pg_current_xact_id();
   IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() OR NOT EXISTS(
    SELECT 1 FROM public.command_receipts c WHERE (c.seller_id,c.id,c.actor_id)=(NEW.seller_id,NEW.submission_receipt_id,NEW.order_form_id)
     AND c.actor_type='public_form' AND c.operation_kind='submitPublicOrderForm' AND c.submission_transaction_id=pg_current_xact_id()) THEN
    RAISE EXCEPTION 'so_public_intake_guard: 같은 제출/form receipt 필요' USING ERRCODE='23514'; END IF;
  ELSIF OLD.intake_method<>'form' THEN
   RAISE EXCEPTION 'so_public_intake_guard: 공개 접수 변환 금지' USING ERRCODE='23514';
  END IF;
  IF NEW.submission_transaction_id=pg_current_xact_id() AND (NEW.seller_confirmed_at IS NOT NULL OR NEW.payment_confirmed_at IS NOT NULL OR NEW.registered_order_id IS NOT NULL) THEN
   RAISE EXCEPTION 'so_public_intake_guard: 최초 판매자/입금 확인 NULL 필요' USING ERRCODE='23514'; END IF;
 ELSIF NEW.order_form_id IS NOT NULL OR NEW.submission_receipt_id IS NOT NULL OR NEW.submission_transaction_id IS NOT NULL THEN
  RAISE EXCEPTION 'so_public_intake_guard: 비공개 접수 문맥 혼용' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;


--
-- Name: so_public_line_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_public_line_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE parent public.intakes; selection record; BEGIN
 IF TG_OP<>'INSERT' AND OLD.source_form_line_id IS NOT NULL THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'so_public_line_guard: 공개 선택 원본 삭제는 파기 후속 필요' USING ERRCODE='55000'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF TG_OP='UPDATE' THEN
  IF (NEW.id,NEW.seller_id,NEW.intake_id,NEW.order_form_id,NEW.source_form_line_id,NEW.sale_option_id,NEW.form_display_price_krw,NEW.submission_transaction_id)
   IS DISTINCT FROM (OLD.id,OLD.seller_id,OLD.intake_id,OLD.order_form_id,OLD.source_form_line_id,OLD.sale_option_id,OLD.form_display_price_krw,OLD.submission_transaction_id)
   AND (NEW.source_form_line_id IS NOT NULL OR OLD.source_form_line_id IS NOT NULL) THEN
   RAISE EXCEPTION 'so_public_line_guard: 공개 선택/표시가 원본 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO parent FROM public.intakes WHERE seller_id=NEW.seller_id AND id=NEW.intake_id;
 IF parent.intake_method='form' THEN
  IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() OR NEW.order_form_id IS DISTINCT FROM parent.order_form_id
   OR parent.submission_transaction_id IS DISTINCT FROM pg_current_xact_id() OR NEW.source_form_line_id IS NULL THEN
   RAISE EXCEPTION 'so_public_line_guard: 같은 제출/form 선택 필요' USING ERRCODE='23514'; END IF;
  SELECT f.*,l.price_krw,m.id current_mapping,m.revision current_revision,m.quantity_multiplier current_multiplier,o.product_id current_product
   INTO selection FROM public.order_form_lines f
   JOIN public.sales_listings l ON (l.seller_id,l.id)=(f.seller_id,f.listing_id)
   JOIN public.mapping_rules m ON (m.seller_id,m.listing_id)=(f.seller_id,f.listing_id) AND m.retired_at IS NULL
   JOIN public.sale_options o ON (o.seller_id,o.id)=(m.seller_id,m.sale_option_id)
   JOIN public.products p ON (p.seller_id,p.id)=(o.seller_id,o.product_id)
   WHERE (f.seller_id,f.form_id,f.id,f.sale_option_id)=(NEW.seller_id,NEW.order_form_id,NEW.source_form_line_id,NEW.sale_option_id)
    AND m.sale_option_id=f.sale_option_id AND l.retired_at IS NULL AND o.retired_at IS NULL AND p.retired_at IS NULL;
  IF NOT FOUND OR selection.selected_mapping_rule_id IS NULL OR
   (selection.selected_mapping_rule_id,selection.selected_mapping_revision,selection.selected_quantity_multiplier,selection.selected_product_id)
    IS DISTINCT FROM (selection.current_mapping,selection.current_revision,selection.current_multiplier,selection.current_product) THEN
   RAISE EXCEPTION 'so_public_line_guard: 주문서 선택 변경' USING ERRCODE='23514'; END IF;
  IF NEW.form_display_price_krw IS DISTINCT FROM selection.price_krw THEN
   RAISE EXCEPTION 'so_public_line_guard: 서버 표시가 불일치' USING ERRCODE='23514'; END IF;
  NEW.submission_transaction_id:=pg_current_xact_id();
 ELSIF NEW.order_form_id IS NOT NULL OR NEW.source_form_line_id IS NOT NULL OR NEW.form_display_price_krw IS NOT NULL OR NEW.submission_transaction_id IS NOT NULL THEN
  RAISE EXCEPTION 'so_public_line_guard: 비공개 행 문맥 혼용' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;


--
-- Name: so_public_receipt_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_public_receipt_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP<>'INSERT' AND OLD.actor_type='public_form' AND OLD.operation_kind='submitPublicOrderForm' THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'so_public_receipt_guard: 공개 원본 삭제는 파기 후속 필요' USING ERRCODE='55000'; END IF;
  IF (NEW.id,NEW.seller_id,NEW.actor_type,NEW.actor_id,NEW.operation_kind,NEW.idempotency_key,NEW.request_digest,NEW.received_at,NEW.submission_transaction_id)
   IS DISTINCT FROM (OLD.id,OLD.seller_id,OLD.actor_type,OLD.actor_id,OLD.operation_kind,OLD.idempotency_key,OLD.request_digest,OLD.received_at,OLD.submission_transaction_id)
   OR (OLD.status='succeeded' AND (NEW.status,NEW.response_ref,NEW.completed_at) IS DISTINCT FROM (OLD.status,OLD.response_ref,OLD.completed_at)) THEN
   RAISE EXCEPTION 'so_public_receipt_guard: 공개 receipt 원본/결과 변경 금지' USING ERRCODE='23514'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF NEW.actor_type='public_form' AND NEW.operation_kind='submitPublicOrderForm' THEN
  IF TG_OP='INSERT' THEN NEW.submission_transaction_id:=pg_current_xact_id();
  ELSIF OLD.submission_transaction_id IS NULL THEN RAISE EXCEPTION 'so_public_receipt_guard: 공개 receipt 변환 금지' USING ERRCODE='23514'; END IF;
 ELSIF NEW.submission_transaction_id IS NOT NULL THEN
  RAISE EXCEPTION 'so_public_receipt_guard: 비공개 receipt 문맥 혼용' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;


--
-- Name: so_public_submission_complete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_public_submission_complete() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE receipt_id uuid; c public.command_receipts; i public.intakes; BEGIN
 IF TG_TABLE_NAME='command_receipts' THEN receipt_id:=NEW.id;
 ELSIF TG_TABLE_NAME='intakes' THEN receipt_id:=NEW.submission_receipt_id;
 ELSE SELECT submission_receipt_id INTO receipt_id FROM public.intakes WHERE (seller_id,id)=(NEW.seller_id,NEW.intake_id); END IF;
 IF receipt_id IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO c FROM public.command_receipts WHERE id=receipt_id;
 IF c.actor_type IS DISTINCT FROM 'public_form' OR c.operation_kind IS DISTINCT FROM 'submitPublicOrderForm' THEN RETURN NULL; END IF;
 SELECT * INTO i FROM public.intakes WHERE (seller_id,submission_receipt_id)=(c.seller_id,c.id);
 IF i.id IS NULL OR i.intake_method<>'form' OR i.order_form_id IS DISTINCT FROM c.actor_id
  OR c.submission_transaction_id IS NULL OR i.submission_transaction_id IS DISTINCT FROM c.submission_transaction_id
  OR c.status IS DISTINCT FROM 'succeeded' OR c.completed_at IS NULL OR c.response_ref->>'resourceId' IS DISTINCT FROM i.id::text
  OR NOT EXISTS(SELECT 1 FROM public.intake_lines WHERE (seller_id,intake_id)=(i.seller_id,i.id))
  OR EXISTS(SELECT 1 FROM public.intake_lines l WHERE (l.seller_id,l.intake_id)=(i.seller_id,i.id)
   AND (l.source_form_line_id IS NULL OR l.order_form_id IS DISTINCT FROM i.order_form_id OR l.submission_transaction_id IS DISTINCT FROM i.submission_transaction_id)) THEN
  RAISE EXCEPTION 'so_public_submission_complete: receipt/접수/행 원자 완료 필요' USING ERRCODE='23514'; END IF;
 IF c.submission_transaction_id=pg_current_xact_id() AND (i.state IS DISTINCT FROM '확인필요' OR i.seller_confirmed_at IS NOT NULL OR i.payment_confirmed_at IS NOT NULL) THEN
  RAISE EXCEPTION 'so_public_submission_complete: 최초 확인필요/두 확인 NULL 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_publish_supplier_template(uuid, bigint, jsonb, jsonb, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_publish_supplier_template(p_supplier uuid, p_expected bigint, p_layout jsonb, p_columns jsonb, p_format integer DEFAULT 1) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s public.suppliers; result uuid; rev bigint; actor uuid; BEGIN
 actor:=public.so_template_owner();
 SELECT * INTO s FROM public.suppliers WHERE seller_id=public.so_seller_id() AND id=p_supplier FOR UPDATE;
 IF s.id IS NULL THEN RAISE EXCEPTION '공급처 범위 밖' USING ERRCODE='42501'; END IF;
 IF p_expected IS DISTINCT FROM s.mutation_revision THEN RAISE EXCEPTION '공급처 양식 저장 전제 판 충돌' USING ERRCODE='40001'; END IF;
 SELECT revision INTO rev FROM public.supplier_template_versions WHERE seller_id=s.seller_id AND id=s.current_template_version_id;
 INSERT INTO public.supplier_template_versions(seller_id,supplier_id,revision,previous_version_id,rule_format_version,layout_spec,column_specs,created_by_user_id)
 VALUES(s.seller_id,s.id,coalesce(rev,0)+1,s.current_template_version_id,p_format,p_layout,p_columns,actor) RETURNING id INTO result;
 UPDATE public.suppliers SET current_template_version_id=result WHERE seller_id=s.seller_id AND id=s.id;
 RETURN result;
END $$;


--
-- Name: so_purge_account(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_purge_account() RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN RAISE EXCEPTION 'GAP-11: 탈퇴 효력/재가입 귀속 확정 전 실행 차단' USING ERRCODE='55000'; END $$;


--
-- Name: so_purge_pii(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_purge_pii(p_kind text, p_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_retention_context(); t timestamptz; result uuid; i intakes; f fulfillment_runs; ev uuid; asset uuid; basis_key text;
BEGIN
  IF p_kind='intake' THEN
    SELECT * INTO i FROM intakes WHERE seller_id=s AND id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '판매자 접수 없음' USING ERRCODE='42501'; END IF;
    IF i.state='등록됨' THEN
      -- 등록 사본은 연결 주문 중 가장 이른 가림 기한을 따른다.
      SELECT coalesce(i.pii_purge_due_at,min(retention_base_at)) INTO t FROM order_items WHERE seller_id=s AND order_id=i.registered_order_id;
    ELSE t:=i.pii_purge_due_at; END IF;
    basis_key:=coalesce(i.discard_event_id,i.id)::text;
  ELSIF p_kind='order_item' THEN
    PERFORM 1 FROM order_items WHERE seller_id=s AND id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '판매자 상품주문 없음' USING ERRCODE='42501'; END IF;
    PERFORM public.so_refresh_order_retention(p_id);
    SELECT mask_due_at INTO t FROM order_recipients WHERE seller_id=s AND order_item_id=p_id;
    IF NOT FOUND THEN SELECT retention_base_at INTO t FROM order_items WHERE seller_id=s AND id=p_id; END IF;
    -- 동일 기한의 서로 다른 종결 사건을 같은 PII 세대로 합치지 않는다.
    SELECT encode(sha256(convert_to(string_agg(e.id::text,',' ORDER BY e.id),'UTF8')),'hex') INTO basis_key
      FROM state_events e WHERE e.seller_id=s AND
      (EXISTS(SELECT 1 FROM fulfillment_runs x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.fulfillment_id
        AND e.to_state IN ('발송처리완료','이행중단') AND e.occurred_at=coalesce(x.dispatched_confirmed_at,x.stopped_at))
      OR EXISTS(SELECT 1 FROM claims x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.claim_id
        AND e.to_state = ANY(public.so_claim_terminal_states()) AND e.occurred_at=x.closed_at AND NOT public.so_cancel_after_stop(s,x.id)));
  ELSE RAISE EXCEPTION 'PII 대상 종류 위반' USING ERRCODE='23514'; END IF;
  IF t IS NULL OR clock_timestamp()<t THEN RAISE EXCEPTION 'PII 파기 기한/원 사건 미도래' USING ERRCODE='23514'; END IF;
  IF basis_key IS NULL THEN RAISE EXCEPTION 'PII 파기 원 사건 identity 누락' USING ERRCODE='55000'; END IF;
  IF p_kind='intake' AND i.state='등록됨' THEN
    UPDATE intakes SET pii_purge_due_at=coalesce(pii_purge_due_at,t) WHERE seller_id=s AND id=p_id;
  END IF;
  -- 최초 파기 세대의 파일 기한을 외부 처리 전에 고정해 재취득으로 연장하지 않는다.
  FOR asset IN SELECT asset_id FROM asset_intakes WHERE p_kind='intake' AND seller_id=s AND intake_id=p_id
    UNION SELECT asset_id FROM asset_order_items WHERE p_kind='order_item' AND seller_id=s AND order_item_id=p_id
    UNION SELECT a.asset_id FROM asset_intakes a JOIN intakes x ON x.seller_id=a.seller_id AND x.id=a.intake_id
      JOIN order_items oi ON oi.seller_id=x.seller_id AND oi.order_id=x.registered_order_id WHERE p_kind='order_item' AND oi.seller_id=s AND oi.id=p_id
  LOOP
    IF EXISTS(SELECT 1 FROM file_assets fa WHERE fa.id=asset AND fa.retention_fixed_at IS NULL AND
      p_kind='order_item' AND EXISTS(SELECT 1 FROM order_recipients r WHERE r.seller_id=s AND r.order_item_id=p_id AND r.masked_at IS NOT NULL AND fa.created_at>r.masked_at)
      AND NOT EXISTS(SELECT 1 FROM asset_intakes ai JOIN intakes x ON x.seller_id=ai.seller_id AND x.id=ai.intake_id WHERE ai.seller_id=s AND ai.asset_id=fa.id AND x.pii_purged_at IS NOT NULL)) THEN
      RAISE EXCEPTION '완료 뒤 추가된 PII 자산의 기준 세대 귀속 미확정' USING ERRCODE='55000'; END IF;
    PERFORM public.so_prepare_asset_purge_primitive(asset);
    UPDATE file_assets SET retention_fixed_at=coalesce(retention_fixed_at,clock_timestamp()) WHERE seller_id=s AND id=asset;
  END LOOP;
  INSERT INTO retention_steps(seller_id,target_kind,target_id,stage,basis_at,due_at,basis_event_key,state)
    VALUES(s,p_kind,p_id,'pii_db',t,t,basis_key,'pending') ON CONFLICT(seller_id,target_kind,target_id,stage,basis_at,basis_event_key) DO NOTHING;
  SELECT id INTO result FROM retention_steps WHERE seller_id=s AND target_kind=p_kind AND target_id=p_id AND stage='pii_db' AND basis_at=t AND basis_event_key=basis_key FOR UPDATE;
  IF p_kind='intake' THEN
    UPDATE intake_lines SET encrypted_recipient=NULL WHERE seller_id=s AND intake_id=p_id;
    UPDATE intakes SET encrypted_original_text=NULL,pii_purged_at=coalesce(pii_purged_at,clock_timestamp()) WHERE seller_id=s AND id=p_id;
  ELSE
    UPDATE order_recipients SET encrypted_name=NULL,encrypted_phone=NULL,encrypted_address=NULL,encrypted_postcode=NULL,encrypted_memo=NULL,
      phone_kind=NULL,privacy_state='가림',masked_at=coalesce(masked_at,clock_timestamp()) WHERE seller_id=s AND order_item_id=p_id;
    UPDATE order_items SET retention_fixed_at=coalesce(retention_fixed_at,clock_timestamp()) WHERE seller_id=s AND id=p_id;
    FOR f IN SELECT * FROM fulfillment_runs WHERE seller_id=s AND order_item_id=p_id AND state IN ('발송처리완료','이행중단') ORDER BY id FOR UPDATE LOOP
      ev:=gen_random_uuid();
      UPDATE fulfillment_runs SET state='수취인가림',version=version+1 WHERE id=f.id;
      INSERT INTO state_events(id,seller_id,domain,fulfillment_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version)
        VALUES(ev,s,'fulfillment',f.id,CASE f.state WHEN '발송처리완료' THEN 'TRN-ORD-32' ELSE 'TRN-ORD-33' END,f.state,'수취인가림','system',t,public.so_retention_policy(),ev,f.version+1);
    END LOOP;
    -- 등록 주문의 접수 사본도 같은 transaction에서 제거한다.
    UPDATE intake_lines l SET encrypted_recipient=NULL FROM orders o,order_items oi
      WHERE oi.id=p_id AND o.id=oi.order_id AND l.intake_id=o.intake_id AND l.seller_id=s;
    UPDATE intakes x SET encrypted_original_text=NULL,pii_purge_due_at=coalesce(pii_purge_due_at,t),pii_purged_at=coalesce(pii_purged_at,clock_timestamp()) FROM orders o,order_items oi
      WHERE oi.id=p_id AND o.id=oi.order_id AND x.id=o.intake_id AND x.seller_id=s;
  END IF;
  UPDATE retention_steps SET state='completed',completed_at=coalesce(completed_at,clock_timestamp()),attempts=attempts+CASE WHEN state='completed' THEN 0 ELSE 1 END WHERE id=result;
  RETURN result;
END $$;


--
-- Name: so_purge_record(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_purge_record(p_kind text, p_id uuid) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$ BEGIN
  RAISE EXCEPTION 'T277-27: 파기 증거 종료 계약 확정 전 전체 기록 파기 개방 차단' USING ERRCODE='55000';
END $$;


--
-- Name: so_purge_record_primitive(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_purge_record_primitive(p_kind text, p_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE s uuid:=public.so_retention_context(); t timestamptz; r record; asset_info record; relation_info record; outside boolean; n integer; added integer; total integer:=0;
BEGIN
  -- 같은 transaction에서 먼저 수행한 PII/사건 쓰기를 검증한 뒤 해당 행을 제거한다.
  -- 미완성인 다른 업무 쓰기를 섞지 않으며 삭제 집합의 순환 FK는 다시 지연 검사한다.
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  IF p_kind='intake' THEN
    SELECT record_purge_due_at INTO t FROM intakes WHERE seller_id=s AND id=p_id AND state='폐기됨' FOR UPDATE;
  ELSIF p_kind='order_item' THEN
    SELECT record_purge_due_at INTO t FROM order_items WHERE seller_id=s AND id=p_id FOR UPDATE;
  ELSE RAISE EXCEPTION '기록 대상 종류 위반' USING ERRCODE='23514'; END IF;
  IF NOT FOUND THEN
    IF (p_kind='intake' AND EXISTS(SELECT 1 FROM intakes WHERE id=p_id)) OR (p_kind='order_item' AND EXISTS(SELECT 1 FROM order_items WHERE id=p_id)) THEN
      RAISE EXCEPTION '판매자 기록 대상 없음' USING ERRCODE='42501'; END IF;
    RETURN 0; -- 이미 제거된 대상의 재실행은 성공 이력을 새로 만들지 않는 no-op이다.
  END IF;
  IF t IS NULL OR clock_timestamp()<t THEN RAISE EXCEPTION '기록 파기 기한 미도래' USING ERRCODE='23514'; END IF;
  -- 동일 이름의 공격자 temp가 있으면 CREATE가 실패한다. 재사용/승격하지 않는다.
  CREATE TEMP TABLE so_retention_delete_scope(table_name text NOT NULL,id uuid NOT NULL,PRIMARY KEY(table_name,id)) ON COMMIT DROP;
  INSERT INTO pg_temp.so_retention_delete_scope VALUES(CASE p_kind WHEN 'intake' THEN 'intakes' ELSE 'order_items' END,p_id);
  LOOP
    added:=0;

  PERFORM so_assert_retention_account_boundary(s);

    FOR r IN SELECT DISTINCT child.relname child_table,ca.attname child_column,parent.relname parent_table
      FROM pg_constraint k JOIN pg_class child ON child.oid=k.conrelid JOIN pg_class parent ON parent.oid=k.confrelid
      JOIN pg_namespace ns ON ns.oid=child.relnamespace
      JOIN LATERAL unnest(k.conkey,k.confkey) keys(child_key,parent_key) ON true
      JOIN pg_attribute pa ON pa.attrelid=parent.oid AND pa.attnum=keys.parent_key
      JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
      WHERE k.contype='f' AND ns.nspname='public' AND pa.attname='id' AND ca.attname<>'seller_id'
        AND EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope p WHERE p.table_name=parent.relname)
      ORDER BY child.relname,ca.attname
    LOOP
      EXECUTE format('INSERT INTO pg_temp.so_retention_delete_scope SELECT %L,c.id FROM public.%I c JOIN pg_temp.so_retention_delete_scope p ON p.table_name=%L AND p.id=c.%I WHERE c.seller_id=$1 ON CONFLICT DO NOTHING',r.child_table,r.child_table,r.parent_table,r.child_column) USING s;
      GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    END LOOP;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'orders',o.id FROM orders o WHERE o.seller_id=s
      AND EXISTS(SELECT 1 FROM order_items i JOIN pg_temp.so_retention_delete_scope x ON x.table_name='order_items' AND x.id=i.id WHERE i.order_id=o.id)
      AND NOT EXISTS(SELECT 1 FROM order_items i WHERE i.order_id=o.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='order_items' AND x.id=i.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'intake_batches',b.id FROM intake_batches b WHERE b.seller_id=s
      AND EXISTS(SELECT 1 FROM intake_lines l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='intake_lines' AND x.id=l.id WHERE l.batch_id=b.id)
      AND NOT EXISTS(SELECT 1 FROM intake_lines l WHERE l.batch_id=b.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='intake_lines' AND x.id=l.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'purchase_orders',b.id FROM purchase_orders b WHERE b.seller_id=s
      AND EXISTS(SELECT 1 FROM po_lines l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='po_lines' AND x.id=l.id WHERE l.batch_id=b.id)
      AND NOT EXISTS(SELECT 1 FROM po_lines l WHERE l.batch_id=b.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='po_lines' AND x.id=l.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'jobs',j.id FROM jobs j WHERE j.seller_id=s
      AND EXISTS(SELECT 1 FROM job_targets l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='job_targets' AND x.id=l.id WHERE l.job_id=j.id)
      AND NOT EXISTS(SELECT 1 FROM job_targets l WHERE l.job_id=j.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='job_targets' AND x.id=l.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'exceptions',e.id FROM exceptions e WHERE e.seller_id=s
      AND EXISTS(SELECT 1 FROM exception_targets l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='exception_targets' AND x.id=l.id WHERE l.exception_id=e.id)
      AND NOT EXISTS(SELECT 1 FROM exception_targets l WHERE l.exception_id=e.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='exception_targets' AND x.id=l.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    -- 단일 결과 receipt는 함께 제거한다. 다른 대상도 참조하면 아래 검사에서 차단한다.
    FOR r IN SELECT DISTINCT child.relname child_table,ca.attname child_column FROM pg_constraint k
      JOIN pg_class child ON child.oid=k.conrelid JOIN LATERAL unnest(k.conkey,k.confkey) keys(child_key,parent_key) ON true
      JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=keys.parent_key
      JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
      WHERE k.contype='f' AND k.confrelid='public.command_receipts'::regclass AND pa.attname='id'
    LOOP
      EXECUTE format('INSERT INTO pg_temp.so_retention_delete_scope SELECT %L,c.%I FROM public.%I c JOIN pg_temp.so_retention_delete_scope x ON x.table_name=%L AND x.id=c.id WHERE c.seller_id=$1 AND c.%I IS NOT NULL ON CONFLICT DO NOTHING','command_receipts',r.child_column,r.child_table,r.child_table,r.child_column) USING s;
      GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    END LOOP;
    EXIT WHEN added=0;
  END LOOP;

  PERFORM so_assert_retention_account_boundary(s);
  -- 삭제 확인된 자산의 모든 FK 소비자가 이번 집합일 때만 빈 metadata까지 제거한다.
  FOR asset_info IN SELECT f.id FROM file_assets f WHERE f.seller_id=s AND f.deleted_at IS NOT NULL AND
    (EXISTS(SELECT 1 FROM asset_order_items m JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_order_items' AND x.id=m.id WHERE m.asset_id=f.id)
    OR EXISTS(SELECT 1 FROM asset_intakes m JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_intakes' AND x.id=m.id WHERE m.asset_id=f.id)) ORDER BY f.id
  LOOP
    outside:=false;
    FOR relation_info IN SELECT DISTINCT child.relname child_table,ca.attname child_column FROM pg_constraint fk
      JOIN pg_class child ON child.oid=fk.conrelid JOIN LATERAL unnest(fk.conkey,fk.confkey) keys(child_key,parent_key) ON true
      JOIN pg_attribute pa ON pa.attrelid=fk.confrelid AND pa.attnum=keys.parent_key
      JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
      WHERE fk.contype='f' AND fk.confrelid='public.file_assets'::regclass AND pa.attname='id'
    LOOP
      EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I c WHERE c.seller_id=$1 AND c.%I=$2 AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name=%L AND x.id=c.id))',relation_info.child_table,relation_info.child_column,relation_info.child_table) INTO outside USING s,asset_info.id;
      EXIT WHEN outside;
    END LOOP;
    IF NOT outside THEN INSERT INTO pg_temp.so_retention_delete_scope VALUES('file_assets',asset_info.id) ON CONFLICT DO NOTHING; END IF;
  END LOOP;
  FOR r IN SELECT table_name,array_agg(id ORDER BY id) ids FROM pg_temp.so_retention_delete_scope GROUP BY table_name ORDER BY table_name LOOP
    EXECUTE format('SELECT id FROM public.%I WHERE seller_id=$1 AND id=ANY($2) ORDER BY id FOR UPDATE',r.table_name) USING s,r.ids;
  END LOOP;

  PERFORM so_assert_retention_account_boundary(s);

  -- 집합 확장을 마친 뒤 receipt의 모든 typed 소비자가 실제 소유 집합인지 재검사한다.
  FOR r IN SELECT DISTINCT child.relname child_table,ca.attname child_column FROM pg_constraint k
    JOIN pg_class child ON child.oid=k.conrelid JOIN LATERAL unnest(k.conkey,k.confkey) keys(child_key,parent_key) ON true
    JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=keys.parent_key
    JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
    WHERE k.contype='f' AND k.confrelid='public.command_receipts'::regclass AND pa.attname='id'
  LOOP
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I c JOIN pg_temp.so_retention_delete_scope x ON x.table_name=%L AND x.id=c.%I WHERE c.seller_id=$1 AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope p WHERE p.table_name=%L AND p.id=c.id))',r.child_table,'command_receipts',r.child_column,r.child_table) INTO outside USING s;
    IF outside THEN RAISE EXCEPTION 'receipt의 집합 밖 typed 소비자: 공유 분리 필요' USING ERRCODE='55000'; END IF;
  END LOOP;
  -- 폐쇄 집합이 미도래/타 주문을 흡수하면 삭제 전에 원자적으로 차단한다.
  IF EXISTS(SELECT 1 FROM order_items i JOIN pg_temp.so_retention_delete_scope x ON x.table_name='order_items' AND x.id=i.id
    WHERE i.record_purge_due_at IS NULL OR i.record_purge_due_at>clock_timestamp())
    OR EXISTS(SELECT 1 FROM intakes i JOIN pg_temp.so_retention_delete_scope x ON x.table_name='intakes' AND x.id=i.id
      WHERE i.state<>'등록됨' AND (i.record_purge_due_at IS NULL OR i.record_purge_due_at>clock_timestamp())) THEN
    RAISE EXCEPTION '공유 참조에 미도래 대상 포함: 관계 분리 후 재시도' USING ERRCODE='55000'; END IF;
  FOR r IN SELECT DISTINCT child.relname child_table,ca.attname child_column FROM pg_constraint k
    JOIN pg_class child ON child.oid=k.conrelid JOIN LATERAL unnest(k.conkey,k.confkey) keys(child_key,parent_key) ON true
    JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=keys.parent_key
    JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
    WHERE k.contype='f' AND k.confrelid='public.order_items'::regclass AND pa.attname='id'
  LOOP
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I c JOIN pg_temp.so_retention_delete_scope x ON x.table_name=%L AND x.id=c.id WHERE c.seller_id=$1 AND c.%I IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope p WHERE p.table_name=%L AND p.id=c.%I))',r.child_table,r.child_table,r.child_column,'order_items',r.child_column) INTO outside USING s;
    IF outside THEN RAISE EXCEPTION '공유 자식의 미도래 주문 참조: 관계 분리 필요' USING ERRCODE='55000'; END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM jobs j JOIN pg_temp.so_retention_delete_scope x ON x.table_name='jobs' AND x.id=j.id WHERE j.state NOT IN ('성공','부분성공','실패','건너뜀'))
    OR EXISTS(SELECT 1 FROM job_targets jt JOIN jobs j ON j.seller_id=jt.seller_id AND j.id=jt.job_id WHERE jt.seller_id=s
      AND (EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='job_targets' AND x.id=jt.id)
        OR EXISTS(SELECT 1 FROM po_lines l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='po_lines' AND x.id=l.id WHERE l.batch_id=jt.batch_id))
      AND (j.state NOT IN ('성공','부분성공','실패','건너뜀') OR EXISTS(SELECT 1 FROM account_leases al WHERE al.seller_id=s AND al.job_id=j.id AND al.external_write_uncertain)))
    OR EXISTS(SELECT 1 FROM claims c JOIN pg_temp.so_retention_delete_scope x ON x.table_name='claims' AND x.id=c.id WHERE c.closed_at IS NULL AND NOT public.so_cancel_after_stop(s,c.id))
    OR EXISTS(SELECT 1 FROM account_leases l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='account_leases' AND x.id=l.id WHERE l.external_write_uncertain)
    OR EXISTS(SELECT 1 FROM runner_commands c JOIN pg_temp.so_retention_delete_scope x ON x.table_name='runner_commands' AND x.id=c.id WHERE c.effect_uncertain OR c.state NOT IN ('completed','failed')) THEN
    RAISE EXCEPTION '미완료/불명 외부 효과 정리 전 기록 파기 차단' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM file_assets f WHERE f.seller_id=s AND f.deleted_at IS NULL AND
    (EXISTS(SELECT 1 FROM asset_order_items a JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_order_items' AND x.id=a.id WHERE a.asset_id=f.id)
     OR EXISTS(SELECT 1 FROM asset_intakes a JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_intakes' AND x.id=a.id WHERE a.asset_id=f.id))) THEN
    RAISE EXCEPTION '객체 삭제 확인 전 기록 파기 차단' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM retention_steps st WHERE st.seller_id=s AND st.target_kind='asset' AND st.stage='object' AND st.state<>'completed'
    AND (EXISTS(SELECT 1 FROM asset_order_items a JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_order_items' AND x.id=a.id WHERE a.asset_id=st.target_id)
      OR EXISTS(SELECT 1 FROM asset_intakes a JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_intakes' AND x.id=a.id WHERE a.asset_id=st.target_id))) THEN
    RAISE EXCEPTION '객체 미완료 단계 존재: 기록 파기 차단' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM file_assets f WHERE f.seller_id=s AND f.contains_pii AND f.deleted_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM asset_order_items m WHERE m.seller_id=s AND m.asset_id=f.id)
    AND NOT EXISTS(SELECT 1 FROM asset_intakes m WHERE m.seller_id=s AND m.asset_id=f.id)) THEN
    RAISE EXCEPTION 'PII 자산 대상 귀속 누락: 원본 소속 확인 전 기록 파기 차단' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM order_items i JOIN pg_temp.so_retention_delete_scope x ON x.table_name='order_items' AND x.id=i.id JOIN orders o ON o.id=i.order_id
    WHERE o.intake_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope z WHERE z.table_name='orders' AND z.id=o.id)) THEN
    RAISE EXCEPTION '등록 접수 행의 주문별 귀속 미확정: 관계 분리 필요' USING ERRCODE='55000'; END IF;
  -- JSON 내부를 추정하지 않는다. 이번 FK 집합 밖의 본문이 있으면 귀속을 입증할 수 없다.
  -- 이 보수적 차단은 다른 업무 JSON도 포함할 수 있으며 정상 파기 성공으로 세지 않는다(R35).
  IF EXISTS(SELECT 1 FROM command_receipts c WHERE c.seller_id=s AND c.response_ref IS NOT NULL AND c.response_ref<>'{}'::jsonb
      AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='command_receipts' AND x.id=c.id))
    OR EXISTS(SELECT 1 FROM outbox_events o WHERE o.seller_id=s AND o.payload_redacted<>'{}'::jsonb
      AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='outbox_events' AND x.id=o.id))
    OR EXISTS(SELECT 1 FROM share_attempts a WHERE a.seller_id=s AND a.message_args_redacted<>'{}'::jsonb
      AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='share_attempts' AND x.id=a.id)) THEN
    RAISE EXCEPTION '공유/응답 JSON 대상 귀속 미확정: BE/API 관계 분리 필요' USING ERRCODE='55000'; END IF;
  -- 자식 먼저 처리하며 순환 FK는 transaction 끝에서 확인한다. 모든 DELETE는 tenant를 재검사한다.
  FOR r IN SELECT table_name,array_agg(id ORDER BY id) ids FROM pg_temp.so_retention_delete_scope GROUP BY table_name
    ORDER BY CASE table_name WHEN 'outbox_events' THEN 0 WHEN 'notification_deliveries' THEN 1 WHEN 'notifications' THEN 2
      WHEN 'state_events' THEN 3 WHEN 'supplier_replies' THEN 4 WHEN 'po_assignments' THEN 5 WHEN 'po_lines' THEN 6
      WHEN 'order_items' THEN 98 WHEN 'intakes' THEN 99 WHEN 'orders' THEN 100 ELSE 10 END,table_name
  LOOP
    EXECUTE format('DELETE FROM public.%I WHERE seller_id=$1 AND id=ANY($2)',r.table_name) USING s,r.ids;
    GET DIAGNOSTICS n=ROW_COUNT; total:=total+n;
  END LOOP;
  DELETE FROM retention_steps WHERE seller_id=s AND ((target_kind=p_kind AND target_id=p_id)
    OR EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.id=target_id AND x.table_name=CASE target_kind WHEN 'intake' THEN 'intakes' WHEN 'order_item' THEN 'order_items' ELSE 'file_assets' END));
  DROP TABLE pg_temp.so_retention_delete_scope;
  RETURN total;
END $_$;


--
-- Name: FUNCTION so_purge_record_primitive(p_kind text, p_id uuid); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.so_purge_record_primitive(p_kind text, p_id uuid) IS 'T277-17 R49: 기존 보관 migration의 명시107개 FK는 지연 NO ACTION이며 RESTRICT가 아니다. 같은 transaction의 부모 삭제/동일 키 재삽입은 최종 참조가 유효하면 허용된다. 비대상 RESTRICT는 유지. 계정 종료 receipt는 집합 포함 여부와 무관하게55000. 공개 전체 기록 파기는 T277-27 gate 유지.';


--
-- Name: so_read_cursor_binding(uuid, text, bytea); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_cursor_binding(p_token_id uuid, p_kind text, p_visibility_digest bytea) RETURNS TABLE(scope_token_id uuid, period_from timestamp with time zone, period_to timestamp with time zone, sort text, request_fingerprint_salt bytea, request_fingerprint_version integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE tok public.read_snapshot_tokens; s public.read_snapshots; BEGIN
 SELECT * INTO tok FROM public.read_snapshot_tokens WHERE seller_id=public.so_seller_id() AND id=p_token_id;
 IF NOT FOUND OR tok.kind IS DISTINCT FROM p_kind
  OR tok.scope_digest IS DISTINCT FROM public.so_read_scope_digest(public.so_user_id(),p_visibility_digest,tok.request_digest)
  OR clock_timestamp()>=tok.forget_at THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 IF tok.snapshot_id IS NOT NULL THEN
  SELECT * INTO s FROM public.read_snapshots WHERE seller_id=tok.seller_id AND id=tok.snapshot_id;
 END IF;
 IF tok.request_fingerprint_version=2 AND (s.id IS NULL OR s.request_fingerprint_version<>2 OR octet_length(s.request_fingerprint_salt) IS DISTINCT FROM 32) THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 IF clock_timestamp()>=tok.forget_at THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT coalesce(tok.scope_token_id,tok.id),tok.period_from,tok.period_to,tok.sort,s.request_fingerprint_salt,tok.request_fingerprint_version;
END $$;


--
-- Name: so_read_deadline_event(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_deadline_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE po purchase_orders; n record; BEGIN
 IF NEW.domain='batch' AND NEW.to_state='전달됨' AND NEW.transition_id NOT IN ('TRN-PO-37','TRN-PO-40') AND NOT EXISTS(SELECT 1 FROM purchase_orders b WHERE b.seller_id=NEW.seller_id AND b.id=NEW.batch_id AND b.delivered_at=NEW.occurred_at AND b.delivery_evidence_event_id=NEW.id AND b.delivery_attempt_id IS NOT NULL) THEN RAISE EXCEPTION '전달 종결 사건의 원 시각/시도 기록 필요' USING ERRCODE='23514'; END IF;
 IF NEW.transition_id IN ('TRN-PO-11','TRN-PO-13','TRN-PO-37','TRN-PO-40') THEN
  SELECT * INTO po FROM purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  IF NEW.transition_id IN ('TRN-PO-37','TRN-PO-40') THEN
   -- 되돌아온 전달은 새 전달이 아니다. 처음 시각은 그대로 두고 실제 시각을 적는다.
   IF NEW.actor_type<>'system' OR po.delivered_at IS NULL OR NEW.occurred_at<=po.delivered_at THEN RAISE EXCEPTION '되돌아온 전달 사건의 system/실제 시각 필요' USING ERRCODE='23514'; END IF;
   SELECT * INTO n FROM so_batch_answer_counts(po.seller_id,po.id);
   IF (NEW.transition_id='TRN-PO-37' AND (n.waiting>0 OR n.answered>0)) OR (NEW.transition_id='TRN-PO-40' AND n.waiting=0) THEN
    RAISE EXCEPTION '되돌아온 전달의 조건 위반: 기다리는 줄 %건, 확인·송장 %건',n.waiting,n.answered USING ERRCODE='23514'; END IF;
  ELSIF EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=NEW.seller_id AND e.batch_id=NEW.batch_id AND e.transition_id IN ('TRN-PO-11','TRN-PO-13') AND e.aggregate_version<NEW.aggregate_version) THEN
   IF po.confirmed_at IS NULL OR NEW.occurred_at<=po.confirmed_at THEN RAISE EXCEPTION '다시 확인한 사건의 실제 시각 필요' USING ERRCODE='23514'; END IF;
  ELSIF po.confirmed_at IS DISTINCT FROM NEW.occurred_at THEN RAISE EXCEPTION '전체 확인 사건의 최초 시각 기록 필요' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.transition_id='TRN-EXC-12' AND (NEW.actor_type<>'system' OR NEW.reason_code IS NULL OR length(NEW.reason_code)=0 OR NOT EXISTS(SELECT 1 FROM exceptions WHERE seller_id=NEW.seller_id AND id=NEW.exception_id AND resolved_at=NEW.occurred_at)) THEN RAISE EXCEPTION '일반 자동 해소의 system/이유/시각 근거 필요' USING ERRCODE='23514'; END IF;
 IF NEW.transition_id IN ('TRN-JOB-20','TRN-JOB-21') AND NOT EXISTS(
  SELECT 1 FROM jobs j JOIN job_input_snapshots x ON x.seller_id=j.seller_id AND x.job_id=j.id AND x.input_revision=j.input_revision
  WHERE j.seller_id=NEW.seller_id AND j.id=NEW.job_id AND j.read_write='read' AND j.method='api' AND j.execution_location='server'
   AND j.kind IN ('order.collect','claim.read','product.list') AND x.read_deadline_at IS NOT NULL AND clock_timestamp()>=x.read_deadline_at
   AND NEW.occurred_at>=x.read_deadline_at AND NEW.policy_revision=x.policy_revision AND NEW.reason_code='read_deadline_passed' AND NEW.actor_type='system') THEN
  RAISE EXCEPTION '읽기 만료 종결의 입력/기한/행위자/사유 위반' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_read_ids_valid(uuid, text, uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_ids_valid(sid uuid, t text, ids uuid[]) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public'
    AS $_$ DECLARE n bigint; BEGIN
 IF t NOT IN ('products','exceptions','sales_listings','jobs') OR ids IS NULL OR array_position(ids,NULL) IS NOT NULL OR cardinality(ids)<>(SELECT count(DISTINCT x) FROM unnest(ids) x) THEN RETURN false; END IF;
 EXECUTE format('SELECT count(*) FROM public.%I WHERE seller_id=$1 AND id=ANY($2)',t) INTO n USING sid,ids;
 RETURN n=cardinality(ids);
END $_$;


--
-- Name: so_read_order_listing(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_order_listing(p_seller uuid, p_item uuid, OUT product_ids uuid[], OUT own_product_id uuid, OUT source_id uuid, OUT external_product_id text, OUT product_name text, OUT option_name text) RETURNS record
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE listing uuid; own uuid; BEGIN
 SELECT i.listing_id,i.sale_option_id,i.sales_source_id,l.external_product_id,coalesce(l.product_name_raw,i.name_snapshot),coalesce(l.option_text_raw,i.option_snapshot)
  INTO listing,own,source_id,external_product_id,product_name,option_name
  FROM public.order_items i LEFT JOIN public.sales_listings l ON l.seller_id=i.seller_id AND l.id=i.listing_id WHERE i.seller_id=p_seller AND i.id=p_item;
 IF own IS NOT NULL THEN SELECT o.product_id INTO own_product_id FROM public.sale_options o WHERE o.seller_id=p_seller AND o.id=own; END IF;
 IF listing IS NULL THEN product_ids:=array_remove(ARRAY[own_product_id],NULL);
 ELSE product_ids:=ARRAY(SELECT o.product_id FROM public.mapping_rules r JOIN public.sale_options o ON o.seller_id=r.seller_id AND o.id=r.sale_option_id WHERE r.seller_id=p_seller AND r.listing_id=listing AND r.retired_at IS NULL); END IF;
END $$;


--
-- Name: so_read_revenue_valid(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_revenue_valid(v jsonb) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$ DECLARE k text; n numeric; BEGIN
 IF v IS NULL THEN RETURN true; END IF;
 IF jsonb_typeof(v)<>'object' OR (SELECT array_agg(x ORDER BY x) FROM jsonb_object_keys(v) x) IS DISTINCT FROM
  ARRAY['cancel_count','missing_cost_sale_count','return_count','sales_amount','sales_less_supply_cost','stale','supply_cost_amount','unknown_amount_count'] THEN RETURN false; END IF;
 FOR k IN SELECT jsonb_object_keys(v) LOOP
  IF k='stale' THEN IF jsonb_typeof(v->k)<>'boolean' THEN RETURN false; END IF;
  ELSIF v->k='null'::jsonb THEN IF k NOT IN ('sales_amount','supply_cost_amount','sales_less_supply_cost') THEN RETURN false; END IF;
  ELSE
   IF jsonb_typeof(v->k)<>'number' THEN RETURN false; END IF;
   n:=(v->>k)::numeric;
   IF trunc(n)<>n OR abs(n)>9007199254740991 OR (k<>'sales_less_supply_cost' AND n<0) THEN RETURN false; END IF;
  END IF;
 END LOOP;
 RETURN (v->'supply_cost_amount'='null'::jsonb)=(v->'sales_less_supply_cost'='null'::jsonb);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END $$;


--
-- Name: so_read_scope_digest(uuid, bytea, bytea); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_scope_digest(actor uuid, visibility bytea, request bytea) RETURNS bytea
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$
 SELECT CASE WHEN actor IS NULL OR octet_length(visibility) IS DISTINCT FROM 32 OR (request IS NOT NULL AND octet_length(request)<>32) THEN NULL
 ELSE sha256(convert_to(jsonb_build_array(actor,encode(visibility,'hex'),CASE WHEN request IS NULL THEN NULL ELSE encode(request,'hex') END)::text,'UTF8')) END
$$;


--
-- Name: so_read_snapshot_complete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_snapshot_complete() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$ DECLARE sid uuid; n bigint; BEGIN
 IF (SELECT count(*) FROM public.read_snapshot_tokens WHERE seller_id=NEW.seller_id AND snapshot_id=NEW.id AND kind IN ('home','listing_connection_rows','product_sales','product_list'))<>1
  OR EXISTS(SELECT 1 FROM unnest(CASE NEW.kind WHEN 'home' THEN ARRAY['products','tasks','dispatches'] WHEN 'sales' THEN ARRAY['products','sales'] WHEN 'products' THEN ARRAY['products','sales'] ELSE ARRAY['connection_rows'] END) d WHERE NOT EXISTS(SELECT 1 FROM public.read_snapshot_coverage c WHERE c.seller_id=NEW.seller_id AND c.snapshot_id=NEW.id AND c.dataset=d)) THEN RAISE EXCEPTION '읽기 snapshot 이름공간/coverage 완결 필요' USING ERRCODE='23514'; END IF;
 IF NEW.kind IN ('home','products') THEN
  SELECT c.id INTO sid FROM public.read_snapshot_tokens t JOIN public.read_snapshots c ON c.seller_id=t.seller_id AND c.id=t.snapshot_id
   WHERE t.seller_id=NEW.seller_id AND t.id=NEW.connection_token_id AND t.kind='listing_connection_rows' AND c.kind='connection_rows' AND c.as_of=NEW.as_of AND c.build_xid=NEW.build_xid AND c.actor_user_id=NEW.actor_user_id AND c.visibility_digest=NEW.visibility_digest;
  IF NOT FOUND THEN RAISE EXCEPTION '독립 SCR-05 생성 경계 누락' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.read_snapshot_coverage c WHERE c.seller_id=NEW.seller_id AND c.snapshot_id=sid AND c.dataset='connection_rows')
   AND NOT EXISTS(SELECT 1 FROM public.read_snapshot_coverage c WHERE c.seller_id=NEW.seller_id AND c.snapshot_id=sid AND c.dataset='connection_rows' AND c.state<>'complete') THEN
   SELECT count(*) INTO n FROM public.read_snapshot_connection_rows r WHERE r.seller_id=NEW.seller_id AND r.snapshot_id=sid;
  END IF;
  IF NEW.connection_row_count IS DISTINCT FROM n THEN RAISE EXCEPTION '생성 뒤 SCR-05 요약 집합 변경 금지' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;


--
-- Name: so_read_snapshot_excluded_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_snapshot_excluded_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE s public.read_snapshots; o record; today date; planned timestamptz; BEGIN
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION '읽기 snapshot 변경 금지' USING ERRCODE='23514'; END IF;
 IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN RAISE EXCEPTION '현재 seller snapshot 필요' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM public.read_snapshots WHERE seller_id=NEW.seller_id AND id=NEW.snapshot_id FOR KEY SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION '같은 seller snapshot 필요' USING ERRCODE='23503'; END IF;
 IF s.actor_user_id IS DISTINCT FROM public.so_user_id() THEN RAISE EXCEPTION '현재 읽기 행위자 필요' USING ERRCODE='42501'; END IF;
 IF s.expires_at<=clock_timestamp() THEN RAISE EXCEPTION '읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
 IF s.build_xid<>pg_current_xact_id() THEN RAISE EXCEPTION 'snapshot 자식의 늦은 추가 금지' USING ERRCODE='23514'; END IF;
 IF s.excluded_order_count IS NULL THEN RAISE EXCEPTION '빠진 주문을 모두 확인한 홈 snapshot 필요' USING ERRCODE='23514'; END IF;
 -- "오늘"은 지금이 아니라 이 snapshot의 as_of가 속한 한국 날짜다. 자정을 넘겨 만들어도 한 날짜로 본다.
 today:=(s.as_of AT TIME ZONE 'Asia/Seoul')::date;
 IF NEW.ended_confirmed_at IS NOT NULL AND (NEW.ended_confirmed_at AT TIME ZONE 'Asia/Seoul')::date<>today THEN RAISE EXCEPTION '오늘 끝난 것을 확인한 주문 필요' USING ERRCODE='23514'; END IF;
 IF NEW.batch_id IS NOT NULL THEN
  SELECT b.scheduled_at INTO planned FROM public.purchase_orders b WHERE b.seller_id=NEW.seller_id AND b.id=NEW.batch_id
   AND (EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=b.seller_id AND e.batch_id=b.id AND e.order_item_id=NEW.order_item_id)
    OR EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=b.seller_id AND l.batch_id=b.id AND l.order_item_id=NEW.order_item_id));
  IF NOT FOUND THEN RAISE EXCEPTION '이 주문이 들었던 차수 필요' USING ERRCODE='23514'; END IF;
  NEW.scheduled_at:=coalesce(NEW.scheduled_at,planned);
  IF NEW.scheduled_at<>planned THEN RAISE EXCEPTION '빠진 차수의 예정 시각 불일치' USING ERRCODE='23514'; END IF;
  IF (NEW.scheduled_at AT TIME ZONE 'Asia/Seoul')::date>today THEN RAISE EXCEPTION '내일 이후 차수에서 빠진 주문 저장 금지' USING ERRCODE='23514'; END IF;
 END IF;
 -- 칸 이름만 둔다. NULL은 겹친 이름과 함께 셈에서 드러난다. 순서는 서버가 넣은 칸의 위치 순서 그대로다.
 IF NEW.missing_columns IS NOT NULL AND (cardinality(NEW.missing_columns)=0 OR array_ndims(NEW.missing_columns)<>1
   OR EXISTS(SELECT 1 FROM unnest(NEW.missing_columns) n WHERE n ~ '^[[:space:]\u00a0\u2000-\u200b\u3000\ufeff]*$')
   OR cardinality(NEW.missing_columns)<>(SELECT count(DISTINCT n) FROM unnest(NEW.missing_columns) n)) THEN RAISE EXCEPTION '빠진 칸 이름 위반' USING ERRCODE='23514'; END IF;
 SELECT * INTO o FROM public.so_read_order_listing(NEW.seller_id,NEW.order_item_id);
 IF o.source_id IS NULL THEN RAISE EXCEPTION '빠진 상품주문 없음' USING ERRCODE='23503'; END IF;
 -- 연결을 바꾸거나 끊어도 끝난 주문과 이미 나갔을 수 있는 주문의 옵션은 그대로다. 실제로 나갈 물건은 주문의 옵션이 정하므로 그 상품도 받는다.
 -- 옵션이 없는데 줄은 뒤에 연결된 주문은 끝났거나 보류된 네 까닭에만 있다. 그때만 연결이 있어도 상품을 모르는 채로 받는다.
 IF NEW.product_id IS NULL THEN
  IF cardinality(o.product_ids)>0 AND NOT (o.own_product_id IS NULL AND NEW.reason IN ('marketplace_canceled','marketplace_shipped','cancel_requested','exchange_check')) THEN RAISE EXCEPTION '연결된 주문의 상품 필요' USING ERRCODE='23514'; END IF;
  NEW.listing_source_id:=o.source_id; NEW.listing_external_product_id:=o.external_product_id; NEW.listing_product_name:=o.product_name; NEW.option_name:=o.option_name;
 ELSE
  IF NOT (NEW.product_id=ANY(o.product_ids) OR NEW.reason<>'mapping_required' AND NEW.product_id IS NOT DISTINCT FROM o.own_product_id) THEN RAISE EXCEPTION '빠진 주문과 상품 불일치' USING ERRCODE='23514'; END IF;
  NEW.listing_source_id:=NULL; NEW.listing_external_product_id:=NULL; NEW.listing_product_name:=NULL; NEW.option_name:=NULL;
 END IF;
 RETURN NEW;
END $_$;


--
-- Name: so_read_snapshot_excluded_limit(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_snapshot_excluded_limit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM (SELECT DISTINCT seller_id,snapshot_id FROM added) a JOIN public.read_snapshots s ON s.seller_id=a.seller_id AND s.id=a.snapshot_id
   WHERE s.excluded_order_count<(SELECT count(*) FROM public.read_snapshot_excluded_orders x WHERE x.seller_id=a.seller_id AND x.snapshot_id=a.snapshot_id)) THEN
  RAISE EXCEPTION '확인한 수보다 많은 빠진 주문' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_read_snapshot_excluded_total(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_snapshot_excluded_total() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NEW.excluded_order_count<>(SELECT count(*) FROM public.read_snapshot_excluded_orders x WHERE x.seller_id=NEW.seller_id AND x.snapshot_id=NEW.id) THEN
  RAISE EXCEPTION '확인한 빠진 주문 수와 행 수 불일치' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_read_snapshot_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_snapshot_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $_$
DECLARE s public.read_snapshots; sc public.read_snapshots; tok public.read_snapshot_tokens; ex public.exceptions; b public.purchase_orders; cp public.collection_checkpoints; l public.sales_listings; opt public.sale_options; causes uuid[]; member jsonb; ids uuid[]; tbl text; target uuid; BEGIN
 IF TG_OP='UPDATE' THEN
  IF TG_TABLE_NAME='read_snapshot_tokens' THEN
  IF OLD.expires_at<=clock_timestamp() AND OLD.snapshot_id IS NOT NULL AND NEW.snapshot_id IS NOT DISTINCT FROM OLD.snapshot_id AND NEW.after_position IS NULL
   AND ROW(NEW.id,NEW.seller_id,NEW.kind,NEW.expires_at,NEW.forget_at,NEW.scope_digest,NEW.scope_token_id,NEW.request_digest,NEW.period_from,NEW.period_to,NEW.sort,NEW.request_fingerprint_version) IS NOT DISTINCT FROM ROW(OLD.id,OLD.seller_id,OLD.kind,OLD.expires_at,OLD.forget_at,OLD.scope_digest,OLD.scope_token_id,OLD.request_digest,OLD.period_from,OLD.period_to,OLD.sort,OLD.request_fingerprint_version) THEN
   NEW.after_position:=NULL; RETURN NEW;
  END IF;
  END IF;
  IF TG_TABLE_NAME='read_snapshots' THEN
  IF OLD.payload_purged_at IS NULL AND OLD.expires_at<=clock_timestamp()
   AND NEW.payload_purged_at IS NOT NULL AND NEW.payload_purged_at>=OLD.expires_at AND NEW.payload_purged_at<=clock_timestamp()
   AND ROW(NEW.id,NEW.seller_id,NEW.kind,NEW.as_of,NEW.expires_at,NEW.forget_at,NEW.request_fingerprint_salt,NEW.request_fingerprint_version)
    IS NOT DISTINCT FROM ROW(OLD.id,OLD.seller_id,OLD.kind,OLD.as_of,OLD.expires_at,OLD.forget_at,OLD.request_fingerprint_salt,OLD.request_fingerprint_version)
   AND num_nonnulls(NEW.actor_user_id,NEW.visibility_digest,NEW.work_from,NEW.work_to,NEW.display_from,NEW.display_to,NEW.connection_token_id,NEW.connection_row_count,NEW.build_xid,NEW.mvcc_snapshot)=0 THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION '읽기 snapshot 변경 금지' USING ERRCODE='23514';
 END IF;
 IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN RAISE EXCEPTION '현재 seller snapshot 필요' USING ERRCODE='42501'; END IF;
 IF TG_TABLE_NAME='read_snapshots' THEN
  IF NEW.request_fingerprint_version IS DISTINCT FROM 2 OR NEW.request_fingerprint_salt IS NULL OR octet_length(NEW.request_fingerprint_salt)<>32 OR NEW.payload_purged_at IS NOT NULL THEN RAISE EXCEPTION '신규 snapshot은 불변 32바이트 솔트 판2 필요' USING ERRCODE='23514'; END IF;
  IF current_setting('transaction_isolation') NOT IN ('repeatable read','serializable') THEN RAISE EXCEPTION '읽기 snapshot은 고정 MVCC transaction 필요' USING ERRCODE='25001'; END IF;
  NEW.as_of:=transaction_timestamp(); NEW.expires_at:=NEW.as_of+interval '900 seconds'; NEW.forget_at:=NEW.expires_at+interval '86400 seconds';
  NEW.work_from:=((NEW.as_of AT TIME ZONE 'Asia/Seoul')::date-29)::timestamp AT TIME ZONE 'Asia/Seoul';
  NEW.work_to:=((NEW.as_of AT TIME ZONE 'Asia/Seoul')::date+1)::timestamp AT TIME ZONE 'Asia/Seoul';
  IF NEW.kind IN ('sales','products') AND NEW.display_from IS NULL AND NEW.display_to IS NULL THEN NEW.display_from:=NEW.work_from; NEW.display_to:=NEW.work_to; END IF;
  NEW.build_xid:=pg_current_xact_id(); NEW.mvcc_snapshot:=pg_current_snapshot()::text;
  IF NEW.expires_at<=clock_timestamp() THEN RAISE EXCEPTION '생성 중 읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
  IF NEW.actor_user_id IS DISTINCT FROM public.so_user_id() THEN RAISE EXCEPTION '현재 읽기 행위자 필요' USING ERRCODE='42501'; END IF;
  IF NEW.kind IN ('home','products') THEN
   -- 생성 때의 논리 연결만 복사한다. FK/CASCADE로 두 root의 물리 수명을 묶지 않는다.
   SELECT c.* INTO sc FROM public.read_snapshot_tokens t JOIN public.read_snapshots c ON c.seller_id=t.seller_id AND c.id=t.snapshot_id
    WHERE t.seller_id=NEW.seller_id AND t.id=NEW.connection_token_id AND t.kind='listing_connection_rows';
   IF NOT FOUND OR sc.kind<>'connection_rows' OR sc.actor_user_id IS DISTINCT FROM NEW.actor_user_id OR sc.visibility_digest IS DISTINCT FROM NEW.visibility_digest OR sc.as_of IS DISTINCT FROM NEW.as_of OR sc.build_xid IS DISTINCT FROM NEW.build_xid THEN RAISE EXCEPTION '같은 최초 읽기 경계의 독립 SCR-05 원천 필요' USING ERRCODE='23514'; END IF;
   NEW.connection_row_count:=NULL;
   IF EXISTS(SELECT 1 FROM public.read_snapshot_coverage c WHERE c.seller_id=NEW.seller_id AND c.snapshot_id=sc.id AND c.dataset='connection_rows')
    AND NOT EXISTS(SELECT 1 FROM public.read_snapshot_coverage c WHERE c.seller_id=NEW.seller_id AND c.snapshot_id=sc.id AND c.dataset='connection_rows' AND c.state<>'complete') THEN
    SELECT count(*) INTO NEW.connection_row_count FROM public.read_snapshot_connection_rows r WHERE r.seller_id=NEW.seller_id AND r.snapshot_id=sc.id;
   END IF;
  END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO s FROM public.read_snapshots WHERE seller_id=NEW.seller_id AND id=NEW.snapshot_id FOR KEY SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION '같은 seller snapshot 필요' USING ERRCODE='23503'; END IF;
 IF s.actor_user_id IS DISTINCT FROM public.so_user_id() THEN RAISE EXCEPTION '현재 읽기 행위자 필요' USING ERRCODE='42501'; END IF;
 IF s.expires_at<=clock_timestamp() THEN RAISE EXCEPTION '읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
 IF TG_TABLE_NAME='read_snapshot_tokens' THEN
  IF NEW.kind NOT IN ('home','listing_connection_rows','product_sales','product_list') AND NEW.after_position IS NULL THEN RAISE EXCEPTION '신규 cursor 순번 필요' USING ERRCODE='23514'; END IF;
  NEW.request_fingerprint_version:=s.request_fingerprint_version;
  NEW.expires_at:=s.expires_at; NEW.forget_at:=s.expires_at+interval '86400 seconds';
  IF NEW.kind IN ('product_sales','product_list') THEN NEW.period_from:=s.display_from; NEW.period_to:=s.display_to; END IF;
  NEW.scope_digest:=public.so_read_scope_digest(s.actor_user_id,s.visibility_digest,NEW.request_digest);
  IF NEW.kind IN ('home','listing_connection_rows','product_sales','product_list') THEN
   IF s.build_xid<>pg_current_xact_id() OR NEW.kind IS DISTINCT FROM (CASE s.kind WHEN 'home' THEN 'home' WHEN 'sales' THEN 'product_sales' WHEN 'products' THEN 'product_list' ELSE 'listing_connection_rows' END) THEN RAISE EXCEPTION 'snapshot 이름공간/생성판 불일치' USING ERRCODE='23514'; END IF;
  ELSE
   SELECT * INTO tok FROM public.read_snapshot_tokens WHERE seller_id=NEW.seller_id AND id=NEW.scope_token_id;
   IF NOT FOUND OR tok.snapshot_id IS DISTINCT FROM NEW.snapshot_id OR tok.kind IS DISTINCT FROM (CASE NEW.kind WHEN 'listListingConnectionRows' THEN 'listing_connection_rows' WHEN 'listHomeProductSales' THEN 'product_sales' WHEN 'listProducts' THEN CASE WHEN s.kind='products' THEN 'product_list' ELSE 'home' END ELSE 'home' END) THEN RAISE EXCEPTION 'cursor 원 snapshot/operation 불일치' USING ERRCODE='23514'; END IF;
   IF s.kind='products' AND (NEW.kind<>'listProducts' OR ROW(NEW.period_from,NEW.period_to,NEW.sort,NEW.request_digest) IS DISTINCT FROM ROW(s.display_from,s.display_to,tok.sort,tok.request_digest)) THEN RAISE EXCEPTION '일반 목록 cursor 최초 기간/정렬/요청 불일치' USING ERRCODE='23514'; END IF;
   IF NEW.kind='listHomeProductSales' AND ROW(NEW.period_from,NEW.period_to,NEW.sort) IS DISTINCT FROM ROW(s.display_from,s.display_to,tok.sort) THEN RAISE EXCEPTION 'sales cursor 최초 표시기간/정렬 불일치' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
 END IF;
 IF s.build_xid<>pg_current_xact_id() THEN RAISE EXCEPTION 'snapshot 자식의 늦은 추가 금지' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='read_snapshot_product_list_items' THEN
  IF s.kind<>'products' THEN RAISE EXCEPTION '일반 목록 전용 root 필요' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_products' THEN
  IF s.kind='products' THEN RAISE EXCEPTION '일반 목록은 count가 있는 전용 payload 필요' USING ERRCODE='23514'; END IF;
  IF s.kind='home' AND NEW.display_revenue IS NOT NULL THEN RAISE EXCEPTION 'home에는 요청시점 표시 매출을 보존하지 않음' USING ERRCODE='23514'; END IF;
  SELECT p.retired_at IS NOT NULL INTO NEW.archived FROM public.products p WHERE p.seller_id=NEW.seller_id AND p.id=NEW.product_id;
 ELSIF TG_TABLE_NAME='read_snapshot_tasks' THEN
  -- 빈 배열은 확인할 것이 없다. 걸린 상품이 이 snapshot에 있는지는 문장이 끝날 때 so_read_snapshot_task_products가 한 번에 본다.
  IF s.kind<>'home' OR (cardinality(NEW.product_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'products',NEW.product_ids)) OR (cardinality(NEW.exception_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'exceptions',NEW.exception_ids))
   OR (cardinality(NEW.listing_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'sales_listings',NEW.listing_ids)) OR (cardinality(NEW.job_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'jobs',NEW.job_ids)) THEN RAISE EXCEPTION '처리 줄 전체 근거/상품 tenant 불일치' USING ERRCODE='23514'; END IF;
  IF NEW.target_kind<>'mapping_group' THEN
   tbl:=CASE NEW.target_kind WHEN 'order_item' THEN 'order_items' WHEN 'batch' THEN 'purchase_orders' WHEN 'claim' THEN 'claims' WHEN 'device' THEN 'runner_devices' WHEN 'product' THEN 'products' WHEN 'sale_option' THEN 'sale_options' WHEN 'supplier' THEN 'suppliers' ELSE 'channel_connections' END;
   EXECUTE format('SELECT id FROM public.%I WHERE seller_id=$1 AND id=$2',tbl) INTO target USING NEW.seller_id,NEW.target_id;
   IF target IS NULL THEN RAISE EXCEPTION '처리 대상 tenant 불일치' USING ERRCODE='23503'; END IF;
   NEW.target_key:=sha256(convert_to(jsonb_build_array(NEW.target_kind,NEW.target_id,NEW.operation_kind)::text,'UTF8'));
   IF NEW.target_kind='product' AND NEW.product_ids IS DISTINCT FROM ARRAY[NEW.target_id] THEN RAISE EXCEPTION '상품 대상과 걸린 상품 불일치' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='batch' THEN
    SELECT * INTO STRICT b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.target_id;
    -- 자체 출고는 보내는 발주가 아니다. 상품주문마다 "직접 출고 · 송장 입력 필요"로 센다.
    -- 예외가 근거인 할 일은 저장한다. 한 건 때문에 홈 저장 전체가 실패하지 않게 하며, 화면에 세지 않는 것은 서버가 한다(DB.md §24.6).
    IF b.channel_snapshot='self' AND NEW.derived_on_read THEN RAISE EXCEPTION '자체 출고 차수의 발주 할 일 금지' USING ERRCODE='23514'; END IF;
    IF NEW.derived_on_read THEN
     IF b.channel_snapshot NOT IN ('trade_link','manual') THEN RAISE EXCEPTION '전달 경로를 확인한 차수만 보낼 발주로 저장' USING ERRCODE='23514'; END IF;
     -- 다시 보내다 실패한 차수에는 앞선 전달 시각이 남는다. 다시 보낼 것이므로 보낼 발주다.
     IF (b.delivered_at IS NOT NULL AND b.state<>'전달실패') OR b.state='취소됨' THEN RAISE EXCEPTION '이미 보냈거나 취소한 차수의 보낼 발주 금지' USING ERRCODE='23514'; END IF;
     -- 걸린 상품이 빠지면 그 상품이 나머지 N(정상 자동 상품)에 남는다. 남은 발주 줄(DB.md §23.1)만 본다: 끝났거나 확정할 때 제외한 줄은 보내지 않는다.
     -- 배정은 같은 차수의 줄을 FK로 가리키므로 줄만 봐도 배정된 주문이 빠지지 않는다.
     IF EXISTS(SELECT 1 FROM public.po_lines x JOIN public.order_items i ON i.seller_id=x.seller_id AND i.id=x.order_item_id JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
       WHERE x.seller_id=NEW.seller_id AND x.batch_id=NEW.target_id AND x.ended_at IS NULL AND NOT o.product_id=ANY(NEW.product_ids)
        AND CASE WHEN b.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=x.seller_id AND t.snapshot_id=b.template_snapshot_id AND t.line_id=x.id)
         ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=x.seller_id AND e.batch_id=x.batch_id AND e.order_item_id=x.order_item_id AND e.line_id=x.id AND (e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')) END) THEN RAISE EXCEPTION '보낼 발주에 든 상품 누락' USING ERRCODE='23514'; END IF;
    END IF;
   END IF;
   IF NEW.target_kind='sale_option' THEN
    SELECT * INTO STRICT opt FROM public.sale_options WHERE seller_id=NEW.seller_id AND id=NEW.target_id;
    IF NEW.product_ids IS DISTINCT FROM ARRAY[opt.product_id] THEN RAISE EXCEPTION '판매 옵션 대상과 걸린 상품 불일치' USING ERRCODE='23514'; END IF;
    -- 연결 자체를 정하거나 다시 확인할 줄은 mapping_group으로 센다. 옵션 한 건의 근거는 이 옵션에 연결된 줄뿐이다.
    IF EXISTS(SELECT 1 FROM public.sales_listings m WHERE m.seller_id=NEW.seller_id AND m.id=ANY(NEW.listing_ids) AND (m.mapping_state<>'연결됨'
      OR NOT EXISTS(SELECT 1 FROM public.mapping_rules r WHERE r.seller_id=m.seller_id AND r.listing_id=m.id AND r.sale_option_id=NEW.target_id AND r.retired_at IS NULL))) THEN RAISE EXCEPTION '판매 옵션에 연결된 판매 줄 필요' USING ERRCODE='23514'; END IF;
    NEW.option_name:=opt.name;
   END IF;
   -- 읽기에서 판정한 상품·판매 옵션 할 일에는 걸린 주문이 없다. 보관한 상품에서는 세지 않는다. 보낼 발주에는 주문이 있어 보관해도 센다.
   -- snapshot 행을 훑지 않고 products를 키로 찾는다. 같은 transaction의 같은 MVCC라 archived와 값이 같다.
   IF NEW.derived_on_read AND NEW.target_kind<>'batch' AND EXISTS(SELECT 1 FROM public.products p WHERE p.seller_id=NEW.seller_id AND p.id=ANY(NEW.product_ids) AND p.retired_at IS NOT NULL) THEN
    RAISE EXCEPTION '보관한 상품의 읽기 판정 할 일 금지' USING ERRCODE='23514'; END IF;
  ELSE
   -- 아래에서 판매처 원문을 채우므로 CHECK/NOT NULL 실패 상세에 원문이 남지 않게 먼저 거부한다(DB.md §18.7과 같은 경계).
   IF (NEW.id IS NOT NULL AND NEW.action_key ~ '^[a-z][a-z0-9_.:-]{0,99}$' AND NEW.category IN ('발주·상품','송장','연결·실행기','클레임') AND NEW.relation IN ('product','unlinked_sale','unrelated')
     AND (NEW.relation='product')=(cardinality(NEW.product_ids)>0) AND NEW.urgent IS NOT NULL AND NEW.position>0 AND NEW.operation_kind IS NULL AND NOT NEW.derived_on_read) IS NOT TRUE THEN
    RAISE EXCEPTION '연결 처리 줄 저장 입력 불일치' USING ERRCODE='23514'; END IF;
   IF cardinality(NEW.listing_ids)=0 THEN RAISE EXCEPTION '연결 처리 줄의 정확키 원천 필요' USING ERRCODE='23514'; END IF;
   SELECT * INTO STRICT l FROM public.sales_listings WHERE seller_id=NEW.seller_id AND id=ANY(NEW.listing_ids) ORDER BY id LIMIT 1;
   IF EXISTS(SELECT 1 FROM public.sales_listings m WHERE m.seller_id=NEW.seller_id AND m.id=ANY(NEW.listing_ids)
     AND (m.sales_source_id IS DISTINCT FROM l.sales_source_id OR m.option_text_raw IS DISTINCT FROM l.option_text_raw
       OR (l.external_product_id IS NOT NULL AND m.external_product_id IS DISTINCT FROM l.external_product_id)
       OR (l.external_product_id IS NULL AND (m.external_product_id IS NOT NULL OR m.product_name_raw IS DISTINCT FROM l.product_name_raw)))) THEN RAISE EXCEPTION '연결 처리 줄 정확키 불일치' USING ERRCODE='23514'; END IF;
   NEW.target_key:=sha256(convert_to(jsonb_build_array(l.sales_source_id,CASE WHEN l.external_product_id IS NULL THEN 'raw_name' ELSE 'external_id' END,coalesce(l.external_product_id,l.product_name_raw),l.option_text_raw)::text,'UTF8'));
   NEW.listing_source_id:=l.sales_source_id; NEW.listing_external_product_id:=l.external_product_id; NEW.listing_product_name:=l.product_name_raw; NEW.option_name:=l.option_text_raw;
  END IF;
  IF NEW.target_kind IN ('collection_scope','operation_scope') AND cardinality(NEW.exception_ids)=0 THEN RAISE EXCEPTION '연결 종류의 예외 원천 필요' USING ERRCODE='23514'; END IF;
  FOR ex IN SELECT * FROM public.exceptions WHERE seller_id=NEW.seller_id AND id=ANY(NEW.exception_ids) LOOP
   IF ex.kind='dispatch_after_due' AND ROW(NEW.target_kind,NEW.target_id,NEW.category,NEW.urgent) IS DISTINCT FROM ROW('batch'::text,ex.cause_id,'발주·상품'::text,true) THEN RAISE EXCEPTION '발송 기한 할 일의 발주서 대상 불일치' USING ERRCODE='23514'; END IF;
   IF ex.kind='dispatch_time_missing' AND ROW(NEW.target_kind,NEW.target_id,NEW.category) IS DISTINCT FROM ROW('supplier'::text,ex.cause_id,'발주·상품'::text) THEN RAISE EXCEPTION '발주 시각이 없는 할 일의 공급처 대상 불일치' USING ERRCODE='23514'; END IF;
   IF ex.kind='collection_delayed' AND (NEW.target_kind<>'collection_scope' OR NEW.target_id IS DISTINCT FROM ex.cause_id OR NEW.operation_kind IS DISTINCT FROM ex.read_operation_kind OR NEW.relation<>'unrelated' OR NEW.category<>'연결·실행기') THEN RAISE EXCEPTION '예외 원본의 읽기 범위 불일치' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='collection_scope' AND ex.kind<>'collection_delayed' THEN RAISE EXCEPTION '수집 지연의 읽기 원천 필요' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='operation_scope' AND (ex.cause_domain<>'job' OR NOT ex.cause_id=ANY(NEW.job_ids)) THEN RAISE EXCEPTION '예외에 결박된 작업 원천 필요' USING ERRCODE='23514'; END IF;
  END LOOP;
  -- 품목명 할 일은 공급처와 판매 옵션의 짝마다 한 줄이다. 공급처는 근거 예외에서 읽는다(DB.md §22.4).
  -- 이 열을 모르는 서버가 비워 두면 근거의 공급처가 하나일 때만 채운다. 여럿을 한 줄에 합친 옛 모양은 비워 둔 채 받는다.
  IF NEW.action_key='supplier_item_name_missing' AND NEW.target_kind='sale_option' THEN
   SELECT array_agg(DISTINCT x.supplier_id) INTO causes FROM public.exceptions x WHERE x.seller_id=NEW.seller_id AND x.id=ANY(NEW.exception_ids);
   IF NEW.supplier_id IS NULL THEN IF cardinality(causes)=1 THEN NEW.supplier_id:=causes[1]; END IF;
   ELSIF causes IS DISTINCT FROM ARRAY[NEW.supplier_id] THEN RAISE EXCEPTION '품목명 할 일의 공급처와 예외 근거 불일치' USING ERRCODE='23514'; END IF;
  END IF;
  IF NEW.target_kind='operation_scope' AND (cardinality(NEW.job_ids)=0 OR EXISTS(SELECT 1 FROM public.jobs j WHERE j.seller_id=NEW.seller_id AND j.id=ANY(NEW.job_ids) AND (j.connection_id IS DISTINCT FROM NEW.target_id OR j.kind IS DISTINCT FROM NEW.operation_kind))) THEN RAISE EXCEPTION '현재 작업 종류/연결 원천 필요' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_dispatches' THEN
  SELECT * INTO STRICT b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  IF s.kind<>'home' OR ROW(NEW.scheduled_at,NEW.batch_state) IS DISTINCT FROM ROW(b.scheduled_at,b.state) OR NEW.sent IS DISTINCT FROM (b.delivered_at IS NOT NULL)
   OR (NEW.sent AND ROW(NEW.delivery_attempt_id,NEW.delivery_event_id,NEW.delivered_at) IS DISTINCT FROM ROW(b.delivery_attempt_id,b.delivery_evidence_event_id,b.delivered_at)) THEN RAISE EXCEPTION '현재 차수 전달 근거 불일치' USING ERRCODE='23514'; END IF;
  -- 이 열을 모르는 서버가 비워 두면 원본 값을 채운다. NULL로 남는 것은 이 판 전의 행뿐이다.
  NEW.channel_snapshot:=coalesce(NEW.channel_snapshot,b.channel_snapshot);
  IF NEW.channel_snapshot IS DISTINCT FROM b.channel_snapshot THEN RAISE EXCEPTION '현재 차수 전달 경로 불일치' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_dispatch_items' THEN
  IF NOT EXISTS(SELECT 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id=NEW.order_item_id) THEN RAISE EXCEPTION '포함 상품주문 tenant 불일치' USING ERRCODE='23503'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.po_lines pl JOIN public.order_items i ON i.seller_id=pl.seller_id AND i.id=pl.order_item_id LEFT JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
    WHERE pl.seller_id=NEW.seller_id AND pl.batch_id=NEW.batch_id AND pl.order_item_id=NEW.order_item_id AND i.sale_option_id IS NOT DISTINCT FROM NEW.sale_option_id AND o.product_id IS NOT DISTINCT FROM NEW.product_id) THEN RAISE EXCEPTION '차수 포함/상품옵션 원천 불일치' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_connection_rows' THEN
 BEGIN
  -- CHECK/NOT NULL 실패 tuple 상세에 payload 원문이 복제되지 않게 먼저 거부한다.
  IF NEW.id IS NULL OR NEW.key_domain IS NULL OR NEW.key_domain NOT IN ('external_id','raw_name')
   OR NEW.position IS NULL OR NEW.position<=0 OR NEW.waiting_order_count IS NULL OR NEW.waiting_order_count<0
   OR jsonb_typeof(NEW.members) IS DISTINCT FROM 'array' THEN
   RAISE EXCEPTION 'SCR-05 저장 입력 불일치' USING ERRCODE='23514';
  END IF;
  SELECT * INTO STRICT l FROM public.sales_listings WHERE seller_id=NEW.seller_id AND id=NEW.representative_listing_id;
  IF s.kind<>'connection_rows' OR l.sales_source_id IS DISTINCT FROM NEW.sales_source_id OR (l.external_product_id IS NULL)<>(NEW.key_domain='raw_name') OR NEW.external_product_id COLLATE "C" IS DISTINCT FROM l.external_product_id COLLATE "C"
   OR NEW.display_product_name COLLATE "C" IS DISTINCT FROM l.product_name_raw COLLATE "C" OR NEW.option_text COLLATE "C" IS DISTINCT FROM l.option_text_raw COLLATE "C"
   OR jsonb_typeof(NEW.members)<>'array' OR jsonb_array_length(NEW.members)=0 THEN RAISE EXCEPTION 'SCR-05 원천/구성 필요' USING ERRCODE='23514'; END IF;
  ids:='{}';
  FOR member IN SELECT value FROM jsonb_array_elements(NEW.members) LOOP
   IF jsonb_typeof(member)<>'object' OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(member) k) IS DISTINCT FROM ARRAY['listing_id','mapping_state']
    OR NOT EXISTS(SELECT 1 FROM public.sales_listings m WHERE m.seller_id=NEW.seller_id AND m.id=(member->>'listing_id')::uuid AND m.sales_source_id=l.sales_source_id AND m.mapping_state=member->>'mapping_state' AND m.option_text_raw COLLATE "C"=l.option_text_raw COLLATE "C"
     AND ((l.external_product_id IS NOT NULL AND m.external_product_id COLLATE "C"=l.external_product_id COLLATE "C") OR (l.external_product_id IS NULL AND m.external_product_id IS NULL AND m.product_name_raw COLLATE "C"=l.product_name_raw COLLATE "C"))) THEN RAISE EXCEPTION 'SCR-05 정확키/구성 상태 불일치' USING ERRCODE='23514'; END IF;
   ids:=array_append(ids,(member->>'listing_id')::uuid);
  END LOOP;
  IF NOT public.so_read_ids_valid(NEW.seller_id,'sales_listings',ids) OR NOT NEW.representative_listing_id=ANY(ids) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.members) m WHERE m->>'mapping_state' IN ('발견됨','제안있음')) THEN RAISE EXCEPTION 'SCR-05 전체 구성/연결 필요 근거 필요' USING ERRCODE='23514'; END IF;
  IF NEW.representative_listing_id::text IS DISTINCT FROM (SELECT min(x::text) FROM unnest(ids) x) THEN RAISE EXCEPTION 'SCR-05 대표 최종ID 불일치' USING ERRCODE='23514'; END IF;
  NEW.key_digest:=sha256(convert_to(jsonb_build_array(l.sales_source_id,NEW.key_domain,coalesce(l.external_product_id,l.product_name_raw),l.option_text_raw)::text,'UTF8'));
 EXCEPTION WHEN OTHERS THEN
  -- 구성 JSON의 UUID cast 등 오류 상세에도 입력 원문을 복제하지 않는다.
  RAISE EXCEPTION 'SCR-05 snapshot 저장 검증 실패' USING ERRCODE=SQLSTATE;
 END;
 ELSIF TG_TABLE_NAME='read_snapshot_coverage' THEN
 IF NOT ((s.kind='home' AND NEW.dataset IN ('products','tasks','dispatches')) OR (s.kind IN ('sales','products') AND NEW.dataset IN ('products','sales')) OR (s.kind='connection_rows' AND NEW.dataset='connection_rows')) THEN RAISE EXCEPTION '독립 snapshot의 coverage 범위 불일치' USING ERRCODE='23514'; END IF;
 IF NEW.checkpoint_id IS NOT NULL THEN
  SELECT * INTO STRICT cp FROM public.collection_checkpoints WHERE seller_id=NEW.seller_id AND id=NEW.checkpoint_id;
  IF ROW(NEW.scope_id,NEW.operation_kind,NEW.last_complete_until,NEW.last_success_at) IS DISTINCT FROM ROW(cp.scope_id,cp.operation_kind,cp.last_complete_until,cp.last_success_at) THEN RAISE EXCEPTION '수집 coverage 근거 불일치' USING ERRCODE='23514'; END IF;
 END IF;
 END IF;
 RETURN NEW;
END $_$;


--
-- Name: so_read_snapshot_remaining(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_snapshot_remaining() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE kept boolean:=false; line uuid; BEGIN
 -- 끝나지 않은 줄에서 so_self_line_kept는 확정할 때 제외하지 않은 줄인지만 본다. 제외 조건을 여기에 또 적지 않는다.
 -- 한 차수에 같은 주문의 줄이 둘 이상일 수 있어 하나라도 있는지 본다. 차수 전체를 읽는 so_handoff_open_items는 행마다 부르지 않는다.
 -- 함수를 SELECT 안이 아니라 대입으로 부른다. SELECT 안에서 부르면 행마다 함수의 계획을 새로 세워 5,000건에 1초가 더 든다.
 FOR line IN SELECT l.id FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.batch_id AND l.order_item_id=NEW.order_item_id AND l.ended_at IS NULL LOOP
  kept:=public.so_self_line_kept(NEW.seller_id,line); EXIT WHEN kept;
 END LOOP;
 -- 이 열을 모르는 서버가 비워 두면 채운다.
 NEW.remaining:=coalesce(NEW.remaining,kept);
 IF NEW.remaining<>kept THEN RAISE EXCEPTION '남은 주문 표시와 발주 줄 불일치' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_read_snapshot_task_facts(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_snapshot_task_facts() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE c public.claims; o record; item uuid:=NEW.target_id; BEGIN
 IF NEW.target_kind='claim' OR NEW.claim_id IS NOT NULL THEN
  SELECT * INTO c FROM public.claims WHERE seller_id=NEW.seller_id AND id=CASE NEW.target_kind WHEN 'claim' THEN NEW.target_id ELSE NEW.claim_id END;
  IF NOT FOUND THEN RAISE EXCEPTION '할 일의 클레임 없음' USING ERRCODE='23503'; END IF;
  IF NEW.target_kind='order_item' AND c.order_item_id<>NEW.target_id THEN RAISE EXCEPTION '할 일의 클레임과 상품주문 불일치' USING ERRCODE='23514'; END IF;
  IF NEW.claim_type<>c.kind OR NEW.claim_state<>coalesce(c.cancel_state,c.return_state) THEN RAISE EXCEPTION '할 일의 클레임 값과 원천 불일치' USING ERRCODE='23514'; END IF;
  item:=c.order_item_id;
 END IF;
 -- 고쳐진 옛 송장은 지금의 판과 짝이 아니다. 서버가 읽은 뒤에 고쳐진 송장은 이 snapshot에서 아직 고쳐지지 않았으므로 저장된다.
 IF NEW.shipment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.shipments h JOIN public.fulfillment_runs f ON f.seller_id=h.seller_id AND f.id=h.fulfillment_id
   JOIN public.order_items i ON i.seller_id=f.seller_id AND i.id=f.order_item_id WHERE h.seller_id=NEW.seller_id AND h.id=NEW.shipment_id AND h.superseded_at IS NULL AND i.id=item AND i.mutation_revision=NEW.order_revision) THEN
  RAISE EXCEPTION '할 일의 송장과 상품주문의 판 불일치' USING ERRCODE='23514'; END IF;
 IF NEW.relation='unlinked_claim' THEN
  SELECT * INTO STRICT o FROM public.so_read_order_listing(NEW.seller_id,item);
  -- 서버는 주문의 옵션이 없으면 연결되지 않은 클레임으로 본다. 그 뒤에 판매 줄을 연결해도 끝난 주문의 옵션은 채워지지 않는다.
  IF cardinality(o.product_ids)>0 AND o.own_product_id IS NOT NULL THEN RAISE EXCEPTION '상품에 연결된 주문의 클레임은 상품의 할 일' USING ERRCODE='23514'; END IF;
  NEW.listing_source_id:=o.source_id; NEW.listing_external_product_id:=o.external_product_id; NEW.listing_product_name:=o.product_name; NEW.option_name:=o.option_name;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: so_read_snapshot_task_products(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_read_snapshot_task_products() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE r record; BEGIN
 FOR r IN SELECT DISTINCT seller_id,snapshot_id FROM added LOOP
  IF EXISTS(SELECT p FROM added t CROSS JOIN LATERAL unnest(t.product_ids) p WHERE t.seller_id=r.seller_id AND t.snapshot_id=r.snapshot_id
    EXCEPT SELECT sp.product_id FROM public.read_snapshot_products sp WHERE sp.seller_id=r.seller_id AND sp.snapshot_id=r.snapshot_id) THEN
   RAISE EXCEPTION '처리 줄 전체 근거/상품 tenant 불일치' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN NULL;
END $$;


--
-- Name: FUNCTION so_read_snapshot_task_products(); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.so_read_snapshot_task_products() IS 'T277-140: 할 일에 걸린 상품이 모두 같은 snapshot에 있는지 INSERT 문장마다 한 번 확인';


--
-- Name: so_recipient_retention_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_recipient_retention_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; expected timestamptz;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=NEW.seller_id AND id=NEW.order_item_id FOR UPDATE;
  expected:=i.retention_base_at;
  IF i.retention_fixed_at IS NOT NULL THEN
    IF EXISTS(SELECT 1 FROM claims WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id AND closed_at IS NULL AND NOT public.so_cancel_after_stop(seller_id,id)) THEN expected:=NULL;
    ELSE
      SELECT public.so_retention_hours(max(at),720) INTO expected FROM (
        SELECT coalesce(dispatched_confirmed_at,stopped_at) at FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id
        UNION ALL SELECT closed_at FROM claims WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id AND NOT public.so_cancel_after_stop(seller_id,id)
      ) clock_sources;
    END IF;
    IF TG_OP='UPDATE' AND OLD.masked_at IS NOT NULL AND NEW.masked_at IS NULL THEN NEW.mask_due_at:=expected; END IF;
  END IF;
  IF NEW.mask_due_at IS DISTINCT FROM expected AND (TG_OP='INSERT' OR OLD.masked_at IS NULL OR NEW.masked_at IS NULL) THEN
    RAISE EXCEPTION '가림 기한은 원 이행/클레임 사건에서 계산' USING ERRCODE='23514'; END IF;
  IF NEW.masked_at IS NOT NULL AND (NEW.mask_due_at IS NULL OR clock_timestamp()<NEW.mask_due_at OR NEW.masked_at<NEW.mask_due_at) THEN
    RAISE EXCEPTION '미도래 가림 완료 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' AND OLD.masked_at IS NOT NULL AND NEW.masked_at IS NOT NULL AND
    (NEW.masked_at IS DISTINCT FROM OLD.masked_at OR NEW.mask_due_at IS DISTINCT FROM OLD.mask_due_at) THEN
    RAISE EXCEPTION '완료된 PII 세대의 가림 증거 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;


--
-- Name: so_refresh_order_retention(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_refresh_order_retention(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; r order_recipients; t timestamptz; basis jsonb;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=public.so_seller_id() AND id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '주문 보관 판매자 대상 없음' USING ERRCODE='42501'; END IF;
  SELECT * INTO r FROM order_recipients WHERE seller_id=i.seller_id AND order_item_id=i.id FOR UPDATE;
  IF r.masked_at IS NOT NULL AND i.retention_base_at IS NOT NULL THEN
    UPDATE order_items SET retention_fixed_at=coalesce(retention_fixed_at,r.masked_at) WHERE id=i.id;
    RETURN;
  END IF;
  -- 이행중단으로 끝난 뒤 새로 읽힌 취소(TRN-CAN-43·44)는 열려 있어도 닫혀도 기한을 바꾸지 않는다.
  IF EXISTS(SELECT 1 FROM claims WHERE seller_id=i.seller_id AND order_item_id=i.id AND closed_at IS NULL AND NOT public.so_cancel_after_stop(seller_id,id)) THEN
    t:=NULL; basis:=NULL;
  ELSE
    SELECT max(at),jsonb_agg(jsonb_build_object('kind',kind,'id',id,'at',at,'events',events) ORDER BY kind,id)
    INTO t,basis FROM (
      SELECT 'fulfillment' kind,f.id,coalesce(f.dispatched_confirmed_at,f.stopped_at) at,
        (SELECT jsonb_agg(jsonb_build_object('event_id',e.id,'policy_revision',e.policy_revision)) FROM state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id
          AND e.to_state IN ('발송처리완료','이행중단') AND e.occurred_at=coalesce(f.dispatched_confirmed_at,f.stopped_at)) events FROM fulfillment_runs f
      WHERE f.seller_id=i.seller_id AND f.order_item_id=i.id AND coalesce(f.dispatched_confirmed_at,f.stopped_at) IS NOT NULL
      UNION ALL SELECT 'claim',c.id,c.closed_at,
        (SELECT jsonb_agg(jsonb_build_object('event_id',e.id,'policy_revision',e.policy_revision)) FROM state_events e WHERE e.seller_id=c.seller_id AND e.claim_id=c.id
          AND e.to_state = ANY(public.so_claim_terminal_states()) AND e.occurred_at=c.closed_at)
        FROM claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.id AND c.closed_at IS NOT NULL AND NOT public.so_cancel_after_stop(c.seller_id,c.id)
    ) x;
    -- 클레임 종결만으로 아직 끝나지 않은 주문의 새 가림 시계를 만들지 않는다.
    IF NOT EXISTS(SELECT 1 FROM fulfillment_runs WHERE seller_id=i.seller_id AND order_item_id=i.id
      AND coalesce(dispatched_confirmed_at,stopped_at) IS NOT NULL) THEN t:=NULL; basis:=NULL; END IF;
    t:=public.so_retention_hours(t,720);
  END IF;
  IF r.masked_at IS NOT NULL AND r.mask_due_at IS DISTINCT FROM t THEN
    RAISE EXCEPTION '보관 이관 차단: 가림 원 기한과 이행/클레임 사건 모순' USING ERRCODE='55000'; END IF;
  IF i.retention_fixed_at IS NULL THEN
    UPDATE order_items SET retention_base_at=t,record_purge_due_at=public.so_retention_five_years(t),retention_basis=basis,retention_fixed_at=r.masked_at WHERE id=i.id;
  END IF;
  UPDATE order_recipients SET mask_due_at=t WHERE order_item_id=i.id;
END $$;


--
-- Name: so_register_local_identity_database(name); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_register_local_identity_database(p_expected_database name) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE db_oid oid; BEGIN
 IF p_expected_database IS DISTINCT FROM current_database()::name
 OR p_expected_database::text !~ '^sellerorder_verify[a-z_]*$' THEN
  RAISE EXCEPTION 'so_register_local_identity_database: 격리 로컬 DB 이름 불일치' USING ERRCODE='42501'; END IF;
 SELECT oid INTO db_oid FROM pg_catalog.pg_database WHERE datname=current_database();
 INSERT INTO public.auth_local_test_gate(singleton,database_name,database_oid) VALUES(true,p_expected_database,db_oid)
 ON CONFLICT(singleton) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM public.auth_local_test_gate WHERE database_name=p_expected_database AND database_oid=db_oid) THEN
  RAISE EXCEPTION 'so_register_local_identity_database: 기존 허용의 DB 귀속 불일치' USING ERRCODE='42501'; END IF;
END $_$;


--
-- Name: so_register_quarantined_file(text, text, text, text, boolean, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_register_quarantined_file(p_purpose text, p_object_key text, p_local_temp_ref text, p_content_hash text, p_contains_pii boolean, p_delete_due_at timestamp with time zone) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE s uuid:=public.so_seller_id(); at timestamptz:=clock_timestamp(); result uuid;
BEGIN
 IF s IS NULL THEN RAISE EXCEPTION '판매자 문맥 필요' USING ERRCODE='42501'; END IF;
 -- supplier_template은 과거 자료의 용도다. 양식 원본은 저장하지 않는다.
 IF p_purpose IS NULL OR p_purpose NOT IN ('order_import','product_import','tracking_import','inspection_photo','redacted_evidence','batch_export') THEN
  RAISE EXCEPTION '등록할 수 없는 파일 용도' USING ERRCODE='23514',CONSTRAINT='file_inspection_input'; END IF;
 IF num_nonnulls(p_object_key,p_local_temp_ref)=0 OR btrim(p_object_key)='' OR btrim(p_local_temp_ref)='' OR p_contains_pii IS NULL
  OR p_content_hash IS NULL OR p_content_hash !~ '^[a-f0-9]{64}$' OR p_delete_due_at<=at THEN
  RAISE EXCEPTION '파일 등록 값 위반' USING ERRCODE='23514',CONSTRAINT='file_inspection_input'; END IF;
 INSERT INTO public.file_assets(seller_id,purpose,object_key,local_temp_ref,content_hash,contains_pii,delete_due_at,inspection_state,created_at,updated_at)
  VALUES(s,p_purpose,p_object_key,p_local_temp_ref,p_content_hash,p_contains_pii,p_delete_due_at,'검사중',at,at) RETURNING id INTO result;
 RETURN result;
END $_$;


--
-- Name: so_relational_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_relational_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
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
    target:=CASE NEW.cause_domain WHEN 'connection' THEN 'channel_connections' WHEN 'job' THEN 'jobs' WHEN 'fulfillment' THEN 'fulfillment_runs' WHEN 'batch' THEN 'purchase_orders' WHEN 'claim' THEN 'claims' WHEN 'intake' THEN 'intakes' WHEN 'listing' THEN 'sales_listings' WHEN 'ai_task' THEN 'ai_tasks' WHEN 'device' THEN 'runner_devices' WHEN 'order_item' THEN 'order_items' WHEN 'supplier' THEN 'suppliers' END;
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
END $_$;


--
-- Name: so_release_ended_assignment(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_release_ended_assignment(p_batch uuid, p_item uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 DELETE FROM public.po_assignments a USING public.po_lines l WHERE a.seller_id=public.so_seller_id() AND a.batch_id=p_batch AND a.order_item_id=p_item
  AND l.seller_id=a.seller_id AND l.id=a.line_id AND l.ended_at IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION '끝난 줄의 배정 없음' USING ERRCODE='23514'; END IF;
END $$;


--
-- Name: so_replacement_supplier_check(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_replacement_supplier_check(p_seller uuid, p_run uuid) RETURNS void
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE chosen uuid; answered uuid[]; BEGIN
 SELECT f.supplier_id INTO chosen FROM public.fulfillment_runs f WHERE f.seller_id=p_seller AND f.id=p_run;
 answered:=ARRAY(SELECT public.so_out_of_stock_suppliers(p_seller,p_run));
 IF array_position(answered,NULL) IS NOT NULL THEN RAISE EXCEPTION '품절로 답한 공급처를 알 수 없어 대체 공급처를 정할 수 없음' USING ERRCODE='23514'; END IF;
 IF chosen IS NULL OR chosen=ANY(answered) THEN RAISE EXCEPTION '이 주문에 품절로 답한 공급처는 대체 공급처로 정할 수 없음' USING ERRCODE='23514'; END IF;
END $$;


--
-- Name: so_reserve_file_preview(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_reserve_file_preview(p_file uuid, p_preview_object_key text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_seller_id(); f public.file_assets; due timestamptz;
BEGIN
 IF p_preview_object_key IS NULL THEN RAISE EXCEPTION '미리보기 참조 필요' USING ERRCODE='23514',CONSTRAINT='file_preview_key'; END IF;
 SELECT * INTO f FROM public.file_assets WHERE seller_id=s AND id=p_file FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '판매자 파일 없음' USING ERRCODE='42501'; END IF;
 -- 기한 식은 so_complete_file_inspection과 같다. 정리가 시작된 파일에 새 객체를 만들지 않는다.
 due:=CASE WHEN f.retention_fixed_at IS NOT NULL THEN f.delete_due_at WHEN public.so_asset_has_targets(f.id) THEN public.so_asset_retention_due(f.id) ELSE f.delete_due_at END;
 IF f.deleted_at IS NOT NULL OR due<=clock_timestamp() THEN RAISE EXCEPTION '만료되거나 삭제된 파일' USING ERRCODE='55000',CONSTRAINT='file_inspection_closed'; END IF;
 IF f.preview_object_key=p_preview_object_key THEN RETURN; END IF;
 IF f.preview_object_key IS NOT NULL THEN RAISE EXCEPTION '이미 다른 미리보기 참조가 있음' USING ERRCODE='23514',CONSTRAINT='file_preview_conflict'; END IF;
 IF f.inspection_state<>'검사중' OR f.checked_at IS NOT NULL THEN RAISE EXCEPTION '검사 중이 아닌 파일' USING ERRCODE='55000',CONSTRAINT='file_inspection_closed'; END IF;
 UPDATE public.file_assets SET preview_object_key=p_preview_object_key,updated_at=clock_timestamp() WHERE seller_id=s AND id=f.id;
END $$;


--
-- Name: so_retention_context(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_retention_context() RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_seller_id();
BEGIN
  IF s IS NULL OR NOT EXISTS(SELECT 1 FROM sellers WHERE id=s) THEN
    RAISE EXCEPTION '보관 정리 판매자 문맥 누락' USING ERRCODE='42501'; END IF;
  RETURN s;
END $$;


--
-- Name: so_retention_delete_allowed(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_retention_delete_allowed(p_table text, p_id uuid) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF current_user<>'sellerorder_owner' OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('pg_temp.so_retention_delete_scope')
    AND relowner='sellerorder_owner'::regrole) THEN RETURN false; END IF;
  RETURN EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope WHERE table_name=p_table AND id=p_id);
END $$;


--
-- Name: so_retention_five_years(timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_retention_five_years(t timestamp with time zone) RETURNS timestamp with time zone
    LANGUAGE sql IMMUTABLE STRICT
    SET search_path TO 'pg_catalog'
    AS $$
  SELECT ((t AT TIME ZONE 'Asia/Seoul') + interval '5 years') AT TIME ZONE 'Asia/Seoul'
$$;


--
-- Name: so_retention_hours(timestamp with time zone, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_retention_hours(t timestamp with time zone, h integer) RETURNS timestamp with time zone
    LANGUAGE sql IMMUTABLE STRICT
    SET search_path TO 'pg_catalog'
    AS $$ SELECT t + h * interval '1 hour' $$;


--
-- Name: so_retention_parent_lock(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_retention_parent_lock() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF TG_OP='UPDATE' AND ROW(NEW.seller_id,NEW.order_item_id) IS DISTINCT FROM ROW(OLD.seller_id,OLD.order_item_id) THEN
    RAISE EXCEPTION '보관 대상 부모 변경 금지' USING ERRCODE='23514'; END IF;
  PERFORM 1 FROM order_items WHERE seller_id=NEW.seller_id AND id=NEW.order_item_id FOR UPDATE;
  RETURN NEW;
END $$;


--
-- Name: so_retention_policy(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_retention_policy() RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$ SELECT 'BR-009:2/DEC-035@0776dbd003daa893ecd7e5cfa9039e180c916485/DB:draft.6/20261213143000'::text $$;


--
-- Name: so_retention_refresh_trigger(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_retention_refresh_trigger() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN RAISE EXCEPTION '보관 판매자 문맥 불일치' USING ERRCODE='42501'; END IF;
  PERFORM public.so_refresh_order_retention(NEW.order_item_id); RETURN NULL;
END $$;


--
-- Name: so_retention_source_evidence(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_retention_source_evidence() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
  IF TG_TABLE_NAME='fulfillment_runs' THEN
    IF (NEW.dispatched_confirmed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=NEW.seller_id AND fulfillment_id=NEW.id AND to_state='발송처리완료' AND occurred_at=NEW.dispatched_confirmed_at))
      OR (NEW.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=NEW.seller_id AND fulfillment_id=NEW.id AND to_state='이행중단' AND occurred_at=NEW.stopped_at))
      OR (NEW.dispatched_confirmed_at IS NOT NULL AND NEW.stopped_at IS NOT NULL) THEN
      RAISE EXCEPTION '이행 가림 시계의 원 사건 누락/모순' USING ERRCODE='23514'; END IF;
  ELSIF NEW.closed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=NEW.seller_id AND claim_id=NEW.id AND occurred_at=NEW.closed_at
    AND to_state = ANY(public.so_claim_terminal_states())) THEN
    RAISE EXCEPTION '클레임 종결 시계의 원 사건 누락/모순' USING ERRCODE='23514'; END IF;
  -- 종결했는데 닫지 않으면 가림 기한이 생기지 않는다. 상태와 closed_at을 두 문장으로 적어도 되게 commit 때의 행을 본다.
  IF TG_TABLE_NAME='claims' AND EXISTS(SELECT 1 FROM claims WHERE seller_id=NEW.seller_id AND id=NEW.id AND closed_at IS NULL AND coalesce(cancel_state,return_state) = ANY(public.so_claim_terminal_states())) THEN
    RAISE EXCEPTION '종결한 클레임의 closed_at 누락' USING ERRCODE='23514'; END IF;
  PERFORM public.so_refresh_order_retention(NEW.order_item_id);
  RETURN NULL;
END $$;


--
-- Name: so_run_left_sent(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_run_left_sent(p_seller uuid, p_run uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RETURN EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
   -- 끝난 시각(ended_at)은 앱이 적는 값이라 믿지 않는다. 앞선 transaction에서 옮기거나 연결을 푼 사건이 저장됐다면 그때는 이미 빠진 줄이다. 그런 사건이 없으면 지금까지의 일을 모두 본다.
   -- 그 transaction에서 이 이행의 마지막 사건만 근거다. commit 때 남은 줄은 이행의 공급처와 같아야 하므로, 떠난 채로 끝났을 때만 옛 줄이 빠졌다고 할 수 있다.
   -- 공급처가 같은 연결 변경은 그 줄이 남았을 수도 있어, 뒤이어 만든 새 줄이 있을 때만 근거로 본다.
   -- 사건이 없어도 차수가 움직이기 전(첫 사건 앞)에 끝난 줄은 그때 빠진 것이다. 이 시각은 so_line_end_time이 지킨다.
   CROSS JOIN LATERAL (SELECT coalesce(min(greatest(e.recorded_at,n.t)),(SELECT CASE WHEN l.ended_at<min(b.occurred_at) THEN l.ended_at END FROM public.state_events b WHERE b.seller_id=p_seller AND b.batch_id=l.batch_id),'infinity') t FROM public.state_events e
     LEFT JOIN LATERAL (SELECT min(m.created_at) t FROM public.po_lines m WHERE m.seller_id=p_seller AND m.fulfillment_id=p_run AND m.created_at>l.created_at AND m.created_at<transaction_timestamp()) n
      ON e.transition_id IN ('TRN-ORD-46','TRN-ORD-47') AND (e.switch_snapshot#>>'{to,supplier_id}')::uuid=l.supplier_id
     WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run AND e.transaction_id<>pg_current_xact_id() AND e.recorded_at>l.created_at AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47')
      AND (e.transition_id IN ('TRN-ORD-35','TRN-ORD-36') OR (e.switch_snapshot#>>'{to,supplier_id}')::uuid<>l.supplier_id OR n.t IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM public.state_events z WHERE z.seller_id=p_seller AND z.fulfillment_id=p_run AND z.transaction_id=e.transaction_id AND z.aggregate_version>e.aggregate_version)) gone
   WHERE l.seller_id=p_seller AND l.fulfillment_id=p_run AND l.ended_at IS NOT NULL
    AND (p.state='전송전확인' AND gone.t='infinity' OR public.so_batch_maybe_sent(p_seller,p.id,l.order_item_id,gone.t))
    -- 품절로 돌아온 주문(TRN-ORD-18)은 옛 차수에서 나가지 않는 것이 정해졌다. 대체 공급처의 줄에는 쓰지 않는다: 18보다 앞선 transaction의 사건보다 먼저 만든 줄만 옛 줄이다.
    AND NOT EXISTS(SELECT 1 FROM public.state_events e JOIN public.state_events b ON b.seller_id=e.seller_id AND b.fulfillment_id=e.fulfillment_id AND b.aggregate_version<e.aggregate_version AND b.transaction_id<>e.transaction_id
      WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run AND e.transition_id='TRN-ORD-18' AND b.recorded_at>l.created_at)
    -- 취소로 뺀 주문은 뺄 때 아직 나갔을 수 없던 차수일 때만 봐준다. 보내는 중에 뺀 주문은 위의 검사를 그대로 받는다.
    AND NOT EXISTS(SELECT 1 FROM public.state_events o WHERE o.seller_id=p_seller AND o.fulfillment_id=p_run AND o.transition_id='TRN-ORD-05' AND o.occurred_at=l.ended_at
      AND public.so_handoff_removed_by_cancel(p_seller,l.batch_id,l.order_item_id,l.created_at,o.transaction_id) AND NOT public.so_batch_maybe_sent(p_seller,l.batch_id,l.order_item_id,o.recorded_at))
    AND NOT public.so_line_left_out(p_seller,l.id));
END $$;


--
-- Name: so_run_supplier_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_run_supplier_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE changed boolean:=NEW.supplier_id IS DISTINCT FROM OLD.supplier_id; e public.state_events; BEGIN
 -- 신규와 매칭필요에서 공급처가 정해지는 것은 지금 사건 그대로다. 그 상태에서 이미 나갔을 수 있는 줄이 있으면 정하지 않는다.
 IF OLD.state IN ('신규','매칭필요') THEN
  IF changed AND public.so_run_left_sent(NEW.seller_id,NEW.id) THEN RAISE EXCEPTION '보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 SELECT * INTO e FROM public.state_events x WHERE x.seller_id=NEW.seller_id AND x.fulfillment_id=NEW.id AND x.aggregate_version=NEW.version AND x.transaction_id=pg_current_xact_id()
  AND NEW.version>OLD.version AND x.transition_id IN ('TRN-ORD-46','TRN-ORD-47');
 IF FOUND THEN
  IF (e.switch_snapshot#>>'{from,supplier_id}',e.switch_snapshot#>>'{to,supplier_id}') IS DISTINCT FROM (OLD.supplier_id::text,NEW.supplier_id::text) THEN
   RAISE EXCEPTION '옮긴 기록의 공급처가 이행의 변경과 다름' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 IF NOT changed THEN RETURN NULL; END IF;
 -- 대체 공급처(TRN-ORD-18)는 같은 transaction의 그 사건이면 된다. 품절로 돌아온 뒤 옛 공급처로 다시 나갔을 수 있는 줄이 있으면 안 된다.
 IF EXISTS(SELECT 1 FROM public.state_events x WHERE x.seller_id=NEW.seller_id AND x.fulfillment_id=NEW.id AND x.transaction_id=pg_current_xact_id()
   AND (x.transition_id='TRN-ORD-18' AND (x.aggregate_version=NEW.version OR OLD.state='공급사불가' AND x.aggregate_version>NEW.version)
    -- 상품 연결을 풀면 어느 공급처인지 모르게 된다.
    OR x.transition_id IN ('TRN-ORD-35','TRN-ORD-36') AND NEW.supplier_id IS NULL AND x.aggregate_version=NEW.version)) THEN
  IF OLD.state='공급사불가' AND public.so_run_left_sent(NEW.seller_id,NEW.id) THEN RAISE EXCEPTION '보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음' USING ERRCODE='23514'; END IF;
  -- TRN-ORD-18의 검사를 먼저 지나고 공급처를 다시 바꾸는 길도 막는다.
  IF NEW.supplier_id IS NOT NULL THEN PERFORM public.so_replacement_supplier_check(NEW.seller_id,NEW.id); END IF;
  RETURN NULL; END IF;
 IF OLD.state IN ('발주대기','발주보류') THEN RAISE EXCEPTION '보내지 않은 주문의 공급처는 옮긴 기록(TRN-ORD-46·47)과 함께만 바꿈' USING ERRCODE='23514'; END IF;
 RAISE EXCEPTION '이미 보낸 이행의 공급처는 바꿀 수 없음' USING ERRCODE='23514';
END $$;


--
-- Name: so_schedule_revision_authorized(uuid, bigint, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_schedule_revision_authorized(p_id uuid, p_old bigint, p_new bigint) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF current_user<>'sellerorder_owner' OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('pg_temp.so_schedule_write_context') AND relowner='sellerorder_owner'::regrole) THEN RETURN false; END IF;
 RETURN EXISTS(SELECT 1 FROM pg_temp.so_schedule_write_context WHERE root_id=p_id AND before_revision=p_old AND after_revision=p_new AND transaction_id=pg_current_xact_id());
END $$;


--
-- Name: so_schedule_shape(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_schedule_shape() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE sid uuid; s uuid; n integer; mx integer; BEGIN
 sid:=(coalesce(to_jsonb(NEW),to_jsonb(OLD))->>CASE WHEN TG_TABLE_NAME='schedule_settings' THEN 'id' ELSE 'settings_id' END)::uuid;
 s:=coalesce(NEW.seller_id,OLD.seller_id);
 IF NOT EXISTS(SELECT 1 FROM schedule_settings WHERE seller_id=s AND id=sid) THEN RETURN NULL; END IF;
 SELECT count(*),max(position) INTO n,mx FROM schedule_default_slots WHERE seller_id=s AND settings_id=sid;
 IF n NOT BETWEEN 1 AND 24 OR mx<>n THEN RAISE EXCEPTION '기본 시각 1~24개와 연속 position 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_self_assignment_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_self_assignment_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid; batches uuid[]; runs uuid[]; into_state text; BEGIN
 IF TG_OP='DELETE' AND public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN NULL; END IF;
 IF TG_OP='INSERT' THEN s:=NEW.seller_id; batches:=ARRAY[NEW.batch_id]; runs:=ARRAY[NEW.fulfillment_id];
 ELSIF TG_OP='DELETE' THEN s:=OLD.seller_id; batches:=ARRAY[OLD.batch_id]; runs:=ARRAY[OLD.fulfillment_id];
 ELSE
  IF ROW(NEW.seller_id,NEW.order_item_id,NEW.batch_id,NEW.fulfillment_id,NEW.line_id) IS NOT DISTINCT FROM ROW(OLD.seller_id,OLD.order_item_id,OLD.batch_id,OLD.fulfillment_id,OLD.line_id) THEN RETURN NULL; END IF;
  s:=NEW.seller_id; batches:=ARRAY[OLD.batch_id,NEW.batch_id]; runs:=ARRAY[OLD.fulfillment_id,NEW.fulfillment_id];
 END IF;
 -- FK는 commit 때 본다. 아직 없는 차수로 먼저 옮기면 자체 출고인지 모르는 채 지나가고, 그 뒤 같은 id로 자체 출고 차수가 생긴다.
 IF TG_OP<>'DELETE' THEN
  SELECT p.state INTO into_state FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id;
  IF NOT FOUND THEN RAISE EXCEPTION '배정할 차수가 먼저 있어야 함' USING ERRCODE='23514'; END IF;
  -- 자체 출고만이 아니라 모든 차수에서 본다. 취소된 차수에 배정이 남으면 그 주문은 다른 차수에 넣지 못한다(DB.md §23.7).
  IF into_state='취소됨' AND (TG_OP='INSERT' OR NEW.batch_id IS DISTINCT FROM OLD.batch_id) THEN
   RAISE EXCEPTION '취소된 차수에 배정을 넣을 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 -- z_mutation_lock이 상품주문을 잠근 뒤에 돈다. 같은 주문의 이행 전이와 서로 기다린다.
 IF NOT EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(batches) AND p.channel_snapshot='self') THEN RETURN NULL; END IF;
 -- 출고가 진행 중이 아닌 상태의 목록이다. 상태가 새로 생기면 여기에 넣기 전까지 거부한다.
 IF EXISTS(SELECT 1 FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=ANY(runs)
   AND f.state NOT IN ('신규','매칭필요','발주대기','발주보류','공급사불가','발송처리완료','이행중단','수취인가림')) THEN
  RAISE EXCEPTION '출고가 진행 중인 주문의 자체 출고 배정 변경 금지' USING ERRCODE='23514'; END IF;
 -- 공급사에 출고 중지를 묻는 중이면 답이 오기 전에 자체 출고로 옮기지 않는다. 옮긴 뒤에는 그 물음이 갈 곳이 없다.
 IF TG_OP<>'DELETE' AND EXISTS(SELECT 1 FROM public.purchase_orders p JOIN public.claims c ON c.seller_id=p.seller_id AND c.order_item_id=NEW.order_item_id AND c.cancel_state IN ('출고확인중','판매자전달대기')
   WHERE p.seller_id=s AND p.id=NEW.batch_id AND p.channel_snapshot='self') THEN
  RAISE EXCEPTION '공급사에 출고 중지를 묻는 중인 주문의 자체 출고 배정 금지' USING ERRCODE='23514'; END IF;
 -- 차수가 출고할 목록이 됐는데 주문은 아직 오르지 않은 틈이다. 여기서 옮기면 한 주문이 두 곳에서 나갈 수 있다.
 -- 목록에 오른 적이 있으면(공급사불가를 거쳐 발주대기로 돌아온 대체 공급처) 옮긴다. 앞뒤는 앱이 적는 사건 시각이 아니라 저장된 차례로 본다.
 IF TG_OP<>'INSERT' AND EXISTS(SELECT 1 FROM public.purchase_orders p JOIN public.fulfillment_runs f ON f.seller_id=p.seller_id AND f.id=OLD.fulfillment_id JOIN public.po_lines l ON l.seller_id=p.seller_id AND l.id=OLD.line_id
   WHERE p.seller_id=s AND p.id=OLD.batch_id AND p.channel_snapshot='self' AND p.state='확인완료' AND f.state IN ('발주대기','발주보류') AND l.ended_at IS NULL AND public.so_self_line_kept(s,OLD.line_id)
    AND NOT EXISTS(SELECT 1 FROM public.state_events b JOIN public.state_events e ON e.seller_id=b.seller_id AND e.fulfillment_id=f.id AND e.transition_id='TRN-ORD-37'
     WHERE b.seller_id=s AND b.batch_id=p.id AND b.transition_id='TRN-PO-30' AND (e.transaction_id=b.transaction_id OR e.recorded_at>=b.recorded_at))) THEN
  RAISE EXCEPTION '출고할 목록이 된 주문의 배정 변경 금지' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_self_dispatch_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_self_dispatch_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE pair text; self_batch boolean; listed boolean; item uuid; run uuid; run_state text; line_ended timestamptz; BEGIN
 -- 앞서 도는 판 trigger(이름이 z_mutation_으로 시작)가 상품주문, 차수 순서로 이미 잠갔다. 여기서는 새 잠금을 잡지 않는다.
 IF TG_TABLE_NAME='purchase_orders' THEN
  IF NEW.channel_snapshot='self' AND NEW.frozen_at IS DISTINCT FROM OLD.frozen_at
   AND EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id AND l.ended_at>NEW.frozen_at) THEN
   -- 확정보다 늦게 끝난 줄은 목록에 오른 것으로 읽힌다. 먼저 끝낸 줄이 그렇게 읽히지 않게 한다. 같은 시각은 먼저 끝난 것이다.
   RAISE EXCEPTION '자체 출고 차수의 확정 시각은 이미 끝난 줄보다 이르지 않아야 함' USING ERRCODE='23514'; END IF;
  IF OLD.state IS NOT DISTINCT FROM NEW.state THEN RETURN NULL; END IF;
  pair:=OLD.state||'→'||NEW.state;
  IF pair='전송전확인→확인완료' AND NOT (NEW.channel_snapshot='self' AND NEW.frozen_at IS NOT NULL) THEN RAISE EXCEPTION '발송 확정한 자체 출고 차수만 바로 확인완료' USING ERRCODE='23514'; END IF;
  -- 허용 목록이다. 전이 표에 새 전이가 생겨도 여기에 넣기 전까지 자체 출고 차수에서는 거부한다.
  IF NEW.channel_snapshot='self' AND pair NOT IN ('차수열림→전송전확인','전송전확인→확인완료','전송전확인→취소됨') AND NOT (pair='차수열림→취소됨' AND NEW.slot_released) THEN RAISE EXCEPTION '자체 출고 차수에 없는 전이' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 item:=NEW.order_item_id;
 IF TG_TABLE_NAME='claims' THEN
  pair:=OLD.cancel_state||'→'||NEW.cancel_state;
  IF pair NOT IN ('감지됨→판매자확인필요','감지됨→출고확인중','감지됨→판매자전달대기') THEN RETURN NULL; END IF;
  -- 지금 이행. 살아 있는 이행이 없는 상품주문도 저장될 수 있어 그때는 마지막에 끝난 이행을 본다.
  SELECT f.id,CASE WHEN f.ended_at IS NULL THEN f.state ELSE '끝남' END INTO run,run_state FROM public.fulfillment_runs f WHERE f.seller_id=NEW.seller_id AND f.order_item_id=item
   ORDER BY f.ended_at DESC NULLS FIRST,f.created_at DESC,f.id LIMIT 1;
 ELSE
  pair:=OLD.state||'→'||NEW.state; run:=NEW.id;
  -- 전이 이름이 아니라 도착 상태로 가른다. 나중에 생기는 전이도 여기를 지난다.
  IF NEW.state NOT IN ('발주전송됨','공급사확인') THEN RETURN NULL; END IF;
 END IF;
 -- 지금 이행이 배정된 차수로 가른다. 공급처의 지금 종류와 지난 차수는 보지 않는다. FK는 commit 때 보므로 줄이 아직 없는 배정도 있다.
 SELECT p.channel_snapshot='self',l.ended_at,CASE WHEN p.channel_snapshot='self' AND p.frozen_at IS NOT NULL AND p.state='확인완료' THEN public.so_self_line_kept(a.seller_id,a.line_id) ELSE false END INTO self_batch,line_ended,listed
  FROM public.po_assignments a JOIN public.purchase_orders p ON p.seller_id=a.seller_id AND p.id=a.batch_id LEFT JOIN public.po_lines l ON l.seller_id=a.seller_id AND l.id=a.line_id
  WHERE a.seller_id=NEW.seller_id AND a.order_item_id=item AND a.fulfillment_id=run;
 -- 배정이 없으면 이 이행이 들었던 차수를 본다. 자체 출고가 있으면 목록에 오르지 않은 자체 출고 주문이다.
 IF self_batch IS NULL THEN SELECT bool_or(p.channel_snapshot='self') INTO self_batch FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=NEW.seller_id AND l.fulfillment_id=run; END IF;
 IF TG_TABLE_NAME='claims' THEN
  IF pair='감지됨→판매자확인필요' THEN
   IF listed IS NOT TRUE OR run_state NOT IN ('공급사확인','출고중지요청') THEN RAISE EXCEPTION '출고할 목록에 오른 자체 출고 주문만 가능한 전이' USING ERRCODE='23514'; END IF;
  ELSIF self_batch THEN RAISE EXCEPTION '자체 출고 주문의 공급사 출고 중지 확인 금지' USING ERRCODE='23514'; END IF;
 ELSIF NEW.state='발주전송됨' THEN
  IF self_batch THEN RAISE EXCEPTION '자체 출고 주문의 발주전송됨 금지' USING ERRCODE='23514'; END IF;
 ELSE
  IF (self_batch OR pair IN ('발주대기→공급사확인','출고중지요청→공급사확인','출고중지됨→공급사확인')) AND listed IS NOT TRUE THEN RAISE EXCEPTION '출고할 목록이 된 자체 출고 차수의 주문만 가능한 전이' USING ERRCODE='23514'; END IF;
  -- 처음 목록에 오를 때는 줄이 지금도 살아 있어야 한다. 이미 오른 주문의 되돌림에는 요구하지 않는다.
  IF pair='발주대기→공급사확인' AND line_ended IS NOT NULL THEN RAISE EXCEPTION '끝난 줄의 주문은 출고할 목록에 올릴 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;


--
-- Name: FUNCTION so_self_dispatch_guard(); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.so_self_dispatch_guard() IS 'T277-140: 자체 출고 전용·금지 전이. 이름 순서로 판 trigger(z_mutation_*) 뒤에 돌아 상품주문→차수 잠금을 이어받음';


--
-- Name: so_self_line_kept(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_self_line_kept(p_seller uuid, p_line uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  WHERE l.seller_id=p_seller AND l.id=p_line AND (l.ended_at IS NULL OR p.frozen_at IS NULL OR l.ended_at>p.frozen_at)
   AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
    ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) END)
$$;


--
-- Name: so_self_list_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_self_list_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid; batches uuid[]; frozen timestamptz; into_state text; BEGIN
 -- 확정한 자체 출고 차수에서 무엇이 나갔는지는 제외 기록과 줄 종료 시각으로 읽는다. 뒤에 고치면 그 기록이 바뀐다.
 IF TG_OP='DELETE' THEN
  IF public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN NULL; END IF;
  s:=OLD.seller_id; batches:=ARRAY[OLD.batch_id];
 ELSIF TG_OP='INSERT' THEN s:=NEW.seller_id; batches:=ARRAY[NEW.batch_id];
 ELSE s:=NEW.seller_id; batches:=ARRAY[OLD.batch_id,NEW.batch_id]; END IF;
 -- 줄과 제외 기록이 차수보다 먼저 들어오면 어느 차수의 것인지 모르는 채 전이와 확정 검사를 지난다. FK는 commit 때에야 본다.
 IF TG_OP<>'DELETE' THEN
  SELECT p.state INTO into_state FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id;
  IF NOT FOUND THEN RAISE EXCEPTION '줄과 제외 기록을 넣을 차수가 먼저 있어야 함' USING ERRCODE='23514'; END IF;
 END IF;
 -- 자체 출고만이 아니라 모든 차수에서 본다. 줄은 z_mutation_lock이 두 차수를 이미 잠가 확정·닫기와 서로 기다린다(DB.md §23.7).
 IF TG_TABLE_NAME='po_lines' AND (TG_OP='INSERT' OR NEW.batch_id IS DISTINCT FROM OLD.batch_id) THEN
  IF into_state='취소됨' THEN RAISE EXCEPTION '취소된 차수에 발주 줄을 넣을 수 없음' USING ERRCODE='23514'; END IF;
  -- 옮겨 갈 차수의 확정은 so_freeze_guard가 막는다. 여기서는 떠나는 차수를 본다.
  IF TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=OLD.batch_id AND p.frozen_at IS NOT NULL) THEN
   RAISE EXCEPTION '전송 확정 차수의 발주 줄을 다른 차수로 옮길 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 -- 줄에서는 종료 시각만 본다. 확정한 차수에 줄을 넣는 것은 so_freeze_guard가 막는다.
 IF TG_TABLE_NAME='po_lines' THEN
  IF TG_OP='INSERT' THEN RETURN NULL; END IF;
  IF NEW.ended_at IS NOT DISTINCT FROM OLD.ended_at THEN RETURN NULL; END IF;
 END IF;
 -- 제외와 줄 종료도 앞서 도는 trigger(제외는 z_mutation_propagate, 줄은 z_mutation_lock)가 차수를 잠근 뒤에 본다. 발송 확정과 서로 기다린다.
 SELECT max(p.frozen_at) INTO frozen FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(batches) AND p.channel_snapshot='self';
 IF frozen IS NULL THEN RETURN NULL; END IF;
 IF TG_TABLE_NAME='po_exclusions' THEN RAISE EXCEPTION '확정한 자체 출고 차수의 제외 기록 변경 금지' USING ERRCODE='23514'; END IF;
 IF OLD.ended_at IS NOT NULL THEN RAISE EXCEPTION '확정한 자체 출고 차수의 끝난 줄 변경 금지' USING ERRCODE='23514'; END IF;
 IF NEW.ended_at<=frozen THEN RAISE EXCEPTION '확정한 자체 출고 줄의 종료 시각은 확정 뒤여야 함' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_seller_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_seller_id() RETURNS uuid
    LANGUAGE sql STABLE
    AS $$
  SELECT nullif(current_setting('app.seller_id',true),'')::uuid
$$;


--
-- Name: so_seller_signup_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_seller_signup_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.owner_user_id AND signup_completed_at IS NOT NULL) THEN
    RAISE EXCEPTION '판매자 생성과 가입 완료는 같은 transaction 필요' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;


--
-- Name: so_send_result_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_send_result_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; item uuid:=NEW.order_item_id; line uuid; was text; BEGIN
 IF TG_TABLE_NAME='po_lines' THEN line:=NEW.id; ELSIF TG_TABLE_NAME='po_assignments' THEN line:=OLD.line_id; ELSIF TG_TABLE_NAME='fulfillment_runs' THEN was:=OLD.state; END IF;
 -- 상품주문, 차수(UUID 순) 차례로 직접 잠근 뒤에 읽는다. 다른 trigger가 먼저 잠갔는지에 기대지 않는다. 보내기를 시작하거나 결과를 적는 쪽은 차수 행을 고치므로 여기서 기다린다.
 -- 차수는 이 주문의 판 trigger(z_mutation_)가 잠그는 것과 같은 것을 같은 차례로 잠근다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=item FOR UPDATE;
 PERFORM 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(ARRAY(SELECT l.batch_id FROM public.po_lines l WHERE l.seller_id=s AND l.order_item_id=item UNION SELECT x.batch_id FROM public.po_exclusions x WHERE x.seller_id=s AND x.order_item_id=item)) ORDER BY p.id FOR UPDATE;
 IF line IS NOT NULL THEN
  -- 끝난 줄의 배정은 옮겨도 된다. 줄을 끝낼 때 이미 봤다.
  IF TG_TABLE_NAME='po_assignments' AND EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.id=line AND l.ended_at IS NOT NULL) THEN RETURN NULL; END IF;
  IF public.so_send_result_open(s,line) THEN RAISE EXCEPTION '보내기의 결과가 나오기 전에는 발주서에서 뺄 수 없음' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 -- 취소는 상품주문의 모든 이행을 본다. 교환 재발송을 보내는 중에 온 취소도 결과를 기다린다. 보류는 그 이행만 본다.
 IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.order_item_id=item AND l.ended_at IS NULL AND (TG_TABLE_NAME='claims' OR l.fulfillment_id=NEW.id) AND public.so_send_result_open(s,l.id,was)) THEN
  -- 받은 파일을 전했는지도 답하지 않았으면 그 물음이 먼저다(§23.5). 거부는 같고 글만 다르다.
  IF public.so_handoff_unanswered(s,item) THEN RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='claims' THEN RAISE EXCEPTION '보내기의 결과가 나오기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
  RAISE EXCEPTION '보내기의 결과가 나오기 전에는 발주를 보류할 수 없음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_send_result_open(uuid, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_send_result_open(p_seller uuid, p_line uuid, p_run_state text DEFAULT NULL::text) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE l public.po_lines; p public.purchase_orders; run_state text; last_state text; sending boolean; unsure boolean:=false; flying constant text[]:=ARRAY['전송중','사람확인대기','판매자발송대기','방확인대기']; BEGIN
 SELECT * INTO l FROM public.po_lines x WHERE x.seller_id=p_seller AND x.id=p_line;
 SELECT * INTO p FROM public.purchase_orders x WHERE x.seller_id=p_seller AND x.id=l.batch_id;
 -- 자체 출고는 보내는 중이 없다. 확정하기 전의 차수는 아직 나가지 않았다.
 IF p.id IS NULL OR p.channel_snapshot='self' OR p.state IN ('차수열림','전송전확인','검토대기') THEN RETURN false; END IF;
 -- p_run_state는 이행을 고친 뒤에 부르는 쪽이 주는 고치기 전의 상태다. 없으면 지금 상태를 읽는다.
 SELECT coalesce(p_run_state,f.state) INTO run_state FROM public.fulfillment_runs f WHERE f.seller_id=p_seller AND f.id=l.fulfillment_id;
 IF run_state IN ('이행중단','발송처리완료','수취인가림') THEN RETURN false; END IF;
 -- 차수의 상태만 바꾸고 사건을 아직 쓰지 않았으면 결과의 까닭을 모른다. 그동안은 앞의 상태로 본다.
 SELECT e.to_state INTO last_state FROM public.state_events e WHERE e.seller_id=p_seller AND e.batch_id=p.id ORDER BY e.aggregate_version DESC LIMIT 1;
 sending:=p.state=ANY(flying) OR p.state IN ('전달실패','취소됨') AND coalesce(last_state=ANY(flying),false);
 -- 받지 못한 것이 확실한 실패는 마지막 TRN-PO-07의 까닭 셋이다(§27.6.1).
 IF NOT sending AND p.state IN ('전달실패','취소됨') THEN
  unsure:=coalesce((SELECT (k.transition_id='TRN-PO-07' AND k.reason_code IN ('manual_handoff','post_failed','link_inactive')) IS NOT TRUE FROM public.state_events k
   WHERE k.seller_id=p_seller AND k.batch_id=p.id AND k.to_state='전달실패' AND k.from_state<>'전달실패' ORDER BY k.aggregate_version DESC LIMIT 1),p.state='전달실패'); END IF;
 IF run_state='발주대기' THEN
  -- 받은 차수인데 발주전송됨이 되지 않은 주문도 결과가 이행에 적히기 전이다.
  IF NOT (sending OR unsure OR p.delivered_at IS NOT NULL OR p.state NOT IN ('전달실패','취소됨')) THEN RETURN false; END IF;
 ELSIF run_state IN ('신규','매칭필요','발주보류') THEN
  -- 이 판부터 이런 줄을 실은 채 보내기를 시작하지 못한다. 전에 저장된 줄은 결과가 나온 뒤에 끝낼 수 있게 둔다.
  IF NOT sending THEN RETURN false; END IF;
 -- 이미 보낸 주문은 다시 보내는 중이어도 앞의 전달이 유효하다. 한 번도 전달되지 않았으면 이행의 상태만 앞서 적힌 것이다.
 ELSIF NOT (sending OR unsure) OR p.delivered_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=p_seller AND e.batch_id=p.id AND e.to_state='전달됨') THEN RETURN false; END IF;
 -- 품절로 돌아온 주문(TRN-ORD-18)의 옛 줄은 결과가 정해졌다. 대체 공급처의 줄은 아니다(so_run_left_sent와 같은 조건).
 IF EXISTS(SELECT 1 FROM public.state_events e JOIN public.state_events b ON b.seller_id=e.seller_id AND b.fulfillment_id=e.fulfillment_id AND b.aggregate_version<e.aggregate_version AND b.transaction_id<>e.transaction_id
   WHERE e.seller_id=p_seller AND e.fulfillment_id=l.fulfillment_id AND e.transition_id='TRN-ORD-18' AND b.recorded_at>l.created_at) THEN RETURN false; END IF;
 -- 전송 직전 재확인에서 뺀 줄은 그 차수로 나가지 않는다.
 RETURN NOT public.so_line_left_out(p_seller,l.id);
END $$;


--
-- Name: so_send_start_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_send_start_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE going uuid[]; fixed boolean; bad record; BEGIN
 -- 이 문장이 차수 행을 이미 잠갔다. 상품주문까지 직접 잠근 뒤에 이행을 읽는다. 보류하는 쪽은 상품주문 행을 잡아야 끝난다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id IN (SELECT l.order_item_id FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id) ORDER BY i.id FOR UPDATE;
 -- 재확인에서 제외된 줄은 보내는 목록에 없다. 목록은 한 번만 읽는다.
 going:=public.so_handoff_open_items(NEW.seller_id,NEW.id);
 -- 제외가 이미 늦었을 수 있는 차수인가: 보내기를 시작한 적이 있거나, 양식 고정본으로 확정해 보낼 주문이 정해졌다. 그 밖의 첫 보내기의 제외는 보내기와 한 transaction에 적어도 된다.
 fixed:=NEW.template_snapshot_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.batch_id=NEW.id AND e.to_state='전송중');
 -- 이 줄이 생긴 뒤에 발주전송됨이 된 주문은 이미 이 발주서로 나갔다. 다른 발주서로 나갔던 것은 줄이 생기기 전이다.
 SELECT x.item,x.why INTO bad FROM (SELECT l.order_item_id item,CASE
   WHEN fixed AND EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) AND NOT public.so_line_left_out(l.seller_id,l.id) AND NOT sent.yes THEN '제외'
   WHEN l.order_item_id<>ALL(going) THEN NULL
   WHEN f.state IN ('신규','매칭필요','발주보류') THEN '보류'
   WHEN (f.state='이행중단' OR f.state='수취인가림' AND f.stopped_at IS NOT NULL) AND NOT sent.yes THEN '중단' END why
  FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
  CROSS JOIN LATERAL (SELECT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.to_state='발주전송됨' AND e.recorded_at>l.created_at) yes) sent
  WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id AND l.ended_at IS NULL) x WHERE x.why IS NOT NULL ORDER BY x.item LIMIT 1;
 IF bad.why='제외' THEN RAISE EXCEPTION '제외한 주문의 줄을 끝내기 전에는 발주서를 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item;
 ELSIF bad.why='중단' THEN RAISE EXCEPTION '보내지 않고 이행이 중단된 주문이 남은 발주서는 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item;
 ELSIF bad.why='보류' THEN RAISE EXCEPTION '보류됐거나 연결되지 않은 주문이 남은 발주서는 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_session_check_issue(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_session_check_issue() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.kind='session_check' AND NEW.state<>'pending' THEN RAISE EXCEPTION '점검 명령은 pending으로 발급' USING ERRCODE='23514'; END IF;
  IF NEW.check_sequence IS NOT NULL THEN RAISE EXCEPTION '점검 순서는 서버 DB 발급 전용' USING ERRCODE='23514'; END IF;
  NEW.check_sequence:=nextval('session_check_sequence');
 ELSIF (NEW.check_sequence,NEW.scope_id,NEW.kind) IS DISTINCT FROM (OLD.check_sequence,OLD.scope_id,OLD.kind) THEN
  RAISE EXCEPTION '명령 점검 순서/범위 불변' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' AND OLD.state IN ('completed','failed') AND NEW.session_check_state IS DISTINCT FROM OLD.session_check_state THEN RAISE EXCEPTION '완료 점검 typed 결과 불변' USING ERRCODE='23514'; END IF;
 IF NEW.kind='session_check' AND NEW.state='completed' AND (NEW.session_check_state IS NULL OR NEW.completed_at IS NULL) THEN RAISE EXCEPTION '완료 점검 typed 결과 필요' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_session_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_session_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_set_schedule_defaults(uuid, bigint, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_set_schedule_defaults(p_settings uuid, p_expected bigint, p_times text[]) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE r schedule_settings; BEGIN
 SELECT * INTO r FROM schedule_settings WHERE seller_id=so_seller_id() AND id=p_settings FOR UPDATE;
 IF r.id IS NULL THEN RAISE EXCEPTION '일정 root 없음' USING ERRCODE='42501'; END IF;
 RETURN so_write_schedule_settings(r.id,p_expected,r.start_local,r.end_local,r.ends_next_day,p_times);
END $$;


--
-- Name: so_set_supplier_item_name(uuid, uuid, bigint, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_set_supplier_item_name(p_option uuid, p_supplier uuid, p_expected bigint, p_name text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE o public.sale_options; pid uuid; actor uuid; BEGIN
 actor:=public.so_template_owner();
 SELECT product_id INTO pid FROM public.sale_options WHERE seller_id=public.so_seller_id() AND id=p_option;
 IF pid IS NULL OR NOT EXISTS(SELECT 1 FROM public.suppliers WHERE seller_id=public.so_seller_id() AND id=p_supplier) THEN RAISE EXCEPTION '옵션/공급처 범위 밖' USING ERRCODE='42501'; END IF;
 PERFORM public.so_lock_mutation_roots(ARRAY['suppliers','products','sale_options'],ARRAY[p_supplier,pid,p_option]);
 SELECT * INTO o FROM public.sale_options WHERE seller_id=public.so_seller_id() AND id=p_option;
 IF o.product_id IS DISTINCT FROM pid OR o.mutation_revision IS DISTINCT FROM p_expected THEN RAISE EXCEPTION '품목명 저장 전제 판 충돌' USING ERRCODE='40001'; END IF;
 -- 품목명은 공급처와 판매 옵션의 짝이다. 지금 상품의 공급처가 아니어도 적는다(대체 공급처, 바꾸기 전 공급처. DB.md §16.1).
 IF p_name IS NULL THEN DELETE FROM public.sale_option_supplier_items WHERE seller_id=o.seller_id AND sale_option_id=o.id AND supplier_id=p_supplier;
 ELSE INSERT INTO public.sale_option_supplier_items(seller_id,sale_option_id,supplier_id,item_name,confirmed_by_user_id) VALUES(o.seller_id,o.id,p_supplier,p_name,actor)
 ON CONFLICT(seller_id,sale_option_id,supplier_id) DO UPDATE SET item_name=excluded.item_name,confirmed_by_user_id=excluded.confirmed_by_user_id,confirmed_at=clock_timestamp()
 WHERE sale_option_supplier_items.item_name IS DISTINCT FROM excluded.item_name; END IF;
END $$;


--
-- Name: so_signup_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_signup_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_signup_receipt_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_signup_receipt_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_slot_release_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_slot_release_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.batch_id=NEW.id AND e.transition_id IN ('TRN-PO-41','TRN-PO-42')) THEN
  RAISE EXCEPTION '예정 시각을 비운 차수에 닫은 사건(TRN-PO-41·42) 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_snapshot_enqueue_identity(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_snapshot_enqueue_identity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NEW.enqueue_transaction_id<>pg_current_xact_id() OR NOT EXISTS(SELECT 1 FROM public.jobs WHERE seller_id=NEW.seller_id AND id=NEW.job_id AND enqueue_transaction_id=NEW.enqueue_transaction_id) THEN RAISE EXCEPTION '입력 생성 transaction 위반' USING ERRCODE='23514'; END IF; RETURN NEW; END $$;


--
-- Name: so_snapshot_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_snapshot_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE d record; a record; l record; t record; p record; instant timestamptz;
BEGIN
  IF NEW.seller_id IS NULL OR NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN
    RAISE EXCEPTION 'snapshot 판매자 문맥 누락/불일치' USING ERRCODE='42501';
  END IF;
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


--
-- Name: so_snapshot_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_snapshot_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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
    -- 전송 방식은 차수를 만들 때 정한다. 나머지 값과 달리 발송 확정 전에도 바꾸지 않는다.
    IF NEW.mode_snapshot IS DISTINCT FROM OLD.mode_snapshot THEN
      RAISE EXCEPTION '차수 생성 때 고정한 전송 방식 변경 금지' USING ERRCODE='23514'; END IF;
    -- 자체 출고인지 아닌지도 만들 때 정한다. trade_link와 manual 사이는 전과 같이 발송 확정 전까지 바꿀 수 있다.
    IF (NEW.channel_snapshot='self') IS DISTINCT FROM (OLD.channel_snapshot='self') THEN
      RAISE EXCEPTION '차수에 고정한 자체 출고 구분 변경 금지' USING ERRCODE='23514'; END IF;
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


--
-- Name: so_state_change_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_state_change_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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


--
-- Name: so_state_event_required(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_state_event_required() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE before_value text; after_value text;
BEGIN
  before_value:=to_jsonb(OLD)->>TG_ARGV[0]; after_value:=to_jsonb(NEW)->>TG_ARGV[0];
  IF before_value IS NULL AND after_value IS NULL THEN RETURN NULL; END IF;
  IF before_value IS DISTINCT FROM after_value OR NEW.version IS DISTINCT FROM OLD.version THEN
    -- COALESCE는 색인 state_event_version_once의 식과 열도 순서도 같아야 그 색인을 탄다. 대상 열을 더하면 색인·CHECK와 함께 여기도 고친다(DB.md §19.27.3).
    -- 그 식은 어느 열에 적힌 ID인지 가리지 않는다. 정한 열에 적혔는지는 to_jsonb 조건이 보므로 빼지 않는다.
    IF NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=NEW.seller_id
      AND e.domain=TG_ARGV[1]
      AND COALESCE(e.connection_id,e.job_id,e.fulfillment_id,e.batch_id,e.claim_id,e.exception_id,e.intake_id,e.listing_id,e.ai_task_id,e.device_id,e.registration_id,e.sale_option_id)=NEW.id
      AND to_jsonb(e)->>TG_ARGV[2]=NEW.id::text
      AND e.from_state=before_value AND e.to_state=after_value AND e.aggregate_version=NEW.version
      AND e.transaction_id=pg_current_xact_id()) THEN
      RAISE EXCEPTION '상태 변경과 같은 transaction의 사건 필요' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NULL;
END $$;


--
-- Name: so_stop_collection_basis(uuid, uuid, text, timestamp with time zone, xid8); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_stop_collection_basis(p_seller uuid, p_item uuid, p_transition text, p_at timestamp with time zone, p_transaction xid8) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; BEGIN
 IF p_transition IN ('TRN-ORD-07','TRN-ORD-19','TRN-ORD-28','TRN-ORD-31','TRN-ORD-34','TRN-ORD-43','TRN-ORD-44') THEN
  SELECT * INTO i FROM order_items WHERE seller_id=p_seller AND id=p_item;
  -- 확인한 시각이 마지막 수집보다 늦으면 수집한 시각이 아니다(회신 시각이나 서버의 지금 시각).
  -- 확인한 시각을 적지 않았으면 근거가 없다. 견줄 값이 NULL이면 거짓이다.
  RETURN (p_at=i.cancel_confirmed_at AND i.cancel_confirmed_at<=i.external_observed_at) IS TRUE;
 END IF;
 RETURN false;
END $$;


--
-- Name: so_supplier_calendar_lock(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_supplier_calendar_lock() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN PERFORM public.so_lock_dispatch_calendar(false); RETURN NEW; END $$;


--
-- Name: so_supplier_lease_method(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_supplier_lease_method() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NEW.supplier_connection_id IS NOT NULL AND EXISTS(SELECT 1 FROM supplier_connections WHERE seller_id=NEW.seller_id AND id=NEW.supplier_connection_id AND (method IS DISTINCT FROM 'browser' OR retired_at IS NOT NULL)) THEN
  RAISE EXCEPTION '수동/과거 공급처 연결의 자동 임대 금지' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_supplier_scope_identity(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_supplier_scope_identity() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='INSERT' AND NEW.method IS NULL THEN RAISE EXCEPTION '신규 공급처 연결 방식 필요' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (NEW.supplier_id<>OLD.supplier_id OR (OLD.method IS NOT NULL AND NEW.method IS DISTINCT FROM OLD.method)
  OR (OLD.external_account_id IS NOT NULL AND NEW.external_account_id IS DISTINCT FROM OLD.external_account_id)) THEN
  RAISE EXCEPTION '다른 계정/방식은 옛 scope를 보존한 새 연결' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_switch_leave_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_switch_leave_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; run uuid:=NEW.fulfillment_id; x xid8:=pg_current_xact_id(); f public.fulfillment_runs; side jsonb; BEGIN
 IF TG_TABLE_NAME='po_lines' THEN
  -- 줄을 끝낸 쪽. 종료 시각은 앱이 적는 값이라 쓰지 않고, 이 transaction 앞의 차수와 지금의 차수를 함께 본다.
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=run AND e.transaction_id=x AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47')) THEN RETURN NULL; END IF;
  IF public.so_line_left_out(s,NEW.id) THEN RETURN NULL; END IF;
  IF EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id AND (p.state='전송전확인' OR public.so_batch_maybe_sent(s,p.id,NEW.order_item_id,'infinity')
     OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.batch_id=p.id AND e.transaction_id=x AND e.from_state IN ('전송전확인','전송중')))) THEN
   RAISE EXCEPTION '보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 SELECT * INTO f FROM public.fulfillment_runs WHERE seller_id=s AND id=run;
 IF (f.version>=NEW.aggregate_version) IS NOT TRUE THEN RAISE EXCEPTION '사건은 상태를 바꾼 뒤에 기록' USING ERRCODE='23514'; END IF;
 -- 앞선 transaction에서 이미 뺀 줄. 그때 나갔을 수 있는 차수였으면 공급처를 바꾸는 순간 두 곳에서 나간다.
 IF public.so_run_left_sent(s,run) THEN
  RAISE EXCEPTION '보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음' USING ERRCODE='23514'; END IF;
 IF NEW.transition_id IN ('TRN-ORD-35','TRN-ORD-36') THEN
  IF f.version=NEW.aggregate_version AND (EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.fulfillment_id=run AND l.ended_at IS NULL)
    OR EXISTS(SELECT 1 FROM public.po_assignments a WHERE a.seller_id=s AND a.fulfillment_id=run)) THEN
   RAISE EXCEPTION '연결을 푼 주문은 차수에서 빼야 함' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 IF public.so_switch_lines_stray(s,run) THEN
  RAISE EXCEPTION '옮긴 주문은 아직 보내지 않은 차수 하나에만 남아야 함' USING ERRCODE='23514'; END IF;
 -- 적힌 ID가 이 판매자의 것이고 이름이 지금 이름인지 본다.
 FOR side IN SELECT v FROM (VALUES (NEW.switch_snapshot->'from'),(NEW.switch_snapshot->'to')) t(v) LOOP
  IF side->>'supplier_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.suppliers u WHERE u.seller_id=s AND u.id=(side->>'supplier_id')::uuid AND u.name=side->>'supplier_name')
   OR side ? 'option_id' AND NOT EXISTS(SELECT 1 FROM public.sale_options o JOIN public.products q ON q.seller_id=o.seller_id AND q.id=o.product_id
     WHERE o.seller_id=s AND o.id=(side->>'option_id')::uuid AND o.name=side->>'option_name' AND q.id=(side->>'product_id')::uuid AND q.name=side->>'product_name') THEN
   RAISE EXCEPTION '옮긴 기록의 공급처나 상품이 이 판매자의 지금 값과 다름' USING ERRCODE='23514'; END IF;
 END LOOP;
 -- 새 옵션은 상품주문이 가리키는 옵션이다. 한 transaction에서 다시 바꾸면 마지막 것만 견준다.
 IF NEW.reason_code='mapping_changed' AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=run AND e.aggregate_version>NEW.aggregate_version AND e.transaction_id=x)
  AND NOT EXISTS(SELECT 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=f.order_item_id AND i.sale_option_id=(NEW.switch_snapshot#>>'{to,option_id}')::uuid) THEN
  RAISE EXCEPTION '옮긴 기록의 새 옵션이 상품주문의 옵션과 다름' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_switch_lines_stray(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_switch_lines_stray(p_seller uuid, p_run uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 -- 남은 줄은 지금 배정된 줄 하나뿐이고, 아직 보내기를 시작하지 않은 차수에 있어야 한다.
 RETURN EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=p_seller AND l.fulfillment_id=p_run AND l.ended_at IS NULL
   AND (p.frozen_at IS NOT NULL OR p.state NOT IN ('차수열림','검토대기') OR NOT EXISTS(SELECT 1 FROM public.po_assignments a WHERE a.seller_id=l.seller_id AND a.line_id=l.id)));
END $$;


--
-- Name: so_switch_snapshot_valid(text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_switch_snapshot_valid(p_reason text, j jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
 SELECT coalesce(p_reason IN ('supplier_changed','mapping_changed') AND jsonb_typeof(j)='object' AND j ?& ARRAY['from','to'] AND j-'from'-'to'='{}'::jsonb
  -- 두 쪽의 열이 같고 정한 열뿐이다. 이름 없는 ID나 ID 없는 이름은 두지 않는다.
  AND (SELECT bool_and(jsonb_typeof(x)='object' AND x ?& k AND x-k='{}'::jsonb
     AND (SELECT bool_and(CASE WHEN x->i='null'::jsonb THEN i='supplier_id' AND x->n='null'::jsonb
        ELSE jsonb_typeof(x->i)='string' AND x->>i ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' AND jsonb_typeof(x->n)='string' AND x->>n<>'' END)
       FROM (VALUES ('supplier_id','supplier_name'),('product_id','product_name'),('option_id','option_name')) c(i,n) WHERE i=ANY(k)))
    FROM (VALUES (j->'from'),(j->'to')) v(x),
     (SELECT CASE p_reason WHEN 'supplier_changed' THEN ARRAY['supplier_id','supplier_name'] ELSE ARRAY['supplier_id','supplier_name','product_id','product_name','option_id','option_name'] END) w(k))
  AND CASE p_reason WHEN 'supplier_changed' THEN j->'to'->>'supplier_id' IS NOT NULL AND j->'from'->'supplier_id'<>j->'to'->'supplier_id' ELSE j->'from'->'option_id'<>j->'to'->'option_id' END,false)
$_$;


--
-- Name: so_template_binding_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_binding_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE x public.batch_template_snapshots; v uuid; BEGIN
 IF TG_TABLE_NAME='purchase_orders' THEN
  IF TG_OP='UPDATE' AND OLD.frozen_at IS NOT NULL AND NEW.template_snapshot_id IS DISTINCT FROM OLD.template_snapshot_id THEN RAISE EXCEPTION '동결 양식 snapshot 불변' USING ERRCODE='23514'; END IF;
  -- 이미 확정한 차수는 뒤에 등록하거나 고친 양식의 영향을 받지 않는다. 나머지 고정 값은 so_snapshot_immutable이 본다.
  IF NEW.frozen_at IS NULL OR (TG_OP='UPDATE' AND OLD.frozen_at IS NOT NULL) THEN RETURN NEW; END IF;
  SELECT current_template_version_id INTO v FROM public.suppliers WHERE seller_id=NEW.seller_id AND id=NEW.supplier_id FOR SHARE;
  IF NEW.template_snapshot_id IS NULL AND v IS NULL THEN RETURN NEW; END IF; -- legacy/default 경로를 추정 이관하지 않는다.
  SELECT * INTO x FROM public.batch_template_snapshots WHERE seller_id=NEW.seller_id AND batch_id=NEW.id AND id=NEW.template_snapshot_id;
  IF x.id IS NULL OR x.supplier_id IS DISTINCT FROM NEW.supplier_id OR coalesce(x.template_revision,0) IS DISTINCT FROM NEW.template_revision
  OR x.batch_date IS DISTINCT FROM (NEW.scheduled_at AT TIME ZONE 'Asia/Seoul')::date THEN RAISE EXCEPTION '동결 차수/양식판/날짜 snapshot 불일치' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.batch_template_line_snapshots WHERE seller_id=x.seller_id AND snapshot_id=x.id) THEN RAISE EXCEPTION '전부 제외된 빈 차수 동결 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' AND OLD.frozen_at IS NULL AND x.batch_revision IS DISTINCT FROM OLD.mutation_revision THEN RAISE EXCEPTION '오래된 생성 snapshot 동결 금지' USING ERRCODE='40001'; END IF;
 ELSIF TG_TABLE_NAME='batch_preview_assets' THEN
  SELECT CASE WHEN b.frozen_at IS NOT NULL THEN b.template_snapshot_id ELSE s.current_template_version_id END INTO v FROM public.suppliers s JOIN public.purchase_orders b ON b.seller_id=s.seller_id AND b.supplier_id=s.id WHERE b.seller_id=NEW.seller_id AND b.id=NEW.batch_id;
  IF NEW.template_snapshot_id IS NULL AND v IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO x FROM public.batch_template_snapshots WHERE seller_id=NEW.seller_id AND batch_id=NEW.batch_id AND id=NEW.template_snapshot_id;
  IF x.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.batch_template_line_snapshots WHERE seller_id=x.seller_id AND snapshot_id=x.id) THEN RAISE EXCEPTION '전부 제외된 빈 발주 파일 금지' USING ERRCODE='23514'; END IF;
  IF x.id IS NULL OR x.batch_revision IS DISTINCT FROM NEW.batch_revision OR NOT EXISTS(SELECT 1 FROM public.purchase_orders b WHERE b.seller_id=x.seller_id AND b.id=x.batch_id AND
   ((b.frozen_at IS NOT NULL AND b.template_snapshot_id=x.id) OR (b.frozen_at IS NULL AND b.mutation_revision=x.batch_revision AND NOT EXISTS(
    SELECT 1 FROM public.batch_template_line_snapshots l JOIN public.sale_options o ON o.seller_id=l.seller_id AND o.id=l.sale_option_id WHERE l.seller_id=x.seller_id AND l.snapshot_id=x.id AND o.mutation_revision IS DISTINCT FROM l.option_revision))))
  THEN RAISE EXCEPTION '파일 생성 snapshot 전제 불일치' USING ERRCODE='40001'; END IF;
 ELSE
  IF NEW.kind<>'supplier.upload' THEN RETURN NEW; END IF;
  SELECT template_snapshot_id INTO v FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  IF NEW.template_snapshot_id IS DISTINCT FROM v THEN RAISE EXCEPTION 'Job의 동결 양식 snapshot 불일치' USING ERRCODE='23514'; END IF;
  IF v IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.batch_preview_assets p WHERE p.seller_id=NEW.seller_id AND p.batch_id=NEW.batch_id AND p.template_snapshot_id=v AND p.asset_id=NEW.template_file_id)
  THEN RAISE EXCEPTION 'Job 파일 자산과 양식 snapshot 연결 불일치' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: so_template_codec_valid(integer, jsonb, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_codec_valid(v integer, layout jsonb, cols jsonb) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE c jsonb; pos bigint:=0; header_found boolean:=false; k text; binding text; BEGIN
 IF v IS DISTINCT FROM 1 OR NOT coalesce(public.so_template_keys(layout,ARRAY['header_height_pt','body_height_pt']),false) THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['header_height_pt','body_height_pt'] LOOP
  IF NOT public.so_template_number(layout->k,0) OR (layout->>k)::numeric=0 THEN RETURN false; END IF;
 END LOOP;
 IF jsonb_typeof(cols) IS DISTINCT FROM 'array' OR jsonb_array_length(cols)=0 THEN RETURN false; END IF;
 FOR c IN SELECT value FROM jsonb_array_elements(cols) LOOP
  pos:=pos+1;
  IF NOT coalesce(public.so_template_keys(c,ARRAY['position','header','hidden','width_chars','style','binding','required','constant_value','date_display']),false)
  OR NOT public.so_template_number(c->'position',pos,pos,true) OR jsonb_typeof(c->'header') IS DISTINCT FROM 'string'
  OR jsonb_typeof(c->'hidden') IS DISTINCT FROM 'boolean' OR jsonb_typeof(c->'required') IS DISTINCT FROM 'boolean'
  OR NOT public.so_template_number(c->'width_chars',0) OR jsonb_typeof(c->'binding') IS DISTINCT FROM 'string'
  OR NOT coalesce(public.so_template_keys(c->'style',ARRAY['header','body']),false) THEN RETURN false; END IF;
  IF NOT public.so_template_style_valid(c->'style'->'header') OR NOT public.so_template_style_valid(c->'style'->'body') THEN RETURN false; END IF;
  header_found:=header_found OR public.so_template_nonblank(c->>'header'); binding:=c->>'binding';
  IF binding NOT IN ('recipient_name','recipient_phone','recipient_postal_code','recipient_address','delivery_memo','supplier_item_name','order_quantity','unit_quantity','order_item_number','purchase_order_date','constant','blank') THEN RETURN false; END IF;
  IF binding='blank' AND (c->>'required')::boolean THEN RETURN false; END IF;
  IF binding='constant' THEN
   IF jsonb_typeof(c->'constant_value') IS DISTINCT FROM 'string' OR NOT public.so_template_nonblank(c->>'constant_value') THEN RETURN false; END IF;
  ELSIF c->'constant_value'<>'null'::jsonb THEN RETURN false; END IF;
  IF binding='purchase_order_date' THEN
   IF jsonb_typeof(c->'date_display') IS DISTINCT FROM 'string' OR (c->>'date_display') NOT IN ('yyyy-MM-dd','yyyy.MM.dd','yyyyMMdd','yyyy/MM/dd') THEN RETURN false; END IF;
  ELSIF c->'date_display'<>'null'::jsonb THEN RETURN false; END IF;
 END LOOP;
 RETURN header_found;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END $$;


--
-- Name: so_template_color(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_color(p jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $_$
 SELECT p='null'::jsonb OR (jsonb_typeof(p)='string' AND (p#>>'{}') ~ '^[0-9A-F]{8}$')
$_$;


--
-- Name: so_template_date_text(date, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_date_text(d date, f text) RETURNS text
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$ BEGIN
 IF d IS NULL OR NOT isfinite(d) THEN RAISE EXCEPTION '양식 날짜 원본 필요' USING ERRCODE='23514'; END IF;
 CASE f WHEN 'yyyy-MM-dd' THEN RETURN to_char(d,'YYYY-MM-DD'); WHEN 'yyyy.MM.dd' THEN RETURN to_char(d,'YYYY.MM.DD');
 WHEN 'yyyyMMdd' THEN RETURN to_char(d,'YYYYMMDD'); WHEN 'yyyy/MM/dd' THEN RETURN to_char(d,'YYYY/MM/DD');
 ELSE RAISE EXCEPTION '양식 날짜 형식판1 허용값 아님' USING ERRCODE='23514'; END CASE;
END $$;


--
-- Name: so_template_exclusion_complete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_exclusion_complete() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.id=NEW.id AND e.reason='양식 필수 칸 비어 있음'
 AND (NOT EXISTS(SELECT 1 FROM public.po_exclusion_template_columns c WHERE c.seller_id=e.seller_id AND c.exclusion_id=e.id)
 OR EXISTS(SELECT 1 FROM public.po_exclusion_template_columns c WHERE c.seller_id=e.seller_id AND c.exclusion_id=e.id AND NOT EXISTS(
 SELECT 1 FROM public.exceptions x JOIN public.exception_targets t ON t.seller_id=x.seller_id AND t.exception_id=x.id
 WHERE x.seller_id=e.seller_id AND x.id=c.exception_id AND x.kind='template_required_missing' AND x.cause_domain='order_item' AND x.cause_id=e.order_item_id AND t.order_item_id=e.order_item_id)))) THEN
  RAISE EXCEPTION '양식 필수 누락의 칸 근거가 없는 제외 저장 금지' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_template_exclusion_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_exclusion_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE c jsonb; BEGIN
 SELECT v.column_specs->(NEW.column_position-1) INTO c FROM public.po_exclusions e JOIN public.purchase_orders b ON b.seller_id=e.seller_id AND b.id=e.batch_id
 JOIN public.suppliers p ON p.seller_id=b.seller_id AND p.id=b.supplier_id
 JOIN public.supplier_template_versions v ON v.seller_id=b.seller_id AND v.supplier_id=b.supplier_id AND v.id=NEW.template_version_id
 WHERE e.seller_id=NEW.seller_id AND e.id=NEW.exclusion_id AND e.batch_id=NEW.batch_id AND NEW.supplier_id=b.supplier_id AND v.id=p.current_template_version_id
 AND b.frozen_at IS NULL AND e.reason='양식 필수 칸 비어 있음' AND e.template_transaction_id=pg_current_xact_id();
 IF c IS NULL OR (c->>'required')::boolean IS DISTINCT FROM true OR c->>'binding' IN ('blank','delivery_memo') THEN
  RAISE EXCEPTION '양식 누락 사유의 같은 차수/판/필수 칸 근거 필요' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.exceptions x WHERE x.seller_id=NEW.seller_id AND x.id=NEW.exception_id AND x.kind='template_required_missing' AND x.supplier_id IS DISTINCT FROM NEW.supplier_id) THEN
  RAISE EXCEPTION '양식 누락 예외의 공급처 불일치' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_template_exclusion_identity(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_exclusion_identity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.reason='양식 필수 칸 비어 있음' AND NEW.override_by IS NOT NULL THEN RAISE EXCEPTION '필수 칸 누락을 강제 포함할 수 없음' USING ERRCODE='23514'; END IF;
  NEW.template_transaction_id:=CASE WHEN NEW.reason='양식 필수 칸 비어 있음' THEN pg_current_xact_id() ELSE NULL END;
  -- 제외는 주문이 아니라 그 차수의 줄 하나를 뺀다. 끝난 뒤 돌아온 줄은 새 줄이다(DB.md §16.2).
  -- 줄을 고르는 동안 다른 transaction이 줄을 끝내지 못하게 상품주문을 먼저 잠근다. 뒤의 z_mutation_propagate가 처음 잡는 잠금과 같다.
  IF NEW.line_id IS NULL THEN
   PERFORM 1 FROM public.order_items WHERE seller_id=NEW.seller_id AND id=NEW.order_item_id FOR UPDATE;
   SELECT l.id INTO NEW.line_id FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.batch_id AND l.order_item_id=NEW.order_item_id
    ORDER BY l.ended_at DESC NULLS FIRST,l.created_at DESC,l.id DESC LIMIT 1;
   IF NEW.line_id IS NULL THEN RAISE EXCEPTION '제외할 발주 줄이 먼저 있어야 함' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' AND NEW.reason='양식 필수 칸 비어 있음' AND NEW.override_by IS NOT NULL THEN RAISE EXCEPTION '필수 칸 누락을 강제 포함할 수 없음' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (NEW.template_transaction_id IS DISTINCT FROM OLD.template_transaction_id OR (NEW.reason='양식 필수 칸 비어 있음' AND OLD.reason<>NEW.reason)) THEN
  RAISE EXCEPTION '양식 제외 최초 transaction/종류 변경 금지' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND NEW.line_id IS DISTINCT FROM OLD.line_id THEN RAISE EXCEPTION '제외한 줄 변경 금지' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.po_exclusion_template_columns WHERE seller_id=OLD.seller_id AND exclusion_id=OLD.id) AND
 (TG_OP='DELETE' OR (to_jsonb(NEW)-'override_by'-'override_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'override_by'-'override_at'-'updated_at')) THEN
  RAISE EXCEPTION '양식 제외 근거의 원 제외 사실 불변' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;


--
-- Name: so_template_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$ BEGIN
 RAISE EXCEPTION '양식판/생성 snapshot/제외 원본 변경 금지; 파기는 별도 제한 경로 필요' USING ERRCODE='23514';
END $$;


--
-- Name: so_template_keys(jsonb, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_keys(p jsonb, names text[]) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$
 SELECT jsonb_typeof(p)='object' AND (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(CASE WHEN jsonb_typeof(p)='object' THEN p ELSE '{}'::jsonb END) k)
  =(SELECT array_agg(n ORDER BY n) FROM unnest(names) n)
$$;


--
-- Name: so_template_nonblank(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_nonblank(p text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$ SELECT coalesce(p ~ '[^[:space:]]',false) $$;


--
-- Name: so_template_number(jsonb, numeric, numeric, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_number(p jsonb, low numeric, high numeric DEFAULT NULL::numeric, whole boolean DEFAULT false) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$ DECLARE n numeric; BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'number' THEN RETURN false; END IF;
 n:=(p#>>'{}')::numeric;
 RETURN n>=low AND (high IS NULL OR n<=high) AND (NOT whole OR trunc(n)=n);
END $$;


--
-- Name: so_template_owner(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_owner() RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE u uuid:=public.so_user_id(); BEGIN
 PERFORM public.so_auth_current_connection(u);
 IF NOT EXISTS(SELECT 1 FROM public.sellers s JOIN public.users x ON x.id=s.owner_user_id WHERE s.id=public.so_seller_id() AND s.owner_user_id=u
  AND x.withdrawn_at IS NULL AND x.disabled_at IS NULL AND x.kakao_disconnected_at IS NULL AND x.first_effective_closure_request_id IS NULL) THEN
  RAISE EXCEPTION '양식 저장의 현재 대표 문맥 필요' USING ERRCODE='42501'; END IF;
 RETURN u;
END $$;


--
-- Name: so_template_pointer_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_pointer_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='INSERT' THEN IF NEW.current_template_version_id IS NULL THEN RETURN NEW; END IF;
 ELSIF NEW.current_template_version_id IS NOT DISTINCT FROM OLD.current_template_version_id THEN RETURN NEW; END IF;
 PERFORM public.so_template_owner();
 IF TG_OP='INSERT' OR NEW.current_template_version_id IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.supplier_template_versions v WHERE v.seller_id=NEW.seller_id AND v.supplier_id=NEW.id AND v.id=NEW.current_template_version_id
  AND v.previous_version_id IS NOT DISTINCT FROM OLD.current_template_version_id AND v.publish_transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '같은 저장 transaction의 새 양식판만 현재 참조 가능' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: so_template_publish_complete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_publish_complete() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NOT EXISTS(WITH RECURSIVE chain AS (
  SELECT v.id,v.previous_version_id FROM public.suppliers s JOIN public.supplier_template_versions v ON v.seller_id=s.seller_id AND v.id=s.current_template_version_id WHERE s.seller_id=NEW.seller_id AND s.id=NEW.supplier_id
  UNION ALL SELECT v.id,v.previous_version_id FROM public.supplier_template_versions v JOIN chain c ON v.id=c.previous_version_id AND v.seller_id=NEW.seller_id AND v.supplier_id=NEW.supplier_id)
 SELECT 1 FROM chain WHERE id=NEW.id) THEN RAISE EXCEPTION '현재 참조 없이 양식판 단독 저장 금지' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_template_snapshot_complete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_snapshot_complete() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL
 AND NOT EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=l.seller_id AND e.batch_id=l.batch_id AND e.order_item_id=l.order_item_id AND e.line_id=l.id AND (e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')) AND NOT EXISTS(
  SELECT 1 FROM public.batch_template_line_snapshots s WHERE s.seller_id=l.seller_id AND s.snapshot_id=NEW.id AND s.line_id=l.id))
 OR EXISTS(SELECT 1 FROM public.purchase_orders b WHERE b.seller_id=NEW.seller_id AND b.id=NEW.batch_id
  AND b.mutation_revision<>NEW.batch_revision AND b.template_snapshot_id IS DISTINCT FROM NEW.id) THEN
  RAISE EXCEPTION '생성 snapshot의 행 누락/동일 transaction 차수 변경' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_template_snapshot_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_snapshot_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE b public.purchase_orders; t public.supplier_template_versions; s public.batch_template_snapshots; BEGIN
 IF TG_TABLE_NAME='batch_template_snapshots' THEN
  SELECT * INTO b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  PERFORM id FROM public.suppliers WHERE seller_id=NEW.seller_id AND id=b.supplier_id FOR SHARE;
  SELECT * INTO b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id FOR SHARE;
  SELECT v.* INTO t FROM public.suppliers p JOIN public.supplier_template_versions v ON v.seller_id=p.seller_id AND v.id=p.current_template_version_id WHERE p.seller_id=b.seller_id AND p.id=b.supplier_id;
  IF b.id IS NULL OR b.seller_id IS DISTINCT FROM public.so_seller_id() OR b.frozen_at IS NOT NULL
   OR (NEW.supplier_id,NEW.batch_revision,NEW.template_version_id,NEW.template_revision,NEW.rule_format_version)
   IS DISTINCT FROM (b.supplier_id,b.mutation_revision,t.id,t.revision,t.rule_format_version) THEN
   RAISE EXCEPTION '생성 snapshot의 현재 차수/공급처/양식판 불일치' USING ERRCODE='23514'; END IF;
  NEW.batch_date:=(b.scheduled_at AT TIME ZONE 'Asia/Seoul')::date; NEW.created_at:=clock_timestamp(); NEW.generation_transaction_id:=pg_current_xact_id();
 ELSE
  SELECT * INTO s FROM public.batch_template_snapshots WHERE seller_id=NEW.seller_id AND batch_id=NEW.batch_id AND id=NEW.snapshot_id;
  IF s.generation_transaction_id IS DISTINCT FROM pg_current_xact_id() OR NOT EXISTS(
   SELECT 1 FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id
   LEFT JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
   LEFT JOIN public.sale_option_supplier_items n ON n.seller_id=i.seller_id AND n.sale_option_id=i.sale_option_id AND n.supplier_id=s.supplier_id
   WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.batch_id AND l.id=NEW.line_id AND l.order_item_id=NEW.order_item_id
   AND (NEW.sale_option_id,NEW.option_revision,NEW.supplier_item_name_text,NEW.order_quantity_text)
   IS NOT DISTINCT FROM (i.sale_option_id,o.mutation_revision,n.item_name,i.quantity::text)) THEN
   RAISE EXCEPTION '같은 생성 transaction의 원 행/옵션/품목명/수량 snapshot 필요' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: so_template_style_valid(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_style_valid(p jsonb) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE f jsonb; v jsonb; b jsonb; a jsonb; side jsonb; k text; BEGIN
 IF NOT coalesce(public.so_template_keys(p,ARRAY['font','fill','border','alignment']),false) THEN RETURN false; END IF;
 f:=p->'font'; v:=p->'fill'; b:=p->'border'; a:=p->'alignment';
 IF NOT coalesce(public.so_template_keys(f,ARRAY['name','size_pt','bold','italic','strike','underline','color_argb']),false)
 OR jsonb_typeof(f->'name') IS DISTINCT FROM 'string' OR NOT public.so_template_nonblank(f->>'name')
 OR (f->>'name') ~ '[[:cntrl:]<>/\\:]' OR NOT public.so_template_number(f->'size_pt',0) OR (f->>'size_pt')::numeric=0
 OR jsonb_typeof(f->'underline') IS DISTINCT FROM 'string' OR (f->>'underline') NOT IN ('none','single','double','singleAccounting','doubleAccounting')
 OR NOT coalesce(public.so_template_color(f->'color_argb'),false) THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['bold','italic','strike'] LOOP IF jsonb_typeof(f->k) IS DISTINCT FROM 'boolean' THEN RETURN false; END IF; END LOOP;
 IF NOT coalesce(public.so_template_keys(v,ARRAY['pattern','foreground_argb','background_argb']),false)
 OR jsonb_typeof(v->'pattern') IS DISTINCT FROM 'string'
 OR (v->>'pattern') NOT IN ('none','solid','mediumGray','darkGray','lightGray','darkHorizontal','darkVertical','darkDown','darkUp','darkGrid','darkTrellis','lightHorizontal','lightVertical','lightDown','lightUp','lightGrid','lightTrellis','gray125','gray0625')
 OR NOT coalesce(public.so_template_color(v->'foreground_argb') AND public.so_template_color(v->'background_argb'),false) THEN RETURN false; END IF;
 IF (v->>'pattern'='none' AND (v->'foreground_argb'<>'null'::jsonb OR v->'background_argb'<>'null'::jsonb))
 OR (v->>'pattern'='solid' AND (v->'foreground_argb'='null'::jsonb OR v->'background_argb'<>'null'::jsonb))
 OR (v->>'pattern' NOT IN ('none','solid') AND (v->'foreground_argb'='null'::jsonb OR v->'background_argb'='null'::jsonb)) THEN RETURN false; END IF;
 IF NOT coalesce(public.so_template_keys(b,ARRAY['left','right','top','bottom']),false) THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['left','right','top','bottom'] LOOP
  side:=b->k;
  IF NOT coalesce(public.so_template_keys(side,ARRAY['line','color_argb']),false)
  OR jsonb_typeof(side->'line') IS DISTINCT FROM 'string'
  OR (side->>'line') NOT IN ('none','thin','medium','dashed','dotted','thick','double','hair','mediumDashed','dashDot','mediumDashDot','dashDotDot','mediumDashDotDot','slantDashDot')
  OR NOT coalesce(public.so_template_color(side->'color_argb'),false)
  OR (side->>'line'='none' AND side->'color_argb'<>'null'::jsonb) THEN RETURN false; END IF;
 END LOOP;
 IF NOT coalesce(public.so_template_keys(a,ARRAY['horizontal','vertical','wrap_text','shrink_to_fit','justify_last_line','indent','text_rotation','reading_order']),false)
 OR jsonb_typeof(a->'horizontal') IS DISTINCT FROM 'string' OR jsonb_typeof(a->'vertical') IS DISTINCT FROM 'string'
 OR (a->>'horizontal') NOT IN ('general','left','center','right','fill','justify','centerContinuous','distributed')
 OR (a->>'vertical') NOT IN ('top','center','bottom','justify','distributed')
 OR NOT public.so_template_number(a->'indent',0,4294967295,true)
 OR NOT public.so_template_number(a->'text_rotation',0,180,true) OR NOT public.so_template_number(a->'reading_order',0,2,true) THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['wrap_text','shrink_to_fit','justify_last_line'] LOOP IF jsonb_typeof(a->k) IS DISTINCT FROM 'boolean' THEN RETURN false; END IF; END LOOP;
 IF (a->>'indent')::numeric>0 AND (a->>'horizontal') NOT IN ('left','right','distributed') THEN RETURN false; END IF;
 RETURN true;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END $$;


--
-- Name: so_template_version_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_template_version_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s public.suppliers; rev bigint; BEGIN
 SELECT * INTO s FROM public.suppliers WHERE seller_id=NEW.seller_id AND id=NEW.supplier_id FOR UPDATE;
 SELECT revision INTO rev FROM public.supplier_template_versions WHERE seller_id=s.seller_id AND id=s.current_template_version_id;
 IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() OR NEW.created_by_user_id IS DISTINCT FROM public.so_template_owner()
 OR NEW.previous_version_id IS DISTINCT FROM s.current_template_version_id OR NEW.revision IS DISTINCT FROM coalesce(rev,0)+1 THEN
  RAISE EXCEPTION '양식판의 대표/직전 현재판/연속 판 불일치' USING ERRCODE='23514'; END IF;
 NEW.created_at:=clock_timestamp(); NEW.publish_transaction_id:=pg_current_xact_id(); RETURN NEW;
END $$;


--
-- Name: so_terminal_integrity(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_terminal_integrity(p_seller uuid, p_item uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=p_seller AND f.order_item_id=p_item AND (
   ((f.state IN ('발송처리완료','이행중단','수취인가림') OR f.ended_at IS NOT NULL) AND num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)<>1)
   OR (f.dispatched_confirmed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND e.to_state='발송처리완료' AND e.occurred_at=f.dispatched_confirmed_at))
   OR (f.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND e.to_state='이행중단' AND e.occurred_at=f.stopped_at))
   OR EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND ((e.to_state='발송처리완료' AND e.occurred_at IS DISTINCT FROM f.dispatched_confirmed_at) OR (e.to_state='이행중단' AND e.occurred_at IS DISTINCT FROM f.stopped_at)))
 )) OR (EXISTS(SELECT 1 FROM claims c WHERE c.seller_id=p_seller AND c.order_item_id=p_item AND c.cancel_state='취소완료')
   AND NOT EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=p_seller AND f.order_item_id=p_item AND f.ended_at IS NULL AND f.state IN ('이행중단','수취인가림') AND f.stopped_at IS NOT NULL)) THEN
  RAISE EXCEPTION 'R51 유효 이행 종결/취소완료 원 사건·시각 불완전' USING ERRCODE='23514'; END IF;
END $$;


--
-- Name: so_terminal_integrity_trigger(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_terminal_integrity_trigger() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE item uuid; f fulfillment_runs; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  IF NEW.domain<>'fulfillment' OR NEW.to_state NOT IN ('발송처리완료','이행중단') THEN
   IF NEW.terminal_time_source IS NOT NULL THEN RAISE EXCEPTION '종결 외 typed 시각 출처 금지' USING ERRCODE='23514'; END IF;
   RETURN NULL;
  END IF;
  SELECT * INTO f FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.fulfillment_id;
  item:=f.order_item_id;
  IF f.ended_at IS NOT NULL OR NEW.terminal_time_source IS NULL OR
   (NEW.to_state='발송처리완료' AND NEW.terminal_time_source<>'shipment_confirmation') OR
   (NEW.to_state='이행중단' AND NEW.terminal_time_source NOT IN ('channel','collection_confirmation')) THEN
   RAISE EXCEPTION '유효 이행/종결 시각 typed 출처 위반' USING ERRCODE='23514'; END IF;
  IF NEW.terminal_time_source='collection_confirmation' AND NOT public.so_stop_collection_basis(NEW.seller_id,item,NEW.transition_id,NEW.occurred_at,NEW.transaction_id) THEN
   RAISE EXCEPTION '취소 완료를 확인한 수집 시각 근거 필요' USING ERRCODE='23514'; END IF;
 ELSE item:=NEW.order_item_id;
 END IF;
 PERFORM so_terminal_integrity(NEW.seller_id,item);
 RETURN NULL;
END $$;


--
-- Name: so_transition_rules(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_transition_rules() RETURNS TABLE(transition_id text, domain text, from_state text, to_state text, target_table text, state_column text, event_column text)
    LANGUAGE sql IMMUTABLE
    AS $$ VALUES
('TRN-PO-33','batch','전달실패','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-34','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-35','batch','검토대기','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-36','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-37','batch','무응답','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-38','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-39','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-40','batch','확인완료','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-41','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-42','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-ORD-35','fulfillment','발주대기','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-36','fulfillment','발주보류','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-43','fulfillment','반영확인필요','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-44','fulfillment','송장오류','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-CAN-38','cancel','출고됨','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-39','cancel','감지됨','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-40','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-42','cancel','감지됨','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-43','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-44','cancel','감지됨','감지됨','claims','cancel_state','claim_id'),
('TRN-ORD-46','fulfillment','발주대기','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-47','fulfillment','발주보류','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-CAN-32','cancel','감지됨','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-33','cancel','판매처처리가능','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-34','cancel','출고확인중','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-35','cancel','판매자전달대기','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-36','cancel','판매자확인필요','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-37','cancel','판매자전달대기','고객철회됨','claims','cancel_state','claim_id'),
('TRN-ORD-37','fulfillment','발주대기','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-38','fulfillment','출고중지요청','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-39','fulfillment','출고중지됨','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-PO-30','batch','전송전확인','확인완료','purchase_orders','state','batch_id'),
('TRN-CAN-28','cancel','감지됨','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-CAN-29','cancel','판매자확인필요','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-30','cancel','판매자확인필요','고객철회됨','claims','cancel_state','claim_id'),
('TRN-ORD-34','fulfillment','매칭필요','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-JOB-20','job','예약됨','건너뜀','jobs','state','job_id'),
('TRN-JOB-21','job','재시도대기','건너뜀','jobs','state','job_id'),
('TRN-EXC-12','exception','담당중','자동해소됨','exceptions','state','exception_id'),
('TRN-INT-10','intake','확인필요','폐기됨','intakes','state','intake_id'),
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


--
-- Name: so_unmatched_cancel_event(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_unmatched_cancel_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE f fulfillment_runs;
BEGIN
 IF NEW.transition_id<>'TRN-ORD-34' THEN RETURN NULL; END IF;
 SELECT * INTO f FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.fulfillment_id;
 IF NEW.actor_type<>'system' OR f.id IS NULL OR f.ended_at IS NOT NULL OR NOT EXISTS(
  SELECT 1 FROM claims c JOIN state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
  WHERE c.seller_id=NEW.seller_id AND c.order_item_id=f.order_item_id AND c.kind='cancel' AND c.origin='channel'
   AND c.cancel_state='취소완료' AND ce.transition_id='TRN-CAN-01' AND ce.actor_type='system'
   AND ce.transaction_id=NEW.transaction_id
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: system/현재 유효 run/동일 transaction CAN01 필요' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS(
  SELECT 1 FROM claims c JOIN state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
  WHERE c.seller_id=NEW.seller_id AND c.order_item_id=f.order_item_id AND c.kind='cancel' AND c.origin='channel'
   AND c.cancel_state='취소완료' AND ce.transition_id='TRN-CAN-01' AND ce.actor_type='system'
   AND ce.transaction_id=NEW.transaction_id AND ce.occurred_at=NEW.occurred_at
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: CAN01/ORD34 원 시각 불일치' USING ERRCODE='23514';
 END IF;
 IF EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN state_events e ON e.seller_id=h.seller_id AND e.fulfillment_id=h.id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.to_state IN ('발주전송됨','발송처리완료')
 ) OR EXISTS(
  -- 자체 출고는 발주전송됨과 전달 시각이 없다. 출고할 목록에 오른 사건이 전송 이력을 대신한다.
  SELECT 1 FROM fulfillment_runs h JOIN state_events e ON e.seller_id=h.seller_id AND e.fulfillment_id=h.id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.transition_id='TRN-ORD-37'
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN po_lines l ON l.seller_id=h.seller_id AND l.fulfillment_id=h.id
   JOIN state_events e ON e.seller_id=l.seller_id AND e.batch_id=l.batch_id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.transition_id='TRN-PO-30'
   -- 목록이 될 때 이미 끝났거나 제외한 줄은 나간 적이 없다. 목록이 된 뒤에 끝난 줄은 나간 것으로 본다.
   AND public.so_self_line_kept(l.seller_id,l.id)
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN po_lines l ON l.seller_id=h.seller_id AND l.fulfillment_id=h.id
   JOIN purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND p.delivered_at IS NOT NULL
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND h.dispatched_confirmed_at IS NOT NULL
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: 동일 상품주문 전체 run 전송/전달/발송 이력 금지' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;


--
-- Name: FUNCTION so_unmatched_cancel_event(); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.so_unmatched_cancel_event() IS 'R59/R60: CAN01 동일 원 시각·같은 seller/item 전체 run 저장 이력. system 문자열 진위·현재 외부 사실·root/동결 batch 선잠금은 BE 책임';


--
-- Name: so_unregister_local_identity_database(name); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_unregister_local_identity_database(p_expected_database name) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF p_expected_database IS DISTINCT FROM current_database()::name THEN
  RAISE EXCEPTION 'so_unregister_local_identity_database: 기대 DB 불일치' USING ERRCODE='42501'; END IF;
 DELETE FROM public.auth_local_test_gate WHERE singleton;
END $$;


--
-- Name: so_user_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_user_id() RETURNS uuid
    LANGUAGE sql STABLE
    AS $$
  SELECT nullif(current_setting('app.user_id',true),'')::uuid
$$;


--
-- Name: so_workplace_revision(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_workplace_revision() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE o jsonb:=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD)-'name'-'updated_at' END; n jsonb:=to_jsonb(NEW)-'name'-'updated_at'; BEGIN
 IF o IS DISTINCT FROM n THEN UPDATE public.product_schedules SET revision=revision+1 WHERE seller_id=NEW.seller_id AND workplace AND CASE TG_TABLE_NAME WHEN 'schedule_slots' THEN id=(n->>'schedule_id')::uuid ELSE n->>'scope'='workplace' END; END IF;
 RETURN NULL;
END $$;


--
-- Name: so_write_option_cost(uuid, bigint, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_write_option_cost(p_option uuid, p_expected bigint, p_amount bigint) RETURNS TABLE(cost_version_id uuid, mutation_revision bigint, changed boolean, amount_krw bigint, value_state text, recorded_at text, effective_from text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE sid uuid:=public.so_seller_id(); approver uuid; o public.sale_options; v public.option_cost_versions;
 tables_before text[]; ids_before uuid[]; tables_after text[]; ids_after uuid[];
 j jsonb; stamp timestamptz; previous_at timestamptz; first_value boolean; new_id uuid; did_change boolean:=false;
BEGIN
 -- R67: seller scope and its representative only; request authentication belongs to AUTH-1.
 SELECT s.owner_user_id INTO approver FROM public.sellers s WHERE s.id=sid;
 IF sid IS NULL OR approver IS NULL OR NOT EXISTS(SELECT 1 FROM public.sale_options x WHERE x.seller_id=sid AND x.id=p_option) THEN
  RAISE EXCEPTION 'so_write_option_cost: 판매자/옵션 문맥 불일치' USING ERRCODE='42501';
 END IF;
 IF p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 9007199254740991 THEN
  RAISE EXCEPTION 'so_write_option_cost: CAS 판 형식 필요' USING ERRCODE='23514'; END IF;
 IF p_amount IS NOT NULL AND p_amount NOT BETWEEN 0 AND 9007199254740991 THEN
  RAISE EXCEPTION 'so_write_option_cost: 공급가 안전 정수 범위' USING ERRCODE='23514'; END IF;
 j:=jsonb_build_object('seller_id',sid,'sale_option_id',p_option);
 SELECT array_agg(root_table ORDER BY public.so_mutation_rank(root_table),root_id),array_agg(root_id ORDER BY public.so_mutation_rank(root_table),root_id)
 INTO tables_before,ids_before FROM public.so_mutation_targets('option_cost_versions',j,ARRAY['sale_option_id','amount_krw','effective_from','initial_backfill']);
 PERFORM public.so_lock_mutation_roots(tables_before,ids_before);
 SELECT array_agg(root_table ORDER BY public.so_mutation_rank(root_table),root_id),array_agg(root_id ORDER BY public.so_mutation_rank(root_table),root_id)
 INTO tables_after,ids_after FROM public.so_mutation_targets('option_cost_versions',j,ARRAY['sale_option_id','amount_krw','effective_from','initial_backfill']);
 IF (tables_before,ids_before) IS DISTINCT FROM (tables_after,ids_after) THEN
  RAISE EXCEPTION 'so_write_option_cost: 영향 root 집합 재시도' USING ERRCODE='40001'; END IF;
 SELECT * INTO o FROM public.sale_options x WHERE x.seller_id=sid AND x.id=p_option FOR UPDATE;
 IF o.id IS NULL THEN RAISE EXCEPTION 'so_write_option_cost: 옵션 없음' USING ERRCODE='42501'; END IF;
 IF o.mutation_revision<>p_expected THEN
  RAISE EXCEPTION 'so_write_option_cost: 옵션 CAS 충돌' USING ERRCODE='40001',DETAIL=o.mutation_revision::text; END IF;
 SELECT * INTO v FROM public.option_cost_versions c WHERE c.seller_id=sid AND c.sale_option_id=p_option ORDER BY c.effective_from DESC NULLS LAST LIMIT 1;
 first_value:=v.id IS NULL;
 IF v.amount_krw IS DISTINCT FROM p_amount THEN
  SELECT max(greatest(c.recorded_at,c.effective_from)) INTO previous_at FROM public.option_cost_versions c WHERE c.seller_id=sid AND c.sale_option_id=p_option;
  stamp:=clock_timestamp();
  PERFORM public.so_cost_boundary(previous_at,stamp);
  IF to_regclass('pg_temp.so_cost_write_context') IS NULL THEN
   CREATE TEMP TABLE so_cost_write_context(cost_id uuid PRIMARY KEY,seller_id uuid,option_id uuid,approved_by uuid,amount_krw bigint,event_at timestamptz,initial_backfill boolean,transaction_id xid8) ON COMMIT DROP;
  ELSIF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('pg_temp.so_cost_write_context') AND relowner='sellerorder_owner'::regrole) THEN
   RAISE EXCEPTION 'so_write_option_cost: owner 쓰기 문맥 필요' USING ERRCODE='42501';
  END IF;
  new_id:=gen_random_uuid();
  INSERT INTO pg_temp.so_cost_write_context VALUES(new_id,sid,p_option,approver,p_amount,stamp,first_value,pg_current_xact_id());
  INSERT INTO public.option_cost_versions(id,seller_id,sale_option_id,approved_by,amount_krw,recorded_at,effective_from,initial_backfill,value_state,created_at,updated_at)
   VALUES(new_id,sid,p_option,approver,p_amount,stamp,CASE WHEN first_value THEN NULL ELSE stamp END,first_value,CASE WHEN p_amount IS NULL THEN 'cleared' ELSE 'value' END,stamp,stamp) RETURNING * INTO v;
  DELETE FROM pg_temp.so_cost_write_context WHERE cost_id=new_id;
  did_change:=true;
 END IF;
 RETURN QUERY SELECT v.id,x.mutation_revision,did_change,v.amount_krw,v.value_state,
  to_char(v.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  to_char(v.effective_from AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
 FROM public.sale_options x WHERE x.seller_id=sid AND x.id=p_option;
END $$;


--
-- Name: so_write_schedule_settings(uuid, bigint, time without time zone, time without time zone, boolean, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_write_schedule_settings(p_settings uuid, p_expected bigint, p_start time without time zone, p_end time without time zone, p_next_day boolean, p_times text[]) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE r schedule_settings; old_times text[]; BEGIN
 IF p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 9007199254740991 THEN RAISE EXCEPTION '공통 일정 CAS 판 필요' USING ERRCODE='40001'; END IF;
 IF p_times IS NULL OR cardinality(p_times) NOT BETWEEN 1 AND 24 OR array_ndims(p_times)<>1
  OR EXISTS(SELECT 1 FROM unnest(p_times) t WHERE t IS NULL OR octet_length(t)<>5 OR t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  OR (SELECT count(DISTINCT t) FROM unnest(p_times) t)<>cardinality(p_times) THEN
  RAISE EXCEPTION '기본 시각 배열 형식/중복 위반' USING ERRCODE='23514'; END IF;
 IF p_settings IS NULL THEN
  IF p_expected<>0 THEN RAISE EXCEPTION '새 공통 일정 CAS 충돌' USING ERRCODE='40001'; END IF;
  BEGIN
   INSERT INTO schedule_settings(seller_id,timezone,start_local,end_local,ends_next_day)
    VALUES(so_seller_id(),'Asia/Seoul',p_start,p_end,p_next_day) RETURNING * INTO r;
  EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION '최초 공통 일정 CAS 충돌' USING ERRCODE='40001'; END;
 ELSE
  SELECT * INTO r FROM schedule_settings WHERE seller_id=so_seller_id() AND id=p_settings FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION '일정 root 없음' USING ERRCODE='42501'; END IF;
  IF r.mutation_revision<>p_expected THEN RAISE EXCEPTION '공통 일정 CAS 충돌' USING ERRCODE='40001'; END IF;
 END IF;
 SELECT array_agg(to_char(local_time,'HH24:MI') ORDER BY position) INTO old_times FROM schedule_default_slots WHERE seller_id=r.seller_id AND settings_id=r.id;
 IF old_times IS NOT DISTINCT FROM p_times AND (r.start_local,r.end_local,r.ends_next_day) IS NOT DISTINCT FROM (p_start,p_end,p_next_day) THEN RETURN r.mutation_revision; END IF;
 IF old_times IS DISTINCT FROM p_times THEN
  DELETE FROM schedule_default_slots WHERE seller_id=r.seller_id AND settings_id=r.id;
  INSERT INTO schedule_default_slots(seller_id,settings_id,position,local_time) SELECT r.seller_id,r.id,n,t::time FROM unnest(p_times) WITH ORDINALITY x(t,n);
 END IF;
 UPDATE schedule_settings SET start_local=p_start,end_local=p_end,ends_next_day=p_next_day WHERE id=r.id;
 IF to_regclass('pg_temp.so_schedule_write_context') IS NULL THEN
  CREATE TEMP TABLE so_schedule_write_context(root_id uuid PRIMARY KEY,before_revision bigint,after_revision bigint,transaction_id xid8) ON COMMIT DROP;
 ELSIF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('pg_temp.so_schedule_write_context') AND relowner='sellerorder_owner'::regrole) THEN
  RAISE EXCEPTION '공통 일정 owner 쓰기 문맥 필요' USING ERRCODE='42501'; END IF;
 INSERT INTO pg_temp.so_schedule_write_context VALUES(r.id,r.mutation_revision,so_mutation_next(r.mutation_revision),pg_current_xact_id());
 UPDATE schedule_settings SET mutation_revision=so_mutation_next(mutation_revision) WHERE id=r.id;
 DELETE FROM pg_temp.so_schedule_write_context WHERE root_id=r.id;
 RETURN so_mutation_next(r.mutation_revision);
END $_$;


--
-- Name: account_closure_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.account_closure_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    closure_request_id uuid NOT NULL,
    sequence bigint NOT NULL,
    stage text NOT NULL,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone,
    outcome text NOT NULL,
    provider_result_code text,
    external_confirmed_at timestamp with time zone,
    ledger_entry_ref text,
    ledger_revision text,
    error_code text,
    retry_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT account_closure_attempts_outcome_check CHECK ((outcome = ANY (ARRAY['running'::text, 'succeeded'::text, 'failed'::text, 'uncertain'::text]))),
    CONSTRAINT account_closure_attempts_sequence_check CHECK ((sequence > 0))
);

ALTER TABLE ONLY public.account_closure_attempts FORCE ROW LEVEL SECURITY;


--
-- Name: account_closure_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.account_closure_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    kakao_connection_id uuid NOT NULL,
    connection_generation bigint NOT NULL,
    seller_id uuid,
    source text NOT NULL,
    reason text,
    state text NOT NULL,
    device_revoke_state text NOT NULL,
    provider_unlink_state text NOT NULL,
    ledger_apply_state text NOT NULL,
    owner_receipt_id uuid,
    requested_at timestamp with time zone NOT NULL,
    device_revoked_at timestamp with time zone,
    provider_confirmed_at timestamp with time zone,
    ledger_entry_ref text,
    applied_ledger_revision text,
    completed_at timestamp with time zone,
    attempt_sequence bigint DEFAULT 0 NOT NULL,
    next_retry_at timestamp with time zone,
    last_error_code text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    accepted_at timestamp with time zone,
    purge_due_at timestamp with time zone,
    closure_policy_revision text,
    CONSTRAINT account_closure_requests_attempt_sequence_check CHECK ((attempt_sequence >= 0)),
    CONSTRAINT account_closure_requests_check CHECK ((((source = 'owner'::text) AND (seller_id IS NOT NULL) AND (owner_receipt_id IS NOT NULL) AND (reason = ANY (ARRAY['kakaoDisconnect'::text, 'withdrawal'::text]))) OR ((source = 'webhook'::text) AND (owner_receipt_id IS NULL) AND (reason IS NULL)))),
    CONSTRAINT account_closure_requests_check1 CHECK (((state <> 'completed'::text) OR ((completed_at IS NOT NULL) AND (provider_unlink_state = 'confirmed'::text) AND (provider_confirmed_at IS NOT NULL) AND (device_revoke_state = ANY (ARRAY['not_required'::text, 'completed'::text])) AND (ledger_apply_state = 'applied'::text) AND (ledger_entry_ref IS NOT NULL) AND (applied_ledger_revision IS NOT NULL)))),
    CONSTRAINT account_closure_requests_check2 CHECK (((accepted_at IS NOT NULL) AND (purge_due_at IS NOT NULL) AND (closure_policy_revision IS NOT NULL) AND (purge_due_at = (accepted_at + '720:00:00'::interval)) AND (closure_policy_revision = 'SCR11-R61'::text))),
    CONSTRAINT account_closure_requests_connection_generation_check CHECK ((connection_generation > 0)),
    CONSTRAINT account_closure_requests_device_revoke_state_check CHECK ((device_revoke_state = ANY (ARRAY['not_required'::text, 'pending'::text, 'draining'::text, 'completed'::text]))),
    CONSTRAINT account_closure_requests_ledger_apply_state_check CHECK ((ledger_apply_state = ANY (ARRAY['pending'::text, 'applied'::text]))),
    CONSTRAINT account_closure_requests_provider_unlink_state_check CHECK ((provider_unlink_state = ANY (ARRAY['pending'::text, 'uncertain'::text, 'confirmed'::text]))),
    CONSTRAINT account_closure_requests_source_check CHECK ((source = ANY (ARRAY['owner'::text, 'webhook'::text]))),
    CONSTRAINT account_closure_requests_state_check CHECK ((state = ANY (ARRAY['accepted'::text, 'running'::text, 'retry_wait'::text, 'completed'::text])))
);

ALTER TABLE ONLY public.account_closure_requests FORCE ROW LEVEL SECURITY;


--
-- Name: account_leases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.account_leases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    connection_id uuid,
    supplier_connection_id uuid,
    job_id uuid NOT NULL,
    generation bigint NOT NULL,
    recovery_epoch bigint NOT NULL,
    lease_token_hash text,
    expires_at timestamp with time zone NOT NULL,
    external_write_uncertain boolean NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT account_leases_check CHECK ((num_nonnulls(connection_id, supplier_connection_id) = 1)),
    CONSTRAINT account_leases_generation_check CHECK ((generation > 0)),
    CONSTRAINT account_leases_recovery_epoch_check CHECK ((recovery_epoch > 0))
);

ALTER TABLE ONLY public.account_leases FORCE ROW LEVEL SECURITY;


--
-- Name: ai_claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_claims (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    task_id uuid NOT NULL,
    runner_device_id uuid NOT NULL,
    attempt_id uuid NOT NULL,
    generation bigint NOT NULL,
    device_key_generation bigint NOT NULL,
    recovery_epoch bigint NOT NULL,
    local_run_id uuid NOT NULL,
    trigger text NOT NULL,
    input_revision bigint NOT NULL,
    claimed_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    lease_token_hash text NOT NULL,
    ended_at timestamp with time zone,
    end_reason text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT ai_claims_check CHECK ((claimed_at < expires_at)),
    CONSTRAINT ai_claims_device_key_generation_check CHECK ((device_key_generation > 0)),
    CONSTRAINT ai_claims_generation_check CHECK ((generation > 0)),
    CONSTRAINT ai_claims_input_revision_check CHECK ((input_revision >= 0)),
    CONSTRAINT ai_claims_recovery_epoch_check CHECK ((recovery_epoch > 0)),
    CONSTRAINT ai_claims_trigger_check CHECK ((trigger = ANY (ARRAY['seller_button'::text, 'local_schedule'::text, 'local_ai_tool'::text])))
);

ALTER TABLE ONLY public.ai_claims FORCE ROW LEVEL SECURITY;


--
-- Name: ai_submissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_submissions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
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
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.ai_submissions FORCE ROW LEVEL SECURITY;


--
-- Name: ai_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_tasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    intake_id uuid,
    listing_id uuid,
    kind text NOT NULL,
    kind_version text NOT NULL,
    redacted_input jsonb,
    input_revision bigint NOT NULL,
    candidate_snapshot jsonb,
    output_schema_version text NOT NULL,
    current_claim_id uuid,
    claimed_runner_id uuid,
    claim_attempt_id uuid,
    claim_generation bigint DEFAULT 0 NOT NULL,
    claim_expires_at timestamp with time zone,
    claim_device_key_generation bigint,
    claim_recovery_epoch bigint,
    validated_proposal jsonb,
    confidence numeric,
    provider text,
    cli_version text,
    template_version text,
    rejection_code text,
    proposal_arrived_at timestamp with time zone,
    expires_at timestamp with time zone NOT NULL,
    applied_by uuid,
    applied_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    state_changed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    state text NOT NULL,
    CONSTRAINT ai_tasks_check CHECK ((num_nonnulls(intake_id, listing_id) = 1)),
    CONSTRAINT ai_tasks_check1 CHECK ((num_nonnulls(current_claim_id, claimed_runner_id, claim_attempt_id, claim_expires_at, claim_device_key_generation, claim_recovery_epoch) = ANY (ARRAY[0, 6]))),
    CONSTRAINT ai_tasks_check2 CHECK (((state <> '만료'::text) OR ((redacted_input IS NULL) AND (candidate_snapshot IS NULL) AND (validated_proposal IS NULL)))),
    CONSTRAINT ai_tasks_check3 CHECK (((state <> '대기'::text) OR (expires_at = (created_at + '7 days'::interval)))),
    CONSTRAINT ai_tasks_check4 CHECK (((state <> '제안도착'::text) OR ((proposal_arrived_at IS NOT NULL) AND (expires_at = (proposal_arrived_at + '7 days'::interval))))),
    CONSTRAINT ai_tasks_claim_device_key_generation_check CHECK ((claim_device_key_generation > 0)),
    CONSTRAINT ai_tasks_claim_generation_check CHECK ((claim_generation >= 0)),
    CONSTRAINT ai_tasks_claim_recovery_epoch_check CHECK ((claim_recovery_epoch > 0)),
    CONSTRAINT ai_tasks_confidence_check CHECK (((confidence >= (0)::numeric) AND (confidence <= (1)::numeric))),
    CONSTRAINT ai_tasks_input_revision_check CHECK ((input_revision >= 0)),
    CONSTRAINT ai_tasks_state_check CHECK ((state = ANY (ARRAY['대기'::text, '제안도착'::text, '반영됨'::text, '폐기됨'::text, '만료'::text]))),
    CONSTRAINT ai_tasks_version_check CHECK ((version >= 0))
);

ALTER TABLE ONLY public.ai_tasks FORCE ROW LEVEL SECURITY;


--
-- Name: asset_intakes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.asset_intakes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    intake_id uuid NOT NULL
);

ALTER TABLE ONLY public.asset_intakes FORCE ROW LEVEL SECURITY;


--
-- Name: asset_order_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.asset_order_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.asset_order_items FORCE ROW LEVEL SECURITY;


--
-- Name: auth_consent_head; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auth_consent_head (
    singleton boolean DEFAULT true NOT NULL,
    current_snapshot_id uuid NOT NULL,
    activated_at timestamp with time zone NOT NULL,
    CONSTRAINT auth_consent_head_singleton_check CHECK (singleton)
);

ALTER TABLE ONLY public.auth_consent_head FORCE ROW LEVEL SECURITY;


--
-- Name: auth_local_test_gate; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auth_local_test_gate (
    singleton boolean DEFAULT true NOT NULL,
    database_name name NOT NULL,
    database_oid oid NOT NULL,
    registered_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    registered_by name DEFAULT SESSION_USER NOT NULL,
    gate_revision text DEFAULT 'LOCAL-TEST-1'::text NOT NULL,
    CONSTRAINT auth_local_test_gate_database_name_check CHECK (((database_name)::text ~ '^sellerorder_verify[a-z_]*$'::text)),
    CONSTRAINT auth_local_test_gate_gate_revision_check CHECK ((gate_revision = 'LOCAL-TEST-1'::text)),
    CONSTRAINT auth_local_test_gate_singleton_check CHECK (singleton)
);

ALTER TABLE ONLY public.auth_local_test_gate FORCE ROW LEVEL SECURITY;


--
-- Name: batch_handoff_downloads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batch_handoff_downloads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    file_id uuid NOT NULL,
    downloaded_by uuid NOT NULL,
    downloaded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.batch_handoff_downloads FORCE ROW LEVEL SECURITY;


--
-- Name: batch_handoff_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batch_handoff_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    file_no integer NOT NULL,
    prior_file_id uuid,
    asset_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    superseded_at timestamp with time zone,
    superseded_event_id uuid,
    CONSTRAINT batch_handoff_files_file_no_check CHECK ((file_no >= 1)),
    CONSTRAINT handoff_file_first CHECK (((file_no = 1) = (prior_file_id IS NULL))),
    CONSTRAINT handoff_file_superseded_pair CHECK ((num_nonnulls(superseded_at, superseded_event_id) = ANY (ARRAY[0, 2])))
);

ALTER TABLE ONLY public.batch_handoff_files FORCE ROW LEVEL SECURITY;


--
-- Name: batch_preview_assets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batch_preview_assets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    batch_revision bigint NOT NULL,
    asset_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    template_snapshot_id uuid,
    CONSTRAINT batch_preview_assets_batch_revision_check CHECK (((batch_revision >= 0) AND (batch_revision <= '9007199254740991'::bigint)))
);

ALTER TABLE ONLY public.batch_preview_assets FORCE ROW LEVEL SECURITY;


--
-- Name: batch_template_line_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batch_template_line_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    line_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    sale_option_id uuid,
    option_revision bigint,
    supplier_item_name_text text,
    order_quantity_text text NOT NULL,
    unit_quantity_text text,
    CONSTRAINT batch_template_line_snapshots_order_quantity_text_check CHECK ((order_quantity_text ~ '^[1-9][0-9]*$'::text)),
    CONSTRAINT batch_template_line_snapshots_unit_quantity_text_check CHECK ((unit_quantity_text ~ '^[1-9][0-9]*$'::text))
);

ALTER TABLE ONLY public.batch_template_line_snapshots FORCE ROW LEVEL SECURITY;


--
-- Name: batch_template_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batch_template_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    supplier_id uuid NOT NULL,
    batch_revision bigint NOT NULL,
    template_version_id uuid,
    template_revision bigint,
    rule_format_version integer,
    batch_date date NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    generation_transaction_id xid8 DEFAULT pg_current_xact_id() NOT NULL,
    CONSTRAINT batch_template_snapshots_batch_date_check CHECK (isfinite(batch_date)),
    CONSTRAINT batch_template_snapshots_batch_revision_check CHECK (((batch_revision >= 0) AND (batch_revision <= '9007199254740991'::bigint))),
    CONSTRAINT batch_template_snapshots_check CHECK ((num_nonnulls(template_version_id, template_revision, rule_format_version) = ANY (ARRAY[0, 3])))
);

ALTER TABLE ONLY public.batch_template_snapshots FORCE ROW LEVEL SECURITY;


--
-- Name: browser_budget_windows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.browser_budget_windows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    scope_id uuid NOT NULL,
    window_started_at timestamp with time zone NOT NULL,
    window_ends_at timestamp with time zone NOT NULL,
    page_count bigint NOT NULL,
    minute_count bigint NOT NULL,
    hour_count bigint NOT NULL,
    blocked_until timestamp with time zone,
    signal_count bigint NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT browser_budget_windows_check CHECK ((window_started_at < window_ends_at)),
    CONSTRAINT browser_budget_windows_hour_count_check CHECK ((hour_count >= 0)),
    CONSTRAINT browser_budget_windows_minute_count_check CHECK ((minute_count >= 0)),
    CONSTRAINT browser_budget_windows_page_count_check CHECK ((page_count >= 0)),
    CONSTRAINT browser_budget_windows_signal_count_check CHECK ((signal_count >= 0))
);

ALTER TABLE ONLY public.browser_budget_windows FORCE ROW LEVEL SECURITY;


--
-- Name: channel_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.channel_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    sales_source_id uuid NOT NULL,
    provider text NOT NULL,
    external_account_id text NOT NULL,
    credential_ref uuid,
    credential_generation bigint NOT NULL,
    expires_at timestamp with time zone,
    last_success_at timestamp with time zone,
    next_collect_at timestamp with time zone,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    state_changed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    state text NOT NULL,
    mutation_revision bigint DEFAULT 0 NOT NULL,
    CONSTRAINT channel_connections_credential_generation_check CHECK ((credential_generation > 0)),
    CONSTRAINT channel_connections_mutation_revision_check CHECK (((mutation_revision >= 0) AND (mutation_revision <= '9007199254740991'::bigint))),
    CONSTRAINT channel_connections_provider_check CHECK ((provider = 'toss'::text)),
    CONSTRAINT channel_connections_state_check CHECK ((state = ANY (ARRAY['미연결'::text, '확인중'::text, '연결됨'::text, '만료임박'::text, '재인증필요'::text, '연결실패'::text, '해제됨'::text]))),
    CONSTRAINT channel_connections_version_check CHECK ((version >= 0))
);

ALTER TABLE ONLY public.channel_connections FORCE ROW LEVEL SECURITY;


--
-- Name: claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.claims (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    sales_source_id uuid NOT NULL,
    connection_id uuid,
    external_claim_group_id text,
    external_claim_key text NOT NULL,
    origin text NOT NULL,
    kind text NOT NULL,
    external_status_raw text NOT NULL,
    external_created_at timestamp with time zone,
    observed_at timestamp with time zone NOT NULL,
    cancel_state text,
    return_state text,
    deadline_at timestamp with time zone,
    supplier_reply_due_at timestamp with time zone,
    closed_at timestamp with time zone,
    replacement_run_id uuid,
    original_item_ref text,
    version bigint DEFAULT 0 NOT NULL,
    state_changed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    claim_round integer DEFAULT 1 NOT NULL,
    deadline_date_only boolean,
    CONSTRAINT claim_deadline_precision CHECK (((deadline_date_only IS NULL) OR ((isfinite(deadline_at) AND
CASE
    WHEN deadline_date_only THEN (((deadline_at AT TIME ZONE 'Asia/Seoul'::text))::time without time zone = '23:59:59.999'::time without time zone)
    ELSE (date_trunc('second'::text, (deadline_at AT TIME ZONE 'Asia/Seoul'::text)) = (deadline_at AT TIME ZONE 'Asia/Seoul'::text))
END) IS TRUE))),
    CONSTRAINT claims_cancel_state_check CHECK (((cancel_state IS NULL) OR (cancel_state = ANY (ARRAY['감지됨'::text, '판매자전달대기'::text, '출고확인중'::text, '판매자확인필요'::text, '판매처처리가능'::text, '출고됨'::text, '취소완료'::text, '취소거부됨'::text, '고객철회됨'::text, '출고후취소확인'::text])))),
    CONSTRAINT claims_check CHECK ((((kind = 'cancel'::text) AND (cancel_state IS NOT NULL) AND (return_state IS NULL)) OR ((kind = ANY (ARRAY['return'::text, 'exchange'::text])) AND (return_state IS NOT NULL) AND (cancel_state IS NULL)))),
    CONSTRAINT claims_kind_check CHECK ((kind = ANY (ARRAY['cancel'::text, 'return'::text, 'exchange'::text]))),
    CONSTRAINT claims_return_state_check CHECK (((return_state IS NULL) OR (return_state = ANY (ARRAY['접수감지'::text, '판매자회수안내대기'::text, '회수진행'::text, '검수대기'::text, '판매처처리대기'::text, '재발송대기'::text, '처리완료'::text, '거부완료'::text, '고객철회됨'::text])))),
    CONSTRAINT claims_round CHECK (((claim_round = 1) OR ((claim_round > 1) AND (kind = 'cancel'::text)))),
    CONSTRAINT claims_version_check CHECK ((version >= 0))
);

ALTER TABLE ONLY public.claims FORCE ROW LEVEL SECURITY;


--
-- Name: collection_checkpoints; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.collection_checkpoints (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    scope_id uuid NOT NULL,
    operation_kind text NOT NULL,
    last_complete_until timestamp with time zone,
    page_cursor text,
    window_from timestamp with time zone,
    window_to timestamp with time zone,
    last_success_at timestamp with time zone,
    last_observed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.collection_checkpoints FORCE ROW LEVEL SECURITY;


--
-- Name: command_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.command_receipts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    actor_type text NOT NULL,
    actor_id uuid NOT NULL,
    operation_kind text NOT NULL,
    idempotency_key uuid NOT NULL,
    request_digest text NOT NULL,
    status text NOT NULL,
    response_ref jsonb,
    received_at timestamp with time zone NOT NULL,
    completed_at timestamp with time zone,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    submission_transaction_id xid8,
    CONSTRAINT command_receipts_actor_type_check CHECK ((actor_type = ANY (ARRAY['owner'::text, 'portal_grant'::text, 'runner_device'::text, 'public_form'::text])))
);

ALTER TABLE ONLY public.command_receipts FORCE ROW LEVEL SECURITY;


--
-- Name: connection_collection_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.connection_collection_settings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    connection_id uuid NOT NULL,
    optional_collection_enabled boolean DEFAULT false NOT NULL,
    optional_collection_minutes bigint,
    CONSTRAINT connection_collection_setting_optional_collection_minutes_check CHECK (((optional_collection_minutes >= 15) AND (optional_collection_minutes <= '9007199254740991'::bigint))),
    CONSTRAINT connection_collection_settings_check CHECK (((NOT optional_collection_enabled) OR (optional_collection_minutes IS NOT NULL)))
);

ALTER TABLE ONLY public.connection_collection_settings FORCE ROW LEVEL SECURITY;


--
-- Name: connection_operations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.connection_operations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    connection_id uuid NOT NULL,
    operation_kind text NOT NULL,
    method text NOT NULL,
    execution_location text NOT NULL,
    auto_ack_enabled boolean NOT NULL,
    enabled boolean NOT NULL,
    config_version bigint NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT connection_operations_config_version_check CHECK ((config_version >= 0))
);

ALTER TABLE ONLY public.connection_operations FORCE ROW LEVEL SECURITY;


--
-- Name: credential_secrets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.credential_secrets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    connection_id uuid,
    supplier_connection_id uuid,
    generation bigint NOT NULL,
    ciphertext bytea NOT NULL,
    wrapped_dek bytea NOT NULL,
    kms_key_ref text NOT NULL,
    nonce bytea NOT NULL,
    algorithm_version text NOT NULL,
    rotated_at timestamp with time zone,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT credential_secrets_check CHECK ((num_nonnulls(connection_id, supplier_connection_id) = 1)),
    CONSTRAINT credential_secrets_generation_check CHECK ((generation > 0))
);

ALTER TABLE ONLY public.credential_secrets FORCE ROW LEVEL SECURITY;


--
-- Name: delivery_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.delivery_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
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
    confirmed_at timestamp with time zone,
    file_downloaded_at timestamp with time zone,
    failure_code text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    mark_event_id uuid,
    handoff_file_id uuid,
    CONSTRAINT delivery_attempts_check CHECK ((num_nonnulls(batch_id, claim_id) = 1)),
    CONSTRAINT delivery_mark_shape CHECK (
CASE
    WHEN (mark_event_id IS NULL) THEN (handoff_file_id IS NULL)
    ELSE ((confirmation_kind = 'seller_mark'::text) AND (channel = 'manual'::text) AND (num_nonnulls(confirmed_by, confirmed_at) = 2) AND (num_nonnulls(share_attempt_id, provider_event_id, failure_code) = 0) AND ((handoff_file_id IS NOT NULL) = (batch_id IS NOT NULL)))
END)
);

ALTER TABLE ONLY public.delivery_attempts FORCE ROW LEVEL SECURITY;


--
-- Name: desktop_push_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.desktop_push_subscriptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    user_id uuid NOT NULL,
    endpoint_hash text NOT NULL,
    encrypted_endpoint bytea,
    encrypted_p256dh bytea,
    encrypted_auth bytea,
    device_type text NOT NULL,
    consented_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    provider_invalidated_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT desktop_push_subscriptions_check CHECK ((((revoked_at IS NULL) AND (provider_invalidated_at IS NULL) AND (num_nonnulls(encrypted_endpoint, encrypted_p256dh, encrypted_auth) = 3)) OR (((revoked_at IS NOT NULL) OR (provider_invalidated_at IS NOT NULL)) AND (num_nonnulls(encrypted_endpoint, encrypted_p256dh, encrypted_auth) = 0)))),
    CONSTRAINT desktop_push_subscriptions_device_type_check CHECK ((device_type = 'pc'::text))
);

ALTER TABLE ONLY public.desktop_push_subscriptions FORCE ROW LEVEL SECURITY;


--
-- Name: exception_job_evidence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exception_job_evidence (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    exception_id uuid NOT NULL,
    job_id uuid NOT NULL,
    state_event_id uuid NOT NULL,
    role text NOT NULL,
    CONSTRAINT exception_job_evidence_role_check CHECK ((role = ANY (ARRAY['opening_skip'::text, 'resolving_success'::text])))
);

ALTER TABLE ONLY public.exception_job_evidence FORCE ROW LEVEL SECURITY;


--
-- Name: exception_targets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exception_targets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    exception_id uuid NOT NULL,
    order_item_id uuid,
    connection_id uuid,
    runner_id uuid,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT exception_targets_check CHECK ((num_nonnulls(order_item_id, connection_id, runner_id) = 1))
);

ALTER TABLE ONLY public.exception_targets FORCE ROW LEVEL SECURITY;


--
-- Name: exceptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exceptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    kind text NOT NULL,
    cause_domain text NOT NULL,
    cause_id uuid NOT NULL,
    category text NOT NULL,
    due_at timestamp with time zone,
    urgent_at timestamp with time zone,
    immediate_action boolean NOT NULL,
    assignee_id uuid,
    snoozed_until timestamp with time zone,
    resolved_at timestamp with time zone,
    validation_result jsonb,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    state_changed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    state text NOT NULL,
    read_operation_kind text,
    supplier_id uuid,
    CONSTRAINT collection_delayed_scope CHECK ((((kind = 'collection_delayed'::text) AND (read_operation_kind IS NOT NULL) AND (read_operation_kind = ANY (ARRAY['order.collect'::text, 'claim.read'::text, 'product.list'::text])) AND (cause_domain = 'connection'::text) AND (category = '연결·실행기'::text)) OR ((kind <> 'collection_delayed'::text) AND (read_operation_kind IS NULL)))),
    CONSTRAINT exceptions_check CHECK (((snoozed_until IS NULL) OR (snoozed_until < urgent_at))),
    CONSTRAINT exceptions_state_check CHECK ((state = ANY (ARRAY['열림'::text, '긴급'::text, '담당중'::text, '미룸'::text, '해결됨'::text, '자동해소됨'::text]))),
    CONSTRAINT exceptions_supplier_scope CHECK (((supplier_id IS NULL) OR (kind = 'template_required_missing'::text))),
    CONSTRAINT exceptions_version_check CHECK ((version >= 0))
);

ALTER TABLE ONLY public.exceptions FORCE ROW LEVEL SECURITY;


--
-- Name: execution_scopes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.execution_scopes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    connection_id uuid,
    supplier_connection_id uuid,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT execution_scopes_check CHECK ((num_nonnulls(connection_id, supplier_connection_id) = 1))
);

ALTER TABLE ONLY public.execution_scopes FORCE ROW LEVEL SECURITY;


--
-- Name: execution_windows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.execution_windows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    scope_id uuid NOT NULL,
    start_local time without time zone NOT NULL,
    end_local time without time zone NOT NULL,
    ends_next_day boolean NOT NULL,
    timezone text NOT NULL,
    revision bigint NOT NULL,
    effective_from timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT execution_windows_check CHECK ((start_local <> end_local)),
    CONSTRAINT execution_windows_check1 CHECK ((ends_next_day = (end_local < start_local))),
    CONSTRAINT execution_windows_revision_check CHECK ((revision >= 0)),
    CONSTRAINT execution_windows_timezone_check CHECK ((timezone = 'Asia/Seoul'::text))
);

ALTER TABLE ONLY public.execution_windows FORCE ROW LEVEL SECURITY;


--
-- Name: file_assets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.file_assets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    purpose text NOT NULL,
    object_key text,
    local_temp_ref text,
    contains_pii boolean NOT NULL,
    delete_due_at timestamp with time zone,
    deleted_at timestamp with time zone,
    content_hash text NOT NULL,
    inspection_state text NOT NULL,
    verified_media_type text,
    verified_byte_size bigint,
    checked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    retention_fixed_at timestamp with time zone,
    inspection_error_catalog_ref text,
    preview_object_key text,
    CONSTRAINT file_assets_check CHECK (((inspection_state <> '사용가능'::text) OR ((num_nonnulls(object_key, local_temp_ref) > 0) AND (verified_media_type IS NOT NULL) AND (verified_byte_size IS NOT NULL) AND (checked_at IS NOT NULL)))),
    CONSTRAINT file_assets_verified_byte_size_check CHECK ((verified_byte_size >= 0)),
    CONSTRAINT file_inspection_catalog CHECK ((inspection_error_catalog_ref = ANY (ARRAY['file-inspection-v1'::text, 'file-inspection-v2'::text]))),
    CONSTRAINT file_inspection_completed CHECK (((inspection_error_catalog_ref IS NULL) OR ((checked_at IS NOT NULL) AND (inspection_state = ANY (ARRAY['사용가능'::text, '거절됨'::text]))))),
    CONSTRAINT file_preview_key CHECK (((preview_object_key IS NULL) OR ((POSITION(((id)::text) IN (preview_object_key)) > 0) AND (preview_object_key = btrim(preview_object_key)) AND (octet_length(preview_object_key) <= 1024) AND (preview_object_key IS DISTINCT FROM object_key)))),
    CONSTRAINT file_preview_purpose CHECK (((preview_object_key IS NULL) OR (purpose = 'inspection_photo'::text))),
    CONSTRAINT file_preview_undeleted CHECK (((preview_object_key IS NULL) OR (deleted_at IS NULL))),
    CONSTRAINT file_retention_fixed_clock CHECK (((retention_fixed_at IS NULL) OR ((delete_due_at IS NOT NULL) AND (retention_fixed_at >= delete_due_at))))
);

ALTER TABLE ONLY public.file_assets FORCE ROW LEVEL SECURITY;


--
-- Name: file_inspection_errors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.file_inspection_errors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    "position" integer NOT NULL,
    code text NOT NULL,
    path text NOT NULL,
    CONSTRAINT file_inspection_error_code CHECK ((code = ANY (ARRAY['INSPECTION_CONTENT_TYPE_UNSUPPORTED'::text, 'INSPECTION_UNREADABLE'::text, 'INSPECTION_EXPANDED_LIMIT'::text, 'INSPECTION_MACRO'::text, 'INSPECTION_FORMULA'::text, 'INSPECTION_UNSAFE'::text, 'INSPECTION_IMAGE_METADATA'::text, 'INSPECTION_MORE_ERRORS'::text, 'INSPECTION_IMAGE_TOO_LARGE'::text]))),
    CONSTRAINT file_inspection_error_path CHECK (((char_length(path) <= 200) AND (path ~ '^/file(/sheets/[1-9][0-9]*/rows/[1-9][0-9]*(/columns/[1-9][0-9]*)?)?$'::text))),
    CONSTRAINT file_inspection_errors_position_check CHECK ((("position" >= 1) AND ("position" <= 100))),
    CONSTRAINT file_inspection_image_too_large CHECK (((code <> 'INSPECTION_IMAGE_TOO_LARGE'::text) OR (path = '/file'::text))),
    CONSTRAINT file_inspection_more_errors CHECK (((code <> 'INSPECTION_MORE_ERRORS'::text) OR (("position" = 100) AND (path = '/file'::text))))
);

ALTER TABLE ONLY public.file_inspection_errors FORCE ROW LEVEL SECURITY;


--
-- Name: human_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.human_checks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    job_id uuid NOT NULL,
    attempt_id uuid NOT NULL,
    lease_id uuid NOT NULL,
    runner_device_id uuid NOT NULL,
    scope_id uuid NOT NULL,
    lease_generation bigint NOT NULL,
    device_key_generation bigint NOT NULL,
    recovery_epoch bigint NOT NULL,
    gate text NOT NULL,
    state text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    evidence_asset_id uuid,
    requested_at timestamp with time zone NOT NULL,
    resume_requested_at timestamp with time zone,
    rechecked_at timestamp with time zone,
    resolved_at timestamp with time zone,
    failure_code text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT human_checks_check CHECK ((requested_at < expires_at)),
    CONSTRAINT human_checks_check1 CHECK (((state <> 'resolved'::text) OR ((rechecked_at IS NOT NULL) AND (resolved_at IS NOT NULL)))),
    CONSTRAINT human_checks_device_key_generation_check CHECK ((device_key_generation > 0)),
    CONSTRAINT human_checks_gate_check CHECK ((gate = ANY (ARRAY['captcha'::text, 'authentication'::text, 'login'::text, 'unexpected_screen'::text]))),
    CONSTRAINT human_checks_lease_generation_check CHECK ((lease_generation > 0)),
    CONSTRAINT human_checks_recovery_epoch_check CHECK ((recovery_epoch > 0)),
    CONSTRAINT human_checks_state_check CHECK ((state = ANY (ARRAY['waiting'::text, 'resume_requested'::text, 'rechecking'::text, 'resolved'::text, 'failed'::text])))
);

ALTER TABLE ONLY public.human_checks FORCE ROW LEVEL SECURITY;


--
-- Name: image_assets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.image_assets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    thumbnail_object_key text,
    original_url text NOT NULL,
    source_listing_id uuid,
    fetched_at timestamp with time zone,
    content_hash text,
    status text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.image_assets FORCE ROW LEVEL SECURITY;


--
-- Name: intake_batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.intake_batches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    file_hash text NOT NULL,
    form_version text NOT NULL,
    original_asset_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.intake_batches FORCE ROW LEVEL SECURITY;


--
-- Name: intake_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.intake_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    intake_id uuid NOT NULL,
    batch_id uuid,
    source_row_number integer,
    row_number integer NOT NULL,
    sale_option_id uuid,
    quantity integer,
    encrypted_recipient bytea,
    field_errors jsonb NOT NULL,
    field_confidence jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    order_form_id uuid,
    source_form_line_id uuid,
    form_display_price_krw bigint,
    submission_transaction_id xid8,
    CONSTRAINT intake_form_line_shape CHECK ((((order_form_id IS NULL) AND (source_form_line_id IS NULL) AND (form_display_price_krw IS NULL) AND (submission_transaction_id IS NULL)) OR ((order_form_id IS NOT NULL) AND (source_form_line_id IS NOT NULL) AND (sale_option_id IS NOT NULL) AND (quantity IS NOT NULL) AND (quantity > 0) AND (submission_transaction_id IS NOT NULL) AND ((form_display_price_krw IS NULL) OR (form_display_price_krw >= 0))))),
    CONSTRAINT intake_lines_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT intake_lines_row_number_check CHECK ((row_number > 0)),
    CONSTRAINT intake_lines_source_row_number_check CHECK ((source_row_number > 0))
);

ALTER TABLE ONLY public.intake_lines FORCE ROW LEVEL SECURITY;


--
-- Name: intakes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.intakes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    sales_source_id uuid NOT NULL,
    order_form_id uuid,
    submission_receipt_id uuid,
    intake_method text NOT NULL,
    received_at timestamp with time zone NOT NULL,
    seller_confirmed_at timestamp with time zone,
    payment_confirmed_at timestamp with time zone,
    payment_due_at timestamp with time zone,
    discard_reason text,
    encrypted_original_text bytea,
    original_asset_id uuid,
    registered_order_id uuid,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    state_changed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    state text NOT NULL,
    auto_discard_due_at timestamp with time zone GENERATED ALWAYS AS (public.so_retention_hours(created_at, 168)) STORED NOT NULL,
    discarded_at timestamp with time zone,
    discard_event_id uuid,
    pii_purge_due_at timestamp with time zone,
    pii_purged_at timestamp with time zone,
    retention_base_at timestamp with time zone,
    record_purge_due_at timestamp with time zone,
    retention_policy_revision text DEFAULT public.so_retention_policy() NOT NULL,
    submission_transaction_id xid8,
    CONSTRAINT intakes_check CHECK (((intake_method <> 'form'::text) OR ((order_form_id IS NOT NULL) AND (submission_receipt_id IS NOT NULL)))),
    CONSTRAINT intakes_check1 CHECK (((state <> '등록됨'::text) OR ((registered_order_id IS NOT NULL) AND (seller_confirmed_at IS NOT NULL) AND (payment_confirmed_at IS NOT NULL)))),
    CONSTRAINT intakes_intake_method_check CHECK ((intake_method = ANY (ARRAY['direct'::text, 'excel'::text, 'form'::text, 'paste'::text]))),
    CONSTRAINT intakes_state_check CHECK ((state = ANY (ARRAY['접수됨'::text, '확인필요'::text, '결제대기'::text, '등록됨'::text, '폐기됨'::text]))),
    CONSTRAINT intakes_version_check CHECK ((version >= 0)),
    CONSTRAINT retention_intake_clock CHECK (((retention_policy_revision = public.so_retention_policy()) AND (((state = '폐기됨'::text) AND (num_nonnulls(discarded_at, discard_event_id, pii_purge_due_at, retention_base_at, record_purge_due_at) = 5) AND (pii_purge_due_at = public.so_retention_hours(discarded_at, 720)) AND (retention_base_at = pii_purge_due_at) AND (record_purge_due_at = public.so_retention_five_years(retention_base_at)) AND (registered_order_id IS NULL)) OR ((state <> '폐기됨'::text) AND (num_nonnulls(discarded_at, discard_event_id) = 0))) AND ((pii_purged_at IS NULL) OR (encrypted_original_text IS NULL))))
);

ALTER TABLE ONLY public.intakes FORCE ROW LEVEL SECURITY;


--
-- Name: job_attempt_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.job_attempt_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    attempt_id uuid NOT NULL,
    event_kind text NOT NULL,
    progress_sequence bigint,
    request_digest text,
    occurred_at timestamp with time zone NOT NULL,
    result_code text,
    masked_evidence_asset_id uuid,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    stage text,
    completed_items integer,
    total_items integer,
    CONSTRAINT job_attempt_events_completed_items_check CHECK ((completed_items >= 0)),
    CONSTRAINT job_attempt_events_progress_sequence_check CHECK ((progress_sequence >= 1)),
    CONSTRAINT job_attempt_events_total_items_check CHECK ((total_items >= 0))
);

ALTER TABLE ONLY public.job_attempt_events FORCE ROW LEVEL SECURITY;


--
-- Name: job_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.job_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    job_id uuid NOT NULL,
    sequence bigint NOT NULL,
    lease_id uuid NOT NULL,
    runner_device_id uuid,
    lease_generation bigint NOT NULL,
    device_key_generation bigint,
    recovery_epoch bigint NOT NULL,
    not_after timestamp with time zone NOT NULL,
    started_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    input_revision bigint,
    CONSTRAINT job_attempts_check CHECK (((runner_device_id IS NULL) = (device_key_generation IS NULL))),
    CONSTRAINT job_attempts_check1 CHECK ((started_at < not_after)),
    CONSTRAINT job_attempts_device_key_generation_check CHECK ((device_key_generation > 0)),
    CONSTRAINT job_attempts_lease_generation_check CHECK ((lease_generation > 0)),
    CONSTRAINT job_attempts_recovery_epoch_check CHECK ((recovery_epoch > 0)),
    CONSTRAINT job_attempts_sequence_check CHECK ((sequence > 0))
);

ALTER TABLE ONLY public.job_attempts FORCE ROW LEVEL SECURITY;


--
-- Name: job_input_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.job_input_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    job_id uuid NOT NULL,
    input_revision bigint NOT NULL,
    kind text NOT NULL,
    policy_revision text NOT NULL,
    initial_scheduled_at timestamp with time zone NOT NULL,
    read_deadline_at timestamp with time zone,
    enqueue_cause text NOT NULL,
    query_start timestamp with time zone,
    query_end timestamp with time zone,
    status_policy_revision text,
    query_scope text,
    full_scan boolean,
    batch_id uuid,
    batch_revision bigint,
    template_file_id uuid,
    template_revision bigint,
    frozen_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    enqueue_transaction_id xid8 DEFAULT pg_current_xact_id() NOT NULL,
    template_snapshot_id uuid,
    CONSTRAINT job_input_snapshots_batch_revision_check CHECK (((batch_revision >= 0) AND (batch_revision <= '9007199254740991'::bigint))),
    CONSTRAINT job_input_snapshots_check CHECK (((query_start IS NULL) = (query_end IS NULL))),
    CONSTRAINT job_input_snapshots_check1 CHECK ((query_start < query_end)),
    CONSTRAINT job_input_snapshots_check10 CHECK (((kind = 'supplier.upload'::text) OR (num_nonnulls(template_file_id, template_revision, frozen_at) = 0))),
    CONSTRAINT job_input_snapshots_check2 CHECK (((read_deadline_at IS NULL) OR (read_deadline_at > initial_scheduled_at))),
    CONSTRAINT job_input_snapshots_check3 CHECK (((kind = ANY (ARRAY['order.collect'::text, 'claim.read'::text])) = (query_start IS NOT NULL))),
    CONSTRAINT job_input_snapshots_check4 CHECK (((kind = 'order.collect'::text) = (status_policy_revision IS NOT NULL))),
    CONSTRAINT job_input_snapshots_check5 CHECK (((kind = 'claim.read'::text) = (query_scope IS NOT NULL))),
    CONSTRAINT job_input_snapshots_check6 CHECK (((kind = 'product.list'::text) = (full_scan IS NOT NULL))),
    CONSTRAINT job_input_snapshots_check7 CHECK (((kind = ANY (ARRAY['supplier.upload'::text, 'supplier.tracking'::text])) = ((batch_id IS NOT NULL) AND (batch_revision IS NOT NULL)))),
    CONSTRAINT job_input_snapshots_check8 CHECK (((kind = 'supplier.upload'::text) = ((template_file_id IS NOT NULL) AND (template_revision IS NOT NULL) AND (frozen_at IS NOT NULL)))),
    CONSTRAINT job_input_snapshots_check9 CHECK (((kind = ANY (ARRAY['supplier.upload'::text, 'supplier.tracking'::text])) OR (num_nonnulls(batch_id, batch_revision) = 0))),
    CONSTRAINT job_input_snapshots_enqueue_cause_check CHECK ((enqueue_cause = ANY (ARRAY['scheduled'::text, 'accountWindow'::text, 'selectedItems'::text]))),
    CONSTRAINT job_input_snapshots_input_revision_check CHECK (((input_revision >= 0) AND (input_revision <= '9007199254740991'::bigint))),
    CONSTRAINT job_input_snapshots_kind_check CHECK ((kind = ANY (ARRAY['order.collect'::text, 'order.ack'::text, 'shipment.write'::text, 'shipment.update'::text, 'claim.read'::text, 'product.list'::text, 'supplier.upload'::text, 'supplier.tracking'::text]))),
    CONSTRAINT job_input_snapshots_query_scope_check CHECK ((query_scope = ANY (ARRAY['accountWindow'::text, 'selectedItems'::text]))),
    CONSTRAINT job_input_snapshots_template_revision_check CHECK (((template_revision >= 0) AND (template_revision <= '9007199254740991'::bigint))),
    CONSTRAINT upload_template_kind CHECK (((template_snapshot_id IS NULL) OR (kind = 'supplier.upload'::text)))
);

ALTER TABLE ONLY public.job_input_snapshots FORCE ROW LEVEL SECURITY;


--
-- Name: job_input_statuses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.job_input_statuses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    job_id uuid NOT NULL,
    input_revision bigint NOT NULL,
    "position" integer NOT NULL,
    status text NOT NULL,
    CONSTRAINT job_input_statuses_position_check CHECK ((("position" >= 1) AND ("position" <= 100))),
    CONSTRAINT job_input_statuses_status_check CHECK (((length(status) >= 1) AND (length(status) <= 100)))
);

ALTER TABLE ONLY public.job_input_statuses FORCE ROW LEVEL SECURITY;


--
-- Name: job_input_targets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.job_input_targets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    job_id uuid NOT NULL,
    input_revision bigint NOT NULL,
    order_item_id uuid NOT NULL,
    item_revision bigint NOT NULL,
    fulfillment_id uuid,
    shipment_id uuid,
    batch_id uuid,
    CONSTRAINT job_input_targets_check CHECK (((shipment_id IS NULL) OR (fulfillment_id IS NOT NULL))),
    CONSTRAINT job_input_targets_item_revision_check CHECK (((item_revision >= 0) AND (item_revision <= '9007199254740991'::bigint)))
);

ALTER TABLE ONLY public.job_input_targets FORCE ROW LEVEL SECURITY;


--
-- Name: job_target_observations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.job_target_observations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    job_id uuid NOT NULL,
    input_revision bigint NOT NULL,
    attempt_id uuid NOT NULL,
    target_id uuid NOT NULL,
    stage text NOT NULL,
    replay_key uuid NOT NULL,
    request_digest text NOT NULL,
    observed_at timestamp with time zone NOT NULL,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    external_state text,
    carrier_code text,
    tracking_number text,
    result text NOT NULL,
    evidence_asset_id uuid,
    CONSTRAINT job_target_observations_check CHECK (((carrier_code IS NULL) = (tracking_number IS NULL))),
    CONSTRAINT job_target_observations_result_check CHECK ((result = ANY (ARRAY['applied'::text, 'not_applied'::text, 'unknown'::text]))),
    CONSTRAINT job_target_observations_stage_check CHECK ((stage = ANY (ARRAY['preflight'::text, 'result'::text, 'reconcile'::text])))
);

ALTER TABLE ONLY public.job_target_observations FORCE ROW LEVEL SECURITY;


--
-- Name: job_targets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.job_targets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    job_id uuid NOT NULL,
    order_item_id uuid,
    batch_id uuid,
    claim_id uuid,
    target_revision bigint NOT NULL,
    result jsonb,
    observed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT job_targets_check CHECK ((num_nonnulls(order_item_id, batch_id, claim_id) = 1)),
    CONSTRAINT job_targets_target_revision_check CHECK ((target_revision >= 0))
);

ALTER TABLE ONLY public.job_targets FORCE ROW LEVEL SECURITY;


--
-- Name: job_write_permits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.job_write_permits (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    job_id uuid NOT NULL,
    attempt_id uuid NOT NULL,
    lease_id uuid NOT NULL,
    lease_generation bigint NOT NULL,
    runner_device_id uuid,
    device_key_generation bigint,
    recovery_epoch bigint NOT NULL,
    receipt_id uuid NOT NULL,
    guard_revision bigint NOT NULL,
    shipment_revision bigint,
    pre_observation_refs jsonb NOT NULL,
    write_started_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    not_after timestamp with time zone NOT NULL,
    confirmation_until timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT job_write_permits_check CHECK (((write_started_at < expires_at) AND (expires_at <= not_after))),
    CONSTRAINT job_write_permits_check1 CHECK ((confirmation_until = (not_after + '00:05:00'::interval))),
    CONSTRAINT job_write_permits_check2 CHECK (((runner_device_id IS NULL) = (device_key_generation IS NULL))),
    CONSTRAINT job_write_permits_device_key_generation_check CHECK ((device_key_generation > 0)),
    CONSTRAINT job_write_permits_guard_revision_check CHECK ((guard_revision >= 0)),
    CONSTRAINT job_write_permits_lease_generation_check CHECK ((lease_generation > 0)),
    CONSTRAINT job_write_permits_recovery_epoch_check CHECK ((recovery_epoch > 0)),
    CONSTRAINT job_write_permits_shipment_revision_check CHECK ((shipment_revision > 0))
);

ALTER TABLE ONLY public.job_write_permits FORCE ROW LEVEL SECURITY;


--
-- Name: jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    kind text NOT NULL,
    read_write text NOT NULL,
    method text NOT NULL,
    execution_location text NOT NULL,
    connection_id uuid,
    supplier_connection_id uuid,
    runner_id uuid,
    scheduled_at timestamp with time zone NOT NULL,
    available_at timestamp with time zone NOT NULL,
    deadline_at timestamp with time zone,
    not_after timestamp with time zone,
    recovery_epoch bigint,
    idempotency_key text NOT NULL,
    policy_revision text NOT NULL,
    lease_owner uuid,
    lease_generation bigint DEFAULT 0 NOT NULL,
    lease_expires_at timestamp with time zone,
    attempt_count integer DEFAULT 0 NOT NULL,
    confirmed_absent_retry_count integer DEFAULT 0 NOT NULL,
    procedure_version text,
    finished_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    state_changed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    state text NOT NULL,
    enqueue_transaction_id xid8,
    input_revision bigint,
    CONSTRAINT g09_kind_access CHECK ((((kind = ANY (ARRAY['order.collect'::text, 'claim.read'::text, 'product.list'::text, 'supplier.tracking'::text])) AND (read_write = 'read'::text)) OR ((kind = ANY (ARRAY['order.ack'::text, 'shipment.write'::text, 'shipment.update'::text, 'supplier.upload'::text])) AND (read_write = 'write'::text)) OR (kind <> ALL (ARRAY['order.collect'::text, 'claim.read'::text, 'product.list'::text, 'supplier.tracking'::text, 'order.ack'::text, 'shipment.write'::text, 'shipment.update'::text, 'supplier.upload'::text])))),
    CONSTRAINT jobs_attempt_count_check CHECK ((attempt_count >= 0)),
    CONSTRAINT jobs_check CHECK ((num_nonnulls(connection_id, supplier_connection_id) <= 1)),
    CONSTRAINT jobs_check1 CHECK (((not_after IS NULL) = (recovery_epoch IS NULL))),
    CONSTRAINT jobs_confirmed_absent_retry_count_check CHECK (((confirmed_absent_retry_count >= 0) AND (confirmed_absent_retry_count <= 1))),
    CONSTRAINT jobs_input_revision_check CHECK (((input_revision >= 0) AND (input_revision <= '9007199254740991'::bigint))),
    CONSTRAINT jobs_lease_generation_check CHECK ((lease_generation >= 0)),
    CONSTRAINT jobs_read_write_check CHECK ((read_write = ANY (ARRAY['read'::text, 'write'::text]))),
    CONSTRAINT jobs_recovery_epoch_check CHECK ((recovery_epoch > 0)),
    CONSTRAINT jobs_state_check CHECK ((state = ANY (ARRAY['예약됨'::text, '에이전트대기'::text, '실행중'::text, '재시도대기'::text, '사람확인대기'::text, '결과확인필요'::text, '성공'::text, '부분성공'::text, '실패'::text, '건너뜀'::text]))),
    CONSTRAINT jobs_version_check CHECK ((version >= 0))
);

ALTER TABLE ONLY public.jobs FORCE ROW LEVEL SECURITY;


--
-- Name: kakao_unlink_inbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kakao_unlink_inbox (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider_app_ref text NOT NULL,
    user_id uuid NOT NULL,
    observed_connection_id uuid,
    observed_generation bigint NOT NULL,
    referrer_type text NOT NULL,
    first_received_at timestamp with time zone NOT NULL,
    last_received_at timestamp with time zone NOT NULL,
    duplicate_count bigint DEFAULT 0 NOT NULL,
    assignment_state text DEFAULT 'ambiguous'::text NOT NULL,
    assigned_connection_id uuid,
    closure_request_id uuid,
    processed_at timestamp with time zone,
    last_error_code text,
    next_retry_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    association_evidence_ref text,
    verified_at timestamp with time zone,
    verification_revision text,
    CONSTRAINT kakao_unlink_inbox_assignment_state_check CHECK ((assignment_state = ANY (ARRAY['assigned'::text, 'ambiguous'::text, 'ignored'::text]))),
    CONSTRAINT kakao_unlink_inbox_check CHECK (((observed_generation = 0) = (observed_connection_id IS NULL))),
    CONSTRAINT kakao_unlink_inbox_check1 CHECK (((assignment_state <> 'assigned'::text) OR ((assigned_connection_id IS NOT NULL) AND (closure_request_id IS NOT NULL)))),
    CONSTRAINT kakao_unlink_inbox_check2 CHECK (((assignment_state <> 'assigned'::text) OR ((association_evidence_ref IS NOT NULL) AND (length(association_evidence_ref) > 0) AND (verified_at IS NOT NULL) AND (verification_revision IS NOT NULL)))),
    CONSTRAINT kakao_unlink_inbox_duplicate_count_check CHECK ((duplicate_count >= 0)),
    CONSTRAINT kakao_unlink_inbox_observed_generation_check CHECK ((observed_generation >= 0)),
    CONSTRAINT kakao_unlink_inbox_referrer_type_check CHECK ((referrer_type = ANY (ARRAY['ACCOUNT_DELETE'::text, 'FORCED_ACCOUNT_DELETE'::text, 'INCOMPLETE_SIGN_UP'::text, 'UNLINK_FROM_APPS'::text, 'UNLINK_FROM_ADMIN'::text]))),
    CONSTRAINT kakao_unlink_inbox_verification_revision_check CHECK ((verification_revision = 'synthetic_fixture_v1'::text))
);

ALTER TABLE ONLY public.kakao_unlink_inbox FORCE ROW LEVEL SECURITY;


--
-- Name: local_identity_verifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.local_identity_verifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    provider_app_ref text NOT NULL,
    auth_subject text NOT NULL,
    connection_id uuid NOT NULL,
    connection_generation bigint NOT NULL,
    verified_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone NOT NULL,
    transaction_id xid8 NOT NULL,
    result_session_id uuid NOT NULL,
    verification_revision text NOT NULL,
    CONSTRAINT local_identity_verifications_check CHECK ((auth_subject = ('local-test:auth-1:'::text || (user_id)::text))),
    CONSTRAINT local_identity_verifications_check1 CHECK (((verified_at = consumed_at) AND isfinite(verified_at))),
    CONSTRAINT local_identity_verifications_provider_app_ref_check CHECK ((provider_app_ref = 'local-test:auth-1'::text)),
    CONSTRAINT local_identity_verifications_verification_revision_check CHECK ((verification_revision = 'LOCAL-TEST-1'::text))
);

ALTER TABLE ONLY public.local_identity_verifications FORCE ROW LEVEL SECURITY;


--
-- Name: mapping_proposals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mapping_proposals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    listing_id uuid NOT NULL,
    candidate_option_id uuid NOT NULL,
    input_revision bigint NOT NULL,
    status text NOT NULL,
    origin text NOT NULL,
    confidence numeric,
    rejected_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT mapping_proposals_confidence_check CHECK (((confidence >= (0)::numeric) AND (confidence <= (1)::numeric))),
    CONSTRAINT mapping_proposals_input_revision_check CHECK ((input_revision >= 0))
);

ALTER TABLE ONLY public.mapping_proposals FORCE ROW LEVEL SECURITY;


--
-- Name: mapping_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mapping_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    listing_id uuid NOT NULL,
    sales_source_id uuid NOT NULL,
    external_product_id text NOT NULL COLLATE pg_catalog."C",
    option_text_exact text NOT NULL COLLATE pg_catalog."C",
    sale_option_id uuid NOT NULL,
    quantity_multiplier integer NOT NULL,
    revision bigint NOT NULL,
    approved_by uuid NOT NULL,
    approved_at timestamp with time zone NOT NULL,
    retired_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT mapping_rules_quantity_multiplier_check CHECK ((quantity_multiplier > 0)),
    CONSTRAINT mapping_rules_revision_check CHECK ((revision > 0))
);

ALTER TABLE ONLY public.mapping_rules FORCE ROW LEVEL SECURITY;


--
-- Name: notification_deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_deliveries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    notification_id uuid NOT NULL,
    channel text NOT NULL,
    subscription_id uuid,
    runner_device_id uuid,
    client_event_id uuid NOT NULL,
    delivered_at timestamp with time zone,
    failure_code text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT notification_deliveries_check CHECK ((num_nonnulls(subscription_id, runner_device_id) <= 1))
);

ALTER TABLE ONLY public.notification_deliveries FORCE ROW LEVEL SECURITY;


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    event_id uuid NOT NULL,
    recipient_user_id uuid NOT NULL,
    kind text NOT NULL,
    product_id uuid,
    order_item_id uuid,
    exception_id uuid,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.notifications FORCE ROW LEVEL SECURITY;


--
-- Name: oidc_login_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oidc_login_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider_app_ref text NOT NULL,
    state_hash text NOT NULL,
    nonce_hash text NOT NULL,
    login_cookie_hash text NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    state text NOT NULL,
    verified_user_id uuid,
    result_session_id uuid,
    failure_code text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT oidc_login_transactions_check CHECK ((issued_at < expires_at)),
    CONSTRAINT oidc_login_transactions_check1 CHECK (((state = 'pending'::text) OR (consumed_at IS NOT NULL))),
    CONSTRAINT oidc_login_transactions_check2 CHECK (((state <> 'completed'::text) OR ((verified_user_id IS NOT NULL) AND (result_session_id IS NOT NULL)))),
    CONSTRAINT oidc_login_transactions_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'exchanging'::text, 'completed'::text, 'failed'::text])))
);

ALTER TABLE ONLY public.oidc_login_transactions FORCE ROW LEVEL SECURITY;


--
-- Name: option_components; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.option_components (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    sale_option_id uuid NOT NULL,
    sku_id uuid NOT NULL,
    units integer NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT option_components_units_check CHECK ((units > 0))
);

ALTER TABLE ONLY public.option_components FORCE ROW LEVEL SECURITY;


--
-- Name: option_cost_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.option_cost_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    sale_option_id uuid NOT NULL,
    amount_krw bigint,
    recorded_at timestamp with time zone NOT NULL,
    effective_from timestamp with time zone,
    initial_backfill boolean NOT NULL,
    approved_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    value_state text DEFAULT 'value'::text NOT NULL,
    cost_contract_revision text,
    CONSTRAINT cost_contract_shape CHECK ((((cost_contract_revision IS NULL) AND (value_state = 'value'::text)) OR ((cost_contract_revision IS NOT NULL) AND (cost_contract_revision = 'SUPPLY-COST-1'::text) AND isfinite(recorded_at) AND ((effective_from IS NULL) OR isfinite(effective_from)) AND ((amount_krw IS NULL) OR ((amount_krw >= 0) AND (amount_krw <= '9007199254740991'::bigint))) AND (initial_backfill OR ((effective_from IS NOT NULL) AND (effective_from = recorded_at)))))),
    CONSTRAINT cost_value_state CHECK ((((value_state = 'value'::text) AND (amount_krw IS NOT NULL) AND (amount_krw >= 0)) OR ((value_state = 'cleared'::text) AND (amount_krw IS NULL) AND (NOT initial_backfill) AND (effective_from IS NOT NULL)))),
    CONSTRAINT option_cost_versions_amount_krw_check CHECK ((amount_krw >= 0)),
    CONSTRAINT option_cost_versions_check CHECK ((initial_backfill = (effective_from IS NULL)))
);

ALTER TABLE ONLY public.option_cost_versions FORCE ROW LEVEL SECURITY;


--
-- Name: order_form_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_form_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    form_id uuid NOT NULL,
    listing_id uuid NOT NULL,
    sale_option_id uuid NOT NULL,
    "position" integer NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    selected_mapping_rule_id uuid,
    selected_mapping_revision bigint,
    selected_quantity_multiplier integer,
    selected_product_id uuid,
    CONSTRAINT form_selection_snapshot_shape CHECK ((((selected_mapping_rule_id IS NULL) AND (selected_mapping_revision IS NULL) AND (selected_quantity_multiplier IS NULL) AND (selected_product_id IS NULL)) OR ((selected_mapping_rule_id IS NOT NULL) AND (selected_mapping_revision IS NOT NULL) AND (selected_mapping_revision > 0) AND (selected_quantity_multiplier IS NOT NULL) AND (selected_quantity_multiplier > 0) AND (selected_product_id IS NOT NULL)))),
    CONSTRAINT order_form_lines_position_check CHECK (("position" >= 0))
);

ALTER TABLE ONLY public.order_form_lines FORCE ROW LEVEL SECURITY;


--
-- Name: order_forms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_forms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    created_by_user_id uuid NOT NULL,
    title text NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.order_forms FORCE ROW LEVEL SECURITY;


--
-- Name: order_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    order_id uuid NOT NULL,
    sales_source_id uuid NOT NULL,
    external_order_item_id text NOT NULL,
    listing_id uuid,
    sale_option_id uuid,
    mapping_rule_id uuid,
    quantity integer NOT NULL,
    name_snapshot text NOT NULL,
    option_snapshot text NOT NULL,
    external_status_raw text NOT NULL,
    external_order_type text NOT NULL,
    external_observed_at timestamp with time zone NOT NULL,
    dispatch_due_at timestamp with time zone,
    gross_line_krw bigint,
    discount_line_krw bigint,
    price_basis text,
    cost_version_id uuid,
    cancel_confirmed_at timestamp with time zone,
    return_confirmed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    retention_base_at timestamp with time zone,
    record_purge_due_at timestamp with time zone,
    retention_fixed_at timestamp with time zone,
    retention_basis jsonb,
    retention_policy_revision text DEFAULT public.so_retention_policy() NOT NULL,
    mutation_revision bigint DEFAULT 0 NOT NULL,
    dispatch_wait_chosen_at timestamp with time zone,
    CONSTRAINT order_item_dispatch_due CHECK (((dispatch_due_at IS NULL) OR (isfinite(dispatch_due_at) AND ((date_trunc('second'::text, (dispatch_due_at AT TIME ZONE 'Asia/Seoul'::text)) = (dispatch_due_at AT TIME ZONE 'Asia/Seoul'::text)) OR (((dispatch_due_at AT TIME ZONE 'Asia/Seoul'::text))::time without time zone = '23:59:59.999'::time without time zone))))),
    CONSTRAINT order_items_discount_line_krw_check CHECK ((discount_line_krw >= 0)),
    CONSTRAINT order_items_dispatch_wait CHECK (isfinite(dispatch_wait_chosen_at)),
    CONSTRAINT order_items_gross_line_krw_check CHECK ((gross_line_krw >= 0)),
    CONSTRAINT order_items_mutation_revision_check CHECK (((mutation_revision >= 0) AND (mutation_revision <= '9007199254740991'::bigint))),
    CONSTRAINT order_items_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT retention_order_clock CHECK (((retention_policy_revision = public.so_retention_policy()) AND ((num_nonnulls(retention_base_at, record_purge_due_at, retention_basis) = 0) OR ((num_nonnulls(retention_base_at, record_purge_due_at, retention_basis) = 3) AND (record_purge_due_at = public.so_retention_five_years(retention_base_at)))) AND ((retention_fixed_at IS NULL) OR ((retention_base_at IS NOT NULL) AND (retention_fixed_at >= retention_base_at)))))
);

ALTER TABLE ONLY public.order_items FORCE ROW LEVEL SECURITY;


--
-- Name: COLUMN order_items.cancel_confirmed_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.order_items.cancel_confirmed_at IS '상품주문 전체의 취소 완료를 처음 확인한 수집의 시각. 판매처가 준 완료 시각이 아니다. DB.md §26';


--
-- Name: order_recipients; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_recipients (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    encrypted_name bytea,
    encrypted_phone bytea,
    phone_kind text,
    encrypted_address bytea,
    encrypted_postcode bytea,
    encrypted_memo bytea,
    privacy_state text NOT NULL,
    masked_at timestamp with time zone,
    mask_due_at timestamp with time zone,
    restore_reapplied_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT order_recipients_check CHECK (((masked_at IS NULL) OR (num_nonnulls(encrypted_name, encrypted_phone, encrypted_address, encrypted_postcode, encrypted_memo) = 0)))
);

ALTER TABLE ONLY public.order_recipients FORCE ROW LEVEL SECURITY;


--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    sales_source_id uuid NOT NULL,
    connection_id uuid,
    external_order_id text NOT NULL,
    origin text NOT NULL,
    ordered_at timestamp with time zone NOT NULL,
    paid_at timestamp with time zone,
    seller_confirmed_at timestamp with time zone,
    payment_confirmed_by uuid,
    intake_id uuid,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.orders FORCE ROW LEVEL SECURITY;


--
-- Name: outbox_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outbox_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    event_id uuid NOT NULL,
    topic text NOT NULL,
    payload_version text NOT NULL,
    payload_redacted jsonb NOT NULL,
    published_at timestamp with time zone,
    attempts integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT outbox_events_attempts_check CHECK ((attempts >= 0))
);

ALTER TABLE ONLY public.outbox_events FORCE ROW LEVEL SECURITY;


--
-- Name: platform_control; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_control (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    singleton_key text NOT NULL,
    recovery_epoch bigint NOT NULL,
    recovery_state text NOT NULL,
    applied_ledger_revision text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT platform_control_recovery_epoch_check CHECK ((recovery_epoch > 0)),
    CONSTRAINT platform_control_singleton_key_check CHECK ((singleton_key = 'platform'::text))
);

ALTER TABLE ONLY public.platform_control FORCE ROW LEVEL SECURITY;


--
-- Name: po_assignments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.po_assignments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    fulfillment_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    line_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.po_assignments FORCE ROW LEVEL SECURITY;


--
-- Name: po_exclusion_template_columns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.po_exclusion_template_columns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    exclusion_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    supplier_id uuid NOT NULL,
    template_version_id uuid NOT NULL,
    exception_id uuid NOT NULL,
    column_position integer NOT NULL,
    CONSTRAINT po_exclusion_template_columns_column_position_check CHECK ((column_position > 0))
);

ALTER TABLE ONLY public.po_exclusion_template_columns FORCE ROW LEVEL SECURITY;


--
-- Name: po_exclusions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.po_exclusions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    reason text NOT NULL,
    checked_at timestamp with time zone NOT NULL,
    override_by uuid,
    override_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    template_transaction_id xid8,
    line_id uuid,
    CONSTRAINT po_exclusions_check CHECK (((override_by IS NULL) = (override_at IS NULL)))
);

ALTER TABLE ONLY public.po_exclusions FORCE ROW LEVEL SECURITY;


--
-- Name: po_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.po_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    fulfillment_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    product_snapshot text NOT NULL,
    option_snapshot text NOT NULL,
    sku_snapshot jsonb NOT NULL,
    quantity integer NOT NULL,
    supplier_id uuid NOT NULL,
    ended_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT po_lines_quantity_check CHECK ((quantity > 0))
);

ALTER TABLE ONLY public.po_lines FORCE ROW LEVEL SECURITY;


--
-- Name: portal_grants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.portal_grants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    supplier_id uuid NOT NULL,
    batch_id uuid,
    claim_id uuid,
    order_item_id uuid,
    purpose text NOT NULL,
    token_hash text NOT NULL,
    verified_phone_ref text NOT NULL,
    verified_at timestamp with time zone,
    locked_at timestamp with time zone,
    expires_at timestamp with time zone,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT portal_grants_check CHECK ((((purpose = 'order'::text) AND (batch_id IS NOT NULL) AND (claim_id IS NULL) AND (order_item_id IS NULL)) OR ((purpose = 'return'::text) AND (batch_id IS NULL) AND (claim_id IS NOT NULL) AND (order_item_id IS NOT NULL)))),
    CONSTRAINT portal_grants_purpose_check CHECK ((purpose = ANY (ARRAY['order'::text, 'return'::text])))
);

ALTER TABLE ONLY public.portal_grants FORCE ROW LEVEL SECURITY;


--
-- Name: product_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_schedules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    product_id uuid,
    timezone text NOT NULL,
    enabled boolean NOT NULL,
    revision bigint NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    supplier_id uuid,
    workplace boolean DEFAULT false NOT NULL,
    set_by text DEFAULT 'seller'::text NOT NULL,
    CONSTRAINT product_schedules_line_switch CHECK (((product_id IS NOT NULL) OR enabled)),
    CONSTRAINT product_schedules_owner CHECK (((num_nonnulls(product_id, supplier_id) + (workplace)::integer) = 1)),
    CONSTRAINT product_schedules_revision_check CHECK ((revision >= 0)),
    CONSTRAINT product_schedules_set_by CHECK (((set_by = 'seller'::text) OR ((set_by = 'counterparty'::text) AND (supplier_id IS NOT NULL)))),
    CONSTRAINT product_schedules_timezone_check CHECK ((timezone = 'Asia/Seoul'::text))
);

ALTER TABLE ONLY public.product_schedules FORCE ROW LEVEL SECURITY;


--
-- Name: products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.products (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    name text NOT NULL,
    default_supplier_id uuid,
    default_schedule_id uuid,
    representative_image_id uuid,
    retired_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    mutation_revision bigint DEFAULT 0 NOT NULL,
    CONSTRAINT products_mutation_revision_check CHECK (((mutation_revision >= 0) AND (mutation_revision <= '9007199254740991'::bigint)))
);

ALTER TABLE ONLY public.products FORCE ROW LEVEL SECURITY;


--
-- Name: purchase_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    supplier_id uuid NOT NULL,
    scheduled_at timestamp with time zone NOT NULL,
    channel_snapshot text NOT NULL,
    mode_snapshot text NOT NULL,
    template_revision bigint NOT NULL,
    frozen_at timestamp with time zone,
    completed_at timestamp with time zone,
    confirmation_due_at timestamp with time zone,
    locked_at timestamp with time zone,
    expires_at timestamp with time zone,
    send_idempotency_key text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    state_changed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    state text NOT NULL,
    delivered_at timestamp with time zone,
    delivery_evidence_event_id uuid,
    delivery_attempt_id uuid,
    confirmed_at timestamp with time zone,
    mutation_revision bigint DEFAULT 0 NOT NULL,
    template_snapshot_id uuid,
    slot_released boolean DEFAULT false NOT NULL,
    advanced_from_at timestamp with time zone,
    CONSTRAINT batch_delivery_pair CHECK ((num_nonnulls(delivered_at, delivery_evidence_event_id, delivery_attempt_id) = ANY (ARRAY[0, 3]))),
    CONSTRAINT purchase_orders_advanced CHECK ((isfinite(advanced_from_at) AND (advanced_from_at > scheduled_at))),
    CONSTRAINT purchase_orders_mutation_revision_check CHECK (((mutation_revision >= 0) AND (mutation_revision <= '9007199254740991'::bigint))),
    CONSTRAINT purchase_orders_sending_frozen CHECK (((state <> '전송중'::text) OR (frozen_at IS NOT NULL))),
    CONSTRAINT purchase_orders_slot_released CHECK (((NOT slot_released) OR ((state = '취소됨'::text) AND (advanced_from_at IS NULL)))),
    CONSTRAINT purchase_orders_state_check CHECK ((state = ANY (ARRAY['차수열림'::text, '전송전확인'::text, '검토대기'::text, '전송중'::text, '사람확인대기'::text, '전달실패'::text, '전달됨'::text, '무응답'::text, '확인완료'::text, '취소됨'::text, '판매자발송대기'::text, '방확인대기'::text, '링크잠김'::text, '링크만료'::text]))),
    CONSTRAINT purchase_orders_template_revision_check CHECK ((template_revision >= 0)),
    CONSTRAINT purchase_orders_version_check CHECK ((version >= 0))
);

ALTER TABLE ONLY public.purchase_orders FORCE ROW LEVEL SECURITY;


--
-- Name: read_snapshot_connection_rows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.read_snapshot_connection_rows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    sales_source_id uuid NOT NULL,
    key_domain text NOT NULL,
    key_digest bytea NOT NULL,
    representative_listing_id uuid NOT NULL,
    display_product_name text NOT NULL,
    option_text text NOT NULL,
    "position" bigint NOT NULL,
    waiting_order_count bigint NOT NULL,
    members jsonb NOT NULL,
    external_product_id text COLLATE pg_catalog."C",
    CONSTRAINT read_snapshot_connection_rows_key_digest_check CHECK ((octet_length(key_digest) = 32)),
    CONSTRAINT read_snapshot_connection_rows_key_domain_check CHECK ((key_domain = ANY (ARRAY['external_id'::text, 'raw_name'::text]))),
    CONSTRAINT read_snapshot_connection_rows_position_check CHECK (("position" > 0)),
    CONSTRAINT read_snapshot_connection_rows_waiting_order_count_check CHECK ((waiting_order_count >= 0))
);

ALTER TABLE ONLY public.read_snapshot_connection_rows FORCE ROW LEVEL SECURITY;


--
-- Name: read_snapshot_coverage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.read_snapshot_coverage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    dataset text NOT NULL,
    state text NOT NULL,
    observed_as_of timestamp with time zone,
    stale boolean NOT NULL,
    checkpoint_id uuid,
    scope_id uuid,
    operation_kind text,
    last_complete_until timestamp with time zone,
    last_success_at timestamp with time zone,
    CONSTRAINT read_snapshot_coverage_check CHECK ((((checkpoint_id IS NULL) AND (num_nonnulls(scope_id, operation_kind, last_complete_until, last_success_at) = 0)) OR ((checkpoint_id IS NOT NULL) AND (scope_id IS NOT NULL) AND (operation_kind IS NOT NULL)))),
    CONSTRAINT read_snapshot_coverage_check1 CHECK ((((state = 'uncollected'::text) AND (observed_as_of IS NULL) AND stale) OR ((state <> 'uncollected'::text) AND (observed_as_of IS NOT NULL)))),
    CONSTRAINT read_snapshot_coverage_dataset_check CHECK ((dataset = ANY (ARRAY['products'::text, 'tasks'::text, 'dispatches'::text, 'sales'::text, 'connection_rows'::text]))),
    CONSTRAINT read_snapshot_coverage_state_check CHECK ((state = ANY (ARRAY['complete'::text, 'partial'::text, 'uncollected'::text])))
);

ALTER TABLE ONLY public.read_snapshot_coverage FORCE ROW LEVEL SECURITY;


--
-- Name: read_snapshot_dispatch_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.read_snapshot_dispatch_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    product_id uuid,
    sale_option_id uuid,
    remaining boolean
);

ALTER TABLE ONLY public.read_snapshot_dispatch_items FORCE ROW LEVEL SECURITY;


--
-- Name: read_snapshot_dispatches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.read_snapshot_dispatches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    scheduled_at timestamp with time zone NOT NULL,
    batch_state text NOT NULL,
    sent boolean NOT NULL,
    delivery_attempt_id uuid,
    delivery_event_id uuid,
    delivered_at timestamp with time zone,
    channel_snapshot text,
    earliest_dispatch_due_at timestamp with time zone,
    late_order_count integer,
    urgent_again_at timestamp with time zone,
    CONSTRAINT read_snapshot_dispatch_deadline CHECK (((((late_order_count IS NULL) AND (earliest_dispatch_due_at IS NULL)) OR ((late_order_count = 0) AND ((earliest_dispatch_due_at IS NULL) OR (earliest_dispatch_due_at >= scheduled_at))) OR ((late_order_count > 0) AND (earliest_dispatch_due_at < scheduled_at))) IS TRUE)),
    CONSTRAINT read_snapshot_dispatches_check CHECK (((sent AND (num_nonnulls(delivery_attempt_id, delivery_event_id, delivered_at) = 3)) OR ((NOT sent) AND (num_nonnulls(delivery_attempt_id, delivery_event_id, delivered_at) = 0)))),
    CONSTRAINT read_snapshot_dispatches_urgent_again CHECK (((urgent_again_at IS NULL) OR (isfinite(urgent_again_at) AND (late_order_count IS NOT NULL))))
);

ALTER TABLE ONLY public.read_snapshot_dispatches FORCE ROW LEVEL SECURITY;


--
-- Name: read_snapshot_excluded_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.read_snapshot_excluded_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    reason text NOT NULL,
    batch_id uuid,
    scheduled_at timestamp with time zone,
    ended_confirmed_at timestamp with time zone,
    product_id uuid,
    listing_source_id uuid,
    listing_external_product_id text,
    listing_product_name text,
    option_name text,
    missing_columns text[],
    task_state text NOT NULL,
    task_id uuid,
    CONSTRAINT read_snapshot_excluded_batch CHECK ((num_nonnulls(batch_id, scheduled_at) = ANY (ARRAY[0, 2]))),
    CONSTRAINT read_snapshot_excluded_columns CHECK (((missing_columns IS NOT NULL) = (reason = 'template_required_empty'::text))),
    CONSTRAINT read_snapshot_excluded_ended CHECK ((((ended_confirmed_at IS NOT NULL) = (reason = ANY (ARRAY['marketplace_canceled'::text, 'marketplace_shipped'::text]))) AND ((ended_confirmed_at IS NULL) OR (task_state = 'none'::text)))),
    CONSTRAINT read_snapshot_excluded_names CHECK (
CASE
    WHEN (product_id IS NULL) THEN (num_nonnulls(listing_source_id, listing_product_name, option_name) = 3)
    ELSE (num_nonnulls(listing_source_id, listing_external_product_id, listing_product_name, option_name) = 0)
END),
    CONSTRAINT read_snapshot_excluded_orders_reason_check CHECK ((reason = ANY (ARRAY['marketplace_canceled'::text, 'marketplace_shipped'::text, 'cancel_requested'::text, 'exchange_check'::text, 'mapping_required'::text, 'missing_supplier'::text, 'supply_connection_removed'::text, 'supply_product_changed'::text, 'supply_out_of_stock'::text, 'template_required_empty'::text, 'recheck_failed'::text]))),
    CONSTRAINT read_snapshot_excluded_orders_task_state_check CHECK ((task_state = ANY (ARRAY['available'::text, 'none'::text, 'uncollected'::text]))),
    CONSTRAINT read_snapshot_excluded_product CHECK (((product_id IS NOT NULL) OR (reason <> ALL (ARRAY['missing_supplier'::text, 'supply_connection_removed'::text, 'supply_product_changed'::text, 'supply_out_of_stock'::text, 'template_required_empty'::text])))),
    CONSTRAINT read_snapshot_excluded_task CHECK (((task_id IS NOT NULL) = (task_state = 'available'::text)))
);

ALTER TABLE ONLY public.read_snapshot_excluded_orders FORCE ROW LEVEL SECURITY;


--
-- Name: read_snapshot_product_list_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.read_snapshot_product_list_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    product_id uuid NOT NULL,
    product_name text NOT NULL,
    normalized_name text NOT NULL,
    last_checked_at timestamp with time zone,
    registered_position bigint NOT NULL,
    urgent_position bigint NOT NULL,
    work_position bigint NOT NULL,
    todo_count bigint NOT NULL,
    urgent_count bigint NOT NULL,
    work_revenue jsonb NOT NULL,
    display_revenue jsonb NOT NULL,
    CONSTRAINT read_snapshot_product_list_items_display_revenue_check CHECK (public.so_read_revenue_valid(display_revenue)),
    CONSTRAINT read_snapshot_product_list_items_registered_position_check CHECK ((registered_position > 0)),
    CONSTRAINT read_snapshot_product_list_items_todo_count_check CHECK ((todo_count >= 0)),
    CONSTRAINT read_snapshot_product_list_items_urgent_count_check CHECK ((urgent_count >= 0)),
    CONSTRAINT read_snapshot_product_list_items_urgent_position_check CHECK ((urgent_position > 0)),
    CONSTRAINT read_snapshot_product_list_items_work_position_check CHECK ((work_position > 0)),
    CONSTRAINT read_snapshot_product_list_items_work_revenue_check CHECK (public.so_read_revenue_valid(work_revenue))
);

ALTER TABLE ONLY public.read_snapshot_product_list_items FORCE ROW LEVEL SECURITY;


--
-- Name: read_snapshot_products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.read_snapshot_products (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    product_id uuid NOT NULL,
    product_name text NOT NULL,
    normalized_name text NOT NULL,
    last_checked_at timestamp with time zone,
    registered_position bigint NOT NULL,
    urgent_position bigint NOT NULL,
    work_position bigint NOT NULL,
    work_revenue jsonb,
    display_revenue jsonb,
    on_sale boolean,
    archived boolean,
    CONSTRAINT read_snapshot_products_archived_not_on_sale CHECK ((NOT (archived AND on_sale))),
    CONSTRAINT read_snapshot_products_display_revenue_check CHECK (public.so_read_revenue_valid(display_revenue)),
    CONSTRAINT read_snapshot_products_registered_position_check CHECK ((registered_position > 0)),
    CONSTRAINT read_snapshot_products_urgent_position_check CHECK ((urgent_position > 0)),
    CONSTRAINT read_snapshot_products_work_position_check CHECK ((work_position > 0)),
    CONSTRAINT read_snapshot_products_work_revenue_check CHECK (public.so_read_revenue_valid(work_revenue))
);

ALTER TABLE ONLY public.read_snapshot_products FORCE ROW LEVEL SECURITY;


--
-- Name: read_snapshot_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.read_snapshot_tasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    action_key text NOT NULL,
    target_kind text NOT NULL,
    target_id uuid,
    target_key bytea NOT NULL,
    operation_kind text,
    category text NOT NULL,
    relation text NOT NULL,
    urgent boolean NOT NULL,
    due_at timestamp with time zone,
    "position" bigint NOT NULL,
    product_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    exception_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    listing_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    job_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    derived_on_read boolean DEFAULT false NOT NULL,
    listing_source_id uuid,
    listing_external_product_id text,
    listing_product_name text,
    option_name text,
    supplier_id uuid,
    facts_version smallint,
    badge_kind text,
    deadline_kind text,
    due_date_only boolean,
    missing_fields text[],
    ordered_at timestamp with time zone,
    claim_type text,
    claim_state text,
    claim_shipped boolean,
    supplier_answer_state text,
    supplier_answer_result text,
    supplier_answered_at timestamp with time zone,
    detail_supplier_id uuid,
    waiting_order_count bigint,
    earliest_shipping_due_at timestamp with time zone,
    last_collected_at timestamp with time zone,
    claim_task text,
    claim_id uuid,
    marketplace_dispatched boolean,
    replacement_state text,
    connection_check_reason text,
    shipment_id uuid,
    order_revision bigint,
    stock_causes text[],
    CONSTRAINT read_snapshot_task_answer CHECK ((((num_nonnulls(supplier_answer_result, supplier_answered_at) = 0) OR ((supplier_answer_state = 'answered'::text) AND ((supplier_answered_at IS NULL) OR isfinite(supplier_answered_at)))) IS TRUE)),
    CONSTRAINT read_snapshot_task_claim CHECK ((((num_nonnulls(claim_state, claim_shipped) = 0) OR ((claim_type IS NOT NULL) AND ((claim_state IS NULL) OR (claim_state = ANY (
CASE claim_type
    WHEN 'cancel'::text THEN ARRAY['감지됨'::text, '판매자전달대기'::text, '출고확인중'::text, '판매자확인필요'::text, '판매처처리가능'::text, '출고됨'::text, '취소완료'::text, '취소거부됨'::text, '고객철회됨'::text, '출고후취소확인'::text]
    ELSE ARRAY['접수감지'::text, '판매자회수안내대기'::text, '회수진행'::text, '검수대기'::text, '판매처처리대기'::text, '재발송대기'::text, '처리완료'::text, '거부완료'::text, '고객철회됨'::text]
END))))) IS TRUE)),
    CONSTRAINT read_snapshot_task_claim_id CHECK (((claim_id IS NULL) OR ((target_kind = 'order_item'::text) AND (claim_type IS NOT NULL)))),
    CONSTRAINT read_snapshot_task_claim_task CHECK ((((claim_task IS NULL) OR (claim_type IS NOT NULL)) AND ((marketplace_dispatched IS NULL) OR (NOT (claim_task IS DISTINCT FROM 'already_shipped'::text))) AND ((replacement_state IS NULL) OR ((NOT (claim_task IS DISTINCT FROM 'claim_check'::text)) AND (NOT (claim_type IS DISTINCT FROM 'exchange'::text)))))),
    CONSTRAINT read_snapshot_task_collected CHECK (isfinite(last_collected_at)),
    CONSTRAINT read_snapshot_task_connection_check CHECK (((connection_check_reason IS NULL) OR (NOT (badge_kind IS DISTINCT FROM 'connection_check'::text)))),
    CONSTRAINT read_snapshot_task_deadline CHECK ((((num_nonnulls(deadline_kind, due_date_only) = 0) OR (isfinite(due_at) AND ((due_date_only IS NULL) OR (due_date_only = (((due_at AT TIME ZONE 'Asia/Seoul'::text))::time without time zone = '23:59:59.999'::time without time zone))))) IS TRUE)),
    CONSTRAINT read_snapshot_task_facts_known CHECK (((facts_version IS NOT NULL) OR (num_nonnulls(badge_kind, deadline_kind, due_date_only, missing_fields, ordered_at, claim_type, claim_state, claim_shipped, supplier_answer_state, supplier_answer_result, supplier_answered_at, detail_supplier_id, waiting_order_count, earliest_shipping_due_at, last_collected_at, claim_task, claim_id, marketplace_dispatched, replacement_state, connection_check_reason, shipment_id, order_revision, stock_causes) = 0))),
    CONSTRAINT read_snapshot_task_missing_fields CHECK ((((missing_fields IS NULL) OR ((cardinality(missing_fields) > 0) AND (missing_fields = array_remove(ARRAY[
CASE
    WHEN ('supplier'::text = ANY (missing_fields)) THEN 'supplier'::text
    ELSE NULL::text
END,
CASE
    WHEN ('order_time'::text = ANY (missing_fields)) THEN 'order_time'::text
    ELSE NULL::text
END,
CASE
    WHEN ('item_name'::text = ANY (missing_fields)) THEN 'item_name'::text
    ELSE NULL::text
END,
CASE
    WHEN ('sku'::text = ANY (missing_fields)) THEN 'sku'::text
    ELSE NULL::text
END], NULL::text)))) IS TRUE)),
    CONSTRAINT read_snapshot_task_ordered CHECK ((((ordered_at IS NULL) OR (isfinite(ordered_at) AND (target_kind = 'order_item'::text))) IS TRUE)),
    CONSTRAINT read_snapshot_task_shipment CHECK ((num_nonnulls(shipment_id, order_revision) = ANY (ARRAY[0, 2]))),
    CONSTRAINT read_snapshot_task_stock CHECK (((((stock_causes IS NULL) OR ((action_key = 'inventory_out_of_stock'::text) AND ((stock_causes = ARRAY['own'::text]) OR (stock_causes = ARRAY['trading_partner'::text]) OR (stock_causes = ARRAY['own'::text, 'trading_partner'::text])))) AND ((action_key <> 'inventory_out_of_stock'::text) OR ((NOT urgent) AND (due_at IS NULL)) OR ('trading_partner'::text = ANY (stock_causes)))) IS TRUE)),
    CONSTRAINT read_snapshot_task_unlinked_claim CHECK ((((relation <> 'unlinked_claim'::text) OR ((target_kind = 'claim'::text) AND (category = '클레임'::text) AND (claim_type IS NOT NULL))) IS TRUE)),
    CONSTRAINT read_snapshot_task_waiting CHECK ((((earliest_shipping_due_at IS NULL) OR ((waiting_order_count > 0) AND isfinite(earliest_shipping_due_at) AND ((date_trunc('second'::text, (earliest_shipping_due_at AT TIME ZONE 'Asia/Seoul'::text)) = (earliest_shipping_due_at AT TIME ZONE 'Asia/Seoul'::text)) OR (((earliest_shipping_due_at AT TIME ZONE 'Asia/Seoul'::text))::time without time zone = '23:59:59.999'::time without time zone)))) IS TRUE)),
    CONSTRAINT read_snapshot_tasks_action_key_check CHECK ((action_key ~ '^[a-z][a-z0-9_.:-]{0,99}$'::text)),
    CONSTRAINT read_snapshot_tasks_badge_kind_check CHECK ((badge_kind = ANY (ARRAY['out_of_stock'::text, 'cancel_block'::text, 'cancel_check'::text, 'return_check'::text, 'exchange_check'::text, 'connection_required'::text, 'connection_check'::text, 'missing_supplier'::text, 'missing_order_time'::text, 'missing_item_name'::text, 'missing_sku'::text, 'supply_connection_removed'::text, 'supply_product_changed'::text, 'low_stock'::text, 'stock_discrepancy'::text, 'stock_check'::text, 'tracking_check'::text, 'tracking_input'::text, 'tracking_apply_check'::text, 'order_sheet_blank'::text, 'supplier_no_response'::text]))),
    CONSTRAINT read_snapshot_tasks_catalog_target CHECK (((target_kind <> ALL (ARRAY['product'::text, 'sale_option'::text])) OR ((category = '발주·상품'::text) AND (cardinality(job_ids) = 0) AND ((target_kind = 'sale_option'::text) OR derived_on_read) AND ((NOT derived_on_read) OR ((NOT urgent) AND (due_at IS NULL)))))),
    CONSTRAINT read_snapshot_tasks_category_check CHECK ((category = ANY (ARRAY['발주·상품'::text, '송장'::text, '연결·실행기'::text, '클레임'::text]))),
    CONSTRAINT read_snapshot_tasks_check1 CHECK (((relation = 'product'::text) = (cardinality(product_ids) > 0))),
    CONSTRAINT read_snapshot_tasks_check2 CHECK ((((target_kind = ANY (ARRAY['collection_scope'::text, 'operation_scope'::text])) AND (operation_kind IS NOT NULL)) OR ((target_kind <> ALL (ARRAY['collection_scope'::text, 'operation_scope'::text])) AND (operation_kind IS NULL)))),
    CONSTRAINT read_snapshot_tasks_check3 CHECK (((target_kind <> 'collection_scope'::text) OR (operation_kind = ANY (ARRAY['order.collect'::text, 'claim.read'::text, 'product.list'::text])))),
    CONSTRAINT read_snapshot_tasks_claim_task_check CHECK ((claim_task = ANY (ARRAY['cancel_before_shipping'::text, 'cancel_while_sending'::text, 'already_shipped'::text, 'canceled_shipment'::text, 'claim_check'::text, 'collection_notice'::text, 'collection_delayed'::text, 'marketplace_processing'::text]))),
    CONSTRAINT read_snapshot_tasks_claim_type_check CHECK ((claim_type = ANY (ARRAY['cancel'::text, 'return'::text, 'exchange'::text]))),
    CONSTRAINT read_snapshot_tasks_connection_check_reason_check CHECK ((connection_check_reason = ANY (ARRAY['renamed'::text, 'first_seen'::text, 'sales_stopped'::text, 'product_removed'::text]))),
    CONSTRAINT read_snapshot_tasks_deadline_kind_check CHECK ((deadline_kind = ANY (ARRAY['shipping'::text, 'dispatch_schedule'::text, 'cancel_claim'::text, 'return_claim'::text, 'exchange_claim'::text]))),
    CONSTRAINT read_snapshot_tasks_evidence CHECK (((derived_on_read = ((cardinality(exception_ids) + cardinality(listing_ids)) = 0)) AND ((NOT derived_on_read) OR (target_kind = ANY (ARRAY['product'::text, 'sale_option'::text, 'batch'::text]))))),
    CONSTRAINT read_snapshot_tasks_facts_version_check CHECK ((facts_version = 1)),
    CONSTRAINT read_snapshot_tasks_frozen_names CHECK (
CASE target_kind
    WHEN 'mapping_group'::text THEN ((num_nonnulls(listing_source_id, listing_product_name, option_name) = ANY (ARRAY[0, 3])) AND ((listing_source_id IS NOT NULL) OR (listing_external_product_id IS NULL)))
    WHEN 'sale_option'::text THEN ((option_name IS NOT NULL) AND (num_nonnulls(listing_source_id, listing_external_product_id, listing_product_name) = 0))
    ELSE
    CASE relation
        WHEN 'unlinked_claim'::text THEN (num_nonnulls(listing_source_id, listing_product_name, option_name) = 3)
        ELSE (num_nonnulls(listing_source_id, listing_external_product_id, listing_product_name, option_name) = 0)
    END
END),
    CONSTRAINT read_snapshot_tasks_position_check CHECK (("position" > 0)),
    CONSTRAINT read_snapshot_tasks_relation_check CHECK ((relation = ANY (ARRAY['product'::text, 'unlinked_sale'::text, 'unlinked_claim'::text, 'unrelated'::text]))),
    CONSTRAINT read_snapshot_tasks_replacement_state_check CHECK ((replacement_state = ANY (ARRAY['none'::text, 'stopped'::text, 'shipped'::text]))),
    CONSTRAINT read_snapshot_tasks_supplier CHECK (((supplier_id IS NULL) OR ((action_key = 'supplier_item_name_missing'::text) AND (target_kind = 'sale_option'::text)))),
    CONSTRAINT read_snapshot_tasks_supplier_answer_result_check CHECK ((supplier_answer_result = ANY (ARRAY['out_of_stock'::text, 'stopped'::text, 'already_shipped'::text]))),
    CONSTRAINT read_snapshot_tasks_supplier_answer_state_check CHECK ((supplier_answer_state = ANY (ARRAY['before_order'::text, 'self_ship'::text, 'needs_delivery'::text, 'waiting'::text, 'answered'::text, 'not_asked'::text]))),
    CONSTRAINT read_snapshot_tasks_target_key_check CHECK ((octet_length(target_key) = 32)),
    CONSTRAINT read_snapshot_tasks_target_kind_check CHECK ((target_kind = ANY (ARRAY['mapping_group'::text, 'order_item'::text, 'batch'::text, 'claim'::text, 'connection'::text, 'device'::text, 'collection_scope'::text, 'operation_scope'::text, 'product'::text, 'sale_option'::text, 'supplier'::text]))),
    CONSTRAINT read_snapshot_tasks_waiting_order_count_check CHECK (((waiting_order_count >= 0) AND (waiting_order_count <= '9007199254740991'::bigint)))
);

ALTER TABLE ONLY public.read_snapshot_tasks FORCE ROW LEVEL SECURITY;


--
-- Name: read_snapshot_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.read_snapshot_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    snapshot_id uuid,
    kind text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    forget_at timestamp with time zone NOT NULL,
    scope_digest bytea NOT NULL,
    scope_token_id uuid,
    request_digest bytea,
    period_from timestamp with time zone,
    period_to timestamp with time zone,
    sort text,
    after_position bigint,
    request_fingerprint_version integer DEFAULT 1 NOT NULL,
    CONSTRAINT read_snapshot_tokens_binding CHECK ((((kind = ANY (ARRAY['home'::text, 'listing_connection_rows'::text])) AND (num_nonnulls(scope_token_id, request_digest, period_from, period_to, sort, after_position) = 0)) OR ((kind = ANY (ARRAY['product_sales'::text, 'product_list'::text])) AND (num_nonnulls(scope_token_id, after_position) = 0) AND (request_digest IS NOT NULL) AND (octet_length(request_digest) = 32) AND (num_nonnulls(period_from, period_to, sort) = 3) AND (period_from < period_to) AND isfinite(period_from) AND isfinite(period_to)) OR ((kind <> ALL (ARRAY['home'::text, 'listing_connection_rows'::text, 'product_sales'::text, 'product_list'::text])) AND (scope_token_id IS NOT NULL) AND (request_digest IS NOT NULL) AND (octet_length(request_digest) = 32) AND (((snapshot_id IS NULL) AND (after_position IS NULL)) OR ((snapshot_id IS NOT NULL) AND ((after_position IS NULL) OR (after_position >= 0)))) AND (((kind = ANY (ARRAY['listProducts'::text, 'listHomeProductSales'::text])) AND (num_nonnulls(period_from, period_to, sort) = 3) AND (period_from < period_to) AND isfinite(period_from) AND isfinite(period_to)) OR ((kind <> ALL (ARRAY['listProducts'::text, 'listHomeProductSales'::text])) AND (num_nonnulls(period_from, period_to, sort) = 0)))))),
    CONSTRAINT read_snapshot_tokens_check CHECK ((isfinite(expires_at) AND (forget_at = (expires_at + '24:00:00'::interval)))),
    CONSTRAINT read_snapshot_tokens_fingerprint CHECK ((request_fingerprint_version = ANY (ARRAY[1, 2]))),
    CONSTRAINT read_snapshot_tokens_kind_check CHECK ((kind = ANY (ARRAY['home'::text, 'listing_connection_rows'::text, 'product_sales'::text, 'product_list'::text, 'listProducts'::text, 'listListingConnectionRows'::text, 'listHomeTasks'::text, 'listHomeDispatches'::text, 'listHomeProductSales'::text]))),
    CONSTRAINT read_snapshot_tokens_scope_digest_check CHECK ((octet_length(scope_digest) = 32)),
    CONSTRAINT read_snapshot_tokens_sort_check CHECK ((sort = ANY (ARRAY['urgent_first'::text, 'registered'::text, 'work_priority'::text])))
);

ALTER TABLE ONLY public.read_snapshot_tokens FORCE ROW LEVEL SECURITY;


--
-- Name: read_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.read_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    actor_user_id uuid,
    kind text NOT NULL,
    visibility_digest bytea,
    as_of timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    work_from timestamp with time zone,
    work_to timestamp with time zone,
    display_from timestamp with time zone,
    display_to timestamp with time zone,
    connection_token_id uuid,
    connection_row_count bigint,
    build_xid xid8,
    mvcc_snapshot text,
    request_fingerprint_salt bytea,
    request_fingerprint_version integer DEFAULT 2 NOT NULL,
    forget_at timestamp with time zone NOT NULL,
    payload_purged_at timestamp with time zone,
    excluded_order_count bigint,
    CONSTRAINT read_snapshots_check CHECK ((isfinite(as_of) AND (expires_at = (as_of + '00:15:00'::interval)))),
    CONSTRAINT read_snapshots_check1 CHECK ((work_from < work_to)),
    CONSTRAINT read_snapshots_connection_row_count_check CHECK ((connection_row_count >= 0)),
    CONSTRAINT read_snapshots_excluded_order_count CHECK ((((excluded_order_count IS NULL) OR ((kind = 'home'::text) AND ((excluded_order_count >= 0) AND (excluded_order_count <= '9007199254740991'::bigint)))) IS TRUE)),
    CONSTRAINT read_snapshots_fingerprint CHECK ((((request_fingerprint_version = 1) AND (request_fingerprint_salt IS NULL)) OR ((request_fingerprint_version = 2) AND (request_fingerprint_salt IS NOT NULL) AND (octet_length(request_fingerprint_salt) = 32)))),
    CONSTRAINT read_snapshots_forget CHECK ((forget_at = (expires_at + '24:00:00'::interval))),
    CONSTRAINT read_snapshots_kind_check CHECK ((kind = ANY (ARRAY['home'::text, 'sales'::text, 'connection_rows'::text, 'products'::text]))),
    CONSTRAINT read_snapshots_payload_boundary CHECK ((((payload_purged_at IS NULL) AND (num_nonnulls(actor_user_id, visibility_digest, work_from, work_to, build_xid, mvcc_snapshot) = 6) AND (((kind = ANY (ARRAY['home'::text, 'connection_rows'::text])) AND (num_nonnulls(display_from, display_to) = 0)) OR ((kind = ANY (ARRAY['sales'::text, 'products'::text])) AND (num_nonnulls(display_from, display_to) = 2) AND (display_from < display_to) AND isfinite(display_from) AND isfinite(display_to))) AND (((kind = ANY (ARRAY['home'::text, 'products'::text])) AND (connection_token_id IS NOT NULL)) OR ((kind <> ALL (ARRAY['home'::text, 'products'::text])) AND (num_nonnulls(connection_token_id, connection_row_count) = 0)))) OR ((payload_purged_at IS NOT NULL) AND isfinite(payload_purged_at) AND (payload_purged_at >= expires_at) AND (num_nonnulls(actor_user_id, visibility_digest, work_from, work_to, display_from, display_to, connection_token_id, connection_row_count, build_xid, mvcc_snapshot) = 0)))),
    CONSTRAINT read_snapshots_visibility_digest_check CHECK ((octet_length(visibility_digest) = 32))
);

ALTER TABLE ONLY public.read_snapshots FORCE ROW LEVEL SECURITY;


--
-- Name: reconsent_command_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reconsent_command_receipts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    seller_id uuid NOT NULL,
    operation_kind text DEFAULT 'submitReconsents'::text NOT NULL,
    idempotency_key uuid NOT NULL,
    request_digest text NOT NULL,
    source_reconsent_session_id uuid NOT NULL,
    policy_snapshot_id uuid NOT NULL,
    terms_version text NOT NULL,
    terms_accepted boolean NOT NULL,
    privacy_policy_version text NOT NULL,
    privacy_policy_accepted boolean NOT NULL,
    state text NOT NULL,
    http_status integer,
    result_code text,
    result_session_id uuid,
    received_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    completed_at timestamp with time zone,
    CONSTRAINT reconsent_command_receipts_check CHECK (((state <> 'succeeded'::text) OR (terms_accepted AND privacy_policy_accepted AND (result_session_id IS NOT NULL) AND (completed_at IS NOT NULL)))),
    CONSTRAINT reconsent_command_receipts_operation_kind_check CHECK ((operation_kind = 'submitReconsents'::text)),
    CONSTRAINT reconsent_command_receipts_state_check CHECK ((state = ANY (ARRAY['processing'::text, 'succeeded'::text, 'rejected'::text])))
);

ALTER TABLE ONLY public.reconsent_command_receipts FORCE ROW LEVEL SECURITY;


--
-- Name: retention_steps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.retention_steps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    target_kind text NOT NULL,
    target_id uuid NOT NULL,
    stage text NOT NULL,
    basis_at timestamp with time zone NOT NULL,
    due_at timestamp with time zone NOT NULL,
    basis_event_key text NOT NULL,
    policy_revision text DEFAULT public.so_retention_policy() NOT NULL,
    state text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    error_code text,
    completed_at timestamp with time zone,
    restore_reapplied_at timestamp with time zone,
    CONSTRAINT retention_steps_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT retention_steps_check CHECK (((state = 'completed'::text) = (completed_at IS NOT NULL))),
    CONSTRAINT retention_steps_check1 CHECK (((completed_at IS NULL) OR (completed_at >= due_at))),
    CONSTRAINT retention_steps_error_code_check CHECK ((error_code ~ '^[A-Z0-9_]{1,64}$'::text)),
    CONSTRAINT retention_steps_policy_revision_check CHECK ((policy_revision = public.so_retention_policy())),
    CONSTRAINT retention_steps_stage_check CHECK ((stage = ANY (ARRAY['pii_db'::text, 'object'::text, 'record_db'::text]))),
    CONSTRAINT retention_steps_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'failed'::text, 'completed'::text]))),
    CONSTRAINT retention_steps_target_kind_check CHECK ((target_kind = ANY (ARRAY['intake'::text, 'order_item'::text, 'asset'::text])))
);

ALTER TABLE ONLY public.retention_steps FORCE ROW LEVEL SECURITY;


--
-- Name: runner_commands; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.runner_commands (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    runner_device_id uuid NOT NULL,
    device_key_generation bigint NOT NULL,
    recovery_epoch bigint NOT NULL,
    kind text NOT NULL,
    scope_id uuid,
    job_id uuid,
    share_attempt_id uuid,
    human_check_id uuid,
    issued_receipt_id uuid,
    issuance_key text NOT NULL,
    state text NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    not_after timestamp with time zone NOT NULL,
    received_at timestamp with time zone,
    completed_at timestamp with time zone,
    result_code text,
    retired_at timestamp with time zone,
    retire_reason text,
    effect_uncertain boolean NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    check_sequence bigint,
    session_check_state text,
    CONSTRAINT runner_commands_check CHECK ((issued_at < not_after)),
    CONSTRAINT runner_commands_check1 CHECK (((kind <> ALL (ARRAY['share_kakao_excel'::text, 'share_claim_message'::text])) OR (share_attempt_id IS NOT NULL))),
    CONSTRAINT runner_commands_check2 CHECK (((retired_at IS NULL) = (retire_reason IS NULL))),
    CONSTRAINT runner_commands_check_sequence_check CHECK (((check_sequence >= 1) AND (check_sequence <= '9007199254740991'::bigint))),
    CONSTRAINT runner_commands_device_key_generation_check CHECK ((device_key_generation > 0)),
    CONSTRAINT runner_commands_kind_check CHECK ((kind = ANY (ARRAY['session_check'::text, 'focus_browser'::text, 'share_kakao_excel'::text, 'share_claim_message'::text]))),
    CONSTRAINT runner_commands_recovery_epoch_check CHECK ((recovery_epoch > 0)),
    CONSTRAINT runner_commands_session_check_state_check CHECK ((session_check_state = ANY (ARRAY['로그인됨'::text, '로그인필요'::text, '확인못함'::text]))),
    CONSTRAINT runner_commands_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'received'::text, 'completed'::text, 'failed'::text])))
);

ALTER TABLE ONLY public.runner_commands FORCE ROW LEVEL SECURITY;


--
-- Name: runner_devices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.runner_devices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    public_key text NOT NULL,
    key_generation bigint NOT NULL,
    device_name text NOT NULL,
    os text NOT NULL,
    app_version text NOT NULL,
    min_version_seen text NOT NULL,
    heartbeat_at timestamp with time zone,
    revoked_at timestamp with time zone,
    revoke_requested_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    state_changed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    state text NOT NULL,
    CONSTRAINT runner_devices_key_generation_check CHECK ((key_generation > 0)),
    CONSTRAINT runner_devices_state_check CHECK ((state = ANY (ARRAY['미등록'::text, '등록대기'::text, '연결됨'::text, '꺼짐'::text, '업데이트필요'::text, '회수됨'::text]))),
    CONSTRAINT runner_devices_version_check CHECK ((version >= 0))
);

ALTER TABLE ONLY public.runner_devices FORCE ROW LEVEL SECURITY;


--
-- Name: runner_registrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.runner_registrations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    code_hash text,
    issued_at timestamp with time zone,
    expires_at timestamp with time zone,
    consumed_at timestamp with time zone,
    replacement_confirmed_by uuid,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    state_changed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    state text NOT NULL,
    CONSTRAINT runner_registrations_check CHECK (((expires_at IS NULL) OR (expires_at = (issued_at + '00:10:00'::interval)))),
    CONSTRAINT runner_registrations_check1 CHECK (((code_hash IS NULL) OR ((issued_at IS NOT NULL) AND (expires_at IS NOT NULL)))),
    CONSTRAINT runner_registrations_state_check CHECK ((state = ANY (ARRAY['미등록'::text, '등록대기'::text, '연결됨'::text, '꺼짐'::text, '업데이트필요'::text, '회수됨'::text]))),
    CONSTRAINT runner_registrations_version_check CHECK ((version >= 0))
);

ALTER TABLE ONLY public.runner_registrations FORCE ROW LEVEL SECURITY;


--
-- Name: runner_scope_login_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.runner_scope_login_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    scope_id uuid NOT NULL,
    device_id uuid NOT NULL,
    key_generation bigint NOT NULL,
    recovery_epoch bigint NOT NULL,
    command_id uuid NOT NULL,
    check_sequence bigint NOT NULL,
    state text NOT NULL,
    accepted_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT runner_scope_login_reports_check_sequence_check CHECK (((check_sequence >= 1) AND (check_sequence <= '9007199254740991'::bigint))),
    CONSTRAINT runner_scope_login_reports_recovery_epoch_check CHECK ((recovery_epoch > 0)),
    CONSTRAINT runner_scope_login_reports_state_check CHECK ((state = ANY (ARRAY['로그인됨'::text, '로그인필요'::text, '확인못함'::text])))
);

ALTER TABLE ONLY public.runner_scope_login_reports FORCE ROW LEVEL SECURITY;


--
-- Name: sale_option_supplier_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sale_option_supplier_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    sale_option_id uuid NOT NULL,
    supplier_id uuid NOT NULL,
    item_name text NOT NULL,
    confirmed_by_user_id uuid NOT NULL,
    confirmed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT sale_option_supplier_items_item_name_check CHECK (public.so_template_nonblank(item_name))
);

ALTER TABLE ONLY public.sale_option_supplier_items FORCE ROW LEVEL SECURITY;


--
-- Name: sale_options; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sale_options (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    product_id uuid NOT NULL,
    name text NOT NULL,
    supplier_override_id uuid,
    schedule_override_id uuid,
    retired_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    mutation_revision bigint DEFAULT 0 NOT NULL,
    CONSTRAINT sale_options_mutation_revision_check CHECK (((mutation_revision >= 0) AND (mutation_revision <= '9007199254740991'::bigint)))
);

ALTER TABLE ONLY public.sale_options FORCE ROW LEVEL SECURITY;


--
-- Name: sales_listings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sales_listings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    sales_source_id uuid NOT NULL,
    source_listing_key text NOT NULL,
    external_product_id text,
    external_option_id text,
    product_name_raw text NOT NULL,
    option_text_raw text NOT NULL,
    price_krw bigint,
    sale_status_raw text,
    observed_at timestamp with time zone,
    missing_since timestamp with time zone,
    retired_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    state_changed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    mapping_state text NOT NULL,
    mutation_revision bigint DEFAULT 0 NOT NULL,
    CONSTRAINT sales_listings_mapping_state_check CHECK ((mapping_state = ANY (ARRAY['발견됨'::text, '제안있음'::text, '연결됨'::text, '재확인필요'::text]))),
    CONSTRAINT sales_listings_mutation_revision_check CHECK (((mutation_revision >= 0) AND (mutation_revision <= '9007199254740991'::bigint))),
    CONSTRAINT sales_listings_price_krw_check CHECK ((price_krw >= 0)),
    CONSTRAINT sales_listings_version_check CHECK ((version >= 0))
);

ALTER TABLE ONLY public.sales_listings FORCE ROW LEVEL SECURITY;


--
-- Name: sales_sources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sales_sources (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    kind text NOT NULL,
    label text NOT NULL,
    retired_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT sales_sources_kind_check CHECK ((kind = ANY (ARRAY['toss'::text, 'manual'::text])))
);

ALTER TABLE ONLY public.sales_sources FORCE ROW LEVEL SECURITY;


--
-- Name: schedule_default_slots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_default_slots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    settings_id uuid NOT NULL,
    "position" integer NOT NULL,
    local_time time without time zone NOT NULL,
    CONSTRAINT schedule_default_slots_local_time_check CHECK ((EXTRACT(second FROM local_time) = (0)::numeric)),
    CONSTRAINT schedule_default_slots_position_check CHECK ((("position" >= 1) AND ("position" <= 24)))
);

ALTER TABLE ONLY public.schedule_default_slots FORCE ROW LEVEL SECURITY;


--
-- Name: schedule_occurrences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_occurrences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    schedule_id uuid,
    slot_id uuid,
    scheduled_at timestamp with time zone NOT NULL,
    collect_at timestamp with time zone NOT NULL,
    revision bigint NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    kind text DEFAULT 'dispatch'::text NOT NULL,
    CONSTRAINT schedule_occurrences_kind CHECK ((isfinite(scheduled_at) AND
CASE kind
    WHEN 'dispatch'::text THEN ((num_nonnulls(schedule_id, slot_id) = 2) AND (collect_at = (scheduled_at - '00:45:00'::interval)))
    WHEN 'daily_collect'::text THEN ((num_nonnulls(schedule_id, slot_id) = 0) AND (collect_at = scheduled_at) AND (((scheduled_at AT TIME ZONE 'Asia/Seoul'::text))::time without time zone = '09:00:00'::time without time zone))
    ELSE false
END)),
    CONSTRAINT schedule_occurrences_revision_check CHECK ((revision >= 0))
);

ALTER TABLE ONLY public.schedule_occurrences FORCE ROW LEVEL SECURITY;


--
-- Name: schedule_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_settings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    timezone text NOT NULL,
    start_local time without time zone NOT NULL,
    end_local time without time zone NOT NULL,
    ends_next_day boolean NOT NULL,
    mutation_revision bigint DEFAULT 0 NOT NULL,
    CONSTRAINT schedule_settings_check CHECK ((start_local <> end_local)),
    CONSTRAINT schedule_settings_check1 CHECK ((ends_next_day = (end_local < start_local))),
    CONSTRAINT schedule_settings_check2 CHECK (((EXTRACT(second FROM start_local) = (0)::numeric) AND (EXTRACT(second FROM end_local) = (0)::numeric))),
    CONSTRAINT schedule_settings_mutation_revision_check CHECK (((mutation_revision >= 0) AND (mutation_revision <= '9007199254740991'::bigint))),
    CONSTRAINT schedule_settings_timezone_check CHECK ((timezone = 'Asia/Seoul'::text))
);

ALTER TABLE ONLY public.schedule_settings FORCE ROW LEVEL SECURITY;


--
-- Name: schedule_slots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_slots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    local_time time without time zone NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    weekdays smallint NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    retired_at timestamp with time zone,
    CONSTRAINT schedule_slots_minute CHECK (((EXTRACT(second FROM local_time) = (0)::numeric) AND (local_time < '24:00:00'::time without time zone))),
    CONSTRAINT schedule_slots_retired CHECK (isfinite(retired_at)),
    CONSTRAINT schedule_slots_weekdays CHECK (((weekdays >= 1) AND (weekdays <= 127)))
);

ALTER TABLE ONLY public.schedule_slots FORCE ROW LEVEL SECURITY;


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version character varying NOT NULL
);


--
-- Name: seller_home_visits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.seller_home_visits (
    seller_id uuid NOT NULL,
    last_opened_at timestamp with time zone NOT NULL,
    period_start_at timestamp with time zone,
    period_end_at timestamp with time zone,
    sent_day_counts integer[],
    shipped_day_counts integer[],
    confirmed_at timestamp with time zone,
    CONSTRAINT home_visit_confirmed CHECK (((confirmed_at IS NULL) OR (((sent_day_counts IS NOT NULL) AND (((confirmed_at AT TIME ZONE 'Asia/Seoul'::text))::date = ((period_end_at AT TIME ZONE 'Asia/Seoul'::text))::date)) IS TRUE))),
    CONSTRAINT home_visit_counted CHECK (((num_nonnulls(sent_day_counts, shipped_day_counts) = 0) OR ((num_nonnulls(sent_day_counts, shipped_day_counts) = 2) AND (period_end_at IS NOT NULL)))),
    CONSTRAINT home_visit_period CHECK (((num_nonnulls(period_start_at, period_end_at) = 0) OR ((num_nonnulls(period_start_at, period_end_at) = 2) AND ((((period_end_at AT TIME ZONE 'Asia/Seoul'::text))::date - ((period_start_at AT TIME ZONE 'Asia/Seoul'::text))::date) >= 2) AND (period_end_at <= last_opened_at)))),
    CONSTRAINT home_visit_sent_days CHECK (((sent_day_counts IS NULL) OR (((array_ndims(sent_day_counts) = 1) AND (array_lower(sent_day_counts, 1) = 1) AND (cardinality(sent_day_counts) = 8) AND (array_position(sent_day_counts, NULL::integer) IS NULL) AND (0 <= ALL (sent_day_counts))) IS TRUE))),
    CONSTRAINT home_visit_shipped_days CHECK (((shipped_day_counts IS NULL) OR (((array_ndims(shipped_day_counts) = 1) AND (array_lower(shipped_day_counts, 1) = 1) AND (cardinality(shipped_day_counts) = 8) AND (array_position(shipped_day_counts, NULL::integer) IS NULL) AND (0 <= ALL (shipped_day_counts))) IS TRUE)))
);

ALTER TABLE ONLY public.seller_home_visits FORCE ROW LEVEL SECURITY;


--
-- Name: sellers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sellers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_user_id uuid NOT NULL,
    name text,
    timezone text DEFAULT 'Asia/Seoul'::text NOT NULL,
    role text DEFAULT 'owner'::text NOT NULL,
    registered_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    business_name text,
    CONSTRAINT sellers_business_name_check CHECK (((char_length(business_name) >= 1) AND (char_length(business_name) <= 100) AND (business_name !~ '[\u0001-\u001F\u007F-\u009F\u2028\u2029]'::text) AND (business_name !~ '^[ \u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]'::text) AND (business_name !~ '[ \u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]$'::text) AND (business_name ~ '[^\u0009-\u000D \u0085\u00A0\u00AD\u0300-\u036F\u0483-\u0489\u061C\u115F-\u1160\u1680\u17B4-\u17B5\u180B-\u180F\u1AB0-\u1AFF\u1DC0-\u1DFF\u2000-\u200F\u2028-\u202F\u205F-\u206F\u20D0-\u20FF\u2800\u3000\u302A-\u302F\u3099-\u309A\u3164\uFE00-\uFE0F\uFE20-\uFE2F\uFEFF\uFFA0\uFFF0-\uFFFB\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]'::text))),
    CONSTRAINT sellers_role_check CHECK ((role = 'owner'::text)),
    CONSTRAINT sellers_timezone_check CHECK ((timezone = 'Asia/Seoul'::text))
);

ALTER TABLE ONLY public.sellers FORCE ROW LEVEL SECURITY;


--
-- Name: session_check_sequence; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.session_check_sequence
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    MAXVALUE 9007199254740991
    CACHE 1;


--
-- Name: share_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.share_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    batch_id uuid,
    claim_id uuid,
    kind text NOT NULL,
    created_by_user_id uuid NOT NULL,
    issued_receipt_id uuid NOT NULL,
    message_template_version text NOT NULL,
    message_args_redacted jsonb NOT NULL,
    file_asset_id uuid,
    portal_grant_id uuid,
    expires_at timestamp with time zone NOT NULL,
    superseded_at timestamp with time zone,
    closed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT share_attempts_check CHECK ((num_nonnulls(batch_id, claim_id) = 1)),
    CONSTRAINT share_attempts_kind_check CHECK ((kind = ANY (ARRAY['kakao_link'::text, 'kakao_excel'::text, 'claim_message'::text])))
);

ALTER TABLE ONLY public.share_attempts FORCE ROW LEVEL SECURITY;


--
-- Name: shipments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shipments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    fulfillment_id uuid NOT NULL,
    revision bigint NOT NULL,
    carrier_code text NOT NULL,
    tracking_number_raw text NOT NULL,
    tracking_number_key text NOT NULL,
    validation_result jsonb NOT NULL,
    submitted_by uuid NOT NULL,
    source text NOT NULL,
    observed_at timestamp with time zone NOT NULL,
    superseded_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT shipments_revision_check CHECK ((revision > 0))
);

ALTER TABLE ONLY public.shipments FORCE ROW LEVEL SECURITY;


--
-- Name: signup_command_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.signup_command_receipts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    operation_kind text NOT NULL,
    idempotency_key uuid NOT NULL,
    request_digest text NOT NULL,
    source_signup_session_id uuid NOT NULL,
    terms_version text NOT NULL,
    terms_accepted boolean NOT NULL,
    privacy_policy_version text NOT NULL,
    privacy_policy_accepted boolean NOT NULL,
    product_updates_notice_version text NOT NULL,
    product_updates_accepted boolean NOT NULL,
    state text NOT NULL,
    http_status integer,
    result_code text,
    result_seller_id uuid,
    result_session_id uuid,
    received_at timestamp with time zone NOT NULL,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    policy_snapshot_id uuid,
    CONSTRAINT signup_command_receipts_check CHECK (((state <> 'succeeded'::text) OR (terms_accepted AND privacy_policy_accepted AND (result_seller_id IS NOT NULL) AND (result_session_id IS NOT NULL) AND (completed_at IS NOT NULL)))),
    CONSTRAINT signup_command_receipts_operation_kind_check CHECK ((operation_kind = 'submitSignupConsents'::text)),
    CONSTRAINT signup_command_receipts_state_check CHECK ((state = ANY (ARRAY['processing'::text, 'succeeded'::text, 'rejected'::text])))
);

ALTER TABLE ONLY public.signup_command_receipts FORCE ROW LEVEL SECURITY;


--
-- Name: skus; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.skus (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    supplier_id uuid,
    supplier_item_code text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.skus FORCE ROW LEVEL SECURITY;


--
-- Name: state_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.state_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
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
    occurred_at timestamp with time zone NOT NULL,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    policy_revision text NOT NULL,
    correlation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    transaction_id xid8 DEFAULT pg_current_xact_id() NOT NULL,
    aggregate_version bigint,
    terminal_time_source text,
    switch_snapshot jsonb,
    CONSTRAINT state_events_aggregate_version_check CHECK ((aggregate_version > 0)),
    CONSTRAINT state_events_check CHECK ((num_nonnulls(connection_id, job_id, fulfillment_id, batch_id, claim_id, exception_id, intake_id, listing_id, ai_task_id, device_id, registration_id, sale_option_id) = 1)),
    CONSTRAINT state_events_check1 CHECK ((recorded_at >= occurred_at)),
    CONSTRAINT state_events_check2 CHECK ((((actor_type = 'system'::text) AND (actor_id IS NULL)) OR ((actor_type = ANY (ARRAY['owner'::text, 'portal_grant'::text, 'runner_device'::text, 'public_form'::text])) AND (actor_id IS NOT NULL)))),
    CONSTRAINT state_events_switch_closed CHECK (((transition_id <> 'TRN-PO-42'::text) OR ((actor_type = 'owner'::text) AND (reason_code IS NOT NULL) AND (reason_code = ANY (ARRAY['supplier_changed'::text, 'mapping_changed'::text, 'mapping_required'::text]))))),
    CONSTRAINT state_events_switch_snapshot CHECK (
CASE
    WHEN (transition_id = ANY (ARRAY['TRN-ORD-46'::text, 'TRN-ORD-47'::text])) THEN ((actor_type = 'owner'::text) AND public.so_switch_snapshot_valid(reason_code, switch_snapshot))
    ELSE (switch_snapshot IS NULL)
END),
    CONSTRAINT state_events_terminal_time_source_check CHECK ((terminal_time_source = ANY (ARRAY['channel'::text, 'collection_confirmation'::text, 'shipment_confirmation'::text])))
);

ALTER TABLE ONLY public.state_events FORCE ROW LEVEL SECURITY;


--
-- Name: supplier_closed_day_targets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.supplier_closed_day_targets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    closed_day_id uuid NOT NULL,
    supplier_id uuid NOT NULL,
    scope text DEFAULT 'suppliers'::text NOT NULL,
    retired_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT supplier_closed_day_targets_retired CHECK (isfinite(retired_at)),
    CONSTRAINT supplier_closed_day_targets_scope CHECK ((scope = 'suppliers'::text))
);

ALTER TABLE ONLY public.supplier_closed_day_targets FORCE ROW LEVEL SECURITY;


--
-- Name: supplier_closed_days; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.supplier_closed_days (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    name text,
    scope text NOT NULL,
    set_by text DEFAULT 'seller'::text NOT NULL,
    day_rule text NOT NULL,
    month_day smallint,
    week_ordinal smallint,
    weekday smallint,
    starts_on date,
    ends_on date,
    retired_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT supplier_closed_days_name CHECK (((name = btrim(name)) AND ((length(name) >= 1) AND (length(name) <= 40)))),
    CONSTRAINT supplier_closed_days_retired CHECK (isfinite(retired_at)),
    CONSTRAINT supplier_closed_days_rule CHECK (
CASE day_rule
    WHEN 'month_day'::text THEN ((month_day IS NOT NULL) AND ((month_day >= 1) AND (month_day <= 31)) AND (num_nonnulls(week_ordinal, weekday, starts_on, ends_on) = 0))
    WHEN 'month_last_day'::text THEN (num_nonnulls(month_day, week_ordinal, weekday, starts_on, ends_on) = 0)
    WHEN 'month_weekday'::text THEN ((num_nonnulls(week_ordinal, weekday) = 2) AND (week_ordinal = ANY (ARRAY[1, 2, 3, 4, '-1'::integer])) AND ((weekday >= 1) AND (weekday <= 7)) AND (num_nonnulls(month_day, starts_on, ends_on) = 0))
    WHEN 'dates'::text THEN ((num_nonnulls(starts_on, ends_on) = 2) AND isfinite(starts_on) AND isfinite(ends_on) AND (ends_on >= starts_on) AND (num_nonnulls(month_day, week_ordinal, weekday) = 0))
    ELSE false
END),
    CONSTRAINT supplier_closed_days_scope CHECK ((scope = ANY (ARRAY['workplace'::text, 'all_suppliers'::text, 'suppliers'::text]))),
    CONSTRAINT supplier_closed_days_set_by CHECK (((set_by = 'seller'::text) OR ((set_by = 'counterparty'::text) AND (scope = 'suppliers'::text) AND (name IS NULL))))
);

ALTER TABLE ONLY public.supplier_closed_days FORCE ROW LEVEL SECURITY;


--
-- Name: supplier_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.supplier_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    supplier_id uuid NOT NULL,
    platform_name text NOT NULL,
    external_account_id text,
    credential_ref uuid,
    state text NOT NULL,
    browser_profile_ref text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    method text,
    retired_at timestamp with time zone,
    mutation_revision bigint DEFAULT 0 NOT NULL,
    CONSTRAINT supplier_connections_method_check CHECK ((method = ANY (ARRAY['browser'::text, 'manual'::text]))),
    CONSTRAINT supplier_connections_mutation_revision_check CHECK (((mutation_revision >= 0) AND (mutation_revision <= '9007199254740991'::bigint)))
);

ALTER TABLE ONLY public.supplier_connections FORCE ROW LEVEL SECURITY;


--
-- Name: supplier_contacts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.supplier_contacts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    supplier_id uuid NOT NULL,
    encrypted_name bytea NOT NULL,
    encrypted_phone bytea NOT NULL,
    encrypted_email bytea,
    key_reference text NOT NULL,
    CONSTRAINT supplier_contacts_encrypted_email_check CHECK (((encrypted_email IS NULL) OR (octet_length(encrypted_email) > 0))),
    CONSTRAINT supplier_contacts_encrypted_name_check CHECK ((octet_length(encrypted_name) > 0)),
    CONSTRAINT supplier_contacts_encrypted_phone_check CHECK ((octet_length(encrypted_phone) > 0)),
    CONSTRAINT supplier_contacts_key_reference_check CHECK ((length(key_reference) > 0))
);

ALTER TABLE ONLY public.supplier_contacts FORCE ROW LEVEL SECURITY;


--
-- Name: suppliers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.suppliers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    contact_ref text NOT NULL,
    delivery_channel text NOT NULL,
    send_mode text NOT NULL,
    mode_enabled_at timestamp with time zone,
    confirmed_batch_count integer DEFAULT 0 NOT NULL,
    confirmation_due_rule text NOT NULL,
    template_asset_id uuid,
    last_room_fingerprint text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    confirmation_due_minutes integer,
    mutation_revision bigint DEFAULT 0 NOT NULL,
    current_template_version_id uuid,
    CONSTRAINT suppliers_confirmation_due_minutes_check CHECK (((confirmation_due_minutes >= 30) AND (confirmation_due_minutes <= 1440))),
    CONSTRAINT suppliers_confirmed_batch_count_check CHECK ((confirmed_batch_count >= 0)),
    CONSTRAINT suppliers_kind_check CHECK ((kind = ANY (ARRAY['supplier'::text, 'self'::text, '3pl'::text]))),
    CONSTRAINT suppliers_mutation_revision_check CHECK (((mutation_revision >= 0) AND (mutation_revision <= '9007199254740991'::bigint)))
);

ALTER TABLE ONLY public.suppliers FORCE ROW LEVEL SECURITY;


--
-- Name: supplier_dispatch_sources; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.supplier_dispatch_sources WITH (security_invoker='true') AS
 SELECT s.seller_id,
    s.id AS supplier_id,
        CASE
            WHEN (s.kind = 'self'::text) THEN 'workplace'::text
            ELSE COALESCE(h.set_by, 'seller'::text)
        END AS source,
        CASE
            WHEN (s.kind = 'self'::text) THEN w.id
            ELSE h.id
        END AS schedule_id
   FROM ((public.suppliers s
     LEFT JOIN public.product_schedules h ON (((h.seller_id = s.seller_id) AND (h.supplier_id = s.id))))
     LEFT JOIN public.product_schedules w ON (((w.seller_id = s.seller_id) AND w.workplace)));


--
-- Name: supplier_dispatch_closed_days; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.supplier_dispatch_closed_days WITH (security_invoker='true') AS
 SELECT d.seller_id,
    d.supplier_id,
    c.id AS closed_day_id
   FROM (public.supplier_dispatch_sources d
     JOIN public.supplier_closed_days c ON (((c.seller_id = d.seller_id) AND (c.retired_at IS NULL) AND
        CASE c.scope
            WHEN 'workplace'::text THEN (d.source = 'workplace'::text)
            WHEN 'all_suppliers'::text THEN (d.source = 'seller'::text)
            ELSE ((d.source = c.set_by) AND (EXISTS ( SELECT 1
               FROM public.supplier_closed_day_targets t
              WHERE ((t.seller_id = c.seller_id) AND (t.closed_day_id = c.id) AND (t.supplier_id = d.supplier_id) AND (t.retired_at IS NULL)))))
        END)));


--
-- Name: supplier_replies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.supplier_replies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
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
    occurred_at timestamp with time zone NOT NULL,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    result text NOT NULL,
    reason text,
    shipment_id uuid,
    photo_asset_id uuid,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT supplier_replies_check CHECK ((((batch_id IS NOT NULL) AND (line_id IS NOT NULL) AND (claim_id IS NULL)) OR ((batch_id IS NULL) AND (line_id IS NULL) AND (claim_id IS NOT NULL)))),
    CONSTRAINT supplier_replies_check1 CHECK ((recorded_at >= occurred_at))
);

ALTER TABLE ONLY public.supplier_replies FORCE ROW LEVEL SECURITY;


--
-- Name: supplier_template_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.supplier_template_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    supplier_id uuid NOT NULL,
    revision bigint NOT NULL,
    previous_version_id uuid,
    rule_format_version integer NOT NULL,
    layout_spec jsonb NOT NULL,
    column_specs jsonb NOT NULL,
    created_by_user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    publish_transaction_id xid8 DEFAULT pg_current_xact_id() NOT NULL,
    CONSTRAINT supplier_template_codec_v1 CHECK (public.so_template_codec_valid(rule_format_version, layout_spec, column_specs)),
    CONSTRAINT supplier_template_versions_revision_check CHECK (((revision >= 1) AND (revision <= '9007199254740991'::bigint)))
);

ALTER TABLE ONLY public.supplier_template_versions FORCE ROW LEVEL SECURITY;


--
-- Name: tracking_reservations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tracking_reservations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    shipment_id uuid NOT NULL,
    tracking_number_key text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.tracking_reservations FORCE ROW LEVEL SECURITY;


--
-- Name: user_consent_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_consent_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    sequence bigint NOT NULL,
    source_signup_receipt_id uuid,
    consent_kind text NOT NULL,
    policy_version text NOT NULL,
    action text NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    source_reconsent_receipt_id uuid,
    CONSTRAINT user_consent_events_action_check CHECK ((action = ANY (ARRAY['agree'::text, 'decline'::text, 'withdraw'::text]))),
    CONSTRAINT user_consent_events_check CHECK ((recorded_at >= occurred_at)),
    CONSTRAINT user_consent_events_check1 CHECK ((num_nonnulls(source_signup_receipt_id, source_reconsent_receipt_id) <= 1)),
    CONSTRAINT user_consent_events_check2 CHECK (((source_reconsent_receipt_id IS NULL) OR (consent_kind = ANY (ARRAY['terms'::text, 'privacy_processing'::text])))),
    CONSTRAINT user_consent_events_consent_kind_check CHECK ((consent_kind = ANY (ARRAY['terms'::text, 'privacy_processing'::text, 'feature_news'::text]))),
    CONSTRAINT user_consent_events_sequence_check CHECK ((sequence > 0))
);

ALTER TABLE ONLY public.user_consent_events FORCE ROW LEVEL SECURITY;


--
-- Name: account_closure_attempts account_closure_attempts_closure_request_id_sequence_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_closure_attempts
    ADD CONSTRAINT account_closure_attempts_closure_request_id_sequence_key UNIQUE (closure_request_id, sequence);


--
-- Name: account_closure_attempts account_closure_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_closure_attempts
    ADD CONSTRAINT account_closure_attempts_pkey PRIMARY KEY (id);


--
-- Name: account_closure_attempts account_closure_attempts_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_closure_attempts
    ADD CONSTRAINT account_closure_attempts_user_id_id_key UNIQUE (user_id, id);


--
-- Name: account_closure_requests account_closure_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_closure_requests
    ADD CONSTRAINT account_closure_requests_pkey PRIMARY KEY (id);


--
-- Name: account_closure_requests account_closure_requests_user_id_id_kakao_connection_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_closure_requests
    ADD CONSTRAINT account_closure_requests_user_id_id_kakao_connection_id_key UNIQUE (user_id, id, kakao_connection_id);


--
-- Name: account_closure_requests account_closure_requests_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_closure_requests
    ADD CONSTRAINT account_closure_requests_user_id_id_key UNIQUE (user_id, id);


--
-- Name: account_closure_requests account_closure_requests_user_id_kakao_connection_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_closure_requests
    ADD CONSTRAINT account_closure_requests_user_id_kakao_connection_id_key UNIQUE (user_id, kakao_connection_id);


--
-- Name: account_leases account_leases_connection_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_leases
    ADD CONSTRAINT account_leases_connection_id_key UNIQUE (connection_id);


--
-- Name: account_leases account_leases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_leases
    ADD CONSTRAINT account_leases_pkey PRIMARY KEY (id);


--
-- Name: account_leases account_leases_seller_id_id_job_id_generation_recovery_epoc_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_leases
    ADD CONSTRAINT account_leases_seller_id_id_job_id_generation_recovery_epoc_key UNIQUE (seller_id, id, job_id, generation, recovery_epoch);


--
-- Name: account_leases account_leases_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_leases
    ADD CONSTRAINT account_leases_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: account_leases account_leases_supplier_connection_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_leases
    ADD CONSTRAINT account_leases_supplier_connection_id_key UNIQUE (supplier_connection_id);


--
-- Name: ai_claims ai_claims_attempt_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_claims
    ADD CONSTRAINT ai_claims_attempt_id_key UNIQUE (attempt_id);


--
-- Name: ai_claims ai_claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_claims
    ADD CONSTRAINT ai_claims_pkey PRIMARY KEY (id);


--
-- Name: ai_claims ai_claims_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_claims
    ADD CONSTRAINT ai_claims_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: ai_claims ai_claims_seller_id_task_id_generation_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_claims
    ADD CONSTRAINT ai_claims_seller_id_task_id_generation_key UNIQUE (seller_id, task_id, generation);


--
-- Name: ai_claims ai_claims_seller_id_task_id_id_runner_device_id_attempt_id__key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_claims
    ADD CONSTRAINT ai_claims_seller_id_task_id_id_runner_device_id_attempt_id__key UNIQUE (seller_id, task_id, id, runner_device_id, attempt_id, generation, expires_at, device_key_generation, recovery_epoch);


--
-- Name: ai_claims ai_claims_seller_id_task_id_id_runner_device_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_claims
    ADD CONSTRAINT ai_claims_seller_id_task_id_id_runner_device_id_key UNIQUE (seller_id, task_id, id, runner_device_id);


--
-- Name: ai_submissions ai_submissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_submissions
    ADD CONSTRAINT ai_submissions_pkey PRIMARY KEY (id);


--
-- Name: ai_submissions ai_submissions_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_submissions
    ADD CONSTRAINT ai_submissions_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: ai_submissions ai_submissions_seller_id_task_id_client_submission_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_submissions
    ADD CONSTRAINT ai_submissions_seller_id_task_id_client_submission_id_key UNIQUE (seller_id, task_id, client_submission_id);


--
-- Name: ai_tasks ai_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT ai_tasks_pkey PRIMARY KEY (id);


--
-- Name: ai_tasks ai_tasks_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT ai_tasks_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: asset_intakes asset_intakes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_intakes
    ADD CONSTRAINT asset_intakes_pkey PRIMARY KEY (id);


--
-- Name: asset_intakes asset_intakes_seller_id_asset_id_intake_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_intakes
    ADD CONSTRAINT asset_intakes_seller_id_asset_id_intake_id_key UNIQUE (seller_id, asset_id, intake_id);


--
-- Name: asset_intakes asset_intakes_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_intakes
    ADD CONSTRAINT asset_intakes_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: asset_order_items asset_order_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_order_items
    ADD CONSTRAINT asset_order_items_pkey PRIMARY KEY (id);


--
-- Name: asset_order_items asset_order_items_seller_id_asset_id_order_item_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_order_items
    ADD CONSTRAINT asset_order_items_seller_id_asset_id_order_item_id_key UNIQUE (seller_id, asset_id, order_item_id);


--
-- Name: asset_order_items asset_order_items_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_order_items
    ADD CONSTRAINT asset_order_items_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: auth_consent_head auth_consent_head_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_consent_head
    ADD CONSTRAINT auth_consent_head_pkey PRIMARY KEY (singleton);


--
-- Name: auth_consent_snapshots auth_consent_snapshots_manifest_digest_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_consent_snapshots
    ADD CONSTRAINT auth_consent_snapshots_manifest_digest_key UNIQUE (manifest_digest);


--
-- Name: auth_consent_snapshots auth_consent_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_consent_snapshots
    ADD CONSTRAINT auth_consent_snapshots_pkey PRIMARY KEY (id);


--
-- Name: auth_local_test_gate auth_local_test_gate_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_local_test_gate
    ADD CONSTRAINT auth_local_test_gate_pkey PRIMARY KEY (singleton);


--
-- Name: batch_handoff_downloads batch_handoff_downloads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_downloads
    ADD CONSTRAINT batch_handoff_downloads_pkey PRIMARY KEY (id);


--
-- Name: batch_handoff_files batch_handoff_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_files
    ADD CONSTRAINT batch_handoff_files_pkey PRIMARY KEY (id);


--
-- Name: batch_preview_assets batch_preview_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_preview_assets
    ADD CONSTRAINT batch_preview_assets_pkey PRIMARY KEY (id);


--
-- Name: batch_preview_assets batch_preview_assets_seller_id_batch_id_batch_revision_asse_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_preview_assets
    ADD CONSTRAINT batch_preview_assets_seller_id_batch_id_batch_revision_asse_key UNIQUE (seller_id, batch_id, batch_revision, asset_id);


--
-- Name: batch_preview_assets batch_preview_assets_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_preview_assets
    ADD CONSTRAINT batch_preview_assets_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: batch_template_line_snapshots batch_template_line_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_template_line_snapshots
    ADD CONSTRAINT batch_template_line_snapshots_pkey PRIMARY KEY (id);


--
-- Name: batch_template_line_snapshots batch_template_line_snapshots_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_template_line_snapshots
    ADD CONSTRAINT batch_template_line_snapshots_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: batch_template_line_snapshots batch_template_line_snapshots_seller_id_snapshot_id_line_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_template_line_snapshots
    ADD CONSTRAINT batch_template_line_snapshots_seller_id_snapshot_id_line_id_key UNIQUE (seller_id, snapshot_id, line_id);


--
-- Name: batch_template_snapshots batch_template_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_template_snapshots
    ADD CONSTRAINT batch_template_snapshots_pkey PRIMARY KEY (id);


--
-- Name: batch_template_snapshots batch_template_snapshots_seller_id_batch_id_batch_revision__key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_template_snapshots
    ADD CONSTRAINT batch_template_snapshots_seller_id_batch_id_batch_revision__key UNIQUE (seller_id, batch_id, batch_revision, id);


--
-- Name: batch_template_snapshots batch_template_snapshots_seller_id_batch_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_template_snapshots
    ADD CONSTRAINT batch_template_snapshots_seller_id_batch_id_id_key UNIQUE (seller_id, batch_id, id);


--
-- Name: batch_template_snapshots batch_template_snapshots_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_template_snapshots
    ADD CONSTRAINT batch_template_snapshots_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: browser_budget_windows browser_budget_windows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.browser_budget_windows
    ADD CONSTRAINT browser_budget_windows_pkey PRIMARY KEY (id);


--
-- Name: browser_budget_windows browser_budget_windows_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.browser_budget_windows
    ADD CONSTRAINT browser_budget_windows_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: browser_budget_windows browser_budget_windows_seller_id_scope_id_window_started_at_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.browser_budget_windows
    ADD CONSTRAINT browser_budget_windows_seller_id_scope_id_window_started_at_key UNIQUE (seller_id, scope_id, window_started_at);


--
-- Name: channel_connections channel_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channel_connections
    ADD CONSTRAINT channel_connections_pkey PRIMARY KEY (id);


--
-- Name: channel_connections channel_connections_sales_source_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channel_connections
    ADD CONSTRAINT channel_connections_sales_source_id_key UNIQUE (sales_source_id);


--
-- Name: channel_connections channel_connections_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channel_connections
    ADD CONSTRAINT channel_connections_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: channel_connections channel_connections_seller_id_provider_external_account_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channel_connections
    ADD CONSTRAINT channel_connections_seller_id_provider_external_account_id_key UNIQUE (seller_id, provider, external_account_id);


--
-- Name: channel_connections channel_connections_seller_id_sales_source_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channel_connections
    ADD CONSTRAINT channel_connections_seller_id_sales_source_id_id_key UNIQUE (seller_id, sales_source_id, id);


--
-- Name: claims claims_channel_round_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT claims_channel_round_key UNIQUE (seller_id, sales_source_id, external_claim_key, order_item_id, kind, claim_round);


--
-- Name: claims claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT claims_pkey PRIMARY KEY (id);


--
-- Name: claims claims_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT claims_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: claims claims_seller_id_order_item_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT claims_seller_id_order_item_id_id_key UNIQUE (seller_id, order_item_id, id);


--
-- Name: collection_checkpoints collection_checkpoints_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_checkpoints
    ADD CONSTRAINT collection_checkpoints_pkey PRIMARY KEY (id);


--
-- Name: collection_checkpoints collection_checkpoints_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_checkpoints
    ADD CONSTRAINT collection_checkpoints_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: collection_checkpoints collection_checkpoints_seller_id_scope_id_operation_kind_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_checkpoints
    ADD CONSTRAINT collection_checkpoints_seller_id_scope_id_operation_kind_key UNIQUE (seller_id, scope_id, operation_kind);


--
-- Name: command_receipts command_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.command_receipts
    ADD CONSTRAINT command_receipts_pkey PRIMARY KEY (id);


--
-- Name: command_receipts command_receipts_seller_id_actor_type_actor_id_operation_ki_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.command_receipts
    ADD CONSTRAINT command_receipts_seller_id_actor_type_actor_id_operation_ki_key UNIQUE (seller_id, actor_type, actor_id, operation_kind, idempotency_key);


--
-- Name: command_receipts command_receipts_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.command_receipts
    ADD CONSTRAINT command_receipts_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: connection_collection_settings connection_collection_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connection_collection_settings
    ADD CONSTRAINT connection_collection_settings_pkey PRIMARY KEY (id);


--
-- Name: connection_collection_settings connection_collection_settings_seller_id_connection_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connection_collection_settings
    ADD CONSTRAINT connection_collection_settings_seller_id_connection_id_key UNIQUE (seller_id, connection_id);


--
-- Name: connection_collection_settings connection_collection_settings_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connection_collection_settings
    ADD CONSTRAINT connection_collection_settings_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: connection_operations connection_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connection_operations
    ADD CONSTRAINT connection_operations_pkey PRIMARY KEY (id);


--
-- Name: connection_operations connection_operations_seller_id_connection_id_operation_kin_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connection_operations
    ADD CONSTRAINT connection_operations_seller_id_connection_id_operation_kin_key UNIQUE (seller_id, connection_id, operation_kind);


--
-- Name: connection_operations connection_operations_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connection_operations
    ADD CONSTRAINT connection_operations_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: credential_secrets credential_secrets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_secrets
    ADD CONSTRAINT credential_secrets_pkey PRIMARY KEY (id);


--
-- Name: credential_secrets credential_secrets_seller_id_connection_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_secrets
    ADD CONSTRAINT credential_secrets_seller_id_connection_id_id_key UNIQUE (seller_id, connection_id, id);


--
-- Name: credential_secrets credential_secrets_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_secrets
    ADD CONSTRAINT credential_secrets_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: credential_secrets credential_secrets_seller_id_supplier_connection_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_secrets
    ADD CONSTRAINT credential_secrets_seller_id_supplier_connection_id_id_key UNIQUE (seller_id, supplier_connection_id, id);


--
-- Name: delivery_attempts delivery_attempt_batch_identity; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT delivery_attempt_batch_identity UNIQUE (seller_id, batch_id, id);


--
-- Name: delivery_attempts delivery_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT delivery_attempts_pkey PRIMARY KEY (id);


--
-- Name: delivery_attempts delivery_attempts_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT delivery_attempts_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: delivery_attempts delivery_mark_event_once; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT delivery_mark_event_once UNIQUE (seller_id, mark_event_id);


--
-- Name: desktop_push_subscriptions desktop_push_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_push_subscriptions
    ADD CONSTRAINT desktop_push_subscriptions_pkey PRIMARY KEY (id);


--
-- Name: desktop_push_subscriptions desktop_push_subscriptions_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_push_subscriptions
    ADD CONSTRAINT desktop_push_subscriptions_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: desktop_push_subscriptions desktop_push_subscriptions_seller_id_user_id_endpoint_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_push_subscriptions
    ADD CONSTRAINT desktop_push_subscriptions_seller_id_user_id_endpoint_hash_key UNIQUE (seller_id, user_id, endpoint_hash);


--
-- Name: desktop_push_subscriptions desktop_push_subscriptions_seller_id_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_push_subscriptions
    ADD CONSTRAINT desktop_push_subscriptions_seller_id_user_id_id_key UNIQUE (seller_id, user_id, id);


--
-- Name: exception_job_evidence exception_job_evidence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_job_evidence
    ADD CONSTRAINT exception_job_evidence_pkey PRIMARY KEY (id);


--
-- Name: exception_job_evidence exception_job_evidence_seller_id_exception_id_job_id_role_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_job_evidence
    ADD CONSTRAINT exception_job_evidence_seller_id_exception_id_job_id_role_key UNIQUE (seller_id, exception_id, job_id, role);


--
-- Name: exception_job_evidence exception_job_evidence_seller_id_exception_id_state_event_i_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_job_evidence
    ADD CONSTRAINT exception_job_evidence_seller_id_exception_id_state_event_i_key UNIQUE (seller_id, exception_id, state_event_id);


--
-- Name: exception_job_evidence exception_job_evidence_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_job_evidence
    ADD CONSTRAINT exception_job_evidence_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: exception_targets exception_targets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_targets
    ADD CONSTRAINT exception_targets_pkey PRIMARY KEY (id);


--
-- Name: exception_targets exception_targets_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_targets
    ADD CONSTRAINT exception_targets_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: exceptions exceptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exceptions
    ADD CONSTRAINT exceptions_pkey PRIMARY KEY (id);


--
-- Name: exceptions exceptions_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exceptions
    ADD CONSTRAINT exceptions_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: execution_scopes execution_scopes_connection_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_scopes
    ADD CONSTRAINT execution_scopes_connection_id_key UNIQUE (connection_id);


--
-- Name: execution_scopes execution_scopes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_scopes
    ADD CONSTRAINT execution_scopes_pkey PRIMARY KEY (id);


--
-- Name: execution_scopes execution_scopes_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_scopes
    ADD CONSTRAINT execution_scopes_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: execution_scopes execution_scopes_supplier_connection_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_scopes
    ADD CONSTRAINT execution_scopes_supplier_connection_id_key UNIQUE (supplier_connection_id);


--
-- Name: execution_windows execution_windows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_windows
    ADD CONSTRAINT execution_windows_pkey PRIMARY KEY (id);


--
-- Name: execution_windows execution_windows_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_windows
    ADD CONSTRAINT execution_windows_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: execution_windows execution_windows_seller_id_scope_id_revision_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_windows
    ADD CONSTRAINT execution_windows_seller_id_scope_id_revision_key UNIQUE (seller_id, scope_id, revision);


--
-- Name: file_assets file_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_assets
    ADD CONSTRAINT file_assets_pkey PRIMARY KEY (id);


--
-- Name: file_assets file_assets_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_assets
    ADD CONSTRAINT file_assets_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: file_inspection_errors file_inspection_errors_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_inspection_errors
    ADD CONSTRAINT file_inspection_errors_id_key UNIQUE (id);


--
-- Name: file_inspection_errors file_inspection_errors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_inspection_errors
    ADD CONSTRAINT file_inspection_errors_pkey PRIMARY KEY (seller_id, asset_id, "position");


--
-- Name: order_form_lines form_selection_source; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_form_lines
    ADD CONSTRAINT form_selection_source UNIQUE (seller_id, form_id, id, sale_option_id);


--
-- Name: fulfillment_runs fulfillment_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fulfillment_runs_pkey PRIMARY KEY (id);


--
-- Name: fulfillment_runs fulfillment_runs_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fulfillment_runs_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: fulfillment_runs fulfillment_runs_seller_id_order_item_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fulfillment_runs_seller_id_order_item_id_id_key UNIQUE (seller_id, order_item_id, id);


--
-- Name: batch_handoff_downloads handoff_download_identity; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_downloads
    ADD CONSTRAINT handoff_download_identity UNIQUE (seller_id, id);


--
-- Name: batch_handoff_files handoff_file_asset_once; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_files
    ADD CONSTRAINT handoff_file_asset_once UNIQUE (seller_id, asset_id);


--
-- Name: batch_handoff_files handoff_file_batch_identity; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_files
    ADD CONSTRAINT handoff_file_batch_identity UNIQUE (seller_id, batch_id, id);


--
-- Name: batch_handoff_files handoff_file_identity; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_files
    ADD CONSTRAINT handoff_file_identity UNIQUE (seller_id, id);


--
-- Name: batch_handoff_files handoff_file_number; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_files
    ADD CONSTRAINT handoff_file_number UNIQUE (seller_id, batch_id, file_no);


--
-- Name: batch_handoff_files handoff_file_prior_once; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_files
    ADD CONSTRAINT handoff_file_prior_once UNIQUE (seller_id, batch_id, prior_file_id);


--
-- Name: human_checks human_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT human_checks_pkey PRIMARY KEY (id);


--
-- Name: human_checks human_checks_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT human_checks_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: image_assets image_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.image_assets
    ADD CONSTRAINT image_assets_pkey PRIMARY KEY (id);


--
-- Name: image_assets image_assets_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.image_assets
    ADD CONSTRAINT image_assets_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: intake_batches intake_batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_batches
    ADD CONSTRAINT intake_batches_pkey PRIMARY KEY (id);


--
-- Name: intake_batches intake_batches_seller_id_file_hash_form_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_batches
    ADD CONSTRAINT intake_batches_seller_id_file_hash_form_version_key UNIQUE (seller_id, file_hash, form_version);


--
-- Name: intake_batches intake_batches_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_batches
    ADD CONSTRAINT intake_batches_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: intake_lines intake_form_choice_once; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_lines
    ADD CONSTRAINT intake_form_choice_once UNIQUE (seller_id, intake_id, source_form_line_id);


--
-- Name: intakes intake_form_source; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT intake_form_source UNIQUE (seller_id, id, order_form_id);


--
-- Name: intake_lines intake_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_lines
    ADD CONSTRAINT intake_lines_pkey PRIMARY KEY (id);


--
-- Name: intake_lines intake_lines_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_lines
    ADD CONSTRAINT intake_lines_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: intake_lines intake_lines_seller_id_intake_id_row_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_lines
    ADD CONSTRAINT intake_lines_seller_id_intake_id_row_number_key UNIQUE (seller_id, intake_id, row_number);


--
-- Name: intakes intakes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT intakes_pkey PRIMARY KEY (id);


--
-- Name: intakes intakes_registered_order_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT intakes_registered_order_id_key UNIQUE (registered_order_id);


--
-- Name: intakes intakes_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT intakes_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: intakes intakes_submission_receipt_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT intakes_submission_receipt_id_key UNIQUE (submission_receipt_id);


--
-- Name: job_attempt_events job_attempt_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempt_events
    ADD CONSTRAINT job_attempt_events_pkey PRIMARY KEY (id);


--
-- Name: job_attempt_events job_attempt_events_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempt_events
    ADD CONSTRAINT job_attempt_events_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: job_attempts job_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempts
    ADD CONSTRAINT job_attempts_pkey PRIMARY KEY (id);


--
-- Name: job_attempts job_attempts_seller_id_id_job_id_lease_id_lease_generation__key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempts
    ADD CONSTRAINT job_attempts_seller_id_id_job_id_lease_id_lease_generation__key UNIQUE (seller_id, id, job_id, lease_id, lease_generation, recovery_epoch, not_after);


--
-- Name: job_attempts job_attempts_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempts
    ADD CONSTRAINT job_attempts_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: job_attempts job_attempts_seller_id_id_runner_device_id_device_key_gener_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempts
    ADD CONSTRAINT job_attempts_seller_id_id_runner_device_id_device_key_gener_key UNIQUE (seller_id, id, runner_device_id, device_key_generation);


--
-- Name: job_attempts job_attempts_seller_id_job_id_sequence_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempts
    ADD CONSTRAINT job_attempts_seller_id_job_id_sequence_key UNIQUE (seller_id, job_id, sequence);


--
-- Name: job_input_snapshots job_input_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_snapshots
    ADD CONSTRAINT job_input_snapshots_pkey PRIMARY KEY (id);


--
-- Name: job_input_snapshots job_input_snapshots_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_snapshots
    ADD CONSTRAINT job_input_snapshots_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: job_input_snapshots job_input_snapshots_seller_id_job_id_input_revision_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_snapshots
    ADD CONSTRAINT job_input_snapshots_seller_id_job_id_input_revision_key UNIQUE (seller_id, job_id, input_revision);


--
-- Name: job_input_snapshots job_input_snapshots_seller_id_job_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_snapshots
    ADD CONSTRAINT job_input_snapshots_seller_id_job_id_key UNIQUE (seller_id, job_id);


--
-- Name: job_input_statuses job_input_statuses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_statuses
    ADD CONSTRAINT job_input_statuses_pkey PRIMARY KEY (id);


--
-- Name: job_input_statuses job_input_statuses_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_statuses
    ADD CONSTRAINT job_input_statuses_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: job_input_statuses job_input_statuses_seller_id_job_id_position_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_statuses
    ADD CONSTRAINT job_input_statuses_seller_id_job_id_position_key UNIQUE (seller_id, job_id, "position");


--
-- Name: job_input_targets job_input_targets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_targets
    ADD CONSTRAINT job_input_targets_pkey PRIMARY KEY (id);


--
-- Name: job_input_targets job_input_targets_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_targets
    ADD CONSTRAINT job_input_targets_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: job_input_targets job_input_targets_seller_id_job_id_input_revision_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_targets
    ADD CONSTRAINT job_input_targets_seller_id_job_id_input_revision_id_key UNIQUE (seller_id, job_id, input_revision, id);


--
-- Name: job_input_targets job_input_targets_seller_id_job_id_order_item_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_targets
    ADD CONSTRAINT job_input_targets_seller_id_job_id_order_item_id_key UNIQUE (seller_id, job_id, order_item_id);


--
-- Name: jobs job_kind_identity; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT job_kind_identity UNIQUE (seller_id, id, kind);


--
-- Name: job_target_observations job_target_observations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_target_observations
    ADD CONSTRAINT job_target_observations_pkey PRIMARY KEY (id);


--
-- Name: job_target_observations job_target_observations_seller_id_attempt_id_replay_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_target_observations
    ADD CONSTRAINT job_target_observations_seller_id_attempt_id_replay_key_key UNIQUE (seller_id, attempt_id, replay_key);


--
-- Name: job_target_observations job_target_observations_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_target_observations
    ADD CONSTRAINT job_target_observations_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: job_targets job_targets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_targets
    ADD CONSTRAINT job_targets_pkey PRIMARY KEY (id);


--
-- Name: job_targets job_targets_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_targets
    ADD CONSTRAINT job_targets_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: job_write_permits job_write_permits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT job_write_permits_pkey PRIMARY KEY (id);


--
-- Name: job_write_permits job_write_permits_receipt_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT job_write_permits_receipt_id_key UNIQUE (receipt_id);


--
-- Name: job_write_permits job_write_permits_seller_id_attempt_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT job_write_permits_seller_id_attempt_id_key UNIQUE (seller_id, attempt_id);


--
-- Name: job_write_permits job_write_permits_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT job_write_permits_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: jobs jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_pkey PRIMARY KEY (id);


--
-- Name: jobs jobs_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: jobs jobs_seller_id_kind_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_seller_id_kind_idempotency_key_key UNIQUE (seller_id, kind, idempotency_key);


--
-- Name: kakao_connections kakao_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kakao_connections
    ADD CONSTRAINT kakao_connections_pkey PRIMARY KEY (id);


--
-- Name: kakao_connections kakao_connections_user_id_id_generation_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kakao_connections
    ADD CONSTRAINT kakao_connections_user_id_id_generation_key UNIQUE (user_id, id, generation);


--
-- Name: kakao_connections kakao_connections_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kakao_connections
    ADD CONSTRAINT kakao_connections_user_id_id_key UNIQUE (user_id, id);


--
-- Name: kakao_connections kakao_connections_user_id_provider_app_ref_generation_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kakao_connections
    ADD CONSTRAINT kakao_connections_user_id_provider_app_ref_generation_key UNIQUE (user_id, provider_app_ref, generation);


--
-- Name: kakao_unlink_inbox kakao_unlink_inbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kakao_unlink_inbox
    ADD CONSTRAINT kakao_unlink_inbox_pkey PRIMARY KEY (id);


--
-- Name: kakao_unlink_inbox kakao_unlink_inbox_provider_app_ref_user_id_observed_genera_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kakao_unlink_inbox
    ADD CONSTRAINT kakao_unlink_inbox_provider_app_ref_user_id_observed_genera_key UNIQUE (provider_app_ref, user_id, observed_generation, referrer_type);


--
-- Name: kakao_unlink_inbox kakao_unlink_inbox_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kakao_unlink_inbox
    ADD CONSTRAINT kakao_unlink_inbox_user_id_id_key UNIQUE (user_id, id);


--
-- Name: local_identity_verifications local_identity_verifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.local_identity_verifications
    ADD CONSTRAINT local_identity_verifications_pkey PRIMARY KEY (id);


--
-- Name: local_identity_verifications local_identity_verifications_result_session_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.local_identity_verifications
    ADD CONSTRAINT local_identity_verifications_result_session_id_key UNIQUE (result_session_id);


--
-- Name: local_identity_verifications local_identity_verifications_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.local_identity_verifications
    ADD CONSTRAINT local_identity_verifications_user_id_id_key UNIQUE (user_id, id);


--
-- Name: mapping_proposals mapping_proposals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_proposals
    ADD CONSTRAINT mapping_proposals_pkey PRIMARY KEY (id);


--
-- Name: mapping_proposals mapping_proposals_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_proposals
    ADD CONSTRAINT mapping_proposals_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: mapping_proposals mapping_proposals_seller_id_listing_id_candidate_option_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_proposals
    ADD CONSTRAINT mapping_proposals_seller_id_listing_id_candidate_option_id_key UNIQUE (seller_id, listing_id, candidate_option_id);


--
-- Name: mapping_rules mapping_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_rules
    ADD CONSTRAINT mapping_rules_pkey PRIMARY KEY (id);


--
-- Name: mapping_rules mapping_rules_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_rules
    ADD CONSTRAINT mapping_rules_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: mapping_rules mapping_rules_seller_id_id_listing_id_sale_option_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_rules
    ADD CONSTRAINT mapping_rules_seller_id_id_listing_id_sale_option_id_key UNIQUE (seller_id, id, listing_id, sale_option_id);


--
-- Name: mapping_rules mapping_rules_seller_id_id_sale_option_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_rules
    ADD CONSTRAINT mapping_rules_seller_id_id_sale_option_id_key UNIQUE (seller_id, id, sale_option_id);


--
-- Name: notification_deliveries notification_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_deliveries
    ADD CONSTRAINT notification_deliveries_pkey PRIMARY KEY (id);


--
-- Name: notification_deliveries notification_deliveries_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_deliveries
    ADD CONSTRAINT notification_deliveries_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_seller_id_event_id_recipient_user_id_kind_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_seller_id_event_id_recipient_user_id_kind_key UNIQUE (seller_id, event_id, recipient_user_id, kind);


--
-- Name: notifications notifications_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: notifications notifications_seller_id_recipient_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_seller_id_recipient_user_id_id_key UNIQUE (seller_id, recipient_user_id, id);


--
-- Name: oidc_login_transactions oidc_login_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oidc_login_transactions
    ADD CONSTRAINT oidc_login_transactions_pkey PRIMARY KEY (id);


--
-- Name: oidc_login_transactions oidc_login_transactions_state_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oidc_login_transactions
    ADD CONSTRAINT oidc_login_transactions_state_hash_key UNIQUE (state_hash);


--
-- Name: option_components option_components_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_components
    ADD CONSTRAINT option_components_pkey PRIMARY KEY (id);


--
-- Name: option_components option_components_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_components
    ADD CONSTRAINT option_components_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: option_components option_components_seller_id_sale_option_id_sku_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_components
    ADD CONSTRAINT option_components_seller_id_sale_option_id_sku_id_key UNIQUE (seller_id, sale_option_id, sku_id);


--
-- Name: option_cost_versions option_cost_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_cost_versions
    ADD CONSTRAINT option_cost_versions_pkey PRIMARY KEY (id);


--
-- Name: option_cost_versions option_cost_versions_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_cost_versions
    ADD CONSTRAINT option_cost_versions_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: option_cost_versions option_cost_versions_seller_id_sale_option_id_effective_fro_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_cost_versions
    ADD CONSTRAINT option_cost_versions_seller_id_sale_option_id_effective_fro_key UNIQUE (seller_id, sale_option_id, effective_from);


--
-- Name: option_cost_versions option_cost_versions_seller_id_sale_option_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_cost_versions
    ADD CONSTRAINT option_cost_versions_seller_id_sale_option_id_id_key UNIQUE (seller_id, sale_option_id, id);


--
-- Name: order_form_lines order_form_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_form_lines
    ADD CONSTRAINT order_form_lines_pkey PRIMARY KEY (id);


--
-- Name: order_form_lines order_form_lines_seller_id_form_id_listing_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_form_lines
    ADD CONSTRAINT order_form_lines_seller_id_form_id_listing_id_key UNIQUE (seller_id, form_id, listing_id);


--
-- Name: order_form_lines order_form_lines_seller_id_form_id_position_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_form_lines
    ADD CONSTRAINT order_form_lines_seller_id_form_id_position_key UNIQUE (seller_id, form_id, "position");


--
-- Name: order_form_lines order_form_lines_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_form_lines
    ADD CONSTRAINT order_form_lines_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: order_forms order_forms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_forms
    ADD CONSTRAINT order_forms_pkey PRIMARY KEY (id);


--
-- Name: order_forms order_forms_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_forms
    ADD CONSTRAINT order_forms_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: order_forms order_forms_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_forms
    ADD CONSTRAINT order_forms_token_hash_key UNIQUE (token_hash);


--
-- Name: order_items order_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);


--
-- Name: order_items order_items_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: order_items order_items_seller_id_sales_source_id_external_order_item_i_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_seller_id_sales_source_id_external_order_item_i_key UNIQUE (seller_id, sales_source_id, external_order_item_id);


--
-- Name: order_recipients order_recipients_order_item_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_recipients
    ADD CONSTRAINT order_recipients_order_item_id_key UNIQUE (order_item_id);


--
-- Name: order_recipients order_recipients_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_recipients
    ADD CONSTRAINT order_recipients_pkey PRIMARY KEY (id);


--
-- Name: order_recipients order_recipients_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_recipients
    ADD CONSTRAINT order_recipients_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: orders orders_intake_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_intake_id_key UNIQUE (intake_id);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);


--
-- Name: orders orders_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: orders orders_seller_id_sales_source_id_external_order_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_seller_id_sales_source_id_external_order_id_key UNIQUE (seller_id, sales_source_id, external_order_id);


--
-- Name: orders orders_seller_id_sales_source_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_seller_id_sales_source_id_id_key UNIQUE (seller_id, sales_source_id, id);


--
-- Name: outbox_events outbox_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outbox_events
    ADD CONSTRAINT outbox_events_pkey PRIMARY KEY (id);


--
-- Name: outbox_events outbox_events_seller_id_event_id_topic_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outbox_events
    ADD CONSTRAINT outbox_events_seller_id_event_id_topic_key UNIQUE (seller_id, event_id, topic);


--
-- Name: outbox_events outbox_events_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outbox_events
    ADD CONSTRAINT outbox_events_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: platform_control platform_control_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_control
    ADD CONSTRAINT platform_control_pkey PRIMARY KEY (id);


--
-- Name: platform_control platform_control_singleton_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_control
    ADD CONSTRAINT platform_control_singleton_key_key UNIQUE (singleton_key);


--
-- Name: po_assignments po_assignments_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT po_assignments_id_key UNIQUE (id);


--
-- Name: po_assignments po_assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT po_assignments_pkey PRIMARY KEY (seller_id, order_item_id);


--
-- Name: po_assignments po_assignments_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT po_assignments_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: po_exclusion_template_columns po_exclusion_template_columns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusion_template_columns
    ADD CONSTRAINT po_exclusion_template_columns_pkey PRIMARY KEY (id);


--
-- Name: po_exclusion_template_columns po_exclusion_template_columns_seller_id_exclusion_id_templa_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusion_template_columns
    ADD CONSTRAINT po_exclusion_template_columns_seller_id_exclusion_id_templa_key UNIQUE (seller_id, exclusion_id, template_version_id, column_position);


--
-- Name: po_exclusion_template_columns po_exclusion_template_columns_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusion_template_columns
    ADD CONSTRAINT po_exclusion_template_columns_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: po_exclusions po_exclusions_line_once; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT po_exclusions_line_once UNIQUE NULLS NOT DISTINCT (seller_id, batch_id, order_item_id, line_id);


--
-- Name: po_exclusions po_exclusions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT po_exclusions_pkey PRIMARY KEY (id);


--
-- Name: po_exclusions po_exclusions_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT po_exclusions_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: po_lines po_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT po_lines_pkey PRIMARY KEY (id);


--
-- Name: po_lines po_lines_seller_id_batch_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT po_lines_seller_id_batch_id_id_key UNIQUE (seller_id, batch_id, id);


--
-- Name: po_lines po_lines_seller_id_batch_id_order_item_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT po_lines_seller_id_batch_id_order_item_id_id_key UNIQUE (seller_id, batch_id, order_item_id, id);


--
-- Name: po_lines po_lines_seller_id_fulfillment_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT po_lines_seller_id_fulfillment_id_id_key UNIQUE (seller_id, fulfillment_id, id);


--
-- Name: po_lines po_lines_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT po_lines_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: portal_grants portal_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT portal_grants_pkey PRIMARY KEY (id);


--
-- Name: portal_grants portal_grants_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT portal_grants_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: portal_grants portal_grants_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT portal_grants_token_hash_key UNIQUE (token_hash);


--
-- Name: product_schedules product_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_schedules
    ADD CONSTRAINT product_schedules_pkey PRIMARY KEY (id);


--
-- Name: product_schedules product_schedules_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_schedules
    ADD CONSTRAINT product_schedules_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: product_schedules product_schedules_seller_id_product_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_schedules
    ADD CONSTRAINT product_schedules_seller_id_product_id_id_key UNIQUE (seller_id, product_id, id);


--
-- Name: products products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (id);


--
-- Name: products products_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: purchase_orders purchase_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_pkey PRIMARY KEY (id);


--
-- Name: purchase_orders purchase_orders_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: purchase_orders purchase_orders_seller_id_send_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_seller_id_send_idempotency_key_key UNIQUE (seller_id, send_idempotency_key);


--
-- Name: purchase_orders purchase_orders_seller_id_supplier_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_seller_id_supplier_id_id_key UNIQUE (seller_id, supplier_id, id);


--
-- Name: read_snapshot_connection_rows read_snapshot_connection_rows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_connection_rows
    ADD CONSTRAINT read_snapshot_connection_rows_pkey PRIMARY KEY (id);


--
-- Name: read_snapshot_connection_rows read_snapshot_connection_rows_seller_id_snapshot_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_connection_rows
    ADD CONSTRAINT read_snapshot_connection_rows_seller_id_snapshot_id_id_key UNIQUE (seller_id, snapshot_id, id);


--
-- Name: read_snapshot_connection_rows read_snapshot_connection_rows_seller_id_snapshot_id_positio_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_connection_rows
    ADD CONSTRAINT read_snapshot_connection_rows_seller_id_snapshot_id_positio_key UNIQUE (seller_id, snapshot_id, "position");


--
-- Name: read_snapshot_connection_rows read_snapshot_connection_rows_seller_id_snapshot_id_sales_s_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_connection_rows
    ADD CONSTRAINT read_snapshot_connection_rows_seller_id_snapshot_id_sales_s_key UNIQUE (seller_id, snapshot_id, sales_source_id, key_domain, key_digest);


--
-- Name: read_snapshot_coverage read_snapshot_coverage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_coverage
    ADD CONSTRAINT read_snapshot_coverage_pkey PRIMARY KEY (id);


--
-- Name: read_snapshot_dispatch_items read_snapshot_dispatch_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_dispatch_items
    ADD CONSTRAINT read_snapshot_dispatch_items_pkey PRIMARY KEY (id);


--
-- Name: read_snapshot_dispatch_items read_snapshot_dispatch_items_seller_id_snapshot_id_batch_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_dispatch_items
    ADD CONSTRAINT read_snapshot_dispatch_items_seller_id_snapshot_id_batch_id_key UNIQUE (seller_id, snapshot_id, batch_id, order_item_id);


--
-- Name: read_snapshot_dispatches read_snapshot_dispatches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_dispatches
    ADD CONSTRAINT read_snapshot_dispatches_pkey PRIMARY KEY (id);


--
-- Name: read_snapshot_dispatches read_snapshot_dispatches_seller_id_snapshot_id_batch_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_dispatches
    ADD CONSTRAINT read_snapshot_dispatches_seller_id_snapshot_id_batch_id_key UNIQUE (seller_id, snapshot_id, batch_id);


--
-- Name: read_snapshot_dispatches read_snapshot_dispatches_seller_id_snapshot_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_dispatches
    ADD CONSTRAINT read_snapshot_dispatches_seller_id_snapshot_id_id_key UNIQUE (seller_id, snapshot_id, id);


--
-- Name: read_snapshot_excluded_orders read_snapshot_excluded_once; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_excluded_orders
    ADD CONSTRAINT read_snapshot_excluded_once UNIQUE (seller_id, snapshot_id, order_item_id);


--
-- Name: read_snapshot_excluded_orders read_snapshot_excluded_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_excluded_orders
    ADD CONSTRAINT read_snapshot_excluded_orders_pkey PRIMARY KEY (id);


--
-- Name: read_snapshot_product_list_items read_snapshot_product_list_it_seller_id_snapshot_id_product_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_product_list_items
    ADD CONSTRAINT read_snapshot_product_list_it_seller_id_snapshot_id_product_key UNIQUE (seller_id, snapshot_id, product_id);


--
-- Name: read_snapshot_product_list_items read_snapshot_product_list_it_seller_id_snapshot_id_registe_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_product_list_items
    ADD CONSTRAINT read_snapshot_product_list_it_seller_id_snapshot_id_registe_key UNIQUE (seller_id, snapshot_id, registered_position);


--
-- Name: read_snapshot_product_list_items read_snapshot_product_list_it_seller_id_snapshot_id_urgent__key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_product_list_items
    ADD CONSTRAINT read_snapshot_product_list_it_seller_id_snapshot_id_urgent__key UNIQUE (seller_id, snapshot_id, urgent_position);


--
-- Name: read_snapshot_product_list_items read_snapshot_product_list_it_seller_id_snapshot_id_work_po_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_product_list_items
    ADD CONSTRAINT read_snapshot_product_list_it_seller_id_snapshot_id_work_po_key UNIQUE (seller_id, snapshot_id, work_position);


--
-- Name: read_snapshot_product_list_items read_snapshot_product_list_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_product_list_items
    ADD CONSTRAINT read_snapshot_product_list_items_pkey PRIMARY KEY (id);


--
-- Name: read_snapshot_product_list_items read_snapshot_product_list_items_seller_id_snapshot_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_product_list_items
    ADD CONSTRAINT read_snapshot_product_list_items_seller_id_snapshot_id_id_key UNIQUE (seller_id, snapshot_id, id);


--
-- Name: read_snapshot_products read_snapshot_products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_products
    ADD CONSTRAINT read_snapshot_products_pkey PRIMARY KEY (id);


--
-- Name: read_snapshot_products read_snapshot_products_seller_id_snapshot_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_products
    ADD CONSTRAINT read_snapshot_products_seller_id_snapshot_id_id_key UNIQUE (seller_id, snapshot_id, id);


--
-- Name: read_snapshot_products read_snapshot_products_seller_id_snapshot_id_product_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_products
    ADD CONSTRAINT read_snapshot_products_seller_id_snapshot_id_product_id_key UNIQUE (seller_id, snapshot_id, product_id);


--
-- Name: read_snapshot_products read_snapshot_products_seller_id_snapshot_id_registered_pos_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_products
    ADD CONSTRAINT read_snapshot_products_seller_id_snapshot_id_registered_pos_key UNIQUE (seller_id, snapshot_id, registered_position);


--
-- Name: read_snapshot_products read_snapshot_products_seller_id_snapshot_id_urgent_positio_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_products
    ADD CONSTRAINT read_snapshot_products_seller_id_snapshot_id_urgent_positio_key UNIQUE (seller_id, snapshot_id, urgent_position);


--
-- Name: read_snapshot_products read_snapshot_products_seller_id_snapshot_id_work_position_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_products
    ADD CONSTRAINT read_snapshot_products_seller_id_snapshot_id_work_position_key UNIQUE (seller_id, snapshot_id, work_position);


--
-- Name: read_snapshot_tasks read_snapshot_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_tasks
    ADD CONSTRAINT read_snapshot_tasks_pkey PRIMARY KEY (id);


--
-- Name: read_snapshot_tasks read_snapshot_tasks_seller_id_snapshot_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_tasks
    ADD CONSTRAINT read_snapshot_tasks_seller_id_snapshot_id_id_key UNIQUE (seller_id, snapshot_id, id);


--
-- Name: read_snapshot_tasks read_snapshot_tasks_seller_id_snapshot_id_position_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_tasks
    ADD CONSTRAINT read_snapshot_tasks_seller_id_snapshot_id_position_key UNIQUE (seller_id, snapshot_id, "position");


--
-- Name: read_snapshot_tasks read_snapshot_tasks_target_once; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_tasks
    ADD CONSTRAINT read_snapshot_tasks_target_once UNIQUE NULLS NOT DISTINCT (seller_id, snapshot_id, action_key, target_kind, target_key, supplier_id);


--
-- Name: read_snapshot_tokens read_snapshot_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_tokens
    ADD CONSTRAINT read_snapshot_tokens_pkey PRIMARY KEY (id);


--
-- Name: read_snapshot_tokens read_snapshot_tokens_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_tokens
    ADD CONSTRAINT read_snapshot_tokens_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: read_snapshots read_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshots
    ADD CONSTRAINT read_snapshots_pkey PRIMARY KEY (id);


--
-- Name: read_snapshots read_snapshots_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshots
    ADD CONSTRAINT read_snapshots_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: reconsent_command_receipts reconsent_command_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconsent_command_receipts
    ADD CONSTRAINT reconsent_command_receipts_pkey PRIMARY KEY (id);


--
-- Name: reconsent_command_receipts reconsent_command_receipts_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconsent_command_receipts
    ADD CONSTRAINT reconsent_command_receipts_user_id_id_key UNIQUE (user_id, id);


--
-- Name: reconsent_command_receipts reconsent_command_receipts_user_id_operation_kind_idempoten_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconsent_command_receipts
    ADD CONSTRAINT reconsent_command_receipts_user_id_operation_kind_idempoten_key UNIQUE (user_id, operation_kind, idempotency_key);


--
-- Name: reconsent_command_receipts reconsent_command_receipts_user_id_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconsent_command_receipts
    ADD CONSTRAINT reconsent_command_receipts_user_id_seller_id_id_key UNIQUE (user_id, seller_id, id);


--
-- Name: retention_steps retention_steps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.retention_steps
    ADD CONSTRAINT retention_steps_pkey PRIMARY KEY (id);


--
-- Name: retention_steps retention_steps_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.retention_steps
    ADD CONSTRAINT retention_steps_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: retention_steps retention_steps_seller_id_target_kind_target_id_stage_basis_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.retention_steps
    ADD CONSTRAINT retention_steps_seller_id_target_kind_target_id_stage_basis_key UNIQUE (seller_id, target_kind, target_id, stage, basis_at, basis_event_key);


--
-- Name: runner_commands runner_commands_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT runner_commands_pkey PRIMARY KEY (id);


--
-- Name: runner_commands runner_commands_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT runner_commands_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: runner_commands runner_commands_seller_id_issuance_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT runner_commands_seller_id_issuance_key_key UNIQUE (seller_id, issuance_key);


--
-- Name: runner_commands runner_commands_seller_id_runner_device_id_device_key_gener_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT runner_commands_seller_id_runner_device_id_device_key_gener_key UNIQUE (seller_id, runner_device_id, device_key_generation, recovery_epoch, issuance_key);


--
-- Name: runner_devices runner_devices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_devices
    ADD CONSTRAINT runner_devices_pkey PRIMARY KEY (id);


--
-- Name: runner_devices runner_devices_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_devices
    ADD CONSTRAINT runner_devices_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: runner_devices runner_devices_seller_id_id_key_generation_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_devices
    ADD CONSTRAINT runner_devices_seller_id_id_key_generation_key UNIQUE (seller_id, id, key_generation);


--
-- Name: runner_registrations runner_registrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_registrations
    ADD CONSTRAINT runner_registrations_pkey PRIMARY KEY (id);


--
-- Name: runner_registrations runner_registrations_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_registrations
    ADD CONSTRAINT runner_registrations_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: runner_scope_login_reports runner_scope_login_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_scope_login_reports
    ADD CONSTRAINT runner_scope_login_reports_pkey PRIMARY KEY (id);


--
-- Name: runner_scope_login_reports runner_scope_login_reports_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_scope_login_reports
    ADD CONSTRAINT runner_scope_login_reports_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: runner_scope_login_reports runner_scope_login_reports_seller_id_scope_id_device_id_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_scope_login_reports
    ADD CONSTRAINT runner_scope_login_reports_seller_id_scope_id_device_id_key_key UNIQUE (seller_id, scope_id, device_id, key_generation, recovery_epoch);


--
-- Name: sale_option_supplier_items sale_option_supplier_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_option_supplier_items
    ADD CONSTRAINT sale_option_supplier_items_pkey PRIMARY KEY (id);


--
-- Name: sale_option_supplier_items sale_option_supplier_items_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_option_supplier_items
    ADD CONSTRAINT sale_option_supplier_items_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: sale_option_supplier_items sale_option_supplier_items_seller_id_sale_option_id_supplie_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_option_supplier_items
    ADD CONSTRAINT sale_option_supplier_items_seller_id_sale_option_id_supplie_key UNIQUE (seller_id, sale_option_id, supplier_id);


--
-- Name: sale_options sale_options_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_options
    ADD CONSTRAINT sale_options_pkey PRIMARY KEY (id);


--
-- Name: sale_options sale_options_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_options
    ADD CONSTRAINT sale_options_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: sale_options sale_options_seller_id_product_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_options
    ADD CONSTRAINT sale_options_seller_id_product_id_id_key UNIQUE (seller_id, product_id, id);


--
-- Name: sales_listings sales_listings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_listings
    ADD CONSTRAINT sales_listings_pkey PRIMARY KEY (id);


--
-- Name: sales_listings sales_listings_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_listings
    ADD CONSTRAINT sales_listings_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: sales_listings sales_listings_seller_id_sales_source_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_listings
    ADD CONSTRAINT sales_listings_seller_id_sales_source_id_id_key UNIQUE (seller_id, sales_source_id, id);


--
-- Name: sales_listings sales_listings_seller_id_sales_source_id_source_listing_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_listings
    ADD CONSTRAINT sales_listings_seller_id_sales_source_id_source_listing_key_key UNIQUE (seller_id, sales_source_id, source_listing_key);


--
-- Name: sales_sources sales_sources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_sources
    ADD CONSTRAINT sales_sources_pkey PRIMARY KEY (id);


--
-- Name: sales_sources sales_sources_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_sources
    ADD CONSTRAINT sales_sources_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: schedule_default_slots schedule_default_slots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_default_slots
    ADD CONSTRAINT schedule_default_slots_pkey PRIMARY KEY (id);


--
-- Name: schedule_default_slots schedule_default_slots_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_default_slots
    ADD CONSTRAINT schedule_default_slots_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: schedule_default_slots schedule_default_slots_seller_id_settings_id_local_time_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_default_slots
    ADD CONSTRAINT schedule_default_slots_seller_id_settings_id_local_time_key UNIQUE (seller_id, settings_id, local_time) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: schedule_default_slots schedule_default_slots_seller_id_settings_id_position_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_default_slots
    ADD CONSTRAINT schedule_default_slots_seller_id_settings_id_position_key UNIQUE (seller_id, settings_id, "position") DEFERRABLE INITIALLY DEFERRED;


--
-- Name: schedule_occurrences schedule_occurrences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_occurrences
    ADD CONSTRAINT schedule_occurrences_pkey PRIMARY KEY (id);


--
-- Name: schedule_occurrences schedule_occurrences_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_occurrences
    ADD CONSTRAINT schedule_occurrences_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: schedule_occurrences schedule_occurrences_seller_id_schedule_id_scheduled_at_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_occurrences
    ADD CONSTRAINT schedule_occurrences_seller_id_schedule_id_scheduled_at_key UNIQUE (seller_id, schedule_id, scheduled_at);


--
-- Name: schedule_settings schedule_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_settings
    ADD CONSTRAINT schedule_settings_pkey PRIMARY KEY (id);


--
-- Name: schedule_settings schedule_settings_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_settings
    ADD CONSTRAINT schedule_settings_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: schedule_settings schedule_settings_seller_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_settings
    ADD CONSTRAINT schedule_settings_seller_id_key UNIQUE (seller_id);


--
-- Name: schedule_slots schedule_slots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_slots
    ADD CONSTRAINT schedule_slots_pkey PRIMARY KEY (id);


--
-- Name: schedule_slots schedule_slots_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_slots
    ADD CONSTRAINT schedule_slots_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: schedule_slots schedule_slots_seller_id_schedule_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_slots
    ADD CONSTRAINT schedule_slots_seller_id_schedule_id_id_key UNIQUE (seller_id, schedule_id, id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: seller_home_visits seller_home_visits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_home_visits
    ADD CONSTRAINT seller_home_visits_pkey PRIMARY KEY (seller_id);


--
-- Name: seller_sessions seller_sessions_local_identity_verification_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT seller_sessions_local_identity_verification_id_key UNIQUE (local_identity_verification_id);


--
-- Name: seller_sessions seller_sessions_login_transaction_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT seller_sessions_login_transaction_id_key UNIQUE (login_transaction_id);


--
-- Name: seller_sessions seller_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT seller_sessions_pkey PRIMARY KEY (id);


--
-- Name: seller_sessions seller_sessions_reconsent_receipt_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT seller_sessions_reconsent_receipt_id_key UNIQUE (reconsent_receipt_id);


--
-- Name: seller_sessions seller_sessions_signup_receipt_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT seller_sessions_signup_receipt_id_key UNIQUE (signup_receipt_id);


--
-- Name: seller_sessions seller_sessions_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT seller_sessions_token_hash_key UNIQUE (token_hash);


--
-- Name: seller_sessions seller_sessions_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT seller_sessions_user_id_id_key UNIQUE (user_id, id);


--
-- Name: sellers sellers_owner_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sellers
    ADD CONSTRAINT sellers_owner_user_id_id_key UNIQUE (owner_user_id, id);


--
-- Name: sellers sellers_owner_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sellers
    ADD CONSTRAINT sellers_owner_user_id_key UNIQUE (owner_user_id);


--
-- Name: sellers sellers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sellers
    ADD CONSTRAINT sellers_pkey PRIMARY KEY (id);


--
-- Name: runner_commands session_check_sequence_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT session_check_sequence_unique UNIQUE (check_sequence);


--
-- Name: share_attempts share_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT share_attempts_pkey PRIMARY KEY (id);


--
-- Name: share_attempts share_attempts_seller_id_batch_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT share_attempts_seller_id_batch_id_id_key UNIQUE (seller_id, batch_id, id);


--
-- Name: share_attempts share_attempts_seller_id_claim_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT share_attempts_seller_id_claim_id_id_key UNIQUE (seller_id, claim_id, id);


--
-- Name: share_attempts share_attempts_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT share_attempts_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: shipments shipments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_pkey PRIMARY KEY (id);


--
-- Name: shipments shipments_seller_id_fulfillment_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_seller_id_fulfillment_id_id_key UNIQUE (seller_id, fulfillment_id, id);


--
-- Name: shipments shipments_seller_id_fulfillment_id_revision_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_seller_id_fulfillment_id_revision_key UNIQUE (seller_id, fulfillment_id, revision);


--
-- Name: shipments shipments_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: shipments shipments_seller_id_id_tracking_number_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_seller_id_id_tracking_number_key_key UNIQUE (seller_id, id, tracking_number_key);


--
-- Name: signup_command_receipts signup_command_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signup_command_receipts
    ADD CONSTRAINT signup_command_receipts_pkey PRIMARY KEY (id);


--
-- Name: signup_command_receipts signup_command_receipts_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signup_command_receipts
    ADD CONSTRAINT signup_command_receipts_user_id_id_key UNIQUE (user_id, id);


--
-- Name: signup_command_receipts signup_command_receipts_user_id_operation_kind_idempotency__key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signup_command_receipts
    ADD CONSTRAINT signup_command_receipts_user_id_operation_kind_idempotency__key UNIQUE (user_id, operation_kind, idempotency_key);


--
-- Name: skus skus_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.skus
    ADD CONSTRAINT skus_pkey PRIMARY KEY (id);


--
-- Name: skus skus_seller_id_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.skus
    ADD CONSTRAINT skus_seller_id_code_key UNIQUE (seller_id, code);


--
-- Name: skus skus_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.skus
    ADD CONSTRAINT skus_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: state_events state_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT state_events_pkey PRIMARY KEY (id);


--
-- Name: state_events state_events_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT state_events_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: supplier_closed_day_targets supplier_closed_day_targets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_closed_day_targets
    ADD CONSTRAINT supplier_closed_day_targets_pkey PRIMARY KEY (id);


--
-- Name: supplier_closed_day_targets supplier_closed_day_targets_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_closed_day_targets
    ADD CONSTRAINT supplier_closed_day_targets_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: supplier_closed_days supplier_closed_days_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_closed_days
    ADD CONSTRAINT supplier_closed_days_pkey PRIMARY KEY (id);


--
-- Name: supplier_closed_days supplier_closed_days_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_closed_days
    ADD CONSTRAINT supplier_closed_days_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: supplier_closed_days supplier_closed_days_seller_id_id_scope_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_closed_days
    ADD CONSTRAINT supplier_closed_days_seller_id_id_scope_key UNIQUE (seller_id, id, scope);


--
-- Name: supplier_connections supplier_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_connections
    ADD CONSTRAINT supplier_connections_pkey PRIMARY KEY (id);


--
-- Name: supplier_connections supplier_connections_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_connections
    ADD CONSTRAINT supplier_connections_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: supplier_contacts supplier_contacts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_contacts
    ADD CONSTRAINT supplier_contacts_pkey PRIMARY KEY (id);


--
-- Name: supplier_contacts supplier_contacts_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_contacts
    ADD CONSTRAINT supplier_contacts_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: supplier_contacts supplier_contacts_seller_id_supplier_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_contacts
    ADD CONSTRAINT supplier_contacts_seller_id_supplier_id_key UNIQUE (seller_id, supplier_id);


--
-- Name: supplier_replies supplier_replies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT supplier_replies_pkey PRIMARY KEY (id);


--
-- Name: supplier_replies supplier_replies_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT supplier_replies_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: supplier_template_versions supplier_template_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_template_versions
    ADD CONSTRAINT supplier_template_versions_pkey PRIMARY KEY (id);


--
-- Name: supplier_template_versions supplier_template_versions_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_template_versions
    ADD CONSTRAINT supplier_template_versions_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: supplier_template_versions supplier_template_versions_seller_id_supplier_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_template_versions
    ADD CONSTRAINT supplier_template_versions_seller_id_supplier_id_id_key UNIQUE (seller_id, supplier_id, id);


--
-- Name: supplier_template_versions supplier_template_versions_seller_id_supplier_id_id_revisio_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_template_versions
    ADD CONSTRAINT supplier_template_versions_seller_id_supplier_id_id_revisio_key UNIQUE (seller_id, supplier_id, id, revision, rule_format_version);


--
-- Name: supplier_template_versions supplier_template_versions_seller_id_supplier_id_revision_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_template_versions
    ADD CONSTRAINT supplier_template_versions_seller_id_supplier_id_revision_key UNIQUE (seller_id, supplier_id, revision);


--
-- Name: suppliers suppliers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suppliers
    ADD CONSTRAINT suppliers_pkey PRIMARY KEY (id);


--
-- Name: suppliers suppliers_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suppliers
    ADD CONSTRAINT suppliers_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: tracking_reservations tracking_reservations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tracking_reservations
    ADD CONSTRAINT tracking_reservations_pkey PRIMARY KEY (id);


--
-- Name: tracking_reservations tracking_reservations_seller_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tracking_reservations
    ADD CONSTRAINT tracking_reservations_seller_id_id_key UNIQUE (seller_id, id);


--
-- Name: tracking_reservations tracking_reservations_seller_id_order_item_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tracking_reservations
    ADD CONSTRAINT tracking_reservations_seller_id_order_item_id_key UNIQUE (seller_id, order_item_id);


--
-- Name: tracking_reservations tracking_reservations_seller_id_tracking_number_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tracking_reservations
    ADD CONSTRAINT tracking_reservations_seller_id_tracking_number_key_key UNIQUE (seller_id, tracking_number_key);


--
-- Name: user_consent_events user_consent_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_consent_events
    ADD CONSTRAINT user_consent_events_pkey PRIMARY KEY (id);


--
-- Name: user_consent_events user_consent_events_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_consent_events
    ADD CONSTRAINT user_consent_events_user_id_id_key UNIQUE (user_id, id);


--
-- Name: user_consent_events user_consent_events_user_id_sequence_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_consent_events
    ADD CONSTRAINT user_consent_events_user_id_sequence_key UNIQUE (user_id, sequence);


--
-- Name: users users_auth_subject_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_auth_subject_key UNIQUE (auth_subject);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: batch_preview_assets_seller_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX batch_preview_assets_seller_id_idx ON public.batch_preview_assets USING btree (seller_id);


--
-- Name: batch_template_freeze_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX batch_template_freeze_fk ON public.purchase_orders USING btree (seller_id, id, template_snapshot_id);


--
-- Name: batch_template_line_option; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX batch_template_line_option ON public.batch_template_line_snapshots USING btree (seller_id, sale_option_id);


--
-- Name: batch_template_line_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX batch_template_line_source ON public.batch_template_line_snapshots USING btree (seller_id, batch_id, line_id, order_item_id);


--
-- Name: batch_template_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX batch_template_version ON public.batch_template_snapshots USING btree (seller_id, supplier_id, template_version_id);


--
-- Name: command_share_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX command_share_active ON public.runner_commands USING btree (seller_id, share_attempt_id) WHERE ((kind = ANY (ARRAY['share_kakao_excel'::text, 'share_claim_message'::text])) AND (state = ANY (ARRAY['pending'::text, 'received'::text])) AND (retired_at IS NULL));


--
-- Name: connection_collection_settings_seller_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX connection_collection_settings_seller_id_idx ON public.connection_collection_settings USING btree (seller_id);


--
-- Name: consent_receipt_kind; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX consent_receipt_kind ON public.user_consent_events USING btree (user_id, source_signup_receipt_id, consent_kind) WHERE (source_signup_receipt_id IS NOT NULL);


--
-- Name: cost_one_initial; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX cost_one_initial ON public.option_cost_versions USING btree (seller_id, sale_option_id) WHERE initial_backfill;


--
-- Name: delivery_by_handoff_file; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX delivery_by_handoff_file ON public.delivery_attempts USING btree (seller_id, batch_id, handoff_file_id) WHERE (handoff_file_id IS NOT NULL);


--
-- Name: delivery_provider_event; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX delivery_provider_event ON public.delivery_attempts USING btree (provider_app_ref, provider_event_id) WHERE (provider_event_id IS NOT NULL);


--
-- Name: device_one_unrevoked; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX device_one_unrevoked ON public.runner_devices USING btree (seller_id) WHERE (revoked_at IS NULL);


--
-- Name: exception_collection_open; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX exception_collection_open ON public.exceptions USING btree (seller_id, cause_id, read_operation_kind) WHERE ((state = ANY (ARRAY['열림'::text, '긴급'::text, '담당중'::text, '미룸'::text])) AND (kind = 'collection_delayed'::text));


--
-- Name: exception_job_evidence_seller_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exception_job_evidence_seller_id_idx ON public.exception_job_evidence USING btree (seller_id);


--
-- Name: exception_open_cause; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX exception_open_cause ON public.exceptions USING btree (seller_id, kind, cause_domain, cause_id) WHERE ((state = ANY (ARRAY['열림'::text, '긴급'::text, '담당중'::text, '미룸'::text])) AND (kind <> 'collection_delayed'::text) AND (kind <> 'template_required_missing'::text));


--
-- Name: exception_open_template; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX exception_open_template ON public.exceptions USING btree (seller_id, cause_domain, cause_id, supplier_id) NULLS NOT DISTINCT WHERE ((state = ANY (ARRAY['열림'::text, '긴급'::text, '담당중'::text, '미룸'::text])) AND (kind = 'template_required_missing'::text));


--
-- Name: exceptions_by_supplier; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exceptions_by_supplier ON public.exceptions USING btree (seller_id, supplier_id) WHERE (supplier_id IS NOT NULL);


--
-- Name: exclusion_template_exception; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exclusion_template_exception ON public.po_exclusion_template_columns USING btree (seller_id, exception_id);


--
-- Name: exclusion_template_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exclusion_template_version ON public.po_exclusion_template_columns USING btree (seller_id, supplier_id, template_version_id);


--
-- Name: fk_account_closure_attempts_175; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_account_closure_attempts_175 ON public.account_closure_attempts USING btree (user_id, closure_request_id);


--
-- Name: fk_account_closure_requests_173; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_account_closure_requests_173 ON public.account_closure_requests USING btree (user_id, seller_id);


--
-- Name: fk_account_closure_requests_174; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_account_closure_requests_174 ON public.account_closure_requests USING btree (seller_id, owner_receipt_id);


--
-- Name: fk_account_closure_requests_27; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_account_closure_requests_27 ON public.account_closure_requests USING btree (user_id, kakao_connection_id, connection_generation);


--
-- Name: fk_account_leases_119; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_account_leases_119 ON public.account_leases USING btree (seller_id, connection_id);


--
-- Name: fk_account_leases_120; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_account_leases_120 ON public.account_leases USING btree (seller_id, supplier_connection_id);


--
-- Name: fk_account_leases_121; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_account_leases_121 ON public.account_leases USING btree (seller_id, job_id);


--
-- Name: fk_ai_claims_105; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_ai_claims_105 ON public.ai_claims USING btree (seller_id, runner_device_id);


--
-- Name: fk_ai_submissions_106; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_ai_submissions_106 ON public.ai_submissions USING btree (seller_id, claim_id);


--
-- Name: fk_ai_submissions_107; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_ai_submissions_107 ON public.ai_submissions USING btree (seller_id, runner_device_id);


--
-- Name: fk_ai_submissions_24; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_ai_submissions_24 ON public.ai_submissions USING btree (seller_id, task_id, claim_id, runner_device_id);


--
-- Name: fk_ai_tasks_101; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_ai_tasks_101 ON public.ai_tasks USING btree (seller_id, intake_id);


--
-- Name: fk_ai_tasks_102; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_ai_tasks_102 ON public.ai_tasks USING btree (seller_id, listing_id);


--
-- Name: fk_ai_tasks_103; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_ai_tasks_103 ON public.ai_tasks USING btree (seller_id, current_claim_id);


--
-- Name: fk_ai_tasks_104; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_ai_tasks_104 ON public.ai_tasks USING btree (seller_id, claimed_runner_id);


--
-- Name: fk_ai_tasks_188; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_ai_tasks_188 ON public.ai_tasks USING btree (applied_by, seller_id);


--
-- Name: fk_ai_tasks_19; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_ai_tasks_19 ON public.ai_tasks USING btree (seller_id, id, current_claim_id, claimed_runner_id, claim_attempt_id, claim_generation, claim_expires_at, claim_device_key_generation, claim_recovery_epoch);


--
-- Name: fk_asset_order_items_145; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_asset_order_items_145 ON public.asset_order_items USING btree (seller_id, order_item_id);


--
-- Name: fk_channel_connections_51; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_channel_connections_51 ON public.channel_connections USING btree (seller_id, id, credential_ref);


--
-- Name: fk_channel_connections_53; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_channel_connections_53 ON public.channel_connections USING btree (seller_id, credential_ref);


--
-- Name: fk_claims_46; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_claims_46 ON public.claims USING btree (seller_id, sales_source_id, connection_id);


--
-- Name: fk_claims_47; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_claims_47 ON public.claims USING btree (seller_id, order_item_id, replacement_run_id);


--
-- Name: fk_claims_82; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_claims_82 ON public.claims USING btree (seller_id, connection_id);


--
-- Name: fk_claims_83; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_claims_83 ON public.claims USING btree (seller_id, replacement_run_id);


--
-- Name: fk_delivery_attempts_187; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_delivery_attempts_187 ON public.delivery_attempts USING btree (confirmed_by, seller_id);


--
-- Name: fk_delivery_attempts_49; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_delivery_attempts_49 ON public.delivery_attempts USING btree (seller_id, batch_id, share_attempt_id);


--
-- Name: fk_delivery_attempts_50; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_delivery_attempts_50 ON public.delivery_attempts USING btree (seller_id, claim_id, share_attempt_id);


--
-- Name: fk_delivery_attempts_90; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_delivery_attempts_90 ON public.delivery_attempts USING btree (seller_id, share_attempt_id);


--
-- Name: fk_desktop_push_subscription_177; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_desktop_push_subscription_177 ON public.desktop_push_subscriptions USING btree (user_id, seller_id);


--
-- Name: fk_exception_targets_108; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_exception_targets_108 ON public.exception_targets USING btree (seller_id, exception_id);


--
-- Name: fk_exception_targets_109; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_exception_targets_109 ON public.exception_targets USING btree (seller_id, order_item_id);


--
-- Name: fk_exception_targets_110; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_exception_targets_110 ON public.exception_targets USING btree (seller_id, connection_id);


--
-- Name: fk_exception_targets_111; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_exception_targets_111 ON public.exception_targets USING btree (seller_id, runner_id);


--
-- Name: fk_exceptions_189; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_exceptions_189 ON public.exceptions USING btree (assignee_id, seller_id);


--
-- Name: fk_execution_scopes_68; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_execution_scopes_68 ON public.execution_scopes USING btree (seller_id, connection_id);


--
-- Name: fk_execution_scopes_69; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_execution_scopes_69 ON public.execution_scopes USING btree (seller_id, supplier_connection_id);


--
-- Name: fk_fulfillment_runs_38; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_fulfillment_runs_38 ON public.fulfillment_runs USING btree (seller_id, id, current_shipment_id);


--
-- Name: fk_fulfillment_runs_39; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_fulfillment_runs_39 ON public.fulfillment_runs USING btree (seller_id, order_item_id, replacement_claim_id);


--
-- Name: fk_fulfillment_runs_76; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_fulfillment_runs_76 ON public.fulfillment_runs USING btree (seller_id, supplier_id);


--
-- Name: fk_fulfillment_runs_77; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_fulfillment_runs_77 ON public.fulfillment_runs USING btree (seller_id, replacement_claim_id);


--
-- Name: fk_fulfillment_runs_78; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_fulfillment_runs_78 ON public.fulfillment_runs USING btree (seller_id, prior_run_id);


--
-- Name: fk_fulfillment_runs_79; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_fulfillment_runs_79 ON public.fulfillment_runs USING btree (seller_id, current_shipment_id);


--
-- Name: fk_human_checks_155; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_human_checks_155 ON public.human_checks USING btree (seller_id, job_id);


--
-- Name: fk_human_checks_156; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_human_checks_156 ON public.human_checks USING btree (seller_id, lease_id);


--
-- Name: fk_human_checks_157; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_human_checks_157 ON public.human_checks USING btree (seller_id, runner_device_id);


--
-- Name: fk_human_checks_158; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_human_checks_158 ON public.human_checks USING btree (seller_id, scope_id);


--
-- Name: fk_human_checks_159; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_human_checks_159 ON public.human_checks USING btree (seller_id, evidence_asset_id);


--
-- Name: fk_human_checks_26; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_human_checks_26 ON public.human_checks USING btree (seller_id, attempt_id, runner_device_id, device_key_generation);


--
-- Name: fk_image_assets_144; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_image_assets_144 ON public.image_assets USING btree (seller_id, source_listing_id);


--
-- Name: fk_intake_batches_100; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_intake_batches_100 ON public.intake_batches USING btree (seller_id, original_asset_id);


--
-- Name: fk_intake_lines_98; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_intake_lines_98 ON public.intake_lines USING btree (seller_id, batch_id);


--
-- Name: fk_intake_lines_99; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_intake_lines_99 ON public.intake_lines USING btree (seller_id, sale_option_id);


--
-- Name: fk_intakes_93; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_intakes_93 ON public.intakes USING btree (seller_id, sales_source_id);


--
-- Name: fk_intakes_94; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_intakes_94 ON public.intakes USING btree (seller_id, order_form_id);


--
-- Name: fk_intakes_95; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_intakes_95 ON public.intakes USING btree (seller_id, submission_receipt_id);


--
-- Name: fk_intakes_96; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_intakes_96 ON public.intakes USING btree (seller_id, original_asset_id);


--
-- Name: fk_intakes_97; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_intakes_97 ON public.intakes USING btree (seller_id, registered_order_id);


--
-- Name: fk_job_attempt_events_124; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_attempt_events_124 ON public.job_attempt_events USING btree (seller_id, attempt_id);


--
-- Name: fk_job_attempt_events_125; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_attempt_events_125 ON public.job_attempt_events USING btree (seller_id, masked_evidence_asset_id);


--
-- Name: fk_job_attempts_122; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_attempts_122 ON public.job_attempts USING btree (seller_id, lease_id);


--
-- Name: fk_job_attempts_123; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_attempts_123 ON public.job_attempts USING btree (seller_id, runner_device_id);


--
-- Name: fk_job_targets_115; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_targets_115 ON public.job_targets USING btree (seller_id, job_id);


--
-- Name: fk_job_targets_116; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_targets_116 ON public.job_targets USING btree (seller_id, order_item_id);


--
-- Name: fk_job_targets_117; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_targets_117 ON public.job_targets USING btree (seller_id, batch_id);


--
-- Name: fk_job_targets_118; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_targets_118 ON public.job_targets USING btree (seller_id, claim_id);


--
-- Name: fk_job_write_permits_146; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_write_permits_146 ON public.job_write_permits USING btree (seller_id, job_id);


--
-- Name: fk_job_write_permits_147; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_write_permits_147 ON public.job_write_permits USING btree (seller_id, lease_id);


--
-- Name: fk_job_write_permits_148; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_write_permits_148 ON public.job_write_permits USING btree (seller_id, runner_device_id);


--
-- Name: fk_job_write_permits_149; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_write_permits_149 ON public.job_write_permits USING btree (seller_id, receipt_id);


--
-- Name: fk_job_write_permits_20; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_write_permits_20 ON public.job_write_permits USING btree (seller_id, attempt_id, job_id, lease_id, lease_generation, recovery_epoch, not_after);


--
-- Name: fk_job_write_permits_25; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_job_write_permits_25 ON public.job_write_permits USING btree (seller_id, attempt_id, runner_device_id, device_key_generation);


--
-- Name: fk_jobs_112; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_jobs_112 ON public.jobs USING btree (seller_id, connection_id);


--
-- Name: fk_jobs_113; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_jobs_113 ON public.jobs USING btree (seller_id, supplier_connection_id);


--
-- Name: fk_jobs_114; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_jobs_114 ON public.jobs USING btree (seller_id, runner_id);


--
-- Name: fk_kakao_unlink_inbox_176; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_kakao_unlink_inbox_176 ON public.kakao_unlink_inbox USING btree (user_id, assigned_connection_id);


--
-- Name: fk_kakao_unlink_inbox_28; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_kakao_unlink_inbox_28 ON public.kakao_unlink_inbox USING btree (user_id, observed_connection_id, observed_generation);


--
-- Name: fk_kakao_unlink_inbox_29; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_kakao_unlink_inbox_29 ON public.kakao_unlink_inbox USING btree (user_id, closure_request_id, assigned_connection_id);


--
-- Name: fk_mapping_proposals_66; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_mapping_proposals_66 ON public.mapping_proposals USING btree (seller_id, candidate_option_id);


--
-- Name: fk_mapping_rules_181; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_mapping_rules_181 ON public.mapping_rules USING btree (approved_by, seller_id);


--
-- Name: fk_mapping_rules_33; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_mapping_rules_33 ON public.mapping_rules USING btree (seller_id, sales_source_id, listing_id);


--
-- Name: fk_mapping_rules_64; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_mapping_rules_64 ON public.mapping_rules USING btree (seller_id, listing_id);


--
-- Name: fk_mapping_rules_65; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_mapping_rules_65 ON public.mapping_rules USING btree (seller_id, sale_option_id);


--
-- Name: fk_notification_deliveries_141; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_notification_deliveries_141 ON public.notification_deliveries USING btree (seller_id, notification_id);


--
-- Name: fk_notification_deliveries_142; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_notification_deliveries_142 ON public.notification_deliveries USING btree (seller_id, subscription_id);


--
-- Name: fk_notification_deliveries_143; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_notification_deliveries_143 ON public.notification_deliveries USING btree (seller_id, runner_device_id);


--
-- Name: fk_notifications_138; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_notifications_138 ON public.notifications USING btree (seller_id, product_id);


--
-- Name: fk_notifications_139; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_notifications_139 ON public.notifications USING btree (seller_id, order_item_id);


--
-- Name: fk_notifications_140; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_notifications_140 ON public.notifications USING btree (seller_id, exception_id);


--
-- Name: fk_notifications_178; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_notifications_178 ON public.notifications USING btree (recipient_user_id, seller_id);


--
-- Name: fk_oidc_login_transactions_172; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_oidc_login_transactions_172 ON public.oidc_login_transactions USING btree (verified_user_id, result_session_id);


--
-- Name: fk_option_components_63; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_option_components_63 ON public.option_components USING btree (seller_id, sku_id);


--
-- Name: fk_option_cost_versions_182; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_option_cost_versions_182 ON public.option_cost_versions USING btree (approved_by, seller_id);


--
-- Name: fk_order_form_lines_162; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_order_form_lines_162 ON public.order_form_lines USING btree (seller_id, listing_id);


--
-- Name: fk_order_form_lines_163; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_order_form_lines_163 ON public.order_form_lines USING btree (seller_id, sale_option_id);


--
-- Name: fk_order_forms_179; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_order_forms_179 ON public.order_forms USING btree (created_by_user_id, seller_id);


--
-- Name: fk_order_items_21; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_order_items_21 ON public.order_items USING btree (seller_id, mapping_rule_id, listing_id, sale_option_id);


--
-- Name: fk_order_items_35; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_order_items_35 ON public.order_items USING btree (seller_id, sales_source_id, order_id);


--
-- Name: fk_order_items_36; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_order_items_36 ON public.order_items USING btree (seller_id, sales_source_id, listing_id);


--
-- Name: fk_order_items_37; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_order_items_37 ON public.order_items USING btree (seller_id, sale_option_id, cost_version_id);


--
-- Name: fk_order_items_72; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_order_items_72 ON public.order_items USING btree (seller_id, order_id);


--
-- Name: fk_order_items_73; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_order_items_73 ON public.order_items USING btree (seller_id, listing_id);


--
-- Name: fk_order_items_74; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_order_items_74 ON public.order_items USING btree (seller_id, cost_version_id);


--
-- Name: fk_order_recipients_75; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_order_recipients_75 ON public.order_recipients USING btree (seller_id, order_item_id);


--
-- Name: fk_orders_183; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_orders_183 ON public.orders USING btree (payment_confirmed_by, seller_id);


--
-- Name: fk_orders_34; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_orders_34 ON public.orders USING btree (seller_id, sales_source_id, connection_id);


--
-- Name: fk_orders_70; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_orders_70 ON public.orders USING btree (seller_id, connection_id);


--
-- Name: fk_orders_71; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_orders_71 ON public.orders USING btree (seller_id, intake_id);


--
-- Name: fk_po_assignments_22; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_po_assignments_22 ON public.po_assignments USING btree (seller_id, batch_id, order_item_id, line_id);


--
-- Name: fk_po_assignments_42; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_po_assignments_42 ON public.po_assignments USING btree (seller_id, fulfillment_id, line_id);


--
-- Name: fk_po_assignments_80; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_po_assignments_80 ON public.po_assignments USING btree (seller_id, line_id);


--
-- Name: fk_po_exclusions_184; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_po_exclusions_184 ON public.po_exclusions USING btree (override_by, seller_id);


--
-- Name: fk_po_exclusions_81; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_po_exclusions_81 ON public.po_exclusions USING btree (seller_id, order_item_id);


--
-- Name: fk_po_lines_40; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_po_lines_40 ON public.po_lines USING btree (seller_id, supplier_id, batch_id);


--
-- Name: fk_po_lines_41; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_po_lines_41 ON public.po_lines USING btree (seller_id, order_item_id, fulfillment_id);


--
-- Name: fk_portal_grants_44; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_portal_grants_44 ON public.portal_grants USING btree (seller_id, supplier_id, batch_id);


--
-- Name: fk_portal_grants_45; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_portal_grants_45 ON public.portal_grants USING btree (seller_id, order_item_id, claim_id);


--
-- Name: fk_portal_grants_91; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_portal_grants_91 ON public.portal_grants USING btree (seller_id, batch_id);


--
-- Name: fk_portal_grants_92; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_portal_grants_92 ON public.portal_grants USING btree (seller_id, claim_id);


--
-- Name: fk_products_30; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_products_30 ON public.products USING btree (seller_id, id, default_schedule_id);


--
-- Name: fk_products_57; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_products_57 ON public.products USING btree (seller_id, default_supplier_id);


--
-- Name: fk_products_58; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_products_58 ON public.products USING btree (seller_id, default_schedule_id);


--
-- Name: fk_products_59; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_products_59 ON public.products USING btree (seller_id, representative_image_id);


--
-- Name: fk_runner_commands_150; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_runner_commands_150 ON public.runner_commands USING btree (seller_id, scope_id);


--
-- Name: fk_runner_commands_151; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_runner_commands_151 ON public.runner_commands USING btree (seller_id, job_id);


--
-- Name: fk_runner_commands_152; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_runner_commands_152 ON public.runner_commands USING btree (seller_id, share_attempt_id);


--
-- Name: fk_runner_commands_153; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_runner_commands_153 ON public.runner_commands USING btree (seller_id, human_check_id);


--
-- Name: fk_runner_commands_154; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_runner_commands_154 ON public.runner_commands USING btree (seller_id, issued_receipt_id);


--
-- Name: fk_runner_registrations_180; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_runner_registrations_180 ON public.runner_registrations USING btree (replacement_confirmed_by, seller_id);


--
-- Name: fk_sale_options_31; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_sale_options_31 ON public.sale_options USING btree (seller_id, product_id, schedule_override_id);


--
-- Name: fk_sale_options_60; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_sale_options_60 ON public.sale_options USING btree (seller_id, supplier_override_id);


--
-- Name: fk_sale_options_61; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_sale_options_61 ON public.sale_options USING btree (seller_id, schedule_override_id);


--
-- Name: fk_schedule_occurrences_32; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_schedule_occurrences_32 ON public.schedule_occurrences USING btree (seller_id, schedule_id, slot_id);


--
-- Name: fk_schedule_occurrences_67; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_schedule_occurrences_67 ON public.schedule_occurrences USING btree (seller_id, slot_id);


--
-- Name: fk_seller_sessions_165; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_seller_sessions_165 ON public.seller_sessions USING btree (user_id, seller_id);


--
-- Name: fk_seller_sessions_166; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_seller_sessions_166 ON public.seller_sessions USING btree (user_id, replaced_by_session_id);


--
-- Name: fk_seller_sessions_167; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_seller_sessions_167 ON public.seller_sessions USING btree (user_id, signup_receipt_id);


--
-- Name: fk_seller_sessions_191; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_seller_sessions_191 ON public.seller_sessions USING btree (login_transaction_id);


--
-- Name: fk_share_attempts_160; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_share_attempts_160 ON public.share_attempts USING btree (seller_id, issued_receipt_id);


--
-- Name: fk_share_attempts_161; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_share_attempts_161 ON public.share_attempts USING btree (seller_id, file_asset_id);


--
-- Name: fk_share_attempts_190; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_share_attempts_190 ON public.share_attempts USING btree (created_by_user_id, seller_id);


--
-- Name: fk_shipments_185; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_shipments_185 ON public.shipments USING btree (submitted_by, seller_id);


--
-- Name: fk_signup_command_receipts_168; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_signup_command_receipts_168 ON public.signup_command_receipts USING btree (user_id, source_signup_session_id);


--
-- Name: fk_signup_command_receipts_169; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_signup_command_receipts_169 ON public.signup_command_receipts USING btree (user_id, result_session_id);


--
-- Name: fk_signup_command_receipts_170; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_signup_command_receipts_170 ON public.signup_command_receipts USING btree (user_id, result_seller_id);


--
-- Name: fk_skus_62; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_skus_62 ON public.skus USING btree (seller_id, supplier_id);


--
-- Name: fk_state_events_126; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_state_events_126 ON public.state_events USING btree (seller_id, connection_id);


--
-- Name: fk_state_events_127; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_state_events_127 ON public.state_events USING btree (seller_id, job_id);


--
-- Name: fk_state_events_128; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_state_events_128 ON public.state_events USING btree (seller_id, fulfillment_id);


--
-- Name: fk_state_events_129; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_state_events_129 ON public.state_events USING btree (seller_id, batch_id);


--
-- Name: fk_state_events_130; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_state_events_130 ON public.state_events USING btree (seller_id, claim_id);


--
-- Name: fk_state_events_131; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_state_events_131 ON public.state_events USING btree (seller_id, exception_id);


--
-- Name: fk_state_events_132; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_state_events_132 ON public.state_events USING btree (seller_id, intake_id);


--
-- Name: fk_state_events_133; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_state_events_133 ON public.state_events USING btree (seller_id, listing_id);


--
-- Name: fk_state_events_134; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_state_events_134 ON public.state_events USING btree (seller_id, ai_task_id);


--
-- Name: fk_state_events_135; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_state_events_135 ON public.state_events USING btree (seller_id, device_id);


--
-- Name: fk_state_events_136; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_state_events_136 ON public.state_events USING btree (seller_id, registration_id);


--
-- Name: fk_state_events_137; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_state_events_137 ON public.state_events USING btree (seller_id, sale_option_id);


--
-- Name: fk_supplier_connections_52; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_supplier_connections_52 ON public.supplier_connections USING btree (seller_id, id, credential_ref);


--
-- Name: fk_supplier_connections_55; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_supplier_connections_55 ON public.supplier_connections USING btree (seller_id, supplier_id);


--
-- Name: fk_supplier_connections_56; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_supplier_connections_56 ON public.supplier_connections USING btree (seller_id, credential_ref);


--
-- Name: fk_supplier_replies_186; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_supplier_replies_186 ON public.supplier_replies USING btree (actor_user_id, seller_id);


--
-- Name: fk_supplier_replies_23; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_supplier_replies_23 ON public.supplier_replies USING btree (seller_id, batch_id, order_item_id, line_id);


--
-- Name: fk_supplier_replies_43; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_supplier_replies_43 ON public.supplier_replies USING btree (seller_id, order_item_id, claim_id);


--
-- Name: fk_supplier_replies_84; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_supplier_replies_84 ON public.supplier_replies USING btree (seller_id, line_id);


--
-- Name: fk_supplier_replies_85; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_supplier_replies_85 ON public.supplier_replies USING btree (seller_id, claim_id);


--
-- Name: fk_supplier_replies_86; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_supplier_replies_86 ON public.supplier_replies USING btree (seller_id, grant_id);


--
-- Name: fk_supplier_replies_87; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_supplier_replies_87 ON public.supplier_replies USING btree (seller_id, receipt_id);


--
-- Name: fk_supplier_replies_88; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_supplier_replies_88 ON public.supplier_replies USING btree (seller_id, shipment_id);


--
-- Name: fk_supplier_replies_89; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_supplier_replies_89 ON public.supplier_replies USING btree (seller_id, photo_asset_id);


--
-- Name: fk_suppliers_54; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_suppliers_54 ON public.suppliers USING btree (seller_id, template_asset_id);


--
-- Name: fk_tracking_reservations_48; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_tracking_reservations_48 ON public.tracking_reservations USING btree (seller_id, shipment_id, tracking_number_key);


--
-- Name: fk_user_consent_events_171; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_user_consent_events_171 ON public.user_consent_events USING btree (user_id, source_signup_receipt_id);


--
-- Name: fk_users_164; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fk_users_164 ON public.users USING btree (id, current_kakao_connection_id);


--
-- Name: form_selection_mapping_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX form_selection_mapping_fk ON public.order_form_lines USING btree (seller_id, selected_mapping_rule_id);


--
-- Name: form_selection_product_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX form_selection_product_fk ON public.order_form_lines USING btree (seller_id, selected_product_id);


--
-- Name: fulfillment_one_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fulfillment_one_active ON public.fulfillment_runs USING btree (seller_id, order_item_id) WHERE (ended_at IS NULL);


--
-- Name: g09_evidence_job; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX g09_evidence_job ON public.exception_job_evidence USING btree (seller_id, job_id, state_event_id);


--
-- Name: g09_preview_asset; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX g09_preview_asset ON public.batch_preview_assets USING btree (seller_id, asset_id);


--
-- Name: g09_report_command; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX g09_report_command ON public.runner_scope_login_reports USING btree (seller_id, command_id);


--
-- Name: g09_target_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX g09_target_item ON public.job_input_targets USING btree (seller_id, order_item_id);


--
-- Name: g09_target_shipment; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX g09_target_shipment ON public.job_input_targets USING btree (seller_id, fulfillment_id, shipment_id);


--
-- Name: handoff_download_by_file; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX handoff_download_by_file ON public.batch_handoff_downloads USING btree (seller_id, batch_id, file_id, downloaded_at);


--
-- Name: handoff_download_by_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX handoff_download_by_owner ON public.batch_handoff_downloads USING btree (downloaded_by, seller_id);


--
-- Name: handoff_file_event_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX handoff_file_event_once ON public.batch_handoff_files USING btree (seller_id, superseded_event_id);


--
-- Name: handoff_file_one_current; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX handoff_file_one_current ON public.batch_handoff_files USING btree (seller_id, batch_id) WHERE (superseded_at IS NULL);


--
-- Name: human_gate_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX human_gate_active ON public.human_checks USING btree (seller_id, attempt_id, gate) WHERE (state <> ALL (ARRAY['resolved'::text, 'failed'::text]));


--
-- Name: intake_form_choice_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX intake_form_choice_fk ON public.intake_lines USING btree (seller_id, order_form_id, source_form_line_id, sale_option_id);


--
-- Name: job_input_snapshots_seller_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX job_input_snapshots_seller_id_idx ON public.job_input_snapshots USING btree (seller_id);


--
-- Name: job_input_statuses_seller_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX job_input_statuses_seller_id_idx ON public.job_input_statuses USING btree (seller_id);


--
-- Name: job_input_targets_seller_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX job_input_targets_seller_id_idx ON public.job_input_targets USING btree (seller_id);


--
-- Name: job_progress_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX job_progress_once ON public.job_attempt_events USING btree (seller_id, attempt_id, progress_sequence) WHERE (progress_sequence IS NOT NULL);


--
-- Name: job_target_observations_seller_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX job_target_observations_seller_id_idx ON public.job_target_observations USING btree (seller_id);


--
-- Name: kakao_one_live; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX kakao_one_live ON public.kakao_connections USING btree (user_id, provider_app_ref) WHERE (state = ANY (ARRAY['linked'::text, 'unlink_pending'::text]));


--
-- Name: local_identity_connection_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX local_identity_connection_fk ON public.local_identity_verifications USING btree (user_id, connection_id, connection_generation);


--
-- Name: local_identity_result_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX local_identity_result_fk ON public.local_identity_verifications USING btree (user_id, result_session_id);


--
-- Name: local_identity_source_user_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX local_identity_source_user_fk ON public.seller_sessions USING btree (user_id, local_identity_verification_id);


--
-- Name: mapping_exact_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mapping_exact_active ON public.mapping_rules USING btree (seller_id, sales_source_id, external_product_id, option_text_exact) WHERE (retired_at IS NULL);


--
-- Name: notification_delivery_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notification_delivery_once ON public.notification_deliveries USING btree (seller_id, notification_id, channel, subscription_id, runner_device_id, client_event_id) NULLS NOT DISTINCT;


--
-- Name: preview_template_one_file; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX preview_template_one_file ON public.batch_preview_assets USING btree (seller_id, template_snapshot_id) WHERE (template_snapshot_id IS NOT NULL);


--
-- Name: product_schedules_supplier_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX product_schedules_supplier_once ON public.product_schedules USING btree (seller_id, supplier_id) WHERE (supplier_id IS NOT NULL);


--
-- Name: product_schedules_workplace_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX product_schedules_workplace_once ON public.product_schedules USING btree (seller_id) WHERE workplace;


--
-- Name: purchase_orders_slot_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX purchase_orders_slot_once ON public.purchase_orders USING btree (seller_id, supplier_id, scheduled_at) WHERE (NOT slot_released);


--
-- Name: q01_products; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q01_products ON public.products USING btree (seller_id, retired_at, name, id);


--
-- Name: q02_options; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q02_options ON public.sale_options USING btree (seller_id, product_id, id);


--
-- Name: q02_rules; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q02_rules ON public.mapping_rules USING btree (seller_id, sale_option_id) WHERE (retired_at IS NULL);


--
-- Name: q03_listings; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q03_listings ON public.sales_listings USING btree (seller_id, mapping_state, observed_at, id);


--
-- Name: q04_option_orders; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q04_option_orders ON public.order_items USING btree (seller_id, sale_option_id, order_id);


--
-- Name: q04_paid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q04_paid ON public.orders USING btree (seller_id, paid_at, id);


--
-- Name: q05_claims; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q05_claims ON public.claims USING btree (seller_id, order_item_id, closed_at);


--
-- Name: q05_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q05_due ON public.order_items USING btree (seller_id, dispatch_due_at, id);


--
-- Name: q05_fulfillments; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q05_fulfillments ON public.fulfillment_runs USING btree (seller_id, state, order_item_id);


--
-- Name: q06_exclusions; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q06_exclusions ON public.po_exclusions USING btree (seller_id, batch_id, reason);


--
-- Name: q07_claims; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q07_claims ON public.claims USING btree (seller_id, kind, closed_at, deadline_at, id);


--
-- Name: q07_replies; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q07_replies ON public.supplier_replies USING btree (seller_id, claim_id, recorded_at, id);


--
-- Name: q08_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q08_open ON public.exceptions USING btree (seller_id, category, urgent_at, due_at, id) WHERE (state <> ALL (ARRAY['해결됨'::text, '자동해소됨'::text]));


--
-- Name: q08_urgent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q08_urgent ON public.exceptions USING btree (seller_id, urgent_at, id) WHERE (state = '긴급'::text);


--
-- Name: q09_carrier; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q09_carrier ON public.shipments USING btree (seller_id, carrier_code, tracking_number_key);


--
-- Name: q09_number; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q09_number ON public.shipments USING btree (seller_id, tracking_number_key);


--
-- Name: q10_deadline; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q10_deadline ON public.jobs USING btree (seller_id, deadline_at, id) WHERE (finished_at IS NULL);


--
-- Name: q10_queue; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q10_queue ON public.jobs USING btree (available_at, id) WHERE (state = ANY (ARRAY['예약됨'::text, '재시도대기'::text]));


--
-- Name: q11_ai; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q11_ai ON public.ai_tasks USING btree (seller_id, state, expires_at, id);


--
-- Name: q11_intake; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q11_intake ON public.intakes USING btree (seller_id, state, payment_due_at, id);


--
-- Name: q13_notifications; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q13_notifications ON public.notifications USING btree (seller_id, recipient_user_id, created_at, id);


--
-- Name: q13_outbox; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q13_outbox ON public.outbox_events USING btree (id) WHERE (published_at IS NULL);


--
-- Name: q14_files; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q14_files ON public.file_assets USING btree (delete_due_at, id) WHERE (deleted_at IS NULL);


--
-- Name: q14_grants; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q14_grants ON public.portal_grants USING btree (expires_at, id) WHERE (revoked_at IS NULL);


--
-- Name: q14_mask; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q14_mask ON public.order_recipients USING btree (mask_due_at, order_item_id) WHERE (masked_at IS NULL);


--
-- Name: q15_commands; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q15_commands ON public.runner_commands USING btree (seller_id, runner_device_id, device_key_generation, recovery_epoch, state, not_after, id) WHERE (retired_at IS NULL);


--
-- Name: q15_human; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q15_human ON public.human_checks USING btree (seller_id, runner_device_id, state, expires_at, id);


--
-- Name: q16_ai_claim; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q16_ai_claim ON public.ai_claims USING btree (seller_id, runner_device_id, expires_at, id);


--
-- Name: q17_form_intakes; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q17_form_intakes ON public.intakes USING btree (seller_id, order_form_id, received_at, id);


--
-- Name: q17_push; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q17_push ON public.desktop_push_subscriptions USING btree (seller_id, user_id, revoked_at);


--
-- Name: q17_share; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q17_share ON public.share_attempts USING btree (seller_id, expires_at, id);


--
-- Name: q18_consent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q18_consent ON public.user_consent_events USING btree (user_id, consent_kind, sequence DESC);


--
-- Name: q18_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q18_session ON public.seller_sessions USING btree (user_id, revoked_at, expires_at);


--
-- Name: q19_oidc; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q19_oidc ON public.oidc_login_transactions USING btree (expires_at, id) WHERE (consumed_at IS NULL);


--
-- Name: q19_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q19_session ON public.seller_sessions USING btree (user_id, session_kind, expires_at);


--
-- Name: q19_signup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q19_signup ON public.signup_command_receipts USING btree (user_id, received_at, id);


--
-- Name: q20_closure; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q20_closure ON public.account_closure_requests USING btree (state, next_retry_at, id);


--
-- Name: q20_inbox; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q20_inbox ON public.kakao_unlink_inbox USING btree (assignment_state, next_retry_at, id);


--
-- Name: q21_auto_discard; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q21_auto_discard ON public.intakes USING btree (auto_discard_due_at, id) WHERE ((state = '확인필요'::text) AND (seller_confirmed_at IS NULL));


--
-- Name: q21_intake_pii; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q21_intake_pii ON public.intakes USING btree (seller_id, pii_purge_due_at, id) WHERE ((pii_purged_at IS NULL) AND (pii_purge_due_at IS NOT NULL));


--
-- Name: q21_intake_record; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q21_intake_record ON public.intakes USING btree (seller_id, record_purge_due_at, id) WHERE (record_purge_due_at IS NOT NULL);


--
-- Name: q21_order_record; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q21_order_record ON public.order_items USING btree (seller_id, record_purge_due_at, id) WHERE (record_purge_due_at IS NOT NULL);


--
-- Name: q21_seller_auto_discard; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q21_seller_auto_discard ON public.intakes USING btree (seller_id, auto_discard_due_at, id) WHERE ((state = '확인필요'::text) AND (seller_confirmed_at IS NULL));


--
-- Name: q21_steps; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX q21_steps ON public.retention_steps USING btree (seller_id, due_at, id) WHERE (state <> 'completed'::text);


--
-- Name: read_snapshot_coverage_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX read_snapshot_coverage_parent ON public.read_snapshot_coverage USING btree (seller_id, snapshot_id, dataset);


--
-- Name: read_snapshot_excluded_by_product; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX read_snapshot_excluded_by_product ON public.read_snapshot_excluded_orders USING btree (seller_id, snapshot_id, product_id) WHERE (product_id IS NOT NULL);


--
-- Name: read_snapshot_excluded_by_task; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX read_snapshot_excluded_by_task ON public.read_snapshot_excluded_orders USING btree (seller_id, snapshot_id, task_id) WHERE (task_id IS NOT NULL);


--
-- Name: read_snapshot_namespace; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX read_snapshot_namespace ON public.read_snapshot_tokens USING btree (seller_id, snapshot_id, kind) WHERE (kind = ANY (ARRAY['home'::text, 'listing_connection_rows'::text, 'product_sales'::text, 'product_list'::text]));


--
-- Name: read_snapshot_products_zz_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX read_snapshot_products_zz_fk ON public.read_snapshot_products USING btree (seller_id, snapshot_id, product_id);


--
-- Name: read_snapshot_tasks_zz_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX read_snapshot_tasks_zz_fk ON public.read_snapshot_tasks USING btree (seller_id, snapshot_id, id);


--
-- Name: read_snapshot_tokens_forget; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX read_snapshot_tokens_forget ON public.read_snapshot_tokens USING btree (seller_id, forget_at, id) WHERE (snapshot_id IS NULL);


--
-- Name: read_snapshot_tokens_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX read_snapshot_tokens_parent ON public.read_snapshot_tokens USING btree (seller_id, snapshot_id);


--
-- Name: read_snapshots_actor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX read_snapshots_actor ON public.read_snapshots USING btree (actor_user_id, seller_id);


--
-- Name: read_snapshots_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX read_snapshots_expiry ON public.read_snapshots USING btree (seller_id, expires_at, id) WHERE (payload_purged_at IS NULL);


--
-- Name: read_snapshots_fingerprint_salt; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX read_snapshots_fingerprint_salt ON public.read_snapshots USING btree (request_fingerprint_salt) WHERE (request_fingerprint_salt IS NOT NULL);


--
-- Name: read_snapshots_forget; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX read_snapshots_forget ON public.read_snapshots USING btree (seller_id, forget_at, id) WHERE (payload_purged_at IS NOT NULL);


--
-- Name: reconsent_event_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reconsent_event_once ON public.user_consent_events USING btree (user_id, source_reconsent_receipt_id, consent_kind) WHERE (source_reconsent_receipt_id IS NOT NULL);


--
-- Name: reconsent_events_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reconsent_events_fk ON public.user_consent_events USING btree (user_id, source_reconsent_receipt_id);


--
-- Name: reconsent_owner_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reconsent_owner_fk ON public.seller_sessions USING btree (user_id, seller_id, reconsent_receipt_id);


--
-- Name: reconsent_result_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reconsent_result_fk ON public.reconsent_command_receipts USING btree (user_id, result_session_id);


--
-- Name: reconsent_source_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reconsent_source_fk ON public.reconsent_command_receipts USING btree (user_id, source_reconsent_session_id);


--
-- Name: registration_one_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX registration_one_code ON public.runner_registrations USING btree (seller_id) WHERE ((code_hash IS NOT NULL) AND (consumed_at IS NULL));


--
-- Name: replacement_one_valid; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX replacement_one_valid ON public.fulfillment_runs USING btree (seller_id, replacement_claim_id) WHERE ((replacement_claim_id IS NOT NULL) AND (stopped_at IS NULL));


--
-- Name: reply_batch_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reply_batch_once ON public.supplier_replies USING btree (seller_id, grant_id, client_request_uuid, reply_kind, line_id) WHERE ((grant_id IS NOT NULL) AND (line_id IS NOT NULL));


--
-- Name: reply_claim_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reply_claim_once ON public.supplier_replies USING btree (seller_id, grant_id, client_request_uuid, reply_kind, claim_id, order_item_id) WHERE ((grant_id IS NOT NULL) AND (claim_id IS NOT NULL));


--
-- Name: retention_asset_intake_reverse; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX retention_asset_intake_reverse ON public.asset_intakes USING btree (seller_id, intake_id, asset_id);


--
-- Name: runner_scope_login_reports_seller_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX runner_scope_login_reports_seller_id_idx ON public.runner_scope_login_reports USING btree (seller_id);


--
-- Name: schedule_default_slots_seller_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX schedule_default_slots_seller_id_idx ON public.schedule_default_slots USING btree (seller_id);


--
-- Name: schedule_occurrences_daily_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX schedule_occurrences_daily_once ON public.schedule_occurrences USING btree (seller_id, scheduled_at) WHERE (kind = 'daily_collect'::text);


--
-- Name: schedule_settings_seller_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX schedule_settings_seller_id_idx ON public.schedule_settings USING btree (seller_id);


--
-- Name: schedule_slots_line_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX schedule_slots_line_once ON public.schedule_slots USING btree (seller_id, schedule_id, local_time, weekdays) WHERE (retired_at IS NULL);


--
-- Name: session_connection_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX session_connection_fk ON public.seller_sessions USING btree (user_id, kakao_connection_id, connection_generation);


--
-- Name: share_batch_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX share_batch_active ON public.share_attempts USING btree (seller_id, batch_id, kind) WHERE ((batch_id IS NOT NULL) AND (superseded_at IS NULL) AND (closed_at IS NULL));


--
-- Name: share_claim_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX share_claim_active ON public.share_attempts USING btree (seller_id, claim_id, kind) WHERE ((claim_id IS NOT NULL) AND (superseded_at IS NULL) AND (closed_at IS NULL));


--
-- Name: state_event_version_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX state_event_version_once ON public.state_events USING btree (seller_id, domain, COALESCE(connection_id, job_id, fulfillment_id, batch_id, claim_id, exception_id, intake_id, listing_id, ai_task_id, device_id, registration_id, sale_option_id), aggregate_version) WHERE (aggregate_version IS NOT NULL);


--
-- Name: state_events_home_away; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX state_events_home_away ON public.state_events USING btree (seller_id, transition_id, occurred_at) WHERE (transition_id = ANY (ARRAY['TRN-ORD-08'::text, 'TRN-ORD-24'::text, 'TRN-ORD-27'::text]));


--
-- Name: supplier_closed_day_targets_by_day; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX supplier_closed_day_targets_by_day ON public.supplier_closed_day_targets USING btree (seller_id, closed_day_id);


--
-- Name: supplier_closed_day_targets_by_supplier; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX supplier_closed_day_targets_by_supplier ON public.supplier_closed_day_targets USING btree (seller_id, supplier_id);


--
-- Name: supplier_closed_day_targets_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX supplier_closed_day_targets_once ON public.supplier_closed_day_targets USING btree (seller_id, closed_day_id, supplier_id) WHERE (retired_at IS NULL);


--
-- Name: supplier_closed_days_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX supplier_closed_days_active ON public.supplier_closed_days USING btree (seller_id) WHERE (retired_at IS NULL);


--
-- Name: supplier_connection_current; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX supplier_connection_current ON public.supplier_connections USING btree (seller_id, supplier_id) WHERE (retired_at IS NULL);


--
-- Name: supplier_contacts_seller_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX supplier_contacts_seller_id_idx ON public.supplier_contacts USING btree (seller_id);


--
-- Name: supplier_current_template_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX supplier_current_template_fk ON public.suppliers USING btree (seller_id, id, current_template_version_id);


--
-- Name: supplier_item_supplier; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX supplier_item_supplier ON public.sale_option_supplier_items USING btree (seller_id, supplier_id);


--
-- Name: supplier_item_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX supplier_item_user ON public.sale_option_supplier_items USING btree (confirmed_by_user_id, seller_id);


--
-- Name: supplier_template_creator; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX supplier_template_creator ON public.supplier_template_versions USING btree (created_by_user_id, seller_id);


--
-- Name: supplier_template_previous; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX supplier_template_previous ON public.supplier_template_versions USING btree (seller_id, supplier_id, previous_version_id);


--
-- Name: upload_template_snapshot_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX upload_template_snapshot_fk ON public.job_input_snapshots USING btree (seller_id, batch_id, template_snapshot_id);


--
-- Name: user_closure_fk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_closure_fk ON public.users USING btree (id, first_effective_closure_request_id);


--
-- Name: suppliers a_dispatch_calendar; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_dispatch_calendar BEFORE INSERT OR UPDATE OF kind ON public.suppliers FOR EACH ROW EXECUTE FUNCTION public.so_supplier_calendar_lock();


--
-- Name: product_schedules a_dispatch_owner; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_dispatch_owner BEFORE INSERT OR UPDATE ON public.product_schedules FOR EACH ROW EXECUTE FUNCTION public.so_dispatch_owner_guard();


--
-- Name: schedule_slots a_dispatch_owner; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_dispatch_owner BEFORE INSERT OR UPDATE ON public.schedule_slots FOR EACH ROW EXECUTE FUNCTION public.so_dispatch_owner_guard();


--
-- Name: supplier_closed_day_targets a_dispatch_owner; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_dispatch_owner BEFORE INSERT OR UPDATE ON public.supplier_closed_day_targets FOR EACH ROW EXECUTE FUNCTION public.so_dispatch_owner_guard();


--
-- Name: supplier_closed_days a_dispatch_owner; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_dispatch_owner BEFORE INSERT OR UPDATE ON public.supplier_closed_days FOR EACH ROW EXECUTE FUNCTION public.so_dispatch_owner_guard();


--
-- Name: channel_connections a_mutation_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON public.channel_connections FOR EACH ROW EXECUTE FUNCTION public.so_mutation_revision_guard();


--
-- Name: order_items a_mutation_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.so_mutation_revision_guard();


--
-- Name: products a_mutation_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.so_mutation_revision_guard();


--
-- Name: purchase_orders a_mutation_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.so_mutation_revision_guard();


--
-- Name: sale_options a_mutation_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON public.sale_options FOR EACH ROW EXECUTE FUNCTION public.so_mutation_revision_guard();


--
-- Name: sales_listings a_mutation_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON public.sales_listings FOR EACH ROW EXECUTE FUNCTION public.so_mutation_revision_guard();


--
-- Name: schedule_settings a_mutation_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON public.schedule_settings FOR EACH ROW EXECUTE FUNCTION public.so_mutation_revision_guard();


--
-- Name: supplier_connections a_mutation_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON public.supplier_connections FOR EACH ROW EXECUTE FUNCTION public.so_mutation_revision_guard();


--
-- Name: suppliers a_mutation_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON public.suppliers FOR EACH ROW EXECUTE FUNCTION public.so_mutation_revision_guard();


--
-- Name: claims aa_claim_retention_lock; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER aa_claim_retention_lock BEFORE INSERT OR UPDATE ON public.claims FOR EACH ROW EXECUTE FUNCTION public.so_retention_parent_lock();


--
-- Name: fulfillment_runs aa_fulfillment_retention_lock; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER aa_fulfillment_retention_lock BEFORE INSERT OR UPDATE ON public.fulfillment_runs FOR EACH ROW EXECUTE FUNCTION public.so_retention_parent_lock();


--
-- Name: claims ab_claim_identity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ab_claim_identity BEFORE UPDATE ON public.claims FOR EACH ROW WHEN (((old.sales_source_id IS DISTINCT FROM new.sales_source_id) OR (old.external_claim_key IS DISTINCT FROM new.external_claim_key) OR (old.order_item_id IS DISTINCT FROM new.order_item_id) OR (old.kind IS DISTINCT FROM new.kind) OR (old.claim_round IS DISTINCT FROM new.claim_round))) EXECUTE FUNCTION public.so_claim_round_guard();


--
-- Name: claims ab_claim_round; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ab_claim_round BEFORE INSERT ON public.claims FOR EACH ROW WHEN ((new.claim_round <> 1)) EXECUTE FUNCTION public.so_claim_round_guard();


--
-- Name: account_leases account_leases_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER account_leases_relations AFTER INSERT OR UPDATE ON public.account_leases DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: ai_claims ai_claims_immutable_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ai_claims_immutable_snapshot BEFORE UPDATE ON public.ai_claims FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_immutable();


--
-- Name: ai_claims ai_claims_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ai_claims_snapshot BEFORE INSERT ON public.ai_claims FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_guard();


--
-- Name: ai_submissions ai_submissions_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ai_submissions_immutable BEFORE DELETE OR UPDATE ON public.ai_submissions FOR EACH ROW EXECUTE FUNCTION public.so_immutable_guard();


--
-- Name: ai_tasks ai_task_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER ai_task_event AFTER UPDATE ON public.ai_tasks DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('state', 'ai_task', 'ai_task_id');


--
-- Name: ai_tasks ai_task_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ai_task_initial BEFORE INSERT ON public.ai_tasks FOR EACH ROW EXECUTE FUNCTION public.so_initial_state_guard('state', '대기');


--
-- Name: ai_tasks ai_task_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER ai_task_state BEFORE UPDATE ON public.ai_tasks FOR EACH ROW EXECUTE FUNCTION public.so_state_change_guard('state', 'ai_task');


--
-- Name: asset_intakes asset_intake_membership_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER asset_intake_membership_guard BEFORE INSERT ON public.asset_intakes FOR EACH ROW EXECUTE FUNCTION public.so_asset_membership_guard();


--
-- Name: asset_order_items asset_order_membership_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER asset_order_membership_guard BEFORE INSERT ON public.asset_order_items FOR EACH ROW EXECUTE FUNCTION public.so_asset_membership_guard();


--
-- Name: asset_order_items asset_order_membership_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER asset_order_membership_immutable BEFORE UPDATE ON public.asset_order_items FOR EACH ROW EXECUTE FUNCTION public.so_asset_membership_immutable();


--
-- Name: job_attempts attempt_input_valid; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER attempt_input_valid AFTER INSERT ON public.job_attempts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_attempt_input();


--
-- Name: account_leases auth_account_admission; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_account_admission BEFORE INSERT ON public.account_leases FOR EACH ROW EXECUTE FUNCTION public.so_account_admission_guard();


--
-- Name: jobs auth_account_admission; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_account_admission BEFORE INSERT ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.so_account_admission_guard();


--
-- Name: runner_devices auth_account_admission; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_account_admission BEFORE INSERT ON public.runner_devices FOR EACH ROW EXECUTE FUNCTION public.so_account_admission_guard();


--
-- Name: runner_registrations auth_account_admission; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_account_admission BEFORE INSERT ON public.runner_registrations FOR EACH ROW EXECUTE FUNCTION public.so_account_admission_guard();


--
-- Name: ai_claims auth_account_ai_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_account_ai_update BEFORE UPDATE ON public.ai_claims FOR EACH ROW EXECUTE FUNCTION public.so_account_admission_guard();


--
-- Name: jobs auth_account_claim_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_account_claim_update BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.so_account_admission_guard();


--
-- Name: account_leases auth_account_lease_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_account_lease_update BEFORE UPDATE ON public.account_leases FOR EACH ROW EXECUTE FUNCTION public.so_account_admission_guard();


--
-- Name: account_closure_requests auth_closure_accept; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_closure_accept BEFORE INSERT OR UPDATE ON public.account_closure_requests FOR EACH ROW EXECUTE FUNCTION public.so_auth_closure_accept();


--
-- Name: account_closure_requests auth_closure_atomic; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER auth_closure_atomic AFTER INSERT OR UPDATE ON public.account_closure_requests DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_auth_closure_atomic();


--
-- Name: kakao_connections auth_connection_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_connection_snapshot BEFORE INSERT OR UPDATE ON public.kakao_connections FOR EACH ROW EXECUTE FUNCTION public.so_auth_connection_snapshot();


--
-- Name: user_consent_events auth_consent_result; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER auth_consent_result AFTER INSERT ON public.user_consent_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_auth_receipt_result();


--
-- Name: user_consent_events auth_consent_source; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_consent_source BEFORE INSERT ON public.user_consent_events FOR EACH ROW EXECUTE FUNCTION public.so_auth_consent_source();


--
-- Name: kakao_unlink_inbox auth_inbox_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_inbox_guard BEFORE INSERT OR UPDATE ON public.kakao_unlink_inbox FOR EACH ROW EXECUTE FUNCTION public.so_auth_inbox_guard();


--
-- Name: oidc_login_transactions auth_oidc_result; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER auth_oidc_result AFTER INSERT OR UPDATE ON public.oidc_login_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_auth_oidc_result();


--
-- Name: oidc_login_transactions auth_oidc_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_oidc_snapshot BEFORE INSERT OR UPDATE ON public.oidc_login_transactions FOR EACH ROW EXECUTE FUNCTION public.so_auth_oidc_snapshot();


--
-- Name: reconsent_command_receipts auth_reconsent_result; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER auth_reconsent_result AFTER INSERT OR UPDATE ON public.reconsent_command_receipts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_auth_receipt_result();


--
-- Name: seller_sessions auth_session_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_session_snapshot BEFORE INSERT OR UPDATE ON public.seller_sessions FOR EACH ROW EXECUTE FUNCTION public.so_auth_session_snapshot();


--
-- Name: signup_command_receipts auth_signup_result; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER auth_signup_result AFTER INSERT OR UPDATE ON public.signup_command_receipts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_auth_receipt_result();


--
-- Name: auth_consent_snapshots auth_snapshot_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_snapshot_immutable BEFORE DELETE OR UPDATE ON public.auth_consent_snapshots FOR EACH ROW EXECUTE FUNCTION public.so_immutable_guard();


--
-- Name: users auth_user_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER auth_user_snapshot BEFORE INSERT OR UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.so_auth_user_snapshot();


--
-- Name: purchase_orders batch_delivery_time; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER batch_delivery_time AFTER UPDATE ON public.purchase_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.delivered_at IS DISTINCT FROM old.delivered_at)) EXECUTE FUNCTION public.so_batch_delivery_time();


--
-- Name: purchase_orders batch_delivery_time_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER batch_delivery_time_insert AFTER INSERT ON public.purchase_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.delivered_at IS NOT NULL)) EXECUTE FUNCTION public.so_batch_delivery_time();


--
-- Name: purchase_orders batch_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER batch_event AFTER UPDATE ON public.purchase_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('state', 'batch', 'batch_id');


--
-- Name: purchase_orders batch_facts; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER batch_facts AFTER INSERT OR UPDATE ON public.purchase_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_batch_facts();


--
-- Name: purchase_orders batch_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER batch_initial BEFORE INSERT ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.so_initial_state_guard('state', '차수열림');


--
-- Name: purchase_orders batch_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER batch_state BEFORE UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.so_state_change_guard('state', 'batch');


--
-- Name: browser_budget_windows browser_budget_windows_immutable_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER browser_budget_windows_immutable_snapshot BEFORE UPDATE ON public.browser_budget_windows FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_immutable();


--
-- Name: order_items cancel_confirmed_once; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER cancel_confirmed_once BEFORE UPDATE ON public.order_items FOR EACH ROW WHEN (((old.cancel_confirmed_at IS NOT NULL) AND (new.cancel_confirmed_at IS NOT NULL) AND (new.cancel_confirmed_at IS DISTINCT FROM old.cancel_confirmed_at))) EXECUTE FUNCTION public.so_cancel_confirmed_once();


--
-- Name: claims cancel_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER cancel_event AFTER UPDATE ON public.claims DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('cancel_state', 'cancel', 'claim_id');


--
-- Name: claims cancel_fulfillment_claim; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER cancel_fulfillment_claim AFTER INSERT ON public.claims DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.kind = 'cancel'::text)) EXECUTE FUNCTION public.so_cancel_fulfillment_guard();


--
-- Name: order_items cancel_fulfillment_confirmed; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER cancel_fulfillment_confirmed AFTER UPDATE ON public.order_items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((old.cancel_confirmed_at IS NULL) AND (new.cancel_confirmed_at IS NOT NULL))) EXECUTE FUNCTION public.so_cancel_fulfillment_guard();


--
-- Name: state_events cancel_fulfillment_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER cancel_fulfillment_event AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.domain = 'cancel'::text) OR ((new.domain = 'fulfillment'::text) AND ((new.to_state = ANY (ARRAY['이행중단'::text, '발송처리완료'::text, '공급사불가'::text, '송장수령'::text])) OR (new.transition_id = 'TRN-ORD-18'::text))))) EXECUTE FUNCTION public.so_cancel_fulfillment_guard();


--
-- Name: claims cancel_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER cancel_initial BEFORE INSERT ON public.claims FOR EACH ROW WHEN ((new.cancel_state IS NOT NULL)) EXECUTE FUNCTION public.so_initial_state_guard('cancel_state', '감지됨');


--
-- Name: claims cancel_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER cancel_state BEFORE UPDATE ON public.claims FOR EACH ROW EXECUTE FUNCTION public.so_state_change_guard('cancel_state', 'cancel');


--
-- Name: channel_connections channel_connections_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER channel_connections_relations AFTER INSERT OR UPDATE ON public.channel_connections DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: claims claim_created_at_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER claim_created_at_insert BEFORE INSERT ON public.claims FOR EACH ROW EXECUTE FUNCTION public.so_claim_created_at_guard();


--
-- Name: claims claim_created_at_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER claim_created_at_update BEFORE UPDATE ON public.claims FOR EACH ROW WHEN ((old.created_at IS DISTINCT FROM new.created_at)) EXECUTE FUNCTION public.so_claim_created_at_guard();


--
-- Name: claims claim_retention_evidence; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER claim_retention_evidence AFTER INSERT OR UPDATE ON public.claims DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_retention_source_evidence();


--
-- Name: account_closure_requests closure_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER closure_complete AFTER INSERT OR UPDATE ON public.account_closure_requests DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_closure_guard();


--
-- Name: exceptions collection_evidence; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER collection_evidence AFTER INSERT OR UPDATE ON public.exceptions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_collection_evidence();


--
-- Name: exception_job_evidence collection_evidence_child; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER collection_evidence_child AFTER INSERT ON public.exception_job_evidence DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_collection_evidence();


--
-- Name: command_receipts command_actor; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER command_actor BEFORE INSERT ON public.command_receipts FOR EACH ROW EXECUTE FUNCTION public.so_command_actor_guard();


--
-- Name: runner_commands command_terminal; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER command_terminal BEFORE UPDATE ON public.runner_commands FOR EACH ROW EXECUTE FUNCTION public.so_command_terminal_guard();


--
-- Name: fulfillment_runs confirmation_wait_clear; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER confirmation_wait_clear BEFORE UPDATE ON public.fulfillment_runs FOR EACH ROW WHEN (((old.state = '발주전송됨'::text) AND (new.state <> '발주전송됨'::text) AND (new.confirmation_wait_until IS NOT NULL))) EXECUTE FUNCTION public.so_confirmation_wait_clear();


--
-- Name: fulfillment_runs confirmation_wait_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER confirmation_wait_guard AFTER UPDATE ON public.fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.confirmation_wait_until IS DISTINCT FROM old.confirmation_wait_until)) EXECUTE FUNCTION public.so_confirmation_wait_guard();


--
-- Name: channel_connections connection_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER connection_event AFTER UPDATE ON public.channel_connections DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('state', 'connection', 'connection_id');


--
-- Name: channel_connections connection_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER connection_initial BEFORE INSERT ON public.channel_connections FOR EACH ROW EXECUTE FUNCTION public.so_initial_state_guard('state', '미연결');


--
-- Name: channel_connections connection_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER connection_state BEFORE UPDATE ON public.channel_connections FOR EACH ROW EXECUTE FUNCTION public.so_state_change_guard('state', 'connection');


--
-- Name: auth_consent_head consent_head_only_function; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER consent_head_only_function BEFORE INSERT OR DELETE OR UPDATE ON public.auth_consent_head FOR EACH ROW EXECUTE FUNCTION public.so_consent_head_guard();


--
-- Name: option_cost_versions cost_insert_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER cost_insert_guard BEFORE INSERT ON public.option_cost_versions FOR EACH ROW EXECUTE FUNCTION public.so_option_cost_insert_guard();


--
-- Name: runner_devices device_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER device_event AFTER UPDATE ON public.runner_devices DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('state', 'device', 'device_id');


--
-- Name: runner_devices device_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER device_initial BEFORE INSERT ON public.runner_devices FOR EACH ROW EXECUTE FUNCTION public.so_initial_state_guard('state', '연결됨');


--
-- Name: runner_devices device_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER device_state BEFORE UPDATE ON public.runner_devices FOR EACH ROW EXECUTE FUNCTION public.so_state_change_guard('state', 'device');


--
-- Name: product_schedules dispatch_registered; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER dispatch_registered AFTER INSERT OR UPDATE ON public.product_schedules DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_dispatch_registered_guard();


--
-- Name: schedule_slots dispatch_registered; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER dispatch_registered AFTER INSERT OR UPDATE ON public.schedule_slots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_dispatch_registered_guard();


--
-- Name: supplier_closed_day_targets dispatch_registered; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER dispatch_registered AFTER INSERT ON public.supplier_closed_day_targets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_dispatch_registered_guard();


--
-- Name: supplier_closed_days dispatch_registered; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER dispatch_registered AFTER INSERT ON public.supplier_closed_days DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.scope = 'workplace'::text)) EXECUTE FUNCTION public.so_dispatch_registered_guard();


--
-- Name: supplier_closed_days dispatch_registered_set_by; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER dispatch_registered_set_by AFTER UPDATE ON public.supplier_closed_days DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.set_by <> old.set_by)) EXECUTE FUNCTION public.so_dispatch_registered_guard();


--
-- Name: purchase_orders dispatch_slot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER dispatch_slot BEFORE INSERT OR UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.so_dispatch_slot_guard();


--
-- Name: state_events dispatch_slot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER dispatch_slot AFTER INSERT ON public.state_events FOR EACH ROW WHEN ((new.transition_id = ANY (ARRAY['TRN-PO-41'::text, 'TRN-PO-42'::text]))) EXECUTE FUNCTION public.so_dispatch_slot_guard();


--
-- Name: order_items dispatch_wait_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER dispatch_wait_insert BEFORE INSERT ON public.order_items FOR EACH ROW WHEN ((new.dispatch_wait_chosen_at IS NOT NULL)) EXECUTE FUNCTION public.so_dispatch_wait_guard();


--
-- Name: order_items dispatch_wait_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER dispatch_wait_update BEFORE UPDATE ON public.order_items FOR EACH ROW WHEN (((old.dispatch_wait_chosen_at IS NOT NULL) AND (new.dispatch_wait_chosen_at IS DISTINCT FROM old.dispatch_wait_chosen_at))) EXECUTE FUNCTION public.so_dispatch_wait_guard();


--
-- Name: exceptions exception_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER exception_event AFTER UPDATE ON public.exceptions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('state', 'exception', 'exception_id');


--
-- Name: exceptions exception_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER exception_initial BEFORE INSERT ON public.exceptions FOR EACH ROW EXECUTE FUNCTION public.so_initial_state_guard('state', '열림');


--
-- Name: exceptions exception_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER exception_state BEFORE UPDATE ON public.exceptions FOR EACH ROW EXECUTE FUNCTION public.so_state_change_guard('state', 'exception');


--
-- Name: exceptions exception_supplier; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER exception_supplier BEFORE INSERT OR UPDATE OF kind, supplier_id ON public.exceptions FOR EACH ROW EXECUTE FUNCTION public.so_exception_supplier();


--
-- Name: exceptions exceptions_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER exceptions_relations AFTER INSERT OR UPDATE ON public.exceptions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: file_assets file_retention_write; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER file_retention_write BEFORE INSERT OR UPDATE ON public.file_assets FOR EACH ROW EXECUTE FUNCTION public.so_file_retention_write_guard();


--
-- Name: order_form_lines form_selection_source; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER form_selection_source BEFORE INSERT OR UPDATE ON public.order_form_lines FOR EACH ROW EXECUTE FUNCTION public.so_form_selection_guard();


--
-- Name: fulfillment_runs fulfillment_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER fulfillment_event AFTER UPDATE ON public.fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('state', 'fulfillment', 'fulfillment_id');


--
-- Name: fulfillment_runs fulfillment_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER fulfillment_initial BEFORE INSERT ON public.fulfillment_runs FOR EACH ROW EXECUTE FUNCTION public.so_initial_state_guard('state', '신규');


--
-- Name: fulfillment_runs fulfillment_retention_evidence; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER fulfillment_retention_evidence AFTER INSERT OR UPDATE ON public.fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_retention_source_evidence();


--
-- Name: fulfillment_runs fulfillment_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER fulfillment_state BEFORE UPDATE ON public.fulfillment_runs FOR EACH ROW EXECUTE FUNCTION public.so_state_change_guard('state', 'fulfillment');


--
-- Name: batch_handoff_downloads handoff_download_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER handoff_download_guard BEFORE INSERT OR DELETE OR UPDATE ON public.batch_handoff_downloads FOR EACH ROW EXECUTE FUNCTION public.so_handoff_download_guard();


--
-- Name: state_events handoff_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER handoff_event AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.transition_id = ANY (ARRAY['TRN-PO-08'::text, 'TRN-PO-17'::text, 'TRN-PO-25'::text, 'TRN-PO-33'::text, 'TRN-PO-34'::text, 'TRN-PO-35'::text, 'TRN-PO-36'::text, 'TRN-PO-38'::text, 'TRN-PO-39'::text, 'TRN-CAN-24'::text, 'TRN-RET-18'::text, 'TRN-ORD-05'::text, 'TRN-CAN-32'::text, 'TRN-CAN-33'::text, 'TRN-CAN-34'::text, 'TRN-CAN-35'::text, 'TRN-CAN-36'::text, 'TRN-CAN-37'::text])) OR ((new.domain = 'cancel'::text) AND (new.from_state = '감지됨'::text) AND (new.transition_id <> 'TRN-CAN-17'::text)))) EXECUTE FUNCTION public.so_handoff_event_guard();


--
-- Name: batch_handoff_files handoff_file_valid; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER handoff_file_valid AFTER INSERT OR UPDATE ON public.batch_handoff_files DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_handoff_file_valid();


--
-- Name: batch_handoff_files handoff_file_write; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER handoff_file_write BEFORE INSERT OR DELETE OR UPDATE ON public.batch_handoff_files FOR EACH ROW EXECUTE FUNCTION public.so_handoff_file_write();


--
-- Name: state_events handoff_left_empty; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER handoff_left_empty AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.transition_id = ANY (ARRAY['TRN-PO-05'::text, 'TRN-PO-34'::text, 'TRN-PO-35'::text, 'TRN-PO-36'::text, 'TRN-PO-38'::text, 'TRN-PO-39'::text, 'TRN-PO-41'::text, 'TRN-PO-42'::text]))) EXECUTE FUNCTION public.so_closed_batch_guard();


--
-- Name: delivery_attempts handoff_mark; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER handoff_mark AFTER INSERT ON public.delivery_attempts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.mark_event_id IS NOT NULL)) EXECUTE FUNCTION public.so_handoff_mark_guard();


--
-- Name: delivery_attempts handoff_mark_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER handoff_mark_immutable AFTER UPDATE ON public.delivery_attempts FOR EACH ROW WHEN ((num_nonnulls(old.mark_event_id, new.mark_event_id) > 0)) EXECUTE FUNCTION public.so_handoff_mark_guard();


--
-- Name: asset_order_items handoff_membership_seal; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER handoff_membership_seal BEFORE INSERT ON public.asset_order_items FOR EACH ROW EXECUTE FUNCTION public.so_handoff_membership_seal();


--
-- Name: human_checks human_checks_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER human_checks_relations AFTER INSERT OR UPDATE ON public.human_checks DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: human_checks human_checks_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER human_checks_snapshot BEFORE INSERT ON public.human_checks FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_guard();


--
-- Name: batch_preview_assets immutable_g09; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_g09 BEFORE DELETE OR UPDATE ON public.batch_preview_assets FOR EACH ROW EXECUTE FUNCTION public.so_g09_immutable();


--
-- Name: exception_job_evidence immutable_g09; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_g09 BEFORE DELETE OR UPDATE ON public.exception_job_evidence FOR EACH ROW EXECUTE FUNCTION public.so_g09_immutable();


--
-- Name: job_input_snapshots immutable_g09; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_g09 BEFORE DELETE OR UPDATE ON public.job_input_snapshots FOR EACH ROW EXECUTE FUNCTION public.so_g09_immutable();


--
-- Name: job_input_statuses immutable_g09; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_g09 BEFORE DELETE OR UPDATE ON public.job_input_statuses FOR EACH ROW EXECUTE FUNCTION public.so_g09_immutable();


--
-- Name: job_input_targets immutable_g09; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_g09 BEFORE DELETE OR UPDATE ON public.job_input_targets FOR EACH ROW EXECUTE FUNCTION public.so_g09_immutable();


--
-- Name: job_target_observations immutable_g09; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_g09 BEFORE DELETE OR UPDATE ON public.job_target_observations FOR EACH ROW EXECUTE FUNCTION public.so_g09_immutable();


--
-- Name: job_input_snapshots input_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER input_complete AFTER INSERT ON public.job_input_snapshots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_job_input_complete();


--
-- Name: file_assets input_file_value; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER input_file_value BEFORE UPDATE ON public.file_assets FOR EACH ROW EXECUTE FUNCTION public.so_input_referenced_value_guard();


--
-- Name: shipments input_shipment_value; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER input_shipment_value BEFORE UPDATE ON public.shipments FOR EACH ROW EXECUTE FUNCTION public.so_input_referenced_value_guard();


--
-- Name: job_input_statuses input_status_enqueue; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER input_status_enqueue BEFORE INSERT ON public.job_input_statuses FOR EACH ROW EXECUTE FUNCTION public.so_input_child_insert();


--
-- Name: job_input_statuses input_statuses_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER input_statuses_complete AFTER INSERT ON public.job_input_statuses DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_job_input_complete();


--
-- Name: job_input_targets input_target_enqueue; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER input_target_enqueue BEFORE INSERT ON public.job_input_targets FOR EACH ROW EXECUTE FUNCTION public.so_input_child_insert();


--
-- Name: job_input_targets input_targets_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER input_targets_complete AFTER INSERT ON public.job_input_targets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_job_input_complete();


--
-- Name: intakes intake_asset_membership; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER intake_asset_membership AFTER INSERT OR UPDATE OF original_asset_id ON public.intakes FOR EACH ROW EXECUTE FUNCTION public.so_asset_intake_membership();


--
-- Name: intake_batches intake_batches_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER intake_batches_relations AFTER INSERT OR UPDATE ON public.intake_batches DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: intakes intake_discard_evidence; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER intake_discard_evidence AFTER INSERT OR UPDATE ON public.intakes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_discard_evidence_guard();


--
-- Name: intakes intake_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER intake_event AFTER UPDATE ON public.intakes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('state', 'intake', 'intake_id');


--
-- Name: intakes intake_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER intake_initial BEFORE INSERT ON public.intakes FOR EACH ROW EXECUTE FUNCTION public.so_initial_state_guard('state', '접수됨');


--
-- Name: intake_lines intake_line_asset_membership; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER intake_line_asset_membership AFTER INSERT OR UPDATE OF batch_id ON public.intake_lines FOR EACH ROW EXECUTE FUNCTION public.so_asset_intake_membership();


--
-- Name: intake_lines intake_line_retention; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER intake_line_retention BEFORE INSERT OR UPDATE ON public.intake_lines FOR EACH ROW EXECUTE FUNCTION public.so_intake_line_retention_guard();


--
-- Name: orders intake_order_evidence; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER intake_order_evidence AFTER INSERT OR UPDATE ON public.orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_intake_order_evidence();


--
-- Name: orders intake_order_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER intake_order_guard BEFORE INSERT OR UPDATE OF intake_id ON public.orders FOR EACH ROW EXECUTE FUNCTION public.so_intake_order_guard();


--
-- Name: intakes intake_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER intake_state BEFORE UPDATE ON public.intakes FOR EACH ROW EXECUTE FUNCTION public.so_state_change_guard('state', 'intake');


--
-- Name: intakes intakes_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER intakes_relations AFTER INSERT OR UPDATE ON public.intakes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: job_attempt_events job_attempt_events_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER job_attempt_events_immutable BEFORE DELETE OR UPDATE ON public.job_attempt_events FOR EACH ROW EXECUTE FUNCTION public.so_immutable_guard();


--
-- Name: job_attempt_events job_attempt_events_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER job_attempt_events_relations AFTER INSERT OR UPDATE ON public.job_attempt_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: job_attempts job_attempts_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER job_attempts_immutable BEFORE DELETE OR UPDATE ON public.job_attempts FOR EACH ROW EXECUTE FUNCTION public.so_immutable_guard();


--
-- Name: job_attempts job_attempts_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER job_attempts_snapshot BEFORE INSERT ON public.job_attempts FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_guard();


--
-- Name: jobs job_enqueue_stamp; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER job_enqueue_stamp BEFORE INSERT ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.so_job_enqueue_stamp();


--
-- Name: jobs job_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER job_event AFTER UPDATE ON public.jobs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('state', 'job', 'job_id');


--
-- Name: jobs job_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER job_initial BEFORE INSERT ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.so_initial_state_guard('state', '예약됨');


--
-- Name: jobs job_input_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER job_input_complete AFTER INSERT ON public.jobs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_job_input_complete();


--
-- Name: jobs job_input_identity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER job_input_identity BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.so_job_input_identity();


--
-- Name: jobs job_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER job_state BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.so_state_change_guard('state', 'job');


--
-- Name: job_write_permits job_write_permits_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER job_write_permits_immutable BEFORE DELETE OR UPDATE ON public.job_write_permits FOR EACH ROW EXECUTE FUNCTION public.so_immutable_guard();


--
-- Name: job_write_permits job_write_permits_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER job_write_permits_snapshot BEFORE INSERT ON public.job_write_permits FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_guard();


--
-- Name: jobs jobs_immutable_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER jobs_immutable_snapshot BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_immutable();


--
-- Name: fulfillment_runs line_supplier; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER line_supplier AFTER UPDATE ON public.fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.supplier_id IS DISTINCT FROM old.supplier_id)) EXECUTE FUNCTION public.so_line_supplier_guard();


--
-- Name: po_assignments line_supplier; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER line_supplier AFTER INSERT OR UPDATE ON public.po_assignments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_line_supplier_guard();


--
-- Name: po_lines line_supplier; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER line_supplier AFTER INSERT ON public.po_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.ended_at IS NULL)) EXECUTE FUNCTION public.so_line_supplier_guard();


--
-- Name: po_lines line_supplier_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER line_supplier_update AFTER UPDATE ON public.po_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.ended_at IS NULL) AND ((new.supplier_id IS DISTINCT FROM old.supplier_id) OR (new.fulfillment_id IS DISTINCT FROM old.fulfillment_id)))) EXECUTE FUNCTION public.so_line_supplier_guard();


--
-- Name: sales_listings listing_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER listing_event AFTER UPDATE ON public.sales_listings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('mapping_state', 'listing', 'listing_id');


--
-- Name: sales_listings listing_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER listing_initial BEFORE INSERT ON public.sales_listings FOR EACH ROW EXECUTE FUNCTION public.so_initial_state_guard('mapping_state', '발견됨');


--
-- Name: sales_listings listing_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER listing_state BEFORE UPDATE ON public.sales_listings FOR EACH ROW EXECUTE FUNCTION public.so_state_change_guard('mapping_state', 'listing');


--
-- Name: kakao_connections local_identity_connection; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER local_identity_connection BEFORE INSERT OR UPDATE ON public.kakao_connections FOR EACH ROW EXECUTE FUNCTION public.so_local_identity_namespace_guard();


--
-- Name: oidc_login_transactions local_identity_oidc; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER local_identity_oidc BEFORE INSERT OR UPDATE ON public.oidc_login_transactions FOR EACH ROW EXECUTE FUNCTION public.so_local_identity_oidc_guard();


--
-- Name: local_identity_verifications local_identity_result; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER local_identity_result AFTER INSERT ON public.local_identity_verifications DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_local_identity_result_guard();


--
-- Name: seller_sessions local_identity_session; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER local_identity_session BEFORE INSERT OR UPDATE ON public.seller_sessions FOR EACH ROW EXECUTE FUNCTION public.so_local_identity_session_guard();


--
-- Name: users local_identity_user; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER local_identity_user BEFORE INSERT OR UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.so_local_identity_namespace_guard();


--
-- Name: local_identity_verifications local_identity_verification; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER local_identity_verification BEFORE INSERT OR DELETE OR UPDATE ON public.local_identity_verifications FOR EACH ROW EXECUTE FUNCTION public.so_local_identity_verification_guard();


--
-- Name: runner_scope_login_reports login_report_valid; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER login_report_valid BEFORE INSERT OR UPDATE ON public.runner_scope_login_reports FOR EACH ROW EXECUTE FUNCTION public.so_login_report_guard();


--
-- Name: mapping_rules mapping_rules_immutable_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER mapping_rules_immutable_snapshot BEFORE UPDATE ON public.mapping_rules FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_immutable();


--
-- Name: notification_deliveries notification_deliveries_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER notification_deliveries_relations AFTER INSERT OR UPDATE ON public.notification_deliveries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: job_target_observations observation_input; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER observation_input AFTER INSERT ON public.job_target_observations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_observation_input();


--
-- Name: oidc_login_transactions oidc_consume; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER oidc_consume BEFORE UPDATE ON public.oidc_login_transactions FOR EACH ROW EXECUTE FUNCTION public.so_oidc_consume_guard();


--
-- Name: option_cost_versions option_cost_versions_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER option_cost_versions_immutable BEFORE DELETE OR UPDATE ON public.option_cost_versions FOR EACH ROW EXECUTE FUNCTION public.so_immutable_guard();


--
-- Name: order_form_lines order_form_lines_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER order_form_lines_relations AFTER INSERT OR UPDATE ON public.order_form_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: platform_control platform_control_immutable_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER platform_control_immutable_snapshot BEFORE UPDATE ON public.platform_control FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_immutable();


--
-- Name: po_lines po_line_ended_once; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER po_line_ended_once BEFORE UPDATE ON public.po_lines FOR EACH ROW WHEN (((old.ended_at IS NOT NULL) AND (new.ended_at IS DISTINCT FROM old.ended_at))) EXECUTE FUNCTION public.so_line_end_guard();


--
-- Name: po_lines po_line_freeze; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER po_line_freeze BEFORE INSERT OR DELETE OR UPDATE ON public.po_lines FOR EACH ROW EXECUTE FUNCTION public.so_freeze_guard();


--
-- Name: batch_preview_assets preview_valid; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER preview_valid AFTER INSERT ON public.batch_preview_assets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_preview_valid();


--
-- Name: intakes public_intake_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER public_intake_complete AFTER INSERT OR UPDATE ON public.intakes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_public_submission_complete();


--
-- Name: intakes public_intake_source; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER public_intake_source BEFORE INSERT OR DELETE OR UPDATE ON public.intakes FOR EACH ROW EXECUTE FUNCTION public.so_public_intake_guard();


--
-- Name: intake_lines public_line_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER public_line_complete AFTER INSERT OR UPDATE ON public.intake_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_public_submission_complete();


--
-- Name: intake_lines public_line_source; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER public_line_source BEFORE INSERT OR DELETE OR UPDATE ON public.intake_lines FOR EACH ROW EXECUTE FUNCTION public.so_public_line_guard();


--
-- Name: command_receipts public_receipt_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER public_receipt_complete AFTER INSERT OR UPDATE ON public.command_receipts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_public_submission_complete();


--
-- Name: command_receipts public_receipt_source; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER public_receipt_source BEFORE INSERT OR DELETE OR UPDATE ON public.command_receipts FOR EACH ROW EXECUTE FUNCTION public.so_public_receipt_guard();


--
-- Name: purchase_orders purchase_orders_immutable_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER purchase_orders_immutable_snapshot BEFORE UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_immutable();


--
-- Name: state_events read_deadline_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER read_deadline_event AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_read_deadline_event();


--
-- Name: read_snapshots read_snapshot_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER read_snapshot_complete AFTER INSERT ON public.read_snapshots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_complete();


--
-- Name: read_snapshot_excluded_orders read_snapshot_excluded_limit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_excluded_limit AFTER INSERT ON public.read_snapshot_excluded_orders REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_excluded_limit();


--
-- Name: read_snapshots read_snapshot_excluded_total; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER read_snapshot_excluded_total AFTER INSERT ON public.read_snapshots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.excluded_order_count IS NOT NULL)) EXECUTE FUNCTION public.so_read_snapshot_excluded_total();


--
-- Name: read_snapshot_connection_rows read_snapshot_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_guard BEFORE INSERT OR UPDATE ON public.read_snapshot_connection_rows FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();


--
-- Name: read_snapshot_coverage read_snapshot_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_guard BEFORE INSERT OR UPDATE ON public.read_snapshot_coverage FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();


--
-- Name: read_snapshot_dispatch_items read_snapshot_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_guard BEFORE INSERT OR UPDATE ON public.read_snapshot_dispatch_items FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();


--
-- Name: read_snapshot_dispatches read_snapshot_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_guard BEFORE INSERT OR UPDATE ON public.read_snapshot_dispatches FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();


--
-- Name: read_snapshot_excluded_orders read_snapshot_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_guard BEFORE INSERT OR UPDATE ON public.read_snapshot_excluded_orders FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_excluded_guard();


--
-- Name: read_snapshot_product_list_items read_snapshot_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_guard BEFORE INSERT OR UPDATE ON public.read_snapshot_product_list_items FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();


--
-- Name: read_snapshot_products read_snapshot_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_guard BEFORE INSERT OR UPDATE ON public.read_snapshot_products FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();


--
-- Name: read_snapshot_tasks read_snapshot_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_guard BEFORE INSERT OR UPDATE ON public.read_snapshot_tasks FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();


--
-- Name: read_snapshot_tokens read_snapshot_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_guard BEFORE INSERT OR UPDATE ON public.read_snapshot_tokens FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();


--
-- Name: read_snapshots read_snapshot_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_guard BEFORE INSERT OR UPDATE ON public.read_snapshots FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();


--
-- Name: read_snapshot_dispatch_items read_snapshot_remaining; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_remaining BEFORE INSERT ON public.read_snapshot_dispatch_items FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_remaining();


--
-- Name: read_snapshot_tasks read_snapshot_task_facts; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_task_facts BEFORE INSERT ON public.read_snapshot_tasks FOR EACH ROW WHEN (((new.facts_version IS NOT NULL) AND ((new.target_kind = 'claim'::text) OR (new.claim_id IS NOT NULL) OR (new.shipment_id IS NOT NULL)))) EXECUTE FUNCTION public.so_read_snapshot_task_facts();


--
-- Name: read_snapshot_tasks read_snapshot_task_products; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER read_snapshot_task_products AFTER INSERT ON public.read_snapshot_tasks REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_task_products();


--
-- Name: reconsent_command_receipts reconsent_receipt_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER reconsent_receipt_snapshot BEFORE INSERT OR UPDATE ON public.reconsent_command_receipts FOR EACH ROW EXECUTE FUNCTION public.so_auth_receipt_snapshot();


--
-- Name: runner_registrations registration_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER registration_event AFTER UPDATE ON public.runner_registrations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('state', 'registration', 'registration_id');


--
-- Name: runner_registrations registration_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER registration_initial BEFORE INSERT ON public.runner_registrations FOR EACH ROW EXECUTE FUNCTION public.so_initial_state_guard('state', '미등록');


--
-- Name: runner_registrations registration_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER registration_state BEFORE UPDATE ON public.runner_registrations FOR EACH ROW EXECUTE FUNCTION public.so_state_change_guard('state', 'registration');


--
-- Name: claims return_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER return_event AFTER UPDATE ON public.claims DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('return_state', 'return', 'claim_id');


--
-- Name: claims return_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER return_initial BEFORE INSERT ON public.claims FOR EACH ROW WHEN ((new.return_state IS NOT NULL)) EXECUTE FUNCTION public.so_initial_state_guard('return_state', '접수감지');


--
-- Name: claims return_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER return_state BEFORE UPDATE ON public.claims FOR EACH ROW EXECUTE FUNCTION public.so_state_change_guard('return_state', 'return');


--
-- Name: fulfillment_runs run_supplier; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER run_supplier AFTER UPDATE ON public.fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.supplier_id IS DISTINCT FROM old.supplier_id) OR ((new.version <> old.version) AND (new.state = old.state)))) EXECUTE FUNCTION public.so_run_supplier_guard();


--
-- Name: runner_commands runner_commands_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER runner_commands_snapshot BEFORE INSERT ON public.runner_commands FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_guard();


--
-- Name: schedule_settings schedule_shape; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER schedule_shape AFTER INSERT OR UPDATE ON public.schedule_settings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_schedule_shape();


--
-- Name: schedule_default_slots schedule_slots_shape; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER schedule_slots_shape AFTER INSERT OR DELETE OR UPDATE ON public.schedule_default_slots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_schedule_shape();


--
-- Name: sellers seller_signup_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER seller_signup_complete AFTER INSERT ON public.sellers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_seller_signup_guard();


--
-- Name: runner_commands session_check_issue; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER session_check_issue BEFORE INSERT OR UPDATE ON public.runner_commands FOR EACH ROW EXECUTE FUNCTION public.so_session_check_issue();


--
-- Name: seller_sessions session_issuance; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER session_issuance AFTER INSERT ON public.seller_sessions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_session_guard();


--
-- Name: share_attempts share_attempts_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER share_attempts_relations AFTER INSERT OR UPDATE ON public.share_attempts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: shipments shipments_immutable_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER shipments_immutable_snapshot BEFORE UPDATE ON public.shipments FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_immutable();


--
-- Name: users signup_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER signup_complete AFTER INSERT OR UPDATE ON public.users DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_signup_guard();


--
-- Name: signup_command_receipts signup_receipt_atomic; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER signup_receipt_atomic AFTER INSERT OR UPDATE ON public.signup_command_receipts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_signup_receipt_guard();


--
-- Name: signup_command_receipts signup_receipt_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER signup_receipt_snapshot BEFORE INSERT OR UPDATE ON public.signup_command_receipts FOR EACH ROW EXECUTE FUNCTION public.so_auth_receipt_snapshot();


--
-- Name: purchase_orders slot_release; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER slot_release AFTER UPDATE ON public.purchase_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.slot_released AND (NOT old.slot_released))) EXECUTE FUNCTION public.so_slot_release_guard();


--
-- Name: job_input_snapshots snapshot_enqueue_identity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER snapshot_enqueue_identity BEFORE INSERT ON public.job_input_snapshots FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_enqueue_identity();


--
-- Name: state_events state_event_valid; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER state_event_valid AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_event_guard();


--
-- Name: state_events state_events_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER state_events_immutable BEFORE DELETE OR UPDATE ON public.state_events FOR EACH ROW EXECUTE FUNCTION public.so_immutable_guard();


--
-- Name: account_leases supplier_lease_method; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER supplier_lease_method BEFORE INSERT OR UPDATE ON public.account_leases FOR EACH ROW EXECUTE FUNCTION public.so_supplier_lease_method();


--
-- Name: supplier_replies supplier_replies_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER supplier_replies_immutable BEFORE DELETE OR UPDATE ON public.supplier_replies FOR EACH ROW EXECUTE FUNCTION public.so_immutable_guard();


--
-- Name: supplier_replies supplier_replies_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER supplier_replies_relations AFTER INSERT OR UPDATE ON public.supplier_replies DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: supplier_connections supplier_scope_identity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER supplier_scope_identity BEFORE INSERT OR UPDATE ON public.supplier_connections FOR EACH ROW EXECUTE FUNCTION public.so_supplier_scope_identity();


--
-- Name: suppliers suppliers_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER suppliers_relations AFTER INSERT OR UPDATE ON public.suppliers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: po_lines switch_leave; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER switch_leave AFTER UPDATE ON public.po_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((old.ended_at IS NULL) AND (new.ended_at IS NOT NULL))) EXECUTE FUNCTION public.so_switch_leave_guard();


--
-- Name: state_events switch_leave; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER switch_leave AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.transition_id = ANY (ARRAY['TRN-ORD-35'::text, 'TRN-ORD-36'::text, 'TRN-ORD-46'::text, 'TRN-ORD-47'::text]))) EXECUTE FUNCTION public.so_switch_leave_guard();


--
-- Name: purchase_orders template_batch_binding; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER template_batch_binding BEFORE INSERT OR UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.so_template_binding_guard();


--
-- Name: suppliers template_current; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER template_current BEFORE INSERT OR UPDATE ON public.suppliers FOR EACH ROW EXECUTE FUNCTION public.so_template_pointer_guard();


--
-- Name: po_exclusions template_exclusion_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER template_exclusion_complete AFTER INSERT OR UPDATE ON public.po_exclusions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_template_exclusion_complete();


--
-- Name: po_exclusions template_exclusion_identity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER template_exclusion_identity BEFORE INSERT OR DELETE OR UPDATE ON public.po_exclusions FOR EACH ROW EXECUTE FUNCTION public.so_template_exclusion_identity();


--
-- Name: po_exclusion_template_columns template_exclusion_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER template_exclusion_insert BEFORE INSERT ON public.po_exclusion_template_columns FOR EACH ROW EXECUTE FUNCTION public.so_template_exclusion_guard();


--
-- Name: batch_template_line_snapshots template_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER template_immutable BEFORE DELETE OR UPDATE ON public.batch_template_line_snapshots FOR EACH ROW EXECUTE FUNCTION public.so_template_immutable();


--
-- Name: batch_template_snapshots template_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER template_immutable BEFORE DELETE OR UPDATE ON public.batch_template_snapshots FOR EACH ROW EXECUTE FUNCTION public.so_template_immutable();


--
-- Name: po_exclusion_template_columns template_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER template_immutable BEFORE DELETE OR UPDATE ON public.po_exclusion_template_columns FOR EACH ROW EXECUTE FUNCTION public.so_template_immutable();


--
-- Name: supplier_template_versions template_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER template_immutable BEFORE DELETE OR UPDATE ON public.supplier_template_versions FOR EACH ROW EXECUTE FUNCTION public.so_template_immutable();


--
-- Name: job_input_snapshots template_job_binding; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER template_job_binding BEFORE INSERT ON public.job_input_snapshots FOR EACH ROW EXECUTE FUNCTION public.so_template_binding_guard();


--
-- Name: batch_template_line_snapshots template_line_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER template_line_insert BEFORE INSERT ON public.batch_template_line_snapshots FOR EACH ROW EXECUTE FUNCTION public.so_template_snapshot_guard();


--
-- Name: batch_preview_assets template_preview_binding; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER template_preview_binding BEFORE INSERT ON public.batch_preview_assets FOR EACH ROW EXECUTE FUNCTION public.so_template_binding_guard();


--
-- Name: supplier_template_versions template_publish_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER template_publish_complete AFTER INSERT ON public.supplier_template_versions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_template_publish_complete();


--
-- Name: batch_template_snapshots template_snapshot_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER template_snapshot_complete AFTER INSERT ON public.batch_template_snapshots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_template_snapshot_complete();


--
-- Name: batch_template_snapshots template_snapshot_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER template_snapshot_insert BEFORE INSERT ON public.batch_template_snapshots FOR EACH ROW EXECUTE FUNCTION public.so_template_snapshot_guard();


--
-- Name: supplier_template_versions template_version_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER template_version_insert BEFORE INSERT ON public.supplier_template_versions FOR EACH ROW EXECUTE FUNCTION public.so_template_version_guard();


--
-- Name: claims terminal_integrity_claim; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER terminal_integrity_claim AFTER INSERT OR UPDATE ON public.claims DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_terminal_integrity_trigger();


--
-- Name: state_events terminal_integrity_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER terminal_integrity_event AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_terminal_integrity_trigger();


--
-- Name: fulfillment_runs terminal_integrity_fulfillment; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER terminal_integrity_fulfillment AFTER INSERT OR UPDATE ON public.fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_terminal_integrity_trigger();


--
-- Name: tracking_reservations tracking_reservations_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER tracking_reservations_relations AFTER INSERT OR UPDATE ON public.tracking_reservations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: state_events unmatched_cancel_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER unmatched_cancel_event AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_unmatched_cancel_event();


--
-- Name: user_consent_events user_consent_events_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER user_consent_events_immutable BEFORE DELETE OR UPDATE ON public.user_consent_events FOR EACH ROW EXECUTE FUNCTION public.so_immutable_guard();


--
-- Name: schedule_slots workplace_revision; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER workplace_revision AFTER INSERT OR UPDATE ON public.schedule_slots FOR EACH ROW EXECUTE FUNCTION public.so_workplace_revision();


--
-- Name: supplier_closed_days workplace_revision; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER workplace_revision AFTER INSERT OR UPDATE ON public.supplier_closed_days FOR EACH ROW EXECUTE FUNCTION public.so_workplace_revision();


--
-- Name: file_assets z_file_inspection; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_file_inspection BEFORE INSERT OR UPDATE ON public.file_assets FOR EACH ROW EXECUTE FUNCTION public.so_file_inspection_guard();


--
-- Name: file_inspection_errors z_file_inspection; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_file_inspection BEFORE INSERT OR DELETE OR UPDATE ON public.file_inspection_errors FOR EACH ROW EXECUTE FUNCTION public.so_file_inspection_error_guard();


--
-- Name: file_assets z_file_inspection_consistent; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER z_file_inspection_consistent AFTER UPDATE ON public.file_assets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_file_inspection_consistent('id');


--
-- Name: file_inspection_errors z_file_inspection_consistent; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER z_file_inspection_consistent AFTER INSERT OR DELETE ON public.file_inspection_errors DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_file_inspection_consistent('asset_id');


--
-- Name: file_assets z_file_preview_delete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_file_preview_delete BEFORE DELETE ON public.file_assets FOR EACH ROW WHEN ((old.preview_object_key IS NOT NULL)) EXECUTE FUNCTION public.so_file_preview_delete_guard();


--
-- Name: po_assignments z_mutation_lock; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_lock AFTER INSERT OR DELETE OR UPDATE ON public.po_assignments FOR EACH ROW EXECUTE FUNCTION public.so_mutation_lock_rows('order_item_id,fulfillment_id,batch_id,line_id');


--
-- Name: po_lines z_mutation_lock; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_lock AFTER INSERT OR DELETE OR UPDATE ON public.po_lines FOR EACH ROW EXECUTE FUNCTION public.so_mutation_lock_rows('batch_id,fulfillment_id,order_item_id,quantity,supplier_id,ended_at,product_snapshot,option_snapshot,sku_snapshot');


--
-- Name: channel_connections z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.channel_connections FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('sales_source_id,provider,credential_ref,credential_generation,state,external_account_id,expires_at,revoked_at');


--
-- Name: claims z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.claims FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('order_item_id,external_status_raw,cancel_state,return_state,closed_at,deadline_at,deadline_date_only,replacement_run_id,supplier_reply_due_at');


--
-- Name: connection_collection_settings z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.connection_collection_settings FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('connection_id,optional_collection_enabled,optional_collection_minutes');


--
-- Name: connection_operations z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.connection_operations FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('connection_id,operation_kind,method,execution_location,enabled,auto_ack_enabled,config_version');


--
-- Name: credential_secrets z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.credential_secrets FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('connection_id,supplier_connection_id,generation,ciphertext,revoked_at');


--
-- Name: delivery_attempts z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.delivery_attempts FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('batch_id,confirmation_kind,confirmed_by,confirmed_at,provider_event_id,room_fingerprint,failure_code');


--
-- Name: fulfillment_runs z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.fulfillment_runs FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('order_item_id,supplier_id,option_snapshot,components_snapshot,mapping_revision,replacement_claim_id,prior_run_id,dispatched_confirmed_at,stopped_at,ended_at,terminal_outcome,current_shipment_id,portal_locked_at,state');


--
-- Name: mapping_rules z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.mapping_rules FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('listing_id,sale_option_id,quantity_multiplier,revision,retired_at');


--
-- Name: option_components z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.option_components FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('sale_option_id,sku_id,units');


--
-- Name: option_cost_versions z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.option_cost_versions FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('sale_option_id,amount_krw,effective_from,initial_backfill');


--
-- Name: order_items z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('order_id,sales_source_id,listing_id,sale_option_id,mapping_rule_id,quantity,name_snapshot,option_snapshot,external_status_raw,external_order_type,dispatch_due_at,gross_line_krw,discount_line_krw,price_basis,cost_version_id,cancel_confirmed_at,return_confirmed_at');


--
-- Name: order_recipients z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.order_recipients FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('order_item_id,encrypted_name,encrypted_phone,phone_kind,encrypted_address,encrypted_postcode,encrypted_memo,privacy_state,masked_at');


--
-- Name: orders z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('sales_source_id,connection_id,ordered_at,paid_at,seller_confirmed_at,payment_confirmed_by');


--
-- Name: po_exclusions z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.po_exclusions FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('batch_id,order_item_id,reason,override_by,override_at');


--
-- Name: product_schedules z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.product_schedules FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('enabled,timezone,product_id,supplier_id,workplace,set_by');


--
-- Name: products z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('name,default_supplier_id,default_schedule_id,representative_image_id,retired_at');


--
-- Name: purchase_orders z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,frozen_at,completed_at,confirmation_due_at,locked_at,expires_at,state,delivered_at,delivery_evidence_event_id,delivery_attempt_id,confirmed_at');


--
-- Name: sale_option_supplier_items z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.sale_option_supplier_items FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('sale_option_id,supplier_id,item_name');


--
-- Name: sale_options z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.sale_options FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('product_id,name,supplier_override_id,schedule_override_id,retired_at');


--
-- Name: sales_listings z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.sales_listings FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('sales_source_id,source_listing_key,external_product_id,external_option_id,product_name_raw,option_text_raw,price_krw,sale_status_raw,missing_since,retired_at,mapping_state');


--
-- Name: sales_sources z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.sales_sources FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('label,kind');


--
-- Name: schedule_slots z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.schedule_slots FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('schedule_id,local_time,weekdays,enabled,retired_at');


--
-- Name: shipments z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.shipments FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('fulfillment_id,revision,carrier_code,tracking_number_raw,tracking_number_key,validation_result,superseded_at');


--
-- Name: skus z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.skus FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('name,supplier_id,supplier_item_code,code');


--
-- Name: supplier_closed_day_targets z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE ON public.supplier_closed_day_targets FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('supplier_id,retired_at');


--
-- Name: supplier_closed_days z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE ON public.supplier_closed_days FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('name,scope,set_by,day_rule,month_day,week_ordinal,weekday,starts_on,ends_on,retired_at');


--
-- Name: supplier_connections z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.supplier_connections FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('supplier_id,platform_name,external_account_id,credential_ref,state,browser_profile_ref,method,retired_at');


--
-- Name: supplier_contacts z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.supplier_contacts FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('supplier_id,encrypted_name,encrypted_phone,encrypted_email,key_reference');


--
-- Name: supplier_replies z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.supplier_replies FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('line_id,claim_id,reply_kind,result,reason,shipment_id,photo_asset_id');


--
-- Name: suppliers z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.suppliers FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('name,kind,contact_ref,delivery_channel,send_mode,mode_enabled_at,confirmed_batch_count,confirmation_due_rule,confirmation_due_minutes,template_asset_id,last_room_fingerprint,current_template_version_id');


--
-- Name: tracking_reservations z_mutation_propagate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.tracking_reservations FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('order_item_id,shipment_id,tracking_number_key');


--
-- Name: po_assignments z_mutation_propagate_delete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate_delete AFTER DELETE ON public.po_assignments REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.so_mutation_propagate_rows('order_item_id,fulfillment_id,batch_id,line_id');


--
-- Name: po_lines z_mutation_propagate_delete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate_delete AFTER DELETE ON public.po_lines REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.so_mutation_propagate_rows('batch_id,fulfillment_id,order_item_id,quantity,supplier_id,ended_at,product_snapshot,option_snapshot,sku_snapshot');


--
-- Name: po_assignments z_mutation_propagate_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate_insert AFTER INSERT ON public.po_assignments REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.so_mutation_propagate_rows('order_item_id,fulfillment_id,batch_id,line_id');


--
-- Name: po_lines z_mutation_propagate_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate_insert AFTER INSERT ON public.po_lines REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.so_mutation_propagate_rows('batch_id,fulfillment_id,order_item_id,quantity,supplier_id,ended_at,product_snapshot,option_snapshot,sku_snapshot');


--
-- Name: order_items z_mutation_propagate_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate_update AFTER UPDATE ON public.order_items FOR EACH ROW WHEN (((old.order_id IS DISTINCT FROM new.order_id) OR (old.sales_source_id IS DISTINCT FROM new.sales_source_id) OR (old.listing_id IS DISTINCT FROM new.listing_id) OR (old.sale_option_id IS DISTINCT FROM new.sale_option_id) OR (old.mapping_rule_id IS DISTINCT FROM new.mapping_rule_id) OR (old.quantity IS DISTINCT FROM new.quantity) OR (old.name_snapshot IS DISTINCT FROM new.name_snapshot) OR (old.option_snapshot IS DISTINCT FROM new.option_snapshot) OR (old.external_status_raw IS DISTINCT FROM new.external_status_raw) OR (old.external_order_type IS DISTINCT FROM new.external_order_type) OR (old.dispatch_due_at IS DISTINCT FROM new.dispatch_due_at) OR (old.gross_line_krw IS DISTINCT FROM new.gross_line_krw) OR (old.discount_line_krw IS DISTINCT FROM new.discount_line_krw) OR (old.price_basis IS DISTINCT FROM new.price_basis) OR (old.cost_version_id IS DISTINCT FROM new.cost_version_id) OR (old.cancel_confirmed_at IS DISTINCT FROM new.cancel_confirmed_at) OR (old.return_confirmed_at IS DISTINCT FROM new.return_confirmed_at))) EXECUTE FUNCTION public.so_mutation_propagate('order_id,sales_source_id,listing_id,sale_option_id,mapping_rule_id,quantity,name_snapshot,option_snapshot,external_status_raw,external_order_type,dispatch_due_at,gross_line_krw,discount_line_krw,price_basis,cost_version_id,cancel_confirmed_at,return_confirmed_at');


--
-- Name: po_assignments z_mutation_propagate_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate_update AFTER UPDATE ON public.po_assignments REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.so_mutation_propagate_rows('order_item_id,fulfillment_id,batch_id,line_id');


--
-- Name: po_lines z_mutation_propagate_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate_update AFTER UPDATE ON public.po_lines REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.so_mutation_propagate_rows('batch_id,fulfillment_id,order_item_id,quantity,supplier_id,ended_at,product_snapshot,option_snapshot,sku_snapshot');


--
-- Name: purchase_orders z_mutation_propagate_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_mutation_propagate_update AFTER UPDATE ON public.purchase_orders FOR EACH ROW WHEN (((old.supplier_id IS DISTINCT FROM new.supplier_id) OR (old.scheduled_at IS DISTINCT FROM new.scheduled_at) OR (old.channel_snapshot IS DISTINCT FROM new.channel_snapshot) OR (old.mode_snapshot IS DISTINCT FROM new.mode_snapshot) OR (old.template_revision IS DISTINCT FROM new.template_revision) OR (old.frozen_at IS DISTINCT FROM new.frozen_at) OR (old.completed_at IS DISTINCT FROM new.completed_at) OR (old.confirmation_due_at IS DISTINCT FROM new.confirmation_due_at) OR (old.locked_at IS DISTINCT FROM new.locked_at) OR (old.expires_at IS DISTINCT FROM new.expires_at) OR (old.state IS DISTINCT FROM new.state) OR (old.delivered_at IS DISTINCT FROM new.delivered_at) OR (old.delivery_evidence_event_id IS DISTINCT FROM new.delivery_evidence_event_id) OR (old.delivery_attempt_id IS DISTINCT FROM new.delivery_attempt_id) OR (old.confirmed_at IS DISTINCT FROM new.confirmed_at))) EXECUTE FUNCTION public.so_mutation_propagate('supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,frozen_at,completed_at,confirmation_due_at,locked_at,expires_at,state,delivered_at,delivery_evidence_event_id,delivery_attempt_id,confirmed_at');


--
-- Name: claims z_self_dispatch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_self_dispatch AFTER UPDATE ON public.claims FOR EACH ROW WHEN ((old.cancel_state IS DISTINCT FROM new.cancel_state)) EXECUTE FUNCTION public.so_self_dispatch_guard();


--
-- Name: fulfillment_runs z_self_dispatch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_self_dispatch AFTER UPDATE ON public.fulfillment_runs FOR EACH ROW WHEN ((old.state IS DISTINCT FROM new.state)) EXECUTE FUNCTION public.so_self_dispatch_guard();


--
-- Name: po_assignments z_self_dispatch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_self_dispatch AFTER INSERT OR DELETE OR UPDATE ON public.po_assignments FOR EACH ROW EXECUTE FUNCTION public.so_self_assignment_guard();


--
-- Name: po_exclusions z_self_dispatch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_self_dispatch AFTER INSERT OR DELETE OR UPDATE ON public.po_exclusions FOR EACH ROW EXECUTE FUNCTION public.so_self_list_guard();


--
-- Name: po_lines z_self_dispatch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_self_dispatch AFTER UPDATE ON public.po_lines FOR EACH ROW WHEN (((old.ended_at IS DISTINCT FROM new.ended_at) OR (old.batch_id IS DISTINCT FROM new.batch_id))) EXECUTE FUNCTION public.so_self_list_guard();


--
-- Name: purchase_orders z_self_dispatch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_self_dispatch AFTER UPDATE ON public.purchase_orders FOR EACH ROW WHEN (((old.state IS DISTINCT FROM new.state) OR ((new.channel_snapshot = 'self'::text) AND (old.frozen_at IS DISTINCT FROM new.frozen_at)))) EXECUTE FUNCTION public.so_self_dispatch_guard();


--
-- Name: po_lines z_self_dispatch_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER z_self_dispatch_insert AFTER INSERT ON public.po_lines FOR EACH ROW EXECUTE FUNCTION public.so_self_list_guard();


--
-- Name: ai_claims zz_auth_account_admission; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_auth_account_admission BEFORE INSERT ON public.ai_claims FOR EACH ROW EXECUTE FUNCTION public.so_account_admission_guard();


--
-- Name: human_checks zz_auth_account_admission; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_auth_account_admission BEFORE INSERT ON public.human_checks FOR EACH ROW EXECUTE FUNCTION public.so_account_admission_guard();


--
-- Name: job_attempts zz_auth_account_admission; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_auth_account_admission BEFORE INSERT ON public.job_attempts FOR EACH ROW EXECUTE FUNCTION public.so_account_admission_guard();


--
-- Name: job_write_permits zz_auth_account_admission; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_auth_account_admission BEFORE INSERT ON public.job_write_permits FOR EACH ROW EXECUTE FUNCTION public.so_account_admission_guard();


--
-- Name: runner_commands zz_auth_account_admission; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_auth_account_admission BEFORE INSERT ON public.runner_commands FOR EACH ROW EXECUTE FUNCTION public.so_account_admission_guard();


--
-- Name: claims zz_claim_retention; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_claim_retention AFTER INSERT OR UPDATE ON public.claims FOR EACH ROW EXECUTE FUNCTION public.so_retention_refresh_trigger();


--
-- Name: fulfillment_runs zz_fulfillment_retention; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_fulfillment_retention AFTER INSERT OR UPDATE ON public.fulfillment_runs FOR EACH ROW EXECUTE FUNCTION public.so_retention_refresh_trigger();


--
-- Name: intakes zz_intake_retention; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_intake_retention BEFORE INSERT OR UPDATE ON public.intakes FOR EACH ROW EXECUTE FUNCTION public.so_intake_retention_guard();


--
-- Name: order_items zz_order_retention_write; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_order_retention_write BEFORE INSERT OR UPDATE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.so_order_retention_write_guard();


--
-- Name: po_lines zz_po_line_end_time; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_po_line_end_time AFTER UPDATE ON public.po_lines FOR EACH ROW WHEN (((old.ended_at IS NULL) AND (new.ended_at IS NOT NULL))) EXECUTE FUNCTION public.so_line_end_time();


--
-- Name: po_lines zz_po_line_end_time_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_po_line_end_time_insert AFTER INSERT ON public.po_lines FOR EACH ROW WHEN ((new.ended_at IS NOT NULL)) EXECUTE FUNCTION public.so_line_end_time();


--
-- Name: order_recipients zz_recipient_retention; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_recipient_retention BEFORE INSERT OR UPDATE ON public.order_recipients FOR EACH ROW EXECUTE FUNCTION public.so_recipient_retention_guard();


--
-- Name: claims zz_send_result; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_send_result AFTER UPDATE ON public.claims FOR EACH ROW WHEN (((old.cancel_state = '감지됨'::text) AND (new.cancel_state <> ALL (ARRAY['감지됨'::text, '고객철회됨'::text, '취소거부됨'::text])))) EXECUTE FUNCTION public.so_send_result_guard();


--
-- Name: fulfillment_runs zz_send_result; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_send_result AFTER UPDATE ON public.fulfillment_runs FOR EACH ROW WHEN (((old.state = '발주대기'::text) AND (new.state = '발주보류'::text))) EXECUTE FUNCTION public.so_send_result_guard();


--
-- Name: po_assignments zz_send_result; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_send_result AFTER UPDATE ON public.po_assignments FOR EACH ROW WHEN (((old.line_id IS DISTINCT FROM new.line_id) OR (old.batch_id IS DISTINCT FROM new.batch_id))) EXECUTE FUNCTION public.so_send_result_guard();


--
-- Name: po_lines zz_send_result; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_send_result AFTER UPDATE ON public.po_lines FOR EACH ROW WHEN (((old.ended_at IS NULL) AND (new.ended_at IS NOT NULL))) EXECUTE FUNCTION public.so_send_result_guard();


--
-- Name: purchase_orders zz_send_start; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER zz_send_start AFTER UPDATE ON public.purchase_orders FOR EACH ROW WHEN (((new.state = '전송중'::text) AND (old.state <> ALL (ARRAY['전송중'::text, '사람확인대기'::text])))) EXECUTE FUNCTION public.so_send_start_guard();


--
-- Name: asset_intakes asset_intakes_seller_id_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_intakes
    ADD CONSTRAINT asset_intakes_seller_id_asset_id_fkey FOREIGN KEY (seller_id, asset_id) REFERENCES public.file_assets(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: asset_intakes asset_intakes_seller_id_intake_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_intakes
    ADD CONSTRAINT asset_intakes_seller_id_intake_id_fkey FOREIGN KEY (seller_id, intake_id) REFERENCES public.intakes(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_attempts attempt_input; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempts
    ADD CONSTRAINT attempt_input FOREIGN KEY (seller_id, job_id, input_revision) REFERENCES public.job_input_snapshots(seller_id, job_id, input_revision) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: auth_consent_head auth_consent_head_current_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_consent_head
    ADD CONSTRAINT auth_consent_head_current_snapshot_id_fkey FOREIGN KEY (current_snapshot_id) REFERENCES public.auth_consent_snapshots(id);


--
-- Name: purchase_orders batch_delivery_attempt; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT batch_delivery_attempt FOREIGN KEY (seller_id, id, delivery_attempt_id) REFERENCES public.delivery_attempts(seller_id, batch_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: purchase_orders batch_delivery_evidence; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT batch_delivery_evidence FOREIGN KEY (seller_id, delivery_evidence_event_id) REFERENCES public.state_events(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: batch_handoff_downloads batch_handoff_downloads_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_downloads
    ADD CONSTRAINT batch_handoff_downloads_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: batch_handoff_files batch_handoff_files_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_files
    ADD CONSTRAINT batch_handoff_files_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: batch_preview_assets batch_preview_assets_seller_id_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_preview_assets
    ADD CONSTRAINT batch_preview_assets_seller_id_asset_id_fkey FOREIGN KEY (seller_id, asset_id) REFERENCES public.file_assets(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: batch_preview_assets batch_preview_assets_seller_id_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_preview_assets
    ADD CONSTRAINT batch_preview_assets_seller_id_batch_id_fkey FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: purchase_orders batch_template_freeze; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT batch_template_freeze FOREIGN KEY (seller_id, id, template_snapshot_id) REFERENCES public.batch_template_snapshots(seller_id, batch_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: batch_template_line_snapshots batch_template_line_snapshots_seller_id_batch_id_line_id_o_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_template_line_snapshots
    ADD CONSTRAINT batch_template_line_snapshots_seller_id_batch_id_line_id_o_fkey FOREIGN KEY (seller_id, batch_id, line_id, order_item_id) REFERENCES public.po_lines(seller_id, batch_id, id, order_item_id);


--
-- Name: batch_template_line_snapshots batch_template_line_snapshots_seller_id_batch_id_snapshot__fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_template_line_snapshots
    ADD CONSTRAINT batch_template_line_snapshots_seller_id_batch_id_snapshot__fkey FOREIGN KEY (seller_id, batch_id, snapshot_id) REFERENCES public.batch_template_snapshots(seller_id, batch_id, id);


--
-- Name: batch_template_line_snapshots batch_template_line_snapshots_seller_id_sale_option_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_template_line_snapshots
    ADD CONSTRAINT batch_template_line_snapshots_seller_id_sale_option_id_fkey FOREIGN KEY (seller_id, sale_option_id) REFERENCES public.sale_options(seller_id, id);


--
-- Name: batch_template_snapshots batch_template_snapshots_seller_id_batch_id_supplier_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_template_snapshots
    ADD CONSTRAINT batch_template_snapshots_seller_id_batch_id_supplier_id_fkey FOREIGN KEY (seller_id, batch_id, supplier_id) REFERENCES public.purchase_orders(seller_id, id, supplier_id);


--
-- Name: batch_template_snapshots batch_template_snapshots_seller_id_supplier_id_template_ve_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_template_snapshots
    ADD CONSTRAINT batch_template_snapshots_seller_id_supplier_id_template_ve_fkey FOREIGN KEY (seller_id, supplier_id, template_version_id, template_revision, rule_format_version) REFERENCES public.supplier_template_versions(seller_id, supplier_id, id, revision, rule_format_version);


--
-- Name: connection_collection_settings connection_collection_settings_seller_id_connection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connection_collection_settings
    ADD CONSTRAINT connection_collection_settings_seller_id_connection_id_fkey FOREIGN KEY (seller_id, connection_id) REFERENCES public.channel_connections(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts delivery_handoff_file; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT delivery_handoff_file FOREIGN KEY (seller_id, batch_id, handoff_file_id) REFERENCES public.batch_handoff_files(seller_id, batch_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts delivery_mark_event; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT delivery_mark_event FOREIGN KEY (seller_id, mark_event_id) REFERENCES public.state_events(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: exception_job_evidence exception_job_evidence_seller_id_exception_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_job_evidence
    ADD CONSTRAINT exception_job_evidence_seller_id_exception_id_fkey FOREIGN KEY (seller_id, exception_id) REFERENCES public.exceptions(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: exception_job_evidence exception_job_evidence_seller_id_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_job_evidence
    ADD CONSTRAINT exception_job_evidence_seller_id_job_id_fkey FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: exception_job_evidence exception_job_evidence_seller_id_state_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_job_evidence
    ADD CONSTRAINT exception_job_evidence_seller_id_state_event_id_fkey FOREIGN KEY (seller_id, state_event_id) REFERENCES public.state_events(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: exceptions exceptions_supplier; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exceptions
    ADD CONSTRAINT exceptions_supplier FOREIGN KEY (seller_id, supplier_id) REFERENCES public.suppliers(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: file_inspection_errors file_inspection_errors_seller_id_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_inspection_errors
    ADD CONSTRAINT file_inspection_errors_seller_id_asset_id_fkey FOREIGN KEY (seller_id, asset_id) REFERENCES public.file_assets(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: sellers fk_000; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sellers
    ADD CONSTRAINT fk_000 FOREIGN KEY (owner_user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: user_consent_events fk_001; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_consent_events
    ADD CONSTRAINT fk_001 FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: seller_sessions fk_002; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT fk_002 FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: signup_command_receipts fk_003; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signup_command_receipts
    ADD CONSTRAINT fk_003 FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: kakao_connections fk_004; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kakao_connections
    ADD CONSTRAINT fk_004 FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: account_closure_requests fk_005; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_closure_requests
    ADD CONSTRAINT fk_005 FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: account_closure_attempts fk_006; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_closure_attempts
    ADD CONSTRAINT fk_006 FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: kakao_unlink_inbox fk_007; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kakao_unlink_inbox
    ADD CONSTRAINT fk_007 FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: sales_sources fk_008; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_sources
    ADD CONSTRAINT fk_008 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: channel_connections fk_009; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channel_connections
    ADD CONSTRAINT fk_009 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: channel_connections fk_010; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channel_connections
    ADD CONSTRAINT fk_010 FOREIGN KEY (seller_id, sales_source_id) REFERENCES public.sales_sources(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: channel_connections fk_011; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channel_connections
    ADD CONSTRAINT fk_011 FOREIGN KEY (seller_id, credential_ref) REFERENCES public.credential_secrets(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: connection_operations fk_012; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connection_operations
    ADD CONSTRAINT fk_012 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: connection_operations fk_013; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connection_operations
    ADD CONSTRAINT fk_013 FOREIGN KEY (seller_id, connection_id) REFERENCES public.channel_connections(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: credential_secrets fk_014; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_secrets
    ADD CONSTRAINT fk_014 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: credential_secrets fk_015; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_secrets
    ADD CONSTRAINT fk_015 FOREIGN KEY (seller_id, connection_id) REFERENCES public.channel_connections(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: credential_secrets fk_016; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_secrets
    ADD CONSTRAINT fk_016 FOREIGN KEY (seller_id, supplier_connection_id) REFERENCES public.supplier_connections(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_registrations fk_017; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_registrations
    ADD CONSTRAINT fk_017 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_registrations fk_018; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_registrations
    ADD CONSTRAINT fk_018 FOREIGN KEY (replacement_confirmed_by) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_devices fk_019; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_devices
    ADD CONSTRAINT fk_019 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: suppliers fk_020; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suppliers
    ADD CONSTRAINT fk_020 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: suppliers fk_021; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suppliers
    ADD CONSTRAINT fk_021 FOREIGN KEY (seller_id, template_asset_id) REFERENCES public.file_assets(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_connections fk_022; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_connections
    ADD CONSTRAINT fk_022 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_connections fk_023; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_connections
    ADD CONSTRAINT fk_023 FOREIGN KEY (seller_id, supplier_id) REFERENCES public.suppliers(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_connections fk_024; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_connections
    ADD CONSTRAINT fk_024 FOREIGN KEY (seller_id, credential_ref) REFERENCES public.credential_secrets(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: products fk_025; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT fk_025 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: products fk_026; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT fk_026 FOREIGN KEY (seller_id, default_supplier_id) REFERENCES public.suppliers(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: products fk_027; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT fk_027 FOREIGN KEY (seller_id, default_schedule_id) REFERENCES public.product_schedules(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: products fk_028; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT fk_028 FOREIGN KEY (seller_id, representative_image_id) REFERENCES public.image_assets(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: sale_options fk_029; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_options
    ADD CONSTRAINT fk_029 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: sale_options fk_030; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_options
    ADD CONSTRAINT fk_030 FOREIGN KEY (seller_id, product_id) REFERENCES public.products(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: sale_options fk_031; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_options
    ADD CONSTRAINT fk_031 FOREIGN KEY (seller_id, supplier_override_id) REFERENCES public.suppliers(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: sale_options fk_032; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_options
    ADD CONSTRAINT fk_032 FOREIGN KEY (seller_id, schedule_override_id) REFERENCES public.product_schedules(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: skus fk_033; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.skus
    ADD CONSTRAINT fk_033 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: skus fk_034; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.skus
    ADD CONSTRAINT fk_034 FOREIGN KEY (seller_id, supplier_id) REFERENCES public.suppliers(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: option_components fk_035; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_components
    ADD CONSTRAINT fk_035 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: option_components fk_036; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_components
    ADD CONSTRAINT fk_036 FOREIGN KEY (seller_id, sale_option_id) REFERENCES public.sale_options(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: option_components fk_037; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_components
    ADD CONSTRAINT fk_037 FOREIGN KEY (seller_id, sku_id) REFERENCES public.skus(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: sales_listings fk_038; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_listings
    ADD CONSTRAINT fk_038 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: sales_listings fk_039; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales_listings
    ADD CONSTRAINT fk_039 FOREIGN KEY (seller_id, sales_source_id) REFERENCES public.sales_sources(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: mapping_rules fk_040; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_rules
    ADD CONSTRAINT fk_040 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: mapping_rules fk_041; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_rules
    ADD CONSTRAINT fk_041 FOREIGN KEY (seller_id, listing_id) REFERENCES public.sales_listings(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: mapping_rules fk_042; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_rules
    ADD CONSTRAINT fk_042 FOREIGN KEY (seller_id, sales_source_id) REFERENCES public.sales_sources(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: mapping_rules fk_043; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_rules
    ADD CONSTRAINT fk_043 FOREIGN KEY (seller_id, sale_option_id) REFERENCES public.sale_options(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: mapping_rules fk_044; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_rules
    ADD CONSTRAINT fk_044 FOREIGN KEY (approved_by) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: mapping_proposals fk_045; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_proposals
    ADD CONSTRAINT fk_045 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: mapping_proposals fk_046; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_proposals
    ADD CONSTRAINT fk_046 FOREIGN KEY (seller_id, listing_id) REFERENCES public.sales_listings(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: mapping_proposals fk_047; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_proposals
    ADD CONSTRAINT fk_047 FOREIGN KEY (seller_id, candidate_option_id) REFERENCES public.sale_options(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: option_cost_versions fk_048; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_cost_versions
    ADD CONSTRAINT fk_048 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: option_cost_versions fk_049; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_cost_versions
    ADD CONSTRAINT fk_049 FOREIGN KEY (seller_id, sale_option_id) REFERENCES public.sale_options(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: option_cost_versions fk_050; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_cost_versions
    ADD CONSTRAINT fk_050 FOREIGN KEY (approved_by) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: product_schedules fk_051; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_schedules
    ADD CONSTRAINT fk_051 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: product_schedules fk_052; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_schedules
    ADD CONSTRAINT fk_052 FOREIGN KEY (seller_id, product_id) REFERENCES public.products(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: schedule_slots fk_053; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_slots
    ADD CONSTRAINT fk_053 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: schedule_slots fk_054; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_slots
    ADD CONSTRAINT fk_054 FOREIGN KEY (seller_id, schedule_id) REFERENCES public.product_schedules(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: schedule_occurrences fk_055; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_occurrences
    ADD CONSTRAINT fk_055 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: schedule_occurrences fk_056; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_occurrences
    ADD CONSTRAINT fk_056 FOREIGN KEY (seller_id, schedule_id) REFERENCES public.product_schedules(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: schedule_occurrences fk_057; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_occurrences
    ADD CONSTRAINT fk_057 FOREIGN KEY (seller_id, slot_id) REFERENCES public.schedule_slots(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: execution_scopes fk_058; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_scopes
    ADD CONSTRAINT fk_058 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: execution_scopes fk_059; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_scopes
    ADD CONSTRAINT fk_059 FOREIGN KEY (seller_id, connection_id) REFERENCES public.channel_connections(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: execution_scopes fk_060; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_scopes
    ADD CONSTRAINT fk_060 FOREIGN KEY (seller_id, supplier_connection_id) REFERENCES public.supplier_connections(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: execution_windows fk_061; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_windows
    ADD CONSTRAINT fk_061 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: execution_windows fk_062; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_windows
    ADD CONSTRAINT fk_062 FOREIGN KEY (seller_id, scope_id) REFERENCES public.execution_scopes(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: browser_budget_windows fk_063; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.browser_budget_windows
    ADD CONSTRAINT fk_063 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: browser_budget_windows fk_064; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.browser_budget_windows
    ADD CONSTRAINT fk_064 FOREIGN KEY (seller_id, scope_id) REFERENCES public.execution_scopes(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: orders fk_065; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT fk_065 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: orders fk_066; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT fk_066 FOREIGN KEY (seller_id, sales_source_id) REFERENCES public.sales_sources(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: orders fk_067; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT fk_067 FOREIGN KEY (seller_id, connection_id) REFERENCES public.channel_connections(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: orders fk_068; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT fk_068 FOREIGN KEY (payment_confirmed_by) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: orders fk_069; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT fk_069 FOREIGN KEY (seller_id, intake_id) REFERENCES public.intakes(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_items fk_070; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_070 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_items fk_071; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_071 FOREIGN KEY (seller_id, order_id) REFERENCES public.orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_items fk_072; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_072 FOREIGN KEY (seller_id, sales_source_id) REFERENCES public.sales_sources(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_items fk_073; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_073 FOREIGN KEY (seller_id, listing_id) REFERENCES public.sales_listings(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_items fk_074; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_074 FOREIGN KEY (seller_id, sale_option_id) REFERENCES public.sale_options(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_items fk_075; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_075 FOREIGN KEY (seller_id, mapping_rule_id) REFERENCES public.mapping_rules(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_items fk_076; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_076 FOREIGN KEY (seller_id, cost_version_id) REFERENCES public.option_cost_versions(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_recipients fk_077; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_recipients
    ADD CONSTRAINT fk_077 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_recipients fk_078; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_recipients
    ADD CONSTRAINT fk_078 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_079; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_079 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_080; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_080 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_081; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_081 FOREIGN KEY (seller_id, supplier_id) REFERENCES public.suppliers(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_082; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_082 FOREIGN KEY (seller_id, replacement_claim_id) REFERENCES public.claims(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_083; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_083 FOREIGN KEY (seller_id, prior_run_id) REFERENCES public.fulfillment_runs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_084; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_084 FOREIGN KEY (seller_id, current_shipment_id) REFERENCES public.shipments(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: purchase_orders fk_085; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT fk_085 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: purchase_orders fk_086; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT fk_086 FOREIGN KEY (seller_id, supplier_id) REFERENCES public.suppliers(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_lines fk_087; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT fk_087 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_lines fk_088; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT fk_088 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_lines fk_089; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT fk_089 FOREIGN KEY (seller_id, fulfillment_id) REFERENCES public.fulfillment_runs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_lines fk_090; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT fk_090 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_lines fk_091; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT fk_091 FOREIGN KEY (seller_id, supplier_id) REFERENCES public.suppliers(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_assignments fk_092; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT fk_092 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_assignments fk_093; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT fk_093 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_assignments fk_094; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT fk_094 FOREIGN KEY (seller_id, fulfillment_id) REFERENCES public.fulfillment_runs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_assignments fk_095; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT fk_095 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_assignments fk_096; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT fk_096 FOREIGN KEY (seller_id, line_id) REFERENCES public.po_lines(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_exclusions fk_097; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT fk_097 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_exclusions fk_098; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT fk_098 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_exclusions fk_099; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT fk_099 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_exclusions fk_100; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT fk_100 FOREIGN KEY (override_by) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: shipments fk_101; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT fk_101 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: shipments fk_102; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT fk_102 FOREIGN KEY (seller_id, fulfillment_id) REFERENCES public.fulfillment_runs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: shipments fk_103; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT fk_103 FOREIGN KEY (submitted_by) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: tracking_reservations fk_104; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tracking_reservations
    ADD CONSTRAINT fk_104 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: tracking_reservations fk_105; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tracking_reservations
    ADD CONSTRAINT fk_105 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: tracking_reservations fk_106; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tracking_reservations
    ADD CONSTRAINT fk_106 FOREIGN KEY (seller_id, shipment_id) REFERENCES public.shipments(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: claims fk_107; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT fk_107 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: claims fk_108; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT fk_108 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: claims fk_109; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT fk_109 FOREIGN KEY (seller_id, sales_source_id) REFERENCES public.sales_sources(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: claims fk_110; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT fk_110 FOREIGN KEY (seller_id, connection_id) REFERENCES public.channel_connections(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: claims fk_111; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT fk_111 FOREIGN KEY (seller_id, replacement_run_id) REFERENCES public.fulfillment_runs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_112; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_112 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_113; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_113 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_114; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_114 FOREIGN KEY (seller_id, line_id) REFERENCES public.po_lines(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_115; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_115 FOREIGN KEY (seller_id, claim_id) REFERENCES public.claims(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_116; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_116 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_117; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_117 FOREIGN KEY (seller_id, grant_id) REFERENCES public.portal_grants(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_118; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_118 FOREIGN KEY (seller_id, receipt_id) REFERENCES public.command_receipts(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_119; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_119 FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_120; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_120 FOREIGN KEY (seller_id, shipment_id) REFERENCES public.shipments(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_121; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_121 FOREIGN KEY (seller_id, photo_asset_id) REFERENCES public.file_assets(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_122; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_122 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_123; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_123 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_124; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_124 FOREIGN KEY (seller_id, claim_id) REFERENCES public.claims(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_125; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_125 FOREIGN KEY (seller_id, share_attempt_id) REFERENCES public.share_attempts(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_126; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_126 FOREIGN KEY (confirmed_by) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: portal_grants fk_127; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT fk_127 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: portal_grants fk_128; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT fk_128 FOREIGN KEY (seller_id, supplier_id) REFERENCES public.suppliers(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: portal_grants fk_129; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT fk_129 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: portal_grants fk_130; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT fk_130 FOREIGN KEY (seller_id, claim_id) REFERENCES public.claims(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: portal_grants fk_131; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT fk_131 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intakes fk_132; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT fk_132 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intakes fk_133; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT fk_133 FOREIGN KEY (seller_id, sales_source_id) REFERENCES public.sales_sources(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intakes fk_134; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT fk_134 FOREIGN KEY (seller_id, order_form_id) REFERENCES public.order_forms(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intakes fk_135; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT fk_135 FOREIGN KEY (seller_id, submission_receipt_id) REFERENCES public.command_receipts(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intakes fk_136; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT fk_136 FOREIGN KEY (seller_id, original_asset_id) REFERENCES public.file_assets(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intakes fk_137; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT fk_137 FOREIGN KEY (seller_id, registered_order_id) REFERENCES public.orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intake_lines fk_138; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_lines
    ADD CONSTRAINT fk_138 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intake_lines fk_139; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_lines
    ADD CONSTRAINT fk_139 FOREIGN KEY (seller_id, intake_id) REFERENCES public.intakes(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intake_lines fk_140; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_lines
    ADD CONSTRAINT fk_140 FOREIGN KEY (seller_id, batch_id) REFERENCES public.intake_batches(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intake_lines fk_141; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_lines
    ADD CONSTRAINT fk_141 FOREIGN KEY (seller_id, sale_option_id) REFERENCES public.sale_options(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intake_batches fk_142; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_batches
    ADD CONSTRAINT fk_142 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intake_batches fk_143; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_batches
    ADD CONSTRAINT fk_143 FOREIGN KEY (seller_id, original_asset_id) REFERENCES public.file_assets(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_tasks fk_144; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT fk_144 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_tasks fk_145; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT fk_145 FOREIGN KEY (seller_id, intake_id) REFERENCES public.intakes(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_tasks fk_146; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT fk_146 FOREIGN KEY (seller_id, listing_id) REFERENCES public.sales_listings(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_tasks fk_147; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT fk_147 FOREIGN KEY (seller_id, current_claim_id) REFERENCES public.ai_claims(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_tasks fk_148; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT fk_148 FOREIGN KEY (seller_id, claimed_runner_id) REFERENCES public.runner_devices(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_tasks fk_149; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT fk_149 FOREIGN KEY (applied_by) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_claims fk_150; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_claims
    ADD CONSTRAINT fk_150 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_claims fk_151; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_claims
    ADD CONSTRAINT fk_151 FOREIGN KEY (seller_id, task_id) REFERENCES public.ai_tasks(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_claims fk_152; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_claims
    ADD CONSTRAINT fk_152 FOREIGN KEY (seller_id, runner_device_id) REFERENCES public.runner_devices(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_submissions fk_153; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_submissions
    ADD CONSTRAINT fk_153 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_submissions fk_154; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_submissions
    ADD CONSTRAINT fk_154 FOREIGN KEY (seller_id, task_id) REFERENCES public.ai_tasks(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_submissions fk_155; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_submissions
    ADD CONSTRAINT fk_155 FOREIGN KEY (seller_id, claim_id) REFERENCES public.ai_claims(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_submissions fk_156; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_submissions
    ADD CONSTRAINT fk_156 FOREIGN KEY (seller_id, runner_device_id) REFERENCES public.runner_devices(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: exceptions fk_157; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exceptions
    ADD CONSTRAINT fk_157 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: exceptions fk_158; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exceptions
    ADD CONSTRAINT fk_158 FOREIGN KEY (assignee_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: exception_targets fk_159; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_targets
    ADD CONSTRAINT fk_159 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: exception_targets fk_160; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_targets
    ADD CONSTRAINT fk_160 FOREIGN KEY (seller_id, exception_id) REFERENCES public.exceptions(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: exception_targets fk_161; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_targets
    ADD CONSTRAINT fk_161 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: exception_targets fk_162; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_targets
    ADD CONSTRAINT fk_162 FOREIGN KEY (seller_id, connection_id) REFERENCES public.channel_connections(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: exception_targets fk_163; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_targets
    ADD CONSTRAINT fk_163 FOREIGN KEY (seller_id, runner_id) REFERENCES public.runner_devices(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: jobs fk_164; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT fk_164 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: jobs fk_165; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT fk_165 FOREIGN KEY (seller_id, connection_id) REFERENCES public.channel_connections(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: jobs fk_166; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT fk_166 FOREIGN KEY (seller_id, supplier_connection_id) REFERENCES public.supplier_connections(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: jobs fk_167; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT fk_167 FOREIGN KEY (seller_id, runner_id) REFERENCES public.runner_devices(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_targets fk_168; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_targets
    ADD CONSTRAINT fk_168 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_targets fk_169; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_targets
    ADD CONSTRAINT fk_169 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_targets fk_170; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_targets
    ADD CONSTRAINT fk_170 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_targets fk_171; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_targets
    ADD CONSTRAINT fk_171 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_targets fk_172; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_targets
    ADD CONSTRAINT fk_172 FOREIGN KEY (seller_id, claim_id) REFERENCES public.claims(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: account_leases fk_173; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_leases
    ADD CONSTRAINT fk_173 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: account_leases fk_174; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_leases
    ADD CONSTRAINT fk_174 FOREIGN KEY (seller_id, connection_id) REFERENCES public.channel_connections(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: account_leases fk_175; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_leases
    ADD CONSTRAINT fk_175 FOREIGN KEY (seller_id, supplier_connection_id) REFERENCES public.supplier_connections(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: account_leases fk_176; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_leases
    ADD CONSTRAINT fk_176 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_attempts fk_177; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempts
    ADD CONSTRAINT fk_177 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_attempts fk_178; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempts
    ADD CONSTRAINT fk_178 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_attempts fk_179; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempts
    ADD CONSTRAINT fk_179 FOREIGN KEY (seller_id, lease_id) REFERENCES public.account_leases(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_attempts fk_180; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempts
    ADD CONSTRAINT fk_180 FOREIGN KEY (seller_id, runner_device_id) REFERENCES public.runner_devices(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_attempt_events fk_181; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempt_events
    ADD CONSTRAINT fk_181 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_attempt_events fk_182; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempt_events
    ADD CONSTRAINT fk_182 FOREIGN KEY (seller_id, attempt_id) REFERENCES public.job_attempts(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_attempt_events fk_183; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempt_events
    ADD CONSTRAINT fk_183 FOREIGN KEY (seller_id, masked_evidence_asset_id) REFERENCES public.file_assets(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: collection_checkpoints fk_184; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_checkpoints
    ADD CONSTRAINT fk_184 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: collection_checkpoints fk_185; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_checkpoints
    ADD CONSTRAINT fk_185 FOREIGN KEY (seller_id, scope_id) REFERENCES public.execution_scopes(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: command_receipts fk_186; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.command_receipts
    ADD CONSTRAINT fk_186 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_187; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_187 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_188; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_188 FOREIGN KEY (seller_id, connection_id) REFERENCES public.channel_connections(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_189; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_189 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_190; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_190 FOREIGN KEY (seller_id, fulfillment_id) REFERENCES public.fulfillment_runs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_191; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_191 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_192; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_192 FOREIGN KEY (seller_id, claim_id) REFERENCES public.claims(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_193; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_193 FOREIGN KEY (seller_id, exception_id) REFERENCES public.exceptions(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_194; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_194 FOREIGN KEY (seller_id, intake_id) REFERENCES public.intakes(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_195; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_195 FOREIGN KEY (seller_id, listing_id) REFERENCES public.sales_listings(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_196; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_196 FOREIGN KEY (seller_id, ai_task_id) REFERENCES public.ai_tasks(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_197; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_197 FOREIGN KEY (seller_id, device_id) REFERENCES public.runner_devices(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_198; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_198 FOREIGN KEY (seller_id, registration_id) REFERENCES public.runner_registrations(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_199; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_199 FOREIGN KEY (seller_id, sale_option_id) REFERENCES public.sale_options(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: outbox_events fk_200; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outbox_events
    ADD CONSTRAINT fk_200 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: outbox_events fk_201; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outbox_events
    ADD CONSTRAINT fk_201 FOREIGN KEY (seller_id, event_id) REFERENCES public.state_events(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notifications fk_202; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT fk_202 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notifications fk_203; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT fk_203 FOREIGN KEY (seller_id, event_id) REFERENCES public.state_events(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notifications fk_204; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT fk_204 FOREIGN KEY (recipient_user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notifications fk_205; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT fk_205 FOREIGN KEY (seller_id, product_id) REFERENCES public.products(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notifications fk_206; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT fk_206 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notifications fk_207; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT fk_207 FOREIGN KEY (seller_id, exception_id) REFERENCES public.exceptions(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notification_deliveries fk_208; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_deliveries
    ADD CONSTRAINT fk_208 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notification_deliveries fk_209; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_deliveries
    ADD CONSTRAINT fk_209 FOREIGN KEY (seller_id, notification_id) REFERENCES public.notifications(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notification_deliveries fk_210; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_deliveries
    ADD CONSTRAINT fk_210 FOREIGN KEY (seller_id, subscription_id) REFERENCES public.desktop_push_subscriptions(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notification_deliveries fk_211; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_deliveries
    ADD CONSTRAINT fk_211 FOREIGN KEY (seller_id, runner_device_id) REFERENCES public.runner_devices(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: image_assets fk_212; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.image_assets
    ADD CONSTRAINT fk_212 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: image_assets fk_213; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.image_assets
    ADD CONSTRAINT fk_213 FOREIGN KEY (seller_id, source_listing_id) REFERENCES public.sales_listings(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: file_assets fk_214; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_assets
    ADD CONSTRAINT fk_214 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: asset_order_items fk_215; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_order_items
    ADD CONSTRAINT fk_215 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: asset_order_items fk_216; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_order_items
    ADD CONSTRAINT fk_216 FOREIGN KEY (seller_id, asset_id) REFERENCES public.file_assets(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: asset_order_items fk_217; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_order_items
    ADD CONSTRAINT fk_217 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_218; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_218 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_219; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_219 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_220; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_220 FOREIGN KEY (seller_id, attempt_id) REFERENCES public.job_attempts(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_221; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_221 FOREIGN KEY (seller_id, lease_id) REFERENCES public.account_leases(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_222; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_222 FOREIGN KEY (seller_id, runner_device_id) REFERENCES public.runner_devices(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_223; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_223 FOREIGN KEY (seller_id, receipt_id) REFERENCES public.command_receipts(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_commands fk_224; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT fk_224 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_commands fk_225; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT fk_225 FOREIGN KEY (seller_id, runner_device_id) REFERENCES public.runner_devices(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_commands fk_226; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT fk_226 FOREIGN KEY (seller_id, scope_id) REFERENCES public.execution_scopes(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_commands fk_227; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT fk_227 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_commands fk_228; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT fk_228 FOREIGN KEY (seller_id, share_attempt_id) REFERENCES public.share_attempts(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_commands fk_229; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT fk_229 FOREIGN KEY (seller_id, human_check_id) REFERENCES public.human_checks(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_commands fk_230; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT fk_230 FOREIGN KEY (seller_id, issued_receipt_id) REFERENCES public.command_receipts(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: human_checks fk_231; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT fk_231 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: human_checks fk_232; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT fk_232 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: human_checks fk_233; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT fk_233 FOREIGN KEY (seller_id, attempt_id) REFERENCES public.job_attempts(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: human_checks fk_234; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT fk_234 FOREIGN KEY (seller_id, lease_id) REFERENCES public.account_leases(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: human_checks fk_235; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT fk_235 FOREIGN KEY (seller_id, runner_device_id) REFERENCES public.runner_devices(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: human_checks fk_236; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT fk_236 FOREIGN KEY (seller_id, scope_id) REFERENCES public.execution_scopes(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: human_checks fk_237; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT fk_237 FOREIGN KEY (seller_id, evidence_asset_id) REFERENCES public.file_assets(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: share_attempts fk_238; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT fk_238 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: share_attempts fk_239; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT fk_239 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: share_attempts fk_240; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT fk_240 FOREIGN KEY (seller_id, claim_id) REFERENCES public.claims(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: share_attempts fk_241; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT fk_241 FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: share_attempts fk_242; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT fk_242 FOREIGN KEY (seller_id, issued_receipt_id) REFERENCES public.command_receipts(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: share_attempts fk_243; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT fk_243 FOREIGN KEY (seller_id, file_asset_id) REFERENCES public.file_assets(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: desktop_push_subscriptions fk_244; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_push_subscriptions
    ADD CONSTRAINT fk_244 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: desktop_push_subscriptions fk_245; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_push_subscriptions
    ADD CONSTRAINT fk_245 FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_forms fk_246; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_forms
    ADD CONSTRAINT fk_246 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_forms fk_247; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_forms
    ADD CONSTRAINT fk_247 FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_form_lines fk_248; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_form_lines
    ADD CONSTRAINT fk_248 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_form_lines fk_249; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_form_lines
    ADD CONSTRAINT fk_249 FOREIGN KEY (seller_id, form_id) REFERENCES public.order_forms(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_form_lines fk_250; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_form_lines
    ADD CONSTRAINT fk_250 FOREIGN KEY (seller_id, listing_id) REFERENCES public.sales_listings(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_form_lines fk_251; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_form_lines
    ADD CONSTRAINT fk_251 FOREIGN KEY (seller_id, sale_option_id) REFERENCES public.sale_options(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: users fk_252; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT fk_252 FOREIGN KEY (id, current_kakao_connection_id) REFERENCES public.kakao_connections(user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: seller_sessions fk_253; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT fk_253 FOREIGN KEY (user_id, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: seller_sessions fk_254; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT fk_254 FOREIGN KEY (user_id, replaced_by_session_id) REFERENCES public.seller_sessions(user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: seller_sessions fk_255; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT fk_255 FOREIGN KEY (user_id, signup_receipt_id) REFERENCES public.signup_command_receipts(user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: seller_sessions fk_256; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT fk_256 FOREIGN KEY (login_transaction_id) REFERENCES public.oidc_login_transactions(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: signup_command_receipts fk_257; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signup_command_receipts
    ADD CONSTRAINT fk_257 FOREIGN KEY (user_id, source_signup_session_id) REFERENCES public.seller_sessions(user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: signup_command_receipts fk_258; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signup_command_receipts
    ADD CONSTRAINT fk_258 FOREIGN KEY (user_id, result_session_id) REFERENCES public.seller_sessions(user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: signup_command_receipts fk_259; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signup_command_receipts
    ADD CONSTRAINT fk_259 FOREIGN KEY (user_id, result_seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: user_consent_events fk_260; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_consent_events
    ADD CONSTRAINT fk_260 FOREIGN KEY (user_id, source_signup_receipt_id) REFERENCES public.signup_command_receipts(user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: oidc_login_transactions fk_261; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oidc_login_transactions
    ADD CONSTRAINT fk_261 FOREIGN KEY (verified_user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: oidc_login_transactions fk_262; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oidc_login_transactions
    ADD CONSTRAINT fk_262 FOREIGN KEY (verified_user_id, result_session_id) REFERENCES public.seller_sessions(user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: account_closure_requests fk_263; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_closure_requests
    ADD CONSTRAINT fk_263 FOREIGN KEY (user_id, kakao_connection_id, connection_generation) REFERENCES public.kakao_connections(user_id, id, generation) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: account_closure_requests fk_264; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_closure_requests
    ADD CONSTRAINT fk_264 FOREIGN KEY (user_id, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: account_closure_requests fk_265; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_closure_requests
    ADD CONSTRAINT fk_265 FOREIGN KEY (seller_id, owner_receipt_id) REFERENCES public.command_receipts(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: account_closure_attempts fk_266; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_closure_attempts
    ADD CONSTRAINT fk_266 FOREIGN KEY (user_id, closure_request_id) REFERENCES public.account_closure_requests(user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: kakao_unlink_inbox fk_267; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kakao_unlink_inbox
    ADD CONSTRAINT fk_267 FOREIGN KEY (user_id, observed_connection_id, observed_generation) REFERENCES public.kakao_connections(user_id, id, generation) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: kakao_unlink_inbox fk_268; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kakao_unlink_inbox
    ADD CONSTRAINT fk_268 FOREIGN KEY (user_id, assigned_connection_id) REFERENCES public.kakao_connections(user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: kakao_unlink_inbox fk_269; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kakao_unlink_inbox
    ADD CONSTRAINT fk_269 FOREIGN KEY (user_id, closure_request_id, assigned_connection_id) REFERENCES public.account_closure_requests(user_id, id, kakao_connection_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: products fk_270; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT fk_270 FOREIGN KEY (seller_id, id, default_schedule_id) REFERENCES public.product_schedules(seller_id, product_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: sale_options fk_271; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_options
    ADD CONSTRAINT fk_271 FOREIGN KEY (seller_id, product_id, schedule_override_id) REFERENCES public.product_schedules(seller_id, product_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: schedule_occurrences fk_272; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_occurrences
    ADD CONSTRAINT fk_272 FOREIGN KEY (seller_id, schedule_id, slot_id) REFERENCES public.schedule_slots(seller_id, schedule_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: mapping_rules fk_273; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_rules
    ADD CONSTRAINT fk_273 FOREIGN KEY (seller_id, sales_source_id, listing_id) REFERENCES public.sales_listings(seller_id, sales_source_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: orders fk_274; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT fk_274 FOREIGN KEY (seller_id, sales_source_id, connection_id) REFERENCES public.channel_connections(seller_id, sales_source_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_items fk_275; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_275 FOREIGN KEY (seller_id, sales_source_id, order_id) REFERENCES public.orders(seller_id, sales_source_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_items fk_276; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_276 FOREIGN KEY (seller_id, sales_source_id, listing_id) REFERENCES public.sales_listings(seller_id, sales_source_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_items fk_277; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_277 FOREIGN KEY (seller_id, mapping_rule_id, listing_id, sale_option_id) REFERENCES public.mapping_rules(seller_id, id, listing_id, sale_option_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_items fk_278; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_278 FOREIGN KEY (seller_id, sale_option_id, cost_version_id) REFERENCES public.option_cost_versions(seller_id, sale_option_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_279; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_279 FOREIGN KEY (seller_id, id, current_shipment_id) REFERENCES public.shipments(seller_id, fulfillment_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_280; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_280 FOREIGN KEY (seller_id, order_item_id, replacement_claim_id) REFERENCES public.claims(seller_id, order_item_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_lines fk_281; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT fk_281 FOREIGN KEY (seller_id, supplier_id, batch_id) REFERENCES public.purchase_orders(seller_id, supplier_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_lines fk_282; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT fk_282 FOREIGN KEY (seller_id, order_item_id, fulfillment_id) REFERENCES public.fulfillment_runs(seller_id, order_item_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_assignments fk_283; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT fk_283 FOREIGN KEY (seller_id, batch_id, order_item_id, line_id) REFERENCES public.po_lines(seller_id, batch_id, order_item_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_assignments fk_284; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT fk_284 FOREIGN KEY (seller_id, fulfillment_id, line_id) REFERENCES public.po_lines(seller_id, fulfillment_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_285; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_285 FOREIGN KEY (seller_id, batch_id, order_item_id, line_id) REFERENCES public.po_lines(seller_id, batch_id, order_item_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_286; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_286 FOREIGN KEY (seller_id, order_item_id, claim_id) REFERENCES public.claims(seller_id, order_item_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: portal_grants fk_287; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT fk_287 FOREIGN KEY (seller_id, supplier_id, batch_id) REFERENCES public.purchase_orders(seller_id, supplier_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: portal_grants fk_288; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT fk_288 FOREIGN KEY (seller_id, order_item_id, claim_id) REFERENCES public.claims(seller_id, order_item_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: claims fk_289; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT fk_289 FOREIGN KEY (seller_id, sales_source_id, connection_id) REFERENCES public.channel_connections(seller_id, sales_source_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: claims fk_290; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT fk_290 FOREIGN KEY (seller_id, order_item_id, replacement_run_id) REFERENCES public.fulfillment_runs(seller_id, order_item_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: tracking_reservations fk_291; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tracking_reservations
    ADD CONSTRAINT fk_291 FOREIGN KEY (seller_id, shipment_id, tracking_number_key) REFERENCES public.shipments(seller_id, id, tracking_number_key) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_292; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_292 FOREIGN KEY (seller_id, batch_id, share_attempt_id) REFERENCES public.share_attempts(seller_id, batch_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_293; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_293 FOREIGN KEY (seller_id, claim_id, share_attempt_id) REFERENCES public.share_attempts(seller_id, claim_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_tasks fk_294; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT fk_294 FOREIGN KEY (seller_id, id, current_claim_id, claimed_runner_id, claim_attempt_id, claim_generation, claim_expires_at, claim_device_key_generation, claim_recovery_epoch) REFERENCES public.ai_claims(seller_id, task_id, id, runner_device_id, attempt_id, generation, expires_at, device_key_generation, recovery_epoch) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_submissions fk_295; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_submissions
    ADD CONSTRAINT fk_295 FOREIGN KEY (seller_id, task_id, claim_id, runner_device_id) REFERENCES public.ai_claims(seller_id, task_id, id, runner_device_id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_296; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_296 FOREIGN KEY (seller_id, attempt_id, job_id, lease_id, lease_generation, recovery_epoch, not_after) REFERENCES public.job_attempts(seller_id, id, job_id, lease_id, lease_generation, recovery_epoch, not_after) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_297; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_297 FOREIGN KEY (seller_id, attempt_id, runner_device_id, device_key_generation) REFERENCES public.job_attempts(seller_id, id, runner_device_id, device_key_generation) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: human_checks fk_298; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT fk_298 FOREIGN KEY (seller_id, attempt_id, runner_device_id, device_key_generation) REFERENCES public.job_attempts(seller_id, id, runner_device_id, device_key_generation) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: desktop_push_subscriptions fk_299; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_push_subscriptions
    ADD CONSTRAINT fk_299 FOREIGN KEY (user_id, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notifications fk_300; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT fk_300 FOREIGN KEY (recipient_user_id, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_forms fk_301; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_forms
    ADD CONSTRAINT fk_301 FOREIGN KEY (created_by_user_id, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_registrations fk_302; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_registrations
    ADD CONSTRAINT fk_302 FOREIGN KEY (replacement_confirmed_by, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: mapping_rules fk_303; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mapping_rules
    ADD CONSTRAINT fk_303 FOREIGN KEY (approved_by, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: option_cost_versions fk_304; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_cost_versions
    ADD CONSTRAINT fk_304 FOREIGN KEY (approved_by, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: orders fk_305; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT fk_305 FOREIGN KEY (payment_confirmed_by, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_exclusions fk_306; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT fk_306 FOREIGN KEY (override_by, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: shipments fk_307; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT fk_307 FOREIGN KEY (submitted_by, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_308; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_308 FOREIGN KEY (actor_user_id, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_309; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_309 FOREIGN KEY (confirmed_by, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_tasks fk_310; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT fk_310 FOREIGN KEY (applied_by, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: exceptions fk_311; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exceptions
    ADD CONSTRAINT fk_311 FOREIGN KEY (assignee_id, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notifications fk_312; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT fk_312 FOREIGN KEY (recipient_user_id, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: share_attempts fk_313; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT fk_313 FOREIGN KEY (created_by_user_id, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_forms fk_314; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_forms
    ADD CONSTRAINT fk_314 FOREIGN KEY (created_by_user_id, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: channel_connections fk_315; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channel_connections
    ADD CONSTRAINT fk_315 FOREIGN KEY (seller_id, id, credential_ref) REFERENCES public.credential_secrets(seller_id, connection_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_connections fk_316; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_connections
    ADD CONSTRAINT fk_316 FOREIGN KEY (seller_id, id, credential_ref) REFERENCES public.credential_secrets(seller_id, supplier_connection_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_form_lines form_selection_mapping; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_form_lines
    ADD CONSTRAINT form_selection_mapping FOREIGN KEY (seller_id, selected_mapping_rule_id) REFERENCES public.mapping_rules(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_form_lines form_selection_product; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_form_lines
    ADD CONSTRAINT form_selection_product FOREIGN KEY (seller_id, selected_product_id) REFERENCES public.products(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: batch_handoff_downloads handoff_download_file; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_downloads
    ADD CONSTRAINT handoff_download_file FOREIGN KEY (seller_id, batch_id, file_id) REFERENCES public.batch_handoff_files(seller_id, batch_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: batch_handoff_downloads handoff_download_owner; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_downloads
    ADD CONSTRAINT handoff_download_owner FOREIGN KEY (downloaded_by, seller_id) REFERENCES public.sellers(owner_user_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: batch_handoff_files handoff_file_asset; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_files
    ADD CONSTRAINT handoff_file_asset FOREIGN KEY (seller_id, asset_id) REFERENCES public.file_assets(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: batch_handoff_files handoff_file_batch; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_files
    ADD CONSTRAINT handoff_file_batch FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: batch_handoff_files handoff_file_event; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_files
    ADD CONSTRAINT handoff_file_event FOREIGN KEY (seller_id, superseded_event_id) REFERENCES public.state_events(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: batch_handoff_files handoff_file_prior; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_handoff_files
    ADD CONSTRAINT handoff_file_prior FOREIGN KEY (seller_id, batch_id, prior_file_id) REFERENCES public.batch_handoff_files(seller_id, batch_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intake_lines intake_form_choice; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_lines
    ADD CONSTRAINT intake_form_choice FOREIGN KEY (seller_id, order_form_id, source_form_line_id, sale_option_id) REFERENCES public.order_form_lines(seller_id, form_id, id, sale_option_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intake_lines intake_form_parent; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_lines
    ADD CONSTRAINT intake_form_parent FOREIGN KEY (seller_id, intake_id, order_form_id) REFERENCES public.intakes(seller_id, id, order_form_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: jobs job_current_input; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT job_current_input FOREIGN KEY (seller_id, id, input_revision) REFERENCES public.job_input_snapshots(seller_id, job_id, input_revision) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_input_snapshots job_input_snapshots_seller_id_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_snapshots
    ADD CONSTRAINT job_input_snapshots_seller_id_batch_id_fkey FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_input_snapshots job_input_snapshots_seller_id_job_id_kind_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_snapshots
    ADD CONSTRAINT job_input_snapshots_seller_id_job_id_kind_fkey FOREIGN KEY (seller_id, job_id, kind) REFERENCES public.jobs(seller_id, id, kind) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_input_snapshots job_input_snapshots_seller_id_template_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_snapshots
    ADD CONSTRAINT job_input_snapshots_seller_id_template_file_id_fkey FOREIGN KEY (seller_id, template_file_id) REFERENCES public.file_assets(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_input_statuses job_input_statuses_seller_id_job_id_input_revision_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_statuses
    ADD CONSTRAINT job_input_statuses_seller_id_job_id_input_revision_fkey FOREIGN KEY (seller_id, job_id, input_revision) REFERENCES public.job_input_snapshots(seller_id, job_id, input_revision) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_input_targets job_input_targets_seller_id_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_targets
    ADD CONSTRAINT job_input_targets_seller_id_batch_id_fkey FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_input_targets job_input_targets_seller_id_fulfillment_id_shipment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_targets
    ADD CONSTRAINT job_input_targets_seller_id_fulfillment_id_shipment_id_fkey FOREIGN KEY (seller_id, fulfillment_id, shipment_id) REFERENCES public.shipments(seller_id, fulfillment_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_input_targets job_input_targets_seller_id_job_id_input_revision_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_targets
    ADD CONSTRAINT job_input_targets_seller_id_job_id_input_revision_fkey FOREIGN KEY (seller_id, job_id, input_revision) REFERENCES public.job_input_snapshots(seller_id, job_id, input_revision) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_input_targets job_input_targets_seller_id_order_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_targets
    ADD CONSTRAINT job_input_targets_seller_id_order_item_id_fkey FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_input_targets job_input_targets_seller_id_order_item_id_fulfillment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_targets
    ADD CONSTRAINT job_input_targets_seller_id_order_item_id_fulfillment_id_fkey FOREIGN KEY (seller_id, order_item_id, fulfillment_id) REFERENCES public.fulfillment_runs(seller_id, order_item_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_target_observations job_target_observations_seller_id_attempt_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_target_observations
    ADD CONSTRAINT job_target_observations_seller_id_attempt_id_fkey FOREIGN KEY (seller_id, attempt_id) REFERENCES public.job_attempts(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_target_observations job_target_observations_seller_id_evidence_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_target_observations
    ADD CONSTRAINT job_target_observations_seller_id_evidence_asset_id_fkey FOREIGN KEY (seller_id, evidence_asset_id) REFERENCES public.file_assets(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_target_observations job_target_observations_seller_id_job_id_input_revision_ta_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_target_observations
    ADD CONSTRAINT job_target_observations_seller_id_job_id_input_revision_ta_fkey FOREIGN KEY (seller_id, job_id, input_revision, target_id) REFERENCES public.job_input_targets(seller_id, job_id, input_revision, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: seller_sessions local_identity_source_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT local_identity_source_fk FOREIGN KEY (user_id, local_identity_verification_id) REFERENCES public.local_identity_verifications(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: local_identity_verifications local_identity_verifications_user_id_connection_id_connect_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.local_identity_verifications
    ADD CONSTRAINT local_identity_verifications_user_id_connection_id_connect_fkey FOREIGN KEY (user_id, connection_id, connection_generation) REFERENCES public.kakao_connections(user_id, id, generation) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: local_identity_verifications local_identity_verifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.local_identity_verifications
    ADD CONSTRAINT local_identity_verifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: local_identity_verifications local_identity_verifications_user_id_result_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.local_identity_verifications
    ADD CONSTRAINT local_identity_verifications_user_id_result_session_id_fkey FOREIGN KEY (user_id, result_session_id) REFERENCES public.seller_sessions(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_exclusion_template_columns po_exclusion_template_columns_seller_id_batch_id_supplier__fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusion_template_columns
    ADD CONSTRAINT po_exclusion_template_columns_seller_id_batch_id_supplier__fkey FOREIGN KEY (seller_id, batch_id, supplier_id) REFERENCES public.purchase_orders(seller_id, id, supplier_id);


--
-- Name: po_exclusion_template_columns po_exclusion_template_columns_seller_id_exception_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusion_template_columns
    ADD CONSTRAINT po_exclusion_template_columns_seller_id_exception_id_fkey FOREIGN KEY (seller_id, exception_id) REFERENCES public.exceptions(seller_id, id);


--
-- Name: po_exclusion_template_columns po_exclusion_template_columns_seller_id_exclusion_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusion_template_columns
    ADD CONSTRAINT po_exclusion_template_columns_seller_id_exclusion_id_fkey FOREIGN KEY (seller_id, exclusion_id) REFERENCES public.po_exclusions(seller_id, id);


--
-- Name: po_exclusion_template_columns po_exclusion_template_columns_seller_id_supplier_id_templa_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusion_template_columns
    ADD CONSTRAINT po_exclusion_template_columns_seller_id_supplier_id_templa_fkey FOREIGN KEY (seller_id, supplier_id, template_version_id) REFERENCES public.supplier_template_versions(seller_id, supplier_id, id);


--
-- Name: po_exclusions po_exclusions_line; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT po_exclusions_line FOREIGN KEY (seller_id, batch_id, order_item_id, line_id) REFERENCES public.po_lines(seller_id, batch_id, order_item_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: batch_preview_assets preview_template_snapshot; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_preview_assets
    ADD CONSTRAINT preview_template_snapshot FOREIGN KEY (seller_id, batch_id, batch_revision, template_snapshot_id) REFERENCES public.batch_template_snapshots(seller_id, batch_id, batch_revision, id);


--
-- Name: product_schedules product_schedules_supplier; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_schedules
    ADD CONSTRAINT product_schedules_supplier FOREIGN KEY (seller_id, supplier_id) REFERENCES public.suppliers(seller_id, id) ON DELETE RESTRICT;


--
-- Name: read_snapshot_connection_rows read_snapshot_connection_rows_seller_id_representative_lis_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_connection_rows
    ADD CONSTRAINT read_snapshot_connection_rows_seller_id_representative_lis_fkey FOREIGN KEY (seller_id, representative_listing_id) REFERENCES public.sales_listings(seller_id, id);


--
-- Name: read_snapshot_connection_rows read_snapshot_connection_rows_seller_id_sales_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_connection_rows
    ADD CONSTRAINT read_snapshot_connection_rows_seller_id_sales_source_id_fkey FOREIGN KEY (seller_id, sales_source_id) REFERENCES public.sales_sources(seller_id, id);


--
-- Name: read_snapshot_connection_rows read_snapshot_connection_rows_seller_id_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_connection_rows
    ADD CONSTRAINT read_snapshot_connection_rows_seller_id_snapshot_id_fkey FOREIGN KEY (seller_id, snapshot_id) REFERENCES public.read_snapshots(seller_id, id) ON DELETE CASCADE;


--
-- Name: read_snapshot_coverage read_snapshot_coverage_seller_id_checkpoint_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_coverage
    ADD CONSTRAINT read_snapshot_coverage_seller_id_checkpoint_id_fkey FOREIGN KEY (seller_id, checkpoint_id) REFERENCES public.collection_checkpoints(seller_id, id);


--
-- Name: read_snapshot_coverage read_snapshot_coverage_seller_id_scope_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_coverage
    ADD CONSTRAINT read_snapshot_coverage_seller_id_scope_id_fkey FOREIGN KEY (seller_id, scope_id) REFERENCES public.execution_scopes(seller_id, id);


--
-- Name: read_snapshot_coverage read_snapshot_coverage_seller_id_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_coverage
    ADD CONSTRAINT read_snapshot_coverage_seller_id_snapshot_id_fkey FOREIGN KEY (seller_id, snapshot_id) REFERENCES public.read_snapshots(seller_id, id) ON DELETE CASCADE;


--
-- Name: read_snapshot_dispatch_items read_snapshot_dispatch_items_seller_id_order_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_dispatch_items
    ADD CONSTRAINT read_snapshot_dispatch_items_seller_id_order_item_id_fkey FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id);


--
-- Name: read_snapshot_dispatch_items read_snapshot_dispatch_items_seller_id_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_dispatch_items
    ADD CONSTRAINT read_snapshot_dispatch_items_seller_id_product_id_fkey FOREIGN KEY (seller_id, product_id) REFERENCES public.products(seller_id, id);


--
-- Name: read_snapshot_dispatch_items read_snapshot_dispatch_items_seller_id_sale_option_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_dispatch_items
    ADD CONSTRAINT read_snapshot_dispatch_items_seller_id_sale_option_id_fkey FOREIGN KEY (seller_id, sale_option_id) REFERENCES public.sale_options(seller_id, id);


--
-- Name: read_snapshot_dispatch_items read_snapshot_dispatch_items_seller_id_snapshot_id_batch_i_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_dispatch_items
    ADD CONSTRAINT read_snapshot_dispatch_items_seller_id_snapshot_id_batch_i_fkey FOREIGN KEY (seller_id, snapshot_id, batch_id) REFERENCES public.read_snapshot_dispatches(seller_id, snapshot_id, batch_id) ON DELETE CASCADE;


--
-- Name: read_snapshot_dispatches read_snapshot_dispatches_seller_id_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_dispatches
    ADD CONSTRAINT read_snapshot_dispatches_seller_id_batch_id_fkey FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id);


--
-- Name: read_snapshot_dispatches read_snapshot_dispatches_seller_id_delivery_attempt_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_dispatches
    ADD CONSTRAINT read_snapshot_dispatches_seller_id_delivery_attempt_id_fkey FOREIGN KEY (seller_id, delivery_attempt_id) REFERENCES public.delivery_attempts(seller_id, id);


--
-- Name: read_snapshot_dispatches read_snapshot_dispatches_seller_id_delivery_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_dispatches
    ADD CONSTRAINT read_snapshot_dispatches_seller_id_delivery_event_id_fkey FOREIGN KEY (seller_id, delivery_event_id) REFERENCES public.state_events(seller_id, id);


--
-- Name: read_snapshot_dispatches read_snapshot_dispatches_seller_id_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_dispatches
    ADD CONSTRAINT read_snapshot_dispatches_seller_id_snapshot_id_fkey FOREIGN KEY (seller_id, snapshot_id) REFERENCES public.read_snapshots(seller_id, id) ON DELETE CASCADE;


--
-- Name: read_snapshot_excluded_orders read_snapshot_excluded_batch_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_excluded_orders
    ADD CONSTRAINT read_snapshot_excluded_batch_fk FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) DEFERRABLE;


--
-- Name: read_snapshot_excluded_orders read_snapshot_excluded_order_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_excluded_orders
    ADD CONSTRAINT read_snapshot_excluded_order_fk FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) DEFERRABLE;


--
-- Name: read_snapshot_excluded_orders read_snapshot_excluded_orders_seller_id_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_excluded_orders
    ADD CONSTRAINT read_snapshot_excluded_orders_seller_id_snapshot_id_fkey FOREIGN KEY (seller_id, snapshot_id) REFERENCES public.read_snapshots(seller_id, id) ON DELETE CASCADE;


--
-- Name: read_snapshot_excluded_orders read_snapshot_excluded_product_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_excluded_orders
    ADD CONSTRAINT read_snapshot_excluded_product_fk FOREIGN KEY (seller_id, snapshot_id, product_id) REFERENCES public.read_snapshot_products(seller_id, snapshot_id, product_id) DEFERRABLE;


--
-- Name: read_snapshot_excluded_orders read_snapshot_excluded_task_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_excluded_orders
    ADD CONSTRAINT read_snapshot_excluded_task_fk FOREIGN KEY (seller_id, snapshot_id, task_id) REFERENCES public.read_snapshot_tasks(seller_id, snapshot_id, id) DEFERRABLE;


--
-- Name: read_snapshot_product_list_items read_snapshot_product_list_items_seller_id_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_product_list_items
    ADD CONSTRAINT read_snapshot_product_list_items_seller_id_product_id_fkey FOREIGN KEY (seller_id, product_id) REFERENCES public.products(seller_id, id);


--
-- Name: read_snapshot_product_list_items read_snapshot_product_list_items_seller_id_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_product_list_items
    ADD CONSTRAINT read_snapshot_product_list_items_seller_id_snapshot_id_fkey FOREIGN KEY (seller_id, snapshot_id) REFERENCES public.read_snapshots(seller_id, id) ON DELETE CASCADE;


--
-- Name: read_snapshot_products read_snapshot_products_seller_id_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_products
    ADD CONSTRAINT read_snapshot_products_seller_id_product_id_fkey FOREIGN KEY (seller_id, product_id) REFERENCES public.products(seller_id, id);


--
-- Name: read_snapshot_products read_snapshot_products_seller_id_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_products
    ADD CONSTRAINT read_snapshot_products_seller_id_snapshot_id_fkey FOREIGN KEY (seller_id, snapshot_id) REFERENCES public.read_snapshots(seller_id, id) ON DELETE CASCADE;


--
-- Name: read_snapshot_tasks read_snapshot_task_claim_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_tasks
    ADD CONSTRAINT read_snapshot_task_claim_fk FOREIGN KEY (seller_id, claim_id) REFERENCES public.claims(seller_id, id) DEFERRABLE;


--
-- Name: read_snapshot_tasks read_snapshot_task_detail_supplier; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_tasks
    ADD CONSTRAINT read_snapshot_task_detail_supplier FOREIGN KEY (seller_id, detail_supplier_id) REFERENCES public.suppliers(seller_id, id) DEFERRABLE;


--
-- Name: read_snapshot_tasks read_snapshot_task_shipment_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_tasks
    ADD CONSTRAINT read_snapshot_task_shipment_fk FOREIGN KEY (seller_id, shipment_id) REFERENCES public.shipments(seller_id, id) DEFERRABLE;


--
-- Name: read_snapshot_tasks read_snapshot_tasks_seller_id_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_tasks
    ADD CONSTRAINT read_snapshot_tasks_seller_id_snapshot_id_fkey FOREIGN KEY (seller_id, snapshot_id) REFERENCES public.read_snapshots(seller_id, id) ON DELETE CASCADE;


--
-- Name: read_snapshot_tokens read_snapshot_tokens_root; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshot_tokens
    ADD CONSTRAINT read_snapshot_tokens_root FOREIGN KEY (seller_id, snapshot_id) REFERENCES public.read_snapshots(seller_id, id) ON DELETE CASCADE;


--
-- Name: read_snapshots read_snapshots_actor_user_id_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_snapshots
    ADD CONSTRAINT read_snapshots_actor_user_id_seller_id_fkey FOREIGN KEY (actor_user_id, seller_id) REFERENCES public.sellers(owner_user_id, id);


--
-- Name: reconsent_command_receipts reconsent_command_receipts_policy_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconsent_command_receipts
    ADD CONSTRAINT reconsent_command_receipts_policy_snapshot_id_fkey FOREIGN KEY (policy_snapshot_id) REFERENCES public.auth_consent_snapshots(id);


--
-- Name: reconsent_command_receipts reconsent_command_receipts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconsent_command_receipts
    ADD CONSTRAINT reconsent_command_receipts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: reconsent_command_receipts reconsent_command_receipts_user_id_result_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconsent_command_receipts
    ADD CONSTRAINT reconsent_command_receipts_user_id_result_session_id_fkey FOREIGN KEY (user_id, result_session_id) REFERENCES public.seller_sessions(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: reconsent_command_receipts reconsent_command_receipts_user_id_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconsent_command_receipts
    ADD CONSTRAINT reconsent_command_receipts_user_id_seller_id_fkey FOREIGN KEY (user_id, seller_id) REFERENCES public.sellers(owner_user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: reconsent_command_receipts reconsent_command_receipts_user_id_source_reconsent_sessio_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconsent_command_receipts
    ADD CONSTRAINT reconsent_command_receipts_user_id_source_reconsent_sessio_fkey FOREIGN KEY (user_id, source_reconsent_session_id) REFERENCES public.seller_sessions(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intakes retention_discard_event; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT retention_discard_event FOREIGN KEY (seller_id, discard_event_id) REFERENCES public.state_events(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: retention_steps retention_steps_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.retention_steps
    ADD CONSTRAINT retention_steps_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.sellers(id);


--
-- Name: runner_scope_login_reports runner_scope_login_reports_seller_id_command_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_scope_login_reports
    ADD CONSTRAINT runner_scope_login_reports_seller_id_command_id_fkey FOREIGN KEY (seller_id, command_id) REFERENCES public.runner_commands(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_scope_login_reports runner_scope_login_reports_seller_id_device_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_scope_login_reports
    ADD CONSTRAINT runner_scope_login_reports_seller_id_device_id_fkey FOREIGN KEY (seller_id, device_id) REFERENCES public.runner_devices(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_scope_login_reports runner_scope_login_reports_seller_id_scope_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_scope_login_reports
    ADD CONSTRAINT runner_scope_login_reports_seller_id_scope_id_fkey FOREIGN KEY (seller_id, scope_id) REFERENCES public.execution_scopes(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: sale_option_supplier_items sale_option_supplier_items_confirmed_by_user_id_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_option_supplier_items
    ADD CONSTRAINT sale_option_supplier_items_confirmed_by_user_id_seller_id_fkey FOREIGN KEY (confirmed_by_user_id, seller_id) REFERENCES public.sellers(owner_user_id, id);


--
-- Name: sale_option_supplier_items sale_option_supplier_items_seller_id_sale_option_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_option_supplier_items
    ADD CONSTRAINT sale_option_supplier_items_seller_id_sale_option_id_fkey FOREIGN KEY (seller_id, sale_option_id) REFERENCES public.sale_options(seller_id, id);


--
-- Name: sale_option_supplier_items sale_option_supplier_items_seller_id_supplier_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_option_supplier_items
    ADD CONSTRAINT sale_option_supplier_items_seller_id_supplier_id_fkey FOREIGN KEY (seller_id, supplier_id) REFERENCES public.suppliers(seller_id, id);


--
-- Name: schedule_default_slots schedule_default_slots_seller_id_settings_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_default_slots
    ADD CONSTRAINT schedule_default_slots_seller_id_settings_id_fkey FOREIGN KEY (seller_id, settings_id) REFERENCES public.schedule_settings(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: schedule_settings schedule_settings_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_settings
    ADD CONSTRAINT schedule_settings_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.sellers(id);


--
-- Name: seller_home_visits seller_home_visits_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_home_visits
    ADD CONSTRAINT seller_home_visits_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.sellers(id);


--
-- Name: seller_sessions seller_sessions_policy_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT seller_sessions_policy_snapshot_id_fkey FOREIGN KEY (policy_snapshot_id) REFERENCES public.auth_consent_snapshots(id);


--
-- Name: seller_sessions seller_sessions_user_id_kakao_connection_id_connection_gen_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT seller_sessions_user_id_kakao_connection_id_connection_gen_fkey FOREIGN KEY (user_id, kakao_connection_id, connection_generation) REFERENCES public.kakao_connections(user_id, id, generation) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: seller_sessions seller_sessions_user_id_seller_id_reconsent_receipt_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_sessions
    ADD CONSTRAINT seller_sessions_user_id_seller_id_reconsent_receipt_id_fkey FOREIGN KEY (user_id, seller_id, reconsent_receipt_id) REFERENCES public.reconsent_command_receipts(user_id, seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: signup_command_receipts signup_command_receipts_policy_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signup_command_receipts
    ADD CONSTRAINT signup_command_receipts_policy_snapshot_id_fkey FOREIGN KEY (policy_snapshot_id) REFERENCES public.auth_consent_snapshots(id);


--
-- Name: supplier_closed_day_targets supplier_closed_day_targets_day; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_closed_day_targets
    ADD CONSTRAINT supplier_closed_day_targets_day FOREIGN KEY (seller_id, closed_day_id, scope) REFERENCES public.supplier_closed_days(seller_id, id, scope) ON DELETE RESTRICT;


--
-- Name: supplier_closed_day_targets supplier_closed_day_targets_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_closed_day_targets
    ADD CONSTRAINT supplier_closed_day_targets_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_closed_day_targets supplier_closed_day_targets_supplier; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_closed_day_targets
    ADD CONSTRAINT supplier_closed_day_targets_supplier FOREIGN KEY (seller_id, supplier_id) REFERENCES public.suppliers(seller_id, id) ON DELETE RESTRICT;


--
-- Name: supplier_closed_days supplier_closed_days_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_closed_days
    ADD CONSTRAINT supplier_closed_days_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_contacts supplier_contacts_seller_id_supplier_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_contacts
    ADD CONSTRAINT supplier_contacts_seller_id_supplier_id_fkey FOREIGN KEY (seller_id, supplier_id) REFERENCES public.suppliers(seller_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: suppliers supplier_current_template; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suppliers
    ADD CONSTRAINT supplier_current_template FOREIGN KEY (seller_id, id, current_template_version_id) REFERENCES public.supplier_template_versions(seller_id, supplier_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_template_versions supplier_template_versions_created_by_user_id_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_template_versions
    ADD CONSTRAINT supplier_template_versions_created_by_user_id_seller_id_fkey FOREIGN KEY (created_by_user_id, seller_id) REFERENCES public.sellers(owner_user_id, id);


--
-- Name: supplier_template_versions supplier_template_versions_seller_id_supplier_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_template_versions
    ADD CONSTRAINT supplier_template_versions_seller_id_supplier_id_fkey FOREIGN KEY (seller_id, supplier_id) REFERENCES public.suppliers(seller_id, id);


--
-- Name: supplier_template_versions supplier_template_versions_seller_id_supplier_id_previous__fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_template_versions
    ADD CONSTRAINT supplier_template_versions_seller_id_supplier_id_previous__fkey FOREIGN KEY (seller_id, supplier_id, previous_version_id) REFERENCES public.supplier_template_versions(seller_id, supplier_id, id);


--
-- Name: job_input_snapshots upload_template_snapshot; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_input_snapshots
    ADD CONSTRAINT upload_template_snapshot FOREIGN KEY (seller_id, batch_id, template_snapshot_id) REFERENCES public.batch_template_snapshots(seller_id, batch_id, id);


--
-- Name: user_consent_events user_consent_events_user_id_source_reconsent_receipt_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_consent_events
    ADD CONSTRAINT user_consent_events_user_id_source_reconsent_receipt_id_fkey FOREIGN KEY (user_id, source_reconsent_receipt_id) REFERENCES public.reconsent_command_receipts(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: users users_id_first_effective_closure_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_id_first_effective_closure_request_id_fkey FOREIGN KEY (id, first_effective_closure_request_id) REFERENCES public.account_closure_requests(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: account_closure_attempts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.account_closure_attempts ENABLE ROW LEVEL SECURITY;

--
-- Name: account_closure_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.account_closure_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: account_leases; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.account_leases ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_claims; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_claims ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_submissions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_submissions ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_tasks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_tasks ENABLE ROW LEVEL SECURITY;

--
-- Name: asset_intakes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.asset_intakes ENABLE ROW LEVEL SECURITY;

--
-- Name: asset_intakes asset_intakes_app; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY asset_intakes_app ON public.asset_intakes TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: asset_intakes asset_intakes_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY asset_intakes_owner ON public.asset_intakes TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: asset_order_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.asset_order_items ENABLE ROW LEVEL SECURITY;

--
-- Name: auth_consent_head; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.auth_consent_head ENABLE ROW LEVEL SECURITY;

--
-- Name: auth_consent_snapshots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.auth_consent_snapshots ENABLE ROW LEVEL SECURITY;

--
-- Name: auth_consent_snapshots auth_fence_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY auth_fence_read ON public.auth_consent_snapshots TO sellerorder_app, sellerorder_auth USING (true);


--
-- Name: auth_consent_head auth_head_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY auth_head_read ON public.auth_consent_head TO sellerorder_app, sellerorder_auth USING (true);


--
-- Name: auth_local_test_gate; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.auth_local_test_gate ENABLE ROW LEVEL SECURITY;

--
-- Name: reconsent_command_receipts auth_reconsent_user; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY auth_reconsent_user ON public.reconsent_command_receipts TO sellerorder_auth USING ((user_id = public.so_user_id())) WITH CHECK ((user_id = public.so_user_id()));


--
-- Name: batch_handoff_downloads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.batch_handoff_downloads ENABLE ROW LEVEL SECURITY;

--
-- Name: batch_handoff_files; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.batch_handoff_files ENABLE ROW LEVEL SECURITY;

--
-- Name: batch_preview_assets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.batch_preview_assets ENABLE ROW LEVEL SECURITY;

--
-- Name: batch_template_line_snapshots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.batch_template_line_snapshots ENABLE ROW LEVEL SECURITY;

--
-- Name: batch_template_snapshots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.batch_template_snapshots ENABLE ROW LEVEL SECURITY;

--
-- Name: browser_budget_windows; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.browser_budget_windows ENABLE ROW LEVEL SECURITY;

--
-- Name: channel_connections; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.channel_connections ENABLE ROW LEVEL SECURITY;

--
-- Name: claims; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.claims ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_tasks cleanup_ai; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cleanup_ai ON public.ai_tasks TO sellerorder_cleanup USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: file_assets cleanup_assets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cleanup_assets ON public.file_assets TO sellerorder_cleanup USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: state_events cleanup_events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cleanup_events ON public.state_events TO sellerorder_cleanup USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: intakes cleanup_intake_candidates; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cleanup_intake_candidates ON public.intakes TO sellerorder_cleanup USING ((seller_id = public.so_seller_id()));


--
-- Name: order_items cleanup_order_candidates; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cleanup_order_candidates ON public.order_items TO sellerorder_cleanup USING ((seller_id = public.so_seller_id()));


--
-- Name: order_recipients cleanup_recipients; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cleanup_recipients ON public.order_recipients TO sellerorder_cleanup USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: collection_checkpoints; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.collection_checkpoints ENABLE ROW LEVEL SECURITY;

--
-- Name: command_receipts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.command_receipts ENABLE ROW LEVEL SECURITY;

--
-- Name: connection_collection_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.connection_collection_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: connection_operations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.connection_operations ENABLE ROW LEVEL SECURITY;

--
-- Name: credential_secrets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.credential_secrets ENABLE ROW LEVEL SECURITY;

--
-- Name: delivery_attempts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.delivery_attempts ENABLE ROW LEVEL SECURITY;

--
-- Name: desktop_push_subscriptions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.desktop_push_subscriptions ENABLE ROW LEVEL SECURITY;

--
-- Name: exception_job_evidence; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.exception_job_evidence ENABLE ROW LEVEL SECURITY;

--
-- Name: exception_targets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.exception_targets ENABLE ROW LEVEL SECURITY;

--
-- Name: exceptions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.exceptions ENABLE ROW LEVEL SECURITY;

--
-- Name: execution_scopes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.execution_scopes ENABLE ROW LEVEL SECURITY;

--
-- Name: execution_windows; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.execution_windows ENABLE ROW LEVEL SECURITY;

--
-- Name: file_assets expired_asset_access; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY expired_asset_access ON public.file_assets AS RESTRICTIVE FOR SELECT TO sellerorder_app USING (((deleted_at IS NULL) AND ((
CASE
    WHEN (retention_fixed_at IS NOT NULL) THEN delete_due_at
    WHEN public.so_asset_has_targets(id) THEN public.so_asset_retention_due(id)
    ELSE delete_due_at
END IS NULL) OR (clock_timestamp() <
CASE
    WHEN (retention_fixed_at IS NOT NULL) THEN delete_due_at
    WHEN public.so_asset_has_targets(id) THEN public.so_asset_retention_due(id)
    ELSE delete_due_at
END))));


--
-- Name: file_assets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.file_assets ENABLE ROW LEVEL SECURITY;

--
-- Name: file_inspection_errors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.file_inspection_errors ENABLE ROW LEVEL SECURITY;

--
-- Name: fulfillment_runs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fulfillment_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: human_checks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.human_checks ENABLE ROW LEVEL SECURITY;

--
-- Name: image_assets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.image_assets ENABLE ROW LEVEL SECURITY;

--
-- Name: intake_batches; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.intake_batches ENABLE ROW LEVEL SECURITY;

--
-- Name: intake_lines; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.intake_lines ENABLE ROW LEVEL SECURITY;

--
-- Name: intakes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.intakes ENABLE ROW LEVEL SECURITY;

--
-- Name: job_attempt_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.job_attempt_events ENABLE ROW LEVEL SECURITY;

--
-- Name: job_attempts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.job_attempts ENABLE ROW LEVEL SECURITY;

--
-- Name: job_input_snapshots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.job_input_snapshots ENABLE ROW LEVEL SECURITY;

--
-- Name: job_input_statuses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.job_input_statuses ENABLE ROW LEVEL SECURITY;

--
-- Name: job_input_targets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.job_input_targets ENABLE ROW LEVEL SECURITY;

--
-- Name: job_target_observations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.job_target_observations ENABLE ROW LEVEL SECURITY;

--
-- Name: job_targets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.job_targets ENABLE ROW LEVEL SECURITY;

--
-- Name: job_write_permits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.job_write_permits ENABLE ROW LEVEL SECURITY;

--
-- Name: jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: kakao_connections; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kakao_connections ENABLE ROW LEVEL SECURITY;

--
-- Name: kakao_unlink_inbox; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kakao_unlink_inbox ENABLE ROW LEVEL SECURITY;

--
-- Name: local_identity_verifications local_identity_user_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY local_identity_user_scope ON public.local_identity_verifications TO sellerorder_auth USING ((user_id = public.so_user_id())) WITH CHECK ((user_id = public.so_user_id()));


--
-- Name: local_identity_verifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.local_identity_verifications ENABLE ROW LEVEL SECURITY;

--
-- Name: mapping_proposals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mapping_proposals ENABLE ROW LEVEL SECURITY;

--
-- Name: mapping_rules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mapping_rules ENABLE ROW LEVEL SECURITY;

--
-- Name: account_closure_attempts migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.account_closure_attempts TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: account_closure_requests migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.account_closure_requests TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: account_leases migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.account_leases TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: ai_claims migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.ai_claims TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: ai_submissions migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.ai_submissions TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: ai_tasks migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.ai_tasks TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: asset_order_items migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.asset_order_items TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: auth_consent_head migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.auth_consent_head TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: auth_consent_snapshots migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.auth_consent_snapshots TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: auth_local_test_gate migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.auth_local_test_gate TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: batch_handoff_downloads migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.batch_handoff_downloads TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: batch_handoff_files migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.batch_handoff_files TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: batch_preview_assets migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.batch_preview_assets TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: batch_template_line_snapshots migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.batch_template_line_snapshots TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: batch_template_snapshots migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.batch_template_snapshots TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: browser_budget_windows migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.browser_budget_windows TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: channel_connections migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.channel_connections TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: claims migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.claims TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: collection_checkpoints migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.collection_checkpoints TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: command_receipts migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.command_receipts TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: connection_collection_settings migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.connection_collection_settings TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: connection_operations migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.connection_operations TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: credential_secrets migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.credential_secrets TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: delivery_attempts migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.delivery_attempts TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: desktop_push_subscriptions migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.desktop_push_subscriptions TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: exception_job_evidence migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.exception_job_evidence TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: exception_targets migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.exception_targets TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: exceptions migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.exceptions TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: execution_scopes migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.execution_scopes TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: execution_windows migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.execution_windows TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: file_assets migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.file_assets TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: file_inspection_errors migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.file_inspection_errors TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: fulfillment_runs migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.fulfillment_runs TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: human_checks migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.human_checks TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: image_assets migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.image_assets TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: intake_batches migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.intake_batches TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: intake_lines migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.intake_lines TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: intakes migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.intakes TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: job_attempt_events migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.job_attempt_events TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: job_attempts migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.job_attempts TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: job_input_snapshots migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.job_input_snapshots TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: job_input_statuses migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.job_input_statuses TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: job_input_targets migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.job_input_targets TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: job_target_observations migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.job_target_observations TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: job_targets migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.job_targets TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: job_write_permits migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.job_write_permits TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: jobs migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.jobs TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: kakao_connections migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.kakao_connections TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: kakao_unlink_inbox migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.kakao_unlink_inbox TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: local_identity_verifications migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.local_identity_verifications TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: mapping_proposals migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.mapping_proposals TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: mapping_rules migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.mapping_rules TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: notification_deliveries migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.notification_deliveries TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: notifications migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.notifications TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: oidc_login_transactions migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.oidc_login_transactions TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: option_components migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.option_components TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: option_cost_versions migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.option_cost_versions TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: order_form_lines migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.order_form_lines TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: order_forms migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.order_forms TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: order_items migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.order_items TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: order_recipients migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.order_recipients TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: orders migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.orders TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: outbox_events migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.outbox_events TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: platform_control migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.platform_control TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: po_assignments migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.po_assignments TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: po_exclusion_template_columns migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.po_exclusion_template_columns TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: po_exclusions migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.po_exclusions TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: po_lines migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.po_lines TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: portal_grants migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.portal_grants TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: product_schedules migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.product_schedules TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: products migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.products TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: purchase_orders migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.purchase_orders TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: read_snapshot_connection_rows migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.read_snapshot_connection_rows TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: read_snapshot_coverage migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.read_snapshot_coverage TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: read_snapshot_dispatch_items migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.read_snapshot_dispatch_items TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: read_snapshot_dispatches migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.read_snapshot_dispatches TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: read_snapshot_excluded_orders migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.read_snapshot_excluded_orders TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: read_snapshot_product_list_items migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.read_snapshot_product_list_items TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: read_snapshot_products migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.read_snapshot_products TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: read_snapshot_tasks migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.read_snapshot_tasks TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: read_snapshot_tokens migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.read_snapshot_tokens TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: read_snapshots migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.read_snapshots TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: reconsent_command_receipts migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.reconsent_command_receipts TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: runner_commands migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.runner_commands TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: runner_devices migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.runner_devices TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: runner_registrations migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.runner_registrations TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: runner_scope_login_reports migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.runner_scope_login_reports TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: sale_option_supplier_items migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.sale_option_supplier_items TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: sale_options migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.sale_options TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: sales_listings migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.sales_listings TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: sales_sources migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.sales_sources TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: schedule_default_slots migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.schedule_default_slots TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: schedule_occurrences migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.schedule_occurrences TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: schedule_settings migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.schedule_settings TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: schedule_slots migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.schedule_slots TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: seller_home_visits migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.seller_home_visits TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: seller_sessions migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.seller_sessions TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: sellers migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.sellers TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: share_attempts migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.share_attempts TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: shipments migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.shipments TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: signup_command_receipts migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.signup_command_receipts TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: skus migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.skus TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: state_events migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.state_events TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: supplier_closed_day_targets migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.supplier_closed_day_targets TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: supplier_closed_days migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.supplier_closed_days TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: supplier_connections migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.supplier_connections TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: supplier_contacts migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.supplier_contacts TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: supplier_replies migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.supplier_replies TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: supplier_template_versions migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.supplier_template_versions TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: suppliers migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.suppliers TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: tracking_reservations migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.tracking_reservations TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: user_consent_events migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.user_consent_events TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: users migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.users TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: notification_deliveries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;

--
-- Name: notifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: oidc_login_transactions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.oidc_login_transactions ENABLE ROW LEVEL SECURITY;

--
-- Name: option_components; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.option_components ENABLE ROW LEVEL SECURITY;

--
-- Name: option_cost_versions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.option_cost_versions ENABLE ROW LEVEL SECURITY;

--
-- Name: order_form_lines; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_form_lines ENABLE ROW LEVEL SECURITY;

--
-- Name: order_forms; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_forms ENABLE ROW LEVEL SECURITY;

--
-- Name: order_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

--
-- Name: order_recipients; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_recipients ENABLE ROW LEVEL SECURITY;

--
-- Name: orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

--
-- Name: outbox_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outbox_events ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_control; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_control ENABLE ROW LEVEL SECURITY;

--
-- Name: po_assignments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.po_assignments ENABLE ROW LEVEL SECURITY;

--
-- Name: po_exclusion_template_columns; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.po_exclusion_template_columns ENABLE ROW LEVEL SECURITY;

--
-- Name: po_exclusions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.po_exclusions ENABLE ROW LEVEL SECURITY;

--
-- Name: po_lines; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.po_lines ENABLE ROW LEVEL SECURITY;

--
-- Name: portal_grants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.portal_grants ENABLE ROW LEVEL SECURITY;

--
-- Name: product_schedules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.product_schedules ENABLE ROW LEVEL SECURITY;

--
-- Name: products; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

--
-- Name: purchase_orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;

--
-- Name: read_snapshot_connection_rows; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.read_snapshot_connection_rows ENABLE ROW LEVEL SECURITY;

--
-- Name: read_snapshot_coverage; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.read_snapshot_coverage ENABLE ROW LEVEL SECURITY;

--
-- Name: read_snapshot_dispatch_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.read_snapshot_dispatch_items ENABLE ROW LEVEL SECURITY;

--
-- Name: read_snapshot_dispatches; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.read_snapshot_dispatches ENABLE ROW LEVEL SECURITY;

--
-- Name: read_snapshot_excluded_orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.read_snapshot_excluded_orders ENABLE ROW LEVEL SECURITY;

--
-- Name: read_snapshot_product_list_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.read_snapshot_product_list_items ENABLE ROW LEVEL SECURITY;

--
-- Name: read_snapshot_products; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.read_snapshot_products ENABLE ROW LEVEL SECURITY;

--
-- Name: read_snapshot_tasks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.read_snapshot_tasks ENABLE ROW LEVEL SECURITY;

--
-- Name: read_snapshot_tokens; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.read_snapshot_tokens ENABLE ROW LEVEL SECURITY;

--
-- Name: read_snapshots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.read_snapshots ENABLE ROW LEVEL SECURITY;

--
-- Name: reconsent_command_receipts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reconsent_command_receipts ENABLE ROW LEVEL SECURITY;

--
-- Name: retention_steps; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.retention_steps ENABLE ROW LEVEL SECURITY;

--
-- Name: retention_steps retention_steps_cleanup; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY retention_steps_cleanup ON public.retention_steps TO sellerorder_cleanup USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: retention_steps retention_steps_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY retention_steps_owner ON public.retention_steps TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: runner_commands; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.runner_commands ENABLE ROW LEVEL SECURITY;

--
-- Name: runner_devices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.runner_devices ENABLE ROW LEVEL SECURITY;

--
-- Name: runner_registrations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.runner_registrations ENABLE ROW LEVEL SECURITY;

--
-- Name: runner_scope_login_reports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.runner_scope_login_reports ENABLE ROW LEVEL SECURITY;

--
-- Name: sale_option_supplier_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sale_option_supplier_items ENABLE ROW LEVEL SECURITY;

--
-- Name: sale_options; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sale_options ENABLE ROW LEVEL SECURITY;

--
-- Name: sales_listings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sales_listings ENABLE ROW LEVEL SECURITY;

--
-- Name: sales_sources; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sales_sources ENABLE ROW LEVEL SECURITY;

--
-- Name: schedule_default_slots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.schedule_default_slots ENABLE ROW LEVEL SECURITY;

--
-- Name: schedule_occurrences; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.schedule_occurrences ENABLE ROW LEVEL SECURITY;

--
-- Name: schedule_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.schedule_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: schedule_slots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.schedule_slots ENABLE ROW LEVEL SECURITY;

--
-- Name: seller_home_visits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.seller_home_visits ENABLE ROW LEVEL SECURITY;

--
-- Name: sellers seller_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY seller_scope ON public.sellers TO sellerorder_app USING ((id = public.so_seller_id()));


--
-- Name: seller_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.seller_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: sellers seller_user_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY seller_user_scope ON public.sellers TO sellerorder_auth USING ((owner_user_id = public.so_user_id())) WITH CHECK ((owner_user_id = public.so_user_id()));


--
-- Name: sellers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sellers ENABLE ROW LEVEL SECURITY;

--
-- Name: share_attempts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.share_attempts ENABLE ROW LEVEL SECURITY;

--
-- Name: shipments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;

--
-- Name: signup_command_receipts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.signup_command_receipts ENABLE ROW LEVEL SECURITY;

--
-- Name: skus; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.skus ENABLE ROW LEVEL SECURITY;

--
-- Name: state_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.state_events ENABLE ROW LEVEL SECURITY;

--
-- Name: supplier_closed_day_targets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.supplier_closed_day_targets ENABLE ROW LEVEL SECURITY;

--
-- Name: supplier_closed_days; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.supplier_closed_days ENABLE ROW LEVEL SECURITY;

--
-- Name: supplier_connections; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.supplier_connections ENABLE ROW LEVEL SECURITY;

--
-- Name: supplier_contacts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.supplier_contacts ENABLE ROW LEVEL SECURITY;

--
-- Name: supplier_replies; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.supplier_replies ENABLE ROW LEVEL SECURITY;

--
-- Name: supplier_template_versions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.supplier_template_versions ENABLE ROW LEVEL SECURITY;

--
-- Name: suppliers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;

--
-- Name: read_snapshot_connection_rows tenant_actor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_actor ON public.read_snapshot_connection_rows TO sellerorder_app USING (((seller_id = public.so_seller_id()) AND (EXISTS ( SELECT 1
   FROM public.read_snapshots s
  WHERE ((s.seller_id = read_snapshot_connection_rows.seller_id) AND (s.id = read_snapshot_connection_rows.snapshot_id) AND (s.actor_user_id = public.so_user_id())))))) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: read_snapshot_coverage tenant_actor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_actor ON public.read_snapshot_coverage TO sellerorder_app USING (((seller_id = public.so_seller_id()) AND (EXISTS ( SELECT 1
   FROM public.read_snapshots s
  WHERE ((s.seller_id = read_snapshot_coverage.seller_id) AND (s.id = read_snapshot_coverage.snapshot_id) AND (s.actor_user_id = public.so_user_id())))))) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: read_snapshot_dispatch_items tenant_actor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_actor ON public.read_snapshot_dispatch_items TO sellerorder_app USING (((seller_id = public.so_seller_id()) AND (EXISTS ( SELECT 1
   FROM public.read_snapshots s
  WHERE ((s.seller_id = read_snapshot_dispatch_items.seller_id) AND (s.id = read_snapshot_dispatch_items.snapshot_id) AND (s.actor_user_id = public.so_user_id())))))) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: read_snapshot_dispatches tenant_actor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_actor ON public.read_snapshot_dispatches TO sellerorder_app USING (((seller_id = public.so_seller_id()) AND (EXISTS ( SELECT 1
   FROM public.read_snapshots s
  WHERE ((s.seller_id = read_snapshot_dispatches.seller_id) AND (s.id = read_snapshot_dispatches.snapshot_id) AND (s.actor_user_id = public.so_user_id())))))) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: read_snapshot_excluded_orders tenant_actor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_actor ON public.read_snapshot_excluded_orders TO sellerorder_app USING (((seller_id = public.so_seller_id()) AND (EXISTS ( SELECT 1
   FROM public.read_snapshots s
  WHERE ((s.seller_id = read_snapshot_excluded_orders.seller_id) AND (s.id = read_snapshot_excluded_orders.snapshot_id) AND (s.actor_user_id = public.so_user_id())))))) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: read_snapshot_product_list_items tenant_actor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_actor ON public.read_snapshot_product_list_items TO sellerorder_app USING (((seller_id = public.so_seller_id()) AND (EXISTS ( SELECT 1
   FROM public.read_snapshots s
  WHERE ((s.seller_id = read_snapshot_product_list_items.seller_id) AND (s.id = read_snapshot_product_list_items.snapshot_id) AND (s.actor_user_id = public.so_user_id())))))) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: read_snapshot_products tenant_actor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_actor ON public.read_snapshot_products TO sellerorder_app USING (((seller_id = public.so_seller_id()) AND (EXISTS ( SELECT 1
   FROM public.read_snapshots s
  WHERE ((s.seller_id = read_snapshot_products.seller_id) AND (s.id = read_snapshot_products.snapshot_id) AND (s.actor_user_id = public.so_user_id())))))) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: read_snapshot_tasks tenant_actor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_actor ON public.read_snapshot_tasks TO sellerorder_app USING (((seller_id = public.so_seller_id()) AND (EXISTS ( SELECT 1
   FROM public.read_snapshots s
  WHERE ((s.seller_id = read_snapshot_tasks.seller_id) AND (s.id = read_snapshot_tasks.snapshot_id) AND (s.actor_user_id = public.so_user_id())))))) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: read_snapshot_tokens tenant_actor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_actor ON public.read_snapshot_tokens TO sellerorder_app USING (((seller_id = public.so_seller_id()) AND (EXISTS ( SELECT 1
   FROM public.read_snapshots s
  WHERE ((s.seller_id = read_snapshot_tokens.seller_id) AND (s.id = read_snapshot_tokens.snapshot_id) AND (s.actor_user_id = public.so_user_id())))))) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: read_snapshots tenant_actor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_actor ON public.read_snapshots TO sellerorder_app USING (((seller_id = public.so_seller_id()) AND (actor_user_id = public.so_user_id()))) WITH CHECK (((seller_id = public.so_seller_id()) AND (actor_user_id = public.so_user_id())));


--
-- Name: account_leases tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.account_leases TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: ai_claims tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.ai_claims TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: ai_submissions tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.ai_submissions TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: ai_tasks tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.ai_tasks TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: asset_order_items tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.asset_order_items TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: batch_handoff_downloads tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.batch_handoff_downloads TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: batch_handoff_files tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.batch_handoff_files TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: batch_preview_assets tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.batch_preview_assets TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: batch_template_line_snapshots tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.batch_template_line_snapshots TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: batch_template_snapshots tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.batch_template_snapshots TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: browser_budget_windows tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.browser_budget_windows TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: channel_connections tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.channel_connections TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: claims tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.claims TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: collection_checkpoints tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.collection_checkpoints TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: command_receipts tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.command_receipts TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: connection_collection_settings tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.connection_collection_settings TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: connection_operations tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.connection_operations TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: credential_secrets tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.credential_secrets TO sellerorder_connector USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: delivery_attempts tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.delivery_attempts TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: desktop_push_subscriptions tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.desktop_push_subscriptions TO sellerorder_app, sellerorder_delivery USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: exception_job_evidence tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.exception_job_evidence TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: exception_targets tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.exception_targets TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: exceptions tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.exceptions TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: execution_scopes tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.execution_scopes TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: execution_windows tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.execution_windows TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: file_assets tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.file_assets TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: file_inspection_errors tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.file_inspection_errors FOR SELECT TO sellerorder_app USING (((seller_id = public.so_seller_id()) AND (EXISTS ( SELECT 1
   FROM public.file_assets f
  WHERE ((f.seller_id = file_inspection_errors.seller_id) AND (f.id = file_inspection_errors.asset_id))))));


--
-- Name: fulfillment_runs tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.fulfillment_runs TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: human_checks tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.human_checks TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: image_assets tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.image_assets TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: intake_batches tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.intake_batches TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: intake_lines tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.intake_lines TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: intakes tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.intakes TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: job_attempt_events tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.job_attempt_events TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: job_attempts tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.job_attempts TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: job_input_snapshots tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.job_input_snapshots TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: job_input_statuses tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.job_input_statuses TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: job_input_targets tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.job_input_targets TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: job_target_observations tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.job_target_observations TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: job_targets tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.job_targets TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: job_write_permits tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.job_write_permits TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: jobs tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.jobs TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: mapping_proposals tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.mapping_proposals TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: mapping_rules tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.mapping_rules TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: notification_deliveries tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.notification_deliveries TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: notifications tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.notifications TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: option_components tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.option_components TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: option_cost_versions tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.option_cost_versions TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: order_form_lines tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.order_form_lines TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: order_forms tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.order_forms TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: order_items tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.order_items TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: order_recipients tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.order_recipients TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: orders tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.orders TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: outbox_events tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.outbox_events TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: po_assignments tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.po_assignments TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: po_exclusion_template_columns tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.po_exclusion_template_columns TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: po_exclusions tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.po_exclusions TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: po_lines tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.po_lines TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: portal_grants tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.portal_grants TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: product_schedules tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.product_schedules TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: products tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.products TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: purchase_orders tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.purchase_orders TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: runner_commands tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.runner_commands TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: runner_devices tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.runner_devices TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: runner_registrations tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.runner_registrations TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: runner_scope_login_reports tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.runner_scope_login_reports TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: sale_option_supplier_items tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.sale_option_supplier_items TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: sale_options tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.sale_options TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: sales_listings tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.sales_listings TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: sales_sources tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.sales_sources TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: schedule_default_slots tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.schedule_default_slots TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: schedule_occurrences tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.schedule_occurrences TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: schedule_settings tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.schedule_settings TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: schedule_slots tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.schedule_slots TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: seller_home_visits tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.seller_home_visits TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: share_attempts tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.share_attempts TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: shipments tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.shipments TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: skus tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.skus TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: state_events tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.state_events TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: supplier_closed_day_targets tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.supplier_closed_day_targets TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: supplier_closed_days tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.supplier_closed_days TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: supplier_connections tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.supplier_connections TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: supplier_contacts tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.supplier_contacts TO sellerorder_connector USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: supplier_replies tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.supplier_replies TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: supplier_template_versions tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.supplier_template_versions TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: suppliers tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.suppliers TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: tracking_reservations tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.tracking_reservations TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: tracking_reservations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tracking_reservations ENABLE ROW LEVEL SECURITY;

--
-- Name: oidc_login_transactions transaction_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY transaction_scope ON public.oidc_login_transactions TO sellerorder_auth USING (((state_hash = NULLIF(current_setting('app.oidc_state_hash'::text, true), ''::text)) AND (login_cookie_hash = NULLIF(current_setting('app.oidc_cookie_hash'::text, true), ''::text)))) WITH CHECK (((state_hash = NULLIF(current_setting('app.oidc_state_hash'::text, true), ''::text)) AND (login_cookie_hash = NULLIF(current_setting('app.oidc_cookie_hash'::text, true), ''::text))));


--
-- Name: user_consent_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_consent_events ENABLE ROW LEVEL SECURITY;

--
-- Name: account_closure_attempts user_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_scope ON public.account_closure_attempts TO sellerorder_auth USING ((user_id = public.so_user_id())) WITH CHECK ((user_id = public.so_user_id()));


--
-- Name: account_closure_requests user_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_scope ON public.account_closure_requests TO sellerorder_auth USING ((user_id = public.so_user_id())) WITH CHECK ((user_id = public.so_user_id()));


--
-- Name: kakao_connections user_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_scope ON public.kakao_connections TO sellerorder_auth USING ((user_id = public.so_user_id())) WITH CHECK ((user_id = public.so_user_id()));


--
-- Name: kakao_unlink_inbox user_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_scope ON public.kakao_unlink_inbox TO sellerorder_auth USING ((user_id = public.so_user_id())) WITH CHECK ((user_id = public.so_user_id()));


--
-- Name: seller_sessions user_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_scope ON public.seller_sessions TO sellerorder_auth USING ((user_id = public.so_user_id())) WITH CHECK ((user_id = public.so_user_id()));


--
-- Name: signup_command_receipts user_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_scope ON public.signup_command_receipts TO sellerorder_auth USING ((user_id = public.so_user_id())) WITH CHECK ((user_id = public.so_user_id()));


--
-- Name: user_consent_events user_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_scope ON public.user_consent_events TO sellerorder_auth USING ((user_id = public.so_user_id())) WITH CHECK ((user_id = public.so_user_id()));


--
-- Name: users user_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_scope ON public.users TO sellerorder_auth USING ((id = public.so_user_id())) WITH CHECK ((id = public.so_user_id()));


--
-- Name: users; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

--
-- PostgreSQL database dump complete
--

\unrestrict dbmate


--
-- Dbmate schema migrations
--

INSERT INTO public.schema_migrations (version) VALUES
    ('20261213133000'),
    ('20261213140000'),
    ('20261213143000'),
    ('20261214021000'),
    ('20261214043600'),
    ('20261214060000'),
    ('20261214063000'),
    ('20261214090000'),
    ('20261214103000'),
    ('20261214140000'),
    ('20261214160000'),
    ('20261219010000'),
    ('20261219030000'),
    ('20261219040000'),
    ('20261219050000'),
    ('20261223010000'),
    ('20261224010000'),
    ('20261224020000'),
    ('20261224030000'),
    ('20261224040000'),
    ('20261224050000'),
    ('20261224060000'),
    ('20261224070000'),
    ('20261224075000'),
    ('20261224075100'),
    ('20261224080000'),
    ('20261224090000'),
    ('20261224100000'),
    ('20261224110000'),
    ('20261224120000'),
    ('20261224120100'),
    ('20261224121000'),
    ('20261224121100'),
    ('20261224122000'),
    ('20261224123000'),
    ('20261225010000'),
    ('20261225020000'),
    ('20261225020100'),
    ('20261225030000'),
    ('20261226010000'),
    ('20261226020000'),
    ('20261226020100'),
    ('20261226020200'),
    ('20261227020000'),
    ('20261227020100');
