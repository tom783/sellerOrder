-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 홈을 저장하는 transaction은 read_snapshots에 먼저 넣고 read_snapshot_tasks에 넣는다. 아래는 할 일 표를 먼저 고치므로, 같은 순서로 먼저 잡지 않으면 서로 기다린다(40P01).
LOCK TABLE public.read_snapshots, public.read_snapshot_tasks IN ACCESS EXCLUSIVE MODE;

-- T277-259: 새 홈 조회(API.md §21)의 값을 한 snapshot에 고정한다. 열마다의 뜻과 NULL의 뜻은 DB.md §30.
-- 모두 NULL을 허용한다. 이 열을 모르는 서버의 INSERT는 facts_version이 NULL이고 전과 같이 저장된다.
-- 값의 목록, NULL의 짝, 형식만 막는다. 배지와 기한과 급함의 조합은 서버가 지킨다.
ALTER TABLE public.read_snapshot_tasks
 ADD COLUMN facts_version smallint CONSTRAINT read_snapshot_tasks_facts_version_check CHECK(facts_version=1),
 ADD COLUMN badge_kind text CONSTRAINT read_snapshot_tasks_badge_kind_check CHECK(badge_kind IN ('out_of_stock','cancel_block','cancel_check','return_check','exchange_check','connection_required','connection_check','missing_supplier','missing_order_time','missing_item_name','missing_sku','supply_connection_removed','supply_product_changed','low_stock','stock_discrepancy','stock_check','tracking_check','tracking_input','tracking_apply_check','order_sheet_blank','supplier_no_response')),
 ADD COLUMN deadline_kind text CONSTRAINT read_snapshot_tasks_deadline_kind_check CHECK(deadline_kind IN ('shipping','dispatch_schedule','cancel_claim','return_claim','exchange_claim')),
 ADD COLUMN due_date_only boolean,
 ADD COLUMN missing_fields text[],
 ADD COLUMN ordered_at timestamptz,
 ADD COLUMN claim_type text CONSTRAINT read_snapshot_tasks_claim_type_check CHECK(claim_type IN ('cancel','return','exchange')),
 ADD COLUMN claim_state text,
 ADD COLUMN claim_shipped boolean,
 ADD COLUMN supplier_answer_state text CONSTRAINT read_snapshot_tasks_supplier_answer_state_check CHECK(supplier_answer_state IN ('before_order','self_ship','needs_delivery','waiting','answered','not_asked')),
 ADD COLUMN supplier_answer_result text CONSTRAINT read_snapshot_tasks_supplier_answer_result_check CHECK(supplier_answer_result IN ('out_of_stock','stopped','already_shipped')),
 ADD COLUMN supplier_answered_at timestamptz,
 ADD COLUMN detail_supplier_id uuid,
 ADD COLUMN waiting_order_count bigint CONSTRAINT read_snapshot_tasks_waiting_order_count_check CHECK(waiting_order_count BETWEEN 0 AND 9007199254740991),
 ADD COLUMN earliest_shipping_due_at timestamptz,
 ADD COLUMN last_collected_at timestamptz,
 ADD COLUMN claim_task text CONSTRAINT read_snapshot_tasks_claim_task_check CHECK(claim_task IN ('cancel_before_shipping','cancel_while_sending','already_shipped','canceled_shipment','claim_check','collection_notice','collection_delayed','marketplace_processing')),
 ADD COLUMN claim_id uuid,
 ADD COLUMN marketplace_dispatched boolean,
 ADD COLUMN replacement_state text CONSTRAINT read_snapshot_tasks_replacement_state_check CHECK(replacement_state IN ('none','stopped','shipped')),
 ADD COLUMN connection_check_reason text CONSTRAINT read_snapshot_tasks_connection_check_reason_check CHECK(connection_check_reason IN ('renamed','first_seen','sales_stopped','product_removed')),
 ADD COLUMN shipment_id uuid,
 ADD COLUMN order_revision bigint,
 ADD COLUMN stock_causes text[],
 ADD CONSTRAINT read_snapshot_task_facts_known CHECK(facts_version IS NOT NULL OR num_nonnulls(badge_kind,deadline_kind,due_date_only,missing_fields,ordered_at,claim_type,claim_state,claim_shipped,
  supplier_answer_state,supplier_answer_result,supplier_answered_at,detail_supplier_id,waiting_order_count,earliest_shipping_due_at,last_collected_at,
  claim_task,claim_id,marketplace_dispatched,replacement_state,connection_check_reason,shipment_id,order_revision,stock_causes)=0),
 -- 종류나 날짜만인지는 기한이 있을 때만 있다. 날짜만이면 KST 23:59:59.999이고 아니면 그 값이 아니다.
 ADD CONSTRAINT read_snapshot_task_deadline CHECK((num_nonnulls(deadline_kind,due_date_only)=0 OR (isfinite(due_at)
  AND (due_date_only IS NULL OR due_date_only=((due_at AT TIME ZONE 'Asia/Seoul')::time='23:59:59.999')))) IS TRUE),
 -- 정해진 순서로 한 번씩만 넣는다. 빈 배열과 모르는 이름도 거부한다.
 ADD CONSTRAINT read_snapshot_task_missing_fields CHECK((missing_fields IS NULL OR (cardinality(missing_fields)>0 AND missing_fields=array_remove(ARRAY[
  CASE WHEN 'supplier'=ANY(missing_fields) THEN 'supplier' END,CASE WHEN 'order_time'=ANY(missing_fields) THEN 'order_time' END,
  CASE WHEN 'item_name'=ANY(missing_fields) THEN 'item_name' END,CASE WHEN 'sku'=ANY(missing_fields) THEN 'sku' END],NULL))) IS TRUE),
 ADD CONSTRAINT read_snapshot_task_ordered CHECK((ordered_at IS NULL OR (isfinite(ordered_at) AND target_kind='order_item')) IS TRUE),
 ADD CONSTRAINT read_snapshot_task_claim CHECK((num_nonnulls(claim_state,claim_shipped)=0 OR (claim_type IS NOT NULL AND (claim_state IS NULL OR claim_state=ANY(CASE claim_type
  WHEN 'cancel' THEN ARRAY['감지됨','판매자전달대기','출고확인중','판매자확인필요','판매처처리가능','출고됨','취소완료','취소거부됨','고객철회됨','출고후취소확인']
  ELSE ARRAY['접수감지','판매자회수안내대기','회수진행','검수대기','판매처처리대기','재발송대기','처리완료','거부완료','고객철회됨'] END)))) IS TRUE),
 -- 대상이 클레임이면 target_id가 그 클레임이다. 같은 값을 두 자리에 두지 않는다.
 ADD CONSTRAINT read_snapshot_task_claim_id CHECK(claim_id IS NULL OR (target_kind='order_item' AND claim_type IS NOT NULL)),
 ADD CONSTRAINT read_snapshot_task_claim_task CHECK((claim_task IS NULL OR claim_type IS NOT NULL) AND (marketplace_dispatched IS NULL OR claim_task IS NOT DISTINCT FROM 'already_shipped')
  AND (replacement_state IS NULL OR (claim_task IS NOT DISTINCT FROM 'claim_check' AND claim_type IS NOT DISTINCT FROM 'exchange'))),
 ADD CONSTRAINT read_snapshot_task_connection_check CHECK(connection_check_reason IS NULL OR badge_kind IS NOT DISTINCT FROM 'connection_check'),
 -- 송장과 주문의 판은 같은 때의 값이다. 하나만 있으면 낡은 화면의 저장을 거절하지 못한다. 어느 주문의 송장인지는 아래 so_read_snapshot_task_facts가 본다.
 ADD CONSTRAINT read_snapshot_task_shipment CHECK(num_nonnulls(shipment_id,order_revision) IN (0,2)),
 ADD CONSTRAINT read_snapshot_task_answer CHECK((num_nonnulls(supplier_answer_result,supplier_answered_at)=0 OR (supplier_answer_state='answered'
  AND (supplier_answered_at IS NULL OR isfinite(supplier_answered_at)))) IS TRUE),
 -- 기한은 판매처 발송 기한이다. order_items.dispatch_due_at과 같은 형식만 받는다(§27.8).
 ADD CONSTRAINT read_snapshot_task_waiting CHECK((earliest_shipping_due_at IS NULL OR (waiting_order_count>0 AND isfinite(earliest_shipping_due_at)
  AND (date_trunc('second',earliest_shipping_due_at AT TIME ZONE 'Asia/Seoul')=earliest_shipping_due_at AT TIME ZONE 'Asia/Seoul'
   OR (earliest_shipping_due_at AT TIME ZONE 'Asia/Seoul')::time='23:59:59.999'))) IS TRUE),
 -- 재고 품절의 원인. 정해진 순서로 한 번씩만 넣는다. 거래처가 든 품절만 급하고 기한이 있다(BR-014). 원인을 모르면 둘 다 거부한다.
 ADD CONSTRAINT read_snapshot_task_stock CHECK(((stock_causes IS NULL OR (action_key='inventory_out_of_stock' AND (stock_causes=ARRAY['own'] OR stock_causes=ARRAY['trading_partner'] OR stock_causes=ARRAY['own','trading_partner'])))
  AND (action_key<>'inventory_out_of_stock' OR (NOT urgent AND due_at IS NULL) OR 'trading_partner'=ANY(stock_causes))) IS TRUE),
 ADD CONSTRAINT read_snapshot_task_collected CHECK(isfinite(last_collected_at)),
 -- 보존 파기 함수는 한 transaction에서 부모를 먼저 지울 수 있다. 그때만 미룰 수 있게 둔다.
 ADD CONSTRAINT read_snapshot_task_detail_supplier FOREIGN KEY(seller_id,detail_supplier_id) REFERENCES public.suppliers(seller_id,id) DEFERRABLE,
 ADD CONSTRAINT read_snapshot_task_claim_fk FOREIGN KEY(seller_id,claim_id) REFERENCES public.claims(seller_id,id) DEFERRABLE,
 ADD CONSTRAINT read_snapshot_task_shipment_fk FOREIGN KEY(seller_id,shipment_id) REFERENCES public.shipments(seller_id,id) DEFERRABLE,
 DROP CONSTRAINT read_snapshot_tasks_relation_check,
 ADD CONSTRAINT read_snapshot_tasks_relation_check CHECK(relation IN ('product','unlinked_sale','unlinked_claim','unrelated')),
 ADD CONSTRAINT read_snapshot_task_unlinked_claim CHECK((relation<>'unlinked_claim' OR (target_kind='claim' AND category='클레임' AND claim_type IS NOT NULL)) IS TRUE),
 DROP CONSTRAINT read_snapshot_tasks_frozen_names,
 ADD CONSTRAINT read_snapshot_tasks_frozen_names CHECK(CASE target_kind
  WHEN 'mapping_group' THEN num_nonnulls(listing_source_id,listing_product_name,option_name) IN (0,3) AND (listing_source_id IS NOT NULL OR listing_external_product_id IS NULL)
  WHEN 'sale_option' THEN option_name IS NOT NULL AND num_nonnulls(listing_source_id,listing_external_product_id,listing_product_name)=0
  ELSE CASE relation WHEN 'unlinked_claim' THEN num_nonnulls(listing_source_id,listing_product_name,option_name)=3
   ELSE num_nonnulls(listing_source_id,listing_external_product_id,listing_product_name,option_name)=0 END END);

