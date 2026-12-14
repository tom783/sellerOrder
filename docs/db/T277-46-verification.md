# T277-46 공급처 양식 DB 검증 기록

작성 데이터베이스 설계 · 2026-12-15. 승인 R79/R87, 구현 기준 main91f236a·PR52와 날짜 기획 PR49 병합판이다. [구현 입력](evidence/T277-46-implementation-inputs.json)·[codec 판1](T277-46-template-codec-v1.md)·[DB 계약 §16](../contracts/DB.md#16-공급처-양식판품목명생성freeze-저장t277-46r79r87)·[runbook](T277-46-runbook.md)을 함께 소비한다.

| 실행 | 결과·판정 범위 |
| --- | --- |
| schema-v1-01 | 실제 PG17 migrate 성공 후 생성 타입의 미지원 date로 실패. DB 동작 실패와 구별하며 타입 생성기에 pg 기본 Date 타입/함수 전용 쓰기 경계를 추가했다. [기록](evidence/T277-46-schema-v1-01.json) |
| schema-v1-02 | 빈 DB11개 revision·99표/schema/security/types 생성 종료0. [기록](evidence/T277-46-schema-v1-02.json) |
| target-v1-01 | codec 정상/음성 뒤 snapshot SQL의 PL/pgSQL record 변수와 alias 충돌로 실패. 별도 loop 변수로 근본 충돌을 제거했다. [기록](evidence/T277-46-target-v1-01.json) |
| target-v1-02 | 실제 제한 LOGIN의 양식/현재참조·생성/동결·별도 연결 경합·10→11 upgrade 종료0. [기록](evidence/T277-46-target-v1-02.json) |
| target-v1-03 | Job bridge의 정상 경로에서 시험이 frozen_at을 JS Date로 절삭해 기존 정확 시각 guard에 거부됐다. DB 기준을 낮추지 않고 DB 시각 문자열로 보존해 전달했다. [기록](evidence/T277-46-target-v1-03.json) |
| target-v1-04/05 | 정상 Job 연결·음성 codec16종·권한/RLS·불변판/동결·KST·표적변이5/5·10→11을 종료0으로 확인했다. [04](evidence/T277-46-target-v1-04.json)·[05](evidence/T277-46-target-v1-05.json) |
| target-v1-06 | 제외 근거를 불변 양식판에 직접 연결하여 생성 불가 주문도 먼저 제외할 수 있게 했다. 같은 xid의 칸/예외/target·늦은 추가/override 거부, 일부 제외 정상 행만 생성·전부 제외 파일/freeze 거부까지 실제 commit으로 확인했다. 기존 생성/경합/upgrade·변이5/5도 종료0. [기록](evidence/T277-46-target-v1-06.json) |
| upgrade-v1-01 | 10→11·T277-44 역사9→10·initial up/down/up·기존 데이터·52제약/DDL·ACL drift는 성공. 최신 down을 실제55000으로 막았으나 시험의 옛 메시지 기대값 때문에 실패했다. 기대 메시지만 이번 최신 revision에 맞췄다. [기록](evidence/T277-46-upgrade-v1-01.json) |

| upgrade-v1-02 | 역사9→10·직전10→11·재실행·initial up/down/up·52제약·schema/type/DDL·ACL drift·새 down55000 확인 모두 종료0. [기록](evidence/T277-46-upgrade-v1-02.json) |

위 V1의 일부 실행은 schema/type 생성으로 출력 파일이 바뀐 개발 중 기록이다. 최종 clean source·그때 실제 실행한 코드/SQL hash는 최종 V2 근거로 따로 고정한다. 이전 실패를 덮어쓰거나 최종 source의 성공으로 소급하지 않는다.

격리 환경은 새 `/tmp/sellerorder-t27726-t27746-*`, PostgreSQL17.12·Unix socket·TCP listen 없음·host reject다. 실제 DB명/버전/주소를 isolated helper로 확인하고 합성 데이터만 넣었다. 제한 LOGIN은 NOINHERIT/NOSUPERUSER/NOBYPASSRLS/NOCREATEDB/NOCREATEROLE이며 transaction마다 최소 역할을 사용한다. 실제 pg_stat_activity/pg_blocking_pids로 저장 commit/rollback 경쟁, 생성 대기 뒤 최신판 선택, 정렬 root 잠금 freeze↔새 판 저장을 관찰했다. 함수 변이는 원 정의·OID/ACL을 복원하고 정상 대조를 다시 실행한다.

테스트가 보장한 것은 SQL/FK/UNIQUE/CHECK/권한·불변 snapshot·문자값·KST 날짜·원자 제외/예외·빈 파일 차단이다. 실제 원본 두 xlsx의 스타일 파싱/보존·문자 셀/수식 없음·원 파일 미보관·외부 전송/업로드·HTTP/BE의 인증/재인가·공백 검사는 T277-47 인수이며 아직 이 결과로 검증하지 않았다. 다중 구성의 낱개 수량은 임의 합산하지 않고55000으로 닫는다. 운영/staging 실행·독립 검수/병합도 이 기록과 구분한다. DR-016은 T277-54라서 이번 검증 대상이 아니다.

첫 V2는 clean source `d10c44dfcd892da0222cb013f938a0b1e4f4f7b5`에서 **첫 실행 32명령 전부 종료0**이다. [실행 JSON](evidence/T277-46-v2-01.json)·[로그](evidence/T277-46-v2-01.log)·[최종 source 대조](evidence/T277-46-final-source.json)를 남겼다. 실제 PG17.12에서 양식 변이5/5·local identity 변이6/6, 전체 db:verify·migration/initial upgrade·보관/restore·schema/types·lint/typecheck/unit·서버 integration/contract·build·기획/CI 분류·클러스터 종료까지 성공했다. 이 실행 당시 재실행은0회였으며 코드136파일/기존SQL10개를 대조했다. 이후 아래 공백 보강으로 새 소스 검증이 필요해졌다.

최신 main7eaa146의 공통 쓰기 경계 보강을 merge해 검증했고 앱/API/CI를 수기 수정하지 않았다. PR 전 지정 wiki-flush 도구로 대기1줄을 같은 브랜치에 반영했다. 실제 운영·xlsx writer는 미실행이며 독립 검수/병합은 개발 총괄 소유다. 원격7잡은 PR의 현재 head/headSha를 대조해 별도 추가한다.

공백 보강 V1: 첫 V2 뒤 자체 점검에서 btrim이 탭/줄바꿈만인 값을 놓치는 것을 발견해 nonblank 판정을 공통화했다. 명세의 공백 아닌 글을 구현한 교정으로, 고정값/전체 머리글/품목명 음성을 추가했다. [whitespace-v1-01](evidence/T277-46-whitespace-v1-01.json)의 정상/codec18음성·경합·업그레이드·변이5/5·schema/type 생성 모두 종료0이다. 이 새 코드로 아래 최종 V2를1회 재실행했고 기존 성공/실패 근거를 보존한다.

최종 V2 `v2-02 --v2 --mutations`는 clean source `ec21ba33dc6b34443f807838786316c47c578a90`에서 **32명령 모두 종료0**이다. [실행 JSON](evidence/T277-46-v2-02.json)·[로그](evidence/T277-46-v2-02.log)·[최종 source 대조](evidence/T277-46-final-source-v2-02.json)를 근거로 한다. 실제 PG17.12의 전체 DB/권한·별도 연결 경합·원자 제외/예외·불변 snapshot·KST 문자 날짜·10→11/initial 업그레이드·보관/복원·양식 변이5/5·local identity 변이6/6·schema/types·서버 integration/contract·정적 검사·빌드를 다시 통과했다. 실행 전후 코드136파일과 기존 migration10개의 hash가 일치하며, 신규 migration은1개다. 전체 V2는2회, 첫 성공 이후 코드 교정에 따른 재실행은1회다.

핵심 가치 점검: 품목명은 상품 아래 판매 옵션+공급처에 귀속되고, 상품/옵션 root revision을 전파해 발주 대상 변경을 탐지한다. 상품별 주문 line을 snapshot으로 보존하며 보내기는 기존 공급처 차수 단위를 유지한다(P3·P8). 미확인 품목명·legacy 양식판·다중 구성 수량을 추정하지 않는다(P6). 화면·금액 표현은 변경하지 않았다.

PR 갱신 때 최신 main `3ec41430d8a7c124b10e75d512e7b752cb08dfe4`의 문서8개를 인수했다. 유일 충돌인 도구 위키 기록은 git union 병합으로 양쪽 원문을 보존했다. BR-019·BEH-FORM은 이전 main과 같은 바이트이고, 토스 연락처 미제공 시 기존 필수칸 누락 처리라는 새 설명은 BE 인수 사항이다. 실행 코드/SQL/워크플로136파일은 최종 V2 소스와 모두 같아 전체 V2를 추가 반복하지 않았으며 기획 동기화·CI 분류 검사와 diff 검사를 종료0으로 재확인했다. [문서 통합 대조](evidence/T277-46-main-document-integration.json).

후속 main1015 통합은 실행 검증 코드가 달라진 새 원인이다. [API 소비/통합 보고](T277-46-main1015-api-handoff.md)에 이전802aac3 대비 저장 의미 불변·양쪽 검증 명령 보존·실제 PG17 catalog 재생성/동일 hash·새 V1 26명령 성공을 기록했다. 새 clean source의 V2는 이 통합 입력으로 따로 수행한다.

R97·R100 새 정책의 현재 계약은 [최종 정책/API 인수](T277-46-r100-api-handoff.md)다. 종전 legacy/다중 구성55000 경계는 대체됐고 이전 검증은 역사 근거다. `r100-v1-01`은 구성0개 시험 준비에서 제한 app의 DELETE 권한 오류로 실패했고, `02`는 M08에서 같은 transaction의 미선택 snapshot 완료 guard, `03`은 시험 helper의 중복 현재 supplier_connection 때문에 실패했다. 이 셋은 변이 검출로 합산하지 않았다. fixture 준비·Job helper 연결 재사용을 교정한 `r100-v1-04 --record --mutations`는 실제 PG17의16명령 모두 종료0, 정책 혼합차수6종·legacy 기본 열·양식13/13 변이·정상 복원 대조·경합/업그레이드·catalog 생성 성공이다. [01](evidence/T277-46-r100-v1-01.json)·[02](evidence/T277-46-r100-v1-02.json)·[03](evidence/T277-46-r100-v1-03.json)·[04](evidence/T277-46-r100-v1-04.json). DB 타입 검사와 수정 파일 ESLint도 종료0이다. V1은 생성 파일을 기록한 개발 중 상태이며 최종 clean source V2와 구분한다.

새 정책 최종 V2 첫 시도 `r100-v2-01`은 clean65ec764에서 DB/양식13변이/신원5+11변이·migrations/initial·schema/types·보관/복원·lint/typecheck/unit까지 성공한 뒤 AUTH-1 `local-consents.integration.test.ts`의 전용 DB sellerorder_verify_local과 suite의 기본 DB 이름이 충돌하여 서버 integration에서 실패했다. 새로 인수한 AUTH-1 fixture는 기존 DB를 재사용/삭제하지 않는 것이 맞으므로 fixture를 고치지 않고 본 DB suite 기본 이름을 sellerorder_verify_templates로 분리했다. [실패 근거](evidence/T277-46-r100-v2-01.json)를 보존하며, 환경 교정 V1 뒤 같은 새 정책 원인의 V2를1회 재실행한다.

PR68은 c26897c로 병합됐고 b81a923에서 정상 merge했다. SERVICE_SPEC·planning/index.json·COPY.md는 확정 head5e526fc와 같은 바이트이며 위키 양쪽 원문을 보존했다. 환경 V1 `r100-env-v1-01`은 G11 OIDC 준비의 별도 JS Date 읽기가 정확10분 상한을1ms 넘겨 실패했다. DB 전용 verify-g11-concurrency.ts에서만 단일 DB clock으로 같은1800ms/10분 경계를 계산해 시각 원점을 일치시켰고 SQL·앱·공유 fixture·실제 대기/거부 기준은 유지했다. [실패 기록](evidence/T277-46-r100-env-v1-01.json).

환경 교정 V1 `r100-env-v1-02 --schema-only --main-integration`는20명령 모두 종료0이다. G11 실제 두 연결 경합·신원 소비/제한 권한·schema/types·DB/서버 타입·서버 unit·AUTH-1 포함 integration/contract를 확인했고 소스162파일 hash가 일치했다. [실행 JSON](evidence/T277-46-r100-env-v1-02.json). 새 정책 원인의 다음 V2는 재실행1회다.

새 정책 V2 재실행 `r100-v2-02`는 clean b043b5d에서 전체 DB/양식13변이/신원5+11변이·migration/initial·schema/types·보관/복원까지 성공했으나 G11 시각 교정 뒤 남긴 미사용 insert import로 lint가 실패했다. 해당 import를 제거한 전체 pnpm lint는 종료0이다. [두 번째 실패 근거](evidence/T277-46-r100-v2-02.json)를 보존하며 같은 원인 세 번째 V2 실행 전 질문 지시에 따라 추가 전수 실행은 중단한다. 원격65ec764의 CI49327561756은6잡 성공·static의 gitleaks1건 실패여서 탐지값을 노출하지 않고 근거를 조사한다.

CI49327561756 static의1건은 main1015-inputs.json의 api_head_observed 메타데이터 키 뒤에 놓인 공개 GitHub commit SHA를 generic-api-key로 인식한 오탐이다. 값/출처 commit은 보존하고 키 이름만 consumer_head_observed로 명확히 했다. CI/allowlist/검사 규칙을 바꾸지 않았다. 공식 SHA-256 대조한 동일 버전 gitleaks8.30.1로 현재 추적/추가 파일 snapshot을 검사해0건·종료0을 확인했다. [근거](evidence/T277-46-r100-gitleaks-v1.json). 미사용 import 제거 후 전체 lint/typecheck/audit도 종료0이다. 새 정책 기준 V2는2회 시도·1회 재실행 모두 실패 근거가 남아 있으며, 현재 수정 소스의 전체 V2 성공은 아직 없다. 세 번째 실행 전 코디네이터에 허용을 묻는다.

최종 R97/R100 V2 `r100-v2-03 --v2 --mutations`는 clean source `a4b56bba26beacf4bedafc3e0b4f03ec5ab6d489`에서 **31명령 모두 종료0**이다. [실행 JSON](evidence/T277-46-r100-v2-03.json)·[로그](evidence/T277-46-r100-v2-03.log)·[최종 source/정책 대조](evidence/T277-46-r100-final-source.json)를 근거로 한다. 실제 PG17의 양식13/13·신원5/5+11/11 변이/복원·전체 DB/제한 권한/별도 연결 경합·기존/initial upgrade·보관/복원·schema/types·정적 검사·서버 unit/integration/contract·빌드·기획 동기화를 성공했다. 실행 전후 소스162파일과 기존SQL10개 hash가 일치한다. 이 새 정책 원인의 실행은3회, 재실행은2회이며 앞선 DB 이름 충돌/미사용 import 실패 근거도 보존했다. 세 번째 실행 전 질문 후 직접 판단 인계(msg_5cc89f79ecc6)를 받아 추가1회를 선택했으며 독립 검수/병합은 위임받지 않았다. PR68 병합판의 정책3파일이 확정 head와 같고, API에 먼저 전달한65ec764와 저장 계약/DDL/schema/types/codec/runbook은 같은 바이트다. 이후 변경은 전용 DB 이름과 G11 시험 시각 계산뿐이다.

핵심 가치: 구성 미정을 수량0으로 합성하지 않고 행별 빈칸/제외·매칭 필요로 구분하며 정상 상품의 주문은 같은 차수로 처리한다(P6·P7·P8). 상품 아래 옵션 귀속과 품목명 모델을 유지하고 운영·실제 writer·독립 검수·병합은 실행하지 않았다.

R102는 이미 진행 중인 세 번째 실행을 마지막 허용 재실행으로 계상했다. 재시작/병행은 없었고 [실제 시작 확인·이전 근거·수신 뒤 대조](evidence/T277-46-r102-execution-authority.json)를 분리했다. 이번 성공으로 추가 전수 실행 없이 증거·새 head CI 결과를 R97에 인계한다.

최종 V2 뒤 원격 main은 bf92551(PR69)로 진행했다. 차이는 로컬 로그인 테스트5파일과 문서/증거·위키뿐이며 runtime/DB SQL/공개계약 변경은 없고 merge-tree 실제 충돌0이다. R102 마지막 검증 source/mainc26897c를 고정하여 추가 코드 통합/전수 실행 없이 새 PR head CI와 독립 검수에 이 사실을 넘긴다. [관찰·충돌 대조](evidence/T277-46-r102-later-main.json).
