# sellerOrder 위키

작업을 시작할 때 이 목차를 먼저 읽는다. 필요한 페이지만 더 연다. 100줄 안으로 둔다.

- 목차 주인: 서비스 기획 총괄 · 마지막 정리: 2026-12-12

## 목적

1. 여러 판매처(오픈마켓·자사몰·SNS)에서 파는 판매자의 반복 주문 확인·발주·송장 입력·CS(취소·반품·교환)를 자동화한다.
2. 성공: 판매자가 예외함만 열고, 나머지 주문은 수집→발주→송장 반영까지 사람 손 없이 끝나며, 취소 주문은 출고 전에 멈춘다.
3. 하지 않는 것(1단계): 환불 금액 계산·지급(판매처 소관), 택배 접수, 판매처 상품 등록, 재고·마진·분석·입점 마켓(2·3단계).

**핵심 가치(오너 결정): 상품이 기준이다.** 상품 → 판매 옵션 → 판매처별 판매로 모아 보고 각각 관리한다. 원본 [CORE_VALUE](../docs/CORE_VALUE.md) — 기획·디자인·개발 시작 전에 읽는다.

## 지금 상태

- 1단계 P0 기능 계약 + P1 상세기획 **r7 초안**(핵심 가치 ‘상품 기준’, 작업 화면 = 왼쪽 상품 목록). 결정 36건 모두 확정(DEC-036 공급처 발주 양식 칸 연결 2026-12-14). 흐름 01~06 흐름안 확정. 티켓 #236 (고친 날 2026-12-13)
- 1단계 판매처는 토스쇼핑 하나(키 보유) + 범용 엑셀·웹 직접 입력·SNS. 클레임은 판매자가 판매처에서 처리하고 sellerOrder는 조회·동기화만. 발주 스케줄은 상품별. 토스쇼핑은 2026-11-27부터 상품준비중 취소가 즉시 처리돼 발주 전송·송장 반영 직전 재조회가 필수 ([조사](../docs/research/TOSS_AND_PRODUCT_SYNC.md))
- 실행 구조·AI: [ADR-0003](../docs/adr/ADR-0003-runtime-ai-revision.md)이 ADR-0001·0002를 개정 — Job 계약 하나로 웹·실행기 통일, Mac 먼저, 판매처 비밀번호 비저장, AI 연결 방식은 [ADR-0004](../docs/adr/ADR-0004-subscription-ai-runner.md)로 바뀜: 실행기가 판매자 PC의 공식 AI 프로그램을 띄워 빈칸만 채움(서비스는 AI 비용 0), 브라우저 속도 예산(BR-016)
- 카톡 발주 엑셀 보내기: 오너가 서비스 기능으로 구현하자고 답함. Mac 공유 창 실기 전송 성공([KAKAO_SHARE_AND_SUPPLIER_PLATFORM.md](../docs/research/KAKAO_SHARE_AND_SUPPLIER_PLATFORM.md)). DEC-029 확정: 공급처가 준 엑셀 양식 그대로 그 공급처 발주분을 채워 판매자가 공유 창으로 보냄(BR-009 예외, SCN-PO-15·16). 저장소 구성은 DEC-028 확정(한 저장소·앱별 배포) (고친 날 2026-12-12)
- 화면 흐름 01~06 모두 디자인 확정(오너 2026-12-13, Figma 22 디자인 확정). 개발 P2 계약 수렴 착수(개발 목표 항목 #277). 기획 r7에 개발 계약 질문 답(업무 시간 경계·보관·실행기 기기 BEH-DEVICE 등) 반영 · 다음: 토스 준비(키 보관 위치·호출 IP 등록·테스트 환경) → 토스 PoC(P-00~P-17) (고친 날 2026-12-13)

## 페이지

| 페이지 | 무엇이 있나 | 주인 |
| --- | --- | --- |
| [작업 참고 경로](../PROJECT.md) | 저장소·원본 문서·외부 경로 | 서비스 기획 총괄 |
| [기록](log.md) | 닫은 작업마다 한 줄. 작업 원장이 덧붙인다 | 도구(손으로 고치지 않음) |
| [핵심 가치](../docs/CORE_VALUE.md) | 상품이 기준: 세 층·원칙·점검 목록 | 서비스 기획 총괄 |
| [UX 기준](../docs/UX_CRITERIA.md) | 디자인 정책의 기획 입력: UX 기준 U1~U14·레퍼런스 적용 판단·시안 조건 | 서비스 기획 총괄 |
| [디자인 결정표](../DESIGN.md) | 디자인 일을 시작할 때 먼저 읽는 한 장(줄마다 값·이유·상태, 옛 판은 12-20 폐기) · [오너 디자인 피드백 원장](../design/feedback.md) | 디자인 총괄 |
| [결정](decisions.md) | 지금 유효한 결정만 | 서비스 기획 총괄 |
| [배운 것](lessons.md) | 잘한 점 · 잘못한 점 · 다음엔 이렇게 | 서비스 기획 총괄 |

주제 페이지는 필요할 때만 만들고 이 표에 한 줄을 더한다. 틀: 공용 스킬 `work-protocol`의 `references/wiki-template/topic-example.md`.

## 원본이 있는 곳

- 실행 구조 개정 ADR(판매자 구독 AI·Job 계약·Mac 우선·비밀번호 비저장·속도 예산) [docs/adr/ADR-0003-runtime-ai-revision.md](../docs/adr/ADR-0003-runtime-ai-revision.md) · 오너 결정 원문 [docs/decisions/OWNER_2026-12-12.md](../docs/decisions/OWNER_2026-12-12.md)
- AI·카카오톡 ADR [docs/adr/ADR-0002-ai-and-kakao.md](../docs/adr/ADR-0002-ai-and-kakao.md) · 입력 [docs/research/AI_KAKAO_OPTIONS.md](../docs/research/AI_KAKAO_OPTIONS.md) · 실행 구조 ADR [docs/adr/ADR-0001-runtime.md](../docs/adr/ADR-0001-runtime.md) · 기능 계약 [docs/FUNCTIONAL.md](../docs/FUNCTIONAL.md) · 서비스 상세기획 [docs/SERVICE_SPEC.md](../docs/SERVICE_SPEC.md) · 상세기획 원장 [docs/planning/index.json](../docs/planning/index.json)
- 판매처·공급사 연동 제약 조사 [docs/research/CHANNEL_INTEGRATION.md](../docs/research/CHANNEL_INTEGRATION.md) · 토스쇼핑·상품 목록 조사 [docs/research/TOSS_AND_PRODUCT_SYNC.md](../docs/research/TOSS_AND_PRODUCT_SYNC.md)
- 결정 대기 목록: SERVICE_SPEC 5절(추천·대안)과 부록 D(상태)
