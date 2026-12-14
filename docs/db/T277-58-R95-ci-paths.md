출처: /Users/hellground/orca/workspaces/sellerOrder/T277-58-identity-db-tests@db/t277-58-identity-followups:0bdb4e8410bb38c106effe15fbd4618b9ca1b7b0(dirty) · R95 V1 source 132개 최종 바이트 일치 · PG17.12 · [대조 기록](evidence/T277-58-r95-source.json).

# T277-58 R95 — 실제 CI 명령의 행동 시험 복구

입력: [개발 총괄 조건부 검수](https://github.com/tom783/sellerOrder/pull/61#issuecomment-7703478076)와 R95 승인 수정 1~5. 초기 head `e75f72e`는 로컬 V2·변이 전용 진입점·CI 7잡이 성공했으나, 후속 시험이 실제 CI 명령에 연결되지 않아 병합 금지였다. 그 과거 실행·실패 자료는 삭제하지 않았다. 이번 수정에서 전체 로컬 V2는 세 번째로 실행하지 않는다. 현재판의 전수 근거는 새 PR head의 원격 CI이며 PR 본문에 run headSha·7잡 상태를 연결한다.

## 수정한 실행 연결

| 실제 CI package 명령 | 새 연결 | 실행 환경 |
| --- | --- | --- |
| `pnpm --filter @sellerorder/db db:verify` | `verify-local-identity-followup.ts --constraints` → layered·TEMPLATE | pg_dump/pg_restore 불필요 |
| `pnpm --filter @sellerorder/db db:verify:migrations` | `verify-local-identity-followup.ts --restore` → 실제 pg_dump/pg_restore | 기존 workflow가 준비한 PG17 래퍼와 공유 TMPDIR 사용 |

복원용 임시 파일은 고정 `/tmp` 접두 경로 대신 `tmpdir()` 아래에 만든다. 따라서 migration 단계의 TMPDIR 공유 마운트를 따른다. workflow·운영 설정은 수정하지 않는다. 기존 `db:verify:local-identity:mutations`는 추가 회귀용으로 유지하며 아래 CI 경로 검출을 대신하지 않는다.

## 실제 명령 경로의 변이 검증

V1 명령: `python3 packages/db/scripts/verify-local-identity-suite.py r95-ci-paths-v1-02 --task T277-58 --ci-paths --mutations`. `--v2`는 사용하지 않았다. 매 실행은 자신이 만든 PG17 socket 전용 클러스터의 새 합성 DB만 소비한다. 각 package 명령을 subprocess로 실제 실행하며, DB 연결 문자열은 출력하지 않는다.

정상 명령은 종료 0이어야 한다. 변이 명령은 종료 1과 **정확한 `LOCAL_IDENTITY_FAILURE` 보고**가 함께 있어야 한다. 보고의 stage=behavior·reason=allowed·probe·expectedCode가 모두 일치한 경우에만 검출로 센다. 허용된 쓰기에는 SQL 오류가 없으므로 `expectedCode`는 원래 거부의 SQLSTATE이며 실제 오류 코드로 가장하지 않는다. 함수 OID/ACL·제약 정의·행·gate의 복원 marker도 요구한다.

| 승인 항목 / 변이 | 실제 명령 | 정상 거부 | 변이 시 의도한 실패 |
| --- | --- | --- | --- |
| XID 검사 제거 | `db:verify` | 23514 / `so_local_identity_session_guard` | `LOCAL-XID` / behavior·allowed / expectedCode 23514 |
| 등록 OID 비교 제거 | `db:verify` | 42501 / `so_register_local_identity_database` | `OID-REGISTER-template` / behavior·allowed / expectedCode 42501 |
| lock OID 비교 제거 | `db:verify` | 42501 / `so_lock_local_identity_gate` | `OID-LOCK-template` / behavior·allowed / expectedCode 42501 |
| auth unregister EXECUTE 부여 | `db:verify` | 42501 / 해제 함수 실행 권한 | `UNREGISTER-GRANT-sellerorder_auth` / behavior·allowed / expectedCode 42501 |
| 등록 OID 비교 제거 | `db:verify:migrations` | 42501 / 등록 가드 | `OID-REGISTER-restore` / behavior·allowed / expectedCode 42501 |
| lock OID 비교 제거 | `db:verify:migrations` | 42501 / lock 가드 | `OID-LOCK-restore` / behavior·allowed / expectedCode 42501 |
| B08: proof UNIQUE 제거 | `db:verify` | 23505 / `seller_sessions_local_identity_verification_id_key` | `LOCAL-PROOF-UNIQUE` / behavior·allowed / expectedCode 23505 |

외부 변이는 DB 검증 전용 `DB_VERIFY_LOCAL_IDENTITY_MUTATION`으로 선택한다. 각 후속 fixture의 새 DB에서만 실제 DDL을 적용한 뒤, **기존 package 명령의 정상 거부 검사**가 실패해야 한다. migration 파일을 고치거나 소스 존재 검사로 검출하지 않는다. 외부 변이는 finally에서 원 함수/ACL/제약으로 복원하고 정상 명령도 다시 실행한다. UNIQUE를 복원할 때는 제약 이름·정의를 대조하며, 함수는 OID·ACL을 포함해 대조한다.

## 준비 오류와 다른 SQLSTATE의 분리

- 격리용 `DROP CONSTRAINT`는 `IF EXISTS`를 사용한다. B08에서 이미 제거된 UNIQUE를 준비 단계에서 다시 내리다가 실패하지 않고, 실제 `LOCAL-PROOF-UNIQUE` 행동 검사까지 도달해야 한다.
- trial의 준비와 행동 단계를 구분한다. 준비 실패는 stage=prepare로 남기며 변이 검출에 합산하지 않는다. 행동에서 SQLSTATE가 달라도 reason=unexpected_sqlstate로 남겨 검출과 분리한다.
- 음성 대조 `prepare-error`는 실제 PG 22012 준비 실패를 만든다. 결과는 prepare/mutation_setup이며 검출 수 0이다.
- 음성 대조 `unexpected-sqlstate`는 XID 가드가 23514 대신 22023을 내게 만든다. 결과는 behavior/unexpected_sqlstate·actualCode 22023이며 검출 수 0이다.
- 기존 회귀 변이 5개도 모든 예외를 검출로 세던 catch를 좁혔다. 정상 거부 검사에서 정확히 ‘거부되지 않음’ assertion이 발생한 경우만 세고, 준비 오류·다른 코드·가드 불일치는 실패로 전파한다.

## 증거와 현재 상태

| 기록 | 의미 |
| --- | --- |
| [V1-01 JSON](evidence/T277-58-r95-ci-paths-v1-01.json) · [로그](evidence/T277-58-r95-ci-paths-v1-01.log) | 첫 준비 오류 보존. db:verify는 성공했으나, 하네스가 migration 명령의 빈 DB에 미리 이관을 적용해 ‘빈 DB만 허용’(94≠0)에서 실패했다. 변이 검출 0이며 명령별 준비 조건을 교정했다. |
| [V1-02 JSON](evidence/T277-58-r95-ci-paths-v1-02.json) · [로그](evidence/T277-58-r95-ci-paths-v1-02.log) | 하네스 종료 0. 총 52명령 중 정상/준비 43개는 종료 0, 예상 실패 9개는 종료 1(실제 CI 경로 검출 7개·검출 수 제외 음성 대조 2개). 두 CI 명령은 각각 변이 전·복원 후 정상 종료 0이며, 추가 직접 회귀는 16/16이다. 자체 클러스터 종료 0. |
| [현재 source 대조](evidence/T277-58-r95-source.json) | 실행 source 132개가 최종 파일과 모두 동일하다. migration 10개는 PR52 기준판과 바이트 동일·추가 0이며, origin/main 대비 migration·schema·DB src·server src·apps·workflow 차이 0을 확인했다. |

기존 10개 migration·schema·DB src·API·운영 설정·CI workflow는 변경하지 않는다. 승인 main `7eaa146`을 인수한 뒤, push 시점의 문서 main `3ec4143`도 정상 merge했다. 후자는 문서·위키만 바뀌었고 실행 source 132개는 V1과 바이트 동일하다. 위키 충돌은 양쪽 원문을 union한 후 완전히 동일한 중복 사본만 제거해 서로 다른 줄은 모두 보존했다. 원 PR52 기준과 새 main을 혼동하지 않으며, PR diff의 소유 변경은 DB 전용 시험·package 연결·보고뿐이다. 정책·상품 기준 핵심 가치의 변경은 없다.

`wiki/log.md`의 다른 작업 세 줄(T277-59·T277-43·T236-71)은 이전 작업에서 **wiki-flush가 생성한 대기 기록**이다. 이번 검수 수정에서 임의 삭제·재작성하지 않고 그대로 유지한다. PR 본문에도 이 출처를 명시한다.

운영·스테이징·배포·별도 브라우저 검증은 미실행이다. e2e-smoke의 보류 확인을 실제 브라우저 통과로 부르지 않는다. PR 병합·원장/항목 종료·R95 재검수 요청은 조정자와 개발 총괄이 맡는다.
