본 것: /Users/hellground/orca/workspaces/sellerOrder/T277-36-supply-cost@tom783/T277-36-supply-cost:90a37de(dirty 28) · 커밋 2026-12-14 08:32 · 빌드 지정 안 함 · 관찰 2026-12-14 08:47 KST

# T277-36 공급가 저장·PR37 후속 검증 기록

주인: 데이터베이스 설계. 입력판은 `06089f3`(SQL 7개), 승인 검토판은 `90a37de`/proposal SHA `df7b6c6` 및 [R67 원문](evidence/T277-36-r67-approved.md)이다.
이 기록의 V1은 각 로그의 실행 HEAD + source SHA 목록을 함께 읽는다. 최종 V2·동일 head CI는 아래에 별도로 기록한다.

## 현재 실행·미실행

| 실행 | 실제 결과·근거 |
| --- | --- |
| 사전 대조 | [고정 입력 JSON](evidence/T277-36-review-inputs.json): 기존7개 git blob/현재 파일/schema-security 배열 일치, API6 두 파일 바이트 일치, PR37 원문 직접 조회 |
| supply-v1-01 | [JSON](evidence/T277-36-supply-v1-01.json)·[로그](evidence/T277-36-supply-v1-01.log). 새 PG17.12에서8개 적용·schema/types 생성·공급가/경합/7→8 업그레이드 모두 exit0 |
| followup-v1-01 | [실패 원문](evidence/T277-36-followup-v1-01.json): 다른 user 시험이 assignment_state 열 INSERT 권한에 먼저 거부돼 목표 guard에 미도달. 권한을 늘리지 않고 DB 시험 입력에서 해당 열을 생략하고 기존 ambiguous DEFAULT를 소비하도록 교정 |
| followup-v1-02 | [JSON](evidence/T277-36-followup-v1-02.json)·[로그](evidence/T277-36-followup-v1-02.log): PR37 세 명명 범주/네 표적 변이·정상 대조군, 기존 직접 제약52개, DB typecheck/eslint exit0 |
| strengthened-v1-01 | [JSON](evidence/T277-36-strengthened-v1-01.json)·[로그](evidence/T277-36-strengthened-v1-01.log): 실제 root 집합 변화→명명40001·재시도/판매판 단일 증분, CHECK 조합·임시표 위장·동률/역행·최초0원/소급·checksum 배열 거부 시험 exit0 |
| upgrade-v1-01 | [JSON](evidence/T277-36-upgrade-v1-01.json)·[로그](evidence/T277-36-upgrade-v1-01.log): 영향 migration 하네스 전체(초기판/4→8/5→8/고정6→7/7→8·drift/down)·BE integration16/16 skip0·schema 차이0 |
| reader-v1-01 | [JSON](evidence/T277-36-reader-v1-01.json)·[로그](evidence/T277-36-reader-v1-01.log): numeric-only reader 자료 호환 조건이 clear 전true/후false, µs 조회 실제 실행계획·DB typecheck/eslint exit0. 합성5판 계획으로 운영 성능을 보장하지 않으며 보조 index는 추가하지 않음 |
| 최종 V2 | clean 실행 코드 **136c4172267763dfb7b1953ab104eb5dcef4b71c**, [계획](evidence/T277-36-g11-v2-plan.json)·[실제26명령 JSON](evidence/T277-36-v2-01.json)·[표시 로그](evidence/T277-36-v2-01.log). **첫 V2 1회, 26/26 exit0**, BE16/16·skip0, 계약117/117, 단위21건, DB/경합/upgrade/보관·schema/types·lint/typecheck/build·기획 투영·CI Python·audit/OpenAPI 성공 |
| 실행 코드 보존 | [최종 source 증거](evidence/T277-36-final-source.json)에 실제 시험 파일 전체 SHA·기존7개 checksum·클러스터 종료0을 고정. 이후 실행 증거/문서/도구 위키 기록만 추가하며 SQL·DB 시험·BE 코드 바이트를 보존 |
| native 보안 V1 | [최초 탐지25건](evidence/T277-36-security-v1-01.json)은 파일명 옆 출처 hash/API 커밋 필드의 generic-api-key 탐지. [정리 기록](evidence/T277-36-provenance-format.json)처럼 file/sha256 분리·계약 커밋 필드 명료화 후 [재검사0건](evidence/T277-36-security-v1-02.json). 실제 SQL/실행 stdout/stderr/검사 기준 불변, ignore/예외 추가 없음 |
| 동일 head CI | PR의 현재 headSha와 일치하는 필수7잡 run을 별도 확인하여 PR 본문/댓글에 기록한다. 로컬 V2를 CI 성공으로 부르지 않는다. |
| upstream 통합 V1 | [증거](evidence/T277-36-integration-v1-01.json): PR38의 승인된 API 문서 보강을 작성자 이력과 함께 통합한 뒤 계약118/118·OpenAPI·checksum 배열 검사 exit0. V2의 SQL/DB 시험/앱 실행 파일 SHA 전부 동일. [전체 준비판 native 보안 재확인](evidence/T277-36-security-v1-03.json) 탐지0 |