-- 상품주문의 연결 여부와 판매처 원문. 연결되지 않은 클레임과 빠진 주문이 같은 값을 쓴다.
-- product_ids는 판매 줄의 지금 연결이 가리키는 상품이다. 판매 줄이 없는 직접 주문은 주문의 옵션으로 안다.
-- own_product_id는 주문에 적힌 옵션의 상품이다. 연결을 바꾸거나 끊어도 끝난 주문과 이미 나갔을 수 있는 주문의 옵션은 그대로라(DB.md §27.6.1) 둘이 다를 수 있다.
-- 줄마다 부르므로 계획을 다시 쓰는 plpgsql로 둔다. SQL 함수는 부를 때마다 계획을 새로 세운다.
CREATE FUNCTION public.so_read_order_listing(p_seller uuid,p_item uuid,OUT product_ids uuid[],OUT own_product_id uuid,OUT source_id uuid,OUT external_product_id text,OUT product_name text,OUT option_name text)
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','public','pg_temp' AS $$ DECLARE listing uuid; own uuid; BEGIN
 SELECT i.listing_id,i.sale_option_id,i.sales_source_id,l.external_product_id,coalesce(l.product_name_raw,i.name_snapshot),coalesce(l.option_text_raw,i.option_snapshot)
  INTO listing,own,source_id,external_product_id,product_name,option_name
  FROM public.order_items i LEFT JOIN public.sales_listings l ON l.seller_id=i.seller_id AND l.id=i.listing_id WHERE i.seller_id=p_seller AND i.id=p_item;
 IF own IS NOT NULL THEN SELECT o.product_id INTO own_product_id FROM public.sale_options o WHERE o.seller_id=p_seller AND o.id=own; END IF;
 IF listing IS NULL THEN product_ids:=array_remove(ARRAY[own_product_id],NULL);
 ELSE product_ids:=ARRAY(SELECT o.product_id FROM public.mapping_rules r JOIN public.sale_options o ON o.seller_id=r.seller_id AND o.id=r.sale_option_id WHERE r.seller_id=p_seller AND r.listing_id=listing AND r.retired_at IS NULL); END IF;
