출처: T277-89 전용 브랜치 `tom783/T277-89-snapshot-db` · R152 검수 기준 `2562656` · API98 병합 `a9aed1d`·R153 새 SCR-05 규칙 · 실행 판/검증은 [검증 기록](T277-89-snapshot-verification.md) · 2026-12-19 KST.

# 홈·목록 snapshot 적용·복구·소비

이 문서는 실행 순서의 인계이며 운영 실행 승인이 아니다. DB 원본은 [DB §18](../contracts/DB.md#18-t277-89-홈목록-snapshot-저장--r146r147)과 `20261219010000_read_snapshots.sql`이다. HTTP/repository·cleanup scheduler·환경변수·인프라는 구현하지 않는다. 구체 운영 연결/승인/backup·관측은 기존 INFRA/CI_PLAN의 same-SHA migrate 절차와 DevOps가 소유한다.

## 사전 조건과 순서

1. 개발 총괄은 R146/R147/R152/R153과 **현재 head** 독립 DB 검수·필수 CI7잡을 확인한다. API98이 제외했던 SCR-05는 R153의 새 독립900초/24시간 규칙을 명시한 API102(head0c169c0, 병합f664be4)의 §16/17·OpenAPI metadata·검증 기록과 대조했다. API102 same-head CI7잡 성공/선병합 조건은 충족했으며 이 DB 새 head의 최종 변경분 독립 재검수는 별도다. 이전2562656의 V2/CI/조건부 검수를 새 판에 승계하지 않는다.
2. DevOps는 별도 승인된 대상·배포 신원·backup/복원·lock/statement 예산을 확인한다. 현재 history11개와 [기존 SQL checksum](evidence/T277-89-inputs.json)을 대조한다. 기존 자료의 snapshot 추정/backfill은 없으며 다른 pending migration·schema drift가 있으면 중단한다.
3. 같은 SHA migrate 이미지의 기존 진입점으로12번째 expand를 적용한다. 새8개 표·함수/ACL/FORCE RLS를 설치하고 history12·schema/security snapshot을 대조한다. 운영에서 pnpm/소스 트리/verify/seed/reset을 실행하지 않는다. 기존 계정 전체파기55000·기존 보존 원장은 바뀌지 않는다.
4. API/BE 인수 전에는 새 홈·목록 공급자를 열지 않는다. T277-88은 동일 SHA의 저장 준비·API 개정판을 소비하고 현재 세션/동의/종료/fence→seller/actor/가림·활성 검사를 통과한 문맥으로 snapshot을 만든다. 구 reader는 새 표를 쓰지 않아 공존할 수 있다.
5. 최초 구성은 REPEATABLE READ transaction에서 **독립 SCR root→전체 payload/coverage/token→home root와 요약 복사→상품·처리줄/차수·coverage/home token**을 한 번에 commit한다. 공개 공유값은 최초 DB asOf 시각뿐이고 home↔SCR FK/CASCADE는 없다. 이 구현은 한 RR transaction에서 최초 자료를 조립하고 build_xid/MVCC는 내부 생성/진단에만 사용한다. 새 공통 MVCC API 식별자/조건을 만들지 않는다. SCR-05를 직접 여는 경우 독립 SCR root만 만든다. sales도 별도 root다. 시각·각900초·work30일·xid는 DB가 발급한다. 확인되지 않은 source는 partial/uncollected이고 정확 전체 수를0으로 만들지 않는다.
6. 후속 페이지는 현재 인가/visibility를 재계산한다. 기간/snapshot/정렬 생략은 내부 `so_read_cursor_binding`에서 최초 비민감 binding만 복원하고, 명시 query는 그대로 반영해 현재 요청 지문을 계산한다. `so_lock_read_snapshot`은 만료 뒤에도 범위를 먼저 검사한다. 이 primitive의 **같은 transaction**에서 필터/순번→페이지와 전체 수/집계를 읽는다. 서로 다른 transaction에서 조립하지 않는다. cursor는 원 token·operation/정규 요청 지문·기간/정렬·순번에 결박한다. sales token 자체도 최초 기간/정렬에 결박하며, 함께 보낸 token 일치·limit 제외·현재 입력 검증/HTTP 투영은 BE 소유다.
7. home의 새 표시기간 매출은 요청시점 현재 읽기로 계산하고 응답 asOf를 그 시각으로 제공한다. 원 home membership/정렬과 expires_at을 바꾸지 않는다. sales는 최초 기간의 전체 상품별 집계만 저장하고 같은 행에서 합계를 산출한다. 표시 매출을 home root에 추가하는 쓰기는 DB가 거부한다.
8. 기존 cleanup 실행기에 현재 seller의 `so_cleanup_read_snapshots(상한)` 호출을 인수한다. 새 cron은 없다. 실제 호출 주기·역할 LOGIN 연결·처리량/관측은 기존 운영 경계의 담당자가 정하고 실행한다. 이 PR에서 운영 실행·새 secret은 하지 않는다.

## 생성 충돌·재시도 인수(R152)

기존 writer 정본 rank/UUID 순서를 바꾸지 않는다. read model INSERT의 FK KEY SHARE가 상품·주문 등을 다른 순서로 잡아 writer의 FOR UPDATE와40P01 교착이 날 수 있고, 참조 root의 동시 갱신은 RR40001을 만든다. 생성은 두 코드를 성공/부분 성공으로 취급하지 않는다. **최초 포함3회(자동 재시도2회) 이내**, 기존 HTTP 전체 시간 예산/statement10초·idle5초 제한 중 먼저 도달한 한도까지만 수행한다. Job의 재시도1/2/4분 제안은 이 경계의 원본이 아니다.

1. 해당 생성 transaction 전체를 rollback한다. 미완성 home/SCR 또는 sales root·payload·token을 재사용/발급하지 않는다. 같은 abort transaction/savepoint에서 INSERT를 이어가지 않는다.
2. 새 transaction/새 MVCC에서 현재 인증·인가·가림·활성과 source 전체를 다시 읽고 독립 root들을 재구축한다. 새 asOf·UUID는 성공한 attempt가 commit된 뒤에만 응답한다.
3. 횟수/기존 총 시간 예산이 소진되면 기존503 TEMPORARILY_UNAVAILABLE(retryable=true)로 종료한다. 외부 Job/업무 쓰기나 부분 목록/오래된 결과를 대신 반환하지 않는다. 인가/범위/만료/제약 오류와 원 사용자 CAS40001→412 경로는 이 자동 재시도 대상이 아니다.

BE의 실제3회 상한/시간 예산/503 구현은 T277-88 인수다. DB 검증은 동시 실제 root UPDATE와 생성의40P01/40001을 각각 재현하고, 실패 root/token0개와 새 MVCC의 최신값 재구축을 증명한다. DB 파일이 BE 재시도 코드를 구현했다고 쓰지 않는다.

## 만료와 정리

- home/sales는 R146/R147, SCR-05는 기존값 재사용이 아닌 **새 R153**의 각 최초 DB asOf+900초·24시간 기록을 따른다. 일반 cursor는 이번 대상이 아니다.
- 현재 인증401/403·문법 검증 후 **seller/actor·종류·visibility·정규 요청 범위가 먼저**다. 범위 밖은 만료 전후 모두400이다.
- `DB clock < expires_at`: 올바른 범위의 payload를 읽는다.
- `expires_at <= DB clock < expires_at+86400초`: 올바른 범위의 발급 UUID만410이다. token/cursor 없이 같은 필터의 첫 페이지를 새로 읽으며 원 token을 연장하지 않는다.
- `DB clock >= expires_at+86400초`: 비민감 row가 아직 남아 있어도400이다. 이24시간 이후에는 발급 이력/미발급을 구별할 수 없다는 API 한계를 명시한다. 무기한 만료 판별을 주장하지 않는다.
- payload 삭제는 `(seller_id,expires_at,id)` 색인으로 현재 seller·만료 parent만 FOR UPDATE SKIP LOCKED·1..1000 상한이다. 각 root의 자식만 CASCADE하고 자기 token의 parent FK/순번만 원자 제거한다. home 삭제가 SCR payload/token/cursor를 삭제하지 않는다. 비민감 원 token UUID·기간/정렬·요청 hash와 scope 검증 hash를 남겨 생략 복원/범위 판정을 유지하고 q/원 actor ID/원문은 남기지 않는다. 원 token 참조도 FK가 아닌 불변 복사라 삭제 순서를 묶지 않는다. 같은 cleanup은 `(seller_id,forget_at,id)` 부분 색인으로 parent 없는 forget 도래 token을 별도 같은 상한으로 지운다. 반환값은 지운 parent 수+지운 tombstone 수이며 전체 자식 수가 아니다.
- parent를 이미 FOR SHARE한 reader는 정리가 skip한다. 정리 우선 RC 경합은 fresh 상태로410/400을 판정하고 RR/SERIALIZABLE40001은 전체 읽기를 rollback/retry한다. partial page를 반환하거나 업무 쓰기로 재시도하지 않는다. 지연 정리는 어느 창도 연장하지 않는다.

## 중단·복구·관측

schema/history/ACL 불일치·기존 source 변경·예상 밖 lock/deadlock·오류율/저장 증가가 있으면 기능 전환을 중단한다. 신규 임시표는 기존 source를 변경하지 않으므로 공급자/정리 소비를 중지하고 호환되는 구 reader로 복귀할 수 있다. 기존 도메인 자료나 예외를 삭제/backfill하여 문제를 숨기지 않는다. 이미 발급한 UUID의 유효기간/24시간 판별을 지키며 forward migration/구현 교정으로 복구한다. down은55000이고 표를 수동 DROP해서 복구하지 않는다. 운영 restore는 별도 승인/기존 복구 원장 대조가 필요하다.

관측 대상은 root/자식·token 크기, 만료 parent backlog·forget 도래 token backlog, 만료410/범위400·40001 재시도·lock/statement 시간·WAL/dead tuple/VACUUM이다. q/token/원문·PII를 일반 로그/진단에 넣지 않는다. fileKind는 새 저장 없이 연결별 한 줄이라는 R146 한계와 T277-91 후속을 화면/coverage 인수에 보존한다. Job 연결 근거가 없는 예외의 결손도 숨기지 않는다.

## 격리 검증 재현

빈 작업 전용 PG17.12 Unix socket·TCP 미수신 환경만 사용한다. 아래는 로컬 검증 명령이며 운영용이 아니다. Node26.15.0·pnpm12.29.0을 PATH에 둔다. Homebrew의 compile-time sharedir이 깨진 이 기계에서는 `--pg-source`가 작업 `/tmp` 안에만 설치 사본/명시 경로를 만든다. 전역 symlink/설치·기존 클러스터는 고치지 않는다.

```sh
python3 packages/db/scripts/verify-read-snapshot-suite.py <새-근거-label> --record --pg-source /opt/homebrew/Cellar/postgresql@17/17.12
# clean commit에서만 전체 V2. 같은 사유 V2 재실행2회 상한을 지킨다.
python3 packages/db/scripts/verify-read-snapshot-suite.py <새-V2-label> --v2 --pg-source /opt/homebrew/Cellar/postgresql@17/17.12
```

정상 배치의 PG17.12에서는 `--pg-source`를 생략한다. 생성 schema는 같은17.12의 Homebrew 배포판 표기만 정규화하고 숫자 engine/dump 버전·실제 catalog/ACL/checksum을 그대로 대조한다. 명령은 새 log/json을 남기고 실패 시 즉시 중단하며 기존 근거를 덮어쓰지 않는다. 생성/국소/전체 V2·원격7잡·독립 DB 검수·운영 적용을 각각 구분한다.
