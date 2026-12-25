# T277-257 확인할 일 열 종류의 상세와 보던 할 일이 없어진 알림 · 증거

- 찍은 커밋, 빌드 id, 관찰 시각은 `source.json`에 있다. `observations`에 장면과 폭마다 잰 가로 넘침이 있다(모두 0). 그 빌드 뒤의 커밋은 이 폴더만 바꿨다.
- 자료는 모두 합성이고 값은 확정 그림과 같다(`tests/e2e/task-check-data.ts`, 지금은 2026-12-24 14:20). 실제 서버 자료로는 보지 않았다.
- 확정 그림의 버튼, 입력 칸, 겹친 주문의 링크는 서버나 갈 화면이 없어 없다. 연락처는 읽을 서버가 없어 "확인 못 함"이다.
- connection-removed와 task-gone은 목록 자료(`tests/e2e/task-list-data.ts`)를 붙여 실제로 눌러 연 것이다. 나머지 장면의 가운데 목록은 상세를 보려고 붙인 짧은 합성 목록이라 요약 숫자와 맞지 않는다.
- 폭은 1440·1024·768·390·360·320이다. 960 미만은 상세만 잘라 찍었고 task-gone만 화면 그대로 찍었다.

| 장면 | 무엇 |
|---|---|
| supply-changed · supply-removed · supply-requested | 거래처 상품 바뀜 · 연결 끊김 · 다시 연결해 달라고 요청한 뒤 |
| supply-changed-server · supply-removed-server | 같은 두 일을 지금 서버의 모양(배지 종류와 상세의 값이 없음)으로 연 것. main과 같은 상세에 종류 이름만 보인다 |
| connection-option · connection-long · connection-first-seen · connection-removed | 연결 확인: 옵션이 바뀜 · 긴 이름이 바뀜 · 처음 보는 이름 · 내 상품이 삭제됨(목록에서 눌러 엶) |
| stock-check · stock-check-minus · stock-discrepancy | 재고 확인 · 재고가 맞지 않은 채 꺼 둠 · 재고 불일치 |
| tracking-format · tracking-duplicate · tracking-apply | 송장 확인: 자릿수가 틀림 · 다른 주문과 겹침(그 주문은 이미 판매처에 올라감, R426) · 송장 반영 확인 |
| cancel-while-sending | 발주를 보내는 중에 온 취소(R404) |
| already-shipped · already-shipped-dispatched | 이미 출고됨 · 판매처에서 이미 발송 처리됐고 기한을 모름 |
| canceled-shipment | 취소된 주문 출고 |
| claim-check-cancel · claim-check-exchange | 클레임 확인 필요: 취소 · 재발송을 이미 보낸 교환. 판매처 상태는 정한 이름이다(R436) |
| claim-check-unread · stock-discrepancy-unread | 지금 서버처럼 클레임과 재고를 따로 읽지 못하는 때 |
| cancel-stopped-shipping | 공급처가 멈춘 취소에서 취소 처리 기한을 몰라 발송 기한을 둠(R426) |
| several | 할 일 셋. 취소된 주문 출고의 접힌 줄은 기한 자리에 "바로 처리해 주세요" |
| task-gone | 보던 할 일이 다시 확인한 뒤 없어짐(R422) |

- `lint.json`: 장면별 화면 검사 결과(1440). 캡처와 같은 빌드에서 잰 것이다.

## 다시 만드는 법

Node 26에서 보고 싶은 커밋을 production으로 빌드한 뒤 돌린다. 서버는 빈 포트에 띄우고 스스로 내린다.

```sh
node docs/verification/evidence/T277-257/capture.mjs /tmp/shots
node docs/verification/evidence/T277-257/lint.mjs /tmp/lint
```
