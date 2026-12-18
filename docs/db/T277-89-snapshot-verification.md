출처: 워크트리 `/Users/hellground/orca/workspaces/sellerOrder/T277-89-snapshot-db` · 브랜치 `tom783/T277-89-snapshot-db` · 검수 기준 `2562656c44d6824607d18099794afccd6b0d3c89` · 인수 API98 병합 `a9aed1dd995363e8c2081285a4533387159f54f6` · 작업 T277-89/R146/R147/R152/R153 · 현재 실행 source/명령은 아래 근거 JSON · 2026-12-19 KST.

# T277-89 DB 검증·독립 검수 인계

현재 계약은 [DB §18](../contracts/DB.md#18-t277-89-홈목록-snapshot-저장--r146r147), 선택 근거는 [설계](T277-89-snapshot-design.md), 적용/중단/되돌리기 순서는 [runbook](T277-89-snapshot-runbook.md)이다. 원본 체크아웃·API/repository·seed/fixture·CI/인프라를 수정하지 않았다. 원장/항목 done·병합·배포·운영 DB 실행은 하지 않는다.

## R152 변경분·R153 현재 인수 상태

**PR101은 조건부 검수의 수정 후보이며 최종 승인/병합이 아니다.** 입력 head2562656의 CI [50343670086](https://github.com/tom783/sellerOrder/actions/runs/50343670086)은7잡 성공이다. 이 결과와 아래 과거 V2는 새 판 성공으로 승계하지 않는다. [API102](https://github.com/tom783/sellerOrder/pull/102)는 MERGED·head0c169c0d89449b0c35676c9043c88b6617b24f01·병합f664be4698f27263828ce212fac05f92f10e2168이고 같은 head [CI50348490374](https://github.com/tom783/sellerOrder/actions/runs/50348490374)의7잡이 성공했다. 직접 diff/API §16·17·OpenAPI snapshotRetention·API 검증 기록을 대조하고 최신 main으로 인수했다. 공개 공유값은 최초 DB asOf 시각뿐이며 새 MVCC API 식별자/조건을 요구하지 않는다. API 선병합 조건은 충족했고 이 DB 변경분의 새 head 독립 재검수는 별도다.

| R152 항목 | 검수 입력2562656의 동작 | 수정판·실제 증거 |
| --- | --- | --- |
| 필수1 SCR-05 보존 | home parent가 payload/token/cursor를 함께 퇴역 | 별도 승인 근거 부재를 조사한 뒤 **새 R153 규칙**을 승인받음. connection_rows 독립 root·payload·token·cursor, 각 최초900초/만료 이력24시간. API 공유값은 최초 DB asOf 시각뿐이고 같은 RR/MVCC·seller/actor/visibility 검사는 내부 구현 경계다. home은 token UUID/확인된 전체 수 요약만 복사하고 FK/CASCADE 없음. RS03-SCR/RS04에서 SCR 단독 생성·다른 생성판/가림 거부·SCR FOR SHARE 중 home만 정리·SCR payload/cursor 존속·이후 SCR 자체 정리 확인 |
| 필수2 생성 충돌 | FK KEY SHARE와 writer의 반대 순서/동시 갱신 실패 경계가 문서에서 빠짐 | DB §18.2/runbook에40P01/40001 전체 rollback·새 MVCC 전면 재구축·최초 포함3회/자동2회·기존 총 시간/statement10초·idle5초 예산·소진503·commit 전 UUID 미발급 명시. RS07은 실제 writer root UPDATE/FOR UPDATE 경합으로 두 코드를 각각 재현하고 실패 root/token0·새 transaction 최신값 관측/재구축commit을 확인. BE 재시도 코드는 T277-88 소유 |
| 필수3 정리 색인 | expires/forget 선두 | `(seller_id,expires_at,id)`·`(seller_id,forget_at,id)`로 변경. 실제 PG catalog indexdef를 assertion으로 확인, seller 격리/상한/잠금 skip 회귀 유지 |
| 참고1 범위/만료 우선순위 | 만료부터 검사해 범위가 다른 만료 요청도410 가능 | scope 검증을 clock 판정 앞에 둠. payload 정리 뒤에도 actor/visibility/request의 비가역 검증 hash와 원 token UUID·기간/정렬의 비민감 binding을 같은 forget_at까지 보존. 내부 binding helper로 생략값만 복원하고 현재 query를 재해시. RS04/RS08에서 정리 전후 정당 만료410·다른 q/기간/정렬/actor/visibility400 확인. 원문 q/actor/visibility·서명키 추가 없음 |

8표/107표/12판을 유지하며 결제 fact 복제·새 fileKind·환경변수·인프라는 추가하지 않는다. 기존11 SQL은 기존 checksum manifest와 일치한다. home의 표시 매출/응답 asOf는 요청시점 읽기, sales의 첫 기간/행/합계 고정·home900초 비연장도 유지한다. 일반 cursor는 이번 보존 대상이 아니다.

### 이번 수정 국소 V1

`python3 packages/db/scripts/verify-read-snapshot-suite.py r152-v1-06 --record --pg-source /opt/homebrew/Cellar/postgresql@17/17.12`의 [명령/exit/source SHA](evidence/T277-89-r152-v1-06.json)·[로그](evidence/T277-89-r152-v1-06.log)는 **13명령 모두0**이다. 빈 DB12판·RS01~08·직전11판→12판/재실행·원천/함수/ACL 불변·generated schema/security/type 차이0을 실제 격리 PG17.12에서 확인했다. 특히 RS07은 실제 경합이며 mock 성공이 아니다. V1-06의 migration·검증/타입 생성 코드 SHA는 최종 파일과 같고, --record로 생성된 schema/security는 그 뒤 같은 DB의 check가 대조했다. JSON source 목록은 생성 전 채집이므로 두 생성 파일의 시작 SHA를 최종 생성물 SHA로 주장하지 않는다. clean commit 전체 V2가 최종 생성물까지 고정한다.

R152의 V1-01~06은 단계별 교정/보강 뒤 각각 새 label·새 격리 DB에서 실행했고 모두13명령 종료0이다. 전체 V2 실행으로 세지 않는다. 01~03은 당시 미공개 merge head4b1762c, 04도 같은 head이며, merge 메시지를 한국어로 교정한 뒤05/06의 기준 head는d3553a0이다. 각 실행의 실제 변경 source는 JSON SHA가 원본이다.

### 이번 수정 전체 V2와 재검수 경계

최종 코드/공개 계약·생성물을 clean commit **`c632324ae1a79888fda9b866f506ad7d92c52e2a`**에 고정하고 `python3 packages/db/scripts/verify-read-snapshot-suite.py r152-v2-01 --v2 --pg-source /opt/homebrew/Cellar/postgresql@17/17.12`를 실행했다. [32명령/exit/source SHA](evidence/T277-89-r152-v2-01.json)·[전체 로그](evidence/T277-89-r152-v2-01.log)의 **32개 명령 모두0**이며 완료 뒤 기록된 모든 packages/apps/scripts·공개 계약 SHA와 현재 파일 차이0을 확인했다.

- 실제 PG17.12: db:verify의 RS01~08·역할/ACL/FORCE RLS·G09/G11·공급가/템플릿 등, 빈 DB12판·직전11판/initial upgrade·재실행/음성 drift/down55000·기존 보존의 경합/격리 restore 모두 성공했다. 기존11 SQL checksum과 기존 원천/함수 본문·OID/ACL을 유지했다.
- generated schema/security/type은 실제107표/12판 catalog와 차이0이다. lint/typecheck·tokens/API 생성 대조·audit(알려진 취약점0)·actionlint/gitleaks(탐지0)·build·기획/CI scope 검증이 성공했다. 기존 루트 Dockerfile lint 보류는 변경하지 않았다.
- unit173건, 실제 PG 앱 integration44건, 계약387건 모두 성공했다. 이 앱 회귀는 신규 조회 공급자/HTTP 재시도 구현 완료 증거가 아니다. 이번 RS07은 별도 실제 DB 생성 경합 증거다.
- 전체 V2는 과거 기준판1회 + R152/R153 새 변경 사유1회 = **누적2회**이며 이번 사유의 재실행0회다. V1-01~06은 전체 V2가 아니다. 과거 성공을 새 판에 승계하지 않았고 실패 원인 없이 반복 실행하지 않았다.

V2 이후 근거 추가 단계의 git diff --check에서 pnpm 원출력의 말미 공백33줄이 발견됐다. 검사 실패를 커밋 중단 조건으로 연결하지 못해 기록 커밋2ec9c22에 포함됐고, 후속 기록 교정에서 .log의 말미 공백만 제거했다. 과거 기준판 V2 .log에도 같은33줄이 있어 표시 공백만 함께 정리했다. 두 JSON의 원 command output/exit와 실행 source SHA는 그대로 보존한다. 승인 main에서 인수한 다른 작업의 원 로그 공백은 수정하지 않으며 PR 작성 범위(origin/main 대비)의 diff 검사를 구분한다. 최종 diff 검사는 다시 확인하며 코드·공개 계약 변경/전체 V2 재실행은 아니다.

새 PR head는 위 코드에 이 검증 기록/원 로그만 추가한다. 원격 필수7잡은 **그 새 headSha**와 대조해 PR101 본문/후속 코멘트에 run URL·각 상태를 기록한다. 진행 중은 성공으로 쓰지 않는다. 변경분 독립 DB 재검수·T277-88 인수·병합·운영 실행은 별도다.

검수 기준2562656 대비 검토할 작성 파일은 DB.md §18, 본 설계/조사/검증/runbook·evidence, 신규12번째 SQL, schema.sql/schema-security.json/src/database.ts와 generate-types.ts/verify-read-snapshots.ts이다. `git diff 2562656..<새-head> -- docs/contracts/DB.md docs/db packages/db`로 작성 범위를 분리해 볼 수 있다. API98/102와 UI96/100은 승인된 main을 merge로 인수한 변경이며 이 DB 작업자의 수동 수정이 아니다. 충돌/미해결 thread·최종 CI 상태는 PR 현재 판으로 따로 확인한다.

## 변경과 고정 입력

기존11개 migration의 [checksum manifest](evidence/T277-89-inputs.json)를 보존한다. R146/R147을 소비해12번째 SQL 하나에 실제 저장8표·tenant/행위자/불변/만료 guard·읽기 잠금/정리 primitive를 포함한다. 같은 catalog에서 schema.sql/schema-security.json/Kysely 타입을 재생성한다. DB 검증 연결만 package.json의 db:verify/db:verify:migrations에 추가하고107표/12판/down55000 기준을 갱신한다. 구 양식 upgrade 시험은 여전히 구10판의 자료/함수를 대조하며 최종 최신12판 개수만 갱신했다.

Homebrew PG17.12 배포판의 dump 표기 suffix만 schema generator에서 정규화한다. 숫자 engine/dump17.12·catalog·권한·실제 migration 바이트는 정규화하지 않는다. 기존 dump 블록의 변화는 마지막 schema_migrations INSERT의12판 추가뿐이고 기존 constraint 위치 이동은 pg_dump dependency 순서다. 운영 schema/history 의미를 바꾸거나 이전 검증을 새 판에 승계하지 않는다.

## 로컬 환경과 국소 결과

Node26.15.0·pnpm12.29.0·PostgreSQL17.12(Homebrew), 작업 소유 `/tmp` Unix socket·TCP 수신 없음·새 빈 DB만 사용한다. 전역 PG sharedir/timezone 경로 결함은 시스템을 수정하지 않고 `--pg-source`로 task 전용 재배치 사본을 만들어 해소했다. 로컬 명령/전체 stdout·exit와 source SHA는 log/json에 남는다. schema/type 생성과 실제 DB 시험·정적 검사·전체 V2·원격 CI는 각각 구분한다.

[B 국소06 명령/소스](evidence/T277-89-b-focused-06.json)·[로그](evidence/T277-89-b-focused-06.log)에서 빈 DB12판 적용, RS01~06, 직전11→12 upgrade, 재실행, 기존 원천/함수 OID·본문·ACL 보존, schema/security/type 대조가 성공했다. 이 판 뒤 정리 우선의 동시 만료 시험을 보강했고 최신 결과를 아래에 별도 기록한다. 1001상품 평균 행 폭410byte·table+index950272byte, 뒤50행은 work_position keyset Index Scan으로 실제50행/0.026ms였다. 이 소형 합성값은 운영 분포·SLO/전체 Q01~Q08 JOIN 성능 보장이 아니다. 삭제 뒤 dead tuple/VACUUM의 파일 공간 회수도 이 값으로 보장하지 않는다.

| 실제 DB 검증 | 범위 |
| --- | --- |
| RS01 | 고정 MVCC·seller FK/구성원 배열의 소속/중복·home 표시 매출 복제 거부·SCR 정확키/닫힌 members·원본 collection_delayed/Job.kind 읽기 범위 |
| RS02 | 최초900초 비연장·KST30일·cursor operation/요청 지문·다른 namespace/visibility/actor/seller 거부 |
| RS03 | namespace/coverage 누락 commit 원자 거부·첫 표시기간 sales 행/전체 합계·원본 갱신 뒤 고정 membership/정렬 |
| RS04 | fresh clock 만료·읽는 중 cleanup SKIP LOCKED·parent/자식 삭제와 비민감 token 원자 퇴역·미발급400/만료410 |
| RS05 | 만료+24시간 직전410/도달후400·아직 남은 row도400·제한 물리 정리 |
| RS06 | 실제 parent lock 대기/정리 우선 경합, RC410·RR40001과 전체 재시도 뒤410 |
| RS-UPGRADE | 직전11판 합성 자료/기존 함수 OID/본문/ACL 보존·12판 재실행·과거 snapshot/보존값 추정0 |

최신 [B 국소09 명령/소스](evidence/T277-89-b-focused-09.json)·[로그](evidence/T277-89-b-focused-09.log)는 실제 source와 일치한 SQL/생성판에서 RS01~06/upgrade/schema/type이 모두 성공했다. 특히 정리 우선의 RC410·RR40001과 전체 재시도410, read kind/Job.kind 소속·정확키의 canonical 중복 거부를 포함한다. 국소08도 같은 경합이 성공했고,09는 canonical 처리 키/생성 타입 교정판이다. 전체 V2·원격 CI는 별도로 아래에 기록한다.

## 실행 실패 이력과 교정

- 초기 A의 [01](evidence/T277-89-focused-01.log)~[04](evidence/T277-89-focused-04.log)는 native PG sharedir/timezone·재배치 suffix 사전 실패다. [05](evidence/T277-89-focused-05.log)는 A13표12판 빈 DB 적용/생성 뒤 TTL0의 CHECK 이전 trigger 오류 분류 차이로 중단했다. A는 미채택이며 이 결과를 B의 검증으로 사용하지 않는다.
- B [01](evidence/T277-89-b-focused-01.log)은 PL/pgSQL IF 내부 CASE를 괄호로 묶지 않은 문법 오류, [02](evidence/T277-89-b-focused-02.log)는 다른 표의 generic NEW record에서 checkpoint 필드를 미리 해석하는 오류를 발견했다. CASE 경계와 표별 분기를 교정했다.
- B [03](evidence/T277-89-b-focused-03.log)은 첫 B 국소 시험/upgrade/생성 대조 성공이다. 이후 범위 검증·1001행 측정을 보강하며 [04](evidence/T277-89-b-focused-04.log)의 잘못된 합성 sales_source enum을 기존 toss로 교정하고 [05](evidence/T277-89-b-focused-05.log)의 trigger 변수/SQL alias 충돌을 교정했다.
- B [07](evidence/T277-89-b-focused-07.log)은 정리 우선 시험의 잠금 관측을 잠금 보유 transaction에서 조회해 대기를 확인하지 못했다. 관측을 독립 control 연결로 옮기고 잠금 중 실제 DB clock 만료→cleanup을 실행하는 방식으로 교정했다. [06](evidence/T277-89-b-focused-06.log)의 성공을 이 보강 시험 통과로 주장하지 않는다.

이 국소 개발 실행은 전체 V2가 아니다. 실패 후 원인을 교정한 뒤 새 label/새 빈 DB로만 재실행했고 원 로그를 덮어쓰지 않았다. 전체 V2 실행/같은 사유 재실행 횟수는 다음 절에 고정한다.

## 전체 V2·원격 CI·남은 관문

로컬 전체 V2는 clean commit `5cd9b13abf462716c0df51df3fd50a337bd95400`에서 **1회 실행·32개 명령 모두 종료0**이다. [명령/exit/source SHA](evidence/T277-89-v2-01.json)·[전체 로그](evidence/T277-89-v2-01.log)를 고정했다. 해당 실행 직후 기록된 source hash와 당시2562656판을 대조해 차이0이었다. R152/R153의 현재 source에는 적용하지 않는 **과거1회 성공**이며 당시 같은 사유 재실행은0회였다. 이번 수정의 전체 V2는 별도로 기록한다.

| 로컬 전체 명령 | 실제 결과 |
| --- | --- |
| db:verify | 기존 제약·역할/ACL·G09/G11·공급가·공개선택·시험신원·양식과 신규 RS01~06 실제 실행 성공 |
| db:schema:check / db:types:check | 실제107표·history12·역할/ACL/SQL checksum·dump/타입 차이0 |
| db:verify:migrations / --from-initial | clean·직전판/initial upgrade·drift 음성 시험·재실행·down55000·이전 함수/자료 보존 성공 |
| db:verify:retention:suite | 기존 보존 clean/initial/직전판/부적합 원자거부·실제 경합/계획/격리 restore 성공 |
| lint/typecheck·tokens:check·api:web-types:check | 전체 성공·기존 생성물 차이0 |
| audit / static.sh | 알려진 취약점 없음·actionlint 성공·gitleaks 탐지0. 기존 루트 Dockerfile 부재의 lint 보류는 그대로 |
| unit / ci:integration / ci:contract | 전체 성공·실제 PG 앱 통합44건·계약362건 실패/건너뜀0 |
| build / planning / CI scope unittest / diff check | 전체 성공·기획 동기화/경로7건 성공 |

입력2562656의 원격7잡은 성공했다. 이번 수정 중 main의 API98 병합 a9aed1d를 충돌 없이 인수했다. API/독립 UI 파일은 merge로 인수했으며 수동 작성하지 않았다. 이번 최종 head의 원격7잡/PR은 별도 대조한다. PR의 mergeability/충돌과 같은 head 원격 결과로 현재 base와의 통합 상태를 구분한다.

독립 DB 검수·API 개정판 소비·T277-88 실제 새 조회 HTTP/정본 JOIN/현재 권한·가림·coverage/운영 분포 부하 인수·기존 cleanup 운영 연결·배포/운영 실행은 별도다. 기존 앱 통합44건은 신규 공급자 지원 증거가 아니다. fileKind는 R146 임시 연결별 한 줄 한계이며 T277-91 선행을 충족하지 않았다. Job 원천 없는 기존 예외의 결손도 채우지 않았다.

핵심 가치 점검: 상품→옵션→판매처 구조·모든 관련 상품을 유지하고(P1/P2/P3), 긴급·미연결 판매를 숨기지 않으며(P5/P7), 미수집/미상 값을0으로 바꾸지 않고 같은 판매 부분집합의 공급가 차액을 보존한다(P6). 도메인 쓰기/현재 행동·공급처 묶음 처리 정책은 변경하지 않는다(P4/P8).

위키 `decisions.md`의 페이지 주인은 서비스 기획 총괄이므로 수정하지 않았다. 조정자에게 전달할 수정 제안: “2026-12-19 개발 총괄 R146/R147/R153: 독립 SCR-05는 새900초 비연장·만료 이력24시간 안410/뒤400이고 home과 최초DB asOf 시각만 공개 공유; home은 집합/순서만 고정하고 표시 매출은 요청시점 현재 읽기, sales는 첫 표시기간 행/합계를 고정;900초 비연장·만료 이력24시간 안410/뒤400·fileKind는 T277-91까지 연결별 한 줄 — 근거 DB §18/본 PR.” 초기 PR 전 wiki-flush는 대기0이었다. R152 수정 PR 갱신 전에는 도구가 대기1줄(T277-92 완료 요약)을 이 전용 위키에 붙였다. 원본 위키·decisions 페이지는 수정하지 않았다.