END $$;
REVOKE ALL ON FUNCTION public.so_read_order_listing(uuid,uuid) FROM PUBLIC;

-- 클레임과 송장을 가리키는 새 값을 원천과 견주고 연결되지 않은 클레임의 이름을 채운다. so_read_snapshot_guard를 고치지 않으려고 따로 둔다.
-- 홈 snapshot은 REPEATABLE READ에서만 만들어지므로(so_read_snapshot_guard) 서버가 읽은 값과 같은 때의 값을 본다.
CREATE FUNCTION public.so_read_snapshot_task_facts() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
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
REVOKE ALL ON FUNCTION public.so_read_snapshot_task_facts() FROM PUBLIC;
-- 이름순으로 read_snapshot_guard 뒤에 돈다. 클레임도 송장도 없는 할 일에는 돌지 않는다.
CREATE TRIGGER read_snapshot_task_facts BEFORE INSERT ON public.read_snapshot_tasks FOR EACH ROW WHEN (NEW.facts_version IS NOT NULL AND (NEW.target_kind='claim' OR NEW.claim_id IS NOT NULL OR NEW.shipment_id IS NOT NULL)) EXECUTE FUNCTION public.so_read_snapshot_task_facts();

-- 이번 발주에서 빠진 주문. NULL은 확인하지 못함, 0은 확인된 0건이다. 상품주문마다 한 행이고 까닭은 하나다.
ALTER TABLE public.read_snapshots ADD COLUMN excluded_order_count bigint,
 ADD CONSTRAINT read_snapshots_excluded_order_count CHECK((excluded_order_count IS NULL OR (kind='home' AND excluded_order_count BETWEEN 0 AND 9007199254740991)) IS TRUE);
