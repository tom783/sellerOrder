# sellerOrder 위키

작업을 시작할 때 이 목차를 먼저 읽는다. 필요한 페이지만 더 연다. 100줄 안으로 둔다.

- 목차 주인: 서비스 기획 총괄 · 마지막 정리: 2026-12-20

## 목적

1. 여러 판매처(오픈마켓·자사몰·SNS)에서 파는 판매자의 반복 주문 확인·발주·송장 입력·CS(취소·반품·교환)를 자동화한다.
2. 성공: 판매자가 예외함만 열고, 나머지 주문은 수집→발주→송장 반영까지 사람 손 없이 끝나며, 취소 주문은 출고 전에 멈춘다.
3. 하지 않는 것(1단계): 환불 금액 계산·지급(판매처 소관), 택배 접수·물류사(3PL·택배사) 자동화, 판매처 상품 등록, 다중 창고·마진·분석·공개 도매 마켓(2·3단계), 생산공정용 LOT(전체 제외).

**핵심 가치(오너 결정): 상품이 기준이다.** 상품 → 판매 옵션 → 판매처별 판매로 모아 보고 각각 관리한다. 원본 [CORE_VALUE](../docs/CORE_VALUE.md) — 기획·디자인·개발 시작 전에 읽는다.

## 지금 상태

- **1단계 도메인 모델·범위·정책 전부 확정 완료(2026-12-20 오너 결정, 티켓 #236)**:
  - **상대적 판매자 모델 · 물류사 분리(DEC-043)**: 모든 로그인 사용자는 항상 판매자(별도 공급사 포털 없음), 상대 시점만 공급사, 발주해 오는 거래처는 내 B2B 판매채널. 3PL·택배사는 물류사로 분리·자동화 비대상.
  - **양방향 연결·수불/재고 1단계 상향(DEC-043, e6591·e6598)**: 주문·송장(건별+엑셀)·취소/반품 양방향 + 공급 상품 연결·품절/재고 상태 공유까지 1단계 포함. 기초 수불·재고 원장 + 안전재고 부족 시 추천 발주 수량 표시까지(단일 창고) 1단계 포함, LOT 전체 제외.
  - **운영·알림·송금·디자인 기준 확정**: A 사용 맥락·L 말투([PR #106](https://github.com/tom783/sellerOrder/pull/106)), 휴대폰 확인·처리(DEC-021)·중간 규모·자료 없음([PR #108](https://github.com/tom783/sellerOrder/pull/108)), 미가입 기본 파일 내려받기만·초대 수락·과거 수취인 비공개(DEC-041·R172, [PR #110](https://github.com/tom783/sellerOrder/pull/110)), 웹 푸시 0원·공급대금 송금 집계/완료 0원·초기 2주/20차수 자동 전환·24시간 무인([PR #112](https://github.com/tom783/sellerOrder/pull/112)), 디자인 결정표([PR #107](https://github.com/tom783/sellerOrder/pull/107)·[#109](https://github.com/tom783/sellerOrder/pull/109)·[#111](https://github.com/tom783/sellerOrder/pull/111)·[#114](https://github.com/tom783/sellerOrder/pull/114)).
  - **홈 가운데 목록 기준 개정(DEC-039, 2026-12-20 e6657)**: 홈 가운데 기본 목록은 **손대야 할 일만 상태별로 묶어 표시**하고 정상 자동 상품은 숨김(전체 상품 목록은 왼쪽 상품 메뉴로 분리). 디자인 글자·색 방향은 `흰 바탕 + 차분한 파랑·남색 계열의 단정한 업무 도구`로 확정.
- **진행 상태**: 기존 별도 공급사 포털 전제 작업(T277-102~105) 일시 보류 완료(풀스택 [PR #115](https://github.com/tom783/sellerOrder/pull/115) 초안 보존, 개발 총괄 Claude 주간 한도 재설정 대기). 디자인은 결정표 4줄(A·B·C·L) 확정 후 개정 홈(상태별 묶기) + 파랑·남색 글자·색 시안 재진행.
- **다음**: 개정된 `12 기획 · 확정 · 흐름 01` 인계 → 디자인 총괄(#395) 파랑·남색 글자·색(D·E) 시안 및 결정표 확정 → 흐름 01~06 순차 디자인·기획 대조.

## 페이지

| 페이지 | 무엇이 있나 | 주인 |
| --- | --- | --- |
| [작업 참고 경로](../PROJECT.md) | 저장소·원본 문서·외부 경로 | 서비스 기획 총괄 |
| [기록](log.md) | 닫은 작업마다 한 줄. 작업 원장이 덧붙인다 | 도구(손으로 고치지 않음) |
| [핵심 가치](../docs/CORE_VALUE.md) | 상품이 기준: 세 층·원칙·점검 목록 | 서비스 기획 총괄 |
| [UX 기준](../docs/UX_CRITERIA.md) | 디자인 정책의 기획 입력: UX 기준 U1~U14·레퍼런스 적용 판단·시안 조건 | 서비스 기획 총괄 |
| [디자인 결정표](../DESIGN.md) | 디자인 일을 시작할 때 먼저 읽는 한 장(줄마다 값·이유·상태, 옛 판은 12-20 폐기) · [오너 디자인 피드백 원장](../design/feedback.md) | 디자인 총괄 |
| [결정](decisions.md) | 지금 유효한 결정만 | 서비스 기획 총괄 |
| [저장 요청 시간 한도](write-deadline.md) | 경로 대조, 시간 예산, COMMIT 실패와 재요청 | 개발 총괄 |
| [배운 것](lessons.md) | 잘한 점 · 잘못한 점 · 다음엔 이렇게 | 서비스 기획 총괄 |

주제 페이지는 필요할 때만 만들고 이 표에 한 줄을 더한다. 틀: 공용 스킬 `work-protocol`의 `references/wiki-template/topic-example.md`.

## 원본이 있는 곳

- 실행 구조 개정 ADR(판매자 구독 AI·Job 계약·Mac 우선·비밀번호 비저장·속도 예산) [docs/adr/ADR-0003-runtime-ai-revision.md](../docs/adr/ADR-0003-runtime-ai-revision.md) · 오너 결정 원문 [docs/decisions/OWNER_2026-12-12.md](../docs/decisions/OWNER_2026-12-12.md)
- AI·카카오톡 ADR [docs/adr/ADR-0002-ai-and-kakao.md](../docs/adr/ADR-0002-ai-and-kakao.md) · 입력 [docs/research/AI_KAKAO_OPTIONS.md](../docs/research/AI_KAKAO_OPTIONS.md) · 실행 구조 ADR [docs/adr/ADR-0001-runtime.md](../docs/adr/ADR-0001-runtime.md) · 기능 계약 [docs/FUNCTIONAL.md](../docs/FUNCTIONAL.md) · 서비스 상세기획 [docs/SERVICE_SPEC.md](../docs/SERVICE_SPEC.md) · 상세기획 원장 [docs/planning/index.json](../docs/planning/index.json)
- 판매처·공급사 연동 제약 조사 [docs/research/CHANNEL_INTEGRATION.md](../docs/research/CHANNEL_INTEGRATION.md) · 토스쇼핑·상품 목록 조사 [docs/research/TOSS_AND_PRODUCT_SYNC.md](../docs/research/TOSS_AND_PRODUCT_SYNC.md)
- 결정 대기 목록: SERVICE_SPEC 5절(추천·대안)과 부록 D(상태)
