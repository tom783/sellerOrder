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
-- Name: so_freeze_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_freeze_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE parent uuid; seller uuid; frozen boolean;
BEGIN
  IF TG_OP='DELETE' THEN parent:=OLD.batch_id; seller:=OLD.seller_id; ELSE parent:=NEW.batch_id; seller:=NEW.seller_id; END IF;
  SELECT frozen_at IS NOT NULL INTO frozen FROM purchase_orders WHERE seller_id=seller AND id=parent FOR SHARE;
  IF frozen AND (TG_OP<>'UPDATE' OR (to_jsonb(NEW)-'ended_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'ended_at'-'updated_at')) THEN
    RAISE EXCEPTION '전송 확정 차수의 포함 목록 수정 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;


--
-- Name: so_immutable_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_immutable_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN RAISE EXCEPTION '불변 기록 수정/삭제 금지' USING ERRCODE='23514'; END $$;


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
END $_$;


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
-- Name: so_session_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_session_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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
    IF NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=NEW.seller_id
      AND e.domain=TG_ARGV[1] AND to_jsonb(e)->>TG_ARGV[2]=NEW.id::text
      AND e.from_state=before_value AND e.to_state=after_value AND e.aggregate_version=NEW.version
      AND e.transaction_id=pg_current_xact_id()) THEN
      RAISE EXCEPTION '상태 변경과 같은 transaction의 사건 필요' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NULL;
END $$;


--
-- Name: so_transition_rules(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_transition_rules() RETURNS TABLE(transition_id text, domain text, from_state text, to_state text, target_table text, state_column text, event_column text)
    LANGUAGE sql IMMUTABLE
    AS $$ VALUES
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
-- Name: so_user_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.so_user_id() RETURNS uuid
    LANGUAGE sql STABLE
    AS $$
  SELECT nullif(current_setting('app.user_id',true),'')::uuid
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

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
    CONSTRAINT account_closure_requests_attempt_sequence_check CHECK ((attempt_sequence >= 0)),
    CONSTRAINT account_closure_requests_check CHECK ((((source = 'owner'::text) AND (seller_id IS NOT NULL) AND (owner_receipt_id IS NOT NULL) AND (reason = ANY (ARRAY['kakaoDisconnect'::text, 'withdrawal'::text]))) OR ((source = 'webhook'::text) AND (owner_receipt_id IS NULL) AND (reason IS NULL)))),
    CONSTRAINT account_closure_requests_check1 CHECK (((state <> 'completed'::text) OR ((completed_at IS NOT NULL) AND (provider_unlink_state = 'confirmed'::text) AND (provider_confirmed_at IS NOT NULL) AND (device_revoke_state = ANY (ARRAY['not_required'::text, 'completed'::text])) AND (ledger_apply_state = 'applied'::text) AND (ledger_entry_ref IS NOT NULL) AND (applied_ledger_revision IS NOT NULL)))),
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
    CONSTRAINT channel_connections_credential_generation_check CHECK ((credential_generation > 0)),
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
    CONSTRAINT claims_cancel_state_check CHECK (((cancel_state IS NULL) OR (cancel_state = ANY (ARRAY['감지됨'::text, '판매자전달대기'::text, '출고확인중'::text, '판매자확인필요'::text, '판매처처리가능'::text, '출고됨'::text, '취소완료'::text, '취소거부됨'::text, '고객철회됨'::text, '출고후취소확인'::text])))),
    CONSTRAINT claims_check CHECK ((((kind = 'cancel'::text) AND (cancel_state IS NOT NULL) AND (return_state IS NULL)) OR ((kind = ANY (ARRAY['return'::text, 'exchange'::text])) AND (return_state IS NOT NULL) AND (cancel_state IS NULL)))),
    CONSTRAINT claims_kind_check CHECK ((kind = ANY (ARRAY['cancel'::text, 'return'::text, 'exchange'::text]))),
    CONSTRAINT claims_return_state_check CHECK (((return_state IS NULL) OR (return_state = ANY (ARRAY['접수감지'::text, '판매자회수안내대기'::text, '회수진행'::text, '검수대기'::text, '판매처처리대기'::text, '재발송대기'::text, '처리완료'::text, '거부완료'::text, '고객철회됨'::text])))),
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
    CONSTRAINT command_receipts_actor_type_check CHECK ((actor_type = ANY (ARRAY['owner'::text, 'portal_grant'::text, 'runner_device'::text, 'public_form'::text])))
);

ALTER TABLE ONLY public.command_receipts FORCE ROW LEVEL SECURITY;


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
    CONSTRAINT delivery_attempts_check CHECK ((num_nonnulls(batch_id, claim_id) = 1))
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
    CONSTRAINT exceptions_check CHECK (((snoozed_until IS NULL) OR (snoozed_until < urgent_at))),
    CONSTRAINT exceptions_state_check CHECK ((state = ANY (ARRAY['열림'::text, '긴급'::text, '담당중'::text, '미룸'::text, '해결됨'::text, '자동해소됨'::text]))),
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
    CONSTRAINT file_assets_check CHECK (((inspection_state <> '사용가능'::text) OR ((num_nonnulls(object_key, local_temp_ref) > 0) AND (verified_media_type IS NOT NULL) AND (verified_byte_size IS NOT NULL) AND (checked_at IS NOT NULL)))),
    CONSTRAINT file_assets_verified_byte_size_check CHECK ((verified_byte_size >= 0))
);

