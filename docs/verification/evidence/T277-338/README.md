# 수량을 확인하지 못한 주문의 홈 화면 검증

R478·R489의 화면을 합성 응답으로 열었다. 빠진 주문을 확인한 요약, 빠진 주문만 확인하지 못한 요약, 선택한 상품의 발주 내역, 연결 필요 상세를 각각 1440·1024·768·390·360·320에서 캡처했다. 오른쪽 요약의 빠진 주문은 아래로 내려 보고, 좁은 화면에서는 묶음을 펼쳐 봤다.

- [브라우저 측정과 사용한 빌드](source.json)
- [화면 검사 결과](lint.json)
- [동작을 하나씩 바꿔 시험이 실패하는지 확인한 기록](mutations.txt)

화면 점검에서 빠진 상품의 화살표를 이름 바로 뒤 오른쪽 방향으로 맞추고, 좁은 폭에서 “수량 확인 못 함”을 한 줄로 묶었다. 빠진 상품의 본문과 링크는 기존 토큰을 사용한다. 흰 바탕의 본문, 보조 글자, 링크 대비는 각각 14.79:1, 5.40:1, 5.96:1이고 누르는 동안의 링크 대비는 5.03:1이다.

첫 CI에서 상세 버튼의 독립 렌더 시험 4건이 제한 시간을 넘겼다. 접기 부품이 주소를 직접 읽으면서 독립 시험에서도 Next.js 모듈을 불러온 것이 원인이었다. 상품·할 일 상세에서 읽은 첫 펼침 값을 접기 부품의 속성으로 넘기도록 바꿨고, 독립 렌더 시험 4건을 다시 통과했다. [첫 CI](https://github.com/tom783/sellerOrder/actions/runs/51936407206)

Node 26으로 저장소 루트에서 아래 명령을 순서대로 실행하면 같은 장면을 확인할 수 있다.

```sh
pnpm --filter @sellerorder/web build
proof_dir="$PWD/docs/verification/evidence/T277-338"
node docs/verification/evidence/T277-275/capture.mjs "$proof_dir" "$proof_dir/scenes.mjs"
SCENES="$proof_dir/scenes.mjs" node docs/verification/evidence/T277-257/lint.mjs .e2e-output/t277-338-screen-lint
```
