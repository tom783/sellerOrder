# 새 홈의 전달함과 돌려보냈어요 화면 증거

`T277-320-claim-delivered-buttons@tom783/T277-320-claim-delivered-buttons:7fae1285(clean)` · 기준 main `e259326a` · 2026-12-26 · Chromium

합성 주문과 승인된 R487·R488 문구로 확인했다. 1440·1024·768·390·360·320px에서 문서와 작업 칸의 가로 넘침은 모두 0이다.

`screen-lint --work` 결과는 FAIL 0, 경고 4, 예외 0이다. 경고는 기존 목록·상세 머리글 3곳과 표가 없는 업무 화면 1곳이다.

| 장면 | 캡처 |
| --- | --- |
| 보낸 수량을 확인하지 못한 출고 중지 | [1440](delivery-1440.png) · [1440 아래](delivery-1440-scrolled.png) · [1024](delivery-1024.png) · [768](delivery-768.png) · [390](delivery-390.png) · [360](delivery-360.png) · [320](delivery-320.png) |
| 저장 요청을 기다리는 동안 | [저장하는 중](delivery-saving.png) |
| 돌려보내기 저장 완료 | [까닭 자리의 결과](sent-back-success.png) |
| 저장 전에 저절로 닫힌 일 | [목록의 안내와 다음 행 초점](automatically-closed.png) |

브라우저 시험은 클레임 판, 멱등 키, 홈 재조회, 다른 줄로 옮긴 뒤의 응답과 같은 상세에서 사용자가 먼저 옮긴 키보드 초점을 확인한다. Node 26에서 다음을 실행하면 같은 화면을 캡처할 수 있다.

```sh
T277320_CAPTURE=1 pnpm ci:e2e-smoke
```

격리 PG17에서 출고 중지와 돌려보내기의 실제 저장 요청과 DB 기록을 확인했다. 돌려보내기는 홈 목록·상세에만 합성 응답을 썼다. 출고 중지 성공 뒤 서버가 새 홈 스냅샷의 첫 페이지를 400으로 거부한 순서는 T277-345 원장에 남겼다.