ALTER TABLE ONLY public.file_assets FORCE ROW LEVEL SECURITY;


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
    CONSTRAINT fulfillment_runs_check CHECK (((kind = 'replacement'::text) = (replacement_claim_id IS NOT NULL))),
    CONSTRAINT fulfillment_runs_kind_check CHECK ((kind = ANY (ARRAY['primary'::text, 'replacement'::text]))),
    CONSTRAINT fulfillment_runs_mapping_revision_check CHECK ((mapping_revision >= 0)),
    CONSTRAINT fulfillment_runs_state_check CHECK ((state = ANY (ARRAY['신규'::text, '매칭필요'::text, '발주대기'::text, '발주보류'::text, '발주전송됨'::text, '공급사확인'::text, '공급사불가'::text, '출고중지요청'::text, '출고중지됨'::text, '송장수령'::text, '송장오류'::text, '송장반영중'::text, '반영확인필요'::text, '발송처리완료'::text, '이행중단'::text, '수취인가림'::text]))),
    CONSTRAINT fulfillment_runs_version_check CHECK ((version >= 0))
);

ALTER TABLE ONLY public.fulfillment_runs FORCE ROW LEVEL SECURITY;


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
    CONSTRAINT intakes_check CHECK (((intake_method <> 'form'::text) OR ((order_form_id IS NOT NULL) AND (submission_receipt_id IS NOT NULL)))),
    CONSTRAINT intakes_check1 CHECK (((state <> '등록됨'::text) OR ((registered_order_id IS NOT NULL) AND (seller_confirmed_at IS NOT NULL) AND (payment_confirmed_at IS NOT NULL)))),
    CONSTRAINT intakes_intake_method_check CHECK ((intake_method = ANY (ARRAY['direct'::text, 'excel'::text, 'form'::text, 'paste'::text]))),
    CONSTRAINT intakes_state_check CHECK ((state = ANY (ARRAY['접수됨'::text, '확인필요'::text, '결제대기'::text, '등록됨'::text, '폐기됨'::text]))),
    CONSTRAINT intakes_version_check CHECK ((version >= 0))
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
    CONSTRAINT job_attempt_events_progress_sequence_check CHECK ((progress_sequence >= 1))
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
    CONSTRAINT job_attempts_check CHECK (((runner_device_id IS NULL) = (device_key_generation IS NULL))),
    CONSTRAINT job_attempts_check1 CHECK ((started_at < not_after)),
    CONSTRAINT job_attempts_device_key_generation_check CHECK ((device_key_generation > 0)),
    CONSTRAINT job_attempts_lease_generation_check CHECK ((lease_generation > 0)),
    CONSTRAINT job_attempts_recovery_epoch_check CHECK ((recovery_epoch > 0)),
    CONSTRAINT job_attempts_sequence_check CHECK ((sequence > 0))
);

ALTER TABLE ONLY public.job_attempts FORCE ROW LEVEL SECURITY;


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
    CONSTRAINT jobs_attempt_count_check CHECK ((attempt_count >= 0)),
    CONSTRAINT jobs_check CHECK ((num_nonnulls(connection_id, supplier_connection_id) <= 1)),
    CONSTRAINT jobs_check1 CHECK (((not_after IS NULL) = (recovery_epoch IS NULL))),
    CONSTRAINT jobs_confirmed_absent_retry_count_check CHECK (((confirmed_absent_retry_count >= 0) AND (confirmed_absent_retry_count <= 1))),
    CONSTRAINT jobs_lease_generation_check CHECK ((lease_generation >= 0)),
    CONSTRAINT jobs_read_write_check CHECK ((read_write = ANY (ARRAY['read'::text, 'write'::text]))),
    CONSTRAINT jobs_recovery_epoch_check CHECK ((recovery_epoch > 0)),
    CONSTRAINT jobs_state_check CHECK ((state = ANY (ARRAY['예약됨'::text, '에이전트대기'::text, '실행중'::text, '재시도대기'::text, '사람확인대기'::text, '결과확인필요'::text, '성공'::text, '부분성공'::text, '실패'::text, '건너뜀'::text]))),
    CONSTRAINT jobs_version_check CHECK ((version >= 0))
);

ALTER TABLE ONLY public.jobs FORCE ROW LEVEL SECURITY;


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
    CONSTRAINT kakao_connections_state_check CHECK ((state = ANY (ARRAY['linked'::text, 'unlink_pending'::text, 'unlinked'::text])))
);

ALTER TABLE ONLY public.kakao_connections FORCE ROW LEVEL SECURITY;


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
    assignment_state text NOT NULL,
    assigned_connection_id uuid,
    closure_request_id uuid,
    processed_at timestamp with time zone,
    last_error_code text,
    next_retry_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT kakao_unlink_inbox_assignment_state_check CHECK ((assignment_state = ANY (ARRAY['assigned'::text, 'ambiguous'::text, 'ignored'::text]))),
    CONSTRAINT kakao_unlink_inbox_check CHECK (((observed_generation = 0) = (observed_connection_id IS NULL))),
    CONSTRAINT kakao_unlink_inbox_check1 CHECK (((assignment_state <> 'assigned'::text) OR ((assigned_connection_id IS NOT NULL) AND (closure_request_id IS NOT NULL)))),
    CONSTRAINT kakao_unlink_inbox_duplicate_count_check CHECK ((duplicate_count >= 0)),
    CONSTRAINT kakao_unlink_inbox_observed_generation_check CHECK ((observed_generation >= 0)),
    CONSTRAINT kakao_unlink_inbox_referrer_type_check CHECK ((referrer_type = ANY (ARRAY['ACCOUNT_DELETE'::text, 'FORCED_ACCOUNT_DELETE'::text, 'INCOMPLETE_SIGN_UP'::text, 'UNLINK_FROM_APPS'::text, 'UNLINK_FROM_ADMIN'::text])))
);

