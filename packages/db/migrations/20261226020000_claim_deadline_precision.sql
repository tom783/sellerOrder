-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-259: 클레임 처리 기한이 날짜만 온 값인지(DB.md §30.6). NULL은 모름이고 이미 있는 행은 모두 그렇다. 값으로 짐작해 채우지 않는다.
-- 날짜만이면 그날 KST 23:59:59.999, 시각까지 왔으면 초 아래가 0이다(§27.8과 같은 관례). 무한대는 isfinite로 거부한다.
-- 끝의 IS TRUE는 기한이 없는데 값만 있는 모순을 거부한다. 기존 행은 다음 파일이 훑는다.
ALTER TABLE public.claims ADD COLUMN deadline_date_only boolean,
 ADD CONSTRAINT claim_deadline_precision CHECK(deadline_date_only IS NULL OR (isfinite(deadline_at) AND CASE WHEN deadline_date_only
  THEN (deadline_at AT TIME ZONE 'Asia/Seoul')::time='23:59:59.999'
  ELSE date_trunc('second',deadline_at AT TIME ZONE 'Asia/Seoul')=deadline_at AT TIME ZONE 'Asia/Seoul' END) IS TRUE) NOT VALID;

-- 모름이던 값이 정해지면 화면의 기한이 달라진다. 기한과 함께 판을 올린다.
DROP TRIGGER z_mutation_propagate ON public.claims;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.claims FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('order_item_id,external_status_raw,cancel_state,return_state,closed_at,deadline_at,deadline_date_only,replacement_run_id,supplier_reply_due_at');

-- 빠진 주문의 판정이 "클레임을 처음 저장한 날"을 쓴다(DB.md §30.5). 앱이 이 시각을 정하거나 바꾸지 못하게 한다.
CREATE FUNCTION public.so_claim_created_at_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $$ BEGIN
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION '클레임을 처음 저장한 시각 변경 금지' USING ERRCODE='23514'; END IF;
 IF current_user='sellerorder_app' THEN NEW.created_at:=clock_timestamp(); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.so_claim_created_at_guard() FROM PUBLIC;
CREATE TRIGGER claim_created_at_insert BEFORE INSERT ON public.claims FOR EACH ROW EXECUTE FUNCTION public.so_claim_created_at_guard();
CREATE TRIGGER claim_created_at_update BEFORE UPDATE ON public.claims FOR EACH ROW WHEN (OLD.created_at IS DISTINCT FROM NEW.created_at) EXECUTE FUNCTION public.so_claim_created_at_guard();

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 날짜만인지의 값이 사라진다. 다시 올려도 모름이다(DB.md §30.8).
DROP TRIGGER claim_created_at_update ON public.claims;
DROP TRIGGER claim_created_at_insert ON public.claims;
DROP FUNCTION public.so_claim_created_at_guard();
DROP TRIGGER z_mutation_propagate ON public.claims;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.claims FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('order_item_id,external_status_raw,cancel_state,return_state,closed_at,deadline_at,replacement_run_id,supplier_reply_due_at');
ALTER TABLE public.claims DROP CONSTRAINT claim_deadline_precision,DROP COLUMN deadline_date_only;
