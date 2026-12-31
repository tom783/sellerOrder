-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 판매자가 되살린 주문도 필수 칸이 비면 같은 행을 고쳐 다시 뺀다. 되살린 사람과 시각은 비우는 순간 DB가 옮겨 적는다(BR-005의 감사 기록). DB.md §16.3.1.
ALTER TABLE public.po_exclusions ADD COLUMN last_override_by uuid, ADD COLUMN last_override_at timestamptz,
 ADD CONSTRAINT po_exclusions_last_override CHECK ((last_override_by IS NULL)=(last_override_at IS NULL));

CREATE OR REPLACE FUNCTION public.so_template_exclusion_identity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.reason='양식 필수 칸 비어 있음' AND NEW.override_by IS NOT NULL THEN RAISE EXCEPTION '필수 칸 누락을 강제 포함할 수 없음' USING ERRCODE='23514'; END IF;
  NEW.last_override_by:=NULL; NEW.last_override_at:=NULL;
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
 IF TG_OP='UPDATE' THEN
  -- 되살린 사람과 시각이 비거나 바뀌면 직전 값을 DB가 옮겨 적는다. 앱이 적은 값은 받지 않는다(DB.md §16.3.1).
  NEW.last_override_by:=OLD.last_override_by; NEW.last_override_at:=OLD.last_override_at;
  IF OLD.override_by IS NOT NULL AND (NEW.override_by,NEW.override_at) IS DISTINCT FROM (OLD.override_by,OLD.override_at) THEN
   NEW.last_override_by:=OLD.override_by; NEW.last_override_at:=OLD.override_at; END IF;
 END IF;
 -- 판매자가 되살려 둔 줄만 필수 칸 누락으로 다시 뺀다. 칸 근거와 예외는 새 제외처럼 이 transaction에 있어야 한다.
 IF TG_OP='UPDATE' AND NEW.reason='양식 필수 칸 비어 있음' AND OLD.override_by IS NOT NULL THEN
  NEW.template_transaction_id:=pg_current_xact_id();
 ELSIF TG_OP='UPDATE' AND (NEW.template_transaction_id IS DISTINCT FROM OLD.template_transaction_id OR (NEW.reason='양식 필수 칸 비어 있음' AND OLD.reason<>NEW.reason)) THEN
  RAISE EXCEPTION '양식 제외 최초 transaction/종류 변경 금지' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND NEW.line_id IS DISTINCT FROM OLD.line_id THEN RAISE EXCEPTION '제외한 줄 변경 금지' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.po_exclusion_template_columns WHERE seller_id=OLD.seller_id AND exclusion_id=OLD.id) AND
 (TG_OP='DELETE' OR (to_jsonb(NEW)-'override_by'-'override_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'override_by'-'override_at'-'updated_at')) THEN
  RAISE EXCEPTION '양식 제외 근거의 원 제외 사실 불변' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

CREATE OR REPLACE FUNCTION public.so_template_exclusion_identity() RETURNS trigger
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

ALTER TABLE public.po_exclusions DROP CONSTRAINT po_exclusions_last_override, DROP COLUMN last_override_at, DROP COLUMN last_override_by;
