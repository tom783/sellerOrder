-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-200: 검사 목록 v2(사진 화소 초과)와 검수 사진의 JPEG 미리보기 참조. 의미는 DB.md §25.9·§25.10.
LOCK TABLE public.file_assets,public.file_inspection_errors IN ACCESS EXCLUSIVE MODE;

-- 1. 목록 이름 두 값, 코드 9개. v1에 아홉 번째 코드가 든 것은 아래 지연 검사가 거부한다.
ALTER TABLE public.file_assets DROP CONSTRAINT file_inspection_catalog,
 ADD CONSTRAINT file_inspection_catalog CHECK(inspection_error_catalog_ref IN ('file-inspection-v1','file-inspection-v2'));
ALTER TABLE public.file_inspection_errors DROP CONSTRAINT file_inspection_error_code,
 ADD CONSTRAINT file_inspection_error_code CHECK(code IN ('INSPECTION_CONTENT_TYPE_UNSUPPORTED','INSPECTION_UNREADABLE','INSPECTION_EXPANDED_LIMIT','INSPECTION_MACRO','INSPECTION_FORMULA','INSPECTION_UNSAFE','INSPECTION_IMAGE_METADATA','INSPECTION_MORE_ERRORS','INSPECTION_IMAGE_TOO_LARGE')),
 ADD CONSTRAINT file_inspection_image_too_large CHECK(code<>'INSPECTION_IMAGE_TOO_LARGE' OR path='/file');

-- 2. 미리보기 참조. 객체를 올리기 전에 적는다. 파일 ID가 든 key라 다른 파일의 객체를 가리킬 수 없다.
-- 참조가 남은 행은 삭제 완료가 될 수 없다. 그래서 원본만 아는 so_finish_asset_purge도 조용히 끝나지 않는다.
ALTER TABLE public.file_assets ADD COLUMN preview_object_key text,
 ADD CONSTRAINT file_preview_purpose CHECK(preview_object_key IS NULL OR purpose='inspection_photo'),
 ADD CONSTRAINT file_preview_key CHECK(preview_object_key IS NULL OR (position(id::text IN preview_object_key)>0 AND preview_object_key=btrim(preview_object_key) AND octet_length(preview_object_key)<=1024 AND preview_object_key IS DISTINCT FROM object_key)),
 ADD CONSTRAINT file_preview_undeleted CHECK(preview_object_key IS NULL OR deleted_at IS NULL);

