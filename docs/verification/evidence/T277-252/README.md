# T277-252 할 일 종류별 상세와 상품과 무관한 할 일 · 증거

- 찍은 커밋, 빌드 id, 관찰 시각은 `source.json`에 있다. `observations`에 장면과 폭마다 잰 가로 넘침이 있다(모두 0).
- unrelated-partial 여섯 장은 글 끝의 마침표를 뺀 뒤 다시 찍은 것이라 커밋과 시각이 `recaptured`에 따로 있다. 그때 나머지 186장도 찍어 견주었고 눈에 보이는 차이가 없어 그대로 두었다(다른 화소는 한 장에 19개까지, 색 차이 255 가운데 2까지).
- 자료는 모두 합성이고 값은 확정 그림과 같다(`tests/e2e/task-kind-data.ts`, 지금은 2026-12-24 14:20). 실제 서버 자료로는 보지 않았다. 최근 30일 판매는 모든 장면이 같은 값이라 공급처 없음에서 그림과 다르다.
- time-missing과 unlinked 다섯 장면은 목록 자료(`tests/e2e/task-list-data.ts`)를 붙여 실제로 눌러 연 것이다. 나머지 상품 장면의 가운데 목록은 상세를 보려고 붙인 짧은 합성 목록이라 배지 대신 건수가 보이고 요약 숫자와도 맞지 않는다.
- 폭은 1440·1024·768·390·360·320이다. 960 미만은 상세만 잘라 찍었다.

| 장면 | 무엇 |
|---|---|
| sold-out · sold-out-custom | 품절 · 공급처가 직접 쓴 긴 글(R406) |
| cancel-stopped · cancel-self-ship · cancel-undelivered | 취소 차단: 공급처가 출고를 멈춤 · 직접 보내는 주문 · 연결되지 않은 공급처에 보낼 문구 |
| cancel-self-ship-kept · cancel-unanswered · cancel-unanswered-shipping · cancel-undelivered-late | R406: 직접 보내는 주문에 "아직 안 보냈어요"라고 답함 · 공급처가 기한까지 답하지 않음 · 그때 취소 처리 기한을 몰라 발송 기한을 둠 · 공급처에 전하지 않은 채 기한이 지남(문구를 읽지 못함) |
| return-checked · return-no-photo · return-photo-unknown | 반품 확인: 사진 둘 · 사진 없음 · 사진 수를 모름(R406) |
| unreadable | 반품 확인에서 판매채널, 반품 까닭, 사진 수를 모르고 처리 기한이 없음 |
| missing-supplier | 공급처 없음 |
| tracking-input · sheet-blank | 송장 입력 · 발주서 빈칸(저장할 서버가 없어 칸과 버튼이 없음) |
| no-response · no-response-seven · no-response-seven-open | 공급처 응답 없음: 상품 셋 · 일곱 · 나머지를 펼침 |
| shipping-time · shipping-date | 발송 마감: 시각을 아는 기한 · 날짜만 아는 기한 |
| several | 할 일 셋에서 둘째를 펼침 |
| unrelated · unrelated-partial | 상품과 무관한 할 일(주문, 클레임, 상품 목록) · 다 확인하지 못했고 한 번도 읽지 못한 줄이 있음(R406) |
| time-missing · time-missing-undated | 가운데 목록에서 줄을 눌러 연 발주 시각이 없어 기다리는 주문(R393·R407): 기한이 있음 · 없음 |
| unlinked-cancel · unlinked-return · unlinked-several | 가운데 목록에서 줄을 눌러 연, 상품과 연결되지 않은 주문의 취소 · 반품 · 한 줄에 둘 다 있음(R393·R376) |
| part-tracking · part-blank · part-connection | 제품 화면에 아직 길이 없는 부품만 띄운 것(`tests/e2e/task-fields-mount.ts`). 글꼴 파일은 앱의 틀이 불러와 이 그림들의 글꼴은 시스템 글꼴이다. part-connection의 "상품 연결하기"는 앱의 길이 있어야 그려져 이 그림에는 없다 |

- `lint.json`: 장면별 화면 검사 결과.

## 다시 만드는 법

Node 26에서 보고 싶은 커밋을 production으로 빌드한 뒤 돌린다. 서버는 빈 포트에 띄우고 스스로 내린다.

```sh
node docs/verification/evidence/T277-252/capture.mjs /tmp/shots
node docs/verification/evidence/T277-252/lint.mjs /tmp/lint
```
