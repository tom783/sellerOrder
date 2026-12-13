# T277-34 R59/R60 취소 근거 보강 적용·중단 인계

출처: 고정 main `99aa982a496d1758a3ce2b0c4bfd7fb9b076bebb`·DB draft.8·R59 코멘트7679942232·R60 개발 총괄/기획 확인. 전용 워크트리의 작은 DB PR이며 G11/운영 실행 승인이 아니다.

선행은 migration5개, 추가는 `20261214060000_unmatched_cancel_evidence.sql`이다. 빈 DB는6개 순서대로, 지정 직전판은 새1개만 적용한다. 기존5개 바이트/checksum은 [검증 기록](T277-34-r59-verification.md)과 같은 판이어야 한다. 다른 history·예상 checksum·PG17 exact minor/도구·환경·신원이면 중단한다. 원본 체크아웃/다른 워크트리·공유 DB를 reset하거나 이미 적용한 migration을 편집하지 않는다.

## 적용 전과 소비자 책임

기존 [전역 사전점검·same-SHA 실행 경계](T277-17-core-runbook.md)를 유지한다. web/worker·다른 writer를 차단/drain한 뒤 승인된 실행 신원에서 전역 preflight를 수행한다. RLS로 가려진0이나 비정상 exit를 성공으로 처리하지 않는다. same-SHA migrate 번들에는 이번6개 migration과 새 schema/security snapshot이 포함되어야 한다. 운영 이미지/LOGIN/자격/연락처 키의 실제 인수는 DevOps/BE 후속이며 이 PR에서 구현하지 않는다.

`actor_type='system'`은 실제 서비스 요청/신뢰 주체의 증거가 아니다. BE가 시스템 작업의 요청·권한·직전 판매처 취소 완료·불명 외부 효과를 검증하고, 동일 transaction의 CAN01/ORD34/종결 원 시각을 적는다. root 선잠금과 동결 batch 판 잠금도 BE 책임이다. 새 guard와 같은 전송 이력 중복 검사는 BE에 추가하지 않고 DB23514를 데이터 오류로 처리한다. 새 HTTP 오류나 업무 정책은 없다.

현재 guard는 해당 seller/item의 모든 run에서 전송 사건·차수 delivered_at·발송 사건/시각을 본다. 과거 run이 닫혔다는 이유로 무시하지 않는다. 다른 item/seller의 사실은 제외한다. CAN01과 ORD34의 원 시각이 다르면 거부하며 stopped_at과의 R51 관계도 유지한다. 기존 잠금/CAS·현재 판매처 판단이 이 저장 guard로 대체됐다고 보고하지 않는다.

## 적용·검사·복구

실행은 환경을 확인한 별도 승인 후 DevOps가 담당한다. 비밀 URL을 출력하거나 `set -x`를 쓰지 않는다. 승인된 same-SHA 번들의 실제 DBROOT에서 기존 status→migrate→status→변경 불가 snapshot 비교 순서를 쓴다. schema/type/ACL snapshot은 격리 작성/CI에서 생성한 고정 자산이며 운영에서 --record/fixture/verify suite를 실행하지 않는다.

새 migration은 파일별 transaction, lock_timeout5초·statement_timeout60초를 유지한다. CREATE OR REPLACE로 기존 함수 OID/권한/search_path를 보존하며 새 함수 EXECUTE·일반 역할 DML을 추가하지 않는다. 실패 시 writer 정지와 적용 history 미전진을 확인한다. 신규 SQL은 데이터 backfill/삭제·T 보충을 수행하지 않는다.

down은 빈/데이터 있는 DB 모두 SQLSTATE55000, `매칭 전 취소 근거 보강은 roll-forward만 허용` 메시지로 거부한다. 이 보강을 제거하거나 이전 migration down/수정으로 내려가지 않는다. 실패 자료/소속·원 시각·실제 history를 보존하고 승인한 후속 migration으로 roll-forward한다. schema down/restore는 외부 효과 보상이 아니며 옛 자격/파기 데이터 부활을 허용하지 않는다.

T277-27/29·공개 전체 기록/계정 파기55000·실제 전체 파기 증거 전 재가입 차단을 유지한다. G11 R61 조건의 fence/재동의/첫 효력·배정 저장은 이 PR이 병합된 main을 다시 지정한 뒤 별도 migration/PR로 진행한다. 이 작은 PR의 ready/병합만으로 T277-34나 항목301을 완료하지 않는다.
