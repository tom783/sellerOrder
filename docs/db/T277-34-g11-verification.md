# T277-34 G11 구현·부분 검증 기록

출처: `/Users/hellground/orca/workspaces/sellerOrder/T277-34-account-lifecycle` · `tom783/T277-34-account-lifecycle` · 지정 main f55ea11을 통상 merge한 d436c6816204ce9bdb5f755c5d7ab306ae68428a 이후 개발 source. 각 실행 로그의 파일 SHA-256이 실제 실행 source이며 아직 최종 V2/동일 head CI/독립 검수/main 반영 전이다.

> 초기 f77ef58 부분판은 아래1~5절의 당시 상태다. R63/R64 이후 추가 source/실행은6~7절을 우선 본다. 최종 V2/CI/병합 판정은 아직 없다.

## 1. 입력과 현재 판정

[고정 입력](evidence/T277-34-g11-inputs.json)은 f55ea11·d151726/R61·API5/6 계보와 기존6개 migration checksum, [R62 원문](https://github.com/tom783/sellerOrder/pull/36#issuecomment-7680624421)을 담는다. PR36의 R59/R60 통과는 해당 역사적 source의 결과다. 현재 G11의 추가 실행을 대신하지 않는다.

새 migration/schema/권한/types·정상/부정 검증 코드와 DB 계약 §13은 **개발 구현판**이다. 새7개 빈 적용과 아래 V1은 실행했으나 upgrade/전체 요구 검사·실제 두 세션·최종 V2·CI는 남아 있다. 원장 T277-34/항목301은 완료하지 않는다. AUTH-1 준비 완료 인계가 아니다.

도구는 실제 PostgreSQL17.12/동일 pg_dump, Node26.15.0, pnpm12.29.0이다. 매 실행은 새 `/tmp/sellerorder-t27726-t27734-g11-*` 클러스터·전용 Unix socket·TCP 수신 없음·`sellerorder_verify_auth` 및 별도 verify DB를 사용하고 끝에 해당 클러스터만 정지했다. 합성 user/manifest/이력만 사용했다. 실제 외부·운영 DB/자료/자격은 사용하지 않았다.

## 2. V1 실행·실패 이력

표의 JSON은 stdout/stderr/exit 원문이고 log는 읽기용이다. 실패 원문은 보존한다. 초기 로그의 source 목록에는 당시 미추적 새 스크립트가 일부 빠져 있어 초기 성공을 최종 source 동등성 증거로 사용하지 않는다. `partial-v1-01`은 미추적 파일까지 포함한 DB source SHA 목록으로 실행했다.

| 실행 | 실제 결과/다음 조치 |
| --- | --- |
| [ddl-v1-01](evidence/T277-34-g11-ddl-v1-01.json) | 새 DDL CASE 구문42601 실패. 괄호 교정. 전체 성공으로 세지 않음 |
| [ddl-v1-02](evidence/T277-34-g11-ddl-v1-02.json) | 새7개 빈 적용 exit0 |
| [auth-v1-01](evidence/T277-34-g11-auth-v1-01.json) | 합성 OIDC 거래의 cookie/state GUC 누락으로 RLS42501 선행. fixture 문맥을 교정하고 제약은 유지 |
| [auth-v1-02](evidence/T277-34-g11-auth-v1-02.json) | 합성 과거 가입 사실의 deferred 검증 전 재동의 decline을 넣어 기존 signup guard가 거부. 과거 사실을 먼저 flush한 뒤 현재 사건 구성으로 교정 |
| [auth-v1-03](evidence/T277-34-g11-auth-v1-03.json) | verify-g11 exit0. 뒤의 BE ci:integration은 OIDC1시간 fixture로 setup 실패, 16건 skipped. BE 통과 아님 |
| [r62-v1-01](evidence/T277-34-g11-r62-v1-01.json) | verify-r58·verify-r62·schema record·types 생성 exit0 |
| [types-v1-01](evidence/T277-34-g11-types-v1-01.json) | 새 fence 타입 갱신·DB tsc exit0, regex 공백 표기 lint1건 실패. `{2}` 표기로 교정 |
| [partial-v1-01](evidence/T277-34-g11-partial-v1-01.json) / [표시 로그](evidence/T277-34-g11-partial-v1-01.log) | 새7개 적용, verify-g11·verify-r58·verify-r62·schema check·types check·DB tsc·변경 스크립트 eslint 모두 exit0. 부분 V1이며 전수 검증 아님 |

## 3. R61 조건 대조

| 조건 | 구현 | 현재 실제 증거 / 남은 실행 |
| --- | --- | --- |
| 배포 fence·본문 없음 | snapshots/head·owner SD 활성화·불변 version/digest·고정 search_path/PUBLIC 회수 | partial A01: 부재·다른 digest·auth DML/활성화·owner 직접 head·동일 version 다른 본문 거부. 실제 비슈퍼 LOGIN·전체 ACL 공격표는 남음 |
| 잠금 순서·판 경합 | user→연결→세션→fence, 활성화 head 배타만 | SQL/DB.md 대조. **A06 실제 두 세션 양방향은 미실행** |
| 별도 재동의 | session kind/source XOR·전용 receipt·필수 두 사건·현재 필수 agree | partial A04: 성공/false,false/판 거절·선택 이력/가입 시각/기존 seller 보존. 혼합 boolean의 R61 해석 확인 대기 |
| TTL/소비·snapshot | 새10분/15분/12시간 상한·원인/발급 불변·현재 연결 | partial A02/A04: 상한 초과·연장·proof 새 key/digest·제한 권한 거부. 정각/대기/소비 CAS 실제 경합 남음 |
| 첫 효력/backfill | first 참조·서버 T/due 불변·기존 closure 있으면55000 | partial A07: 최초 T/due·세션 회수·stale sequence·provider uncertain 재시도·재연결 거부. upgrade 불명 T/완료·세 경로/경합 남음 |
| callback 근거·실행 차단 | 고정 revision·observed/assigned 불변·auth 증거 DML 없음·runtime webhook55000 | partial A09: ambiguous·직접 assigned 거부·시계0·신규 owner 차단. 누락/revision/다른 소속 등 A09 세부 부정표 남음 |
| 소비자 인수 | [한 장 변경 목록](T277-34-auth-handoff.md)·[DevOps runbook](T277-34-auth-runbook.md) | BE fixture 실제 실패를 드러냈고 담당자 독립 commit 필요. 앱/BE/API는 직접 수정하지 않음 |
| 유지 차단 | 기존6개 보존·auth_subject UNIQUE·전체 파기55000 | 입력 checksum과 현재 바이트 대조. 전체 파기/재가입 해제/운영·외부는 구현/실행하지 않음 |

## 4. R62 추가3건

| 요청 | 변경/실제 검증 |
| --- | --- |
| ① dispatch 두 독립 분기 | verify-r58의 previous_dispatch_event는 발송처리완료 사건만, previous_dispatch_time은 dispatched_confirmed_at만 구성한다. 각각 동일 seller/item ORD34가 목표 so_unmatched_cancel_event의23514/이름/정확 메시지로 거부됨. verify-r62가 사건 분기·시각 분기를 하나씩 제거하면 각 단독 자료의 기대 AssertionError로 실패함을 확인. 다른 선행 거부를 검출 성공으로 세지 않음 |
| ② delivery/dispatch 비간섭 | previous_send/delivery/dispatch/dispatch_event/dispatch_time 각각에 같은 seller 다른 item·다른 seller 총10개 정상 commit. 같은 seller/item은 위 독립 부정으로 거부. fixture 이력은 정상 기획 그래프가 아닌 R60 승인 직접 과거 자료 |
| ③ 격리 DB 실제 검사 | assertIsolatedVerificationDb가 flag·URL 이름·/tmp socket·실제 DB명·PG17·TCP 없음·실제 Unix 연결을 시작/trigger 중지 직전에 검사. 명시 없음/잘못된 URL 이름/다른 실제 DB 연결을 거부하고 잘못된 실제 대상 public DDL/자료0 확인. 변이 뒤 원 함수 본문/OID/ACL/owner/search_path 복원도 실제 대조 |

세 건 모두 partial-v1-01의 verify-r58/verify-r62 exit0에 대응한다. 기존6개 migration/승인 guard SQL의 의미는 변경하지 않았다. 최종 source의 V2에서 다시 포함할 대상이다.

## 5. 남은 시험과 최종 V2 계획

| 대상 | 실제 명령/작성할 검증과 성공 기준 | 실행 담당·현재 상태 |
| --- | --- | --- |
| A01/A12 upgrade·빈/직전6개·초기판 | db:verify:migrations, 초기 --from-initial 및 G11 upgrade 검증. history7/checksum·기존 사실·함수 OID/ACL/지연 trigger 보존, so_session_guard의 의도된 본문 교체 구분. 불명 최초 T55000/원자 rollback·재실행·down 메시지 | DB 워커, 기존 기대 테이블89/최신down 등 새 판 반영과 실제 실행 남음 |
| A02/A03/A05/A06 | OIDC 소비1·재사용0·정각과 대기 후 만료·중복 key/다른 digest·강제 실패 원자성. 실제 두 PG 세션으로 판 교체/제출 양 직렬 순서·잠금 관찰 | DB 워커, 세부 경합 검증 코드/실행 남음 |
| A07~A11 | 첫 접수와 발급/회수 경합, callback 증거 누락/미허용 revision/다른 소속/순서 역전/실패·재시도, app/auth/cleanup 실제 비슈퍼 역할/tenant·문맥 없음, 전체 파기55000/재가입 차단 | DB 워커, 현재 부분 결과 외 전체표 남음 |
| schema/types/권한/기존 DB 소비자 | db:verify·retention suite·schema check·types check·typecheck·기존 요구 검사. guard 오도달/소비자 실패를 숨기지 않음 | DB 워커, G11에 맞춘 DB 소유 fixture/검사 통합 남음 |
| BE 소비자 | pnpm ci:integration의16건 및 계약117건·기존 전체 검사. R57 담당자 독립 fixture commit을 통합해 source/hash 보존 | 풀스택 수정→조정자 SHA 전달→이 DB 워커 통합·실행. 현재 setup 실패 |
| 최종 V2/원격 CI | 최종 DB/검증 코드의 V2 전체 명령과 exit·socket·실제 source hash 저장 후 별도 draft PR. 같은 headSha 필수7잡 녹색·실제 run 링크 | DB 워커, **V2 실행0회/CI 미생성/PR 미개방**. 같은 사유 V2 상한2회 |

외부 카카오/판매처·연락처 키·실제 서비스/운영 이미지·운영 DB·전체 파기·물리 잔존·백업/운영 복원·브라우저 시각 검증은 미실행이다. 미실행을 mock/보류 잡의 녹색으로 대체하지 않는다. 소비자/DevOps 인수와 main 반영은 조정자가 확인하며 이 워커는 병합하지 않는다.

## 6. R63/R64 이후 개발판 V1

R63(msg_e84bb49e3910)의 실제 값별 혼합 사건 해석과 R64(msg_079c6a2f0383)의 seller background 내부 FOR SHARE를 수용했다. R64는 BE helper에 user를 주입해 통과시키는 변경을 승인하지 않았다. DB admission만 seller 문맥/공유 잠금으로 바꾸고 사용자 요청의 user 검사는 유지했다. 실제 BE fixture 입력은 T277-40 ff386d5이며 유일 부모 f77ef58·단일 pg-fixture.ts·파일 SHA는 인수 증거로 대조한다.

| 실행 | 실제 결과/교정 |
| --- | --- |
| race-v1-01 | 혼합 두 조합/후속 성공, 실제 non-superuser 두 세션 fence 양 순서·OIDC CAS/대기 만료·동일 key·종료/발급 양 순서 exit0 |
| upgrade-v1-01 | 정상6→7의 기존 사실/TTL·함수86개 OID/ACL·FK/trigger 보존은 통과. 불명 종료 합성 자료가 먼저 old session guard에 걸려 실패. 과거 세션 사실을 먼저 flush하도록 자료 순서 교정 |
| regress-v1-01 | upgrade/불명T55000 exit0. 기존 snapshot 보안 시험은 새 admission 선행 오류로 실패하여 새 trigger 순서를 기존 snapshot guard 뒤로 보존 |
| security-v1-01 | 다른 OIDC 거래가 같은 user의 기존 세션을 자기 결과로 연결해도 거부되지 않는 결함을 실제 검출. 새 deferred 양방향 원인/결과 guard로 교정 |
| harden-v1-01 | 역할/직접 쓰기/콜백·T 부정 시험 exit0. 기존 app fixture의 누락 user 문맥이25P02로 덮인 실패. 원 오류 보존을 고쳤으며 이후 R64가 admission 자체를 seller 경계로 교정하도록 확정 |
| regress-v1-02 | 기존 제약40건 후 새 signup 합성 helper가 바꾼 seller 문맥을 복원하지 않아 보관 guard42501. 원래 tenant 문맥 복원으로 교정 |
| regress-v1-03 | 기존 제약/G09·실제 두 세션(fence 대기 뒤 만료/중복 종료 포함)·schema/types 생성 모두 exit0 |
| strengthen-v1-01 | 단계 실패/회수·원장 근거·stale CAS·completed 불변·재가입 차단, upgrade·초기판 up/down/up·drift/down 메시지까지 exit0. 두 Promise 결과형 추론 tsc 오류1건을 명시 unknown으로 교정 |
| r64-v1-01 | 실제 user 문맥NULL seller 정상 인수/SHARE 동시 호환·종료 양 순서 named23514/lease 상한·기기/세션 회수·다른 seller42501·ambiguous 시계0, 기존 제약/G09·schema/types·DB tsc 모두 exit0 |

모든 실행의 대응 T277-34-g11-이름.log/.json을 evidence 폴더에 보존한다. 성공 행은 그 실행의 DB/검증 코드 SHA에만 적용한다. 최종 V2는0회이며 incomplete BE source로 전수 횟수를 소모하지 않았다. 기존6개 SQL 바이트는 보존한다. 새 소유 파일은 정상/부정·경합·upgrade 스크립트로 DB 패키지 검사에 연결했다. 운영/외부·파기/백업 미실행 경계는 그대로다.

### 6.1 합산 소비자와 최종 source 준비

DB 개발판431dd10 뒤 T277-40 ff386d5를 author 보존 cherry-pick한 commit은 **0d027117fd9f2804ec0cdcb984f89bcbf8e88f77**이다. fixture 파일 SHA-256은9ca6f0f94ba30dff587c6bada5455e3c1c0050f35ea8ec582aa4150d3672a808로 일치한다. 다른 server/API/BE 파일은 수정하지 않았다.

- consumer-v1-01: 실제 BE16/16 성공·skip0·exit0와 G11 upgrade exit0. 뒤 G09 upgrade는 seller 문맥 누락42501이 목표 입력 guard보다 먼저 나와 실패했다. 이 실패도 보존하고 DB fixture에 정상 seller 문맥만 넣어 원래 guard 도달을 교정했다. user는 주입하지 않았다.
- bridge-v1-01: G09/R58/R59 upgrade·기존 보존/새 source·G11 혼합/권한·DB tsc 모두 exit0.
- ttl-v1-01: 실제 두 세션의 마지막 fence 대기 뒤 기존 권한/새 발급/교체 proof/새 receipt의 네 TTL 만료 거부·DB tsc·변경 파일 lint exit0.

최종 V2는 DB/검증 코드 고정 commit 뒤 계획 JSON의 명령 전부를 새 PG17 클러스터에서 한 번 실행한다. CI의 Docker 보안 도구/amd64 모의 이미지/Caddy는 로컬에서 실행하지 않으며 동일 head 원격 CI 근거와 분리한다. 브라우저 보류 잡의 녹색은 브라우저 시험이 아니다.

## 7. 첫 V2 후 직접 쓰기 검토와 두 번째 최종 실행

첫 V2는 **9eeeba7f64bd7ace70c58ecf7d09b9aee90bb405**에서26개 기록 명령이 모두 exit0이었다(evidence/T277-34-g11-v2-01.json/log). 이후 추가 직접 쓰기 검토에서 아래 빠진 경계를 실제 부정 시험으로 검출해 이 source를 최종 ready로 보고하지 않았다.

- renewal-v1-01: 종료 뒤 같은 generation의 lease 만료 연장이 거부되지 않음. generation 변경뿐 아니라 TTL 연장도 users 공유 잠금/종료 상태를 검사하도록 보강했다. 종료된 AI 인수의 재개도 같은 경계에서 거부한다.
- receipt-child-v1-01: 이전 transaction의 processing 접수에 부모 UPDATE 없이 사건만 추가해도 거부되지 않음. source 사건 INSERT에도 같은 deferred receipt 결과 검사를 연결해 부모/자식 어느 쓰기에서도 부분 효과를 거부한다.
- 최초 가입 사실의 전용 signup source/세 사건 대조 및 auth INSERT 합성 금지를 추가했다. 재동의로 첫 가입을 대체하거나 임시 동명 표로 source를 위장할 수 없는지 named guard 시험을 작성했다. owner의 명시 합성 과거 fixture와 실제 auth 저장 경로를 구분한다.
- atomic-v1-01/02: 위 부정과 정상 혼합/가입, lease/AI 회수와 부활 거부, 임시 표 위장, 기존 제약·BE16/16·schema/types·DB tsc/lint를 부분 V1으로 확인했다. raw 실패/수정 source SHA는 각 JSON/log에 보존한다.

두 번째 V2는 이 보강을 포함한 고정 commit에서 같은 계획의 전체 명령을 실행한다. 같은 사유 로컬 V2 상한2회의 마지막 실행이며 이후 세 번째 전수는 하지 않는다. 최종 판정/실행 source와 문서 추가 commit의 코드 바이트 동등성은 실행이 끝난 뒤 고정한다.
