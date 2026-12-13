# sellerOrder CI·배포 계획 (P2 초안)

> 판: **CI-PLAN-draft-2** · 작성: DevOps · T277-10(TECH_REVIEW C-13) · 확인일: 2026-12-13 KST
> 기준: [INFRA](../contracts/INFRA.md) **INFRA-draft-3**(SHA256 `03a713a2…988c7`, 기획 `0e01ff7`) · [TECH_SPEC](TECH_SPEC.md) **0.2.0-p2**(5-3 결정 3, 1-8 라우팅, 11절 제안 4 결정됨) · [TECH_REVIEW](TECH_REVIEW.md) 2절 X-5·3절 C-13
> 이전 판: CI-PLAN-draft-1(T277-06, INFRA-draft-1/`a3f702f` 기준, SHA256 `d1767f81…69347`). 바뀐 것은 6절.
> 상태: **계획이며 실행 결과가 아니다.** 저장소 생성·워크플로 작성·클라우드 자원 생성은 하지 않았다. 숫자는 실측 전 목표다.

## 1. 원격 저장소 필요 여부 — **필요(오너 결정 필요)**

지금 저장소는 로컬 전용이다(`PROJECT.md` 원격: 없음). GitHub Actions CI, PR 검수, `github.ci_failed` 실패 알림(검증 규칙 R7), 브랜치 보호(R8), 이미지 빌드 출처(R8 build-info)는 모두 GitHub 원격이 있어야 돈다. INFRA KG-09도 이 결정을 P3 CI의 선행 조건으로 둔다.

| 안 | 내용 | 판정 |
|---|---|---|
| **A. GitHub 비공개 저장소(추천)** | 오너 계정(또는 오너 조직) 아래 private repo, `main` 보호, Actions 사용 | CI·알림·검수 규칙이 그대로 맞는다. 코드 외부 게시이므로 **생성·첫 push 전 오너 승인** |
| B. 원격 없이 로컬 CI(사전 커밋 훅·로컬 스크립트) | 검사만 로컬에서 | 실패 알림·보호 규칙·이미지 출처가 없어 P3 이후 운영 배포 경로가 서지 않는다. P2 문서 단계까지만 가능 |

- 원격 생성 시점: P3 CI 착수 직전. 그 전까지는 로컬 `main`에 개발 총괄이 통합한다(코드 작성은 로컬 main으로 시작 가능, TECH_REVIEW 4-1).
- push 전에 `.gitignore`·비밀 검사(gitleaks 등)를 한 번 돌리고, 저장소에 비밀이 없음을 확인한 결과를 남긴다. `03_outputs/`의 추적되지 않은 산출물을 올릴지는 개발 총괄이 정한다.
- 비용: Free 플랜 private repo의 포함 러너 분량은 [공식 요금 생성 직전 재확인]. 3절 예산으로 PR 한 번에 러너 약 15~20분(7잡 합)이 들어, 포함 분량이 월 2,000분이면 **월 PR·push 약 100회**가 한계다. 넘으면 (a) 경로 필터 강화 (b) 유료 플랜/추가 분 구매(새 유료 → 오너 승인) 중 고른다. INFRA 10절도 GitHub 비용을 "별도 미산정"으로 두므로 고정 무료로 보고하지 않는다. macOS 러너는 분당 배수가 커서 4절처럼 태그·수동 실행에만 쓴다.

## 2. 대상 구조 — apps/worker 결정 반영

TECH_SPEC 5-3 결정 3·TECH_REVIEW X-5(개발 총괄 결정): **`apps/worker`는 별도 앱**, 서버는 **이미지 하나·실행 명령 둘(`web`/`worker`)**로 같이 배포한다.

