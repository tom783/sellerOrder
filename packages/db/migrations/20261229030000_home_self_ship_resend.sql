-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-375: 교환 재발송의 상태가 직접 출고의 두 값(송장을 넣음, 송장 입력 전)을 받는다. 교환의 claim_check에만 두는 짝은 있던 read_snapshot_task_claim_task가 값을 가리지 않고 막는다.
-- 직접 출고에는 물어볼 공급처가 없다(API.md §23, openapi HomeTaskDetail). 이 행의 detail_supplier_id는 재발송을 보낸 공급처만 뜻하므로 함께 두지 못하게 한다.
-- 두 검사를 한 문장에 두어 표를 한 번만 훑는다. 이미 있는 행에는 새 값이 없어 어긋날 수 없다. 이 표 하나만 잡으므로 홈을 저장하는 transaction과 서로 기다리지 않는다(DB.md §30.8).
ALTER TABLE public.read_snapshot_tasks
 DROP CONSTRAINT read_snapshot_tasks_replacement_state_check,
 ADD CONSTRAINT read_snapshot_tasks_replacement_state_check CHECK(replacement_state IN ('none','stopped','shipped','self_ship_shipped','self_ship_tracking_pending')),
 ADD CONSTRAINT read_snapshot_task_self_ship_resend CHECK(detail_supplier_id IS NULL OR replacement_state IS NULL OR replacement_state NOT IN ('self_ship_shipped','self_ship_tracking_pending'));

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 홈을 저장하는 transaction과 같은 차례로 먼저 잡는다. 거꾸로 잡으면 서로 기다린다(40P01, DB.md §30.8).
LOCK TABLE public.read_snapshots, public.read_snapshot_tasks IN ACCESS EXCLUSIVE MODE;
-- 앞 판은 두 값을 담지 못한다. 그 할 일만 지우면 할 일이 모자란 홈이 되고 값을 바꿔 적으면 고정한 때의 답이 달라지므로 그 홈 snapshot을 토큰까지 통째로 지운다.
-- 홈 snapshot은 15분 동안 쓰는 읽기용 사본이고 다시 읽으면 새로 만들어진다. 나머지 홈은 그대로다(DB.md §30.8).
DELETE FROM public.read_snapshots s WHERE EXISTS(SELECT 1 FROM public.read_snapshot_tasks t WHERE t.seller_id=s.seller_id AND t.snapshot_id=s.id AND t.replacement_state IN ('self_ship_shipped','self_ship_tracking_pending'));
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE public.read_snapshot_tasks
 DROP CONSTRAINT read_snapshot_task_self_ship_resend,
 DROP CONSTRAINT read_snapshot_tasks_replacement_state_check,
 ADD CONSTRAINT read_snapshot_tasks_replacement_state_check CHECK(replacement_state IN ('none','stopped','shipped'));
