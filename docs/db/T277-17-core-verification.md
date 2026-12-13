출처: 고정 main f45d5d62a0105583c4fa93aabc37bb8c6fb49008·B/C 승인 API draft.5 e98b253d1a7473da973f60f2aeb9c08e7357ab33·R42~54/PR24·27·T277-17 전용 브랜치. DB 검증과 BE/API/운영 통합은 구분한다.

# T277-17 1차 저장 검증 기록

합친 source211c79b의 로컬 V2와 원격 ff67447의 실패는 구분한다. 보관 adapter 교정 source1b8ac22의 로컬 V2와796d163의 최종7SUCCESS/병합은 마지막 R58 기록에서 대조한다. 새 작은 후속의 CI는 별도 검증 문서를 따른다. 그 앞의4개 V2·BE15/16·adapter PREPARE는 이전 코드 판의 증거로 보존한다. 대상은 DB draft.7/추가 `20261214021000_g09_core.sql`과 그 실제 catalog 투영이다. 검증 등급은 **V2(공개 DB 계약·관계·권한·제약)**다. 전체 G09 완료 보고가 아니며 D/E/F/G/I/J/K/L·다른 revision DTO·후속34/36/35와27/29 gate는 유지한다.

## 고정 입력·도구·실행 경계

| 입력 | 고정 값 |
| --- | --- |
| 최초 구현 기준 | f45d5d62a0105583c4fa93aabc37bb8c6fb49008, DB draft.6/API draft.4·SERVICE_SPEC/planning·선행14/19/22/23/24/27·CI25/28 |
| B/C 후속 승인 | e98b253d1a7473da973f60f2aeb9c08e7357ab33, API/OpenAPI draft.5·PR29·R53/R54. 정상 checkpoint9c3a956 뒤 반영 |
| API SHA-256 | f135560cf646e96285ce109f70b7c76377a673e5de0045e5c49f39f0182ff58f |
| OpenAPI SHA-256 | 267c30f0048dfe97331c7128d294d808d81fd0ce669e175e5ed7e7b60d49f278 |
| initial checksum | 1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939 |
| 보안 checksum | 4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da |
| 보관 checksum | c070122fd40c005b856214e7e4c8f09fa8a885b323800f92c9212aaffe93543a |
| 도구 | PostgreSQL/pg_dump17.12, Node26.15.0, pnpm12.29.0, dbmate2.39.0, pg8.23.1. 바이너리는 기존 읽기 전용 경로를 재사용하고 새 데이터/socket만 이 작업이 소유 |

운영/공유 DB·기존 다른 작업 DB·실사용 PII는 쓰지 않는다. `/tmp/sellerorder-t27717-*`의 새 PG17 데이터/socket, TCP 수신 없음, sellerorder_verify* 이름과 DB_VERIFY_ISOLATED=1을 확인했다. 원본 checkout은 수정하지 않았고 API/BE/CI 파일은 승인 merge로만 소비했다.

## 검사와 판정 범위

