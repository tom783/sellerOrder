본 것: /Users/hellground/orca/workspaces/sellerOrder/T277-92-touch-work-menu@tom783/T277-92-touch-work-menu:2a67dad(dirty 1) · 커밋 2026-12-19 01:46 · 빌드 지정 안 함 · 관찰 2026-12-19 01:46 KST · 기준 PR #96 ef31899·승인 0f77ffc·디자인 총괄 12/19 결정 · 대상 2a67dad6ad960f65c782f6ddc2a23d31c51f54a4 · production kQF24reHCLKDYQuVr1qTI / 01:46:34 KST · 브라우저 관찰 01:47:24~01:47:33 KST

# 접힌 작업 메뉴의 터치 조작·배지 점

기준은 병합된 [PR #96](https://github.com/tom783/sellerOrder/pull/96)의 `ef3189910b2d78ca88f386d5acfeef4897a96593`, 승인 토큰·보정 인계 `0f77ffc`, 디자인 총괄의 12/19 후속 결정이다. 위 첫 줄은 [provenance.sh 원문](evidence/T277-92/provenance.log)이며 dirty 1은 커밋 전 증거 폴더 하나다. **실제 구현·시험 대상은 `2a67dad6ad960f65c782f6ddc2a23d31c51f54a4`로 고정**했고, 이후 커밋은 보고서·캡처·원시 로그뿐이다. production 빌드 ID·시각, KST로 환산 가능한 관찰 시각, 소스별 SHA-256, Chromium 판과 화면 좌표는 [source.json](evidence/T277-92/source.json)에 있다.

## 바뀐 동작과 소유 계층

- `use-work-menu.ts`가 기존 hover·외부 focus-visible·타이머와 함께 터치 버튼, 바깥 pointerdown, 링크 선택 닫힘을 소유한다. 버튼 포커스 자체는 메뉴를 열지 않고 Enter·Space로 토글한다. Escape는 기존 초점을 유지하며 타이머를 취소한다.
- `(pointer: coarse)` 또는 `(hover: none)`이고 접힌 폭일 때만 맨 위 44×44px “메뉴 펼치기” 버튼이 보인다. `aria-expanded`·`aria-controls`가 메뉴와 연결된다. 첫 아이콘 탭은 즉시 이동하고, 버튼으로 연 메뉴도 같은 232px 겹침 레이어를 쓴다. 180ms ease-out, 동작 줄이기 0ms를 보존한다.
- 기존 홈 `counts.urgent` 읽기 투영을 사용한다. 양수일 때만 아이콘 오른쪽 위 8px 점을 표시하며 숫자 배지와 **동일한 기존 글자색을 상속**한다. 점에 숫자·접근 가능한 텍스트를 중복하지 않는다. 링크 `aria-label`·`title`은 fixture의 실제 값에 따라 “홈, 긴급 103건”이며 0·미지원에는 “홈”이다. 펼친 숫자·상태 문구·`aria-describedby`·링크 목적을 보존한다.
- 화면 전용 `.work-shell` 규칙과 -6px·18px를 `work-menu-compact.css`로 이동했다. 생성기는 승인 토큰으로 해석한 미디어 조건의 CSS import만 출력한다. 경계값을 화면 CSS에 복사하지 않으며 `pnpm tokens:generate`로 생성물을 재생성했다.
- `base.tokens.json`의 두 설명은 승인 `0f77ffc`와 정확히 맞췄다. 기존 토큰·계약값은 유지한다. `map.json`의 WorkShell·ProductIndex·ProductIndexRow 경로·export·props에 변경이 없어 대응표를 바꾸지 않았다. [대조 결과](evidence/T277-92/contract-preservation.json).

## R136 표시 범위와 한계

R136 원문 기록은 홈·제품 목록·기본 제품 상세의 검증 폭을 지정한다. 연속 폭 구간으로 확대하는 승인은 확인되지 않아 **320·390px 정확 일치**에만 F12를 표시했다. 1024px F12는 해제 상태이고 검색·판매·설정·다른 제품 관리 화면에는 새 예외가 없다. 한 칸 보기는 미확정이며 구현하지 않았다.

| 폭 | 메뉴 예약 / 문서 폭 | F12 표시 | 의미 |
| --- | --- | --- | --- |
| 320 | 72 / 1022px | 승인 경로에 있음 | 가로 넘침 702px 유지 |
| 375 | 72 / 1022px | 없음 | 같은 넘침 647px가 남는 미해결 폭이며 승인 예외로 숨기지 않음 |
| 390 | 72 / 1022px | 승인 경로에 있음 | 가로 넘침 632px 유지 |
| 800 | 72 / 1022px | 없음 | 같은 넘침 222px가 남는 미해결 폭이며 승인 예외로 숨기지 않음 |
| 1024 | 72 / 1024px | 없음 | 목록 366px·상세 586px, 열고 닫아도 좌표 동일 |
| 1181 / 1182 | 72 / 232px 예약 | 없음 | 경계 바로 아래와 경계 이상을 보존 |

예외 해제 조건은 기존대로 오너의 좁은 화면 결정을 구현할 때다. 이 보고서는 모바일 전체 가독성 통과를 뜻하지 않는다.

## 최종 로컬 V2

Node 26.15.0·pnpm 12.29.0에서 실행했다. 첫 후보의 전체 검사 후 시각 대조에서 숫자 배지 색 보존을 보정하고, 최종 구현 판에서 두 번째 V2를 실행했다. 아래 결과는 모두 최종 판의 새 로그다.

| 검사 | 결과·출처 |
| --- | --- |
| lint·typecheck | [lint](evidence/T277-92/lint.log) · [typecheck](evidence/T277-92/typecheck.log) 성공 |
| 단위·계약 | [unit 173건](evidence/T277-92/unit.log) · [contract 362건](evidence/T277-92/contract.log) 성공 |
| integration | [44건 성공](evidence/T277-92/integration.log). 작업 전용 PG 17.12 컨테이너·OS 할당 루프백 포트, 시험별 빈 DB 사용 |
| 전체 브라우저 | [Playwright 77건 성공](evidence/T277-92/playwright.log) · [JSON](evidence/T277-92/playwright.json), 실패·불안정·건너뜀 0 |
| production·standalone | [전체 production 빌드](evidence/T277-92/build.log) · [production 시험 로그인 비활성 3상태](evidence/T277-92/build-smoke.log) 성공 |
| 생성물·기획 | [토큰·API 타입 재현](evidence/T277-92/generated.log) · [기획 원장·부록 일치](evidence/T277-92/planning.log) |
| 문서·OpenAPI | [디자인 오류 0·경고 0](evidence/T277-92/design-check.log) · [OpenAPI 유효·기존 경고 14](evidence/T277-92/openapi.log) |
| 정적·보안 | [audit 취약점 0](evidence/T277-92/audit.log) · [CI scope 회귀](evidence/T277-92/ci-scope.log) · [actionlint 성공·Gitleaks 탐지 0](evidence/T277-92/static.log). `bash scripts/ci/static.sh`를 증거 포함 커밋 f8cbb51에서 실행. [Dockerfile 미구현 보류](evidence/T277-92/static-summary.md) 유지 |

메뉴 회귀는 마우스 hover 지연·교차 포인터/초점·Escape 후 내부 Tab·외부 재진입, 터치 버튼 Enter/Space·토글·바깥 탭·항목 선택·Escape 후 정상 첫 탭, 배지 양수/0/미지원·이름·색·위치, 경계·동작 줄이기와 모든 셸 소비자를 포함한다. 브라우저 시험과 캡처는 **Chromium 모의**이며 실제 터치 기기·실제 화면 낭독기 시험은 수행하지 않았다. 접근 가능한 이름·상태·설명 연결은 브라우저 DOM과 역할 조회로 확인했다.

초기 정적 검사에서는 API 관련 파일 이름 바로 옆의 SHA-256 지문 6개가 generic-api-key로 탐지됐다. [탐지 위치](evidence/T277-92/static-diagnostics.json)를 보존하고 source manifest를 `{path, sha256}` 배열로 바꿔 경로와 지문을 별도 줄에 두었다. 값과 캡처는 동일하며 검사 예외·시크릿 값·중복 지문 보고서를 추가하지 않았다. 재검사 탐지 0이다.

## 화면 메모 카드

1. 색 · 바탕 #FFFFFF · 선택 면 #F8FAD9 · 본문 #1B2030 · 보조 글자 #505A70 · 주 행동 #E9F12B. 점은 기존 배지의 현재 글자색이며 선택된 홈은 #4B5012다.
2. 글꼴 · Pretendard, 제품명 40px · 본문 15px · 보조 글자 13px. 기존 승인 타입 단계를 보존했다.
3. 첫 배치 · 1024×768에서 메뉴 72px·상품 목록 366px·상세 586px, 버튼은 메뉴 맨 위 기존 머리 영역에 둬 목록·메뉴 항목의 세로 좌표를 유지했다.
4. 대조 · 승인된 232px 겹침·불투명 면·상품 맥락을 보존하고 터치 진입점과 긴급 점만 추가했다. 기본값 조합 추가 없음. 숫자 배지의 기존 색을 보존하도록 보정했다.

예외 · R136의 320·390px F12만 사용한다. 375·800px의 같은 문제는 미해결로 명시했고 1024는 가로 넘침 0이다. 공식 `screen-lint --work`는 같은 production 빌드와 기존 합성 fixture 읽기 프록시에서 실행했으며 실제 API 공급자를 바꾸지 않았다.

| 검사 화면 | FAIL | 경고 | 예외 | 원시 보고 |
| --- | ---: | ---: | ---: | --- |
| 홈 | 0 | 2 | 2 | [로그](evidence/T277-92/home-lint.log) · [JSON](evidence/T277-92/home-lint.json) |
| 홈 상품 선택 | 0 | 1 | 2 | [로그](evidence/T277-92/home-selected-lint.log) · [JSON](evidence/T277-92/home-selected-lint.json) |
| 제품 목록 | 0 | 1 | 2 | [로그](evidence/T277-92/products-lint.log) · [JSON](evidence/T277-92/products-lint.json) |
| 제품 상세 | 0 | 1 | 2 | [로그](evidence/T277-92/product-detail-lint.log) · [JSON](evidence/T277-92/product-detail-lint.json) |
| 합계 | **0** | **5** | **8** | 경고는 기존 큰 수치 W5 1건과 목록/상세 형식을 표 행으로 세지 못한 W6 4건 |

끝 점검 · 4칸 대조 완료 · 새 4절 위반 0 · 예외 줄 2(R136 320·390) · 캡처: 데스크톱 위·아래 2장, 모바일 4장, 1024 마우스·터치·키보드·경계·소비자 15장 · 검사: FAIL 0 · 경고 5 · 예외 8. 새 사진·그라데이션 위 글자는 없으며 기존 대비 역할을 유지했다. 디자인 총괄의 사후 시각 검수는 별도다.

## 직접 캡처

![1024 마우스 접힘과 배지 점](evidence/T277-92/home-1024-mouse-collapsed.png)

![1024 마우스 전체 메뉴 겹침](evidence/T277-92/home-1024-mouse-open.png)

![1024 터치 접힘과 메뉴 펼치기 버튼](evidence/T277-92/home-1024-touch-collapsed.png)

![1024 터치 버튼으로 펼친 232px 메뉴](evidence/T277-92/home-1024-touch-open.png)

![320 터치 접힘과 승인된 가로 스크롤](evidence/T277-92/home-320-touch-collapsed.png)

[390 터치](evidence/T277-92/home-390-touch-collapsed.png) · [320 펼침](evidence/T277-92/home-320-touch-open.png) · [키보드 초점](evidence/T277-92/home-1024-keyboard.png) · [터치 동작 줄이기](evidence/T277-92/home-1024-touch-reduced.png) · [배지 0](evidence/T277-92/home-1024-touch-zero.png) · [데스크톱 위](evidence/T277-92/home-1440-top.png) · [아래](evidence/T277-92/home-1440-bottom.png). 나머지 경계·소비자 캡처와 해시는 [source.json](evidence/T277-92/source.json)에 연결된다.

핵심 가치 점검: 상품 시작점·상품명 맥락·본 자리 행동을 보존했다. 급한 일을 접힌 메뉴에서도 발견할 수 있으며, 상품/옵션/판매처 구조·카운트 원천·금액 의미는 바꾸지 않았다. API·DB·기획·배포 변경 없음. `wiki-flush`는 대기 줄 0이며 위키를 직접 편집하지 않았다. 개발 총괄의 독립 검수·병합, 디자인 총괄의 사후 시각 검수가 남는다.
