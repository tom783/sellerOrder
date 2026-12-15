# G11 배포 fence·계정 저장 적용 인계 — 개발판

출처: 지정 main f55ea11의 migration6개 + R61 승인 설계 d151726/R62. 작성 DB 설계, 향후 승인된 운영 실행의 담당은 DevOps다. 이 문서는 운영 실행/실제 본문/자격/서비스 기동 승인이 아니다.

1. 고정6개 파일 checksum/history·PG17 exact minor·승인 앱/DB SHA·역할/ACL을 대조한다. 새7번째 migration 이전의 account_closure_requests 빈 집합을 확인한다. 기존 종료 또는 최초 T가 없는 withdrawn/disabled/kakao_disconnected 표식이 있으면55000으로 DDL 전체가 멈추며 requested/completed/migration now로 최초 T를 채우지 않는다.
2. 기존 writer/web/worker를 차단/drain하고 승인된 같은 SHA 번들로 migration한다. 새 auth 행은 새 발급 guard를 따른다. 과거 행의 시각/자격을 재작성해 새 계약으로 승격하지 않는다. 이전6개 migration을 편집/down하지 않는다.
3. 배포 snapshot에서 revision·세 version·세 본문 digest·manifest digest를 얻는다. 실제 본문은 DB에 넣지 않는다. migration owner의 SECURITY DEFINER **so_activate_consent_snapshot** 한 함수로 등록/활성화한다. head만 배타 잠그며 user를 역순 잠그지 않는다. auth/app 직접 DML·함수 임의 호출이 차단되는지 승인 CI의 ACL 증거를 인수한다.
4. **web/worker 기동 전** 아래 실제 확인 SQL의 결과가 정확히 true인지 검사한다. false/NULL/조회 실패·배포 manifest와 불일치면 두 writer를 열지 않는다. 활성화·공유 잠금은 배포 원본을 복제 편집하는 기능이 아니며 약관 본문 출시 전 오너 확인은 별도다.

```sql
-- psql의 expected_manifest_digest는 같은 배포 snapshot의 비밀 아닌 SHA-256 값이다.
SELECT count(*)=1 AND coalesce(bool_and(s.manifest_digest=:'expected_manifest_digest'),false) AS ready
FROM auth_consent_head h JOIN auth_consent_snapshots s ON s.id=h.current_snapshot_id
WHERE h.singleton;
SELECT has_table_privilege('sellerorder_auth','auth_consent_head','UPDATE') AS must_be_false,
       has_function_privilege('sellerorder_auth','so_activate_consent_snapshot(text,text,text,text,text,text,text,text)','EXECUTE') AS must_be_false;
```

5. BE는 검증한 principal과 `app.consent_manifest_digest`를 transaction-local로 주입하고 user→연결→세션→fence 공유 순서로 저장 함수를 소비한다. DB hash 참조는 쿠키/CSRF/Origin·서명/iss/aud/nonce·외부 사실의 검증을 대신하지 않는다. root/기기 선잠금과 외부 drain/원장 내구 확인도 BE 책임이다.
6. callback의 허용 revision은 현재 합성 검증용뿐이다. app/sub/관찰 행 수/조회 오류로 assigned나 탈퇴 시계를 만들지 않는다. 실제 외부 대조 검증·신뢰 근거 인수 전에는 실행 코드를 열지 않는다. ambiguous는 잠정 차단만 유지한다.
7. 새 migration down은55000/`G11 인증 생애 계약은 roll-forward만 허용`으로 닫는다. 실패/불명은 writer 정지·자료/실제 history 보존 뒤 승인 후속 migration으로 교정한다. 소비/교체/첫 효력·기한을 되돌리거나 schema restore로 자격/파기 데이터를 부활시키지 않는다.

DevOps 인수 항목은 같은 SHA의 fence 활성화 함수/ACL/search_path, 배포 digest 일치 SQL, 실행 신원·writer 차단/drain/동시 기동 순서다. 조정자가 단계 끝에 넘기며 이 워커는 다른 봇 메시지/운영 실행을 하지 않는다. T277-27/29·전체 파기55000·실제 전체 파기 증거 전 재가입 차단·운영 백업/복원/물리 잔존 미실행을 유지한다.

R63의 혼합 동의는 값별 agree/decline+422이고 새 권한은 없다. R64의 seller background는 app.seller_id/RLS·users FOR SHARE를 소비하며 user 주입/BE helper 변경이 선행이 아니다. 사용자 요청의 user 검사·잠금 순서는 유지한다. 실제 actor별 일반 principal 인수는 T277-37에 분리된다.

### PR37 후속 인수(T277-36/R67)