CREATE OR REPLACE FUNCTION public.so_file_inspection_consistent() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE f public.file_assets; r jsonb:=to_jsonb(CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END); n integer; last integer;
BEGIN
 SELECT * INTO f FROM public.file_assets WHERE seller_id=(r->>'seller_id')::uuid AND id=(r->>TG_ARGV[0])::uuid;
 IF NOT FOUND THEN RETURN NULL; END IF; -- 부모 없는 자식은 FK가 거부한다.
 SELECT count(*),coalesce(max(position),0) INTO n,last FROM public.file_inspection_errors WHERE seller_id=f.seller_id AND asset_id=f.id;
 IF n<>last THEN RAISE EXCEPTION '파일 검사 오류 순서가 1부터 이어지지 않음' USING ERRCODE='23514'; END IF;
 IF (n>0) IS DISTINCT FROM (f.inspection_error_catalog_ref IS NOT NULL AND f.inspection_state='거절됨') THEN
  RAISE EXCEPTION '파일 검사 상태와 오류 불일치' USING ERRCODE='23514'; END IF;
 IF f.inspection_error_catalog_ref='file-inspection-v1' AND EXISTS(SELECT 1 FROM public.file_inspection_errors WHERE seller_id=f.seller_id AND asset_id=f.id AND code='INSPECTION_IMAGE_TOO_LARGE') THEN
  RAISE EXCEPTION '검사 목록에 없는 코드' USING ERRCODE='23514',CONSTRAINT='file_inspection_catalog_code'; END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.so_file_inspection_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.inspection_error_catalog_ref IS NOT NULL THEN RAISE EXCEPTION '검사 결과를 갖춘 파일 등록 금지' USING ERRCODE='23514'; END IF;
  IF NEW.preview_object_key IS NOT NULL THEN RAISE EXCEPTION '미리보기를 갖춘 파일 등록 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF (NEW.id,NEW.seller_id,NEW.purpose,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.seller_id,OLD.purpose,OLD.created_at) THEN
  RAISE EXCEPTION '파일의 판매자·용도·등록 시각 변경 금지' USING ERRCODE='23514'; END IF;
 -- 미리보기 참조는 검사 중에 한 번 적고, 객체 삭제를 확인한 정리에서 한 번 비운다. 다른 값의 변경과 섞지 않는다.
 IF NEW.preview_object_key IS DISTINCT FROM OLD.preview_object_key THEN
  IF (NEW.object_key,NEW.local_temp_ref,NEW.content_hash,NEW.inspection_state,NEW.inspection_error_catalog_ref,NEW.verified_media_type,NEW.verified_byte_size,NEW.checked_at,NEW.deleted_at,NEW.retention_fixed_at,NEW.delete_due_at)
   IS NOT DISTINCT FROM (OLD.object_key,OLD.local_temp_ref,OLD.content_hash,OLD.inspection_state,OLD.inspection_error_catalog_ref,OLD.verified_media_type,OLD.verified_byte_size,OLD.checked_at,OLD.deleted_at,OLD.retention_fixed_at,OLD.delete_due_at)
   AND (OLD.preview_object_key IS NULL AND OLD.inspection_state='검사중' AND OLD.checked_at IS NULL AND OLD.deleted_at IS NULL AND OLD.retention_fixed_at IS NULL
    OR NEW.preview_object_key IS NULL AND OLD.retention_fixed_at IS NOT NULL
     AND EXISTS(SELECT 1 FROM public.retention_steps s WHERE s.seller_id=OLD.seller_id AND s.target_kind='asset' AND s.target_id=OLD.id AND s.stage='object' AND s.basis_at=OLD.delete_due_at AND s.state<>'completed'))
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION '미리보기 참조 변경 금지' USING ERRCODE='23514';
 END IF;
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

-- 5년 기록 파기를 포함해 행을 지우는 모든 길에서 참조를 잃지 않게 한다.
CREATE FUNCTION public.so_file_preview_delete_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 RAISE EXCEPTION '미리보기 삭제를 확인하지 않은 파일 행 삭제 금지' USING ERRCODE='55000',CONSTRAINT='file_preview_undeleted';
END $$;
CREATE TRIGGER z_file_preview_delete BEFORE DELETE ON public.file_assets FOR EACH ROW WHEN (OLD.preview_object_key IS NOT NULL) EXECUTE FUNCTION public.so_file_preview_delete_guard();

