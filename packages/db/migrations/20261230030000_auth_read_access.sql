-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 로그인한 사람의 읽기끼리, 읽기와 저장이 서로 기다리지 않게 한다. 저장이 쓰는 so_assert_auth_access는 그대로다(DB.md §38).
-- 사람마다 확인용 행 하나. 읽기는 함께 잡고(FOR SHARE), 권한을 빼앗는 일만 혼자 고친다. 저장은 이 행을 건드리지 않는다.
CREATE TABLE public.auth_access_gates (
 user_id uuid NOT NULL,
 revision bigint DEFAULT 0 NOT NULL,
 CONSTRAINT auth_access_gates_pkey PRIMARY KEY (user_id),
 CONSTRAINT auth_access_gates_revision_check CHECK (revision>=0)
);
ALTER TABLE public.auth_access_gates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_access_gates FORCE ROW LEVEL SECURITY;
CREATE POLICY migration_owner ON public.auth_access_gates TO sellerorder_owner USING (true) WITH CHECK (true);
REVOKE ALL ON public.auth_access_gates FROM PUBLIC;

CREATE FUNCTION public.so_auth_gate_create() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$ BEGIN
 INSERT INTO auth_access_gates(user_id) VALUES(NEW.id) ON CONFLICT DO NOTHING; RETURN NULL; END $$;
REVOKE ALL ON FUNCTION public.so_auth_gate_create() FROM PUBLIC;

-- autovacuum을 먼저 비키게 한다. 이 잠금은 요청의 읽기·쓰기와 부딪치지 않아 요청이 멈추지 않는다. 기다리면 PostgreSQL이 autovacuum을 끊고, 잡은 뒤에는 새 autovacuum이 이 표에 들어오지 못한다(DB.md §38.8).
-- 표 하나에 5초(55P03), 모두 합쳐 30초(57014)까지 기다린다.
SET LOCAL statement_timeout='30s';
LOCK TABLE public.users,public.seller_sessions,public.user_consent_events,public.kakao_connections,public.kakao_unlink_inbox IN SHARE UPDATE EXCLUSIVE MODE;
SET LOCAL statement_timeout='60s';
-- 채우기의 대부분은 users를 잠그기 전에 한다. 잠근 뒤에는 그 사이에 가입한 사람만 더 넣는다.
INSERT INTO public.auth_access_gates(user_id) SELECT id FROM public.users;
-- 여기서부터 끝까지 로그인한 요청의 확인이 멈춘다. 쓰는 요청은 모두 users 행을 먼저 잠그므로, users를 먼저 잡으면 나머지 표에 쓰던 요청이 없어 교착하지 않는다.
-- 기다림의 끝: users 5초, 나머지 네 표는 문장 하나로 합쳐 2초. 이 뒤의 DDL은 이미 쥔 잠금만 써서 더 기다리지 않는다.
LOCK TABLE public.users IN EXCLUSIVE MODE;
SET LOCAL statement_timeout='2s';
LOCK TABLE public.seller_sessions,public.user_consent_events,public.kakao_connections,public.kakao_unlink_inbox IN SHARE ROW EXCLUSIVE MODE;
SET LOCAL statement_timeout='60s';
CREATE TRIGGER auth_gate_create AFTER INSERT ON public.users FOR EACH ROW EXECUTE FUNCTION public.so_auth_gate_create();
INSERT INTO public.auth_access_gates(user_id) SELECT u.id FROM public.users u WHERE NOT EXISTS(SELECT 1 FROM public.auth_access_gates g WHERE g.user_id=u.id);
ALTER TABLE public.auth_access_gates ADD CONSTRAINT auth_access_gates_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

-- 줄의 자리. 정수 두 개짜리 advisory 공간의 381번만 쓴다. 이 저장소의 다른 advisory 키(명령 접수, 발주 달력, dbmate)는 bigint 공간이라 겹치지 않는다.
-- 두 사람의 해시가 같으면 서로 기다리기만 한다. 권한은 아래에서 사람마다의 행으로 본다.
CREATE FUNCTION public.so_auth_access_key(p_user uuid) RETURNS integer
 LANGUAGE sql IMMUTABLE STRICT SET search_path TO 'pg_catalog','public','pg_temp'
 AS $$ SELECT hashtext(p_user::text) $$;

