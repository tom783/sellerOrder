-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- DB draft.6 §9.1: 일은 경과 시간, 연은 한국 달력이다.
CREATE FUNCTION so_retention_hours(t timestamptz,h integer) RETURNS timestamptz
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $$ SELECT t + h * interval '1 hour' $$;
CREATE FUNCTION so_retention_five_years(t timestamptz) RETURNS timestamptz
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
  SELECT ((t AT TIME ZONE 'Asia/Seoul') + interval '5 years') AT TIME ZONE 'Asia/Seoul'
$$;
CREATE FUNCTION so_retention_policy() RETURNS text LANGUAGE sql IMMUTABLE
SET search_path=pg_catalog AS $$ SELECT 'BR-009:2/DEC-035@0776dbd003daa893ecd7e5cfa9039e180c916485/DB:draft.6/20261213143000'::text $$;
GRANT EXECUTE ON FUNCTION so_retention_hours(timestamptz,integer),so_retention_five_years(timestamptz),so_retention_policy() TO sellerorder_app,sellerorder_cleanup;

ALTER TABLE intakes
  ADD COLUMN auto_discard_due_at timestamptz GENERATED ALWAYS AS (so_retention_hours(created_at,168)) STORED NOT NULL,
  ADD COLUMN discarded_at timestamptz,
  ADD COLUMN discard_event_id uuid,
  ADD COLUMN pii_purge_due_at timestamptz,
  ADD COLUMN pii_purged_at timestamptz,
  ADD COLUMN retention_base_at timestamptz,
  ADD COLUMN record_purge_due_at timestamptz,
  ADD COLUMN retention_policy_revision text NOT NULL DEFAULT so_retention_policy();
ALTER TABLE order_items
  ADD COLUMN retention_base_at timestamptz,
  ADD COLUMN record_purge_due_at timestamptz,
  ADD COLUMN retention_fixed_at timestamptz,
  ADD COLUMN retention_basis jsonb,
  ADD COLUMN retention_policy_revision text NOT NULL DEFAULT so_retention_policy();
ALTER TABLE file_assets ADD COLUMN retention_fixed_at timestamptz,
  ADD CONSTRAINT file_retention_fixed_clock CHECK(retention_fixed_at IS NULL OR (delete_due_at IS NOT NULL AND retention_fixed_at>=delete_due_at));

-- 기존 데이터에 최초 폐기 사건이 유일하게 존재해야 한다.
-- 상태/사건 검사는 backfill의 자동 분류가 아니라 실행 전 차단이다.
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM intakes i WHERE
    (i.state='폐기됨' AND (SELECT count(*) FROM state_events e WHERE e.seller_id=i.seller_id AND e.intake_id=i.id AND e.to_state='폐기됨' AND e.transition_id IN ('TRN-INT-05','TRN-INT-06'))<>1)
    OR (i.state<>'폐기됨' AND EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=i.seller_id AND e.intake_id=i.id AND e.to_state='폐기됨')))
  THEN RAISE EXCEPTION '보관 이관 차단: 폐기 상태/원 사건 누락·중복·모순' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM intakes i JOIN state_events e ON e.seller_id=i.seller_id AND e.intake_id=i.id AND e.to_state='폐기됨'
    WHERE i.registered_order_id IS NOT NULL OR e.policy_revision='' OR e.occurred_at<i.created_at OR e.aggregate_version IS DISTINCT FROM i.version
      OR (e.transition_id='TRN-INT-05' AND e.actor_type<>'owner')
      OR (e.transition_id='TRN-INT-06' AND (i.payment_due_at IS NULL OR e.occurred_at<=i.payment_due_at)))
  THEN RAISE EXCEPTION '보관 이관 차단: 폐기 사건/입금 기한 모순' USING ERRCODE='55000'; END IF;
END $$;
DO $$ DECLARE checkpoint uuid; ids uuid[]; BEGIN
  LOOP
    SELECT array_agg(id ORDER BY id) INTO ids FROM (SELECT id FROM intakes WHERE state='폐기됨' AND (checkpoint IS NULL OR id>checkpoint) ORDER BY id LIMIT 250) batch;
    EXIT WHEN ids IS NULL;
    UPDATE intakes i SET discarded_at=CASE WHEN e.transition_id='TRN-INT-06' THEN i.payment_due_at ELSE e.occurred_at END,discard_event_id=e.id
      FROM state_events e WHERE i.id=ANY(ids) AND e.seller_id=i.seller_id AND e.intake_id=i.id AND e.to_state='폐기됨';
    UPDATE intakes SET pii_purge_due_at=so_retention_hours(discarded_at,720),retention_base_at=so_retention_hours(discarded_at,720),
      record_purge_due_at=so_retention_five_years(so_retention_hours(discarded_at,720)) WHERE id=ANY(ids);
    checkpoint:=ids[array_length(ids,1)];
  END LOOP;
END $$;

SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
ALTER TABLE intakes ADD CONSTRAINT retention_discard_event FOREIGN KEY(seller_id,discard_event_id)
  REFERENCES state_events(seller_id,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE intakes ADD CONSTRAINT retention_intake_clock CHECK (
  retention_policy_revision=so_retention_policy()
  AND ((state='폐기됨' AND num_nonnulls(discarded_at,discard_event_id,pii_purge_due_at,retention_base_at,record_purge_due_at)=5
    AND pii_purge_due_at=so_retention_hours(discarded_at,720) AND retention_base_at=pii_purge_due_at
    AND record_purge_due_at=so_retention_five_years(retention_base_at) AND registered_order_id IS NULL)
  OR (state<>'폐기됨' AND num_nonnulls(discarded_at,discard_event_id)=0))
  AND (pii_purged_at IS NULL OR encrypted_original_text IS NULL));
ALTER TABLE order_items ADD CONSTRAINT retention_order_clock CHECK (
  retention_policy_revision=so_retention_policy() AND
  ((num_nonnulls(retention_base_at,record_purge_due_at,retention_basis)=0) OR
   (num_nonnulls(retention_base_at,record_purge_due_at,retention_basis)=3 AND record_purge_due_at=so_retention_five_years(retention_base_at)))
  AND (retention_fixed_at IS NULL OR (retention_base_at IS NOT NULL AND retention_fixed_at>=retention_base_at)));

CREATE TABLE asset_intakes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, asset_id uuid NOT NULL, intake_id uuid NOT NULL,
  UNIQUE(seller_id,id), UNIQUE(seller_id,asset_id,intake_id),
  FOREIGN KEY(seller_id,asset_id) REFERENCES file_assets(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,intake_id) REFERENCES intakes(seller_id,id) DEFERRABLE INITIALLY DEFERRED
);
INSERT INTO asset_intakes(seller_id,asset_id,intake_id)
SELECT seller_id,original_asset_id,id FROM intakes WHERE original_asset_id IS NOT NULL
UNION SELECT l.seller_id,b.original_asset_id,l.intake_id FROM intake_lines l JOIN intake_batches b ON b.seller_id=l.seller_id AND b.id=l.batch_id;
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
CREATE INDEX retention_asset_intake_reverse ON asset_intakes(seller_id,intake_id,asset_id);

