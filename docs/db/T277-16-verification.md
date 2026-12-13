본 것: `/Users/hellground/orca/workspaces/sellerOrder/T277-16-DB-schema` @ `tom783/T277-16-DB-schema:fccf50a`(구현 dirty) · 관찰 2026-12-13 22:47 KST · 로컬 PostgreSQL 17.12 · CI 판정은 PR head/run 대조 후 별도 기록.

# T277-16 첫 DB 스키마 구현·검증

## 고정 입력과 승인 경계

착수 때 `origin/main=d33d3b5ff3e5a70ee886459b44ba0b5b4874a95b`, PR #1의 병합 시각 `2026-12-13T13:05:04Z`를 gh로 확인했다. 이후 CI/규칙 문서만 추가된 `11fbacadadba2f70361b6397bb4d465628456075`를 작업 브랜치에 fast-forward했고 DB 입력 바이트는 그대로다. 원본 checkout·main 직접 변경은 하지 않았다.

R30(개발 총괄, 전달 `msg_9848e06dfc5f`)이 아래 DB draft.5 SHA/기준 main을 승인했다. §2~10의 확정 저장 모델/제약/RLS/전이·M05를 구현하고, G09-A~L 추가 저장 설계는 T277-17로 분리한다. GAP-10~12는 T277-18에서 해당 모듈 구현 전에 수렴한다. 공급가 NOT NULL·0 이상·최초 backfill/후속 effective_from은 유지하고 NULL clear 경로는 없다. API `POLICY_UNRESOLVED`를 해소하지 않았다. form 구매 수량/금액·인증 TTL·활성 약관 registry·재가입 정책도 만들지 않았다.

| 입력 | 판·SHA-256 |
| --- | --- |
| docs/contracts/DB.md | `0.1.0-draft.5` · `fab1cc2cf28844091eb42d7c2e948ae9367a72b835f416706f83b5c2491b723a` |
| docs/contracts/API.md | `0.1.0-draft.3` · `8df6965f258bb6773fded384c8d25986cdc875aab4a6b44036b38a84e5f153bd` |
| docs/contracts/openapi.yaml | `0.1.0-draft.3` · `413502a4b1404d22c96ae938c265dab5a4eb913a2c515bc3ba1a0140535b526b` |
| docs/tech/TECH_SPEC.md | §5-3 도구 결정 · `99650245aed73da25618df6f3a335c707dc884e8726a9a41f54e9b4ae717a73f` |
| docs/tech/TECH_REVIEW.md | `1.0-p2` · `b56fcb40e4b0a0da023f4c95a841f6bfc8782e2fe6e32e1a990d6d5bc4b2f2b4` |
| docs/contracts/INFRA.md | PG17 전제 · `89e51d056fc21ce003b2cf0e1f43fd26d892a961c97c99d900bab29bae9bfc8d` |
| docs/planning/index.json | `r7-draft-2026-12-12` 소비 바이트 · `b71e3d6425c3bd461211c852801d5f68e2739ea4f5a8da6ad81091a899d5f581` |
| pnpm-lock.yaml | `c910cee8f3c9ceb0d6df7f57decc4361e03320f27e248e550229169382162327` |

소비 뒤 도착한 T277-19 안내는 DEC-035의 폐기/미확인 초안/5년/탈퇴/백업 정책을 **후속 계약·migration**으로 적용한다고 명시했다. 이번 고정 draft.5를 최신 보존 정책 구현 완료라고 주장하지 않는다. 현재 열·제약·파기 권한 경계를 해당 작성자에게 `msg_f2941111c925`로 전달했다.

## 구현과 DB/BE 책임

[첫 SQL](../../packages/db/migrations/20261213133000_initial.sql) version `20261213133000`, SHA-256 `1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939`를 검증했다. 76개 업무 테이블, 복합/단일 FK 317개, 명시 인덱스 230개(UNIQUE 제약의 자동 인덱스 제외), 전체 업무 테이블 RLS/FORCE RLS를 포함한다. 실제 index 성능/적정 개수는 Q01~20 대표 분포 시험 전이며 성능 통과 주장이 아니다.

전이 원장 186개 중 화면 이동/잘못된 공급가 입력 13개는 DB 쓰기 대상이 아니다. 나머지 173개 전이 ID를 `so_transition_rules()`의 176행으로 보존했다(기기 등록 소비 경로 3행 중복 대응). DB는 상태 값·허용 from/to·version 증가·같은 transaction 사건/대상/version·불변 기록을 강제한다. 비민감 `transaction_id`/`aggregate_version`은 DB 내부 원자성 증거다. 상품 등 합성 revision(G09-A)의 가상 구현이 아니다.