-- 3. 앱: 객체를 올리기 전에 부른다. commit한 뒤에만 올린다.
CREATE FUNCTION public.so_reserve_file_preview(p_file uuid,p_preview_object_key text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=public.so_seller_id(); f public.file_assets; due timestamptz;
BEGIN
 IF p_preview_object_key IS NULL THEN RAISE EXCEPTION '미리보기 참조 필요' USING ERRCODE='23514',CONSTRAINT='file_preview_key'; END IF;
 SELECT * INTO f FROM public.file_assets WHERE seller_id=s AND id=p_file FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '판매자 파일 없음' USING ERRCODE='42501'; END IF;
 -- 기한 식은 so_complete_file_inspection과 같다. 정리가 시작된 파일에 새 객체를 만들지 않는다.
 due:=CASE WHEN f.retention_fixed_at IS NOT NULL THEN f.delete_due_at WHEN public.so_asset_has_targets(f.id) THEN public.so_asset_retention_due(f.id) ELSE f.delete_due_at END;
 IF f.deleted_at IS NOT NULL OR due<=clock_timestamp() THEN RAISE EXCEPTION '만료되거나 삭제된 파일' USING ERRCODE='55000',CONSTRAINT='file_inspection_closed'; END IF;
 IF f.preview_object_key=p_preview_object_key THEN RETURN; END IF;
 IF f.preview_object_key IS NOT NULL THEN RAISE EXCEPTION '이미 다른 미리보기 참조가 있음' USING ERRCODE='23514',CONSTRAINT='file_preview_conflict'; END IF;
 IF f.inspection_state<>'검사중' OR f.checked_at IS NOT NULL THEN RAISE EXCEPTION '검사 중이 아닌 파일' USING ERRCODE='55000',CONSTRAINT='file_inspection_closed'; END IF;
 UPDATE public.file_assets SET preview_object_key=p_preview_object_key,updated_at=clock_timestamp() WHERE seller_id=s AND id=f.id;
END $$;

-- 4. 정리: 미리보기 객체의 삭제를 확인한 뒤 부른다. 원본의 확인은 지금처럼 so_finish_asset_purge다.
CREATE FUNCTION public.so_finish_asset_preview_purge(p_step uuid,p_preview_object_key text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=public.so_retention_context(); r public.retention_steps; f public.file_assets;
BEGIN
 SELECT * INTO r FROM public.retention_steps WHERE seller_id=s AND id=p_step AND stage='object' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '판매자 객체 단계 없음' USING ERRCODE='42501'; END IF;
 IF r.state='completed' THEN RETURN; END IF;
 SELECT * INTO f FROM public.file_assets WHERE seller_id=s AND id=r.target_id AND retention_fixed_at IS NOT NULL AND delete_due_at=r.basis_at FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '객체 단계의 DB PII 완료 세대 불일치' USING ERRCODE='55000'; END IF;
 IF f.preview_object_key IS NULL THEN RETURN; END IF; -- 응답을 잃은 확인의 재요청
 IF f.preview_object_key IS DISTINCT FROM p_preview_object_key THEN
  RAISE EXCEPTION '지운 객체와 미리보기 참조 불일치' USING ERRCODE='23514',CONSTRAINT='file_preview_conflict'; END IF;
 UPDATE public.file_assets SET preview_object_key=NULL,updated_at=clock_timestamp() WHERE seller_id=s AND id=f.id;
END $$;
GRANT EXECUTE ON FUNCTION public.so_reserve_file_preview(uuid,text) TO sellerorder_app;
GRANT EXECUTE ON FUNCTION public.so_finish_asset_preview_purge(uuid,text) TO sellerorder_cleanup;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.file_assets,public.file_inspection_errors IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.file_assets WHERE inspection_error_catalog_ref='file-inspection-v2') THEN
  RAISE EXCEPTION '검사 목록 v2 down 금지: v2로 끝난 결과가 남아 있음' USING ERRCODE='55000'; END IF;
 IF EXISTS(SELECT 1 FROM public.file_assets WHERE preview_object_key IS NOT NULL) THEN
  RAISE EXCEPTION '미리보기 down 금지: 지우지 않은 미리보기 참조가 남아 있음' USING ERRCODE='55000'; END IF;
END $$;
DROP FUNCTION public.so_finish_asset_preview_purge(uuid,text);
DROP FUNCTION public.so_reserve_file_preview(uuid,text);
DROP TRIGGER z_file_preview_delete ON public.file_assets;
DROP FUNCTION public.so_file_preview_delete_guard();
CREATE OR REPLACE FUNCTION public.so_file_inspection_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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
CREATE OR REPLACE FUNCTION public.so_file_inspection_consistent() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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
ALTER TABLE public.file_assets DROP CONSTRAINT file_preview_undeleted,DROP CONSTRAINT file_preview_key,DROP CONSTRAINT file_preview_purpose,DROP COLUMN preview_object_key,
 DROP CONSTRAINT file_inspection_catalog,ADD CONSTRAINT file_inspection_catalog CHECK(inspection_error_catalog_ref='file-inspection-v1');
ALTER TABLE public.file_inspection_errors DROP CONSTRAINT file_inspection_image_too_large,DROP CONSTRAINT file_inspection_error_code,
 ADD CONSTRAINT file_inspection_error_code CHECK(code IN ('INSPECTION_CONTENT_TYPE_UNSUPPORTED','INSPECTION_UNREADABLE','INSPECTION_EXPANDED_LIMIT','INSPECTION_MACRO','INSPECTION_FORMULA','INSPECTION_UNSAFE','INSPECTION_IMAGE_METADATA','INSPECTION_MORE_ERRORS'));