| 검사 | 실제 확인 항목/한계 |
| --- | --- |
| 설치/history/drift | clean install·선행3개 자료 upgrade·4개 history·기존3개 checksum·재실행·DDL/ACL/default ACL 부정 drift·최신 down55000·89개 테이블 RLS/FORCE RLS·catalog/type 일치 |
| A | 상태 version 분리·source→옵션/상품/판매 및 item/batch 전파·실제 상속만·관측 no-op·직접 overwrite/감소/초기화·안전 정수 넘침 거부·고정 root/UUID 잠금 |
| B | position 배열 순서/1~24/유일성·엄격 HH:MM·동일 창/배열0회·창+복수 slot 실질 변경 정확히1회·연결만 바뀌면 공통 판 유지·공통/포함 연결 어느 CAS든 전체 rollback·두 세션 경합 |
| C | 연락처1:1/복합 FK/tenant·connector 제한과 app SELECT 거부·DB trigger의 event/outbox 무복제·legacy 원 값 보존·현재 연결 부분 UNIQUE/방식·외부 ID NULL·확인분 범위·서버 발급 순서/typed 점검/기기·key·epoch·scope 및 역전 거부 |
| H | 8종 typed 입력·선택 빈값·정책/판/최초 시각·같은 enqueue transaction·commit 뒤 child 추가 거부·attempt/target/결과·중복/unknown·미리보기 무증분/stale·같은 유효 전달 시도/사건·전체 명시 확인·최초 확인 시각 불변 |
| JOB/EXC | 실제 만료 시각을 지난 JOB20/21·쓰기/행위자/사유/미도래 거부, 수집 지연 근거 발생2/해소1·소속/중복·일반 EXC12의 담당중 자동 해소. 연속 순서 계산/BR-014 재검증 실행은 F-2 |
| R49 | 실제 cleanup 전용 비-superuser/NOINHERIT 로그인으로 GUC·SET ROLE·session authorization·private/manual 호출 거부 및 auto/payment 정상. 실제 app 수동/재요청1사건. 공유 owner closure/attempt 재귀 진입 전55000·이미 포함된 부모도55000·rollback. 기존 FK OID/action/지연 속성 보존·실제 부모 동일 키 재삽입/누락23503 |
| R51 | 중단 state/event만 있고 시각 NULL 또는 typed 출처가 없으면 거부·양방향 시각/사건·취소완료 current run·최초 취소 fallback·과거 run 대체 거부·정상 보관 시계. 기존 위반 자료 upgrade55000/DDL·history rollback/now backfill 없음 |

DB bytea fixture는 실제 암호화/복호화 증거가 아니다. DB로 외부 이벤트의 진위·서버 상수 선택/업무 창 계산·HTTP428/412·재인가/receipt 재생·서비스 인증/no-store/503·실제 web/worker 동작을 통과 처리하지 않는다. 큐 실행/전체 페이지 checkpoint·연속2회 판단/자동 해소와 실제 외부 API·객체·백업/PITR/운영은 미실행이다.

개발 V1에서 SQL CASE 괄호/공용 trigger의 서로 다른 NEW 필드 참조, savepoint의 subtransaction xmin 사용을 발견해 수정했다. enqueue transaction은 현재의 xid8 불변 값으로 검사한다. 기존 보안 fixture의 명령 완료 typed 결과와 보관 fixture의 수동 함수/종결 출처만 새 계약에 맞춰 보강했다. 기존 검사/정책을 삭제하거나 새로운 제약을 통과시키기 위해 낮추지 않았다. 과거 T277-26 동결 전수 suite는 별도 반복하지 않는다. 최신 CI의 보관 회귀 결과는 해당 head/run에 따로 기록한다.

## 실행 기록·현재 잔여

최종 V2의 명령·stdout/exit·엔진/입력/출력 hash와 재실행 사유는 `docs/db/evidence/T277-17-core-*`에 고정한다. 개발 단계 대상과 최종 V2의 새 빈 DB를 구분한다. 같은 사유 V2 재실행은2회까지만 하며 초과 필요는 조정자에게 묻는다. 최종 DB/원격 CI 판정은 아래 후속 기록에 쓴다.

서비스 소비자 차이: 고정 main의 `packages/server/test/foundation.integration.test.ts:229`는 order.collect Job을 autocommit으로 만들고 불변 입력을 공급하지 않는다. 새 enqueue 제약을 소비하려면 BE 소유 fixture가 **같은 transaction**에서 typed snapshot을 넣어야 한다. 이 워커가 그 파일/API/업무 transaction을 수정하거나 DB 제약을 완화하지 않는다. 실제 동일 head CI에서 영향이 확인되면 파일/로그와 함께 조정자에게 인계한다.

실행·중단/권한 전환·legacy 값 조사·roll-forward와 운영 미실행은 [runbook](T277-17-core-runbook.md)을 따른다. 공개 전체 기록/계정 파기는 여전히55000이고 실제 전체 파기 증거 전 재가입 차단을 유지한다.


## 2026-12-14 이전4개 V2 코드 판과 당시 차단

