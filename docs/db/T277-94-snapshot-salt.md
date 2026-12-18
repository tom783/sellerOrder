본 것: /Users/hellground/orca/workspaces/sellerOrder/T277-94-snapshot-salt@tom783/T277-94-snapshot-salt:5918d3d(clean) · 커밋 2026-12-19 03:22 · 빌드 지정 안 함 · 관찰 2026-12-19 03:22 KST

# T277-94 조회 snapshot 솔트·정리 검증과 BE 인계

기준은 PR101 병합 `6946765a20c040e533083a799685237d3c819174`, [R154 최종 승인 원문](https://github.com/tom783/sellerOrder/pull/101#issuecomment-7848772658), T277-94/T277-88 카드와 R155 공동 브랜치 합의다. R154 전문을 한 번 요청했고 처음에는 조정자 중단 알림에 따라 승인 코멘트 범위의 조사/작성만 이어갔다. 후속 R156 전달 전문을 받은 뒤 정확한 길이/형식은 DB 작성 제안·독립 검수 대상이고900초/24시간/400·410 불변임을 확인했다.

현재 상태는 **DB 파일 구현·로컬 전체 V2 성공**이다. clean 검증 코드 `c08110611fc1e7de9f8a2b379abe71d628ab8ecd`에서32명령 모두0이며 실행 후 [소스 SHA/기존12판 대조](evidence/T277-94-final-source-check.json)의 차이는0이다. 첫 전수는 검증의 고정12개 이력 단언에서 실패했고 관련 검증만 교정한 뒤 재실행1회에 성공했다. 공동 [PR #103](https://github.com/tom783/sellerOrder/pull/103)은 12/19 03:22 KST에 초안/head `960daf660e6cd01d65a1262762e11af577214aca`로 확인했다. 운영 실행·BE 실제 HTTP 인수·DB 증분을 넣은 최종 head CI7잡·개발 총괄 독립 DB 검수는 미완료다. 지정 원본 checkout/BE 작업 공간·API DTO/서비스/repository/writer/fixture·CI/인프라·wiki는 수정하지 않았다. DB 검증 파일 안의 합성 자료만 변경했다.

## 변경·원인과 계약

기존12판은 root에 솔트가 없었고 만료 cleanup이 root를 지워 새 솔트를 뒤늦게 추가하더라도 tombstone에서 현재 요청을 재해시할 수 없었다. 새13판은 신규 root에 BE CSPRNG 32바이트 솔트를 의무화하고, 만료에는 payload/원 actor·가림·표시/생성 자료만 제거한다. root의 최소 메타데이터·salt와 token 검증 기록을 forget_at까지 유지하고 root 삭제 CASCADE로 함께 지운다. 새 키·환경변수/확장/큐/cron은 없다.

정확한 SQL/codec/발급·reader/writer·혼합판·순서는 [DB.md §18.6](../contracts/DB.md#186-t277-94-솔트요청-재해시-고정-계약--r154)이 정본이다. 새 SQL은 `packages/db/migrations/20261219030000_read_snapshot_fingerprint_salt.sql`이며 기존12판 SHA-256은 [고정 입력](evidence/T277-94-inputs.json)과 일치한다. schema.sql/schema-security.json과 database.ts는 실제 PG17.12 catalog에서 생성했다.

| 항목 | 전후·현재 제안 |
| --- | --- |
| root 솔트 | 없음 → request_fingerprint_salt bytea32 / Node Buffer32, 매 독립 root에서 node:crypto randomBytes(32), 재사용 UNIQUE·길이/NULL/판·불변 guard |
| 판 | 기존 무표식 → 기존1/saltNULL, 신규2/필수 salt. 기존 hash/TTL/이미 parent 없는 기록 추정 이관 없음 |
| binding | UUID·기간·sort4열 → 같은4열+salt/판6열. 저장 hash는 반환하지 않고 앱 token hash SELECT/SELECT *도 회수 |
| 만료 | root 삭제 → payload 제거·개인식별/표시/생성 필드 NULL, 최소 root salt 유지. raw root/token은 actor RLS로 숨기고 helper의 현재 scope 검증 뒤 salt만 내부 소비 |
| forget | 분리 token별 삭제 → 정리된 root별 salt/모든 token CASCADE 공동 삭제, 기존 분리 판1 token도 동일 끝단 삭제 |
| 경합 | parent 선잠금 유지. 잠금 후 payload가 제거됐으면 fresh clock/만료를 raw actor NULL 검사보다 먼저 판정해 정당410 유지 |
| 적용 | 구/new 조회 writer 혼합 발급 불가. 조회 발급/cleanup drain→13판→catalog/type→같은 묶음 BE HTTP 인수→개방/cleanup 재개 |

기존 행의 `forget_at`을 채우기 위한 트리거 일시 해제는 버전이 부여된 `20261219030000_read_snapshot_fingerprint_salt.sql` 내부에서만 사용하며, 앱 실행·일반 정리·마이그레이션 외 수동 작업에서는 사용하지 않는다.

솔트는 비밀 키가 아니다. snapshot별 사전 계산/같은 검색어의 공통 지문 사용을 분리하지만 salt+hash를 모두 읽은 공격자의 개별 사전 대입 방지까지 보장하지 않는다. DB는 전달받은 request hash가 현재 HTTP에서 계산됐는지 판별하지 못한다. BE의 실제 소비/HTTP 회귀가 보안 인수다.

## 승인 API의 operation별 codec 대조

입력은 승인 main의 [API.md §16·17](../contracts/API.md)·[OpenAPI](../contracts/openapi.yaml)다. q는 listProducts의 trim→NFC→Unicode 기본 소문자이며 생략/null과 명시 빈 값400을 구분한다. 상품/sales sort의 생략은 urgent_first, 연속 페이지에서 생략된 sort만 최초 binding을 복원한다. task scope 기본all은 OpenAPI 명시값이다. salesChannel 문자열/선택 groupBy에 새 trim·NFC·기본값을 만들지 않는다. 기간은 기존 parser/pg Date codec이 사용하는 실제 유효 시각과 동일한 UTC ISO 형식으로 재해시하고 별도 기간/정밀도 정책을 추가하지 않는다.

| operation | 14칸 배열에서 현재 실효값으로 채울 칸 | 나머지 |
| --- | --- | --- |
| listProducts | home namespace UUID, 정규 q, 유효 from/to, salesChannel, groupBy, sort, homeFilter | filter/scope/category=null |
| listListingConnectionRows | 독립 SCR namespace UUID | q·기간·판매처·groupBy·sort·모든 task/home 필터=null |
| listHomeTasks | home namespace UUID, 필수 filter, 실효 scope=all/unrelated, 선택 category | q·기간·판매처·groupBy·sort·homeFilter=null |
| listHomeDispatches | home namespace UUID | 모든 검색/표시기간/정렬/필터 칸=null |
| listHomeProductSales | sales namespace UUID, 유효 from/to, 실효 sort | q·판매처·groupBy·homeFilter·task 필터=null. 최초 product_sales namespace 지문만 scope=null |

operation은 HTTP operationId이고 DB token kind와 구분한다. home/SCR namespace 자체는 기존대로 request=NULL이다. 일반 목록 cursor의 보존 시간은 이 변경으로 승인/변경하지 않는다. limit는 지문에서 빼며 함께 보낸 UUID/명시 기간·sort·q를 저장값으로 덮어쓰지 않는다. 날짜 기본/최초 binding 복원은 DB.md의 순서를 따른다.

BE가 같은 바이트를 계산하는지 비교할 [고정 합성 벡터](evidence/T277-94-codec-vector.json)를 Node26.15.0의 crypto로 계산해 남겼다. saltHex는 원시32바이트로 decode해서 사용하며 실제 발급에서 이 고정 솔트를 재사용하지 않는다.

## 로컬 환경과 실행

- 격리 실제 PostgreSQL17.12(Homebrew 원본 실행 파일을 task 임시 디렉터리로 재배치), Node26.15.0, pnpm12.29.0, dbmate2.39.0.
- 매 실행 `/tmp/sellerorder-t27726-t277-94-*`의 새 cluster·Unix socket, `listen_addresses=''`, TCP 미수신. 다른 DB/포트/컨테이너 종료·재사용 없음. 각 실행 종료 후 자기 pg_ctl stop 결과를 기록했다.
- 생성 catalog는107개 업무 표·history13판이다. pg bytea=Buffer, bigint/xid8=string, timestamptz=Date를 유지한다. root actor/visibility의 SELECT nullable과 신규 INSERT 필수 타입을 분리했다.
- 작업 중 V1만 실행했고 전체 V2 첫 실행 뒤 검증 이력의 고정값 원인을 교정했고 clean c081106에서 재실행1회·32명령 모두0이다. V2 재실행 한도는 같은 사유2회까지이며 V1/환경 사전 점검과 구분한다.

실행 명령은 Node26.15.0 PATH에서 `python3 packages/db/scripts/verify-read-snapshot-suite.py <label> --task T277-94 [--record|--v2] --pg-source /opt/homebrew/Cellar/postgresql@17/17.12`다. `--record`는 격리 catalog에서 생성 파일을 기록하며 운영 실행 옵션이 아니다.

| 실행/증거 | 실제 결과·원인 |
| --- | --- |
| [V1-01 JSON](evidence/T277-94-salt-v1-01.json) · [로그](evidence/T277-94-salt-v1-01.log) | 새 SQL·빈 DB/기존 snapshot 시험 성공 뒤 새 시험의 cleanup 문맥에서 app/owner 전용 fixture helper를 사용해 assertion 실패. 제품 SQL 결함이 아니며 검증 begin을 역할별 GUC 설정으로 교정 |
| [V1-02 JSON](evidence/T277-94-salt-v1-02.json) · [로그](evidence/T277-94-salt-v1-02.log) | 14명령 모두0. 초기 솔트/판1 이관·권한·보존 시험. 이후 forget 후보의 SKIP LOCKED와 독립 루트/복수 cursor 시험을 보강 |
| [V1-03 JSON](evidence/T277-94-salt-v1-03.json) · [로그](evidence/T277-94-salt-v1-03.log) | 14명령 모두0. forget 잠금 먼저 건 root를 건너뛰고 다른 root 삭제, 여러 cursor 공동 삭제 포함. 이후 원 기존 시험의 입력을 고정14칸 codec과 맞추고 비변경 함수 OID/ACL·정리 상한 assertion 추가 |
| [V1-04 JSON](evidence/T277-94-salt-v1-04.json) · [로그](evidence/T277-94-salt-v1-04.log) | 최종 작성 파일에서12명령 모두0, 기존12판 checksum·PG17.12 upgrade·제약/경합/정리·schema/권한/type 차이0 |
| [V1-05 JSON](evidence/T277-94-salt-v1-05.json) · [로그](evidence/T277-94-salt-v1-05.log) | 고정12개 이력 단언을 현재 파일/version 집합 대조로 교정 후13명령 모두0. 양식 upgrade의 기존 자산/동결판/함수 보존과 신규13판 및 schema/type 일치 |
| 정적 사전 확인 | 변경 DB TS eslint·DB typecheck 성공. 최초 workspace typecheck는 연결되지 않은 package symlink로 실패했고 frozen-lockfile 설치 후 성공, lockfile 변경0. 사용하지 않는 시험 import도 제거했다 |
| [전체 V2-01 JSON](evidence/T277-94-salt-v2-01.json) · [로그](evidence/T277-94-salt-v2-01.log) | clean e9a0f24에서13명령 중 db:verify:migrations 실패. 전체 DB 제약/신규 솔트·schema/type 성공 뒤 verify-supplier-template-upgrade.ts의 하드코딩12와 실제13이 불일치. 제품 SQL/이관은 정상. 현재 적용 파일의 정렬된 version 집합과 history를 정확히 대조하도록 교정하고 V1에도 해당 upgrade를 추가. 실패 원출력 보존 |
| [전체 V2-02 JSON](evidence/T277-94-salt-v2-02.json) · [로그](evidence/T277-94-salt-v2-02.log) | clean c081106에서32명령 모두0. 빈DB/직전12판·initial upgrade·제약/경합/기존 보존 restore·DDL/ACL drift·107표/history13·schema/type·lint/typecheck·audit/static·unit173·통합44·계약387·build·기획/CI scope 성공. 실행 후 source SHA 차이0; 전체 실행2회/같은 사유 재실행1회 |

V2-02 JSON의 명령별 원출력/종료코드는 그대로 보존했다. 커밋용 표시 로그는 pnpm/빌드가 붙인 줄 말미 공백만 제거했고, 새 증거까지 포함한 staged diff --check를 따로 확인했다. 검증 소스/판정은 바꾸지 않았다.

DB 회귀 SALT01은 PR101 12판 checksum·live/분리 tombstone upgrade와 기존 요청 hash/기간/forget 무변경, 이관 재실행·판1 현재 요청 재검사, 기존 비변경 함수 OID/본문/ACL 보존을 확인한다. SALT02는 crypto32바이트64개와 같은 요청의 서로 다른 지문·SQL/Node 바이트 동치, 누락/NULL/0/31/33바이트·솔트 재사용·신규판1·불변 변경·앱 hash SELECT 거부를 확인한다. SALT03은 정리 전/후 범위400/정당410·payload/actor/가림 제거·RLS/helper 가시성·다른 actor/tenant·forget 논리400/물리 공동 삭제·잠금 skip·기존 orphan 정리를 확인한다. 기존 RS01~08의 최초900초·SCR/home 독립·제약/완결성·생성40P01/40001 전체 rollback과 읽기/정리 경합도 함께 실행했다.

## BE 인수 체크리스트 — DB 단위 시험으로 대체 불가

1. 신규 home/SCR/sales root마다 randomBytes(32) 전달, 최초 root RETURNING salt/판·기간 사용, cursor의 salt 재생성0. CSPRNG 오류/불변 제약 실패는 전체 생성 rollback, UUID commit 전 미발급.
2. 현재 인증/동의/종료/fence·권한/활성/가림→binding→생략만 복원→현재 q/필터의 canonical14칸→salted SHA256→lock의 순서를 실제 HTTP/DB에서 관찰. 저장 request_digest/scope_digest SELECT·SELECT *가 없고 반환 hash를 lock에 그대로 재전달하는 경로0.
3. 현재 q/기간/sort/homeFilter/task filter/scope/category·함께 보낸 snapshot UUID를 바꾼 요청400, 다른 actor/seller/namespace/visibility400. 잘못된 문법의 기존400 BAD_REQUEST·401/403 우선순위 유지.
4. 같은 q/범위의 서로 다른 root는 salt/지문이 다르고, 같은 root/범위 재조회와 limit 변경은 원 기간/순서/만료를 연장하지 않음. NFC/대소문자·공백·날짜 정규 표현은 승인 API의 실효값과 일치.
5. 유효 같은 범위200, 만료+24시간 안 정당한 같은 범위410·바뀐 범위400, payload 정리 후에도 helper가 같은 salt/기간/sort를 주고 현재 요청 재해시로 같은 판정. DB 검증만 성공한 상태를 실제 공급자 인수로 쓰지 않음.
6. forget_at 도달 후 cleanup 전에도400, cleanup 뒤 root salt·namespace/cursor hash·scope/기간/정렬 기록 모두0. home/SCR 별도 수명과 다른 tenant/유효 root 보존 확인.
7. legacy1은 원 writer의 codec으로 현재 요청 재해시, helper saltNULL/판1을 새 salt로 오해하지 않음. 신규2는 반드시 salt32. 원 codec 소비 불가인 reader/구 writer를 혼합 개방하지 않음. 시험/운영 기존 행0 여부는 집계로 확인.
8. token 조회를 허용 열의 명시 SELECT로 전환하고 payload 정리 뒤 직접 row가 안 보인다고 미발급400으로 단정하지 않음. binding을 먼저 사용해 정당410을 보존. root nullable SELECT 타입을 현재 살아 있는 잠금 결과 뒤에서 좁혀 소비.
9. 정리/읽기 parent 잠금 경합·생성40P01/40001의 전체 rollback·최초 포함3회/소진503, 현재 coverage/Q01·Q03·Q04 정본/합계·원 예외ID 집계 보존. 독립 DB 검수·HTTP와 같은 공동 PR head의7잡 성공 후 최종 인수.

## 미실행·한계·최종 전달

운영 migration·도메인/기존 snapshot 원문 재구성·운영 분포 부하/backup restore·실제 HTTP/브라우저·공동 PR의 최종 head CI·개발 총괄 독립 DB 검수는 이번 DB 시험의 결과가 아니다. 합성64개 무중복은 통계적 무작위성 증명이 아니며 생성 책임과 DB 제약을 함께 소비한다. 공개 API·일반 cursor의 새 보존 규칙을 만들지 않았다.

R155에 따라 이 전용 브랜치를 일반 push하고 BE가 작성자 커밋을 순서대로 cherry-pick한다. 별도 PR을 열거나 공동 BE 브랜치/폴더를 수정하지 않는다. 최종 ref·정확한 작성 커밋 순서와 V2 결과는 작업 종료 보고에서 고정한다. 원장 종료/차단·최종 독립 검수·병합은 조정자 소유다. SCR-05 외부 상품 ID 원문 payload는 별도 승인된 T277-96 신규 증분이며 이 솔트 migration에 넣지 않았다.

핵심 가치 점검: 상품 중심 목록·상품/옵션/판매처 관계·상품별 행동·모르는 금액 표현·원 예외 집계는 변경하지 않았고 조회 저장/판별만 보강했다. 화면·기획 정책 변경은 없다.


## 가져갈 작성 커밋 순서

원격 ref는 `refs/heads/tom783/T277-94-snapshot-salt`다. BE가 아래 순서로 cherry-pick하고 DB 파일 충돌이 있으면 DB 작성자에게 제안/해결을 요청한다. 별도 DB PR은 열지 않는다.

1. `e9a0f24e7f23f5d1e2120bdff28dae532afb4423` — DB.md §18.6·새13판 SQL·catalog/schema/type·솔트 및 기존 snapshot DB 회귀/V1 근거.
2. `c08110611fc1e7de9f8a2b379abe71d628ab8ecd` — 양식 upgrade 검증의 고정12개 단언을 정렬된 실제 version 집합 대조로 교정, V1 추가·첫 V2 실패 원출력·BE codec 합성 벡터.
3. `5918d3df276711c8ca3577ee9c4fd810903eb069` — 최종 V2-02 성공/원출력·소스 대조와 BE 인수 보고를 추가한 기록 전용 커밋.
4. 공동 PR #103 관찰·이 인계 순서만 갱신하는 기록 전용 최종 커밋 — 정확한 SHA는 최종 worker_done의 push ref/head와 함께 전달한다. 3·4의 검증 소스/SQL은 c081106과 동일하다.

공동 PR의 최종 head는 BE 인수·별도 증분 뒤 달라지므로 이 로컬 V2 성공을 그 head의 CI 성공으로 대신하지 않는다. BE 실제 HTTP/DB 회귀·개발 총괄 독립 DB 검수·최종 head7잡 성공 후 최종 공동 인수한다.
