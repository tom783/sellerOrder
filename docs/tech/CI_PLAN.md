# sellerOrder CI·배포 계획 (P2 초안)

> 판: CI-PLAN-draft-1 · 작성: DevOps · T277-06 · 확인일: 2026-12-13 KST
> 기준: `docs/contracts/INFRA.md` INFRA-draft-1(기획 `a3f702f`, planning r7), TECH_SPEC 초안(t277-01 작업 공간, 커밋 전)
> 상태: **계획이며 실행 결과가 아니다.** 저장소 생성·워크플로 작성·클라우드 자원 생성은 하지 않았다. 숫자는 실측 전 목표다.

## 1. 원격 저장소 필요 여부 — **필요(오너 결정 필요)**

지금 저장소는 로컬 전용이다(`PROJECT.md` 원격: 없음). GitHub Actions CI, PR 검수, `github.ci_failed` 실패 알림(검증 규칙 R7), 브랜치 보호(R8), 이미지 빌드 출처(R8 build-info)는 모두 GitHub 원격이 있어야 돈다.

| 안 | 내용 | 판정 |
|---|---|---|
| **A. GitHub 비공개 저장소(추천)** | 오너 계정(또는 오너 조직) 아래 private repo, `main` 보호, Actions 사용 | CI·알림·검수 규칙이 그대로 맞는다. 코드 외부 게시이므로 **생성·첫 push 전 오너 승인** |
| B. 원격 없이 로컬 CI(사전 커밋 훅·로컬 스크립트) | 검사만 로컬에서 | 실패 알림·보호 규칙·이미지 출처가 없어 P3 이후 운영 배포 경로가 서지 않는다. P2 문서 단계까지만 가능 |

- 원격 생성 시점: P3 착수 직전(개발 환경·CI 기반 작업의 선행 조건). 그 전까지는 로컬 `main`에 개발 총괄이 통합한다.
- push 전에 `.gitignore`·비밀 검사(gitleaks 등)를 한 번 돌리고, 지금 저장소에 비밀이 없음을 확인한 결과를 남긴다. `03_outputs/`의 추적되지 않은 산출물을 올릴지는 개발 총괄이 정한다.
- 비용: Free 플랜 private repo는 Linux 러너 월 2,000분 포함[공식 요금 생성 직전 재확인]. 3절 예산으로는 PR 한 번에 러너 약 15~20분이 들어 **월 PR·push 약 100회**가 한계다. 넘으면 (a) 경로 필터 강화 (b) 유료 플랜/추가 분 구매(새 유료 → 오너 승인) 중 고른다. macOS 러너는 분당 배수가 커서 4절처럼 수동·태그 실행에만 쓴다.

## 2. 대상 구조(TECH_SPEC·DEC-028 전제)

`apps/web`(Next.js) · `apps/worker`(Node 상주: 스케줄러·작업자·실행기 관문, 별도 앱 여부는 TECH_SPEC 제안 4 미결) · `apps/local`(Electron+Playwright, Mac) · `packages/*`(Job 계약·정규화·스키마) · pnpm 워크스페이스 · TypeScript 한 언어 · PostgreSQL.

서버 쪽은 **이미지 하나, 실행 명령 둘(web / worker)**을 권한다. apps/worker를 별도 앱으로 두더라도 같은 이미지에 넣으면 배포 단위·버전이 하나로 맞고 Job 계약 버전 불일치가 줄어든다.

## 3. PR CI — **벽시계 15분 상한**

목표: p95 12분 이내, 워크플로 전체 15분에서 강제 종료(`timeout-minutes`). 15분을 넘는 일은 PR CI에 두지 않는다.

| 잡(병렬) | 내용 | 잡 상한 | 비고 |
|---|---|---:|---|
| `setup` | pnpm 저장소 캐시 복원, `pnpm install --frozen-lockfile`, 변경 범위 계산(turbo `--filter=...[origin/main]` 또는 동등) | 4분 | 캐시 키: lockfile 해시. Node 버전은 `.nvmrc`/`packageManager` 고정 |
| `static` | lint·typecheck(변경 영향 패키지만, 캐시) · 비밀 검사 · 의존성 취약점 high 이상 | 6분 | |
| `unit` | 단위 테스트(vitest 등), 필요 시 2샤드 | 8분 | 시각 경계(KST 07:59:59/08:00/22:00·자정 넘김) 테스트는 고정 시계로 |
| `integration` | Postgres 서비스 컨테이너(운영과 같은 주 버전)로 마이그레이션 적용→큐 선점(`SKIP LOCKED`)·예약 유일키·임대 만료 테스트 | 10분 | 합성 데이터만. 토스는 모의 서버, 실호출 없음 |
| `contract` | Job 계약 스키마 호환(구버전 실행기 페이로드 수용), API 계약 검사, `docs/planning` 원장 일관성 검사 | 4분 | `sync_spec.py`에 검사 전용 모드(쓰지 않고 차이만 실패)가 없으면 개발 총괄에 추가 요청 |
| `build` | 서버 이미지 빌드(push 없음) · `apps/local` TypeScript 빌드(패키징 없음) | 10분 | 아래 ARM 메모 |
| `e2e-smoke` | 웹 핵심 흐름 Playwright 스모크(Chromium만), 2샤드 | 10분 | 전체 E2E·브라우저 행렬은 main 야간/수동 |