[V2 입력/출력 hash](evidence/T277-17-core-v2-inputs.json)·[전체 stdout/exit](evidence/T277-17-core-v2.log)에 최신 코드 판의 실행을 고정했다. **당시 DB V2 종료0**, 같은 사유 재실행0회다. 최초 판은 first, legacy 점검 NULL 순서/복구 ready를 보강한 판은 second 증거에 보존했다. 세 번째는 Job의 고정 계정/방식/명시 기한 및 알려진 kind별 read_write 우회를 보강한 새 코드 검증, 네 번째 최신 판은 전달/전체 확인 사건에서 대응 시각/시도를 누락하는 역방향을 보강한 검증이다. 네 판 모두 종료0이며 소스 hash가 다른 새 원인의 검증을 동결 반복과 구분한다. clean/history/checksum/drift/down·기존52개, 신규22개 직접 제약, 실제 로그인/두 세션 경합6묶음, 선행3개 자료 upgrade/기존FK OID·동작 보존/재실행·부적합55000 원자 rollback·사전 조사4항목0·89개 catalog/type 차이0을 실제 실행했다. 빈 DB와 upgrade/invalid DB는 모두 새로 만들었고 기존 운영/공유 DB는 접근하지 않았다.

추가 [BE 기초 통합 영향](evidence/T277-17-core-be-impact.log)은 **16개 중15개 통과·1개 실패, 실제 command exit1**이다. foundation.integration.test.ts:229의 snapshot 없는 order.collect autocommit이 `enqueue 입력/최초 예정 시각/정책판 누락·불일치`로 거부된다. 새 DB 제약은 유지하고 BE 소유 fixture를 같은 transaction의 typed enqueue로 바꿔야 한다. 이를 DB V2 통과로 덮거나 BE/운영 통합 완료로 보고하지 않는다.

실제 wire 차이도 발견했다. R47/R48 보존 답은 category=연결/실행기이고 migration:148의 분기 CHECK가 이를 사용하지만, 지정 e98b253의 OpenAPI Exception:23914·24056은 enum/const가 **연결·실행기**다. 당시 저장 모델은 누적 승인 문자열을 보존했고 조정자에게 정합 결정을 요청했다. 아래 후속 승인으로 표기 오차를 교정하며 과거 증거는 그대로 보존한다.

보관 CI fixture 한 곳은 최종 core V2 뒤 전역 SQL 치환을 제거하고 실제 TRN-ORD-07 INSERT만 typed 출처를 넣도록 좁혔다. 이 파일은 로컬 core V2 실행 대상이 아니며 [변경 전후 hash/실제 PG PREPARE 결과](evidence/T277-17-core-post-v2.json)를 별도로 보존했다. 최신 CI 보관 suite의 실행 결과와 혼동하지 않는다.

PSQL 표 출력의 행 끝 공백은 diff 검사에 맞춰 정규화했다. [원본 commit/hash와 정규화 hash](evidence/T277-17-core-log-normalization.json)를 보존했으며 명령/값/오류/exit 판정은 바꾸지 않았다.


## PR32 정합 교정과 지정 base 통합 후속

조정자 msg_5ff8ad3db3b8은 공식 e98b253 YAML의 `연결·실행기`를 저장 원본으로 확인하고 메모의 슬래시를 표기 오차로 교정 승인했다. 신규 migration CHECK·정상 시험·DB.md를 같은 리터럴로 고치고 슬래시 입력23514 거부를 추가했다. 새 격리 PG17에 적용해 실제 catalog에서 schema/security/types를 재생성했고 DB typecheck·DB scripts lint도 종료0이다([재생성 기록](evidence/T277-17-core-category-build.log)). 이는 최종 합친 입력의 V2가 아니며 BE patch 수용 뒤 실행한다. 적용 이력이 있는 기존 migration3개는 바꾸지 않는다.

지정 base743ec5ba6f59cfc734aeaadcd80e4abfc045d217를 정상 merge한 commit은15616eca6dac7958289f040ff58efc0c1c17a259다. 추가 공급가 PR30·CI PR31의 소유자 변경만 소비했으며 충돌 파일은 wiki/log.md 하나다. 양쪽의 도구 생성 T277-38/T277-39 말미 기록을 Git union merge로 각각1회 보존했다. DB/DB.md 차이0과 승인 B/C YAML 블록의 실제 바이트 동일·hash/기존 checksum은 [후속 입력 기록](evidence/T277-17-core-base-category-inputs.json)에 고정한다. 로컬 파일의 API 표제는 후속 draft.6이지만 B/C 의미의 승인 원본은 계속 API draft.5 e98b253이다.

