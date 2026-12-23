-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-142: 파일 최초 검사 결과의 저장과 file_assets 직접 쓰기 회수. 의미는 DB.md §25.
LOCK TABLE public.file_assets IN ACCESS EXCLUSIVE MODE;

-- 1. 결과. catalog 이름·코드·위치 형식은 아래 CHECK 세 개에만 있다. API가 바뀌면 이 셋만 고친다.
-- ref가 NULL이면 아직 검사 중이거나 이 판 전에 끝나 상세를 모르는 파일이다. 과거 행을 채우지 않는다.
ALTER TABLE public.file_assets ADD COLUMN inspection_error_catalog_ref text,
 ADD CONSTRAINT file_inspection_catalog CHECK(inspection_error_catalog_ref='file-inspection-v1'),
 ADD CONSTRAINT file_inspection_completed CHECK(inspection_error_catalog_ref IS NULL OR (checked_at IS NOT NULL AND inspection_state IN ('사용가능','거절됨')));

-- id는 5년 기록 파기(so_purge_record_primitive)가 file_assets의 모든 FK 자식에서 읽는 열이라 필요하다.
CREATE TABLE public.file_inspection_errors(
 id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 seller_id uuid NOT NULL,
 asset_id uuid NOT NULL,
 position integer NOT NULL CHECK(position BETWEEN 1 AND 100),
 code text NOT NULL,
 path text NOT NULL,
 PRIMARY KEY(seller_id,asset_id,position),
 FOREIGN KEY(seller_id,asset_id) REFERENCES public.file_assets(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
 CONSTRAINT file_inspection_error_code CHECK(code IN ('INSPECTION_CONTENT_TYPE_UNSUPPORTED','INSPECTION_UNREADABLE','INSPECTION_EXPANDED_LIMIT','INSPECTION_MACRO','INSPECTION_FORMULA','INSPECTION_UNSAFE','INSPECTION_IMAGE_METADATA','INSPECTION_MORE_ERRORS')),
 CONSTRAINT file_inspection_error_path CHECK(char_length(path)<=200 AND path ~ '^/file(/sheets/[1-9][0-9]*/rows/[1-9][0-9]*(/columns/[1-9][0-9]*)?)?$'),
 -- 나머지가 더 있다는 표시는 100번째에만 온다. 순서가 1부터 이어지므로 앞 99개는 일반 오류다.
 CONSTRAINT file_inspection_more_errors CHECK(code<>'INSPECTION_MORE_ERRORS' OR (position=100 AND path='/file'))
);
ALTER TABLE public.file_inspection_errors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.file_inspection_errors FORCE ROW LEVEL SECURITY;
CREATE POLICY migration_owner ON public.file_inspection_errors TO sellerorder_owner USING(true) WITH CHECK(true);
-- 부모는 부르는 역할의 정책으로 읽는다. 만료·삭제로 부모가 안 보이면 오류도 안 보인다.
CREATE POLICY tenant_scope ON public.file_inspection_errors FOR SELECT TO sellerorder_app
 USING(seller_id=public.so_seller_id() AND EXISTS(SELECT 1 FROM public.file_assets f WHERE f.seller_id=file_inspection_errors.seller_id AND f.id=file_inspection_errors.asset_id));
REVOKE ALL ON public.file_inspection_errors FROM PUBLIC;
GRANT SELECT ON public.file_inspection_errors TO sellerorder_app;

-- 2. 불변. owner와 관리 신원에도 적용한다.
CREATE FUNCTION public.so_file_inspection_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.inspection_error_catalog_ref IS NOT NULL THEN RAISE EXCEPTION '검사 결과를 갖춘 파일 등록 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF (NEW.id,NEW.seller_id,NEW.purpose,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.seller_id,OLD.purpose,OLD.created_at) THEN
  RAISE EXCEPTION '파일의 판매자·용도·등록 시각 변경 금지' USING ERRCODE='23514'; END IF;
 IF (NEW.object_key,NEW.local_temp_ref,NEW.content_hash,NEW.inspection_state,NEW.inspection_error_catalog_ref,NEW.verified_media_type,NEW.verified_byte_size,NEW.checked_at)
  IS NOT DISTINCT FROM (OLD.object_key,OLD.local_temp_ref,OLD.content_hash,OLD.inspection_state,OLD.inspection_error_catalog_ref,OLD.verified_media_type,OLD.verified_byte_size,OLD.checked_at) THEN RETURN NEW; END IF;
 -- 원본 삭제를 확인한 정리. 아직 끝나지 않은 객체 단계가 있는 파일만 참조와 상세를 비운다.
 IF NEW.inspection_state='파기됨' AND NEW.deleted_at IS NOT NULL AND NEW.object_key IS NULL AND NEW.local_temp_ref IS NULL AND NEW.inspection_error_catalog_ref IS NULL
  AND (NEW.content_hash,NEW.verified_media_type,NEW.verified_byte_size,NEW.checked_at) IS NOT DISTINCT FROM (OLD.content_hash,OLD.verified_media_type,OLD.verified_byte_size,OLD.checked_at)
  AND NEW.retention_fixed_at IS NOT NULL
  AND EXISTS(SELECT 1 FROM public.retention_steps s WHERE s.seller_id=NEW.seller_id AND s.target_kind='asset' AND s.target_id=NEW.id AND s.stage='object' AND s.basis_at=NEW.delete_due_at AND s.state<>'completed')
 THEN RETURN NEW; END IF;
 IF (NEW.object_key,NEW.local_temp_ref,NEW.content_hash) IS DISTINCT FROM (OLD.object_key,OLD.local_temp_ref,OLD.content_hash) THEN
  RAISE EXCEPTION '등록한 파일 원본 교체 금지' USING ERRCODE='23514'; END IF;
 IF OLD.inspection_state<>'검사중' OR OLD.checked_at IS NOT NULL OR OLD.deleted_at IS NOT NULL OR NEW.inspection_error_catalog_ref IS NULL THEN
  RAISE EXCEPTION '파일 검사 결과 변경 금지' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER z_file_inspection BEFORE INSERT OR UPDATE ON public.file_assets FOR EACH ROW EXECUTE FUNCTION public.so_file_inspection_guard();

CREATE FUNCTION public.so_file_inspection_error_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NOT EXISTS(SELECT 1 FROM public.file_assets WHERE seller_id=NEW.seller_id AND id=NEW.asset_id AND inspection_state='검사중' AND checked_at IS NULL AND deleted_at IS NULL) THEN
   RAISE EXCEPTION '검사 중인 파일에만 오류 기록' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='DELETE' AND EXISTS(SELECT 1 FROM public.file_assets WHERE seller_id=OLD.seller_id AND id=OLD.asset_id AND inspection_state='파기됨' AND deleted_at IS NOT NULL) THEN RETURN OLD; END IF;
 RAISE EXCEPTION '파일 검사 오류 변경 금지' USING ERRCODE='23514';
END $$;
CREATE TRIGGER z_file_inspection BEFORE INSERT OR UPDATE OR DELETE ON public.file_inspection_errors FOR EACH ROW EXECUTE FUNCTION public.so_file_inspection_error_guard();

-- 3. 부모와 자식을 commit 때 맞춘다. 지연 trigger는 commit하는 역할로 돌므로 정의자로 읽어야 만료된 부모도 검사한다.
CREATE FUNCTION public.so_file_inspection_consistent() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE f public.file_assets; r jsonb:=to_jsonb(CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END); n integer; last integer;
BEGIN
 SELECT * INTO f FROM public.file_assets WHERE seller_id=(r->>'seller_id')::uuid AND id=(r->>TG_ARGV[0])::uuid;
 IF NOT FOUND THEN RETURN NULL; END IF; -- 부모 없는 자식은 FK가 거부한다.
 SELECT count(*),coalesce(max(position),0) INTO n,last FROM public.file_inspection_errors WHERE seller_id=f.seller_id AND asset_id=f.id;
 IF n<>last THEN RAISE EXCEPTION '파일 검사 오류 순서가 1부터 이어지지 않음' USING ERRCODE='23514'; END IF;
 IF (n>0) IS DISTINCT FROM (f.inspection_error_catalog_ref IS NOT NULL AND f.inspection_state='거절됨') THEN
  RAISE EXCEPTION '파일 검사 상태와 오류 불일치' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER z_file_inspection_consistent AFTER UPDATE ON public.file_assets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_file_inspection_consistent('id');
CREATE CONSTRAINT TRIGGER z_file_inspection_consistent AFTER INSERT OR DELETE ON public.file_inspection_errors DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_file_inspection_consistent('asset_id');

-- 4. 앱이 파일에 쓰는 길은 등록과 최초 완료 둘이다.
CREATE FUNCTION public.so_register_quarantined_file(p_purpose text,p_object_key text,p_local_temp_ref text,p_content_hash text,p_contains_pii boolean,p_delete_due_at timestamptz) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=public.so_seller_id(); at timestamptz:=clock_timestamp(); result uuid;
BEGIN
 IF s IS NULL THEN RAISE EXCEPTION '판매자 문맥 필요' USING ERRCODE='42501'; END IF;
 -- supplier_template은 과거 자료의 용도다. 양식 원본은 저장하지 않는다.
 IF p_purpose IS NULL OR p_purpose NOT IN ('order_import','product_import','tracking_import','inspection_photo','redacted_evidence','batch_export') THEN
  RAISE EXCEPTION '등록할 수 없는 파일 용도' USING ERRCODE='23514',CONSTRAINT='file_inspection_input'; END IF;
 IF num_nonnulls(p_object_key,p_local_temp_ref)=0 OR btrim(p_object_key)='' OR btrim(p_local_temp_ref)='' OR p_contains_pii IS NULL
  OR p_content_hash IS NULL OR p_content_hash !~ '^[a-f0-9]{64}$' OR p_delete_due_at<=at THEN
  RAISE EXCEPTION '파일 등록 값 위반' USING ERRCODE='23514',CONSTRAINT='file_inspection_input'; END IF;
 INSERT INTO public.file_assets(seller_id,purpose,object_key,local_temp_ref,content_hash,contains_pii,delete_due_at,inspection_state,created_at,updated_at)
  VALUES(s,p_purpose,p_object_key,p_local_temp_ref,p_content_hash,p_contains_pii,p_delete_due_at,'검사중',at,at) RETURNING id INTO result;
 RETURN result;
END $$;

CREATE FUNCTION public.so_complete_file_inspection(p_file uuid,p_object_key text,p_local_temp_ref text,p_content_hash text,p_state text,p_media_type text,p_byte_size bigint,p_catalog_ref text,p_codes text[],p_paths text[]) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=public.so_seller_id(); f public.file_assets; due timestamptz; at timestamptz; codes text[]; paths text[];
BEGIN
 IF p_catalog_ref IS NULL OR p_codes IS NULL OR p_paths IS NULL OR array_ndims(p_codes)>1 OR array_ndims(p_paths)>1 OR cardinality(p_codes)<>cardinality(p_paths)
  OR array_position(p_codes,NULL) IS NOT NULL OR array_position(p_paths,NULL) IS NOT NULL OR btrim(p_media_type)='' OR char_length(p_media_type)>100
  OR (p_state='사용가능' AND cardinality(p_codes)=0 AND p_media_type IS NOT NULL AND p_byte_size IS NOT NULL
   OR p_state='거절됨' AND cardinality(p_codes) BETWEEN 1 AND 100) IS NOT TRUE THEN
  RAISE EXCEPTION '파일 검사 결과 값 위반' USING ERRCODE='23514',CONSTRAINT='file_inspection_input'; END IF;
 SELECT * INTO f FROM public.file_assets WHERE seller_id=s AND id=p_file FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '판매자 파일 없음' USING ERRCODE='42501'; END IF;
 -- 잠금을 기다리는 사이의 만료·삭제를 다시 본다. 기한 식은 expired_asset_access와 같다.
 due:=CASE WHEN f.retention_fixed_at IS NOT NULL THEN f.delete_due_at WHEN public.so_asset_has_targets(f.id) THEN public.so_asset_retention_due(f.id) ELSE f.delete_due_at END;
 at:=clock_timestamp();
 IF f.deleted_at IS NOT NULL OR due<=at THEN RAISE EXCEPTION '만료되거나 삭제된 파일' USING ERRCODE='55000',CONSTRAINT='file_inspection_closed'; END IF;
 IF (f.object_key,f.local_temp_ref,f.content_hash) IS DISTINCT FROM (p_object_key,p_local_temp_ref,p_content_hash) THEN
  RAISE EXCEPTION '검사한 파일과 등록한 파일 불일치' USING ERRCODE='23514',CONSTRAINT='file_inspection_identity'; END IF;
 IF f.inspection_error_catalog_ref IS NOT NULL THEN
  -- 응답을 잃은 완료의 재요청. 같은 결과면 처음 시각을 돌려주고 아무것도 쓰지 않는다.
  SELECT coalesce(array_agg(code ORDER BY position),'{}'),coalesce(array_agg(path ORDER BY position),'{}') INTO codes,paths FROM public.file_inspection_errors WHERE seller_id=s AND asset_id=f.id;
  IF (f.inspection_state,f.verified_media_type,f.verified_byte_size,f.inspection_error_catalog_ref,codes,paths) IS DISTINCT FROM (p_state,p_media_type,p_byte_size,p_catalog_ref,ARRAY(SELECT unnest(p_codes)),ARRAY(SELECT unnest(p_paths))) THEN
   RAISE EXCEPTION '이미 끝난 검사와 다른 결과' USING ERRCODE='23514',CONSTRAINT='file_inspection_conflict'; END IF;
  RETURN f.checked_at;
 END IF;
 IF f.inspection_state<>'검사중' OR f.checked_at IS NOT NULL THEN
  RAISE EXCEPTION '검사 중이 아닌 파일' USING ERRCODE='55000',CONSTRAINT='file_inspection_closed'; END IF;
 INSERT INTO public.file_inspection_errors(seller_id,asset_id,position,code,path)
  SELECT s,f.id,e.position,e.code,e.path FROM unnest(p_codes,p_paths) WITH ORDINALITY e(code,path,position);
 UPDATE public.file_assets SET inspection_state=p_state,verified_media_type=p_media_type,verified_byte_size=p_byte_size,inspection_error_catalog_ref=p_catalog_ref,checked_at=at,updated_at=at WHERE seller_id=s AND id=f.id;
 RETURN at;
END $$;
GRANT EXECUTE ON FUNCTION public.so_register_quarantined_file(text,text,text,text,boolean,timestamptz),public.so_complete_file_inspection(uuid,text,text,text,text,text,bigint,text,text[],text[]) TO sellerorder_app;
REVOKE INSERT,UPDATE ON public.file_assets FROM sellerorder_app;

-- 5. 원본 삭제를 확인한 정리의 성공 갈래에서만 상세를 함께 지운다. 나머지는 그대로다.
CREATE OR REPLACE FUNCTION public.so_finish_asset_purge(p_step uuid, p_error_code text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_retention_context(); r retention_steps;
BEGIN
  SELECT * INTO r FROM retention_steps WHERE seller_id=s AND id=p_step AND stage='object' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '판매자 객체 단계 없음' USING ERRCODE='42501'; END IF;
  IF r.state='completed' THEN RETURN; END IF;
  IF NOT EXISTS(SELECT 1 FROM file_assets WHERE seller_id=s AND id=r.target_id AND retention_fixed_at IS NOT NULL AND delete_due_at=r.basis_at) THEN
    RAISE EXCEPTION '객체 단계의 DB PII 완료 세대 불일치' USING ERRCODE='55000'; END IF;
  IF p_error_code IS NULL THEN
    UPDATE file_assets SET object_key=NULL,local_temp_ref=NULL,deleted_at=coalesce(deleted_at,clock_timestamp()),inspection_state='파기됨',inspection_error_catalog_ref=NULL WHERE seller_id=s AND id=r.target_id;
    DELETE FROM file_inspection_errors WHERE seller_id=s AND asset_id=r.target_id;
    UPDATE retention_steps SET state='completed',attempts=attempts+1,error_code=NULL,completed_at=clock_timestamp() WHERE id=r.id;
  ELSE
    UPDATE retention_steps SET state='failed',attempts=attempts+1,error_code=p_error_code WHERE id=r.id;
  END IF;
END $$;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.file_assets,public.file_inspection_errors IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.file_assets WHERE inspection_error_catalog_ref IS NOT NULL) THEN
  RAISE EXCEPTION '파일 검사 down 금지: 기록한 검사 결과가 남아 있음' USING ERRCODE='55000'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.so_finish_asset_purge(p_step uuid, p_error_code text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_retention_context(); r retention_steps;
BEGIN
  SELECT * INTO r FROM retention_steps WHERE seller_id=s AND id=p_step AND stage='object' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '판매자 객체 단계 없음' USING ERRCODE='42501'; END IF;
  IF r.state='completed' THEN RETURN; END IF;
  IF NOT EXISTS(SELECT 1 FROM file_assets WHERE seller_id=s AND id=r.target_id AND retention_fixed_at IS NOT NULL AND delete_due_at=r.basis_at) THEN
    RAISE EXCEPTION '객체 단계의 DB PII 완료 세대 불일치' USING ERRCODE='55000'; END IF;
  IF p_error_code IS NULL THEN
    UPDATE file_assets SET object_key=NULL,local_temp_ref=NULL,deleted_at=coalesce(deleted_at,clock_timestamp()),inspection_state='파기됨' WHERE seller_id=s AND id=r.target_id;
    UPDATE retention_steps SET state='completed',attempts=attempts+1,error_code=NULL,completed_at=clock_timestamp() WHERE id=r.id;
  ELSE
    UPDATE retention_steps SET state='failed',attempts=attempts+1,error_code=p_error_code WHERE id=r.id;
  END IF;
END $$;
DROP FUNCTION public.so_complete_file_inspection(uuid,text,text,text,text,text,bigint,text,text[],text[]);
DROP FUNCTION public.so_register_quarantined_file(text,text,text,text,boolean,timestamptz);
DROP TRIGGER z_file_inspection_consistent ON public.file_assets;
DROP TRIGGER z_file_inspection ON public.file_assets;
DROP TABLE public.file_inspection_errors;
DROP FUNCTION public.so_file_inspection_consistent();
DROP FUNCTION public.so_file_inspection_error_guard();
DROP FUNCTION public.so_file_inspection_guard();
ALTER TABLE public.file_assets DROP COLUMN inspection_error_catalog_ref;
GRANT INSERT,UPDATE ON public.file_assets TO sellerorder_app;