최종 권한 검토에서 SECURITY DEFINER의 검색 경로에 pg_temp 순서가 빠진 점을 교정했다. [공식 안전 지침](https://www.postgresql.org/docs/17/sql-createfunction.html#SQL-CREATEFUNCTION-SECURITY)에 따라 pg_catalog,public,pg_temp 순서를 고정하고 가짜 임시 sellers 테이블로 owner 검사를 우회하려는 음성 시험을 통과했다. 첫 migration은 아직 공유/운영에 적용되지 않은 PR 초안이므로 같은 첫 파일을 보정했으며 운영 적용 파일의 소급 편집은 아니다.

외부 취소/관측의 최신성, 전이의 업무 전제·부작용, row lock 순서/CAS/retry, actor의 현재 인증·scope, digest 409/HTTP 재생, outbox 발행, 기기 실행 중지/외부 재조회·미반영 1회 재시도, 원장 재적용·권한 개방은 BE/실행기/DevOps의 실제 통합 시험이 필요하다. DB의 구조/guard만으로 그 앱 책임을 완료 처리하지 않는다. 활성 약관 판의 원본·검증은 미수렴 계약 경계다.

## 실제 엔진과 재현

처음 PATH에 postgres/initdb/pg_ctl이 없었고 Docker CLI 29.9.3은 있으나 daemon 연결이 불가능했다. Docker를 켜거나 기존 서비스를 변경하지 않았다. 공식 [PG17.12 소스 디렉터리](https://www.postgresql.org/ftp/source/v17.12/)에서 `postgresql-17.12.tar.bz2`와 `.sha256`을 받아 SHA-256 `9cf136a703d8ee2f83465c43be4e9e8e7930c82b0bfba13be7e2537be769ac55` 일치를 확인했다. [공식 빌드 절차](https://www.postgresql.org/docs/17/install-make.html)를 작업 전용 prefix로 적용했다.

```sh
cd /tmp/sellerorder-t27716-pg
tar -xjf postgresql-17.12.tar.bz2
./postgresql-17.12/configure --prefix=/tmp/sellerorder-t27716-pg/install --without-icu --without-readline --without-zlib
make -j4
make install
./install/bin/initdb -D /tmp/sellerorder-t27716-pg/data --auth-local=trust --auth-host=reject --encoding=UTF8 --no-locale
mkdir -p /tmp/sellerorder-t27716-pg/socket
./install/bin/pg_ctl -D /tmp/sellerorder-t27716-pg/data -l /tmp/sellerorder-t27716-pg/server.log -o '-c listen_addresses= -c unix_socket_directories=/tmp/sellerorder-t27716-pg/socket' start
```

macOS arm64의 독립 PG 17.12이며 TCP 수신이 없다. 시스템 전역 설치·남의 포트·공유/운영 DB·새 클라우드 계정을 사용하지 않았다. ICU/readline/zlib 제외는 시험 엔진 빌드 옵션이고 RDS의 전체 확장/locale/TLS 환경과 동등하다는 보장이 아니다. PostgreSQL 제약·transaction·RLS를 실제 실행했으며 sqlite/mock으로 대체하지 않았다.

Node 26.15.0, pnpm 12.29.0, Kysely 0.29.9, pg 8.23.1, dbmate 2.39.0, pg_dump/psql 17.12를 사용했다. dbmate의 [옵션 순서](https://github.com/amacneil/dbmate#command-line-options)에 따라 골격의 `--strict` 위치를 DB 패키지 안에서 교정했다.

## M05와 로컬 검사

최종 M05 대상은 빈 `sellerorder_verify_secure`이다. 실제 명령과 stdout은 [M05 증거](evidence/T277-16-m05.log), 실행 절차는 [runbook](first-migration-runbook.md)에 있다.

| 검사 | 실제 결과 |
| --- | --- |
| 빈 DB clean install | version 0→20261213133000, 업무 테이블 76개/RLS FORCE 76개 |
| schema dump·권한/owner·checksum·타입 | 차이 0, Kysely 76개 테이블 일치 |
| history/status/재실행 | Applied 1/Pending 0, 재실행 후 history 1개 유지 |
| drift 음성 시험 | 임시 열 추가 탐지·민감 테이블 SELECT 권한 추가 탐지, 원복 후 차이 0 |
| 데이터 있는 down | 가짜 검증 user가 있을 때 의도대로 거부, 테이블 76개 유지 |
| 빈 down/up | down 후 업무 테이블 0/history 0, up 뒤 같은 schema·권한·타입 |
| 직접 제약 시험 | 46개 통과, 검증 데이터 모두 rollback |
| V2 저장소 검사 | lint/typecheck/unit/build/audit(high)/기획 hash 검사, [원문 로그](evidence/T277-16-v2.log) |
| 로컬 Docker 기반 검사 | daemon 불가로 actionlint/gitleaks/hadolint·이미지/Caddy smoke 미실행. 해당 CI와 구분 |

V1 중 DDL/trigger/검증 코드의 영향 범위 검사를 수행했다. 단계 끝 V2는 공개 계약 최초 구현 때문에 필수다. 저장소 전수 명령은 `pnpm lint`, `pnpm typecheck`, `pnpm unit`, `pnpm build`, `pnpm audit --audit-level high`, `python3 scripts/ci/check-planning.py`이며 Docker 단계는 로컬에서 통과로 쓰지 않는다. V2는 최초 1회 뒤 검증 명령/타입 검사 대상 확정과 SECURITY DEFINER 검색 경로 보강을 각각 확인하기 위해 2회 더 수행했고 세 회 모두 위 6명령이 종료0이었다. 동일 실패 재시도는 없었고 마지막 V2 원문을 증거 로그에 고정했다.

## V01~V17 인수 현황

제약 시험은 단일 연결의 transaction/savepoint 기반이다. 두 writer 동시 경쟁·실제 HTTP·기기·외부 시스템을 실행한 것으로 확대하지 않는다.

| ID | 실행한 DB 범위 | 남은 시험·담당 |
| --- | --- | --- |
| V01 | clean install/dump/history/down-up, tenant/source/부모/FK·수량/금액/범위/RESTRICT·파일 검사·RLS·민감 열 | 기존 revision upgrade는 첫 revision이라 N/A. 운영 환경 적용은 DevOps 별도 승인 |
| V02 | 주문 source 업무 UNIQUE·활성 이행/assignment 하나·freeze 불변 | 동시 수집/클릭/교환 지연 도착 경합은 BE+DB |
| V03 | 원 송장 revision·택배사 차이 보관·reservation 중복/다른 item 소속 거부 | 동시 입력·수정 재생·정규화 codec/HTTP는 BE |
| V04 | 기기 1개·명령의 잘못된 epoch/키·permit 경계 | 만료/회수 결과·crash/응답 유실·외부 정지/재조회는 BE+실행기 |
| V05 | typed actor/tenant·receipt 직접 INSERT 차단·업무 UNIQUE/operation 분리·outbox 유일성/rollback | 동일 key 다른 digest HTTP409·업무/Job/event/outbox 전체 원자·중복 발행은 BE |
| V06 | 같은 요청 UUID의 서로 다른 2행 허용/중복 거부·scope/receipt/행 소속·부분 포털 잠금 | 실제 여러 행 요청 결과 재생·사진/만료 race/동시 공급사 응답은 BE |
| V07 | 가림 뒤 암호화 PII 잔존 CHECK·파일 참조 guard | 가림30일/연장·다중 주문 파일 min·객체/KMS/백업+원장·실제 파기는 BE+DevOps, DEC-035는 T277-19 |
| V08 | 허용 전이/금지 전이·version/CAS 영향행·같은 transaction 사건·불변 이력·0원/NULL/음수 | 186 전이의 업무 전제/모든 수용 시나리오·기간 집계·매출 제외는 BE+DB |
| V09 | Q01~20 후보/참조 색인 정의만 구현 | 대표 분포 EXPLAIN/시간/lock/WAL/큐 지연·RPO/RTO는 BE+DevOps+DB, 미실행 |
| V10 | AI 현재 인수 중복 거부·task/claim/기기 snapshot·제출 UUID | 동시 claim 승자·옛 응답/실패/첫 제안 CAS·실제 로컬 1회 재호출은 BE+실행기 |
| V11 | stable issuance/활성 share UNIQUE·terminal/발급 snapshot 불변·세대 회전 후 과거 snapshot 보존 | 전송 유실/중복/만료/복구·불명 공유창·human 재검증은 BE+실행기 |
| V12 | 세 동의·선택 decline·서버 사건 시각 순서·완료 guard·signup/owner/receipt 결합·user RLS·OIDC 재소비 거부 | 실제 OIDC·응답 유실 재생/409/422·동시 callback/원자 실패, 활성 판/TTL은 API+BE·GAP-11 |
| V13 | form 선택 목록에 구매 금액/수량 없음·tenant/소속 FK·Push 비밀 권한 | Push endpoint/무효화 전달·실제 공개 제출/재생/타인 열람/TTL은 BE·GAP-10 |
| V14 | 시작=끝/익일 플래그 거부·자정 넘김/좁히기 저장·진행 창 snapshot 불변 | 경계 정각/실행 예산/자정·재시작 리셋 방지는 BE+실행기 |
| V15 | seller 없는 미가입 종료 정상·하위 단계 부족/연결 미해제의 거짓 완료 거부 | 종료/콜백 동시 접수·drain/원장 실패/옛 응답/외부 완료는 BE+DevOps |
| V16 | 1·2^53 인접·최대 bigint 문자열 왕복, 0/초과/세대 감소 거부 | 부호/선행0/지수 등 API 원문 정규 10진 검사는 BE/실행기. DB bigint cast는 원문 문법 증거가 아님 |
| V17 | 예약 Job 상한 NULL·attempt 비NULL/Job snapshot·허가 한 행/상한/시도 유일성·과거 발급값 보존 | 실제 인수/갱신/읽기 상한·confirmation 투영/기기 기한은 BE+실행기·KG-02 |

## CI·검수·운영과 핵심 가치

새 CI 원본은 `11fbaca`의 `.github/workflows/ci.yml`이다. integration은 PG17.7에 `db:migrate`를 바로 호출하며 DB 그룹 역할 사전 준비 단계가 없다. 이 PR의 role preflight가 그 상태를 차단한다. 필요한 별도 변경은 DevOps가 격리 CI에서 `DB_VERIFY_ISOLATED=1 pnpm --filter @sellerorder/db db:prepare:isolated`를 migration 전에 실행하도록 연결하는 일이다. 이 DB 워커는 workflow/외부 권한을 직접 바꾸지 않았다. R32에 따라 DevOps가 PR #6의 같은 브랜치에 workflow 전용 커밋 5c806444ca236d9fca67f66abbacb3e7b8c4929f를 추가해 위 격리 준비 명령을 연결했고, 쓰기 반환 통보 뒤 원격/로컬을 대조해 fast-forward로 인수했다. DB 보안 수정·입력 hash·검증 바이트는 유지되며 이 CI 연결 커밋의 검사는 최종 head에서 별도로 확인한다. 최초 PR head fccf50a의 [run 49117081820](https://github.com/tom783/sellerOrder/actions/runs/49117081820)은 headSha 일치·completed/failure다. setup/static/unit/contract/build/e2e-smoke는 success, integration은 DevOps NOLOGIN/NOBYPASSRLS 역할 사전 준비 필요(P0001)로 실패했다. 이 결과는 후속 보안 수정 head의 통과 판정이 아니다. 리뷰는 관찰 때 0건이며 개발 총괄 검수를 대신하지 않는다. R32의 push 중지를 지켰고 DevOps의 쓰기 반환 뒤 보안 수정·46개 시험 증거를 같은 PR에 추가한다. 중간 5c80644 run을 최종 판정으로 쓰지 않으며 최종 PR head/run 결과는 PR과 코디네이터 보고에 고정한다. 로컬 통과는 CI 통과가 아니다.

완료 단계는 **스키마 PR 구현·로컬 M05 검증**, 최종 완료는 해당 head 필수 CI 녹색·개발 총괄 검수/병합과 M05 기록이다. main 직접 push·병합·배포·공유/운영 DB 실행은 하지 않는다. 첫 파일의 후속 수정 요청은 적용 이력/승인 경계를 다시 확인하며 이미 공유 환경 적용 후에는 새 migration을 작성한다.

핵심 가치 점검: 상품→판매 옵션→판매처 판매 관계와 상품별 업무 소속을 보존했다. 공급처는 전송 묶음/권한 경계다. 미연결 listing/option과 미상 금액 NULL·마지막 관측을 숨기지 않았고 차액을 이익으로 정의하지 않았다. 화면/서비스 동작은 이 DB PR의 구현 범위가 아니다.

정리: 검증 데이터는 rollback했고 TCP 포트는 열지 않았다. 증거를 커밋한 뒤 임시 엔진은 `/tmp/sellerorder-t27716-pg/install/bin/pg_ctl -D /tmp/sellerorder-t27716-pg/data stop -m fast`로 중지한다. 작업 전용 빌드/빈 시험 DB/소켓은 위 단일 `/tmp/sellerorder-t27716-pg` 아래 있으며 재현이 필요 없으면 그 경로만 삭제한다. 정리 실행 시각은 최종 보고에 남긴다.
