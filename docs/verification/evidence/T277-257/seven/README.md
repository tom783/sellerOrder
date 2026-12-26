# T277-257 그림이 없는 일곱 종류의 상세 · 증거

- 찍은 커밋, 빌드 id, 관찰 시각은 `source.json`에 있다. `observations`에 장면과 폭마다 잰 가로 넘침이 있다(모두 0). 그 빌드 뒤의 커밋은 이 폴더와 위키만 바꿨다.
- 자료는 모두 합성이다(`tests/e2e/task-followup-data.ts`, 지금은 2026-12-24 14:20). 실제 서버 자료로는 보지 않았다.
- 확정 그림이 없어 `design/blocks/task-detail.md`의 "그림이 없는 종류" 표가 정한 비슷한 종류의 그림과 견줬다. 버튼과 보낼 문구는 처리할 서버가 없어 없고, 연락처는 "확인 못 함"이다.
- 폭은 1440·1024·768·390·360·320이다. 960 미만은 상세만 잘라 찍었다.

| 장면 | 무엇 | 견준 그림 |
|---|---|---|
| stock-sold-out · -ordered · -unset | 재고 품절: 추천이 있음 · 넣어 둔 발주가 있음 · 안전재고와 목표를 정하지 않음 | 782:6091 |
| partner-sold-out · both-sold-out | 거래처 재고 품절 · 내 재고와 거래처 재고가 함께 품절(R447) | 1097:50418 |
| resume-notice | 다시 보내 달라고 알리기. 연결로 보내지 않은 발주 | 1054:50800 · 1068:51309 |
| collection-notice · collection-notice-again | 회수 안내 · 두 글이 다 있는 때(R448) | 1054:50800 · 1068:51309 |
| collection-delayed | 회수 지연. 앞 교환의 물건을 판매자가 받음 | 1097:51533 |
| send-back · send-back-own | 돌려보내기: 받는 사람 정보를 가림 · 판매자가 직접 받았고 받는 사람 정보를 가져오지 않음 | 1097:51450 |
| exchange-stopped · exchange-none | 재발송을 보내기 전의 교환: 멈춤 · 만든 적 없음 | 1101:50967 |
| option-gone | 연결 확인에서 판매처의 옵션이 없어짐(R447) | 1097:50594 |
| tracking-outside | 송장 확인에서 연결로 보낸 발주가 아님(T277-289). 까닭 아래 설명 한 줄 | 1097:50983 |
| several | 할 일 셋 | 1097:51614 |
| low-stock-unread | 안전재고 부족에서 재고를 읽지 못함(R448의 "다시 확인하기") | 없음 |
| claim-check-unread | 주문을 읽는 서버가 없음(404). 다시 해도 소용없어 버튼이 없다 | 없음 |
| stock-sold-out-server · partner-sold-out-server · both-sold-out-server · collection-notice-server | 지금 서버(#326)의 모양으로 연 것. 상세의 값과 재고를 읽는 길이 없어 main과 같은 모습이다 | 없음 |

- `lint.json`: 장면별 화면 검사 결과(1440). 캡처와 같은 빌드에서 잰 것이다.

```sh
SCENES=./seven/scenes.mjs node docs/verification/evidence/T277-257/capture.mjs /tmp/shots
SCENES=./seven/scenes.mjs node docs/verification/evidence/T277-257/lint.mjs /tmp/lint
```