R57은 BE 작성자의 fixture 한정 독립 commit을 같은 PR32에 author 보존 cherry-pick하는 소비 경로 승인이다. BE patch 도착 전 server 파일을 직접 수정하지 않는다. 최종 합친 코드의 DB V2/BE/동일 head CI는 후속 실행하며 위4개 V2·adapter PREPARE·BE15/16/exit1·원격0개는 과거 판의 증거다. PR ready/검수/전체 완료는 아직 아니다.


## 합친 source211c79b의 최종 V2

출처: category 정합6346484·지정 base merge15616ec·R57 승인에 따른 BE author patch 수용211c79b15214e26c50c2a870e8cf5e645f297cbc. [최종 입력/실행 명령·exit/소스 SHA](evidence/T277-17-core-final-v2-inputs.json), [stdout/exit 표시](evidence/T277-17-core-final-v2.log), [원 stdout/stderr JSON](evidence/T277-17-core-final-v2-commands.raw.json)에 고정한다. 실행 중 모든 대상 소스의 SHA가 동일했고 후속 증거/문서 commit은 이 지문을 바꾸지 않는다. 원격 CI는 push 후 최종 PR head에서 별도로 확인한다.

| 실제 최종 실행 | 결과 |
| --- | --- |
| PG17.12 새 소유 환경, clean/history/checksum/재실행/drift/down | 종료0, 기존3개 checksum 보존·89개 실제 schema/ACL/types 일치 |
| 기존 제약52·G09 직접 제약22·실제 로그인/경합6묶음 | 종료0. 공식 category 정상과 잘못된 슬래시23514, common 정확히1회/무증분·두 CAS 전체 rollback 포함 |
| 선행3개 자료 upgrade/부적합 원 사건 | 종료0. 기존 값·FK OID/action·원 시각 보존, 부적합55000 전체 rollback·now backfill 없음 |
| 사전 조사4항목 | 각각0 |
| 변경 영향을 받는 보관/파기22·경합 adapter5묶음 | 종료0. 앞선 PREPARE만의 결과를 실제 새 DB 실행으로 보강. 과거 T277-26 동결 전수 suite 자체를 반복한 것은 아님 |
| BE foundation integration | **16/16·exit0**, 제한 앱 역할의 같은 transaction enqueue와 기존 임대 행 재사용/generation2/ROW_LOCKED/행수1 유지 |
| 통합 base 계약 회귀 | **117/117·exit0**. YAML/공통 응답 계약 시험이며 공급가/F-2 실제 기능 구현을 뜻하지 않음 |
| DB/server typecheck·DB scripts/BE fixture ESLint·diff | 종료0 |

기존 /tmp 경계를 요구하는 보관 adapter를 수정하지 않고 새 소유 `/tmp/sellerorder-t27726-g09-*` 데이터/socket에서 실행했다. 과거 T277-26 클러스터/DB는 재사용하지 않았다. TCP 수신은 없고 합성 데이터만 사용했으며 실행 뒤 소유 PG를 정상 정지했다.

첫 준비 시 macOS 기본 tempfile 경로의 Unix socket이103bytes를 넘어 PG 시작에 실패했다. [시작 실패 입력/서버 로그](evidence/T277-17-core-final-v2-startup-failed-inputs.json)와 [실패 stdout/exit](evidence/T277-17-core-final-v2-startup-failed.log), [원문](evidence/T277-17-core-final-v2-startup-failed-commands.raw.json)을 보존했다. DB 시험은 시작되지 않았다. `/tmp`의 짧은 실제 전용 경로로 바로잡은 준비 재시도1회 후 위 검증이 모두 종료0이다. DB 시험의 같은 사유 반복은0회이며 무한/자동 재시도는 하지 않았다.

