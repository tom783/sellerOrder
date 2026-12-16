# T277-79 R116 반영·단일 기획 확인과 후속 구현 카드

판: 제안 3 · 주인: 데이터베이스 설계 · 상태: 기획 main 병합판/R116 조건 반영, P2-NEW 한 건 기획 확인·개발 총괄 최종 검수 대기.
문서: [DB draft.15 §17](../contracts/DB.md#17-t277-79-표시줄-승인과-listing별-적용--제안검토-대기) · [변경안](T277-79-mapping-approval-draft.md) · [V1 기록](T277-79-mapping-verification.md) · [R116/병합판/CI 증거](evidence/T277-79-r116-inputs.json).

## 지정 회신과 현재 상태

| 입력 | 판정·이번 소비 |
| --- | --- |
| R114/R115 | 검토 head0834a4c의 조건/방향 유지. C안·fk_277·D안 기각·shape 전환 순서·collation 정정·후속 시험 체인/변이·보안/파기 graph 요구는 유지하며 다시 묻지 않음 |
| R116 | DB 검토 head2a0e81e45d5834b941d5003d04e65faf158856f6의 두 번째 한정 검토·V1 조건부 동의. 원장 원문 직접 읽기/보존. 아래 P1/P3 경계·P2 출처/미결 한 건·잠금/재생/후속 시험을 반영. 최종 DB 검수/구현 승인이 아님 |
| 기획 #87 main | merge38cbcbaffc4b1b189488aa7fc7a3f75ecbce9668. 지정 head08dd634a6ff562becd585a15f4059ccc17d35e60과 SERVICE_SPEC.md/planning/index.json 각각 같은 blob 확인. 현재 MERGED이며 종전 미병합 표시는 당시 관찰 기록으로만 보존 |
| 비교 API | R116 지정 원본은 쓰기 draft.8 main0dfacb5b0ee89cfdd94bc8c2d86a3ec05cb893ba·읽기 #83 draft.10 a1fd7158624715c2bf32f7643b3bc01b7c9e5c14. #83 86dcc2e3b1aeef76844446c9407684cff6f6612a도 SCR-05 쓰기 경계 유지가 확인됐지만 신규 그룹 쓰기 개정판은 별도로 필요 |
| 기존 head CI | run49830062281·head2a0e81e 일치·7잡SUCCESS. PG17 migration/db:verify/checksum/retention/schema/types 등 **기존 baseline 회귀가 실제 실행**됐다. 문서 분기 아님. DDL 없는 parent/child 제안/새 잠금 검증은 아님. 이번 새 head CI와 별도 |

P1은 별도 그룹 쓰기다. 사전 확인은 현재/새 연결·영향 미발주 상품주문 수를 보이고, 서버의 쓰기 전제는 seller/권한·K·옵션/배수·전체 구성원/원문/상태/현재 적용판·영향 주문 ID 집합/관련 판을 묶는다. 같은 주문 수라도 ID 집합이 바뀌면 전체 무변경·재조회다. 누락428/불일치412와 새 확인 응답은 API author 소유다. 취소 보류·기발주·공개 선택판을 보존한다.

P3는 그룹 요청에서 applyFuture 필드를 제거하고 최초 false는422 VALIDATION_FAILED다. 현재 승인판을 확인한 parent+전체 현재 child의 원자 퇴역이며 해제만으로 기존 미발주 주문을 일괄 재지정하지 않는다. 연결 완료 줄도 인가된 연결 상세에서 쓰기 대상을 확인해야 한다. 구 200 Listing/RowReceipt는 유효한 과거 접수 원 응답 재생만 지원하고 신규 구버전 쓰기는 전환 안내를 담은 명시 오류로 닫는다. 일괄도 그룹이 결과/원자성 단위다. API.md/OpenAPI/생성 타입/웹·가져오기 client의 별도 개정과 구 경로 차단이 개방 선행이다.

P2의 출처 저장은 조건부 유지다. seller_confirmed는 해당 승인 때 **실제 표시하고 확인한 원문만**, legacy_verified는 같은 승인판의 당시 원문을 입증한 제한 이관만 허용한다. 현재 이름/automatic_copy로 다른 listing 근거 추가·새 parent로 옛 이름 자동 승계는 금지다. 대표 이름만 보였다면 나머지 원문을 seller_confirmed로 저장하지 않는다. 기존 A→B 중지·legacy_unknown 차단·ID 없는 새 발견/옛 제안은 확정이며, 다음 한 건만 미결이다.

## 단 하나의 기획 질문 — 개발 총괄을 통해 확인

**같은 외부 ID·옵션 K에 A·B라는 이름을 판매자가 각각 실제 보고 확인한 뒤, 처음 나타난 별도 listing B도 그 B 승인 근거를 재사용할 수 있는가?** API 두 회 검토 이후 남은 이 쟁점만 코디네이터가 개발 총괄의 정책 확인+최종 검수 묶음에 넣는다. 이 워커는 기획/동료에게 별도 질문이나 원장을 만들지 않는다.

공통 예: 같은 판매자·판매 경로, 외부 상품 ID `P100`, 옵션 원문 `3kg`. 이름 A=`감귤 3kg`, 이름 B=`제주 감귤 3kg`. 과거 승인에서 listing L1(A)·L2(B)를 판매자가 각각 실제 보고 확인한 근거가 있는 경우다.

| 구체 사례 | 현재 확정/확인할 결과 | 영향 |
| --- | --- | --- |
| 사례 1: 기존 L1의 이름이 A→B로 변경. L2의 B 승인 근거는 이미 존재 | **확정:** L1은 자신의 승인 원문 A와 비교해 재확인필요, 그 새 주문은 매칭 필요, 기존 연결·기발주 보존. L2의 B 근거로 변경 중지를 우회하지 않음 | 기존 listing의 변화는 다른 구성원의 승인 이름과 같아도 판매자 재확인이 필요. 이 동작은 다시 질문하지 않음 |
| 사례 2: L1/L2는 그대로이고 아직 없던 L3가 이름 B·같은 K로 처음 도착 | **기획 확인 한 건:** L3가 L2의 입증된 B 근거를 재사용해 자동 연결할 수 있는가. 현재는 다중 이름 재사용 자동 적용/child 생성을 닫음 | 허용이면 신규 listing이 생성되어도 같은 확인을 반복하지 않음. 별도 재확인이 필요하면 그 안내/승인 근거 범위를 저장·API에 반영해야 함. 어느 결론도 현재 허용 정책으로 확정하지 않음 |

대표 이름 A만 표시했던 승인에는 애초에 B의 seller_confirmed 근거가 없으므로 위 사례2의 전제가 성립하지 않는다. B를 현재 이름으로 채워 넣거나 자의적으로 A/B 하나를 대표로 고르지 않는다. 이 질문은 오너 결정이라고 꾸미지 않고 BR-007의 신규 listing 수용 사례 확인으로 다룬다.

## R116 잠금·재생 조건과 남은 구현 검증

현재 권한/fence→접수별 namespace 잠금/digest→최초 실행만 seller 범위 모든 source ID순→대기 뒤 **별도 문장**에서 최신 집합 열거→영향 root 전부 rank/UUID 선잠금→모든 root 뒤 parent/child/비root 주문·이행 고정 테이블/ID순→집합/판 재대조→단일 commit이다. 새 root가 필요하면 중간에 추가 잠금하지 않고 쓰기를 끝내 처음부터 잡는다. source 비키 직렬화는 FOR NO KEY UPDATE 우선 검토, 키 변경/삭제·root FOR UPDATE는 별도 충돌 검증이다. 실제 호출/FK/지연 제약/trigger/공개·발주·취소 모드 표와 PG17 검증 전에는 전체 잠금 구현을 확정하지 않는다.

같은 접수는 현재 인가 뒤 구성/CAS/확인 만료보다 먼저 원 승인/적용판의 정제 결과를 재생한다. 지문은 K 복원 참조·최초 전제·확인/요청값, 다른 지문 동일키409다. 적용/사건/outbox/결과는 같은 transaction이고 공유 root는 그룹 실질 변경당 한 번 증분한다. 제한 역할 DML과 모든 수집·수기/엑셀·해제·자동 적용의 공통 경계 우회는 차단해야 한다.

## 별도 DB 구현 카드안 — 아직 원장에 만들지 않음

| 항목 | 제안 |
| --- | --- |
| 제목 | SCR-05 표시줄 승인 parent·listing별 적용 저장 구현과 기존 주문 참조 보존 |
| 담당·범위 | DB 설계: 후속 migration/schema dump/Kysely 타입·제약/RLS/제한 함수·보존 backfill·DB 시험/runbook. BE repository/query/transaction·seed/fixture·HTTP는 풀스택 별도 범위이며 소비 전환을 공동 인수 |
| 선행·입력 | T277-79 최종 같은 head 검수/main 병합, 기획 main38cbcbaf와 P2-NEW 수용 답/고정판, R114~116 조건, 별도 그룹 쓰기 API 개정판·구 client/경로 전환 계획. 지정 schema1810f11과 구현 시작 baseline 차이·migration/checksum·PG17 버전·CAS/멱등/G09-A/공개 선택판 입력 고정 |
| 산출 | 기존 migration 무수정의 확장/검증/전환 revision·parent/child 제약/fk_277·shape NOT VALID→검증→VALIDATE·P2 원문/출처·cursor/범위/정렬 C·재시작 backfill. 실제 호출→잠금 모드/순서/FK·지연 제약·trigger·공개/발주/취소 graph, schema-security·ACL/RLS·retention/파기 FK graph 영향/갱신과 복구/중단 runbook·실행 로그 |
| 검증 등급 | **후속 구현 V2 필수:** 저장 관계/공개 persistence type·권한/파기 graph/공통 시험 체인이 바뀌므로 통합 전 전체 DB suite·소비자 영향 검증1회. 수정 중 영향 V1. 이번 문서 계약은 V1 유지 |
| 공식 체인·CI | 새 제약/정책/경합/변이를 db:verify, 빈 DB/upgrade/backfill 재시작·구 writer 차단을 db:verify:migrations에 연결하고 파기 영향은 기존 retention suite로 확인. 같은 구현 head CI의 시험명·실행 수·성공 로그 필수. 파일 존재/검사0건 녹색으로 대체하지 않음(#61 재발 방지) |
| 추가 PG17 수용 | **같은 수의 주문 ID 교체**로 낡은 확인 거부, source 역순 입력 일괄 경합, 승인/해제 전후 새 listing, 자동 이름 근거 확대·옛 근거 새 판 승계 거부, 기존 A→B의 다른 구성원 근거 우회 거부/신규 다중 이름 정책, 출고·취소 경합, 접수 재생/확인 만료·중간 실패 rollback, source 역진입/새 root 중간 추가 금지, 직접 DML/구 writer 차단·backfill 재시작·역사 보존·공유 root 단일 증분 |
| 기존 정상/음성 | 두 식별 영역 복수 listing/자기 child 참조, tenant/source/옵션/배수/FK 부분NULL 거부, P1 확인/취소·P3 전체 퇴역/후속 연결 필요·해제만으로 과거 미발주 재지정 없음, legacy 미상/승인 사실·기발주/공개 선택판 보존·원문/C cursor·신구 client 인수 |
| 유일 방어 변이 | parent 영역별 UNIQUE·부모/주문/이름출처 CHECK·parent-child/listing/order 복합 FK·생성 원문/근거 일치 trigger를 하나씩 제거/완화하여 표적 음성 사례가 잘못 허용되는 것을 검출하고 복원 정상. 중복 guard가 유일 방어 검증을 가리지 않도록 제약별 사례/허용 SQLSTATE 연결 |
| 완료 기준 | 실제 PG17 빈 DB/upgrade·호출/잠금 모드/경합·정책/표적 변이·보안/파기 graph와 공식 체인/같은 head CI 증거, 신구 소비자 인수·등급2 검수/API·BE 인수. 기존 baseline 회귀 성공을 신규 모델/잠금 검증으로 대신하지 않음 |
| 운영·중단 | 운영 접속/DDL/backfill/배포는 오너 승인 뒤 DevOps 별도 실행. 미결 정책/입력 차이·구 API/직접 DML/역순 잠금 잔존·미상 이름 자동 승인·기존 승인 병합 필요·lock 예산 초과·과거 주문/이행 변경이면 중단·상류 반환 |

코디네이터가 P2-NEW의 한 건 기획 확인과 이 판 최종 검수를 개발 총괄에게 묶어 요청한다. 답한 입력 head·정책 근거·조건을 같은 브랜치에 반영하기 전 계약 확정·원장 완료·병합·DDL·writer/자동 child 개방은 하지 않는다. 새 API author의 별도 개정·실제 DB 구현/검증도 후속 개방 조건이다.

## 위키 경계

T277-75 완료 줄은 T277-73의 기존 flush 소유를 유지하고 이 PR에 복사/재대기하지 않는다. wiki/log.md·다른 주인 페이지는 직접 수정하지 않는다.
