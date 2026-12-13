출처: 고정 main a8fedb385ca0f2ea2cd443748bdeff350e6fd97d·기획 PR34 merge55086b6/SERVICE_SPEC·planning·CI_PLAN draft-6·R58/DevOps 인계. 이 문서는 작은 후속의 DB 검증이며 PR32/796d163의 이전 CI와 구분한다.

# T277-17 R58 후속 검증·소비 인계

범위는 DB draft.8/TRN-ORD-34 추가 migration, preflight의 전역 조회 실패 처리, same-SHA migrate runbook이다. T277-34 계정 구현·API/BE runtime·CI/인프라는 변경하지 않는다. [고정 입력/기존4개 checksum](evidence/T277-17-r58-inputs.json)을 보존했다. source 원문은 `git show a8fedb3:<path>`로 재현한다. 새 migration은20261214043600_unmatched_cancel.sql이다.

## 승인 전제와 실제 보장 경계

| 근거 | DB/소비자 대조 |
| --- | --- |
| 고정 planning TRN-ORD-34·SERVICE_SPEC:543/SCN-ORD-17:915 | fulfillment/매칭필요→이행중단 카탈로그1행. actor=system·판매처 취소 완료·발주 전송 전 |
| PR34의 CAN01·SERVICE_SPEC:619·BR009:241 | 유효 run의 중단/원 시각을 같은 transaction에 기록. 기존 R51의 typed channel/collection_confirmation·사건과 stopped_at 일치·취소완료 교차축을 그대로 사용 |
| 신규 so_unmatched_cancel_event | 같은 seller/item의 channel cancel/취소완료·system CAN01/같은 transaction, actor system·현재 run과 내부 저장된 발주 전송 사실 부재를 확인 |
| 기존 so_event_guard/so_state_event_required·tenant FK | 허용 from/to·상태 version·같은 transaction 사건/대상/소속을 유지. 새 guard가 기존 조건을 완화하지 않음 |
| R58 BE 선잠금/동결 판 | so_lock_mutation_roots로 변경 전 잠금, batch판은 잠금 뒤 대조. 외부 최신 취소 상태/불명 효과·재조회·발주 경쟁 차단은 BE. DB의 사후 제약만으로 이 실행 경합을 검증했다고 쓰지 않음 |
| 상품 매칭 필요 예외 | 같은 판매처·상품ID·옵션의 매칭필요 잔여0 판단과 기존 EXC04/07/11/12 자동 해소는 BE. 새 EXC/카운터/금액·보관 정책 없음 |

## V1 실제 확인

[개발 명령/stdout/stderr/exit](evidence/T277-17-r58-development.json)에 실패와 교정을 함께 보존했다. DB명 숫자/fixture tenant 문맥/기존 ORD02 ID·event version/정책 대상 범위·dbmate의 `(55000)` 표현을 바로잡았고 엔진 guard/격리 regex/권한을 낮추지 않았다. 최종 실행에서 다음을 통과했다.

- system CAN01+ORD34·현재 유효 run·판매처 제공 시각과 확인 수집 fallback의 실제 commit/가림 시계.
- 사건/원 시각/typed 출처/유효 run 누락·시각 불일치·owner actor·CAN 원인 없음/owner·잘못된 선행·저장된 전송 사실·tenant 교차 거부/rollback.
- 실제 직전4개→5개 upgrade, 기존 카탈로그180행·함수 OID·기존 사건 보존과 신규1행·history/재실행·schema/security/type89 일치.
- 다른 seller에만 중단 시각 위반이 있는 선행3개 합성 자료에서 기존 app 사전점검의 가짜0 재현. 새 preflight는 실제 non-superuser app/owner/cleanup 모두42501로 실패하고 row_security를 복구. 승인된 격리 전역 조회자는55000, psql ON_ERROR_STOP은exit3, 원 위반 자료는 보존.
- 기존 migration 내부 조사는 해당5개 관계의 owner `migration_owner USING(true)/WITH CHECK(true)`로 전역 행을 읽어 실제 R51 위반55000/history3·DDL rollback. NOBYPASSRLS라는 속성만으로 내부 조사가 숨겨졌다고 판정하지 않았고 과거4개 파일은 무변경.
- 시험용 임시 LOGIN은 격리 환경에서만 만들고 모두 제거했다. NOLOGIN 그룹·운영 LOGIN/자격/비밀을 만들거나 바꾸지 않았다. V1 소유 PG는 정지했다.

## V2 최종 계획과 증거 경계