BE [작성자/원 patch 보존 기록](evidence/T277-17-core-be-author-consumption.json): 풀스택 원본 b60b5210966a4f1276ca145e9dd132f94cfbc808을211c79b15214e26c50c2a870e8cf5e645f297cbc로 `cherry-pick -x`했다. author/작성 시각·파일 바이트·stable patch-id 동일, 변경은 foundation fixture1파일뿐이다. 작성자 V1의16/16과 이 최종 코드 판의16/16은 각각 별도 실행이다. DB worker가 server fixture를 재작성하거나 런타임·enqueue 제약을 바꾸지 않았다.

G09-A/B/C/H의 이번 DB 저장/제약 범위와 해당 BE foundation 영향은 검증했다. D/E/F/G/I/J/K/L·다른 revision DTO, 실제 F-2 실행/연속 skip 판단/전체 페이지 checkpoint·연락처 서비스 인증/복호화/no-store/503·외부 API·운영/객체·백업/PITR·전체 파기/재가입은 미해소 또는 미실행이다. 동일 head 필수 CI/리뷰 전에는 PR ready/개발 총괄 검수 완료/전체 T277-17 완료를 선언하지 않는다.


## ff67447 원격 CI 실패와 접속·지문 표현 교정

조정자 msg_0230808bf82f와 [실제 원격 실패/step별 판정](evidence/T277-17-ci-ff67447-failure.json)의 run49148625021 head는ff67447과 같다. setup/unit/contract/build/e2e-smoke는 성공했지만 static/integration은 실패했다. integration은 기존52/G09직접22 뒤 실제 제한 로그인 assertion에서 중단돼 migration-checksum·보관 suite·schema/types·BE 후속 step은 **skipped**다. 이전 로컬 통과로 이 원격 미실행을 덮지 않는다. e2e-smoke는 브라우저 보류 표식이며 실제 브라우저 통과가 아니다.

원인: authority가 빈 `postgresql:///...?...host=...`에서는 WHATWG URL의 username 대입이 반영되지 않는다. pg-connection-string2.14.1 `index.js:40~47`은 query의 user를 먼저 읽고, pg8.23.1 `connection-parameters.js:57~63`은 이를 접속 설정으로 사용한다. 기존 helper는 빈 authority에서 user를 지정하지 못해 PGUSER의 CI 기본 사용자로 연결됐다. 명시 query user가 있으면 그것도 userinfo보다 우선하므로 둘을 함께 대조했다. 새 helper는 query user로 제한 로그인을 명시하고 **session_user assertion을 유지**하며 SET ROLE 전에 NOSUPERUSER/NOBYPASSRLS/NOINHERIT/NOCREATEROLE/NOCREATEDB와 허용 membership 정확히1개를 실제 catalog에서 추가 확인한다. 기본/superuser의 SET ROLE로 시험을 대체하지 않는다. [실제 PG17 두 DSN의 구/신 접속 재현](evidence/T277-17-ci-dsn-probe.json)은 기존 경로의 기본 사용자 접속과 교정 후 제한 로그인·cleanup 단일 membership을 모두 확인했다. BE fixture/CI/credential/권한 정책은 바꾸지 않았다.

pinned gitleaks8.30.1의 공식 Darwin archive/checksum을 검증하고 동일 ff67447 snapshot에 `dir --redact=100`을 실행해6건을 재현했다. [탐지 위치/rule/fingerprint·원본 artifact hash](evidence/T277-17-ci-ff67447-diagnosis.json)에 secret 원값 없이 기록했다. 모두 auth/owner-api/API 파일명을 dictionary key로 쓴 **고정 Git 파일의 SHA-256**이며 실제 파일 내용과 대조해 일치했다. 자격 정보가 아니다. 값/결과를 지우거나 allowlist를 추가하는 대신 path/sha256 record로 지문임을 명확히 표현했다. 원문은 ff67447 revision과 원본 hash로 보존하고 design.log 재현 코드의 입력 구조도 동등하게 투영했다. 이 교정 뒤 전체 현재 source snapshot의 같은 scanner는 탐지0/exit0이다. CI/config/보안 scanner/history를 수정하지 않았다.

