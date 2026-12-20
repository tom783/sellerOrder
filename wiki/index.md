# sellerOrder 위키

작업을 시작할 때 이 목차를 먼저 읽는다. 필요한 페이지만 더 연다. 100줄 안으로 둔다.

- 목차 주인: 서비스 기획 총괄 · 마지막 정리: 2026-12-20

## 목적

1. 여러 판매처(오픈마켓·자사몰·SNS)에서 파는 판매자의 반복 주문 확인·발주·송장 입력·CS(취소·반품·교환)를 자동화한다.
2. 성공: 판매자가 예외함만 열고, 나머지 주문은 수집→발주→송장 반영까지 사람 손 없이 끝나며, 취소 주문은 출고 전에 멈춘다.
3. 하지 않는 것(1단계): 환불 금액 계산·지급(판매처 소관), 택배 접수, 판매처 상품 등록, 재고·마진·분석·입점 마켓(2·3단계).

**핵심 가치(오너 결정): 상품이 기준이다.** 상품 → 판매 옵션 → 판매처별 판매로 모아 보고 각각 관리한다. 원본 [CORE_VALUE](../docs/CORE_VALUE.md) — 기획·디자인·개발 시작 전에 읽는다.

## 지금 상태

- **디자인·범위 재정비 중(2026-12-20 오너 결정, 티켓 #236)**: 옛 디자인 폐기·새 결정표 시작([PR #107](https://github.com/tom783/sellerOrder/pull/107)), 사용 맥락·말투 확정([PR #106](https://github.com/tom783/sellerOrder/pull/106)), 공급사 정식 이용자화·멀티테넌시 전환(DEC-040)·휴대폰 확인·처리(DEC-021 개정)·실제 운영 규모(중간 규모)·쓸 자료(없음) 반영([PR #108](https://github.com/tom783/sellerOrder/pull/108), 디자인 [PR #109](https://github.com/tom783/sellerOrder/pull/109) 병합).
- **공급사 1단계 범위·과도기 확정(DEC-041, e6519)**: 공급사 1단계는 발주 확인·송장 입력(건별+엑셀 일괄)·취소/반품 회신까지 포함. 미가입 공급사는 기본 발주 파일 내려받기만 지원하고 옛 카톡 공유·단발 포털 링크는 1단계 제외. 연결은 판매자 초대→수락, 연결 전 과거 수취인 정보 비공개.
- **개발·디자인 합의**: 개발 총괄(#277) 종합 판정 완료(판매자 테넌트 유지 + 공급사 테넌트 추가, 기본 5~8주, 월 100달러 안 유지). 디자인 총괄(#395)과 공급사 포함 전체 흐름 지도·기획 확정 뒤 뼈대 4안(모바일 확인·처리 포함) 착수로 합의.
- **남은 정책 모두 확정(2026-12-20, e6540)**: 휴대폰 긴급 알림은 **웹 푸시만 사용(추가 비용 0원)**(DEC-017 개정), 공급대금 송금은 1단계에 **송금할 금액 집계·완료 표시까지(외부 비용 0원)** 포함(DEC-042), 시스템 연결 공급사 상품은 초기 2주·무오류 20차수 확인 뒤 **저절로 자동 발주 전환**(DEC-011 개정), API·공급사 시스템은 24시간 무인 실행(DEC-027 보강).
- **다음**: 공급사·송금·모바일 포함 새 전체 흐름 지도(`00`) 오너 확인 → 첫 흐름 기획 확정(`12`) → 새 디자인 뼈대 4안(B·C, 모바일 확인·처리 포함) 착수 및 개발 DB/API 계약 확정.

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