공개 DB 계약/전이 카탈로그 추가이므로 V2다. 최종 source의 새 PG17 격리 환경에서 clean/history/checksum/drift/down55000·실제 직전4revision 자료 upgrade/기존 행·카탈로그/OID·tenant·정상/부정·권한/전역 집계·psql 실패 전달/rollback·재실행·schema/security/types를 실행한다. 새 guard의 다른 전이 영향은 기존 G09 제약/역할·경합과 실제 BE foundation/계약 회귀·필수 CI로 확인한다. 과거 동결 판 전수는 별도로 이유 없이 반복하지 않는다. 같은 사유 V2 재실행은2회까지다.

[runbook](T277-17-core-runbook.md)의 DBROOT/변경 불가 snapshot·Node/pg/PG17 dump·same-SHA image/구 writer 정지·roll-forward를 인계한다. 실제 운영 migrate 이미지/번들·전역 실행 신원·LOGIN 명명/schema role집계 정합·secret/KEK·운영 적용/복원은 미검증이다. db:types:check는 같은 배포 SHA CI의 실제 실행 성공으로 대체하며 문서 생략/0건 녹색을 대신 쓰지 않는다.

PR32의7SUCCESS/contract117/BE16은 이전4개 판 증거로만 [기존 기록](T277-17-core-verification.md) 마지막 절에 갱신했다. 새 후속의 head/run은 별도로 기록한다. G09 D/E/F/G/I/J/K/L·다른 revision DTO·27/29·전체 기록/계정 파기55000·실제 전체 파기 전 재가입 차단은 유지하며 전체 T277-17 완료/제외를 선언하지 않는다.

핵심 가치 점검: 상품/옵션/판매 계층·금액 의미를 바꾸지 않는다. 연결 전 주문을 가짜로 매칭하거나 숨기지 않고 승인된 취소 사실/시계를 보존한다. 예외 영향 범위/자동 해소 실행은 BE 소비자에게 인계한다.


## 최종 source c62a195의 V2 결과

[고정 입력·source SHA/명령·exit](evidence/T277-17-r58-v2-inputs.json), [stdout/exit](evidence/T277-17-r58-v2.log), [원 stdout/stderr](evidence/T277-17-r58-v2-commands.raw.json)에 기록했다. 새 소유 PG17.12/Node26.15.0/pnpm12.29.0/dbmate2.39.0에서 **23개 상위 명령 모두exit0**이다. 부정 SQL/psql의 기대55000/42501/exit3는 별도 assertion으로 확인했으며 실패를 성공으로 치환하지 않았다.

| 실제 최종 검증 | 결과 |
| --- | --- |
| clean/history5/기존4byte·checksum/재실행·DDL/ACL/default ACL drift·최신 down55000 | 종료0 |
| 기존52/G09직접22·실제 최소 역할/두 세션 경합 | 종료0·새 trigger가 다른 전이를 바꾸지 않음 |
| R58 정상 판매처/확인 수집 시각 commit·사건/출처/시각/run/actor/선행/전송 사실/tenant 부정 | 종료0·기존 app 권한 그룹에서 쓰기/현재 role 확인, 전체 DB 제약 유지 |
| 실제 직전4revision→5와 비어 있지 않은 기존 사건 | 기존180개 catalog행·함수 OID/ACL/보안 metadata·원 사건 전필드 보존, 신규1행·schema/security/types89·재실행 일치 |
| 다른 seller 위반/실제 non-superuser app·owner·cleanup | 구 app의 가짜0 재현. 새 script42501·전역55000/psql exit3·원 자료/LOCAL GUC rollback 보존 |
| 기존 migration 내부 조사 | 해당5개 관계의 owner 정책이 전역 위반을 읽어R51 55000/history3·DDL rollback. 과거4개 파일은 수정하지 않음 |
| 같은 최신5개 DB 정상 전역 preflight·schema/security/types |4항목0·전체 drift0 |
| BE foundation/고정 API 계약 회귀·타입/lint/diff |16/16·117/117·정적 검사 종료0 |

실행 전후 모든 대상 source SHA가 같고 후속 증거/문서 commit에서도 같은 지문을 확인한다. 새 후속의1차 V2이며 같은 사유 반복0회다. 테스트 LOGIN은 모두 제거했고 소유 PG를 정상 정지했다. 실제 운영/공유 DB·migrate 이미지/번들·LOGIN/secret·KEK·F-2/연락처 서비스/외부 API는 실행하지 않았다.

새 PR의 필수 CI/headSha·실제 contract/integration 로그와 독립 검수는 push 후 확인하며 이전796d163의 성공으로 대신하지 않는다. 운영 runbook의 자산 배치/신원·writer 전환/roll-forward는 문서 계약이고 이미지 구현/배포 증거가 아니다. 전체 T277-17/다른G09·운영 파기/재가입 관문은 그대로다.
