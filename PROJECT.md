# sellerOrder — 작업 참고 경로

최종 수정: 2026-12-20 · 관리: 서비스 기획 총괄

> 이 프로젝트 일을 시작할 때 먼저 읽는다. 진행 상황은 [목표] 항목에, 비밀 정보는 어디에도 적지 않는다.

## 목적
온라인 판매자의 판매처별 주문 확인·발주·송장 입력·CS(취소·반품·교환) 반복 작업을 자동화하는 주문처리 서비스. 이후 재고·마진·분석, 외부 전문업체 입점으로 확장하는 판매자 올인원 플랫폼을 지향한다.

## 사람·봇
| 역할 | 누구 | 대화창 | 대표 항목 |
|---|---|---|---|
| 주관(PM) | 서비스 기획 총괄 | sellerOrder 프로젝트 채팅 | [목표] sellerOrder (#236) |
| 개발 단계·일정·품질 | 개발 총괄 | [목표] sellerOrder 1단계 — 개발 | [목표] sellerOrder 1단계 — 개발 (#277) |
| 디자인 | 디자인 총괄 | [목표] sellerOrder — 디자인 새로 시작 | [목표] sellerOrder — 디자인 새로 시작 (#395, 옛 #239 완료) |

## 저장소·원본 문서
- 로컬 경로: /Users/hellground/dev/sellerOrder · 원격: https://github.com/tom783/sellerOrder (비공개, 기본 브랜치 main)
- 작업 규칙: 공용 스킬 `work-protocol`, 기획 `hellground-dev:product-plan`
- 기획 원본:
  - **핵심 가치(상품이 기준, 오너 결정) — 먼저 읽는다. 디자인 착수·검수 기준**: [docs/CORE_VALUE.md](docs/CORE_VALUE.md)
  - 기능 계약: [docs/FUNCTIONAL.md](docs/FUNCTIONAL.md)
  - 서비스 상세기획: [docs/SERVICE_SPEC.md](docs/SERVICE_SPEC.md)
  - **UX 기준(디자인 정책의 기획 입력) — 디자인 착수 전에 읽는다**: [docs/UX_CRITERIA.md](docs/UX_CRITERIA.md) · 레퍼런스 평가: `docs/references/R<번호>-plan.md`(기획) · `R<번호>-design.md`(디자인)
  - 상세기획 원장(상태 그래프·수용 사례): [docs/planning/index.json](docs/planning/index.json) — 고친 뒤 `python3 docs/planning/tools/sync_spec.py`
  - 판매처·공급사 연동 제약 조사: [docs/research/CHANNEL_INTEGRATION.md](docs/research/CHANNEL_INTEGRATION.md)
  - 토스쇼핑·상품 목록 조사: [docs/research/TOSS_AND_PRODUCT_SYNC.md](docs/research/TOSS_AND_PRODUCT_SYNC.md) · 개발 총괄 실행 구조·AI ADR: [docs/adr/ADR-0003-runtime-ai-revision.md](docs/adr/ADR-0003-runtime-ai-revision.md)
  - 오너 결정 원문(12/12): [docs/decisions/OWNER_2026-12-12.md](docs/decisions/OWNER_2026-12-12.md)
- 디자인 결정표: [DESIGN.md](DESIGN.md) — 디자인 일을 시작할 때 먼저 읽는 한 장, 줄마다 값·이유·상태(주인 디자인 총괄, 옛 판은 12-20 폐기) · 오너 디자인 피드백 원장: [design/feedback.md](design/feedback.md)
- 디자인 위키: [design/README.md](design/README.md)
- 결정 기록: [wiki/decisions.md](wiki/decisions.md) · 위키 목차: [wiki/index.md](wiki/index.md)

## 외부 작업 경로
| 무엇 | 링크 | 무엇을 보러 가나 | 넣은 봇 |
|---|---|---|---|
| Figma 파일 | https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O (초안 폴더 — 프로젝트 폴더로 옮길 것) | 기획·디자인 페이지(00 흐름 지도 · 10 효용 판단부터) | 서비스 기획 총괄 |
| 기획 요약 페이지(오너 결정용) | https://claude.ai/artifact/7dow8fm7vzyfLkv5EfQQhH | 1단계 흐름·토스쇼핑 연동·제약 방안(r4 시점, 이후 갱신 안 함) | 서비스 기획 총괄 |
| 미리보기·배포 | 없음 | | |
