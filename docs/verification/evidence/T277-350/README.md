T277-350-sales-table-header@tom783/T277-350-sales-table-header:49eedc0(clean) · 빌드 ZXA_HuFzGt-L5ETU_4mMj · 기준 홈 v2 F-042 · 관찰 2026-12-28 10:36:58 KST

# T277-350 판매 현황 표 머리글 검증

홈 요약 조회가 실패하고 판매 현황 조회는 성공하는 장면을 합성 상품 12개로 구성했다. 상품별 판매 금액이 미확인인 행을 넣고 Node 26.15.0의 격리 production 서버에서 Chromium 160.0.8195.19으로 확인했다. 수정 전후에 같은 응답을 사용했다. 합계 금액은 합성 응답 도우미가 만드는 값이다.

1440×900에서 표 안을 실제로 휠 스크롤했다. 페이지 스크롤은 0이며 캡처는 모두 현재 뷰포트 크기다. 스크롤 161px과 322px에서 상대 배치한 상품 행과 그 행 전체의 링크 가상 요소가 `z-index: auto`로 고정된 머리글보다 앞에 그려졌다. 머리글 셀을 `z-index: 1`로 올리자 같은 위치에서 다섯 열 모두 머리글만 읽혔다. [PR #389의 제보 화면](https://github.com/tom783/sellerOrder/blob/de34d9c6a9c29b7b605a203d42151d477db68453/docs/verification/evidence/T277-303/home-timeout-1440-bottom.png)에서 보인 현상을 실제 뷰포트에서도 재현했다.

## 캡처

수정 전 · T277-350-sales-table-header@tom783/T277-350-sales-table-header:cf3d0df(clean) · 빌드 OSnn058UWMNpYk6m1HkhV · 기준 홈 v2 F-042 · 관찰 2026-12-28 10:34:32 KST

- 1440×900, 표 스크롤 0 / 161 / 322px · [처음](before-T277-350-sales-table-header@tom783_T277-350-sales-table-header-cf3d0df-clean-build-OSnn058UWMNpYk6m1HkhV-F042-2026-12-28T013432Z-1440x900-top.png) · [중간](before-T277-350-sales-table-header@tom783_T277-350-sales-table-header-cf3d0df-clean-build-OSnn058UWMNpYk6m1HkhV-F042-2026-12-28T013432Z-1440x900-middle.png) · [끝](before-T277-350-sales-table-header@tom783_T277-350-sales-table-header-cf3d0df-clean-build-OSnn058UWMNpYk6m1HkhV-F042-2026-12-28T013432Z-1440x900-bottom.png)

수정 후 · T277-350-sales-table-header@tom783/T277-350-sales-table-header:49eedc0(clean) · 빌드 ZXA_HuFzGt-L5ETU_4mMj · 기준 홈 v2 F-042 · 관찰 2026-12-28 10:36:58 KST

- 1440×900, 표 스크롤 0 / 161 / 322px · [처음](after-T277-350-sales-table-header@tom783_T277-350-sales-table-header-49eedc0-clean-build-ZXA_HuFzGt-L5ETU_4mMj-F042-2026-12-28T013658Z-1440x900-top.png) · [중간](after-T277-350-sales-table-header@tom783_T277-350-sales-table-header-49eedc0-clean-build-ZXA_HuFzGt-L5ETU_4mMj-F042-2026-12-28T013658Z-1440x900-middle.png) · [끝](after-T277-350-sales-table-header@tom783_T277-350-sales-table-header-49eedc0-clean-build-ZXA_HuFzGt-L5ETU_4mMj-F042-2026-12-28T013658Z-1440x900-bottom.png)
- 1024×768, 두 줄 목록 스크롤 0 / 716px · [처음](after-T277-350-sales-table-header@tom783_T277-350-sales-table-header-49eedc0-clean-build-ZXA_HuFzGt-L5ETU_4mMj-F042-2026-12-28T013658Z-1024x768-top.png) · [끝](after-T277-350-sales-table-header@tom783_T277-350-sales-table-header-49eedc0-clean-build-ZXA_HuFzGt-L5ETU_4mMj-F042-2026-12-28T013658Z-1024x768-bottom.png)
- 390×844, 두 줄 목록과 본문 스크롤 0 / 481px · [처음](after-T277-350-sales-table-header@tom783_T277-350-sales-table-header-49eedc0-clean-build-ZXA_HuFzGt-L5ETU_4mMj-F042-2026-12-28T013658Z-390x844-top.png) · [끝](after-T277-350-sales-table-header@tom783_T277-350-sales-table-header-49eedc0-clean-build-ZXA_HuFzGt-L5ETU_4mMj-F042-2026-12-28T013658Z-390x844-bottom.png)
- 320×568, 두 줄 목록과 본문 스크롤 0 / 757px · [처음](after-T277-350-sales-table-header@tom783_T277-350-sales-table-header-49eedc0-clean-build-ZXA_HuFzGt-L5ETU_4mMj-F042-2026-12-28T013658Z-320x568-top.png) · [끝](after-T277-350-sales-table-header@tom783_T277-350-sales-table-header-49eedc0-clean-build-ZXA_HuFzGt-L5ETU_4mMj-F042-2026-12-28T013658Z-320x568-bottom.png)

수정 후 시각 검수 통과(홈 판매 현황@49eedc0·ZXA_HuFzGt-L5ETU_4mMj). 네 폭에서 판매 현황과 합계를 확인했다. 두 줄 목록에서 글자 겹침과 페이지 가로 넘침이 없었다. [스크롤 위치·요소 순서 측정](measurements.json)

## 로컬 검증

- 수정 전에는 회귀 시험이 다섯 열 모두에서 머리글 위에 상품 행을 감지해 예상대로 실패했다.
- 수정 후 로컬 통과(49eedc0) · Playwright 홈 상태 24건, 단위 시험 568건, 타입 검사, ESLint, production 웹 빌드.
- 끝 점검 · 변경 구간 4칸 통과 · 금지 해당 0개 · 데스크톱 위·아래 8장, 모바일 4장 · 검사 FAIL 0, 경고 1, 예외 0 · 머리글 5칸 대비 5.40:1, 미달 0. 경고 1건은 기존 판매처 상태 글자다. [화면 검사 결과](screen-lint.txt)
