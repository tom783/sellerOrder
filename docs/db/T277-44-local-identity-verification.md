# T277-44 시험용 신원 DB 검증 기록

승인: 개발 총괄 R74, 조사 입력 `756171b` §1~8. 기존9개 migration checksum은 [입력](evidence/T277-44-inputs.json)에 고정했다. 현재 새 migration은 `20261214140000_local_identity.sql` 하나이며 다른 작업 공간/운영 DB는 수정하거나 접속하지 않았다.

| 구분 | 실제 결과 |
| --- | --- |
| 스키마 V1 | [schema-v1-01](evidence/T277-44-schema-v1-01.json): 실제 PG17.12, 빈 DB10개 revision 적용·94개 table/schema/권한 snapshot·catalog 타입 생성 성공 |
| 첫 영향 시험 실패 | [identity-v1-01](evidence/T277-44-identity-v1-01.json): 사건만 남긴 시험의 기대23514보다 지연 FK23503이 먼저 실행되어 assertion 실패. DB 제약은 거부했고 시험의 실제 제약 순서/기존 digest23514 기대를 정정했다. 실패 기록을 보존한다. |
| 영향 시험 | [identity-v1-02](evidence/T277-44-identity-v1-02.json): 제한 LOGIN signup/owner/reconsent·동의/교체·실제 두 세션 gate/동일 확인/fence/종료 경합·직전9→10 upgrade/오염 preflight 모두 종료0 |
| 표적 변이 V1 | [mutation-v1-01](evidence/T277-44-mutation-v1-01.json): gate·namespace·OIDC 교차·같은 xid·결과 역참조·현재 접근 gate의6개 변이 각각 검출, 원 함수/OID/ACL 복원 후 정상 대조 재확인 |
| 마지막 영향 범위 | [final-target-v1-01](evidence/T277-44-final-target-v1-01.json): 추가 역할/로그아웃/두 원인/발급 시각·변이·경합·9→10 upgrade까지 모두 종료0 |
| 첫 V2 실패 | [v2-01](evidence/T277-44-v2-01.json), source `62f4f79`: 변이6/6·전체 db:verify·schema/type 대조는 종료0. db:verify:migrations의 기존 R58 최신 이력9 고정 assertion에서 실제10과 불일치해 종료1. 이후 보관/정적/서버/빌드는 미실행이며 전수 통과가 아니다. 클러스터 종료0 |
| 이관 기대값 교정 V1 | [upgrade-v1-01](evidence/T277-44-upgrade-v1-01.json): R58/R59의 전체 최신 history는 실제 파일 수로, 과거 공급가7→9/공개8→9는 원래9개 checksum 대상에 고정했다. 기존 보존 assertion은 유지하며9→10 추가는 전용 시험으로 검증한다. 교정4시험+local upgrade+initial up/down/up/자료 upgrade·schema/type 모두 종료0 |
| 최종 V2 재실행 | [v2-02](evidence/T277-44-v2-02.json)·[로그](evidence/T277-44-v2-02.log), clean source `6332604`: 실제 PG17.12·Node26.15.0·pnpm12.29.0, **31명령 모두 종료0**. 변이6/6·전체 db:verify·migrate/bootstrap/initial·보관/restore·schema/type·lint/typecheck/unit·서버 integration/contract·build·기획/CI 분류 시험 포함. 자기 클러스터 종료0. 첫 V2 실패와 구분하며 같은 사유 세 번째 전수 실행은 하지 않는다 |
| source 보존 | [최종 source](evidence/T277-44-final-source.json): 시험 source122개·기존 SQL9개 checksum이 실행 후 파일과 모두 일치. SQL·앱·DB 시험 구현을 바꾸지 않고 결과 문서/증거만 추가 |
| 비밀값 검사 | [native gitleaks V1](evidence/T277-44-security-v1-01.json)·[최종 증거 포함 재검사](evidence/T277-44-security-v1-02.json): tracked/승인 변경 파일을 별도 임시 폴더에 복사해 검사, 각각 exit0·탐지0. 예외/검사 기준 추가 없음 |
| PR/CI/병합 | 후속 원격 조회에서 선행 [T277-37 PR45](https://github.com/tom783/sellerOrder/pull/45)의 open 상태/head `388259c`를 확인했다. 선행 병합 전이므로 이 DB PR을 열지 않았고 이번 source의 원격 CI7잡/main 적용은 미실행 |

검증 환경은 매번 새 `/tmp/sellerorder-t27726-t27744-*` 클러스터·Unix socket 전용·TCP listen 없음·host reject·합성 데이터다. 실제 DB 이름/서버17버전/Unix 접속을 기존 isolated-verification helper가 확인한다. 제한 LOGIN은 NOINHERIT·NOSUPERUSER·NOBYPASSRLS·NOCREATEDB·NOCREATEROLE이며 매 transaction SET LOCAL ROLE을 쓴다. 각 실행 finally에서 자기 클러스터만 fast 종료하고 exit을 남긴다. 연결 문자열/secret을 로그에 출력하지 않는다.

배포 도구가 추가한 텍스트 로그의 줄끝 공백만 저장 전에 정리했다. JSON의 명령·exit·원 stdout/stderr 문자열과 시험 결과는 수정하지 않았다.

L01~L10 대응은 [승인 입력 시험표](../tech/T277-44-local-identity-db-review.md#6-pg17-검증-계획--현재-전부-미실행)를 역사 입력으로 보존한다. 현재 구현의 gate는 local 분기에만 추가되며 upgrade 시험은 기존 함수 전체 OID/ACL/본문을 대조하고 `so_auth_current_connection`의 한 local 분기를 제거하면 기존 본문과 바이트가 같은지 확인한다. 기존 OIDC는 gate 없는 DB에서 성공한다. 기존 공급가/공개 주문·가입/재동의 본문은 수정하지 않았다.

운영·staging 실제 DB 이름은 INFRA/PROJECT에 없어 R74②의 실제 비중복 대조가 미해결이다. [인계 문서](T277-44-local-identity-handoff.md)에 허용 정규식/실제 원본 부재와 운영 기동 전 local user·연결·확인 사건0 검사까지 기록했다. 앱 HTTP·실제 카카오·production/cloud404/loopback·운영·전체 파기/백업 잔존은 이 DB 시험 결과가 아니다.