- 같은 브랜치의 이전 실행은 `concurrency: cancel-in-progress`로 끊는다.
- 문서만 바뀐 PR(`docs/**`, `design/**`, `wiki/**`)은 `contract`의 문서 검사만 돈다.
- 액션은 커밋 SHA로 고정, `permissions:` 최소(기본 `contents: read`). **PR CI는 어떤 비밀도 쓰지 않는다**(포크·외부 기여 대비 포함).
- **ARM64 빌드:** 운영은 `t4g`(ARM64). QEMU 에뮬레이션 빌드는 Next.js 빌드가 몇 배 느려 15분을 넘길 위험이 크다. GitHub 호스팅 ARM Linux 러너를 private repo 플랜에서 쓸 수 있으면 그것으로 네이티브 빌드, 아니면 PR에선 amd64로 빌드 검증만 하고 ARM64 이미지는 main에서만 만든다[러너 가용성 미확인 — 저장소 생성 때 확인]. 둘 다 어려우면 인프라 계약의 `t3a.medium`(amd64) 대안을 비용과 함께 재평가한다.
- 15분 초과가 3회 연속이면 가장 느린 잡을 샤딩/캐시/야간 이동 중 하나로 고친다. 상한을 늘리지 않는다.

## 4. main 이후·배포 경로

| 단계 | 트리거 | 내용 | 승인 |
|---|---|---|---|
| main CI | main push | PR CI 전체 + ARM64 이미지 빌드, 이미지에 커밋 SHA·빌드 시각 라벨(build-info), SBOM | — |
| 이미지 게시 | main CI 녹색 | ECR(서울)에 SHA 태그로 push, 태그 불변 설정 | GitHub OIDC → 게시 전용 IAM 역할(장기 AWS 키 없음) |
| staging 배포 | 이미지 게시 후 자동(또는 수동) | SSM Run Command로 EC2에서 pull → 마이그레이션(DB 설계가 넘긴 순서) → worker 선점 중지·drain → 교체 → health 확인 | staging은 DevOps 판단. SSH 미사용 |
| production 배포 | 수동(`workflow_dispatch`, 이미지 SHA 지정) | staging과 같은 이미지·같은 절차, 직전 이미지 SHA 기록 | GitHub Environment `production` 필수 검토자 = 오너. **배포마다 오너 승인** |
| 되돌리기 | 수동 | 직전 SHA로 같은 절차. DB는 되돌리기 메모가 있는 변경만 | 오너 승인 |
| Mac 실행기 | 오너 단계: 로컬 빌드만(DEC-026). 외부 시범 4주 전부터: 태그 → macOS 러너에서 서명·공증·staple → 배포 버킷 | 서명·공증 자격은 GitHub Environment `release-mac`(필수 검토자 오너)에만, 서버 배포 역할과 분리 | Apple 등록·결제는 오너 |
| 야간 | 매일 1회 | 전체 E2E, 의존성 취약점, (P4부터) 복구 리허설 일부 | — |

- main CI 실패는 Orca `github.ci_failed` 자동화로 DevOps가 받는다(R7). 브랜치 보호(필수 검사: static·unit·integration·contract·build, 승인 1)는 원격 생성 직후 제안한다(R8).
- 비밀 주입: 앱 비밀은 Secrets Manager에서 런타임에 읽는다(INFRA 4절). GitHub에는 AWS 장기 키를 두지 않고 OIDC 역할 ARN만 변수로 둔다.

## 5. 아직 정해지지 않은 것

| 항목 | 누가 | 막는 것 |
|---|---|---|
| GitHub 원격 생성·소유 계정 | 오너 | P3 CI 착수 |
| apps/worker 별도 앱 여부 | 개발 총괄(TECH_SPEC 제안 4) | 이미지·워크플로 구조(위 권고는 둘 다 수용) |
| 실제 도메인 | 오너 | staging TLS·WSS 검증 |
| 진행 중 쓰기 drain 상한(KG-05) | TECH_SPEC·기획 | 배포 절차 시간·다운타임 공지 |
| ARM 러너 가용성 | DevOps(저장소 생성 때) | ARM64 빌드 방식 |
