# sellerOrder CI·배포 계획 (P2 초안)

> 판: **CI-PLAN-draft-4** · 작성: DevOps · T277-12(오너 승인 관문 결정 12-13: **A안**) · 확인일: 2026-12-13 KST
> 기준: [INFRA](../contracts/INFRA.md) **INFRA-draft-4**(`da827fb`, 기획 `1dfd8ea`) · [TECH_SPEC](TECH_SPEC.md) **0.2.0-p2**(5-3 결정 3, 1-8 라우팅, 1-5·3-4 확인 유예) · [TECH_REVIEW](TECH_REVIEW.md) 2절 X-5·3절 C-11·C-13 · 원격 https://github.com/tom783/sellerOrder (`e9e40ac`)
> 이전 판: draft-3(`b5d8d10`·`bb39390`, T277-10·11) · draft-2(`c67dd08`, INFRA-draft-3 기준) · draft-1(T277-06, INFRA-draft-1). 바뀐 것은 6절.
> 상태: **P3 CI 작성·시험 PR 7잡 실행 완료**(T277-11, 1-1절). 미구현 앱 명령은 경고로 보류하며 실제 앱 시험 통과와 구분한다. 배포 경로·클라우드 자원은 아직 계획이다.

## 1. 원격 저장소 — **결정됨(오너 12-13): GitHub 비공개 저장소**

