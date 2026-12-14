-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- R74: 기존 카카오 값은 변환하지 않는다. 예약 namespace의 오염은 이관 전에 조사한다.
CREATE FUNCTION public.so_is_local_identity(p_value text) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT lower(btrim(p_value)) ~ '^local[-_[:space:]]*test'
$$;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.users WHERE public.so_is_local_identity(auth_subject))
 OR EXISTS(SELECT 1 FROM public.kakao_connections WHERE public.so_is_local_identity(provider_app_ref))
 OR EXISTS(SELECT 1 FROM public.oidc_login_transactions WHERE public.so_is_local_identity(provider_app_ref)) THEN
  RAISE EXCEPTION 'local_identity preflight: 예약 namespace의 기존 자료 조사 필요' USING ERRCODE='55000';
 END IF;
END $$;

CREATE TABLE public.auth_local_test_gate (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 database_name name NOT NULL CHECK(database_name::text ~ '^sellerorder_verify[a-z_]*$'),
 database_oid oid NOT NULL,
 registered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 registered_by name NOT NULL DEFAULT session_user,
 gate_revision text NOT NULL DEFAULT 'LOCAL-TEST-1' CHECK(gate_revision='LOCAL-TEST-1')
);
CREATE TABLE public.local_identity_verifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.users(id),
 provider_app_ref text NOT NULL CHECK(provider_app_ref='local-test:auth-1'),
 auth_subject text NOT NULL CHECK(auth_subject='local-test:auth-1:'||user_id::text),
 connection_id uuid NOT NULL, connection_generation bigint NOT NULL,
 verified_at timestamptz NOT NULL, consumed_at timestamptz NOT NULL,
 transaction_id xid8 NOT NULL, result_session_id uuid NOT NULL UNIQUE,
 verification_revision text NOT NULL CHECK(verification_revision='LOCAL-TEST-1'),
 UNIQUE(user_id,id), CHECK(verified_at=consumed_at AND isfinite(verified_at)),
 FOREIGN KEY(user_id,connection_id,connection_generation) REFERENCES public.kakao_connections(user_id,id,generation) DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(user_id,result_session_id) REFERENCES public.seller_sessions(user_id,id) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX local_identity_connection_fk ON public.local_identity_verifications(user_id,connection_id,connection_generation);
CREATE INDEX local_identity_result_fk ON public.local_identity_verifications(user_id,result_session_id);
ALTER TABLE public.seller_sessions ADD COLUMN local_identity_verification_id uuid UNIQUE;
ALTER TABLE public.seller_sessions ADD CONSTRAINT local_identity_source_fk
 FOREIGN KEY(user_id,local_identity_verification_id) REFERENCES public.local_identity_verifications(user_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX local_identity_source_user_fk ON public.seller_sessions(user_id,local_identity_verification_id);
ALTER TABLE public.seller_sessions DROP CONSTRAINT seller_sessions_check1;
ALTER TABLE public.seller_sessions ADD CONSTRAINT session_issuance_source_xor
 CHECK(num_nonnulls(login_transaction_id,signup_receipt_id,reconsent_receipt_id,local_identity_verification_id)=1);
ALTER TABLE public.users ADD CONSTRAINT local_identity_user_namespace
 CHECK(NOT public.so_is_local_identity(auth_subject) OR auth_subject='local-test:auth-1:'||id::text);
ALTER TABLE public.kakao_connections ADD CONSTRAINT local_identity_provider_namespace
 CHECK(NOT public.so_is_local_identity(provider_app_ref) OR provider_app_ref='local-test:auth-1');

CREATE FUNCTION public.so_register_local_identity_database(p_expected_database name) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE db_oid oid; BEGIN
 IF p_expected_database IS DISTINCT FROM current_database()::name
 OR p_expected_database::text !~ '^sellerorder_verify[a-z_]*$' THEN
  RAISE EXCEPTION 'so_register_local_identity_database: 격리 로컬 DB 이름 불일치' USING ERRCODE='42501'; END IF;
 SELECT oid INTO db_oid FROM pg_catalog.pg_database WHERE datname=current_database();
 INSERT INTO public.auth_local_test_gate(singleton,database_name,database_oid) VALUES(true,p_expected_database,db_oid)
 ON CONFLICT(singleton) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM public.auth_local_test_gate WHERE database_name=p_expected_database AND database_oid=db_oid) THEN
  RAISE EXCEPTION 'so_register_local_identity_database: 기존 허용의 DB 귀속 불일치' USING ERRCODE='42501'; END IF;
