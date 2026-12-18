본 것: /Users/hellground/orca/workspaces/sellerOrder/T277-96-snapshot-identity@tom783/T277-96-snapshot-identity:93162be981d1bf869682c1f14323f385a6451724(clean V2 소스) · 입력 PR101 6946765a20c040e533083a799685237d3c819174 / R159 · 선행 T277-94 4635a2c451cd2f6d76bebbd8efb487cf50d53794 · 최종 원격 기록 head는 worker_done에서 고정한다.

# T277-96 SCR-05 외부 상품 ID 원문 저장·PG 검증·BE 인계

현재 상태는 DB 파일 구현·로컬 최종 V2 32명령 성공이다. 이 문서는 DB 작성/로컬 검증 증거다. 원장 T277-96·항목377의 done, 공동 PR 최종 승인, 운영 실행·병합·배포를 뜻하지 않는다. 원본 checkout과 다른 BE 작업 공간·repository·서비스 transaction·API.md·앱 fixture/seed·HTTP 회귀·CI/인프라는 수정하지 않았다. 최종 응답 모양은 승인 API §16을 유지하므로 API author 수정은 현재 필요하지 않으며, BE가 응답 필드/설명 변경을 발견하면 같은 공동 PR에서 API author 수정과 독립 API 검수를 받아야 한다.

## 입력·원인·DB 판단

R159 전문과 필수 db-schema/migration-playbook, dev-rules, work-protocol/team-dev/verification, PROJECT.md·wiki/index.md·CORE_VALUE를 대조했다. 최초에는 최종 솔트 입력이 없어 독립 조사 뒤 조정자에게 한 번 요청하고 멈췄다. 후속 확정 전달을 받은 뒤 `git fetch origin tom783/T277-94-snapshot-salt`와 `git rev-parse origin/tom783/T277-94-snapshot-salt`로 최종 SHA `4635a2c451cd2f6d76bebbd8efb487cf50d53794`를 확인하고 자기 브랜치를 그 계보로 fast-forward했다. 미커밋 파일/중간판·선행 검증 증거를 새 증분의 성공 근거로 소비하지 않았다.