- 저장소: https://github.com/tom783/sellerOrder · private · 개인 계정 소유 · 기본 브랜치 `main`. 로컬 main을 계약 커밋까지 그대로 push했고 원본 체크아웃의 `origin`이다(`PROJECT.md` `e9e40ac`).
- GitHub Actions CI는 [PR #2](https://github.com/tom783/sellerOrder/pull/2)로 작성·시험했다(1-1절). 보호 규칙·배포 설정은 변경하지 않았다. `github.ci_failed` 실패 알림(R7)과 앱 build-info(R8)는 별도 후속이다.
- 유료 추가 분·플랜 변경은 여전히 **오너 승인 대상**이다.
- 저장소 생성 때 확인하기로 한 것(확인 2026-12-13, `gh api`와 GitHub 공식 문서):

| 항목 | 확인 결과 | 출처 |
|---|---|---|
| Actions 사용 | 켜져 있음(허용 액션: 전체). 자체 러너·environment 0개 | `gh api repos/tom783/sellerOrder/actions/permissions` |
| 포함 러너 분량(Free) | 분이 아니라 **월 $12 상당 사용량**, 캐시 저장소당 10GB, 아티팩트 500MB. 표준 Linux x64 2코어 $0.006/분(≈2,000분), **Linux arm64 2코어 $0.005/분(≈2,400분)**, macOS $0.062/분 | [Actions 요금](https://docs.github.com/en/billing/concepts/product-billing/github-actions) |
| 호스팅 ARM Linux 러너 | **실행 확인**: private 표준 2코어 `ubuntu-24.04-arm`. 포함 사용량에서 차감하며 무제한 무료는 아님 | [호스팅 러너](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), [ARM64 build 잡](https://github.com/tom783/sellerOrder/actions/runs/49114367603/job/151081294941) |
| 계정 플랜 | API `plan` 값이 비어 있어 직접 확인 못 함. 브랜치 보호 403 응답으로 **Free**로 판단 | [미확인 — 오너 결제 화면] |
| 브랜치 보호·rulesets | **안 됨**: "Upgrade to GitHub Pro or make this repository public" (HTTP 403) | `gh api repos/.../branches/main/protection`, `.../rulesets` |
| 배포 환경의 필수 검토자 | Free·Pro·Team의 private 저장소에서는 **안 됨**(Enterprise만) | [배포 환경](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) |

- 비용 실측·월 추정은 1-1절에 둔다. 포함분 초과 시 경로 필터·빈도를 줄이거나 추가 결제를 오너에게 요청한다. 결제·플랜 변경은 하지 않는다. 사용량 예산 한도를 $0으로 두면 초과 시 실행이 멈춘다[설정 여부 미확인]. INFRA 10절도 GitHub 비용을 "별도 미산정"으로 둔다. macOS는 4절처럼 태그·수동 실행에만 쓴다.
- **플랜 제약이 바꾸는 것:** Free private에서는 (1) `main` 브랜치 보호(필수 검사·승인 1)를 걸 수 없고 (2) `production`·`release-mac` 환경의 오너 필수 검토를 걸 수 없다. 오너는 **A안(Free 유지 + 대체 관문)**을 골랐다(12-13). 내용은 4절 끝 "승인 관문"·4-1절.

### 1-1. T277-11 시험 PR 실측·월 사용량 (2026-12-13)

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

기본 가정은 **월 코드 PR 50건 × PR당 1회 실행 + main push 50회**다. main 7잡은 같은 단가를 적용하며, 별도 main ARM64 이미지 잡은 Dockerfile이 없어 실측 대신 **잡 상한 10분/회($0.050)**를 예약한다. 따라서 PR당 7분, main당 17분이다. 추가 push·재실행은 별도로 더하고 문서 전용 생략에 따른 절감은 반영하지 않았다.

| 월 시나리오 | PR CI 분 | main 7잡 분 | main ARM64 예약 분 | 월 합계 분 | 월 차감 추정 | Free 월 $12 대비 |
|---|---:|---:|---:|---:|---:|---:|
| PR 20회 + main 20회 | 140 | 140 | 200 | 480 | $2.64 | 22% |
| **PR 50회 + main 50회(가정)** | **350** | **350** | **500** | **1,200** | **$6.60** | **55%** |
| PR 100회 + main 100회 | 700 | 700 | 1,000 | 2,400 | $13.20 | 110% — 현재 예산 밖 |

Free는 월 고정 분 수 대신 **공유 compute $12**를 포함한다([공식 과금](https://docs.github.com/en/billing/concepts/product-billing/github-actions)). x64만 쓰면 약 2,000분, ARM64만 쓰면 약 2,400분이며 다른 저장소·샌드박스 사용량과 공유한다. 계정 `plan`은 비어 있고 사용량 API는 `user` scope 부족으로 404라 **계정 잔여 포함분은 미확인**이다. 권한·예산·결제 설정은 바꾸지 않았다. 표는 이 저장소 추정이며 청구액 0을 보장하지 않는다. 아티팩트를 저장하지 않고 pnpm 캐시는 기본 10GB 범위만 사용한다.

**검증 범위:** PG 17 컨테이너 기동·버전 조회, 기존 lint/typecheck/unit(5개)/build, OpenAPI 문법·참조, 기획 원장 대조와 Caddy 문법·HTTP·WebSocket 라우팅은 실행했다. `ci:integration`·`ci:contract`·`ci:image-smoke`·`ci:e2e-smoke`, 서버 Dockerfile·이미지 `web/worker/migrate`·DB 마이그레이션·health SHA/시각은 미구현이라 해당 시험은 경고로 보류했다. **7잡 녹색은 미구현 앱 시험 통과가 아니다.** 앱 명령 추가 후 다시 실측한다. 목록·Caddy 경로는 [구축 기록](CI_T277_11.md)에 있다.

**ARM 실행:** 위 [build 잡](https://github.com/tom783/sellerOrder/actions/runs/49114367603/job/151081294941)에서 `aarch64` 확인·web/local 빌드를 실제 실행했다. main 전용 `image-arm64.yml`은 PR에만 있어 수동 실행이 HTTP 404(`workflow not found on the default branch`)로 거절됐다. main 직접 push·병합은 하지 않았다. 서버 Dockerfile도 없어 실제 서버 이미지 빌드 자체는 후속이다.

## 2. 대상 구조 — apps/worker 결정 반영

TECH_SPEC 5-3 결정 3·TECH_REVIEW X-5(개발 총괄 결정): **`apps/worker`는 별도 앱**, 서버는 **이미지 하나·실행 명령 둘(`web`/`worker`)**로 같이 배포한다.

| 단위 | 내용 | CI·배포에서의 뜻 |
|---|---|---|
| `apps/web` | Next.js: 판매자 화면·공급사 포털·대표 HTTP API(`/v1/*` 중 아래 둘 빼고) | 서버 이미지의 `web` 명령. 비밀·IMDS 접근 없음, DB는 호스트가 주입한 제한 자격만 |
| `apps/worker` | Node 상주: 스케줄러(10초 tick)·작업자·실행기 창구(`/v1/runner/*` HTTPS·WSS)·웹훅(`/v1/webhooks/*`) | 같은 이미지의 `worker` 명령. KMS·Secrets Manager(토스 키, 카카오 어드민·앱 키)·IMDS는 worker만(INFRA draft-4 4절). 토스 호출은 worker→EIP 출구만 |
| `apps/local` | Electron 껍데기 + Playwright 엔진(Mac) | 서버 이미지와 따로 버전·서명·배포(4절). PR에선 TypeScript 빌드만 |
| `packages/*` | Job 계약·정규화·스키마 | web·worker·local이 같이 쓴다. 바뀌면 세 앱 모두 검사 |
| 앞단 | Caddy(TLS) 하나: `/v1/runner/*`·`/v1/webhooks/*` → worker, 나머지 → web | Caddy 설정은 저장소에 두고 CI에서 문법 검사·라우팅 시험(3절) |
| DB | RDS PostgreSQL **17**, 작업 큐도 PG(`SKIP LOCKED`), Redis 없음 | CI 통합 시험의 서비스 컨테이너도 PG 17 |

이미지 하나로 두는 이유: web·worker가 같은 커밋·같은 `packages/*`(Job 계약) 버전을 쓰게 되어 배포 단위와 계약 버전이 하나로 맞는다. 단일 호스트이므로 1단계는 **web 교체 때 짧은 중단을 허용하고 무중단을 약속하지 않는다**(INFRA 2-2, TECH_SPEC 5-3).

- 이미지 구성 제안: 다단계 Dockerfile 하나 → 마지막 단계에 web(Next.js standalone 출력)과 worker 번들을 함께 넣고, 진입점은 `web`/`worker` 인자로 고른다. 이미지 안에 비밀·`.env`를 넣지 않는다(빌드 단계에서 비밀 검사).
- 이미지 라벨(build-info, R8): 커밋 SHA·빌드 시각·Job 계약 버전. web·worker 모두 health 응답에 같은 값을 내보내 배포 뒤 대조한다(4절).
- 일회성 마이그레이션도 같은 이미지의 세 번째 명령(`migrate`)으로 돌린다[제안 — 명령 이름·구현은 개발 총괄/DB 설계].

## 3. PR CI — **벽시계 15분 상한**

목표: p95 12분 이내, 워크플로 전체 15분에서 강제 종료(`timeout-minutes`). 15분을 넘는 일은 PR CI에 두지 않는다.

| 잡(병렬) | 내용 | 잡 상한 | 비고 |
|---|---|---:|---|
| `setup` | pnpm 저장소 캐시 복원, `pnpm install --frozen-lockfile`, 변경 범위 계산(turbo `--filter=...[origin/main]` 또는 동등) | 4분 | 캐시 키: lockfile 해시. Node 버전은 `.nvmrc`/`packageManager` 고정(착수 시점 활성 LTS, TECH_SPEC 5-3) |
| `static` | lint·typecheck(영향 패키지만, 캐시) · 비밀 검사 · 의존성 취약점 high 이상 · Dockerfile lint | 6분 | |
| `unit` | 단위 테스트(vitest 등), 필요 시 2샤드 | 8분 | 시각 경계(KST 07:59:59/08:00/21:59:59/22:00, 자정 넘는 창, 600회 경계)·T−60 창 밖/T 창 안 점검 한 번·`confirmation_until` 경계는 고정 시계로(INFRA draft-4 11-2). 시작=끝 업무 시간은 저장 거부(422) 시험(C-01) |
| `integration` | **PG 17.12** 서비스 컨테이너로 마이그레이션 적용 → DB 검사 3단계(`db:verify`는 네트워크 없는 socket 전용 PG 17.12 격리 컨테이너, `db:schema:check`·`db:types:check`는 서비스 DB; T277-25) → 큐 선점(`SKIP LOCKED`)·예약 발생분 유일키·임대 만료·중복 tick 1회 등록 시험. worker 루프를 짧은 tick으로 띄워 시험 | 10분 | 합성 데이터만. 토스·카카오·발송 업체는 모의 서버. **GitHub 러너에서 실호출 없음**(INFRA 11-3) |
| `contract` | Job 계약 스키마 호환(구버전 실행기 페이로드 수용), OpenAPI(`docs/contracts/openapi.yaml`) 검사, `docs/planning` 원장 일관성 검사 | 4분 | `sync_spec.py`에 검사 전용 모드(쓰지 않고 차이만 실패)가 없으면 개발 총괄에 추가 요청 |
| `build` | 서버 이미지 **한 개** 빌드(push 없음) → 같은 이미지로 `web`·`worker` 두 명령을 각각 기동해 health 확인 → Caddy 설정 `caddy validate`와 라우팅 시험(`/v1/runner/*`·`/v1/webhooks/*`는 worker, 나머지는 web, WSS 업그레이드 전달) · `apps/local` TypeScript 빌드(패키징 없음) | 10분 | 아래 ARM 메모 |
| `e2e-smoke` | 웹 핵심 흐름 Playwright 스모크(Chromium만), 2샤드 | 10분 | 전체 E2E·브라우저 행렬은 main 야간/수동 |

- 경로별 실행: `apps/worker/**`·`packages/**` 변경은 `integration`·`contract`·`build`를 반드시 돌린다. `apps/local/**`만 바뀌면 서버 이미지 빌드·`e2e-smoke`를 건너뛰고 local 빌드·`contract`(Job 계약 호환)만 돈다. 문서만 바뀐 PR(`docs/**`, `design/**`, `wiki/**`)은 `contract`의 문서 검사만 돈다.
- 같은 브랜치의 이전 실행은 `concurrency: cancel-in-progress`로 끊는다.
- 액션은 커밋 SHA로 고정, `permissions:` 최소(기본 `contents: read`). **PR CI는 어떤 비밀도 쓰지 않는다**(포크·외부 기여 대비 포함).
- **web·worker 경계 시험의 자리:** "worker만 IMDS·복호화, web은 차단"(INFRA 2-2·11-1)은 실제 EC2 호스트 설정에서만 의미가 있어 **staging 배포 뒤 음성 시험**으로 둔다(4절). PR CI에서는 코드 수준 검사만 한다 — web 코드가 AWS SDK의 KMS·Secrets Manager 클라이언트를 import하지 않는지 lint 규칙으로 막는다[제안].
- **ARM64 빌드:** 운영은 `t4g`(ARM64). QEMU 에뮬레이션 빌드는 Next.js 빌드가 몇 배 느려 15분을 넘길 위험이 크다. GitHub 호스팅 ARM Linux 러너를 private repo 플랜에서 쓸 수 있으면 그것으로 네이티브 빌드, 아니면 PR에선 amd64로 빌드 검증만 하고 ARM64 이미지는 main에서만 만든다[러너 가용성 미확인 — 저장소 생성 때 확인]. 둘 다 어려우면 INFRA 2-1의 `t3a.medium`(amd64, 월 약 +$3.80) 대안으로 간다(INFRA KG-06).
- 15분 초과가 3회 연속이면 가장 느린 잡을 샤딩/캐시/야간 이동 중 하나로 고친다. 상한을 늘리지 않는다.

## 4. main 이후·배포 경로

| 단계 | 트리거 | 내용 | 승인 |
|---|---|---|---|
| main CI | main push | PR CI 전체 + ARM64 서버 이미지 **한 개** 빌드, 라벨(커밋 SHA·빌드 시각·Job 계약 버전 = build-info), SBOM | — |
| 이미지 게시 | main CI 녹색 | ECR(서울)에 SHA 태그로 push, 태그 불변 설정 | GitHub OIDC → 게시 전용 IAM 역할(장기 AWS 키 없음) |
| staging 배포 | 이미지 게시 후 자동(또는 수동) | SSM Run Command로 아래 **배포 순서** 실행 | staging은 DevOps 판단. SSH 미사용 |
| staging 음성 시험 | staging 배포 뒤 | web 컨테이너에서 IMDS·KMS·Secrets Manager 접근 실패, worker는 성공 / web→worker 내부 호출의 인증·목적 검사 / 토스 테스트 앱 GET·미등록 경로 실패·**배포 뒤 출구 IP 유지**·토큰 재사용(INFRA 8·11-1·11-3) | 실호출은 staging EIP를 가진 worker에서만 |
| production 배포 | 수동(`workflow_dispatch`, 이미지 SHA 지정) | staging과 같은 이미지·같은 순서, 직전 이미지 SHA 기록 | **배포마다 오너 승인** — 관문 방식은 아래 "승인 관문"(Free private에선 Environment 필수 검토자 불가) |
| 되돌리기 | 수동 | 직전 SHA 이미지로 같은 순서(web·worker 함께). DB는 되돌리기 메모가 있는 변경만 | 오너 승인 |
| Mac 실행기 | 오너 단계: `apps/local` 로컬 빌드·**ad-hoc 서명**(무료, DEC-026). 외부 시범 4주 전부터: 태그 → macOS 러너에서 Developer ID 서명·공증·staple → **DMG(첫 설치)+ZIP(자동 업데이트)** → 독립 S3 배포 버킷(S3 기본 HTTPS 주소) | 서명 인증서·공증 API 키는 오너 검토 관문 뒤에만(아래 "승인 관문": Free private에선 `release-mac` 필수 검토자 불가). 절차 서명 KMS `kms:Sign`은 **릴리스 OIDC 역할에만**(서버 배포·게시 역할과 분리, INFRA 4절) | Apple 등록·결제는 오너 |
| Mac 되돌리기 | 수동 | downgrade 금지: 이전 코드를 **더 높은 새 버전**으로 재빌드·서명·공증해 재배포(INFRA 7절) | 오너 승인 |
| 야간 | 매일 1회 | 전체 E2E, 의존성 취약점, (P4부터) 복구 리허설 일부 | — |

**서버 배포 순서(staging·production 같음, INFRA 2-2):**

1. 새 이미지 pull(SHA 지정), 이미지 라벨의 SHA·Job 계약 버전 확인.
2. worker에 신규 Job 선점 중지 → 진행 Job drain(진행 중 쓰기는 확인 조회까지, 상한 `confirmation_until = not_after + 5분`, INFRA draft-4 6-3). 상한을 넘긴 미확인 쓰기는 결과확인필요 + 해당 계정 새 쓰기 중지로 남기고 **자동 재쓰기·재할당·재개 없이** 교체를 진행한다. 배포 공지의 최대 대기 = 진행 Job 중 가장 늦은 `confirmation_until`.
3. 같은 이미지의 일회성 `migrate` 컨테이너로 DB 설계가 넘긴 순서대로 마이그레이션.
4. worker 교체 → web 교체(이때 짧은 중단 허용). Caddy는 재시작하지 않고, 설정이 바뀐 경우만 `stream_close_delay`를 둔 reload로 실행기 재연결을 분산한다(INFRA 6-3).
5. health 확인: web·worker가 **같은 SHA·같은 Job 계약 버전**을 내보내는지 대조(R8 build-info). 다르면 실패로 보고 직전 SHA로 되돌리기 판단.
6. EIP는 재배포 때 해제하지 않는다(INFRA 8절).

- main CI 실패는 Orca `github.ci_failed` 자동화로 DevOps가 받는다(R7). 브랜치 보호(필수 검사: static·unit·integration·contract·build, 승인 1)는 Free private에서 걸 수 없어(403) 아래 "승인 관문"의 오너 선택을 따른다(R8).
- 비밀 주입: worker는 런타임 역할로 Secrets Manager·KMS를 읽는다. web의 제한 DB 자격만 호스트 bootstrap이 메모리/tmpfs로 주입한다(INFRA 2-2·4절). GitHub에는 AWS 장기 키를 두지 않고 OIDC 역할 ARN만 변수로 둔다. 역할은 셋으로 나눈다: 이미지 게시(ECR push), 배포(SSM Run Command), Mac 릴리스(배포 버킷 쓰기·절차 KMS Sign).
- 환경 분리: staging은 축소(EC2 `t4g.small`+RDS `db.t4g.micro`)·별도 자격/버킷/DB/**별도 EIP**, 실데이터 복사 금지(INFRA 2-2·8절). staging 비용은 운영과 따로 승인(INFRA 10절).
- OS 패치·재부팅도 같은 drain 순서로 SSM Patch Manager 유지보수 창에서 한다(INFRA 2-2). 창은 미정(KG-09).

**승인 관문 — Free private 플랜 제약(1절)에 따른 안 — 결정됨(오너 12-13): A안.** B·C는 기록으로 남기며, 다시 정할 때는 4-1절 끝 "다시 정하는 때"를 따른다.

| 안 | `main` 필수 검사 | production·release-mac 오너 승인 | 비용 |
|---|---|---|---|
| **A. Free 유지 + 대체 관문(오너 선택, 1단계)** | 강제 못 함. 개발 총괄이 main 통합 전 PR 체크 녹색을 확인하는 규칙(dev-rules)으로 대신하고, main CI 실패는 R7 알림으로 잡는다 | production 배포는 `workflow_dispatch`이되 **DevOps가 오너 승인을 받은 뒤에만 실행**(Orca 질문 카드). 배포 OIDC 역할의 신뢰 조건을 저장소 + `refs/heads/main` + 해당 워크플로 파일로 묶는다(4-1절. 실제 `sub` 형식은 저장소 ID가 들어간 불변 형식). Mac 서명·공증은 외부 시범 전까지 CI에 비밀을 두지 않고, 그때 오너 Mac 로컬 서명 또는 B/C를 다시 정한다 | 0 |
| B. GitHub Pro(개인) | 브랜치 보호로 강제 | 필수 검토자는 여전히 **안 됨**(Enterprise만) — A의 대체 관문 유지 | 새 유료[요금 결제 화면에서 확인], **오너 승인** |
| C. 저장소 공개 | 강제 가능 | 환경 필수 검토자 가능 | 0이지만 코드·계약 문서 공개 — 추천하지 않음 |

GitHub에서 쓰기 권한자는 오너 계정 하나이고 봇도 오너 자격으로 움직이므로, A에서 "누가 dispatch하나"의 통제는 GitHub이 아니라 봇 규칙(오너 승인 없이 프로덕션 배포 안 함)에 기댄다. 이 한계를 문서에 남긴다.

### 4-1. A안 적용 — 대체 규칙과 배포 OIDC 신뢰 조건 (T277-12)

**대체 규칙(GitHub이 강제하지 않는 것을 봇 규칙으로):**

| # | 규칙 | 지키는 쪽 | 잡는 장치 |
|---|---|---|---|
| G1 | `main`에는 PR로만 들어간다. 직접 push·강제 push 금지 | 모든 봇 | main CI 실패 알림(R7), 개발 총괄 통합 기록 |
| G2 | 합치기 전 그 PR head SHA의 CI 7잡(setup·static·unit·integration·contract·build·e2e-smoke)이 **녹색**이고 run의 `headSha` = PR head임을 확인한다. 노랑(진행 중)·건너뜀만 있는 잡은 녹색으로 치지 않는다 | 개발 총괄(통합), DevOps(자기 CI·인프라 PR, work-protocol 2-3) | 병합 기록에 run 링크 |
| G3 | main CI가 빨강이면 다음 병합을 멈추고 DevOps가 원인을 받는다 | 개발 총괄·DevOps | R7 `github.ci_failed` 자동화 |
| G4 | production 배포·되돌리기는 **배포마다** 오너가 Orca 질문 카드에서 이미지 SHA를 보고 승인한 뒤에만 DevOps가 `gh workflow run deploy-production.yml --ref main -f image_sha=<SHA> -f approval=<승인 항목 링크>`로 실행한다. 다른 봇은 production 워크플로를 실행하지 않는다 | DevOps | run 이름에 승인 링크, 아래 OIDC 조건, CloudTrail |
| G5 | 배포 워크플로 파일(`deploy-*.yml`)과 OIDC 신뢰 정책을 바꾸는 PR은 DevOps가 쓰고 개발 총괄이 사전 검토(등급 2)한 뒤 합친다. 신뢰 조건을 넓히는 변경(와일드카드, 다른 ref·워크플로 허용)은 오너 승인(등급 3) | DevOps·개발 총괄 | PR 기록 |
| G6 | Mac 서명 인증서·공증 키는 외부 시범 전까지 GitHub 어디에도 두지 않는다 | DevOps | 저장소 secrets 목록 점검 |

dev-rules에 G1~G3을 옮겨 적는 일은 개발 총괄 몫이다.

**배포 OIDC 신뢰 조건 설계** (AWS 자원 생성 전 설계. 만드는 것은 P5에서 오너 승인 뒤):

- 저장소의 OIDC `sub`는 지금 **불변 형식**이다: `gh api repos/tom783/sellerOrder/actions/oidc/customization/sub` → `use_immutable_subject: true`, 접두 `repo:tom783@22879869/sellerOrder@1494854130`(계정·저장소 ID 포함, 2026-12-13 확인). 그래서 이름만 쓴 `repo:tom783/sellerOrder:...`는 맞지 않는다. 이름이 바뀌거나 같은 이름으로 다시 만든 저장소는 ID가 달라 통과하지 못한다.
- 워크플로 파일까지 묶으려고 저장소 `sub` 구성에 `job_workflow_ref`를 넣는다: `PUT repos/tom783/sellerOrder/actions/oidc/customization/sub` `{"use_default":false,"include_claim_keys":["repo","context","job_workflow_ref"]}`. 이 설정 변경은 역할을 만들 때 함께 한다(지금은 바꾸지 않았다). 그 뒤 실제 `sub` 문자열은 staging 시험 run에서 토큰의 `sub` 값만 출력해 확인하고(토큰 자체는 남기지 않음) 정책에 그대로 넣는다. 아래 예시의 정확한 모양은 [미확인 — 시험 run으로 확정].
- production·staging 배포 잡에는 GitHub `environment:`를 쓰지 않는다. 쓰면 `context`가 `environment:<이름>`으로 바뀌어 `ref` 조건이 빠진다(Free private에선 필수 검토자도 없으므로 얻는 것이 없다).

| 역할 | 허용 `sub`(StringEquals, 와일드카드 없음) | 권한 | 쓰는 워크플로 |
|---|---|---|---|
| 이미지 게시 | `<접두>:ref:refs/heads/main:job_workflow_ref:tom783/sellerOrder/.github/workflows/image-arm64.yml@refs/heads/main` | ECR 저장소 하나에 push(태그 불변) | `image-arm64.yml`(main push 뒤) |
| staging 배포 | `…:job_workflow_ref:…/deploy-staging.yml@refs/heads/main` | staging 태그 인스턴스에 지정 SSM 문서만 `ssm:SendCommand` | `deploy-staging.yml` |
| production 배포 | `…:job_workflow_ref:…/deploy-production.yml@refs/heads/main` | production 태그 인스턴스에 지정 SSM 문서만 `ssm:SendCommand`, ECR 읽기 | `deploy-production.yml`(`workflow_dispatch`만) |
| Mac 릴리스 | 외부 시범 때 정함(G6) | 배포 버킷 쓰기·절차 KMS `kms:Sign` | 미작성 |

모든 역할 공통: `token.actions.githubusercontent.com:aud` = `sts.amazonaws.com`, 세션 최대 1시간, 장기 AWS 키 없음, 역할 ARN만 저장소 변수로. production 워크플로는 첫 줄에서 `github.ref == 'refs/heads/main'`이고 입력 `image_sha`가 ECR에 있는 태그이며 `approval` 입력이 비어 있지 않을 때만 진행한다(이중 확인. 실제 막는 것은 IAM 조건).

예시(production, 정책 문서의 Condition만):

```json
{"StringEquals": {
  "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
  "token.actions.githubusercontent.com:sub": "repo:tom783@22879869/sellerOrder@1494854130:ref:refs/heads/main:job_workflow_ref:tom783/sellerOrder/.github/workflows/deploy-production.yml@refs/heads/main"
}}
```

**이 설계가 막는 것과 못 막는 것:** 다른 브랜치·PR·포크·다른 워크플로 파일에서는 production 역할을 받을 수 없다. 그러나 오너 계정 자격으로 움직이는 누구든 main의 `deploy-production.yml`을 dispatch하면 역할을 받는다. 이 마지막 단계의 통제는 G4(봇 규칙)와 사후 기록(run 이름의 승인 링크·CloudTrail)뿐이다.

**검증(역할을 만들 때 P5, 오너 승인 뒤):** 같은 역할을 (1) main의 배포 워크플로 → 성공, (2) 다른 브랜치에서 같은 파일 dispatch → `AssumeRoleWithWebIdentity` 거부, (3) main의 다른 워크플로에서 시도 → 거부. 세 결과를 이 절에 링크로 남긴다.

**다시 정하는 때:** 외부 시범 4주 전(Mac 서명 비밀이 CI에 필요해질 때), 쓰기 권한자가 오너 말고 생길 때, 또는 G1~G4 위반이 한 번이라도 생길 때 B·C를 오너에게 다시 묻는다.

## 5. 아직 정해지지 않은 것

| 항목 | 누가 | 막는 것 | draft-1 대비 |
|---|---|---|---|
| ~~GitHub 원격 생성·소유 계정~~ | — | — | **결정됨**(오너 12-13): tom783/sellerOrder private, 1절 |
| ~~브랜치 보호·배포 승인 관문의 플랜~~ | — | — | **결정됨**(오너 12-13): A안, 4-1절 대체 규칙·OIDC 조건 |
| ~~apps/worker 별도 앱 여부~~ | — | — | **해소**: 별도 앱·이미지 하나 명령 둘(TECH_SPEC 5-3, X-5) |
| 실제 도메인 | 오너(KG-09) | staging TLS·WSS 검증 | 그대로 |
| ~~진행 중 쓰기 drain 상한~~ | — | — | **문서 결정 해소**(INFRA draft-4 KG-05, C-11): `confirmation_until = not_after + 5분`. 실측 적합성만 P3/P4 |
| ~~ARM 러너 가용성~~ | — | — | **해소**: private `ubuntu-24.04-arm` 실제 PR build 성공(1-1절). 서버 이미지는 Dockerfile 후속 |
| 마이그레이션·실행 명령 이름(`web`/`worker`/`migrate`)과 health 응답의 build-info 필드 | 개발 총괄(앱 코드) | 배포 순서 1·3·5단계 자동화 | **새로 추가** |
| Caddy 설정 파일 위치·주인 | 개발 총괄(저장소 구조)·DevOps(내용) | `build` 잡의 라우팅 시험 | **새로 추가** |
| ~~INFRA 2·6절에 라우팅(X-5) 반영~~ | — | — | **해소**: INFRA draft-4 2-2·6-3절, TECH_SPEC 1-8과 같음 |
| 운영 유지보수 창 | 오너(KG-09) | OS 패치 일정 | **새로 추가** |
| Mac 업데이트 라이브러리·패키지 형식 고정 | TECH_SPEC·DevOps(KG-07) | 외부 시범 릴리스 워크플로 | **새로 추가** |

## 6. 바뀐 것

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

이 판은 계획 문서 변경이며 CI 실행·보호 규칙 적용·배포 성공 증거가 아니다.