CREATE TABLE public.read_snapshot_excluded_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, snapshot_id uuid NOT NULL, order_item_id uuid NOT NULL,
 reason text NOT NULL CHECK(reason IN ('marketplace_canceled','marketplace_shipped','cancel_requested','exchange_check','mapping_required','missing_supplier','supply_connection_removed','supply_product_changed','supply_out_of_stock','template_required_empty','recheck_failed')),
 batch_id uuid, scheduled_at timestamptz, ended_confirmed_at timestamptz, product_id uuid,
 listing_source_id uuid, listing_external_product_id text, listing_product_name text, option_name text,
 missing_columns text[], task_state text NOT NULL CHECK(task_state IN ('available','none','uncollected')), task_id uuid,
 CONSTRAINT read_snapshot_excluded_once UNIQUE(seller_id,snapshot_id,order_item_id),
 CONSTRAINT read_snapshot_excluded_batch CHECK(num_nonnulls(batch_id,scheduled_at) IN (0,2)),
 CONSTRAINT read_snapshot_excluded_ended CHECK((ended_confirmed_at IS NOT NULL)=(reason IN ('marketplace_canceled','marketplace_shipped')) AND (ended_confirmed_at IS NULL OR task_state='none')),
 CONSTRAINT read_snapshot_excluded_product CHECK(product_id IS NOT NULL OR reason NOT IN ('missing_supplier','supply_connection_removed','supply_product_changed','supply_out_of_stock','template_required_empty')),
 CONSTRAINT read_snapshot_excluded_names CHECK(CASE WHEN product_id IS NULL THEN num_nonnulls(listing_source_id,listing_product_name,option_name)=3 ELSE num_nonnulls(listing_source_id,listing_external_product_id,listing_product_name,option_name)=0 END),
 CONSTRAINT read_snapshot_excluded_columns CHECK((missing_columns IS NOT NULL)=(reason='template_required_empty')),
 CONSTRAINT read_snapshot_excluded_task CHECK((task_id IS NOT NULL)=(task_state='available')),
 FOREIGN KEY(seller_id,snapshot_id) REFERENCES public.read_snapshots(seller_id,id) ON DELETE CASCADE,
 CONSTRAINT read_snapshot_excluded_order_fk FOREIGN KEY(seller_id,order_item_id) REFERENCES public.order_items(seller_id,id) DEFERRABLE,
 CONSTRAINT read_snapshot_excluded_batch_fk FOREIGN KEY(seller_id,batch_id) REFERENCES public.purchase_orders(seller_id,id) DEFERRABLE,
 CONSTRAINT read_snapshot_excluded_product_fk FOREIGN KEY(seller_id,snapshot_id,product_id) REFERENCES public.read_snapshot_products(seller_id,snapshot_id,product_id) DEFERRABLE,
 CONSTRAINT read_snapshot_excluded_task_fk FOREIGN KEY(seller_id,snapshot_id,task_id) REFERENCES public.read_snapshot_tasks(seller_id,snapshot_id,id) DEFERRABLE
);
-- 정리할 때 할 일과 상품을 지우는 행마다 이 표를 찾는다.
CREATE INDEX read_snapshot_excluded_by_task ON public.read_snapshot_excluded_orders(seller_id,snapshot_id,task_id) WHERE task_id IS NOT NULL;
CREATE INDEX read_snapshot_excluded_by_product ON public.read_snapshot_excluded_orders(seller_id,snapshot_id,product_id) WHERE product_id IS NOT NULL;
-- 같은 열의 UNIQUE가 이미 있는데 색인을 또 둔다. 통계가 없는 표에서는 후보의 비용이 모두 같아 PostgreSQL이 가장 나중에 만든 색인을 고른다.
-- 그것이 위치 순서의 색인이면 위 상품 FK와 할 일 FK를 검사하는 행마다 그 snapshot 전체를 훑는다. 그래서 FK와 같은 열의 색인을 맨 나중에 만든다(DB.md §30.9).
-- pg_dump는 색인을 이름순으로 되살린다. 복원한 DB에서도 마지막이 되게 이름을 zz로 짓는다. 이 두 표에 색인을 더하는 이관은 이 둘을 다시 만들어 맨 뒤로 보낸다.
CREATE INDEX read_snapshot_tasks_zz_fk ON public.read_snapshot_tasks(seller_id,snapshot_id,id);
CREATE INDEX read_snapshot_products_zz_fk ON public.read_snapshot_products(seller_id,snapshot_id,product_id);
ALTER TABLE public.read_snapshot_excluded_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.read_snapshot_excluded_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY migration_owner ON public.read_snapshot_excluded_orders TO sellerorder_owner USING(true) WITH CHECK(true);
CREATE POLICY tenant_actor ON public.read_snapshot_excluded_orders TO sellerorder_app
 USING(seller_id=public.so_seller_id() AND EXISTS(SELECT 1 FROM public.read_snapshots s WHERE s.seller_id=read_snapshot_excluded_orders.seller_id AND s.id=read_snapshot_excluded_orders.snapshot_id AND s.actor_user_id=public.so_user_id()))
 WITH CHECK(seller_id=public.so_seller_id());
