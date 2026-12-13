# sellerOrder 1단계 인프라 계약

> 판: **INFRA-draft-5** · 작성: 인프라 · 원장 **T277-20** · 상위 개발 #277 / 인프라 #291 · 확인일: **2026-12-13 KST**
> 상태: **GCP 재설계 초안, 계약 수렴·구축 가능성 검토 대기**. 문서/가격 조사이며 자원 생성·결제·클라우드 API 변경·IAM/비밀 변경·배포·복구 시험은 0건이다. 기존 AWS 판의 조건부 검토를 GCP 승인으로 승계하지 않는다.
> 오너 결정(2026-12-13, T277-20 입력): **Google Cloud, 1단계 클라우드 월 세금 포함 100 USD 상한, 운영 전까지 로컬 기능 시험·오너 사용·고도화, 도메인은 배포 직전 확정**. 상한의 세금 포함은 인프라 항목296 질문e4542의 오너 답e4545로 확정됐다. VM·DB 방식·RTO/RPO는 제안이며 한국 청구지·실제 KRW 견적/환산은 배포 전 검증 조건이다.

## 1. 범위·입력 판·로컬 우선

작업 공간 `/Users/hellground/orca/workspaces/sellerOrder/T277-20-GCP-infra`, 작업 브랜치 `tom783/T277-20-GCP-infra`에서 작성한다. 원본 체크아웃은 수정하지 않는다. 착수 fetch 기준 `origin/main=fd17d3488fb35343fae0e5958083f46d9e7e3b20`에서 시작했고, [로컬 기간 기획 PR #7](https://github.com/tom783/sellerOrder/pull/7)·[공급사 정책 PR #10](https://github.com/tom783/sellerOrder/pull/10)·코디네이터 추가 지정 [DB draft.6 PR #9](https://github.com/tom783/sellerOrder/pull/9)을 인수해 **`4902eeed61c8445061ebdae7062591fdd267e719`**의 최신 승인 main 파일을 대조했다. 작업 브랜치만 fast-forward했다. 최초 범위 INFRA.md에 **개발 총괄 R34(2026-12-13)의 명시적 추가 범위인 인프라 결정행 `wiki/decisions.md`·원장 도구가 쓴 `wiki/log.md`**만 더하며, 다른 계약/구현은 수정하지 않고 12절 후속으로 넘긴다.

최초 제안 작성 베이스는 로컬 기동 기반 [PR #8](https://github.com/tom783/sellerOrder/pull/8)까지 승인된 **`5c2791b79fcf8ca7e863e591fc166c69293a743b`**다. 위 계약 입력은 이 커밋에서도 같은 판이며 [LOCAL](../LOCAL.md)의 기동 범위만 추가 대조했다. 현재 구현은 PG17·migrate→web/worker의 **health 골격**이며 업무 화면·스케줄러·Electron 기동·암호화/백업/파기 완성 증거가 아니다. 이 문서의 로컬 기능 사용은 진행 목표/단계 계약이며 구현 완료 보고가 아니다.

이번 검토 수정에서 PR 충돌을 해소하며 최신 승인 **`origin/main=ecbc6c8d327cec19eaa265aa70261467ce3d73a2`**([DB 보안 PR12](https://github.com/tom783/sellerOrder/pull/12)·[CI 연결 PR11](https://github.com/tom783/sellerOrder/pull/11))을 작업 브랜치에 merge 인수했다. 다른 파일은 승인 main 그대로이며 직접 수정하지 않았다. **CI_PLAN은 같은 CI-PLAN-draft-4의 새 승인 파일 `4e551a0c642fae136b1a0a9576db35ec430dcc49`**로, 3절 integration의 **PG/pg_dump17.12 고정·db:verify/socket 격리·db:schema:check·db:types:check 연결**만 추가됐다. CI_PLAN4·4-1절 배포 전제/관문은 기존 입력과 같다. 원가·보존·구성 정책은 바꾸지 않고, GCP/amd64 수렴은 여전히 제안판 병합 뒤 T277-22다.

| 입력 | 읽은 범위·판 | 마지막 변경 커밋 |
|---|---|---|
| [INFRA 이전 판](https://github.com/tom783/sellerOrder/blob/da827fb/docs/contracts/INFRA.md) | draft-4 전체, 특히 8절의 토스 출구 조건 | `da827fb` |
| [TECH_SPEC](../tech/TECH_SPEC.md) | 0.2.0-p2, 5절의 프로세스·PG17·ARM·배포 전제 및 직접 참조되는 1-5·1-8·3-4 | `e56ab8e` |
| [CI_PLAN](../tech/CI_PLAN.md) | CI-PLAN-draft-4, 4·4-1절 및 CI 7잡/문서 경로·ARM 기록(1-1·3절). 이번 승인 main의 3절 PG/pg_dump17.12·DB 검사 연결 추가 인수, 4·4-1절 동일 | 최초 `11fbaca` → 최신 `4e551a0`(병합 `ecbc6c8`) |
| [DB](DB.md) | **0.1.0-draft.6**, 3.4~3.5·6·8~10절, 특히 §9·9.4·10.4의 유효 파기 기한/복구 차단. PR #4·개발 총괄 R31/R33 근거의 추가 지정판 | `39c1b2d`(병합 `4902eee`) |
| [API](API.md) | 0.1.0-draft.3, INFRA가 소비하는 실행기·비밀·파일·알림·기한 경계만 | `84f88f4` |
| [SERVICE_SPEC](../SERVICE_SPEC.md) / [planning](../planning/index.json) | r7-draft-2026-12-12, 0절 로컬 기간·**DEC-007 개정**·BR-009/011/016·DEC-035 및 연결된 보존 전이. 부록은 수정하지 않음 | `635a5e8` / `d92a47b`(DEC-035 도입 `6d9160d`) |
| [CORE_VALUE](../CORE_VALUE.md), [위키](../../wiki/index.md), [결정](../../wiki/decisions.md) | 상품 기준·위키 주인/현행 결정. 결정 페이지 주인 **서비스 기획 총괄** | 고정 main에서 읽음 |

입력 파일 SHA256: INFRA draft-4 `89e51d056fc21ce003b2cf0e1f43fd26d892a961c97c99d900bab29bae9bfc8d`, TECH_SPEC `99650245aed73da25618df6f3a335c707dc884e8726a9a41f54e9b4ae717a73f`, CI_PLAN 최초 입력 `a7ea59b82b2fa5a5b3a9498352f3a2ee5249c08058976756c77a3604f634f6b6`·최신 승인 입력 `df30d1bd5f922b6606d8a3abb51883e62582c40e9860f27bd947980e52259ed2`, DB draft.6 `3d47bace18f4c69c4d8b2abdde99afee6df921e1f9083ca67126135bf4cfaa68`, API `8df6965f258bb6773fded384c8d25986cdc875aab4a6b44036b38a84e5f153bd`. 문서 본문의 **확정**은 기획/오너 결정, **추천/제안**은 인프라 설계, **가정**은 원가 계산 입력, **실측**은 실제 시험만 뜻한다.

### 1-1. 지금과 배포 직전의 단계

| 단계 | 실행 위치·가능 범위 | 다음 단계 조건 |
|---|---|---|
| **현재: 로컬 시험·오너 사용·고도화** | 오너 Mac에 web·worker·PG17·로컬 파일/비밀 대체 구현, 실행기·설치된 Chrome. 같은 이미지/명령 계약을 시험한다. GCP 자원·예약 IP·도메인 생성 없음 | 합성 데이터로 기능·모의 연동을 먼저 확인. 실데이터 사용 때도 5절 보존/암호화·로컬 백업·삭제 적용. 잠자기/전원·공유기·인터넷 단절로 서버 예약과 외부 접근이 멈추므로 상시 서비스/SLA가 아님 |
| 로컬 외부 기능 | 최신 기획 0절은 오너가 기존 인증 키로 토스 실호출을 의도함을 명시한다. **현재 로컬 출구 IP의 등록·성공은 미확인**이며, GCP 예약 IP라고 부르지 않는다. 실제 관찰 IPv4·토스 등록 상태·키 권한 확인 후에만 허용 GET, 쓰기는 별도 오너 승인. CI/미리보기는 모의 서버만 | 구매자 주문서 공개 링크는 이 기간 열지 않음. 공급사 포털/회수 링크는 **같은 Wi-Fi 휴대폰·시험 데이터만**, 실제 공급사는 배포 뒤. **1단계 공급사 알림은 판매자가 누르는 카카오톡 공유만**(DEC-007 개정). 알림톡/SMS/메일·포털 OTP 문자는 배포 전 재판단. 임의 터널/공개 도메인·업체 가입으로 우회하지 않음 |
| **향후: 배포 준비** | DevOps가 이 판 구축 가능성 검토, 개발 총괄이 DB/API/TECH_SPEC/CI_PLAN을 수렴. 배포 직전 도메인/소유·DNS·TLS·원가·운영 담당/유지보수 창 확정 | 11절 성능·복구·보안·토스 IP/실호출 증거와 오너의 정확한 자원/비용/배포 승인. 문서 채택이 자원 생성 승인은 아님 |

### 1-2. 원가·용량 가정(실사용/처리량 보장 아님)

오너 1명→시범 수 명을 시작점으로 하되 이전 판 비교용 부하 **판매자 20명·웹 동시 50명·주문 2,000건/일(60,000/월)·상품/옵션 20,000개·실행기 20대**까지 P4 시험한다. 상품별 예약·토스 호출 빈도는 6절/API 계약이며 이 숫자를 보장하지 않는다. 자체 DB의 **행+인덱스 합계 10GiB 이하**, DB 디스크 30GiB(로컬 WAL/임시 여유 포함), 파일 20GiB, 기타 객체 10GiB, 인터넷 전송은 VM 10GiB+객체 직접 다운로드 20GiB/월로 제한해 산정한다. 5년 주문 기록의 누적량은 현재 미실측이므로 10GiB를 5년 보존 용량으로 해석하지 않는다.

DB 백업은 일별 독립 full 최대 10GiB×7=70GiB, WAL은 `archive_timeout=60s`에서 기본 16MiB 세그먼트를 분당 하나 채우지 않고 내보내도 **16MiB×60×24×7=157.5GiB**, 관리 여유 12.5GiB, 합계 **240GiB**를 비압축 상주 예산으로 잡는다. 압축 절감으로 상한을 맞추지 않는다. 분당 여러 세그먼트가 생기면 이 예산을 넘을 수 있다. 실제 WAL 생성량·7일 객체 합계·인덱스 증가를 측정해 배포 전에 다시 계산한다([PG17 WAL/PITR](https://www.postgresql.org/docs/17/continuous-archiving.html), 확인 2026-12-13).

## 2. GCP 구성 후보·구성도·네트워크

**조건부 추천 A: 서울 Compute Engine 1대에 앱+PostgreSQL17, 예약 외부 IPv4 1개, sellerOrder 전용 GCP 프로젝트.** 10절의 프로젝트별 상시 무료 로그/uptime 두 항목만 반영하고 한국 VAT10%를 포함한 총청구 모델은 **730h $94.68 / 744h $96.50**, 100달러 예비비는 각각 **$5.32 / $3.50**다. 실제 계정·KRW SKU/환산·전용 프로젝트 전체 사용량과 무료 적용을 배포 전에 검증하지 못하면 배포를 차단한다. 무료 차감 전 세전 A $92.52는 비교 기준이며 세금 포함 상한 충족액이 아니다. 운영자가 매일 백업을 확인하고 매월 복원 시험을 수행한다는 조건은 유지한다. 같은 두 무료분/과세 모델의 B는 **$95.79 / $97.63**이나 DB1.7GiB·공유 CPU·SLA 제외·작은 여유 때문에 부하 시험 없이 채택하지 않는다. 전용 코어 C는 **$129.97 / $132.46**로 초과다. 어느 안도 단일 앱 호스트의 고가용성을 제공하지 않는다.

### 2-1. 읽는 순서와 실제 구성 요소

실선은 데이터, 점선은 관리/조건부 경로다. **현재 로컬과 향후 GCP는 동시에 운영 중인 환경이 아니다.** 그림은 A 제안이며, B/C는 ⑤를 Cloud SQL로 교체하고 앱 VM을 축소한다.

```mermaid
flowchart LR
  subgraph L[현재 · 오너 Mac · 로컬 우선]
    L1[① 로컬 서비스 · 기능 시험/오너 사용<br/>Mac 1대 · web/worker/PG17 · 현재]
    L2[② 실행기 · 브라우저/로컬 AI<br/>Mac 1대 · Electron/Playwright · 현재]
    L2 -->|작업/결과 · 인증 HTTPS, 신호 WSS| L1
  end
  U[판매자 PC/공급사 단말<br/>화면·포털 사용 · 향후]
  T[토스쇼핑 API<br/>등록된 출구만 허용 · 외부]
  subgraph G[향후 GCP 서울 asia-northeast3 · 모두 제안/미승인]
    IP[④ 예약 외부 IPv4 1개<br/>공개 TLS/토스 고정 출구 · 제안]
    subgraph H[공동 장애 경계 · VM 1대 · zone a 후보]
      W[③ 앱 서버 · 화면/예약/관문<br/>E2 x86 VM · Caddy/web/worker · 제안]
      D[⑤ 업무 원본/Job<br/>같은 VM · PG17 1개/전용PD · 제안]
      W -->|SQL/Job · 내부 TCP5432| D
    end
    S[⑥ 파일/백업/회수 원장/상태<br/>Cloud Storage 5버킷 · 제안]
    K[⑦ 비밀/키<br/>Secret Manager/Cloud KMS · 제안]
    O[⑧ 감시/감사<br/>Logging/Monitoring · 제안]
    R[⑨ 배포 이미지/관리<br/>Artifact Registry/WIF/IAP · 제안]
    IP -->|요청/응답 · TCP443| W
    W -->|토스 요청 · 예약 IPv4로 송신| IP
    W -->|객체/암호문/원장 · HTTPS443| S
    D -->|백업/WAL · 호스트 pgBackRest HTTPS443| S
    W -->|비밀 접근/DEK 감싸기 · HTTPS443| K
    W -->|가린 로그/지표 · HTTPS443| O
    O -.->|외부 health · 600s/실제 3 locations · HTTPS443| IP
    R -.->|SHA 이미지 pull/배포 · HTTPS443, IAP TCP22| W
  end
  U -->|화면/작업 · HTTPS443/WSS| IP
  L2 -.->|배포 후 서버 전환 · HTTPS443/WSS| IP
  IP -->|토큰/조회/쓰기 · HTTPS443| T
  L1 -.->|로컬 출구 등록 확인 후 별도 승인된 호출 · HTTPS443| T
```

| 번호·목적 | 제품·대수·소프트웨어·실행 위치 | 상태·멈출 때의 영향 |
|---|---|---|
| ①② 로컬 서비스/실행기 | 오너 Mac 1대의 별도 프로세스/개발 컨테이너, PG17·web·worker·실행기. 소프트웨어 버전은 lockfile/TECH_SPEC 소유 | 현재 단계. 기기 전원/수면 시 함께 멈춤. 로컬 파일·백업을 클라우드 복제로 오인하지 않음 |
| ③⑤ 앱/DB | **Compute Engine `e2-standard-2` 1대**, x86_64/amd64, 비 Spot·온디맨드, **2 vCPU/8GiB**, `asia-northeast3-a` 후보. Ubuntu 24.04 LTS 일반 이미지(Pro 아님), Docker Engine/Compose + Caddy + 서버 이미지 하나·명령 둘(web/worker), PostgreSQL17 컨테이너 1개, pgBackRest·systemd timer. 부팅 `pd-standard` 20GiB + DB `pd-balanced` 30GiB 별도 1개, DB PD 자동 삭제 끔 | 제안. OS·VM·zone·디스크·메모리 고갈이 앱+DB를 함께 중단. 디스크를 나누어도 호스트 이중화 아님. 앱 총 3GiB·PG 3GiB·OS/백업 2GiB 예산은 실측 후 조정. PG exact minor/이미지 digest·Caddy/pgBackRest/호스트 패키지 판은 DevOps가 배포 시 핀 |
| ④ 출구/진입 | 서울 **regional static external IPv4 1개**, Premium Tier, VM NIC에 직접 연결·기본 인터넷 경로 | 제안. VM 재배포 때 해제 금지. 도메인과 별개. NAT/LB/Cloud Armor/CDN/VPN은 0개 |
| ⑥ 목적별 저장 | 서울 Standard regional Cloud Storage **5버킷**: 민감 파일, 실행기 배포물, DB 백업/WAL, 회수·가림 제어 원장, IaC 상태. flat namespace·객체 ID·역할별 권한 | 제안. VM/zone 밖 저장이나 서울 리전 밖 DR 아님. 제어 원장 없으면 복구 개방 금지, 상태 버킷은 런타임 접근 금지 |
| ⑦ 비밀/키 | 서울 사용자 관리 복제 Secret Manager(4절 10개 비밀·활성 12버전 가정), Cloud KMS 서울 key ring 하나·SOFTWARE 키 2개·활성 최대 4버전 | 제안. KMS/IAM 불가면 복호화/새 연결 중단. Secret Manager 불가 시 캐시 만료/재시작 영향. 지역 장애를 키 복구로 해결할 수 없음 |
| ⑧ 감시 | Cloud Logging·Cloud Monitoring, 호스트 Ops Agent 선택 수집 + 앱 지표. 외부 uptime은 URL1개·구성1개·10분마다 실제3개 locations(9-2절) | 제안. 호스트 밖 health/지표 부재 감시. 사용자 PC 알림과 다르며, 위치 수/설정은 구축 전 검증 |
| ⑨ 배포/관리 | 서울 Artifact Registry Docker 저장소 1개(5GiB), GitHub Actions OIDC→Workload Identity Federation(WIF), 관리 IAP TCP 터널+OS Login, DevOps 승인된 유지보수 | 제안. 장기 서비스 계정 JSON 키 없음. 빌드는 GitHub에서 하므로 Cloud Build 자원/과금 없음 |

E2 사양/공유 코어 차이와 서울 zone의 E2 지원은 [머신 유형](https://docs.cloud.google.com/compute/docs/general-purpose-machines#e2_machine_types)·[zone 표](https://docs.cloud.google.com/compute/docs/regions-zones)(확인 2026-12-13)에 근거한다. **E2는 ARM 서버가 아니다.** 기존 CI `ubuntu-24.04-arm`·`image-arm64.yml`의 ARM 이미지 단독으로 배포할 수 없다. DevOps 후속 PR에서 Linux amd64 네이티브 빌드/health·Caddy smoke를 필수로 하고, ARM64는 Mac/공용 코드 호환 확인에 유지하거나 다중 아키텍처 manifest로 별도 시험한다. QEMU로 15분 PR 상한을 늘리지 않는다. 서울 ARM 후보를 미확인 채 추천하지 않는다. `e2-medium` 대안은 4GiB·표시 2vCPU이나 지속 CPU 합계 1vCPU인 공유 코어로, 표준 2코어와 같은 처리량이 아니다(공식 문서, 같은 확인일).

### 2-2. 통신·방화벽·배포

Caddy는 동일 출처에서 `/v1/runner/*` HTTPS/WSS 및 `/v1/webhooks/*`를 **worker**, 나머지 `/v1/*`·화면을 **web**으로 보낸다(TECH_REVIEW X-5 유지). 내부 web→worker 호출은 인증·판매자/목적을 확인하고 평문 비밀 반환/범용 복호화 API를 두지 않는다.

| 출발→도착·시작 주체 | 포트/프로토콜·허용 범위 | 목적·기본 차단 |
|---|---|---|
| 사용자/실행기/외부 웹훅→④③, 외부가 시작 | TCP443 HTTPS/WSS, 공개 출처(앱 인증/제한 적용) | 웹·관문·웹훅. 80은 Caddy ACME HTTP 검증/HTTPS 이동용으로만 필요 여부 확인. 공개 worker/web/PG 포트 없음 |
| Monitoring 외부 probe→④③, probe 시작 | TCP443 HTTPS `/health`만, 민감 응답 없음 | 9절 외부 검사. 관리 API가 아님 |
| worker→④→토스, worker 시작 | TCP443 HTTPS IPv4 | 등록 출구만, IPv6/프록시 우회 금지(8절). 외부 목적지 IP가 변하면 무리한 고정 CIDR 추측 대신 커넥터 목적지/TLS 검사 |
| 호스트/worker→⑥⑦⑧⑨, 해당 프로세스 시작 | TCP443 HTTPS Google APIs/Artifact Registry | 객체·키·비밀·로그·이미지. Google 관리 DNS/시간 서비스는 필요한 내부 경로만. 반환 트래픽은 stateful 허용 |
| web/worker→⑤, 앱 시작 | 내부 bridge TCP5432, DB 사용자별 권한+서버 인증 TLS | 같은 VM 내부만. VPC/공개 NIC에 5432 publish 금지. migration/복구는 별도 일회성 역할 |
| web→worker, web 시작 | 전용 bridge 내부 HTTP, 서비스 포트는 배포 설정에서 고정 | 공용 Caddy 라우트 없음. non-root, docker socket·host network·NET_ADMIN 없음 |
| DevOps/GitHub 배포→IAP→VM, 관리자가 시작 | 관리 클라이언트 HTTPS443, VM ingress TCP22 **`35.235.240.0/20`만** | OS Login·MFA(사람)·최소 권한/기간. 전체 인터넷 SSH 차단. IAP는 전용 LB를 요구하지 않는 TCP 관리 경로 |
| B/C의 앱→Cloud SQL, 앱 시작 | private IP의 TLS5432, 같은 서울 zone 후보 | 공개 DB IP 없음, private services access(PSA)·할당 내부 주소·VPC peering 설계. PSC 유료 endpoint나 NAT를 자동 추가하지 않음 |

나머지 ingress는 차단한다. 컨테이너의 `169.254.169.254` 메타데이터 접근은 **worker만 허용**, web/Caddy/PG는 호스트 nftables/bridge 규칙과 SSRF 차단으로 거절한다. GCE는 VM에 연결한 서비스 계정의 권한을 공유하므로 IAM만으로 컨테이너가 격리된다고 쓰지 않는다. 호스트 bootstrap/백업/에이전트는 필요한 경로를 갖되 web의 제한 DB 자격만 tmpfs로 주입한다. root/호스트 침해는 공동 경계다. worker/host 권한과 복구·삭제 관리자 권한은 별도이며 음성 시험 전 격리를 보장하지 않는다([VM 서비스 계정](https://docs.cloud.google.com/compute/docs/access/create-enable-service-accounts-for-instances), [IAP 방화벽](https://docs.cloud.google.com/iap/docs/using-tcp-forwarding), 확인 2026-12-13).

배포는 **SHA 이미지 pull→새 Job 선점 정지·진행 drain→DB 작성자의 일회성 migrate→worker/web 교체→같은 SHA/Job 판 health 확인**이다. 5분 확인 유예 초과의 미확인 쓰기는 계정 격리·재조회하며 자동 재쓰기/재할당/재개하지 않는다(6절). 단일 호스트 교체/OS 패치에는 짧은 중단을 공지한다. Caddy 설정 변경만 `stream_close_delay` reload, 예약은 재부팅 후 PG 유일키로 따라잡는다. 관리 도구를 바꾸어도 이 순서는 유지한다.

WIF는 저장소 ID·소유자 ID·`refs/heads/main`·정확한 워크플로를 조건으로 제한한다. GitHub의 현 불변 `sub`를 인수하되 AWS audience/조건 JSON을 재사용하지 않고 GCP attribute mapping/condition으로 설계·음성 시험한다. **일반 워크플로는 `workflow_ref`, 재사용 워크플로에서만 `job_workflow_ref`**가 제공되므로 실제 claim 존재/값을 확인하며 누락 시 거절한다. 이미지 게시·서버 배포·Mac 릴리스·복구 관리 서비스 계정을 분리한다. Free private의 **G1 PR만·G2 head 일치 7잡 녹색·G3 main 빨강 시 병합 중지·G4 매 배포 오너 승인·Mac 비밀 CI 미주입**은 유지한다. 구현/검토 담당은 DevOps/개발 총괄이고 이번 변경에서 신뢰 정책이나 워크플로를 바꾸지 않았다([WIF 공식 가이드](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines), [GitHub claim 구분](https://docs.github.com/en/actions/reference/security/oidc), 확인 2026-12-13).

## 3. PostgreSQL17 대안·백업·복구

### 3-1. 비용과 운영의 교환

| 안 | 엔진·리전·tier·디스크 | 월 모델(10절)·장애/운영 | 전환 조건 |
|---|---|---|---|
| **A 추천: 같은 VM 자체 PG** | PG17 최신 보안 마이너/digest 핀, `asia-northeast3-a`의 E2 표준2·8GiB를 앱과 공유. PG 메모리 예산 3GiB·별도 balanced PD30GiB·실제 데이터10GiB | **세금 포함 $94.68/$96.50(730/744h)**, 프로젝트별 두 무료분 적용 조건(10-2절). VM/OS/메모리/zone 고장 때 앱·DB 동시 정지. DevOps가 패치·VACUUM/용량·일별 full/WAL·권한·매월 복원까지 운영. 자동 failover 없음 | 이 운영을 맡을 담당/당번이 없거나 복구/부하 시험 실패면 운영 배포 보류. B/C 또는 예산·서비스 목표를 오너에게 재설계 |
| B: 관리형 최소 비교 | **Cloud SQL for PostgreSQL `POSTGRES_17`, `ENTERPRISE` 명시**, shared `db-g1-small`(공유 CPU/1.7GiB), **ZONAL** `asia-northeast3-a` 후보, SSD20GiB. 앱 E2 medium 1대/4GiB | **세금 포함 $95.79/$97.63(730/744h)**, A 대비730h **+$1.11**, 예비비 **$4.21/$2.37**(같은 프로젝트별 무료 조건). 앱 VM과 DB 하드웨어/패치가 분리되지만 같은 zone 장애는 함께 영향. **공유 코어는 SLA 제외**, HA라고 부르지 않음. 서비스가 자동백업/PITR·DB 패치를 맡아도 복원 개방/가림/외부 재조회는 DevOps 책임 | 연결·메모리·VACUUM/Job 부하가 1.7GiB에서 성립하고 좁은 예비비로 배포 가능함을 시험해야 함. 최소비만 보고 채택하지 않음 |
| C: 관리형 전용 비교 | PG17 `ENTERPRISE`, general-purpose dedicated `db-custom-1-3840`(1vCPU/3.75GiB), ZONAL/서울 zone a, SSD20GiB. 앱 E2 medium 1대 | **세금 포함 $129.97/$132.46(730/744h)**, 상한보다 **+$29.97/+$32.46**, A보다730h +$35.28(같은 프로젝트별 무료 조건). DB 운영 부담 감소·호스트 장애 분리, zone 자동 failover 없음 | 월 상한 재승인 없이 생성 금지. 줄일 안은 B(730h 세금 포함 −$34.17) 또는 A(−$35.28)이며 각각 DB 자원/운영의 대가를 수용해야 함 |

공식 확인(2026-12-13): [지원 버전](https://docs.cloud.google.com/sql/docs/postgres/db-versions)은 PG17을 지원하고, [설정](https://docs.cloud.google.com/sql/docs/postgres/instance-settings)·[edition](https://docs.cloud.google.com/sql/docs/postgres/editions-intro)은 PG17의 Enterprise 사용을 허용한다. PG17 기본 edition은 Enterprise Plus이므로 **생략 금지**, 엔진도 기본 최신 메이저를 따르지 않고 17 명시. [machine series](https://docs.cloud.google.com/sql/docs/postgres/machine-series-overview)·[머신 설정](https://docs.cloud.google.com/sql/docs/postgres/instance-settings)·[지역](https://docs.cloud.google.com/sql/docs/postgres/locations)·[가격표의 shared-core SLA 제외](https://cloud.google.com/sql/pricing)를 대조했다. exact minor·`db-custom-1-3840` 생성 가능 조합·extension/RLS 호환·zone 가용 용량은 배포 전 read-only 지원 목록/견적으로 다시 확인하며, 실제 생성 성공 증거는 없다.

업무 원본·Job·outbox·임대·멱등 키는 PostgreSQL 하나다. 짧은 `FOR UPDATE SKIP LOCKED`·generation/CAS·RLS/권한 경계는 [DB 3.4·6·10절](DB.md)을 유지하고 Redis/BullMQ·스키마를 추가하지 않는다. 앱 풀 합계20 이하(웹10·worker8·점검2) 제안, 관리/migrate 여유 별도. fencing은 늦은 결과 반영만 막으며 이미 나간 외부 쓰기를 취소하지 못한다. 불명확 쓰기는 해당 계정 격리·실행 정지 확인·판매처 재조회 뒤 재개한다.

### 3-2. 안별 백업과 복구 목표(모두 제안·미실측)

| 항목 | A 자체 운영 | B/C Cloud SQL |
|---|---|---|
| 백업/저장 위치 | 호스트 pgBackRest, **매일 독립 full + 연속 WAL archive**, archive_timeout60초·업로드 지연 감시. 서울 regional GCS 백업 버킷, VM/PD/단일 zone 밖 복제. 7일 이내 PITR 재료, 최대240GiB 가정 | **standard 자동백업 매일·최대7일**, WAL은 **6일 설정 제안**(일1회 purge 여유, 3-3절)·Cloud Storage 저장 명시. backup location 서울 명시(기본 다중 리전 방치 금지). 백업 사용량40GiB 가정, WAL 디스크 여유는 SSD20GiB 안에서 감시. Cloud Storage WAL에는 별도 인스턴스 요금이 없다는 공식 조건만 적용 |
| 보존/삭제 | 개수만 7개 남기는 설정으로 7일을 보장하지 않는다. 백업 시작 시각 기준 **7일 절대 상한**을 만료 관리자가 검사하고 필요한 WAL/구 full까지 삭제. 일별 full 독립이라 구 체인을 연장하지 않음. GCS lifecycle은 보조, 정확 기한의 정리·미완료 multipart·soft delete/버전도 검사 | 성공 백업 개수/기본 보존만 믿지 않고 age·최종/수동/인스턴스 삭제 후 retained backup을 매일 검사. 수동/최종 백업은 기한·관리자 없으면 생성 금지. Cloud SQL의 무기한 on-demand 기본값을 그대로 사용하지 않음 |
| 암호화/권한 | GCS 기본 저장 암호화 + pgBackRest repository 암호화, 복구 암호는 Secret Manager(4절). 백업 writer는 생성/필요 읽기만, 구 백업 삭제는 분리된 유지보수 역할/승인된 DevOps 작업. 호스트에 범용 버킷 삭제 권한 없음 | Google 관리 저장 암호화(초기 CMEK 추가 안 함), 앱의 envelope KEK는 별도. DB backup 삭제/복원 역할과 앱 SQL 역할 분리 |
| RPO 제안 | **5분**: archive_timeout+업로드 지연+복구 최신 WAL을 합쳐 검증. 업로드 실패/누락이면 달성 불가, 경보만으로 충족 아님 | **5분**: 실제 latest recovery time의 지연 포함 검증. 관리형 PITR 지원이 제품 RPO5분 승인 아님 |
| RTO 제안 | **4시간**: 새 VM/PD→백업/PITR→키·원장/보존 재적용→외부 재조회→IP/health 검증→승인 재개 포함. 기존 2시간보다 직접 운영 여유 반영 | **2시간**: 새 private 인스턴스 PITR·연결 전환·앱/키·원장 대조·외부 재조회·승인 재개 포함. B의 느린 복원은 시험 결과로 상향/방식 재검토 |
| 영역별 영향 | VM 고장: PD가 살아도 앱+DB 정지. zone 소실: 다른 서울 zone에 새 VM/PD를 만들고 GCS로 복원. 자동 failover 아님 | 앱 VM 고장: DB 유지 가능·앱 중단. DB 장애/zone 소실: ZONAL DB 재생성/PITR 수동 복구. shared-core/단일 zone을 HA로 표현하지 않음 |
| 복원 시험/담당 | 운영 전 1회 이상·이후 **월1회 제안**, DevOps 실행·DB 작성자 무결성/마이그레이션 검토·API 담당 외부 쓰기 재조정·오너 재개 승인. 격리된 private 시험 VM4h를10절에 계상 | 같은 담당/주기. 새 Cloud SQL+시험 앱 VM4h 비용 계상. [PITR은 새 인스턴스를 만든다](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/pitr)(확인 2026-12-13) |

[pgBackRest GCS/복원/암호화](https://pgbackrest.org/user-guide.html#quickstart/configure-repository-encryption), [Cloud SQL backup 옵션/보존](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/backup-options), [retained/최종 백업](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/backups), [WAL 저장/추가비 조건](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/restore)(모두 확인 2026-12-13). 복구 파일·서비스 계정·repository 암호·KMS/옛 키 버전·원장 중 하나라도 없으면 데이터만 있어도 복원되지 않는다. 키 삭제는 데이터 가림의 대체 수단이 아니며 일반 행 삭제를 암호학적 파기로 부르지 않는다.

**리전 장애/프로젝트 삭제/관리자 침해**에 대한 RPO/RTO는 A/B/C 모두 보장 범위 밖이다. 서울 regional GCS와 서울 KMS/Secret Manager에 의존하며, 다른 리전의 DB·파일·키·허용 IP가 없다. 다중 리전 복사·다른 프로젝트의 불변 사본은 비용/개인정보 위치/키/토스 재등록까지 재설계·승인이 필요하다. 같은 리전 내 새 zone VM으로 **예약 IPv4 자원을 유지해 재연결할 수 있으면 토스 재등록 불필요**, IP가 달라지거나 리전을 옮기면 8절 등록/시험/중단 절차가 필요하다.

복구 순서: ① 외부 쓰기/outbox/예약 선점 정지 ② 격리 private DB에 복원 ③ 무결성·계약 판·키 참조 확인 ④ **최신 DB 밖 제어 원장의 회수·가림·파기/만료 재적용**, DB/파일 실제 재파기·이전 credential generation 차단·새 백업까지 원 기한+7일 잔존 검증 ⑤ 미확인 외부 쓰기·판매처 현재 상태 재조회 ⑥ 원장 기준 새 `recovery_epoch`/lease 세대 발급·승인된 키로 읽기 검증 ⑦ 고정 출구·토스 GET·web/worker SHA/health 확인 ⑧ 오너 승인 뒤 쓰기/예약/outbox 재개. **④가 끝나기 전 읽기 트래픽도 개방 금지**다. 복원된 옛 Job을 즉시 실행하지 않는다. 복원 못 한 속도 사용량을 0으로 초기화하지 않고 보류한다.

### 3-3. 유효 파기 기한+7일의 실제 잔존 설계·인수 사례

DB draft.6 §9·9.4·10.4가 원본이다. 대상의 **유효 기한 D**는 정책상 PII/5년 기록 기한과 확정 탈퇴+30일 중 이른 값이며, 실제 늦게 처리한 시각이 아니다. 탈퇴 효력 사건/재가입 귀속은 **GAP-11** 미정으로 별도 유지한다. 배포 전 **T277-26(선행 T277-19·T277-24)**에서 물리 구현/실제 파기 시험을 인수한다. 여기서는 migration·백업 설정을 변경하지 않는다.

| 경로·공식 동작(확인 2026-12-13) | 설정/실제 소멸 증거를 연결할 계약 |
|---|---|
| GCS [soft delete](https://docs.cloud.google.com/storage/docs/soft-delete)는 기본7일, 기존 soft-deleted 객체에는 변경이 소급되지 않음 | A 백업/민감 버킷은 사전 soft delete0·versioning off·기존 noncurrent/soft-deleted 객체0 확인. **백업7일+soft delete7일=최대14일**인 설정은 거부. DELETE 성공만이 아니라 모든 generation·보존/복구 목록에서 잔존 종료 확인 |
| GCS [lifecycle](https://docs.cloud.google.com/storage/docs/lifecycle)는 비동기, [Bucket Lock](https://docs.cloud.google.com/storage/docs/bucket-lock)은 보존 중 삭제를 막음 | lifecycle은 보조이며 정확 기한의 별도 prune 작업·완료 감시/재시도가 필요. lock/hold는 초기 미사용, 미확인 lock/이미 생성된 사본이 있으면 사용 개방 보류. 복구/이관 사본도 원래 D+7을 manifest에 전달 |
| [Cloud SQL standard backup](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/backup-options)은 retained 개수와 WAL 일수가 다르고 **WAL purge는 일1회**. on-demand는 무기한 기본 | 자동백업 최대7일을 별도 age 검사/삭제로 제한하고 WAL6일 제안으로 purge 여유를 둔다. 유효 PITR 창은 **약6일 이하로 짧아질 수 있어 7일 전체 복원을 보장하지 않음**. 공급자 권고의 백업8개를 임의 적용하지 않는다. 실제 latest/earliest recovery time·실제 로그 purge가 D+7을 충족하는지 시험 실패 시 B/C 배포 차단 |
| [삭제 인스턴스 백업/최종 백업](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/backups)·[삭제 인스턴스 PITR](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/pitr)이 남을 수 있음 | 삭제 인스턴스·retained/final/on-demand·clone/export·복제·시험본 전체 inventory/원 D/완료 시각을 관리. 인스턴스 삭제를 파기 완료로 보지 않음. 생성/복원으로 새 보존 기간 부여 금지 |

**가상 인수 사례(성공 실측 아님, KST):** 초안2026-12-01 10:00 생성→12-08 10:00 유효 자동 폐기→**D=2027-01-07 10:00 PII 파기**, 모든 복원 가능 사본의 종료는 **01-14 10:00 이내**다. A의01-07 09:00 full은 최대01-14 09:00,01-07 09:59 WAL/중간 사본은 최대01-14 09:59까지 실제 소멸해야 한다. 일반 최대7일 삭제보다 **사본에 포함된 가장 이른 D+7이 먼저면 그 값으로 단축**한다. B/C도01-07 09:00 backup·그 뒤 WAL을 포함해 같은 상한을 확인하며, WAL6일의 purge가 늦어져01-14 10:00을 넘으면 설정 실패다. 관리형의 삭제 성공/퍼지 시각을 검증하지 못하면 ‘충족’으로 쓰지 않는다.

파기 작업이01-10로 지연되거나01-10에 옛 시점으로 복원해도 D는01-07, 상한은01-14 그대로다. 복원본은 격리해 최신 파기 원장→DB·객체 실제 재파기→검증 순서로 처리하고, **PII가 남은01-10 새 백업을01-17까지 보관하면 위반**이다. 정리 미완료 source의 정상 백업 완료 표시를 거부하고, 격리 사본/새 백업·WAL/스냅샷의 만료를01-14 이내로 묶거나 파기 후 깨끗한 새 기준본만 생성한다. MVCC 잔여/물리 full·WAL의 복원 가능 범위, 오래된 백업을 기반으로 만든 clone까지 실제 시험해 단순 SQL DELETE/표시만으로 파기를 주장하지 않는다. 원장에는 불필요한 주문 내용/수취인 없이 비민감 대상 참조·유효 기한·정책판·원장 세대·사본/완료 증거만 남기며 원장 자체의 최종 정리도 DB/BE와 수렴한다.

새 기준본과 옛 사본이 잠시 겹치는 비용은 A의 최대240GiB 안에 포함되는지 재산정하고, 추가10GiB×24h/730×.023 ≈ **$0.0076**(요청 별도) 같은 격리 여유도 예비비에서 차감한다. B/C의 추가20GiB clone4h 저장은20×.221×4/730 ≈ **$0.0242**+compute이며10절 복원 훈련과 중복 계상하지 않는다. 실제 정리 지연이 저장/복원 시간을 늘리면10절 원가와 RTO를 다시 계산하고 승인 전 운영을 열지 않는다.

DB 밖 제어 원장은 서울 별도 GCS 버킷에 비민감 대상 ID·세대/기한·가림/삭제 시각·정책 판·복구 epoch만 둔다. 원장 데이터는 DB PITR로 되돌리지 않는다. 현재 [DB 3.5·6절](DB.md)의 epoch 저장/발급 구분을 지키며 schema를 바꾸지 않는다. runtime은 제한 prefix의 append/read, 원장 변경/복원·삭제는 별도 역할이다. 회수/가림 완료는 DB 처리와 내구 원장 기록을 모두 확인한 뒤 알리고, 기록 실패면 접근을 차단한 채 재처리한다. 원장 검증 불가 시 운영을 열지 않는다. 정상 주문 PII는 운영원본 발송처리+30일·백업까지 최대+37일, 다른 파기 시점도 각각+7일 상한(5절)을 유지한다.

## 4. Secret Manager·Cloud KMS·접근·감사

토스 자격은 업무 행 `credential_ref`, 격리 `credential_secrets`의 **애플리케이션 envelope ciphertext+wrapped DEK+KEK version** 구조를 유지한다. 평문 DEK는 worker 메모리에서만 사용하고 저장하지 않는다. GCP는 AWS encryption context 대신 **AES-GCM additionalAuthenticatedData에 판매자/연결 ID·용도·형식 판을 정규 직렬화**해 결합한다. AAD는 암호문에 자동 보관되지 않으므로 같은 값을 재현할 판/참조가 복구에 필요하며, 결합이 권한 검사를 대신하지 않는다([envelope encryption](https://docs.cloud.google.com/kms/docs/envelope-encryption), [AAD 복구 조건](https://docs.cloud.google.com/kms/docs/additional-authenticated-data), 확인 2026-12-13).

| 정보/제품 | 리전·수량·권한 설계 | 회전·복구 의존성 |
|---|---|---|
| 토스 Access/Secret Key·Token | Cloud KMS **SOFTWARE 대칭 AES256 KEK 1개**(서울), worker에 해당 키 encrypt/decrypt만. web DB 역할은 암호문도 못 읽음. 성공 연결 시험 전 영속 저장 없음·Job/로그 평문 금지 | 활성 새 버전1 + 이전 복호화 버전1까지 예산. 판매처 해제는 generation 회수·암호문 삭제·외부 토큰 회수/키 회전 확인. 옛 백업 필요 기간의 KEK를 먼저 파기하지 않음 |
| 절차/릴리스 서명 | **별도 SOFTWARE 비대칭 서명 키 1개**(서울, 알고리즘은 API/TECH_SPEC 호환 확정 후 핀). release 서비스 계정만 Sign, runtime은 public key/검증만 | 새/이전 검증용 총2버전 가정. Job 런타임 서명에 릴리스 Sign 권한을 빌리지 않음. 옛 공개키·서명된 artifact/신뢰 판 유지 |
| 플랫폼 비밀 | Secret Manager **서울 한 곳 사용자 관리 복제**. 10개 가정: web DB·worker DB·migration DB 자격, VAPID private, 공급사 업체 키 슬롯, 카카오 어드민·앱 키, 동적 Job 서명키, PG backup repository 암호, 세션/내부 인증 비밀. 로컬은 동등 인터페이스의 로컬 비밀 보관 | 각각 현재1, 두 비밀 회전 겹침2를 더해 활성 **12버전**(disabled도 유료)·월 access10,000회 가정. 미선정 업체 슬롯은 생성하지 않으며 예산만 남김. worker 메모리 캐시/짧은 자격 주입, 최신/고정 version 선택·회전은 DevOps 승인 절차 |
| 카카오 어드민·앱 키 | worker만 비밀 접근. `/v1/webhooks/*`의 `Authorization: KakaoAK` 확인 후 영속 접수. web/Caddy/local에는 키 없음 | 교체/외부 앱 권한은 오너 승인·영향/회수 시험. 헤더 원문 로그 금지 |
| Job 동적 서명키 | worker 전용 Secret Manager 비밀, 기기/임대/만료/허용 종류 서명. 포맷·rotation·public key pin은 API 원본 | 임의 원격 코드/AI 지시문 승인 키 아님. 비밀 복구와 서버 신뢰 키 판을 함께 검증 |
| Mac 기기 키/판매처 로그인 | 기기 개인키는 Mac Keychain, public key만 서버. **판매처 비밀번호·OTP·쿠키·AI 토큰/폴더는 서버·백업에 없음** | 대표 회수/기기 등록 계약 유지. Mac 프로필과 AI 설정 폴더 진단 수집 금지 |

서울 리전 지원과 비밀 복제/키 위치는 [Secret Manager 위치](https://docs.cloud.google.com/secret-manager/docs/locations)·[Cloud KMS 위치](https://docs.cloud.google.com/kms/docs/locations)(확인 2026-12-13)에 근거한다. 사용자 관리 복제는 한 곳당 버전 과금이며 자동 글로벌 복제를 서울 보관이라고 쓰지 않는다. 두 KMS 키·활성 최대4버전·월 암호화/복호화/서명 합계100,000회로 10절 계산. 키 자동 회전으로 늘어나는 이전 활성 버전은 청구/복구 의존성 목록에 반영한다. HSM·EKM·Autokey·서비스 CMEK 추가는 초기안에 없다.

서비스 계정/최소 권한은 **설계만** 한다. runtime은 필요한 Secret Version accessor·해당 KEK encrypt/decrypt·객체 prefix·로그/지표 writer, release는 지정 artifact/배포 버킷+서명 키만, deploy는 대상 VM 관리 경로만, recovery/migration/prune은 별도 운영 역할이다. 짧은 객체 서명 URL은 전용 download signer 서비스 계정의 `iam.serviceAccounts.signBlob`만 worker에 허용하고 공개 범위/TTL/tenant를 검사한다([V4 서명 가이드](https://docs.cloud.google.com/storage/docs/access-control/signing-urls-with-helpers), 확인 2026-12-13). KMS key admin은 평문 사용 권한과 분리하고 runtime에 키 destroy·IAM 변경을 주지 않는다. 비밀값·서비스 계정 JSON 키는 읽거나 기록하지 않았다.

Cloud Audit Logs의 Admin Activity와 KMS/Secret Manager/Storage의 필요한 Data Access 감사를 켜는 설계다. 성공·거절 주체/대상·시간만 남기며 비밀 응답/서명 URL/수취인은 제외한다. audit 로그 유입량은 10절 로그5GiB에 포함, 개인정보 없는 운영 감사90일·일반14일, `_Required` 기본 보존/무과금은 제품 기본과 구분한다. 키의 비활성/삭제예약 알림·복구 권한 확인과 잘못된 tenant AAD 거절을 시험한다. 클라우드 키는 DB 덤프에 백업되지 않으며, 서울 KMS/비밀과 IAM이 복구되지 않으면 운영 복원 실패다.

## 5. Cloud Storage 파일·개인정보·보존

서울 **Standard regional private** 버킷, uniform bucket-level access·public access prevention·목적별 prefix/버킷·임의 객체 ID를 쓴다. 썸네일/검수 사진/업로드/발주서/가린 증거는 파일 버킷, 설치 파일은 별도 배포 버킷이다. 설치 파일도 anonymous 공개 대신 서버/인증 feed가 선택한 짧은 signed URL로 내려받으며, 처음 설치는 승인된 다운로드 경로를 제공한다. 원본 바이너리를 DB·앱 PD에 영구 저장하지 않는다. 로컬 기간에도 같은 권한/수명 추상화로 로컬 파일을 정리한다. 플랫폼 비밀/DEK wrapping key는 Mac Keychain의 로컬 대체 구현, 디스크는 FileVault, 백업은 암호화한 외장 저장소 등 기기 밖 위치를 제안하며 복구 키 보관/복원·7일 절대 파기를 시험하기 전 실데이터 보호 완료로 보고하지 않는다. 이는 판매처 비밀번호 저장을 허용하지 않는다. GCS 저장은 기본 Google 관리 암호화, 민감 열/자격의 envelope 암호화는 별도다([저장 암호화](https://docs.cloud.google.com/storage/docs/encryption/default-keys), 확인 2026-12-13).

- 썸네일: 허용된 HTTPS 원문만 worker가 가져와 검증·재인코딩. 실제 IP/리다이렉트/메타데이터 SSRF 차단, EXIF 제거. 없는 이미지는 기본 표시·미확인 값을 0/성공으로 바꾸지 않음. 썸네일만 최대5분 제안 signed GET, **민감 파일은 매 요청 권한 검사하는 서버 경유 다운로드**, `private/no-store`·URL/토큰 가림. 다운로드된 외부 사본은 회수할 수 없음.
- 업로드 제안 상한 유지: 이미지10MiB/20MP, 엑셀10MiB/10,000행/압축 해제100MiB, 작업60초·동시1. 위장 형식·압축 폭탄·손상/악성 파일 검사 후 연결. API 수렴/P3 시험 전 확정 처리량 아님.
- 포털은 상품주문 송장반영중부터 해당 행 수정 금지, 차수 마지막 완료 뒤 읽기 전용·+7일 만료. 새 회수 링크는 단일 상품주문·수취인 없음·클레임 종결+7일, 닫힌 발주 링크를 되살리지 않음.
- 운영 수취인은 발송처리+30일/열린 클레임 종결+30일/이행중단+30일 실제 삭제·가림. 사진/가린 증거·잔여 엑셀·파생 이미지도 그 시각까지 삭제. **다중 주문 파일은 가장 이른 가림 시각에 전체 삭제**, 가린 사본 재생성/접근만 차단한 보관 없음. 카톡 공급처 양식의 실행기 임시본은 판매자 발송 확인 직후, 중단/재부팅 잔여도 정리.
- 최신 main **DEC-035·DB draft.6**을 인수한다: 확인 안 된 초안 생성+7일 자동 폐기, 폐기 직접/SNS 주문 구매자 PII 폐기+30일 삭제, 가린 주문 사실(상품·금액·날짜·처리 내역)은 **정책상 가림/PII 파기 기한부터 한국 달력5년 뒤 삭제**, 판매자 확정 탈퇴 효력+30일 전부 삭제, **각 유효 기한의 백업 잔존 최대+7일**. 7/30일은 기준 instant의24시간 단위, 5년은 같은 달력 시각(윤일은 대상 연도 말일)이며 실제 처리/복원으로 재기산하지 않는다. 탈퇴 효력 사건·재가입 귀속은 GAP-11 미정, DB/BE의 T277-26 물리 구현/시험은 미완료다. 인프라는 schema/정책을 바꾸지 않는다([DB §9](DB.md#9-보존-기간가림삭제), [SERVICE_SPEC BR-009](../SERVICE_SPEC.md#BR-009), [DEC-035 PR #4](https://github.com/tom783/sellerOrder/pull/4)).
- **민감 파일/DB 백업 버킷은 Object Versioning 끔, soft delete 보존0(끔)**. GCS는 새 버킷에 soft delete7일이 기본이므로 단순 delete를 실제 파기로 착각하지 않는다. 변경 전 soft-deleted 객체에는 새 정책이 소급되지 않으므로 기존/이관 버킷의 잔존을 별도로 확인한다. 보존 잠금/Bucket Lock은 삭제 기한을 방해할 수 있어 초기 사용 금지([soft delete](https://docs.cloud.google.com/storage/docs/soft-delete), 확인 2026-12-13).
- DB 밖 제어 원장/IaC 상태는 별도 보존 정책·generation 조건부 쓰기로 관리하며 업무 DB와 같이 롤백하지 않는다. 원장에 PII/비밀을 넣지 않는다. runtime에 상태 버킷 접근/원장 범용 덮어쓰기·삭제 권한 없음. 배포물은 현재+직전 복구 가능한 버전·서명 공개키를 보관하고 5GiB 초과 시 릴리스 보존 계획을 검토한다.

기한 정리는 앱/관리 작업이 책임지고 lifecycle만으로 분 단위 파기를 보장하지 않는다. 3절 복원 후 가림/파기 원장 재적용, 5년·탈퇴 파기, backup snapshot/export/복구 시험본·로컬 임시본까지 같은 기한을 검사한다. 비용을 줄이려고 주문 보존을 단축하지 않는다.

## 6. 서버 스케줄러와 실행기 경계

### 6-1. 상주 예약 실행

작업자 내부의 **10초 tick [제안]**이 DB의 도래 시각을 읽는다. 호스팅 cron·웹 요청·판매자 PC를 서버 예약의 시계로 쓰지 않는다. tick은 판매처 API 폴링 주기와 무관하다. 예약 발생분 키 `(판매자, 상품 스케줄, 예정 시각, 작업 종류)`를 유일하게 등록하고 트랜잭션으로 Job/outbox를 함께 남긴다. 재시작·두 프로세스 경합·장애 후 따라잡기를 DB 유일키와 임대로 제어한다.

- 수집은 상품별 발주 스케줄 **45분 전**·지금 수집·판매자가 켠 선택 주기만. 같은 계정의 겹친 수집은 합쳐 처리하고 마지막 성공−겹침(초기 10분 제안)으로 이어받는다. 실패한 읽기에 성공 cursor를 기록하지 않는다. 토스 조회 31일 제한·페이지 끝까지 처리, 열린 주문/클레임 재조회는 API/TECH_SPEC 책임이다.
- 발주 전송·송장 반영 직전 취소/클레임 재조회가 필수다. 결과 불명은 재조회 먼저. API 본문 `TOO_MANY_REQUEST`도 제한으로 처리한다. 토스의 셀러별 읽기/쓰기 한도와 단건 재조회/클레임 목록 주기를 별도로 관리한다. 클레임 목록은 r7의 **15분** 기준과 공식 제한을 대조한다. 정기 목록을 10초 tick마다 부르지 않는다.
- 긴급 시각은 발주−30분·발송 기한 당일 15시·클레임 기한−4시간. 이미 취소되어 클레임 기한이 없는 공급사 무응답도 발송 기한 당일 15시다(TRN-CAN-06). 예외 저장·알림 outbox를 한 원자적 경계로 처리한다.

### 6-2. 업무 시간 08~22시 판정 [r7 확정]

시각 저장은 UTC, 판정은 `Asia/Seoul`, 기본 창은 **[08:00, 22:00)**다. 시작 포함·끝 제외이며 판매자가 넓히거나 좁힐 수 있다(BR-016 `1dfd8ea`). 좁혀서 예정 시각이 창 밖이 되면 넓힐 때와 같은 경고를 보이며 그 경고만으로 저장을 막지는 않는다. 자정 넘김을 허용한다. 예: 08:00~다음 날 02:00은 하나의 업무 시간이고 하루 600회도 그 창 단위다. **시작=끝은 입력 검증으로 저장 거부(HTTP 422)**하며 24시간으로 해석하지 않는다(TECH_REVIEW C-01). 업무 시간 변경은 다음 창부터 적용하고 진행 중 창의 600회 사용량은 유지한다(TECH_SPEC 3-2).

| 대상/경계 | 실행 계약 |
|---|---|
| 브라우저 읽기·쓰기·세션 점검 | 설정 경고·예정 Job 생성·실제 외부 동작 직전 서버와 실행기가 모두 판정. PC 시계를 신뢰해 창을 넓히지 않음 |
| 업무 시간 밖 읽기/점검 | 건너뛰고 다음 **기존 예약 수집**이 조회 창을 이어받음. 창이 열린다는 이유만으로 추가 수집 예약 안 만듦 |
| T−60/T−15 점검 | 예약당 최대 2회. **업무 시간 밖에는 점검하지 않음.** T−60이 창 밖이고 작업 시각 T가 창 안이면 창이 열린 뒤 작업 전까지 **한 번만** 점검(T−15가 창 안이면 T−15, 아니면 창 시작 시각). T가 창 밖이면 점검도 없음. 점검을 못 한 읽기는 건너뛰어 다음 기존 예약이 조회 창을 이어받고, 점검을 못 한 쓰기는 판매자 직접 처리 예외. 세션 유지용 접속이나 창 밖을 메우는 추가 접속 없음 |
| 업무 시간 밖 쓰기 | 다음 창 시작이 긴급 기준 시각보다 **앞**이면 그때로 미룸. 아니면 예정 시각에 판매자 직접 처리 예외. 기한/취소 상태 재검증 없이 밀린 쓰기를 일괄 재실행하지 않음 |
| 창 종료 때 진행 중인 쓰기 | 이미 시작한 **한 건의 쓰기 뒤 확인 조회만** `confirmation_until = not_after + 5분` 안에서 허용(6-3절). 새 쓰기는 시작하지 않음. 상한을 넘겨도 확인되지 않으면 **결과확인필요 + 해당 계정 새 쓰기 중지**, 자동 재쓰기·재할당·재개 없음 |
| 토스 API·서버 파일 해석·포털·긴급 알림·가림 | 브라우저 창 제한을 적용하지 않음. 판매처 호출 한도·상품 예약·기한 정책은 따로 준수 |
| AI 예약 | 서버 tick/WSS가 실행 신호를 보내지 않음. 판매자 버튼 또는 판매자가 켠 **실행기 로컬 예약**만 가린 일감을 가져감. 서버는 7일 일감 보관·결과 검증, 지시문은 실행기 배포본 고정 |

계정 동시 1·기기 동시 1, 1.5초/2초 간격, 분당 6·시간당 120·업무 창당 600, 대형몰/공급사 도매 4/60 제한은 서버 집계+실행기 엔진이 함께 강제한다. 재시작으로 예산을 초기화하지 않는다. 차단 신호→간격 2배·30분 후 1회, 같은 날 두 번째→24시간 중지, 3일 내 세 번 중지→브라우저 방식 해제(BR-016). 절차 데이터가 상한을 올릴 수 없다.

### 6-3. 실행기 통신·인증 [TECH_REVIEW X-5·C-11·C-12 반영]

- 작업 인수·임대 갱신·쓰기 시작 기록·진행·사람 확인·결과 제출·재접속 복구는 **기기 인증 outbound HTTPS가 원본**이다. WSS 하나는 **연결 상태(회수·업데이트 필요 포함)·브라우저 Job 도착 신호만** 나른다. 신호 유실·재전송 때 HTTPS로 현재 상태를 다시 읽으며 중복 실행하지 않는다. 제한된 로컬 명령도 HTTPS로 조회하고 원격 AI 실행 신호는 없다.
- 진입점은 GCP VM의 **Caddy→worker (`apps/worker`)**이며 `/v1/runner/*`의 HTTPS·WSS와 `/v1/webhooks/*`를 worker로, 나머지 `/v1/*`·화면을 web으로 보낸다(2-2절). 초기 외부 LB 없음. WSS 업그레이드 전달·heartbeat 30초·Job 임대 2분 제안, 적용되는 프록시 유휴 만료는 90초 이상으로 맞춰 재접속 검증한다. Caddy reload에는 `stream_close_delay`(5분 제안)를 두고 기기 재연결에 지연을 분산한다. 임대 연장은 HTTPS로도 가능하며 WSS 재연결만으로 임대를 소유하지 않는다. 향후 외부 LB 도입 시 유휴 한도를 heartbeat보다 길게 설정하는 별도 검증이 필요하다.
- 서버가 Job에 `not_after`(UTC)를 정한다. 브라우저 Job은 업무 창 끝과 처리 기한 중 이른 시각, API Job은 처리 기한이다. 쓰기는 시도별 쓰기 시작 허가 ID·시작 시각·**`confirmation_until = not_after + 5분`**을 서버에 영속 기록한 뒤 한 번 실행한다(TECH_SPEC 1-5·3-4, TECH_REVIEW C-11). 5분은 P3 실측 전 시작 기본값이며 새 쓰기나 임대 연장 허가가 아니다. 유효 임대·기기 키 세대·`recovery_epoch`·현재 상태 검사는 그대로 적용한다.
- 확인 유예 상한을 넘겨도 결과가 확인되지 않으면 **결과확인필요**로 기록하고 `external_write_uncertain`으로 **해당 판매처 계정의 새 쓰기를 중지·격리**한다. 자동 재쓰기·자동 재할당·자동 재개는 하지 않는다. 실행 정지 확인과 판매처 재조회로 불명확 상태를 해소한 뒤에만 별도 재개한다(3절). 외부 쓰기가 이미 나갔다면 기한/임대 만료만으로 취소됐다고 판단하지 않는다.
- 대표가 일회용 10분 등록 코드 발급→실행기 키체인 키쌍→공개키 등록→서버 일회용 nonce 서명 검증→짧은 기기 토큰(5분 제안). 토큰은 판매자·기기·허용 작업에 묶고 HTTPS/WSS 모두 인증한다. 장기 refresh bearer만으로 다른 기기가 재등록할 수 없게 한다.
- 1판매자 1기기 등록·대표 회수·이전 기기 교체는 BEH-DEVICE대로. **진행 중 쓰기는 확인 조회까지 drain 후 회수 완료**, 그동안 신규 선점 금지. 회수 뒤 연결·토큰·임대/늦은 결과 거절. 원본 Chrome 세션을 회수 과정에서 읽거나 지우지 않는다. 최소 버전 미만은 업데이트 필요로 새 Job을 주지 않음.
- 최소 버전 검사는 **새 임대만 거절**한다. 이미 받은 유효한 임대의 진행/확인 결과는 지원 최소 버전 미만에서도 임대가 유효한 동안 받는다. 만료 뒤에는 3절 계정 격리/재조회 규칙을 따른다. 설치는 진행 중 임대 0일 때만 한다. 종료 대기 중인 쓰기도 위 확인 유예 상한을 넘기면 배포/회수 완료가 아니라 결과확인필요·계정 격리로 처리한다. **5분 확인 유예를 자동 종료·재할당·새 쓰기 재개의 허가로 해석하지 않는다.**
- 꺼진 기기가 복귀해도 최소 버전 미만이면 `연결됨`을 거치지 않고 `업데이트필요`로 간다(TRN-DEV-11, `0e01ff7`). 새 작업을 주지 않고 PC 의존 작업은 꺼짐과 같은 규칙을 유지한다.
- 임대/시도 ID·멱등 키·실행 상한 시각·허용 Job 종류·서명 검증을 함께 사용한다. 서버가 내려준 임의 코드/쉘/원격 AI 지시문은 실행할 수 없다. 이미 외부로 나간 쓰기는 권한 회수만으로 취소되지 않으므로 확인 결과를 서버에서 별도 조정한다.

## 7. Mac 실행기 배포·업데이트와 Apple 등록

| 시점 | 빌드/배포 경로 | 영향·승인 |
|---|---|---|
| 오너 본인 Mac 사용 | `apps/local` 로컬 빌드 **ad-hoc 서명**→본인 Mac 설치, 수동 재빌드/업데이트. 설치된 Chrome/Edge 사용 | Apple Silicon 코드도 서명은 필요하지만 ad-hoc은 무료·개발자 등록 불필요. 재빌드마다 신원이 바뀔 수 있어 키체인 접근·알림·로그인 항목을 확인하고 실패하면 대표가 기기 재등록. 격리 우회 안내 없음 |
| 외부 시범 **4주 전** | 오너 승인→Apple Developer Program 등록→Account Holder가 Developer ID Application 인증서 발급·개인키 안전 내보내기/백업→Hardened Runtime·서명→App Store Connect API 키로 공증·staple→새 Mac 검증 | 연 **$99**. 4주는 내부 준비 시점이며 Apple 완료 SLA 아님. 조직/D‑U‑N‑S 확인이 더 길어질 수 있다. 오너 Mac도 ad-hoc에서 Developer ID로 신원이 바뀌므로 수동 재설치·기기 재등록/권한 점검을 한 번 한다. 미완료면 외부 Mac 배포가 밀리며 웹+토스 API 작업은 독립 |
| 외부 시범/운영 | 첫 설치 **DMG**, 자동 업데이트 **ZIP**을 모두 생성→독립 Cloud Storage HTTPS 객체 경로→해시·서명 검증→진행 임대 0에서 설치→재기동·기기 재인증 | `apps/local` 독립 버전. 20대 시범은 기기 인증 API의 명시 허용 버전으로 canary 대상을 정함. 설치 파일 공개 가능 경로와 인증된 버전 선택 feed를 분리. 실패 시 확대 중단. 이전 코드 복구는 **더 높은 새 버전으로 재빌드·서명·공증해 재배포**하며 무조건 downgrade를 허용하지 않음 |
| Windows | 외부 판매자 모집 **2개월 전** 별도 작업 착수 | DEC-026. 이번 Mac 산출물에 포함 안 함. 코드 서명·OS 시험 비용은 당시 확인/승인 |

릴리스 메타데이터에는 앱 버전·OS/아키텍처·artifact 해시·서명/공증 결과·Job 계약 호환 범위가 있어야 한다. 설치 파일은 OS 서명, 업데이트 메타데이터와 절차는 신뢰 키로 검증하고 변조/알 수 없는 배포자는 거절한다. 이전 artifact·소스·lockfile·빌드 설정은 호환 복구 재배포에 쓰도록 보존한다. 새 최소 버전은 새 임대에 적용하되 유효 임대의 확인 결과 제출은 막지 않는다. AI 템플릿 변경은 원격 절차 파일이 아니라 서명된 실행기 버전 배포로만 한다.

서명 인증서 개인키·공증 API 키는 오너의 승인된 Mac 로컬 보관 경로에만 두고(Free private에서는 Environment 필수 검토자 불가, CI_PLAN G6) 서버 배포 역할/일반 진단과 분리한다. macOS 러너는 태그/수동 릴리스에서만 사용한다. 번들 안 Playwright 드라이버의 Node·네이티브 `.node` 모듈·helper까지 서명/타임스탬프 대상 목록을 TECH_SPEC·패키징 계약에 두고 공증한다. 코드 서명·절차 서명·동적 Job 봉투 서명은 서로 다른 키다. Electron 껍데기의 Chromium도 보안 패치 대상이며 설치된 Chrome/Edge 패치가 이를 대신하지 않는다.

공식 근거(확인 2026-12-13): [Apple 등록/연회비](https://developer.apple.com/help/account/membership/program-enrollment), [Developer ID 외부 배포](https://developer.apple.com/programs/), [공증](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution), [Electron 자동 업데이트](https://www.electronjs.org/docs/latest/api/auto-updater). macOS 자동 업데이트에는 앱 서명이 필요하다. 업데이트 라이브러리/패키지 형식은 TECH_SPEC·DevOps가 호환 시험 후 고정한다.

추가 근거: [Apple Silicon의 ad-hoc 서명](https://developer.apple.com/documentation/macos-release-notes/macos-big-sur-11_0_1-universal-apps-release-notes/), [Developer ID 발급](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/), [macOS DMG/ZIP 대상](https://www.electron.build/docs/mac/). 업데이트 라이브러리의 최신 기본값에 기대지 않고 downgrade 금지·서명/해시 검증·허용 버전 정책을 빌드 판에 고정한다.

## 8. 토스쇼핑 고정 출구 IPv4

토스는 호출 IP를 등록하고 **등록된 IP만 API 접근**을 허용한다([공식 인증 문서](https://shopping-docs.toss.im/dev/api-1/token), 확인 2026-12-13). DNS의 웹 주소나 Mac 내부 IP 대신 토스가 관찰하는 출구 IPv4를 확인한다. 향후 GCP에서는 연결 시험·토큰 발급/갱신·조회·쓰기 모두 **worker→VM NIC의 예약 regional 외부 IPv4→토스 HTTPS**로 보낸다. GitHub 러너·일반 web·미리보기·판매자 실행기는 직접 호출하지 않는다. 로컬 기간의 오너 서비스만 1-1절 별도 경로/등록 조건을 따른다.

| IP 상태 | 유지/비용 조건(서울·USD) | 배포·복구 판단 |
|---|---|---|
| 예약 후 VM에 연결 | Standard VM in-use **$0.005/h**, 730h=$3.65 | 예약 주소 자원을 별도 IaC 수명으로 관리, VM 교체 때 주소 release 금지 |
| VM 정지, 주소 연결 유지 | static 주소는 **정지 VM에도 연결되면 in-use**. IP $0.005/h·디스크 과금 계속, VM CPU/메모리만 정지 | 전체 비용0 아님. 토스는 VM이 다시 응답할 때까지 호출 불가 |
| 주소 예약만, VM 삭제/분리 뒤 미연결 | **$0.01/h**, 730h=$7.30. 예약을 유지하면 같은 서울 리전 새 VM에 재연결 가능 | 연결 해제 시간을 별도 계산. 하루 미연결은 in-use 대비 +$0.12. 임시/ephemeral 주소로 대체 금지 |
| VM 재생성·같은 리전 다른 zone | 같은 예약 자원을 새 NIC에 재연결, 동시 두 VM 공유 아님 | 실제 출구 동일 확인 후 재개. 주소가 유지되면 토스 재등록 불필요, 앱/DB 복원 RTO는 별도 |
| 예약 해제/프로젝트·리전 변경 | release한 옛 주소를 다시 받을 수 있다고 가정하지 않음. 서울 regional 주소를 다른 리전에서 사용할 수 없음 | 새 IP 등록·허용 GET 시험·중단 공지 필요. 리전 장애에 동일 IP 출구를 보장하지 않음 |

[외부 IPv4 가격/정지 상태 정의](https://cloud.google.com/vpc/network-pricing#ipaddress), [예약 주소 설정·재할당](https://docs.cloud.google.com/compute/docs/ip-addresses/configure-static-external-ip-address)(확인 2026-12-13). 10절은 무료1시간 차감 전 상주1개 기준이다. IPv6·다른 프록시로 우회하지 않게 목적지/TLS·실제 출구를 시험한다. VM 직접 외부 IP가 있으므로 **Cloud NAT·외부 LB를 추가할 필요가 현재 확인되지 않았다**. 다른 부품이 필요해지면 요금과 장애 경계를 다시 비교한다.

IP 변경 순서: ① 오너가 환경·새 IP·중단 범위 승인 ② 토스 허용 IP 수/변경 반영 시간 확인, 가능하면 새 IP 선등록 ③ 신규 쓰기 정지·drain ④ 예약 IP 연결/출구 전환 ⑤ 허용 GET의 연결/인증 확인 ⑥ 불명확 쓰기 재조회 ⑦ 승인된 운영 재개 ⑧ 검증 후 구 주소 해제. 등록을 하나만 허용하면 변경 동안 중단이 있을 수 있다.

배포 조건은 실제 worker의 출구 주소·토스 등록 증거(키 가림), **허용 GET 성공/미등록 경로 거절**, 재배포·VM 정지/기동·재생성 뒤 IP 동일성, 토큰 재사용이다. 테스트 앱/실호출이 필요한 별도 staging은 **다른 키·다른 예약 IP·합성 주문**으로 승인 후 임시 생성한다(10절 별도 비용). 운영 IP를 시험환경에 공유하지 않는다. 토스 테스트 환경·IP 변경 반영 시간/등록 수·외부 판매자 통합솔루션 계약은 아직 미확인이다. 읽기 시험도 키 값은 남기지 않으며, 쓰기는 오너 승인된 시험 주문에서만 한다. 이번 작업의 실호출은 0건이다.

## 9. 관측·PC 알림·공급사 알림

### 9-1. 사용자 전달 계약 유지

PG 알림 ID·대상·원인·발생/긴급 시각을 outbox로 전달한다. PC 웹 SSE·재접속 cursor, 동의한 **PC Web Push**·Mac 알림이 같은 ID를 참조하며 중복을 억제한다. 읽음은 업무 해결이 아니다. 권한 거부·브라우저 종료·기기 오프라인에서 OS 전달을 보장하지 않고 다음 PC 접속에 미전달/긴급 상태를 복원한다. 판매자 휴대폰 알림톡·SMS·email을 자동 대안으로 추가하지 않는다(DEC-017).

공급사 알림·본인 확인은 판매자 PC 알림과 별도다. **DEC-007 개정/PR #10: 1단계 공급사 알림은 판매자가 누르는 카카오톡 공유만**, 로컬 공급사 포털/회수 링크는 같은 Wi-Fi 휴대폰·시험 데이터로만 확인한다. 실제 공급사 포털은 배포 뒤 열며 알림톡/SMS/메일과 OTP 문자는 배포 전 함께 재판단한다. SOLAPI/메일 제공사 선정·단가·발신/멱등/웹훅은 그때의 API·DevOps·기획 수렴 대상이다. **기존 AWS SES 후보는 현행 구성에서 제거하며 다른 메일 서비스를 자동 선정하지 않는다.** 미선정 업체의 비밀 슬롯은 예산만 잡고 자원을 만들지 않는다.

발송 키 `(차수/사건, 공급처, 채널, 목적)`와 시도 ID·provider ID를 보관한다. 응답 유실이면 결과확인필요→업체 조회/웹훅 대조, 확인 불가 시 운영 확인 후 재전송한다. provider 메시지 ID가 있다고 멱등 발송을 가정하지 않는다. 원문 개인정보·미확인 응답을 성공으로 보이게 하지 않는다. 긴급 알림1분/수집+5분은 기존 제안이며 조건·측정 구간을 밝혀 P4에서 시험한다.

### 9-2. Cloud Logging/Monitoring 제안

| 신호 | 수집/경보 제안 | 대응 |
|---|---|---|
| 외부 HTTP health | **10분(`period=600s`)·실제3개 checker locations**, URL1개/구성1개, 2회 실패. 월730×60÷10×3=13,140 executions | 무료 차감 전 세전 $3.942, 전용 프로젝트 무료 적용 후 uptime 청구0(10-2절). 실제 위치 수는 아래 명시 선택으로 한정. 외부 탐지 지연은 약20분 이상 가능해 빠른 내부 지표 부재 경보와 병행 |
| 앱/예약·외부 쓰기 | 1분마다 tick/worker 살아있음, 2분 부재·due Job60초/수집+5분 지연·불명확 쓰기 즉시 | 계정 새 쓰기 중지/재조회·누락 예약·승인된 복구. 가림/파기/백업 경보는 비용 때문에 끄지 않음 |
| 호스트/PG | 기본 GCE CPU/디스크 I/O, 선택 메모리/디스크/DB 연결·lock·가장 오래된 Job. 연결70%, 디스크70%/85%, 메모리80%10분 | 쿼리·동시성·VACUUM/아카이브 실패 근본 원인 확인. E2는 이전 AWS T계열 CPU credit 과금 신호를 쓰지 않음 |
| 백업/원장/삭제 | full24시간 이상 지연·WAL 업로드/복구 시점5분 초과·기한 파기15분 초과·원장 기록 실패 | 접근/새 쓰기를 안전하게 제한하고 DevOps/DB 담당 조사. 원장 없는 복구 개방 금지 |
| 비용/용량 | 세전88 USD 기준50/80/90/100% 및 예상100%, 세금 포함 총액/환율·월/일 사용량 초과 | 10-3절. 경보가 지출을 강제 차단하지 않음 |

uptime 기능 근거(확인2026-12-13): [REST UptimeCheckConfig](https://docs.cloud.google.com/monitoring/api/ref_v3/rest/v3/projects.uptimeCheckConfigs)는 `period`를 **60s/300s/600s/900s**만 허용하고, `selectedRegions`는 최소3개 locations를 포함해야 한다. [공식 생성 가이드](https://docs.cloud.google.com/monitoring/uptime-checks?hl=en)에 따라 **`selectedRegions=[EUROPE,SOUTH_AMERICA,ASIA_PACIFIC]`**를 제안한다(각1개 checker location, 합계3). region 항목 수와 실제 location 수는 다르며 `USA` 하나도3개 locations를 포함한다. **빈 선택·`REGION_UNSPECIFIED`·콘솔 Global 기본값을 사용하지 않는다.** 구축 전에 [uptimeCheckIps 목록의 region/location](https://docs.cloud.google.com/monitoring/api/ref_v3/rest/v3/uptimeCheckIps/list)과 실제 설정/발생 시계열을 대조해 distinct locations=3·URL/구성=1을 확인한다. IP 개수를 검사 위치 수로 세지 않는다. 위치가 N개로 바뀌면 **h×60÷주기(분)×N locations×대상 URL 수×$0.30/1,000**으로 원가를 다시 수렴하며 현재3배수를 유지한 채 설정을 넓히지 않는다. 실제 생성/검증은 하지 않았다. 이 외부 health 주기는 사용자 긴급 알림1분의 전달 계약과 별개다.

로그5GiB/월(감사 포함), 일반 로그14일, PII 없는 운영 보안 감사1GiB/월·90일(정상상태 3GiB 중30일 초과분2GiB)로 계산한다. Cloud Logging 저장 위치도 서울로 명시하며 불필요한 `_Default`/사용자 버킷 중복 저장·다중 sink를 피한다. 호스트 에이전트 기본 지표를 전부 수집한다고 가정하지 않고 **유료 custom ingestion5MiB/월, 낮은 cardinality 8시계열 수준**으로 선택한다. 청구 byte는 실제 시범 측정으로 확정하며 한도를 지키지 못하면 비용 재설계한다. Monitoring read API 월100,000시계열, Synthetic Monitor/유료 trace/Managed Prometheus/Flow Logs는 초기 미사용이다.

로그 필드: 가명 판매자 ID·request/trace/job/attempt ID·종류·시각·소요·결과 코드·이미지/실행기 판. 토큰·Cookie/Authorization·등록 코드·수취인·서명 URL·AI 원문·화면 원본은 제외한다. Caddy URI 경로 토큰·query는 직렬화 전에 안전한 route 이름으로 치환한다. SDK 재시도/프록시/오류/추적까지 합성 비밀 검출 음성 시험을 한다. 운영 감사90일을 주문 단계 기록5년 삭제의 근거로 사용하지 않는다.

[Observability 단가/무료 구간/alerting 시행일](https://cloud.google.com/products/observability/pricing), [Caddy stream reload](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)(확인 2026-12-13). Alerting 유료화는 공식 페이지상 2027-09-01보다 이르지 않게 예정되어 이번 확인일에는 별도 참조료0으로 계산하며 배포 직전 재확인한다. 연락 채널/당번·수신자는 오너/DevOps OPS에서 확정한다.

## 10. 서울 월 원가·예비비·한계

### 10-1. 무료 차감 전·세전 비교 기준과 공식 단가

**확인일 2026-12-13**, USD 공개 온디맨드 단가·월 **730시간** 기준이다. 공식 페이지의 region selector를 **Seoul(asia-northeast3)**로 대조했다. VM/SQL/Storage/PD의 공개 HTML에 포함된 지역별 가격 데이터도 직접 읽어 Iowa 기본 화면값과 구분했다. 이는 견적 모델이고 청구/부하/복구 실측이 아니다. **이 표는 무료 차감 전·세전 비교 기준**이다. 추천 총청구 모델은 10-2절에서 프로젝트별 두 무료분과 한국 VAT10%를 반영한다. 신규 크레딧·CUD/약정·Spot·사후 세액환급으로 상한을 맞추지 않는다.

| 항목 | 공식 단가(USD)·단위·직접 근거(각 확인 2026-12-13) | A 가정·계산 | A 월 USD |
|---|---|---|---:|
| VM | [E2 일반 머신 가격](https://cloud.google.com/products/compute/pricing/general-purpose): e2-standard-2 서울 **0.08596572/h** | 1대×730h | 62.754976 |
| 예약 외부 IPv4 | [네트워크 가격](https://cloud.google.com/vpc/network-pricing#ipaddress): in-use0.005/h, 미연결0.01/h | in-use1×730h | 3.650000 |
| 부팅 PD | [디스크 가격](https://cloud.google.com/compute/disks-image-pricing#disk): 서울 pd-standard **0.052/GiB월** | 20GiB×0.052 | 1.040000 |
| DB PD | [동일 디스크 가격](https://cloud.google.com/compute/disks-image-pricing#disk): 서울 pd-balanced **0.13/GiB월** | 30GiB×0.13. VM 정지 시도 과금 | 3.900000 |
| 자체 PG 엔진 | [PostgreSQL17](https://www.postgresql.org/docs/17/continuous-archiving.html) | 같은 VM 자원, 별도 상용 라이선스/관리형 DB0 | 0 |
| 백업 full/WAL | [Cloud Storage 가격](https://cloud.google.com/storage/pricing#storage-pricing): 서울 Standard **0.023/GiB월** | 1-2절 비압축240GiB×0.023 | 5.520000 |
| 기타 객체 | [동일 Storage 가격](https://cloud.google.com/storage/pricing#storage-pricing) | 파일20+배포5+원장/상태/여유5=30GiB×0.023 | 0.690000 |
| 객체 쓰기/목록·읽기 | [Storage operations](https://cloud.google.com/storage/pricing#operations-pricing): regional flat Standard A0.005/1,000, B0.0004/1,000 | **전체5버킷/백업/복원/원장** A100,000·B500,000: 100×.005+500×.0004 | 0.700000 |
| 객체 직접 다운로드 | [Storage 인터넷 전송](https://cloud.google.com/storage/pricing#network-pricing): 한국 포함 아시아(중국 제외) **0.12/GiB** | 썸네일/배포물 등20GiB×0.12. 민감 파일은 VM 경유분에 포함 | 2.400000 |
| VM 인터넷 egress | [Premium 네트워크 가격](https://cloud.google.com/vpc/network-pricing#internet_data_transfer): **서울 출발→한국/북미/유럽0.19/GiB**(첫10TiB), 일반아시아0.19(첫1TiB)·중국0.23(첫10TiB) | API/SSE/WSS·민감 다운로드·외부 요청 합계10GiB를 한국 요금으로 산정. Iowa 기본표의0.12를 서울에 적용하지 않음 | 1.900000 |
| 같은 리전 데이터 이동 | [GCS 전송](https://cloud.google.com/storage/pricing#network-pricing)·[Artifact 전송](https://cloud.google.com/artifact-registry/pricing#data-transfer) | 서울 GCS↔VM·서울 레지스트리→VM은 동일 리전, 별도 과금0. 해외/교차리전/외부 CI pull은 포함 안 함 | 0 |
| 로그/감사 | [Logging 가격](https://cloud.google.com/products/observability/pricing): 유입0.50/GiB, 30일 초과 보존0.01/GiB월 | 5×.50+감사 추가2×.01 | 2.520000 |
| 유료 custom metrics/API | [Monitoring 가격](https://cloud.google.com/products/observability/pricing):0.258/MiB, read0.50/백만 시계열 | 5MiB×.258 +100,000/1,000,000×.50. 기본 GCE 지표 무료 | 1.340000 |
| 외부 uptime | [Monitoring 가격](https://cloud.google.com/products/observability/pricing):0.30/1,000 executions, [REST 기능](https://docs.cloud.google.com/monitoring/api/ref_v3/rest/v3/projects.uptimeCheckConfigs)·9-2절의 실제3 locations | 730h×60÷10분×3 locations×URL1개÷1,000×.30 =13,140 executions | 3.942000 |
| KMS | [Cloud KMS 가격](https://cloud.google.com/kms/pricing): SOFTWARE 활성 version0.06/월·operation0.03/10,000 | 키2개·활성4버전×.06 +100,000/10,000×.03 | 0.540000 |
| Secret Manager | [비밀 가격](https://cloud.google.com/secret-manager/pricing): 활성 version/복제위치0.06/월·access0.03/10,000 | 서울1곳·12버전×.06 +10,000/10,000×.03, 자동rotation 알림0회 | 0.750000 |
| 이미지 레지스트리 | [Artifact Registry 가격](https://cloud.google.com/artifact-registry/pricing#storage):0.10/GiB월 | 서울5GiB×.10, SHA 불변. Cloud Build/Artifact Analysis API 미사용, 기존 CI 정적 취약점 검사 유지 | 0.500000 |
| 월 복원 훈련 | 위 VM/PD 공식 단가 | 격리 VM1대×4h: .08596572×4 +(20×.052+30×.13)×4/730, 추가 외부IP0·Google API private access/IAP | 0.370931 |
| OS·관리/기타 | [일반 이미지/유료 이미지](https://cloud.google.com/compute/disks-image-pricing), [IAM](https://cloud.google.com/iam/pricing), [IAP](https://cloud.google.com/iap/pricing) | 일반 Ubuntu·PG/Compose/Caddy, IAM/IAP TCP 자체0. **Cloud NAT/LB/CDN/DNS managed zone/GCS Autoclass/별도 snapshot/Cloud SQL/상주staging0개** | 0 |
| **A 합계** | **중간행 반올림 전 합산** | **730시간 모델, 무료 차감 전** | **92.517907 ≈ $92.52** |
| **A 무료 미적용 시 VAT10% 포함** | 한국 청구지 가정, 상한 초과·배포 차단 | 92.517906973×1.10 | **$101.77(초과 $1.77)** |

DB 백업은 pgBackRest full/WAL이고 **별도 PD snapshot은 초기 0개**다. 추가할 때 서울 Standard snapshot **$0.064/GiB월**([공식](https://cloud.google.com/compute/disks-image-pricing#disk), 같은 확인일)·전송·파기 상한을 다시 계산한다. 예시20GiB 상주면 +$1.28지만 백업 중복을 자동 생성하지 않는다. 아카이브/Coldline 최소 저장 기간·retrieval 과금을 피하려고 파일/7일 백업은 Standard다. 공개 배포 artifact 다운로드의 무제한 증가도 전송비다.

**B/C 대체 계산**(동일 로그·객체·키·전송 가정, A 원가 중 VM/DB PD/자체 백업/훈련만 교체):

| 변경 항목 | B 공유 코어 | C 전용 코어 | 공식 근거(확인 2026-12-13) |
|---|---:|---:|---|
| 앱 e2-medium | .04298286×730 = **31.377488** | 동일 | [E2 가격](https://cloud.google.com/products/compute/pricing/general-purpose) |
| Cloud SQL compute | db-g1-small .0455×730 = **33.215000** | (1vCPU×.0537 +3.75GiB×.0091)×730 = **64.112250** | [SQL 서울 가격](https://cloud.google.com/sql/pricing#instance-pricing) Enterprise general-purpose/Single zone, Plus/HA 단가와 구분 |
| SSD20GiB | 20×.221 = **4.420000** | 동일 | [SQL storage](https://cloud.google.com/sql/pricing#storage-networking-pricing) |
| managed backup 사용40GiB | 40×.104 = **4.160000** | 동일 | [SQL backup 단가](https://cloud.google.com/sql/pricing#storage-networking-pricing), 증분 실사용은 아직 가정 |
| WAL/PITR | Cloud Storage WAL 추가 인스턴스 비용 **0** 조건 | 동일 | [Cloud SQL restore/WAL](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/restore). 디스크 WAL/DB 증가를 SSD 할당 안에 감시 |
| 월 복원 훈련4h | 앱(.04298286×4+1.04×4/730)+SQL(.0455×4+4.42×4/730) = **0.383849** | 앱 +SQL((.0537+3.75×.0091)×4+4.42×4/730) = **0.553149** | 위 compute/disk단가, private IP만·같은 zone·추가 public IP 없음 |
| **B/C 무료 차감 전·세전 합계** | **$93.53** | **$124.59** | A에서62.754976+3.90+5.52+.370931 제외 후 이6행 추가(반올림 전) |

Cloud SQL은 공개IP0·private IP+PSA만, 앱/DB 같은 zone으로 VM-DB 전송 별도0을 가정한다. [SQL 네트워크 표](https://cloud.google.com/sql/pricing#network-egress-pricing)(확인 2026-12-13)는 같은 리전 Compute Engine 전송 무과금 조건을 제시한다. 다른 zone/region·export·미연결 public IPv4·복제·HA·스토리지 auto-grow는 자동 무료가 아니며 도입 시 재계산한다. 서울 managed DB 전용안은 앱 medium을 small로 줄여도 약$15.69 절감에 그쳐 **무료 차감 전 세전 약$108.91**이고 아래 두 무료분/과세를 반영해도 상한을 초과하며 앱 RAM2GiB/공유0.5CPU 대가가 있어 추천하지 않는다.

### 10-2. 세금 포함100달러·조건부 추천 청구 모델

**상한 확정:** 인프라 항목296 질문e4542에 대한 오너 답e4545(2026-12-13)는 **세금 포함100 USD**다. R34 시점의 세금 범위 미정을 이 답으로 대체한다. 한국 청구지를 기준 가정으로 삼는다. [Cloud Billing South Korea](https://docs.cloud.google.com/billing/docs/resources/vat-overview)는 한국 사용료에 **VAT10%**, 공개 SKU 가격은 세금 별도임을 명시한다. [한국 청구 안내](https://support.google.com/cloud/answer/9334954?hl=en)는 한국 주소 계정의 **KRW 청구·10% VAT·지역통화 SKU/환산**을 설명한다(모두 확인2026-12-13). 따라서10%는 공식 세율이며, **실제 적용 계정/지역통화 SKU·환산·결제 수수료는 아직 미확인**이다. 아래 USD 모델을 실제 KRW 청구로 검산하고 총청구 환산액이100 USD 안인지 배포 전에 확인한다. 사후 환급/할인으로 최초 총청구액 초과를 상쇄하지 않는다.

**조건부 추천 청구 모델:** sellerOrder 전용 GCP 프로젝트1개를 제안하고, [Observability 공식 가격표](https://cloud.google.com/products/observability/pricing)(확인2026-12-13)의 **일반 Logging 유입 최초50GiB/프로젝트·월**, **uptime 최초100만 executions/프로젝트·월**만 차감한다. 프로젝트 전체(운영·감사·시험/복구·모든 sink/구성 포함)의 정상730h 로그5GiB·uptime13,140회, 보수744h 로그5×744/730≈5.096GiB·uptime13,392회가 각각 이 범위 안이라는 전제다. 로그 비용의 **감사30일 초과 보존2GiB×.01=$0.02**는 그대로 남긴다. 무료 대상이 다른 vended network logs는 초기 미사용이며, 일반 로그 무료분으로 덮지 않는다. 기본 무료분은 신규가입 크레딧/약정/Spot이 아니고 계정 공유 무료량과 구분한다.

| 청구 모델(모두 USD) | 730h 계산·합계 | 744h 보수 계산·합계 | 세금 포함100달러 예비비(730/744h) |
|---|---|---|---|
| A 추천·세전 실제 청구 모델 | 92.517906973−로그유입2.50−uptime3.942 = **86.075906973** | 전체730h 모델×744/730 = **87.726677792** | 다음 행 |
| **A +VAT10% 총청구 모델** | 86.075906973×1.10 = **$94.68** | 87.726677792×1.10 = **$96.50** | **$5.32 / $3.50** |
| B 공유·같은 두 무료분+VAT | (93.528337048−6.442)×1.10 = **$95.79** | (93.528337048−6.442)×744/730×1.10 = **$97.63** | **$4.21 / $2.37** |
| C 전용·같은 두 무료분+VAT | (124.594887048−6.442)×1.10 = **$129.97** | (124.594887048−6.442)×744/730×1.10 = **$132.46** | **초과 $29.97 / $32.46** |
| A 무료 미적용+VAT(채택 불가) | 92.517906973×1.10 = **$101.77** | 92.517906973×744/730×1.10 = **$103.72** | **초과 $1.77 / $3.72** |
| B 무료 미적용+VAT(채택 불가) | 93.528337048×1.10 = **$102.88** | 93.528337048×744/730×1.10 = **$104.85** | **초과 $2.88 / $4.85** |

744h는 VM/IP뿐 아니라 월1회4h 복원 훈련·상주 용량·호출까지 **모든730h 가정을744/730배** 확대하는 보수 비교이며 공급자의 월 단위 청구 규칙을 바꾼 것이 아니다. 프로젝트 무료 차감도744h는(2.50+3.942)×744/730=$6.565545205로 늘되 위 사용량이 무료 상한 이하다. 정상 감시10분/600s·실제3locations·직접 다운로드20GiB/730h(744h20.384GiB)는 유지한다. 무료 조건 적용을 확인하지 못하거나 프로젝트 전체 사용량을 증명하지 못하면 A/B는 상한 초과로 **실제 배포 차단**이다. 전용 프로젝트/무료 적용은 아직 생성·실측하지 않았으며, 첫 달 실제 SKU/무료 차감/세금/환산도 견적과 대조한다. 다른 프로젝트에서 반입하는 로그·복제 sink·기본 전체지역 감시를 자동 추가하지 않는다.

계정 공유형 무료분은 추천 계산에 섞지 않는다. Secret Manager 활성6버전·access10,000회/계정, Artifact Registry0.5GiB/계정, Monitoring custom150MiB/계정·read백만 시계열/계정은 각 공식 가격표상 적용 가능하나 실제 공유량 미확인이므로 **유료 custom/API $1.34·비밀 $0.75·registry $0.50를 그대로 계상**한다. 수동 KEK를 Autokey 무료로 간주하지 않고 서울 VM/PD/GCS에 미국 한정 무료분을 적용하지 않는다.

**무료 미적용 시 절감 대안 검토(추천 아님):** 지원되는15분(`period=900s`)·같은 실제3locations, 객체 직접 다운로드20→14GiB/730h로 줄이면 uptime730×60÷15×3=8,760회×.30/1,000=$2.628, 다운로드14×.12=$1.68다. A는92.517906973−3.942+2.628−(20−14)×.12=**$90.483906973 세전**, VAT10% 포함 **$99.53/730h**다. 744h는 세전×744/730=**$92.22**, VAT 포함 **$101.44**(다운로드14×744/730≈14.27GiB)로 초과하며730h도 여유$0.47뿐이므로 **100달러 충족안으로 채택하지 않는다**. 외부 탐지가 약30분 이상으로 느려지고 파일 허용량이 줄어드는 대가가 있다. 내부 생존/백업 경보는 유지하고 줄인 전송을 VM/다른 유료 경로로 옮겨 맞추지 않는다. 무료 조건 불성립 시 새 크기/용량·운영 대가를 재설계해 오너에게 다시 수렴한다.

- 클라우드 소계 밖: 기존 결정의 문자·알림톡·Apple·도메인 별도 원칙을 유지한다. GitHub Actions/macOS 초과/유료 플랜, 본인 확인/메일, 운영 인건비/온콜, Mac 전력·인터넷/로컬 백업도 외부 서비스 원가로 따로 수렴하며 미확정 단가를0으로 만들지 않는다. 서비스 AI 유료 API는0(판매자 구독은 외부 개인 비용)이다. **GCP 지원료/결제 수수료 등 추가 청구가 발생하면 총액/환율 예비비 안에 넣고 재승인**하며, 포함 의미 미정을 이유로100달러를 넘는 추천을 쓰지 않는다.
- 상주 staging은 현재0이다. 배포 전 필요한 토스 시험 환경을 별도 키/IP로 격리해 **명시된 시간만** 승인한다. 동일 A급 임시 VM+PD+IP8h 예시는(.08596572+.005)×8+(1.04+3.90)×8/730≈**$0.78 세전/$0.86 VAT포함**+실제 객체/전송/로그이며 총액 예비비를 사용한다. IP 미연결은.01/h·디스크도 계속 과금된다. 생산 데이터 복사 금지. 반복 staging/더 긴 복원은 월 총청구를 다시 계산한다.

### 10-3. 예산 경보·사용량 통제·재설계

Cloud Billing의 sellerOrder 전용 프로젝트 전체(모든 서비스·시험/복구 포함)에 **세전88 USD 상당 KRW alerts-only 월 예산**과50/80/90/100% 실비·예상100% 경보를 설계한다. 과세 전 수학상 한도100/1.10≈**90.91 USD**보다 낮게 두며, 경보의 세금/통화 포함 범위를 실제 계정에서 확인하고 **VAT 포함 총액·KRW 환산 예측을 별도로 대조**한다. 88×1.10=$96.80이며 환율/수수료·사용량 증가 여유도 이 안에서 관리한다. 경보는 결제를 막는 장치가 아니며 지연/누락 가능성이 있다([예산 문서](https://docs.cloud.google.com/billing/docs/how-to/budgets), 확인 2026-12-13). 이번 작업에서 설정하지 않았다. 무제한 사용에도100달러가 보장된다고 쓰지 않는다.

| 예산/용량 정책 제안 | 초과 때 조치·담당 |
|---|---|
| 고정 자원 VM1/IP1, 부팅20/DB30GiB, DB auto-grow/Cloud SQL/유료 API 자동 생성 없음 | DevOps/IaC diff·오너 승인으로만 변경. 런타임 IAM에 자원 생성/크기 변경 없음 |
| DB 실제10GiB·디스크70% 경고/85% 차단 검토, 월 행·인덱스 증가와 **5년 보존 누적** 산정 | DB/개발 총괄이 쿼리/용량·보존 구현을 검토, 기록을 조기 삭제하지 않고 증설/DB 전환과 상한 재설계 |
| 파일20/기타10/백업240GiB, 월 A10만/B50만 요청, 파일 상한·동시1·tenant quota·인증/다운로드 rate limit | 전체 월 합계+일별 증가 감시, 80%에 새 대용량 업로드/공개 배포 확대를 보류하고 예상 전송량 재계산. 업무 기한/개인정보 삭제/필수 백업을 비용 때문에 임의 중단하지 않음 |
| VM egress10GiB·직접 객체20GiB, 중국 등 더 비싼 목적지는 별도 견적 | 불필요 재다운로드·봇/미인증 요청·큰 응답 근본 원인 수정. 공개 배포물도 제한/서비스 재설계 대상, 공격/급증 비용이 상한을 넘을 위험은 남음 |
| 프로젝트 전체 로그5GiB/730h(744h5.096)·uptime13,140/13,392회, custom5MiB·cardinality/retention 상한, reg5GiB, KMS10만·secret1만 access·활성 버전 수 제한 | PII/감사/가림 실패 신호를 삭제해 숨기지 않음. 프로젝트별 두 무료분의 실제 적용/전체 사용량을 검증하고, 중복 sink/상세 debug·불필요 샘플·오래된 안전한 이미지부터 줄여 월견적 갱신 |
| A는 세전88달러 예산의80%를 이미 넘으므로 **80%는 정상 예산 경고**다. 예상 세전88 초과/세금·환산 포함 총액98 초과/예비비$2 미만/기준 사용량20% 증가/무료 조건 변경 때 추가 재설계 | DevOps가 당일 개발 총괄/오너에게 비용 원인·줄일 안·운영 대가 보고. 무승인 자동 VM 정지/결제 해제로 업무·삭제를 중단하지 않음 |

RTO4시간·RPO5분 미달, 복구 담당 부재, WAL5분 지연 반복·백업240GiB 초과, 메모리80% 지속·예정 Job p95지연60초/수집+5분 반복, 실제 KRW 월견적/31일·VAT 포함 환산 총액100달러 초과 또는 무료 적용 미확인이면 배포/확대를 보류하고 A↔B/C·예산/가용성 목표를 재설계한다. 정상 유지보수도 복구 백업을 줄이는 방식으로 비용을 맞추지 않는다.

## 11. 배포 전 확인할 증거·문서 검증

다음은 **P3/P4/P5 계획**이며 이번 문서 변경으로 실측 완료가 되지 않는다.

1. 로컬 web/worker/PG17·Mac 실행기 기능, 동일 Job 계약·10초 tick·중복 선점/강제 종료·예약 따라잡기·쓰기 격리. 오너 사용 중 백업/삭제·키 비노출, 로컬 토스 출구 등록/허용 GET과 승인된 쓰기 범위를 별도 기록.
2. amd64 이미지의 web/worker/migrate 기동·같은 SHA/계약 판 health, Caddy HTTP/WSS 경로·재연결·drain·OS 패치/재부팅. 기존 ARM CI 녹색으로 GCP amd64 배포 검증을 대신하지 않음.
3. 실제 GCE에서 web/Caddy/PG의 메타데이터/비밀/KEK 접근 거절, worker 성공, 내부 호출 tenant/목적 검증, non-root/공개 포트/SSRF/로그 합성 비밀 검출. WIF는 main 지정 워크플로만 성공·다른 branch/PR/다른 workflow 거절.
4. KST 창 경계·시작=끝422·창 밖 점검 없음·T−60 창 밖/T 창 안 한 번, `confirmation_until = not_after + 5분` 초과 후 결과확인필요/계정 격리·자동 재할당/재개 없음·로컬 AI 원격 실행 없음. 기존 정책/API/Job 필드는 유지.
5. 대표 부하·메모리/CPU/IOPS·PG 연결/VACUUM·WAL 생성/업로드·파일 상한·수집+5분·접속 중 긴급 알림1분 실측. 모델10GiB/240GiB·호스트8GiB가 충분하지 않으면 재설계.
6. 격리 복원에서 3절 전 과정과 실제 RPO/RTO·비용 측정. 원장 미가용 때 개방 거절·옛 generation/서명·속도 예산 보수 처리·가림/DEC-035/다중 파일/백업 잔존 파기·키 복원·외부 중복 쓰기 없음. 실패를 복구 성공으로 쓰지 않음.
7. 도메인 확정·소유 확인·DNS/TLS/WSS·유지보수/당번·세금 포함100달러의 실제 KRW 견적/31일 원가/프로젝트별 무료 적용 확정. 토스 테스트 앱·staging/운영 각각 예약 IP 등록·GET/미등록 실패·재배포/정지/재생성 IP 유지·토큰 재사용·외부 판매자 계약. 자원/IAM·실데이터 이관·실호출/배포는 정확한 대상의 오너 승인 후 DevOps 수행.

**검증 등급:** 최초 draft-5의 V1 링크·단가/수식·AWS 잔재·기획/Job 불변 검증은 이전 고정판의 기록이다. 이번 검토 수정은 **uptime 주기/실제 locations·관련 수식/그림·세금 포함 상한/프로젝트별 무료 조건·730/744h 총액/예비비·R34 순서와 위키 변경에 한정한 V1**이며 전수 재검증은 하지 않는다. 새 head의 기존 CI 7잡과 run headSha 일치를 확인한다. **병합 직전 V2 1회**는 개발 총괄이 CI_PLAN G2와 새 고정판 DevOps 구축 가능성/개발 총괄 검수를 확인하며, **TECH_SPEC·CI_PLAN·amd64 CI 수렴은 INFRA 제안판 병합 뒤 T277-22**로 분리한다. 문서 모드 CI 성공은 코드/이미지/DB/복구 시험 통과가 아니다. 결과·run URL/headSha는 PR 본문에 남긴다. 작업자는 병합/자원 생성/P5 실행을 하지 않는다.

## 12. 입력 불일치·R34 순서·위키 반영

**확정 순서(개발 총괄 R34,2026-12-13):** 이 INFRA draft-5 **제안판**의 새 고정 head를 DevOps가 구축 가능성 검토→그 head CI7잡 녹색·개발 총괄 검수/V2 확인→개발 총괄이 이 PR 병합→**T277-22에서 TECH_SPEC·CI_PLAN·amd64 CI 수렴**이다. 관련 계약을 먼저 모두 갱신해야 이 제안판을 병합할 수 있다는 순환 선행을 두지 않는다. 최신 오너 답e4545의 세금 포함100달러를 제안에 반영하며 실제 계정 견적/무료 적용 검증은 배포 전 조건이다. 이 제안 문서의 작성·검토·병합은 진행한다. 실제 자원 생성/배포는 로컬 기간 후 후속 수렴·운영 검증·오너의 별도 승인 전까지 금지한다.

### 12-1. 남의 파일 후속(직접 수정 없음)

| 파일·담당 | 바꿀 구체 내용 | 해소 시점 |
|---|---|---|
| `TECH_SPEC.md` 5-1·5-2·5-3·5-4 / 개발 총괄 | AWS EIP→GCP 예약 regional IPv4, EC2→E2 amd64, RDS→A PG17/B·C Cloud SQL 선택, S3→GCS·Secrets/KMS→Google 제품, 배포 ECR/SSM→Artifact Registry/WIF/IAP. 이미지 하나/명령 둘·라우팅·PG Job·정책 유지, 원가/복구는 본 문서 링크 | **이 제안판 병합 뒤 T277-22**, 실제 자원/배포 전 |
| `CI_PLAN.md` 2~4·4-1 / DevOps | ARM64만인 운영 build를 amd64 네이티브 또는 검증된 다중아키텍처로 교체, GCP 이미지 게시/배포/WIF attribute 조건·IAP 관리·Google Audit Logs·서비스 계정 권한·음성 시험. AWS audience/ARN/조건 JSON/SSM/IMDS 표현·별도 staging·도메인 시점 갱신, **일반 workflow_ref/재사용 job_workflow_ref** 구분, Free A안의 G1~G6 유지 | **이 제안판 병합 뒤 T277-22**. 워크플로 영향도 DevOps 별도 PR, 실제 자원/배포 전 |
| `DB.md` 10.2~10.4 / DB 작성자·BE·DevOps | **draft.6의 정책 미정 해소/KG-08 해소를 인수 완료**. 과거 AWS 후보는 역사 표시됨. 새 자체 PG/Cloud SQL·RPO5분/RTO A4h B/C2h 제안과 §3-3 최종 잔존 설계를 수렴. 물리 구현/실제 파기는 T277-26(선행 T277-19·24), GAP-11은 독립 미정 | 해당 DB 구현/운영 승인 전 |
| `API.md`·`openapi.yaml`의 로컬/파일 provider 표현 / API 작성자 | 제품에 노출되는 AWS 고유 표현이 있으면 provider 중립 의미 또는 GCP 실제 구현과 대조. 파일 DTO·TTL·Job 봉투·불명확 쓰기/외부 API 정책은 유지 | 이 제안판 병합 후 영향 수렴, 해당 API 구현·실제 자원/배포 전 |
| `TECH_REVIEW.md` 인프라 조건 / 개발 총괄 | 이전 AWS draft-4/R24 검토는 역사. 이번 GCP draft-5 새 고정판의 DevOps 구축 가능성/개발 총괄 검수는 병합 전, 연관 계약 갱신/전체 수렴은 후속으로 구분 | **이 제안판 검수는 병합 전**, 다른 계약 갱신·수렴은 T277-22 |
| `wiki/decisions.md`·`wiki/log.md` / 페이지 주인 서비스 기획 총괄·원장 도구 | R34가 이 PR에 명시 허용한 인프라 결정행과 대기 위키줄만 반영(12-3절). 다른 정책/페이지는 수정하지 않음 | 같은 PR. T277-20 원장 종료는 병합 뒤 코디네이터 |

### 12-2. 미확인·검토 필요

- **오너/개발 총괄:** **세금 포함100 USD는 항목296 오너 답e4545로 확정**. 남은 것은 실제 한국 계정/KRW SKU·환산·결제 수수료/GCP 지원료의 총청구 반영, 외부 서비스 원가 수렴, 복구/서비스 가용성 목표·유지보수 창/운영 담당이다. 전용 프로젝트의 두 무료분을 적용한 A도744h 여유$3.50로 작고 운영 부담이 큰 조건부 추천이다.
- **DevOps/DB:** A 구축 가능성·사본별 원 기한+7일 실제 소멸·Cloud SQL 일별 purge·삭제 인스턴스/수동백업·repository 암호/KMS/원장 복원, exact software/minor/digest·CPU/디스크 성능·필요 custom metric bytes·DB/WAL/파일 5년 증가·프로젝트별 두 무료분 적용/전체 사용량·공유계정 무료 미차감·전용 프로젝트 실제 KRW 견적. **KG-08 정책 미정은 draft.6으로 해소**, 물리 구현/실제 재파기 시험은 T277-26에 남음. B/C 지원 tier/extension/zone 조합은 생성 전 재확인.
- **오너/커넥터:** 로컬 현재 출구 IP 등록 여부/실호출 증거, 토스 테스트 앱/IP 등록 수·변경 반영 시간·통합솔루션 계약, 쓰기 테스트 주문/권한. 최신 로컬 기획은 실호출 의도를 확정했지만 네트워크 성공을 증명하지 않는다.
- **기획/API/DevOps:** PR #10으로 로컬 공급사 포털은 같은 Wi-Fi 시험만·1단계 공급사 알림은 카카오톡 공유만 확정. **배포 전 재판단**할 알림톡/SMS/메일·OTP 문자/본인 확인·업체 단가/발신/멱등·웹훅은 미정. 도메인은 배포 직전 확정. 미정 경로를 비용0의 완성 기능으로 보고하지 않음.
- **개발 총괄:** 이전 협의 R12/R13/R14/R24·TECH_REVIEW C-01·C-10~12는 [draft-4 고정 이력](https://github.com/tom783/sellerOrder/blob/da827fb/docs/contracts/INFRA.md)에 남아 있다. 6·7절 정책/프로토콜은 인수했지만 **GCP·자체 PG·새 복구 제안에 대한 동료 검토는 아직 아니다**. DevOps 구축 가능성·DB/API 정합성 교차 검토 연결은 코디네이터 담당이다.

### 12-3. wiki 결정 반영(R34 명시 추가 범위)

`wiki/decisions.md`의 기존 실행 구조(DEC-003·020)·저장소(DEC-028) 행은 유지한다. 검토한 고정판에는 AWS/클라우드·상한·로컬 기간의 대응 행이 없으므로 기존 결정을 지어내지 않고 **Google Cloud·세금 포함 월100 USD·로컬 우선·도메인 배포 직전** 새 결정행 하나를 R34 명시 요청으로 같은 PR에 기록한다. 구체 VM/DB/복구는 제안이고 실제 KRW 환산/수수료·지원료는 배포 전 검증으로 적는다. 근거는 [PR13](https://github.com/tom783/sellerOrder/pull/13)·개발 항목277·R34 및 인프라 항목296 질문e4542/오너 답e4545(2026-12-13)다. 세금 미정 문구는 이 최신 답으로 대체한다. 페이지 주인은 서비스 기획 총괄이며 다른 위키 정책은 수정하지 않는다.

`wiki/log.md`는 `/Users/hellground/.orca/work/work project wiki-flush sellerOrder --into /Users/hellground/orca/workspaces/sellerOrder/T277-20-GCP-infra`로만 원장 대기줄을 반영하고 생성 diff가 대기줄인지 확인한다. 수동으로 쓰거나 T277-20/#291을 닫지 않는다. 실행/대기줄/미커밋 결과는 PR 본문과 결과 보고에 남긴다.

### 12-4. 핵심 가치·범위 끝 점검

- [x] 상품→옵션→판매처별 판매의 업무·기록·권한/파일 관계를 유지, 인프라 사정으로 판매처 중심 흐름/새 정책을 만들지 않음.
- [x] 급한 상품 업무·외부 쓰기 불확실성을 숨기지 않으며 PC 알림/기한/브라우저 속도 계약 유지.
- [x] 미확인 비용/성능/복구/로컬 IP 성공을0·완료·보장으로 표시하지 않음.
- [x] 주문5년/탈퇴·PII·다중 파일·백업 파기를 비용 때문에 완화하지 않음. DB/API schema·Job 계약/승인된 상태 전이를 직접 수정하지 않음.
- [x] 현행 제품/권한/리전/endpoint/단가에 AWS 자원을 남기지 않음. AWS 명칭은 이전 판 출처·폐기/이관 비교 문장에만 표시.

이 문서/초안 PR 완료는 제안 계약 재설계 결과다. 실제 GCP 구축·복구/부하 실측·배포/도메인 등록·토스 등록은 완료하지 않았다. 개발 총괄이 새 고정판의 검토·CI/V2 뒤 제안판을 병합하고, 이후 T277-22가 연관 계약/amd64 CI를 수렴한다. 작업자는 병합하지 않으며 원장 T277-20·항목#291 종료도 코디네이터에게 남긴다.
