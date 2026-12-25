# P3 기능 구현 계획 — 모듈 순서·담당·PR 단위

> 작업 T277-31 · 작성 개발 총괄 · 2026-12-14 · 판 `p3-plan-6`(2026-12-24, T277-154) · 이전 판은 [`bc6f4c1`의 `p3-plan-5`](https://github.com/tom783/sellerOrder/blob/bc6f4c1/docs/tech/P3_PLAN.md)
> 입력 기준: main `f0efd948fe8852ad869f4c0ede143a2fa1c73c24`의 [SERVICE_SPEC](../SERVICE_SPEC.md)(r7, 0절 로컬 운영 기간·6절 SCR·3절 BEH·부록 B SCN), [TECH_SPEC](TECH_SPEC.md)(P2 수렴판, INFRA draft-5 반영), [DB 계약](../contracts/DB.md) `0.1.0-draft.6`(§10·§11.2.2-d G09-A~L·§11.3 GAP), [API 계약](../contracts/API.md) `0.1.0-draft.3`·[openapi.yaml](../contracts/openapi.yaml), [Figma 확정 흐름 01~06 인계](../../03_outputs/T236-63/개발-인계.md), [CORE_VALUE](../CORE_VALUE.md).
> 이 문서는 **순서·의존·담당·PR 단위·완료 기준**만 정한다. 정책·상태 전이·계약을 바꾸지 않는다. 빠진 계약은 "선행 잔여"로 적기만 하고 각 소유자가 고친다. 추정 일정은 넣지 않는다.
> **T277-133 정렬(2026-12-24, 기준 `origin/main` `b136db4`):** 1단계 범위를 DEC-017·041·043·044와 화면 개발 시작 조건([SERVICE_SPEC 0절](../SERVICE_SPEC.md#0-범위와-확정-상태))에 맞췄다. 바뀐 모듈과 이유는 [12절](#12-바뀐-기록)에 있다. 이미 병합된 일의 완료 여부는 이 표에서 판정하지 않는다. 상태는 작업 원장이 원본이다(4-12의 "끝난 것과 남은 것" 표만 T277-138이 main `b767298`에서 확인한 값이다). 위 입력 기준의 계약 판은 작성 때 값이며, 각 구현 PR은 병합된 최신 계약판을 적는다.
> **T277-139 정렬(2026-12-24, 기준 `origin/main` `934eef7`):** 오너가 Mac 실행기와 "AI로 채우기"를 다음 버전으로 미뤘다(DEC-045, SERVICE_SPEC 0절). M4와 RUN 모듈을 모두 1단계에서 뺐다. DB migration 순서에 T277-140을 넣고, 새로 생긴 원장 작업과 기획 답이 나온 미정 줄을 적었다.
> **T277-149 정렬(2026-12-24, 기준 `origin/main` `589986d`):** 기획 [#164](https://github.com/tom783/sellerOrder/pull/164)(거래 연결과 개발 질문 답), [#166](https://github.com/tom783/sellerOrder/pull/166)(보낼 발주, DEC-046), [#167](https://github.com/tom783/sellerOrder/pull/167)(발주 파일을 미리 받을 때와 받은 뒤 취소), [#171](https://github.com/tom783/sellerOrder/pull/171)(내 재고와 공급 상품 연결의 상태·사례)이 병합된 것을 반영했다. 홈의 셈과 누른 순간의 확인을 맡는 작업과 openapi를 바꾸는 순서는 [4-13](#4-13-홈의-보낼-발주와-누른-순간의-확인-openapi-순서)에 있다.
> **T277-154 정렬(2026-12-24, 기준 `origin/main` `bc6f4c1`):** 4-13의 미정 셋을 정한 대로 적고, 공급처 발주 시각과 쉬는 날(BR-025), "자리를 비운 동안", 거래 회신의 작업 자리를 넣었다. DB migration과 openapi의 순서도 고쳤다. "완료"는 작업 원장과 병합된 PR을 모두 확인한 작업에만 적었다. 완료 표시가 없다고 끝나지 않았다는 뜻은 아니다.

## 0. 한 장 요약

1. 기반(골격·CI 7잡·DB 첫 스키마·로컬 실행)은 main에 있다. 그 뒤의 진행 상태는 작업 원장에서 본다.
2. **첫 마일스톤 M1 = "오너가 로컬에서 토스 주문을 수집해 상품 연결·발주 차수(미리보기)까지 보는 최소 흐름"**이다. 토스에는 **읽기만** 한다. 발주 전송·토스 쓰기·실행기는 M1에 넣지 않는다.
3. M1 앞에는 M0(공통 서버·Job 엔진·웹 뼈대·로그인·로컬 비밀/실데이터 조건)과 **M1용 저장 잔여 G09-A·B·C·H**(T277-17 일부), **로그인 잔여 GAP-11**(T277-18 일부)이 있다.
4. M1 뒤 순서: M2 발주 전달·송장(거래 연결·발주 파일 직접 전달·토스 쓰기, 토스 쓰기는 오너 승인) → M3 클레임·예외함·홈·알림 → M5 직접 접수. **M4 실행기는 1단계에서 만들지 않는다. 다음 버전이다**(DEC-045). RUN-1~4와 PO-5·PO-6은 1단계에서 뺐다(2-2).
5. 한 PR은 **한 operation 묶음 또는 한 Job 종류**와 그 시험만 담는다. 계약(API·DB)이 바뀌면 구현 PR보다 **먼저 별도 PR**로 넣는다.
6. 모든 PR의 공통 완료 기준: CI 7잡 녹색·run `headSha` = PR head(CI_PLAN 4-1 G1~G3), 해당 SCN 시험 통과, 화면 PR은 끝 점검 한 줄+캡처. 병합은 개발 총괄.
7. **화면 개발은 디자인 결정표([DESIGN.md](../../DESIGN.md)) 전부가 `확정`된 뒤 한꺼번에 시작한다**(판매자 홈도 같음, 오너 2026-12-24). 지금 상태는 [DESIGN.md 결정표](../../DESIGN.md#결정표)를 본다. 그때까지 서버와 데이터 PR만 연다(2-1).
8. 발주 양식(FRM)·재고(INV)·공급 상품 연결(SPL)·자동 발주 전환(AUT)·송금(REM)의 모듈과 DB migration을 여는 순서는 [4-12](#4-12-발주-양식재고공급-상품-연결자동-전환송금-frm-inv-spl-aut-rem)에 있다. openapi를 바꾸는 순서와 홈의 보낼 발주는 [4-13](#4-13-홈의-보낼-발주와-누른-순간의-확인-openapi-순서)에 있다.

## 1. 원칙 (계획이 지키는 것)

| # | 원칙 | 근거 |
|---|---|---|
| R1 | **상품이 기준.** 모든 화면은 공통 뼈대(왼쪽 경로+상품 목록, 오른쪽 내용)에 붙는다. 주문·차수·클레임·예외 줄은 상품 이름(판매 옵션)으로 시작한다. 연결 안 된 판매는 "연결 필요"로 보인다. 모르는 금액은 0이 아니라 "정보 없음" | CORE_VALUE P1~P8, DEC-031·034 |
| R2 | 기획이 원본이다. 구현 중 정책이 막히면 고치지 않고 서비스 기획 총괄에게 되돌린다. API는 `api-contract`로, DB는 데이터베이스 설계에게 변경 요청서로 | CLAUDE.md, dev-rules |
| R3 | 화면 모양은 [디자인 결정표](../../DESIGN.md)와 그 뒤 확정되는 화면만 기준으로 한다. 옛 Figma 확정 흐름 01~06과 T236-63 보충 10장은 새 확정 화면이 나올 때까지 처리 순서를 보는 참고 자료이고 모양의 근거가 아니다. 화면 PR은 시작 조건(2-1) 전에 열지 않는다 | DESIGN.md, SERVICE_SPEC 0절, TECH_SPEC 2-4 |
| R4 | 로컬 운영 기간 규칙: 판매자 화면은 실사용(시작 조건 2-1) / 실행기는 1단계에 없음(DEC-045) / 토스는 오너 기존 키로 실호출하되 **쓰기는 기능별 오너 승인 뒤** / 구매자 주문서 링크는 열지 않음 / 별도 공급사 포털·회수 링크·카카오톡 공유는 없음 / 거래 상대와의 연결은 시험용 로그인의 시험 사업자끼리 확인하고 실제 상대는 배포 뒤 초대 / OS 알림은 웹 푸시만 | SERVICE_SPEC 0절, DEC-017·041·043·045 |
| R5 | 로컬 **실데이터**(토스 실주문의 수취인 정보)는 INFRA 3-6 "로컬 실데이터 전 조건"(PGDATA·파일·사본의 Time Machine·APFS 스냅샷·동기화 점검)을 통과한 뒤에만 저장한다. 그 전에는 모의 토스 서버·합성 데이터만 | INFRA 1절 표·3-6 |
| R6 | 테이블 모양을 바꾸는 파일은 데이터베이스 설계만, 쿼리·트랜잭션·API·화면은 풀스택, CI·실행 환경·비밀 보관은 DevOps. 디자인 총괄은 새 부품 첫 모습 사전 검수와 마일스톤 끝 묶음 사후 검수 | dev-rules, work-protocol 2-3 |
| R7 | BE 구현 필수 조건(PR #6 검수): `app.seller_id`는 트랜잭션 안 `SET LOCAL`만, 풀 커넥션에 남기지 않는다. `account_leases`는 계정당 한 행 UPDATE 재사용 | T277-18 메모 |
| R8 | 가상 열·임의 기본값으로 계약 공백을 메우지 않는다(G09 "가상 열로 해소하지 않음", GAP-10 "임의 수량1/금액0 금지") | DB §11.2.2-d·e |
| R9 | 공급처가 이지어드민 같은 플랫폼으로 발주를 받아도 1단계는 미가입 공급처와 같은 길 하나만 쓴다: 발주 파일 내려받기 → 직접 전달 → "전달함"(TRN-PO-17). 송장 엑셀은 판매자가 올리고 토스 반영은 서버가 한다 | DEC-044 |
| R10 | 1단계에서 뺀 기능의 저장·API 계약은 지우지 않는다. 쓰지 않는다고만 표시하고 새로 구현하지 않는다 | SERVICE_SPEC 0절, TECH_SPEC 1-4·3절 |

## 2. 마일스톤과 의존 순서

```mermaid
flowchart LR
  subgraph M0[M0 기반]
    F1[F-1 서버 공통] --> F2[F-2 Job 엔진]
    F1 --> F3[F-3 웹 뼈대]
    F4a[F-4a 로컬 비밀·실데이터 조건]
    F4b[F-4b 토스 모의 서버]
    F1 --> AUTH1[AUTH-1 로그인·가입 동의]
  end
  subgraph M1[M1 토스 주문→상품 연결→차수 보기]
    CONN0[CONN-0 토스 PoC 읽기] --> CONN1[CONN-1 토스 어댑터 읽기]
    CONN1 --> CONN2[CONN-2 판매처 연결 SCR-03]
    CONN2 --> COL1[COL-1 order.collect]
    COL1 --> COL2[COL-2 주문함 SCR-02]
    MAP1[MAP-1 상품·옵션 SCR-13] --> MAP2[MAP-2 상품 연결 SCR-05]
    COL1 --> MAP2
    MAP1 --> PO1[PO-1 공급처·일정 SCR-04]
    MAP2 --> PO2[PO-2 차수 생성·미리보기 SCR-06]
    PO1 --> PO2
    HOME0[HOME-0 홈 1차]
  end
  subgraph M2[M2 발주 전달·송장]
    POR1[POR-1 거래 연결·받은 발주] --> PO4
    FRM1[FRM-1 발주 양식 등록] --> FRM2[FRM-2 양식대로 파일 채움] --> PO4
    INV1[INV-1 재고 저장] --> INV2[INV-2 재고 조회·입고·조정] --> INV3[INV-3 출고 차감·반품 복원]
    INV1 --> SPL1[SPL-1 공급 상품 연결 저장] --> SPL2[SPL-2 공급 상품 연결] --> PO4
    SPL1 --> POR1
    SPL2 --> SPL3[SPL-3 재고 상태 전파]
    PO3[PO-3 재조회·전송·발주확인] --> PO4[PO-4 연결 거래 게시·파일 직접 전달]
    PO4 --> POR2[POR-2 송장 입력·엑셀] --> POR3[POR-3 토스 송장 반영]
    CLM1[CLM-1 클레임 읽기·취소 감지]
  end
  subgraph M3[M3 예외·클레임·홈·알림]
    EXC1[EXC-1 예외 축] --> EXC2[EXC-2 홈 SCR-01]
    CLM2[CLM-2 발주 뒤 취소] ; CLM3[CLM-3 반품·교환] ; POR4[POR-4 거래 상대의 취소·반품 회신] ; NOT1[NOT-1 웹 푸시·앱 알림] ; MAP3[MAP-3 판매 금액] ; CONN3[CONN-3 만료·재인증]
    AR1[AUT-1·REM-1 전환·송금 저장] --> AUT2[AUT-2 자동 전송 판정] --> AUT3[AUT-3 자동 전환 개방]
    AR1 --> REM2[REM-2 송금 계좌]
    AR1 --> REM3[REM-3 송금 집계·완료]
  end
  subgraph M4[M4 실행기 — 1단계 제외, 다음 버전]
    RUN1[RUN-1 기기 등록] -.-> RUN4[RUN-4 AI로 채우기]
  end
  D{{화면 시작 조건: 디자인 결정표 전부 확정}} -. 화면 PR만 .-> M0
  M0 --> M1 --> M2 --> M3
  F2 -.-> RUN1
  M3 --> M5[M5 직접 접수]
```

| 마일스톤 | 오너가 로컬에서 할 수 있게 되는 것 | 끝난 뒤 |
|---|---|---|
| M0 기반 | 시험용 로그인으로 들어가 빈 공통 뼈대(왼쪽 메뉴·빈 상품 목록)를 본다 | 디자인 총괄: 공통 뼈대 첫 모습 사전 검수 |
| **M1 첫 흐름** | 토스 키로 판매처 연결 → "지금 수집"·예약 수집 → 주문함에서 주문 확인 → 토스 상품 목록 가져오기·상품/판매 옵션 만들기·연결 → 공급처·발주 스케줄 지정 → 공급처별 발주 차수 미리보기(상품·옵션·수량, 제외 사유). **토스 쓰기 없음, 공급사 전송 없음** | 디자인 총괄 흐름 01 묶음 사후 검수, T277-14(수용 시험 계획) 재개 조건 충족 |
| M2 발주 전달·송장 | 전송 직전 재조회 → 차수 전송(토스 발주확인 쓰기, 오너 승인) → 연결된 시험 사업자는 자기 판매자 화면의 받은 발주에서 확인·송장 입력 / 미가입·플랫폼 공급처는 발주 파일을 내려받아 직접 전하고 "전달함", 송장 엑셀은 판매자가 올림 → 토스 송장 반영(오너 승인). 공급처 양식대로 채운 발주 파일, 옵션별 현재고·입고·조정, 거래 상대와의 공급 상품 연결도 여기서 쓴다 | 흐름 02 사후 검수 |
| M3 예외·클레임 | 홈 "지금 할 일"·긴급 띠, 취소 차단·반품·교환 조회와 거래 상대의 회신, 웹 푸시 알림, 상품별 판매 금액, 연결 공급처의 자동 발주 전환, 공급처별 송금할 금액과 완료 표시 | 흐름 03·04·05 사후 검수 |
| ~~M4 실행기~~ — **1단계 제외, 다음 버전**(DEC-045) | 1단계에는 없다. Mac 실행기 등록·상태, AI로 채우기, 사람 확인, 공급사 플랫폼 업로드·송장 내려받기, 카톡 엑셀 공유를 모두 뺐다(2-2) | 다음 버전을 계획할 때 다시 적는다 |
| M5 직접 접수 | 상품에서 "주문 추가"·직접 입력·엑셀·대화 붙여넣기(주문서 링크 제외) | 흐름 06 사후 검수 |
| 배포 전 관문 | — (클라우드 배포 결정 뒤) | 9절 |

M2·M3·M5 안의 순서는 표의 선행만 지키면 바꿀 수 있다. M4는 1단계에서 열지 않는다(DEC-045). 1단계의 완료는 M1~M3·M5로 판정한다.

### 2-1. 화면 시작 조건

**조건:** [DESIGN.md](../../DESIGN.md) 결정표의 모든 줄이 `확정`이다. 조건이 차면 화면 PR을 한꺼번에 연다(오너 2026-12-24, [SERVICE_SPEC 0절](../SERVICE_SPEC.md#0-범위와-확정-상태)).

| 구분 | 모듈 | 조건 전에 할 수 있는 일 |
|---|---|---|
| 화면이 전부이거나 대부분 | F-3, HOME-0, EXC-2 | 화면에 필요한 조회 API와 읽기 모델 |
| 서버와 화면이 섞임 | AUTH-1, CONN-2·3, COL-2, MAP-1·2·3, PO-1·2·3·4, POR-1·2·3·4, CLM-1·2·3, EXC-1, NOT-1, INT-1·2·3, FRM-1·2, INV-2·3, SPL-2, AUT-2, REM-2·3 | 저장·API·Job·판정·시험. 화면 PR만 나눠 조건 뒤에 연다 |
| 화면 없음 | F-1, F-2, F-4a, F-4b, CONN-0·1, COL-1, INV-1, SPL-1·3, AUT-1·REM-1, AUT-3 | 전부 |

RUN 모듈은 1단계에서 빠져 이 표에 없다(2-2). 4절 표의 "화면은 2-1"은 이 조건을 뜻한다. 서버 부분만 끝난 모듈은 "서버 완료, 화면 대기"로 보고하고 모듈 완료로 닫지 않는다. 마일스톤도 화면까지 붙은 뒤 닫는다.

### 2-2. 1단계에서 뺀 모듈

결정을 기다리는 모듈은 없다. 계약과 아래 모듈의 범위는 지우지 않고 다음 버전의 기준으로만 남긴다.

| 모듈 | 처리 | 이유 | 결정 |
|---|---|---|---|
| **PO-5** 카톡 엑셀 공급처 | 1단계 제외 | 카카오톡 공유가 1단계에 없다. 공급처 양식으로 파일을 채우는 일은 PO-4가 맡는다 | DEC-041(DEC-029를 1단계에서 뺌) |
| **PO-6** 공급사 플랫폼 업로드 | 1단계 제외 | 플랫폼에 자동으로 올리거나 송장을 자동으로 내려받지 않는다. 판매자가 파일로 직접 전달한다 | DEC-044 |
| **RUN-2** 브라우저 Job·사람 확인 | 1단계 제외 | 토스는 전부 API이고 플랫폼 업로드가 빠져 브라우저 작업이 없다. 브라우저 방식과 사람 확인 자체가 다음 버전이다. 업무 시간 창과 24시간 설정(T277-109)도 같다 | DEC-044·045 |
| **RUN-3** 로컬 명령 | 1단계 제외 | Mac 공유 창은 카톡 엑셀용, 세션 점검과 창 열기는 브라우저 작업용이라 쓸 곳이 없다 | DEC-041·044·045 |
| **RUN-1** 기기 등록·상태 | 1단계 제외, 다음 버전 | 남은 쓰임이 "AI로 채우기" 하나였고 오너가 함께 미뤘다 | DEC-045 |
| **RUN-4** AI로 채우기 | 1단계 제외, 다음 버전 | 규칙으로 못 푼 칸은 판매자가 직접 채운다. DEC-025의 연결 방식은 다음 버전의 기준이다 | DEC-045 |

## 3. 공통 PR 규칙

- **PR 크기:** 한 PR = 한 operation 묶음(같은 화면·같은 상태 축) 또는 한 Job 종류 + 그 시험. 생성 파일(타입·스냅샷) 제외 검토 분량이 한 번에 읽을 수 있는 정도. 넘치면 "읽기 → 쓰기 → 화면"으로 쪼갠다.
- **계약 먼저:** API 표현이 바뀌면 `api-contract`로 API.md·openapi.yaml PR을 먼저(풀스택), 저장이 바뀌면 DB 계약+마이그레이션 PR을 먼저(데이터베이스 설계). 구현 PR은 병합된 계약판을 PR 본문에 적는다.
- **DB PR 직렬화:** 마이그레이션은 한 번에 하나만 열린다. 진행 중인 T277-26(보관·파기 후속 마이그레이션) 다음 순서로 G09 묶음 PR을 넣는다. 남은 migration의 순서는 4-12의 표를 따른다. openapi를 바꾸는 PR의 순서는 4-13을 따른다. 적용한 마이그레이션은 고치지 않고 후속 마이그레이션으로.
- **공통 완료 기준(모든 PR):** CI 7잡 녹색 + run `headSha` = PR head(CI_PLAN 4-1 G1~G3), `pnpm typecheck·lint·unit`, 해당하면 PG17 integration 시험, 아래 표의 SCN 시험. 토스·카카오 실호출은 CI에서 하지 않고 모의 서버만.
- **화면 PR:** 시작 조건(2-1)이 찬 뒤에만 연다. `design-charter` web-screen-rules 5절 끝 점검 한 줄 + PC 위·아래 캡처와 휴대폰 캡처(DEC-021), 불러오기·빈·오류·오래됨 상태. 새 부품의 첫 모습은 디자인 총괄 사전 검수, 나머지는 마일스톤 끝 묶음 사후 검수.
- **CORE_VALUE 점검:** 화면 PR 본문 끝에 P1~P8 중 해당 항목 확인 한 줄.
- **실호출 기록:** 토스 실호출을 한 PR·작업은 호출 종류·건수·결과만 기록하고 키·토큰·수취인 값은 남기지 않는다(BR-011).

## 4. 모듈별 계획

열 설명: **범위**(SCR·BEH·API operation·DB 테이블), **선행**(다른 모듈·계약 잔여·보류 작업·오너 행동), **담당**, **PR 단위**, **완료 기준(시험·SCN)**. SCN은 T277-14 수용 시험 계획이 그대로 받아 쓴다. "부분"은 이 PR에서 SCN의 앞부분만 관찰한다는 뜻이다.

### 4-0. 공통 기반 (M0)

| PR | 범위 | 선행 | 담당 | 완료 기준 |
|---|---|---|---|---|
| F-1 서버 공통 | `/v1` 라우팅(TECH_SPEC 1-8: 나머지→web, `/v1/runner/*`·`/v1/webhooks/*`→worker), API §2 오류 형식, `Idempotency-Key`+`command_receipts`(같은 키·같은 지문 재생, 다른 지문 409), tenant 트랜잭션 헬퍼(R7), 행 version CAS 헬퍼, `state_events`/`outbox_events` 기록 헬퍼, `getCommand` | 없음(첫 스키마 M01~M04 테이블 사용). 합성 revision 규칙은 G09-A 결론 뒤 모듈별로 붙임 | 풀스택 | integration: 다른 tenant 행 접근 0, 재생·409, 트랜잭션 밖 `app.seller_id` 잔류 0 |
| F-2 Job 엔진(서버 위치) | worker 스케줄러 tick, `jobs`/`job_targets`/`job_attempts`/`account_leases` 선점(`SKIP LOCKED`, 계정당 1), 재시도대기·한도·실패, `collection_checkpoints` 성공 범위만 이동, `listJobs`·`getJob` | F-1, **G09-H**(이번 실행 고정 입력과 checkpoint 경계), **G09-I**(Job.notAfter·recoveryEpoch 표현), KG-15 시작값 | 풀스택(코드) · DB 설계(G09-H·I 저장) | 단위: BEH-JOB 전이(부록 A)·DB-TX-09. 모의 실패 주입으로 SCN-JOB-08 |
| F-3 웹 공통 뼈대 | SERVICE_SPEC 6절 공통 뼈대: 세 칸(왼쪽 메뉴·가운데 목록·오른쪽 상세, DEC-038·039), `listProducts` 상품 목록(정렬 규칙·"연결 필요 n개"·검색), 공통 상태 부품, [토큰 파일](../../design/base.tokens.json) 연결 | F-1. **화면은 2-1** | 풀스택 · 디자인 총괄(첫 모습 사전 검수) | SCN-PRD-12, SCN-PRD-06(목록 위치 유지). 끝 점검+캡처 |
| F-4a 로컬 비밀·실데이터 조건 | 로컬 비밀 보관(INFRA 4절 Secret Manager와 같은 인터페이스, worker만 읽음), `.env.example`에 키 이름만, INFRA 3-6 로컬 실데이터 전 점검 절차·스크립트, LOCAL.md 갱신 | 없음 | DevOps | 점검 스크립트가 PGDATA 경로의 백업·스냅샷·동기화 포함 여부를 보고, 실패 시 실데이터 모드 거부. 비밀 값이 저장소·로그에 0 |
| F-4b 토스 모의 서버 | TOSS 조사 1절 엔드포인트(토큰·주문 v2·단건·택배사·클레임 그룹·상품 v2/v3·상태 변경·송장)의 fixture 서버, `TOO_MANY_REQUEST` 본문, CI integration 연결 | 없음(CONN-0 결과로 fixture 갱신) | 풀스택 · DevOps(CI 연결) | CI integration 잡에서 기동·종료, 실서버 주소로 나가는 호출 0 |
| AUTH-1 카카오 로그인·가입 동의·세션 | `startKakaoLogin`·`completeKakaoLogin`·`submitSignupConsents`·`getSession`·`logoutSeller`, `users`·`user_consent_events`·`seller_sessions`·`oidc_login_transactions`·`signup_command_receipts`·`sellers` | F-1. **GAP-11 G11-A(제한 재생·로그아웃 문구)·G11-B(활성 동의판 제공 경로)·G11-C의 기술 TTL** → T277-18 로그인 잔여. 로컬 기간은 시험용 로그인으로 들어가고(SERVICE_SPEC 0절, PR #41), 실제 카카오 연결과 redirect 주소 등록은 배포 전에 한다. 화면은 2-1 | 풀스택 · DB 설계(G11 검토) | 기획 SCN 없음 → T277-14에 기술 시험으로: 동일 키 재생, CSRF 거부, 가입 전 세션의 업무 접근 거부, 세션 교체. 실제 카카오 로그인 1회는 배포 전 |

로컬 시험용 로그인은 오너 PC에서만 열리고 배포본에는 들어가지 않는다(SERVICE_SPEC 0절). 그 밖의 로그인 우회는 두지 않는다. CI 시험은 테스트 fixture로 세션 행을 만들어 쓴다(풀스택의 "개발용 시드·테스트 fixture" 범위). 이 fixture는 서버 이미지·로컬 실행 경로에 들어가지 않는다.

### 4-1. 인증 (AUTH)

| PR | 마일스톤 | 범위 | 선행 | 담당 | 완료 기준 |
|---|---|---|---|---|---|
| AUTH-1 | M0 | 위 4-0 | 위 4-0 | 풀스택 | 위 4-0 |
| AUTH-2 계정 종료·카카오 연결 끊기 | 배포 전 | `requestAccountClosure`·`receiveKakaoUnlinkCallback`, `account_closure_*`·`kakao_unlink_inbox`·`kakao_connections`. 기기 회수 drain은 1단계에 기기가 없어 다음 버전(DEC-045) | AUTH-1, **G11-C 재가입 정책·G11-D callback 상관**(기획/오너 경유), 공개 callback 주소(배포) | 풀스택 · DB 설계 | 동시 callback·응답 유실·재시작 시험(DB §11.2.2-e G11-D), R27 2회차 검토 통과 |

### 4-2. 판매처 연결 (CONN) — 토스

| PR | 마일스톤 | 범위 | 선행 | 담당 | 완료 기준 |
|---|---|---|---|---|---|
| CONN-0 토스 PoC 읽기 | M1 | TOSS 6절 P-00~P-08·P-15·P-17(읽기만). 결과를 TOSS 조사·F-4b fixture에 반영 | **오너 행동**: 키 보관 위치·오너 PC 출구 IPv4 토스 등록 확인(KG-21, TECH_SPEC 11-1), F-4a | 개발 총괄(커넥터) | P-01 본문 필드명, P-02 가격·할인 칸 뜻(KG-06), P-03 날짜 기준, P-08 ID 연결률 기록. GAP-01 읽기 항목 해소 여부 표 |
| CONN-1 토스 어댑터 읽기 | M1 | 토큰(메모리), 주문 목록·단건, 택배사, 클레임 그룹, 상품 목록 호출. 자체 예산(읽기 초당 5, KG-05)·한도 응답 처리(TECH_SPEC 4-3). 모르는 필드 무시·모르는 상태 정지 | F-4b, CONN-0(필드 확인) | 풀스택 | 단위: P-17. 모의: SCN-JOB-07·13·14 |
| CONN-2 판매처 연결 화면 | M1 | SCR-03(토스 카드만), BEH-CONNECT, `createConnection`·`testConnection`·`getConnection`·`listConnections`·`getConnectionCapabilities`·`updateConnectionMethods`·`disconnectConnection`, `sales_sources`·`channel_connections`·`connection_operations`·`credential_secrets`(로컬 비밀 대체)·`execution_scopes`. 시험 호출 성공 뒤에만 저장 | CONN-1, F-3, F-4a, **G09-C**(Connection.loginState/failureCode 저장). 화면은 2-1 | 풀스택 · DB 설계(G09-C) | SCN-CON-01·02·05·06. 실패한 키 저장 0. 흐름 01(01.1~) 화면 대조 |
| CONN-3 만료·재인증 | M3 | TRN-CON-05~09, 만료 14일 전 예외, 재인증 뒤 조회 창 이어받기 | CONN-2, EXC-1, NOT-1. 화면은 2-1 | 풀스택 | SCN-CON-03·04, SCN-JOB-09 |

### 4-3. 주문 수집 (COL)

| PR | 마일스톤 | 범위 | 선행 | 담당 | 완료 기준 |
|---|---|---|---|---|---|
| COL-1 `order.collect` | M1 | BEH-JOB·BEH-ORDER 수집 부분, `collectConnection`("지금 수집")·예약 발생분 T−45분 수집, 조회 창(마지막 성공−10분 겹침, 31일 분할), `orders`·`order_items`·`order_recipients`(암호화)·`collection_checkpoints`, 원 상태 대응·모르는 값 정지, 처음 본 옵션은 `sales_listings` "발견됨" | F-2, CONN-2, **G09-B**(예약 기본 시각·선택 수집의 전역 원본), **G09-H**, R5(실데이터 조건) | 풀스택 · DB 설계(G09-B) | SCN-JOB-01(같은 주문 두 번 생성 0), SCN-JOB-15(건너뛴 구간을 다음 수집이 이어받음). 실호출: 오너 PC에서 최근 31일 읽기 1회 |
| COL-2 통합 주문함·주문 상세 | M1 | SCR-02 읽기, `listOrders`·`getOrder`·`listDeliveryCompanies`·`listActivities`(수집 기록) | COL-1, F-3, **G09-J**(Activity 투영 — 없으면 활동 칸은 다음 PR로 미룸). 화면은 2-1 | 풀스택 | 줄이 상품 이름(옵션)으로 시작(P3), 미연결은 "연결 필요"(P7), 수집 멈춤은 마지막 확인 시각(P6). SCN-JOB-01 화면 관찰 |

### 4-4. 상품·상품 연결 (MAP)

| PR | 마일스톤 | 범위 | 선행 | 담당 | 완료 기준 |
|---|---|---|---|---|---|
| MAP-1 상품·판매 옵션 | M1 | BEH-PRODUCT 탐색 전이, SCR-13 기본(상품 목록→상품→판매 옵션→판매처별 판매), `createProduct`·`createSalesOption`·`getProduct`·`getSalesOption`·`listProducts`·`listProductOptions`, `products`·`sale_options`·`skus`·`option_components` | F-3, **G09-A**(Product/SalesOption 합성 revision·If-Match). 화면은 2-1 | 풀스택 · DB 설계(G09-A) | SCN-PRD-01·02·12. 금액 칸은 MAP-3 전까지 "정보 없음"(P6) |
| MAP-2 상품 연결·발주 준비 | M1 | BEH-MAP, SCR-05, `refreshProductList`(`product.list` Job)·`listListings`·`createListing`·`updateMapping`·`unlinkMapping`·`rejectMappingSuggestion`·`savePreparationRows`, `sales_listings`·`mapping_rules`·`mapping_proposals`·`image_assets`. 자동 적용은 완전 일치만(BR-007), 유사 후보는 제안만(규칙 단계 0~3). `product.list` 수집이 맡는 두 가지(R222): ① 토스 판매 상태값의 뜻을 실제 응답으로 확인해 "확인된 판매중지" 목록을 채운다. 확인 전에는 모르는 값을 판매 중으로 본다(SCR-05) ② `sales_listings.missing_since`는 전체 목록을 끝까지 읽은 수집에서 보이지 않을 때만 채우고, 다시 보이면 비운다 | MAP-1, COL-1, CONN-0의 P-07·P-08 결과. P-14는 비차단(옵션 ID는 보조 값). 화면은 2-1 | 풀스택 | SCN-MAP-01·02·03·04·05, SCN-ORD-02, SCN-PRD-05. 판매 상태값의 뜻을 확인한 실제 응답 기록. 일부만 읽은 수집에서 `missing_since`를 채운 줄 0, 다시 보인 줄은 비워짐 |
| MAP-3 판매 금액·공급가 | M3 | BR-018 읽기 모델, `getDashboard` 판매 현황, `updateSupplyCost`, `option_cost_versions` | MAP-2, CLM-1, **KG-06(P-02 가격 칸 뜻)**, **GAP-12(공급가 비우기)** → T277-18. 화면은 2-1 | 풀스택 · DB 설계(GAP-12) | SCN-PRD-03·04·07·09·10·11 (사례 173,100원·74,100원 재현) |

### 4-5. 발주 차수 (PO)

| PR | 마일스톤 | 범위 | 선행 | 담당 | 완료 기준 |
|---|---|---|---|---|---|
| PO-1 공급처·발주 스케줄 | M1 | SCR-04 공급처·일정 부분, `createSupplier`·`updateSupplier`·`listSuppliers`·`getScheduleSettings`·`updateScheduleSettings`·`updateProductFulfillment`·`updateOptionFulfillment`, `suppliers`·`product_schedules`·`schedule_slots`·`schedule_occurrences`. 준비 상태(공급처·스케줄 NULL=준비 미완료, 세트 공급처 갈림은 "공급처를 하나로 정하기") | MAP-1, **G09-B**, **G09-C**(Supplier 연락처·확인 기한), G09-A(ScheduleSettings revision). 화면은 2-1 | 풀스택 · DB 설계 | 브라우저 업무 창 경고는 1단계 대상 없음(DEC-044·045). 흐름 01 "상품 발주 준비·공급처 추가" 대조. **사업자명:** 외부 발주가 꺼짐에서 켜짐으로 바뀌는 모든 저장(상품·옵션의 공급처와 스케줄, 공급처 종류, 상품 준비 저장)을 사업자명이 없으면 막음([DB §20.5](../contracts/DB.md), R225). **발주 시각과 쉬는 날(BR-025):** 아래 표 |
| PO-2 차수 생성·미리보기 | **M1 끝** | BEH-PO 차수열림→검토대기까지, `prepareBatches`·`listBatches`·`getBatch`·`getBatchPreview`·`cancelBatch`, `purchase_orders`·`po_lines`·`po_assignments`·`po_exclusions`, 미리보기 파일(`file_assets`). 차수 = 같은 공급처×같은 예정 시각(BR-008) | PO-1, MAP-2, COL-1, **G09-A**(BatchLine), **G09-E**(미리보기 파일 표시명), **G09-H**(Batch.previewFileId). 화면은 2-1 | 풀스택 · DB 설계(G09-E) | SCN-PO-01(부분: 미리보기·상품별 내역·제외 사유까지), SCN-PO-06. 같은 주문 두 차수 배정 0. **거래처 상품:** 상품의 품절·재확인·해제 조건을 차수 편성 판정에 더함(4-13). 할 일을 여닫는 EXC-1이 생기기 전(M2)에는 미리보기의 제외 이유로 보임. **발주 시각과 쉬는 날(BR-025):** 아래 표 |
| PO-3 재조회·전송·발주확인 | M2 | TRN-PO-01 전송 직전 단건 재조회(BR-005), 0건 미전송, `dispatchBatch`·`dispatchBatches`·`decidePreflightFailure`, 토스 `order.ack`(P-09). 자체 출고 차수는 발주 시각의 재확인을 통과하면 전송하지 않고 출고할 목록으로 넘김(TRN-PO-30, TRN-ORD-37) | PO-2, CLM-1(취소 감지 공용 판정), **오너 승인: 토스 발주확인 쓰기(P-09)**, TECH_SPEC 2절 FR-005 재조회 실패 규칙, 누른 순간의 확인 계약(T277-151, 4-13), 자체 출고 전이의 저장(T277-140 완료 [#182](https://github.com/tom783/sellerOrder/pull/182), T277-159 완료 [#211](https://github.com/tom783/sellerOrder/pull/211)), 직접 전달 저장(T277-157). 화면은 2-1 | 풀스택 | SCN-ORD-03·04, SCN-PO-02·05·19·20·21, SCN-CAN-01. SCN-PO-19에서 보낼 발주 등의 수에 들지 않는 부분은 T277-122의 조회가 맡음. 전송 두 번 눌러도 한 번(SCN-PO-01 잔여). **사업자명:** 예약 실행은 막지 않고, 이름이 없으면 이름 줄만 뺌(R225). 1단계에서는 일어나지 않는 경우의 안전장치라 "이름을 빼고 보내요" 건수는 만들지 않음(SCR-01). **거래처 상품:** 보내기 직전에 PO-2와 같은 판정을 다시 부름(4-13). **자체 출고([DB §24.4](../contracts/DB.md)의 "서버가 지킬 것"):** ① 상태(TRN-PO-30)와 `frozen_at`을 한 UPDATE로 씀 ② TRN-PO-30을 TRN-ORD-37보다 먼저 씀 ③ 발주 양식이 있는 자체 출고 공급처는 확정할 때 양식 snapshot을 둠 ④ TRN-CAN-28 전에 송장이 아직 없는지 확인함 |
| PO-4 전달: 연결 거래 게시·파일 직접 전달 | M2 | FR-006의 두 길. ① 활성 연결이면 받은 발주에 게시하고 저장되면 전달됨(TRN-PO-06). ② 미가입·플랫폼 공급처는 `downloadBasicOrderFile` → 판매자가 직접 전달 → `markBatchDelivered`(manual_file, TRN-PO-17). 파일은 공급처 양식이 있으면 그 양식, 없으면 기본 열(BR-019). 재전송 `retryBatchDelivery`, "발주 파일 전달 필요" 예외. 발주 시각 전에 파일을 받으면 차수를 닫음. 받은 파일의 주문이 전달함 전에 취소되면 이미 전했는지 묻고, 그 답을 받는 서버와 화면(TRN-PO-33·34, TRN-CAN-31)도 여기서 맡음. 카카오톡 공유(`prepareBatchShare`·`confirmKakaoRoom`·`receiveKakaoShareCallback`)와 `portal_grants`는 쓰지 않음(DEC-041) | PO-3, 연결 쪽(①): POR-1, SPL-2(모든 줄이 `연결됨` 공급 상품 연결이어야 게시됨, DB §19). 파일 쪽(②): 공급처 양식이 있으면 FRM-2. 기본 열 파일은 FRM-2를 기다리지 않는다. 파일 받기와 전달함의 계약은 T277-129(완료 [#181](https://github.com/tom783/sellerOrder/pull/181)), 저장은 T277-157, 지난 화면의 요청을 거부하는 기준은 T277-151(4-13). 화면은 2-1 | 풀스택 · DB 설계(거래 연결 migration) | SCN-PO-01·02·03·08(게시), SCN-PO-17·18·22·23·24(파일), SCN-CAN-21·22·23(물음에 답하는 부분). 내려받기만으로 전달됨 0, 연결 회수 뒤 게시 0, 같은 차수 두 번 발주 0. **사업자명:** 파일에 판매자 사업자명이 들어갈 때만, 이름이 없으면 내려받기 전에 막음. 공급처 양식의 "보내는 사람" 고정값은 사업자명이 아니므로 막지 않음(R225) |
| ~~PO-5 카톡 엑셀 공급처~~ | **1단계 제외** | 카카오톡 공유가 1단계에 없음(DEC-041이 DEC-029를 1단계에서 뺌). 공급처 양식 채움은 PO-4가 맡음 | — | — | SCN-PO-09·15·16은 시험하지 않음 |
| ~~PO-6 공급사 플랫폼 업로드~~ | **1단계 제외** | 플랫폼 자동 업로드와 송장 자동 내려받기가 1단계에 없음(DEC-044). `supplier.upload`·`supplier.tracking`, `configureSupplierPlatform`·`openSupplierPlatformLogin`·`getSupplierPlatformConnection`은 계약만 남기고 구현하지 않음. 전달은 PO-4 ②, 송장은 POR-2 | — | — | SCN-PO-04·07은 시험하지 않음 |

메일·문자·알림톡 채널은 1단계에 없다(DEC-017·041). SCN-PO-03은 이제 메일이 아니라 게시 실패 뒤 다시 보내는 사례라 PO-4에서 시험한다.

**공급처 발주 시각과 쉬는 날([BR-025](../SERVICE_SPEC.md#BR-025), DEC-047·049).** 저장 계약과 나눈 몫은 [DB §27](../contracts/DB.md)(§27.11)이 원본이다. 진행 상태는 원장이 원본이다.

| 일 | 원장 작업 | 먼저 있어야 하는 것 | 담당 |
|---|---|---|---|
| 저장 계약 | T277-178 | 완료 [#220](https://github.com/tom783/sellerOrder/pull/220) | DB 설계 |
| 읽기, 저장 전 미리보기, 저장의 API 계약 | T277-179 | T277-178(완료) | 풀스택 |
| 다음 발주 시각을 계산하는 함수 한 벌 | T277-183 | 없음 | 풀스택 |
| migration | T277-184 | T277-178·159(완료), T277-157, T277-176 | DB 설계 |
| 저장, 저장 전 미리보기, 발주서 옮기기 서버 | T277-196 | T277-179, T277-183, T277-184 | 풀스택 |
| 09:00에 주문을 모으는 서버 | T277-197 | T277-183, T277-184 | 풀스택 |
| 공급처 확인 기한에 다음 발주 시각을 적는 서버 함수 | T277-198 | T277-157, T277-183, T277-184 | 풀스택 |
| 발송 기한을 넘기는 발주의 할 일을 만들고 닫는 서버 | T277-199 | T277-179, T277-184 | 풀스택 |
| 연결된 공급처가 등록한 값을 판매자 쪽에 받아 쓰기. **연결 기능을 열기 전 필수** | T277-195 | T277-144, T277-178(완료), T277-184 | DB 설계 |
| 상품의 공급처를 바꿀 때 아직 보내지 않은 주문을 새 공급처로 옮기는 서버 | T277-203 | T277-179, T277-184, T277-196 | 풀스택 |

- **PO-1에 주는 영향:** 공급처마다 발주 시각과 쉬는 날을 정하고 상품은 공급처를 따르는 것이 기본이다. 연결된 공급처가 등록한 값은 보기만 한다. 저장과 미리보기는 T277-196을 쓴다.
- **PO-2에 주는 영향:** 차수의 예정 시각은 공급처의 발주 시각과 쉬는 날까지 넣어 T277-183의 함수로 계산한다. 일정이나 공급처를 바꾸면 아직 보내지 않은 주문이 다른 차수로 옮겨진다(TRN-PO-41·42, T277-196·203).

### 4-6. 거래 연결·받은 발주 (POR)

별도 공급사 포털은 만들지 않는다(DEC-043). 모듈 ID는 이력을 잇기 위해 그대로 두고 내용만 거래 연결 계약([API 거래 계약](../contracts/API.md), [DB §19](../contracts/DB.md))으로 바꿨다. 포털 operation(`requestPortalChallenge`·`getPortalBatch`·`submitPortalReply` 등)과 링크·휴대폰 본인 확인은 1단계에 쓰지 않는다.

| PR | 마일스톤 | 범위 | 선행 | 담당 | 완료 기준 |
|---|---|---|---|---|---|
| POR-1 거래 연결·받은 발주 | M2 | SCR-07과 거래처 관리. 초대·수락·회수 `createTradeInvitation`·`acceptTradeInvitation`·`revokeTradeInvitation`·`listTradeConnections`·`getTradeConnection`·`revokeTradeConnection`, 받은 발주 `listTradeOrders`·`getTradeOrder`·`confirmTradeOrder`·`getTradeReceipt`. 읽을 때마다 활성 연결·게시 귀속·가림 검사(R172) | PO-2, DB §19 거래 연결 migration(T277-144, 4-12 순서 5), 받은 발주 부분은 SPL-1(받은 발주 줄이 공급 상품 연결을 참조함), API 거래 초안의 구현 승인, 초대 규칙은 [BR-024](../SERVICE_SPEC.md#BR-024)·[BEH-LINK](../SERVICE_SPEC.md#beh-link-거래-연결)로 정해짐, 초대 거절과 품절·출고 불가 회신의 API 계약(T277-137 완료 [#183](https://github.com/tom783/sellerOrder/pull/183)). **연결 기능을 열기 전에 T277-195**(4-5). 화면은 2-1 | 풀스택 · DB 설계(거래 연결 migration) | 시험 사업자 두 곳으로 확인. SCN-LINK-01~10, SCN-PO-01(받은 발주 확인), SCN-ORD-07·08(품절 회신). 다른 연결·연결 전 과거 수취인·회수된 연결 열람 0. **사업자명:** 두 쪽 가운데 이름이 없는 쪽의 초대·수락을 막음. 받은 초대를 열어 보는 것은 막지 않음(R225, 막는 DB 함수는 T277-144) |
| POR-2 송장 입력·검증 | M2 | 거래 상대: `submitTradeTracking`(건별)·`createTradeTrackingImport`·`getTradeTrackingImport`·`correctTradeTrackingRow`·`commitTradeTrackingImport`(엑셀)·`uploadTradeFile`. 판매자(미가입·플랫폼 공급처): `recordTracking`(건별)·`createImport`(kind=tracking) 묶음(엑셀, DEC-044). `shipments`·`tracking_reservations`, BR-010 같은 송장번호 멈춤 | POR-1(거래 상대 쪽만. 판매자 쪽은 먼저 열 수 있음), **G09-E**(파일 검사 결과), **G09-F**(import 행 저장·재생). 화면은 2-1 | 풀스택 · DB 설계(G09-F) | SCN-ORD-02(공급사 확인 없이 송장 파일만 온 경우), SCN-ORD-09. 플랫폼에서 받은 송장 엑셀을 판매자가 올려 검증까지 가는 시험. 자체 출고 주문에 판매자가 송장을 넣으면 할 일이 닫히는 부분(SCN-ORD-20, EXC-1이 붙은 뒤 확인) |
| POR-3 토스 송장 반영 | M2 | `shipment.write`·`shipment.update`, 반영 직전 재조회·반영 뒤 재조회, 결과확인필요 경로, `reconcileJob`·`requestShipmentSync`, `job_write_permits` | POR-2, PO-3(발주확인 선행), **오너 승인: 토스 송장 쓰기(P-10)**. 화면은 2-1 | 풀스택 | SCN-JOB-04·05·06, SCN-ORD-01·06·10·11·14 |
| POR-4 거래 상대의 취소·반품 회신 | M3 | 회수 링크 대신 받은 발주 화면에서 회신(DEC-043). `listTradeClaims`·`getTradeClaim`·`replyTradeClaim`, 클레임 첨부. 회수 안내에 수취인 정보 없음. `createReturnPortalLink`·`getPortalReturn`·`submitPortalReturnReply`는 쓰지 않음 | POR-1, CLM-1, G09-D, 출고 중지·검수 회신의 API 계약(T277-137 완료 [#183](https://github.com/tom783/sellerOrder/pull/183), T277-167 완료 [#226](https://github.com/tom783/sellerOrder/pull/226)). 화면은 2-1 | 풀스택 · DB 설계(G09-D) | SCN-RET-01(공급사 회신 부분)·07, SCN-CAN-03·04(출고 중지 회신 부분) |

**해소된 선행(POR-1):** 포털 휴대폰 본인 확인 수단(API-KG-01·KG-09)은 더 필요하지 않다. 거래 상대는 판매자와 같은 계정으로 로그인하고, 초대(일회용 토큰+확인 코드)를 대표가 수락한다(DEC-043, R172).

**거래 회신의 저장과 서버**(POR-1의 품절 회신, POR-2의 거래 상대 송장, POR-4가 함께 쓴다)

| 일 | 원장 작업 | 먼저 있어야 하는 것 | 담당 |
|---|---|---|---|
| 저장(공급 상품 연결 저장 SPL-1과 같은 작업) | T277-155 | T277-144, T277-171, T277-200 | DB 설계 |
| 파일 검사 목록 v2(사진 화소 초과)와 JPEG 미리보기의 저장·파기. 두 작업은 한 PR이다 | T277-200, T277-201 | T277-167(완료 [#226](https://github.com/tom783/sellerOrder/pull/226)), T277-191(완료 [#222](https://github.com/tom783/sellerOrder/pull/222)) | DB 설계 · 풀스택 |
| 서버(줄·발주·클레임 회신, 송장, 사진 올리기) | T277-202 | T277-167(완료), T277-144, T277-155, T277-200, T277-201 | 풀스택 |

### 4-7. 클레임 (CLM)

| PR | 마일스톤 | 범위 | 선행 | 담당 | 완료 기준 |
|---|---|---|---|---|---|
| CLM-1 클레임 읽기·취소 감지 | M2 | `claim.read` Job(15분 하한), 주문 상태 `CANCELED_PAYMENT`·`canceledAt`로 감지(BR-004), SCR-08 조회, `listClaims`·`getClaim`·`syncClaim`·`syncOrder`(지금 확인, API.md §21), `claims` | COL-1, **G09-D**(Claim snapshot·reason·occurredAt 출처). 화면은 2-1 | 풀스택 · DB 설계(G09-D) | SCN-CAN-01·02·07·08·10, SCN-JOB-16(클레임 확인의 처리 기한이 지나면 건너뜀, 연달아 2번이면 "수집 지연"), SCN-CAN-21·22·23의 감지 부분. 받은 발주 파일에 든 주문은 취소가 감지돼도 판매자가 답할 때까지 발주보류로 바꾸지 않음(TRN-ORD-05, TRN-CAN-31) |
| CLM-2 발주 뒤 취소·출고 중지 | M3 | 연결된 상대는 받은 발주 화면에서 출고 중지 회신(`replyTradeClaim`). 미가입 공급처는 복사할 문구와 연락처를 보고 판매자가 직접 전한 뒤 "전달함", 답은 `recordClaimSupplierFact`·`recordSupplierFact`로 기록. Mac 공유 창은 쓰지 않음(DEC-041). 옛 `prepareClaimMessage`·`markClaimMessageSent`는 openapi 경로에서 이미 빠져 쓰지 않음. 자체 출고 주문은 판매자에게 보냈는지 바로 묻고, 고객이 철회하면 출고할 목록으로 되돌림(TRN-CAN-28~30, TRN-ORD-38·39) | CLM-1, POR-4(연결 쪽), EXC-1, 자체 출고 쪽은 PO-3과 T277-140(완료 [#182](https://github.com/tom783/sellerOrder/pull/182)), TRN-CAN-29를 받을 operation(T277-146), "전달함" 표시 operation(TRN-CAN-24·RET-18, T277-129 완료 [#181](https://github.com/tom783/sellerOrder/pull/181)). 화면은 2-1 | 풀스택 | SCN-CAN-03~06·09·11~20, SCN-ORD-05·12·13·14·21 |
| CLM-3 반품·교환 | M3 | BEH-RETURN, `recordReturnHandling`, 교환 재발송 발주(BR-008) | CLM-1, POR-4, **KG-20**(토스 교환 원 주문 연결), P-13. 화면은 2-1 | 풀스택 | SCN-RET-01~08 |

### 4-8. 예외함·홈 (EXC)

| PR | 마일스톤 | 범위 | 선행 | 담당 | 완료 기준 |
|---|---|---|---|---|---|
| HOME-0 홈 1차 | M1 | SCR-01 중 판매처 상태 띠·"발주 준비" 카드·"발주 요약" 카드만(`getDashboard` 일부). 아직 없는 종류별 칸은 그리지 않는다("할 일 없음"으로 보이면 P6 위반) | F-3, CONN-2, PO-2, 발주 요약의 조회(T277-122 완료 [#213](https://github.com/tom783/sellerOrder/pull/213), 4-13). 화면은 2-1 | 풀스택 | 로그인 뒤 홈 진입, 카드에서 SCR-05·SCR-06으로 이동 |
| EXC-1 예외 축 | M3 | BEH-EXC, `listExceptions`·`getException`·`beginException`·`deferException`·`revalidateException`·`getManualAction`, `exceptions`·`exception_targets`, 같은 원인 묶음·긴급 격상 시각(DEC-017)·해결은 재검증 통과 시만. 자체 출고의 할 일 "직접 출고 · 송장 입력 필요"를 열고 닫음. 거래처 상품의 품절·재확인·해제 할 일도 여기서 여닫음(4-13) | F-2, CLM-1, **G09-J**(ManualAction 원본), 자체 출고 할 일은 계약 T277-146과 PO-3. 화면은 2-1 | 풀스택 · DB 설계(G09-J) | SCN-EXC-01~06. SCN-ORD-20은 POR-2의 송장 입력이 붙은 뒤 확인 |
| EXC-2 홈 "지금 할 일" | M3 | [SCR-01](../SERVICE_SPEC.md#scr-01-홈지금-할-일판매-현황)의 큰 숫자 네 칸(전체 할 일·먼저 확인할 일·보낼 발주·남은 할 일), 할 일 묶음 목록, 확인하지 못했을 때의 표시, 상품별 판매 현황 | EXC-1, MAP-3, 홈 서버(T277-122 완료 [#213](https://github.com/tom783/sellerOrder/pull/213), T277-132, 4-13). 화면은 2-1 | 풀스택 · 디자인 총괄(흐름 04 사후 검수) | SCN-PRD-08, SCN-EXC-08, 흐름 04 대조 |

### 4-9. 실행기 (RUN)

**RUN-1~4는 모두 1단계에서 뺐고 다음 버전에서 만든다**(DEC-045, 2-2). 아래 범위와 선행은 다음 버전의 기준으로만 남긴다. 1단계 구현·시험의 근거로 쓰지 않는다.

| PR | 마일스톤 | 범위 | 선행 | 담당 | 완료 기준 |
|---|---|---|---|---|---|
| ~~RUN-1 기기 등록·상태~~ | **1단계 제외 · 다음 버전** | BEH-DEVICE·SCR-11, `createPairingCode`·`pairRunner`·`createRunnerChallenge`·`issueRunnerToken`·`heartbeatRunner`·`listRunners`·`revokeRunner`·`openRunnerHintChannel`, `runner_registrations`·`runner_devices`, apps/local Electron 껍데기 | F-2, **G09-L**(challenge 저장·1회 소비), **API-KG-02**(봉투 서명·pairing proof 형식), KG-15. DevOps: 로컬 서명 없는 개발 빌드 실행 경로(DEC-026 Apple 등록은 배포 전) | 풀스택 · DB 설계(G09-L) · DevOps(실행기 빌드) | 1단계에서 시험하지 않음. 다음 버전: SCN-DEV-01~07 |
| ~~RUN-2 브라우저 Job·사람 확인~~ | **1단계 제외** | 브라우저로 하는 작업이 1단계에 없음(토스는 전부 API, 플랫폼 업로드는 DEC-044로, 브라우저 방식과 사람 확인은 DEC-045로 제외). `claimJob`·`startJobWrite`·`requestHumanCheck` 등과 업무 시간 판정·속도 예산은 계약만 남기고 구현하지 않음 | — | — | TECH_SPEC A12, SCN-JOB-02·03·10~12와 SCN-CON-07은 1단계에서 시험하지 않음(DEC-045) |
| ~~RUN-3 로컬 명령~~ | **1단계 제외** | Mac 공유 창은 카톡 엑셀용(DEC-041), 세션 점검·창 열기는 브라우저 작업용(DEC-044)이라 쓸 곳이 없음. `listRunnerCommands`·`completeRunnerCommand`는 계약만 남김 | — | — | — |
| ~~RUN-4 AI 일감~~ | **1단계 제외 · 다음 버전** | BEH-AI·SCR-12, `listAITasks`·`claimAITask`·`submitAIResult`·`reportAIFailure`·`getAIStatus`·`listAIProposals`·`acceptAIProposal`·`rejectAIProposal`, 서버는 AI 호출 0(DEC-025) | RUN-1, **G09-K**(로컬 AI 상태 보고 저장) | 풀스택 · DB 설계(G09-K) | 1단계에서 시험하지 않음. 다음 버전: SCN-AI-01~05 |

실제 공급사 플랫폼 계정을 쓰는 1단계 작업은 없다. 그래서 그 계정 사용 승인도 오너에게 묻지 않는다(DEC-044).

### 4-10. 알림 (NOT)

| PR | 마일스톤 | 범위 | 선행 | 담당 | 완료 기준 |
|---|---|---|---|---|---|
| NOT-1 웹 푸시·앱 알림 | M3 | 앱 화면 동기화 `listNotifications`·`streamNotifications`(SSE·`Last-Event-ID`)·`markNotificationRead`, OS 알림은 **웹 푸시만**(`registerDesktopSubscription`·`removeDesktopSubscription`), `notifications`·`notification_deliveries`·`desktop_push_subscriptions`. 두 길이 같은 알림 ID를 씀. 거래 상대도 판매자 대표로 같은 길을 씀. 별도 Mac 알림은 없음(DEC-017) | F-1, EXC-1, F-4a(VAPID 키 로컬 보관). 구독 등록·상태·해제 이유의 API 계약은 T277-136(4-13). 휴대폰 구독은 DB `mobile` 이관·검증 뒤 별도 API PR(TECH_SPEC 1-9). 운영 개방은 T277-121 실증과 오너 승인 뒤. 화면은 2-1 | 풀스택 · DevOps(VAPID 비밀) | 재접속 복구 중복 0, 알림 실패가 예외를 막지 않음, 알림에 수취인 정보 0. SCN-CON-03의 알림 부분 |

거래 상대에게 가는 알림도 웹 푸시뿐이라 발송 업체 연동 PR은 1단계에 없다(DEC-017). 푸시 성공은 발주 "전달됨"의 조건이 아니다.

### 4-11. 직접 접수 (INT) — 카드 목록 밖이지만 1단계 범위

| PR | 마일스톤 | 범위 | 선행 | 담당 | 완료 기준 |
|---|---|---|---|---|---|
| INT-1 직접 입력·주문 추가 | M5 | SCR-10·SCR-13 "주문 추가", `createIntake`·`updateIntake`·`confirmIntake`·`confirmIntakePayment`·`discardIntake`·`listIntakes`·`getIntake` | MAP-1, PO-2, **G09-G**(접수 행·헤더 저장). 화면은 2-1 | 풀스택 · DB 설계(G09-G) | SCN-INT-06·08·09·10, SCN-PRD-04 |
| INT-2 엑셀 가져오기 | M5 | `createImport`·`correctImportRow`·`commitImport`·`getImport`·`getImportTemplate`·`uploadFile` | INT-1, **G09-E·F**. 화면은 2-1 | 풀스택 | SCN-INT-07 |
| INT-3 대화 붙여넣기 | M5 | 규칙 해석 → 못 푼 칸은 빈 칸으로 강조해 판매자가 채움(BEH-INTAKE, DEC-045), 중복 의심. AI 일감은 다음 버전 | INT-1. 화면은 2-1 | 풀스택 | SCN-INT-02·03·04·05 |
| INT-4 구매자 주문서 링크 | 배포 뒤 | `createOrderForm`·`getPublicOrderForm`·`submitPublicOrderForm` | **GAP-10**(선택 목록 DTO) → T277-18, GAP-02 form 기본 만료 | 풀스택 | SCN-INT-01. 로컬 기간엔 버튼 숨김 또는 "배포 뒤 열려요"(0절 [제안]) |

### 4-12. 발주 양식·재고·공급 상품 연결·자동 전환·송금 (FRM, INV, SPL, AUT, REM)

이 계획을 처음 쓴 뒤 1단계에 들어온 다섯 범위다. T277-138이 모듈을 배정했다. 어느 모듈도 Mac 실행기나 AI를 선행으로 두지 않는다(둘 다 다음 버전, DEC-045). 규칙으로 못 푼 칸은 판매자가 직접 채운다.

**끝난 것과 남은 것** (main `b767298`의 파일로 확인. FRM-1 서버와 T277-143만 T277-154가 더함). FRM-1 서버를 빼면 서버 코드와 화면은 없다. API 계약의 생성 타입과 계약 시험은 있다.

| 범위 | 기획 | DB 계약 | migration | API 계약 | 남은 것 |
|---|---|---|---|---|---|
| 발주 양식 등록·칸 연결(BEH-FORM, BR-019) | 끝: [#44](https://github.com/tom783/sellerOrder/pull/44)·[#49](https://github.com/tom783/sellerOrder/pull/49)·[#68](https://github.com/tom783/sellerOrder/pull/68)·[#75](https://github.com/tom783/sellerOrder/pull/75)·[#92](https://github.com/tom783/sellerOrder/pull/92) | 끝: DB §16, [#64](https://github.com/tom783/sellerOrder/pull/64) | 끝: `20261214160000_supplier_templates.sql`, [#64](https://github.com/tom783/sellerOrder/pull/64) | 끝: operation 6개, [#63](https://github.com/tom783/sellerOrder/pull/63) | 파일 채움, 화면. FRM-1 서버는 완료(T277-141, [#175](https://github.com/tom783/sellerOrder/pull/175)·[#176](https://github.com/tom783/sellerOrder/pull/176)) |
| 기초 수불·재고(BR-020) | 끝: [#116](https://github.com/tom783/sellerOrder/pull/116)·[#117](https://github.com/tom783/sellerOrder/pull/117)·[#120](https://github.com/tom783/sellerOrder/pull/120), [BEH-STOCK](../SERVICE_SPEC.md#beh-stock-내-재고)와 SCN-STOCK-01~11은 [#171](https://github.com/tom783/sellerOrder/pull/171) | 끝: §19.16~19.23·19.25·19.26, [#118](https://github.com/tom783/sellerOrder/pull/118). §19.21과 §19.26.1의 어긋남은 고침(T277-143, [#179](https://github.com/tom783/sellerOrder/pull/179)) | 없음(T277-126 보류) | 초안 8개, [#119](https://github.com/tom783/sellerOrder/pull/119). 저장 계약 수렴 전 구현 승인 없음. 보충 발주 기록은 T277-153 | migration, API 구현 승인, 서버, 화면 |
| 공급 상품 연결·재고 상태 공유(BR-021) | 끝: [#116](https://github.com/tom783/sellerOrder/pull/116)·[#117](https://github.com/tom783/sellerOrder/pull/117)·[#120](https://github.com/tom783/sellerOrder/pull/120), [BEH-SUPPLY](../SERVICE_SPEC.md#beh-supply-공급-상품-연결)와 SCN-SUPPLY-01~12는 [#171](https://github.com/tom783/sellerOrder/pull/171) | 끝: §19.7·19.25.7·19.26, [#118](https://github.com/tom783/sellerOrder/pull/118) | 없음(T277-155 보류) | 초안 5개, [#119](https://github.com/tom783/sellerOrder/pull/119). 요청·거절·공급가·배수·품절 표시는 T277-153 | 거래 연결 저장(T277-144), migration, API 구현 승인, 서버, 화면 |
| 자동 발주 전환(BR-022) | 끝: [#112](https://github.com/tom783/sellerOrder/pull/112)·[#123](https://github.com/tom783/sellerOrder/pull/123)·[#125](https://github.com/tom783/sellerOrder/pull/125)·[#126](https://github.com/tom783/sellerOrder/pull/126)·[#127](https://github.com/tom783/sellerOrder/pull/127) | 끝: §19.11·19.27.1~19.27.3, [#124](https://github.com/tom783/sellerOrder/pull/124) | 없음(T277-115 보류) | 초안: `updateSupplier`의 모드와 이력 조회, [#122](https://github.com/tom783/sellerOrder/pull/122) | migration, API 구현 승인, 서버, 화면 |
| 공급대금 송금(BR-023) | 끝: [#112](https://github.com/tom783/sellerOrder/pull/112)·[#123](https://github.com/tom783/sellerOrder/pull/123)·[#125](https://github.com/tom783/sellerOrder/pull/125)·[#126](https://github.com/tom783/sellerOrder/pull/126)·[#127](https://github.com/tom783/sellerOrder/pull/127) | 끝: §19.12·19.27.4~19.27.8, [#124](https://github.com/tom783/sellerOrder/pull/124) | 없음(T277-115 보류) | 초안 8개, [#122](https://github.com/tom783/sellerOrder/pull/122). 완료·취소의 오류 코드와 재시도 미정 | migration, 오류 코드 계약, 서버, 화면 |

**새로 생긴 원장 작업** (진행 상태는 원장이 원본이다)

| 일 | 원장 작업 | 이 계획의 자리 |
|---|---|---|
| 발주 차수의 전송 방식과 전달 경로를 DB가 고정 | T277-140 | 완료 [#182](https://github.com/tom783/sellerOrder/pull/182). migration 순서 1 |
| FRM-1 발주 양식 등록 서버 | T277-141 | 완료 [#175](https://github.com/tom783/sellerOrder/pull/175)·[#176](https://github.com/tom783/sellerOrder/pull/176). 모듈 FRM-1 |
| G09-E 파일 검사 결과 저장(T277-17에서 떼어 냄) | T277-142 | 완료 [#186](https://github.com/tom783/sellerOrder/pull/186). migration 순서 2 |
| 재고 계약 어긋남(DB §19.21·§19.26.1)과 보충 발주 기록의 저장 계약 | T277-143 | 완료 [#179](https://github.com/tom783/sellerOrder/pull/179). 모듈 INV-1 ①, migration 순서 3의 선행 |
| 거래 연결 저장(DB §19) | T277-144 | migration 순서 5. 사업자명이 없으면 초대와 수락을 DB 함수가 막는다(R225) |
| 홈 발주 목록의 전달 경로를 스냅샷 열에서 읽기 | T277-145 | 완료 [#213](https://github.com/tom783/sellerOrder/pull/213). 4-13 |
| 판매자 자체 출고의 할 일 "직접 출고 · 송장 입력 필요" 계약. 취소 물음에 답하는 TRN-CAN-29의 operation도 맡음 | T277-146 | 4-13. T277-129와 T277-140 뒤 |
| 누른 순간의 확인 계약 | T277-151 | 4-13. T277-122 뒤. 서버 구현은 PO-3 |
| 보충 발주 기록과 공급 상품 요청·거절·공급가·배수·품절 표시의 API 계약. "나가지 않았어요"의 operation도 맡음 | T277-153 | 4-13. T277-143과 T277-151 뒤. INV-2, INV-3 취소 복원, SPL-2의 선행 |
| 공급 상품 연결 저장과 거래 회신의 저장 | T277-155 | migration 순서 6. 모듈 SPL-1 |

SPL-2·3, INV-2·3, FRM-2, AUT-2·3, REM-2·3에는 아직 원장 작업이 없다.

**모듈**

| PR | 마일스톤 | 범위 | 선행 | 담당 | 완료 기준 |
|---|---|---|---|---|---|
| FRM-1 발주 양식 등록 | M2 · 서버는 **완료** | 서버는 T277-141([#175](https://github.com/tom783/sellerOrder/pull/175)·[#176](https://github.com/tom783/sellerOrder/pull/176)). `getSupplierTemplate`·`saveSupplierTemplate`·`inspectSupplierTemplate`·`previewSupplierTemplate`·`getSupplierItemName`·`saveSupplierItemName`, `supplier_template_versions`·`sale_option_supplier_items`. PR 단위: ① 양식 검사·저장·조회·미리보기 ② 공급처 품목명 ③ 화면(SCR-04 칸 연결) | F-1(병합됨), DB §16(병합됨). 공급처와 옵션은 시험 자료로 만든다. 화면은 PO-1과 2-1 | 풀스택 | SCN-FORM-01~05의 서버 부분. SCN-FORM-06·07은 저장 0. 양식 검사는 머리글 다음 줄 하나를 본문 서식의 표본으로 쓰고, 시트는 끝까지 스트리밍으로 지나가되 그 아래 칸은 해석하거나 쌓지 않음(R224). 화면까지 붙은 뒤 전체 확인 |
| FRM-2 양식대로 파일 채움 | M2 | 저장된 양식으로 발주 파일 생성, 필수 칸이 빈 줄 제외, 생성 때 쓴 양식과 줄 값 고정. `batch_template_snapshots`·`batch_template_line_snapshots`·`po_exclusion_template_columns`. PR 단위: ① 파일 생성·제외·고정 ② 제외 줄 화면 | FRM-1, PO-2, **G09-E**(T277-142 완료 [#186](https://github.com/tom783/sellerOrder/pull/186)). 새 제외 사유는 읽는 쪽이 모두 바뀐 뒤 발행. 화면은 2-1 | 풀스택 | SCN-PO-05·17·18의 파일 부분. 필수 칸이 빈 채 나간 줄 0 |
| INV-1 재고 저장 | M2 | T277-126. `inventory_*` 표·함수와 재고 예외 원인. PR 단위: ① DB §19.21·§19.26.1 어긋남 수정과 보충 발주 기록의 저장 계약(문서, T277-143 완료 [#179](https://github.com/tom783/sellerOrder/pull/179)) ② migration | ①은 T277-125. ②는 ①과 아래 migration 순서 3 | DB 설계 | SCN-STOCK-08(동시 출고, 저장 결과로 확인). 기술 시험: 현재고 = 원장 합, 동시 조정, 다른 tenant 접근 0(격리 PG17) |
| INV-2 재고 조회·입고·조정 | M2 | `getOptionInventory`·`listOptionInventoryLedger`·`updateInventorySettings`·`activateOptionInventory`·`deactivateOptionInventory`·`recordInventoryReceipt`·`adjustOptionInventory`, 보충 발주 기록(T277-153), 품절·안전재고 예외. PR 단위: ① 조회 ② 설정·켜기·끄기 ③ 입고·조정 ④ 화면 | INV-1, API 초안의 구현 승인, T277-153. 화면은 MAP-1과 2-1 | 풀스택 | SCN-STOCK-02·04·05·09·10·11(화면 부분은 2-1 뒤). 기술 시험: 같은 요청 재생, 재고 관리를 끈 옵션의 알림 0, 모르는 재고를 0으로 보이지 않음 |
| INV-3 출고 차감·반품 복원 | M2(차감) · M3(복원) | 출고 확정 때 차감(직배송은 공급 판매자만), `confirmInventoryReturnRestoration`. PR 단위: ① 차감 ② 반품 복원 ③ 화면 | INV-2. 차감은 POR-3, 복원은 CLM-3. 취소 복원은 직접 출고는 T277-126, 직배송은 T277-155 뒤에 엶(T277-114를 기다리지 않음). 누를 주문이 생기려면 `cancel_confirmed_at`을 적는 CLM-1(T277-218)과 `dispatched_confirmed_at`을 적는 POR-3(T277-219)도 있어야 함. "나가지 않았어요"의 operation은 T277-153이 맡음. 화면은 2-1 | 풀스택 | SCN-STOCK-01·03(차감), 06(반품 복원, M3), 07(취소 복원). 화면 부분은 2-1 뒤. 기술 시험: 같은 출고 두 번 차감 0, 직배송에서 발주 판매자 차감 0, 같은 출고 두 번 복원 0 |
| SPL-1 공급 상품 연결 저장 | M2 | T277-155. `trade_product_*`, 합의 공급가, 받은 발주 줄, 전파 기록. PR 단위: migration 하나(거래 연결 저장과 나누는 경계는 DB 설계가 정함) | INV-1, 거래 연결 저장(T277-144), T277-171, T277-200 | DB 설계 | 맡는 SCN 없음(사례는 SPL-2·3에서 확인). 기술 시험: 회수된 연결과 다른 연결의 접근 0(격리 PG17) |
| SPL-2 공급 상품 연결 | M2 | `listTradeSupplyProducts`·`proposeTradeSupplyProduct`·`approveTradeSupplyProduct`·`reconfirmTradeSupplyProduct`·`unlinkTradeSupplyProduct`, 요청·거절·거두기·공급가 변경·배수 변경(T277-153). 상품의 재확인·해제 상태를 저장함(4-13). PR 단위: ① 조회 ② 제안·승인·재확인·해제 ③ 화면 | SPL-1, MAP-1, POR-1의 초대·수락·끊기 부분, API 초안의 구현 승인, T277-153. 화면은 2-1 | 풀스택 | SCN-SUPPLY-01~05·07~12(화면 부분은 2-1 뒤). 01·07·09·10·12에서 발주를 올리거나 이미 올린 발주를 보는 부분과 11의 파일로 바뀌는 부분은 PO-4가 붙은 뒤 확인. 03에서 사는 쪽이 자기 옵션에 적는 공급가의 저장은 MAP-3. 11의 탈퇴로 끊기는 경우는 AUTH-2 뒤. 기술 시험: 한쪽만 승인한 연결로 게시 0, 상대의 원가·정확한 재고 수 노출 0 |
| SPL-3 재고 상태 전파 | M2 | 공급 판매자의 재고 가능 상태를 연결된 상품에 알리는 worker 일. 거래처 상품의 품절 상태를 저장함(4-13). PR 하나 | SPL-2, INV-2, F-2 | 풀스택 | SCN-SUPPLY-06(차수에서 빼는 부분은 PO-2·3, 할 일은 EXC-1, 4-13. 화면 부분은 2-1 뒤). 기술 시험: 늦게 온 옛 상태가 새 상태를 덮지 않음, 회수 뒤 전파 0 |
| AUT-1·REM-1 전환·송금 저장 | M3 | T277-115. 전환 표·근거 행, 송금 표, `po_line_cost_snapshots`, `state_events` 열. 한 migration이라 PR도 하나. 자동 전환 평가는 닫힌 채 병합 | 거래 연결 저장(T277-144. 표를 참조함). 실제 발주 전송(PO-3)보다 먼저 있으면 공급가를 모르는 줄이 줄어든다 | DB 설계 | DB §19.27.10 시험(격리 PG17) |
| AUT-2 자동 전송 판정 | M3 | `updateSupplier`의 전송 모드, `listSupplierAutoSendHistory`, 예정 시각의 자동 전송 여부 판정. PR 단위: ① 모드·이력 ② 판정 ③ 화면 | AUT-1, PO-1, PO-3, PO-4 ①, POR-1, SPL-3, EXC-1, API 초안의 구현 승인. 화면은 2-1 | 풀스택 | SCN-AUTO-01·03, SCN-PO-02. **사업자명:** 자동 전송을 막지 않고, 이름이 없으면 이름 줄만 뺌(R225) |
| AUT-3 자동 전환 개방 | M3 | 닫아 둔 평가 함수를 여는 별도 migration. PR 하나 | AUT-2 시험 통과, 개발 총괄 등급 2 검토 | DB 설계 · 풀스택(시험) | SCN-AUTO-02 |
| REM-2 송금 계좌 | M3 | `getSupplierPayoutAccount`·`saveSupplierPayoutAccount`·`revealSupplierPayoutAccount`. PR 단위: ① 서버 ② 화면 | REM-1, PO-1, **계좌번호 암호화 키와 푸는 위치**(미정), API 초안의 구현 승인. 화면은 2-1 | 풀스택 · DevOps(키) | SCN-REMIT-04. 로그·오류에 계좌번호 0 |
| REM-3 송금 집계·완료 | M3 | 발주 확정 때 공급가 고정, `getSupplierPayoutSummary`·`listSupplierPayoutCompletions`·`completeSupplierPayout`·`getSupplierPayoutCompletion`·`voidSupplierPayoutCompletion`. PR 단위: ① 완료·취소 오류 코드 계약(openapi) ② 공급가 고정 ③ 집계·조정 ④ 완료·완료 취소 ⑤ 화면 | ①은 정해진 openapi 순서 뒤. 나머지는 REM-1, PO-3, POR-3, CLM-2·3, MAP-3. 클레임 없는 취소의 조정은 T277-114까지 열지 않음. 화면은 2-1 | 풀스택 | SCN-REMIT-01~03. 공급가를 모르는 줄을 0원으로 더하지 않음 |

M3 모듈인 REM-3의 ② 공급가 고정은 PO-3의 발주 확정과 같은 transaction에 들어간다. REM-1이 PO-3보다 먼저 병합되면 PO-3 PR이 함께 넣는다.

**DB migration을 여는 순서(제안)**

한 번에 하나만 연다. 모든 migration이 `packages/db`의 `schema.sql`·`schema-security.json`·생성 타입을 함께 고치기 때문이다. 앞의 것이 기획이나 계약에 막히면 기다리지 않고 준비된 다음 것을 연다.

| 순서 | 일 | 여기 두는 이유 | 열기 전에 필요한 것 |
|---|---|---|---|
| 0 | T277-125 홈 할 일 대상([#155](https://github.com/tom783/sellerOrder/pull/155)) | T277-126이 판매 옵션 대상을 쓴다 | 완료 |
| 1 | T277-140 발주 차수의 전송 방식·전달 경로 고정, 홈 할 일의 발주서 대상, 자체 출고 전이 | 홈의 보낼 발주가 자동·검토 구분과 전달 경로로 이 값을 쓴다. T277-125의 스냅샷 표에 열을 더하므로 그 뒤다 | 완료 [#182](https://github.com/tom783/sellerOrder/pull/182) |
| 2 | G09-E 파일 검사 결과(T277-142) | M1 끝 PO-2의 선행이고 FRM-2·POR-2도 쓴다 | 완료 [#186](https://github.com/tom783/sellerOrder/pull/186) |
| 2a | T277-186 자리를 비운 동안: 마지막으로 홈을 연 때와 안내 확인 | 서버 T277-187이 쓴다 | 진행 중([#229](https://github.com/tom783/sellerOrder/pull/229)) |
| 2b | T277-157 직접 전달 발주 파일의 판, 전달함, 취소 응답 | PO-3과 PO-4가 기다린다 | T277-156(완료 [#178](https://github.com/tom783/sellerOrder/pull/178)), T277-140·142·159·178(완료) |
| 2c | T277-176 외부 발주서도 발송 확정(`frozen_at`) 없이 전송중으로 가지 못하게 막기 | 발주를 실제로 보내는 첫 서버 코드보다 반드시 먼저다 | T277-159(완료), T277-157 |
| 2d | T277-194 홈 스냅샷에서 남은 주문과 오늘 보낸 주문을 가르는 열, 끝난 발주 줄 고정 | 발주를 다시 보내는 첫 서버 코드보다 반드시 먼저다 | T277-157, T277-176 |
| 2e | T277-184 공급처 발주 시각·쉬는 날 저장과 일정 변경 취소(TRN-PO-41) | T277-196~199와 T277-203이 쓴다(4-5) | T277-178·159(완료), T277-157, T277-176. 진행 중([#255](https://github.com/tom783/sellerOrder/pull/255)) |
| 2f | T277-171 철회·품절·반송 뒤의 취소와 회수 전이 | 취소를 수집하거나 클레임을 저장하는 첫 서버 코드보다 먼저다 | T277-163(완료 [#190](https://github.com/tom783/sellerOrder/pull/190)), T277-165(완료 [#198](https://github.com/tom783/sellerOrder/pull/198)), T277-157, T277-184 |
| 3 | T277-126 재고(INV-1) | 거래 표 없이 시작할 수 있고 INV-2와 SPL-1을 푼다 | T277-143(DB §19.21·§19.26.1 수정, 보충 발주 기록의 저장, 뒤에 생기는 받은 발주 줄 참조를 언제 걸지, 완료 [#179](https://github.com/tom783/sellerOrder/pull/179))과 T277-142(완료 [#186](https://github.com/tom783/sellerOrder/pull/186)) |
| 4 | G09-D 클레임 snapshot(T277-17) | M2의 CLM-1과 PO-3을 푼다 | T277-17의 D 보류를 다시 판정 |
| 5 | 거래 연결 저장(DB §19, T277-144) | POR-1과 뒤의 6·7이 이 표를 참조한다 | T277-126, T277-157, T277-171. T277-161(완료 [#184](https://github.com/tom783/sellerOrder/pull/184)), T277-163(완료 [#190](https://github.com/tom783/sellerOrder/pull/190)), T277-165(완료 [#198](https://github.com/tom783/sellerOrder/pull/198)). 기획은 끝남([BR-024](../SERVICE_SPEC.md#BR-024), BEH-LINK, SCN-LINK-01~11, [#164](https://github.com/tom783/sellerOrder/pull/164)). DB.md §19를 먼저 고친 뒤 연다 |
| 6 | SPL-1 공급 상품 연결 저장과 거래 회신의 저장(T277-155) | 거래 연결과 재고 설정을 모두 참조하고, PO-4 ①과 받은 발주가 기다린다 | 3과 5, T277-171, T277-200 |
| 7 | T277-115 전환·송금(AUT-1·REM-1) | 거래 연결 표를 참조하므로 5보다 먼저 열 수 없다 | 5 |
| 8 | T277-131 웹 푸시 | 쓰는 곳이 M3 NOT-1이다. 거래 연결을 기다리지 않으므로 5가 막히면 앞당긴다. 계약은 [#149](https://github.com/tom783/sellerOrder/pull/149)로 병합됨 | 기획은 끝남([SCR-11의 웹 푸시](../SERVICE_SPEC.md#scr-11-연결된-기기온보딩-원칙-fr-013-회차에서-상세화), [#164](https://github.com/tom783/sellerOrder/pull/164)). DB.md §21은 같은 PR에서 먼저 고친다 |
| 9 | G09-F, G09-J, G09-G(T277-17) | POR-2, EXC-1, INT-1 착수 순서 | 해당 모듈 착수 |
| 마지막 | AUT-3 자동 전환 개방 | 시험과 등급 2 검토 뒤에만 연다 | AUT-2 |

순서는 T277-186 → 157 → 176 → 194 → 184 → 171 → 144 → 155다. T277-126은 전부터 있던 순서 3을 그대로 둔다. T277-170(교환 재발송 건의 받는 사람 정보)은 T277-171 뒤에 연다. T277-200은 준비되는 대로 열고 T277-155보다 먼저 넣는다. 표에 없던 T277-163([#190](https://github.com/tom783/sellerOrder/pull/190))과 T277-159([#211](https://github.com/tom783/sellerOrder/pull/211))의 migration도 병합됐다.

T277-95는 COL-1과 함께, T277-97은 T277-95와 T277-125 뒤에 넣는다. 정확한 시점은 COL-1을 열 때 개발 총괄이 정한다. T277-129의 저장은 T277-157이 맡는다. T277-146, T277-153은 저장을 바꿔야 할 수 있다. 바꾸기로 정해지면 이 표에 순서를 더한다(지금은 미정).

**미정과 정해진 것** (이 문서에서 정하지 않는다)

"정해짐"은 답이 기획 문서나 원장에 있다는 뜻이다. 기획 답(R207·R214)은 [#164](https://github.com/tom783/sellerOrder/pull/164)로 병합됐다. 값은 여기에 옮기지 않고 원본을 가리킨다.

| 항목 | 막는 것 | 상태 | 정하거나 반영할 곳 |
|---|---|---|---|
| 거래 연결의 BEH·SCN | 거래 연결 저장, POR-1 | 정해짐: [BEH-LINK](../SERVICE_SPEC.md#beh-link-거래-연결), SCN-LINK-01~11 | T277-144, POR-1 |
| BR-020·BR-021의 BEH·SCN | INV·SPL의 수용 시험 | 정해짐: [BEH-STOCK](../SERVICE_SPEC.md#beh-stock-내-재고), [BEH-SUPPLY](../SERVICE_SPEC.md#beh-supply-공급-상품-연결) | 배정은 위 모듈 표와 7절 |
| 초대 유효 기간·확인 코드 길이·시도 한도 | 거래 연결 저장, POR-1 | 정해짐: [BR-024](../SERVICE_SPEC.md#BR-024) | T277-144 |
| 공급가 합의 절차, 수량 배수를 누가 입력하고 바꾸는지 | SPL-1·2 | 정해짐: [BR-021](../SERVICE_SPEC.md#BR-021) | T277-144. 저장을 나누면 SPL-1 |
| 진행 중 보충 발주를 기록할 곳 | 추천 발주 수량. 없으면 "안전재고 부족"만 보인다 | 정해짐: [BR-020](../SERVICE_SPEC.md#BR-020)의 보충 발주 기록 | 저장 계약은 T277-143(완료 [#179](https://github.com/tom783/sellerOrder/pull/179)), migration은 T277-126 |
| 송금·재고 원장·전환 기록의 보존 기간 | AUT-1·REM-1, INV-1의 보관 규칙 | 정해짐: 송금 [BR-023](../SERVICE_SPEC.md#BR-023), 재고 [BR-020](../SERVICE_SPEC.md#BR-020), 전환 [BR-022](../SERVICE_SPEC.md#BR-022) | 송금·전환은 T277-115, 재고는 T277-143 |
| 발주 양식의 빈 필수 칸을 판매자가 채우는 곳 | FRM-2의 예외 처리 | 정해짐: [BR-019](../SERVICE_SPEC.md#BR-019)의 빠진 값 채우는 곳 | FRM-2(원장 작업은 아직 없음) |
| 그 값을 받는 operation과 저장(계약에서 찾지 못함) | FRM-2의 예외 처리 | 미정 | 풀스택(API) · DB 설계 |
| 세션이 만료된 뒤 남은 웹 푸시 구독의 처리 | 웹 푸시 저장, NOT-1 | 정해짐: [SCR-11의 웹 푸시](../SERVICE_SPEC.md#scr-11-연결된-기기온보딩-원칙-fr-013-회차에서-상세화) | 저장은 T277-131, API 계약은 T277-136 |
| 재고 취소 복원의 확정 사건 | INV-3 취소 복원 | 정해짐: [BR-020](../SERVICE_SPEC.md#BR-020)(실제로 내보내는 쪽이 "나가지 않았어요"를 누른 때. 직접 출고는 판매자, 직배송은 공급 판매자) | 저장 계약은 [DB §19.25.3](../contracts/DB.md)(T277-143, T277-216). 여는 때는 직접 출고는 T277-126, 직배송은 T277-155 뒤 |
| 클레임 없는 취소·환불의 확정 사건(T277-114), 거래 상대에게 물건이 돌아온 사건 | REM-3 일부 조정 | 미정 | 서비스 기획 총괄 · DB 설계 |
| 계좌번호 암호화 키와 푸는 위치 | REM-2 | 미정 | DevOps · 풀스택 |
| 기존 `send_mode='manual'`의 뜻 | T277-115의 값 제약 | 미정 | DB 설계 · 서비스 기획 총괄 |
| 전파 worker의 DB 역할과 지연·재시도 수치 | SPL-3 | 미정 | DB 설계 · 풀스택 |
| 내장 날짜 서식의 해석, 숨긴 시트의 번호 | 막는 것 없음 | 해소(R219): 시트 번호는 숨긴 시트를 뺀 표시 순서이고, 파일에 서식 글자가 없는 내장 날짜는 기본 후보로 본다 | 풀스택(T277-141). API.md와 openapi 설명을 첫 서버 PR에서 함께 고친다. 설명만 바꾸므로 openapi 순서를 기다리지 않는다 |
| 기본 열 발주 파일에 사업자명을 넣을지 | PO-4 ②의 사업자명 확인 | 미정 | PO-4를 열 때 정함(R225) |

### 4-13. 홈의 보낼 발주와 누른 순간의 확인, openapi 순서

기획 원본은 DEC-046과 [SCR-01](../SERVICE_SPEC.md#scr-01-홈지금-할-일판매-현황)의 "보낼 발주의 셈"·"확인하지 못했을 때"다([#166](https://github.com/tom783/sellerOrder/pull/166)). 발주 파일을 미리 받을 때와 받은 뒤 취소는 [#167](https://github.com/tom783/sellerOrder/pull/167)이다. 세는 법과 문구는 여기에 옮기지 않는다. 아래는 서버와 저장이고, 화면은 HOME-0·EXC-2(홈)와 PO-3·PO-4(발주)가 2-1 뒤에 붙인다.

**맡는 작업** (진행 상태는 원장이 원본이다)

| 일 | 원장 작업 | 먼저 있어야 하는 것 | 담당 |
|---|---|---|---|
| 저장: 할 일의 읽기 판정에 발주서 대상을 더함, 자체 출고의 출고·취소 전이, 전송 방식과 전달 경로 고정 | T277-140 | 완료 [#182](https://github.com/tom783/sellerOrder/pull/182) | DB 설계 |
| 요약·발주서 목록·상품 목록의 계약과 조회 | T277-122 | 완료 [#213](https://github.com/tom783/sellerOrder/pull/213) | 풀스택 |
| 할 일 줄(발주서 하나가 한 줄)과 확인 상태 | T277-132 | T277-125(완료 [#155](https://github.com/tom783/sellerOrder/pull/155)), T277-140(완료), T277-122(완료) | 풀스택 |
| 발주 목록과 버튼 건수의 전달 경로를 스냅샷 열에서 읽기 | T277-145 | 완료 [#213](https://github.com/tom783/sellerOrder/pull/213) | 풀스택 |
| 자체 출고의 할 일 "직접 출고 · 송장 입력 필요" 계약(SCN-ORD-20). TRN-CAN-29의 operation도 맡음 | T277-146 | T277-129(완료), T277-140(완료). 예외 행으로 만들지 읽기 판정으로 둘지는 DB 설계와 먼저 정함(미정) | 풀스택 |
| 누른 순간의 확인 계약(TRN-PO-31·32, SCN-PO-20·21) | T277-151 | T277-122(완료) | 풀스택 |
| 발주 시각 전에 파일 받기, 받은 파일의 주문이 취소됐을 때의 물음(TRN-PO-33·34, SCN-PO-22~24) 계약 | T277-129 | 완료 [#181](https://github.com/tom783/sellerOrder/pull/181). 저장 계약은 T277-156(완료 [#178](https://github.com/tom783/sellerOrder/pull/178)), migration은 T277-157 | 풀스택 |
| 위 계약의 서버와 화면 | PO-4(원장 작업 없음) | T277-129(완료), T277-157과 PO-4의 다른 선행 | 풀스택 |
| 받은 파일에 든 주문의 취소 감지(답하기 전에는 발주보류로 바꾸지 않음, SCN-CAN-21~23) | CLM-1(원장 작업 없음) | CLM-1의 선행 | 풀스택 |
| 누른 순간의 확인 서버 구현 | PO-3(원장 작업 없음) | T277-151과 PO-3의 다른 선행 | 풀스택 |
| 자리를 비운 동안: 마지막으로 홈을 연 때와 안내 확인의 저장 | T277-186 | 진행 중([#229](https://github.com/tom783/sellerOrder/pull/229)) | DB 설계 |
| 자리를 비운 동안: 날짜별 건수 조회와 확인 API, 홈을 연 때 기록 | T277-187 | T277-186 | 풀스택 |

**openapi를 바꾸는 순서**

한 번에 하나만 연다. 모두 같은 `openapi.yaml`과 생성 타입을 고치기 때문이다. 앞의 것이 막히면 준비된 다음 것을 먼저 연다.

| 순서 | 원장 작업 | 바꾸는 것 |
|---|---|---|
| 1 | T277-128 | 사업자명 설정·읽기, "사업자명이 없어서 막힘"의 오류 표현. 완료 [#168](https://github.com/tom783/sellerOrder/pull/168) |
| 2 | T277-129 | 미가입 공급처 직접 전달의 "전달함", 발주 파일 받기와 받은 뒤 취소의 물음. 완료 [#181](https://github.com/tom783/sellerOrder/pull/181) |
| 3 | T277-137 | 거래 상대의 품절·출고 중지·검수·교환 회신, 초대 거절. 완료 [#183](https://github.com/tom783/sellerOrder/pull/183) |
| 4 | T277-122 | 홈의 보낼 발주. 완료 [#213](https://github.com/tom783/sellerOrder/pull/213) |
| 5 | T277-179 | 공급처 발주 시각과 쉬는 날의 읽기, 저장 전 미리보기, 저장(4-5) |
| 6 | T277-151 | 누른 순간의 확인 |
| 7 | T277-153 | 보충 발주 기록, "나가지 않았어요", 공급 상품의 요청·거절·공급가·배수·품절 표시. 저장 계약 T277-143은 완료 [#179](https://github.com/tom783/sellerOrder/pull/179) |
| 8 | T277-146 | 자체 출고의 할 일, TRN-CAN-29. T277-140은 완료 [#182](https://github.com/tom783/sellerOrder/pull/182) |
| 9 | T277-136 | 웹 푸시 구독 등록·상태·해제 이유. 다른 계약에 기대지 않아 앞당길 수 있다 |
| 10 | REM-3 ①(원장 작업 없음) | 송금 완료·취소의 오류 코드 |

**이 절의 미정이던 것** (모두 정해짐)

| 항목 | 막는 것 | 정한 것 |
|---|---|---|
| 취소된 주문을 뺀 새 파일을 어떤 저장으로 낼지. 이미 확정한 발주서와 파일의 기록은 고치지 않는다 | PO-4 | 발주서는 하나로 두고 파일의 판을 더한다([DB §23](../contracts/DB.md), T277-156 [#178](https://github.com/tom783/sellerOrder/pull/178)). migration은 T277-157 |
| 출고 확정 뒤 취소된 주문의 "나가지 않았어요"(BR-020)를 받을 operation. 원장의 전이(TRN-STOCK-18~20)는 행위자가 시스템이라 사용자 전이만 대조하면 빠질 수 있다 | INV-3 취소 복원 | T277-153이 맡는다 |
| 거래처 상품의 품절·재확인·해제 때 그 상품의 주문을 차수에서 빼고 풀리면 다음 차수에 넣는 일과, 그 할 일을 여닫는 일(TRN-SUPPLY-08~13·21·22) | SCN-SUPPLY-05·06·10의 전체 확인 | SPL-2·3은 상태를 저장하고, PO-2의 차수 편성 판정에 조건을 더한다. PO-3은 보내기 직전에 같은 판정을 다시 부른다. 할 일을 여닫는 일은 EXC-1이 맡는다. EXC-1 전(M2)에는 발주 미리보기의 제외 이유로 보인다 |

## 5. 선행 계약 잔여 → 모듈 대응

| 잔여 | 막는 PR | 해소 담당 | 해소 시점 |
|---|---|---|---|
| G09-A 합성 revision | MAP-1, PO-1, PO-2 | DB 설계 주관+풀스택(API·BE) | **M1 착수 전**(T277-17 1차) |
| G09-B 일정·선택 수집 | COL-1, PO-1 | 같음 | **M1 착수 전**(T277-17 1차) |
| G09-C 공급처·세션 점검 | CONN-2, PO-1 | 같음 | **M1 착수 전**(T277-17 1차). 플랫폼 방식·loginState 부분은 1단계에 쓰지 않음(DEC-044·045) |
| G09-H Job 고정 입력·관측 | F-2, COL-1, PO-2 | 같음 | **M0 F-2 전**(T277-17 1차) |
| G09-I R28 API 표현(notAfter·recoveryEpoch) | F-2 | 풀스택(API) · DB 설계 검토 | F-2 전 |
| G09-J Activity·ManualAction | COL-2(활동 칸), EXC-1 | DB 설계+풀스택 | COL-2 활동 칸·EXC-1 전 |
| G09-E 파일 검사 결과 | PO-2(미리보기 파일), FRM-2, POR-2, INT-2 | DB 설계+풀스택 → T277-142 | 해소: 저장 [#186](https://github.com/tom783/sellerOrder/pull/186), API 표현 T277-164 [#191](https://github.com/tom783/sellerOrder/pull/191) |
| G09-D claim snapshot | CLM-1(PO-3이 기다림), POR-4 | DB 설계+풀스택 | M2 CLM-1 전 |
| G09-F import·재생 | POR-2, INT-2 | DB 설계+풀스택 | M2 POR-2 전 |
| G09-L 실행기 challenge | 1단계에 막는 PR 없음(RUN-1은 다음 버전) | DB 설계+풀스택, KG-02 | 1단계에서 열지 않음(DEC-045) |
| G09-K 로컬 AI 상태 | 1단계에 막는 PR 없음(RUN-4는 다음 버전) | DB 설계+풀스택 | 1단계에서 열지 않음(DEC-045) |
| G09-G 접수 행·헤더 | INT-1 | DB 설계+풀스택 | M5 전 |
| GAP-11 G11-A·B·C(기술 TTL) | AUTH-1 | 풀스택(API) 주관, DB 설계 검토 → T277-18 | **M0 AUTH-1 전** |
| GAP-11 G11-C(재가입 정책)·G11-D | AUTH-2 | 기획/오너 경유 개발 총괄, API·BE | 배포 전 |
| GAP-12 공급가 비우기 | MAP-3 | API·DB·기획 → T277-18 | M3 MAP-3 전 |
| GAP-10 공개 주문서 DTO | INT-4 | 풀스택(API) → T277-18 | 배포 뒤 주문서 링크 열기 전 |
| GAP-01·KG-06 토스 금액·날짜·옵션 ID | CONN-0 결과 → MAP-3, COL-1 | 개발 총괄(P-00~P-17) | 읽기 항목은 M1 안, 쓰기 항목(P-09~P-12·P-14)은 M2 오너 승인 뒤 |
| KG-10 카카오 웹훅 PC 동작 | 막는 PR 없음 | — | 카카오톡 공유가 1단계에서 빠짐(DEC-041) |
| API-KG-01·KG-09 포털 본인 확인 수단 | 막는 PR 없음 | — | 별도 포털과 휴대폰 본인 확인이 없음(DEC-043) |
| 거래 연결 저장·API(DB §19, API 거래 초안) | POR-1, PO-4 ①, POR-2 거래 상대 쪽, POR-4, SPL-1, AUT-1·REM-1 | DB 설계(저장은 T277-144)+풀스택 | M2 POR-1 전. 초대 규칙은 [BR-024](../SERVICE_SPEC.md#BR-024)로 정해짐 |
| 초대 거절(BR-024, TRN-LINK-07)의 operation | POR-1 | 풀스택(API) → T277-137 | 해소: [#183](https://github.com/tom783/sellerOrder/pull/183) |
| 자체 출고의 취소 물음에 답하는 TRN-CAN-29(판매처에서 이미 취소 완료된 주문에 "아직 안 보냈어요")를 받을 operation이 없음. `recordClaimSupplierFact`의 허용 전이는 TRN-CAN-07·08까지다 | CLM-2 | 풀스택(API) → T277-146 | CLM-2 전 |
| 거래 API의 회신 표현: 품절·출고 불가 회신과 "중지함 / 이미 출고+송장 / 검수 정상·이상"을 나눠 받는 값(SCR-07 요구) | POR-1(품절), POR-4, CLM-2·3 | 풀스택(API) → T277-137·167 · DB 설계 → T277-161·165 | 해소: API [#183](https://github.com/tom783/sellerOrder/pull/183)·[#226](https://github.com/tom783/sellerOrder/pull/226), 저장 계약 [#184](https://github.com/tom783/sellerOrder/pull/184)·[#198](https://github.com/tom783/sellerOrder/pull/198). 저장과 서버는 4-6 |
| 미가입 공급처에 출고 중지·회수 안내를 전한 뒤 누르는 "전달함"(TRN-CAN-24·RET-18)의 operation | CLM-2, CLM-3 | 풀스택(API) → T277-129 | 해소: [#181](https://github.com/tom783/sellerOrder/pull/181) |
| Mac 실행기·"AI로 채우기"를 다음 버전으로 미룰지 | 막는 PR 없음 | — | 해소: 다음 버전(DEC-045) |
| KG-20 토스 교환 원 주문 연결 | CLM-3 | 개발 총괄(PoC) | CLM-3 전 |
| 재고 예외 원인의 DB §19.21·§19.26.1 어긋남 | INV-1 | DB 설계 → T277-143 | 해소: [#179](https://github.com/tom783/sellerOrder/pull/179) |
| 재고·공급 상품 연결·자동 전환·송금 API 초안의 구현 승인 | INV-2, SPL-2, AUT-2, REM-2·3 | 개발 총괄 | 각 저장 migration 병합 뒤 |
| 송금 완료·취소의 오류 코드와 재시도 | REM-3 | 풀스택(API) | 정해진 openapi 순서(4-13) 뒤 |
| 다섯 범위의 나머지 미정 | FRM·INV·SPL·AUT·REM | 4-12 미정 표 | 4-12 미정 표 |

T277-17은 한 번에 열지 않고 **1차 = G09-A·B·C·H**(M0·M1 선행), 이후 저장은 G09-E(T277-142로 떼어 냄) → D → F·J → G 순서로 4-12 migration 표에 끼워 넣는다. G09-I는 API 표현이라 이 줄과 따로 F-2 전에 정한다. L·K는 실행기가 다음 버전이라 1단계에서 열지 않는다(DEC-045). T277-18은 **1차 = 로그인 잔여(GAP-11 A·B·C 기술 TTL)**, 다음 GAP-12, 마지막 GAP-10.

## 6. 담당 요약

오너 승인이 필요한 일은 이 표의 "오너" 줄에 모은다.

| 봇 | M0 | M1 | M2 이후 |
|---|---|---|---|
| 풀스택 개발자 | F-1·F-2·F-3·F-4b·AUTH-1 | CONN-1·2, COL-1·2, MAP-1·2, PO-1·2, HOME-0 | M2·M3·M5 앱 코드(서버·데이터 먼저, 화면은 2-1 뒤), API 표현 잔여(G09-I, GAP-10·11·12), FRM-1·2, INV-2·3, SPL-2·3, AUT-2, REM-2·3. FRM-1 서버(T277-141)는 완료([#175](https://github.com/tom783/sellerOrder/pull/175)·[#176](https://github.com/tom783/sellerOrder/pull/176)). BR-025 서버(4-5), 거래 회신 서버(4-6), 자리를 비운 동안의 서버(4-13). RUN 모듈은 1단계에 없음 |
| 데이터베이스 설계 | G09-H 저장(F-2 선행) | G09-A·B·C 계약+마이그레이션(T277-17 1차), 진행 중 T277-26 다음 순서 | 4-12 순서의 migration: T277-186·157·176·194·184·171·170, INV-1(T277-126), G09-D, 거래 연결(T277-144), T277-200, SPL-1(T277-155), T277-195, AUT-1·REM-1, T277-131, G09-F·J·G, AUT-3. GAP-12 저장. G09-L·K는 1단계에서 열지 않음 |
| DevOps | F-4a, F-4b CI 연결 | 실데이터 모드 점검 실행 지원 | NOT-1 VAPID, REM-2 계좌번호 암호화 키, 배포 전 관문(T277-30 등). 실행기 개발 빌드는 1단계에 없음 |
| 디자인 총괄 | 디자인 결정표 나머지 줄 확정(화면 시작 조건 2-1), 공통 뼈대 첫 모습 사전 검수 | 흐름 01·SCR-05·06 묶음 사후 검수 | 마일스톤 끝 묶음 사후 검수(새로 확정된 화면 기준) |
| 개발 총괄 | PR 검수·병합, 상황판 병합 순서 | CONN-0 토스 PoC 읽기, 오너 승인 요청 묶음 | 쓰기 PoC(P-09~P-14), KG-20, T277-14 재개, 4-12의 API 초안 구현 승인과 migration 순서 확정, AUT-3 등급 2 검토 |
| 오너 | — (카카오 redirect 주소 등록은 배포 전) | 토스 키 위치·출구 IP 등록 확인(KG-21), 실데이터 모드 동의 | 토스 쓰기 승인(P-09 발주확인·P-10 송장). Mac 실행기·"AI로 채우기"는 다음 버전으로 정해짐(DEC-045). 공급사 플랫폼 사용 승인은 필요 없어짐(DEC-044) |

## 7. 수용 시험(T277-14)과의 연결

- 4절 표의 SCN이 T277-14 계획의 모듈 배정이다. T277-14는 "P3 첫 기능 PR이 main에 들어가면 연다"는 보류 조건 그대로, F-1 병합 뒤 연다.
- 4-12의 SCN 배정: SCN-FORM-01~07 → FRM-1, SCN-PO-05·17·18의 파일 부분 → FRM-2, SCN-AUTO-01·03 → AUT-2, SCN-AUTO-02 → AUT-3, SCN-REMIT-01~03 → REM-3, SCN-REMIT-04 → REM-2. SCN-STOCK-08 → INV-1, SCN-STOCK-02·04·05·09·10·11 → INV-2, SCN-STOCK-01·03·06·07 → INV-3, SCN-SUPPLY-01~05·07~12 → SPL-2, SCN-SUPPLY-06 → SPL-3.
- 거래 연결과 보낼 발주의 SCN 배정: SCN-LINK-01~10 → POR-1, SCN-PO-20·21 → PO-3, SCN-PO-22~24 → PO-4, SCN-CAN-21~23 → CLM-1(감지)·PO-4(답), SCN-EXC-08 → EXC-2.
- 자체 출고의 SCN 배정: SCN-PO-19 → PO-3(수에 들지 않는 부분은 T277-122), SCN-ORD-20 → EXC-1(여닫기)·POR-2(송장 입력), SCN-CAN-17~20·SCN-ORD-21 → CLM-2.
- SCN-LINK-11(탈퇴로 끊김)은 저장을 T277-144가 맡고, 탈퇴 접수가 AUTH-2라 배포 전에 시험한다.
- 기획 SCN이 없는 기술 경로(AUTH-1, F-1 멱등·tenant)는 T277-14에 **기술 시험**으로 따로 적는다.
- **1단계에서 시험하지 않는 SCN:** SCN-PO-04·07(DEC-044), SCN-PO-09~16(DEC-041). 실행기·AI·브라우저 작업의 SCN-DEV-01~07, SCN-AI-01~05, SCN-JOB-02·03·10~12, SCN-CON-07(DEC-045). 실행기의 기술 시험(TECH_SPEC A16, A15의 하트비트·토큰)도 다음 버전이다. SCN-INT-05는 AI 없이 규칙 결과로 진행하는 사례라 INT-3에서 그대로 시험한다. 요청 한도 신호(SCN-JOB-13·14)와 읽기 처리 기한(SCN-JOB-15·16)은 서버 API 작업의 사례라 1단계에서 시험한다. 13·14는 CONN-1, 15는 COL-1, 16은 CLM-1이 맡는다.
- 배포 뒤에만 실관찰할 수 있는 SCN: SCN-INT-01(주문서 링크), 실제 거래 상대의 초대·수락과 받은 발주. 로컬 기간은 모의 시험까지만 하고 T277-14에 "배포 뒤 관찰"로 표시한다.
- 보관·파기 SCN(SCN-ORD-15·16, SCN-INT-10)은 T277-26 마이그레이션과 해당 모듈(COL-1, INT-1)이 모두 들어간 뒤 시험한다.

## 8. M1 완료 판정

다음이 모두 참이면 M1을 닫는다.

1. M0·M1 표의 PR이 모두 main에 병합됐고 각 PR의 CI 7잡 녹색·headSha 일치 링크가 PR에 있다.
2. 오너 PC에서 F-4a 실데이터 점검 통과 뒤, 오너 토스 키로 연결(SCN-CON-01) → 지금 수집(실주문 최근 31일) → 주문함 → 상품 목록 가져오기·연결 → 공급처·스케줄 지정 → 차수 미리보기까지 오너가 직접 한 번 지나갔다. 그동안 토스 쓰기 호출 0건(호출 기록으로 확인).
3. SCN-CON-01·02, SCN-JOB-01·15, SCN-MAP-01~05, SCN-ORD-02, SCN-PRD-01·02·05·06·12, SCN-PO-01(부분)·06 시험이 녹색이다.
4. 디자인 총괄의 흐름 01·SCR-05·06 묶음 사후 검수 결과가 있다(지적은 M2 앞 수정 PR로).

## 9. 배포 전 관문 (이 계획 밖, 순서만)

실제 카카오 로그인 연결과 redirect 주소 등록(오너), AUTH-2(계정 종료·연결 끊기 callback), INT-4(주문서 링크, GAP-10·form 만료), 실제 거래 상대 초대(DEC-041·043), 웹 푸시 운영 실증(T277-121), T277-27·29(파기 잔여·물리 파기 실증), T277-28·30(원화 상한·GCP 배포 경로), 운영 마이그레이션(DevOps, 오너 승인). 각 항목은 클라우드 배포 결정 뒤 별도 작업으로 연다. Apple 등록(DEC-026)은 실행기와 함께 다음 버전으로 갔다(DEC-045).

## 10. 첫 기능 작업 후보

| 후보 | 담당 | 완료 기준 한 줄 |
|---|---|---|
| [P3] F-1 서버 공통 기반 — 멱등 receipt·tenant 트랜잭션·오류 형식·상태 이벤트 헬퍼 | 풀스택 개발자 | 같은 키 재생·다른 지문 409·다른 tenant 접근 0·트랜잭션 밖 seller 잔류 0을 PG17 integration 시험으로 증명한 PR이 CI 7잡 녹색으로 main에 병합 |
| [P3] T277-17 1차 — M0·M1 선행 저장 잔여 G09-A·B·C·H 계약+마이그레이션 | 데이터베이스 설계 | DB 계약 다음 판에 G09-A·B·C·H의 저장·CAS가 정해지고 후속 마이그레이션 PR이 T277-26 다음으로 CI 7잡 녹색 병합 |
| [P3] F-4a 로컬 비밀 보관·실데이터 사전 점검 | DevOps | worker만 읽는 로컬 비밀 인터페이스와 INFRA 3-6 점검 스크립트가 main에 있고, 점검 실패 시 실데이터 모드가 거부되는 것을 로컬에서 확인한 기록 |

AUTH-1을 위한 T277-18 1차(로그인 잔여)와 CONN-0(토스 PoC 읽기, 오너 행동 KG-21 뒤)은 위 세 작업과 병렬로 연다.

## 11. CORE_VALUE 점검

- P1·P2: 모든 화면 PR이 F-3 공통 뼈대 위에서 상품 → 판매 옵션 → 판매처별 판매 순서로 붙는다(MAP-1이 M1 안에 있음).
- P3·P7: 주문함·차수·클레임 줄은 상품 이름으로 시작, 미연결은 "연결 필요"(COL-2·MAP-2 완료 기준).
- P5: 급한 일을 모으는 홈 "지금 할 일"은 예외 축(EXC-1)이 생긴 뒤 연다. 그 전 HOME-0은 없는 칸을 "할 일 없음"으로 보이지 않는다.
- P6: 토스 가격 칸 뜻(KG-06) 확인 전 금액은 "정보 없음", 수집 멈춤은 마지막 확인 시각.
- P8: 차수 전송은 공급처 단위, 내역은 상품별(PO-2·PO-3).
- 이 계획은 정책·전이·계약을 바꾸지 않았다. 미정 사항(GAP-10·11·12, 4-12 미정 표)은 결정 대기나 선행 잔여로만 적었다.

## 12. 바뀐 기록

**2026-12-24 (T277-216).** 재고 취소 복원의 여는 조건만 고쳤다. 판은 `p3-plan-6` 그대로다.

| 모듈·절 | 이전 | 지금 | 근거 |
|---|---|---|---|
| INV-3, 4-12 미정 표 | 취소 복원은 T277-143과 T277-114를 따름 | 직접 출고는 T277-126, 직배송은 T277-155 뒤. T277-114는 클레임 없는 취소·환불의 송금 조정(REM-3)에만 남음 | R242, R359, [DB §19.25.3](../contracts/DB.md) |

**2026-12-24 `p3-plan-6` (T277-154).** 이전 문구 전체는 [`p3-plan-5`](https://github.com/tom783/sellerOrder/blob/bc6f4c1/docs/tech/P3_PLAN.md)에 있다.

| 모듈·절 | 이전 | 지금 | 근거 |
|---|---|---|---|
| 4-13 미정, INV-3, CLM-2, 5절 | "나가지 않았어요"와 TRN-CAN-29의 operation이 미정 | T277-153, T277-146 | PR #170의 개발 총괄 코멘트 |
| 4-13 미정, SPL-2·3, PO-2·3, EXC-1 | 거래처 상품의 품절·재확인·해제를 나눌 방법이 미정 | 상태는 SPL-2·3, 판정은 PO-2·3, 할 일은 EXC-1 | PR #170의 개발 총괄 코멘트 |
| PO-3 | 자체 출고 저장의 선행이 T277-140뿐 | T277-159와 T277-157 뒤. DB §24.4에서 서버가 지킬 것 넷을 완료 기준에 더함 | R244 |
| 4-5, PO-1·2 | 공급처 발주 시각과 쉬는 날이 없음 | 맡는 작업 열과 PO-1·2에 주는 영향 | BR-025, DB §27 |
| 4-6 | 거래 회신의 API만 적음 | 저장 T277-155, 검사 목록 T277-200·201, 서버 T277-202 | 작업 원장 |
| 4-13 | "자리를 비운 동안"이 없음 | 저장 T277-186, 서버 T277-187 | 작업 원장 |
| 4-12 migration 순서 | T277-142 → 126 → G09-D → 144 → SPL-1 | T277-186 → 157 → 176 → 194 → 184 → 171 → 144 → 155. T277-126과 G09-D는 144 앞 그대로 | 개발 총괄 |
| openapi 순서 | T277-122 → 151 → 153 → 146 → 136 | T277-122 → **179** → 151 → 153 → 146 → 136 | 개발 총괄 |
| 4절, 5절의 끝난 작업 | 완료 표시 없음 | 완료와 PR 링크 | 작업 원장, GitHub PR |

**2026-12-24 `p3-plan-5` (T277-149).** 이전 문구 전체는 [`p3-plan-4`](https://github.com/tom783/sellerOrder/blob/9ddc017/docs/tech/P3_PLAN.md)에 있다.

| 모듈·절 | 이전 | 지금 | 근거 |
|---|---|---|---|
| 4-12 미정 표, migration 순서 5·8, POR-1, 5절 | 기획 답 나옴, 문서 PR 대기 | 병합된 기획 문서 링크. 거래 연결의 BEH·SCN도 정해짐 | PR #164 |
| 4-12 내장 날짜 서식·숨긴 시트 번호 | 미정 | 해소 | R219 |
| FRM-1 | 양식 검사의 읽는 범위 없음 | 머리글 다음 줄이 본문 서식의 표본, 시트는 끝까지 지나감 | R224 |
| MAP-2 | 상품 목록 가져오기만 적음 | 판매 상태값의 뜻 확인, `missing_since`를 채우고 비우는 조건 | R222 |
| CLM-1, 7절 | SCN-JOB-16을 맡을 모듈 없음 | CLM-1 | 개발 총괄(T277-149 카드) |
| PO-1·3·4, POR-1, AUT-2, T277-144 | 사업자명 확인 없음 | 막는 저장과 막지 않는 실행을 완료 조건으로 적음 | R225, DB §20.5 |
| 4-13(새 절), HOME-0, EXC-2, PO-3 | 오늘 발주, 종류별 칸 4개 | 보낼 발주, 큰 숫자 네 칸, 누른 순간의 확인과 맡는 작업 | DEC-046, PR #166 |
| PO-4, CLM-1, 4-13 | 파일을 미리 받을 때와 받은 뒤 취소가 없음 | 계약 T277-129, 서버와 화면 PO-4, 감지 CLM-1 | PR #167 |
| openapi 순서 | T277-122 → 128 → 129 → 137 → 136 | T277-128 → 129 → 137 → 122 → 151 → 153 → 146 → 136 → REM-3 ① | 개발 총괄 |
| PO-3, EXC-1, POR-2, CLM-2, 7절 | 자체 출고 사례를 맡을 모듈 없음 | 출고할 목록 PO-3, 할 일 EXC-1·POR-2, 취소·철회 CLM-2 | 개발 총괄, PR #164·#166 |
| INV-1~3, SPL-1~3, 4-12 현황·미정 표, 7절 | 기획 SCN 없음 | SCN-STOCK-01~11, SCN-SUPPLY-01~12 배정. 기술 시험은 그대로 | PR #171 |
| INV-3 취소 복원 | T277-114까지 열지 않음 | 확정 사건은 정해짐. 여는 조건은 직접 출고는 T277-126, 직배송은 T277-155 뒤(T277-216에서 고침) | BR-020, R242, 작업 원장 |
| 4-12 원장 작업 | T277-145·146·151·153 없음 | 더함 | 작업 원장 |
| 5절 초대 거절, TRN-CAN-29 | 없음 | 초대 거절은 T277-137, TRN-CAN-29를 받을 operation은 미정 | BR-024·BEH-CANCEL과 openapi 대조 |

**2026-12-24 `p3-plan-4` (T277-139).** 이전 문구 전체는 [`p3-plan-3`](https://github.com/tom783/sellerOrder/blob/934eef7/docs/tech/P3_PLAN.md)에 있다.

| 모듈·절 | 이전 | 지금 | 근거 |
|---|---|---|---|
| RUN-1·RUN-4, M4 | 오너의 답을 기다리며 열지 않음 | 1단계 제외, 다음 버전 | DEC-045 |
| 0절, R4, 2절 표·그림, 2-1, 2-2, 5절 G09-K·L, 6절, 9절, 11절 | 위와 같은 대기 표시 | 다음 버전으로 확정 | DEC-045 |
| AUTH-2 | RUN-1이 선행, 기기 회수 drain 포함 | RUN-1 선행 없음, 기기 회수는 다음 버전 | DEC-045(1단계에 기기가 없음) |
| COL-1, 8절 | SCN-JOB-11(실행기 꺼짐 뒤 이어받기) | SCN-JOB-15(처리 기한이 지난 수집의 이어받기) | SERVICE_SPEC 0절이 SCN-JOB-11을 1단계에서 뺌 |
| 7절 | 실행기 SCN은 대기, 브라우저 SCN은 미룸 | 모두 1단계에서 시험하지 않음. SCN-JOB-13~16은 1단계에 남음 | SERVICE_SPEC 0절 |
| INT-3 | AI 일감은 RUN-4가 열릴 때 붙임 | 1단계는 규칙과 빈 칸뿐 | DEC-045, BEH-INTAKE |
| 4-12 migration 순서 | T277-125 → G09-E → T277-126 → … | T277-125 → **T277-140** → G09-E → T277-126 → … (뒤 번호가 하나씩 밀림) | 개발 총괄(T277-140 카드의 선행) |
| 4-12, 5절, 6절의 원장 작업 | G09-E는 T277-17, 재고 어긋남은 T277-126, 거래 연결 저장과 FRM-1은 원장 작업 없음 | G09-E는 T277-142, 재고 어긋남과 보충 발주 기록은 T277-143, 거래 연결 저장은 T277-144, FRM-1은 T277-141 | 작업 원장 |
| 5절 거래 회신과 "전달함" operation | 담당만 적음 | T277-137, T277-129 | 작업 원장 |
| 4-12 미정 표 | 모두 미정 | 여섯 항목은 기획 답 나옴, 문서 PR 대기. 웹 푸시 구독 줄을 더하고 빈 필수 칸 줄을 둘로 나눔 | R207·R214 |

**2026-12-24 `p3-plan-3` (T277-138).** 이전 문구 전체는 [`p3-plan-2`](https://github.com/tom783/sellerOrder/blob/e18d01e/docs/tech/P3_PLAN.md)에 있다.

| 모듈·절 | 이전 | 지금 | 근거 |
|---|---|---|---|
| 4-12 | 모듈이 없는 다섯 범위의 목록 | FRM-1·2, INV-1~3, SPL-1~3, AUT-1~3, REM-1~3 배정, 끝난 것과 남은 것, 미정 | BR-019~023, DB §16·§19 |
| 4-12 migration 순서, 3절, 5절 끝 | G09-I·J·E → D·F → G, 나머지는 순서 없음 | 보류 중인 migration을 한 줄로 세움 | 모든 migration이 같은 스키마 파일을 고침, 표 사이 참조 |
| PO-4 | 공급처 양식 저장이 선행 | 연결 쪽은 SPL-2, 양식 파일은 FRM-2가 선행 | DB §19, BR-019 |
| POR-1 | 거래 연결 migration이 선행 | 받은 발주 부분에 SPL-1 추가 | DB §19 |
| 0절 7번 | 결정표의 확정·미정 줄 수를 적음 | DESIGN.md 결정표 링크만 둠 | 줄이 계속 확정되어 수가 곧 틀려짐 |
| 2절 표·그림, 2-1, 6절, 7절 | 다섯 범위 없음 | 새 모듈을 더함 | 위 변경에 맞춤 |

**2026-12-24 `p3-plan-2` (T277-133).** 이전 문구 전체는 [`p3-plan-1`](https://github.com/tom783/sellerOrder/blob/34844a7/docs/tech/P3_PLAN.md)에 있다.

| 모듈·절 | 이전 | 지금 | 근거 |
|---|---|---|---|
| PO-4 | 포털 링크 게시 + 판매자 카톡 공유 | 연결 거래 게시 + 발주 파일 직접 전달 | DEC-041·043·044 |
| PO-5 | M4 카톡 엑셀 | 1단계 제외 | DEC-041 |
| PO-6 | M4 공급사 플랫폼 업로드, 계정 사용 오너 승인 | 1단계 제외, 승인 항목 삭제 | DEC-044 |
| POR-1·2·4 | 공급사 포털 입구·송장·회수 링크 | 거래 연결·받은 발주, 송장 입력·엑셀(판매자 올리기 포함), 받은 발주 화면의 취소·반품 회신 | DEC-041·043·044 |
| CLM-2 | 포털 응답·카톡 문구 공유 | 받은 발주 화면 회신, 미가입은 판매자가 직접 전하고 기록 | DEC-041·043 |
| RUN-1·4 | M4, F-2 뒤 병렬 가능 | 오너 결정 대기, 열지 않음 | 미정(DEC-025) |
| RUN-2·3 | M4 | 1단계 제외 | DEC-041·044 |
| NOT-1 | PC 알림(SSE·Web Push·Mac 알림) | 웹 푸시와 앱 화면 동기화, 별도 Mac 알림 없음 | DEC-017 |
| AUTH-1 | 로컬에서 카카오 로그인, 오너가 로컬 redirect 등록 | 로컬은 시험용 로그인, 카카오 연결과 등록은 배포 전 | 오너 2026-12-14(SERVICE_SPEC 0절, PR #41) |
| INT-3 | 못 푼 칸은 AI 일감(RUN-4 선택) | 규칙 결과와 빈 칸으로 진행, RUN-4를 기다리지 않음 | BR-015, 오너 결정 대기 |
| 화면이 있는 모듈 | 시작 조건 없음, Figma 옛 확정 흐름 기준 | 디자인 결정표 전부 확정 뒤 한꺼번에 시작 | 오너 2026-12-24(SERVICE_SPEC 0절) |
| 2절 표·그림, 6절 담당·오너 줄, 7절 SCN, 9절 관문 | 위 이전 전제 | 위 변경에 맞춤 | 같음 |