END $$;
CREATE FUNCTION public.so_unregister_local_identity_database(p_expected_database name) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF p_expected_database IS DISTINCT FROM current_database()::name THEN
  RAISE EXCEPTION 'so_unregister_local_identity_database: 기대 DB 불일치' USING ERRCODE='42501'; END IF;
 DELETE FROM public.auth_local_test_gate WHERE singleton;
END $$;
CREATE FUNCTION public.so_lock_local_identity_gate() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE g public.auth_local_test_gate; BEGIN
 SELECT * INTO g FROM public.auth_local_test_gate WHERE singleton FOR SHARE;
 IF g.singleton IS NULL OR g.database_name::text IS DISTINCT FROM current_database()
 OR g.database_name::text !~ '^sellerorder_verify[a-z_]*$'
 OR g.database_oid IS DISTINCT FROM (SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()) THEN
  RAISE EXCEPTION 'so_lock_local_identity_gate: 이 DB의 시험용 신원은 비활성' USING ERRCODE='42501'; END IF;
END $$;

-- 기존 함수 본문은 local 분기만 추가한다. 비local의 검사/잠금/예외는 그대로다.
CREATE OR REPLACE FUNCTION public.so_auth_current_connection(p_user uuid) RETURNS kakao_connections LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u users; c kakao_connections; BEGIN
 u:=so_auth_lock_user(p_user);
 SELECT * INTO c FROM kakao_connections WHERE user_id=u.id AND id=u.current_kakao_connection_id FOR UPDATE;
 IF u.disabled_at IS NOT NULL OR u.withdrawn_at IS NOT NULL OR u.kakao_disconnected_at IS NOT NULL
  OR u.first_effective_closure_request_id IS NOT NULL OR c.id IS NULL OR c.state<>'linked'
  OR EXISTS(SELECT 1 FROM account_closure_requests WHERE user_id=u.id)
  OR EXISTS(SELECT 1 FROM kakao_unlink_inbox WHERE user_id=u.id AND assignment_state='ambiguous') THEN
  RAISE EXCEPTION 'so_auth_current_connection: 종료/연결 불명 또는 무효' USING ERRCODE='23514'; END IF;
 IF public.so_is_local_identity(u.auth_subject) THEN PERFORM public.so_lock_local_identity_gate(); END IF;
 RETURN c;
END $$;

CREATE FUNCTION public.so_local_identity_namespace_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u public.users; BEGIN
 IF TG_TABLE_NAME='users' THEN
  IF public.so_is_local_identity(NEW.auth_subject) THEN
   IF NEW.auth_subject IS DISTINCT FROM 'local-test:auth-1:'||NEW.id::text THEN
    RAISE EXCEPTION 'so_local_identity_namespace_guard: 비정규 시험용 subject' USING ERRCODE='23514'; END IF;
   PERFORM public.so_lock_local_identity_gate();
  END IF;
 ELSE
  u:=public.so_auth_lock_user(NEW.user_id);
  IF public.so_is_local_identity(u.auth_subject) OR public.so_is_local_identity(NEW.provider_app_ref) THEN
   IF u.auth_subject IS DISTINCT FROM 'local-test:auth-1:'||u.id::text OR NEW.provider_app_ref IS DISTINCT FROM 'local-test:auth-1' THEN
    RAISE EXCEPTION 'so_local_identity_namespace_guard: subject/provider namespace 혼용' USING ERRCODE='23514'; END IF;
   PERFORM public.so_lock_local_identity_gate();
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER local_identity_user BEFORE INSERT OR UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.so_local_identity_namespace_guard();
CREATE TRIGGER local_identity_connection BEFORE INSERT OR UPDATE ON public.kakao_connections FOR EACH ROW EXECUTE FUNCTION public.so_local_identity_namespace_guard();

CREATE FUNCTION public.so_local_identity_oidc_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF public.so_is_local_identity(NEW.provider_app_ref) OR EXISTS(
  SELECT 1 FROM public.users WHERE id=NEW.verified_user_id AND public.so_is_local_identity(auth_subject)) THEN
  RAISE EXCEPTION 'so_local_identity_oidc_guard: OIDC와 시험용 신원 교차 금지' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER local_identity_oidc BEFORE INSERT OR UPDATE ON public.oidc_login_transactions FOR EACH ROW EXECUTE FUNCTION public.so_local_identity_oidc_guard();