-- 외부 삭제 결과는 DB 삭제 완료와 분리한다. 대상은 비민감 ID만 저장한다.
CREATE TABLE retention_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL REFERENCES sellers(id),
  target_kind text NOT NULL CHECK(target_kind IN ('intake','order_item','asset')),
  target_id uuid NOT NULL, stage text NOT NULL CHECK(stage IN ('pii_db','object','record_db')),
  basis_at timestamptz NOT NULL, due_at timestamptz NOT NULL,
  basis_event_key text NOT NULL,
  policy_revision text NOT NULL DEFAULT so_retention_policy() CHECK(policy_revision=so_retention_policy()),
  state text NOT NULL CHECK(state IN ('pending','failed','completed')),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0), error_code text CHECK(error_code ~ '^[A-Z0-9_]{1,64}$'),
  completed_at timestamptz, restore_reapplied_at timestamptz,
  UNIQUE(seller_id,id), UNIQUE(seller_id,target_kind,target_id,stage,basis_at,basis_event_key),
  CHECK((state='completed')=(completed_at IS NOT NULL)),
  CHECK(completed_at IS NULL OR completed_at>=due_at)
);
ALTER TABLE asset_intakes ENABLE ROW LEVEL SECURITY;
ALTER TABLE asset_intakes FORCE ROW LEVEL SECURITY;
CREATE POLICY asset_intakes_owner ON asset_intakes TO sellerorder_owner USING(true) WITH CHECK(true);
CREATE POLICY asset_intakes_app ON asset_intakes TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());
GRANT SELECT,INSERT ON asset_intakes TO sellerorder_app;
ALTER TABLE retention_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE retention_steps FORCE ROW LEVEL SECURITY;
CREATE POLICY retention_steps_owner ON retention_steps TO sellerorder_owner USING(true) WITH CHECK(true);
CREATE POLICY retention_steps_cleanup ON retention_steps TO sellerorder_cleanup USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id());
GRANT SELECT ON retention_steps TO sellerorder_cleanup;
GRANT SELECT(id,seller_id,state,seller_confirmed_at,payment_due_at,auto_discard_due_at,pii_purge_due_at,pii_purged_at,retention_base_at,record_purge_due_at,retention_policy_revision) ON intakes TO sellerorder_cleanup;
CREATE POLICY cleanup_intake_candidates ON intakes TO sellerorder_cleanup USING(seller_id=so_seller_id());
GRANT SELECT(id,seller_id,retention_base_at,record_purge_due_at,retention_policy_revision) ON order_items TO sellerorder_cleanup;
CREATE POLICY cleanup_order_candidates ON order_items TO sellerorder_cleanup USING(seller_id=so_seller_id());
CREATE INDEX q21_auto_discard ON intakes(auto_discard_due_at,id) WHERE state='확인필요' AND seller_confirmed_at IS NULL;
CREATE INDEX q21_seller_auto_discard ON intakes(seller_id,auto_discard_due_at,id) WHERE state='확인필요' AND seller_confirmed_at IS NULL;
CREATE INDEX q21_intake_pii ON intakes(seller_id,pii_purge_due_at,id) WHERE pii_purged_at IS NULL AND pii_purge_due_at IS NOT NULL;
CREATE INDEX q21_intake_record ON intakes(seller_id,record_purge_due_at,id) WHERE record_purge_due_at IS NOT NULL;
CREATE INDEX q21_order_record ON order_items(seller_id,record_purge_due_at,id) WHERE record_purge_due_at IS NOT NULL;
CREATE INDEX q21_steps ON retention_steps(seller_id,due_at,id) WHERE state<>'completed';

CREATE FUNCTION so_retention_context() RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=public.so_seller_id();
BEGIN
  IF s IS NULL OR NOT EXISTS(SELECT 1 FROM sellers WHERE id=s) THEN
    RAISE EXCEPTION '보관 정리 판매자 문맥 누락' USING ERRCODE='42501'; END IF;
  RETURN s;
END $$;

CREATE FUNCTION so_intake_discard_rule(p_state text,p_confirmed timestamptz,p_auto timestamptz,p_payment timestamptz,p_now timestamptz)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
SELECT CASE WHEN p_state='확인필요' AND p_confirmed IS NULL AND p_now>=p_auto THEN 'TRN-INT-10'
  WHEN p_state='결제대기' AND p_now>p_payment THEN 'TRN-INT-06' END
$$;

CREATE FUNCTION so_intake_retention_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,public,pg_temp AS $$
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
CREATE TRIGGER zz_intake_retention BEFORE INSERT OR UPDATE ON intakes FOR EACH ROW EXECUTE FUNCTION so_intake_retention_guard();

CREATE FUNCTION so_discard_evidence_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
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
CREATE CONSTRAINT TRIGGER intake_discard_evidence AFTER INSERT OR UPDATE ON intakes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_discard_evidence_guard();

CREATE OR REPLACE FUNCTION so_transition_rules() RETURNS TABLE(transition_id text,domain text,from_state text,to_state text,target_table text,state_column text,event_column text) LANGUAGE sql IMMUTABLE AS $$ VALUES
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

CREATE FUNCTION so_discard_intake(p_id uuid,p_mode text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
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
GRANT EXECUTE ON FUNCTION so_discard_intake(uuid,text) TO sellerorder_cleanup,sellerorder_app;

CREATE FUNCTION so_intake_order_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE i intakes;
BEGIN
  IF NEW.intake_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO i FROM intakes WHERE seller_id=NEW.seller_id AND id=NEW.intake_id FOR UPDATE;
  IF i.id IS NULL OR i.state='폐기됨' OR public.so_intake_discard_rule(i.state,i.seller_confirmed_at,i.auto_discard_due_at,i.payment_due_at,clock_timestamp()) IS NOT NULL THEN
    RAISE EXCEPTION '폐기/기한 도래 접수의 주문 생성 차단' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER intake_order_guard BEFORE INSERT OR UPDATE OF intake_id ON orders FOR EACH ROW EXECUTE FUNCTION so_intake_order_guard();
CREATE FUNCTION so_intake_order_evidence() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
  IF NEW.intake_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM intakes WHERE seller_id=NEW.seller_id AND id=NEW.intake_id AND state='등록됨' AND registered_order_id=NEW.id) THEN
    RAISE EXCEPTION '접수 등록/주문 원자 연결 필요' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER intake_order_evidence AFTER INSERT OR UPDATE ON orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_intake_order_evidence();

