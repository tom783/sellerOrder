# T277-79 회신 반영·한정 재검토와 후속 구현 카드

판: 제안 2 · 주인: 데이터베이스 설계 · 상태: R114/R115·기획 #87 지정판 반영, API 한정 재검토·기획 main 반영·개발 총괄 최종 검수 대기.
문서: [DB draft.15 §17](../contracts/DB.md#17-t277-79-표시줄-승인과-listing별-적용--제안검토-대기) · [변경안](T277-79-mapping-approval-draft.md) · [V1 기록](T277-79-mapping-verification.md) · [회신 원문/판 증거](evidence/T277-79-review-inputs.json).

## 지정 회신과 적용 범위

| 입력 | 판정·이번 반영·남은 조건 |
| --- | --- |
| R114 API·BE | 검토 head 0834a4ceefb3a9a4a2e8d58530e65cee60a3604f. C안 조건부 동의. API 비교판은 main 0dfacb5b0ee89cfdd94bc8c2d86a3ec05cb893ba의 draft.8 및 #83 a1fd7158624715c2bf32f7643b3bc01b7c9e5c14의 draft.10 §16. 그 이후 #83 최신 head나 기획 #87까지 승인한 답으로 확대하지 않음 |
| R115 개발 총괄 | 같은 head 방향 유지·5조건. D안 비교/기각, fk_277·retire 새 판/shape NOT VALID→검증→VALIDATE, collation 정정, 시험 체인·표적 변이·보안/파기 graph를 반영. 구현·최종 병합 승인 아님 |
| 기획 #87 | head 08dd634a6ff562becd585a15f4059ccc17d35e60의 BR-007·TRN-MAP-05/07/08·SCN-MAP-06~08. 직접 원문 확인. 원격 확인 시 OPEN·미병합. P1~P3 정책 답은 확정, main 반영은 별도 |
| 최신 개발 총괄 전달 | #87을 근거로 R115의 P3 보류 해제. parent 하나=줄 규칙, 해제=parent 퇴역. listing별 제외/별도 미래 적용 여부 열을 추가하는 잠정안은 폐기. 최종 수렴 전 해제 writer·자동 child 생성 모두 닫힘 |

P1은 기존 연결이 섞인 X→Y 변경 전 현재/새 연결과 미발주 주문 수를 보이고 추가 확인한 뒤 줄 전체·미발주 주문에 적용한다. 취소는 무변경·기발주는 불변이다. P2는 ID가 같아도 승인 당시 상품명/옵션 원문이 다르면 재확인필요·새 주문 매칭 필요·기존 연결 유지이며, ID 없는 K 변화는 새 발견 줄+이전 연결 제안이다. P3는 항상 규칙 저장하고 해제는 줄 전체에 적용한다. applyFuture=false/이번만 연결/개별 제외는 없다.

## API·BE 담당의 두 번째 한정 검토안 — 코디네이터 발송

[등급 2] R114 조건 반영 및 기획 #87 추가 입력 대조입니다. 이미 받은 C안 유지·기존 FK·정확키 조회 동치는 재질문하지 않습니다. 새 고정 DB head·#87 08dd634의 정책·R114 지정 API 판과 실제 API 개정판을 연결해 아래 두 건을 확인해 주세요. 이 워커가 대외 질문을 보내거나 API 파일을 고치지 않습니다.

1. **정책/쓰기 호환:** P1 추가 확인과 전체 구성원·원문·상태·현재 연결·영향 미발주 주문/관련 root 판의 쓰기 전제를 어떻게 고정할지 확인해 주세요. P3의 항상 규칙·줄 전체 해제에 맞춰 applyFuture 제거/true 고정·false 명시 거부·기존 listing별 해제의 대상/응답·기존 client 전환을 API author가 개정해야 합니다. 기존 endpoint의 단일 200 Listing/RowReceipt를 조용히 그룹 의미로 넓히지 않고 읽기 snapshot 표시줄 ID를 쓰기 capability로 쓰지 않습니다. P2는 parent에 귀속한 seller_confirmed/입증된 legacy child의 불변 이름 snapshot 집합을 제안하며, 새 listing은 이 근거와 정확히 일치할 때만 자동 child를 만들고 자동 생성으로 근거 집합을 넓히지 않습니다. 기존 listing은 자신의 snapshot과 비교하고 legacy_unknown은 재승인 전 차단합니다. 이 기술안·다중 승인 이름/새 이름 사례와 정책이 맞는지, 추가 기획 확인이 필요한 차이를 답해 주세요.
2. **경합/재생/소비자:** 권한/fence→명령 접수 잠금/digest→최초 요청만 모든 source ID 순 잠금→최신 구성 재조회+영향 root 전부 rank/UUID 선잠금/CAS→단일 commit의 순서와 FK/부모 잠금을 포함한 전체 순서를 확정해 주세요. 직접 DML도 source/parent 검사를 우회하지 못해야 합니다. 같은 key/digest는 원 승인/적용판의 정제 결과 참조를 재생하고 최신 Listing·낡은 CAS로 결과를 바꾸지 않습니다. 구 writer/fixture 전환 및 공통 root 단일 증분, 정책을 반영한 실제 PG17 경합 수용 기준과 API 입력 head를 연결해 주세요.

## 개발 총괄 최종 검수의 선행

위 API 한정 회신, #87의 main 병합판 재확인, 승인 당시 이름 근거/잠금/구 API 호환의 잔여 조건을 같은 워커·브랜치에 반영한 뒤 **모든 변경이 들어간 같은 최종 head**로 코디네이터가 R115 다음 등급 2 회차를 요청한다. 제안 2 자체를 최종 수렴/병합 가/구현 승인으로 쓰지 않는다. 아직 #87은 미병합이고 추가 API 회신도 없다.

## 별도 DB 구현 카드 제안 — 아직 원장에 만들지 않음

| 항목 | 제안 |
| --- | --- |
| 제목 | SCR-05 표시줄 승인 parent·listing별 적용 저장 구현과 기존 주문 참조 보존 |
| 담당·범위 | 데이터베이스 설계: 후속 migration·schema dump·Kysely 타입·DB 제약/RLS/제한 함수·backfill·DB 검증/runbook. BE repository/query/transaction·seed/fixture·HTTP는 풀스택 별도 범위이며 검증 fixture의 소비 전환을 공동 인수 |
| 선행 | T277-79 최종 계약/동일 head 검수 및 main 병합, 기획 #87 실제 main 반영판, 새 정책을 소비한 API 한정 회신·API 개정판·구 client 전환 계획. 구현 시작 baseline과 지정 schema 차이·migration/checksum·PG17 버전 확인 |
| 입력 | 최종 DB.md §17/본 변경안 승인판, #77·#87 승인 기획 및 planning 원장, T277-75 R110~112/T277-79 R114~115와 후속 검수, 최종 API 그룹 쓰기·해제·CAS/멱등·G09-A·공개 선택판·명령 receipt 소비 입력 |
| 산출 | 기존 migration 무수정의 확장/검증/전환 revision·parent/child 제약·fk_277 유지·shape NOT VALID→기존 검증→VALIDATE·P2 snapshot/출처·cursor/정렬/범위 C·재시작 backfill. schema-security·ACL/RLS/제한 함수·retention/파기 FK graph 영향표/갱신과 파기 순서 검증, 신구 소비자/중단/전진 복구 runbook·실행 로그·판 정보 |
| 검증 등급 제안 | **후속 구현 카드는 V2 필수**: 저장 관계/공개 persistence type·권한·파기 graph와 공통 시험 체인이 바뀌므로 통합 직전 전체 DB suite와 소비자 영향 검증을 1회 수행. 수정 중에는 변경 영향 V1. 이번 T277-79 문서 계약의 V1 정적 범위를 V2로 바꾸지 않음 |
| 시험 체인·CI | 새 제약/정책/경합/변이 시험을 `db:verify`, 빈 DB/기존판 upgrade·backfill 재시작/구 writer 차단을 `db:verify:migrations` 체인에 연결. 파기 영향은 기존 retention suite에도 연결. **같은 구현 head CI 로그에서 각 새 시험 이름·실행 수·성공을 확인**하고 script 파일 존재·문서 분기/검사0건 녹색으로 대체하지 않음(#61 체인 누락 재발 방지) |
| 정상/음성·경합 | 양 영역 복수 listing·후속 자동 적용/P2 중지·P1 확인/취소·P3 전체 해제/후속 매칭 필요, 같은 key 재생/다른 승인 경합, 같은·다른 source 수집/신규 listing 경합, 일부 실패 전체 rollback, tenant/source/옵션/배수/부분 NULL 음성, 무권한 DML 거부, 미발주·기발주·공개 선택판·legacy 미상/승인 사실 보존, 원문/C cursor/신구 client·이관 재시작을 실제 PG17 검증 |
| 유일 방어 제약 변이 | parent 영역별 활성 UNIQUE, parent/주문/이름출처 shape CHECK, parent-child·listing/order 복합 FK, 생성 원문/승인 근거 일치 trigger 각각을 **하나씩** 제거/완화한 표적 변이에서 해당 음성 사례가 잘못 통과하는 것을 검출하고 복원 후 정상 suite 성공. 다른 중복 guard가 먼저 막아 유일 방어 검증이 누락되지 않도록 사례별 제약/허용 SQLSTATE를 연결 |
| 완료 기준 | 위 실제 PG17 빈 DB/upgrade·보안/파기 graph·정책/경합·표적 변이와 공식 체인/같은 head CI 실행 증거, 신구 reader/writer 인수, 등급 2 검수 및 API/BE 소비 인수. DB 준비와 앱/운영 적용 완료를 구분 |
| 운영 경계 | 로컬 격리 검증은 준비 증거. 운영 접속·DDL/backfill·배포는 오너 승인 뒤 DevOps 별도 실행. 실제 운영 이관 승인을 이 카드에 포함하지 않음 |
| 중단 | 정책/입력판 불일치·구 API false/단일 해제 경로 잔존·source 잠금 우회·미상 이름 자동 승인·기존 승인 자동 병합 필요·데이터 불일치·lock 예산 초과·FK 우회·과거 주문/이행 snapshot 변경이면 중단·상류 반환 |

## 위키 경계

T277-75 완료 줄은 T277-73의 기존 flush 소유를 유지한다는 코디네이터 지시를 반영한다. 이번 PR로 복사/재대기하지 않고 wiki/log.md를 손으로 고치지 않는다. `wiki/index.md`의 P1 r7/화면 확정 표시를 DEC-038·#77/#81과 대조해 갱신할 필요가 있다는 한 줄은 주인 서비스 기획 총괄/통합 담당에게 전달된 참고이며 이 워커가 수정하지 않는다.
