# T277-79 등급 2 협의 인계·후속 구현 카드 제안

판: 제안 1 · 주인: 데이터베이스 설계 · 상태: 코디네이터 전달용, 대외 질문/원장 등록 전.
문서: [DB draft.15 §17](../contracts/DB.md#17-t277-79-표시줄-승인과-listing별-적용--제안검토-대기) · [모델 변경안](T277-79-mapping-approval-draft.md) · [V1 기록](T277-79-mapping-verification.md).

## 풀스택 API·BE 담당에게 보낼 질문 한 통

[등급 2] T277-79 표시줄 승인 저장 — 기준 밖: 단일 listing의 규칙을 표시줄 승인+listing별 적용으로 확장하는 계약 제안입니다. 입력은 이번 draft PR의 고정 head에 있는 DB draft.15 §17·변경안 §1~7, 기획 #77 e35fbd4, DB #81 1e42442 및 지정 schema 1810f11입니다. 두 질문에 유지/수정 제안/미충족과 근거 파일·입력 head를 한 번에 답해 주세요.

1. C안은 `mapping_approvals`를 정확키 승인 parent로 추가하고 기존 `mapping_rules`를 listing별 child로 보존합니다. 활성 K의 승인 하나·활성 listing 적용 하나, parent-child의 seller/source/옵션/배수 일치와 기존 fk_273/276/277로 주문이 자신의 child만 참조하도록 합니다. 기존 Listing.id와 listing별 rule UUID는 유지합니다. SCR-05 그룹 목록·전체 수·승인 대상 집합이 같은 K를 쓰도록 할 API 식별/구성원·상태/기존 연결의 revision 검증과, `applyFuture=false`·listing별 해제·기존 단일 Listing 응답의 호환 공백을 수렴할 수 있는지 확인해 주세요. DTO/경로는 이 DB 문서가 대신 확정하지 않습니다.
2. 변경안 §6~7의 줄 전체 원자 처리·같은 source 잠금 참여·기존 mutation 잠금 순서·영수증 우선 재생·동시 수집/신규 listing·기존 미발주 주문 경계를 검토해 주세요. 현 reader/writer/fixture 중 exact key로 rule 한 개를 기대하거나 새 parent를 우회할 소비자와 필요한 전환을 명시해 주세요. P1~P3가 해소되지 않은 기존 연결 덮기/상품명 변경/미래 적용·해제는 개방하지 않는 조건입니다. API·BE 구현 착수는 T277-79 병합 뒤, DB 통합 완료는 별도 구현의 실제 PG17 검증 뒤입니다.

## 개발 총괄에게 보낼 검수·기획 확인 질문 한 통

[등급 2] T277-79 저장 계약 검수 — 기준 밖: 승인 규칙 식별/관계·UNIQUE 소유를 바꾸는 제안입니다. 같은 고정 head의 DB draft.15 §17·변경안·V1 기록을 검수해 주세요. 이번 PR은 문서만 바꾸며 실제 DDL·데이터·앱/API는 바꾸지 않습니다.

1. C안의 최소성·fk_277 유지·collation 보장·호환 전환/중단 조건과 아래 DB 구현 카드의 선행/산출/완료 기준을 검수해 유지/수정/보류를 알려 주세요. 위 API/BE 답과 같은 입력 head를 소비하고, 기획의 답한 판·조건을 파일에 연결한 뒤 최종 수렴하는 순서를 제안합니다.
2. 기획에 P1~P3를 한 묶음으로 확인해 주세요. **예: 같은 K 안 발견됨 A와 재확인필요 B가 있고 B는 기존 옵션 X에 연결되어 있습니다. 표시줄을 옵션 Y에 연결할 때 줄 전체 선택만으로 B의 기존 연결과 미발주 주문도 Y로 바꿔도 되는지, 별도의 현재 연결/영향 확인이 필요한지**를 정해야 합니다. 이미 발주된 이행은 불변입니다. 같은 K 안 연결됨 행도 함께 다뤄 주세요. 외부 ID는 같지만 상품명이 달라진 새 listing의 BR-007 자동 중지 판단 기준, `applyFuture=false`·listing별 해제가 이후 자동 적용 규칙에 미치는 범위도 확인해 주세요. 답은 기획 원본·고정 head·수용 사례로 남겨야 하며 DB가 먼저 정책으로 확정하지 않습니다.

## 별도 DB 구현 카드 제안 — 아직 원장에 만들지 않음

| 항목 | 제안 |
| --- | --- |
| 제목 | SCR-05 표시줄 승인 parent·listing별 적용 저장 구현과 기존 주문 참조 보존 |
| 담당·범위 | 데이터베이스 설계: 후속 migration·schema dump·Kysely persistence type·DB 제약/RLS/제한 함수·보존 backfill·DB 검증/runbook. BE의 repository/query/service transaction·seed/fixture·HTTP 구현은 풀스택 별도 범위 |
| 선행 | T277-79 계약 결론·기획 P1~P3 고정판·API/BE 회신·개발 총괄 등급 2 검수와 main 병합. 기존 migration/checksum·실제 baseline·대상 PG17 버전·구버전 소비자 목록 확인 |
| 입력 | 최종 DB.md §17 및 본 변경안 승인판, 기획 #77/추가 승인판, 지정 schema 1810f11과 구현 시작 baseline의 차이, T277-75 R110~112, API SCR-05 그룹 계약 수렴판·기존 CAS/멱등/G09-A·공개 주문서 소비 입력 |
| 산출 | 기존 migration 무수정의 확장/검증/전환 revision, parent/child 제약·C collation·fk_277 유지, 기존 rule UUID/승인사실/주문 참조를 보존하는 재시작 가능한 backfill, 신구 reader/writer별 전환표·차단 기준·전진 복구 runbook·실행 로그/판 정보 |
| 완료 기준 V1/V2 | 의미 있는 정상/음성 시험, PG17 빈 DB 및 기존판 upgrade, 양 영역 복수 listing·후속 신규 listing/주문·기존 연결 충돌·원문 차이·다른 tenant/source/옵션/배수 참조 거부·부분 NULL 차단·동시 승인/수집/해제·멱등/실패 rollback·legacy 미상 snapshot·backfill 재시작·공개 선택판/기발주 불변·구버전 차단을 실제 검증. 저장소 필수 검사와 head 일치 CI·등급 2 검수·API/BE 인수. 문서 경로 CI 녹색만으로 DB 검증 대체 금지 |
| 운영 경계 | 로컬 격리 DB 검증은 준비 증거다. 운영 접속·DDL/backfill·배포는 오너 승인 뒤 DevOps가 별도 실행. 이 카드가 운영 실행 승인을 포함하지 않음 |
| 중단 | P1~P3 미정, 데이터 불일치/기존 승인 자동 병합 필요, 구버전 writer 잔존, 원문 비교 불일치, lock 예산 초과, FK 우회·과거 주문/기발주 snapshot 변경이면 중단·상류 반환 |

API/BE가 parent 방식보다 B안을 선택해야 한다고 답하면 저장 계약으로 돌아가 fk_277 대체의 동등 보장·소비자 전환을 먼저 검토한다. 실제 구현 카드가 이 문서의 잠정 C안을 자동 확정하지 않는다.

## 위키 주인에게 필요한 수정 한 줄

`wiki/index.md` 주인 서비스 기획 총괄에게: “지금 상태의 P1 r7 초안/화면 흐름 확정 표시는 승인된 DEC-038·#77/#81 반영 상태와 대조해 갱신 필요”를 전달한다. 이 워커는 해당 페이지를 수정하지 않는다. T277-75 완료 대기 줄은 PR 작성 전에 원장 `project wiki-flush sellerOrder --into <이 작업 공간>`으로만 반영하며 `wiki/log.md`를 손으로 편집하지 않는다.
