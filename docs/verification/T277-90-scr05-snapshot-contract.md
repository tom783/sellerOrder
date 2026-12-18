# T277-90 R153 SCR-05 독립 보존 계약 검증

기준: [#98 병합판](https://github.com/tom783/sellerOrder/commit/a9aed1dd995363e8c2081285a4533387159f54f6) · 작업 공간 `T277-90-scr05-snapshot-contract` · 원장 T277-89의 R153 승인 답과 T277-90 후속 인계 · 검증 등급 V2(공개 계약).

R153은 기존 승인값의 재사용이 아니라 SCR-05 `listing-connection-rows` snapshot·token의 새 독립 규칙이다. 최초 DB asOf부터900초 동안 유효하고 읽기·페이지·재생으로 연장하지 않는다. 만료 시각부터24시간 동안 남는 비민감 판별 근거로 확인되는 만료는 기존410 `CURSOR_EXPIRED`, 그 뒤 발급 여부 확인 불가는 기존400 `INVALID_CURSOR`다. 정확한 경계는 `readAt >= expires_at`에서410, `readAt >= expires_at+24시간`에 판별 근거가 없으면400이다. 잘못된 token·범위 밖400과 최초401/403은 유지한다. 두 오류 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 다시 읽는다.

홈과 SCR-05는 최초 DB asOf 시각만 공유한다. 이름 공간·만료·수명·판별 근거·정리는 독립이며 홈의 재발급·만료·정리로 SCR-05를 연장하거나 함께 제거하지 않는다. 일반 cursor는 이 결정 대상이 아니다.

후속 검수에서 공유 범위를 최초 DB asOf 시각으로 한정했다. 이번 변경으로 공통 MVCC 식별자나 구현 조건을 추가하지 않으며 기존 R146의 현재 매출을 최초 MVCC/asOf로 소급하지 않는 읽기 일관성 설명은 유지한다. 이번 PR에 추가된 이전 홈·파일 완료 요약 한 줄은 R153의 SCR-05 독립 보존 결정으로 교체하고 기존 위키 기록은 그대로 둔다.

## 변경과 소비자 영향

- API.md §16의 기존 보존 창 재사용 문장을 R153으로 교체하고 §17의 SCR-05 제외 설명을 독립 규칙 참조로 맞췄다.
- OpenAPI는 SCR-05 snapshot query·요약 token·페이지 설명과 홈 token의 독립 경계 설명만 고친다. `x-work-read-contract.listingConnectionRows.snapshotRetention`에 승인 수치·기산점·비연장·독립성·오류를 기록했다.
- 경로·operationId·필드·required·타입·공통400/410 응답과 오류 코드는 같다. 일반 Cursor와 공통 Error400/Error410은 설명까지 같은 지문으로 대조한다. 새 오류나 TTL 설정·환경변수는 추가하지 않는다.
- `pnpm api:web-types`로 웹 읽기 생성 파일을 재현한다. 생성 결과는 주석만 바뀌고 타입 형태는 같다. 직접 소비자는 SCR-05 연결 목록과 상품/홈의 `connectionSummary`, 생성 타입을 사용하는 웹 셸·계약 fixture/시험이다. 실제 조회 공급자는 이 수명 규칙을 별도 구현해야 하며 이번 PR은 서버를 개방하지 않는다.

## 회귀와 재현

`listing-connection-rows.contract.test.ts`의 기존47건에 R153 회귀10건을 더한다. 실제 OpenAPI와 생성 타입을 소비하며 합성 시간표가900초 직전·정각·만료 판별24시간 직전·정각·이후와 미발급 token을 대조한다. snapshot과 전용 후속 cursor의 읽기·페이지·재생 비연장, 같은 최초 asOf의 별도 홈/SCR-05 token 및 독립 수명·판별 근거·정리 선언을 확인한다.

새 지문 fixture는 #98 병합판에서 생성했다. description을 제외한 전체 OpenAPI에서 승인된 `snapshotRetention` 추가만 제거해 원본 지문과 대조하므로 다른 wire·오류·일반 cursor 변경을 허용하지 않는다. 이전 계약의 지문 fixture는 고치지 않는다. 수정 전 새 회귀10건이 실패했고 수정 후57건 전체가 로컬 통과했다. 합성 계약·schema/문서 대조이며 실제 HTTP·DB·cleanup·물리 수명 독립성 실행 검증을 뜻하지 않는다.

재현 명령은 저장소의 고정 Node·pnpm에서 실행한다.

```sh
pnpm install --frozen-lockfile
pnpm api:web-types
pnpm api:web-types:check
pnpm --filter @sellerorder/server contract listing-connection-rows.contract.test.ts
pnpm ci:contract
pnpm lint
pnpm typecheck
pnpm unit
pnpm build
npx --yes @redocly/cli@2.91.0 lint docs/contracts/openapi.yaml --extends minimal
```

최종 로컬 결과·생성 파일 삭제 후 재생성 바이트 대조·기존 OpenAPI 경고 대조·최신 main 충돌 여부와 같은 head 원격 필수7잡(setup/static/unit/integration/contract/build/e2e-smoke)의 headSha·run URL은 PR에 고정한다. 로컬 통과와 원격 CI 통과를 구분하며 DB/서버·디자인은 변경하지 않는다.

## 인계와 병합 순서

**이 계약 PR을 먼저 병합한 뒤 DB [#101](https://github.com/tom783/sellerOrder/pull/101)을 병합한다.** 이 작업 공간은 최신 origin/main에서 새로 시작했으며 #101 브랜치를 가져오거나 고치지 않았다. #101의 DB 구현·독립 DB 검수·병합은 담당자와 개발 총괄의 후속이다. 이 PR의 독립 API 검수는 coordinator가 개발 총괄에게 요청하며 작업자는 병합하지 않는다.

핵심 가치 끝 점검: 상품→판매 옵션→판매처별 판매의 구조·상품 연관·표시 금액·행동·디자인을 바꾸지 않는다. 기존 상품/홈에서 SCR-05 전체 수와 행을 같은 최초 읽기 경계로 여는 계약을 보존한다.