-- 탈퇴 시각을 요청/완료/withdrawn_at 중 임의로 선택하지 않는다(GAP-11).
CREATE FUNCTION so_purge_account() RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'GAP-11: 탈퇴 효력/재가입 귀속 확정 전 실행 차단' USING ERRCODE='55000'; END $$;
GRANT EXECUTE ON FUNCTION so_purge_account() TO sellerorder_cleanup;

CREATE FUNCTION so_refresh_order_retention(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE i order_items; r order_recipients; t timestamptz; basis jsonb;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=public.so_seller_id() AND id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '주문 보관 판매자 대상 없음' USING ERRCODE='42501'; END IF;
  SELECT * INTO r FROM order_recipients WHERE seller_id=i.seller_id AND order_item_id=i.id FOR UPDATE;
  IF r.masked_at IS NOT NULL AND i.retention_base_at IS NOT NULL THEN
    UPDATE order_items SET retention_fixed_at=coalesce(retention_fixed_at,r.masked_at) WHERE id=i.id;
    RETURN;
  END IF;
  IF EXISTS(SELECT 1 FROM claims WHERE seller_id=i.seller_id AND order_item_id=i.id AND closed_at IS NULL) THEN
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
          AND e.to_state IN ('취소완료','취소거부됨','고객철회됨','처리완료','거부완료') AND e.occurred_at=c.closed_at)
        FROM claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.id AND c.closed_at IS NOT NULL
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

-- 신규 claim/이행 writer와 가림·파기는 같은 상품주문 부모를 먼저 잠근다.
CREATE FUNCTION so_retention_parent_lock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF TG_OP='UPDATE' AND ROW(NEW.seller_id,NEW.order_item_id) IS DISTINCT FROM ROW(OLD.seller_id,OLD.order_item_id) THEN
    RAISE EXCEPTION '보관 대상 부모 변경 금지' USING ERRCODE='23514'; END IF;
  PERFORM 1 FROM order_items WHERE seller_id=NEW.seller_id AND id=NEW.order_item_id FOR UPDATE;
  RETURN NEW;
END $$;
CREATE FUNCTION so_retention_refresh_trigger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN RAISE EXCEPTION '보관 판매자 문맥 불일치' USING ERRCODE='42501'; END IF;
  PERFORM public.so_refresh_order_retention(NEW.order_item_id); RETURN NULL;
END $$;
CREATE TRIGGER aa_claim_retention_lock BEFORE INSERT OR UPDATE ON claims FOR EACH ROW EXECUTE FUNCTION so_retention_parent_lock();
CREATE TRIGGER aa_fulfillment_retention_lock BEFORE INSERT OR UPDATE ON fulfillment_runs FOR EACH ROW EXECUTE FUNCTION so_retention_parent_lock();
CREATE TRIGGER zz_claim_retention AFTER INSERT OR UPDATE ON claims FOR EACH ROW EXECUTE FUNCTION so_retention_refresh_trigger();
CREATE TRIGGER zz_fulfillment_retention AFTER INSERT OR UPDATE ON fulfillment_runs FOR EACH ROW EXECUTE FUNCTION so_retention_refresh_trigger();

CREATE FUNCTION so_retention_source_evidence() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
  IF TG_TABLE_NAME='fulfillment_runs' THEN
    IF (NEW.dispatched_confirmed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=NEW.seller_id AND fulfillment_id=NEW.id AND to_state='발송처리완료' AND occurred_at=NEW.dispatched_confirmed_at))
      OR (NEW.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=NEW.seller_id AND fulfillment_id=NEW.id AND to_state='이행중단' AND occurred_at=NEW.stopped_at))
      OR (NEW.dispatched_confirmed_at IS NOT NULL AND NEW.stopped_at IS NOT NULL) THEN
      RAISE EXCEPTION '이행 가림 시계의 원 사건 누락/모순' USING ERRCODE='23514'; END IF;
  ELSIF NEW.closed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=NEW.seller_id AND claim_id=NEW.id AND occurred_at=NEW.closed_at
    AND to_state IN ('취소완료','취소거부됨','고객철회됨','처리완료','거부완료')) THEN
    RAISE EXCEPTION '클레임 종결 시계의 원 사건 누락/모순' USING ERRCODE='23514'; END IF;
  PERFORM public.so_refresh_order_retention(NEW.order_item_id);
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER fulfillment_retention_evidence AFTER INSERT OR UPDATE ON fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_retention_source_evidence();
CREATE CONSTRAINT TRIGGER claim_retention_evidence AFTER INSERT OR UPDATE ON claims DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_retention_source_evidence();

-- 가림 완료는 민감 값 제거 경로만 쓴다. 일반 writer의 과거 시계 변경을 막는다.
CREATE FUNCTION so_recipient_retention_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE i order_items; expected timestamptz;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=NEW.seller_id AND id=NEW.order_item_id FOR UPDATE;
  expected:=i.retention_base_at;
  IF i.retention_fixed_at IS NOT NULL THEN
    IF EXISTS(SELECT 1 FROM claims WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id AND closed_at IS NULL) THEN expected:=NULL;
    ELSE
      SELECT public.so_retention_hours(max(at),720) INTO expected FROM (
        SELECT coalesce(dispatched_confirmed_at,stopped_at) at FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id
        UNION ALL SELECT closed_at FROM claims WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id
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

-- 원 사건을 검사한 뒤 안정 PK 순서로 backfill한다. 실행 시각으로 채우지 않는다.
DO $$ DECLARE x record; BEGIN
  IF EXISTS(SELECT 1 FROM fulfillment_runs f WHERE
    (f.dispatched_confirmed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.fulfillment_id=f.id AND e.seller_id=f.seller_id AND e.to_state='발송처리완료' AND e.occurred_at=f.dispatched_confirmed_at))
    OR (f.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.fulfillment_id=f.id AND e.seller_id=f.seller_id AND e.to_state='이행중단' AND e.occurred_at=f.stopped_at)))
  THEN RAISE EXCEPTION '보관 이관 차단: 이행 원 사건 누락/모순' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM claims c WHERE c.closed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.claim_id=c.id AND e.seller_id=c.seller_id AND e.occurred_at=c.closed_at
    AND e.to_state IN ('취소완료','취소거부됨','고객철회됨','처리완료','거부완료')))
  THEN RAISE EXCEPTION '보관 이관 차단: 클레임 종결 원 사건 누락/모순' USING ERRCODE='55000'; END IF;
  FOR x IN SELECT seller_id,id FROM order_items ORDER BY seller_id,id LOOP
    PERFORM set_config('app.seller_id',x.seller_id::text,true);
    PERFORM public.so_refresh_order_retention(x.id);
  END LOOP;
  IF EXISTS(SELECT 1 FROM order_recipients r JOIN order_items i ON i.id=r.order_item_id WHERE r.masked_at IS NOT NULL AND
    (r.mask_due_at IS NULL OR i.retention_base_at IS NULL OR r.mask_due_at<>i.retention_base_at)) THEN
    RAISE EXCEPTION '보관 이관 차단: 과거 가림 원 기한 누락/모순' USING ERRCODE='55000'; END IF;