이후 새 source 판에서 CI 형태의 빈 authority/PGUSER와 명시 userinfo+query user의 실제 역할/경합을 함께 검증한다. 이전 합친 source V2/BE16/16과 원격 실패·skipped는 과거 입력의 결과로 유지하며, 새 최종 V2/동일 head CI를 별도로 기록한다. 같은 사유 반복 상한과 기존3개 migration checksum·BE 원 author/patch는 유지한다.


## CI 원인 교정 source50800ca의 V2 결과

[새 입력 판·소스 지문/명령/exit](evidence/T277-17-core-ci-fix-v2-inputs.json), [stdout/exit](evidence/T277-17-core-ci-fix-v2.log), [원 stdout/stderr](evidence/T277-17-core-ci-fix-v2-commands.raw.json)에 고정했다. 새 소유 PG17.12/TCP 없음/합성 자료에서 **28명령 모두exit0**이다. CI 형태의 빈 authority+PGUSER를 기본 입력으로 사용했고, 명시 userinfo+query user의 다른 형태도 실제 제한 로그인/권한/경합6묶음을 별도로 통과했다. 두 형태 모두 session_user·current_user가 의도한 임시 로그인이고 NOSUPERUSER/NOBYPASSRLS/NOINHERIT/NOCREATEROLE/NOCREATEDB·허용 direct membership1개를 SET ROLE 전에 확인했다. 기존 GUC/권한 전환/manual 우회 거부는 유지했다.

나머지 필수 최종 로컬 검증도 같은 source에서 clean/history/checksum/drift/재실행·기존52/직접G09제약22·선행3개 자료 upgrade/FK OID/원 시각·부적합55000 rollback·사전 조사4항목0·schema/ACL/types89개·보관22/경합5·BE foundation16/16·계약117/117·타입/lint/diff까지 종료0이다. source 지문은 실행 전후 동일하고 소유 PG를 정상 정지했다. 이번은 실제 ff67447 CI 실패를 고친 새 source의1차 V2이며 같은 사유 반복0회다. 이전 macOS socket 준비 실패/이전 로컬 V2와 원격 skipped를 새 판 통과로 바꿔 쓰지 않는다.

새 migration/schema/BE runtime 의미는 바꾸지 않았고 기존 적용3개 checksum과 원 BE211c79b의 파일/author도 보존했다. source50800ca 뒤의 증거·문서 commit은 대상 source 지문 차이0을 확인한다. 새 원격 run/headSha·7잡과 contract/integration 실제 실행 로그·리뷰는 push 후 다시 확인하며 최종 녹색 전 draft/ready/검수 관문은 유지한다. 다른 G09/F-2/연락처 서비스/외부 API/운영·전체 파기/재가입 gate는 이전과 같다.


## 250e380 CI에서 이어 드러난 보관 upgrade adapter

[run49150185429 실제 상태/실패 근거](evidence/T277-17-ci-250e380-status.json)는 head250e380과 같다. static·setup/unit/contract/build/e2e-smoke6잡 성공으로 앞선 scanner/제한 로그인 문제는 해소됐고, integration이 보관 suite의 upgrade 경로까지 진행해 실패했다. contract job의 실제117건과 e2e-smoke 브라우저0건 표식을 완료 로그에서 확인했다. 이 상태는7잡 녹색이 아니며 보관 suite 이후 schema/types/BE 후속을 원격 통과로 세지 않는다.

원인은 verify-retention-upgrade.ts의 기존 사건 row_to_json 전체행 비교에 R51의 신규 `terminal_time_source:null` 키가 포함된 것이다. [새 PG17에서 같은 실패 재현](evidence/T277-17-ci-retention-upgrade-before.json)은 기존 모든 값이 같고 새 nullable 필드 하나만 추가됐음을 보여 준다. 기존 상태/원 사건 시각·actor·transaction/정책·ID/FK 값 변경이 아니다. adapter는 이 알려진 신규 필드만 분리해 NULL을 명시 assert하고 나머지 **모든 기존 필드 전체 deepEqual**을 유지한다. 다른 열을 무차별 제외하거나 DB 저장 제약/typed 출처를 추정해 시험을 통과시키지 않는다.

