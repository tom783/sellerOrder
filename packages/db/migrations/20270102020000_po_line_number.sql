-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-365(DEC-051, R512): 가입하지 않은 공급처에 보이는 우리 발주 번호. 발주 줄마다 하나이고 DB만 붙인다. 의미는 DB.md §16.6.
-- 번호 하나를 뽑는다. 첫 글자는 영문 17자, 나머지 일곱은 그 영문과 2~9(25자)다. 0·O, 1·I·L, B, S, Z, A, E, U는 쓰지 않는다.
-- uuid에서 늘 무작위인 60비트(판 번호와 variant 자리는 뺌)를 17×25^7로 나눈 나머지다. 번호마다 나올 가능성의 차이는 천만분의 1보다 작다.
CREATE FUNCTION public.so_line_number_draw() RETURNS text
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE k CONSTANT text:='CDFGHJKMNPQRTVWXY23456789'; h text:=gen_random_uuid(); n bigint:=('x'||substr(h,1,8)||substr(h,10,4)||substr(h,16,3))::bit(60)::bigint; BEGIN
 RETURN substr(k,(n%17)::integer+1,1)||substr(k,(n/17%25)::integer+1,1)||substr(k,(n/425%25)::integer+1,1)||substr(k,(n/10625%25)::integer+1,1)
  ||substr(k,(n/265625%25)::integer+1,1)||substr(k,(n/6640625%25)::integer+1,1)||substr(k,(n/166015625%25)::integer+1,1)||substr(k,(n/4150390625%25)::integer+1,1);
END $$;

-- 있던 줄은 기본값으로 모두 채우고 기본값을 없앤다. 기본값이 남으면 앱이 넣은 값인지 가를 수 없다. 겹치면 UNIQUE 색인을 만들 때 전체가 되돌아가고 다시 돌리면 된다.
ALTER TABLE public.po_lines ADD COLUMN line_number text COLLATE "C" NOT NULL DEFAULT public.so_line_number_draw(),
 ADD CONSTRAINT po_lines_line_number CHECK (line_number ~ '^[CDFGHJKMNPQRTVWXY][CDFGHJKMNPQRTVWXY23456789]{7}$');
ALTER TABLE public.po_lines ALTER COLUMN line_number DROP DEFAULT;
-- 정렬 규칙이 C여야 이 색인 하나로 앞 네 글자까지 찾는다.
-- line_number>''는 모든 줄에서 참이다(CHECK). 이 조건을 적은 문장만 이 색인을 쓰게 하려는 것이다. 조건이 없으면 줄이 적을 때 계획을 세운 외래 키 검사가 이 색인을 판매자 칸만으로 훑어, 1,500건을 확정하는 COMMIT이 40% 느려진다.
CREATE UNIQUE INDEX po_lines_line_number_once ON public.po_lines (seller_id,line_number) WHERE line_number>'';
COMMENT ON COLUMN public.po_lines.line_number IS '우리 자체 발주 번호(DEC-051). 줄을 넣을 때 DB가 붙이고 바뀌지 않는다. 줄의 차례가 아니다. 보일 때만 가운데에 "-"를 넣는다. DB.md §16.6';

-- 줄을 넣는 순간 붙인다. 같은 문장의 앞 줄도 보인다.
CREATE FUNCTION public.so_line_number_assign() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    SET enable_seqscan TO 'off'
    AS $$
DECLARE c text; BEGIN
 IF NEW.line_number IS NOT NULL THEN
  -- 백업의 자료만 되살리는 길(superuser의 session_replication_role=replica)은 적힌 번호를 지킨다.
  IF current_setting('session_replication_role')='replica' THEN RETURN NEW; END IF;
  RAISE EXCEPTION '발주 줄의 번호는 줄을 넣을 때 DB가 붙임' USING ERRCODE='23514',CONSTRAINT='po_lines_line_number_owner'; END IF;
 -- enable_seqscan을 끄지 않으면 줄이 적을 때 세운 계획을 이어 쓰는 연결에서 넣는 줄마다 표를 다 훑는다.
 FOR i IN 1..10 LOOP
  c:=public.so_line_number_draw();
  IF NOT EXISTS(SELECT FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.line_number=c AND l.line_number>'') THEN NEW.line_number:=c; RETURN NEW; END IF;
 END LOOP;
 -- UNIQUE가 낸 것과 같은 번호와 이름이다. 서버는 둘을 한 가지로 다시 시도한다.
 RAISE EXCEPTION '겹치지 않는 발주 줄 번호를 정하지 못함: 저장 전체를 다시 해야 함' USING ERRCODE='23505',CONSTRAINT='po_lines_line_number_once';
END $$;
-- 확정 여부를 보는 po_line_freeze보다 뒤에 돈다. ALWAYS라서 trigger를 끄고 자료를 넣는 길(replica)에서도 번호 없는 줄이 생기지 않는다.
CREATE TRIGGER po_line_number BEFORE INSERT ON public.po_lines FOR EACH ROW EXECUTE FUNCTION public.so_line_number_assign();
ALTER TABLE public.po_lines ENABLE ALWAYS TRIGGER po_line_number;

-- 번호는 바뀌지 않고, 번호가 붙은 줄은 다른 공급처로 가지 않는다. 옮길 때는 줄을 끝내고 새 줄을 넣는다(DB.md §24.11).
CREATE FUNCTION public.so_line_number_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NEW.line_number IS DISTINCT FROM OLD.line_number THEN RAISE EXCEPTION '발주 줄의 번호는 바꿀 수 없음' USING ERRCODE='23514',CONSTRAINT='po_lines_line_number_owner'; END IF;
 RAISE EXCEPTION '발주 줄의 공급처는 바꿀 수 없음: 줄을 끝내고 새 줄을 넣어야 함' USING ERRCODE='23514',CONSTRAINT='po_lines_supplier_fixed';
END $$;
CREATE TRIGGER po_line_number_fixed BEFORE UPDATE ON public.po_lines FOR EACH ROW WHEN (old.line_number IS DISTINCT FROM new.line_number OR old.supplier_id IS DISTINCT FROM new.supplier_id) EXECUTE FUNCTION public.so_line_number_guard();

REVOKE ALL ON FUNCTION public.so_line_number_draw(),public.so_line_number_assign(),public.so_line_number_guard() FROM PUBLIC;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 번호가 지워진다. 밖으로 나간 번호가 있으면 먼저 따로 남긴다(DB.md §16.6). 다시 올리면 같은 줄이 다른 번호를 받는다.
DROP TRIGGER po_line_number_fixed ON public.po_lines;
DROP TRIGGER po_line_number ON public.po_lines;
DROP FUNCTION public.so_line_number_guard();
DROP FUNCTION public.so_line_number_assign();
ALTER TABLE public.po_lines DROP COLUMN line_number;
DROP FUNCTION public.so_line_number_draw();
