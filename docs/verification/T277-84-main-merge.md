# T277-84 최신 main 일반 병합 후 검증

본 것: 전용 워크트리 `tom783/T277-84-collapsible-work-menu` · 통합 커밋 `70fb4f528f490c4b78866f1170a23a230a8c0332` · main `d7b4b75ec46d0804bb5921711f32bad4b96c55b6` · production 빌드 `2fSQ4nLjJ0XsuVox2y6E5` / 2026-12-19 01:17:59 KST · Chromium 160.0.8195.19 관찰 01:19:46~01:19:53 KST.

[출처 원문](evidence/T277-84-main-merge/provenance.log) · [통합 보존 검사](evidence/T277-84-main-merge/merge-preservation.json) · [새 빌드·좌표·상태 출처](evidence/T277-84-main-merge/observations.json). 최종 PR head는 이 통합 커밋에 검증 문서·증거만 추가한 판이며 원격 CI와의 대조는 PR 본문에 기록한다.

## 병합과 보존

`ee278171e6782f07f04eec5ad810deccc6bbf0ca`에서 origin/main을 fetch하고 `git merge --no-commit origin/main`으로 일반 병합했다. 통합 커밋의 두 부모는 기존 PR head와 `d7b4b75`다. rebase·강제 푸시를 하지 않았다.

충돌은 `wiki/log.md` 한 곳뿐이었다. 양쪽 원장 기록을 그대로 합쳐 T277-83 작업자·T277-85 작업자·T277-87 기획 줄을 각각 한 번 보존했다. 새 로그 문구를 만들지 않았으며 양쪽 부모의 기존 모든 줄이 남았음을 검사했다. 위키 도구의 추가 대기열은 없었다.

main의 #95 홈 필터·상품별 판매 현황 계약과 #97 예외 한 건의 대상 기획을 인수했다. 아래 여섯 파일은 origin/main과 바이트 단위로 같다.

- `docs/SERVICE_SPEC.md`, `docs/planning/index.json`
- `docs/contracts/API.md`, `docs/contracts/openapi.yaml`
- `scripts/web-api-types.ts`, `apps/web/app/_shell/api.generated.ts`

기존 PR head와 통합 판 사이에서 `apps/web`·`design`·E2E의 차이는 생성 타입 `api.generated.ts` 하나다. 메뉴 구현·CSS·토큰·fixture·회귀 테스트는 그대로다. 본 작업에서 새 기능·정책·계약·권한·CI 설정을 추가하지 않았다.

## 통합 커밋의 프로젝트 V2

Node 26.15.0·pnpm 12.29.0에서 실행했다. 모든 아래 명령의 종료 코드가 0이다.

| 검사 | 결과·원시 로그 |
| --- | --- |
| lint·typecheck | [lint 성공](evidence/T277-84-main-merge/lint.log) · [typecheck 성공](evidence/T277-84-main-merge/typecheck.log) |
| 단위·계약 | [unit 173건 성공](evidence/T277-84-main-merge/unit.log) · main의 새 계약을 포함한 [contract 362건 성공](evidence/T277-84-main-merge/contract.log) |
| 격리 integration | [44건 성공](evidence/T277-84-main-merge/integration.log). 작업 전용 PG17 컨테이너·자동 할당 포트 사용 |
| 전체 Playwright | [73건 성공](evidence/T277-84-main-merge/playwright.log) · [JSON](evidence/T277-84-main-merge/playwright.json). 실패·불안정·건너뜀 0 |
| 생성물·기획 | [토큰·API 타입 재현](evidence/T277-84-main-merge/generated.log) · [원장·부록·원본 hash 일치](evidence/T277-84-main-merge/planning.log) |
| 빌드·standalone | [production 빌드](evidence/T277-84-main-merge/build.log) · [시험 로그인 비활성 3상태](evidence/T277-84-main-merge/build-smoke.log) 성공 |
| 정적·보안 | [actionlint·Gitleaks 탐지 0](evidence/T277-84-main-merge/static.log) · [audit 취약점 0](evidence/T277-84-main-merge/audit.log) · [CI scope](evidence/T277-84-main-merge/ci-scope.log) |
| 문서·OpenAPI | [디자인 오류 0·경고 0](evidence/T277-84-main-merge/design-check.log) · [OpenAPI 유효·기존 경고 14](evidence/T277-84-main-merge/openapi.log) |

## 화면 증거의 출처와 유효 범위

기존 [53장 캡처](T277-84.md)는 코드 동결 `1a2bffc`의 빌드 `gAiivWRdBNuGuhLKW2U6X`에서 기록한 자료다. PNG 해시 53개는 그대로 보존했다. 이를 통합 빌드에서 새로 찍은 증거로 바꾸어 표기하지 않는다.