ALTER TABLE ONLY public.kakao_unlink_inbox FORCE ROW LEVEL SECURITY;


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
    amount_krw bigint NOT NULL,
    recorded_at timestamp with time zone NOT NULL,
    effective_from timestamp with time zone,
    initial_backfill boolean NOT NULL,
    approved_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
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
    CONSTRAINT order_items_discount_line_krw_check CHECK ((discount_line_krw >= 0)),
    CONSTRAINT order_items_gross_line_krw_check CHECK ((gross_line_krw >= 0)),
    CONSTRAINT order_items_quantity_check CHECK ((quantity > 0))
);

ALTER TABLE ONLY public.order_items FORCE ROW LEVEL SECURITY;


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
    product_id uuid NOT NULL,
    timezone text NOT NULL,
    enabled boolean NOT NULL,
    revision bigint NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT product_schedules_revision_check CHECK ((revision >= 0)),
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
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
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
    CONSTRAINT purchase_orders_state_check CHECK ((state = ANY (ARRAY['차수열림'::text, '전송전확인'::text, '검토대기'::text, '전송중'::text, '사람확인대기'::text, '전달실패'::text, '전달됨'::text, '무응답'::text, '확인완료'::text, '취소됨'::text, '판매자발송대기'::text, '방확인대기'::text, '링크잠김'::text, '링크만료'::text]))),
    CONSTRAINT purchase_orders_template_revision_check CHECK ((template_revision >= 0)),
    CONSTRAINT purchase_orders_version_check CHECK ((version >= 0))
);

ALTER TABLE ONLY public.purchase_orders FORCE ROW LEVEL SECURITY;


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
    CONSTRAINT runner_commands_check CHECK ((issued_at < not_after)),
    CONSTRAINT runner_commands_check1 CHECK (((kind <> ALL (ARRAY['share_kakao_excel'::text, 'share_claim_message'::text])) OR (share_attempt_id IS NOT NULL))),
    CONSTRAINT runner_commands_check2 CHECK (((retired_at IS NULL) = (retire_reason IS NULL))),
    CONSTRAINT runner_commands_device_key_generation_check CHECK ((device_key_generation > 0)),
    CONSTRAINT runner_commands_kind_check CHECK ((kind = ANY (ARRAY['session_check'::text, 'focus_browser'::text, 'share_kakao_excel'::text, 'share_claim_message'::text]))),
    CONSTRAINT runner_commands_recovery_epoch_check CHECK ((recovery_epoch > 0)),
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
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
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
    CONSTRAINT sales_listings_mapping_state_check CHECK ((mapping_state = ANY (ARRAY['발견됨'::text, '제안있음'::text, '연결됨'::text, '재확인필요'::text]))),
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
-- Name: schedule_occurrences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_occurrences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    slot_id uuid NOT NULL,
    scheduled_at timestamp with time zone NOT NULL,
    collect_at timestamp with time zone NOT NULL,
    revision bigint NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT schedule_occurrences_check CHECK ((collect_at = (scheduled_at - '00:45:00'::interval))),
    CONSTRAINT schedule_occurrences_revision_check CHECK ((revision >= 0))
);

ALTER TABLE ONLY public.schedule_occurrences FORCE ROW LEVEL SECURITY;


--
-- Name: schedule_slots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_slots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    local_time time without time zone NOT NULL,
    day_rule text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.schedule_slots FORCE ROW LEVEL SECURITY;


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version character varying NOT NULL
);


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
    CONSTRAINT seller_sessions_check CHECK ((((session_kind = 'signup'::text) AND (seller_id IS NULL)) OR ((session_kind = 'owner'::text) AND (seller_id IS NOT NULL)))),
    CONSTRAINT seller_sessions_check1 CHECK ((num_nonnulls(login_transaction_id, signup_receipt_id) = 1)),
    CONSTRAINT seller_sessions_check2 CHECK ((issued_at < expires_at)),
    CONSTRAINT seller_sessions_check3 CHECK (((replaced_at IS NULL) = (replaced_by_session_id IS NULL))),
    CONSTRAINT seller_sessions_session_kind_check CHECK ((session_kind = ANY (ARRAY['signup'::text, 'owner'::text])))
);

ALTER TABLE ONLY public.seller_sessions FORCE ROW LEVEL SECURITY;


--
-- Name: sellers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sellers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_user_id uuid NOT NULL,
    name text NOT NULL,
    timezone text DEFAULT 'Asia/Seoul'::text NOT NULL,
    role text DEFAULT 'owner'::text NOT NULL,
    registered_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT sellers_role_check CHECK ((role = 'owner'::text)),
    CONSTRAINT sellers_timezone_check CHECK ((timezone = 'Asia/Seoul'::text))
);

