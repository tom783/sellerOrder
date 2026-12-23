-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-117: 거래 상대에게 보이는 사업자명. NULL=아직 안 넣음. 기존 name(카카오 닉네임)은 옮기지 않는다.
-- 문자 목록을 코드 포인트로 적어 DB locale에 따라 판정이 달라지지 않게 한다. 의미는 DB.md §20.2.
ALTER TABLE public.sellers
 ADD COLUMN business_name text CONSTRAINT sellers_business_name_check CHECK(
  char_length(business_name)>=1 AND char_length(business_name)<=100
  AND business_name !~ '[\u0001-\u001F\u007F-\u009F\u2028\u2029]'
  AND business_name !~ '^[ \u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]'
  AND business_name !~ '[ \u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]$'
  AND business_name ~ '[^\u0009-\u000D \u0085\u00A0\u00AD\u0300-\u036F\u0483-\u0489\u061C\u115F-\u1160\u1680\u17B4-\u17B5\u180B-\u180F\u1AB0-\u1AFF\u1DC0-\u1DFF\u2000-\u200F\u2028-\u202F\u205F-\u206F\u20D0-\u20FF\u2800\u3000\u302A-\u302F\u3099-\u309A\u3164\uFE00-\uFE0F\uFE20-\uFE2F\uFEFF\uFFA0\uFFF0-\uFFFB\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]'),
 ALTER COLUMN name DROP NOT NULL;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.sellers IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.sellers WHERE business_name IS NOT NULL) THEN
  RAISE EXCEPTION '사업자명 down 금지: 입력된 사업자명이 있음' USING ERRCODE='55000'; END IF;
 IF EXISTS(SELECT 1 FROM public.sellers WHERE name IS NULL) THEN
  RAISE EXCEPTION '사업자명 down 금지: name이 NULL인 판매자가 있음' USING ERRCODE='55000'; END IF;
END $$;
ALTER TABLE public.sellers DROP COLUMN business_name, ALTER COLUMN name SET NOT NULL;
