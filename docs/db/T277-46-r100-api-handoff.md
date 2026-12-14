# T277-46 R97·R100 최종 소비 변경

이 보고는 이전 `802aac3f9898e02630291a40e6544288cbaeeed4`와 종전 main1015 통합 보고를 대체하는 정책 변경 인계다. [R100 입력](evidence/T277-46-r100-inputs.json)은 PR68 head `5e526fcb5dbf9ed2ed5bfab8cd4835267aa6d9bd`의 SERVICE_SPEC·planning·COPY 바이트를 고정한다. 처음 입력 고정 시 OPEN·mergedAt 없음이었다. 이후 PR68은 c26897c4dfae8e1be89835d0c1c1f374274db8c3로 병합됐고 최종 head의 정책3파일과 바이트가 같음을 확인해 정상 merge했다. 최초 관찰과 최종 병합 사실을 구분한다. 구성0개 동일 묶음 처리 권고는 R100 확정으로 폐기했다.

| 입력/행 | 현재 DB 저장·소비 | API/BE 인수 차이 |
| --- | --- | --- |
| 새 양식판 없음·예전 자산만 존재 | 기본 열 생성 snapshot 허용, template_version_id/template_revision/rule_format_version은 모두NULL. 예전 asset은 보존하되 출력으로 재사용하지 않음 | LEGACY_TEMPLATE_UNRESOLVED 409/DB55000 분기 제거. 기본 열 내려받기 허용·카카오 엑셀 공유 불가·COPY 예전 양식 안내 |
| 구성1개 | 주문 개수×구성 units를 문자값으로 snapshot | 기존 의미 유지 |
| 구성2개 이상·낱개 수량 선택 칸 | unit_quantity_text=NULL | UNIT_QUANTITY_UNRESOLVED 409/DB55000 분기 제거. writer가 해당 칸을 문자 빈칸으로 출력 |
| 구성2개 이상·낱개 수량 필수 칸 | 해당 상품주문만 기존 필수 누락 reason/column/exception/target으로 같은 transaction에 제외하고 정상 행 snapshot | R98의 exclusionReason 표현과 동일한 필수 누락. COPY의 묶음 상품 제외 사유 문구 사용. 차수 전체를 업무409로 멈추지 않음 |
| 구성0개·선택/필수 모두 | MAPPING_INCOMPLETE로 해당 주문 제외·매칭 필요, 파일 행 없음 | 묶음 빈칸·필수 누락으로 분류하지 않음. 원래 발주대기 전 준비 검사에서 차단하며 생성 시에도 다시 확인 |

공개 primitive 네 개의 signature/default/반환형, 노출 table/column 타입과 nullable 모양, codec 판1 키/enum/날짜4형식은 유지한다. 생성 함수의 정상/오류 조건과 line snapshot의 NULL 의미가 위와 같이 바뀌었다. DB23514는 미제외 미정 행을 강제로 생성하는 잘못된 writer의 불변식 실패로 남긴다. BE는 기존 정렬 root 잠금→실제 구성/필수 값 다시 읽기→해당 행 제외·필수 누락 예외 원자 저장→갱신 batch revision으로 snapshot 생성 순서를 지켜야 한다. 이23514를 새 LEGACY/UNIT_QUANTITY 업무409로 바꾸지 않는다. 실제 파일과 templateFileId는 계속 파일 자산 ID이며 양식판/snapshot ID와 구별한다.

R97 변이 경로는 `db:verify`에 직접 연결한다. 정상 SQLSTATE와 실제 금지 효과/잘못된 저장값을 구분하며 준비 실패·다른 SQLSTATE·예상 외 예외를 변이 검출로 합산하지 않는다. 함수 본문/OID/ACL을 복원한 뒤 정상 대조를 다시 실행한다. 잠금 뒤 root 재확인은 실제 별도 연결의 supplier 잠금 대기 중 옵션을 다른 상품으로 이동시키고 batch CAS는 그대로임을 확인해 유일한40001 표적을 시험한다. 오래된 snapshot은 같은 KST 날짜 내 schedule 변경 뒤 app 직접 freeze로 시험한다. Job M08은 같은 차수의 다른 snapshot에 실제 연결된 유효 파일을 써 FK/기존 파일 검사로 가려지지 않게 한다. M17은 INSERT override와 유효 칸/예외/target을 함께 넣어 지연 검사까지 지난 금지 효과를 표적으로 한다.

main1015의 역사SQL10개·신원 행동/restore/mutation·서버 테스트를 보존한다. 이번 PR 신규 migration은 기존 한 파일뿐이며 실제 PG17 catalog에서 schema/security/types를 재생성한다. 새5표 제한 파기 경로는 T277-27 메모의 선행 조건이며 불변 trigger/전체파기55000을 개방하지 않는다. 실제 xlsx writer/원본 미보관/카카오 UI·HTTP 검증은 T277-47이고 이번 SQL 시험으로 완료 처리하지 않는다.

검증 원인은 최초 구현(2회, 공백교정 재실행1회), 종전 정책 main1015 통합(1회 성공), 새 R97/R100 정책/표적/실행 경로 변경으로 분리한다. 이전 성공과 실패 기록은 보존하고 새 소스는 새 V1 뒤 clean source V2로 검증한다.