-- 읽기의 확인. 조건과 오류는 so_assert_auth_access(…,'owner')와 같아야 한다. 한쪽을 고치면 다른 쪽도 고친다(verify-auth-read-access.ts가 견준다).
CREATE FUNCTION public.so_assert_auth_read(p_session uuid,p_issues_snapshot boolean DEFAULT false) RETURNS public.seller_sessions
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE me uuid:=so_user_id(); u users; c kakao_connections; s seller_sessions; p auth_consent_snapshots; BEGIN
 -- 순서: 동의 판 → 줄 → 전용 행. 빼앗는 쪽(so_auth_revoke_guard)과 같다. users는 잠그지 않는다.
 PERFORM 1 FROM auth_consent_head WHERE singleton FOR SHARE;
 PERFORM pg_advisory_xact_lock_shared(381,so_auth_access_key(me));
 -- 스냅숏 뒤에 빼앗겼으면 RR은 여기서 40001이고 서버가 처음부터 다시 한다. RC는 아래 문장이 새 값을 읽는다.
 PERFORM 1 FROM auth_access_gates WHERE user_id=me FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'so_auth_lock_user: user 없음' USING ERRCODE='42501'; END IF;
 SELECT * INTO u FROM users WHERE id=me;
 IF u.id IS NULL THEN RAISE EXCEPTION 'so_auth_lock_user: user 없음' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM kakao_connections WHERE user_id=u.id AND id=u.current_kakao_connection_id;
 IF u.disabled_at IS NOT NULL OR u.withdrawn_at IS NOT NULL OR u.kakao_disconnected_at IS NOT NULL
  OR u.first_effective_closure_request_id IS NOT NULL OR c.id IS NULL OR c.state<>'linked'
  OR EXISTS(SELECT 1 FROM account_closure_requests WHERE user_id=u.id)
  OR EXISTS(SELECT 1 FROM kakao_unlink_inbox WHERE user_id=u.id AND assignment_state='ambiguous') THEN
  RAISE EXCEPTION 'so_auth_current_connection: 종료/연결 불명 또는 무효' USING ERRCODE='23514'; END IF;
 IF so_is_local_identity(u.auth_subject) THEN PERFORM so_lock_local_identity_gate(); END IF;
 SELECT * INTO s FROM seller_sessions WHERE user_id=u.id AND id=p_session;
 IF s.id IS NULL OR s.revoked_at IS NOT NULL OR s.replaced_at IS NOT NULL OR clock_timestamp()>=s.expires_at
  OR s.kakao_connection_id IS DISTINCT FROM c.id OR s.connection_generation IS DISTINCT FROM c.generation OR s.session_kind<>'owner' THEN
  RAISE EXCEPTION 'so_assert_auth_access: 목적/현재 세션/TTL 무효' USING ERRCODE='42501'; END IF;
 p:=so_lock_consent_fence(current_setting('app.consent_manifest_digest',true));
 IF clock_timestamp()>=s.expires_at THEN RAISE EXCEPTION 'so_assert_auth_access: 잠금 후 TTL 무효' USING ERRCODE='42501'; END IF;
 IF NOT so_auth_required_agree(s.user_id,p.id) THEN
  RAISE EXCEPTION 'so_assert_auth_access: 현재 필수판 재동의 필요' USING ERRCODE='42501'; END IF;
 -- 읽기로 확인한 transaction은 저장하지 못한다. 스냅숏을 발급하는 읽기만 예외다.
 IF p_issues_snapshot IS NOT TRUE THEN PERFORM set_config('transaction_read_only','on',true); END IF;
 RETURN s;