이 별도 실패 원인의 새 source에서 현재4개 migration을 실제 소비하는 CI 보관 회귀/직전판 upgrade/부적합 rollback/격리 restore를 포함해 검증한다. 과거 T277-26 동결3개 suite만을 따로 반복하는 것이 아니며 이전 로컬/원격 결과와 구분한다. migration/schema/BE 런타임·원 author patch/CI 파일은 그대로다. 실행과 새 head CI는 아래 후속에 고정한다.


## 보관 adapter 교정 source1b8ac22의 V2 결과

[입력·소스 지문/26명령/exit](evidence/T277-17-core-ci-adapter-v2-inputs.json), [실제 stdout/exit](evidence/T277-17-core-ci-adapter-v2.log), [원문 JSON](evidence/T277-17-core-ci-adapter-v2-commands.raw.json)을 보존한다. 새 소유 PG17.12/TCP 없음/합성 자료에서 **26개 상위 명령 모두exit0**이다. CI와 같은 현재4개 migration 보관 harness의 clean·initial up/down/up·직전 보안판 upgrade·부적합 원 사건 rollback 경로가 모두 통과했고 실제 pg_dump/pg_restore 격리 복원·합성 비민감 ID·PII 재제거/기한 불변·공개 기록 파기55000도 확인했다. 원 사건은 기존 모든 필드 deepEqual과 새 typed 출처 NULL을 각각 통과했다.

같은 source의 G09 V2도 clean/history/checksum/drift/재실행·기존52/G09직접22·두 DSN 형태 각각 실제 제한 로그인/권한·경합6묶음·선행3개 자료 upgrade/부적합55000·기존 FK OID/action·사전 조사4항목0·89개 schema/ACL/types를 통과했다. BE foundation16/16·계약117/117·타입/lint/diff도 종료0이다. 실행 중 source 지문 차이0, 기존3개 migration checksum과 원 BE author/파일은 보존했고 소유 PG는 정상 정지했다.

이 실행은 250e380 CI에서 추가로 재현된 신규 nullable 열의 이전 adapter 호환 원인을 고친 새 source의1차 V2다. 같은 사유 반복0회이며 scanner/권한 경계·DB 제약을 낮추지 않았다. 이전 ff67447·250e380 CI 실패/후속 skipped와 로컬 통과를 구분하고, 후속 문서 commit은 대상 source 지문 차이0을 확인한다. 해당 문서 commit796d163의 실제 run49151304484는7SUCCESS/contract117/BE16이었고 e2e는 브라우저0건 표식이다. PR32는 merge96e8b34로 병합됐다. 아래 R58 후속의 새 source/CI와 이 과거 판을 구분하며 다른 G09·F-2/서비스/운영 관문은 유지한다.


## R58에서 고정한 PR32의 병합/CI 결과

출처: PR32 head796d163e719cd0e02a934992ab927fb2b08e787c·merge96e8b34a9a615547145bb57dd6f4653a192c5472. [run49151304484](https://github.com/tom783/sellerOrder/actions/runs/49151304484)는 같은 head에서7SUCCESS였다. 실제 [contract](https://github.com/tom783/sellerOrder/actions/runs/49151304484/job/151198730922)는117/117, [integration](https://github.com/tom783/sellerOrder/actions/runs/49151304484/job/151198730943)은52/G09직접22·제한 역할/경합·checksum/보관suite/격리restore·schema/type89·BE16/16을 실행했다. [e2e-smoke](https://github.com/tom783/sellerOrder/actions/runs/49151304484/job/151198731085)는 브라우저0건 보류 표식이며 실브라우저 통과가 아니다. 앞의 원격 대기 문구는 당시 검증 과정의 기록이며 이 결과로 대조한다.

이는 병합된 이전4migration 판의 결과다. 고정 maina8fedb3에서 시작한 TRN-ORD-34/preflight/runbook 후속은 [별도 검증](T277-17-r58-verification.md)에 새 source/head·CI를 기록하며796d163의 성공을 재사용하지 않는다. 다른 G09/운영·27/29·전체 파기/재가입 gate는 유지한다.
