> 종전 정책의 main1015 통합 중간 기록이다. 이후 승인 PR68·R97 변경의 현재 계약·시험은 별도 후속 보고를 따른다.

# T277-46 main1015 통합과 API 소비 근거

기준은 PR64 이전 head `802aac3f9898e02630291a40e6544288cbaeeed4`, 인수 main `1015cdf2be8d139cdf02091e14f9a22e0315589a`, 정상 merge commit `7e59a71bbf6f9c8e5acadbd6aca253451396e58a`다. [입력·hash 대조](evidence/T277-46-main1015-inputs.json)에 immutable blob 링크와 각 파일 SHA-256을 남겼다. API PR63은 직접 조회한 `24de88799bc09ac26caf72d323cd796634a3febf`이며, 풀스택의 317개 대조 결과는 해당 담당자가 소유한다.

충돌은 `packages/db/package.json`의 검증 명령뿐이다. main의 `verify-local-identity-followup.ts --constraints/--restore`와 전용 mutation 명령을 보존하고, 양식의 정상·별도 연결 경합·upgrade 명령도 함께 실행한다. main에서 추가/수정한 신원 행동·변이 helper와 서버 본문 시험은 그대로 인수했다. 역사 SQL10개의 바이트와 본 PR 신규 migration1개를 보존했다. 위키는 자동 merge 결과에 양쪽 원장 줄이 모두 포함된 것을 확인했으며 기록 문구를 작성·수정하지 않았다.

실제 새 PG17.12 catalog에서 schema/security/types를 재생성했다. 세 산출물과 DB 계약 전체/§16·양식 migration·codec 판1·생성기·runbook·기획 입력은 이전802aac3와 같은 바이트다. 노출 primitive 네 개의 signature/default/반환형/권한, 제약·오류 SQLSTATE와 BE 인수 조건도 해당 원본의 동일 바이트로 유지된다. DB 소비 의미 변경은 없다. API 담당자는 위 immutable blob의 같은 원본을 소비할 수 있고, API 파일은 수정하지 않았다.

| 유지한 API/BE 인수 조건 | 근거 |
| --- | --- |
| templateFileId는 파일 자산 ID, 양식판/생성 snapshot ID와 구별 | [DB §16](../contracts/DB.md#16-공급처-양식판품목명생성freeze-저장t277-46r79r87)·[runbook](T277-46-runbook.md) |
| 불변 완성판·같은 공급처 현재 참조·옵션+공급처 품목명 | 같은 DB 계약·migration |
| 생성 때 판 선택, freeze 때 실제 선택 snapshot 고정·legacy 무추정 | 같은 DB 계약·migration |
| 전제 잠금 순서와 다시 읽기·제외/예외 원자 저장·값 공백/PII 검사·실제 xlsx writer | 같은 runbook의 T277-47 인수 |
| 날짜4형식·KST 차수 날짜·판매자 확인 저장·문자 셀 | [codec 판1](T277-46-template-codec-v1.md)·기획 PR49 병합판 |
| 23514·40001·42501·55000 오류·다중 구성 낱개 수량55000·DR-016 제외 | 같은 migration·runbook |

이전 V2 성공2회(공백 교정에 따른 재실행1회)는 역사 근거로 보존한다. 이번 main 통합은 신원 검증 실행 코드와 package 경로 변경이라는 새 원인이므로 새 입력으로 V1 뒤 clean source V2 `--mutations`를 실행한다. 같은 원인 재실행은 아직0회이며 이전 성공을 새 통합 소스의 성공으로 쓰지 않는다. 운영 DB·실제 xlsx/HTTP·독립 검수·병합은 실행하지 않았다.

통합 V1 `main1015-v1-01 --record --mutations --main-integration`는 26명령 모두 종료0이다. 양식 정상/별도 연결 경합/10→11 upgrade·양식 변이5/5·G11 제한 권한/경합·신원 소비·실제 catalog 재생성/schema/types 대조·DB/서버 타입·서버 unit/integration/contract를 확인했다. 실행은 merge 해결 중 dirty 입력이었고, 실제 실행 소스139파일의 hash가 생성 뒤에도 일치한다. [V1 JSON](evidence/T277-46-main1015-v1-01.json)·[로그](evidence/T277-46-main1015-v1-01.log).

종전 정책 통합 V2 `main1015-v2-01 --v2 --mutations`는 clean07dd3dd에서32명령 모두 종료0이다. 양식 변이5/5·신원 기존5/5+후속11/11을 검출하고 소스139파일 hash를 확인했다. 실행 중 새 PR68·R97 지시를 받았으므로 이 성공을 새 정책/변이 보강 소스의 성공으로 쓰지 않는다. [실행 기록](evidence/T277-46-main1015-v2-01.json).