ALTER TABLE ONLY public.sellers FORCE ROW LEVEL SECURITY;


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
    CONSTRAINT state_events_aggregate_version_check CHECK ((aggregate_version > 0)),
    CONSTRAINT state_events_check CHECK ((num_nonnulls(connection_id, job_id, fulfillment_id, batch_id, claim_id, exception_id, intake_id, listing_id, ai_task_id, device_id, registration_id, sale_option_id) = 1)),
    CONSTRAINT state_events_check1 CHECK ((recorded_at >= occurred_at)),
    CONSTRAINT state_events_check2 CHECK ((((actor_type = 'system'::text) AND (actor_id IS NULL)) OR ((actor_type = ANY (ARRAY['owner'::text, 'portal_grant'::text, 'runner_device'::text, 'public_form'::text])) AND (actor_id IS NOT NULL))))
);

ALTER TABLE ONLY public.state_events FORCE ROW LEVEL SECURITY;


--
-- Name: supplier_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.supplier_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seller_id uuid NOT NULL,
    supplier_id uuid NOT NULL,
    platform_name text NOT NULL,
    external_account_id text NOT NULL,
    credential_ref uuid,
    state text NOT NULL,
    browser_profile_ref text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.supplier_connections FORCE ROW LEVEL SECURITY;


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
    CONSTRAINT suppliers_confirmed_batch_count_check CHECK ((confirmed_batch_count >= 0)),
    CONSTRAINT suppliers_kind_check CHECK ((kind = ANY (ARRAY['supplier'::text, 'self'::text, '3pl'::text])))
);

ALTER TABLE ONLY public.suppliers FORCE ROW LEVEL SECURITY;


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
    CONSTRAINT user_consent_events_action_check CHECK ((action = ANY (ARRAY['agree'::text, 'decline'::text, 'withdraw'::text]))),
    CONSTRAINT user_consent_events_check CHECK ((recorded_at >= occurred_at)),
    CONSTRAINT user_consent_events_consent_kind_check CHECK ((consent_kind = ANY (ARRAY['terms'::text, 'privacy_processing'::text, 'feature_news'::text]))),
    CONSTRAINT user_consent_events_sequence_check CHECK ((sequence > 0))
);

ALTER TABLE ONLY public.user_consent_events FORCE ROW LEVEL SECURITY;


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
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

ALTER TABLE ONLY public.users FORCE ROW LEVEL SECURITY;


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
-- Name: claims claims_seller_id_sales_source_id_external_claim_key_order_i_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT claims_seller_id_sales_source_id_external_claim_key_order_i_key UNIQUE (seller_id, sales_source_id, external_claim_key, order_item_id, kind);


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
-- Name: po_exclusions po_exclusions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT po_exclusions_pkey PRIMARY KEY (id);


--
-- Name: po_exclusions po_exclusions_seller_id_batch_id_order_item_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT po_exclusions_seller_id_batch_id_order_item_id_key UNIQUE (seller_id, batch_id, order_item_id);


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
-- Name: purchase_orders purchase_orders_seller_id_supplier_id_scheduled_at_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_seller_id_supplier_id_scheduled_at_key UNIQUE (seller_id, supplier_id, scheduled_at);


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
-- Name: schedule_slots schedule_slots_seller_id_schedule_id_local_time_day_rule_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_slots
    ADD CONSTRAINT schedule_slots_seller_id_schedule_id_local_time_day_rule_key UNIQUE (seller_id, schedule_id, local_time, day_rule);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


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
-- Name: command_share_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX command_share_active ON public.runner_commands USING btree (seller_id, share_attempt_id) WHERE ((kind = ANY (ARRAY['share_kakao_excel'::text, 'share_claim_message'::text])) AND (state = ANY (ARRAY['pending'::text, 'received'::text])) AND (retired_at IS NULL));


--
-- Name: consent_receipt_kind; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX consent_receipt_kind ON public.user_consent_events USING btree (user_id, source_signup_receipt_id, consent_kind) WHERE (source_signup_receipt_id IS NOT NULL);


--
-- Name: cost_one_initial; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX cost_one_initial ON public.option_cost_versions USING btree (seller_id, sale_option_id) WHERE initial_backfill;


--
-- Name: delivery_provider_event; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX delivery_provider_event ON public.delivery_attempts USING btree (provider_app_ref, provider_event_id) WHERE (provider_event_id IS NOT NULL);


--
-- Name: device_one_unrevoked; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX device_one_unrevoked ON public.runner_devices USING btree (seller_id) WHERE (revoked_at IS NULL);


--
-- Name: exception_open_cause; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX exception_open_cause ON public.exceptions USING btree (seller_id, kind, cause_domain, cause_id) WHERE (state <> ALL (ARRAY['해결됨'::text, '자동해소됨'::text]));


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
-- Name: fulfillment_one_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fulfillment_one_active ON public.fulfillment_runs USING btree (seller_id, order_item_id) WHERE (ended_at IS NULL);


--
-- Name: human_gate_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX human_gate_active ON public.human_checks USING btree (seller_id, attempt_id, gate) WHERE (state <> ALL (ARRAY['resolved'::text, 'failed'::text]));


--
-- Name: job_progress_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX job_progress_once ON public.job_attempt_events USING btree (seller_id, attempt_id, progress_sequence) WHERE (progress_sequence IS NOT NULL);


