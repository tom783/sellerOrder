# sellerOrder 공급처 연락처 전용 KEK 결정 근거

> 판: **CONTACT-KEK-1** · 원장 **T277-52** · 항목 **318** · 작성: 인프라 · 확인일: **2026-12-14 KST**
> 상태: 개발 총괄이 **B안을 설계 입력으로 채택**, DB R82·풀스택 R83·기획 R84 수렴. [INFRA-draft-6](../contracts/INFRA.md#4-1-공급처-연락처-전용-kek로컬-참조회전)의 근거다. 구현·클라우드 자원·비용·IAM·키 생성/회전·배포 승인이 아니다.

## 입력 동결과 검토 범위

작성 작업공간은 `T277-52-contact-kek`, 브랜치는 `tom783/T277-52-contact-kek`다. 2026-12-14 KST에 fetch 후 최신 **origin/main `cac8985b8e608896fcc61ec59c906f51d318c299`**을 이 작업 브랜치에 fast-forward했다. 원본 checkout/main은 수정하지 않았다. 선행은 **T277-49 → T277-53 → T277-52**, 조사 T277-51도 완료다. GitHub 재조회에서 [PR50](https://github.com/tom783/sellerOrder/pull/50)의 MERGED·병합 `2e43d07b320387ad97e43c971bfa717a73e6434f`, [PR51](https://github.com/tom783/sellerOrder/pull/51)의 MERGED·병합 `b802af844619440e5a8484a80f5494b92200abbe`를 확인했고 둘 모두 위 main의 조상이다. 원장 완료와 실제 병합을 각각 확인했다. INFRA §2-3 `T277-53-namespace-1`과 §10-2 사용월별 ECOS 예산 규칙은 보존한다.

검토 입력은 **DB R82의 [main70e8801 DB draft.10 §12.3](https://github.com/tom783/sellerOrder/blob/70e8801043c03875eb2b541ea79bb40e432bc05c/docs/contracts/DB.md#L1518)·SQL**, **풀스택 R83의 [main240cb9f API 연락처 절](https://github.com/tom783/sellerOrder/blob/240cb9fe5d9d825b172345516576d13836a7cbf2/docs/contracts/API.md#L258)**, **기획 R84의 연락처 결정행 하나·도구 위키 기록 반영 합의**다. 최신 main DB draft.11은 시험용 신원 §15를 추가했으며 R82의 §12.3 의미는 동일하고, R83 이후 API 파일 차이는 없다. 이는 새 암호화/회전 구현 검증이 아니다.

조사 r3는 항목318 최신 첨부 `600e26ca-57ce-422b-91d6-909c36320f12/설계-조사.md`(SHA256 `3f6eca412ddd09f8eaaad81fc59fcbcb0962f76dbdfdf2553beaf265f8d198d9`)와 `/tmp/sellerorder-kek-318.6wZrRA/설계-조사.md`(SHA256 `10bf8cc60cfc986cd372edcdddcf9fdb94cd21ffdde7d020c13b1a8caa5a25ba`)를 대조했다. 내용 차이는 최종 회신 대상을 새 DevOps 질문 `msg_08a305c92c17`로 바꾼 인계 문단 하나이며 설계·검토·가격은 같다. 이 저장소 문서가 조사 결정을 영속 보존한다. 아래 파일 해시는 **편집 전 입력 바이트**이며 산출물의 최종 SHA/CI는 PR에 기록한다.

| 입력 파일(아래 고정 main) | 판·대조 범위 | SHA256 |
|---|---|---|
| [INFRA.md](https://github.com/tom783/sellerOrder/blob/cac8985b8e608896fcc61ec59c906f51d318c299/docs/contracts/INFRA.md) | INFRA-draft-5 + T277-49 예산 + T277-53-namespace-1 | `283f591439d27b8714b7483baca1023b70070029d406fd435beec282bd03c5f1` |
| [DB.md](https://github.com/tom783/sellerOrder/blob/cac8985b8e608896fcc61ec59c906f51d318c299/docs/contracts/DB.md) | 0.1.0-draft.11, §12.3·root/CAS 소비 | `8d3cc5dea2f5a583b4940d9bdedb3329daa4ee67446bd5a7efc6245321048705` |
| [API.md](https://github.com/tom783/sellerOrder/blob/cac8985b8e608896fcc61ec59c906f51d318c299/docs/contracts/API.md) | 0.1.0-draft.6, 현재 연락처 resolve/오류 | `937d518ce36ec0d2137aa4191bb401abe8a8b95faf384b3afcf133a4f95a3008` |
| [schema.sql](https://github.com/tom783/sellerOrder/blob/cac8985b8e608896fcc61ec59c906f51d318c299/packages/db/schema.sql) | 현재 supplier_contacts·ACL·mutation_revision | `3137d95939f275097fbc7b44f2227cdf16ab96638eb106200eb2d2c6ae9a4278` |
| [LOCAL.md](https://github.com/tom783/sellerOrder/blob/cac8985b8e608896fcc61ec59c906f51d318c299/docs/LOCAL.md) | worker SecretStore·로컬 실데이터 사전 점검 | `14d834c91f4d6c918165ac4cf7e7d34a3485074561f097aeb0700516130b41a9` |
| [TECH_SPEC.md](https://github.com/tom783/sellerOrder/blob/cac8985b8e608896fcc61ec59c906f51d318c299/docs/tech/TECH_SPEC.md) | 0.2.1-p2, INFRA-draft-5 소비 이력 | `561343ddbdf78ee34c21ca6024f543209560de000451eb376493f15c86756714` |
| [CI_PLAN.md](https://github.com/tom783/sellerOrder/blob/cac8985b8e608896fcc61ec59c906f51d318c299/docs/tech/CI_PLAN.md) | CI-PLAN-draft-7, 배포/키 소비 후속 | `0fe185987469f20cc1aecf39e8710d03104dfbb0abf04f49fe8f8696a6a52c53` |
| [decisions.md](https://github.com/tom783/sellerOrder/blob/cac8985b8e608896fcc61ec59c906f51d318c299/wiki/decisions.md) | R84 허용: 연락처 결정행 하나 | `a2092c9b571d2a84f92664beda1383ccd5a6111b42e39530b76d9c50689f2846` |
| [log.md](https://github.com/tom783/sellerOrder/blob/cac8985b8e608896fcc61ec59c906f51d318c299/wiki/log.md) | 도구 flush 전 기록 | `f48397eb025178889f22d10e24b9b88293e5e8c554c2f2317a8d9023997a2195` |

## 판단과 승인 경계

인프라 설계 선택은 **B: 연락처 전용 Cloud KMS SOFTWARE 대칭 KEK 1개**다. 토스 자격 KEK·릴리스 서명키와 다른 CryptoKey로 두며 환경 간 공유도 금지한다. 목적별 교체·오용 감시·종료 절차를 분리하는 선택이다. 동일 VM 서비스 계정의 worker·PG/백업·호스트 bootstrap은 권한을 공유하므로 프로세스별 클라우드 접근 격리를 개선한다고 주장하지 않는다. 별도 키가 행별 개인정보 삭제·암호학적 파기 보장을 뜻하지도 않는다.

이는 기술 설계 결정이며 추가 유료 키 생성·실제 IAM 부여·결제·실회전·배포 허가가 아니다. 개발 총괄의 계약 검수/채택과 정확한 자원·비용에 대한 오너 승인 뒤 DevOps가 실행한다. 그 전 실제 연락처 writer/resolve 개방과 운영 키 설정을 차단한다. 기존 기획·DB·API 동작과 스키마는 수정하지 않는다.

| 안 | 판단 | 이유 |
|---|---|---|
| A 토스 KEK 재사용 | 기각 | 추가 버전 저장비는 피하지만 토스와 연락처의 교체·종료·사고 조사 범위를 묶는다. AAD 용도 분리는 필요하나 별도 키 수명 관리의 대체가 아니다. 암복호화 작업비는 A도 발생하므로 추가 비용 전부 0이라는 표현은 부정확하다. |
| B 연락처 전용 KEK | 설계 선택 | 작은 버전 보관비로 용도별 수명·권한 설정 단위를 나눈다. 공유 VM 신원과 공통 데이터 사본 문제는 그대로 남는다. |
| C Secret Manager의 원본 데이터 키 | 기각 | Secret Manager도 비밀 저장 제품이나 원본 데이터 키를 런타임으로 전달·보관하게 된다. 기존 envelope 계약과 일관된 KMS 내부 KEK를 택하며 운영 비밀 슬롯을 추가하지 않는다. 로컬 개발용 파일 KEK 대체와 운영 C안은 다른 범위다. |

## 참조·저장·권한

- 클라우드 키: `projects/<PROJECT_ID>/locations/asia-northeast3/keyRings/<KEY_RING>/cryptoKeys/<CONTACT_KEY>` (설계 자리표시자·실제 프로젝트/키 이름/IAM은 승인 후 선정). `ENCRYPT_DECRYPT`, `SOFTWARE`, `GOOGLE_SYMMETRIC_ENCRYPTION`을 사용한다. 서울은 공식 지원 지역이며 생성 뒤 다른 지역으로 이동할 수 없다. KMS에서 생성한 키를 쓰고 KEK 원본을 export/Secret Manager/DB에 복사하지 않는다. 기존 서울 key ring을 쓸 수 있으나 key는 별도다.
- `key_reference`: 비밀 아닌 **실제 KEK 버전의 불변 참조**. 클라우드에서는 위 경로의 `/cryptoKeyVersions/<n>`, 로컬에서는 예를 들어 `local-secret://supplier-contacts/kek/v1`을 쓴다. `latest`·이동 alias·외부 입력 URL로 저장하지 않는다. provider/용도 allowlist로 설정된 resolver만 사용하며 임의 비밀 조회 수단으로 만들지 않는다.
- Encrypt 호출 전에 한 행에 쓸 명시 CryptoKeyVersion을 고정하고 모든 존재 필드의 응답 `name`을 그 값과 대조한다. 하나라도 다르거나 실패하면 행 일부를 저장하지 않는다. Google 대칭 Decrypt 호출에는 버전 경로가 아니라 환경·용도 allowlist로 검증한 **상위 CryptoKey**를 넘긴다. KMS가 암호문에 맞는 버전을 선택하므로 복호화 성공만으로 DB key_reference의 일치를 증명할 수 없다. 행 참조와 각 envelope 버전이 일치함을 확인할 **인증된 버전 메타데이터 또는 동등한 보장**을 풀스택 포맷 계약에 둔다(R83).
- 기존 DB는 연락처 세 필드의 bytea와 행 하나의 key_reference를 제공한다. envelope 바이트에는 필요한 암호문·wrapped DEK·nonce/tag·형식판을 담되 정확한 직렬화·버전 처리 구현은 풀스택 소유다. 키 참조를 평문 DEK나 연락처와 혼동하지 않는다. 전체 행이 같은 버전으로 일치하도록 쓰기/회전을 원자적으로 처리하고, Encrypt 응답의 실제 CryptoKeyVersion을 검증한다. 회전 중 필드마다 다른 primary로 처리한 뒤 단일 참조에 추정 값을 저장하면 안 된다.
- 데이터 필드는 새 DEK와 nonce로 AES-256-GCM 인증 암호화한다. DEK는 worker 메모리에서 생성·사용하고 KEK로 감싼 값만 저장한다. 연락처 필드·토스·판매자 사이에 DEK를 공유하지 않는다. 기존 bytea에 envelope를 담는 것은 가능한 설계지만 구현/용량/형식 검증 증거는 아직 없다.
- AAD의 정규 입력은 신뢰된 DB/인증 컨텍스트의 seller ID, supplier ID, 필드 이름, `supplier-contact` 용도, 형식판이다. 키를 풀기 전 알 수 있는 비민감 값이어야 한다. 암호화된 이름/전화번호, 최종 암호문·그 해시, 나중에 나오는 키 참조에 의존하는 순환 정의를 금지한다. AAD 직렬화/판은 복원 시 동일 바이트로 재구성하고, 데이터 암호화와 DEK wrapping의 용도/단계를 구분해 상호 교체를 거절한다. AAD를 서버 권한 검사의 대체로 보지 않는다.
- 버전 메타데이터 인증의 한 방법은 **Encrypt 전에 이미 고정한** KEK 버전 참조를 위 AAD/인증 헤더에 함께 결합하는 것이다. 이것은 암호화 응답을 받아야 알 수 있는 값을 AAD에 되먹이는 순환과 다르다. 정확한 정규 직렬화와 로컬/클라우드 공통 포맷은 풀스택 후속 계약에서 고정하며 여기서 임의 구현하지 않는다.
- 클라우드 runtime의 해당 CryptoKey에 `cloudkms.cryptoKeyVersions.useToEncrypt`·`useToDecrypt`만 필요한 범위로 부여하는 설계다. key admin·primary 변경·버전 생성·disable/destroy·IAM 수정은 별도 승인 운영 주체다. CI·이미지 게시·릴리스 서명 주체에 연락처 decrypt 권한을 주지 않는다. 컨테이너별 신원이 아니라 VM 권한 합집합인 한계를 그대로 인수한다.
- DB ACL은 현행 `sellerorder_connector`만 supplier_contacts 읽기/쓰기, web/app SELECT 없음을 유지한다. API의 현재 대표 세션·seller/supplier 재인가를 통과한 worker 내부 resolve만 필요한 평문 세 필드를 돌려준다. web은 키·암호문·key_reference를 받지 않는다. 응답 no-store, event/receipt/outbox/log/trace/cache 평문 복제 금지, 필수 투영/키 장애 503은 현재 API를 소비한다.

## 로컬 계약

현행 LOCAL의 worker 전용 SecretStore·저장소/동기화 폴더 밖 별도 암호화 APFS 볼륨·소유자/파일600·디렉터리700·링크 거절·로컬 실데이터 사전 점검을 재사용한다. 연락처 전용 256bit KEK를 토스 자격과 다른 이름/버전으로 보관하고 worker만 로드한다. 예시 SecretStore 식별자는 `SUPPLIER_CONTACTS_KEK_V1`이며 값은 문서/인자/환경변수/Job/로그에 넣지 않는다. 이 식별자와 KMS 어댑터는 새 계약 요구이며 현행 구현에 이미 있다고 쓰지 않는다. 로컬 시험용 키와 클라우드 키를 복사/공유하지 않고 환경 이관 때 별도 승인된 재암호화를 한다. 현재 같은 macOS 사용자 권한의 임의 프로그램까지 막는 OS 신원 격리는 아니다. Mac Keychain에 이미 구현됐다고 가정하지 않는다. 실제 키 생성/파일 편집도 이번 범위가 아니다.

## 회전·이전 버전 유지·종료 조건

선택한 운영 설계는 **90일마다 검토하고 승인된 창에서 수동 회전**, 유출 의심 때는 별도 사고 절차다. 무인 자동 회전으로 과금 버전이 계속 누적되게 설정하지 않는다. 90일은 Google의 의무 주기가 아니라 이 프로젝트 운영 제안이며 구축 검토에서 인수한다.

1. 정확한 자원·원가·롤백 범위 승인 후 별도 운영 주체가 새 버전을 만든다. worker의 새 쓰기는 새 버전으로 고정하고, 사용한 실제 버전·형식판과 행 전체 암호문을 일치시킨다. 기존 버전은 읽기/복구용으로 ENABLED 유지한다. 자동 primary 변경만으로 기존 암호문은 다시 암호화되지 않는다.
2. 중단/재시도/동시 쓰기를 고려해 **모든 현재 연락처 행·세 필드를 새 DEK/nonce로 재암호화**하고 원자 갱신한다. 미등록 email은 기존 NULL로 유지하며 존재하는 필드만 암호화한다. 단순 key_reference 교체나 wrapped DEK만 바꾸고 원문 재암호화를 끝냈다고 쓰지 않는다. 현행 DB는 암호문/key_reference 갱신을 `suppliers.mutation_revision`으로 전파하므로 순수 재암호화도 기존 편집 판을 무효화할 수 있다(R83). **회전을 API 판 무변경으로 약속하지 않는다.** 구현 전에 동시 편집을 덮지 않는 원자 갱신과 기존 revision/CAS 영향을 DB·풀스택이 확인한다. 무증분 회전이 필요하면 별도 승인 저장 계약으로 다루고 트리거를 우회하지 않는다.
   DB R82는 현재 저장 모델과 호환·추가 DDL 필수 변경 없음을 확인했다. 회전 writer는 기존 **root 선잠금/CAS와 최신 연락처 재검증**을 소비하고, 존재 필드 전체·참조를 **같은 transaction**에서 교체한다. 현행 SQL의 bytea/참조·ACL 보장은 envelope 문법·AAD·필드 버전 일치·회전 writer 원자성 검증 완료가 아니다. 이것들은 BE 포맷/쓰기·회전 계약의 필수 시험으로 남는다.
3. 마지막 이전 버전 writer가 차단되고 이전 버전 행이 0이 된 시각을 `T_clean`으로 기록한다. **최소 T_clean+7일**, 그리고 그 이후라도 실제 old-version 복원 의존 사본이 전부 종료했음을 확인할 때까지 이전 버전을 ENABLED로 둔다. 두 조건 모두 필요하다. 시간 경과만으로 disable하지 않는다.
4. 현재 행·재시도 큐/진행 중 작업·롤백 이미지/설정·full/WAL·pgBackRest info/history·clone/export/snapshot·로컬본·격리 복원/새 기준본 inventory에서 이전 버전 의존이 0이어야 한다. DB 밖 최신 회수/가림 원장 대조 후 복원·재파기·새 깨끗한 기준본 시험을 마친다. 사본 생성/복원으로 원래 D+7을 연장하지 않는다. expire count6/time7/lifecycle Age6 또는 행 삭제만으로 종료를 증명하지 않는다.
5. 조건 충족·별도 승인 후 DISABLED로 바꾸고 **7일 관찰**한다. 장애 때는 승인 후 재활성화할 수 있으며, 그 자체가 삭제는 아니다. 관찰 후 별도 승인된 destroy 예약에 들어가고 기본 **30일 유예**를 유지한다. 유예 중에는 암복호화 불가·취소해 DISABLED로 복원 가능, DESTROYED 뒤 Google 생성 키는 재활성화할 수 없다. 즉 통상 T_clean부터 파기까지 최소44일에 실제 지연이 더해진다. enabled/disabled/destroy 예약 모두 버전 과금 대상이다.
6. 최소 현재1+이전1을 예산에 잡되 '항상 최대2'는 강제 보장이 아니다. 회전/복원 지연·추가 회전으로 3개 이상이 필요하면 버전-시간과 호출을 재산정하고 승인 전 추가 작업을 진행하지 않는다. 비용을 맞추려고 필요한 복호화 버전을 먼저 끄거나 사본 기한을 늘리지 않는다.

별도 KEK는 목적 전체의 제어 단위다. 한 공급처/판매자의 삭제를 위해 공동 연락처 키를 파기하면 다른 정상 연락처도 잃는다. 행 삭제 뒤 wrapped DEK가 백업에 남고 KEK가 사용 가능하면 과거 복원은 가능하다. KMS DESTROYED는 애플리케이션 사본 삭제 증거가 아니며 Google 문서는 내부 active/backup 시스템의 키 자료 제거까지 별도45일을 설명한다. 따라서 키 회전/파기를 PII 원 D+7 보장의 근거로 대체하지 않는다.

## 가격과 예산 영향

확인일 **2026-12-14 KST**. 공식 SOFTWARE 버전 단가는 **0.000082192 USD/시간**, 약0.06 USD/730h다. 신규 연락처 현재1+이전1의 730h 상주 증분은 약 **0.12000032 USD 세전 / 0.132000352 USD VAT10% 포함**, 744h는 **0.122301696 / 0.134531866 USD**다. 처음 버전 하나뿐이면 이 증분의 절반이며, 아래는 두 버전 보수 예산이다. disabled와 destroy 예약도 과금되며 DESTROYED만 버전료가 없다.

선행의 토스/릴리스 키2개·4버전 모델에 연락처를 더해 **키3개·과금6버전**으로 바꾼 보수 모델이다. 기존 월100,000회 KMS 전체 요청 예산을 그대로 공유할 수 있으면 KMS행은 약0.54→0.66 USD/730h이다. **연락처 호출까지 기존10만 회에 포함할 수 있다는 실측은 없다.** Encrypt/Decrypt 각0.03 USD/10,000회이며 회전 관리 API는 무료지만 재암호화 요청은 유료다. 전체 호출 Q를 중복 없이 합산하고, 기존100,000회를 초과한 호출은 0.03×추가횟수/10,000로 더한다. 필드별 envelope 3개를 모두 새 DEK로 바꾸는 예시 N행은 old unwrap3N+new wrap3N=**6N회**(재시도·검증 별도)이며 10,000행은60,000회·0.18 USD 세전/0.198 USD 세금 포함이다. 일반 읽기·쓰기·복원·실패 재시도·검증 호출도 Q에 합친다. 손상/오용 시험용 별도 임시 자원은 승인 견적에 추가한다. Autokey를 도입하지 않으므로 Autokey 전용 무료분을 적용하지 않는다. Secret Manager의10개/12버전 가정에는 연락처 슬롯을 더하지 않는다.

INFRA 기존 추천 A의 로그/uptime 무료분·한국VAT10% 조건이 그대로이고 기존 호출10만 회 안이라는 **가정 비교**에서는 다음과 같다.

| 항목 | 730h | 744h |
|---|---:|---:|
| 기존 세금 포함 모델 | $95.7834976703 | $97.6204414614 |
| 연락처2버전 추가 후 | **$95.9154980223 ≈95.92** | **$97.754973327 ≈97.75** |
| 100달러까지 여유 | **$4.0845019777 ≈4.08** | **$2.245026673 ≈2.25** |

이 증분은 INFRA의 **실행환경 A/B/C 모두 공통**이다(위 키 대안 A/B/C와 구분). 기존 모델의 월환산/반올림을 보존하고 새2버전만 시간단가로 더한 비교이며, 기존4버전도 시간단가로 재산정하면 730h 세전0.00000064 USD가 더해진다. 6버전 전체+10만회 시간단가 계산은0.66000096 USD로 센트 표시는 같다. 실제 청구는 모든 버전-시간·실제 호출을 합산한다.

| 실행환경·같은 무료 조건/VAT10% | 730h | 744h | 100달러 여유(730/744h) |
|---|---:|---:|---:|
| A 자체 PG | 95.9154980223 | 97.754973327 | 4.0845019777 / 2.245026673 |
| B Cloud SQL 공유 | 95.9269711048 ≈95.93 | 97.766666441 ≈97.77 | 4.0730288952 / 2.233333559 |
| C Cloud SQL 전용 | 130.1001761048 ≈130.10 | 132.595247975 ≈132.60 | 초과30.1001761048 / 32.595247975 |

이는 최종 청구 보장이 아니다. 실제 KRW SKU·세금·수수료·무료 적용·전체 사용량을 확인해 세금 포함 전체 월액을 판정한다. 예산 T277-49의 확정 규칙인 **사용월 첫날 직전 영업일 ECOS 원/달러 매매기준율 R, 월 상한100×R원**을 인수한다. R·기준일·실제 지역통화 견적은 이번에 채우지 않는다. 단순 USD 증분×R은 비교값일 뿐 실제 Google KRW SKU 견적이 아니다. 기준자료 미확인·총액 초과면 배포 보류를 유지한다. 기존 물리 파기·복원 통합 비용 미확정도 그대로다.

## 반영 범위·미실행·후속 소유자

이번 문서 PR은 INFRA-draft-6·이 결정 근거·R84가 허용한 wiki/decisions 연락처 결정행 하나·원장 도구가 flush한 wiki/log만 바꾼다. 코드·DDL/DB·API/OpenAPI·LOCAL·TECH_SPEC·CI_PLAN·배포파일·CI 워크플로는 수정하지 않는다. 기존 소비판을 새 KEK의 구현 완료로 표시하지 않는다. 자원/키 생성·비밀값 조회·IAM 부여·결제·실회전·DB 접속/갱신·실호출·배포·복원/파기 시험은 모두 미실시다.

| 소유자 | 인수할 구체 요구·해소 조건 |
|---|---|
| DevOps / CI_PLAN·운영 | 동결 INFRA/CONTACT-KEK-1을 링크하고 로컬 식별자/클라우드 불변 참조·런타임과 수명관리 권한 분리·공유 VM 한계·회전 T_clean/사본 inventory·이전 버전 종료·과금6버전/전체 Q·실제 KRW 견적·미승인 기동 차단을 소비한다. 정확한 자원/비용/시험/실행 승인 뒤 구현·운영 증거를 남긴다. 명명 계약 T277-55 후속도 보존한다. |
| 풀스택 / 연락처 포맷·writer·resolve | 인증된 버전 메타데이터/AAD 정규 직렬화·Decrypt 상위키·명시 Encrypt 버전/응답 대조·필드별 fresh DEK/nonce·한 transaction 전체 교체/NULL 보존·기존 CAS/root 선잠금/재검증·revision 영향·권한 재인가/no-store/무로그/503을 구현하고 실패·중단/재시도·동시 편집·복원 시험을 남긴다. LOCAL 어댑터/식별자는 신규 요구다. |
| DB 작성자 | R82 저장 호환·추가 DDL 필수 변경 없음 판단을 유지하고 기존 root/CAS·ACL·mutation_revision을 풀스택과 대조한다. envelope/AAD/버전 일치와 회전 원자성까지 현 SQL 통과로 주장하지 않는다. 무증분 회전 요구가 생기면 별도 승인 저장 계약으로 다룬다. |
| 개발 총괄 / TECH_SPEC·검수·병합 | 기존 INFRA-draft-5 소비 이력을 보존하며 새 판의 키 분리·원가/미승인·재암호화 편집판 영향을 인수한다. PR 최종 head의 V1·CI7잡과 충돌/main 상태를 확인해 병합을 판단한다. 운영/비용 승인과 문서 채택을 구분한다. |
| 인프라 코디네이터 | 항목318·T277-52의 완료 판정과 새 DevOps 질문 `msg_08a305c92c17` 최종 회신을 담당한다. 이 워커는 다른 봇/오너에게 중복 답변하지 않는다. |

문서 V1은 허용 diff·입력판/해시·상대 링크/앵커·공식 가격·수식·A/B/C 키/비용 요약·명명/원화 예산 보존·새 요구/미구현/미승인을 대조한다. 실제 암호화·회전·클라우드·물리 파기 검증으로 확대하지 않는다. 필수 7잡은 PR 최종 head와 run headSha 일치로 별도 확인하고, 문서 모드 success·e2e 보류(검사0건)를 실행 시험 통과로 쓰지 않는다. 상품 중심 업무/동작/권한 정책 변경은 없다.

## 공식 근거

확인일은 **2026-12-14 KST**다. Google 공식 문서를 직접 재조회했으며 실제 프로젝트 API/과금 계정/자원에는 접속하지 않았다. Apple 항목은 현행 LOCAL 계약의 기존 근거다.

- [Cloud KMS 요금](https://cloud.google.com/kms/pricing): 버전-시간·작업료·과금 상태·Autokey 무료 한정.
- [KMS 지역](https://docs.cloud.google.com/kms/docs/locations): 서울·SOFTWARE·키 위치 고정.
- [Envelope encryption](https://docs.cloud.google.com/kms/docs/envelope-encryption): DEK/KEK·wrapped DEK와 암호문 저장·KEK가 KMS 안에 남는 구조.
- [AAD](https://docs.cloud.google.com/kms/docs/additional-authenticated-data): 동일 AAD 재현·암호문에 자동 저장되지 않는 제약.
- [Encrypt REST](https://docs.cloud.google.com/kms/docs/reference/rest/v1/projects.locations.keyRings.cryptoKeys/encrypt): 명시 버전/primary 선택·응답 actual CryptoKeyVersion·CRC 검증.
- [Decrypt REST](https://docs.cloud.google.com/kms/docs/reference/rest/v1/projects.locations.keyRings.cryptoKeys/decrypt): 상위 CryptoKey를 인수하고 KMS가 적절한 버전을 선택하므로 성공과 DB 참조 일치 검증을 구분.
- [IAM](https://docs.cloud.google.com/kms/docs/reference/permissions-and-roles), [직무 분리](https://docs.cloud.google.com/kms/docs/separation-of-duties): 사용 권한과 수명 관리 분리.
- [회전](https://docs.cloud.google.com/kms/docs/rotate-key), [재암호화](https://docs.cloud.google.com/kms/docs/re-encrypt-data): 자동 재암호화·옛 버전 자동 종료 없음.
- [버전 상태](https://docs.cloud.google.com/kms/docs/key-states), [destroy/restore](https://docs.cloud.google.com/kms/docs/destroy-restore): disable와 삭제의 차이·기본30일·논리/내부 백업 삭제 시점.
- [한국 세금](https://docs.cloud.google.com/billing/docs/resources/vat-overview#south-korea): 공개 SKU 세금 별도·한국VAT10%.
- [Apple Time Machine 제외](https://support.apple.com/en-gb/guide/mac-help/-mh15622/mac): 제외 설정도 local snapshot 잔존 점검의 대체가 아님. 현행 LOCAL/INFRA 조건 유지.
