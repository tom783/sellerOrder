본 것: /Users/hellground/orca/workspaces/sellerOrder/T277-303-web-read-timeout@tom783/T277-303-web-read-timeout:b2c879b(dirty 1) · 커밋 2026-12-28 10:15 · 빌드 지정 안 함 · 관찰 2026-12-28 10:17 KST · 기준 origin/main cf3d0df0

# T277-303 웹 읽기 제한과 다시 시도 검증

| 장면 | 데스크톱 1440×900 | 모바일 390×844 | 추가 폭 |
| --- | --- | --- | --- |
| 홈 요약이 12초 동안 답하지 않음 | [첫 화면](home-timeout-1440-top.png) · [판매 현황 끝](home-timeout-1440-bottom.png) | [첫 화면](home-timeout-390-top.png) | [1024×768](home-timeout-1024-top.png) · [320×568](home-timeout-320-top.png) |
| 홈 요약 429, 상세를 열어 둠 | [첫 화면](home-retry-1440-top.png) · [상세 끝](home-retry-1440-bottom.png) | [첫 화면](home-retry-390-top.png) · [초점](home-retry-390-focus.png) | [1024×768](home-retry-1024-top.png) · [320×568](home-retry-320-top.png) |
| 상품 목록 공용 오류와 429 | [첫 화면](products-retry-1440-top.png) | [첫 화면](products-retry-390-top.png) · [초점](products-retry-390-focus.png) | [1024×768](products-retry-1024-top.png) · [320×568](products-retry-320-top.png) |

캡처는 Node 26.15.0의 production 빌드와 Chromium, 격리 서버에서 합성 자료를 사용했다. 상품 목록 오류 화면은 스크롤할 내용이 없다. 홈의 상품별 판매 현황 표를 끝까지 내리면 고정 머리글과 일부 행 글자가 겹친다. 해당 표의 스타일은 이번 변경 범위 밖이다.

- [수정 전 실패한 시험 8건](before-fix.txt)
- [합성 대량 자료의 실제 HTTP 응답](benchmark.txt)
- [화면 관찰 출처](source.json) · [홈 시간 초과 검사](home-timeout-lint.txt) · [홈 429 검사](home-retry-lint.txt) · [상품 목록 검사](products-retry-lint.txt) · [글자 대비](contrast.json)

끝 점검 · 변경 구간 4칸 통과 · 금지 해당 0개 · 예외 줄 0개 · 데스크톱 위·아래 5장, 1024 3장, 모바일 8장 · 검사 FAIL 0, 경고 3, 예외 0 · 일반 글자와 활성 버튼 7곳 대비 5.40:1 이상, 미달 0 · 비활성 문구 3곳 대비 3.12:1(참고)

화면 읽기 프로그램과 실제 휴대폰에서는 확인하지 않았다. Chromium에서 초점·키보드와 낭독 영역의 DOM 변화를 검증했다.
