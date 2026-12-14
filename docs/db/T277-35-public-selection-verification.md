# T277-35 공개 선택 원본·PR39 후속 검증

주인: 데이터베이스 설계. 출처: T277-35 전용 워크트리·`tom783/T277-35-공개주문-선택원본`·지정 [PR39 병합판](https://github.com/tom783/sellerOrder/pull/39). [입력/checksum](evidence/T277-35-inputs.json)·[R69 승인](evidence/T277-35-r69-approved.md)·[실행/BE 인계](T277-35-public-selection-handoff.md)를 기준으로 읽는다. 각 실행 로그에는 당시 HEAD와 실제 실행 파일의 file/sha256 목록이 있다.

## 환경과 검증 경계

Node26.15.0·pnpm12.29.0·PostgreSQL/pg_dump17.12·frozen lockfile을 사용한다. 매 실행은 본인 `/tmp/sellerorder-t27726-t27735-*` 클러스터를 새로 만들고 TCP 없음·전용 Unix socket·local trust/host reject를 확인한다. DB guard는 실제 이름/PG17/listen_addresses/inet_server_addr NULL을 검사한다. app은 별도 LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS 연결이며 사용자 로그인 문맥은 비워 둔다. 합성 자료만 commit하고 끝에 본인 클러스터를 종료한다.

공개 HTTP/웹·실제 capability 배포/인증·원 결과 재생, G09-G 일반 행별 금액/source·행 정정, MAP-3 TRN-PRD-11+receipt, 운영 DB/카카오/backup/PITR/물리 파기/배포는 미실행이다. 시험의 canonical 잠금 재현은 BE 구현을 변경하거나 실제 BE 공개 제출을 인수한 증거가 아니다. T277-27/29·전체파기55000·실제 전체 파기 전 재가입 차단을 유지한다.

## 실행 기록

| 실행 | 결과와 보존 근거 |
| --- | --- |
| 고정 입력 | PR39 MERGED/mergeCommit·fetch HEAD/origin/main 일치, [원 검수](https://github.com/tom783/sellerOrder/pull/39#issuecomment-7683348859) 직접 조회. 기존8개 git blob/현재/schema-security checksum 배열 일치. API4 공개 절과 현재6 원문 바이트 동일. |
| cost-followup-v1-01 | [원 로그](evidence/T277-35-cost-followup-v1-01.log)·[JSON](evidence/T277-35-cost-followup-v1-01.json). 시각/순서/값 변이를 검출했으나 실패 뒤 시험 연결의 transaction을 정리하지 않아 다음 대조군이 대기했다. 본인 시험 backend를 종료하고 실패/클러스터 종료를 보존했다. fixture finally rollback으로 정리 경로를 고쳤다. V2가 아니다. |
| cost-followup-v1-02 | [로그](evidence/T277-35-cost-followup-v1-02.log)·[JSON](evidence/T277-35-cost-followup-v1-02.json). 네 변이 모두 검출·각 원 함수 복원/정상 대조군 commit, 기존 공급가 경합·DB typecheck exit0. |
| public-v1-01 | [로그](evidence/T277-35-public-v1-01.log). 신규9개 적용·schema/types 생성 성공. 합성 listing 두 개의 동일 external key가 기존 mapping_exact_active에 걸려 실패했으며 fixture의 외부 상품 ID를 분리했다. 기존 제약을 변경하지 않았다. |
| public-v1-02 | [로그](evidence/T277-35-public-v1-02.log). PO01~13 직접 제약/권한/원자성 성공. 경합 fixture가 기존 불변 승인 매핑을 UPDATE해 거부됐고 실제 retirement+새 판 경로로 교정했다. |
| public-v1-03 | [로그](evidence/T277-35-public-v1-03.log). PO14/15 실제 경합 성공. 개별 snapshot 비교용 격리 손상 주입 후 deferred trigger가 남아 ALTER ENABLE이55006으로 거부됐다. fixture flush 뒤 trigger를 원상 복원하도록 고쳤다. |
| public-v1-04 | [로그](evidence/T277-35-public-v1-04.log). PO14~17 경합/8→9 upgrade/preflight 성공. DB typecheck가 오류 객체의 constraint 필수형 단언을 거부해 optional형으로 교정했다. |
| 영향 회귀 | [regression-v1-01](evidence/T277-35-regression-v1-01.log): 전체 DB 제약/권한·G09/G11/공급가/공개 성공. migration 시험을 이미 적용된 DB에 요청해 빈 DB guard가 거부했다. 새 빈 대상에서 [regression-v1-02](evidence/T277-35-regression-v1-02.log)로 clean/history/drift·기존판 upgrade·8→9·BE integration16/16·lint/typecheck 모두 exit0. |
| 실제 COMMIT 실패 | [atomic-v1-01](evidence/T277-35-atomic-v1-01.log): 완료 누락의 deferred COMMIT23514→전체 rollback→같은 key 대기자 인계·효과1회, 나머지 경합·DB typecheck exit0. |
| 보안 V1 | [native gitleaks](evidence/T277-35-security-v1-01.json) 및 [최종 전체 자료 재검사](evidence/T277-35-security-final-v1-01.json) 탐지0. Docker actionlint/hadolint 등은 동일 head 원격 CI로 구분한다. |

## 이름 지정 시험

| 시험 | 실제 확인 내용 |
| --- | --- |
| PO01/02 | DB 발급 네 snapshot·입력 대입 무시, user 없는 app 제출 commit. 같은 옵션의 다른 listing을 각각 선택 ID로 보존. 표시가 NULL/실제0 분리, 같은 xid·확인필요·두확인NULL. |
| PO03~06 | 같은 form/key UNIQUE, 다른 form의 같은 key 별도 제출. 다른 form/tenant/option·접수/form 교차·source NULL·같은 선택 중복 거부. 미상 표시가0 대체/실제0을NULL 대체 거부. |
| PO07/08 | 두 확인값 각각 INSERT/같은 transaction UPDATE 거부. processing receipt만·행 없는 성공·완료 누락·최초 전이 누락·결과 교체를 명명 guard/SQLSTATE로 거부. |
| PO09~13 | 선택·접수·행·receipt/표시가 불변, 과거 접수 새 행 추가 거부. owner 직접 DELETE·guard와 독립인 복합 FK 거부. FORCE RLS/다른 seller 조회0·직접 쓰기 거부. 실패 receipt까지 rollback·후속 대표 확인/PII 가림 허용. |
| PO14/15 | 별도 app PID·pg_blocking_pids/Lock 확인. 매핑 먼저 retirement+같은 옵션 새 ID→대기 제출 재검사 실패/효과0. 제출 먼저→매핑 writer 대기→후속 변경 허용/원본 보존. 동일key commit 승자 효과1회·rollback 승자 뒤 인계. |
| PO16 | ID 교체는PO14, product 이동·listing retirement·현재 서버 가격 차이 거부. mapping revision/배수는 기존 승인 판 불변 guard가 있어 격리 snapshot 손상 주입으로 각 비교 항목을 따로 검증하고 trigger를 복원했다. 정상 writer가 승인 판을 UPDATE할 수 있다는 증거가 아니다. |
| PO17 | 지정8개 바이트 재대조·8→9 재실행/history9, 기존 선택/함수 본문/OID/owner/ACL/search_path 보존. 옛 네 snapshot NULL 유지·신규 제출 거부(기존409 투영은BE). 기존form 접수/receipt가 있으면55000·history8/원 자료/DDL 전체 rollback. |
| SC07-LOCK-TIME | 대기자가 함수에 먼저 진입해 root를 기다린 뒤 승자가 clock_timestamp를 기록하고 commit한다. 대기자의 잠금 뒤 시각이 승자 시각보다 뒤임을 검사한다. |
| SC13-ROOT-BEFORE-OPTION | A가 product root 보유→B 공급가 함수 root 실제 대기→A가 option 획득/commit→B 완료. option 선잠금이면 교차 deadlock/timeout으로 이름 지정 시험이 실패한다. |
| SC14-INSERT-GUARD-AMOUNT/TIME | owner 소유의 유효 쓰기 문맥을 구성하고 직접 INSERT의 값 또는 시각만 각각 다르게 하여 guard23514/함수명/메시지를 대조한다. 동일 문맥·값·시각 대조군은 commit한다. |

표적 변이는 잠금 전 시각 채택·option 선잠금·insert guard 값 대조 제거·시각 대조 제거의4개(3범주)다. PG 함수 본문만 격리 DB에서 바꾸며 실제 migration 파일은 변경하지 않는다. 변이별 해당 이름 시험 실패와 원 함수/OID/ACL/search_path 복원 뒤 정상 대조군을 모두 기록한다. 자동 HTTP/브라우저 변이 시험이라고 확대하지 않는다.

## 최종 V2·동일 head CI

저장 제약 변경 V2는 clean commit으로 고정해 실행했다. **전체2회: 첫 실패1회·첫 재실행 성공1회**, 추가 재실행 없음이다. 첫 V2는 고정 구현판에서 DB 제약/clean·history·drift·업그레이드까지 성공한 뒤 보관 upgrade 하네스의 writer/후속 ALTER 교차 대기로55P03 중단됐다([원 로그](evidence/T277-35-v2-01.log)·[JSON](evidence/T277-35-v2-01.json)). 하네스가 보관판 적용 뒤 신규 writer를 commit하고 이후9번째까지 별도 적용하도록 단계 경계를 고쳤다. SQL8개/신규 SQL·저장 의미는 그대로다. 수정한 [보관 하네스 V1](evidence/T277-35-retention-harness-v1-01.log)에서 보관 전 경로·합성 restore·정적 검사가 성공했다. [9번째 ALTER 잠금 V1](evidence/T277-35-migration-lock-v1-01.log)은 기존 선택 writer의 실제 lock 대기→해제 뒤8→9·원본/함수 보존·재실행 성공을 별도로 확인한다. 성공·실패 모두 V2 횟수에 기록했으며 첫 재실행의 성공 결과는 아래와 같다. [성공 V2 로그](evidence/T277-35-v2-02.log)·[27개 실제 명령 JSON](evidence/T277-35-v2-02.json)·[최종 source/checksum 보존](evidence/T277-35-final-source.json): **27/27 exit0**, 실행 commit `f54de4e`는 clean이었다. DB 전체/경합/clean·initial·기존판/8→9 upgrade·history/drift/ACL/RLS/down·보관/합성 restore,4변이, lint/typecheck·단위/BE통합/계약·build·기획 투영·CI Python·audit·OpenAPI가 성공했다. 단위21건·BE integration16/16 skip0·계약118/118이며 schema/types 차이0·기존8개 불변·본인 클러스터 종료0이다. 실행 뒤 SQL/DB 시험·생성 타입·앱 실행 source 바이트를 보존하고 검증 증거/문서만 추가한다. [표시 로그 형식 기록](evidence/T277-35-log-format.json)처럼 줄 끝 공백만 제거했고 원 stdout/stderr는 실행 JSON에 그대로 보존했다.

같은 사유의 V2 재실행2회 한도를 유지한다. CI는 PR의 headRefOid와 run headSha가 같고 필수7잡 SUCCESS인 경우만 통과로 보고한다. e2e-smoke의 브라우저 미구현 표시 성공은 실제 브라우저 시험 성공이 아니다.

핵심 가치 끝 점검: 상품→판매 옵션→listing 관계를 보존하고 선택된 listing을 옵션만으로 합치지 않았다. 상품 ID는 선택 당시 원본으로 남고 변경을 숨기지 않는다. 미상 표시가NULL과 실제0을 구분하며 표시가를 실구매액/입금/이익으로 만들지 않았다. 화면/사용자 흐름은 변경하지 않았다.
