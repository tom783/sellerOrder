# T277-34 G11 실제 검증·인수 기록

출처: `/Users/hellground/orca/workspaces/sellerOrder/T277-34-account-lifecycle` · `tom783/T277-34-account-lifecycle` · 최종 실행 코드 **a8abc3f940f8da7cae0bc2f242b6f29eae83d072**. 최종 로컬 V2는 두 번째 실행의 **26명령 exit0**이며 인증/DB SQL·guard·schema.sql·타입/BE 실행 바이트는 [source SHA 증거](evidence/T277-34-g11-final-source.json)로 연결한다. 이후 checksum 출처 직렬화 비교 도구/메타데이터 두 파일의 예외 후보는7절에 분리했다. 원격 CI/등급2 독립 검수/main 반영은 각각 별도 판정이다.

## 1. 현재 결과와 입력

| 구분 | 실제 상태/근거 |
| --- | --- |
| 설계 입력 | R61의 d151726 조건부 승인 + R63 실제 boolean별 사건 + R64 seller background 내부 FOR SHARE. [고정 객체·파일 SHA](evidence/T277-34-g11-inputs.json)·[R61 원문](evidence/T277-34-r61-approved.md) |
| 지정 main | **f55ea11f0f5e6fde0c8b4c1789e66b52ac0c90e8**, PR36 merge·migration6개. 최신 main을 묵시적 승인 입력으로 삼지 않음 |
| 계보 | 이전99aa982·API5 e98b253/API6 8047184·기획 PR19 실제 merge b4ed7ae. f45d5d6은 API PR26 merge인 차이를 유지 |
| 파일 구현 | DB.md §13·새7번째 migration·schema/ACL/types·DB 검증·DevOps/AUTH-1 인수. 기존6개 바이트 보존 |
| 로컬 PG17 | 17.12/동일 pg_dump, Node26.15.0/pnpm12.29.0. 새 전용 클러스터·/tmp Unix socket·TCP 없음·검증 DB 이름/실제 연결 확인·끝에 해당 클러스터 종료0 |
| 최종 V2 | [v2-02 JSON 원문](evidence/T277-34-g11-v2-02.json)·[표시 로그](evidence/T277-34-g11-v2-02.log). 전체26명령 성공, BE16/16·skip0, 계약117/117, 단위21건·DB 직접 제약52개 및 별도 G09/G11/경합/upgrade/보관 검사 |
| CI/독립 검수/main | 초안 PR의 동일 head run/필수7잡 근거를 PR에 고정한다. 로컬 V2를 CI 통과로 부르지 않는다. 독립 검수/병합은 조정자 소관 |
| 인수 | [AUTH-1/T277-37 한 장](T277-34-auth-handoff.md)·[DevOps runbook/실제 SQL](T277-34-auth-runbook.md). G11 main 반영 전 AUTH-1 준비 완료가 아님 |

실제 문서 본문/연락처 키·운영 자격을 seed하지 않고 합성 manifest/user/이력만 사용했다. 전체 파기55000·T277-27/29 보류·실제 전체 파기 증거 전 재가입 차단·auth_subject UNIQUE를 유지했다. 원장/항목은 닫지 않았다.

## 2. V2 실행과 실제 범위

[고정 실행 계획](evidence/T277-34-g11-v2-plan.json)의18개 검사와 initdb/PG17/도구/7개 migration 준비8개를 합한26개 명령이다.

| 실제 명령 묶음 | 성공 기준/결과 |
| --- | --- |
| db:verify | 기존 제약52개·G09/실제 로그인·R59/R62·G11/권한/경합/R64 전체 exit0. SQLSTATE만으로 성공 처리하지 않고 해당 신규 guard/메시지·실제 잠금/효과를 검사 |
| db:verify:migrations | 새 빈 DB에서 초기판/선행 upgrade·직전6→7·불명 T(closure/표식)55000·history/checksum·기존 사실/TTL·함수86개 OID/ACL·FK/deferred trigger·재실행/보안 drift·down 메시지 exit0 |
| db:verify:retention:suite | 별도 새 빈 제어 DB의 clean/initial up-down-up/직전 보안판 upgrade·모순 원 사건·복원·제한 보관/경합/계획 검사 exit0. 운영/실제 전체 파기 검증과 구분 |
| schema/types 전후 검사 | schema dump·역할/ACL/checksum·적용 이력7개·92테이블 타입 차이0. so_session_guard는 의도된 본문 교체이며 기존 OID/ACL 보존 대상으로 구분 |
| lint/typecheck/unit | 전체 workspace exit0, 단위21건 성공 |
| ci:integration/ci:contract/build | 기존 BE 테스트 본문 수정 없이16/16·skip0, 계약117/117, 전체 빌드 exit0 |
| planning/CI Python/audit/OpenAPI | 읽기 전용 기획 투영·CI 도구 시험·high audit·지정 Redocly 문법/참조 검사 모두 exit0 |