END $$;
REVOKE ALL ON FUNCTION public.so_assert_auth_read(uuid,boolean),public.so_auth_access_key(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.so_assert_auth_read(uuid,boolean) TO sellerorder_auth;

-- 세 표의 UPDATE는 열 이름을 UPDATE OF에 적지 않고 WHEN으로만 본다. 다른 trigger가 같은 저장에서 값을 바꿔도 놓치지 않는다.
-- 통지(auth_revoke_inbox)만 UPDATE OF를 쓴다. INSERT와 한 trigger라 WHEN이 OLD를 볼 수 없다. assignment_state를 바꾸는 BEFORE trigger를 만들면 이 trigger를 나눈다.
-- 열을 하나씩 견준다. (a,b) IS DISTINCT FROM (c,d)로 적으면 덤프해 복원한 DB의 정의가 글자로 달라진다.
-- 빼앗는 일. 서버가 아니라 trigger가 잡으므로 빠뜨릴 수 없다. 확인이 읽는 값이 늘면 trigger도 더한다(verify-auth-read-covers.ts가 찾는다).
CREATE FUNCTION public.so_auth_revoke_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE uid uuid; BEGIN
 IF TG_TABLE_NAME='users' THEN uid:=NEW.id; ELSIF TG_OP='DELETE' THEN uid:=OLD.user_id; ELSE uid:=NEW.user_id; END IF;
 PERFORM 1 FROM users WHERE id=uid FOR NO KEY UPDATE;
 PERFORM 1 FROM auth_consent_head WHERE singleton FOR SHARE;
 PERFORM pg_advisory_xact_lock(381,so_auth_access_key(uid));
 UPDATE auth_access_gates SET revision=revision+1 WHERE user_id=uid;
 IF NOT FOUND THEN RAISE EXCEPTION 'so_auth_revoke_guard: 전용 행 없음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_auth_revoke_guard() FROM PUBLIC;
CREATE TRIGGER auth_revoke_user AFTER UPDATE ON public.users
 FOR EACH ROW WHEN (OLD.disabled_at IS DISTINCT FROM NEW.disabled_at OR OLD.withdrawn_at IS DISTINCT FROM NEW.withdrawn_at OR OLD.kakao_disconnected_at IS DISTINCT FROM NEW.kakao_disconnected_at
  OR OLD.first_effective_closure_request_id IS DISTINCT FROM NEW.first_effective_closure_request_id OR OLD.current_kakao_connection_id IS DISTINCT FROM NEW.current_kakao_connection_id) EXECUTE FUNCTION public.so_auth_revoke_guard();
CREATE TRIGGER auth_revoke_session AFTER UPDATE ON public.seller_sessions
 FOR EACH ROW WHEN (OLD.id IS DISTINCT FROM NEW.id OR OLD.revoked_at IS DISTINCT FROM NEW.revoked_at OR OLD.replaced_at IS DISTINCT FROM NEW.replaced_at) EXECUTE FUNCTION public.so_auth_revoke_guard();
CREATE TRIGGER auth_revoke_session_delete AFTER DELETE ON public.seller_sessions
 FOR EACH ROW EXECUTE FUNCTION public.so_auth_revoke_guard();
CREATE TRIGGER auth_revoke_consent AFTER INSERT ON public.user_consent_events
 FOR EACH ROW WHEN (NEW.consent_kind IN ('terms','privacy_processing')) EXECUTE FUNCTION public.so_auth_revoke_guard();
CREATE TRIGGER auth_revoke_consent_delete AFTER DELETE ON public.user_consent_events
 FOR EACH ROW WHEN (OLD.consent_kind IN ('terms','privacy_processing')) EXECUTE FUNCTION public.so_auth_revoke_guard();
CREATE TRIGGER auth_revoke_connection AFTER UPDATE ON public.kakao_connections
 FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state) EXECUTE FUNCTION public.so_auth_revoke_guard();
CREATE TRIGGER auth_revoke_inbox AFTER INSERT OR UPDATE OF assignment_state ON public.kakao_unlink_inbox
 FOR EACH ROW WHEN (NEW.assignment_state='ambiguous') EXECUTE FUNCTION public.so_auth_revoke_guard();

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 서버의 읽기 전환을 먼저 되돌린다. 새 확인을 부르는 서버가 남아 있으면 그 읽기가 모두 실패한다. 잃는 자료는 없다.
-- 올릴 때처럼 autovacuum을 먼저 비키게 한다. 아래의 NOWAIT는 기다리지 않아 autovacuum이 비키지 않는다.
SET LOCAL statement_timeout='30s';
LOCK TABLE public.users,public.seller_sessions,public.user_consent_events,public.kakao_connections,public.kakao_unlink_inbox IN SHARE UPDATE EXCLUSIVE MODE;
SET LOCAL statement_timeout='60s';
-- trigger를 떼려면 읽기까지 막는 잠금이 든다. 서버의 첫 문장은 seller_sessions와 users를 함께 읽고, 로그인은 users부터 잡는다.
-- 어느 표를 먼저 기다려도 한쪽과 교착하므로 기다리지 않는다. 다섯 표를 한 번에 얻을 수 있을 때까지 놓고 다시 해 보고, 5초 안에 틈이 없으면 55P03으로 끝난다.
DO $$ DECLARE until timestamptz:=clock_timestamp()+interval '5 seconds'; BEGIN
 LOOP
  BEGIN
   LOCK TABLE public.seller_sessions,public.users,public.user_consent_events,public.kakao_connections,public.kakao_unlink_inbox IN ACCESS EXCLUSIVE MODE NOWAIT;
   EXIT;
  EXCEPTION WHEN lock_not_available THEN
   IF clock_timestamp()>=until THEN RAISE; END IF;
  END;
  PERFORM pg_sleep(0.02);
 END LOOP;
END $$;
DROP TRIGGER auth_revoke_inbox ON public.kakao_unlink_inbox;
DROP TRIGGER auth_revoke_connection ON public.kakao_connections;
DROP TRIGGER auth_revoke_consent_delete ON public.user_consent_events;
DROP TRIGGER auth_revoke_consent ON public.user_consent_events;
DROP TRIGGER auth_revoke_session_delete ON public.seller_sessions;
DROP TRIGGER auth_revoke_session ON public.seller_sessions;
DROP TRIGGER auth_revoke_user ON public.users;
DROP TRIGGER auth_gate_create ON public.users;
DROP FUNCTION public.so_assert_auth_read(uuid,boolean);
DROP FUNCTION public.so_auth_revoke_guard();
DROP FUNCTION public.so_auth_gate_create();
DROP FUNCTION public.so_auth_access_key(uuid);
DROP TABLE public.auth_access_gates;
