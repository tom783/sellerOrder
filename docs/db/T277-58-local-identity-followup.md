출처: `/Users/hellground/orca/workspaces/sellerOrder/T277-58-identity-db-tests` · 브랜치 `db/t277-58-identity-followups` · 최종 V2 source `ceaa8626c020180891fd3121c55d76565bff641c`(clean) · PG17.12 · 2026-12-14 23:57 KST. 최종 문서/증거 추가 후 소스 바이트 대조는 [기록](evidence/T277-58-final-source.json)에 남겼다.

**과거 기록:** 위 출처와 아래 V2 결과는 PR61 초기 head `e75f72e`의 기록이다. R95에서 CI 경로 누락이 확인돼 초기 head는 병합 금지 판정을 받았다. 현재 수정·검증은 [R95 CI 경로 복구 보고](T277-58-R95-ci-paths.md)를 따른다. 과거 V2를 수정 후 소스의 검증으로 재사용하지 않는다.

# T277-58 시험용 신원 DB 후속 검증

입력은 [개발 총괄 PR52 병합 코멘트의 후속 1~5](https://github.com/tom783/sellerOrder/pull/52#issuecomment-7702762664)이며, [PR52 병합판](https://github.com/tom783/sellerOrder/commit/91f236aee2d415f18e2f4706cbdee6c1439b326d)에서 새 브랜치를 만들었다. 원격 main을 fetch해 이 기준판의 포함을 확인했다. 기존 10개 migration·schema·타입·앱·서버·workflow는 변경하지 않았다. 새 migration도 없다. 정책·저장 의미·핵심 가치에 대한 변경은 없다.

## 행동과 변이의 대응

정상판은 표의 SQLSTATE와 가드/제약을 정확히 확인하고 거부 후 행 수와 gate가 그대로인지 검사한다. 변이판은 예외를 검출 근거로 삼지 않고, 금지된 쓰기가 **실제로 성공하고 SET CONSTRAINTS ALL IMMEDIATE까지 통과**하는지 검사한다. 각 변이 뒤 transaction 전체를 rollback한 후 함수 OID/ACL/본문·제약·트리거·행 수·gate를 원판과 대조하고 정상판의 거부를 다시 확인한다.

| 후속 | 행동 시험 | 제거한 방어/변이 | 정상판의 정확한 거부 | V1·최종 V2 실제 검출 |
| --- | --- | --- | --- | --- |
| 1 | 실제 TEMPLATE 복제 후 원 DB를 다른 이름으로 보존하고 복제 DB에 원래 이름 부여. gate 이름은 같고 실제 OID만 다름을 조회 | 등록 함수의 `AND database_oid=db_oid` 삭제(:62) | 42501 / `so_register_local_identity_database` | OID-REGISTER-template: 잘못된 gate로 등록 성공, 검출 |
| 1 | 위 복제 DB에서 제한 auth 역할로 새 local user 삽입 | lock 함수의 OID 비교를 false로 교체(:77) | 42501 / `so_lock_local_identity_gate` | OID-LOCK-template: user 1행 생성, 검출 |
| 1 | 실제 pg_dump/pg_restore로 같은 이름의 새 DB를 만들고 gate 원 OID 보존 확인 | 위 등록 OID 비교 삭제 | 42501 / 등록 가드 | OID-REGISTER-restore: 잘못된 gate로 등록 성공, 검출 |
| 1 | 위 복원 DB에서 local user 삽입 | 위 lock OID 비교 삭제 | 42501 / lock 가드 | OID-LOCK-restore: user 1행 생성, 검출 |
| 2 | commit된 proof ID·옛 XID를 그대로 재사용하고 **서로 다른 새 세션 ID**로 owner 발급 | session guard의 XID 비교만 false | 23514 / `so_local_identity_session_guard` | LOCAL-XID: 새 ID와 옛 proof를 가진 세션 1행, 검출 |
| 3 | 같은 결과 세션에 새 proof 추가 | result_session_id UNIQUE 삭제 | 23505 / `local_identity_verifications_result_session_id_key` | RESULT-SESSION-UNIQUE: 같은 결과의 proof 2행, 검출 |
| 3 | 같은 proof로 서로 다른 새 세션 ID 발급 | local_identity_verification_id UNIQUE 삭제 | 23505 / `seller_sessions_local_identity_verification_id_key` | LOCAL-PROOF-UNIQUE: 같은 proof의 세션 2행, 검출 |
| 3 | local 원인이 없는 receipt 발급 owner를 새 proof 결과로 지목 | `local_identity_result` constraint trigger 비활성화 | 23514 / `so_local_identity_result_guard` | RESULT-GUARD: 역참조가 어긋난 proof 1행, 검출 |
| 4 | 실제 NOINHERIT·NOSUPERUSER·NOBYPASSRLS·NOCREATEDB·NOCREATEROLE LOGIN 5개에서 역할 활성/RESET ROLE 각각 unregister 호출, owner 역할 상승도 거부 | auth에 EXECUTE 부여 및 PUBLIC에 EXECUTE 부여를 각각 시험 | 42501 / `permission denied for function so_unregister_local_identity_database` | UNREGISTER-GRANT-auth/PUBLIC: gate가 0행으로 바뀜, 각각 검출 |
| 5 | **새 local proof와 기존 signup receipt**라는 서로 다른 두 원인으로 owner 발급 | `session_issuance_source_xor` 삭제 | 23514 / `session_issuance_source_xor` | SOURCE-XOR: 두 원인을 함께 가진 세션 1행, 검출 |

새 후속 변이 **11/11**, 기존 회귀 변이 **5/5**, 합계 **16/16**을 검출했다. 기존 LOCAL-XID 시험은 PK 충돌과 다른 가드에 가려질 수 있어 삭제하고 새 격리 시험으로 대체했다. 기존 두 원인 시험에도 XOR 제약 이름 확인을 추가했다.

## 겹 방어의 책임 격리

시험 준비의 DDL은 전용 합성 DB에서만, 각 시험 transaction의 rollback 범위 안에서 수행한다. 정상 대조와 변이에 동일한 격리를 적용하며 격리 자체를 변이 검출로 세지 않는다.

- XID: 기존 proof의 result_session_id를 새 세션 ID로 맞추는 동안 불변 verification 트리거를 비활성화하고 세션의 proof UNIQUE를 내려 타깃·중복 방어를 격리한다. 기존 proof ID·옛 transaction_id는 유지하고 옛 XID ≠ 현재 XID를 조회한다. 지연 FK는 유지하며 변이판의 새 세션이 이를 충족한다. 따라서 PK/결과 ID/UNIQUE에 의한 거부가 아니다.
- 결과 세션 UNIQUE: result_guard만 비활성화하고 기존 실제 결과 세션으로 FK를 충족한다. 정확한 UNIQUE 하나의 책임을 확인한다.
- proof UNIQUE: session_guard만 비활성화한다. 새 세션 ID를 사용하고 기존 proof에 대한 FK는 유지한다. 기존 proof INSERT의 result_guard가 재실행되는 효과와 혼동하지 않는다.
- result_guard: 두 UNIQUE와 session_guard를 모두 유지한다. receipt 발급 owner는 local proof 원인이 NULL이므로 결과 ID 중복이 없고 지연 FK도 성립한다. 역참조 가드 하나가 거부한다.
- XOR: 이미 소비된 signup receipt의 UNIQUE만 내려 원인 수 제약의 책임을 격리한다. 새 proof의 ID·결과 ID·XID·시각·연결은 모두 일치하며 FK·result_guard는 유지한다.
- unregister: 정상판은 실제 제한 LOGIN 5개의 활성 역할과 PUBLIC만 사용하는 원 LOGIN에서 모두 확인한다. ACL 변이는 owner의 시험 transaction 안에서 추가한 후 auth 및 NOINHERIT 제한 LOGIN 역할로 실행한다. ACL·gate를 포함해 전부 rollback한다.

## 실행 기록

환경: PostgreSQL **17.12**, Node **26.15.0**, pnpm **12.29.0**. 실행별 새 `/tmp/sellerorder-t27726-t27744-*` 클러스터·Unix socket·TCP 수신 없음·host reject를 사용했다. 기존 PG17 설치의 바이너리만 재사용했으며 타 작업자의 서버/포트/DB는 건드리지 않았다. 자체 클러스터는 매번 finally에서 fast 종료했다. 연결 문자열은 기록하지 않았다.

명령: `python3 packages/db/scripts/verify-local-identity-suite.py v1-04 --task T277-58 --mutations` (Node26/PG17 bin을 PATH에 지정).

| 실행 | 결과와 후속 |
| --- | --- |
| [V1-01 JSON](evidence/T277-58-v1-01.json) · [로그](evidence/T277-58-v1-01.log) | 종료 1. 시험 fixture UPDATE의 지연 FK 이벤트가 남아 트리거 재활성화 DDL이 55006으로 거부됐다. 재활성화는 전체 rollback에 맡기도록 교정했다. |
| [V1-02 JSON](evidence/T277-58-v1-02.json) · [로그](evidence/T277-58-v1-02.log) | 종료 1. PUBLIC 변이의 정상 대조에서 관리자 RESET ROLE을 사용해 superuser가 실행됐다. NOINHERIT 제한 LOGIN 역할을 명시해 PUBLIC만의 권한으로 교정했다. 제품 권한 결함은 아니다. |
| [V1-03 JSON](evidence/T277-58-v1-03.json) · [로그](evidence/T277-58-v1-03.log) | 종료 1. OID user INSERT의 같은 placeholder를 uuid/text로 따로 추론해 42P08. 명시적 uuid→text 변환으로 교정했다. 정확한 SQLSTATE 대조가 준비 오류를 검출했다. |
| [V1-04 JSON](evidence/T277-58-v1-04.json) · [로그](evidence/T277-58-v1-04.log) | **13명령 모두 종료 0**. 기존 정상 경로·변이 16/16·후속 정상 행동·실제 경합·직전판 upgrade·클러스터 종료를 확인했다. 기존 mutation 진입점은 새 11개 변이도 실행한다. |
| [V2-01 JSON](evidence/T277-58-v2-01.json) · [로그](evidence/T277-58-v2-01.log) | clean source `4aa1f78`에서 **31명령 모두 종료 0**, 변이 16/16. 전체 DB/이관/보관·schema/type·lint/typecheck/unit·integration/contract·build·기획/CI 분류·종료까지 확인했다. 아래 CI 호환 연결 교정 전 판이므로 최종판 V2와 구분한다. |
| [최종 V2-02 JSON](evidence/T277-58-v2-02.json) · [로그](evidence/T277-58-v2-02.log) | clean source `ceaa862`에서 **31명령 모두 종료 0**. V2의 package 명령 연결·변이 16/16·전체 DB/이관/보관·schema/type·lint/typecheck/unit·integration/contract·build·기획/CI 분류·자체 클러스터 종료를 확인했다. integration 27/27, contract 118/118이다. |

초기 연결의 한계(R95에서 교정): 당시에는 V2 `--mutations`에만 연결해 실제 CI가 후속 시험을 실행하지 않았다. 현재는 **db:verify → layered·TEMPLATE**, **db:verify:migrations → 실제 dump/restore**로 나눠 연결했다. 복원 시험은 `tmpdir()`를 사용해 후자 단계의 공유 TMPDIR와 pg_dump/pg_restore 래퍼를 소비한다. workflow와 운영 설정은 변경하지 않는다. 초기 head의 7잡 성공도 이 누락을 해소한 증거가 아니다.

최종 명령: `python3 packages/db/scripts/verify-local-identity-suite.py v2-02 --task T277-58 --v2 --mutations`. 첫 V2 뒤 연결 교정과 승인 main `4fb633b`를 정상 merge로 인수해 V2를 한 번 재실행했다. 최종 실행 이후 DB/앱/검증 소스는 수정하지 않았으며, 기존 10개 migration·schema·타입은 기준판과 바이트 동일하다. JSON의 원 출력은 보존하고 텍스트 로그는 줄끝 공백만 정리했다.

원격 CI는 PR 본문에 최종 head·run headSha·7잡 상태를 조회해 연결하며, 로컬 V2를 CI 성공이라고 부르지 않는다. 개발 총괄 독립 검수와 병합은 조정자에게 인계한다. 원 PR52의 실행 기록은 이번 통과 근거에 합산하지 않는다. 이번 후속의 별도 앱 HTTP·실제 카카오·브라우저·운영/스테이징·배포 검증은 미실행이다. V2에 포함된 기존 서버 HTTP 회귀 결과는 다섯 DB 후속의 행동 증거로 대신 쓰지 않는다. `e2e-smoke`의 보류 확인은 실제 브라우저 통과로 부르지 않는다.

위키 한 줄 제안: 시험용 신원 DB의 OID 귀속은 같은 이름의 TEMPLATE·dump/restore에서 행동으로 검증하며, 겹 방어는 다른 가드를 격리하고 정확한 SQLSTATE·제약/가드와 변이의 실제 허용 효과를 함께 확인한다.