모든 실제 PG 시험은 새 `/tmp/sellerorder-t27726-t27736-*` 작업 클러스터, 로컬 trust/host reject·TCP 수신 없음·전용 Unix socket·합성 데이터다.
기존 보관 하네스의 전용 `/tmp/sellerorder-t27726-*` 허용 규칙을 유지하도록 경로 prefix를 사용한다.
환경 guard가 실제 DB명/선언 URL/PG17/inet_server_addr NULL/listen_addresses를 확인한다. 두 app 세션은 서로 다른 non-superuser LOGIN NOINHERIT이며 실제 pg_blocking_pids/Lock 대기를 확인했다.
각 실행 끝에 본인 클러스터를 fast 종료했고 종료 exit은 표시 로그에 남겼다. 운영 DSN·실사용 데이터·외부 카카오·운영 backup/restore·물리 잔존·브라우저는 미실행이다.

## 요구별 확인 범위

| 요구 | 실제 DB 시험 |
| --- | --- |
| 최초/비움/0원/재입력 | 미입력0행·NULL 시각, 최초 숫자/최초0원 1회 소급, 후속 값/clear/재입력의 µs 직전·정각·이후 결제 구간, paid_at NULL 모름 |
| R67 동일 입력 | 같은 숫자·0원·반복 clear 모두 시각/이력/revision 유지, cleared→같은 숫자는 실제 변경. 오래된 판의 clear는 CAS 거부 |
| 경합·시각 | 최초 입력 단일 승자·rollback 경쟁자 최초 승격, clear/value 양 순서, 동일 입력 무변경 경합, 늦은 transaction 시작 뒤 root 대기·fresh 시각, root 집합 변화·재시도 |
| 기존7→8 | 기존 값/0원/ID/recorded≠effective/원 FK·pin·초기 소급 보존, legacy NULL/new SUPPLY-COST-1 분리, 최초판 부재 preflight55000 전체 rollback, down55000·이력 유지 |
| 저장/권한 | 분기 CHECK·안전 정수·다른 seller·app INSERT/UPDATE·private helper 호출 거부, owner 직접 우회·동명 임시표 위장 거부, 같은 판매 부분집합 집계 |
| PR37 시험 공백 | G11-INBOX-GENERATION-CAS, G11-LOCK-OTHER-USER, G11-CLOSURE-USER-IMMUTABLE의 첫 종료 참조 NULL/현재 연결 NULL. SQLSTATE+함수명+메시지 확인, 정상 대조군 commit. 네 표적 변이 각각 해당 이름 시험 실패, 원 함수/OID/ACL/search_path·참조/T/due 복원 |
| checksum | `{file,sha256}[]` 8개·실제 SQL, 구 객체/중복/역순/경로/잘못된 digest 거부. 기존7개 원본은 사전 대조와 upgrade에서 반복 검증 |

원 결과 재생은 DB가 반환한 원 판/불변 이력 ID 및 무기록 NULL 참조의 복원 가능성을 확인했다. 실제 commands.ts의 참조 보존·HTTP/웹 재생은 MAP-3 후속이다.
auth.ts→so_assert_auth_access, owner 요청 principal·지문 헤더 전환은 T277-37이다. 이 DB 검증에서 BE auth/fixture를 바꾸지 않는다.

최신 main은 조사 뒤 `d4c664a`(PR38)로 이동했다. [지정 입력과의 실제 비교](evidence/T277-36-main-drift.json)는 API.md/OpenAPI의 R67 동일 숫자 무변경 명시와 wiki/log.md뿐이며 DB/BE/시험 코드 차이는0이다. 지정 DB 입력 `06089f3`·승인 의미를 유지한다.
PR 준비 시 `work project wiki-flush sellerOrder --into <본인 워크트리>`가 T277-41 대기1줄을 추가했다. 수기 위키 편집·원장 done은 하지 않았다.
이 줄과 최신 main의 T277-34 도구 기록이 같은 EOF에서 충돌하므로 일회성 Git union driver로 자동 병합했다. 양쪽 모든 줄·각 한 번 보존을 확인했고 저장소/전역 attribute 설정은 변경하지 않았다. API/OpenAPI·BE의 최종 PR 차이는0이며 지정 DB 입력을 교체하지 않았다. 원격 CI는 이 통합된 PR head를 기준으로 받는다.

## 검증 등급과 인수

작업 중은 V1 영향 시험이다. 저장 제약 변경의 최종 V2는 구현 source를 clean commit으로 고정한 뒤1회 실행했다.
같은 사유 V2 재실행2회 한도, 실행 실패/skip 수와 알려진 AUTH-1 한계를 숨기지 않는 기준을 유지한다.
보안 Docker/amd64 이미지/Caddy는 동일 head 원격 CI와 구분한다. e2e-smoke의 브라우저 미구현 표시 성공은 브라우저 시험 성공이 아니다.
실제 적용 순서·role 조건·소비자 개방 관문은 [인계/runbook](T277-36-supply-cost-handoff.md)에 있다.
T277-27/29·전체 파기55000·실제 전체 파기 전 재가입 차단·운영 미실행을 유지한다.