첫 V2는 9eeeba7에서 [26명령 성공](evidence/T277-34-g11-v2-01.json)했다. 이후 직접 쓰기 검토에서 동일 generation lease 연장과 과거 processing receipt에 자식만 추가하는 누락을 실제 검출해 아래 V1에서 보강했고 a8abc3f의 두 번째 V2를 최종으로 삼았다. **같은 사유 로컬 전수 상한2회를 모두 사용했으며 세 번째 전수는 하지 않았다.**

PG17 두 세션 시험은 서로 다른 backend PID/실제 pg_blocking_pids·Lock 대기를 확인했다. R62 변이 시험의 의도된 AssertionError는 해당 단독 fixture의 named guard 기대 실패로 검출하고 원 본문/OID/ACL/search_path를 복원한 경우에만 command exit0이다.

## 3. R61·R63·R64 조건 대응

| 승인 조건 | 구현/직접 시험·최종 V2 증거 |
| --- | --- |
| 배포 본문 단일 원본/fence | snapshots/head에는 판·digest만. owner SD 활성화 한 함수·고정 search_path/PUBLIC 회수·auth/app DML/임의 활성화 거부·부재/digest 불일치 fail-closed. verify-g11/security의 실제 권한·동명 임시 표 거부. DevOps 시작 전 digest 대조 SQL은 runbook |
| 잠금·판 경합 A06 | 사용자 user→연결→세션→fence 공유, 활성화 head 배타만. 두 실제 PG 세션에서 제출→활성화 대기/옛 성공 보존·새판 재확인 거부, 활성화→제출 대기/낡은 manifest 거부·사건0·새판 새 접수 성공 |
| 별도 재동의/R63 | 전용 kind/receipt/namespace/source XOR·두 필수판만. true/false·false/true의 실제 agree/decline·판/같은 source·422·owner/교체0·이전 판/선택/가입시각/기존 seller 보존. 이후 다른 true/true receipt 성공. 혼합 뒤 owner 발급/현재 owner 재확인 거부 |
| TTL·소비·제한 재확인 | OIDC10분/signup·reconsent15분/owner12시간 상한·발급/hash/source/연결/판 불변·양방향 OIDC 결과 결합. 정각 만료값·user 대기·마지막 fence 대기 후 권한/발급/proof/receipt 모두 만료 거부. 두 세션 소비 CAS1/재소비0. 같은 key/digest 기존 receipt만, 새 key/다른 source/namespace·복원0 |
| 가입/접수 원자성 | 부모 receipt와 source 사건 INSERT 양쪽에서 deferred 결과 검사. 이전 processing 접수에 자식만 추가 거부. auth의 최초 가입 사실은 signup 전용 접수/세 사건만, INSERT/임시 표 위장으로 합성 거부. 정상 signup/reconsent/거절은 통과 |
| 첫 유효 종료 A07/A08 | 첫 참조/T/due=T+720시간·불변·반복/다른 key 경합1개·세션/기귀속 거래/연결/기기 의도 회수. 발급 먼저→새 세션까지 회수, 종료 먼저→발급0. 기기 미회수/빈 원장 근거·완료 주장 거부, provider 불명/실패·stale CAS·재시도/반복 완료에도 T 이동0 |
| R64 seller background | 사용자 so_auth_lock_user를 완화하지 않음. seller/RLS 문맥 + users 내부 FOR SHARE이며 KEY SHARE 아님. 실제 user=NULL 정상 worker INSERT·SHARE끼리 동시 commit, 다른 seller42501·종료/ambiguous23514·시계0. 종료 양 순서 실제 대기와 기존 lease 상한/AI·기기/세션 회수, 동일판 lease 연장/AI 부활 거부 |
| callback A09 | revision 고정 CHECK·근거 누락/다른 소속/관찰 판·확정 배정 이동 거부. auth의 배정/증거 DML 없음·runtime webhook55000, owner/verify DB의 명시 합성 배정만. ambiguous/timeout은 잠정 차단·새 시계0. 실제 카카오 대조/배정 실행 경로 없음 |
| 파기/재가입 A10 | 전체 파기 함수55000·동일 auth_subject 새 user UNIQUE 거부. T 산식/효력 불변만으로 파기 증거를 대신하지 않음. 27/29 실제 증거 전 해제0 |

