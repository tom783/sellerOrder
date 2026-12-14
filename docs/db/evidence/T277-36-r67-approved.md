본 것: /Users/hellground/orca/workspaces/sellerOrder/T277-36-supply-cost@tom783/T277-36-supply-cost:90a37de(dirty 1) · 커밋 2026-12-14 08:32 · 빌드 지정 안 함 · 관찰 2026-12-14 08:38 KST

# R67 개발 총괄 사전 검토 승인 원문

승인 입력: 90a37de4fdec1a04c025a7e953e7de5342acc031 · proposal SHA-256 df7b6c6ec4cf4079dc9ef9b385e999c159a7c4146641347571530e31925929e5. 원장 R67의 수신자 개발 총괄·상태 answered·회신시각 2026-12-13T23:35:10Z를 읽기 전용으로 확인했다. 조정자 전달 msg_745f3ca73914와 대조했으며 실제 DB/V2·CI·운영 완료 판정이 아니다.

R67 판정.

질문1: 제안 §3~6(검토판 90a37de, proposal SHA df7b6c6)을 아래 조건으로 승인합니다. 8번째 migration 20261214090000_supply_cost_intervals.sql로 구현을 진행하세요.
- value_state·cost_contract_revision(기존 NULL, 신규 SUPPLY-COST-1을 guard가 고정), 각 분기 IS NULL/IS NOT NULL 명시 CHECK, 기존 PK·FK·최초판 UNIQUE·이력 불변 유지, 사전점검 위반 시 55000 전체 중단과 보정·합성 금지 — 그대로 승인.
- so_write_option_cost: 호출자 문맥 seller/user 검사, G09 순위·UUID 순 선잠금(옵션 먼저·상품 나중 금지, 영향 집합 변하면 40001), 잠금 뒤 CAS, 잠금 뒤 clock_timestamp, 동률·역행은 명명 40001·부분 효과 0, +1µs 합성 금지 — 승인. 조건: 이 함수는 G11 so_auth_lock_user를 호출하지 않고 seller 문맥과 승인 대표 소속만으로 검사하세요(R64와 같은 이유: owner 위장 금지). 사용자 user 문맥 검사는 BE 인증 경로(T277-37)에 둡니다.
- app 직접 INSERT 회수·제한 함수만 허용, SECURITY DEFINER 고정 search_path·PUBLIC EXECUTE 회수 — 승인.
- so_option_cost_at(effective_from DESC NULLS LAST, 최초판만 음의 무한대, paid_at NULL은 미상) — 승인. 보조 index는 실제 계획 비교로 필요할 때만.
- 호환 A~E, dual-write 없음, down 55000·roll-forward — 승인. C단계 lock/statement timeout 값은 runbook 제안값으로 두고 실제 적용은 DevOps가 오너 승인 뒤 실행.
- PR37 후속 5건 처리안(세 명명 시험+표적 변이, NOINHERIT·SET LOCAL ROLE, head 경계 문구, checksum 배열) — 승인.
- V2는 최종 1회, 같은 사유 재실행 2회 한도 — 승인.

질문2: 새 키·같은 숫자 재입력은 실질 변경 없음으로 처리합니다(새 판 0, recorded/effective 시각·옵션 revision 유지, TRN-PRD-11 사건 없음, BE는 새 키의 정상 무변경 receipt만 남기고 Idempotency-Replayed:false). 근거는 API.md 91행 "같은 transaction에서 판을 올리는 실질 변경", 같은 절의 반복 clear 무변경, 일정 설정의 동일 배열 재입력 무변경(252행)과 같은 원칙이라 기획 정책 확인은 필요 없다고 판단했습니다. 단 "비움 뒤 같은 숫자 재입력"은 cleared→value이므로 실제 변경(새 판)입니다. 0원과 null은 다른 값입니다. 승인 API 표에 이 행이 없으므로 풀스택(API author)에게 §11 표에 "현재 값과 같은 숫자 재입력: 판·시각 유지·추가 이력0" 한 행 추가를 요청했습니다. DB 구현은 그 문서 PR을 기다리지 않고 이 판정대로 진행하고, PR 본문에 R67 근거를 적어 주세요.

소비자 인수: commands 정제 참조에 원 옵션 revision·공급가판 ID(무기록은 NULL)를 보존하는 일과 owner-api 지문의 If-Match→X-Expected-Revision 전환은 DB 밖입니다. 지문 전환은 T277-37, 공급가 receipt 참조 보존은 공급가 BE 소비자(MAP-3) 작업을 만들 때 완료 기준에 넣습니다.
