-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 인증이 쥔 users 행을 외래 키 검사(FOR KEY SHARE)가 기다리지 않게 한다. 잠그는 사용자끼리, FOR SHARE와, users의 UPDATE·DELETE와는 그대로 부딪친다.
CREATE OR REPLACE FUNCTION public.so_auth_lock_user(p_user uuid) RETURNS public.users
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u users; BEGIN
 IF current_setting('role') IN ('sellerorder_auth','sellerorder_app') AND p_user IS DISTINCT FROM so_user_id() THEN
  RAISE EXCEPTION 'so_auth_lock_user: 다른 user 문맥' USING ERRCODE='42501'; END IF;
 SELECT * INTO u FROM users WHERE id=p_user FOR NO KEY UPDATE;
 IF u.id IS NULL THEN RAISE EXCEPTION 'so_auth_lock_user: user 없음' USING ERRCODE='42501'; END IF;
 RETURN u;
END $$;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

CREATE OR REPLACE FUNCTION public.so_auth_lock_user(p_user uuid) RETURNS public.users
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u users; BEGIN
 IF current_setting('role') IN ('sellerorder_auth','sellerorder_app') AND p_user IS DISTINCT FROM so_user_id() THEN
  RAISE EXCEPTION 'so_auth_lock_user: 다른 user 문맥' USING ERRCODE='42501'; END IF;
 SELECT * INTO u FROM users WHERE id=p_user FOR UPDATE;
 IF u.id IS NULL THEN RAISE EXCEPTION 'so_auth_lock_user: user 없음' USING ERRCODE='42501'; END IF;
 RETURN u;
END $$;