REVOKE ALL ON public.read_snapshot_excluded_orders FROM PUBLIC,sellerorder_auth,sellerorder_connector,sellerorder_delivery,sellerorder_cleanup,sellerorder_app;
GRANT SELECT,INSERT ON public.read_snapshot_excluded_orders TO sellerorder_app;

CREATE FUNCTION public.so_read_snapshot_excluded_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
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
END $$;
REVOKE ALL ON FUNCTION public.so_read_snapshot_excluded_guard() FROM PUBLIC;
CREATE TRIGGER read_snapshot_guard BEFORE INSERT OR UPDATE ON public.read_snapshot_excluded_orders FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_excluded_guard();

-- 넘치는 행은 그 문장에서 거부한다. 아래 commit 검사를 먼저 돌려도(SET CONSTRAINTS IMMEDIATE) 뒤에 더하지 못한다.
CREATE FUNCTION public.so_read_snapshot_excluded_limit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM (SELECT DISTINCT seller_id,snapshot_id FROM added) a JOIN public.read_snapshots s ON s.seller_id=a.seller_id AND s.id=a.snapshot_id
   WHERE s.excluded_order_count<(SELECT count(*) FROM public.read_snapshot_excluded_orders x WHERE x.seller_id=a.seller_id AND x.snapshot_id=a.snapshot_id)) THEN
  RAISE EXCEPTION '확인한 수보다 많은 빠진 주문' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_read_snapshot_excluded_limit() FROM PUBLIC;
