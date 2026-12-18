# T277-79 R117·기획 #90 반영과 최종 검수 인계

판: 제안 7 · 주인: 데이터베이스 설계 · 상태: 검수89e5ba9e의 남은 잠금 순서를 R130 정본으로 수정, #90 main20e70fdb 반영·새 head CI/재검수 대기.
문서: [DB draft.15 §17](../contracts/DB.md#17-t277-79-표시줄-승인과-listing별-적용--제안검토-대기) · [변경안](T277-79-mapping-approval-draft.md) · [V1 기록](T277-79-mapping-verification.md) · [R117/이전 지정판 증거](evidence/T277-79-r117-inputs.json) · [제안5 지정판 증거](evidence/T277-79-policy-convergence-inputs.json) · [독립 검수 수정 증거](evidence/T277-79-independent-review-inputs.json) · [writer/정본·성능 인수](T277-79-writer-handoff.md) · [R130/기획 병합 대조](evidence/T277-79-lock-canonical-inputs.json).

## 인수한 판정과 지정 입력

R117은 DB headd6829856b4b066ce17ff7535e31d208673c991e0의 조건부 최종 검수다. 지난 7지적·C안/FK·P1 영향 주문 집합·P3 false422/구 writer 차단·잠금/소비자·V2 범위는 충분하다고 답했으므로 반복 질문/전면 재설계를 하지 않는다. 세 수정 조건과 뒤이은 해제 정책 답을 다음처럼 반영했다.

| 입력 | 소비·상태 |
| --- | --- |
| 기획 #90 이름 답 | 지정7f7ed64271a51bc67d0e7bc9206151b5c1f0b368의 BR-007④/TRN-MAP-02·05/SCN-MAP-09. 확인한 여러 이름으로 처음 들어온 listing의 자동 적용 허용. P2-NEW 미정은 해소 |
| 해제 효과 답·이전 판 | 지정5bc1f66eed1d0bf1e0c4a51eae10d428435a0380의 BR-007③④·TRN-MAP-07·SCN-MAP-09/10. 이름 답과 해제 미발주/열린 차수 제외 확정 근거. 당시 남긴 두 원본 대조 메모는 아래 최신판으로 해소 |
| 현재 기획 #90 | 최종 head938ec319·main20e70fdba420c5b8edbd7857becee149d55f9278 MERGED. head/main 파일 동일·투영/hash 일치. 이전df2157c8와 관련 정책/전이/사례 동일, 전체 파일 차이인 발주 양식 설명 두 문단/hash는 이번 의미로 확대하지 않음 |
| 종전 해제 서술 정정 | 기존 미발주 유지/재지정 없음은 R116 API 제안에서 온 제안3의 오류였음. R117이 미정으로 정정했고 이전 지정5bc1f66이 아래 복귀/제외/보호 정책을 확정. 현재는 미정이나 유지 정책으로 쓰지 않음 |
| 독립 검수 | 입력e01af5a816057d117fe64765f28a81913211b3d7·원본msg_8232ca5d537e/전달msg_e1e3d6a0a6ad의 조건부 승인. 이름 NULL shape·raw_name 테이블 간 검사·writer 전체 잠금/성능 관문·병합 API 비교 네 조건만 보완, 기존 합의 유지 |
| 현재 API | PR #83 headb0057d46·main288d6a72의 API/OpenAPI draft.10을 직접 대조. applyFuture 필수·기존 단일 쓰기/RowReceipt가 남아 있어 그룹 필드 제거/false422/구 client 차단은 별도 API 개정판 필요 |
| CI 복구 | DevOps 항목358 Done 전달과 e01af5a8 run49843440353 attempt2 completed/success·7잡/실제 PG17 baseline 실행을 직접 확인. 과거 attempt1 차단 기록은 당시 사실로만 보존하고 수정 후 새 head에 성공 승계하지 않음 |
| 남은 잠금 수정 | 검수89e5ba9e의 msg_9cda2bc87153에 따라 정본을 따르는 안 선택. T277-17 R130/기존 DB root 규약을 유지하며 source 선잠금 제안 철회. R114/R116 원문 JSON은 역사로 보존하고 현재 해석은 이 정본으로 대체 |
| 개인 경로 | 최초 입력 JSON의 workspace·flush 위치는 PR86/고정판·작업 명칭 참조로 대체. source blob/hash·원장 답·승인판/schema 비교는 보존. 새 증거에는 개인 홈 경로 없음 |

## 확인한 이름 목록의 최소 저장안

부모의 키/옵션/배수/출력 승인 사실은 불변이다. `mapping_approval_names` 한 관계가 parent별 확인 이름의 유일 원본과 최초 추가 사실을 겸한다. name_exact/C의 (seller,parent,name) UNIQUE, 같은 tenant parent/actor/receipt 귀속, sequence·승인 시각/기록 시각·출처(initial_link/reconfirm/legacy_verified)를 보존한다. 이름 집합 판은 parent 잠금 아래 sequence로 관리하며 기존 이름을 덮거나 일반 역할이 삭제하지 못한다. child 이름 id/snapshot은 둘 다 값인 known 또는 둘 다 NULL인 legacy_unknown만 별도 CHECK로 허용한다. MATCH SIMPLE 부분 NULL·known 근거 누락을 막는 진리표와 raw_name 이름=부모 원문의 테이블 간 일치를 강제할 제한 경로/trigger는 변경안 §3.1에 둔다. raw_name의 확인 목록은 부모 원문 하나뿐이다.

최초 연결 화면은 해당 줄의 상품명 원문 전체를 보이고 표시/확인 집합을 잠금 후 실제 집합과 대조해 저장한다. 새 listing은 활성 parent의 목록 중 하나와 정확히 같으면 자동 child·확인 이름 FK를 얻고, 처음 본 이름은 재확인필요다. 판매자의 TRN-MAP-06 확인만 이름을 append할 수 있다. 자동 child/현재 이름으로 목록을 넓히지 않고 같은 이름 재확인은 원 membership의 actor/시각을 바꾸지 않으며 행동은 event/receipt에 남긴다. legacy_unknown은 현재 이름으로 채우지 않고 같은 승인판 당시 원문을 입증한 제한 이관만 허용한다. 퇴역 parent의 이름은 역사 참조로 남지만 새 추가/자동 적용은 차단한다. raw_name 영역의 상품명 변화는 K 변화이므로 이름 추가로 기존 키에 합치지 않는다.

API author는 모든 원문 이름/확인 이름 목록·판 표시, 최초 전체 집합 확인, TRN-MAP-06의 명시 추가/receipt와 응답을 새 API·생성 타입·웹/가져오기 client가 소비하도록 개정해야 한다. 기존 대표 displayProductName 하나는 전체 이름 승인 근거가 아니다. 최신 TRN-MAP-05는 이름 목록 재사용을 같은 줄에 처음 들어오는 판매로 한정한다. 기존 listing A→B는 B가 목록에 있어도 재확인필요이며 자기 기존 연결은 보존한다.

## 최신 해제 효과와 원자성

확인 창에서 “미발주 n건이 매칭 필요로 돌아감·기발주 유지”를 보인 뒤 실행한다. 쓰기 전제에 영향 주문 ID 집합·주문/이행/열린 차수/전송 관련 판·현재 승인판·이름 목록 판을 결합한다. 같은 수라도 집합/전송 상태가 바뀌면 무변경·재확인, 취소는 업무 변경 없음이다.

| 대상 | 저장/소비 |
| --- | --- |
| 전송이 시작되지 않은 대상 주문·열린 차수 포함 | parent/현재 child 줄 전체 퇴역과 함께 현 mapping_rule_id/sale_option_id를 NULL·listing/source/원 주문 식별 유지, 매칭 필요 복귀. 열린 po_lines 종료/po_assignments 해제·po_exclusions 사유 매칭 필요·사건·receipt·공유 root 단일 증분을 같은 transaction으로 commit. 옛 snapshot은 발주 허가로 사용하지 않음 |
| 전송 시작 차수/기발주 | 주문의 기존 rule/옵션 FK·차수 membership·발주/이행 snapshot/참조 보존. 단순 미발주 여부로 변경하지 않음. 잠금 아래 현재 차수 상태·전송 시작 사건/Job/발주 판을 재대조하고 보호 판정을 실제 원본 필드/전이 인수표로 고정 |
| 이전 연결 이력·NULL shape | 해제 대상은 rule/옵션을 함께 비우고 rule 비NULL이면 listing/옵션 비NULL CHECK 유지. 변경 전 연결 tuple은 기존 fulfillment state_event의 새 nullable typed detail/FK로 보존하는 기술안. 현 state_events에 이 detail은 없으므로 후속 확장/귀속 guard/보안·파기 graph/변이 검증 필요. 보호 주문은 기존 fk_277로 퇴역 child를 계속 참조 |

P1/P3의 428/412·확인/집합 CAS·접수 재생 논리는 유지한다. 단일 도메인 잠금 순서는 **seller 범위 잠금(필요 시 root 단계 첫 잠금)→영향 root 전체(rank/UUID, 기존 order_items 포함)→Intake→line/source→아직 잡지 않은 종속 행**이다. seller의 모든 source가 필요해도 line/source 단계에서 취득하며 이전 source→root는 철회된 제안이다. 관련 writer의 같은 seller 범위 수단 참여·receipt FK 물리 부모 잠금·현재 역진입 미해소는 writer 인수표로 구분한다. seller 단위 직렬화의 성능은 후속 V2이며 보장하지 않는다. 새 그룹 applyFuture 제거/최초 false422·과거 접수만 구 200 Listing/RowReceipt 재생·새 구 경로 차단·그룹 결과/원자성은 별도 API author 개정/인수 조건이다.

## 두 원본 대조 메모 해소와 후속 DB 소비

지정df2157c8의 planning 원본과 SERVICE_SPEC 투영이 다음처럼 두 메모를 해소했다. 정책 공백으로 남기거나 별도 초기 전이를 요청하지 않는다. 실제 DB 전이/guard 인수·실행은 별도다.

| 확정 원본 | 저장 계약·후속 소비 |
| --- | --- |
| TRN-ORD-35·SCN-ORD-18 | 발주대기→매칭필요. 열린 차수 제외·사유 매칭 필요·옛 연결 발주 금지. 다시 연결하면 TRN-ORD-03으로 발주대기 |
| TRN-ORD-36·SCN-ORD-19 | 발주보류→매칭필요. 열린 클레임/보류 표시는 유지하며 클레임 종료만으로 발주대기에 보내지 않음. 재연결은 TRN-ORD-03을 소비하되 열린 클레임이 있으면 발주보류로 돌아감 |
| 두 주문 전이의 보호 조건 | 전송 시작 차수·기발주는 제외. 해제/전송/발주/취소·클레임 종료/재연결 경합에서 잠금 아래 최신 판을 대조하고 보호 참조/사건/receipt를 보존 |
| TRN-MAP-05·SCN-MAP-09 | 목록 비교는 같은 줄에 처음 들어오는 판매만. unknown-name 새 저장행은 재확인필요로 시작하고 새 주문은 TRN-ORD-02로 매칭필요. 줄은 연결됨·현재 parent 규칙을 유지하며 별도 초기 전이는 불필요 |
| TRN-MAP-05·SCN-MAP-07 | 기존 연결 판매의 A→B 변화는 다른 판매에서 확인한 B여도 중지·재확인필요. 자동 이름 추가/기존 연결 교체 금지. raw_name의 K 변화는 새 발견 줄+옛 제안 |

신규 unknown-name 때문에 줄 전체 parent를 퇴역하거나 다른 구성원의 연결을 바꾸지 않는다. Q03은 발견됨/제안있음 존재로 집계하므로 재확인필요만 또는 연결됨+재확인필요만 있는 줄의 연결 필요 수는 0이다. 현 DB의 listing_initial(발견됨)·기존 TRN-MAP-05 등록과 제한 생성/전이 경로는 이 저장행 시작 의미를 소비하도록 후속 구현에서 맞춘다. 새 임의 전이 ID/trigger 우회는 만들지 않는다. 현 schema에는 TRN-ORD-35/36 등록이 없으며 전이/guard·사건·mutation·fixture 인수와 실제 PG17 시험이 필요하다.

## 별도 DB 구현 카드안 — 기존 범위 유지·최신 두 정책 보강

| 항목 | 제안 |
| --- | --- |
| 제목·담당 | SCR-05 표시줄 승인 parent·listing별 적용 저장 구현과 기존 주문 참조 보존. DB 설계가 migration/schema/types·제약/RLS/제한 함수·backfill/DB 시험을, 풀스택이 API/쿼리/transaction/client·fixture 소비를 소유 |
| 선행·입력 | 기획 main20e70fdb·T277-17 R130 정본·TRN-ORD-35/36·TRN-MAP-05·TRN-ORD-03의 DB 소비 인수, R117 조건을 반영한 같은 head 최종 검수/계약 main 병합·현 head CI7잡 실제 성공. 지정 schema1810f11 대비 구현 baseline, 별도 신규 그룹 API/client 전환판·R114~117·CAS/멱등/G09-A/공개 선택판 고정 |
| 착수 관문 | [writer 인수표](T277-79-writer-handoff.md)의 실제 현재 경로/미구현 목록·필요 시 seller 범위 root 첫 잠금과 전체 root→Intake→line/source→나머지 종속 행으로 옮길 정렬/역진입 해소 계획·역할별 직접 DML 우회 차단·기존 NFR/lock 예산에 연결한 성능 관문 정의를 BE/DB/총괄이 인수하기 전 후속 schema PR 착수 금지. 실제 V2 실행은 구현 뒤 별도 |
| 추가 산출 | parent+이름 멤버십/불변 추가 이력·child 이름 FK/출처/NULL 쌍 CHECK·raw_name 제한 경로/등식 trigger·해제 현재 연결 NULL/이전 연결 typed event FK·열린 차수 제외/보호 참조 제약·이름/전송 판 CAS. 이름 추가/동일 이름/퇴역/legacy_unknown/backfill 재시작, schema-security·ACL·retention 파기 FK graph/복구 runbook |
| 검증 등급/체인 | 후속 V2 필수(공개 persistence 관계/권한/파기 graph/공통 시험 체인 변경), 수정 중 영향 V1. db:verify·db:verify:migrations·retention suite에 새 시험 연결, 같은 구현 head CI의 실제 시험명/실행 수/성공 로그 확인. 이번 문서 계약은 V1 유지 |
| SCN-MAP-09/06·MAP-05 범위 | 전체 이름 표시/정확값 UNIQUE·처음 온 known-name만 자동 child·unknown 저장행 재확인필요 시작/새 주문 매칭필요·줄 연결됨/parent 유지·Q03 재확인만 제외. 기존 A→B는 목록 B로 우회 거부·TRN-MAP-06 명시 append·같은 이름/같은 key 재생 무중복·자동 목록 확대/다른 parent·tenant/퇴역 추가/옛 근거 자동 승계 거부·legacy 미상 차단. 부모 원 승인 사실과 추가 actor/시각/receipt 보존 |
| SCN-MAP-10 | 미발주5건 확인/취소·매칭 필요 복귀·열린 차수 line 종료/assignment 해제·제외 사유/옛 연결 발주 금지, 전송 시작/기발주 보호·이전 참조/NULL shape·동일 수 다른 ID/전송 상태 변화412·해제/전송/발주/취소 경합·전체 rollback/receipt 재생·root 단일 증분 |
| SCN-ORD-18/19·TRN-ORD-35/36 | 발주대기/발주보류→매칭필요의 실제 전이 등록·guard/사건·열린 차수 제외·전송 시작/기발주 보호. 클레임 종료만으로 발주 재개 거부·재연결 TRN-ORD-03의 열린 클레임 유무별 발주보류/발주대기·해제/재연결/클레임 종료/차수 보호 경합을 공식 시험 체인에 포함 |
| 추가 정상/음성 | known id/snapshot 모두 값+유효 근거 정상, legacy_unknown 모두NULL 역사만 정상. id만NULL/snapshot만NULL/known둘다NULL/unknown둘다값·다른 tenant/parent·raw_name 불일치/복수 이름/퇴역 추가/원문 변경 거부. CHECK·raw 비교 trigger 각 유일 방어 표적 변이→복원 정상 및 기존 데이터 검증/VALIDATE |
| 관계 순회 색인 | parent 퇴역/해제는 seller+approval_id로 활성 child 전부를 찾으므로 `(seller,approval_id) WHERE retired_at IS NULL` 비유일 부분 인덱스 후보. listing 활성 UNIQUE와 목적이 다름. 후속 대표 query/EXPLAIN·fan-out/쓰기 비용 검증, 이번 index DDL 없음 |
| 정본 V2 보강 | 관련 seller 범위 동일 수단/참여·기존 item root80/Intake/line-source/종속 행 최초 잠금 trace, receipt FK/SET CONSTRAINTS·역순 source/root·공개/발주/취소·수집/자동 적용/수기·엑셀·이름 추가·purge 대 owner/등록/폐기 교차 경합. 신규 INSERT/같은 행 재잠금 구분·새 root 재열거/재시도. 현재 실제 실행 증거 아님 |
| 기존 범위 | FK 음성·같은/다른 source·역순 입력·승인/해제 전후 새 listing·실제 FK/모드/지연 제약/trigger/공개·발주·취소 호출 graph·source 앞 root/Intake 선행·Intake 뒤 기존 item 최초 잠금/새 root 뒤 추가 금지·직접 DML/구 writer 차단·이관/역사·공개 선택판 보호 유지 |
| 변이/인수 | parent UNIQUE/shape/복합 FK·이름 UNIQUE/append/child-name FK·event 이전 참조 FK/귀속·생성 일치 trigger의 유일 방어를 표적 변이→복원 정상으로 확인. 실제 PG17 빈 DB/upgrade·보안/파기 graph·공식 체인/같은 head CI·소비자 인수·등급2 검수 필요. baseline CI가 신규 제안 검증을 대신하지 않음 |
| 운영/중단 | 운영 접속/DDL/backfill/배포는 오너 승인 뒤 DevOps 별도 실행. 정책/전이 입력 불일치·구 경로/직접 DML/역순 잠금·자동 이름 승인·보호 주문 변경·lock 예산 초과면 중단·상류 반환 |

## 최종 검수·CI 경계

#90은 main20e70fdb 반영을 확인했다. 남은 선행은 새 수정 head 필수 CI7잡 실제 성공·개발 총괄 같은 head 재검수다. 직전89e5ba9e run50309062731의 성공은 이 새 head 성공으로 대체하지 않는다. 정상 자동 CI/필요한 동일 head 재실행만 기존 권한 안에서 확인하고 workflow/계정/예산/결제 설정은 바꾸지 않는다. 원본 msg_9cda2bc87153에는 선택안·실제 수정 줄/고정 head·CI 근거를 코디네이터가 답한다. 실제 신규 잠금/성능 V2와 운영 구현은 후속이며 원장 완료/계약 최종 확정/병합/DDL/개방은 하지 않는다.

T277-75 완료 위키 줄은 T277-73 기존 flush 소유를 유지하고 복사/재대기하지 않는다. 다른 주인 위키/기획 원본도 직접 고치지 않는다.
