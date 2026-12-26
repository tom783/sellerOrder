-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-301(R437): 발주 준비가 됐는지를 홈 snapshot의 상품 행에 고정한다. 나머지 N은 이 값이 참인 상품만 센다. 뜻은 DB.md §22.2, 구하는 식은 §22.6.
-- NULL은 모름이다. 이 열을 모르는 서버의 INSERT와 이미 있는 행은 NULL이고 거짓과 섞지 않는다.
-- 판매 중인 상품에만 적는다. 판매 중이 아니거나 모르면 볼 옵션이 없어 준비됐는지도 말할 수 없다.
ALTER TABLE public.read_snapshot_products
 ADD COLUMN dispatch_ready boolean,
 ADD CONSTRAINT read_snapshot_products_ready_on_sale CHECK((dispatch_ready IS NULL OR on_sale) IS TRUE);

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 고정한 값만 잃는다. 길어야 900초짜리 사본이고 원본은 그대로다. 다시 올리면 남아 있던 행은 모름이다.
ALTER TABLE public.read_snapshot_products
 DROP CONSTRAINT read_snapshot_products_ready_on_sale,
 DROP COLUMN dispatch_ready;