CREATE TRIGGER read_snapshot_excluded_limit AFTER INSERT ON public.read_snapshot_excluded_orders REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_excluded_limit();

CREATE FUNCTION public.so_read_snapshot_excluded_total() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$ BEGIN
 IF NEW.excluded_order_count<>(SELECT count(*) FROM public.read_snapshot_excluded_orders x WHERE x.seller_id=NEW.seller_id AND x.snapshot_id=NEW.id) THEN
  RAISE EXCEPTION '확인한 빠진 주문 수와 행 수 불일치' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_read_snapshot_excluded_total() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER read_snapshot_excluded_total AFTER INSERT ON public.read_snapshots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.excluded_order_count IS NOT NULL) EXECUTE FUNCTION public.so_read_snapshot_excluded_total();

CREATE OR REPLACE FUNCTION public.so_cleanup_read_snapshots(p_limit integer) RETURNS integer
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

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 연결되지 않은 클레임 줄은 앞 판이 담지 못한다. 그 줄만 지우면 할 일이 모자란 홈이 되므로 그 홈 snapshot을 통째로 지운다.
-- 다시 읽으면 새로 만들어진다. 나머지 홈 snapshot은 새 열과 빠진 주문만 잃는다(DB.md §30.8).
DELETE FROM public.read_snapshots s WHERE EXISTS(SELECT 1 FROM public.read_snapshot_tasks t WHERE t.seller_id=s.seller_id AND t.snapshot_id=s.id AND t.relation='unlinked_claim');
SET CONSTRAINTS ALL IMMEDIATE;
CREATE OR REPLACE FUNCTION public.so_cleanup_read_snapshots(p_limit integer) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE n integer:=0; m integer:=0; t timestamptz:=clock_timestamp(); r record; BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 OR public.so_seller_id() IS NULL THEN RAISE EXCEPTION '읽기 snapshot 정리 seller/제한 필요' USING ERRCODE='22023'; END IF;
 FOR r IN SELECT id FROM public.read_snapshots WHERE seller_id=public.so_seller_id() AND expires_at<=t AND payload_purged_at IS NULL ORDER BY expires_at,id FOR UPDATE SKIP LOCKED LIMIT p_limit LOOP
  DELETE FROM public.read_snapshot_dispatches WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_tasks WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_product_list_items WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_products WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_connection_rows WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_coverage WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  UPDATE public.read_snapshot_tokens SET after_position=NULL WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  UPDATE public.read_snapshots SET payload_purged_at=t,actor_user_id=NULL,visibility_digest=NULL,work_from=NULL,work_to=NULL,
   display_from=NULL,display_to=NULL,connection_token_id=NULL,connection_row_count=NULL,build_xid=NULL,mvcc_snapshot=NULL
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
DROP TRIGGER read_snapshot_excluded_total ON public.read_snapshots;
DROP TABLE public.read_snapshot_excluded_orders;
DROP INDEX public.read_snapshot_tasks_zz_fk,public.read_snapshot_products_zz_fk;
DROP FUNCTION public.so_read_snapshot_excluded_total();
DROP FUNCTION public.so_read_snapshot_excluded_limit();
DROP FUNCTION public.so_read_snapshot_excluded_guard();
ALTER TABLE public.read_snapshots DROP CONSTRAINT read_snapshots_excluded_order_count,DROP COLUMN excluded_order_count;
DROP TRIGGER read_snapshot_task_facts ON public.read_snapshot_tasks;
DROP FUNCTION public.so_read_snapshot_task_facts();
DROP FUNCTION public.so_read_order_listing(uuid,uuid);
ALTER TABLE public.read_snapshot_tasks DROP CONSTRAINT read_snapshot_task_unlinked_claim,
 DROP CONSTRAINT read_snapshot_tasks_relation_check,
 ADD CONSTRAINT read_snapshot_tasks_relation_check CHECK(relation IN ('product','unlinked_sale','unrelated')),
 DROP CONSTRAINT read_snapshot_tasks_frozen_names,
 ADD CONSTRAINT read_snapshot_tasks_frozen_names CHECK(CASE target_kind
  WHEN 'mapping_group' THEN num_nonnulls(listing_source_id,listing_product_name,option_name) IN (0,3) AND (listing_source_id IS NOT NULL OR listing_external_product_id IS NULL)
  WHEN 'sale_option' THEN option_name IS NOT NULL AND num_nonnulls(listing_source_id,listing_external_product_id,listing_product_name)=0
  ELSE num_nonnulls(listing_source_id,listing_external_product_id,listing_product_name,option_name)=0 END),
 DROP CONSTRAINT read_snapshot_task_shipment_fk,DROP CONSTRAINT read_snapshot_task_claim_fk,DROP CONSTRAINT read_snapshot_task_shipment,DROP CONSTRAINT read_snapshot_task_connection_check,
 DROP CONSTRAINT read_snapshot_task_claim_task,DROP CONSTRAINT read_snapshot_task_claim_id,DROP CONSTRAINT read_snapshot_task_detail_supplier,DROP CONSTRAINT read_snapshot_task_stock,DROP CONSTRAINT read_snapshot_task_collected,DROP CONSTRAINT read_snapshot_task_waiting,DROP CONSTRAINT read_snapshot_task_answer,
 DROP CONSTRAINT read_snapshot_task_claim,DROP CONSTRAINT read_snapshot_task_ordered,DROP CONSTRAINT read_snapshot_task_missing_fields,DROP CONSTRAINT read_snapshot_task_deadline,DROP CONSTRAINT read_snapshot_task_facts_known,
 DROP COLUMN stock_causes,DROP COLUMN order_revision,DROP COLUMN shipment_id,DROP COLUMN connection_check_reason,DROP COLUMN replacement_state,DROP COLUMN marketplace_dispatched,DROP COLUMN claim_id,DROP COLUMN claim_task,
 DROP COLUMN last_collected_at,DROP COLUMN earliest_shipping_due_at,DROP COLUMN waiting_order_count,DROP COLUMN detail_supplier_id,DROP COLUMN supplier_answered_at,DROP COLUMN supplier_answer_result,DROP COLUMN supplier_answer_state,
 DROP COLUMN claim_shipped,DROP COLUMN claim_state,DROP COLUMN claim_type,DROP COLUMN ordered_at,DROP COLUMN missing_fields,DROP COLUMN due_date_only,DROP COLUMN deadline_kind,DROP COLUMN badge_kind,DROP COLUMN facts_version;