| 단위 | 내용 | CI·배포에서의 뜻 |
|---|---|---|
| `apps/web` | Next.js: 판매자 화면·공급사 포털·대표 HTTP API(`/v1/*` 중 아래 둘 빼고) | 서버 이미지의 `web` 명령. 비밀·IMDS 접근 없음, DB는 호스트가 주입한 제한 자격만 |
| `apps/worker` | Node 상주: 스케줄러(10초 tick)·작업자·실행기 창구(`/v1/runner/*` HTTPS·WSS)·웹훅(`/v1/webhooks/*`) | 같은 이미지의 `worker` 명령. KMS·Secrets Manager·IMDS는 worker만. 토스 호출은 worker→EIP 출구만 |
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
| `unit` | 단위 테스트(vitest 등), 필요 시 2샤드 | 8분 | 시각 경계(KST 07:59:59/08:00/21:59:59/22:00, 자정 넘는 창, 600회 경계)는 고정 시계로(INFRA 11-2). 시작=끝 업무 시간은 저장 거부(422) 시험(TECH_REVIEW C-01) |
| `integration` | **PG 17** 서비스 컨테이너로 마이그레이션 적용 → 큐 선점(`SKIP LOCKED`)·예약 발생분 유일키·임대 만료·중복 tick 1회 등록 시험. worker 루프를 짧은 tick으로 띄워 시험 | 10분 | 합성 데이터만. 토스·카카오·발송 업체는 모의 서버. **GitHub 러너에서 실호출 없음**(INFRA 11-3) |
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
| production 배포 | 수동(`workflow_dispatch`, 이미지 SHA 지정) | staging과 같은 이미지·같은 순서, 직전 이미지 SHA 기록 | GitHub Environment `production` 필수 검토자 = 오너. **배포마다 오너 승인** |
| 되돌리기 | 수동 | 직전 SHA 이미지로 같은 순서(web·worker 함께). DB는 되돌리기 메모가 있는 변경만 | 오너 승인 |
| Mac 실행기 | 오너 단계: `apps/local` 로컬 빌드·**ad-hoc 서명**(무료, DEC-026). 외부 시범 4주 전부터: 태그 → macOS 러너에서 Developer ID 서명·공증·staple → **DMG(첫 설치)+ZIP(자동 업데이트)** → 독립 S3 배포 버킷(S3 기본 HTTPS 주소) | 서명 인증서·공증 API 키는 GitHub Environment `release-mac`(필수 검토자 오너)에만. 절차 서명 KMS `kms:Sign`은 **릴리스 OIDC 역할에만**(서버 배포·게시 역할과 분리, INFRA 4절) | Apple 등록·결제는 오너 |
| Mac 되돌리기 | 수동 | downgrade 금지: 이전 코드를 **더 높은 새 버전**으로 재빌드·서명·공증해 재배포(INFRA 7절) | 오너 승인 |
| 야간 | 매일 1회 | 전체 E2E, 의존성 취약점, (P4부터) 복구 리허설 일부 | — |

**서버 배포 순서(staging·production 같음, INFRA 2-2):**

1. 새 이미지 pull(SHA 지정), 이미지 라벨의 SHA·Job 계약 버전 확인.
2. worker에 신규 Job 선점 중지 → 진행 Job drain(진행 중 쓰기는 확인 조회까지). drain 상한은 미정(KG-05) — 상한을 넘으면 강제 종료·재할당하지 않고 배포를 멈추고 DevOps가 판단(중단·결과확인필요·계정 격리, INFRA 6-3).
3. 같은 이미지의 일회성 `migrate` 컨테이너로 DB 설계가 넘긴 순서대로 마이그레이션.
4. worker 교체 → web 교체(이때 짧은 중단 허용). Caddy는 재시작하지 않고, 설정이 바뀐 경우만 `stream_close_delay`를 둔 reload로 실행기 재연결을 분산한다(INFRA 6-3).
5. health 확인: web·worker가 **같은 SHA·같은 Job 계약 버전**을 내보내는지 대조(R8 build-info). 다르면 실패로 보고 직전 SHA로 되돌리기 판단.
6. EIP는 재배포 때 해제하지 않는다(INFRA 8절).

