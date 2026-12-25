-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-259: 앞 파일의 형식 검사를 이미 있는 클레임에 확인한다. 읽기와 쓰기를 막지 않는다. 새 열이 모두 NULL이라 어긋난 행은 없다.
ALTER TABLE public.claims VALIDATE CONSTRAINT claim_deadline_precision;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 검증 표시만 되돌리는 문장이 없어 같은 식을 다시 더한다.
ALTER TABLE public.claims DROP CONSTRAINT claim_deadline_precision,
 ADD CONSTRAINT claim_deadline_precision CHECK(deadline_date_only IS NULL OR (isfinite(deadline_at) AND CASE WHEN deadline_date_only
  THEN (deadline_at AT TIME ZONE 'Asia/Seoul')::time='23:59:59.999'
  ELSE date_trunc('second',deadline_at AT TIME ZONE 'Asia/Seoul')=deadline_at AT TIME ZONE 'Asia/Seoul' END) IS TRUE) NOT VALID;
