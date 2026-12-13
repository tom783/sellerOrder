# T277-34 R61 조건부 승인 인계

출처: 개발 총괄의 원장 R61 답(msg_5df81975c2ad, requestId msg_503f2041cf75). 승인 입력은 브랜치 tom783/T277-34-account-lifecycle의 **d1517260023a32ff45a23c39696e59ec6fdb81dd**, docs/db/T277-34-account-lifecycle-draft.md와 evidence/T277-34-fixed-inputs.json, 고정 main99aa982·API5 e98b253·API6 8047184다. 개발 총괄이 ①②를 아래 조건으로 승인했으며 새 기획 확인/오너 결정은 필요 없다고 판정했다. 이는 실제 구현/시험/CI/병합 승인이 아니라 설계 사전 검토 결과다.

조정자가 R61 승인/조건을 원장과 항목 301에 기록한 뒤 이 파일을 전달한다. 같은 워커·같은 T277-34 작업 공간에서 계속한다. 새 워커나 T277-17 옛 워커를 사용하지 않는다.

## 1. 승인 조건 — 구현과 증거에 모두 연결

### 배포 fence

- auth_consent_snapshots·auth_consent_head는 배포 문서를 유일 원본으로 유지하는 수용용 fence다. 실제 약관 본문을 DB에 seed하지 않는다. 로컬 시험은 합성 manifest만 사용한다.
- head 교체는 **migration owner 또는 별도 배포 역할의 SECURITY DEFINER 함수 하나**로만 한다. auth/app은 읽기·공유 잠금만 갖는다. 직접 DML·PUBLIC EXECUTE·임의 활성화 우회가 없어야 한다. 사용한 함수 ACL/search_path와 실제 역할 부정 시험을 남긴다.
- fence 부재·digest 불일치는 새 동의/owner 발급 fail-closed다. runbook에 **web/worker 기동 전 fence digest = 배포 manifest digest 확인** 단계와 실제 확인 SQL을 적고 DevOps 인수 항목으로 표시한다. 조정자가 단계 끝에 이 항목을 넘기므로 네가 별도 봇 메시지/운영 실행을 하지 않는다.

### 잠금·판 경합

- DB.md 잠금 순서는 **BE user → 연결 → 세션 → fence 공유**다. head 활성화는 **head 배타만** 잡는다. 활성화에서 user를 역순 잠그지 않는다.
- A06은 실제 두 PG17 세션으로 활성화/제출 두 직렬 순서를 모두 검증한다. 하나의 연결/순차 흉내로 경합 통과라고 하지 않는다.

### 재동의·첫 효력·소비자

- 개발 총괄의 정확한 조건: **“재동의 false의 두 사건: 새 필수판에 대한 decline 사건으로만 기록하고, 이전 판 agree를 withdraw로 바꾸거나 signup_completed_at·선택 동의를 건드리지 않습니다. 현재 owner 재확인과 발급 guard는 현재 판 최신 action=agree만 인정합니다.”**
- 검토안의 제출 두 필수 boolean·agree/decline 기록을 이 조건 및 고정 API 의미에 맞게 구현한다. 이전 판 사건 수정/합성·선택 동의 변경은 금지한다. 조건/고정 API 사이 실제 불일치가 보이면 독자적으로 정책을 고르지 말고 관련 부분만 질문한다.
- first_effective_closure_request_id·accepted_at/due: **현재 운영 데이터가 없으므로 backfill은 빈 집합 확인과 불명 T 경로 차단 규칙 문서화**로 한다. 과거 요청/completed/migration now를 최초 T로 합성하지 않는다.
- G11 DB.md 확정 시 AUTH-1/T277-37 소비자에게 넘길 **한 장 변경 목록**을 작성한다: reconsent 세션 종류, source XOR, fence 확인/활성화 인수, 새 발급 상한, DB/BE 책임과 실제 검증/미실행. BE fixture 영향은 **R57 방식(풀스택의 독립 commit을 cherry-pick)**으로 처리한다. 영향이 있으면 파일·실패 근거·필요 조건을 조정자에게 묶어 보내고 직접 앱/BE fixture를 고치지 않는다.

### callback 배정 근거

- association_evidence_ref/verified_at/verification_revision은 같은 user/연결/generation CAS로 **한 번만 assigned**된다. verification_revision은 **고정 목록의 CHECK 또는 참조 테이블**로 제한한다.
- payload·sub·행 개수·조회 오류는 증거가 아니다. 불명/timeout은 ambiguous와 잠정 차단만 남기고 closure 시계를 만들지 않는다. 외부 진위/현재 연결 판정은 BE 책임이다.
- **실제 카카오 대조가 검증되기 전에는 배정 경로를 여는 실행 코드가 없어야 한다.** DB 구조/합성 검증을 실제 외부 검증·실행 허용으로 과장하지 않는다. A09의 누락/미허용 revision·다른 소속·불명/timeout·추측 배정 부정 시험과 소비자 인수 차단을 남긴다.

### 유지

- T277-27/29 보류, 전체 파기55000, 실제 전체 파기 증거 전 재가입 차단, auth_subject UNIQUE 완화 금지.
- 기존 migration5개 바이트 보존. 이미 확정된 R59/R60 7건은 빠짐없이 변경/실제 증거에 대응.
- 실제 운영/자격·연락처 키·서비스/운영 이미지·파기/백업·외부 연동 미실행 경계 유지. main 병합/운영 실행은 네가 하지 않는다.

## 2. 선택한 PR 순서

개발 총괄의 작은 PR 우선 권고를 적용한다.

1. **첫 PR은 R59/R60 guard·시험·책임 문서 보강만** 독립적으로 작성한다. 같은 워크트리를 사용하고 기존 커밋·검토 문서와 초안이 유실되지 않게 보존하되, PR diff에 G11 미구현 제안이 불필요하게 섞이지 않도록 통상 Git 작업으로 범위를 정리한다. 강제 push/무단 reset/기존 migration 편집 금지. 작업 공간이나 작성자를 새로 만들지 않는다.
2. 실제 PG17 정상/부정·guard 도달/메시지·CAN01 시각·다른 seller·이전 모든 run·down 메시지·upgrade/checksum/drift/소비자 영향 및 관련 전체 요구 검사를 수행한다. 동일 최종 source 필수 CI가 모두 녹색이며 run headSha=PR head인 링크를 확보하고 **개발 총괄 등급 2 검수용 merge-ready 결과를 조정자에게 보고**한다. 소스/검증 로그·기존5개 checksum·R59 1~7 대응표를 포함한다. 네가 병합하지 않는다.
3. G11의 R61 승인 조건 반영 설계·시험/인수 준비는 독립적으로 진행할 수 있다. **첫 PR의 main 병합은 조정자가 확인해 후속 입력으로 지정**한다. 그 뒤 같은 워커에 지시를 보내 G11의 다음 migration/별도 PR을 이어 간다. 작은 PR과 G11을 한 PR로 다시 합치거나 작은 PR ready만으로 원장/항목을 닫지 않는다.
4. G11 PR도 병합 전 최종 V2(설계 §6)와 동일 head CI를 남겨 개발 총괄 등급 2 검수를 받는다. 각 PR은 네가 checks/review 대응을 책임지고 ready로 보고한다. 같은 사유 V2 재실행 상한2회, 수정 중 V1 원칙을 유지한다.

원장의 R61 답은 승인 입력과 조건의 원본이다. 현재 답을 수용한 조건 반영 자체를 재승인 요청하지 않는다. 범위/정책/신뢰 경계가 달라지는 실제 문제가 생길 때만 조정자에게 질문한다.