통합 커밋을 새로 빌드해 대표 화면 **16장**과 좌표·상태를 다시 기록했다. 실제 브라우저 오류는 0이다. 14장은 기존 대응 PNG와 바이트까지 같다. 데스크톱 위·아래 두 장은 홈 선택 면의 모서리 경계에서 각각 9픽셀, RGB 채널 최대 3 차이가 있었으며 배치·문구·선택 면·본문을 원본 크기로 직접 대조했다. 새 허용오차나 시각 승인 기준을 정하지 않았다. [PNG 대조](evidence/T277-84-main-merge/prior-capture-comparison.json) · [두 장의 픽셀 차이 실측](evidence/T277-84-main-merge/pixel-diff.json) · [새 PNG 해시](evidence/T277-84-main-merge/capture-sha256.json).

| 상태 | 통합 빌드 관찰·캡처 |
| --- | --- |
| 1024×768 | 예약 메뉴 72px, 목록 x=72/366px, 상세 x=438/586px, 문서 폭 1024px. [접힘](evidence/T277-84-main-merge/home-1024-collapsed.png) · [hover](evidence/T277-84-main-merge/home-1024-hover.png) · [Escape](evidence/T277-84-main-merge/home-1024-escape.png)에서 좌표 동일 |
| 키보드 | [외부 focus-visible 펼침](evidence/T277-84-main-merge/keyboard-focus.png) · [Escape와 초점 유지](evidence/T277-84-main-merge/keyboard-escape.png). 전체 회귀에서 지연·교차·재진입·동작 줄이기도 재검증 |
| 경계 | [1181 예약 72px](evidence/T277-84-main-merge/home-1181-collapsed.png) · [1182 예약 232px](evidence/T277-84-main-merge/home-1182-collapsed.png), 각 문서 폭은 뷰포트와 동일 |
| 다른 셸 소비자 | [제품 상세 접힘](evidence/T277-84-main-merge/product-1024-collapsed.png) · [펼침](evidence/T277-84-main-merge/product-1024-hover.png) · [설정](evidence/T277-84-main-merge/settings-1024-collapsed.png) |
| 모바일 | [320 실제 셸](evidence/T277-84-main-merge/home-320-collapsed.png) · [320 펼침](evidence/T277-84-main-merge/home-320-hover.png) · [390](evidence/T277-84-main-merge/home-390-collapsed.png). 메뉴 72px, 문서 1022px와 R136 예외 유지 |
| 데스크톱 | [1440 위](evidence/T277-84-main-merge/home-1440-collapsed.png) · [아래](evidence/T277-84-main-merge/home-1440-bottom.png) |

공식 `screen-lint --work`도 동일 통합 빌드의 기존 합성 읽기 프록시에서 다시 실행했다.

| 화면 | FAIL | 경고 | 예외 | 원시 로그 |
| --- | ---: | ---: | ---: | --- |
| 홈 기본 | 0 | 2 | 2 | [로그](evidence/T277-84-main-merge/home-lint.log) · [JSON](evidence/T277-84-main-merge/home-lint.json) |
| 홈 선택 | 0 | 1 | 2 | [로그](evidence/T277-84-main-merge/home-selected-lint.log) · [JSON](evidence/T277-84-main-merge/home-selected-lint.json) |
| 제품 목록 | 0 | 1 | 2 | [로그](evidence/T277-84-main-merge/products-lint.log) · [JSON](evidence/T277-84-main-merge/products-lint.json) |
| 제품 상세 | 0 | 1 | 2 | [로그](evidence/T277-84-main-merge/product-detail-lint.log) · [JSON](evidence/T277-84-main-merge/product-detail-lint.json) |
| 합계 | **0** | **5** | **8** | 예외는 기존 경로의 390·320 F12만 해당 |

1024에는 예외·가로 넘침이 없다. 390·320의 미확정 한 칸 시안은 여전히 구현하지 않았으며 모바일 전체 가독성 통과를 주장하지 않는다. 경고는 기존 업무 집계 W5 1건과 목록·상세 형식을 표 행으로 세지 못한 W6 4건이다.

끝 점검 · 4칸 통과 · 4절 해당 0개 · 예외 줄 2개(R136 390·320) · 캡처: 데스크톱 위·아래 2장, 모바일 4장, 경계·동작·소비자 10장 · 고친 것: 위키 충돌 통합, 화면 소스 수정 없음 · 검사: FAIL 0 · 경고 5 · 예외 8.

핵심 가치 점검: 상품 시작점·상품명 맥락·그 자리 행동·긴급 일 노출을 보존했다. 모르는 금액과 공급가 차액의 의미를 바꾸지 않았다. main의 승인 정책을 그대로 인수했으며 새로운 모바일 구조나 기능은 도입하지 않았다. 실제 API 공급자·배포·시각 승인 판정은 이번 검증에 포함하지 않는다.
