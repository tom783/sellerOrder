-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-245: 상태를 바꾼 행마다 같은 transaction의 사건을 찾는 검사가 있는 색인을 타게 한다. 막고 받는 규칙은 그대로다. 표를 잠그지 않는다. 의미는 DB.md §27.11.
CREATE OR REPLACE FUNCTION public.so_state_event_required() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 직전 본문 그대로다.
CREATE OR REPLACE FUNCTION public.so_state_event_required() RETURNS trigger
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