--
-- Name: kakao_one_live; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX kakao_one_live ON public.kakao_connections USING btree (user_id, provider_app_ref) WHERE (state = ANY (ARRAY['linked'::text, 'unlink_pending'::text]));


--
-- Name: mapping_exact_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mapping_exact_active ON public.mapping_rules USING btree (seller_id, sales_source_id, external_product_id, option_text_exact) WHERE (retired_at IS NULL);


--
-- Name: notification_delivery_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notification_delivery_once ON public.notification_deliveries USING btree (seller_id, notification_id, channel, subscription_id, runner_device_id, client_event_id) NULLS NOT DISTINCT;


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
-- Name: purchase_orders batch_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER batch_event AFTER UPDATE ON public.purchase_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('state', 'batch', 'batch_id');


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
-- Name: claims cancel_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER cancel_event AFTER UPDATE ON public.claims DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('cancel_state', 'cancel', 'claim_id');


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
-- Name: account_closure_requests closure_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER closure_complete AFTER INSERT OR UPDATE ON public.account_closure_requests DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_closure_guard();


--
-- Name: command_receipts command_actor; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER command_actor BEFORE INSERT ON public.command_receipts FOR EACH ROW EXECUTE FUNCTION public.so_command_actor_guard();


--
-- Name: runner_commands command_terminal; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER command_terminal BEFORE UPDATE ON public.runner_commands FOR EACH ROW EXECUTE FUNCTION public.so_command_terminal_guard();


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
-- Name: exceptions exceptions_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER exceptions_relations AFTER INSERT OR UPDATE ON public.exceptions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: fulfillment_runs fulfillment_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER fulfillment_event AFTER UPDATE ON public.fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('state', 'fulfillment', 'fulfillment_id');


--
-- Name: fulfillment_runs fulfillment_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER fulfillment_initial BEFORE INSERT ON public.fulfillment_runs FOR EACH ROW EXECUTE FUNCTION public.so_initial_state_guard('state', '신규');


--
-- Name: fulfillment_runs fulfillment_state; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER fulfillment_state BEFORE UPDATE ON public.fulfillment_runs FOR EACH ROW EXECUTE FUNCTION public.so_state_change_guard('state', 'fulfillment');


--
-- Name: human_checks human_checks_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER human_checks_relations AFTER INSERT OR UPDATE ON public.human_checks DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: human_checks human_checks_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER human_checks_snapshot BEFORE INSERT ON public.human_checks FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_guard();


--
-- Name: intake_batches intake_batches_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER intake_batches_relations AFTER INSERT OR UPDATE ON public.intake_batches DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: intakes intake_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER intake_event AFTER UPDATE ON public.intakes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('state', 'intake', 'intake_id');


--
-- Name: intakes intake_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER intake_initial BEFORE INSERT ON public.intakes FOR EACH ROW EXECUTE FUNCTION public.so_initial_state_guard('state', '접수됨');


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
-- Name: jobs job_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER job_event AFTER UPDATE ON public.jobs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_state_event_required('state', 'job', 'job_id');


--
-- Name: jobs job_initial; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER job_initial BEFORE INSERT ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.so_initial_state_guard('state', '예약됨');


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
-- Name: mapping_rules mapping_rules_immutable_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER mapping_rules_immutable_snapshot BEFORE UPDATE ON public.mapping_rules FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_immutable();


--
-- Name: notification_deliveries notification_deliveries_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER notification_deliveries_relations AFTER INSERT OR UPDATE ON public.notification_deliveries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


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
-- Name: po_lines po_line_freeze; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER po_line_freeze BEFORE INSERT OR DELETE OR UPDATE ON public.po_lines FOR EACH ROW EXECUTE FUNCTION public.so_freeze_guard();


--
-- Name: purchase_orders purchase_orders_immutable_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER purchase_orders_immutable_snapshot BEFORE UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_immutable();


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
-- Name: runner_commands runner_commands_snapshot; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER runner_commands_snapshot BEFORE INSERT ON public.runner_commands FOR EACH ROW EXECUTE FUNCTION public.so_snapshot_guard();


--
-- Name: sellers seller_signup_complete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER seller_signup_complete AFTER INSERT ON public.sellers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_seller_signup_guard();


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
-- Name: state_events state_event_valid; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER state_event_valid AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_event_guard();


--
-- Name: state_events state_events_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER state_events_immutable BEFORE DELETE OR UPDATE ON public.state_events FOR EACH ROW EXECUTE FUNCTION public.so_immutable_guard();


--
-- Name: supplier_replies supplier_replies_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER supplier_replies_immutable BEFORE DELETE OR UPDATE ON public.supplier_replies FOR EACH ROW EXECUTE FUNCTION public.so_immutable_guard();


--
-- Name: supplier_replies supplier_replies_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER supplier_replies_relations AFTER INSERT OR UPDATE ON public.supplier_replies DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: suppliers suppliers_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER suppliers_relations AFTER INSERT OR UPDATE ON public.suppliers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: tracking_reservations tracking_reservations_relations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER tracking_reservations_relations AFTER INSERT OR UPDATE ON public.tracking_reservations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_relational_guard();


