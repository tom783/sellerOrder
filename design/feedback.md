# 오너 피드백 원장

오너가 한 말을 **원문 그대로** 한 줄씩 받아 적고, 어디를 고쳤는지 잇는다. 줄을 지우지 않는다. 주인: 디자인 총괄. 옛 판(12-20까지)의 기록은 옮기지 않았다(git 기록에 남음).

- 출처: 오너가 말한 곳(Orca 항목과 댓글 위치, Figma 댓글 링크, 대화). 다른 봇이 전해 준 말이면 그 항목 댓글 위치를 적는다
- 분류: `토큰`(값·색·간격) · `블록`(부품·구역) · `패턴`(배치·틀) · `취향`(좋다/싫다) · `금지` · `문구` · `결정`(결정 카드에 오너가 한 답, 공용 스킬 `design-charter`의 references/design-decisions.md 3절)
- 범위: `이 프로젝트` · `공용`(오너가 "모든 프로젝트"라고 했거나 두 프로젝트에서 같은 말이 나온 것 — 체크에게 넘겨 공용 오너 취향 원장에 올린다)
- 상태: `받음` → `반영`(문서·Figma를 고침) → `확인`(오너가 고친 화면을 보고 통과) / `안 함`(이유를 반영한 곳 칸에)
- 칸 안에 `|`를 쓰지 않는다(점검 도구가 칸을 잘못 센다)