기존 저장은 representative_listing_id FK·정확키 digest·표시/옵션 원문을 보존했지만 외부 상품 ID 원문은 보존하지 않았다. listing의 external_product_id는 mutation guard가 고정하지 않으며, 변경 후 현재 listing을 읽으면 최초 ListingConnectionIdentity를 재생할 수 없다. 새14판 `20261219040000_read_snapshot_connection_identity.sql`은 payload에 `external_product_id text COLLATE "C"` 하나를 추가하고 최초 원천 exact 비교를 의무화한다. 원본13판 SQL은 보존했다. 정본 계약은 [DB §18.7](../contracts/DB.md#187-t277-96-scr-05-identity-원문-고정--r159)이다.

| 항목 | 구현·검증 경계 |
| --- | --- |
| 원문 위치 | external_id payload 새 열에만 원문. root/token/tombstone/members에 새 원문 열/사본 없음. 기존 payload DELETE와 RLS 유지 |
| 최초 검증 | 같은 root build_xid의 대표 source/domain/원문/상품명/옵션과 전체 member 정확키·상태 대조. 누락/NULL/가짜·trim/NFC/소문자 변화 거부 |
| 고정 | source ID/옵션/상품명을 바꿔도 같은 snapshot의 보존 값·domain·digest가 같음. owner UPDATE와 앱 UPDATE 모두 거부 |
| 기존 행 | nullable ADD COLUMN/default 없음·backfill0. 12판 snapshot→13판→14판 및 13판 snapshot→14판 단계 시험 |
| 옵션 | 기존 option_text NOT NULL·원천 대조·불변 UPDATE guard로 이미 고정됨. 새 옵션 열 불필요. 빈값/공백/전후공백/NFC·NFD/A·a를 별개 값으로 PG 확인. raw_name 상품명/옵션 변경 뒤 기존 payload 유지 |
| 오류 | CHECK/NOT NULL의 실패 tuple 전에 입력을 검증하고 SCR-05 분기의 잘못된 UUID cast 등의 상세를 SQLSTATE 보존 일반 오류로 정제. app 및 격리 superuser 실제 오류 필드의 합성 원문 노출0 |
| 선행 보존 | guard의 SCR-05 분기 외 솔트/판·만료 scrub·token 순번 제거 동작 유지. binding/lock/cleanup 등 모든 비변경 함수 OID/본문/권한·설정/신원 불변. root/token의 salt·binding6열·TTL/정리도 실제 기존 회귀로 확인 |
| 생성 산출물 | 실제 PG17.12 catalog에서 schema.sql/schema-security.json/src/database.ts 생성. 새 열 SELECT string|null / INSERT string|null 명시 / UPDATE never. 기존 root actor/visibility SELECT nullable·INSERT 필수 및 salt SELECT nullable/INSERT Buffer 필수 유지 |

일반 SQL 구문·typed parameter 변환 전 오류, 원문 parameter 로깅까지 DB trigger가 숨긴다고 보장하지 않는다. BE는 parameterized query와 기존 안전한 오류 매핑을 사용하고 DB 오류 객체/detail/SQL parameter를 일반 로그/HTTP로 복제하지 않아야 한다. 작은 합성 데이터로 운영 성능·무잠금 migration·디스크 안전 삭제를 보장하지 않는다.

## 환경·실제 명령·사례

Node26.15.0·pnpm12.29.0·dbmate2.39.0·PostgreSQL17.12(Homebrew, arm64)다. 고정 Node PATH에서 frozen-lockfile 설치를 했고 lockfile 변경은 없다. 각 실행은 새 `/tmp/sellerorder-t27726-t277-96-*` cluster·고유 Unix socket이며 TCP listen_addresses는 빈 값이다. 검증 helper가 실제 DB명·PG17·Unix socket·TCP 미수신·app/cleanup LOGIN의 NOSUPERUSER/NOBYPASSRLS/NOINHERIT·권한을 확인한 뒤 합성 자료만 쓴다. 포트5432는 각 전용 socket에서만 쓰며 타 서버/공유 DB를 재사용하거나 종료하지 않는다. DSN/비밀은 출력하지 않는다. 종료 때 자기 pg_ctl만 stop한다.

공통 명령은 아래이며 `--record`는 격리 catalog 생성에만 사용한다. 운영 명령이 아니다.

```sh
PATH=/Users/hellground/.nvm/versions/node/v26.15.0/bin:$PATH \
python3 packages/db/scripts/verify-read-snapshot-suite.py identity-v1-01 --task T277-96 --record --pg-source /opt/homebrew/Cellar/postgresql@17/17.12
PATH=/Users/hellground/.nvm/versions/node/v26.15.0/bin:$PATH \
python3 packages/db/scripts/verify-read-snapshot-suite.py identity-v1-02 --task T277-96 --identity-only --record --pg-source /opt/homebrew/Cellar/postgresql@17/17.12
PATH=/Users/hellground/.nvm/versions/node/v26.15.0/bin:$PATH \
python3 packages/db/scripts/verify-read-snapshot-suite.py identity-v1-03 --task T277-96 --identity-only --pg-source /opt/homebrew/Cellar/postgresql@17/17.12
```

| 실행 | 실제 결과·증거 |
| --- | --- |
| V1-01 | [명령/exit/입력 source](evidence/T277-96-identity-v1-01.json)·[로그](evidence/T277-96-identity-v1-01.log). 빈 DB14판·catalog 생성·기존 RS/upgrade/솔트/양식 upgrade 성공 뒤 새 ID04 검증에서 실패. 앱 RLS에 UNIQUE detail이 생략되는데 반드시 있어야 한다고 잘못 단언한 검증 결함이다. ID01~03은 성공했고 SQL 제품 실패는 없었다. 원출력 보존 |
| V1-02 | [JSON](evidence/T277-96-identity-v1-02.json)·[로그](evidence/T277-96-identity-v1-02.log). 오류 detail 검증을 권한별로 고친 뒤 바뀐 identity 검증부터 실행. 12명령 모두0, ID01~05·schema/type 일치. 격리 superuser UNIQUE 상세에도 외부 원문 없음 |
| V1-03 | [JSON](evidence/T277-96-identity-v1-03.json)·[로그](evidence/T277-96-identity-v1-03.log). raw_name 원천 변경과 guard의 OID/ACL/설정 보존·서버 로그 원문 탐지를 보강한 최종 검증. 10명령 모두0, 실제 PG 오류33건 원문 노출0, PG 서버 로그 원문 표식0, schema/type 일치 |
| 정적 사전 확인 | 새 검증/타입 생성 TS eslint와 DB typecheck 성공. 생성 파일은 수동 수정하지 않음 |
| 최종 V2 | 아래 최종 증거 절에서 실행 commit·전체 명령 결과를 고정한다. 선행 T277-94 V2와 구별한다 |

ID01은 기존13판 checksum·source/행 무보충·12/13판 upgrade·재실행·비변경 함수와 guard ACL을 대조한다. ID02는 최초 대조·잘못된 새 쓰기·source 변경 후 고정·seller/actor/visibility 경계·app/owner 수정 거부다. ID03은 옵션 원문9종·외부 ID NULL/빈/공백·영역 분리·raw_name source 변경 뒤 고정이다. ID04는 PostgreSQL의 message/detail/where 등 실제 필드를 원문 표식과 비교하며 실패 상세가 기록으로 유출되지 않게 요약만 출력한다. ID05는 기존/신규 snapshot의 같은 TTL 정리·payload 원문0·tombstone 무원문·salt/binding6열·다른 살아 있는 snapshot 보존이다. +24h 직전/도달 이후·독립 home/SCR·cleanup 경합·40P01/40001 전체 생성 rollback은 동일 최종판 전체 V2의 기존 RS/SALT 회귀도 함께 확인해야 한다.

JSON에는 실제 명령/exit/stdout/stderr/source SHA가 있고, 로그는 커밋용 말미 공백만 정리한다. V1-03 이후 서버 로그는 원문 표식 발생 수·byte 수·SHA만 저장하고 원 서버 로그를 일반 증거에 복사하지 않는다. 이 원문 탐지는 합성 canary의 검증이며 모든 가능한 애플리케이션 로그를 검사한 결과가 아니다.

## BE·후속 DB 작성자 인수

1. 선행 T277-94 네 커밋이 공동 브랜치에 포함됐는지 먼저 대조하고 중복 cherry-pick하지 않는다. 그다음 이 T277-96 작성 증분만 가져간다. 정리/솔트 SQL을 다시 쓰지 않는다. 최종 원격 ref·전체 커밋 순서·migration checksum은 마지막 인계에 고정한다.
2. 최초 SCR producer가 대표 listing을 고르는 같은 RR transaction에서 external_id면 원천 external_product_id를 그대로 새 열에 넣고 raw_name이면 NULL을 명시한다. key_digest는 DB 발급값이다. root마다 CSPRNG salt32, 기존 build_xid/현재 인가/전체 member 원천 대조와 생성 재시도 상한을 유지한다.
3. reader는 같은 snapshot payload의 external_product_id / display_product_name / option_text로 기존 ListingConnectionIdentity를 구성한다. 현재 listing의 ID/상품명/옵션으로 복원하지 않는다. response kind·외부 필드·nullable 의미·정렬·memberCount·waitingOrderCount는 그대로다.
4. SELECT nullable은 기존 external_id NULL과 정상 raw_name NULL을 구별한다. NULL을 빈값/현재값으로 보충하지 않는다. 새 reader 개방 전 구 발급 writer drain→원문 없는 external_id를 가진 살아 있는 snapshot0 확인, 남았으면 기존 최초900초가 자연 경과하고 기존 cleanup으로 정리된 뒤 전환한다. 새 공개 오류/강제 만료/TTL 연장을 DB에서 만들지 않았다. 기존 token은 정당 만료410/+24h 뒤400을 계속 적용한다.
5. HTTP 필수: 최초200→source ID/이름/옵션 변경→같은 snapshot/cursor identity·순서·전체수 불변, 새 snapshot은 변경값, 옵션 빈/공백/정규화 차이·raw_name/external_id 영역 분리, 다른 seller/actor/visibility 거부, 최초 writer 불일치 전체 rollback, 불변 payload 수정 거부, 잘못된 DB 입력의 HTTP/로그에 원문 노출0, legacy 혼합 경계·만료 cleanup 뒤410/forget400을 확인한다.
6. T277-94 인수의 binding6열·token 허용 열 SELECT·현재 요청 salt 재해시·새/구 fingerprint판·cleanup scrub/forget CASCADE·동시 생성/정리 경합도 유지한다. API 응답 설명 변경이 필요하면 조정자가 API author의 같은 PR 수정/독립 검수를 연결한다.
7. T277-99는 이 최종 원격 head를 고정 입력으로 받은 뒤 `20261219050000`의 별도 증분에서 공유 파일을 이어받는다. 현재14판 guard의 전체 본문에서 출발하고 external ID exact 비교/오류 정제·13판 salt/scrub/token 가드와 생성 타입 특례를 유지한다. schema/security/type은 다음 실제 PG catalog에서 재생성한다.

BE repository/writer 소비·실제 HTTP 통합·개발 총괄 독립 DB 검수·공동 [PR #103](https://github.com/tom783/sellerOrder/pull/103) 최종 같은 head 원격7잡은 이 DB 작성 검증으로 대체할 수 없으며 미완료다. 최종 입력은 조정자에게 한 번 보고하고 R165에는 직접/중복 답변하지 않는다.

## 실행·호환·되돌리기

승인된 운영 실행자는 기존 대상/backup/실행 신원/PG17.12/history·13개 checksum을 대조하고 조회 발급/cleanup을 drain한다. legacy external_id live 행이 있으면 기존 TTL의 자연 만료를 기다리며 생략된 원문을 현재값으로 채우지 않는다. 동일 SHA14판→schema/security/type 대조→BE 동시 전환·HTTP→독립 DB 검수/최종 CI 근거→개방 순서를 따른다. 실제 배포 순서의 승인·실행은 DevOps/총괄 소유다.

ALTER TABLE lock5초/statement60초와 transaction을 사용한다. timeout/history/checksum/ACL/원천 drift면 전체 rollback하고 발급 중단을 유지한다. down은55000으로 거부한다. 오류 시 공급자를 닫고 확장 schema를 보존한 채 새 versioned forward 교정을 수행하며 원문·salt/tombstone 수동 변경으로 우회하지 않는다. 이전 writer는 외부 원문을 주지 않으므로 신규 외부 그룹 발급에 사용할 수 없다. 운영 migration/backup restore·부하·배포·HTTP/UI·독립 검수·최종 CI는 미실행이다.

핵심 가치 점검: 상품→판매 옵션→판매처별 판매 구조와 연결 필요 노출·상품별 행동을 유지하고, 표시줄의 최초 상품 식별/옵션을 정확히 재생하도록 저장을 보강했다. 화면·상품 귀속·수량·금액·모르는 값 표현·묶음 처리 정책은 바꾸지 않았다.

## V2 첫 실패·수정 확인

clean `8d3999d65946ea6962f1b97c50e6ae6837c89ee8`에서 [V2-01 JSON](evidence/T277-96-identity-v2-01.json)·[로그](evidence/T277-96-identity-v2-01.log)를 남겼다. 13명령 중 db:verify:migrations가 실패했다. 전체 DB 제약/새 identity·솔트·schema/type은 성공했고 M05의14판/history/107표·drift 검증도 성공한 뒤, down의 실제55000 문구가 기존 `읽기 snapshot은 roll-forward만 허용` 접두어 단언과 달라 중단됐다. down 자체는 거부됐으며 데이터 손실/부분 이관은 없었다. 새14판의 down 문구만 기존 snapshot 범주와 일치시켰고 up/guard/보존 정책은 바꾸지 않았다. 원본13판은 그대로다.

의미 있는 실패 뒤 전체 V2부터 반복하지 않고 `identity-v1-04 --task T277-96 --migrations-only --record --pg-source /opt/homebrew/Cellar/postgresql@17/17.12`로 해당 빈DB 이관/보안 down 검증을 먼저 실행했다. [JSON](evidence/T277-96-identity-v1-04.json)·[로그](evidence/T277-96-identity-v1-04.log)의14명령 모두0, history14/107표·빈/자료 있는 down 거부·DDL/ACL drift 탐지/복원·schema/type 일치를 확인했다. source와 checksum을 새 커밋에 고정한 뒤 아래 최종 V2로 재실행1회를 완료했다. 같은 사유 V2 재실행 한도2회는 유지하며 필요 시 조정자에게 보고한다.

## 최종 V2·고정 소비 순서

최종 검증 소스는 clean `93162be981d1bf869682c1f14323f385a6451724`다. `PATH=/Users/hellground/.nvm/versions/node/v26.15.0/bin:$PATH python3 packages/db/scripts/verify-read-snapshot-suite.py identity-v2-02 --task T277-96 --v2 --pg-source /opt/homebrew/Cellar/postgresql@17/17.12`의 [32명령/원출력 JSON](evidence/T277-96-identity-v2-02.json)·[로그](evidence/T277-96-identity-v2-02.log)는 **모두 exit0**이다. [최종 소스/기존13판 대조](evidence/T277-96-final-source-check.json)의 source256개 차이0·기존 SQL13개 차이0이며 history14/업무107표·schema/security/type 일치를 확인했다. 전체 실행2회/같은 사유 재실행1회다. 마지막 실패 뒤 down만 표준 문구로 교정하고 관련 M05부터 확인한 후 clean 소스를 고정했으며 V2 성공 뒤 제품·검증 소스 변경은 없다.

새 identity ID01~05와 기존 RS/SALT·제약/경합, 빈 DB/기존12·13판/initial upgrade, 보존/restore·drift 검증 및 lint/typecheck·token/API 타입·audit/static·unit·통합44·계약387·build·기획/CI scope 검사가 모두 로컬 성공이다. PostgreSQL 서버 로그1106631바이트에서 합성 원문 표식0도 별도 기록했다. 원 서버 로그를 일반 증거로 복제하지 않았다. 이 실행은 실제 새 격리 PostgreSQL17.12이며 mock DB 성공이 아니다. 다만 저장소의 통합/계약 검사는 아직 BE가 새 writer/reader를 소비하기 전 승인 main 코드의 회귀이므로 T277-96 실제 HTTP 인수 성공으로 확대하지 않는다.

최종 원격 소비 ref는 `refs/heads/tom783/T277-96-snapshot-identity` / `origin/tom783/T277-96-snapshot-identity`다. 아래 선행 작성4개를 포함한 계보이고, T277-96 작성분만 가져가려면 그 뒤 자체 작성3개(마지막은 이 문서/최종 V2 증거 전용 head)를 순서대로 cherry-pick한다. 정확한 마지막 기록 커밋 SHA·원격 HEAD 일치는 최종 worker_done에서 제공한다. 기록 커밋을 코드 검증 SHA와 혼동하지 않는다.

| 구분 | 적용 순서·커밋 |
| --- | --- |
| 선행 T277-94 | 1. `e9a0f24e7f23f5d1e2120bdff28dae532afb4423` → 2. `c08110611fc1e7de9f8a2b379abe71d628ab8ecd` → 3. `5918d3df276711c8ca3577ee9c4fd810903eb069` → 4. `4635a2c451cd2f6d76bebbd8efb487cf50d53794` |
| 자체 T277-96 | 5. `8d3999d65946ea6962f1b97c50e6ae6837c89ee8`(DB 계약/14판/catalog/type/identity 회귀) → 6. `93162be981d1bf869682c1f14323f385a6451724`(down 공통 진단 형식과 V1 수정 확인/첫 V2 실패 근거) → 7. 최종 기록 전용 head(이 문서/성공 V2/소스 대조) |
| 다음 T277-99 | 위 최종 원격 head에서 `20261219050000` 증분 작성. R165 원장 답변은 조정자 소유 |

최종14판 파일은 `packages/db/migrations/20261219040000_read_snapshot_connection_identity.sql`, SHA-256은 **`e1f1aef631d8143a274938e31a4695ace3d651de13cc269f0d505c8dccd2abd4`**다. 선행13판 `20261219030000_read_snapshot_fingerprint_salt.sql` SHA-256 **`48ca349b729d93c22b74766b745d7a3e0d39f929588e4d89c927adf17e509f94`**를 유지한다. 다음 author는14판 guard 전체에서 이어받고 source exact 비교/원문 불변·오류 상세 정제와13판 salt/binding/lock/cleanup/scrub/forget 동작을 유지한다. 실제 PG catalog에서 schema/security/type을 재생성하되 root actor/visibility SELECT nullable·INSERT 필수, salt SELECT nullable·INSERT Buffer 필수, 새 payload 외부 ID SELECT nullable·INSERT string|null 명시·UPDATE never 특례를 보존한다.

현재 남은 작업은 BE의 동일 공동 PR 소비와 실제 HTTP/legacy 전환 회귀, 개발 총괄 독립 DB 검수, 그 공동 PR **최종 같은 head 원격7잡**이다. 로컬 작성 브랜치의 V2를 최종 공동 head CI로 대신하지 않는다. 별도 PR·운영 실행·main 직접 push·병합·배포·원장 T277-96/항목377 done은 하지 않았다.