외부 토큰/Origin/CSRF·현재 연결 진위·배포 manifest·외부 provider/기기 drain/원장 내구성은 BE/배포자의 책임이다. DB는 저장 소속/판/TTL/CAS/불변/원자성/권한을 검사한다. scheduler·기기 actor를 owner로 위장하지 않는다. 일반 owner 요청의 principal 정합화는 T277-37 별도 배정이다.

## 4. R62 추가3건과 R59 보존

| R62 | 최종 source 시험 |
| --- | --- |
| ① 두 dispatch 분기 단독 | previous_dispatch_event=사건만, previous_dispatch_time=시각만. 각각 같은 seller/item ORD34가 so_unmatched_cancel_event의23514/함수명/정확 메시지로 거부. 사건/시각 분기 각각을 제거한 두 변이 모두 해당 단독 자료의 기대 실패로 검출 |
| ② delivery/dispatch 비간섭 | send/delivery/dispatch/event-only/time-only × 같은 seller 다른 item/다른 seller =10개 정상 commit. 같은 seller/item은 독립 부정으로 거부. 정상 그래프가 아닌 R60 승인 직접 과거 이력임을 코드에 표시 |
| ③ 격리 전제 실행 검사 | flag·URL 이름·/tmp socket·실제 DB명·PG17·TCP 없음·실제 Unix 연결을 시작/trigger 중지 직전 검사. 명시 없음/잘못된 이름/다른 실제 DB 거부·부정 대상 DDL/자료0. 변이 후 원 함수 metadata 복원 |