END $$;
CREATE TRIGGER zz_recipient_retention BEFORE INSERT OR UPDATE ON order_recipients FOR EACH ROW EXECUTE FUNCTION so_recipient_retention_guard();

CREATE FUNCTION so_order_retention_write_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
  IF current_user<>'sellerorder_owner' AND
    ((TG_OP='INSERT' AND num_nonnulls(NEW.retention_base_at,NEW.record_purge_due_at,NEW.retention_basis,NEW.retention_fixed_at)>0)
    OR (TG_OP='UPDATE' AND ROW(NEW.retention_base_at,NEW.record_purge_due_at,NEW.retention_basis,NEW.retention_policy_revision,NEW.retention_fixed_at)
      IS DISTINCT FROM ROW(OLD.retention_base_at,OLD.record_purge_due_at,OLD.retention_basis,OLD.retention_policy_revision,OLD.retention_fixed_at))) THEN
    RAISE EXCEPTION '주문 보관 시계 직접 변경 금지' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER zz_order_retention_write BEFORE INSERT OR UPDATE ON order_items FOR EACH ROW EXECUTE FUNCTION so_order_retention_write_guard();
CREATE FUNCTION so_intake_line_retention_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
  PERFORM 1 FROM intakes WHERE seller_id=NEW.seller_id AND id=NEW.intake_id FOR UPDATE;
  IF NEW.encrypted_recipient IS NOT NULL AND EXISTS(SELECT 1 FROM intakes WHERE seller_id=NEW.seller_id AND id=NEW.intake_id AND pii_purged_at IS NOT NULL) THEN
    RAISE EXCEPTION '파기된 접수 PII 재기록 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER intake_line_retention BEFORE INSERT OR UPDATE ON intake_lines FOR EACH ROW EXECUTE FUNCTION so_intake_line_retention_guard();

CREATE FUNCTION so_asset_intake_membership() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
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
CREATE TRIGGER intake_asset_membership AFTER INSERT OR UPDATE OF original_asset_id ON intakes FOR EACH ROW EXECUTE FUNCTION so_asset_intake_membership();
CREATE TRIGGER intake_line_asset_membership AFTER INSERT OR UPDATE OF batch_id ON intake_lines FOR EACH ROW EXECUTE FUNCTION so_asset_intake_membership();

CREATE FUNCTION so_file_retention_write_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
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
CREATE TRIGGER file_retention_write BEFORE INSERT OR UPDATE ON file_assets FOR EACH ROW EXECUTE FUNCTION so_file_retention_write_guard();

CREATE FUNCTION so_asset_retention_due(p_id uuid) RETURNS timestamptz LANGUAGE sql STABLE
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT min(t) FROM (
    SELECT coalesce(i.pii_purge_due_at,(SELECT min(retention_base_at) FROM order_items oi WHERE oi.seller_id=i.seller_id AND oi.order_id=i.registered_order_id)) t
      FROM asset_intakes a JOIN intakes i ON i.seller_id=a.seller_id AND i.id=a.intake_id WHERE a.seller_id=public.so_seller_id() AND a.asset_id=p_id
    UNION ALL SELECT CASE WHEN r.id IS NULL THEN i.retention_base_at ELSE r.mask_due_at END FROM asset_order_items a JOIN order_items i ON i.seller_id=a.seller_id AND i.id=a.order_item_id
      LEFT JOIN order_recipients r ON r.seller_id=i.seller_id AND r.order_item_id=i.id WHERE a.seller_id=public.so_seller_id() AND a.asset_id=p_id
  ) x
$$;
GRANT EXECUTE ON FUNCTION so_asset_retention_due(uuid) TO sellerorder_app;
CREATE FUNCTION so_asset_has_targets(p_id uuid) RETURNS boolean LANGUAGE sql STABLE
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM asset_intakes WHERE seller_id=public.so_seller_id() AND asset_id=p_id)
    OR EXISTS(SELECT 1 FROM asset_order_items WHERE seller_id=public.so_seller_id() AND asset_id=p_id)
$$;
GRANT EXECUTE ON FUNCTION so_asset_has_targets(uuid) TO sellerorder_app;
CREATE POLICY expired_asset_access ON file_assets AS RESTRICTIVE FOR SELECT TO sellerorder_app
  USING(deleted_at IS NULL AND (CASE WHEN retention_fixed_at IS NOT NULL THEN delete_due_at
    WHEN so_asset_has_targets(id) THEN so_asset_retention_due(id) ELSE delete_due_at END IS NULL
    OR clock_timestamp()<CASE WHEN retention_fixed_at IS NOT NULL THEN delete_due_at
      WHEN so_asset_has_targets(id) THEN so_asset_retention_due(id) ELSE delete_due_at END));
CREATE FUNCTION so_asset_membership_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
  IF ROW(NEW.seller_id,NEW.asset_id,NEW.order_item_id) IS DISTINCT FROM ROW(OLD.seller_id,OLD.asset_id,OLD.order_item_id) THEN
    RAISE EXCEPTION 'PII 자산 최초 소속 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER asset_order_membership_immutable BEFORE UPDATE ON asset_order_items FOR EACH ROW EXECUTE FUNCTION so_asset_membership_immutable();