| 번호 | 날짜 | 누가 | 원문 | 출처 | 분류 | 범위 | 반영한 곳 | 상태 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-001 | 2026-12-20 | 오너 | 지금은 오후 22시에 퇴근하고 와서 주문들어온거 전부 확인해서 한번에 발주자료 만들어서 업체나 플랫폼에 등록하고, 업체에 공급대금 송금을 하고있다. sellerorder가 만들어지면 내가 직접 발주, 송장입력하는것 자체의 일은 사라지고 내가 여행을 가더라도 몇일 확인 못해도 발주와 송장처리 과정은 다 처리가 되어 있도록 하고 싶다. 송금이나 내가 확인해서 처리해야할 자동화가 어려운것은 내가 시간날때 휴대폰이나 pc로 확인하고 시스템으로 처리할 수 있도록 해서, 내가 이후에 이커머스 판매 물건을 늘리거나 판매량이 많아지더라도 공수가 늘지 않도록 해서 다른 업무에 더 시간을 들이고, 회사도 편하게 다닐수있도록한다. | 결정 카드 A 답 · [PR #106](https://github.com/tom783/sellerOrder/pull/106) | 결정 | 이 프로젝트 | DESIGN.md 결정표 A 사용 맥락 | 반영 |
| F-002 | 2026-12-20 | 오너 | 해요체, 숫자 줄만 짧게 | 결정 카드 L 답 · [PR #106](https://github.com/tom783/sellerOrder/pull/106) | 결정 | 이 프로젝트 | DESIGN.md 결정표 L 말투 | 반영 |
| F-003 | 2026-12-20 | 오너 | 확인하고 처리까지 | 항목 236 오너 답 e6454 · [PR #108](https://github.com/tom783/sellerOrder/pull/108) | 결정 | 이 프로젝트 | DESIGN.md 결정표 B·J 전제 | 반영 |
| F-004 | 2026-12-20 | 오너 | 카톡이나 이메일, 문자처럼 공급사에서 수동으로 파일을 받는 방식을 그냥 해결하기 위해서 우리 시스템을 통해서 처리할수있도록 편의성을 제공하고 시스템에 의존하도록 바꿔서 자동화를 달성하자. 이건 사람이 설득할 영역이니 나한테 맡기고, 대신에 우리 시스템의 개발범위와 고객을 기존에 좁혀둔 나에게만 맞추는게 아니라, 공급사까지 이용자로 두고, 이를 위해 필요한 멀티테넌시 구조로 개선하자 | 항목 236 오너 답 e6454 · [PR #108](https://github.com/tom783/sellerOrder/pull/108) | 결정 | 이 프로젝트 | DESIGN.md 결정표 A 사용 맥락·B 전제 | 반영 |
| F-005 | 2026-12-20 | 오너 | 중간 규모(상품 30~100개 · 공급처 5~15곳 · 하루 50~300건) | 항목 236 오너 답 e6473 · [PR #108](https://github.com/tom783/sellerOrder/pull/108) | 결정 | 이 프로젝트 | DESIGN.md 결정표 A 사용 맥락·C 밀도와 격자 전제 | 반영 |
| F-006 | 2026-12-20 | 오너 | 준비된 자료 없음(생성 이미지로 먼저 느낌 보기) | 항목 236 오너 답 e6473 · [PR #108](https://github.com/tom783/sellerOrder/pull/108) | 결정 | 이 프로젝트 | DESIGN.md 결정표 I 이미지와 아이콘 입력 전제 | 반영 |
| F-007 | 2026-12-20 | 오너 | 발주 확인·송장(건별+엑셀 일괄)·취소/반품 회신까지 | 항목 236 오너 답 e6519 · [PR #110](https://github.com/tom783/sellerOrder/pull/110) | 결정 | 이 프로젝트 | DESIGN.md 결정표 A 사용 맥락·B 구조와 이동 전제 | 반영 |
| F-008 | 2026-12-20 | 오너 | 가입 공급사는 자동 · 미가입은 기본 파일 내려받기만 | 항목 236 오너 답 e6519 · [PR #110](https://github.com/tom783/sellerOrder/pull/110) | 결정 | 이 프로젝트 | DESIGN.md 결정표 A 사용 맥락·B 구조와 이동 전제 | 반영 |
| F-009 | 2026-12-20 | 오너 | 웹 푸시만 사용(추가 메시지 비용 0원) | 항목 236 오너 답 e6540 · [PR #112](https://github.com/tom783/sellerOrder/pull/112) | 결정 | 이 프로젝트 | DESIGN.md 결정표 A 사용 맥락·B 구조와 이동·J 반응형 전제 | 반영 |
| F-010 | 2026-12-20 | 오너 | 송금할 금액 집계·완료 표시까지(외부 비용 0원) | 항목 236 오너 답 e6540 · [PR #112](https://github.com/tom783/sellerOrder/pull/112) | 결정 | 이 프로젝트 | DESIGN.md 결정표 A 사용 맥락·B 구조와 이동 전제 | 반영 |
| F-011 | 2026-12-20 | 오너 | 주문·송장·취소 양방향 + 공급 상품 연결·품절/재고 상태 공유까지 | 항목 236 오너 답 e6591 · [PR #116](https://github.com/tom783/sellerOrder/pull/116) | 결정 | 이 프로젝트 | DESIGN.md 한 줄 방향·A 사용 맥락·B 구조와 이동 전제 | 반영 |
| F-012 | 2026-12-20 | 오너 | 절충안: 기초 수불 + 안전재고 부족 시 추천 발주 수량 표시까지(단일 창고) | 항목 236 오너 답 e6598 · [PR #116](https://github.com/tom783/sellerOrder/pull/116) | 결정 | 이 프로젝트 | DESIGN.md 한 줄 방향·A 사용 맥락·B 구조와 이동 전제 | 반영 |
| F-013 | 2026-12-20 | 오너 | 상품 색인 (왼쪽 메뉴 + 목록 + 오른쪽 상세) | 항목 236 오너 답 e6629 · [뼈대 4안 r2](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=488-2) | 결정 | 이 프로젝트 | DESIGN.md 결정표 B 구조와 이동·C 밀도와 격자 확정 | 반영 |
| F-014 | 2026-12-20 | 오너 | 다 좋은방식이 아닌것같다. 급히 해야할것만 상태?기준으로 보여주는게 더 깔끔하겠는데 | 항목 236 오너 답 e6650 · [글자·색 3안 보드](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=497-2) | 반려 | 이 프로젝트 | DESIGN.md 결정표 B·C(DEC-039 개정) 및 D·E 재설계(F-015·F-016) | 반영 |
| F-015 | 2026-12-20 | 오너 | 손대야 할 일만 상태별로 묶어 보기 (정상 자동은 홈에서 숨김) | 항목 236 오너 답 e6657 · [PR #116](https://github.com/tom783/sellerOrder/pull/116) | 결정 | 이 프로젝트 | DESIGN.md 결정표 B 구조와 이동·C 밀도와 격자 개정 | 반영 |
| F-016 | 2026-12-20 | 오너 | 흰 바탕 + 차분한 파랑·남색 계열의 단정한 업무 도구 | 항목 236 오너 답 e6657 · [PR #116](https://github.com/tom783/sellerOrder/pull/116) | 결정 | 이 프로젝트 | DESIGN.md 결정표 D 글자·E 색 방향 전제 | 반영 |
| F-017 | 2026-12-22 | 오너 | 지금 나오는 시안들이 너무 밋밋하고 아름답지 않으며 UX도 와닿지 않아, 이대로 넘어가면 수정·토큰 낭비가 클 것 같다 | 오너 에이전트 전달(2026-12-22) · 서비스 기획 총괄 전달([PR #128](https://github.com/tom783/sellerOrder/pull/128)) · Figma 01 레퍼런스 R9~R11(522-16555·522-16559·522-16566) | 취향 | 이 프로젝트 | docs/references/R9-design.md · R10-design.md · R11-design.md · 판매자 홈 기준 화면(F-018) | 반영 |
| F-018 | 2026-12-22 | 오너 | 시험 화면에서 이어 감 | 봇 고도화 전달(12/22 23:58, "디자인 품질 조사 보고" 항목의 버튼 답) · [기준 화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=531-2) | 결정 | 이 프로젝트 | DESIGN.md 결정표 B(폭)·C | 반영 |
| F-019 | 2026-12-23 | 오너 | 시험 화면 그대로 | 항목 236 오너 답 e7039 · 같은 날 22:15의 답 "깊은 네이비 (32px 단정한 숫자 + 짙은 남색 버튼)"을 다시 여쭌 결과 · [기준 화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=531-2) | 결정 | 이 프로젝트 | DESIGN.md 결정표 D 글자·E 색 | 반영 |
| F-020 | 2026-12-23 | 오너 | 전체보기면, 전체보기 상태카드도 표시해줘야 자연스러워 보인다. | [Figma 댓글](https://www.figma.com/file/QOAkekHUgPFNWlHx5S6K8O#2057545773) · [판매자 홈 r4](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=562-80) · 화면은 r5에 반영, 오너 통과 F-023 | 블록 | 이 프로젝트 | DESIGN.md 결정표 B·C(요약 칸 넷, 맨 앞 "전체 할 일"이 처음부터 골라져 있음). 칸 이름은 서비스 기획 총괄이 "전체 할 일"로 정함 | 확인 |
| F-021 | 2026-12-23 | 오너 | 내 판매자 작업공간이라는 카피가 이상함. 그냥 사업자명을 넣는게 더 자연스러워 보임 | [Figma 댓글](https://www.figma.com/file/QOAkekHUgPFNWlHx5S6K8O#2057547314) · [판매자 홈 r4](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=562-80) · 화면은 r5에 반영, 오너 통과 F-023 | 문구 | 이 프로젝트 | DESIGN.md 결정표 B(왼쪽 메뉴 맨 위는 사업자명) | 확인 |
| F-022 | 2026-12-23 | 오너 | 모바일 헤더 영역의 사이즈가 너무 좁아보인다 | [Figma 댓글](https://www.figma.com/file/QOAkekHUgPFNWlHx5S6K8O#2057547863) · [판매자 홈 r4](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=562-80) · 화면은 r5에 반영, 오너 통과 F-023 | 토큰 | 이 프로젝트 | DESIGN.md 결정표 C(휴대폰 머리 줄 높이 48 → 64) | 확인 |
| F-023 | 2026-12-23 | 오너 | 통과, 이 화면으로 확정 | 항목 395 오너 답 e7098 · [판매자 홈 r5](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=571-110) | 결정 | 이 프로젝트 | DESIGN.md 결정표 B·C·D(확정 화면 r5의 값) | 반영 |
| F-024 | 2026-12-24 | 오너 | 통과, 이대로 확정 | 항목 395 오너 답 e7186 · [확정된 여덟 장](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=585-189) | 결정 | 이 프로젝트 | "오늘 발주"·"남은 할 일" 여덟 장(확정), design/blocks/order-summary.md | 반영 |
| F-025 | 2026-12-24 | 오너 | 2안 끝난 일로 채움 | 항목 395 오너 답 e7186 · [고르기 판](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=596-1523) · 2안 [0건](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=596-627)·[확인 중](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=596-875) | 결정 | 이 프로젝트 | DESIGN.md 결정표 G | 반영 |
| F-026 | 2026-12-24 | 오너 | 이대로 두기 | 항목 395 오너 답 e7186 · 할 일이 있는 날 홈에 판매 현황을 보이지 않는 것에 대한 답 · [확정된 여덟 장](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=585-189) | 결정 | 이 프로젝트 | DESIGN.md 결정표 B | 반영 |
| F-027 | 2026-12-24 | 오너 | 1안 지금 그대로 | 항목 395 오너 답 e7240 · [고르기 판](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=619-290) · 1안 [값](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=623-328) | 결정 | 이 프로젝트 | DESIGN.md 결정표 F, design/base.tokens.json | 반영 |
| F-028 | 2026-12-24 | 오너 | 전체 디자인 기준이 정해진 뒤 | 항목 236 오너 답 e7219 · 화면 개발을 언제 다시 시작할지에 대한 답 | 결정 | 이 프로젝트 | design/README.md 지금 상태 | 반영 |
