-- migrate:up
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL ROLE sellerorder_owner;

-- R69: apply before opening public submissions. Historical choices cannot be inferred.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.intakes WHERE intake_method='form' OR order_form_id IS NOT NULL OR submission_receipt_id IS NOT NULL)
 OR EXISTS(SELECT 1 FROM public.command_receipts WHERE actor_type='public_form' AND operation_kind='submitPublicOrderForm') THEN
  RAISE EXCEPTION '공개 선택 사전점검: 기존 form 접수/receipt 출처 추정 이관 금지' USING ERRCODE='55000';
 END IF;
END $$;

ALTER TABLE public.order_form_lines
 ADD COLUMN selected_mapping_rule_id uuid,
 ADD COLUMN selected_mapping_revision bigint,
 ADD COLUMN selected_quantity_multiplier integer,
 ADD COLUMN selected_product_id uuid,
 ADD CONSTRAINT form_selection_snapshot_shape CHECK(
  (selected_mapping_rule_id IS NULL AND selected_mapping_revision IS NULL AND selected_quantity_multiplier IS NULL AND selected_product_id IS NULL)
  OR (selected_mapping_rule_id IS NOT NULL AND selected_mapping_revision IS NOT NULL AND selected_mapping_revision>0
   AND selected_quantity_multiplier IS NOT NULL AND selected_quantity_multiplier>0 AND selected_product_id IS NOT NULL)),
 ADD CONSTRAINT form_selection_mapping FOREIGN KEY(seller_id,selected_mapping_rule_id) REFERENCES public.mapping_rules(seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 ADD CONSTRAINT form_selection_product FOREIGN KEY(seller_id,selected_product_id) REFERENCES public.products(seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 ADD CONSTRAINT form_selection_source UNIQUE(seller_id,form_id,id,sale_option_id);
CREATE INDEX form_selection_mapping_fk ON public.order_form_lines(seller_id,selected_mapping_rule_id);
CREATE INDEX form_selection_product_fk ON public.order_form_lines(seller_id,selected_product_id);

ALTER TABLE public.command_receipts ADD COLUMN submission_transaction_id xid8;
ALTER TABLE public.intakes ADD COLUMN submission_transaction_id xid8,
 ADD CONSTRAINT intake_form_source UNIQUE(seller_id,id,order_form_id);
ALTER TABLE public.intake_lines
 ADD COLUMN order_form_id uuid,
 ADD COLUMN source_form_line_id uuid,
 ADD COLUMN form_display_price_krw bigint,
 ADD COLUMN submission_transaction_id xid8,
 ADD CONSTRAINT intake_form_line_shape CHECK(
  (order_form_id IS NULL AND source_form_line_id IS NULL AND form_display_price_krw IS NULL AND submission_transaction_id IS NULL)
  OR (order_form_id IS NOT NULL AND source_form_line_id IS NOT NULL AND sale_option_id IS NOT NULL
   AND quantity IS NOT NULL AND quantity>0 AND submission_transaction_id IS NOT NULL
   AND (form_display_price_krw IS NULL OR form_display_price_krw>=0))),
 ADD CONSTRAINT intake_form_parent FOREIGN KEY(seller_id,intake_id,order_form_id) REFERENCES public.intakes(seller_id,id,order_form_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 ADD CONSTRAINT intake_form_choice FOREIGN KEY(seller_id,order_form_id,source_form_line_id,sale_option_id) REFERENCES public.order_form_lines(seller_id,form_id,id,sale_option_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 ADD CONSTRAINT intake_form_choice_once UNIQUE(seller_id,intake_id,source_form_line_id);
CREATE INDEX intake_form_choice_fk ON public.intake_lines(seller_id,order_form_id,source_form_line_id,sale_option_id);

CREATE FUNCTION public.so_form_selection_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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
CREATE TRIGGER form_selection_source BEFORE INSERT OR UPDATE ON public.order_form_lines FOR EACH ROW EXECUTE FUNCTION public.so_form_selection_guard();

CREATE FUNCTION public.so_public_receipt_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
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
CREATE TRIGGER public_receipt_source BEFORE INSERT OR UPDATE OR DELETE ON public.command_receipts FOR EACH ROW EXECUTE FUNCTION public.so_public_receipt_guard();

CREATE FUNCTION public.so_public_intake_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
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
CREATE TRIGGER public_intake_source BEFORE INSERT OR UPDATE OR DELETE ON public.intakes FOR EACH ROW EXECUTE FUNCTION public.so_public_intake_guard();

CREATE FUNCTION public.so_public_line_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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
CREATE TRIGGER public_line_source BEFORE INSERT OR UPDATE OR DELETE ON public.intake_lines FOR EACH ROW EXECUTE FUNCTION public.so_public_line_guard();

CREATE FUNCTION public.so_public_submission_complete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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
CREATE CONSTRAINT TRIGGER public_receipt_complete AFTER INSERT OR UPDATE ON public.command_receipts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_public_submission_complete();
CREATE CONSTRAINT TRIGGER public_intake_complete AFTER INSERT OR UPDATE ON public.intakes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_public_submission_complete();
CREATE CONSTRAINT TRIGGER public_line_complete AFTER INSERT OR UPDATE ON public.intake_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_public_submission_complete();

REVOKE ALL ON FUNCTION public.so_form_selection_guard(),public.so_public_receipt_guard(),public.so_public_intake_guard(),public.so_public_line_guard(),public.so_public_submission_complete() FROM PUBLIC;

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION '공개 선택 원본 계약은 roll-forward만 허용' USING ERRCODE='55000'; END $$;
