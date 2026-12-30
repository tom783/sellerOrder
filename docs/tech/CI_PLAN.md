# sellerOrder CI·배포 계획 (P2 초안)

> 판: **CI-PLAN-draft-10** · 작성: DevOps · **T277-69**(5절 preflight 실행 신원 상태 구분; draft-9는 T277-66, draft-8은 T277-62, draft-7은 T277-50, draft-6까지는 T277-30) · 보완: **T277-80**(웹 API 생성 타입 재현 검사)·**T277-240**(DB 시험 세 잡)·**T277-294**(통합 시험 여섯 잡, 3-0절, 2026-12-25 KST)·**T277-258**(e2e-smoke의 apt 설치 제거, 3-1-1절)·**T277-280**(재시도 마감, 3절)·**T277-282**(저장소 받기 멈춤, 3절)·**T277-288**(e2e 묶음의 전체 제한, 3-1-2절) · **T277-290**(e2e 세 묶음·예산·병합 관문, 1·3-1·4-1절, 2026-12-26 KST) · **T277-347**(Chromium 독립 잡과 필수 판정, 3-1·4-1절) · **T277-368**(DB 마이그레이션 검증 분리, 3·4-1절) · 확인일: **2026-12-17 KST**
> 기준: [INFRA](../contracts/INFRA.md) **INFRA-draft-6**([PR #60](https://github.com/tom783/sellerOrder/pull/60), 파일 `9150815`, 병합 `c18a1d7`; main `890caca`까지 INFRA 변경 없음) · 개발 총괄 **R34**·DevOps **R36** 및 최종 보완판의 배포 전 조건 · [TECH_SPEC](TECH_SPEC.md) **0.2.1-p2**·[TECH_REVIEW](TECH_REVIEW.md) **1.1-p2**([PR #15](https://github.com/tom783/sellerOrder/pull/15), 병합 `f0efd94`)의 GCP 수렴과 이미지 하나/명령 둘·라우팅·확인 유예 계약. 배포 서비스·아키텍처는 현재 INFRA(draft-6)를 따른다.
> DB 인계 근거: [T277-17 1차 DB 실행·중단·복구](https://github.com/tom783/sellerOrder/blob/796d163e719cd0e02a934992ab927fb2b08e787c/docs/db/T277-17-core-runbook.md)([PR #32](https://github.com/tom783/sellerOrder/pull/32), head `796d163e719cd0e02a934992ab927fb2b08e787c`·병합 `96e8b34a9a615547145bb57dd6f4653a192c5472`의 런북 내용 동일 확인). 후속판의 런북이 바뀌면 다시 대조한다. 운영 실행 승인은 아니다.
> draft-7 DB·신뢰 입력 근거: main `7088796`(migration 9개)의 [T277-17 런북](../db/T277-17-core-runbook.md)·[T277-34 G11 런북](../db/T277-34-auth-runbook.md)·[T277-34 R59 런북](../db/T277-34-r59-runbook.md)·[T277-35 인계](../db/T277-35-public-selection-handoff.md)·[T277-36 인계](../db/T277-36-supply-cost-handoff.md), 그리고 [PR #45](https://github.com/tom783/sellerOrder/pull/45)(T277-37, 확인 head `388259c`, **미병합**)의 `PUBLIC_ORIGIN`·`CONSENT_MANIFEST_DIGEST` 읽기·거부 방식. 4-2·4-3절에 합쳤다.
> draft-8 연락처 KEK 근거: main `c18a1d7`([PR #60](https://github.com/tom783/sellerOrder/pull/60) 병합)의 **INFRA-draft-6** [4-1절 `CONTACT-KEK-1`](https://github.com/tom783/sellerOrder/blob/c18a1d72a3bfeca90f7166e09ce3cd5384cd39b1/docs/contracts/INFRA.md#4-1-공급처-연락처-전용-kek로컬-참조회전)·[결정 근거](https://github.com/tom783/sellerOrder/blob/c18a1d72a3bfeca90f7166e09ce3cd5384cd39b1/docs/decisions/SUPPLIER_CONTACTS_KEK.md)·[12-5절 소유자별 인계](https://github.com/tom783/sellerOrder/blob/c18a1d72a3bfeca90f7166e09ce3cd5384cd39b1/docs/contracts/INFRA.md#12-5-draft-6-연락처-kek-인계미승인-조건). 4절 비밀 주입·4-3절 연락처 메모·5절에 합쳤다. 설계 채택이며 키 생성·IAM·비용·실회전 승인이 아니다.
> draft-9 DB 근거(T277-66): main `890caca`판의 [T277-34 G11 런북](https://github.com/tom783/sellerOrder/blob/890caca457db5640765b2b1b4ef7fa9245b0ba41/docs/db/T277-34-auth-runbook.md)(3·4항, "PR37 후속 인수")·[첫 migration 인계](https://github.com/tom783/sellerOrder/blob/890caca457db5640765b2b1b4ef7fa9245b0ba41/docs/db/first-migration-runbook.md)(역할 준비)·[T277-46 런북](https://github.com/tom783/sellerOrder/blob/890caca457db5640765b2b1b4ef7fa9245b0ba41/docs/db/T277-46-runbook.md). 4절 3a단계 활성화 신원과 4-3절 11행에 합쳤다. 운영 실행·자원·IAM·비밀 변경 승인이 아니다.
> draft-10 DB 근거(T277-69): main `12f55e7`판의 [G09 런북 "실행 신원과 사전점검"](https://github.com/tom783/sellerOrder/blob/12f55e7f599f25cc7477c3cf4139ad75773fea6e/docs/db/T277-17-core-runbook.md#실행-신원과-사전점검)과 `packages/db/scripts/preflight-g09.sql`(`BEGIN READ ONLY`·`SET LOCAL row_security=off`·4검사·`ROLLBACK`), DB 설계 회신. `row_security=off`는 RLS 우회 권한을 주지 않으므로 migration LOGIN의 READ ONLY 실행만으로 preflight 신원을 확정하지 않는다. 4절 migrate 2항·4-3절 4행·5절에 합쳤다. 신원 선정·생성·부여 승인이 아니다.
> 이전 판: draft-9(`12f55e7`, 3a 활성화 신원·4-3절 11행, T277-66) · draft-8(`86886b2`, 연락처 KEK, T277-62) · draft-7(`7088796` 기준, T277-50·보완 T277-55·T277-59) · draft-6(`e9f747f`·`ce1caf2`, 안전한 DB 전환·복구 절차) · draft-5(`743ec5b`, amd64 CI·WIF 설계·e2e-smoke 보류 표시) · draft-4(`4e551a0`, PG17.12·DB 3검사 연결, T277-12의 **Free A안** 유지) · draft-3(`b5d8d10`·`bb39390`) · draft-2(`c67dd08`) · draft-1(T277-06). 바뀐 것은 6절.
> 상태: 서버 빌드는 **네이티브 Linux amd64**다. CI는 GitHub 필수 체크 7개를 포함한 18잡이고, 프로젝트 병합 관문은 4-1절에 둔다. 배포·게시·서명 워크플로와 WIF/IAM은 **설계만**이며 실제 자원 생성·비밀 주입·이미지 push·배포는 하지 않는다. 미구현 앱 시험·서버 이미지 검증과 CI 골격 성공은 구분한다. draft-7은 배포 절차 문서만 바꾼다: web 신뢰 설정값 공급(4-2절)·기동 전 fence 대조(서버 배포 순서 3a단계)·migration 적용 순서표(4-3절). 값 설정·자원 생성·운영 실행은 없다. draft-7 보완(T277-55): migrate 1단계에 DB 이름·연결 대상 대조 위치를 [INFRA 2-3절](https://github.com/tom783/sellerOrder/blob/b802af844619440e5a8484a80f5494b92200abbe/docs/contracts/INFRA.md#2-3-db-이름-공간-분리실제-연결-대상-대조) 참조로 연결했다(대조 실행·차단 시험은 미실시). draft-8(T277-62)은 연락처 전용 KEK 결정(INFRA 4-1절)을 비밀 주입·4-3·5절에 반영한다. 키 생성·IAM·KMS 호출·회전은 하지 않았고 연락처 writer/resolve는 계속 닫혀 있다. draft-9(T277-66)는 3a단계 활성화 신원(별도 승인 배포 신원, owner membership `INHERIT FALSE`·`SET TRUE` 점검)과 실행 순서를 명확히 하고 4-3절에 11행 `20261214160000_supplier_templates.sql`(history 11)을 채운다. 문서만 바꾸며 운영 실행·자원·IAM·비밀 변경은 없다. draft-10(T277-69)은 preflight 실행 신원을 "migration LOGIN READ ONLY 제안"에서 세 상태(DB 전역 조회 요구 확인됨 / 인프라 신원 설계·제공 미완료 / DevOps 생성·부여·격리 실증 미완료)로 나눈다. 실제 배포 차단은 그대로이고 문서만 바꾼다.

## 1. 원격 저장소 — GitHub 공개 저장소와 기본 브랜치 보호

- [tom783/sellerOrder](https://github.com/tom783/sellerOrder)는 개인 계정 소유의 공개 저장소이며 기본 브랜치는 `main`이다. 2026-12-26 KST에 저장소 API의 `visibility=public`·`private=false`와 브랜치 API의 `protected=true`를 확인했다.
- `main`은 활성 [규칙 세트 30016068](https://github.com/tom783/sellerOrder/rules/30016068)의 적용을 받는다. GitHub는 PR과 필수 체크 7개를 요구한다. 프로젝트는 동일 PR head에서 CI 18개 모두의 성공을 요구한다(4-1절). 별도의 클래식 브랜치 보호 조회는 404이고, 적용 중인 규칙은 `GET /repos/tom783/sellerOrder/rules/branches/main`에서 확인한다.
- Actions는 켜져 있으며 저장소 자체 러너와 GitHub Environment는 각각 0개다. GitHub가 호스팅하는 공개 저장소 표준 `ubuntu-24.04` x64 러너는 4 vCPU이며 무료다. 유료 러너·플랜 변경에는 오너 승인이 필요하다. [GitHub 호스팅 러너 사양](https://docs.github.com/en/actions/reference/runners/github-hosted-runners#standard-github-hosted-runners-for-public-repositories)
- 2026-12-13의 비공개 플랜 A안, 브랜치 보호 API의 당시 403, ARM64 시험과 비용 추정은 초기 기록이다(1-1절과 4절 승인 관문). 현재 표준 공개 러너의 비용을 1-1절의 비공개 추정에서 가져오지 않는다. GitHub Environment를 통한 승인 관문은 아직 구성하지 않았으며 배포 승인 절차는 4-1절 G4를 따른다.

### 1-1. T277-11 시험 PR 실측(12-13 이력)·draft-5 월 사용량 추정(12-14)

대상: [PR #2](https://github.com/tom783/sellerOrder/pull/2), 워크플로 판 `cab999d`, [7잡 성공 실행](https://github.com/tom783/sellerOrder/actions/runs/49114367603). **벽시계 78초(1분 18초)** — timing API `run_duration_ms=78000`, 22:17:26 KST 생성부터 마지막 잡 22:18:44 종료까지. 15분 이내다. 캐시 복원 성공 조건의 골격 기준 1표본이며 p95는 아직 산정하지 않는다.

러너 사용 시간은 `gh run view 49114367603 --json jobs`의 시작·종료 차이다. timing API의 `billable.total_ms`는 0으로 반환되어 실제 사용 시간 0으로 해석하지 않았다. **잡마다 분 단위 올림**한 예산용 분과 [공식 단가](https://docs.github.com/en/billing/reference/actions-runner-pricing)를 기록한다. 청구서 확정값은 아니다.

| 잡 | 표준 러너 | 실측 초 | 실측 분 | 예산용 올림 분 | 포함 사용량 차감 추정 |
|---|---|---:|---:|---:|---:|
| setup | Linux x64 | 22 | 0.367 | 1 | $0.006 |
| static | Linux x64 | 45 | 0.750 | 1 | $0.006 |
| unit | Linux x64 | 27 | 0.450 | 1 | $0.006 |
| integration | Linux x64 | 50 | 0.833 | 1 | $0.006 |
| contract | Linux x64 | 24 | 0.400 | 1 | $0.006 |
| build | Linux ARM64 | 43 | 0.717 | 1 | $0.005 |
| e2e-smoke | Linux x64 | 31 | 0.517 | 1 | $0.006 |
| **PR 1회 합계** | x64 6잡 + ARM64 1잡 | **242** | **4.033** | **7** | **$0.041** |

위 실측은 **이전 ARM64 CI의 역사 기록**이다. draft-5의 예산은 같은 잡별 올림 분을 사용하되 7잡 모두 x64로 계산한다. 기본 가정은 **월 코드 PR 50건 × PR당 1회 실행 + main push 50회**다. CI 1회 7분은 $0.042, 별도 main amd64 이미지 잡은 Dockerfile이 없어 실측 대신 **잡 상한 10분/회($0.060)**를 예약한다. 따라서 PR당 7분, main당 17분이다. 추가 push·재실행은 별도로 더하고 문서 전용 생략에 따른 절감은 반영하지 않았다. amd64 전환 뒤 실측 비용으로 확정한 값은 아니다.

| 월 시나리오 | PR CI 분 | main 7잡 분 | main amd64 예약 분 | 월 합계 분 | 월 차감 추정 | Free 월 $12 대비 |
|---|---:|---:|---:|---:|---:|---:|
| PR 20회 + main 20회 | 140 | 140 | 200 | 480 | $2.88 | 24% |
| **PR 50회 + main 50회(가정)** | **350** | **350** | **500** | **1,200** | **$7.20** | **60%** |
| PR 100회 + main 100회 | 700 | 700 | 1,000 | 2,400 | $14.40 | 120% — 현재 예산 밖 |

Free는 월 고정 분 수 대신 **공유 compute $12**를 포함한다([공식 과금](https://docs.github.com/en/billing/concepts/product-billing/github-actions)). x64만 쓰면 약 2,000분, ARM64만 쓰면 약 2,400분이며 다른 저장소·샌드박스 사용량과 공유한다. 계정 `plan`은 비어 있고 사용량 API는 `user` scope 부족으로 404라 **계정 잔여 포함분은 미확인**이다. 권한·예산·결제 설정은 바꾸지 않았다. 표는 이 저장소 추정이며 청구액 0을 보장하지 않는다. 아티팩트를 저장하지 않고 pnpm 캐시는 기본 10GB 범위만 사용한다.

**T277-11 당시 검증 범위:** PG 17 컨테이너 기동·버전 조회, 기존 lint/typecheck/unit(5개)/build, OpenAPI 문법·참조, 기획 원장 대조와 Caddy 문법·HTTP·WebSocket 라우팅은 실행했다. `ci:integration`·`ci:contract`·`ci:image-smoke`·`ci:e2e-smoke`, 서버 Dockerfile·이미지 `web/worker/migrate`·DB 마이그레이션·health SHA/시각은 당시 미구현이라 해당 시험은 경고로 보류했다. 이후 DB 마이그레이션·3검사는 PR11/12에서 연결됐고 3절에 반영했다. **7잡 녹색은 미구현 앱 시험 통과가 아니다.** `e2e-smoke`의 보류 표시와 실패 전환은 3-1절. 앱 명령 추가 후 다시 실측한다. 목록·Caddy 경로는 [구축 기록](CI_T277_11.md)에 있다.

**이전 ARM 실행:** 위 [build 잡](https://github.com/tom783/sellerOrder/actions/runs/49114367603/job/151081294941)에서 `aarch64` 확인·web/local 빌드를 실행했다. 당시 main 전용 이미지 워크플로의 수동 실행은 default branch 미등록으로 HTTP404였다. draft-5는 그 파일을 `image-amd64.yml`로 바꾸고 PR의 `build`도 x64로 통일한다(3절). 서버 Dockerfile은 여전히 없어 실제 서버 이미지 빌드·기동은 후속이다.

## 2. 대상 구조 — apps/worker 결정 반영

TECH_SPEC 5-3 결정 3·TECH_REVIEW X-5(개발 총괄 결정): **`apps/worker`는 별도 앱**, 서버는 **이미지 하나·실행 명령 둘(`web`/`worker`)**로 같이 배포한다.

| 단위 | 내용 | CI·배포에서의 뜻 |
|---|---|---|
| `apps/web` | Next.js: 판매자 화면·공급사 포털·대표 HTTP API(`/v1/*` 중 아래 둘 빼고) | 서버 이미지의 `web` 명령. GCE metadata·Secret Manager·Cloud KMS 접근 없음, DB는 호스트가 주입한 제한 자격만 |
| `apps/worker` | Node 상주: 스케줄러(10초 tick)·작업자·실행기 창구(`/v1/runner/*` HTTPS·WSS)·웹훅(`/v1/webhooks/*`) | 같은 이미지의 `worker` 명령. 플랫폼 비밀은 Secret Manager, 토스 자격의 KEK와 공급처 연락처 전용 KEK(서로 다른 키, 4절)는 Cloud KMS. worker·PG/백업은 같은 VM 서비스 계정·권한 합집합을 공유(INFRA 2-2·4절). 토스 호출은 worker→예약 regional 외부 IPv4 출구만 |
| `apps/local` | Electron 껍데기 + Playwright 엔진(Mac) | 서버 이미지와 따로 버전·서명·배포(4절). PR에선 TypeScript 빌드만 |
| `packages/*` | Job 계약·정규화·스키마 | web·worker·local이 같이 쓴다. 바뀌면 세 앱 모두 검사 |
| 앞단 | Caddy(TLS) 하나: `/v1/runner/*`·`/v1/webhooks/*` → worker, 나머지 → web | Caddy 설정은 저장소에 두고 CI에서 문법 검사·라우팅 시험(3절) |
| DB | INFRA 제안 A는 같은 VM의 **PostgreSQL17+pgBackRest** 커스텀 이미지. 대안 B/C는 Cloud SQL. 작업 큐도 PG(`SKIP LOCKED`), Redis 없음 | CI 통합 시험은 PG **17.12** 고정. 운영 minor/digest·pgBackRest 판은 배포 전 핀·백업/복원/expire 일치 검증 |

이미지 하나로 두는 이유: web·worker가 같은 커밋·같은 `packages/*`(Job 계약) 버전을 쓰게 되어 배포 단위와 계약 버전이 하나로 맞는다. 단일 호스트이므로 1단계는 **web 교체 때 짧은 중단을 허용하고 무중단을 약속하지 않는다**(INFRA 2-2, TECH_SPEC 5-3).

- 이미지 구성 제안: 다단계 Dockerfile 하나 → 마지막 단계에 web(Next.js standalone 출력)과 worker 번들을 함께 넣고, 진입점은 `web`/`worker` 인자로 고른다. 이미지 안에 비밀·`.env`를 넣지 않는다(빌드 단계에서 비밀 검사).
- 이미지 라벨(build-info, R8): 커밋 SHA·빌드 시각·Job 계약 버전. web·worker 모두 health 응답에 같은 값을 내보내 배포 뒤 대조한다(4절).
- 일회성 마이그레이션도 같은 이미지의 세 번째 명령(`migrate`)으로 돌린다[제안 — 명령 이름·구현은 개발 총괄/DB 설계].

## 3. PR CI — **벽시계 15분 상한**

목표: p95 12분 이내, PR 15분 상한. Actions에는 워크플로 전체 timeout이 없으므로 setup 시작부터 870초 공유 마감을 긴 명령에 적용하고 각 잡의 `timeout-minutes`도 유지한다. 러너 대기/취소 지연은 별도로 관측한다. 15분을 넘는 일은 PR CI에 두지 않는다.

| 잡(병렬) | 내용 | 잡 상한 | 비고 |
|---|---|---:|---|
| `setup` | pnpm 저장소 캐시 복원, `pnpm install --frozen-lockfile`, 변경 범위 계산(turbo `--filter=...[origin/main]` 또는 동등) | 4분 | 캐시 키: lockfile 해시. Node 버전은 `.nvmrc`/`packageManager` 고정(착수 시점 활성 LTS, TECH_SPEC 5-3) |
| `static` | lint·typecheck(영향 패키지만, 캐시) · 비밀 검사 · 의존성 취약점 high 이상 · Dockerfile lint | 6분 | |
| `unit` | 단위 테스트(vitest 등), 필요 시 2샤드 | 8분 | 시각 경계(KST 07:59:59/08:00/21:59:59/22:00, 자정 넘는 창, 600회 경계)·T−60 창 밖/T 창 안 점검 한 번·`confirmation_until` 경계는 고정 시계로(INFRA 6·11절). 시작=끝 업무 시간은 저장 거부(422) 시험(C-01) |
| `integration` | `setup`과 아래 통합 시험 여덟 잡의 결과가 모두 정확히 success인지 항상 집계 | 2분 | 필수 체크 이름 유지. failure·cancelled·skipped·빈 결과는 실패 |
| `integration-db` / `-extra` / `-c` / `-d` | 각각 독립된 PG 17.12에서 DB 제약 시험을 네 묶음(A / B / C / D)으로 실행. d는 보관 suite도 실행 | 각각 10분 | 단계별 원래 범위 유지, 각 검증은 새 DB 사용 |
| `integration-db-migrations` / `integration-db-migrations-b` | 마이그레이션 검증을 두 묶음으로 나눠 각각 독립된 PG 17.12에서 실행 | 각각 10분 | A는 checksum·clean install과 초기 업그레이드, B는 반품·교환 업그레이드부터 실행 |
| `integration-server` / `integration-server-b` | 각각 독립된 PG 17.12 서비스 DB에 migration을 적용하고 모의 서버 통합 시험을 두 묶음(A / B)으로 실행. schema·types 검사는 앞 잡에서만 | 각각 10분 | 합성 데이터·모의 서버만 사용, 외부 서비스 실호출 없음(INFRA 8·11절) |
| `contract` | Job 계약 스키마 호환(구버전 실행기 페이로드 수용), OpenAPI(`docs/contracts/openapi.yaml`) 검사, 웹 API 생성 타입 재현(`pnpm api:web-types:check`), `docs/planning` 원장 일관성 검사 | 4분 | `sync_spec.py`에 검사 전용 모드(쓰지 않고 차이만 실패)가 없으면 개발 총괄에 추가 요청 |
| `build` | **linux/amd64** 서버 이미지 한 개 빌드(push 없음) → 같은 이미지로 `web`·`worker` 두 명령을 각각 기동해 health 확인 → Caddy 설정 `caddy validate`와 라우팅 시험(`/v1/runner/*`·`/v1/webhooks/*`는 worker, 나머지는 web, WSS 업그레이드 전달) · `apps/local` TypeScript 빌드(패키징 없음) | 10분 | x64 네이티브, 아래 아키텍처 결정 |
| `e2e-chromium-1` / `-2` / `-3` | 독립 러너마다 웹 빌드·모의 서버 기동·Chromium 묶음 하나 실행 | 각각 10분 | 전체 E2E·브라우저 행렬은 main 야간/수동 |
| `e2e-smoke` | `setup`과 세 묶음의 성공·시험 수 확인 | 2분 | GitHub 필수 체크 이름 유지 |

새 DB 제약 시험은 `packages/db/package.json`의 `db:verify`에 추가하고 `scripts/ci/db-verify-groups.json`의 A~D 가운데 한 곳에도 등록한다. 새 서버 통합 시험 파일(`packages/server/test/**/*.integration.test.ts`)은 `scripts/ci/server-test-groups.json`의 A나 B에 등록한다. setup이 문서 전용 변경에서도 두 목록의 미등록·중복·없는 파일·잘못된 묶음 이름·빈 묶음을 막는다. 어느 잡이 어느 묶음을 어떤 조건에서 돌리는지는 `scripts/ci/test_integration_workflow.py`가 `ci.yml`과 대조한다.

DB PR의 새 제약 시험은 A~D 가운데 최근 실측 시간이 짧은 잡에 배치하고, 새 업그레이드 시험은 `db:verify:migrations`에 추가한다. CI는 `scripts/ci/db_groups.py`에서 그 목록을 읽고 `verify-return-exchange-upgrade.ts`부터 B로 나눈다. 잡별 실측 시간을 보고 분할 지점을 조정한다.

- 경로별 실행: `apps/worker/**`·`packages/**` 변경은 `integration`·`contract`·`build`를 반드시 돌린다. `apps/local/**`만 바뀌면 서버 이미지 빌드를 건너뛰고 local 빌드·`contract`를 돌린다. 일반 문서만 바뀌면 `contract`에서 문서 검사를 돌린다. Chromium 스모크는 경로와 상관없이 실행한다(3-1절). 예외인 계약 입력은 `scripts/ci/scope.py`의 `CONTRACT_INPUTS`에 있는 `docs/contracts/openapi.yaml`·`docs/contracts/API.md`·`docs/contracts/DB.md`다. 이 문서만 바뀌면 `code`·`server`·`local`은 false로 유지하면서 `contract`를 true로 하여 웹 타입 재현과 Job 계약 호환 시험을 실행한다(DB.md의 별도 DB 검증은 아래 참조). 시험의 `docs/` 문자열 참조와 목록은 `scripts/ci/test_scope.py`가 대조한다. 경로를 여러 문자열로 나누거나 동적으로 계산하거나 검사 범위 밖의 도우미·외부 패키지에서 읽는 경우는 자동으로 찾지 못하므로 계약 시험 변경 시 직접 확인한다. 디자인 폴더의 코드 입력은 현재 없고 `CODE_INPUTS`와 코드 참조 대조를 유지한다. 발단은 [PR #191](https://github.com/tom783/sellerOrder/pull/191)에서 API·DB 문서를 시험이 읽는데 문서 전용 변경 시 시험이 생략된 것이다.
- 이름을 바꾸거나 옮긴 파일은 옛 경로와 새 경로를 모두 판정에 넣는다(`git diff --no-renames`). 코드 파일을 문서 경로로 옮긴 PR도 문서 전용이 아니다(T277-249).
- DB 검증 문서 입력은 `scripts/ci/scope.py`의 세 목록으로 별도 판정한다. `db:verify`: `docs/contracts/DB.md`, `docs/planning/index.json`, `docs/db/evidence/T277-94-inputs.json`, `T277-96-inputs.json`, `T277-99-inputs.json`; `db:verify:migrations`: `docs/contracts/DB.md`(적용 전 확인 조회를 앞 판에서 돌린다, T277-205)와 같은 evidence 폴더의 `T277-35-inputs.json`, `T277-36-review-inputs.json`, `T277-44-inputs.json`, `T277-46-implementation-inputs.json`, `T277-89-inputs.json`. `db:verify:retention:suite`의 문서 입력은 현재 없다. 문서 입력만 바뀌면 해당 검증과 격리 PG·의존성 준비만 실행하며 서비스 PG, 모의 서버 통합 시험 및 다른 DB 검증은 생략한다. DB.md는 계약 시험도 실행한다. 서버·공유 코드 변경의 기존 검증은 모두 유지한다.
- `test_scope.py`는 세 package 명령에서 정적 import와 문자열 `scripts/*.ts` 호출을 재귀 추적해 문서 경로와 목록을 대조한다. 문자열 분할·동적 계산·동적 호출·외부 패키지·비문자열 접근은 자동으로 찾지 못하므로 관련 코드 변경 시 직접 조사한다. CI에서 호출하지 않는 `measure-home-snapshot.ts`는 대상이 아니다.
- 단일 실측(2026-12-23 UTC, 각 1회): [DB.md만 변경한 PR의 integration](https://github.com/tom783/sellerOrder/actions/runs/51451405910/job/158993620643)은 시작~끝 3분 42초, `DB 제약 시험(db:verify)` 단계는 3분 15초(격리 DB 역할 준비·마이그레이션 포함). 비교 대상 [서버·공유 코드 검사 main integration](https://github.com/tom783/sellerOrder/actions/runs/51449649981/job/158987851529)은 5분 4초다. 러너 및 부하에 따른 변동이 있어 한 번의 참고값이다.
- 같은 브랜치의 이전 실행은 `concurrency: cancel-in-progress`로 끊는다.
- 액션은 커밋 SHA로 고정, `permissions:` 최소(기본 `contents: read`). **PR CI는 어떤 비밀도 쓰지 않는다**(포크·외부 기여 대비 포함).
- **GCE 경계 시험:** 실제 VM에서 web/Caddy는 metadata·Secret Manager·KEK 접근을 거절하고 worker·PG/백업만 동일 VM 신원을 쓰는지 확인한다(INFRA 2-2·4·11절). PR의 코드 검사로 VM 경계 성공을 주장하지 않는다. web의 Google 비밀/복호화 SDK import 금지는 lint 후속 제안이며 실제 음성 시험은 별도 승인된 임시 staging에서 한다.
- **서버 아키텍처 결정: `linux/amd64`.** INFRA 2-1절 후보 **`e2-standard-2`는 x86_64**이므로 ARM64 단독 이미지를 실행할 수 없다. PR `build`와 main `image-amd64.yml`은 `ubuntu-24.04`에서 `uname -m = x86_64`를 확인하고, 공통 `scripts/ci/server-image.sh`는 `docker build --platform linux/amd64` 및 산출 이미지 `.Architecture = amd64`를 검사한다. QEMU·다중 플랫폼 빌드는 추가하지 않는다. CI 18잡에 공유 870초 마감과 각 잡 timeout을 적용해 PR 15분 상한을 지킨다. 서버 Dockerfile/`ci:image-smoke` 미구현은 명시적으로 보류하며, Mac 설치 파일의 OS/아키텍처 시험은 별도 릴리스 계약으로 남긴다.
- **CI가 실패하면 실패한 잡만 다시 돌려도 된다(Re-run failed jobs, T277-280).** `setup`은 마감을 `시각@시도 번호`로 내보낸다. `scripts/ci/within-budget.sh`는 시도 번호가 같으면 공유 마감을 그대로 쓴다. 첫 시도와 전체 재실행이 여기에 든다. 번호가 다르면 `setup` 없이 다시 도는 잡이므로 그 잡의 첫 `within-budget.sh` 호출부터 870초를 새로 주고, 같은 잡의 다음 명령도 그 마감을 쓴다. 다시 도는 잡은 서로 다른 마감을 갖지만 잡 한도가 최대 10분이고 뒤 집계 잡 `integration`·`e2e-smoke`는 각각 2분이라, 러너 대기를 빼면 재시도도 15분 안에 끝난다. 발단은 옛 마감이 남아 시험 도중 끊긴 [실행 51736945642의 두 번째 시도](https://github.com/tom783/sellerOrder/actions/runs/51736945642/attempts/2)다.
- **저장소 받기가 멈추면 1분에 끊고 한 번 더 받는다(T277-282).** 저장소를 받는 모든 잡의 첫 `actions/checkout`은 1분, 실패했을 때만 도는 `저장소 다시 받기`는 2분으로 묶는다. 둘 다 멈춰도 약 3분이라 가장 짧은 잡 한도 4분 안에 이유가 보이게 끝난다. 최근 40개 실행의 받기는 중앙값 5초이고 멈춘 두 건을 빼면 최대 14초다. git의 저속 한도(`GIT_HTTP_LOW_SPEED_*`)는 TLS 연결이 끝나기 전의 멈춤을 끊지 못해 쓰지 않는다. 새 잡을 더할 때도 두 단계를 같이 넣는다. `scripts/ci/test_checkout.py`가 대조한다. 발단: [238초 멈춘 contract](https://github.com/tom783/sellerOrder/actions/runs/51740418316/attempts/1), [414초 걸린 unit](https://github.com/tom783/sellerOrder/actions/runs/51739145043).
- 15분 초과가 3회 연속이면 가장 느린 잡을 샤딩/캐시/야간 이동 중 하나로 고친다. 상한을 늘리지 않는다.

### 3-0. 통합 잡 시간과 분리 결정 (T277-185)

2026-12-24 KST에 `gh run view --json jobs`로 최근 완료 실행 중 서버 통합 단계가 실제 실행된 20건을 역순 수집했다. 이미 제공된 51460560326·51459916397 수치는 재측정하지 않고 그대로 사용했다. 이 20건에 도달할 때까지 서버 단계가 생략되었거나 그 전에 끝난 완료 실행 35건을 제외했다. 진행 중 실행은 제외 수에 넣지 않았다. 실패 1건은 별도 표시하고 통계에서는 제외했다. 초 단위 시작·종료 차이이고 준비는 컨테이너·checkout·pnpm 단계 합이다. PG는 서비스 migration과 격리 PG 준비의 합이며 옛 실행은 두 단계가 합쳐져 있어 `—`로 표시했다. 비율은 전체/600초다.

| 실행 | 결과 | 전체 초(%) | 준비 | PG | DB 제약 | migration | 보관 | schema·types | 서버 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| [51460560326](https://github.com/tom783/sellerOrder/actions/runs/51460560326) | 성공 | 518 (86.3%) | 25 | 9 | 196 | 58 | 45 | 1 | 181 |
| [51460218601](https://github.com/tom783/sellerOrder/actions/runs/51460218601) | 실패 | 432 (72.0%) | 36 | 13 | 156 | 46 | 35 | 1 | 140 |
| [51459916397](https://github.com/tom783/sellerOrder/actions/runs/51459916397) | 성공 | 305 (50.8%) | 35 | 8 | 109 | 29 | 24 | 1 | 97 |
| [51459873516](https://github.com/tom783/sellerOrder/actions/runs/51459873516) | 성공 | 483 (80.5%) | 33 | 12 | 200 | 53 | 41 | 2 | 138 |
| [51459365848](https://github.com/tom783/sellerOrder/actions/runs/51459365848) | 성공 | 304 (50.7%) | 29 | 8 | 108 | 28 | 24 | 1 | 99 |
| [51458140971](https://github.com/tom783/sellerOrder/actions/runs/51458140971) | 성공 | 310 (51.7%) | 30 | 7 | 111 | 29 | 24 | 1 | 99 |
| [51456717014](https://github.com/tom783/sellerOrder/actions/runs/51456717014) | 성공 | 428 (71.3%) | 30 | 12 | 157 | 46 | 35 | 1 | 141 |
| [51455694435](https://github.com/tom783/sellerOrder/actions/runs/51455694435) | 성공 | 310 (51.7%) | 32 | 8 | 109 | 28 | 24 | 1 | 99 |
| [51454494142](https://github.com/tom783/sellerOrder/actions/runs/51454494142) | 성공 | 425 (70.8%) | 30 | 12 | 159 | 46 | 34 | 1 | 137 |
| [51454494063](https://github.com/tom783/sellerOrder/actions/runs/51454494063) | 성공 | 318 (53.0%) | 34 | 8 | 111 | 29 | 25 | 1 | 102 |
| [51454053367](https://github.com/tom783/sellerOrder/actions/runs/51454053367) | 성공 | 372 (62.0%) | 25 | — | 153 | 41 | 29 | 1 | 118 |
| [51452327080](https://github.com/tom783/sellerOrder/actions/runs/51452327080) | 성공 | 451 (75.2%) | 30 | 12 | 170 | 49 | 36 | 1 | 145 |
| [51449649981](https://github.com/tom783/sellerOrder/actions/runs/51449649981) | 성공 | 304 (50.7%) | 30 | — | 113 | 28 | 24 | 1 | 99 |
| [51449539286](https://github.com/tom783/sellerOrder/actions/runs/51449539286) | 성공 | 364 (60.7%) | 26 | — | 148 | 40 | 28 | 0 | 115 |
| [51447542850](https://github.com/tom783/sellerOrder/actions/runs/51447542850) | 성공 | 509 (84.8%) | 25 | — | 200 | 58 | 44 | 2 | 172 |
| [51445735138](https://github.com/tom783/sellerOrder/actions/runs/51445735138) | 성공 | 382 (63.7%) | 26 | — | 154 | 41 | 30 | 1 | 122 |
| [51445431585](https://github.com/tom783/sellerOrder/actions/runs/51445431585) | 성공 | 448 (74.7%) | 27 | — | 183 | 51 | 36 | 2 | 142 |
| [51443734451](https://github.com/tom783/sellerOrder/actions/runs/51443734451) | 성공 | 497 (82.8%) | 24 | — | 196 | 56 | 43 | 2 | 168 |
| [51442499614](https://github.com/tom783/sellerOrder/actions/runs/51442499614) | 성공 | 508 (84.7%) | 34 | — | 186 | 58 | 44 | 1 | 174 |
| [51442224567](https://github.com/tom783/sellerOrder/actions/runs/51442224567) | 성공 | 313 (52.2%) | 33 | — | 115 | 29 | 24 | 1 | 100 |

성공 19건의 최솟값/중앙값/최댓값(초): 전체 **304/382/518**(50.7/63.7/86.3%), 준비 24/30/35, PG 7/8.5/12(분리 기록 10건), 제약 108/154/200, migration 28/41/58, 보관 24/30/45, schema·types 0/1/2, 서버 97/122/181. 실패 run은 서버 통합 시험이 실패했다. 취소된 실행 중 서버 단계가 실제 시작된 것은 이 표본에 없다.

비교는 느린 run 51460560326의 준비 25초, 서비스 PG 3초, 격리 PG 6초, 제약 196초, migration 58초, 보관 45초, schema·types 1초, 서버 181초를 사용한다. 각 분리 잡에 준비 25초, 격리 PG를 쓰는 잡에 6초, 집계 잡에 예시 5초를 더한 모델이다. 종료·대기·집계 시간은 실측으로 달라지므로 초 합과 분 올림은 예상치다. 분 올림은 잡별로 올려 더하며 기존 518초는 9분이다. 공개 저장소 표준 러너이므로 금액은 무료이나 사용 분은 기록한다.

| 안 | 가장 긴 시험 잡 / 제한 대비 | 잡 초 합 / 증가 | 잡별 분 올림 합 / 증가 | 변경·유지 | migration 시험 증가 여유 |
|---|---:|---:|---:|---|---|
| 제한만 늘리기 | 518초 / 10분의 86.3%; 13분이면 66.4% | 518초 / 0초 | 9분 / 0분 | 워크플로 제한 1줄, 검사·범위·필수 7잡 유지 | 13분 상한의 70%인 546초까지 28초. 공유 870초 마감은 그대로라 해결 보장 없음 |
| 두 잡: DB / 서버 | 330초 / 55.0% | 545초 / +27초 | 11분 / +2분 | 워크플로 실제 변경 124줄(추가 80·삭제 44), 분리 2잡·집계 1잡, 기존 검사·조건·7잡 유지 | 70% 경계 420초까지 DB 잡 90초. 새 시험 5개의 실행 시간이 미정이므로 수용 가능 여부는 실측 필요 |
| 세 잡: 제약 / migration·보관 / 서버 | 227초 / 37.8% | 576초 / +58초 | 12분 / +3분 | 미구현 추정 약 180~230줄, 분리 3잡·집계 1잡, 격리 PG 준비 2회; 검사·조건·7잡 유지 | migration·보관 잡 134초에서 420초까지 286초. 시험 5개 이상도 실행 시간 미정 |

두 잡이 70% 조건을 만족하고 격리 PG 준비를 복제하지 않아 선택했다. 새 migration 시험 비용은 아직 알 수 없으며 90초가 5개 시험에 충분하다고 단정하지 않는다. 제한만 13분으로 늘리는 안은 공유 마감을 늘리지 못하며 향후 여유도 적다. 새 잡 중 어느 것도 잡 수준에서 범위로 skip하지 않는다. setup 실패와 분리 잡 실패·취소·생략을 집계 잡의 실패로 처리하고 문서 범위 밖은 단계만 생략한다. `scripts/ci/test_integration_workflow.py`가 분리 잡과 집계 needs를 대조한다.

보수적 상한 추정은 서로 다른 성공 실행의 단계별 최댓값을 합산한다. 준비(잡 설정 3 + checkout 6 + pnpm 27), 격리 PG 10, DB 제약 200, 도구 준비 1, migration 58, 보관 45, 정리·post 각 1초 세 개 = **353초(58.8%)**다. 이 준비 수치는 표본 밖 조회 실행도 포함한 상한이라 20건 표보다 클 수 있다. 실제 러너의 큐·인프라 변동과 이후 추가 검사의 실행 시간은 보장하지 않는다.

| 기존 검사 | 분리 후(지금 구조) | 기존 조건 |
|---|---|---|
| 서비스 PG 준비·migration | `integration-server`·`integration-server-b` | server; migration SQL 없으면 기존 경고 |
| DB 제약·격리 PG 준비 | `integration-db`(A)·`integration-db-extra`(B)·`integration-db-c`(C)·`integration-db-d`(D) | server 또는 db_verify; migration SQL 존재 |
| migration checksum·업그레이드 | `integration-db-migrations`·`integration-db-migrations-b` | server 또는 db_migrations; migration SQL 존재 |
| 보관·파기 suite | `integration-db-d` | server 또는 db_retention; migration SQL 존재 |
| schema·types | `integration-server` | server, migration SQL 존재 |
| 모의 서버 통합 | `integration-server`(A)·`integration-server-b`(B) | server |

#### 통합 시험을 여섯 잡으로 나눔 (T277-294, 2026-12-25 KST)

DB 세 잡(T277-240)과 서버 한 잡을 DB 네 잡과 서버 두 잡으로 나눴다. 기준은 **느린 러너에서도 잡 하나가 270초 이하**(330초에서 여유 60초)다. 막는 한계(잡 10분)와 알림(420초)은 그대로다.

**러너 속도를 가른 방법.** Actions 로그에는 CPU 모델이 없다. 그래서 잡마다 같은 시험이 전체 중앙값의 몇 배 걸렸는지로 갈랐다. DB 잡은 0.8배 미만을 빠른 러너, 1.14배 이상을 느린 러너로 봤고, 서버 잡은 시험 단계가 190초 미만이면 빠른 러너, 290초 이상이면 느린 러너로 봤다. 같은 시험이 느린 러너에서 약 1.6~1.9배 걸린다. 러너는 잡마다 따로 배정되므로 한 실행 안에서도 섞인다.

**나누기 전.** 2026-12-25 09:07~11:23 UTC에 시작한 실행 41번 가운데 성공한 잡의 첫 시도만 셌다. 취소된 실행과 실패한 잡은 뺐고 문서만 바뀐 실행의 extra도 뺐다. 칸은 `건수: 최소/중앙/최대`(초)다. PR #299에서 시험과 묶음이 바뀌어 따로 적는다. #299가 들어간 쪽은 5번뿐이라 적다.

| 잡 | #299 전, 빠른 러너 | #299 전, 느린 러너 | #299, 빠른 러너 | #299, 느린 러너 |
|---|---:|---:|---:|---:|
| `integration-db` | 9: 173/181/186 | 10: 274/282/286 | 1: 208 | 없음(중간 러너 3건 267/273/290) |
| `integration-db-extra` | 6: 176/182/189 | 7: 281/294/312 | 3: 184/192/197 | 2: 293/306 |
| `integration-db-c` | 7: 179/188/196 | 6: 270/272/276 | 없음 | 1: 306 |
| `integration-server` | 7: 219/221/229 | 7: 335/342/345 | 2: 220/226 | 1: 338 |

준비와 마무리(받기·설치·PG 기동·정리)는 DB 잡이 중앙값 39초, 최대 51초이고 서버 잡이 40초, 최대 54초다. 러너 속도와 거의 상관없다.

**후보 비교.** 느린 러너의 어림이다. #299까지 들어간 시험 시간을 느린 러너 값으로 환산하면 DB가 약 804초(제약 588, migration 170, 보관 46), 서버가 약 303초다. 여기에 준비 40초를 더했다. 괄호는 준비가 가장 길었던 경우다. 라와 다의 DB 잡 괄호에는 시험마다 가장 느렸던 값만 더한, 더 나쁜 경우를 적었다. 어림은 실제와 맞았다. 나누기 전 `integration-db-c`의 어림은 준비까지 약 302초였고, 그 뒤 느린 러너에서 돈 main [실행 51777301111](https://github.com/tom783/sellerOrder/actions/runs/51777301111)이 306초였다.

| 안 | 가장 긴 DB 잡 | 가장 긴 서버 잡 | 270초 | 늘어나는 러너 시간 |
|---|---:|---:|---|---:|
| 가. 있는 잡 사이에서 묶음만 옮기기 | 약 308초(319) | 약 343초(357) | 넘음 | 0 |
| 나. 서버만 둘로 | 약 308초(319) | 약 191초(205) | DB가 넘음 | 약 40초 |
| 다. DB 잡만 하나 더 | 약 243초(262) | 약 343초(357) | 서버가 넘음 | 약 40초 |
| **라. 나 + 다** | **약 243초(262)** | **약 191초(205)** | **됨** | 약 80초 |

라만 기준을 채운다. 실행 하나의 러너 시간은 중앙값 1,499초(잡별 분 올림 31분)에서 약 5% 는다. 공개 저장소의 표준 러너라 금액은 0이다. 동시에 도는 잡이 둘 늘어, PR이 한꺼번에 몰리면 러너를 기다리는 시간이 늘 수 있다.

| 묶음 · 잡 | 도는 것 | 느린 러너의 시험 시간(어림, 괄호는 시험별 최댓값의 합) |
|---|---|---:|
| A · `integration-db` | 제약 시험 26개 | 203초(211) |
| B · `integration-db-extra` | 제약 시험 7개 + migration 검증 | 199초(200) |
| C · `integration-db-c` | 제약 시험 19개 | 200초(209) |
| D · `integration-db-d` | 제약 시험 9개(취소·보내기 결과·직접 전달과 발송 달력의 동시성·변경 전파) + 보관 suite | 203초(208) |
| A · `integration-server` | 서버 통합 시험 파일 13개 + schema·types | 약 150초 |
| B · `integration-server-b` | 서버 통합 시험 파일 14개 | 약 150초 |

- 보관 suite를 D로 옮긴 까닭: migration 검증과 함께 두면 둘만으로 준비 포함 약 255초(최대 266초)라 migration 시험이 늘 자리가 없다.
- 묶음 안의 순서는 `db:verify`의 순서를 지킨다.
- 당시 전체 시간은 `e2e-smoke`(195~315초)가 정할 때가 많았다. 이후 Chromium 세 묶음으로 바꾼 근거는 3-1-3절에 있다.
- **다시 볼 신호:** 느린 러너에서 잡 하나가 270초를 넘으면 묶음을 옮기고, DB 네 잡이 모두 250초를 넘으면 잡을 더 나눈다.

### 3-1. Chromium 스모크와 필수 체크

`e2e-chromium-1`·`e2e-chromium-2`·`e2e-chromium-3`은 각각 표준 `ubuntu-24.04` x64 러너 한 대에서 기존 Playwright의 `--project chromium --shard=N/3` 배정으로 같은 시험을 실행한다. 세 잡의 공통 단계는 YAML 참조로 재사용한다. 잡마다 의존성 준비, Chromium 설치, 웹 빌드와 모의 서버 기동을 한 번씩 한다. 로컬 `pnpm run ci:e2e-smoke`는 `PLAYWRIGHT_SHARDS`(기본 2) 병렬 실행을 유지한다.

`e2e-smoke`는 `always()`로 `setup`과 세 잡을 기다린다. `setup`과 각 Chromium 잡의 결과가 정확히 `success`이고 각 잡의 통과 건수가 양의 정수일 때 성공한다. 시험 실패·불안정·건너뜀·0건·보고서 누락은 묶음 잡이 실패한다. 잡 실패·취소·건너뜀·출력 누락은 집계에서 막는다. GitHub가 건너뛴 필수 체크를 허용하므로 이 스모크는 문서·local 전용 변경에서도 세 묶음을 실행한다. [GitHub 필수 체크 안내](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks)

#### 3-1-1. 브라우저 준비 — apt를 쓰지 않음 (T277-258, 2026-12-25)

- **지금 방식:** 의존성 설치 뒤 `Chromium 내려받기` 단계가 `playwright install --only-shell chromium`만 돌린다. 한 번에 90초, 두 번까지다. 두 번 모두 안 되면 시험 전에 이유를 남기고 실패한다. `scripts/e2e-smoke.ts`는 CI에서도 `--with-deps`를 쓰지 않는다.
- **왜:** `--with-deps`는 Ubuntu 패키지 서버에서 37.6 MB(목록 14.9, 패키지 22.7)를 받는다. 이 서버가 느린 날에는 8분을 넘겨 10분 한도에 취소됐다([1차](https://github.com/tom783/sellerOrder/actions/runs/51709129841), [2차](https://github.com/tom783/sellerOrder/actions/runs/51735152799/attempts/1), [3차](https://github.com/tom783/sellerOrder/actions/runs/51736945642/attempts/1)).
- **잰 값:** 2026-12-25 실행의 e2e-smoke 58건에서 apt 단계는 최소 10초, 중앙값 18초, 최대 591초(끝나지 못하고 취소)다. Chromium 내려받기는 56건에서 3~5초다.
- **빠지는 것:** 새로 깔리던 9개는 모두 글꼴과 글꼴 도구다. 라이브러리는 `ubuntu-24.04` 이미지에 이미 있고 apt는 그중 13개의 판만 올렸다.
- **글꼴 영향:** 화면은 저장소의 `PretendardVariable.woff2`를 쓰고, `apps/web`의 화면 코드와 `tests/e2e`의 글자는 모두 이 글꼴에 있다. 화면 그림을 비교하는 시험은 없다. Pretendard에 없는 글자(한자, 이모지 등)의 폭을 재는 시험을 더할 때는 그 글꼴을 저장소에 넣는다. apt로 받지 않는다.
- **이미지가 바뀌어 라이브러리가 빠지면:** Playwright가 브라우저를 켤 때 빠진 이름을 대며 실패한다. 그때 그 패키지만 시간 제한을 두고 설치한다.

#### 3-1-2. 묶음 하나의 전체 제한 — 380초 (T277-288, 2026-12-25)

- **지금 값:** `playwright.config.ts`의 `globalTimeout`은 380초다. 각 묶음이 이 제한을 따로 갖는다. CI는 T277-347부터 세 묶음을 독립 러너에서 동시에 돌린다. 시험 하나의 제한 30초, expect 8초, 재시도 0, worker 1은 그대로다.
- **왜:** 240초였을 때 실패한 시험 없이 제한에만 걸려 끊긴 실행이 두 건 나왔다([#316](https://github.com/tom783/sellerOrder/actions/runs/51768259143), [#298](https://github.com/tom783/sellerOrder/actions/runs/51769886469)). 못 돈 시험까지 돌았다면 가장 긴 묶음이 약 288초였다(어림).
- **두 묶음의 실측:** 2026-12-25에 끝까지 돈 47회에서 묶음 1은 118~230초, 묶음 2는 124~235초다. 같은 시험이라도 러너에 따라 main의 최근 실행(51770060065)의 0.79~1.31배가 걸렸다.
- **아래쪽 근거:** #298과 #316이 모두 들어오면 긴 묶음이 보통 약 237초, 가장 느린 러너에서 약 310초다(어림). 380초는 여기에 70초가 남는다.
- **시험이 시작되는 조건.** 저장소 받기 또는 Chromium 내려받기가 재시도까지 실패하거나 의존성 설치·웹 빌드·서버 기동이 실패하면 다음 단계의 시험 묶음을 실행하지 않는다. 시험을 시작하면 세 묶음이 동시에 돈다. 각 묶음은 다른 묶음의 종료 상태와 관계없이 실행하며, 집계 잡이 세 결과를 함께 판정한다. 실패한 묶음을 자동으로 다시 시작하지 않으며, 공통 마감과 잡 한도는 별도로 적용된다.
- **묶음 잡 예산 계산.** 첫 checkout 60초와 첫 Chromium 내려받기 90초가 각각 멈췄다가 재시도에서 회복하고, 보통 준비 최대치 47초가 든다고 가정한다. Chromium 내려받기는 90초에 TERM을 보내고 최대 5초 뒤 KILL할 수 있다. 보수적으로 60 + 90 + 5 + 47 + 시험 380 + 마무리 7 = **589초**로 잡 한도 600초에 11초가 남는다. `setup`이 4분을 다 썼다면 러너 대기를 빼고 시험 시작 때 공유 마감까지 428초가 남아 이 계산에서는 공통 마감의 강제 종료 여유가 들지 않는다. 대기나 준비 지연이 더 길면 공통 마감 또는 잡 한도가 먼저 닿을 수 있다. 집계 잡은 2분 상한을 적용하고, 첫 시도와 전체 재실행에서 공통 마감이 지난 판정을 실패시킨다.
- **공통 마감과 잡 단독 재실행.** `within-budget.sh`는 남은 예산이 없으면 명령을 시작하지 않는다. 실행 중 마감에 닿으면 TERM을 보내고 최대 5초 뒤 KILL한다. 실패한 잡만 재실행해 `setup`의 시도 번호가 이전 값이면, 재실행 잡의 첫 호출에서 870초 마감을 다시 잡고 그 잡의 후속 명령은 같은 마감을 쓴다(3절). 이 재계산은 잡의 10분 상한을 늘리지 않는다.
- PR #370의 단독 재실행에서 이전 `setup` 마감보다 411초 늦은 시각으로 마감을 재계산했다. 첫 호출에는 870초, 바로 다음 호출에는 865초가 남았다. 540건이 통과했고, 잡은 305초, 두 번째 시도는 시작부터 성공 기록까지 310초였다. [첫 시도](https://github.com/tom783/sellerOrder/actions/runs/51937492605/attempts/1) 생성에서 두 번째 성공 기록까지는 696초다. 여러 시도를 합친 성공 지연과 한 시도의 실행 예산은 별도 값이다. [두 번째 시도](https://github.com/tom783/sellerOrder/actions/runs/51937492605/attempts/2) · [재실행 잡 로그](https://github.com/tom783/sellerOrder/actions/runs/51937492605/job/160582406639)
- **다시 볼 신호:** 독립 묶음 하나라도 320초(제한의 약 85%)를 넘으면 실제 시험 목록과 준비 시간을 대조하고 원인을 조사한다. 묶음 제한은 380초다.

#### 3-1-3. 한 잡에서 Chromium 세 묶음 실행 (T277-290, 2026-12-26 KST)

- [#367의 시도 1](https://github.com/tom783/sellerOrder/actions/runs/51933967938/attempts/1)과 [시도 2](https://github.com/tom783/sellerOrder/actions/runs/51933967938/attempts/2)는 같은 커밋에서 380초 제한에 닿았다. 각각 524건과 521건이 통과했고 16건과 19건은 실행되지 않았다. [#368의 이전 판](https://github.com/tom783/sellerOrder/actions/runs/51933922520/job/160569172718)도 522건이 통과하고 18건이 실행되지 않았다.
- [공개 저장소 표준 `ubuntu-24.04` 4 vCPU 비교 실행](https://github.com/tom783/sellerOrder/actions/runs/51936337063/attempts/1)은 같은 커밋의 안을 별도 VM에 배정했다. 한 잡 방식은 해당 VM 안에서 묶음을 동시에 돌렸다. 최대 묶음 시간은 기존 두 묶음 321.1초, 한 잡 세 묶음 291.6초, 세 잡 분리 156.6초였다. 최초 Chromium 잡 시작부터 마지막 Chromium 잡 종료까지는 각각 363초, 340초, 198초였다.
- 세 안에서 전체 시험 ID 540개가 일치했다. 세 묶음은 180건씩이며 누락·중복은 0건이다. 한 잡 세 묶음에서 #367의 타임아웃 양쪽과 공통인 521건의 시험별 시간 비율 중앙값은 1.11배였다. 이 표본의 가장 긴 묶음은 320초 아래였다. 이 비율에는 VM 배정 차이와 묶음 간 자원 경쟁이 함께 반영됐다. 비공개 저장소의 표준 2 vCPU 러너와 성능을 통제한 저속 러너에서는 측정하지 않았다.
- 세 잡 분리의 Chromium 잡 시간 합은 542초였다. 기존 `e2e-smoke` 체크 이름을 유지할 별도 집계 잡은 구현하지 않아 추가 실행 시간·대기 시간·러너 사용량은 미측정이다. 나머지 CI 잡을 포함해 계산한 338초도 이 집계 잡을 빼고 얻은 비교값이다. [PR #370 실측 표](https://github.com/tom783/sellerOrder/pull/370)
- #370은 기존 `e2e-smoke` 잡에서 세 묶음을 돌려 웹 빌드와 서버 기동을 한 번씩만 한다. 각 묶음 시간을 로그에 쓰므로 320초 신호를 같은 기준으로 다시 확인할 수 있다. `ubuntu-24.04` 표준 러너, 필수 체크 이름, 10분 잡 한도와 공유 870초 마감은 유지한다. [PR #370의 비교와 검증 기록](https://github.com/tom783/sellerOrder/pull/370)을 참고한다.

#### 3-1-4. 독립 잡에서 Chromium 세 묶음 실행 (T277-347)

- [#371 a35f05db 시도 1](https://github.com/tom783/sellerOrder/actions/runs/51948249567/attempts/1)은 375.1 / 380.0 / 358.7초, [시도 2](https://github.com/tom783/sellerOrder/actions/runs/51948249567/attempts/2)는 374.3 / 380.0 / 355.7초였다. 양쪽에서 두 번째 묶음의 같은 8건이 시작되지 않았다. [#367의 별도 판](https://github.com/tom783/sellerOrder/actions/runs/51949488014)은 541건이 통과했으며 묶음은 357.2 / 365.5 / 340.0초였다.
- [#371 격리 비교판의 동일 head 실행](https://github.com/tom783/sellerOrder/actions/runs/51951235816/attempts/1)은 동일한 시험과 Playwright 설정을 표준 `ubuntu-24.04` VM에 배정했다. CPU 제한 표본은 `taskset`으로 빌드·서버·브라우저 프로세스가 쓸 논리 CPU를 VM당 4개에서 2개로 제한했다. 이 표본의 561건 시험별 실행 시간 비율 중앙값은 표준 독립 잡 대비 1.305배였으며, 별도 VM 배정에 따른 차이도 이 비율에 반영된다.

| 비교 구성 | 묶음별 Playwright 시간(초) | Chromium 첫 잡 시작~관련 마지막 잡 종료(초) | 러너 점유 합(초 / 잡별 분 올림) |
|---|---:|---:|---:|
| [한 잡에서 세 묶음](https://github.com/tom783/sellerOrder/actions/runs/51951235816/job/160623564894) | 319.9 / 333.3 / 301.8 | 378 | 378 / 7 |
| 표준 독립 잡 세 개와 [필수 집계](https://github.com/tom783/sellerOrder/actions/runs/51951235816/job/160624749033) | 127.6 / 151.7 / 136.2 | 203 | 550 / 12 |
| CPU 두 개로 제한한 독립 잡 세 개 | 168.5 / 176.1 / 189.4 | 233 | 656 / 12 |

표준 독립 잡은 같은 비교판의 한 잡보다 종료까지 175초 짧았고, 세 VM의 준비와 집계까지 합친 점유는 172초 늘었다. 가장 긴 저속 묶음은 189.4초다. 점유 시간은 각 잡의 시작과 종료 차이의 합이며 공개 저장소 표준 러너의 실측 사용량이다. CI의 다른 잡과 대기 시간은 전체 run에서 별도로 확인한다.

- 기본 브랜치 기준 [구현 검증](https://github.com/tom783/sellerOrder/actions/runs/51951231524/attempts/1)에서는 181 / 180 / 180건, 격리 비교판에서는 187 / 187 / 187건이 통과했다. Playwright `--list`의 파일·전체 제목을 통과 로그와 대조해 각 판에서 누락·중복이 0건임을 확인했다. 묶음 안의 실행 순서는 기본 브랜치 기준 #367 로그, #371은 같은 판의 한 잡 구성과 일치했다. 구현 PR 최신 head의 전체 체크와 단독 재실행 결과는 [PR #378의 검증 기록](https://github.com/tom783/sellerOrder/pull/378)에 둔다.
- 묶음 잡만 다시 실행하면 GitHub Actions가 `e2e-smoke`도 다시 실행한다. 같은 run의 앞선 성공 잡 결과와 시험 수를 재사용한다. 재실행한 묶음은 기존 `setup` 출력의 시도 번호와 자기 번호가 다를 때 첫 준비 명령에서 870초 마감을 새로 받고, 의존성 설치·Chromium 준비·스모크가 그 마감을 공유한다. 잡은 최장 10분, 집계는 최장 2분이다. [GitHub 잡 재실행 안내](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)

### 3-2. 웹 API 생성 타입 재현 검사 (T277-80)

`contract` 잡의 의존성 설치 뒤에 `pnpm api:web-types:check`를 독립 단계로 실행한다. `scripts/web-api-types.ts`가 OpenAPI의 읽기 모델로 재생성한 바이트와 `apps/web/app/_shell/api.generated.ts`를 읽기 전용으로 대조하며, 다르면 실패한다. 기존 `within-budget.sh`의 공유 870초 마감과 잡 상한 4분을 그대로 적용한다.

위치를 `contract`로 정한 이유는 `docs/contracts/openapi.yaml`만 바뀌어도 `scope.py`의 `CONTRACT_INPUTS`에 따라 `contract=true`여서 이 단계가 실행되기 때문이다. `scripts/web-api-types.ts`·`apps/web/app/_shell/api.generated.ts`는 코드 경로라 각각 단독 변경에서도 `code=true`·`contract=true`다. 경로 판정 변경은 필요 없다. `tokens:check`는 `contract`가 아니라 `unit` 잡에서 돈다. `앱 단위 시험` 단계의 `pnpm unit`(`package.json`)이 `pnpm tokens:check`를 먼저 실행하고, 통과하면 앱별 단위 시험을 돌린다. 이 단계는 `server=true`일 때만 실행되며 토큰 원본 단독 변경도 여기에 든다(3절 T277-76).

| 원격 증거 | 실행·대상 | 결과·소요 시간 |
|---|---|---|
| 불일치 차단 | 별도 draft [시험 PR #89](https://github.com/tom783/sellerOrder/pull/89), head `9f7359df6fb501e04467c03bf4a952eca1b02249`의 [실패 run](https://github.com/tom783/sellerOrder/actions/runs/49831173843) | `ProductPage` 설명 한 줄만 바꾸고 생성물은 유지. setup 의존성·static·unit 본 검사는 생략돼도 `contract`의 재현 단계는 실행돼 **1초**, “웹 읽기 타입이 OpenAPI 원본과 다릅니다.”·종료 코드 1로 실패. 생성 시각부터 마지막 잡 종료까지 **41초**, setup 시작부터 **38초** |
| 원본 일치 | 작업 [PR #88](https://github.com/tom783/sellerOrder/pull/88), 구현 head `4e029d7ad506abcffa128a18aa11026fbc9f5a9e`의 [성공 단계 run](https://github.com/tom783/sellerOrder/actions/runs/49831013239) | 재현 단계 **1초**(00:20:16~00:20:17 KST), `contract` 성공. 최종 문서 반영 head의 전체 CI 결과는 PR 최신 체크와 대조한다 |

실패 시험은 `67e433f29237d8104b9fe702072b32b9b9cc60fa`에서 원복했고 시험 PR을 닫았다. 시험 브랜치와 작업 브랜치의 파일 차이가 0임을 확인했으며 작업 PR에는 시험용 계약·생성물 변경이 없다. 단계 시간은 Actions jobs API의 시작·종료 차이로 측정한 정수 초다. 위 성공 단계 run 뒤의 문서·위키 반영은 검사 입력·워크플로를 바꾸지 않으며, 병합 전에는 항상 작업 PR 최종 head와 run `headSha`를 일치시켜 전체 7잡을 확인한다(G2).

## 4. main 이후·배포 경로

| 단계 | 트리거 | 내용 | 승인 |
|---|---|---|---|
| main CI | main push | CI 17잡 + 별도 `image-amd64.yml`의 **linux/amd64** 이미지 한 개 빌드(push 없음). 라벨(커밋 SHA·빌드 시각·Job 계약 버전 = build-info), SBOM 생성은 후속 | — |
| 이미지 게시(미구현) | **같은 SHA의 main CI 성공 확인 뒤(4-1절 G3)** | 서울 Artifact Registry Docker 저장소에 SHA 태그 불변 게시, digest 기록. 경로는 `asia-northeast3-docker.pkg.dev/<PROJECT_ID>/<REPOSITORY>/<IMAGE>:<SHA>` | GitHub OIDC → WIF → 게시 전용 서비스 계정. 현재 push/인증 단계 없음 |
| staging 배포(미구현) | 별도 자원·비용·시험 범위 승인 뒤 수동 | IAP TCP 터널+OS Login으로 대상 VM의 승인된 배포 절차 실행(아래 순서). 상주 staging은 0개 | 오너 승인 전 임시 VM/IP/키 생성·dispatch 금지 |
| staging 음성 시험 | 승인된 임시 staging 배포 뒤 | web/Caddy의 metadata·Secret Manager·Cloud KMS 접근 거절, worker·PG/백업의 VM 공유 권한 확인, web→worker 내부 인증·목적 검사, 토스 테스트 앱 GET/미등록 거절·출구 IP 유지·토큰 재사용(INFRA 2-2·4·8·11절) | 실호출은 별도 키·예약 외부 IPv4를 가진 staging worker에서만 |
| production 배포 | 수동(`workflow_dispatch`, 이미지 SHA 지정) | staging과 같은 이미지·같은 순서, 직전 이미지 SHA 기록 | **배포마다 오너 승인** — 관문 방식은 아래 "승인 관문"(GitHub Environment 승인 관문은 미구성) |
| 되돌리기 | 수동 | 스키마 변경 배포는 writer 중지·영향 수집 뒤 후속 migration으로 roll-forward가 기본. 직전 SHA 이미지는 새 DB와 호환이 확인된 경우만 web·worker 함께 복귀(아래 절차) | 오너 승인 |
| Mac 실행기 | 오너 단계: `apps/local` 로컬 빌드·**ad-hoc 서명**(무료, DEC-026). 외부 시범 4주 전부터: 승인된 Mac 로컬에서 Developer ID 서명·공증·staple → **DMG(첫 설치)+ZIP(자동 업데이트)** → 별도 private Cloud Storage 배포 버킷, 인증 feed/승인된 최초 다운로드 경로의 짧은 signed URL(INFRA 5·7절) | Apple 비밀은 CI에 두지 않음(G6). 절차/업데이트 메타데이터의 Cloud KMS `cloudkms.cryptoKeyVersions.useToSign`은 **release 서비스 계정만**, 런타임 Job 서명키와 분리 | Apple 등록·결제는 오너 |
| Mac 되돌리기 | 수동 | downgrade 금지: 이전 코드를 **더 높은 새 버전**으로 재빌드·서명·공증해 재배포(INFRA 7절) | 오너 승인 |
| 야간 | 매일 1회 | 전체 E2E, 의존성 취약점, (P4부터) 복구 리허설 일부 | — |

**서버 배포 순서(staging·production 같음, INFRA 2-2·위 DB 인계 런북):** 구 writer와 새 schema가 동시에 동작하는 구간을 두지 않는다. 쓰기 차단부터 확인 후 재개까지의 짧은 중단은 배포 공지 범위에 넣는다.

1. 새 이미지 pull(SHA 지정), 이미지 라벨의 SHA·Job 계약 버전 확인.
2. worker 신규 Job 선점과 신규 쓰기 유입(웹훅 포함)을 막고, **web의 쓰기 경로도 Caddy 점검 503 또는 web 정지로 닫는다**. 이미 시작한 web 쓰기의 종료를 확인하고, worker 진행 Job은 확인 조회까지 drain한다(상한 `confirmation_until = not_after + 5분`, INFRA 6-3). 상한을 넘긴 미확인 쓰기는 결과확인필요 + 해당 계정 새 쓰기 중지로 남기며 **자동 재쓰기·재할당·재개하지 않는다**. 배포 공지의 최대 drain 대기 = 진행 Job 중 가장 늦은 `confirmation_until`. drain·상한 처리를 마친 **구 web·worker와 그 밖의 구 writer를 모두 정지하고 남은 쓰기 transaction이 없음을 확인한 뒤에만** 3단계로 간다.
3. 쓰기 차단을 유지한 채 같은 SHA 이미지의 일회성 `migrate` 컨테이너로 아래 적용 전 검사 → 적용 → 적용 뒤 검사를 수행한다. 적용할 migration과 그 앞뒤 확인은 4-3절 순서표를 따른다. 실패하면 구 writer를 재기동하지 않고 아래 중단·복구 절차를 따른다.
3a. **동의판 fence 활성화와 true 확인(T277-34, [T277-34 G11 런북](https://github.com/tom783/sellerOrder/blob/890caca457db5640765b2b1b4ef7fa9245b0ba41/docs/db/T277-34-auth-runbook.md) 3·4단계).** web·worker가 모두 멈춘 상태를 유지한 채 **별도 승인된 배포 신원**(동일 migration LOGIN 사용 가능, 일반 런타임 신원과 분리)으로 `so_activate_consent_snapshot(...)` 하나만 호출해 이번 배포 snapshot의 revision·세 version·세 본문 digest·manifest digest를 등록/활성화한다. 입력은 4-2절의 **배포 입력 기록 한 곳**에서 읽고 손으로 다시 적지 않는다.
    - **신원 bootstrap 점검(활성화 전, 실패면 중단):** 그 LOGIN의 `sellerorder_owner` membership이 **`INHERIT FALSE`이면서 `SET TRUE`**인지 확인한다(`pg_auth_members`의 `inherit_option`·`set_option`). LOGIN의 `NOINHERIT` 속성만 보고 끝내지 않는다 — PG17은 membership별 `SET` 옵션이 true여야 `SET ROLE`이 되고, `INHERIT` 옵션이 true면 전환 없이 owner 권한을 상속한다. 이 LOGIN 자격과 owner 전환 권한은 web·worker·cleanup과 **공유하지 않는다**(런타임 LOGIN은 owner 직접/간접 비구성원, 4-3절 공통). 미확인·조회 실패·불일치면 활성화하지 않고 쓰기 차단을 유지한 채 중단한다.
    - **실행 순서:** 2단계 writer drain 확인 → migrate 1단계의 DB 대상 대조 통과 확인 → migrate와 분리된 **별도 transaction**에서 `BEGIN; SET LOCAL ROLE sellerorder_owner;` → `so_activate_consent_snapshot(...)` → `COMMIT` → 런북의 확인 SQL로 `ready`가 **정확히 true**이고 두 `must_be_false`가 **정확히 false**이며 `expected_manifest_digest`가 기록의 manifest digest와 일치하는지 확인. `expected_manifest_digest`는 web에 넣을 `CONSENT_MANIFEST_DIGEST`와 **같은 기록의 같은 값**이다.
    - **비밀:** 활성화만을 위한 Secret Manager 슬롯은 추가하지 않는다. [INFRA 4절](https://github.com/tom783/sellerOrder/blob/890caca457db5640765b2b1b4ef7fa9245b0ba41/docs/contracts/INFRA.md) 플랫폼 비밀 10개 가정의 기존 **migration DB 자격** 슬롯을 같은 일회성 배포 단계에서 재사용하며 슬롯 수(10개/12버전 가정)는 그대로다. 실제 LOGIN·membership 생성과 비밀 값 주입은 이 문서에서 하지 않는다.
    - false·NULL·조회 실패·기록과 불일치 중 하나라도 있으면 4단계로 가지 않고 쓰기 차단을 유지한 채 중단한다(직전 이미지 자동 복귀 없음). 활성화는 본문을 DB에 넣지 않으며, 약관 본문 출시 전 오너 확인은 별도다. 같은 manifest를 다시 배포할 때도 bootstrap 점검과 확인 SQL은 매번 실행한다.
4. migrate 1단계의 DB 대상 대조 통과(아래 "일회성 `migrate` 컨테이너의 운영 범위" 1단계), migrate·검사와 3a의 fence true 확인이 모두 성공한 뒤에만 **web·worker를 같은 SHA로 함께 기동**한다. web은 4-2절의 `PUBLIC_ORIGIN`·`CONSENT_MANIFEST_DIGEST`를 비밀 아닌 환경 설정으로 받고, 기동 전 형식 검사에 실패하면 기동하지 않는다. 외부 쓰기 차단과 신규 선점 중지는 5단계 확인까지 유지한다. Caddy는 재시작하지 않고, 점검 전환·해제 등 설정이 바뀐 경우만 `stream_close_delay`를 둔 reload로 실행기 재연결을 분산한다(INFRA 6-3).
5. health·자료 확인: web·worker가 **같은 SHA·같은 Job 계약 버전**을 내보내는지 대조(R8 build-info)하고 DB 인계의 history·자료 확인 결과를 확인한다. 일치·정상이면 쓰기 경로와 신규 선점을 재개하되 결과확인필요 계정의 쓰기 중지는 유지한다. 불일치·이상은 writer를 중지하고 아래 절차로 판단하며 직전 이미지로 자동 복귀하지 않는다.
6. 예약 regional 외부 IPv4 자원은 재배포 때 해제하지 않는다. 같은 주소 유지/재연결과 worker의 실제 출구가 같으면 토스 재등록 불필요, 바뀌면 새 IP 등록·허용 GET·재조회·승인 후 재개(INFRA 8절).

**일회성 `migrate` 컨테이너의 운영 범위(구현 전 제안):** 같은 SHA 서버 이미지의 DB 실행 자산은 **dbmate·migrations·schema.sql·schema-security.json·`scripts/preflight-g09.sql`·번들된 `scripts/schema-snapshot.mjs`(대조용 snapshot 포함)만** 넣는다(배치·의존은 [T277-17 런북](../db/T277-17-core-runbook.md)의 same-SHA migrate 이미지 배치 계약). pnpm·저장소 소스 트리와 `db:prepare:isolated`·verify 계열·fixture·reset·seed의 구현 파일은 이미지에 넣지 않아 **운영에서 실행할 수 없게 한다**. 아래 단계는 컨테이너의 `migrate` 진입점이 DB 작업 디렉터리에서 실행하며, `./migrations`·`./schema.sql`은 이미지에 배치된 자산 경로다. `db:status`·`db:migrate`·`db:schema:check`는 로컬/CI의 대응 이름이며 운영 진입점은 pnpm 없이 dbmate와 검사 번들을 직접 실행한다.

1. **적용 전 상태 확인(`db:status` 대응):** 승인 환경·대상 DB·PG17 exact minor·이미지 SHA를 대조한다. **DB 대상 대조(첫 DB 쓰기 전, 책임 DevOps, T277-55):** 규칙 원본은 [INFRA 2-3절](https://github.com/tom783/sellerOrder/blob/b802af844619440e5a8484a80f5494b92200abbe/docs/contracts/INFRA.md#2-3-db-이름-공간-분리실제-연결-대상-대조)(하위 계약판 `T277-53-namespace-1`, 병합판 `b802af8`)이며 예약 패턴·배제 규칙을 이 문서에 다시 적지 않는다. 승인된 환경별 실제 DB 이름·연결 대상(환경 식별)과 **연결 뒤 조회한 DB 이름/OID**가 4-2절 배포 입력 기록 한 곳의 대상과 같은지, 예약 패턴과 겹치지 않는지, 로컬/격리검증 경로로 연결되지 않았는지 대조한다. 이름·URL 표기만 보고 끝내지 않는다. 미확인·조회 실패·불일치·예약 패턴 중첩·검증 경로 연결 중 하나라도 있으면 migrate 적용·3a fence 활성화·4단계 web·worker 기동을 모두 하지 않고 쓰기 차단을 유지한 채 중단한다. 증거 기록 항목은 INFRA 2-3절 1항을 따르고 자격증명·접속 URL의 비밀은 남기지 않는다. 이어서 `migrate` 진입점에서 `dbmate --migrations-dir ./migrations --schema-file ./schema.sql --migration-lock status`로 선행 history와 적용 예정 파일을 확인하고, 선행 migration의 checksum을 DB 인계의 고정 기록과 이미지 바이트로 대조한다. 선행 history와 이번에 적용할 파일은 **4-3절 순서표의 대상 history 행**으로 정한다(draft-6의 "선행 3개"는 T277-17 1차 적용 당시 값이다). history·checksum·예상 revision/역할이 다르면 중단한다. 4-3절의 해당 migration 사전 조사도 이 단계에서 함께 실행한다.
2. **preflight:** `scripts/preflight-g09.sql`을 승인된 읽기 전용 범위에서 실행한다. 현재 플랫폼 중복·종결/취소 원 사건 위반·cleanup→app membership 등 **위반이 1건이라도 있으면 적용하지 않고** 원 기록·소유자를 조사한다. 실행은 `psql -X -v ON_ERROR_STOP=1`로 하고 스크립트의 `BEGIN READ ONLY`·`ROLLBACK`을 유지하며, 오류·위반이면 비정상 종료가 진입점까지 전달돼야 한다. **실행 신원은 미확정이다(5절 "preflight 실행 신원" 행):** `row_security=off`는 RLS 우회 권한을 주지 않으므로 migration LOGIN으로 READ ONLY 실행하는 것만으로는 충족을 확정할 수 없다. 검사 대상 전체 seller를 가림 없이 읽을 실제 능력과 필요한 SELECT를 가진 승인 신원이 정해지고 격리 실증될 때까지 이 단계는 실행할 수 없고 실제 배포는 막혀 있다([G09 런북](https://github.com/tom783/sellerOrder/blob/12f55e7f599f25cc7477c3cf4139ad75773fea6e/docs/db/T277-17-core-runbook.md#실행-신원과-사전점검)).
3. **적용(`db:migrate` 대응):** DB 설계가 넘긴 순서로 `migrate` 진입점에서 `dbmate --migrations-dir ./migrations --no-dump-schema --migration-lock migrate --strict`를 실행한다. 상태 확인과 같은 migrations 디렉터리·migration lock 옵션을 쓴다. `--no-dump-schema`는 변경 불가 대조 원본 `schema.sql`을 migrate가 덮어써 4단계 검사가 헛통과하는 것을 막는다(T277-17 런북과 같게 draft-7에서 고침). **migration 파일당 transaction 하나**, migration 안의 `lock_timeout = 5s`·`statement_timeout = 60s`를 유지한다. 대기·timeout·위반이면 해당 transaction 전체 rollback과 **history 미전진**을 확인하고 중단한다(실패한 파일 직전까지의 history 보존). 실패를 통과시키려고 행을 지우거나 불명 값을 추정해 채우지 않는다.
4. **적용 뒤 schema-snapshot 검사(`db:schema:check` 대응):** `migrate` 진입점에서 같은 SHA의 번들된 schema-snapshot 검사를 직접 실행해 schema·역할/ACL·checksum drift 0과 기대 history를 대조한다(현재 main 기준 성공 뒤 11개, 4-3절). 실행은 `node ./scripts/schema-snapshot.mjs`의 검사 모드뿐이며 pnpm 스크립트나 저장소 소스 경로로 실행하지 않는다. 이어서 서버 배포 3a단계의 fence 활성화·true 확인, 4~5단계의 같은 판 기동·health·자료 확인으로 간다. `db:types:check`는 운영에서 실행하지 않고 **같은 SHA의 CI에서 해당 검사를 실제 실행해 통과한 결과로 대신한다 — DB 설계 확인 대기**. 문서 전용 생략이나 검사 0건의 녹색은 이 근거가 아니다.

**중단·되돌리기:** 스키마가 바뀐 배포는 **writer 중지 → 마지막 정상 head·실제 history·비민감 대상 ID/코드·영향 건수 수집 → 오너 승인 → 후속 migration으로 roll-forward**가 기본이다. 적용 전/중 실패도 transaction rollback·history 미전진과 중단 원인·재개할 판을 남긴다. 성공한 새 판의 **down은 항상 SQLSTATE `55000`**이며 이전 migration의 down·수정으로 우회하지 않는다. 원 사건·연락처·입력을 추정 재작성하지 않는다.

직전 이미지 복귀는 **새 DB와의 호환 조합이 확인된 경우만** 오너 승인 뒤 같은 쓰기 차단·drain 절차로 web·worker 함께 수행한다. **백업 복원은 schema 되돌리기와 다른 절차**이며 T277-29의 외부 원장·회수/가림/재파기·객체/백업 잔존 상한 검수 조건을 따른다. 이미지 복귀나 CI 성공으로 복원·물리 파기 조건을 대신하지 않는다.

- main CI 실패는 Orca `github.ci_failed` 자동화로 DevOps가 받는다(R7). 브랜치 보호(필수 검사: static·unit·integration·contract·build, 승인 1)는 Free private에서 걸 수 없어(403) 아래 "승인 관문"의 오너 선택을 따른다(R8).
- 비밀 주입: worker의 플랫폼 비밀은 Secret Manager, 토스 암호문 KEK는 Cloud KMS. worker·PG/백업·호스트 bootstrap은 **VM 서비스 계정 하나의 권한 합집합**을 공유하며 컨테이너별 클라우드 신원이라고 부르지 않는다. web은 metadata·비밀·KEK에 직접 접근하지 않고 제한 DB 자격만 메모리/tmpfs로 받는다(INFRA 2-2·4절).
  - **공급처 연락처 전용 KEK([INFRA 4-1절 `CONTACT-KEK-1`](https://github.com/tom783/sellerOrder/blob/c18a1d72a3bfeca90f7166e09ce3cd5384cd39b1/docs/contracts/INFRA.md#4-1-공급처-연락처-전용-kek로컬-참조회전)):** 토스·릴리스와 다른 서울 Cloud KMS **SOFTWARE 대칭 키 하나**(`ENCRYPT_DECRYPT`). 토스 KEK를 공유하지 않고 Secret Manager에 연락처 슬롯을 만들지 않는다(10개/12버전 가정 그대로). **worker에만** 연락처 키 참조를 주입하고 복호화는 worker만 한다. **web에는 이 키·`key_reference`·연락처 암호문을 주입하지 않는다**(DB도 `sellerorder_connector`만 연락처 읽기/쓰기, web SELECT 없음). 클라우드 `key_reference`는 비밀 아닌 불변 CryptoKeyVersion 전체 이름(`projects/<PROJECT_ID>/locations/asia-northeast3/keyRings/<KEY_RING>/cryptoKeys/<CONTACT_KEY>/cryptoKeyVersions/<VERSION>` 자리표시)이며 `latest`·alias로 대신하지 않는다. 실제 프로젝트·키 이름·IAM은 오너 승인 뒤 정한다. 권한 설계: runtime(VM 신원)은 이 키의 encrypt/decrypt만, 키 생성·primary 변경·disable·destroy·IAM은 별도 운영 주체. VM 신원을 PG/백업이 공유하는 한계는 위와 같다. 로컬은 worker SecretStore의 별도 식별자(예 `SUPPLIER_CONTACTS_KEK_V1`, `local-secret://supplier-contacts/kek/v1`)이며 **신규 구현 필요**, 운영 키와 복사·공유하지 않는다.
  - **연락처 KEK 회전(운영 단계 요약, 상세·조건은 [INFRA 4-1절](https://github.com/tom783/sellerOrder/blob/c18a1d72a3bfeca90f7166e09ce3cd5384cd39b1/docs/contracts/INFRA.md#4-1-공급처-연락처-전용-kek로컬-참조회전)):** 90일마다 검토하고 승인된 창에서 수동 회전 → 새 버전 고정 → 모든 현재 행 재암호화 → 마지막 구 writer 차단·구버전 행 0의 `T_clean` 기록 → 이전 버전은 **T_clean+7일과 실제 복원 의존 사본 종료를 모두 충족할 때까지 ENABLED** → 승인 disable → 7일 관찰 → 별도 승인 destroy 예약(기본 30일 유예). T_clean부터 파기까지 최소 44일. 자동 회전·시간 경과만으로 disable하지 않는다. 각 단계 실행은 DevOps가 오너 승인 뒤에 한다. 게시·staging 배포·production 배포·Mac 릴리스·복구/이관은 별도 외부 서비스 계정으로 분리한다. 장기 JSON 키를 GitHub에 두지 않는다.
- **현재 차단:** 저장소에는 CI와 push 없는 main 이미지 빌드만 있다. `deploy-*.yml`·게시/서명 잡·`id-token: write`·GCP 인증은 추가하지 않는다. 따라서 이번 PR 병합이나 수동 이미지 빌드로 실제 게시/배포를 실행할 경로가 없다. 나중에 배포 구현 PR을 별도 검토하고 오너가 정확한 자원/비용/IAM과 배포를 승인한 뒤에만 활성화한다.
- 환경 분리: **상주 staging 0개**, 필요한 시험 시간만 별도 오너 승인으로 임시 생성하며 운영과 다른 VM/DB·비밀·버킷·토스 키·예약 외부 IPv4를 쓴다. 실데이터 복사 금지. 도메인은 배포 직전에 정하고 DNS/TLS/WSS를 시험한다(INFRA 1-1·8·10절).
- OS 패치·재부팅도 승인된 유지보수 창에서 IAP+OS Login 관리 경로로 같은 drain·기동/health·예약 따라잡기 순서를 쓴다. 관리 ingress는 IAP 범위만, 인터넷 직접 SSH는 차단(INFRA 2-2). 유지보수 창·당번/승인 대리는 OPS 후속이다.
- **R36·최종 INFRA 보완판의 배포 전 차단:** VM 공동 신원의 백업 삭제/KEK 사용 위험 명시 인수, full/WAL/expire 동시 부하, PG/앱 로그 합성 PII 음성 시험, 사본별 원 D+7 실제 소멸과 격리 복원/재파기/새 백업 검증, 기술 RTO/승인 대기 구분, 세금 포함 100 USD의 실제 KRW 원가/무료 적용과 사용월별 원화 예산 기록을 충족해야 한다(INFRA 3·9-3·10~12절). 원화 기준은 **오너 결정 2026-12-14, item:297**으로 확정됐다. **사용월 첫날의 직전 영업일 한국은행 ECOS 원/미국달러 매매기준율 R(원/USD)**을 확인하고 **100×R원**을 그 사용월의 **세금 포함 원화 예산 상한**으로 고정한다. 기준 날짜·출처·R·산출 상한은 [INFRA 10-2절 양식](../contracts/INFRA.md#10-2-세금-포함100달러조건부-추천-청구-모델)에 기록한다. 자료 미확인 시 임의 환율로 판정하지 않고 **배포 보류**하며, 이 값은 예산 비교 기준으로 **Google의 원화 청구 단가를 바꾸지 않는다**. 현재 실제 사용월·환율·원화 상한은 미확인이다. 보존 설정이나 CI 녹색만으로 운영 승인/물리 파기 성공을 선언하지 않는다. 통합 실증 배정 T277-29는 별도이며, 원화 결정 T277-28의 문서 반영은 T277-49다.

**승인 관문:** 현재 `main` 보호는 4-1절 규칙 세트로 적용된다. GitHub Environment는 미구성이며 배포마다 오너 승인을 받는 G4는 유효하다. 아래 A·B·C 표는 2026-12-13 비공개 저장소를 전제로 A안을 골랐을 때의 검토 기록이다.

| 안 | `main` 필수 검사 | production·release-mac 오너 승인 | 비용 |
|---|---|---|---|
| **A. Free 유지 + 대체 관문(오너 선택, 1단계)** | 강제 못 함. 개발 총괄이 main 통합 전 PR 체크 녹색을 확인하는 규칙(dev-rules)으로 대신하고, main CI 실패는 R7 알림으로 잡는다 | production 배포 구현 시 `workflow_dispatch`만, **DevOps가 매번 오너 승인 뒤에만 실행**. WIF provider 조건으로 저장소/소유자 ID + `refs/heads/main` + 정확한 `workflow_ref`·이벤트를 제한하고 서비스 계정별 위임도 분리(4-1절). Mac 비밀은 CI에 두지 않고 승인된 오너 Mac 로컬 서명 또는 B/C 재검토 | 0 |
| B. GitHub Pro(개인) | 브랜치 보호로 강제 | 필수 검토자는 여전히 **안 됨**(Enterprise만) — A의 대체 관문 유지 | 새 유료[요금 결제 화면에서 확인], **오너 승인** |
| C. 저장소 공개 | 강제 가능 | 환경 필수 검토자 가능 | 0이지만 코드·계약 문서 공개 — 추천하지 않음 |

현재 배포 승인 절차는 G4에 둔다. `main` 브랜치 보호의 PR·체크 요구는 배포 승인을 대신하지 않는다.

### 4-1. main 병합·배포 승인과 GCP WIF 신뢰 조건 (T277-12·30·290·347·368·324)

2026-12-26 KST 조회 기준으로 [규칙 세트 30016068](https://github.com/tom783/sellerOrder/rules/30016068)은 활성이고 기본 브랜치 `main`을 대상으로 한다. GitHub가 PR, 강제 push·삭제 차단과 다음 **필수 체크 7개**를 적용한다. 최소 승인 리뷰 수는 0건이다. 최신 base 동기화 강제는 꺼져 있으며 규칙 우회 대상은 없다. 프로젝트의 병합 판정은 아래 G2에 따른다.

- GitHub 규칙 세트는 다음 **체크 7개**를 요구한다. `setup`, `static`, `unit`, `integration`, `contract`, `build`, `e2e-smoke`.
- 프로젝트는 위 7개, 통합 검사 8개(`integration-db`, `integration-db-extra`, `integration-db-migrations`, `integration-db-migrations-b`, `integration-db-c`, `integration-db-d`, `integration-server`, `integration-server-b`), Chromium 묶음 3개(`e2e-chromium-1`, `e2e-chromium-2`, `e2e-chromium-3`)를 합쳐 **CI 18개**의 성공을 요구한다. 병합 담당은 `integration`·`e2e-smoke`의 집계와 각 실행 잡의 결과를 모두 확인한다.

| # | 규칙 | 지키는 쪽 | 잡는 장치 |
|---|---|---|---|
| G1 | `main`에는 PR로만 들어간다. 직접 push·강제 push 금지 | 모든 봇 | GitHub 규칙 세트, 개발 총괄 통합 기록 |
| G2 | 합치기 전 PR의 최신 head와 CI run의 `headSha`가 일치하고 위 18개 잡이 모두 **success**인지 확인한다. 진행 중·실패·취소·건너뛴 잡은 성공으로 세지 않는다 | 개발 총괄(통합), DevOps(자기 CI·인프라 PR, work-protocol 2-3) | GitHub 필수 체크 7개 및 프로젝트의 18개 결과 대조, 병합 기록에 run 링크 |
| G3 | main CI가 빨강이면 다음 병합을 멈추고 DevOps가 원인을 받는다 | 개발 총괄·DevOps | R7 `github.ci_failed` 자동화 |
| G4 | production 배포·되돌리기는 **배포마다** 오너가 Orca 질문 카드에서 이미지 SHA/digest를 보고 승인한 뒤에만 DevOps가 `gh workflow run deploy-production.yml --ref main -f image_sha=<SHA> -f approval=<승인 항목 링크>`로 실행한다. 다른 봇은 실행하지 않는다. 이 파일은 현재 미작성이며 명령은 향후 절차다 | DevOps | run 이름·비민감 배포 기록에 승인 링크, 아래 WIF 조건, Cloud Audit Logs |
| G5 | 배포 워크플로(`deploy-*.yml`)와 WIF pool/provider·attribute mapping/condition·서비스 계정 위임을 바꾸는 PR은 DevOps가 쓰고 개발 총괄이 사전 검토(등급2)한 뒤 합친다. 와일드카드·다른 저장소/ref/워크플로/provider 허용 등 신뢰 범위 확대는 오너 승인(등급3) | DevOps·개발 총괄 | PR 기록 |
| G6 | Mac 서명 인증서·공증 키는 외부 시범 전까지 GitHub 어디에도 두지 않는다 | DevOps | 저장소 secrets 목록 점검 |

dev-rules에 G1~G3을 옮겨 적는 일은 개발 총괄 몫이다.

**WIF 설계(미적용):** GitHub OIDC → sellerOrder 전용 Workload Identity Pool/Provider → 용도별 서비스 계정의 단기 자격 → Artifact Registry 또는 IAP 관리 경로다. 프로젝트·pool/provider·IAM·서비스 계정은 생성하지 않는다. 아래 식별값은 전부 자리표시자이며 실제 번호·비밀·토큰을 저장소에 넣지 않는다.

| 항목 | 제안값·제한 |
|---|---|
| pool/provider | `projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/<POOL_ID>/providers/<PROVIDER_ID>`. 전용 pool의 provider 1개만 신뢰하며 추가 provider도 G5 검토 대상 |
| issuer | `https://token.actions.githubusercontent.com` |
| audience | provider `allowedAudiences`와 인증 액션의 `audience`를 **동일한** `https://iam.googleapis.com/projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/<POOL_ID>/providers/<PROVIDER_ID>`로 고정 |
| 계정 | `<PUBLISH_SA>`, `<STAGING_DEPLOY_SA>`, `<PRODUCTION_DEPLOY_SA>`, `<RELEASE_SA>`, `<RECOVERY_SA>`를 분리. 계정 이메일은 `<SA_NAME>@<PROJECT_ID>.iam.gserviceaccount.com` 형식의 자리표시자만 사용 |
| GitHub 권한 | 기본 `contents: read`. 향후 승인된 인증 잡에만 `id-token: write` 추가. 현재 CI/이미지 빌드에는 부여하지 않음 |
| 수명·보관 | 서비스 계정 access token은 최대3600초, 필요한 최소 수명으로 요청. GitHub 원본 OIDC와 연합 자격의 만료는 각각 존중하고 인증을 사용 직전에 수행. JSON 장기 키·토큰 원문·생성 자격 파일의 커밋/아티팩트 저장 금지 |

근거: [GCP 배포 파이프라인 WIF](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines), [인증 액션의 audience·서비스 계정·수명](https://github.com/google-github-actions/auth), [GitHub OIDC claim](https://docs.github.com/en/actions/reference/security/oidc)(확인2026-12-14). 이름 재사용을 막기 위해 소유자·저장소 **숫자 ID**를 모두 조건에 넣는다. 현 저장소의 불변 `sub` 설정은 유지하며, `sub` 커스터마이즈 API를 호출하거나 문자열 모양을 추정해서 신뢰하지 않는다.

**attribute mapping 제안**(일반 워크플로 기준):

```yaml
google.subject: assertion.sub
attribute.repository_id: assertion.repository_id
attribute.repository_owner_id: assertion.repository_owner_id
attribute.ref: assertion.ref
attribute.workflow_ref: assertion.workflow_ref
attribute.event_name: assertion.event_name
attribute.pipeline: >-
  assertion.workflow_ref == '<GITHUB_OWNER>/<GITHUB_REPOSITORY>/.github/workflows/image-amd64.yml@refs/heads/main' ? 'publish' :
  assertion.workflow_ref == '<GITHUB_OWNER>/<GITHUB_REPOSITORY>/.github/workflows/deploy-staging.yml@refs/heads/main' ? 'staging' :
  assertion.workflow_ref == '<GITHUB_OWNER>/<GITHUB_REPOSITORY>/.github/workflows/deploy-production.yml@refs/heads/main' ? 'production' : 'denied'
```

**provider attribute condition 제안(CEL):**

```text
attribute.repository_owner_id == '<GITHUB_OWNER_ID>' &&
attribute.repository_id == '<GITHUB_REPOSITORY_ID>' &&
attribute.ref == 'refs/heads/main' &&
(
  (attribute.pipeline == 'publish' && attribute.event_name in ['push', 'workflow_dispatch']) ||
  (attribute.pipeline in ['staging', 'production'] && attribute.event_name == 'workflow_dispatch')
)
```

- `attribute.pipeline`은 위의 **정확한 `workflow_ref` 비교로만** 산출한다. provider가 저장소/main만 통과시켜도 모든 계정을 빌릴 수 있는 구성은 금지한다. 각 서비스 계정의 `roles/iam.workloadIdentityUser` binding은 `principalSet://iam.googleapis.com/projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/<POOL_ID>/attribute.pipeline/<해당 pipeline>` 하나에만 준다. pool 전체 또는 저장소 ID만으로 서비스 계정 공통 위임을 주지 않는다. publish 자격으로 production 계정 위임도 거절해야 한다.
- **일반 워크플로는 `workflow_ref`**, 재사용 워크플로에서만 `job_workflow_ref`가 제공된다. 향후 재사용을 도입하면 호출자 `workflow_ref` 조건을 유지하고 정확한 재사용 `job_workflow_ref`도 추가로 매핑·제한한다. 필요한 claim 누락은 실패로 처리하고 느슨한 대체 조건을 쓰지 않는다.
- 현재 설계는 `environment:` 없이 **main ref + 워크플로 + 이벤트**로 제한한다. 나중에 environment를 도입하면 해당 claim 존재·정확한 환경 이름 조건을 추가하되 `ref` 조건을 빼지 않는다. 환경 지정만으로 Free private에 필수 검토자 승인이 생기는 것은 아니다.

| 용도/pipeline | 서비스 계정의 자원 권한 후보 | 워크플로·현재 상태 |
|---|---|---|
| 이미지 게시 / `publish` | 지정 Artifact Registry 저장소 하나의 writer, 태그 불변. VM 관리·Secret/KEK·release Sign 없음 | `image-amd64.yml`. **현재 로컬 빌드만, 인증/push 없음**. 게시 구현 시 동일 SHA의 main CI 성공(4-1절 G3)을 먼저 확인 |
| staging 배포 / `staging` | 승인된 staging VM만 IAP TCP22·OS Login 및 필요한 조회, 대상 VM 계정의 한정된 `serviceAccountUser`. 지정 배포 진입점만 호스트 권한 허용 | `deploy-staging.yml`, 미작성·수동 전용 |
| production 배포 / `production` | production 대상만 위와 같은 관리 권한, staging과 계정 분리. 이미지 pull은 VM 계정의 지정 Registry reader로 수행 | `deploy-production.yml`, 미작성·`workflow_dispatch`만·G4 |
| Mac 릴리스 | private 배포 버킷 쓰기·별도 절차 서명키 `useToSign`만. Apple 비밀/런타임 KEK/DB 백업 권한 없음 | 미작성. 위 mapping에 허용값 없음. 외부 시범 전에 G5/G6·오너 승인으로 정확한 경로/신뢰 조건 재검토 |
| 복구/이관 | 승인된 복구·migration 범위만, 배포/게시 계정에 원장·IaC 상태·백업 범용 삭제 권한 없음 | CI pool에서 위임하지 않음. 별도 운영 승인 |

관리 권한의 구체 최소 세트·일시 SSH 자격·호스트의 승인된 배포 진입점은 실제 VM에서 검증한다. 일반 root/무제한 sudo를 제한된 명령 실행으로 표현하지 않는다. 사람은 OS Login MFA, 서비스 계정에는 MFA가 강제되지 않는 한계를 기록한다([OS Login 역할·2FA](https://docs.cloud.google.com/compute/docs/oslogin/set-up-oslogin), [IAP 터널](https://docs.cloud.google.com/iap/docs/using-tcp-forwarding), 확인2026-12-14). 인터넷 직접 SSH·저장소의 장기 SSH 개인키를 쓰지 않는다. 위 내용은 INFRA의 관리 경로를 구체화한 제안이며 권한 부여가 아니다.

**배포 잡을 구현할 때의 추가 검사:** `github.ref == 'refs/heads/main'`, `workflow_dispatch`, 승인 입력이 가리키는 **실제 오너 승인**과 배포 대상·SHA/digest의 일치, 같은 SHA의 main CI 성공(4-1절 G3), Registry의 불변 SHA→digest·아키텍처·라벨/계약 판을 모두 확인한다. 입력 문자열이 비어 있지 않다는 사실만으로 승인을 인정하지 않는다. 배포 실행은 환경별 concurrency로 직렬화하고 진행 중 배포를 새 dispatch로 취소하지 않는다.

**통제 한계:** WIF 조건은 다른 저장소/포크·브랜치·PR·다른 워크플로의 production 계정 사용을 막는다. 오너 계정 권한으로 올바른 main 워크플로를 실행한 사람이 승인을 받았는지 WIF가 판단하지는 않는다. 이 부분은 G4/G5와 승인 링크·SHA/digest·GitHub run·Cloud Audit Logs의 비민감 기록에 의존한다. 필요한 Data Access 감사와 보존/원가 검증은 INFRA 4·9절을 따른다.

**검증(향후 별도 자원/IAM 승인 뒤, 지금 미실행):** 지정 main 워크플로/해당 계정 성공과 함께 다른 branch·PR(`pull_request_target` 포함)·저장소/소유자 ID·workflow·audience·누락 claim·publish→production 계정 교차 위임은 STS 교환 또는 IAM 위임에서 거절되는지 시험한다. 승인 없는 배포도 관문에서 거절해야 한다. 토큰/비밀을 남기지 않고 run 링크·대상·결과 코드만 증거로 남긴다.

**다시 정하는 때:** 외부 시범 4주 전(Mac 서명 비밀이 CI에 필요해질 때), 쓰기 권한자가 오너 말고 생길 때, 또는 G1~G4 위반이 한 번이라도 생길 때 현재 보호와 배포 승인 절차를 오너와 재검토한다.

### 4-2. web 신뢰 설정값 — `PUBLIC_ORIGIN`·`CONSENT_MANIFEST_DIGEST` (T277-50, R75·R76)

[PR #45](https://github.com/tom783/sellerOrder/pull/45)(T277-37)는 owner 쓰기의 신뢰 입력 둘을 요청 헤더나 DB head가 아니라 **배포가 준 값**에서만 읽는다(`new OwnerSessions(manifestDigest, publicOrigin)`의 기본값 = 프로세스의 `CONSENT_MANIFEST_DIGEST`·`PUBLIC_ORIGIN`). 이 절은 그 값을 배포가 어떻게 주는지 정한다. **두 값은 비밀이 아니다.** Secret Manager·Cloud KMS에 넣지 않고 web의 일반 환경 설정으로 준다. 그래도 web만 받는다: worker는 seller 문맥으로 동작하고 owner manifest를 쓰지 않는다(PR #45 관찰). 이미지 안에 굽지 않는다(같은 이미지를 staging·production에 쓰기 때문).

| 설정 | 뜻(PR #45 기준) | 값의 출처 | 지금 값 |
|---|---|---|---|
| `PUBLIC_ORIGIN` | 경로 없는 정규 공개 Origin. CSRF 검사에서 요청 `Origin` 헤더와 정확히 같아야 한다. TLS 종단 뒤 Next 내부 URL·포트나 `X-Forwarded-*`로 대신하지 않는다 | **환경별 고정값 하나.** 도메인 확정 뒤 staging·production 각각 정하고 배포 입력 기록(아래)에 환경 이름과 함께 둔다. 배포마다 새로 적지 않고, 도메인이 바뀔 때만 G5 검토로 바꾼다. staging·production은 `https://`만 허용한다 | **[미확인 — 도메인 미확정]**(INFRA 1-1: 도메인은 배포 직전 확정). 로컬 기간 값은 로컬 시험 설정에만 두고 이 문서에 적지 않는다 |
| `CONSENT_MANIFEST_DIGEST` | 이번 배포 snapshot(약관·개인정보·뉴스의 판과 본문 digest 묶음) manifest의 SHA-256, 소문자 hex 64자. owner 요청 transaction의 `app.consent_manifest_digest`로 들어가 DB fence와 대조된다 | **배포 입력 기록 한 곳**(아래). 오너 승인 카드·3a단계 fence 활성화/확인·web 환경 설정이 모두 이 기록을 읽는다 | 배포 snapshot 자체가 아직 없다(실제 약관 본문·출시 전 오너 확인은 별도) |

**한 출처 규칙(digest):**

1. 배포 snapshot manifest 파일에서 digest를 **도구로 한 번 계산**해 비민감 배포 입력 기록에 이미지 SHA/digest·환경·`PUBLIC_ORIGIN`·fence 활성화 인자(revision·세 version·세 본문 digest)와 함께 적는다. 기록 형식·위치·계산 도구는 배포 구현 PR에서 정한다[제안 — 미구현].
2. 오너 승인 카드(G4)는 그 기록의 링크와 digest를 **기록에서 그대로 옮겨 보여 준다.** 오너는 이미지 SHA/digest와 manifest digest를 같은 카드에서 승인한다.
3. 배포 진입점은 같은 기록을 읽어 3a단계의 `expected_manifest_digest`·`so_activate_consent_snapshot` 인자와 web의 `CONSENT_MANIFEST_DIGEST`를 채운다. **사람이 같은 값을 두 곳 이상에 손으로 적지 않는다.** dispatch 입력은 기록을 가리키는 값(승인 링크·기록 식별자)만 받고 digest 문자열을 직접 받지 않는다.
4. 배포 진입점은 기동 전에 기록의 digest를 manifest 파일로 다시 계산해 같은지 보고, 승인 카드가 가리키는 기록과 실제로 읽은 기록이 같은지 본다. 다르면 3a단계로 가지 않는다.

**없거나 틀리면 닫는다(fail-closed):**

| 경우 | 닫히는 곳 | 근거 |
|---|---|---|
| `CONSENT_MANIFEST_DIGEST` 없음·64자 소문자 hex 아님 | owner 요청 인증 전에 예외 → 503 `TEMPORARILY_UNAVAILABLE`, DB 쓰기 0 | PR #45 `packages/server/src/auth.ts` `OwnerSessions.authenticate` |
| digest가 DB의 현재 fence와 다름 | 옛 manifest는 503, 새 manifest로 바뀐 뒤 기존 owner는 403 `RECONSENT_REQUIRED`, 추가 효과 0 | PR #45 [검증 보고서](https://github.com/tom783/sellerOrder/blob/388259cbd8b0692bcc18210716ed3b10cbb81dfe/docs/verification/T277-37.md)(A06 실제 두 세션 활성화→제출) |
| `PUBLIC_ORIGIN` 없음·경로 포함·형식 오류 | 쓰기 요청마다 예외 → 503, 쓰기 0 | PR #45 `OwnerSessions.verifyWrite`, 단위 시험 "공개 Origin은 서버 설정으로만 정하며 누락·잘못된 설정은 닫힌 상태다" |
| 요청 `Origin`이 `PUBLIC_ORIGIN`과 다름·전달 헤더 위장 | 403 `CSRF_INVALID` | PR #45 실제 Next·로컬 TLS 종단 시험(정상 202·위장 403) |
| **기동 거부** | PR #45는 요청 단위로 닫고 **프로세스 기동은 막지 않는다.** 그래서 배포 진입점이 web 기동 전에 두 값의 존재·형식(digest 64자 hex, Origin `https://` 정규형)·기록 일치를 검사하고 실패하면 web을 띄우지 않는다. 3a단계 fence true 확인도 같은 값으로 한다 | 이 절의 배포 절차[제안 — 미구현]. 앱 자체의 기동 시 검사는 BE 후속 제안(5절) |

- **배포 전 조건이다. PR 병합 조건이 아니다.** 값이 없는 지금도 PR #45와 이후 PR에는 4-1절 병합 관문을 적용하고, 값이 없는 web은 쓰기를 닫은 채로 남는다. 값의 공급·대조는 staging·production 배포 때 DevOps가 확인한다.
- PR #45는 확인 시점에 **미병합**(head `388259c`)이다. 병합판의 읽기 방식·거부 코드가 바뀌면 이 절을 다시 대조한다.
- 둘 다 비밀이 아니지만 배포 기록·로그에는 digest와 Origin만 남기고 DB 접속 문자열·자격은 남기지 않는다.

### 4-3. migration 적용 순서표 — 현재 main 11개 기준 (T277-50, 10행 T277-59, 11행 T277-66)

T277-17·T277-34 런북과 T277-35·T277-36 인계를 **main `7088796`의 migration 9개** 순서 하나로 합쳤고, T277-59에서 [PR #52](https://github.com/tom783/sellerOrder/pull/52)(병합 `91f236a`)로 들어온 T277-44 migration을 10행에 채웠다. T277-66에서 [PR #64](https://github.com/tom783/sellerOrder/pull/64)(병합 `2bad363`)로 들어온 T277-46 migration을 11행에 채웠다(현재 main `890caca`의 `packages/db/migrations/` 11개). 서버 배포 순서 2~5단계 안에서 쓴다. **빈 DB**는 1~11을 한 번의 `migrate`로 적용하고(첫 migration은 빈 `public` 스키마만 허용, [첫 migration 인계](../db/first-migration-runbook.md)), **이미 적용된 DB**는 실제 history 다음 파일부터 적용한다. dbmate는 남은 파일을 한 번에 적용하므로 각 행의 "적용 전 확인"은 3단계 migrate **전에 모두** 실행한다(7·9번은 SQL 안에서도 55000으로 스스로 멈추고, 10번은 예약 namespace 오염이면 새 DDL/history 전체를 rollback하고, 11번은 SQL 도중 실패면 DDL/history 전체를 rollback한다). 모든 파일은 파일당 transaction 하나·`lock_timeout 5s`·`statement_timeout 60s`이고, 성공한 판의 down은 55000이며 기본 복구는 writer 정지 → 원 자료·실제 history 보존 → 승인 후속 migration(roll-forward)이다.

| # | migration 파일 | 성공 뒤 history | 적용 전 확인(3단계 전) | 적용 뒤 확인(3단계 4항·3a·5단계) | 되돌리기 메모 출처 |
|---:|---|---:|---|---|---|
| 1 | `20261213133000_initial.sql` | 1 | 빈 `public` 스키마, PG17 exact minor, NOLOGIN 그룹 6개를 bootstrap이 미리 준비(migration은 역할·LOGIN을 만들지 않음) | 역할/ACL·FORCE RLS drift 0 | [첫 migration 인계](../db/first-migration-runbook.md)(T277-16) |
| 2 | `20261213140000_snapshot_context_and_function_defaults.sql` | 2 | 1번 checksum 일치 | 함수 기본 권한 drift 0 | [첫 migration 인계](../db/first-migration-runbook.md)(T277-24 보안 후속) |
| 3 | `20261213143000_order_retention.sql` | 3 | 1·2번 SHA-256 일치 | 보관 함수·권한 drift 0 | [T277-26 보관 후속 메모](../db/T277-26-runbook.md) |
| 4 | `20261214021000_g09_core.sql` | 4 | 전역 조회 가능한 승인 신원(**미확정**, 5절 "preflight 실행 신원" 행 — migration LOGIN READ ONLY로 단정하지 않음)으로 `preflight-g09.sql`(READ ONLY·`row_security=off`, 위반 1건 이상이면 55000) | schema-snapshot drift 0 | [T277-17 런북](../db/T277-17-core-runbook.md) "중단·roll-forward" |
| 5 | `20261214043600_unmatched_cancel.sql` | 5 | 선행 4개 byte/checksum([R58 검증](../db/T277-17-r58-verification.md)) | 같음 | [T277-17 런북](../db/T277-17-core-runbook.md)(R58 후속) |
| 6 | `20261214060000_unmatched_cancel_evidence.sql` | 6 | 선행 5개 checksum([R59 검증](../db/T277-34-r59-verification.md)) | 기존 함수 OID/권한/search_path 보존 | [T277-34 R59 런북](../db/T277-34-r59-runbook.md) "적용·검사·복구"(down 55000) |
| 7 | `20261214063000_auth_lifecycle.sql` | 7 | `account_closure_requests` 0행, `withdrawn_at`·`disabled_at`·`kakao_disconnected_at` 표식 0행(아니면 SQL이 55000, now로 채우지 않음) | **3a단계 fence 활성화·true 확인**, `sellerorder_auth`의 head UPDATE·활성화 함수 EXECUTE 둘 다 false | [T277-34 G11 런북](../db/T277-34-auth-runbook.md) 7항(down 55000 `G11 인증 생애 계약은 roll-forward만 허용`) |
| 8 | `20261214090000_supply_cost_intervals.sql` | 8 | 공급가 reader/writer·수집 worker 목록화와 구 공급가 writer 차단, 인계의 읽기 전용 조사 3개(initial_backfill≠1·비유한 시각·안전 정수 초과가 모두 0) | app 직접 INSERT false·`so_write_option_cost` EXECUTE true. 5단계에서 **새 reader를 먼저 열고** 구 numeric-only reader·구 직접 INSERT writer가 없을 때만 새 writer를 연다 | [T277-36 인계](../db/T277-36-supply-cost-handoff.md) "실패·rollback"(down 55000, 구 앱 재기동으로 복귀 불가) |
| 9 | `20261214103000_public_order_selection.sql` | 9 | **공개 입구 닫힘·실사용 form 접수 0**: 인계의 두 `must_be_zero` 조회가 0(아니면 SQL이 55000) | history 9개·checksum 배열·schema/ACL/RLS drift 0, 테이블 92개 FORCE RLS, 새 trigger 함수 5개 owner 소유 | [T277-35 인계](../db/T277-35-public-selection-handoff.md) "중단·되돌리기"(down 55000, 구 공개 writer로 복귀 불가) |
| 10 | `20261214140000_local_identity.sql` | 10 | 선행 9개 바이트가 [입력 checksum](../db/evidence/T277-44-inputs.json)과 같음. 예약 namespace 오염 preflight(실패면 자료 보정 없이 새 DDL/history 전체 rollback). writer drain — 아래 "10행 메모" | 운영 기동 전 필수 차단 검사 6값 모두 true(local gate·예약 local user/연결/확인 사건 0행, `sellerorder_auth`의 gate 등록 EXECUTE·gate INSERT 없음), 실행 신원 비구성원/함수 권한 별도 확인, 조회 실패면 writer 기동 차단 — 아래 "10행 메모" | [T277-44 인계](../db/T277-44-local-identity-handoff.md) "migration·보존·복구"(down 55000, 실패 근거 보존 후 후속 migration으로 교정). 옮긴 출처: [`3f54209`판](https://github.com/tom783/sellerOrder/blob/3f5420905f00adcf00dbca8e259d817d8d730415/docs/db/T277-44-local-identity-handoff.md) |
| 11 | `20261214160000_supplier_templates.sql` | 11 | 선행 10개 SQL·`schema_migrations`가 [고정 입력](https://github.com/tom783/sellerOrder/blob/890caca457db5640765b2b1b4ef7fa9245b0ba41/docs/db/evidence/T277-46-implementation-inputs.json)·배포 파일 hash와 같음(다르거나 미지원 순서면 중단). writer/Job·미확인 외부 쓰기 drain, **새 양식 writer 닫힘**. 공급처 자산 참조·동결 차수·preview/Job 연결을 값 없이 집계 — 아래 "11행 메모" | history 11개, 신규 5표/전체 **99표**, ENABLE/FORCE RLS·함수 PUBLIC 권한 회수·현재 참조 FK·codec CHECK·불변 trigger를 승인 artifact와 대조. 다르면 99를 정답 처리하지 않고 기준판부터 맞춤 — 아래 "11행 메모" | [T277-46 런북](https://github.com/tom783/sellerOrder/blob/890caca457db5640765b2b1b4ef7fa9245b0ba41/docs/db/T277-46-runbook.md) "복귀와 보존"(down 55000, 새 writer 닫고 확장 schema 유지, 수정은 새 판·후속 migration roll-forward) |

- **10행 메모 (T277-44)** — 아래 인용은 [T277-44 인계 `3f54209`판](https://github.com/tom783/sellerOrder/blob/3f5420905f00adcf00dbca8e259d817d8d730415/docs/db/T277-44-local-identity-handoff.md)에서 문장을 바꾸지 않고 옮겼다(T277-59). 파일 이름은 main `bb51e4c`의 `git ls-files packages/db/migrations`로 확인했다.
  - 적용 전(같은 인계 머리·"migration·보존·복구"): "새 revision `20261214140000_local_identity.sql`, 기존9개 바이트는 [입력 checksum](../db/evidence/T277-44-inputs.json)으로 고정했다." / "새 열은 NULL 확장, 두 새 표는 빈 상태다. 예약 namespace 오염 preflight 실패는 자료 보정 없이 새 DDL/history 전체를 rollback한다. 원인 CHECK는 같은 transaction 안에서 네 원인 XOR로 교체하며 기존 세 원인 행은 변형하지 않는다. writer drain·5초 lock_timeout/60초 statement_timeout을 따른다."
  - 적용 뒤("운영 기동 전 필수 차단 검사"): "운영 승인 번들의 DB에서 아래 결과가 모두 true여야 한다. 실행 신원 비구성원/함수 권한도 별도로 확인한다. 검사 중 조회 실패는 writer 기동 차단이다."

    ```sql
    SELECT NOT EXISTS(SELECT 1 FROM public.auth_local_test_gate) AS gate_empty,
           NOT EXISTS(SELECT 1 FROM public.users WHERE public.so_is_local_identity(auth_subject)) AS local_users_empty,
           NOT EXISTS(SELECT 1 FROM public.kakao_connections WHERE public.so_is_local_identity(provider_app_ref)) AS local_connections_empty,
           NOT EXISTS(SELECT 1 FROM public.local_identity_verifications) AS local_verifications_empty;
    SELECT NOT has_function_privilege('sellerorder_auth',
             'public.so_register_local_identity_database(name)','EXECUTE') AS runtime_cannot_enable,
           NOT has_table_privilege('sellerorder_auth','public.auth_local_test_gate','INSERT') AS runtime_cannot_write_gate;
    ```

    "dump/restore가 허용 행을 운영으로 활성 이관하지 않도록 한다."
  - 되돌리기("migration·보존·복구"): "확인 사건은 세션/receipt의 FK 근거이므로 TTL로 삭제하지 않는다." / "down은55000, 실패 근거 보존 후 후속 migration으로 교정한다."
  - 뒤 판 차이(인용 아님): 같은 인계의 main판(`454ba30`, PR #52로 병합)은 이 검사 앞에 "적용 전에 DevOps는 INFRA의 T277-53 배제 계약과 실제 DB 이름·실제 연결 대상을 대조한다"는 문장과 `current_database() !~ '^sellerorder_verify[a-z_]*$' AS database_name_not_reserved` 한 줄을 더한다. 운영 적용 때는 main판을 원본으로 쓰며, 그 대조 위치는 4절 migrate 1단계다. [INFRA 2-3절](https://github.com/tom783/sellerOrder/blob/b802af844619440e5a8484a80f5494b92200abbe/docs/contracts/INFRA.md#2-3-db-이름-공간-분리실제-연결-대상-대조) 4항에 따라 위 6값 검사는 그 이름 배제·DB 대상 대조로 대신하지 않는다.
- **11행 메모 (T277-46, T277-66)** — 원본은 main `890caca`판 [T277-46 런북](https://github.com/tom783/sellerOrder/blob/890caca457db5640765b2b1b4ef7fa9245b0ba41/docs/db/T277-46-runbook.md)이며 파일 이름은 같은 main의 `git ls-files packages/db/migrations`로 확인했다(SHA-256 `18759b54…7e3e5a52dc`, 런북 R100 근거 기록과 같음). **이 런북은 공통 관문을 대체하지 않는다**: [첫 migration 인계](https://github.com/tom783/sellerOrder/blob/890caca457db5640765b2b1b4ef7fa9245b0ba41/docs/db/first-migration-runbook.md)·[T277-44 인계](../db/T277-44-local-identity-handoff.md)의 역할·G11·local gate·DB 이름 배제 조건과 4절 공통 순서(DB 대상 대조 → status → preflight → migrate → schema-snapshot 검사 → 3a → 기동)는 그대로다.
  - 적용 전(런북 "실행 전" 1~4): 오너의 대상 환경·실행 승인, 실제 DB 이름/연결·역할·PG17·backup/PITR 복구 가능성 확인(비밀 DSN 미출력, 예약 로컬 이름 금지). 새 파일은 **하나**뿐이고 적용 DB의 history·배포 파일 hash가 고정 입력과 다르면 중단. writer/Job drain, 새 양식 writer 미개방, 기존 API 파일 자산 ID를 새 양식판 ID로 바꾸지 않음. 상태 확인 집계(`suppliers.template_asset_id`·`purchase_orders.frozen_at`·`batch_preview_assets`·`job_input_snapshots(kind='supplier.upload')` 건수와 `schema_migrations` 목록)는 값 없이 세고 자동 보정하지 않는다. SQL 원본이 승인 입력과 다르거나 기존 참조 정합성이 깨졌으면 중단·원인 조사.
  - 적용·중단(런북 "적용과 중단"): owner 역할·`lock_timeout 5s`·`statement_timeout 60s` 단일 transaction. 도중 실패는 DDL/history 전체 rollback이어야 하며, lock 대기·권한·FK/CHECK·hash/drift·history 불일치면 재실행으로 밀어붙이지 않는다.
  - 적용 뒤: history 11개·신규 5표/전체 99표와 위 표의 RLS·권한·FK·CHECK·trigger 대조. 런타임은 owner 직접/간접 비구성원·NOSUPERUSER·NOBYPASSRLS, 신규 불변판/품목명/snapshot 직접 DML 없음, local identity 표/gate/세션·동의 권한을 이번 적용에서 열지 않음.
  - **새 양식 writer는 닫아 둔다**: T277-47의 API/BE·파서·실제 파일(xlsx) writer 인수가 끝나기 전에는 켜지 않는다. 확장 schema는 적용돼도 writer를 열지 않는 상태가 기본이다.
  - **운영 확인 명령(런북과 다른 점):** 런북의 `pnpm --filter @sellerorder/db db:migrate` 예시와 `db:schema:check`·`db:types:check` 표기, 격리 시험 전용 `db:verify*`·`verify-supplier-template-suite.py`는 **운영 확인 명령에 넣지 않는다.** 운영은 4절 "일회성 `migrate` 컨테이너의 운영 범위"의 같은 SHA 진입점(dbmate status/migrate `--no-dump-schema`, 번들 `schema-snapshot.mjs` 검사 모드)과 번들 자산 계약만 따르고, `db:types:check`는 같은 SHA CI 실행 결과로 대신한다(4절 4항).
- 공통(모든 행): 실행 신원·대상 DB·PG17 exact minor·이미지 SHA/digest·실제 history가 승인 입력과 같아야 한다. 운영 런타임 LOGIN(web·worker·cleanup)은 `NOINHERIT·NOSUPERUSER·NOBYPASSRLS`·owner 비구성원이고(migration·3a 배포 신원의 owner membership 점검은 4절 3a) 요청마다 `SET LOCAL ROLE`을 쓴다([T277-36 인계](../db/T277-36-supply-cost-handoff.md) "역할·배포 신원"). `schema-security.json`의 checksum은 정렬된 `{file,sha256}[]` 배열로 소비한다. 비밀 URL·PII를 출력하지 않고 `set -x`를 쓰지 않는다.
- **연락처(`supplier_contacts`) 키 위치: 결정됨(B안, [INFRA 4-1절 `CONTACT-KEK-1`](https://github.com/tom783/sellerOrder/blob/c18a1d72a3bfeca90f7166e09ce3cd5384cd39b1/docs/contracts/INFRA.md#4-1-공급처-연락처-전용-kek로컬-참조회전), T277-52).** 연락처 전용 서울 SOFTWARE 대칭 KEK 하나, 토스 KEK 공유 없음, Secret Manager 연락처 슬롯 없음, 복호화는 worker만(4절 비밀 주입). 이 표의 migration은 **추가 DDL 없이** 이 결정과 호환이다(DB R82). 그래도 연락처 암호문 writer/resolve와 키 설정은 **계속 열지 않는다**: 풀스택의 인증 envelope·AAD 정규 포맷·어댑터·쓰기/회전/실패·동시 편집/복원 시험이 끝나고 오너가 정확한 키 자원·IAM·비용·실행을 승인하기 전까지다. 이 문서는 실제 키 이름·IAM·값을 적지 않는다. 4번 migration이 만든 표와 connector 전용 권한은 그대로 두고 데이터를 넣지 않는다([T277-17 런북](../db/T277-17-core-runbook.md) "중단·roll-forward" 끝 문단과 같은 조건).
- 이 표는 배포 절차의 순서 정리이며 운영 적용 승인·실행 기록이 아니다. 운영 DB에 적용된 migration은 0개다.

## 5. 아직 정해지지 않은 것

| 항목 | 누가 | 막는 것 | draft-1 대비 |
|---|---|---|---|
| ~~GitHub 원격 생성·소유 계정~~ | — | — | **조회 확인**: tom783/sellerOrder 공개, 기본 브랜치 `main`(1절) |
| ~~브랜치 보호·배포 승인 관문의 플랜~~ | — | — | **조회 확인**: `main` 규칙 세트 활성, GitHub 필수 체크 7개와 프로젝트 관문 18개. 배포 승인은 G4(4-1절) |
| ~~apps/worker 별도 앱 여부~~ | — | — | **해소**: 별도 앱·이미지 하나 명령 둘(TECH_SPEC 5-3, X-5) |
| 실제 도메인 | 오너 | 배포 직전 DNS/TLS·WSS 검증 | INFRA 1-1·11절: 로컬 기간에 도메인 생성 없음 |
| ~~진행 중 쓰기 drain 상한~~ | — | — | **문서 결정 해소**(INFRA 6-3): `confirmation_until = not_after + 5분`. 실측 적합성만 P3/P4 |
| ~~서버 이미지 아키텍처~~ | — | — | **amd64 결정**: E2 x86_64와 일치. PR/main 빌드·플랫폼·inspect 모두 반영(3절). 서버 Dockerfile·이미지 smoke 구현은 후속 |
| 마이그레이션·실행 명령 이름(`web`/`worker`/`migrate`)과 health 응답의 build-info 필드 | 개발 총괄(앱 코드) | 배포 순서 1·3·5단계 자동화 | **새로 추가** |
| Caddy 설정 파일 위치·주인 | 개발 총괄(저장소 구조)·DevOps(내용) | `build` 잡의 라우팅 시험 | **새로 추가** |
| ~~INFRA 2·6절에 라우팅(X-5) 반영~~ | — | — | **해소**: INFRA draft-5 2-2·6-3절에 동일 경로 유지 |
| 운영 유지보수 창 | 오너(KG-09) | OS 패치 일정 | **새로 추가** |
| Mac 업데이트 라이브러리·패키지 형식 고정 | TECH_SPEC·DevOps(KG-07) | 외부 시범 릴리스 워크플로 | **새로 추가** |
| preflight 실행 신원 | DB 설계(요구)·인프라(신원 설계·제공)·DevOps(생성·부여·실증)·개발 총괄(재개) | **실제 배포 차단**, 문서 PR 병합 차단 아님 | **세 상태로 구분(draft-10, T277-69).** ① **DB 전역 조회 요구 — 확인됨**: 실행 역할은 검사 대상 전체 seller를 가림 없이 읽을 실제 능력과 `supplier_connections`·`fulfillment_runs`·`state_events`·`claims` SELECT가 필요하다. `row_security=off`는 RLS 우회 권한을 주지 않으므로 migration LOGIN READ ONLY만으로 확정하지 않는다(draft-9까지의 "migration 로그인 READ ONLY 제안"은 철회). ② **인프라 신원 설계·제공 — 미완료**: 신원 선정·권한 범위·격리 실증 설계는 인프라의 별도 배포 전 작업으로 보류, 배포 준비 때 개발 총괄이 다시 연다. 권고안(전용 전역 읽기 maintenance LOGIN 분리)은 **권고, 미채택**이다. ③ **DevOps 생성·부여·격리 실증 — 미완료**: ② 뒤에 실행. 격리 환경에서 승인된 실제 신원으로 정상 자료 4검사 0건, 타 seller에만 둔 합성 위반 탐지, RLS 가림·SELECT 부족 시 실패와 비정상 종료 전달을 확인하고 `psql -X -v ON_ERROR_STOP=1`·READ ONLY/ROLLBACK을 유지한다. **금지**: 기존 고정 6그룹(app/owner/cleanup 등)에 BYPASSRLS를 추가하거나 `row_security=off`를 지워 통과시키는 방식. 실제 LOGIN 이름·비밀 슬롯은 이 문서에 적지 않는다([G09 런북](https://github.com/tom783/sellerOrder/blob/12f55e7f599f25cc7477c3cf4139ad75773fea6e/docs/db/T277-17-core-runbook.md#실행-신원과-사전점검)) |
| cleanup 전용 `NOINHERIT` 로그인 비밀 슬롯·로그인/membership 생성 주체 | DB 설계·인프라 | **실제 배포 차단**, 문서 PR 병합 차단 아님 | cleanup 역할만 SET ROLE 가능하고 app/owner/admin capability가 없는 로그인 전제. 비밀 슬롯·생성 책임은 DB·인프라 답 대기, 이 문서에서 생성/부여하지 않음 |
| `supplier_contacts` 키 — 생성·IAM·KMS 호출 실측·실제 회전 | 오너(승인)·DevOps(승인 뒤 실행)·풀스택(포맷·어댑터·시험) | **실제 배포 차단**, 문서 PR 병합 차단 아님 | **결정됨(draft-8, T277-62)**: B안 연락처 전용 KEK([INFRA 4-1절](https://github.com/tom783/sellerOrder/blob/c18a1d72a3bfeca90f7166e09ce3cd5384cd39b1/docs/contracts/INFRA.md#4-1-공급처-연락처-전용-kek로컬-참조회전)·[결정 근거](https://github.com/tom783/sellerOrder/blob/c18a1d72a3bfeca90f7166e09ce3cd5384cd39b1/docs/decisions/SUPPLIER_CONTACTS_KEK.md)). 남은 것은 **오너 승인 대기**: 실제 키·키링 생성과 이름, runtime encrypt/decrypt·운영 주체 IAM 부여, 연락처 KMS 호출이 기존 월 100,000회 예산 안에 드는지 실측(미실측), 실제 회전 실행, 실제 KRW 총액(월 약 0.13 USD 증분, 3키·과금 6버전). 승인 뒤 DevOps가 실행한다. 그 전과 풀스택 포맷·어댑터·시험 완료 전에는 연락처 writer/resolve·키 설정을 열지 않는다(4-3절) |
| `PUBLIC_ORIGIN` 환경별 값 | 오너(도메인)·DevOps | **실제 배포 차단**, PR 병합 차단 아님 | **새로 추가(draft-7)**. [미확인 — 도메인 미확정]. 도메인 확정 뒤 staging·production 각각 고정(4-2절) |
| 배포 snapshot manifest와 배포 입력 기록의 형식·위치·digest 계산 도구 | BE·기획(약관 본문)·DevOps(기록·진입점) | **실제 배포 차단**, PR 병합 차단 아님 | **새로 추가(draft-7)**. 한 출처 규칙은 4-2절. 배포 구현 PR에서 정한다 |
| web 앱의 기동 시 신뢰 설정 검사 | BE(T277-37 후속 제안) | 차단 아님(배포 진입점 검사로 대신) | **새로 추가(draft-7)**. PR #45는 요청 단위로 닫고 기동은 막지 않는다. 앱이 기동 시 두 값을 검사해 종료할지 BE 확인 필요 |
| 실제 환경별 DB 이름·연결 대상 | 오너(환경 승인)·DevOps(대조) | **실제 배포 차단**, PR 병합 차단 아님 | **새로 추가(T277-55)**. 운영·임시 staging·복구 DB 이름과 연결 대상 미정. migrate 1단계 대조 실행과 실패 시 차단 동작 시험 미실시(규칙 원본 INFRA 2-3절) |
| ~~T277-46 migration의 순서표 자리~~ | — | — | **해소(draft-9, T277-66)**: 4-3절 11행 `20261214160000_supplier_templates.sql`(history 11, 99표). 새 양식 writer는 T277-47 API/BE·파서·파일 writer 인수 전까지 닫음 |
| GCP 자원/IAM·WIF claim/권한 실증·실제 원가·공동 VM 신원 인수·복구/물리 파기 증거 | 오너·인프라·DevOps·DB·개발 총괄 | **실제 배포 차단**, 문서 PR 병합 차단과 구분 | INFRA 10-2·11~12절·R36/R37, T277-29. 원화 규칙은 item:297 오너 결정으로 확정(T277-49 반영)됐고 사용월별 기준 날짜·ECOS 출처·R·100×R원 기록과 실제 KRW 원가 검증은 미확인. 계획/CI 성공으로 해소하지 않음 |

## 6. 바뀐 것

### draft-10 보완 — Chromium 묶음별 독립 잡 (T277-347)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 3-1·4-1절, `ci.yml`, `scripts/e2e-smoke.ts` | 기존 묶음을 표준 러너 세 대에 나눠 실행하고 `e2e-smoke`에서 결과와 통과 건수를 확인 | #371의 두 번째 묶음이 같은 판에서 두 번 380초에 도달. 3-1-4절 동일 판 비교 |

### draft-10 보완 — 저장소 받기가 멈출 때 (T277-282)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 3절·`ci.yml`·`image-amd64.yml`·`scripts/ci/test_checkout.py` | 첫 받기를 1분에 끊고 2분 한도로 한 번 더 받음. 잡 한도·체크 이름·시험은 그대로 | git fetch가 응답 없이 멈춰 main의 contract가 4분 한도에 취소됨 |

### draft-10 보완 — e2e 묶음의 전체 제한 (T277-288)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 3-1-2절·`playwright.config.ts` | `globalTimeout`을 240초에서 380초로 올림. 잡 한도·공유 마감·체크 이름·시험은 그대로 | 실패한 시험 없이 240초에 끊긴 실행 두 건 |

### draft-10 보완 — 실패한 잡만 다시 돌릴 때의 마감 (T277-280)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 3절·`ci.yml` `setup`·`scripts/ci/within-budget.sh`·`test_within_budget.py` | 실패한 잡만 다시 돌리면 그 잡에서 870초를 다시 셈. 첫 시도·전체 재실행의 공유 마감과 잡 한도는 그대로. "전체를 다시 돌린다"는 임시 안내를 바꿈 | 재시도한 e2e-smoke가 약 3분만 받아 exit 124로 끊김 |

### draft-10 보완 — e2e-smoke의 apt 설치 제거 (T277-258)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 3-1-1절·`ci.yml` `e2e-smoke`·`scripts/e2e-smoke.ts` | `--with-deps`를 빼고 Chromium 내려받기를 90초씩 두 번으로 묶음. 잡 한도·체크 이름·시험은 그대로 | Ubuntu 패키지 서버가 느려 시험 전후로 취소된 실행 세 건 |

### draft-10 보완 — 이름 바꾸기 판정·`tokens:check` 자리 (T277-249)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 3절 경로별 실행·`scripts/ci/scope.py`·`test_scope.py` | 이름을 바꾼 파일의 옛 경로도 판정에 넣음. 실제 git 이름 바꾸기로 시험 | PR #272 검수 지적 |
| 3-2절 | `tokens:check`를 추가하지 않는다는 옛 문장을 `unit` 잡에서 도는 지금 상태로 고침 | `package.json`의 `unit`, `ci.yml`의 `unit` 잡 |

### draft-10 보완 — 마이그레이션 검증 분리 (T277-368)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 3절 잡 표·시험 배치·4-1절 G2·`ci.yml` | `integration-db-extra`의 B 묶음과 `db:verify:migrations`를 독립 잡으로 나눔. 통합 시험 잡 6개 → 7개, CI 전체 16잡 → 17잡 | [PR #395 CI](https://github.com/tom783/sellerOrder/actions/runs/52308782439)의 기존 잡 542초(B 단계 196초, migration 검증 단계 306초) |
| `scripts/ci/test_integration_workflow.py` | B 묶음과 migration 검증의 기존 실행 조건 및 각 검증이 한 잡에서만 도는지 확인. 새 잡의 실패·취소·건너뜀·빈 결과가 집계 실패로 이어지는지 확인 | setup의 회귀 시험 |

### draft-10 보완 — 통합 시험 여섯 잡 (T277-294)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 3절 잡 표·새 시험 등록·3-0절·4-1절 G2·`ci.yml` | `integration-db-d`와 `integration-server-b`를 더하고 보관 suite를 d로 옮김. 3-0절의 세 잡 기록을 여섯 잡 기록으로 바꿈. 시험 목록·잡 상한·필수 체크 이름은 그대로 | 느린 러너에서 서버 잡 최대 345초, DB 잡 최대 312초. 측정과 비교는 3-0절 |
| `scripts/ci/server_groups.py`·`server-test-groups.json`·`test_server_groups.py` | 서버 통합 시험 파일의 미등록·중복·없는 파일을 setup에서 막음 | 3절 |

### draft-10 보완 — DB 시험 세 잡 (T277-240)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 3절 잡 표·새 시험 등록·3-0절·4-1절 G2·`ci.yml` | DB 시험 잡에 `integration-db-c`를 더해 셋으로 나눔. 시험 목록·실행 조건·잡 상한·필수 체크 이름은 그대로. G2에 빠져 있던 `integration-db-extra`도 함께 적음 | 두 잡일 때 main 최대 365초, 실측은 [T277-294 전의 3-0절](https://github.com/tom783/sellerOrder/blob/043e7de6/docs/tech/CI_PLAN.md) |
| `scripts/ci/db_groups.py`·`test_db_groups.py`·`test_integration_workflow.py` | 세 묶음의 미등록·중복·없는 이름·빈 묶음, 잡별 실행 조건, 집계의 빈 결과를 시험으로 막음 | 3-0절 |

### draft-10 보완 — 웹 API 생성 타입 재현 검사 (T277-80)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 3절·3-2절·`ci.yml` `contract` | 웹 API 생성 타입 재현을 기존 계약 실행 범위에서 독립 단계로 추가. 경로 판정·토큰 검사는 기존 보장을 재사용하고 7잡·15분 상한 유지 | PR #83 독립 검수의 생성물 불일치 탐지 누락; 실패·성공 원격 증거는 3-2절 |

### draft-10 보완 — 토큰 원본 문서 전용 제외 (T277-76)

| 위치 | 바뀐 것 | 근거 |
|---|---|---|
| 3절 경로별 실행·`scripts/ci/scope.py`·`test_scope.py` | 옛 디자인(12-20 폐기) 토큰 원본을 `CODE_INPUTS`로 두어 문서 전용에서 제외(코드 변경과 같은 전체 검사). 코드가 읽는 옛 디자인(12-20 폐기) 파일과 목록 대조 시험 추가. 다른 문서 전용 동작은 그대로 | PR #78 문서 전용 오분류([run](https://github.com/tom783/sellerOrder/actions/runs/49819744204)), 시험 PR #79 run 49826767214·#80 run 49820910459(3절) |

### draft-9 → draft-10 — preflight 실행 신원 상태 구분 (T277-69)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 머리 | 판 draft-10·T277-69, draft-10 DB 근거 줄, 이전 판에 draft-9 추가, 상태 줄 | 이 PR |
| 4절 migrate 2항 | "실행 신원은 5절의 DB 답 대기" → 신원 미확정·migration LOGIN READ ONLY만으로 확정 불가·확정과 격리 실증 전 실행 불가. `psql -X -v ON_ERROR_STOP=1`·READ ONLY/ROLLBACK 유지와 비정상 종료 전달 명시 | [G09 런북](https://github.com/tom783/sellerOrder/blob/12f55e7f599f25cc7477c3cf4139ad75773fea6e/docs/db/T277-17-core-runbook.md#실행-신원과-사전점검), `packages/db/scripts/preflight-g09.sql` 1~5·36행 |
| 4-3절 4행 | 사전 조사의 "전역 조회 가능한 승인 신원"을 미확정으로 표시하고 5절 행으로 연결 | 같음 |
| 5절 preflight 실행 신원 | "migration 로그인 READ ONLY 제안, DB 답 대기" → 세 상태(DB 요구 확인됨 / 인프라 설계·제공 미완료, 배포 준비 때 개발 총괄 재개 / DevOps 생성·부여·격리 실증 미완료). 배포 전 확인 항목, 고정 6그룹 BYPASSRLS·`row_security=off` 삭제 금지, 권고안은 권고·미채택. 실제 배포 차단 유지 | DB 설계 회신(T277-69 작업 근거) |
| 범위 | 문서만. LOGIN 이름·비밀 슬롯 미기재, 운영 실행·자원·IAM·비밀·INFRA·CI 설정 변경 없음 | 작업 범위 |

### draft-8 → draft-9 — 3a 활성화 신원·4-3절 11행 (T277-66)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 머리 | 판 draft-9·T277-66, draft-9 DB 근거 줄, 기준 줄을 현재 main의 INFRA-draft-6(파일 `9150815`·병합 `c18a1d7`) 표기로(내용 변경 없음) | main `890caca`의 `git log -- docs/contracts/INFRA.md` |
| 4절 3a단계 | 활성화 신원을 "별도 승인된 배포 신원(동일 migration LOGIN 사용 가능, 일반 런타임 신원과 분리)"으로. bootstrap 점검에 owner membership `INHERIT FALSE`·`SET TRUE` 확인 추가(NOINHERIT만으로 끝내지 않음, PG17 SET ROLE 조건), 자격·owner 전환 권한은 web·worker·cleanup과 비공유. 실행 순서(drain → DB 대상 대조 → 별도 transaction `SET LOCAL ROLE` → 활성화 → COMMIT → ready·must_be_false·digest 확인). 활성화 전용 Secret Manager 슬롯 없음(기존 migration DB 자격 슬롯 재사용) | [T277-34 G11 런북](https://github.com/tom783/sellerOrder/blob/890caca457db5640765b2b1b4ef7fa9245b0ba41/docs/db/T277-34-auth-runbook.md) 3·4항·"PR37 후속 인수", [첫 migration 인계](https://github.com/tom783/sellerOrder/blob/890caca457db5640765b2b1b4ef7fa9245b0ba41/docs/db/first-migration-runbook.md) 역할 준비 |
| 4절 migrate 4항 | 성공 뒤 기대 history 10개 → 11개 | main `890caca`의 migration 11개 |
| 4-3절 머리·11행·11행 메모 | 자리표시를 `20261214160000_supplier_templates.sql`(history 11)로 채우고 빈 DB 적용 범위를 1~11로. 적용 전·뒤·중단은 런북에서 옮기되 공통 관문 대체 아님을 명시, 신규 5표/전체 99표, 새 양식 writer 닫음, 런북의 pnpm·`db:verify*`는 운영 명령에서 제외. 공통 줄에 런타임 LOGIN과 배포 신원 구분 | [PR #64](https://github.com/tom783/sellerOrder/pull/64) 병합 `2bad363`, [T277-46 런북](https://github.com/tom783/sellerOrder/blob/890caca457db5640765b2b1b4ef7fa9245b0ba41/docs/db/T277-46-runbook.md) |
| 5절 | T277-46 순서표 자리 행 해소 | 같음 |
| 범위 | 문서만. 운영 실행·자원 생성·IAM·비밀·INFRA·CI 설정 변경 없음. 10행(T277-44)은 인계 main판 `454ba30` 이후 변경이 없어 그대로 | 작업 범위 |

### draft-7 → draft-8 — 연락처 KEK 결정 반영 (T277-62)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 머리 | 판 draft-8·T277-62, 연락처 KEK 근거 줄(INFRA-draft-6 4-1·12-5절, 결정 근거, main `c18a1d7`) | [PR #60](https://github.com/tom783/sellerOrder/pull/60) 병합 `c18a1d7` |
| 2절 worker 행 | KMS에 연락처 전용 KEK(토스와 다른 키) 추가 | [INFRA 4-1절](https://github.com/tom783/sellerOrder/blob/c18a1d72a3bfeca90f7166e09ce3cd5384cd39b1/docs/contracts/INFRA.md#4-1-공급처-연락처-전용-kek로컬-참조회전) |
| 4절 비밀 주입 | 연락처 전용 SOFTWARE 대칭 KEK·worker 전용 주입/복호화·web 미주입·불변 CryptoKeyVersion 참조(자리표시만)·runtime/운영 권한 분리·로컬 SecretStore 신규 요구, 회전 운영 단계 요약과 INFRA 4-1절 링크 | 같음, [결정 근거](https://github.com/tom783/sellerOrder/blob/c18a1d72a3bfeca90f7166e09ce3cd5384cd39b1/docs/decisions/SUPPLIER_CONTACTS_KEK.md) |
| 4-3절 연락처 메모 | "인프라 결정 전 미정" → 결정됨(B안). writer/resolve·키 설정은 풀스택 포맷·어댑터·시험과 오너 승인 전까지 계속 닫음 | [INFRA 12-5절](https://github.com/tom783/sellerOrder/blob/c18a1d72a3bfeca90f7166e09ce3cd5384cd39b1/docs/contracts/INFRA.md#12-5-draft-6-연락처-kek-인계미승인-조건) DevOps 행 |
| 5절 | 연락처 키 행을 "결정됨, 생성·IAM·KMS 호출 실측·실제 회전은 오너 승인 대기(승인 뒤 DevOps 실행)"로. 실제 배포 차단 유지 | 같음 |
| 범위 | 문서만. 키·키링·IAM·비밀·KMS 호출·회전·CI 설정 변경 없음 | 작업 범위 |

### draft-7 보완 — 4-3절 10행 채움 (T277-59)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 4-3절 머리·10행 | 10행을 `20261214140000_local_identity.sql`(history 10)로 채우고 빈 DB 적용 범위를 1~10으로. 적용 전/뒤 확인·되돌리기는 인계 문장을 바꾸지 않고 표 아래 "10행 메모"로 옮김. 인계 main판(`454ba30`)이 더한 이름 대조 한 줄은 인용과 구분해 적음 | [PR #52](https://github.com/tom783/sellerOrder/pull/52) 병합 `91f236a`, main `bb51e4c`의 `git ls-files`, [T277-44 인계 `3f54209`](https://github.com/tom783/sellerOrder/blob/3f5420905f00adcf00dbca8e259d817d8d730415/docs/db/T277-44-local-identity-handoff.md) |
| 4절 migrate 4항 | 성공 뒤 기대 history 9개 → 10개 | 같음 |
| 5절 | 순서표 빈 자리를 T277-46 11행 하나로 | 같음 |

### draft-7 보완 — DB 이름·연결 대상 대조 위치 (T277-55)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 4절 migrate 운영 범위 1단계 | 첫 DB 쓰기 전 DB 대상 대조(실제 이름·연결 대상·연결 뒤 이름/OID ↔ 4-2절 배포 입력 기록, 예약 패턴 비중첩, 검증 경로 비연결)를 한 곳에 두고, 실패·미확인이면 migrate·3a·4단계 기동 없이 중단. 규칙은 INFRA 2-3절 참조만 하고 복제하지 않음 | 개발 총괄 R80, 인프라 R88 인수 답, [PR #51](https://github.com/tom783/sellerOrder/pull/51) 병합 `b802af8`([INFRA 2-3절](https://github.com/tom783/sellerOrder/blob/b802af844619440e5a8484a80f5494b92200abbe/docs/contracts/INFRA.md#2-3-db-이름-공간-분리실제-연결-대상-대조), `T277-53-namespace-1`) |
| 4절 서버 배포 순서 4단계 | 기동 전제에 "migrate 1단계의 DB 대상 대조 통과"를 넣어 같은 대조를 가리킴(별도 정의 없음) | 같음 |
| 4-3절 10행 메모 | T277-44 운영 기동 전 0행·권한 부재 검사를 "미확정" 대신 [T277-44 인계 `3f54209`](https://github.com/tom783/sellerOrder/blob/3f5420905f00adcf00dbca8e259d817d8d730415/docs/db/T277-44-local-identity-handoff.md#운영-기동-전-필수-차단-검사)·INFRA 2-3절 4항 근거로 적고, 이름 배제가 이를 대신하지 않음을 명시. 행 자체는 병합 때 채우는 규칙 유지 | 같음 |
| 5절 | 실제 환경별 DB 이름·연결 대상 미정, 대조 실행·차단 동작 시험 미실시 한 줄 | INFRA 2-3절 "계약상 비중첩 근거" |

### 원화 예산 기준 확정 반영 (T277-49)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 4·5절 비용·배포 전 조건 | 세금 포함 월 100 USD 유지, 사용월 첫날의 직전 영업일 ECOS 원/미국달러 매매기준율 R(원/USD)·세금 포함 원화 상한 100×R원 고정과 자료 미확인 시 배포 보류 반영. 사용월별 기록은 INFRA 10-2절에 둔다 | 오너 결정 2026-12-14, item:297. 실제 사용월·환율 미확인, CI 설정 변경 없음 |

### draft-6 → draft-7 (T277-50)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 머리 | 판 draft-7, 근거에 현재 main `7088796`의 DB 런북·인계 5개와 PR #45 head `388259c`(미병합) | R75·R76, 원장 T277-50 |
| 4절 서버 배포 순서 | 3단계는 4-3절 순서표를 따름. **3a단계 신설**: web·worker 정지 상태에서 `so_activate_consent_snapshot` 활성화 → `ready` true·권한 둘 false 확인, 실패면 기동하지 않음. 4단계는 3a 성공 뒤에만, web에 4-2절 두 설정 공급 | [T277-34 G11 런북](../db/T277-34-auth-runbook.md) 3·4항 |
| 4절 migrate 운영 범위 | 선행 history "3개"·성공 뒤 "4개"를 4-3절 순서표 기준(현재 9개)으로. 적용 명령을 `--no-dump-schema`로 고쳐 T277-17 런북과 맞춤(draft-6은 `--schema-file ./schema.sql`로 대조 원본을 덮어쓸 수 있었음). 자산에 `schema-security.json`·`schema-snapshot.mjs` 명시 | [T277-17 런북](../db/T277-17-core-runbook.md) same-SHA migrate 배치 계약 |
| 4-2절 신설 | `PUBLIC_ORIGIN`·`CONSENT_MANIFEST_DIGEST`를 비밀 아닌 web 환경 설정으로 공급. digest는 배포 입력 기록 한 곳(승인 카드·fence·web이 같이 읽음), Origin은 도메인 확정 뒤 환경별 고정([미확인]), 없거나 틀리면 쓰기 거부(PR #45)·기동 거부(배포 진입점). 배포 전 조건이며 PR 병합 조건 아님 | PR #45 `auth.ts`·단위/통합 시험·검증 보고서, 개발 총괄 R75·R76 |
| 4-3절 신설 | migration 9개 적용 순서표(파일·history·적용 전/뒤 확인·되돌리기 메모 출처), T277-44·T277-46 빈 자리, 연락처 키 미정과 writer/resolve 미개방 | T277-16·24·26·17·34(R59·G11)·35·36 런북/인계 |
| 5절 | 연락처 키 "인프라 결정 전 미정" 재확인, `PUBLIC_ORIGIN` 값·배포 입력 기록·앱 기동 시 검사·순서표 빈 자리 4건 추가 | — |
| 위키 | 변경 없음: wiki-flush 실행 결과 대기 줄 0. 결정 행 변경 없음(두 값을 배포 전 조건으로 둔 것은 개발 총괄 R75·R76이며 기존 결정을 바꾸지 않음) | 작업 범위 |

### draft-5 → draft-6

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 머리·4·5절 | migrate 전 모든 구 writer 종료·같은 SHA web/worker 기동, 최소 migrate 자산과 status/preflight/transaction/schema 검사 순서, 승인 roll-forward·호환 확인 뒤 이미지 복귀, 배포를 막는 신원·비밀·키 미정 사항 명시 | [PR #32 head `796d163`](https://github.com/tom783/sellerOrder/blob/796d163e719cd0e02a934992ab927fb2b08e787c/docs/db/T277-17-core-runbook.md)의 T277-17 런북·DB 인계와 이번 문서 수렴 범위. 실제 운영 적용 아님 |

### draft-5 보완 — e2e-smoke 보류 표시·실패 전환

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 3-1절·`ci.yml` `e2e-smoke` | 보류(브라우저 명령 미구현)를 로그 첫 줄·notice·요약에 "검사 0건"으로 표시. 강제 신호(루트 `ci:e2e-smoke`·`playwright.config.*`·`@playwright/test`)가 생기면 명령 없음·결과 없음·실행 검사 0건을 실패로 판정. 체크 이름 `e2e-smoke` 유지 | 개발 총괄 지적(PR #29·#30 보고): 보류 success가 "필수 7잡 녹색"에 섞여 브라우저 검사 통과처럼 읽힘 |

### draft-4 → draft-5 (T277-30)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 머리·2~4절 | INFRA draft-5의 GCP 서비스·공유 VM 신원·private 배포물·임시 staging·로컬 우선/도메인 시점·배포 전 증거 반영 | 병합 PR13 `e2dfe26`, R34 순서와 R36 최종 보완판 |
| 1-1·3절·워크플로 | 서버 amd64 네이티브 결정, PR build와 main 이미지 워크플로·공통 Docker 플랫폼/inspect 일치. 7잡·15분 공유 마감 유지, 비용 추정 재계산 | INFRA 2-1의 E2 x86_64. ARM 실측은 역사로 구분 |
| 4·4-1절 | WIF pool/provider·숫자 ID/ref/workflow/event 조건·계정별 위임·audience·음성 시험. G1~G6 유지, 실제 배포/게시/인증 잡 미작성으로 차단 | INFRA 2-2·4·11절, GCP/GitHub 공식 문서 |
| 위키 | 기존 GCP 결정행에 amd64 CI와 게시/배포 미활성 상태 연결, 도구 대기 기록을 wiki-flush로 인수 | 이 작업의 명시 범위. 원본 체크아웃 변경 없음 |

### draft-3 → draft-4

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 머리·1절 | 승인 관문 A안 결정 반영 | 오너 결정 12-13(T277-12) |
| 4절 | A안 표시, 4-1절 대체 규칙 G1~G6·OIDC 역할별 신뢰 조건·검증 방법·다시 정하는 때 | 저장소 OIDC 설정 조회(불변 `sub` 형식), 플랜 제약 |
| 5절 | 플랜 선택 해소 | — |

### draft-2 → draft-3

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 머리 | 기준을 INFRA-draft-4(`da827fb`)·원격 주소로 | 오너 원격 결정 12-13, INFRA T277-09 |
| 1절 | 원격 결정됨. 포함 사용량($12)·ARM 러너 가능·브랜치 보호/필수 검토자 불가를 확인 결과로 | `gh api`, GitHub 공식 문서 |
| 2·3절 | 카카오 키도 worker만, 단위 시험에 세션 점검·`confirmation_until` 경계 | INFRA draft-4 4·6절 |
| 4절 | drain 상한 = `confirmation_until`, 초과 시 자동 재할당 없이 교체. 승인 관문 안 A/B/C | INFRA draft-4 6-3, 플랜 제약 |
| 5절 | 원격·ARM·drain·INFRA 라우팅 해소, 플랜 선택 추가 | — |

### draft-1 → draft-2

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 머리 | 기준을 INFRA-draft-3·TECH_SPEC 0.2.0-p2로 | C-13 |
| 2절 | apps/worker 별도 앱 확정, 단위별 표, 라우팅·비밀 경계, build-info에 Job 계약 버전, `migrate` 명령 제안 | X-5, TECH_SPEC 1-8·5-3 |
| 3절 | PG 17 고정, `build` 잡에 두 명령 기동·Caddy 라우팅 시험, 경로별 실행(worker·local), web 비밀 import 금지 lint, 경계 음성 시험은 staging으로 | INFRA 2-2·11, TECH_SPEC 1-8 |
| 4절 | staging 음성 시험 단계, 배포 순서 6단계(drain 상한 초과 시 강제 종료 없음), web·worker 같은 SHA 대조, OIDC 역할 셋 분리, Mac ad-hoc→Developer ID·DMG+ZIP·downgrade 금지 | INFRA 2-2·4·6-3·7·8·11 |
| 5절 | apps/worker 해소, 새 미정 5건 | — |

이 판은 배포·중단·복구 절차를 수렴하는 문서 변경이다. 해당 PR head의 로컬 검증·CI 실행 결과는 PR에 남기며, 보호 규칙/WIF/IAM 적용·서버 이미지 기동·실제 배포 성공 증거와 구분한다. 핵심 가치 끝 점검: 상품/판매 옵션/판매처별 판매 구조·행동·금액 정책은 바꾸지 않았으며 앱·DB·API 계약은 수정하지 않는다.