운영 런타임은 **LOGIN NOINHERIT·NOSUPERUSER/NOBYPASSRLS·owner 직접/간접 비구성원**이어야 한다. 모든 transaction에 **SET LOCAL ROLE sellerorder_auth / sellerorder_app / 해당 최소 역할**을 명시한다. membership만으로 실행하면 current_setting('role') 기반 검사의 의미가 달라진다. pool의 COMMIT/ROLLBACK 뒤 문맥 소멸도 확인한다.

“head 활성화 함수 하나”는 **auth/app 기준**이며 owner는 DDL·직접 변경 능력이 있는 신뢰된 배포 신원 예외다. 일반 사용자 요청 principal에 owner를 주입하지 않는다. auth.ts→so_assert_auth_access 및 owner 요청 principal은 T277-37/AUTH-1에 남긴다.

### 승인 배포 LOGIN의 owner membership 조건(T277-67)

[승인 CI_PLAN draft-9 4절 3a단계](https://github.com/tom783/sellerOrder/blob/12f55e7f599f25cc7477c3cf4139ad75773fea6e/docs/tech/CI_PLAN.md)의 **별도 승인된 배포 LOGIN**은 동일 migration LOGIN을 사용할 수 있다. migration·활성화 전에 실제 `sellerorder_owner` membership의 **`INHERIT FALSE`·`SET TRUE`**를 확인한다(`pg_auth_members`의 `inherit_option`·`set_option`). 다른 직접·간접 membership 경로로 owner 권한이 전환 전에 상속되지 않는지도 함께 확인한다. LOGIN의 `NOINHERIT` 속성만으로 통과시키지 않는다. **SET TRUE는 owner로 전환할 수 있는 조건, INHERIT FALSE는 전환 전에 owner 권한을 상속하지 않는 조건**이다([PG17 SET ROLE](https://www.postgresql.org/docs/17/sql-set-role.html)·[membership](https://www.postgresql.org/docs/17/role-membership.html)).

writer drain과 DB 대상 대조를 확인한 뒤 활성화는 migrate와 분리된 **별도 transaction의 `SET LOCAL ROLE sellerorder_owner`**로 아래 기존 함수를 호출하고 COMMIT한다. 이어서 같은 배포 manifest로 `ready`가 정확히 true·두 `must_be_false`가 정확히 false·digest 일치인지 확인한 뒤에만 기동한다. 이 LOGIN의 자격·owner 전환 권한·연결 풀은 일반 런타임(web·worker·cleanup)과 공유하지 않는다. membership 미확인·조회 실패·불일치면 migration/활성화·writer 기동을 진행하지 않는다.

이 조건은 문서 인수 조건의 보강이며 실제 LOGIN/membership의 발급·변경 승인이나 실행 완료가 아니다. preflight의 전역 읽기 능력은 이 membership·owner 전환·READ ONLY로 보장되지 않는다. [G09 사전점검](T277-17-core-runbook.md#실행-신원과-사전점검)과 [T277-46의 배포 차단 조건](T277-46-runbook.md#운영-같은-sha의-migrate-이미지)을 유지하며, 전용 전역 읽기 신원의 선정·발급·격리 실증은 별도 인프라/DevOps 후속으로 남는다.

schema-security.json의 migrationChecksums는 정렬된 **`{file,sha256}[]` 배열**이다. 기존 schema-snapshot.ts와 향후 운영 checker도 배열을 검증 후 소비한다. 과거 파일명→digest 객체로 가정하거나 DB history가 SQL checksum을 저장했다고 해석하지 않는다. [현재 인수/runbook](T277-36-supply-cost-handoff.md)·[후속 세 명명 시험/변이 증거](T277-36-supply-cost-verification.md)를 함께 인수하며 새 운영 번들은 이 작업에서 만들지 않는다.

배포자가 인수할 사전점검/활성화 SQL의 형태는 다음과 같다. 검증된 같은 배포 manifest의 변수만 사용하며 이 문서 작성 중 운영에 실행하지 않았다.

```sql
-- G11 적용 전: 둘 모두0이어야 한다. 표식/요청의 now backfill은 금지한다.
SELECT count(*) AS unknown_closures FROM account_closure_requests;
SELECT count(*) AS unknown_markers FROM users
WHERE withdrawn_at IS NOT NULL OR disabled_at IS NOT NULL OR kakao_disconnected_at IS NOT NULL;
-- 별도 승인 배포 신원. 함수는 head만 배타 잠그며 user를 잠그지 않는다.
BEGIN;
SET LOCAL ROLE sellerorder_owner;
SELECT so_activate_consent_snapshot(:'deployment_revision',:'manifest_digest',
  :'terms_version',:'privacy_version',:'news_version',
  :'terms_content_digest',:'privacy_content_digest',:'news_content_digest');
COMMIT;
```
