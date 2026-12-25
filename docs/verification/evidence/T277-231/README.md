# T277-231 새 홈 상품 상세 · 앞뒤 증거

- 앞: `60769da`(origin/main, clean) · 뒤: `deb300d`(60769da를 합친 커밋, clean). 빌드 id와 관찰 시각은 `before.source.json`·`after.source.json`과 그림마다 적힌 줄에 있다. `deb300d` 뒤의 커밋은 화면 코드(`apps`)를 바꾸지 않는다.
- 자료는 모두 합성이고 앞뒤가 같다(`tests/e2e/task-detail-data.ts`, 지금은 2026-12-24 14:20). 실제 서버 자료로는 보지 않았다. 폭은 1440·1024·768·390·360·320이다.
- `<장면>-<폭>.png`: 왼쪽이 앞, 오른쪽이 뒤. 960 미만은 상세만 잘라 찍었다. 두 source.json의 `observations`에 폭마다 잰 가로 넘침이 있다(모두 0).

| 장면 | 무엇 |
|---|---|
| shipping · tracking | 발송 마감 · 발송 마감 묶음에 있지만 제 상세가 따로 있는 송장 확인 |
| low-stock · low-stock-unknown | 안전재고 부족 · 재고와 추천 발주를 모름 |
| several · several-second · several-stock | 할 일 여럿 · 둘째 종류를 펼침 · 안전재고 부족을 펼침 |
| stale · unread | 다시 확인하지 못함(마지막 내용) · 한 번도 읽지 못함 |
| unbuilt · next-unknown | 아직 만들지 않은 종류 · 다음 발주를 모름 |
| long · long-value | 긴 상품명과 까닭, 할 일 넷 · 한 줄에 들어가지 않는 정보 줄 |
| none | 할 일이 없는 상품 |
| product-screen | 상품 화면. 사진 크기만 바뀐다 |

- `focus-*.png`: 키보드로 옮긴 초점. `zoom200-several.png`: 1440×900의 200% 확대. `lint.json`: 장면별 화면 검사 결과. 누른 뒤에만 나오는 stale과 펼친 줄은 화면 검사에서 뺐다.
- 버튼 자리는 이번 두 종류에 버튼이 없어 그림이 없다. 붙고 떨어지는 동작은 `tests/e2e/task-actions.spec.ts`가 실제 부품으로 본다.

## 다시 만드는 법

Node 26에서 보고 싶은 커밋을 production으로 빌드한 뒤 차례로 돌린다. 서버는 빈 포트에 띄우고 스스로 내린다.

```sh
node docs/verification/evidence/T277-231/capture.mjs 뒤 /tmp/after
node docs/verification/evidence/T277-118/pair.mjs /tmp/before /tmp/after /tmp/pair
node docs/verification/evidence/T277-231/focus.mjs /tmp/focus
node docs/verification/evidence/T277-231/lint.mjs /tmp/lint
```