새 정책 V1 `r100-v1-04 --record --mutations`는16명령 모두 종료0, 정책 혼합 차수6종/legacy 기본 열·양식13/13 실제 변이·경합·upgrade·catalog 생성을 통과했다. 앞선 V1 세 실패는 준비/다른 guard/중복 fixture 오류로 구분해 보존했고 변이 검출 수에서 제외했다. [검증 기록](T277-46-verification.md)·[V1 JSON](evidence/T277-46-r100-v1-04.json).

최종 V2 전 추가 인수 main은 `22db90998ecc329f1f22a331842d31ac02d7196a`(AUTH-1 포함), 정상 merge는 `a31c56bddeb67d83e394cd857d5a9286d24be41f`다. main 실행 파일37개와 package의 기존 검증 사슬을 보존했다. [802aac3 대비 실제 소비 diff/hash](evidence/T277-46-r100-consumer-diff.json)에 변경 함수2개·같은 공개 signature/권한·같은 DB 컬럼 타입/codec·변경 문서와 SQL의 immutable blob을 고정했다. 새 정책에서 타입 모양은 같아도 정상/오류 의미가 달라 API PR63의 새 head 대조가 필요하다.

최종 재검증 환경: 본 suite DB 이름은 sellerorder_verify_templates로 분리해 AUTH-1이 직접 소유하는 sellerorder_verify_local과 겹치지 않게 했다. 환경 V1에서 드러난 기존 G11 OIDC 시험의 JS Date 두 번 읽기10분+1ms 경계는 DB 전용 시험의 단일 DB clock으로 교정했으며 역사 SQL·TTL 상한/거부·실제 잠금 대기 사례는 유지했다. 이 교정 뒤 같은 새 정책 원인 V2를1회 재실행하고 실패/성공 소스는 별도로 남긴다.

환경 교정 V1 `r100-env-v1-02 --schema-only --main-integration`는20명령 모두 종료0이다. G11 실제 두 연결 경합·신원 소비/제한 권한·schema/types·DB/서버 타입·서버 unit·AUTH-1 포함 integration/contract를 확인했고 소스162파일 hash가 일치했다. [실행 JSON](evidence/T277-46-r100-env-v1-02.json). 새 정책 원인의 다음 V2는 재실행1회다.

현재 검증 상태: 새 정책 V2 두 시도는 각각 AUTH-1 전용 DB 이름 충돌과 미사용 import lint에서 실패했다. DB/양식13변이/신원5+11변이/upgrade/보관은 두 시도에서 성공했고, 이름 분리·단일 DB clock 교정 뒤 환경 V120명령도 성공했다. 이후 import 제거의 전체 lint/typecheck/audit와 commit SHA 메타데이터 오탐 교정의 gitleaks0건을 확인했다. 현재 수정본 전체 V2 성공은 아직 없으며 작업 지시의 같은 원인 세 번째 실행 전 질문 기준에 따라 승인 답을 기다린다. API에 전달한65ec764 대비 DB 계약/SQL/schema/types/codec/runbook의 바이트는 유지되고 검사 준비/증거만 추가됐다.

최종 R97/R100 V2 `r100-v2-03 --v2 --mutations`는 clean source `a4b56bba26beacf4bedafc3e0b4f03ec5ab6d489`에서 **31명령 모두 종료0**이다. [실행 JSON](evidence/T277-46-r100-v2-03.json)·[로그](evidence/T277-46-r100-v2-03.log)·[최종 source/정책 대조](evidence/T277-46-r100-final-source.json)를 근거로 한다. 실제 PG17의 양식13/13·신원5/5+11/11 변이/복원·전체 DB/제한 권한/별도 연결 경합·기존/initial upgrade·보관/복원·schema/types·정적 검사·서버 unit/integration/contract·빌드·기획 동기화를 성공했다. 실행 전후 소스162파일과 기존SQL10개 hash가 일치한다. 이 새 정책 원인의 실행은3회, 재실행은2회이며 앞선 DB 이름 충돌/미사용 import 실패 근거도 보존했다. 세 번째 실행 전 질문 후 직접 판단 인계(msg_5cc89f79ecc6)를 받아 추가1회를 선택했으며 독립 검수/병합은 위임받지 않았다. PR68 병합판의 정책3파일이 확정 head와 같고, API에 먼저 전달한65ec764와 저장 계약/DDL/schema/types/codec/runbook은 같은 바이트다. 이후 변경은 전용 DB 이름과 G11 시험 시각 계산뿐이다.

핵심 가치: 구성 미정을 수량0으로 합성하지 않고 행별 빈칸/제외·매칭 필요로 구분하며 정상 상품의 주문은 같은 차수로 처리한다(P6·P7·P8). 상품 아래 옵션 귀속과 품목명 모델을 유지하고 운영·실제 writer·독립 검수·병합은 실행하지 않았다.

R102는 이미 진행 중인 세 번째 실행을 마지막 허용 재실행으로 계상했다. 재시작/병행은 없었고 [실제 시작 확인·이전 근거·수신 뒤 대조](evidence/T277-46-r102-execution-authority.json)를 분리했다. 이번 성공으로 추가 전수 실행 없이 증거·새 head CI 결과를 R97에 인계한다.

최종 V2 뒤 원격 main은 bf92551(PR69)로 진행했다. 차이는 로컬 로그인 테스트5파일과 문서/증거·위키뿐이며 runtime/DB SQL/공개계약 변경은 없고 merge-tree 실제 충돌0이다. R102 마지막 검증 source/mainc26897c를 고정하여 추가 코드 통합/전수 실행 없이 새 PR head CI와 독립 검수에 이 사실을 넘긴다. [관찰·충돌 대조](evidence/T277-46-r102-later-main.json).
