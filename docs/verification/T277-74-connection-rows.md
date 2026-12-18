# T277-74 SCR-05 표시줄·전체 수 계약 보강

T277-74-work-read-contract@tom783/T277-74-work-read-contract:3cd30c1+변경 소스 · 이 회차 빌드 미실행(이전 d69b546의 원격 build 성공) · 기준 API d69b546/기획77 e35fbd4/DB81 1e42442 §3.2·Q03/R111 · 관찰 2026-12-16 23:55 KST

현재 결과는 PR #83의 **읽기 계약 보강과 변경 범위 회귀**다. 공통 unit 수정의 main 인수 후 최종 V2와 새 head 원격7잡을 확인해야 하며, 그룹 연결/후속 자동 적용의 구현·승인 증거가 아니다. 앞 회차의 [초안 기록](T277-74-read-contract.md)과 [증거](evidence/T277-74-local.json)는 당시 판의 이력이다.

## 고정 입력과 main 재대조

- API 비교판은 PR83 `d69b546ed308a16971b23157eb55e3fcb0a13b90` clean이다.
- 기획 [PR77](https://github.com/tom783/sellerOrder/pull/77) `e35fbd4f1cc63f3c91a637bc51e8b9c46f8a2256`, DB [PR81](https://github.com/tom783/sellerOrder/pull/81) `1e42442fe28c33a9417a6bcff8cdd529c00542f5`의 §3.2/Q03을 최초 OPEN 상태에서 읽었다.
- 이후 원격 main을 fetch해 기획 병합 `bdd5e3b5d8e515d587f9dd90b45284e74168157f`, DB 병합 `ac2efdbad3a214260686272da5108018274114d1`을 확인했다. 고정판 대비 main의 SERVICE_SPEC/DB.md diff가 모두0이었고 현재 브랜치에 `3cd30c1`로 인수했다.
- main 인수 때 wiki/log.md의 끝 추가분만 충돌했다. 세 Git 원본을 `git merge-file --union`으로 기계 병합해 양쪽 기록을 보존했다. 위키 문구·DB·기획을 직접 새로 쓰지 않았다.
- 기존 전체 unit 실패의 후속 [PR84](https://github.com/tom783/sellerOrder/pull/84)·T277-77은 이번 관찰 시점 OPEN이다. 그 수정 코드를 이 조회 계약 작업에서 편집하거나 별도 인수하지 않았다.

## 읽기 표현과 불변식

API draft.10의 새 `listListingConnectionRows / GET /listing-connection-rows`와 `ListingConnectionRowPage`를 추가했다. 기존 listListings·Listing.id는 저장행 UUID 그대로이며 기존 다섯 쓰기 operation도 바꾸지 않았다. 고정 API의 기존 목록·다섯 쓰기·Listing schema 지문을 [회귀 입력](../../packages/server/test/fixtures/listing-operations-baseline.json)으로 보존해 대조한다.

조회 순서는 권한/활성/snapshot→seller/source별 두 원문 식별 영역 그룹화→발견됨/제안있음 존재 판정→표시줄 정렬→페이지다. 외부ID가 있으면 외부ID·옵션 원문, 없으면 상품명·옵션 원문 정확값으로 묶는다. 띄어쓰기·대소문자·NFC 정규화를 하지 않고 두 영역의 문자열 충돌을 분리한다. 다른 source의 동일 label도 합치지 않는다. mixed 상태는 모든 구성행과 상태 집합을 보존하며 재확인필요/연결됨만인 그룹은 제외한다.

새 행 ID는 snapshot 안의 불투명 읽기 ID다. 구성 저장행 수·고유 영향 주문 수·상태 집합을 별도 필드로 표현하고 연결용 대표 저장행/쓰기 revision/actions는 제공하지 않는다. `displayProductName`의 결정적 원문 선택은 표시만 위한 것이며 구성행 전체 연결의 대표 대상을 정하지 않는다. R111의 NOT NULL·활성 UNIQUE/단일 listing_id·order_items.fk_277 미충족과 **T277-79 writer 선행**은 API.md/OpenAPI에 남겼다.

ProductPage의 optional `connectionSummary`와 새 페이지의 필수 `connectionSummary`는 `{totalCount,asOf,snapshot}`을 공유한다. 새 listProducts 공급자는 모든 요청에서 이 요약을 제공하고 구 공급자 응답의 생략은 미지원으로 유지한다. 전체 수는 제품 검색·기간·판매처·페이지와 독립인 seller 전체 표시줄 수다. 요약 token을 SCR-05 snapshot query에 넘기면 같은 구성행/상태/영향 수/정렬/전체 수를 읽으며 cursor에도 결합한다. 새 TTL·저장 테이블·쓰기 capability는 만들지 않았다. 현재 권한 범위가 바뀌면 snapshot을 무효화해 낡은 전체 수와 부분 집합을 섞지 않는다.

생성기는 같은 파일에 여덟 읽기 operation의 요청·응답과 참조 타입을 재생성한다. 화면·도메인 공급자·DB/DDL·인프라 코드는 변경하지 않았다. 새 원문 그룹 조회의 실제 실행계획/부하·저장 SQL·그룹 쓰기는 이번 시험 범위 밖이다.

## 검증 결과

| 실행 | 결과 |
| --- | --- |
| 계약 시험 | 5파일·329건 성공: 기존283+이번46 |
| 기존 웹 단위 회귀 | 4파일·20건 성공 |
| 기존 서버 단위 회귀 | 8파일·44건 성공 |
| lint / 전체 typecheck | 성공 |
| 생성기 재생성·바이트 대조 | 성공 |
| OpenAPI Redocly2.91.0 minimal | 오류0·기존과 같은14경고 |
| 기획 투영 읽기 검사 / 공백 검사 | 성공 |
| gitleaks8.30.1의 추적/신규 소스 snapshot 검사 | 767파일·발견0·종료0 |
| 전체 unit·최종 V2·새 head 원격7잡 | T277-77 main 인수 후 확인, 현재 미실행 |

이번46건에는 DB Q03의 원문·NFC·식별 영역·다른 seller/source·비활성/권한 밖 행·혼합 상태 사례, 6개 저장행→3줄→2/1페이지와 전체 수3, 제품 검색 결과0에서도 같은 전체 수, 잘못된 식별/상태/null/범위 조합, 기존 목록·쓰기 지문, 그룹 writer 비개방을 포함한다. 이는 실제 OpenAPI/생성 타입과 **합성 인수 oracle의 일관성**이며 공급자 SQL/권한 조회/전체 연결의 실제 성공을 뜻하지 않는다. [회차 증거](evidence/T277-74-connection-rows.json)에 source 지문과 실행 요약을 고정한다.

## 앞 head의 원격 실패와 수정

원격 [d69b546 CI](https://github.com/tom783/sellerOrder/actions/runs/49822423964)의 run.headSha가 비교 API와 같았다. setup·contract·integration·build·e2e-smoke는 성공했고 static·unit은 실패했다. 이전 녹색/실패를 이번 head 결과로 전용하지 않는다.

static의 실패 원인은 보안 규칙4건이었다. 로컬 동일 gitleaks 버전으로 d69b546의 Git archive를 검사해 `docs/verification/evidence/T277-74-local.json`의 source 지문 사전 네 줄임을 확인했다. 파일 경로의 `API`/`api`와 뒤따르는 SHA-256 조합을 generic-api-key 규칙이 자격값으로 해석했다. 실제 비밀값은 아니며, 원래 지문을 보존한 `{sha256,file}` 배열로 증거 구조를 바꿨다. 보안 검사·설정·예외 목록은 완화하지 않았고 변경 후 소스 검사에서 발견0이었다. unit은 기존 토스 날짜/가림 회귀이며 T277-77/PR84가 소유한다.

## 남은 전달과 종료 조건

같은 PR83을 갱신한다. 공통 unit 수정의 main 병합판을 인수한 뒤 전체 V2·생성 파일 삭제/재생성·기존 소비자 회귀·새 head 원격7잡의 실제 실행과 run.headSha를 확인한다. 그 결과를 PR에 고정한 뒤 개발 총괄 검수/병합을 조정자가 요청한다. T277-74 원장과 Orca 항목은 닫지 않았다. 그룹 연결/후속 자동 적용은 별도 T277-79가 수렴하며 이 읽기 PR의 결과를 지원 완료로 표시하지 않는다.

핵심 가치 점검: 미연결 판매를 숨기거나 저장행 수로 부풀리지 않고 상품 기준의 연결 필요 표시줄을 제공한다. 모르는 집계를0으로 만들지 않는다. 상품/옵션/판매처 계층·금액·발주 정책과 기존 상품별 주문/발주/예외 경로는 유지한다. 화면 코드를 바꾸지 않아 시각 검수/캡처는 수행하지 않았다.