R59 1~7은 [PR36 검수](https://github.com/tom783/sellerOrder/pull/36#issuecomment-7680624421)와 [당시 기록](T277-34-r59-verification.md)에 있다. G11은 그 SQL/기존6개 바이트를 보존하고 현재 verify-r58·upgrade/down·schema/ACL/type 검사로 회귀를 대조한다. actor_type=system 문자열의 신뢰·직전 외부 사실/동결 판·root 선잠금은 여전히 BE 책임이다.

## 5. 실패/교정 이력과 source 분리

아래 이름은 모두 evidence의 T277-34-g11-이름.json/log 원문이다. 초기 로그에서 미추적 새 스크립트가 source 목록에 빠진 경우를 최종 코드 동등성 근거로 재사용하지 않았다. [표시 로그 공백 정리 기록](evidence/T277-34-g11-log-normalization.json)은 줄 끝 공백만 정리했고 JSON stdout/stderr/exit 원문을 바꾸지 않았다.

| 실행 | 실제 실패/교정 |
| --- | --- |
| ddl-v1-01/02 | SQL CASE 괄호42601→교정 후7개 적용0 |
| auth-v1-01/02/03 | OIDC hash GUC 누락 RLS→문맥 교정, 과거 가입 deferred 검증 순서→먼저 flush. DB 직접 시험0 뒤 BE setup OIDC1시간 실패/16skipped 보존 |
| types-v1-01/partial-v1-01 | regex 공백 lint→표기 교정. 부분 DB/새7개/schema/types/tsc/lint0 |
| race-v1-01/upgrade-v1-01 | 혼합/실제 두 세션0. 불명T 합성 자료가 old session guard에 선행 거부→과거 사실 먼저 flush, 목표 preflight 검증 |
| regress-v1-01/02/03 | 새 admission이 기존 snapshot 오류를 가림→새 trigger 순서 보존. app 문맥/가입 helper가 바꾼 tenant 복원 누락→원인 보존·정상 문맥 교정. 기존 제약/G09/경합0 |
| security-v1-01/harden-v1-01 | 다른 OIDC 원인의 기존 세션 결합이 허용됨→양방향 guard. 사용자 문맥 문제를 fixture로 숨기지 않고 R64 판정에서 admission seller SHARE로 교정 |
| strengthen/r64/consumer/bridge/ttl-v1-01 | Promise 타입 추론→unknown 교정. R64 실제 양 순서/공유 호환0. 합산 BE16/16. G09 upgrade 문맥 누락 선행42501→정상 seller만 설정해 원래 입력 guard 도달. 4종 마지막 fence TTL0 |
| renewal/receipt-child-v1-01 | 종료 lease 동일판 연장·이전 processing 접수의 부모 없는 사건 추가가 거부되지 않음→직접 부정 검출/원문 보존 |
| atomic-v1-01/02 | 두 누락·AI 부활/가입 source/임시 표 위장 보강, 정상 가입·혼합·BE16/16·기존 제약/schema/types/tsc/lint0 |
| v2-01/02 | 첫 source26명령0 이후 추가 누락 검출. 보강한 최종 a8abc3f에서26명령0. 최종은 두 번째이며 실패 기대값/검사 범위를 낮추지 않음 |

## 6. BE 인수·적용/복구·남은 일

T277-40 원 commit **ff386d5112a6f8b95b87b8810b59fd1fbb6db7e3**의 유일 부모는 f77ef58이고 변경은 pg-fixture.ts 하나다. [부모/author/파일 SHA 증거](evidence/T277-34-r57-fixture-input.json)와 author 보존 인수 **0d027117fd9f2804ec0cdcb984f89bcbf8e88f77**를 대조했다. 파일 SHA-256은 `9ca6f0f94ba30dff587c6bada5455e3c1c0050f35ea8ec582aa4150d3672a808`이다. 최초0/16·외부 보고15/16을 성공으로 바꾸지 않고 R64 합산/최종16/16과 source를 구분한다. BE helper/테스트 본문·API/repository/service는 수정하지 않았다.

기존6개 migration과 기존 사실/OID·ACL을 보존한 expand다. 최초 T 불명(기존 closure 또는 종료 표식)이 있으면55000으로 전체 적용을 중단한다. requested/completed/migration now backfill0. writer drain·같은 SHA·활성 fence/digest 확인 뒤 인수하며 새 down은55000/지정 메시지로 닫는다. 부분 실패는 자료/history 보존 후 roll-forward다. 파기 자료·권한을 되살리는 down/복원을 하지 않는다.

wiki-flush는 이 워크트리에 적용했다. 다음 판정은 초안 PR의 동일 head 필수7잡, 개발 총괄 등급2 독립 검수, 조정자의 main 반영이다. 이 ready 기록만으로 T277-34/항목301을 닫거나 AUTH-1 준비 완료라고 하지 않는다.

미실행: 실제 외부 카카오/판매처·연락처 키·실제 서비스/운영 이미지·운영 DB·실제30일 경과·전체 파기/물리 잔존·백업/운영 복원·브라우저 시각 시험. CI의 amd64 모의 이미지/Caddy·보안 도구와 브라우저 보류 잡은 해당 원격 결과로만 판정하며 운영/시각 통과로 확대하지 않는다.

## 7. 첫 원격 CI의 출처 digest 탐지와 후속 후보

PR37 head1d14ba0의 [CI49174466358](https://github.com/tom783/sellerOrder/actions/runs/49174466358)은6잡 성공/static 실패다. gitleaks52건을 공식8.30.1 native 배포 checksum 대조 뒤 동일 source tree에서 재현했고, 모두 파일 SHA-256/Git commit 식별자임을 원 파일/행·Git 객체로 확인했다. [52건 분류/표기 이력](evidence/T277-34-gitleaks-provenance-format.json)에 남겼다. 실제 자격·비밀을 redaction/allowlist로 숨긴 것이 아니다.

후보는 경로/판 이름을 JSON key로 두고 digest를 value로 붙이던 출처 표기를 명시 행(path 또는 file / sha256 또는 commit)으로 바꾼다. 로그는 출처 header만 재구성하며 stdout/stderr/exit 원문 JSON은 바꾸지 않는다. R61 고정 입력 원본은 d151726 Git 객체로 유지하고 현재 표시의 commit 값은 동일하다.

DB 비교 도구 schema-snapshot.ts의 변경은 checksum list 직렬화2줄이며 SHA-256 계산·정렬·전체 비교/거부·ACL/역할/이력 검사와 보안 탐지 규칙은 유지했다. 실제 schema-security.json을 PG17 catalog에서 다시 생성했고, checksum7쌍/다른 metadata 전체·schema.sql이 이전 판과 같음을 정규형으로 대조했다. 고의 checksum drift 거부·타입/tsc/lint 등 [V1](evidence/T277-34-g11-checksum-format-v1-01.json)도 성공했고 [native gitleaks52→0](evidence/T277-34-checksum-format-review.json)을 확인했다.

비교 도구 코드 바이트가 a8abc3f와 달라진 사실을 예외 표에 명시한다. 질문 msg_6f84413da74b 뒤 조정자 응답 없이 종료되어 직접 판정하라는 Orca 인계(msg_b67313346932)를 받았다. 이 변경은 저장 의미/검증 계산·대조를 바꾸지 않는 출처 직렬화이므로 완료한 PG17 metadata V1·checksum drift 거부·native gitleaks0과 새 동일 head 필수 CI로 인수하기로 판단했다. 이를 개발 총괄의 추가 설계 승인으로 부르지 않는다. 로컬 V2 상한2회를 유지하고 세 번째 로컬 전수는 실행하지 않는다. 새 동일 head의 필수7잡이 성공하기 전에는 ready로 보고하지 않는다.