CREATE FUNCTION public.so_local_identity_verification_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE u public.users; c public.kakao_connections; stamp timestamptz; BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'so_local_identity_verification_guard: 확인 사건 불변' USING ERRCODE='23514'; END IF;
 u:=public.so_auth_lock_user(NEW.user_id); c:=public.so_auth_current_connection(u.id);
 IF u.auth_subject IS DISTINCT FROM 'local-test:auth-1:'||u.id::text OR c.provider_app_ref IS DISTINCT FROM 'local-test:auth-1'
 OR (NEW.auth_subject,NEW.provider_app_ref,NEW.connection_id,NEW.connection_generation)
 IS DISTINCT FROM (u.auth_subject,c.provider_app_ref,c.id,c.generation) THEN
  RAISE EXCEPTION 'so_local_identity_verification_guard: 현재 시험용 user/연결 snapshot 필요' USING ERRCODE='23514'; END IF;
 stamp:=clock_timestamp(); NEW.verified_at:=stamp; NEW.consumed_at:=stamp;
 NEW.transaction_id:=pg_current_xact_id(); NEW.verification_revision:='LOCAL-TEST-1';
 RETURN NEW;
END $$;
CREATE TRIGGER local_identity_verification BEFORE INSERT OR UPDATE OR DELETE ON public.local_identity_verifications FOR EACH ROW EXECUTE FUNCTION public.so_local_identity_verification_guard();

CREATE FUNCTION public.so_local_identity_session_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v public.local_identity_verifications; u public.users; BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.local_identity_verification_id IS DISTINCT FROM OLD.local_identity_verification_id THEN
   RAISE EXCEPTION 'so_local_identity_session_guard: 세션 원인 불변' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.local_identity_verification_id IS NULL THEN RETURN NEW; END IF;
 u:=public.so_auth_lock_user(NEW.user_id);
 SELECT * INTO v FROM public.local_identity_verifications WHERE user_id=NEW.user_id AND id=NEW.local_identity_verification_id;
 IF v.id IS NULL OR u.auth_subject IS DISTINCT FROM 'local-test:auth-1:'||u.id::text
 OR v.transaction_id IS DISTINCT FROM pg_current_xact_id() OR v.result_session_id IS DISTINCT FROM NEW.id
 OR (v.connection_id,v.connection_generation) IS DISTINCT FROM (NEW.kakao_connection_id,NEW.connection_generation)
 OR v.verified_at IS DISTINCT FROM NEW.issued_at THEN
  RAISE EXCEPTION 'so_local_identity_session_guard: 같은 transaction/신원/사건 시각/결과 세션 필요' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER local_identity_session BEFORE INSERT OR UPDATE ON public.seller_sessions FOR EACH ROW EXECUTE FUNCTION public.so_local_identity_session_guard();
CREATE FUNCTION public.so_local_identity_result_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v public.local_identity_verifications; BEGIN
 SELECT * INTO v FROM public.local_identity_verifications WHERE id=NEW.id;
 IF NOT EXISTS(SELECT 1 FROM public.seller_sessions s WHERE s.user_id=v.user_id AND s.id=v.result_session_id
  AND s.local_identity_verification_id=v.id AND s.issued_at=v.verified_at
  AND (s.kakao_connection_id,s.connection_generation)=(v.connection_id,v.connection_generation)) THEN
  RAISE EXCEPTION 'so_local_identity_result_guard: 확인 사건과 결과 세션 양방향 귀속 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER local_identity_result AFTER INSERT ON public.local_identity_verifications DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_local_identity_result_guard();

DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['auth_local_test_gate','local_identity_verifications'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY migration_owner ON public.%I TO sellerorder_owner USING(true) WITH CHECK(true)',t);
 EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,sellerorder_auth,sellerorder_app,sellerorder_cleanup,sellerorder_connector,sellerorder_delivery',t);
END LOOP; END $$;
CREATE POLICY local_identity_user_scope ON public.local_identity_verifications TO sellerorder_auth
 USING(user_id=public.so_user_id()) WITH CHECK(user_id=public.so_user_id());
GRANT SELECT ON public.local_identity_verifications TO sellerorder_auth;
GRANT INSERT(id,user_id,provider_app_ref,auth_subject,connection_id,connection_generation,result_session_id)
 ON public.local_identity_verifications TO sellerorder_auth;
GRANT EXECUTE ON FUNCTION public.so_is_local_identity(text) TO sellerorder_auth;
REVOKE ALL ON FUNCTION public.so_register_local_identity_database(name),public.so_unregister_local_identity_database(name),public.so_lock_local_identity_gate(),
 public.so_local_identity_namespace_guard(),public.so_local_identity_oidc_guard(),public.so_local_identity_verification_guard(),
 public.so_local_identity_session_guard(),public.so_local_identity_result_guard() FROM PUBLIC,sellerorder_auth,sellerorder_app,sellerorder_cleanup,sellerorder_connector,sellerorder_delivery;

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION '시험용 신원 근거는 roll-forward만 허용' USING ERRCODE='55000'; END $$;
