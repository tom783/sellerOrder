-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-393: 홈을 만든 때 연결 할 일의 판매 줄에 붙은 끝나지 않은 상품주문 수를 홈에 고정한다. 나중에 원천에서 다시 세면 그사이의 저장 때문에 같은 토큰의 가장 가까운 마감이 달라진다(DB.md §30.3).
-- 있던 행과 이 열을 모르는 서버의 행은 NULL(모름)이고 그대로 저장된다. NULL을 막지 않으므로 DB를 먼저 올린다.
-- 이 열을 아는 서버의 행인지(facts_version)도 여기서 본다. 그래서 read_snapshot_task_facts_known의 목록은 고치지 않는다.
-- 열과 검사를 한 문장에 두어 표를 한 번만 훑고 행을 다시 쓰지 않는다. 이 표 하나만 잡으므로 홈을 저장하는 transaction과 서로 기다리지 않는다(DB.md §30.8).
ALTER TABLE public.read_snapshot_tasks
 ADD COLUMN unfinished_order_count bigint,
 ADD CONSTRAINT read_snapshot_task_unfinished CHECK((unfinished_order_count IS NULL
  OR (unfinished_order_count>=0 AND facts_version IS NOT NULL AND target_kind='mapping_group' AND due_at IS NOT NULL)) IS TRUE);
COMMENT ON COLUMN public.read_snapshot_tasks.unfinished_order_count IS '홈을 만든 때 그 연결 할 일의 판매 줄에 붙은, 끝나지 않은 상품주문 수. due_at이 있는 연결 할 일의 NULL은 이 열을 모르는 서버가 만든 행이고 모름이다. DB.md §30.3';

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 열과 검사만 지운다. 홈 snapshot과 토큰은 앞 판에서도 그대로 읽히므로 지우지 않는다. 지우는 것이 없어 read_snapshots를 먼저 잡을 까닭도 없다.
-- 이 열에 쓰는 서버를 먼저 되돌린다. 남아 있으면 그 서버의 홈 저장이 42703으로 실패한다(DB.md §30.8).
ALTER TABLE public.read_snapshot_tasks
 DROP CONSTRAINT read_snapshot_task_unfinished,
 DROP COLUMN unfinished_order_count;
