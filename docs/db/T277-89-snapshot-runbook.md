출처: T277-89 전용 브랜치 `tom783/T277-89-snapshot-db` · 기준 main `d7b4b75` · R146/R147 승인 B안 · 실행 판/검증은 [검증 기록](T277-89-snapshot-verification.md) · 2026-12-19 KST.

# 홈·목록 snapshot 적용·복구·소비

이 문서는 실행 순서의 인계이며 운영 실행 승인이 아니다. DB 원본은 [DB §18](../contracts/DB.md#18-t277-89-홈목록-snapshot-저장--r146r147)과 `20261219010000_read_snapshots.sql`이다. HTTP/repository·cleanup scheduler·환경변수·인프라는 구현하지 않는다. 구체 운영 연결/승인/backup·관측은 기존 INFRA/CI_PLAN의 same-SHA migrate 절차와 DevOps가 소유한다.

## 사전 조건과 순서

1. 개발 총괄은 R146/R147과 **현재 head** 독립 DB 검수·필수 CI7잡을 확인한다. API author(T277-90)의 home 요청시점 매출/asOf 구분과24시간 만료 판별 문구를 DB §18과 대조한다. 이전 CI/초기13표 실행을 새 판으로 승계하지 않는다.
2. DevOps는 별도 승인된 대상·배포 신원·backup/복원·lock/statement 예산을 확인한다. 현재 history11개와 [기존 SQL checksum](evidence/T277-89-inputs.json)을 대조한다. 기존 자료의 snapshot 추정/backfill은 없으며 다른 pending migration·schema drift가 있으면 중단한다.
3. 같은 SHA migrate 이미지의 기존 진입점으로12번째 expand를 적용한다. 새8개 표·함수/ACL/FORCE RLS를 설치하고 history12·schema/security snapshot을 대조한다. 운영에서 pnpm/소스 트리/verify/seed/reset을 실행하지 않는다. 기존 계정 전체파기55000·기존 보존 원장은 바뀌지 않는다.
4. API/BE 인수 전에는 새 홈·목록 공급자를 열지 않는다. T277-88은 동일 SHA의 저장 준비·API 개정판을 소비하고 현재 세션/동의/종료/fence→seller/actor/가림·활성 검사를 통과한 문맥으로 snapshot을 만든다. 구 reader는 새 표를 쓰지 않아 공존할 수 있다.
5. 최초 구성은 REPEATABLE READ transaction에서 root→상품·처리줄/차수/SCR 전체 근거·coverage→home/SCR 두 token 또는 sales token을 한 번에 commit한다. 시각·900초·work30일·xid는 DB가 발급한다. 확인되지 않은 source는 partial/uncollected이며 정확 전체 수를0으로 만들지 않는다.
6. 후속 페이지는 현재 인가/visibility를 다시 계산하고 `so_lock_read_snapshot`을 호출한 **같은 transaction**에서 필터/순번→페이지와 전체 수/집계를 읽는다. 서로 다른 transaction에서 header/행/합계를 조립하지 않는다. cursor는 원 scope token·operation/정규 요청 지문·마지막 순번에 결박한다. 함께 보낸 token 일치·limit 제외·현재 입력 검증과 SQLSTATE→HTTP 투영은 BE 소유다.
7. home의 새 표시기간 매출은 요청시점 현재 읽기로 계산하고 응답 asOf를 그 시각으로 제공한다. 원 home membership/정렬과 expires_at을 바꾸지 않는다. sales는 최초 기간의 전체 상품별 집계만 저장하고 같은 행에서 합계를 산출한다. 표시 매출을 home root에 추가하는 쓰기는 DB가 거부한다.
8. 기존 cleanup 실행기에 현재 seller의 `so_cleanup_read_snapshots(상한)` 호출을 인수한다. 새 cron은 없다. 실제 호출 주기·역할 LOGIN 연결·처리량/관측은 기존 운영 경계의 담당자가 정하고 실행한다. 이 PR에서 운영 실행·새 secret은 하지 않는다.

## 만료와 정리

- `DB clock < expires_at`: 현재 seller/actor·종류·visibility·cursor 요청지문을 검사하고 읽는다. 유효 token의 범위 불일치/미발급은400이다. 현재 인증 실패401/403이 먼저다.
- `expires_at <= DB clock < expires_at+86400초`: 같은 seller/종류의 발급 UUID는410이다. 전체 목록을 token/cursor 없이 새로 읽는다. 원 token을 연장하거나 미발급 UUID를410으로 만들지 않는다.
- `DB clock >= expires_at+86400초`: 비민감 row가 아직 남아 있어도400이다. 이24시간 이후에는 발급 이력/미발급을 구별할 수 없다는 API 한계를 명시한다. 무기한 만료 판별을 주장하지 않는다.
- payload 삭제는 현재 seller·만료 parent만 expires/id 순·FOR UPDATE SKIP LOCKED·1..1000 상한이다. 고정 자식 CASCADE와 token의 scope/요청 지문/순번 제거는 같은 transaction이다. tombstone은 UUID/seller/종류/만료와 파생 forget_at만 남는다. 같은 cleanup에서 parent 없는 forget_at 도래 token을 별도 같은 상한으로 지운다. 반환값은 지운 parent 수+지운 tombstone 수이며 전체 자식 행 수가 아니다.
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
