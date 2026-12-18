출처: 전용 워크트리 `/Users/hellground/orca/workspaces/sellerOrder/T277-89-snapshot-db` · 브랜치 `tom783/T277-89-snapshot-db` · 검수 기준 head `2562656c44d6824607d18099794afccd6b0d3c89` · 승인 API #98 병합 `a9aed1dd995363e8c2081285a4533387159f54f6`/head `0a82e449fe098e8d66e64c6e668cec4bda48b5f2` · R152 수정 조사 · 2026-12-19 KST.

# R152 SCR-05 보존 근거와 해결 후보

**결론: API가 말하는 기존 SCR-05 보존 창의 수치·기산점·만료 기록 보존 수치와 실제 저장 접점을 찾지 못했다.** 현재 PR101의 home parent900초/24시간 연결을 기존 규칙이라고 부를 수 없다. 그 연결은 수정 대상이며 새 숫자를 임의로 정하거나 payload를 무기한 남기지 않는다.

## 직접 대조한 근거

- `gh pr view 98`: MERGED, 입력 head/병합 commit 일치. API 파일의 diff를 직접 읽었다. API/HTTP·fixture/CI는 수정하지 않았다.
- 고정 병합판 API.md §2(91행)는 cursor의 권한/필터/정렬/snapshot 결박·잘못된 cursor400/보존 창 지난 cursor410만 정의하고 수치는 없다.
- §16(1710·1733행)은 일반 목록과 SCR-05가 “기존 cursor 보존 창”을 재사용하고 새 TTL을 만들지 않는다고 정의한다. §16의 connectionSummary와 SCR-05 목록은 동일 asOf/집합·별도 token을 공유한다.
- §17(1840행)은900초·expires_at+24시간이 home/sales와 관련 cursor에만 적용되며 일반 cursor/별도 SCR-05 token의 보존 시간을 바꾸지 않는다고 명시한다. 같은 읽기 경계/asOf 공유와 물리 수명 결박은 별개다.
- 고정 병합판의 기존11개 SQL과 `packages/server/src`에서 `read_snapshots`, SCR-05 읽기 저장/공급자, INVALID_CURSOR/CURSOR_EXPIRED의 실제 저장 구현을 검색했지만 대응이 없었다. `collection_checkpoints.page_cursor`는 외부 수집 진척이므로 사용자 목록 cursor의 보존 원본이 아니다. Job/AI/인증·파일/업무 보관 시계도 이 규칙으로 전용하지 않는다.
- 기존 조회 DB §3.2/Q03은 집합/정확키/상태/전체 수·같은 snapshot을 정하지만 수명 숫자나 저장 revision은 정하지 않았다. PR101의12번째 SQL이 이 읽기의 첫 실제 저장 후보다.

## 구체 해결 후보와 필요한 결정

1. **기존 승인 근거가 별도로 있다면 전달받아 적용한다.** SCR-05 payload/token/cursor를 독립 root로 옮기고 최초 생성의 asOf/MVCC 경계만 home과 일치시킨다. expiry와 만료 식별 기록은 그 승인된 SCR-05 규칙에서 발급한다. home 삭제/CASCADE와900초/24시간을 적용하지 않는다. 숫자를 caller의 임의값/default/환경변수로 대신하지 않는다.
2. **그 근거가 실제로 없다면 별도 R에서 미정 보존을 확정하고 API author가 명시한 뒤 같은 PR에서 실제 저장까지 완성한다.** 정할 항목은 SCR-05 snapshot/cursor의 기산점·유효 창, 만료 후410 식별을 유지할 기한과 기한 이후 판정이다. 이번 조사에서900초·무기한·24시간을 새 제안값으로 자동 채택하지 않는다. 독립 SCR root의 파일 구현/정리는 같은 PR에 두고 guard만 먼저 병합하지 않는다.

SCR-05의 실제 수명을 승인 근거 없이 구현하면 R152의 첫 조건을 다시 위반한다. 조정자에게 위 두 경로 중 적용할 승인 자료/결정을 한 번에 확인한다. 생성40P01/40001의 전체 rollback·새 MVCC 재구축/상한/기존503, seller 선두 정리 색인, 범위 검사 선행은 이 보존값과 별도로 수정할 수 있지만 SCR-05 최종 DDL/전체 V2·PR 재검수는 그 답을 소비해야 한다.

## R153 확정 답과 적용

개발 총괄은 별도 승인된 기존 SCR-05 수치/저장 구현이 없다는 조사에 동의하고, **새 독립 규칙**으로 listing-connection-rows snapshot/token/해당 페이지 cursor의 최초 DB asOf+900초 비연장·만료 뒤24시간 안410/그 뒤 확인 불가400 INVALID_CURSOR를 승인했다. 이는 과거값 재사용이 아니다. 일반 cursor는 이번 대상이 아니다.

공개 공유값은 home과 같은 최초 DB asOf 시각뿐이다. seller/actor/visibility와 단일 RR/MVCC 대조는 이 저장 구현의 내부 검증이며 새 API 식별자/요구가 아니다. 실제 같은12번째 migration에서 독립 connection_rows root/payload/token/cursor와 각자 cleanup을 완성하며 home parent FK/CASCADE를 두지 않는다. home은 발급 당시 SCR token UUID/확인된 전체 수 요약만 복사한다. 생성 실패 시 같은 transaction의 두 root는 전부 rollback된다. 생성 이후 home 삭제는 SCR을 삭제하지 않는 실제 경합 시험을 둔다.

API author가 별도 작은 PR에서 API §16/17의 기존창 문구를 개정하고 **API PR을 먼저 병합**한다. DB author는 API 파일을 수정하지 않으며 API102(head0c169c0, 병합f664be4)에서 새 규칙을 명시했고 해당 판의 §16/17·OpenAPI metadata·검증 기록을 인수/직접 대조했다. API 선병합 조건은 충족했으며 새 DB head의 독립 변경분 재검수는 별도다. 실제 API/CI 판 인수 현황은 검증 기록에 남긴다.
