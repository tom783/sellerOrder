-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 이번 transaction이 쓴 제외인지를 행의 xmin 계산이 아니라 DB가 적은 번호로 가른다. age()는 transaction에서 처음 부른 때의 번호로 굳어 어긋날 수 있었다. DB.md §34.3.
ALTER TABLE public.po_exclusions ADD COLUMN write_transaction_id xid8;

CREATE OR REPLACE FUNCTION public.so_template_exclusion_identity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 -- 넣거나 고친 transaction을 DB가 적는다. 앱이 적은 값은 받지 않는다. savepoint 안에서 써도 같은 번호다.
 IF TG_OP<>'DELETE' THEN NEW.write_transaction_id:=pg_current_xact_id(); END IF;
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
 (TG_OP='DELETE' OR (to_jsonb(NEW)-'override_by'-'override_at'-'updated_at'-'write_transaction_id') IS DISTINCT FROM (to_jsonb(OLD)-'override_by'-'override_at'-'updated_at'-'write_transaction_id')) THEN
  RAISE EXCEPTION '양식 제외 근거의 원 제외 사실 불변' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.so_unlink_exclusion_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; x xid8:=pg_current_xact_id(); run uuid; BEGIN
 IF TG_TABLE_NAME='state_events' THEN run:=NEW.fulfillment_id;
 ELSE SELECT l.fulfillment_id INTO run FROM public.po_lines l WHERE l.seller_id=s AND l.id=NEW.line_id;
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=run AND e.transaction_id=x AND e.actor_type='owner' AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36')) THEN RETURN NULL; END IF;
 END IF;
 -- 이번에 쓴 제외인지는 앱이 적는 시각이 아니라 DB가 적은 transaction 번호로 가른다. 이 열이 생기기 전의 행은 비어 있어 이번 것이 아니다.
 IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
   JOIN public.po_exclusions e ON e.seller_id=l.seller_id AND e.batch_id=l.batch_id AND e.order_item_id=l.order_item_id AND e.line_id=l.id
   WHERE l.seller_id=s AND l.fulfillment_id=run AND p.frozen_at IS NULL AND (e.reason<>'매칭 필요' OR e.override_by IS NOT NULL) AND e.write_transaction_id=x) THEN
  RAISE EXCEPTION '연결을 풀며 다시 쓴 제외의 사유는 매칭 필요' USING ERRCODE='23514',CONSTRAINT='po_exclusions_unlink_reason'; END IF;
 RETURN NULL;
END $$;

-- 검사를 먼저 당긴 뒤 다른 사유의 제외를 새로 넣는 길도 본다. 사건 trigger는 commit 때 이미 넣은 행까지 보므로 당기지 않은 저장의 결과는 그대로다.
CREATE CONSTRAINT TRIGGER unlink_exclusion_insert AFTER INSERT ON public.po_exclusions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.reason<>'매칭 필요' OR NEW.override_by IS NOT NULL) EXECUTE FUNCTION public.so_unlink_exclusion_guard();

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 쓰는 중인 저장이 새 함수와 옛 표를 섞어 보지 않게 표를 먼저 잠근다.
DROP TRIGGER unlink_exclusion_insert ON public.po_exclusions;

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

CREATE OR REPLACE FUNCTION public.so_unlink_exclusion_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; x xid8:=pg_current_xact_id(); run uuid; BEGIN
 IF TG_TABLE_NAME='state_events' THEN run:=NEW.fulfillment_id;
 ELSE SELECT l.fulfillment_id INTO run FROM public.po_lines l WHERE l.seller_id=s AND l.id=NEW.line_id;
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=run AND e.transaction_id=x AND e.actor_type='owner' AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36')) THEN RETURN NULL; END IF;
 END IF;
 -- 이번에 쓴 제외인지는 앱이 적는 시각이 아니라 행의 xmin으로 가른다. savepoint 안에서 쓴 행은 xmin이 하위 transaction이라 끝났는지로 본다.
 IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
   JOIN public.po_exclusions e ON e.seller_id=l.seller_id AND e.batch_id=l.batch_id AND e.order_item_id=l.order_item_id AND e.line_id=l.id
   WHERE l.seller_id=s AND l.fulfillment_id=run AND p.frozen_at IS NULL AND (e.reason<>'매칭 필요' OR e.override_by IS NOT NULL)
    AND age(e.xmin)<=0 AND pg_xact_status((x::text::bigint-age(e.xmin))::text::xid8)='in progress') THEN
  RAISE EXCEPTION '연결을 풀며 다시 쓴 제외의 사유는 매칭 필요' USING ERRCODE='23514',CONSTRAINT='po_exclusions_unlink_reason'; END IF;
 RETURN NULL;
END $$;

ALTER TABLE public.po_exclusions DROP COLUMN write_transaction_id;