--
-- Name: user_consent_events user_consent_events_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER user_consent_events_immutable BEFORE DELETE OR UPDATE ON public.user_consent_events FOR EACH ROW EXECUTE FUNCTION public.so_immutable_guard();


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
    ADD CONSTRAINT fk_069 FOREIGN KEY (seller_id, intake_id) REFERENCES public.intakes(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_items fk_070; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_070 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: order_items fk_071; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_071 FOREIGN KEY (seller_id, order_id) REFERENCES public.orders(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_078 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_079; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_079 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_080; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_080 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_081; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_081 FOREIGN KEY (seller_id, supplier_id) REFERENCES public.suppliers(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_082; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_082 FOREIGN KEY (seller_id, replacement_claim_id) REFERENCES public.claims(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_083; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_083 FOREIGN KEY (seller_id, prior_run_id) REFERENCES public.fulfillment_runs(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_084; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_084 FOREIGN KEY (seller_id, current_shipment_id) REFERENCES public.shipments(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_088 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_lines fk_089; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT fk_089 FOREIGN KEY (seller_id, fulfillment_id) REFERENCES public.fulfillment_runs(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_lines fk_090; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT fk_090 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_093 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_assignments fk_094; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT fk_094 FOREIGN KEY (seller_id, fulfillment_id) REFERENCES public.fulfillment_runs(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_assignments fk_095; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT fk_095 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_assignments fk_096; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT fk_096 FOREIGN KEY (seller_id, line_id) REFERENCES public.po_lines(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_exclusions fk_097; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT fk_097 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_exclusions fk_098; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT fk_098 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_exclusions fk_099; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_exclusions
    ADD CONSTRAINT fk_099 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_102 FOREIGN KEY (seller_id, fulfillment_id) REFERENCES public.fulfillment_runs(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_105 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: tracking_reservations fk_106; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tracking_reservations
    ADD CONSTRAINT fk_106 FOREIGN KEY (seller_id, shipment_id) REFERENCES public.shipments(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: claims fk_107; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT fk_107 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: claims fk_108; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT fk_108 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_111 FOREIGN KEY (seller_id, replacement_run_id) REFERENCES public.fulfillment_runs(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_112; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_112 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_113; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_113 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_114; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_114 FOREIGN KEY (seller_id, line_id) REFERENCES public.po_lines(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_115; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_115 FOREIGN KEY (seller_id, claim_id) REFERENCES public.claims(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_116; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_116 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_117; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_117 FOREIGN KEY (seller_id, grant_id) REFERENCES public.portal_grants(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_118; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_118 FOREIGN KEY (seller_id, receipt_id) REFERENCES public.command_receipts(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_119; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_119 FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_120; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_120 FOREIGN KEY (seller_id, shipment_id) REFERENCES public.shipments(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_121; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_121 FOREIGN KEY (seller_id, photo_asset_id) REFERENCES public.file_assets(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_122; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_122 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_123; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_123 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_124; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_124 FOREIGN KEY (seller_id, claim_id) REFERENCES public.claims(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_125; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_125 FOREIGN KEY (seller_id, share_attempt_id) REFERENCES public.share_attempts(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_129 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: portal_grants fk_130; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT fk_130 FOREIGN KEY (seller_id, claim_id) REFERENCES public.claims(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: portal_grants fk_131; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT fk_131 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_135 FOREIGN KEY (seller_id, submission_receipt_id) REFERENCES public.command_receipts(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intakes fk_136; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT fk_136 FOREIGN KEY (seller_id, original_asset_id) REFERENCES public.file_assets(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intakes fk_137; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intakes
    ADD CONSTRAINT fk_137 FOREIGN KEY (seller_id, registered_order_id) REFERENCES public.orders(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intake_lines fk_138; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_lines
    ADD CONSTRAINT fk_138 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intake_lines fk_139; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_lines
    ADD CONSTRAINT fk_139 FOREIGN KEY (seller_id, intake_id) REFERENCES public.intakes(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: intake_lines fk_140; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.intake_lines
    ADD CONSTRAINT fk_140 FOREIGN KEY (seller_id, batch_id) REFERENCES public.intake_batches(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_143 FOREIGN KEY (seller_id, original_asset_id) REFERENCES public.file_assets(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_tasks fk_144; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT fk_144 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_tasks fk_145; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT fk_145 FOREIGN KEY (seller_id, intake_id) REFERENCES public.intakes(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_tasks fk_146; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT fk_146 FOREIGN KEY (seller_id, listing_id) REFERENCES public.sales_listings(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_tasks fk_147; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT fk_147 FOREIGN KEY (seller_id, current_claim_id) REFERENCES public.ai_claims(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_151 FOREIGN KEY (seller_id, task_id) REFERENCES public.ai_tasks(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_154 FOREIGN KEY (seller_id, task_id) REFERENCES public.ai_tasks(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_submissions fk_155; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_submissions
    ADD CONSTRAINT fk_155 FOREIGN KEY (seller_id, claim_id) REFERENCES public.ai_claims(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_160 FOREIGN KEY (seller_id, exception_id) REFERENCES public.exceptions(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: exception_targets fk_161; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exception_targets
    ADD CONSTRAINT fk_161 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_169 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_targets fk_170; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_targets
    ADD CONSTRAINT fk_170 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_targets fk_171; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_targets
    ADD CONSTRAINT fk_171 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_targets fk_172; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_targets
    ADD CONSTRAINT fk_172 FOREIGN KEY (seller_id, claim_id) REFERENCES public.claims(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_176 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_attempts fk_177; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempts
    ADD CONSTRAINT fk_177 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_attempts fk_178; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempts
    ADD CONSTRAINT fk_178 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_attempts fk_179; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempts
    ADD CONSTRAINT fk_179 FOREIGN KEY (seller_id, lease_id) REFERENCES public.account_leases(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_182 FOREIGN KEY (seller_id, attempt_id) REFERENCES public.job_attempts(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_attempt_events fk_183; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_attempt_events
    ADD CONSTRAINT fk_183 FOREIGN KEY (seller_id, masked_evidence_asset_id) REFERENCES public.file_assets(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_189 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_190; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_190 FOREIGN KEY (seller_id, fulfillment_id) REFERENCES public.fulfillment_runs(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_191; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_191 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_192; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_192 FOREIGN KEY (seller_id, claim_id) REFERENCES public.claims(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_193; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_193 FOREIGN KEY (seller_id, exception_id) REFERENCES public.exceptions(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_194; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_194 FOREIGN KEY (seller_id, intake_id) REFERENCES public.intakes(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_195; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_195 FOREIGN KEY (seller_id, listing_id) REFERENCES public.sales_listings(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: state_events fk_196; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.state_events
    ADD CONSTRAINT fk_196 FOREIGN KEY (seller_id, ai_task_id) REFERENCES public.ai_tasks(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_201 FOREIGN KEY (seller_id, event_id) REFERENCES public.state_events(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notifications fk_202; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT fk_202 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notifications fk_203; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT fk_203 FOREIGN KEY (seller_id, event_id) REFERENCES public.state_events(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_206 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notifications fk_207; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT fk_207 FOREIGN KEY (seller_id, exception_id) REFERENCES public.exceptions(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notification_deliveries fk_208; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_deliveries
    ADD CONSTRAINT fk_208 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: notification_deliveries fk_209; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_deliveries
    ADD CONSTRAINT fk_209 FOREIGN KEY (seller_id, notification_id) REFERENCES public.notifications(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_216 FOREIGN KEY (seller_id, asset_id) REFERENCES public.file_assets(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: asset_order_items fk_217; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_order_items
    ADD CONSTRAINT fk_217 FOREIGN KEY (seller_id, order_item_id) REFERENCES public.order_items(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_218; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_218 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_219; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_219 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_220; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_220 FOREIGN KEY (seller_id, attempt_id) REFERENCES public.job_attempts(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_221; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_221 FOREIGN KEY (seller_id, lease_id) REFERENCES public.account_leases(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_222; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_222 FOREIGN KEY (seller_id, runner_device_id) REFERENCES public.runner_devices(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_223; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_223 FOREIGN KEY (seller_id, receipt_id) REFERENCES public.command_receipts(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_227 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_commands fk_228; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT fk_228 FOREIGN KEY (seller_id, share_attempt_id) REFERENCES public.share_attempts(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_commands fk_229; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT fk_229 FOREIGN KEY (seller_id, human_check_id) REFERENCES public.human_checks(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: runner_commands fk_230; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runner_commands
    ADD CONSTRAINT fk_230 FOREIGN KEY (seller_id, issued_receipt_id) REFERENCES public.command_receipts(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: human_checks fk_231; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT fk_231 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: human_checks fk_232; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT fk_232 FOREIGN KEY (seller_id, job_id) REFERENCES public.jobs(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: human_checks fk_233; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT fk_233 FOREIGN KEY (seller_id, attempt_id) REFERENCES public.job_attempts(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: human_checks fk_234; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT fk_234 FOREIGN KEY (seller_id, lease_id) REFERENCES public.account_leases(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_237 FOREIGN KEY (seller_id, evidence_asset_id) REFERENCES public.file_assets(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: share_attempts fk_238; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT fk_238 FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: share_attempts fk_239; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT fk_239 FOREIGN KEY (seller_id, batch_id) REFERENCES public.purchase_orders(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: share_attempts fk_240; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT fk_240 FOREIGN KEY (seller_id, claim_id) REFERENCES public.claims(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: share_attempts fk_241; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT fk_241 FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: share_attempts fk_242; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT fk_242 FOREIGN KEY (seller_id, issued_receipt_id) REFERENCES public.command_receipts(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: share_attempts fk_243; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.share_attempts
    ADD CONSTRAINT fk_243 FOREIGN KEY (seller_id, file_asset_id) REFERENCES public.file_assets(seller_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_275 FOREIGN KEY (seller_id, sales_source_id, order_id) REFERENCES public.orders(seller_id, sales_source_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
    ADD CONSTRAINT fk_279 FOREIGN KEY (seller_id, id, current_shipment_id) REFERENCES public.shipments(seller_id, fulfillment_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: fulfillment_runs fk_280; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fulfillment_runs
    ADD CONSTRAINT fk_280 FOREIGN KEY (seller_id, order_item_id, replacement_claim_id) REFERENCES public.claims(seller_id, order_item_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_lines fk_281; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT fk_281 FOREIGN KEY (seller_id, supplier_id, batch_id) REFERENCES public.purchase_orders(seller_id, supplier_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_lines fk_282; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_lines
    ADD CONSTRAINT fk_282 FOREIGN KEY (seller_id, order_item_id, fulfillment_id) REFERENCES public.fulfillment_runs(seller_id, order_item_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_assignments fk_283; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT fk_283 FOREIGN KEY (seller_id, batch_id, order_item_id, line_id) REFERENCES public.po_lines(seller_id, batch_id, order_item_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: po_assignments fk_284; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.po_assignments
    ADD CONSTRAINT fk_284 FOREIGN KEY (seller_id, fulfillment_id, line_id) REFERENCES public.po_lines(seller_id, fulfillment_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_285; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_285 FOREIGN KEY (seller_id, batch_id, order_item_id, line_id) REFERENCES public.po_lines(seller_id, batch_id, order_item_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: supplier_replies fk_286; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_replies
    ADD CONSTRAINT fk_286 FOREIGN KEY (seller_id, order_item_id, claim_id) REFERENCES public.claims(seller_id, order_item_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: portal_grants fk_287; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT fk_287 FOREIGN KEY (seller_id, supplier_id, batch_id) REFERENCES public.purchase_orders(seller_id, supplier_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: portal_grants fk_288; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portal_grants
    ADD CONSTRAINT fk_288 FOREIGN KEY (seller_id, order_item_id, claim_id) REFERENCES public.claims(seller_id, order_item_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: claims fk_289; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT fk_289 FOREIGN KEY (seller_id, sales_source_id, connection_id) REFERENCES public.channel_connections(seller_id, sales_source_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: claims fk_290; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.claims
    ADD CONSTRAINT fk_290 FOREIGN KEY (seller_id, order_item_id, replacement_run_id) REFERENCES public.fulfillment_runs(seller_id, order_item_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: tracking_reservations fk_291; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tracking_reservations
    ADD CONSTRAINT fk_291 FOREIGN KEY (seller_id, shipment_id, tracking_number_key) REFERENCES public.shipments(seller_id, id, tracking_number_key) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_292; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_292 FOREIGN KEY (seller_id, batch_id, share_attempt_id) REFERENCES public.share_attempts(seller_id, batch_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: delivery_attempts fk_293; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_attempts
    ADD CONSTRAINT fk_293 FOREIGN KEY (seller_id, claim_id, share_attempt_id) REFERENCES public.share_attempts(seller_id, claim_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_tasks fk_294; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tasks
    ADD CONSTRAINT fk_294 FOREIGN KEY (seller_id, id, current_claim_id, claimed_runner_id, claim_attempt_id, claim_generation, claim_expires_at, claim_device_key_generation, claim_recovery_epoch) REFERENCES public.ai_claims(seller_id, task_id, id, runner_device_id, attempt_id, generation, expires_at, device_key_generation, recovery_epoch) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: ai_submissions fk_295; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_submissions
    ADD CONSTRAINT fk_295 FOREIGN KEY (seller_id, task_id, claim_id, runner_device_id) REFERENCES public.ai_claims(seller_id, task_id, id, runner_device_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_296; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_296 FOREIGN KEY (seller_id, attempt_id, job_id, lease_id, lease_generation, recovery_epoch, not_after) REFERENCES public.job_attempts(seller_id, id, job_id, lease_id, lease_generation, recovery_epoch, not_after) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: job_write_permits fk_297; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.job_write_permits
    ADD CONSTRAINT fk_297 FOREIGN KEY (seller_id, attempt_id, runner_device_id, device_key_generation) REFERENCES public.job_attempts(seller_id, id, runner_device_id, device_key_generation) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


--
-- Name: human_checks fk_298; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_checks
    ADD CONSTRAINT fk_298 FOREIGN KEY (seller_id, attempt_id, runner_device_id, device_key_generation) REFERENCES public.job_attempts(seller_id, id, runner_device_id, device_key_generation) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;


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
-- Name: asset_order_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.asset_order_items ENABLE ROW LEVEL SECURITY;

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
-- Name: file_assets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.file_assets ENABLE ROW LEVEL SECURITY;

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
-- Name: schedule_occurrences migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.schedule_occurrences TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: schedule_slots migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.schedule_slots TO sellerorder_owner USING (true) WITH CHECK (true);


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
-- Name: supplier_connections migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.supplier_connections TO sellerorder_owner USING (true) WITH CHECK (true);


--
-- Name: supplier_replies migration_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY migration_owner ON public.supplier_replies TO sellerorder_owner USING (true) WITH CHECK (true);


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
-- Name: schedule_occurrences; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.schedule_occurrences ENABLE ROW LEVEL SECURITY;

--
-- Name: schedule_slots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.schedule_slots ENABLE ROW LEVEL SECURITY;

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
-- Name: supplier_connections; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.supplier_connections ENABLE ROW LEVEL SECURITY;

--
-- Name: supplier_replies; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.supplier_replies ENABLE ROW LEVEL SECURITY;

--
-- Name: suppliers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;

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
-- Name: schedule_occurrences tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.schedule_occurrences TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: schedule_slots tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.schedule_slots TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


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
-- Name: supplier_connections tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.supplier_connections TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


--
-- Name: supplier_replies tenant_scope; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_scope ON public.supplier_replies TO sellerorder_app USING ((seller_id = public.so_seller_id())) WITH CHECK ((seller_id = public.so_seller_id()));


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
    ('20261213140000');
