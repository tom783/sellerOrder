출처: 워크트리 `/Users/hellground/orca/workspaces/sellerOrder/T277-89-snapshot-db` · 브랜치 `tom783/T277-89-snapshot-db` · 기준 main `d7b4b75ec46d0804bb5921711f32bad4b96c55b6` · 작업 T277-89/R146/R147 · 현재 실행 source/명령은 아래 근거 JSON · 2026-12-19 KST.

# T277-89 DB 검증·독립 검수 인계

현재 계약은 [DB §18](../contracts/DB.md#18-t277-89-홈목록-snapshot-저장--r146r147), 선택 근거는 [설계](T277-89-snapshot-design.md), 적용/중단/되돌리기 순서는 [runbook](T277-89-snapshot-runbook.md)이다. 원본 체크아웃·API/repository·seed/fixture·CI/인프라를 수정하지 않았다. 원장/항목 done·병합·배포·운영 DB 실행은 하지 않는다.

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

로컬 전체 V2는 clean commit `5cd9b13abf462716c0df51df3fd50a337bd95400`에서 **1회 실행·32개 명령 모두 종료0**이다. [명령/exit/source SHA](evidence/T277-89-v2-01.json)·[전체 로그](evidence/T277-89-v2-01.log)를 고정했다. 종료 후 기록된 모든 packages/apps/scripts·공개 계약 source hash를 현재 파일과 다시 대조해 차이0을 확인했다. 이후 변경은 검증/PR 기록뿐이다. 같은 사유 V2 재실행은0회다.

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

최종 head의 원격7잡/PR은 다음 인계에서 별도로 대조한다. 관찰한 최신 main은 PR96 병합 `ef31899`이며 착수/로컬 V2 기준 `d7b4b75` 이후의 독립 UI 변경은 이 DB 작업에서 수정하지 않았다. PR의 mergeability/충돌과 같은 head 원격 결과로 현재 base와의 통합 상태를 구분한다.

독립 DB 검수·API 개정판 소비·T277-88 실제 새 조회 HTTP/정본 JOIN/현재 권한·가림·coverage/운영 분포 부하 인수·기존 cleanup 운영 연결·배포/운영 실행은 별도다. 기존 앱 통합44건은 신규 공급자 지원 증거가 아니다. fileKind는 R146 임시 연결별 한 줄 한계이며 T277-91 선행을 충족하지 않았다. Job 원천 없는 기존 예외의 결손도 채우지 않았다.

핵심 가치 점검: 상품→옵션→판매처 구조·모든 관련 상품을 유지하고(P1/P2/P3), 긴급·미연결 판매를 숨기지 않으며(P5/P7), 미수집/미상 값을0으로 바꾸지 않고 같은 판매 부분집합의 공급가 차액을 보존한다(P6). 도메인 쓰기/현재 행동·공급처 묶음 처리 정책은 변경하지 않는다(P4/P8).

위키 `decisions.md`의 페이지 주인은 서비스 기획 총괄이므로 수정하지 않았다. 조정자에게 전달할 수정 제안: “2026-12-19 개발 총괄 R146/R147: home은 집합/순서만 고정하고 표시 매출은 요청시점 현재 읽기, sales는 첫 표시기간 행/합계를 고정;900초 비연장·만료 이력24시간 안410/뒤400·fileKind는 T277-91까지 연결별 한 줄 — 근거 DB §18/본 PR.” PR 전 wiki-flush는 대기0·변경0이었다.
