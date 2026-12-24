-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-186: 마지막으로 홈을 연 때와 "자리를 비운 동안" 안내 하나(BR-026). 의미와 쓰는 문장은 DB.md §28.
-- 판매자마다 한 행이고 지난 안내는 남기지 않는다. 날짜는 모두 한국 시각의 날짜다.

-- 색인을 표보다 먼저 만든다. 표의 FK가 sellers의 잠금을 쥔 채 색인을 만들면 그동안 sellers를 고치지 못한다.
-- 기간 안에 보낸 주문과 발송처리를 확인한 주문을 찾는 길. 그 밖의 사건은 넣지 않는다.
CREATE INDEX state_events_home_away ON public.state_events(seller_id,transition_id,occurred_at)
 WHERE transition_id IN ('TRN-ORD-08','TRN-ORD-24','TRN-ORD-27');

CREATE TABLE public.seller_home_visits(
 seller_id uuid PRIMARY KEY REFERENCES public.sellers(id),
 last_opened_at timestamptz NOT NULL,
 -- 이번 안내의 기간. 시작은 포함하고 끝은 포함하지 않는다.
 period_start_at timestamptz,
 period_end_at timestamptz,
 -- 처음 센 숫자. NULL은 아직 세지 못함이고 0은 0건이다.
 -- 8칸: 1은 기간 끝 날의 7일 전까지를 합친 것, 2~8은 6일 전부터 기간 끝 날까지 하루씩.
 sent_day_counts integer[],
 shipped_day_counts integer[],
 confirmed_at timestamptz,
 CONSTRAINT home_visit_period CHECK(num_nonnulls(period_start_at,period_end_at)=0 OR (num_nonnulls(period_start_at,period_end_at)=2
  AND (period_end_at AT TIME ZONE 'Asia/Seoul')::date-(period_start_at AT TIME ZONE 'Asia/Seoul')::date>=2 AND period_end_at<=last_opened_at)),
 CONSTRAINT home_visit_counted CHECK(num_nonnulls(sent_day_counts,shipped_day_counts)=0 OR (num_nonnulls(sent_day_counts,shipped_day_counts)=2 AND period_end_at IS NOT NULL)),
 CONSTRAINT home_visit_sent_days CHECK(sent_day_counts IS NULL OR (array_ndims(sent_day_counts)=1 AND array_lower(sent_day_counts,1)=1 AND cardinality(sent_day_counts)=8
  AND array_position(sent_day_counts,NULL) IS NULL AND 0<=ALL(sent_day_counts)) IS TRUE),
 CONSTRAINT home_visit_shipped_days CHECK(shipped_day_counts IS NULL OR (array_ndims(shipped_day_counts)=1 AND array_lower(shipped_day_counts,1)=1 AND cardinality(shipped_day_counts)=8
  AND array_position(shipped_day_counts,NULL) IS NULL AND 0<=ALL(shipped_day_counts)) IS TRUE),
 CONSTRAINT home_visit_confirmed CHECK(confirmed_at IS NULL OR (sent_day_counts IS NOT NULL
  AND (confirmed_at AT TIME ZONE 'Asia/Seoul')::date=(period_end_at AT TIME ZONE 'Asia/Seoul')::date) IS TRUE)
);
ALTER TABLE public.seller_home_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_home_visits FORCE ROW LEVEL SECURITY;
CREATE POLICY migration_owner ON public.seller_home_visits TO sellerorder_owner USING(true) WITH CHECK(true);
CREATE POLICY tenant_scope ON public.seller_home_visits TO sellerorder_app USING(seller_id=public.so_seller_id()) WITH CHECK(seller_id=public.so_seller_id());
REVOKE ALL ON public.seller_home_visits FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON public.seller_home_visits TO sellerorder_app;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 업무 기록이 아니라 다시 생기는 값이라 언제나 되돌린다. 다시 올리면 모든 판매자가 홈을 처음 여는 것으로 시작한다.
DROP INDEX public.state_events_home_away;
DROP TABLE public.seller_home_visits;
