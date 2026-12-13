-- migrate:up

-- T277-24: 적용된 initial은 보존하고 같은 owner/ACL의 함수를 교체한다.
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 함수 생성 시 current_role의 기본 ACL만 적용된다. 전역 PUBLIC 기본값을 회수한다.
ALTER DEFAULT PRIVILEGES FOR ROLE sellerorder_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
-- public 스키마에 별도 가산된 PUBLIC grant도 회수한다. 다른 명시 grant는 보존한다.
ALTER DEFAULT PRIVILEGES FOR ROLE sellerorder_owner IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE OR REPLACE FUNCTION so_snapshot_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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

-- migrate:down

-- 판매자 검사 제거/일괄 PUBLIC grant는 보안 후퇴이며 적용 전 ACL을 복원하지 못한다.
-- 실패 시 dbmate transaction이 history까지 보존한다. 수정은 후속 migration으로 한다.
DO $$
BEGIN
  RAISE EXCEPTION '보안 migration의 down 금지: 후속 migration으로 수정' USING ERRCODE='55000';
END $$;