CREATE FUNCTION so_asset_membership_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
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
CREATE TRIGGER asset_intake_membership_guard BEFORE INSERT ON asset_intakes FOR EACH ROW EXECUTE FUNCTION so_asset_membership_guard();
CREATE TRIGGER asset_order_membership_guard BEFORE INSERT ON asset_order_items FOR EACH ROW EXECUTE FUNCTION so_asset_membership_guard();
CREATE FUNCTION so_prepare_asset_purge_primitive(p_id uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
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
CREATE FUNCTION so_prepare_asset_purge(p_id uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=public.so_retention_context();
BEGIN
  IF NOT EXISTS(SELECT 1 FROM file_assets WHERE seller_id=s AND id=p_id AND retention_fixed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'DB PII 처리와 파일 기한 고정 전 객체 단계 개방 차단' USING ERRCODE='55000'; END IF;
  RETURN public.so_prepare_asset_purge_primitive(p_id);
END $$;

-- 외부 객체의 모든 버전/미완료 업로드/임시본 삭제 확인은 실행자 책임이다.
-- 실패는 locator를 유지한다. NULL 처리만으로 완료를 만들어 내지 않는다.
CREATE FUNCTION so_finish_asset_purge(p_step uuid,p_error_code text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=public.so_retention_context(); r retention_steps;
BEGIN
  SELECT * INTO r FROM retention_steps WHERE seller_id=s AND id=p_step AND stage='object' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '판매자 객체 단계 없음' USING ERRCODE='42501'; END IF;
  IF r.state='completed' THEN RETURN; END IF;
  IF NOT EXISTS(SELECT 1 FROM file_assets WHERE seller_id=s AND id=r.target_id AND retention_fixed_at IS NOT NULL AND delete_due_at=r.basis_at) THEN
    RAISE EXCEPTION '객체 단계의 DB PII 완료 세대 불일치' USING ERRCODE='55000'; END IF;
  IF p_error_code IS NULL THEN
    UPDATE file_assets SET object_key=NULL,local_temp_ref=NULL,deleted_at=coalesce(deleted_at,clock_timestamp()),inspection_state='파기됨' WHERE seller_id=s AND id=r.target_id;
    UPDATE retention_steps SET state='completed',attempts=attempts+1,error_code=NULL,completed_at=clock_timestamp() WHERE id=r.id;
  ELSE
    UPDATE retention_steps SET state='failed',attempts=attempts+1,error_code=p_error_code WHERE id=r.id;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION so_prepare_asset_purge(uuid),so_finish_asset_purge(uuid,text) TO sellerorder_cleanup;
REVOKE UPDATE ON file_assets FROM sellerorder_cleanup;
REVOKE UPDATE(object_key,local_temp_ref,deleted_at,delete_due_at,updated_at) ON file_assets FROM sellerorder_cleanup;

CREATE FUNCTION so_purge_pii(p_kind text,p_id uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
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
        AND e.to_state IN ('취소완료','취소거부됨','고객철회됨','처리완료','거부완료') AND e.occurred_at=x.closed_at));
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
GRANT EXECUTE ON FUNCTION so_purge_pii(text,uuid) TO sellerorder_cleanup;
REVOKE UPDATE ON order_recipients FROM sellerorder_cleanup;
REVOKE UPDATE(encrypted_name,encrypted_phone,encrypted_address,encrypted_postcode,encrypted_memo,phone_kind,privacy_state,masked_at,mask_due_at,restore_reapplied_at,updated_at) ON order_recipients FROM sellerorder_cleanup;

SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
-- 순환 참조/자식 집합은 commit 시 검사한다. FK 자체와 tenant 키는 보존한다.
ALTER TABLE orders DROP CONSTRAINT fk_069;
ALTER TABLE orders ADD CONSTRAINT fk_069 FOREIGN KEY (seller_id,intake_id) REFERENCES intakes (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE order_items DROP CONSTRAINT fk_071;
ALTER TABLE order_items ADD CONSTRAINT fk_071 FOREIGN KEY (seller_id,order_id) REFERENCES orders (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE order_recipients DROP CONSTRAINT fk_078;
ALTER TABLE order_recipients ADD CONSTRAINT fk_078 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_080;
ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_080 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_082;
ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_082 FOREIGN KEY (seller_id,replacement_claim_id) REFERENCES claims (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_083;
ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_083 FOREIGN KEY (seller_id,prior_run_id) REFERENCES fulfillment_runs (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_084;
ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_084 FOREIGN KEY (seller_id,current_shipment_id) REFERENCES shipments (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE po_lines DROP CONSTRAINT fk_088;
ALTER TABLE po_lines ADD CONSTRAINT fk_088 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE po_lines DROP CONSTRAINT fk_089;
ALTER TABLE po_lines ADD CONSTRAINT fk_089 FOREIGN KEY (seller_id,fulfillment_id) REFERENCES fulfillment_runs (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE po_lines DROP CONSTRAINT fk_090;
ALTER TABLE po_lines ADD CONSTRAINT fk_090 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE po_assignments DROP CONSTRAINT fk_093;
ALTER TABLE po_assignments ADD CONSTRAINT fk_093 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE po_assignments DROP CONSTRAINT fk_094;
ALTER TABLE po_assignments ADD CONSTRAINT fk_094 FOREIGN KEY (seller_id,fulfillment_id) REFERENCES fulfillment_runs (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE po_assignments DROP CONSTRAINT fk_095;
ALTER TABLE po_assignments ADD CONSTRAINT fk_095 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE po_assignments DROP CONSTRAINT fk_096;
ALTER TABLE po_assignments ADD CONSTRAINT fk_096 FOREIGN KEY (seller_id,line_id) REFERENCES po_lines (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE po_exclusions DROP CONSTRAINT fk_098;
ALTER TABLE po_exclusions ADD CONSTRAINT fk_098 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE po_exclusions DROP CONSTRAINT fk_099;
ALTER TABLE po_exclusions ADD CONSTRAINT fk_099 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE shipments DROP CONSTRAINT fk_102;
ALTER TABLE shipments ADD CONSTRAINT fk_102 FOREIGN KEY (seller_id,fulfillment_id) REFERENCES fulfillment_runs (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE tracking_reservations DROP CONSTRAINT fk_105;
ALTER TABLE tracking_reservations ADD CONSTRAINT fk_105 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE tracking_reservations DROP CONSTRAINT fk_106;
ALTER TABLE tracking_reservations ADD CONSTRAINT fk_106 FOREIGN KEY (seller_id,shipment_id) REFERENCES shipments (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE claims DROP CONSTRAINT fk_108;
ALTER TABLE claims ADD CONSTRAINT fk_108 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE claims DROP CONSTRAINT fk_111;
ALTER TABLE claims ADD CONSTRAINT fk_111 FOREIGN KEY (seller_id,replacement_run_id) REFERENCES fulfillment_runs (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE supplier_replies DROP CONSTRAINT fk_113;
ALTER TABLE supplier_replies ADD CONSTRAINT fk_113 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE supplier_replies DROP CONSTRAINT fk_114;
ALTER TABLE supplier_replies ADD CONSTRAINT fk_114 FOREIGN KEY (seller_id,line_id) REFERENCES po_lines (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE supplier_replies DROP CONSTRAINT fk_115;
ALTER TABLE supplier_replies ADD CONSTRAINT fk_115 FOREIGN KEY (seller_id,claim_id) REFERENCES claims (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE supplier_replies DROP CONSTRAINT fk_116;
ALTER TABLE supplier_replies ADD CONSTRAINT fk_116 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE supplier_replies DROP CONSTRAINT fk_117;
ALTER TABLE supplier_replies ADD CONSTRAINT fk_117 FOREIGN KEY (seller_id,grant_id) REFERENCES portal_grants (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE supplier_replies DROP CONSTRAINT fk_118;
ALTER TABLE supplier_replies ADD CONSTRAINT fk_118 FOREIGN KEY (seller_id,receipt_id) REFERENCES command_receipts (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE supplier_replies DROP CONSTRAINT fk_120;
ALTER TABLE supplier_replies ADD CONSTRAINT fk_120 FOREIGN KEY (seller_id,shipment_id) REFERENCES shipments (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE supplier_replies DROP CONSTRAINT fk_121;
ALTER TABLE supplier_replies ADD CONSTRAINT fk_121 FOREIGN KEY (seller_id,photo_asset_id) REFERENCES file_assets (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE delivery_attempts DROP CONSTRAINT fk_123;
ALTER TABLE delivery_attempts ADD CONSTRAINT fk_123 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE delivery_attempts DROP CONSTRAINT fk_124;
ALTER TABLE delivery_attempts ADD CONSTRAINT fk_124 FOREIGN KEY (seller_id,claim_id) REFERENCES claims (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE delivery_attempts DROP CONSTRAINT fk_125;
ALTER TABLE delivery_attempts ADD CONSTRAINT fk_125 FOREIGN KEY (seller_id,share_attempt_id) REFERENCES share_attempts (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE portal_grants DROP CONSTRAINT fk_129;
ALTER TABLE portal_grants ADD CONSTRAINT fk_129 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE portal_grants DROP CONSTRAINT fk_130;
ALTER TABLE portal_grants ADD CONSTRAINT fk_130 FOREIGN KEY (seller_id,claim_id) REFERENCES claims (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE portal_grants DROP CONSTRAINT fk_131;
ALTER TABLE portal_grants ADD CONSTRAINT fk_131 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE intakes DROP CONSTRAINT fk_135;
ALTER TABLE intakes ADD CONSTRAINT fk_135 FOREIGN KEY (seller_id,submission_receipt_id) REFERENCES command_receipts (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE intakes DROP CONSTRAINT fk_136;
ALTER TABLE intakes ADD CONSTRAINT fk_136 FOREIGN KEY (seller_id,original_asset_id) REFERENCES file_assets (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE intakes DROP CONSTRAINT fk_137;
ALTER TABLE intakes ADD CONSTRAINT fk_137 FOREIGN KEY (seller_id,registered_order_id) REFERENCES orders (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE intake_lines DROP CONSTRAINT fk_139;
ALTER TABLE intake_lines ADD CONSTRAINT fk_139 FOREIGN KEY (seller_id,intake_id) REFERENCES intakes (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE intake_lines DROP CONSTRAINT fk_140;
ALTER TABLE intake_lines ADD CONSTRAINT fk_140 FOREIGN KEY (seller_id,batch_id) REFERENCES intake_batches (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE intake_batches DROP CONSTRAINT fk_143;
ALTER TABLE intake_batches ADD CONSTRAINT fk_143 FOREIGN KEY (seller_id,original_asset_id) REFERENCES file_assets (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE ai_tasks DROP CONSTRAINT fk_145;
ALTER TABLE ai_tasks ADD CONSTRAINT fk_145 FOREIGN KEY (seller_id,intake_id) REFERENCES intakes (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE ai_tasks DROP CONSTRAINT fk_147;
ALTER TABLE ai_tasks ADD CONSTRAINT fk_147 FOREIGN KEY (seller_id,current_claim_id) REFERENCES ai_claims (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE ai_claims DROP CONSTRAINT fk_151;
ALTER TABLE ai_claims ADD CONSTRAINT fk_151 FOREIGN KEY (seller_id,task_id) REFERENCES ai_tasks (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE ai_submissions DROP CONSTRAINT fk_154;
ALTER TABLE ai_submissions ADD CONSTRAINT fk_154 FOREIGN KEY (seller_id,task_id) REFERENCES ai_tasks (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE ai_submissions DROP CONSTRAINT fk_155;
ALTER TABLE ai_submissions ADD CONSTRAINT fk_155 FOREIGN KEY (seller_id,claim_id) REFERENCES ai_claims (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE exception_targets DROP CONSTRAINT fk_160;
ALTER TABLE exception_targets ADD CONSTRAINT fk_160 FOREIGN KEY (seller_id,exception_id) REFERENCES exceptions (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE exception_targets DROP CONSTRAINT fk_161;
ALTER TABLE exception_targets ADD CONSTRAINT fk_161 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_targets DROP CONSTRAINT fk_169;
ALTER TABLE job_targets ADD CONSTRAINT fk_169 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_targets DROP CONSTRAINT fk_170;
ALTER TABLE job_targets ADD CONSTRAINT fk_170 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_targets DROP CONSTRAINT fk_171;
ALTER TABLE job_targets ADD CONSTRAINT fk_171 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_targets DROP CONSTRAINT fk_172;
ALTER TABLE job_targets ADD CONSTRAINT fk_172 FOREIGN KEY (seller_id,claim_id) REFERENCES claims (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE account_leases DROP CONSTRAINT fk_176;
ALTER TABLE account_leases ADD CONSTRAINT fk_176 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_attempts DROP CONSTRAINT fk_178;
ALTER TABLE job_attempts ADD CONSTRAINT fk_178 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_attempts DROP CONSTRAINT fk_179;
ALTER TABLE job_attempts ADD CONSTRAINT fk_179 FOREIGN KEY (seller_id,lease_id) REFERENCES account_leases (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_attempt_events DROP CONSTRAINT fk_182;
ALTER TABLE job_attempt_events ADD CONSTRAINT fk_182 FOREIGN KEY (seller_id,attempt_id) REFERENCES job_attempts (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_attempt_events DROP CONSTRAINT fk_183;
ALTER TABLE job_attempt_events ADD CONSTRAINT fk_183 FOREIGN KEY (seller_id,masked_evidence_asset_id) REFERENCES file_assets (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE state_events DROP CONSTRAINT fk_189;
ALTER TABLE state_events ADD CONSTRAINT fk_189 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE state_events DROP CONSTRAINT fk_190;
ALTER TABLE state_events ADD CONSTRAINT fk_190 FOREIGN KEY (seller_id,fulfillment_id) REFERENCES fulfillment_runs (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE state_events DROP CONSTRAINT fk_191;
ALTER TABLE state_events ADD CONSTRAINT fk_191 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE state_events DROP CONSTRAINT fk_192;
ALTER TABLE state_events ADD CONSTRAINT fk_192 FOREIGN KEY (seller_id,claim_id) REFERENCES claims (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE state_events DROP CONSTRAINT fk_193;
ALTER TABLE state_events ADD CONSTRAINT fk_193 FOREIGN KEY (seller_id,exception_id) REFERENCES exceptions (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE state_events DROP CONSTRAINT fk_194;
ALTER TABLE state_events ADD CONSTRAINT fk_194 FOREIGN KEY (seller_id,intake_id) REFERENCES intakes (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE state_events DROP CONSTRAINT fk_196;
ALTER TABLE state_events ADD CONSTRAINT fk_196 FOREIGN KEY (seller_id,ai_task_id) REFERENCES ai_tasks (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE outbox_events DROP CONSTRAINT fk_201;
ALTER TABLE outbox_events ADD CONSTRAINT fk_201 FOREIGN KEY (seller_id,event_id) REFERENCES state_events (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE notifications DROP CONSTRAINT fk_203;
ALTER TABLE notifications ADD CONSTRAINT fk_203 FOREIGN KEY (seller_id,event_id) REFERENCES state_events (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE notifications DROP CONSTRAINT fk_206;
ALTER TABLE notifications ADD CONSTRAINT fk_206 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE notifications DROP CONSTRAINT fk_207;
ALTER TABLE notifications ADD CONSTRAINT fk_207 FOREIGN KEY (seller_id,exception_id) REFERENCES exceptions (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE notification_deliveries DROP CONSTRAINT fk_209;
ALTER TABLE notification_deliveries ADD CONSTRAINT fk_209 FOREIGN KEY (seller_id,notification_id) REFERENCES notifications (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE asset_order_items DROP CONSTRAINT fk_216;
ALTER TABLE asset_order_items ADD CONSTRAINT fk_216 FOREIGN KEY (seller_id,asset_id) REFERENCES file_assets (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE asset_order_items DROP CONSTRAINT fk_217;
ALTER TABLE asset_order_items ADD CONSTRAINT fk_217 FOREIGN KEY (seller_id,order_item_id) REFERENCES order_items (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_write_permits DROP CONSTRAINT fk_219;
ALTER TABLE job_write_permits ADD CONSTRAINT fk_219 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_write_permits DROP CONSTRAINT fk_220;
ALTER TABLE job_write_permits ADD CONSTRAINT fk_220 FOREIGN KEY (seller_id,attempt_id) REFERENCES job_attempts (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_write_permits DROP CONSTRAINT fk_221;
ALTER TABLE job_write_permits ADD CONSTRAINT fk_221 FOREIGN KEY (seller_id,lease_id) REFERENCES account_leases (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_write_permits DROP CONSTRAINT fk_223;
ALTER TABLE job_write_permits ADD CONSTRAINT fk_223 FOREIGN KEY (seller_id,receipt_id) REFERENCES command_receipts (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE runner_commands DROP CONSTRAINT fk_227;
ALTER TABLE runner_commands ADD CONSTRAINT fk_227 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE runner_commands DROP CONSTRAINT fk_228;
ALTER TABLE runner_commands ADD CONSTRAINT fk_228 FOREIGN KEY (seller_id,share_attempt_id) REFERENCES share_attempts (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE runner_commands DROP CONSTRAINT fk_229;
ALTER TABLE runner_commands ADD CONSTRAINT fk_229 FOREIGN KEY (seller_id,human_check_id) REFERENCES human_checks (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE runner_commands DROP CONSTRAINT fk_230;
ALTER TABLE runner_commands ADD CONSTRAINT fk_230 FOREIGN KEY (seller_id,issued_receipt_id) REFERENCES command_receipts (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE human_checks DROP CONSTRAINT fk_232;
ALTER TABLE human_checks ADD CONSTRAINT fk_232 FOREIGN KEY (seller_id,job_id) REFERENCES jobs (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE human_checks DROP CONSTRAINT fk_233;
ALTER TABLE human_checks ADD CONSTRAINT fk_233 FOREIGN KEY (seller_id,attempt_id) REFERENCES job_attempts (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE human_checks DROP CONSTRAINT fk_234;
ALTER TABLE human_checks ADD CONSTRAINT fk_234 FOREIGN KEY (seller_id,lease_id) REFERENCES account_leases (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE human_checks DROP CONSTRAINT fk_237;
ALTER TABLE human_checks ADD CONSTRAINT fk_237 FOREIGN KEY (seller_id,evidence_asset_id) REFERENCES file_assets (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE share_attempts DROP CONSTRAINT fk_239;
ALTER TABLE share_attempts ADD CONSTRAINT fk_239 FOREIGN KEY (seller_id,batch_id) REFERENCES purchase_orders (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE share_attempts DROP CONSTRAINT fk_240;
ALTER TABLE share_attempts ADD CONSTRAINT fk_240 FOREIGN KEY (seller_id,claim_id) REFERENCES claims (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE share_attempts DROP CONSTRAINT fk_242;
ALTER TABLE share_attempts ADD CONSTRAINT fk_242 FOREIGN KEY (seller_id,issued_receipt_id) REFERENCES command_receipts (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE share_attempts DROP CONSTRAINT fk_243;
ALTER TABLE share_attempts ADD CONSTRAINT fk_243 FOREIGN KEY (seller_id,file_asset_id) REFERENCES file_assets (seller_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE order_items DROP CONSTRAINT fk_275;
ALTER TABLE order_items ADD CONSTRAINT fk_275 FOREIGN KEY (seller_id,sales_source_id,order_id) REFERENCES orders (seller_id,sales_source_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_279;
ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_279 FOREIGN KEY (seller_id,id,current_shipment_id) REFERENCES shipments (seller_id,fulfillment_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE fulfillment_runs DROP CONSTRAINT fk_280;
ALTER TABLE fulfillment_runs ADD CONSTRAINT fk_280 FOREIGN KEY (seller_id,order_item_id,replacement_claim_id) REFERENCES claims (seller_id,order_item_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE po_lines DROP CONSTRAINT fk_281;
ALTER TABLE po_lines ADD CONSTRAINT fk_281 FOREIGN KEY (seller_id,supplier_id,batch_id) REFERENCES purchase_orders (seller_id,supplier_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE po_lines DROP CONSTRAINT fk_282;
ALTER TABLE po_lines ADD CONSTRAINT fk_282 FOREIGN KEY (seller_id,order_item_id,fulfillment_id) REFERENCES fulfillment_runs (seller_id,order_item_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE po_assignments DROP CONSTRAINT fk_283;
ALTER TABLE po_assignments ADD CONSTRAINT fk_283 FOREIGN KEY (seller_id,batch_id,order_item_id,line_id) REFERENCES po_lines (seller_id,batch_id,order_item_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE po_assignments DROP CONSTRAINT fk_284;
ALTER TABLE po_assignments ADD CONSTRAINT fk_284 FOREIGN KEY (seller_id,fulfillment_id,line_id) REFERENCES po_lines (seller_id,fulfillment_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE supplier_replies DROP CONSTRAINT fk_285;
ALTER TABLE supplier_replies ADD CONSTRAINT fk_285 FOREIGN KEY (seller_id,batch_id,order_item_id,line_id) REFERENCES po_lines (seller_id,batch_id,order_item_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE supplier_replies DROP CONSTRAINT fk_286;
ALTER TABLE supplier_replies ADD CONSTRAINT fk_286 FOREIGN KEY (seller_id,order_item_id,claim_id) REFERENCES claims (seller_id,order_item_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE portal_grants DROP CONSTRAINT fk_287;
ALTER TABLE portal_grants ADD CONSTRAINT fk_287 FOREIGN KEY (seller_id,supplier_id,batch_id) REFERENCES purchase_orders (seller_id,supplier_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE portal_grants DROP CONSTRAINT fk_288;
ALTER TABLE portal_grants ADD CONSTRAINT fk_288 FOREIGN KEY (seller_id,order_item_id,claim_id) REFERENCES claims (seller_id,order_item_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE claims DROP CONSTRAINT fk_290;
ALTER TABLE claims ADD CONSTRAINT fk_290 FOREIGN KEY (seller_id,order_item_id,replacement_run_id) REFERENCES fulfillment_runs (seller_id,order_item_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE tracking_reservations DROP CONSTRAINT fk_291;
ALTER TABLE tracking_reservations ADD CONSTRAINT fk_291 FOREIGN KEY (seller_id,shipment_id,tracking_number_key) REFERENCES shipments (seller_id,id,tracking_number_key) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE delivery_attempts DROP CONSTRAINT fk_292;
ALTER TABLE delivery_attempts ADD CONSTRAINT fk_292 FOREIGN KEY (seller_id,batch_id,share_attempt_id) REFERENCES share_attempts (seller_id,batch_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE delivery_attempts DROP CONSTRAINT fk_293;
ALTER TABLE delivery_attempts ADD CONSTRAINT fk_293 FOREIGN KEY (seller_id,claim_id,share_attempt_id) REFERENCES share_attempts (seller_id,claim_id,id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE ai_tasks DROP CONSTRAINT fk_294;
ALTER TABLE ai_tasks ADD CONSTRAINT fk_294 FOREIGN KEY (seller_id,id,current_claim_id,claimed_runner_id,claim_attempt_id,claim_generation,claim_expires_at,claim_device_key_generation,claim_recovery_epoch) REFERENCES ai_claims (seller_id,task_id,id,runner_device_id,attempt_id,generation,expires_at,device_key_generation,recovery_epoch) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE ai_submissions DROP CONSTRAINT fk_295;
ALTER TABLE ai_submissions ADD CONSTRAINT fk_295 FOREIGN KEY (seller_id,task_id,claim_id,runner_device_id) REFERENCES ai_claims (seller_id,task_id,id,runner_device_id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_write_permits DROP CONSTRAINT fk_296;
ALTER TABLE job_write_permits ADD CONSTRAINT fk_296 FOREIGN KEY (seller_id,attempt_id,job_id,lease_id,lease_generation,recovery_epoch,not_after) REFERENCES job_attempts (seller_id,id,job_id,lease_id,lease_generation,recovery_epoch,not_after) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_write_permits DROP CONSTRAINT fk_297;
ALTER TABLE job_write_permits ADD CONSTRAINT fk_297 FOREIGN KEY (seller_id,attempt_id,runner_device_id,device_key_generation) REFERENCES job_attempts (seller_id,id,runner_device_id,device_key_generation) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE human_checks DROP CONSTRAINT fk_298;
ALTER TABLE human_checks ADD CONSTRAINT fk_298 FOREIGN KEY (seller_id,attempt_id,runner_device_id,device_key_generation) REFERENCES job_attempts (seller_id,id,runner_device_id,device_key_generation) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- DB 소유자가 만든 이번 transaction의 정확한 삭제 집합만 불변 DELETE 예외다.
-- GUC, session_replication_role, trigger 비활성화, BYPASSRLS는 쓰지 않는다.
CREATE FUNCTION so_retention_delete_allowed(p_table text,p_id uuid) RETURNS boolean LANGUAGE plpgsql
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF current_user<>'sellerorder_owner' OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('pg_temp.so_retention_delete_scope')
    AND relowner='sellerorder_owner'::regrole) THEN RETURN false; END IF;
  RETURN EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope WHERE table_name=p_table AND id=p_id);
END $$;
CREATE OR REPLACE FUNCTION so_immutable_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND current_user='sellerorder_owner' AND public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION '불변 기록 수정/삭제 금지' USING ERRCODE='23514';
END $$;
CREATE OR REPLACE FUNCTION so_freeze_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE parent uuid; seller uuid; frozen boolean;
BEGIN
  IF TG_OP='DELETE' AND public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN OLD; END IF;
  IF TG_OP='DELETE' THEN parent:=OLD.batch_id; seller:=OLD.seller_id; ELSE parent:=NEW.batch_id; seller:=NEW.seller_id; END IF;
  SELECT frozen_at IS NOT NULL INTO frozen FROM purchase_orders WHERE seller_id=seller AND id=parent FOR SHARE;
  IF frozen AND (TG_OP<>'UPDATE' OR (to_jsonb(NEW)-'ended_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'ended_at'-'updated_at')) THEN
    RAISE EXCEPTION '전송 확정 차수의 포함 목록 수정 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;

-- FK는 모두 DEFERRABLE RESTRICT로 유지하고 한 transaction에서 순환 집합을 제거한다.
-- 새 FK도 catalog 폐쇄 집합에 포함된다. 부모 확대는 아래 명시된 업무 경계만 허용한다.
CREATE FUNCTION so_purge_record_primitive(p_kind text,p_id uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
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
    OR EXISTS(SELECT 1 FROM claims c JOIN pg_temp.so_retention_delete_scope x ON x.table_name='claims' AND x.id=c.id WHERE c.closed_at IS NULL)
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
END $$;
-- R35 / T277-27: primitive는 owner 전용이며 앱·cleanup에 실행 권한을 주지 않는다.
-- 증거 종료 계약의 승인/소비 revision 검수 전에는 공개 실행이 반드시 실패한다.
CREATE FUNCTION so_purge_record(p_kind text,p_id uuid) RETURNS integer LANGUAGE plpgsql
SET search_path=pg_catalog AS $$ BEGIN
  RAISE EXCEPTION 'T277-27: 파기 증거 종료 계약 확정 전 전체 기록 파기 개방 차단' USING ERRCODE='55000';
END $$;
GRANT EXECUTE ON FUNCTION so_purge_record(text,uuid) TO sellerorder_cleanup;

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION '보관 migration의 down 금지: 후속 migration과 재파기 절차 필요' USING ERRCODE='55000'; END $$;
