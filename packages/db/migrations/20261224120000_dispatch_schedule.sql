-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-184 1/6: 발주 시각의 주인을 상품, 공급처, 내 사업장 가운데 하나로 넓히고 줄마다 요일과 켜짐을 둔다. 의미는 DB.md §27.2·§27.4, 적용과 되돌리기는 §27.10.

-- 뜻을 모르는 값을 추정해 옮기지 않는다. 사람이 값을 확인한 뒤 다시 돌린다.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.schedule_slots WHERE day_rule<>'daily') THEN RAISE EXCEPTION '뜻을 모르는 day_rule: 값을 확인한 뒤 옮긴다' USING ERRCODE='55000'; END IF;
 IF EXISTS(SELECT 1 FROM public.schedule_slots WHERE extract(second FROM local_time)<>0 OR local_time='24:00') THEN RAISE EXCEPTION '분 단위가 아닌 발주 시각: 값을 확인한 뒤 옮긴다' USING ERRCODE='55000'; END IF;
END $$;

-- 1. 일정의 주인. 공급처 일정 행이 있으면 "정한 적 있음"이고 켜진 줄이 없으면 "모두 끔"이다.
ALTER TABLE public.product_schedules ALTER COLUMN product_id DROP NOT NULL,
 ADD COLUMN supplier_id uuid, ADD COLUMN workplace boolean NOT NULL DEFAULT false, ADD COLUMN set_by text NOT NULL DEFAULT 'seller',
 ADD CONSTRAINT product_schedules_owner CHECK (num_nonnulls(product_id,supplier_id)+workplace::int=1),
 ADD CONSTRAINT product_schedules_line_switch CHECK (product_id IS NOT NULL OR enabled),
 ADD CONSTRAINT product_schedules_set_by CHECK (set_by='seller' OR (set_by='counterparty' AND supplier_id IS NOT NULL)),
 ADD CONSTRAINT product_schedules_supplier FOREIGN KEY (seller_id,supplier_id) REFERENCES public.suppliers(seller_id,id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX product_schedules_supplier_once ON public.product_schedules(seller_id,supplier_id) WHERE supplier_id IS NOT NULL;
CREATE UNIQUE INDEX product_schedules_workplace_once ON public.product_schedules(seller_id) WHERE workplace;

-- 2. 줄의 요일(월=1, 화=2, 수=4, 목=8, 금=16, 토=32, 일=64의 합), 켜짐, 끝난 때. daily는 127이다.
-- 기본값으로 채워 UPDATE가 없다. 상품의 판도 updated_at도 바뀌지 않는다. 채운 뒤 기본값을 지워 요일을 빠뜨린 INSERT를 거부한다.
DROP TRIGGER z_mutation_propagate ON public.schedule_slots;
ALTER TABLE public.schedule_slots DROP CONSTRAINT schedule_slots_seller_id_schedule_id_local_time_day_rule_key, DROP COLUMN day_rule,
 ADD COLUMN weekdays smallint NOT NULL DEFAULT 127, ADD COLUMN enabled boolean NOT NULL DEFAULT true, ADD COLUMN retired_at timestamptz,
 ADD CONSTRAINT schedule_slots_weekdays CHECK (weekdays BETWEEN 1 AND 127),
 ADD CONSTRAINT schedule_slots_minute CHECK (extract(second FROM local_time)=0 AND local_time<'24:00'),
 ADD CONSTRAINT schedule_slots_retired CHECK (isfinite(retired_at));
ALTER TABLE public.schedule_slots ALTER COLUMN weekdays DROP DEFAULT;
CREATE UNIQUE INDEX schedule_slots_line_once ON public.schedule_slots(seller_id,schedule_id,local_time,weekdays) WHERE retired_at IS NULL;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.schedule_slots FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('schedule_id,local_time,weekdays,enabled,retired_at');
DROP TRIGGER z_mutation_propagate ON public.product_schedules;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.product_schedules FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('enabled,timezone,product_id,supplier_id,workplace,set_by');

-- 3. 발주 발생과 09:00 수집. 하루 수집은 일정이 없는 판매자에게도 있어 줄을 가리키지 않는다.
-- 무한대끼리는 45분을 빼도 같으므로 유한한 값인지 따로 본다.
ALTER TABLE public.schedule_occurrences ADD COLUMN kind text NOT NULL DEFAULT 'dispatch', ALTER COLUMN schedule_id DROP NOT NULL, ALTER COLUMN slot_id DROP NOT NULL,
 DROP CONSTRAINT schedule_occurrences_check,
 ADD CONSTRAINT schedule_occurrences_kind CHECK (isfinite(scheduled_at) AND CASE kind
  WHEN 'dispatch' THEN num_nonnulls(schedule_id,slot_id)=2 AND collect_at=scheduled_at-interval '45 minutes'
  WHEN 'daily_collect' THEN num_nonnulls(schedule_id,slot_id)=0 AND collect_at=scheduled_at AND (scheduled_at AT TIME ZONE 'Asia/Seoul')::time='09:00'
  ELSE false END);
CREATE UNIQUE INDEX schedule_occurrences_daily_once ON public.schedule_occurrences(seller_id,scheduled_at) WHERE kind='daily_collect';

-- 4. 발주 달력 잠금. 여러 공급처에 걸리는 저장은 배타로, 새 공급처 만들기와 종류 변경은 공유로 잡는다.
-- 부른 쪽 자신의 달력만 잠근다. 서버는 다른 root를 잠그기 전에 부른다.
CREATE FUNCTION public.so_lock_dispatch_calendar(p_exclusive boolean) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE k bigint:=hashtextextended('dispatch_calendar:'||public.so_seller_id()::text,0); BEGIN
 IF k IS NULL THEN RETURN; END IF;
 IF p_exclusive THEN PERFORM pg_advisory_xact_lock(k); ELSE PERFORM pg_advisory_xact_lock_shared(k); END IF;
END $$;
REVOKE ALL ON FUNCTION public.so_lock_dispatch_calendar(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.so_lock_dispatch_calendar(boolean) TO sellerorder_app;
CREATE FUNCTION public.so_supplier_calendar_lock() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN PERFORM public.so_lock_dispatch_calendar(false); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.so_supplier_calendar_lock() FROM PUBLIC;
CREATE TRIGGER a_dispatch_calendar BEFORE INSERT OR UPDATE OF kind ON public.suppliers FOR EACH ROW EXECUTE FUNCTION public.so_supplier_calendar_lock();

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 새 구조로만 담을 수 있는 자료가 있으면 멈춘다. 되돌리기 전에 서버를 옛 판으로 돌려 두 구조를 함께 쓰지 않게 한다.
LOCK TABLE public.product_schedules,public.schedule_slots,public.schedule_occurrences IN SHARE ROW EXCLUSIVE MODE;
DO $$ DECLARE r text; BEGIN
 SELECT string_agg(x.why,', ') INTO r FROM (VALUES
  ('내 발주 시각',EXISTS(SELECT 1 FROM public.product_schedules WHERE workplace)),
  ('공급처 발주 시각',EXISTS(SELECT 1 FROM public.product_schedules WHERE supplier_id IS NOT NULL)),
  ('요일을 고른 줄',EXISTS(SELECT 1 FROM public.schedule_slots WHERE weekdays<>127)),
  ('끄거나 지운 줄',EXISTS(SELECT 1 FROM public.schedule_slots WHERE NOT enabled OR retired_at IS NOT NULL)),
  ('하루 수집',EXISTS(SELECT 1 FROM public.schedule_occurrences WHERE kind<>'dispatch'))) x(why,found) WHERE x.found;
 IF r IS NOT NULL THEN RAISE EXCEPTION '되돌릴 수 없는 자료: %',r USING ERRCODE='55000'; END IF;
END $$;
DROP TRIGGER a_dispatch_calendar ON public.suppliers;
DROP FUNCTION public.so_supplier_calendar_lock();
DROP FUNCTION public.so_lock_dispatch_calendar(boolean);
DROP INDEX public.schedule_occurrences_daily_once;
ALTER TABLE public.schedule_occurrences DROP CONSTRAINT schedule_occurrences_kind, DROP COLUMN kind, ALTER COLUMN schedule_id SET NOT NULL, ALTER COLUMN slot_id SET NOT NULL,
 ADD CONSTRAINT schedule_occurrences_check CHECK (collect_at=scheduled_at-interval '45 minutes');
DROP TRIGGER z_mutation_propagate ON public.product_schedules;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.product_schedules FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('enabled,timezone,product_id');
DROP TRIGGER z_mutation_propagate ON public.schedule_slots;
DROP INDEX public.schedule_slots_line_once;
ALTER TABLE public.schedule_slots DROP CONSTRAINT schedule_slots_weekdays, DROP CONSTRAINT schedule_slots_minute, DROP CONSTRAINT schedule_slots_retired,
 DROP COLUMN weekdays, DROP COLUMN enabled, DROP COLUMN retired_at, ADD COLUMN day_rule text NOT NULL DEFAULT 'daily';
ALTER TABLE public.schedule_slots ALTER COLUMN day_rule DROP DEFAULT,
 ADD CONSTRAINT schedule_slots_seller_id_schedule_id_local_time_day_rule_key UNIQUE(seller_id,schedule_id,local_time,day_rule);
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.schedule_slots FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('schedule_id,local_time,day_rule');
DROP INDEX public.product_schedules_supplier_once;
DROP INDEX public.product_schedules_workplace_once;
ALTER TABLE public.product_schedules DROP CONSTRAINT product_schedules_owner, DROP CONSTRAINT product_schedules_line_switch, DROP CONSTRAINT product_schedules_set_by, DROP CONSTRAINT product_schedules_supplier,
 DROP COLUMN supplier_id, DROP COLUMN workplace, DROP COLUMN set_by, ALTER COLUMN product_id SET NOT NULL;
