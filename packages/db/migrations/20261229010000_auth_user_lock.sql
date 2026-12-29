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

-- 계정 종료도 users를 고치므로 commit에서 여기를 지난다. 위만 낮추면 종료가 여기서 잠금을 올리며 외래 키 검사를 마친 저장과 서로 기다린다. 둘을 함께 둔다.
CREATE OR REPLACE FUNCTION public.so_signup_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u record; required_count integer;
BEGIN
  SELECT * INTO u FROM users WHERE id=NEW.id FOR NO KEY UPDATE;
  IF u.signup_completed_at IS NOT NULL AND (TG_OP='INSERT' OR OLD.signup_completed_at IS NULL) THEN
    SELECT count(*) INTO required_count FROM (
      SELECT DISTINCT ON(consent_kind) consent_kind,action FROM user_consent_events WHERE user_id=u.id AND consent_kind IN ('terms','privacy_processing') ORDER BY consent_kind,sequence DESC
    ) latest WHERE action='agree';
    IF required_count<>2 OR NOT EXISTS(SELECT 1 FROM sellers WHERE owner_user_id=u.id) THEN
      RAISE EXCEPTION '가입 완료에는 최신 필수 동의와 판매자 필요' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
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

CREATE OR REPLACE FUNCTION public.so_signup_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u record; required_count integer;
BEGIN
  SELECT * INTO u FROM users WHERE id=NEW.id FOR UPDATE;
  IF u.signup_completed_at IS NOT NULL AND (TG_OP='INSERT' OR OLD.signup_completed_at IS NULL) THEN
    SELECT count(*) INTO required_count FROM (
      SELECT DISTINCT ON(consent_kind) consent_kind,action FROM user_consent_events WHERE user_id=u.id AND consent_kind IN ('terms','privacy_processing') ORDER BY consent_kind,sequence DESC
    ) latest WHERE action='agree';
    IF required_count<>2 OR NOT EXISTS(SELECT 1 FROM sellers WHERE owner_user_id=u.id) THEN
      RAISE EXCEPTION '가입 완료에는 최신 필수 동의와 판매자 필요' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END $$;