- main CI 실패는 Orca `github.ci_failed` 자동화로 DevOps가 받는다(R7). 브랜치 보호(필수 검사: static·unit·integration·contract·build, 승인 1)는 원격 생성 직후 제안한다(R8).
- 비밀 주입: worker는 런타임 역할로 Secrets Manager·KMS를 읽는다. web의 제한 DB 자격만 호스트 bootstrap이 메모리/tmpfs로 주입한다(INFRA 2-2·4절). GitHub에는 AWS 장기 키를 두지 않고 OIDC 역할 ARN만 변수로 둔다. 역할은 셋으로 나눈다: 이미지 게시(ECR push), 배포(SSM Run Command), Mac 릴리스(배포 버킷 쓰기·절차 KMS Sign).
- 환경 분리: staging은 축소(EC2 `t4g.small`+RDS `db.t4g.micro`)·별도 자격/버킷/DB/**별도 EIP**, 실데이터 복사 금지(INFRA 2-2·8절). staging 비용은 운영과 따로 승인(INFRA 10절).
- OS 패치·재부팅도 같은 drain 순서로 SSM Patch Manager 유지보수 창에서 한다(INFRA 2-2). 창은 미정(KG-09).

## 5. 아직 정해지지 않은 것

| 항목 | 누가 | 막는 것 | draft-1 대비 |
|---|---|---|---|
| GitHub 원격 생성·소유 계정 | 오너(INFRA KG-09) | P3 CI 착수 | 그대로 |
| ~~apps/worker 별도 앱 여부~~ | — | — | **해소**: 별도 앱·이미지 하나 명령 둘(TECH_SPEC 5-3, X-5) |
| 실제 도메인 | 오너(KG-09) | staging TLS·WSS 검증 | 그대로 |
| 진행 중 쓰기 drain 상한 | TECH_SPEC·기획(KG-05) | 배포 순서 2단계의 대기 시간·다운타임 공지. 상한 전까지 배포는 drain 완료를 기다리고 5분 자동 종료를 쓰지 않음 | 문구 보강(INFRA R24 질문3 답 반영) |
| ARM 러너 가용성 | DevOps(저장소 생성 때) | ARM64 빌드 방식·`t3a` 대안 여부 | 그대로 |
| 마이그레이션·실행 명령 이름(`web`/`worker`/`migrate`)과 health 응답의 build-info 필드 | 개발 총괄(앱 코드) | 배포 순서 1·3·5단계 자동화 | **새로 추가** |
| Caddy 설정 파일 위치·주인 | 개발 총괄(저장소 구조)·DevOps(내용) | `build` 잡의 라우팅 시험 | **새로 추가** |
| INFRA 2·6절에 라우팅(X-5) 반영 | 인프라(TECH_REVIEW C-12) | 없음 — 이 판은 TECH_SPEC 1-8을 원본으로 썼다. INFRA 다음 판에서 문구가 다르면 다시 대조 | **새로 추가** |
| 운영 유지보수 창 | 오너(KG-09) | OS 패치 일정 | **새로 추가** |
| Mac 업데이트 라이브러리·패키지 형식 고정 | TECH_SPEC·DevOps(KG-07) | 외부 시범 릴리스 워크플로 | **새로 추가** |

## 6. 바뀐 것 (draft-1 → draft-2)

| 위치 | 바뀐 점 | 근거 |
|---|---|---|
| 머리 | 기준을 INFRA-draft-3·TECH_SPEC 0.2.0-p2로 | C-13 |
| 2절 | apps/worker 별도 앱 확정, 단위별 표, 라우팅·비밀 경계, build-info에 Job 계약 버전, `migrate` 명령 제안 | X-5, TECH_SPEC 1-8·5-3 |
| 3절 | PG 17 고정, `build` 잡에 두 명령 기동·Caddy 라우팅 시험, 경로별 실행(worker·local), web 비밀 import 금지 lint, 경계 음성 시험은 staging으로 | INFRA 2-2·11, TECH_SPEC 1-8 |
| 4절 | staging 음성 시험 단계, 배포 순서 6단계(drain 상한 초과 시 강제 종료 없음), web·worker 같은 SHA 대조, OIDC 역할 셋 분리, Mac ad-hoc→Developer ID·DMG+ZIP·downgrade 금지 | INFRA 2-2·4·6-3·7·8·11 |
| 5절 | apps/worker 해소, 새 미정 5건 | — |

이 판은 계획 문서 변경이며 CI 실행·보호 규칙 적용·배포 성공 증거가 아니다.
