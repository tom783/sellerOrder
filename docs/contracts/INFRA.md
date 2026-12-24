# sellerOrder 1단계 인프라 계약

> 판: **INFRA-draft-6** · 작성: 인프라 · 원장 **T277-52** · 상위 개발 #277 / 연락처 KEK 항목 #318 · 확인일: **연락처 KEK 공식 자료·R82/R83/R84 수렴 2026-12-14 KST**
> 상태: **연락처 전용 KEK 설계 입력 채택, 문서 PR 검수·소비 계약 반영 대기**. 토스·릴리스·연락처 **3키·과금 6버전** 보수 모델이다. 자원 생성·결제·클라우드 API 변경·IAM/비밀 변경·실회전·배포·복구 시험은 0건이다. 설계 채택은 오너의 자원·비용 승인이 아니다. 이전 GCP draft-5의 R36/R37 조건과 AWS 검토 이력은 아래에 보존한다.
> 오너 결정(2026-12-13, T277-20 입력): **Google Cloud, 1단계 클라우드 월 세금 포함 100 USD 상한, 운영 전까지 로컬 기능 시험·오너 사용·고도화, 도메인은 배포 직전 확정**. 상한의 세금 포함은 인프라 항목296 질문e4542의 오너 답e4545로 확정됐다. VM·DB 방식·RTO/RPO는 제안이며 한국 청구지·실제 KRW 견적/환산은 배포 전 검증 조건이다.
> 원화 예산 기준 보완: **T277-49 · 오너 결정 2026-12-14, item:297**. 10-2절에 사용월별 기준환율·원화 상한 규칙과 배포 전 기록 양식을 반영했다. 실제 사용월·환율·원화 상한은 미확인이다.
> 이번 입력: 최신 main **`cac8985b8e608896fcc61ec59c906f51d318c299`**, 예산 [PR50](https://github.com/tom783/sellerOrder/pull/50) 병합 `2e43d07b320387ad97e43c971bfa717a73e6434f` → 명명 [PR51](https://github.com/tom783/sellerOrder/pull/51) 병합 `b802af844619440e5a8484a80f5494b92200abbe`를 GitHub MERGED·원장 완료·main 조상 관계로 확인했다. **2-3절 `T277-53-namespace-1`과 10-2절 원화 예산 규칙은 보존**한다. 입력 파일 판·SHA256, 조사 r3·R82/R83/R84, 대안·후속 소유자는 [연락처 KEK 결정 근거 CONTACT-KEK-1](../decisions/SUPPLIER_CONTACTS_KEK.md)에 고정한다.

> **T277-110 정렬(2026-12-23):** 아래 과거 draft-5/6 입력과 수렴 이력은 역사 기록이다. 알림·연결 거래의 현재 범위는 [기획 PR #112](https://github.com/tom783/sellerOrder/pull/112)(병합 `6dcab03`), DEC-043과 [API PR #119](https://github.com/tom783/sellerOrder/pull/119)(병합 `c9f2d19`), [API PR #122](https://github.com/tom783/sellerOrder/pull/122)(병합 `2f4711c`, T277-105 R185), [DB §19.10·§19.13](DB.md)을 `origin/main` **`10369a624b8a068402850ad64174933cc36d992c`**에서 대조한 4·6·9·11·12-6절이 우선한다. 문서 계약이며 구현·기기 전달·운영 개방 승인이나 실증을 뜻하지 않는다.

> **T277-148 정렬(DEC-045):** Mac 실행기와 브라우저 방식·로컬 AI는 1단계에서 만들지 않고 다음 버전으로 미룬다. 아래 실행기 계약은 다음 버전의 기준으로 보존하며 1단계 구현·시험의 근거로 쓰지 않는다. 서버 API 작업에도 적용되는 임대·요청 한도 신호·읽기 처리 기한·쓰기 뒤 재조회는 1단계에 유지한다.

## 1. 범위·입력 판·로컬 우선

**draft-6 범위:** 이 워커의 `T277-52-contact-kek` 작업공간·`tom783/T277-52-contact-kek` 브랜치에서 INFRA·연락처 결정 근거·R84가 허용한 위키 결정행 하나·도구가 flush한 위키 기록만 수정한다. DB/API·LOCAL·TECH_SPEC·CI_PLAN·코드·배포/CI 파일은 수정하지 않는다. 아래 착수 경로·입력 표·해시는 **T277-20/draft-5의 역사 입력**이며 이번 최신 소비판이나 후속 구현 완료로 읽지 않는다. 이번 입력 원본은 위 CONTACT-KEK-1의 동결 표다.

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

검토 입력은 PR13 고정 head **`c140fc87c0f1992283e5f58b445edd47a495255c`**와 DevOps **R36(문서 병합 차단 없음·조건부 구축 가능)**, DB 작성자의 **R37 유효 답(2026-12-13 23:48 KST)**이다. 이번 보완은 이 의견의 배포 전 조건을 설계에 연결하며 운영 승인·실증 완료를 뜻하지 않는다. 물리 통합 실증의 범위/담당/완료 기준 배정은 개발 총괄의 **T277-29(선행 T277-20)**에 연결한다. 원화 기준은 **T277-28/인프라 item:297의 오너 결정(2026-12-14)**으로 확정되어 T277-49에서 10-2절에 반영했다. 규칙 확정은 사용월별 자료 확인·실증·배포 승인을 뜻하지 않는다.

### 1-1. 지금과 배포 직전의 단계

| 단계 | 실행 위치·가능 범위 | 다음 단계 조건 |
|---|---|---|
| **현재: 로컬 시험·오너 사용·고도화** | 오너 Mac에 web·worker·PG17·로컬 파일/비밀 대체 구현. 같은 이미지/명령 계약을 시험한다. Mac 실행기는 다음 버전이다(DEC-045). GCP 자원·예약 IP·도메인 생성 없음 | 합성 데이터로 기능·모의 연동을 먼저 확인. 실데이터는 3-6절의 PGDATA·파일·로컬 사본 잔존 검증 뒤에만 사용하며, 미충족이면 합성 데이터만 사용. 잠자기/전원·공유기·인터넷 단절로 서버 예약과 외부 접근이 멈추므로 상시 서비스/SLA가 아님 |
| 로컬 외부 기능 | 최신 기획 0절은 오너가 기존 인증 키로 토스 실호출을 의도함을 명시한다. **현재 로컬 출구 IP의 등록·성공은 미확인**이며, GCP 예약 IP라고 부르지 않는다. 실제 관찰 IPv4·토스 등록 상태·키 권한 확인 후에만 허용 GET, 쓰기는 별도 오너 승인. CI/미리보기는 모의 서버만 | 구매자 주문서 공개 링크는 이 기간 열지 않음. 공급사 포털·카카오 공유에 관한 이전 판은 DEC-041·DEC-043으로 대체됐다. 연결된 상대는 같은 판매자 계정 체계이며 미가입 거래처는 기본 발주 파일 내려받기만 제공한다. 판매자 OS 알림은 9-1절의 웹 푸시만 해당한다. 임의 터널/공개 도메인·업체 가입으로 우회하지 않음 |
| **향후: 배포 준비** | DevOps가 이 판 구축 가능성 검토, 개발 총괄이 DB/API/TECH_SPEC/CI_PLAN을 수렴. 배포 직전 도메인/소유·DNS·TLS·원가·운영 담당/유지보수 창 확정 | 11절 성능·복구·보안·토스 IP/실호출 증거와 오너의 정확한 자원/비용/배포 승인. 문서 채택이 자원 생성 승인은 아님 |

### 1-2. 원가·용량 가정(실사용/처리량 보장 아님)

오너 1명→시범 수 명을 시작점으로 하되 이전 판 비교용 부하 **판매자 20명·웹 동시 50명·주문 2,000건/일(60,000/월)·상품/옵션 20,000개**까지 P4 시험한다. 이전 판의 실행기 20대 가정은 다음 버전의 비교 기준으로만 남긴다(DEC-045). 상품별 예약·토스 호출 빈도는 6절/API 계약이며 이 숫자를 보장하지 않는다. 자체 DB의 **행+인덱스 합계 10GiB 이하**, DB 디스크 30GiB(로컬 WAL/임시 여유 포함), 파일 20GiB, 기타 객체 10GiB, 인터넷 전송은 VM 10GiB+객체 직접 다운로드 20GiB/월로 제한해 산정한다. 5년 주문 기록의 누적량은 현재 미실측이므로 10GiB를 5년 보존 용량으로 해석하지 않는다.

DB 백업은 일별 독립 full 최대 10GiB×7=70GiB, WAL은 `archive_timeout=60s`에서 기본 16MiB 세그먼트를 분당 하나 채우지 않고 내보내도 **16MiB×60×24×7=157.5GiB**, 관리 여유 12.5GiB, 합계 **240GiB**를 비압축 상주 예산으로 잡는다. 압축 절감으로 상한을 맞추지 않는다. 분당 여러 세그먼트가 생기면 이 예산을 넘을 수 있다. 실제 WAL 생성량·7일 객체 합계·인덱스 증가를 측정해 배포 전에 다시 계산한다([PG17 WAL/PITR](https://www.postgresql.org/docs/17/continuous-archiving.html), 확인 2026-12-13).

## 2. GCP 구성 후보·구성도·네트워크

**조건부 추천 A: 서울 Compute Engine 1대에 앱+PostgreSQL17, 예약 외부 IPv4 1개, sellerOrder 전용 GCP 프로젝트.** 10절의 프로젝트별 상시 무료 로그/uptime 두 항목만 반영하고 한국 VAT10%를 포함한 총청구 모델은 **730h $95.92 / 744h $97.75**, 100달러 예비비는 각각 **$4.08 / $2.25**다. S2의 요청 예산을 상향한 값이며 물리 재작성/통합 실증의 비용은 아직 미확정이므로 최종 운영 비용의 상한 충족 판정은 아니다. 실제 계정·KRW SKU/환산·전용 프로젝트 전체 사용량과 무료 적용을 배포 전에 검증하지 못하면 배포를 차단한다. 무료 차감 전 세전 A $93.64는 비교 기준이며 세금 포함 상한 충족액이 아니다. 운영자가 매일 백업을 확인하고 매월 복원 시험을 수행한다는 조건은 유지한다. 같은 두 무료분/과세 모델의 B는 **$95.93 / $97.77**이나 DB1.7GiB·공유 CPU·SLA 제외·작은 여유 때문에 부하 시험 없이 채택하지 않는다. 전용 코어 C는 **$130.10 / $132.60**로 초과다. 어느 안도 단일 앱 호스트의 고가용성을 제공하지 않는다.

### 2-1. 읽는 순서와 실제 구성 요소

실선은 데이터, 점선은 관리/조건부 경로다. **현재 로컬과 향후 GCP는 동시에 운영 중인 환경이 아니다.** 그림은 A 제안이며, B/C는 ⑤를 Cloud SQL로 교체하고 앱 VM을 축소한다.

```mermaid
flowchart LR
  subgraph L[현재 · 오너 Mac · 로컬 우선]
    L1[① 로컬 서비스 · 기능 시험/오너 사용<br/>Mac 1대 · web/worker/PG17 · 현재]
  end
  L2[② 실행기 · 브라우저/로컬 AI<br/>Mac 1대 · Electron/Playwright · 다음 버전]
  L2 -.->|다음 버전 작업/결과 · 인증 HTTPS, 신호 WSS| L1
  U[판매자 PC/공급사 단말<br/>화면·포털 사용 · 향후]
  T[토스쇼핑 API<br/>등록된 출구만 허용 · 외부]
  subgraph G[향후 GCP 서울 asia-northeast3 · 모두 제안/미승인]
    IP[④ 예약 외부 IPv4 1개<br/>공개 TLS/토스 고정 출구 · 제안]
    subgraph H[공동 장애/신원 경계 · VM 1대 · 서비스 계정 1개 · 제안]
      W[③ 앱 서버 · 화면/예약/관문<br/>E2 x86 VM · Caddy/web/worker · 제안]
      D[⑤ 업무 원본/백업<br/>PG17+pgBackRest 커스텀 이미지 1개 · 제안]
      W -->|SQL/Job · 내부 TCP5432| D
    end
    S[⑥ 파일/백업/회수 원장/상태<br/>Cloud Storage 5버킷 · 제안]
    K[⑦ 비밀/키<br/>Secret Manager 10개/12버전<br/>KMS 토스·릴리스·연락처 3키/과금6버전 · 제안]
    O[⑧ 감시/감사<br/>Logging/Monitoring · 제안]
    R[⑨ 배포 이미지/관리<br/>Artifact Registry/WIF/IAP · 제안]
    IP -->|요청/응답 · TCP443| W
    W -->|토스 요청 · 예약 IPv4로 송신| IP
    W -->|객체/암호문/원장 · HTTPS443| S
    D -->|백업/WAL/expire · PG 안 pgBackRest HTTPS443| S
    W -->|비밀 접근/DEK 감싸기 · 공유 VM 신원 HTTPS443| K
    D -.->|같은 VM 토큰 · 비밀/KMS 권한도 공유 HTTPS443| K
    W -->|가린 로그/지표 · HTTPS443| O
    O -.->|외부 health · 600s/실제 3 locations · HTTPS443| IP
    R -.->|SHA 이미지 pull/배포 · HTTPS443, IAP TCP22| W
  end
  U -->|화면/작업 · HTTPS443/WSS| IP
  L2 -.->|다음 버전 서버 연결 · HTTPS443/WSS| IP
  IP -->|토큰/조회/쓰기 · HTTPS443| T
  L1 -.->|로컬 출구 등록 확인 후 별도 승인된 호출 · HTTPS443| T
```

| 번호·목적 | 제품·대수·소프트웨어·실행 위치 | 상태·멈출 때의 영향 |
|---|---|---|
| ①② 로컬 서비스/실행기 | 오너 Mac 1대의 별도 프로세스/개발 컨테이너, PG17·web·worker. 실행기는 다음 버전(DEC-045). 소프트웨어 버전은 lockfile/TECH_SPEC 소유 | 로컬 서비스는 현재 단계이며 기기 전원/수면 시 멈춤. 로컬 파일·백업을 클라우드 복제로 오인하지 않음 |
| ③⑤ 앱/DB | **Compute Engine `e2-standard-2` 1대**, x86_64/amd64, 비 Spot·온디맨드, **2 vCPU/8GiB**, `asia-northeast3-a` 후보. Ubuntu 24.04 LTS 일반 이미지(Pro 아님), Docker Engine/Compose + Caddy + 서버 이미지 하나·명령 둘(web/worker), **PG17+pgBackRest 커스텀 이미지 컨테이너 1개**. 호스트 systemd timer가 그 안의 backup/expire를 실행하고 archive_command도 같은 이미지 안에서 실행한다(3-4절). 부팅 `pd-standard` 20GiB + DB `pd-balanced` 30GiB 별도 1개, DB PD 자동 삭제 끔 | 제안. OS·VM·zone·디스크·메모리 고갈이 앱+DB를 함께 중단. 디스크를 나누어도 호스트 이중화 아님. 앱 총 3GiB·PG 3GiB·OS/백업 2GiB 예산은 실측 후 조정. VM 서비스 계정은 하나이며 worker·PG/백업이 권한 합집합을 공유한다. PG exact minor/이미지 digest·Caddy/호스트 패키지는 구축 시 핀하고 pgBackRest 판은 backup/restore/expire에 일치시킨다 |
| ④ 출구/진입 | 서울 **regional static external IPv4 1개**, Premium Tier, VM NIC에 직접 연결·기본 인터넷 경로 | 제안. VM 재배포 때 해제 금지. 도메인과 별개. NAT/LB/Cloud Armor/CDN/VPN은 0개 |
| ⑥ 목적별 저장 | 서울 Standard regional Cloud Storage **5버킷** 가정: 민감 파일, 실행기 배포물(다음 버전), DB 백업/WAL, 회수·가림 제어 원장, IaC 상태. flat namespace·객체 ID·역할별 권한 | 제안. 실행기 배포는 1단계 범위가 아님. VM/zone 밖 저장이나 서울 리전 밖 DR 아님. 제어 원장 없으면 복구 개방 금지, 상태 버킷은 런타임 접근 금지 |
| ⑦ 비밀/키 | 서울 사용자 관리 복제 Secret Manager(4절 10개 비밀·활성 12버전 가정, 연락처 슬롯 0), Cloud KMS 서울 key ring 하나·SOFTWARE **3키·과금 6버전** 보수 가정(토스/릴리스/연락처 각 2버전) | 제안. 2버전/키는 강제 상한이 아니며 종료 지연·3버전 이상은 재견적/승인 대상. KMS/IAM 불가면 연락처 필수 투영도 503. 지역 장애를 키 복구로 해결할 수 없음 |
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
| worker→승인된 웹 푸시 공급자, worker 시작 | TCP443 HTTPS | 등록 시와 실제 발송 직전 목적지 허용 목록을 검증하고 사설/내부 목적지 및 발송 리다이렉트를 차단한다. 발송 주체는 worker만; 실제 운영 규칙 설정과 실증은 T277-121 |
| 호스트/worker/PG 백업→⑥⑦⑧⑨, 필요한 프로세스가 시작 | TCP443 HTTPS Google APIs/Artifact Registry | 객체·키·비밀·로그·이미지. Google 관리 DNS/시간 서비스는 필요한 내부 경로만. 반환 트래픽은 stateful 허용 |
| web/worker→⑤, 앱 시작 | 내부 bridge TCP5432, DB 사용자별 권한+서버 인증 TLS | 같은 VM 내부만. VPC/공개 NIC에 5432 publish 금지. migration/복구는 별도 일회성 역할 |
| web→worker, web 시작 | 전용 bridge 내부 HTTP, 서비스 포트는 배포 설정에서 고정 | 공용 Caddy 라우트 없음. non-root, docker socket·host network·NET_ADMIN 없음 |
| DevOps/GitHub 배포→IAP→VM, 관리자가 시작 | 관리 클라이언트 HTTPS443, VM ingress TCP22 **`35.235.240.0/20`만** | OS Login·MFA(사람)·최소 권한/기간. 전체 인터넷 SSH 차단. IAP는 전용 LB를 요구하지 않는 TCP 관리 경로 |
| worker·PG/백업→VM metadata, 해당 컨테이너 시작 | 고정 bridge/endpoint에서 `169.254.169.254:80` HTTP만 제안 | VM 서비스 계정 토큰 획득. web/Caddy 및 다른 컨테이너는 거절. 별도 프로세스 신원 아님 |
| B/C의 앱→Cloud SQL, 앱 시작 | private IP의 TLS5432, 같은 서울 zone 후보 | 공개 DB IP 없음, private services access(PSA)·할당 내부 주소·VPC peering 설계. PSC 유료 endpoint나 NAT를 자동 추가하지 않음 |

나머지 ingress는 차단한다. **VM 서비스 계정은 하나**이며 metadata를 쓰는 worker와 PG/백업은 **같은 토큰/권한 합집합**을 얻는다. web/Caddy는 metadata·토큰 전달/범용 프록시를 거절하고 정상 처리용 제한 DB 자격만 tmpfs로 주입한다. 호스트 bootstrap/에이전트도 같은 VM 신원의 공동 경계다. 컨테이너별 별도 클라우드 신원이라고 표현하지 않는다([GCE 서비스 계정](https://docs.cloud.google.com/compute/docs/access/create-enable-service-accounts-for-instances), 확인 2026-12-13).

**네트워크 제안(S1):** [Ubuntu 설치 기준](https://docs.docker.com/engine/install/ubuntu/)을 대조해 Ubuntu24.04에서 Docker **iptables backend + 지원되는 iptables-nft frontend**를 우선 후보로 두고, 고정된 전용 bridge/컨테이너 endpoint를 기준으로 metadata 허용 대상을 worker·PG로 한정한다. non-root·host network/docker socket 미노출·NET_ADMIN/NET_RAW 제거를 함께 검증한다. [Docker iptables](https://docs.docker.com/engine/network/firewall-iptables/)에서는 `DOCKER-USER`가 Docker FORWARD 규칙보다 먼저 처리되지만, [native nftables backend](https://docs.docker.com/engine/network/firewall-nftables/)에는 그 체인이 없다. native nftables를 쓰면 별도 table/base chain의 hook/priority와 Docker chain을 대조해야 한다(모두 확인 2026-12-13). 단순히 nftables 시스템이면 `DOCKER-USER`가 있다고 단정하지 않는다. 실제 Engine 판·backend·iptables frontend·bridge/NAT 경로를 고정해 재부팅/재생성·SSRF·다른 주소/IPv6·endpoint 재사용에서도 web/Caddy 거절, worker/PG 성공을 시험한다. 여기서는 실행 규칙을 만들거나 네트워크 설정을 바꾸지 않는다.

**인수하지 않은 위험:** PG 토큰도 VM이 가진 VAPID private을 포함한 KEK/Secret/서명 URL 위임 등의 권한을 갖고, worker도 백업 repository의 덮어쓰기/삭제 권한을 갖는다. worker/PG 침해는 백업 훼손·삭제와 키 사용으로 이어질 수 있으며 GCS 기본 암호화나 repository 암호화가 삭제를 막지 못한다. **오너가 이 공동 경계를 이미 승인한 것은 아니다.** 운영 배포 승인 때 명시적으로 인수해야 하며, 거절되면 별도 신원의 정리/백업 실행 자원과 추가 비용을 새 작업으로 재설계한다. 이번 P2 최소비용 A는 공동 신원을 드러내고 유지하며 Cloud Run/Scheduler 등 독립 자원은 미선정·미생성이다. IAP 관리·배포/릴리스·복구 담당의 외부 권한 분리는 이 VM 내부 프로세스 분리와 다르다([IAP 방화벽](https://docs.cloud.google.com/iap/docs/using-tcp-forwarding), 확인 2026-12-13).

배포는 **SHA 이미지 pull→새 Job 선점 정지·진행 drain→DB 작성자의 일회성 migrate→worker/web 교체→같은 SHA/Job 판 health 확인**이다. 5분 확인 유예 초과의 미확인 쓰기는 계정 격리·재조회하며 자동 재쓰기/재할당/재개하지 않는다(6절). 단일 호스트 교체/OS 패치에는 짧은 중단을 공지한다. Caddy 설정 변경만 `stream_close_delay` reload, 예약은 재부팅 후 PG 유일키로 따라잡는다. 관리 도구를 바꾸어도 이 순서는 유지한다.

WIF는 저장소 ID·소유자 ID·`refs/heads/main`·정확한 워크플로를 조건으로 제한한다. GitHub의 현 불변 `sub`를 인수하되 AWS audience/조건 JSON을 재사용하지 않고 GCP attribute mapping/condition으로 설계·음성 시험한다. **일반 워크플로는 `workflow_ref`, 재사용 워크플로에서만 `job_workflow_ref`**가 제공되므로 실제 claim 존재/값을 확인하며 누락 시 거절한다. 이미지 게시·서버 배포·Mac 릴리스·복구 관리 서비스 계정을 분리한다. Free private의 **G1 PR만·G2 head 일치 7잡 녹색·G3 main 빨강 시 병합 중지·G4 매 배포 오너 승인·Mac 비밀 CI 미주입**은 유지한다. 구현/검토 담당은 DevOps/개발 총괄이고 이번 변경에서 신뢰 정책이나 워크플로를 바꾸지 않았다([WIF 공식 가이드](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines), [GitHub claim 구분](https://docs.github.com/en/actions/reference/security/oidc), 확인 2026-12-13).

### 2-3. DB 이름 공간 분리·실제 연결 대상 대조

**하위 계약판: `T277-53-namespace-1`(2026-12-14), INFRA-draft-5의 DB 이름 공간 보완.** 승인 입력은 [main `70887965`의 INFRA §2-1·2-2·10·11](https://github.com/tom783/sellerOrder/blob/70887965d022ee527b320b2a3be5c8bf7c3035c0/docs/contracts/INFRA.md)와 T277-44 **R74·R77·R80**, 편집 범위·실행 책임 정정은 **R81**이다. [T277-49 PR #50](https://github.com/tom783/sellerOrder/pull/50)의 병합판 `2e43d07b320387ad97e43c971bfa717a73e6434f`를 인수했으며 원화 예산·키 계약은 유지한다. DB 소비 입력은 [`3f54209`의 T277-44 인계](https://github.com/tom783/sellerOrder/blob/3f54209/docs/db/T277-44-local-identity-handoff.md)다. 그 인계의 당시 이름 대조 미충족 기록과 이번 배제 계약, 앞으로 수행할 실제 환경 대조를 구분한다. 이 하위 판의 DevOps 검토·인수는 고정 PR에서 별도로 확인한다.

**예약·배제 규칙:** `^sellerorder_verify[a-z_]*$`에 **전체 일치**하는 모든 PostgreSQL `database_name`은 T277-44의 로컬/격리검증 전용이다. **운영·임시 staging·복구 DB에서는 이 이름 공간 전부를 사용하지 않는다.** 새 DB뿐 아니라 dump/restore, 백업 복원·PITR·clone 등으로 만든 DB와 복구 후 개방 대상에도 같은 배제를 적용한다. 로컬 기본 이름 `sellerorder_verify_local`과 `sellerorder_verify` 뒤에 소문자·밑줄만 붙인 이름(접미 없음 포함)의 R74 허용 범위를 넓히지 않는다.

| 용도 | 설정·허용 이름 | 생성·이름 확정·실제 대조 상태 |
|---|---|---|
| 로컬 기본 Compose | `sellerorder_verify_local` — [LOCAL의 역할 사전 준비](../LOCAL.md#포트환경변수와-격리), [로컬 기동 검사](../../scripts/local.mjs) | 기존 설정값. 이 작업에서 실제 로컬 DB 생성·접속·이름/OID 대조는 하지 않음 |
| DB 격리검증 | `^sellerorder_verify[a-z_]*$` 전체 일치 — [기존 격리검증 가드](../../packages/db/scripts/isolated-verification.ts). CI의 `sellerorder_verify_ci`·`sellerorder_verify_migrations`·`sellerorder_verify_suite`도 이 범위 | 기존 도구·[CI 설정](../../.github/workflows/ci.yml)의 이름. 이 작업의 실행 시험·실제 대조는 미실시 |
| 일반 CI integration | `sellerorder_ci` — [역할 준비 도구](../../packages/db/scripts/prepare-isolated.ts)·CI 설정의 별도 허용값 | 기존 CI 규칙을 보존. 이 이름이 T277-44 local 신원 gate 허용값에 추가되는 것은 아님 |
| 클라우드 운영 | **미정**. 예약 패턴 전체 배제 | 문서상 GCP 구성은 제안·미생성(1-1·2-1절). 실제 환경 조회·연결 대상 대조는 미실시 |
| 임시 staging | **미정**. 예약 패턴 전체 배제 | 상주 staging **0개**, 임시 환경은 필요 시 별도 승인(10절). 실제 생성 여부·연결 대상은 미확인 |
| 복구·dump/restore 생성 DB | **미정**. 예약 패턴 전체 배제 | 복원 훈련/복구는 계획(3·11절). 실제 생성 여부·연결 대상은 미확인 |

**계약상 비중첩 근거:** 예약 이름 집합을 V, 운영·임시 staging·복구의 허용 이름 집합을 E라 하면 위 배제 규칙으로 **E∩V=∅를 의무화**한다. R80은 R74②의 요구를 이 배제 계약으로 충족하도록 조정했다. 상주 staging 0개나 이름의 차이만으로 이 의무의 실제 이행·연결 대상 분리가 입증되지는 않는다. 현재 실제 이름·연결 대상은 미확인이고 환경 대조·기동 차단 동작 시험도 미실시다.

**DevOps 적용 전 책임·기동 차단:** 규칙 원본은 이 절이며, 실제 대조의 실행 위치는 **T277-55가 이 계약 병합판을 참조해 연결할 [CI_PLAN의 기동 전 검사 목록](../tech/CI_PLAN.md#4-main-이후배포-경로)**이다. CI_PLAN에 별도 이름 규칙을 복제하지 않는다. DevOps는 적용·기동 전에 다음 조건을 대조하고 증거를 남긴다. 이 문서 작성은 대조 실행·인수 완료가 아니다.

1. 승인된 환경별 실제 DB 이름과 연결 대상(호스트/클러스터 또는 프로젝트·인스턴스 등 환경 식별), 연결 후 확인한 DB 이름·OID가 배포 입력과 같은 대상을 가리키는지 확인한다. 운영·임시 staging·복구 이름의 예약 패턴 배제와 로컬/격리검증 연결의 환경 분리를 함께 대조한다. 이름·URL 표기만 보고 대조를 끝내지 않는다. 기록에는 계약 판·배포/복구 대상 식별·비밀을 제외한 연결 대상·실제 DB 이름/OID·확인자/시각·증거 링크·판정을 남기고 자격증명·접속 URL의 비밀을 넣지 않는다.
2. **실제 DB 이름·연결 대상·환경을 확정/대조하지 못함, 조회 실패, 승인 입력과 실제 대상 불일치, 운영·임시 staging·복구 이름이 예약 패턴에 전체 일치함** 중 하나라도 있으면 해당 대상의 web·worker/writer 기동을 차단한다. **로컬/격리검증 경로가 운영·임시 staging·복구로 연결되는 경우도 차단**한다. 확인되지 않은 값을 임의로 채우거나 이름만 바꾸어 통과시키지 않는다.
3. 로컬/격리검증은 기존 가드를 유지한다. 격리검증 도구는 명시 표식·허용 이름·선언/실제 DB 일치·PG17·전용 `/tmp` Unix socket·TCP 수신 없음까지 확인한다. 로컬 Compose의 기본 연결은 기존 로컬 기동 검사를 따른다. T277-44 local 신원 gate는 owner만 등록/해제하고 실제 DB 이름/OID에 귀속되며 migration 직후 비어 있고, gate 부재·해제·이름/OID 불일치·조회 실패는 local 신원 생성/발급/접근 차단이다. 일반 CI 준비 허용값을 이 gate의 허용값으로 확대하지 않는다.
4. **로컬 gate 허용 행을 dump/restore·복구로 운영에 활성 이관하지 않는다.** T277-44 인계의 운영 기동 전 검사대로 gate·예약 local user/연결/확인 사건 **0행**과 실행 신원의 등록/쓰기 권한 부재를 확인하고 실패·미확인이면 writer 기동을 차단한다. 이름 배제만으로 이 검사를 대신하지 않는다. DB 가드가 앱의 loopback/cloud 차단을 증명하거나 보호된 owner의 고의 변경을 방지한다고 해석하지 않는다.

## 3. PostgreSQL17 대안·백업·복구

### 3-1. 비용과 운영의 교환

| 안 | 엔진·리전·tier·디스크 | 월 모델(10절)·장애/운영 | 전환 조건 |
|---|---|---|---|
| **A 추천: 같은 VM 자체 PG** | PG17 최신 보안 마이너/digest 핀, `asia-northeast3-a`의 E2 표준2·8GiB를 앱과 공유. PG 메모리 예산 3GiB·별도 balanced PD30GiB·실제 데이터10GiB | **세금 포함 $95.92/$97.75(730/744h)**, 프로젝트별 두 무료분 적용 조건(10-2절). VM/OS/메모리/zone 고장 때 앱·DB 동시 정지. DevOps가 패치·VACUUM/용량·일별 full/WAL·권한·매월 복원까지 운영. 자동 failover 없음 | 이 운영을 맡을 담당/당번이 없거나 복구/부하 시험 실패면 운영 배포 보류. B/C 또는 예산·서비스 목표를 오너에게 재설계 |
| B: 관리형 최소 비교 | **Cloud SQL for PostgreSQL `POSTGRES_17`, `ENTERPRISE` 명시**, shared `db-g1-small`(공유 CPU/1.7GiB), **ZONAL** `asia-northeast3-a` 후보, SSD20GiB. 앱 E2 medium 1대/4GiB | **세금 포함 $95.93/$97.77(730/744h)**, A 대비730h **약+$0.01**, 예비비 **$4.07/$2.23**(같은 프로젝트별 무료 조건). 앱 VM과 DB 하드웨어/패치가 분리되지만 같은 zone 장애는 함께 영향. **공유 코어는 SLA 제외**, HA라고 부르지 않음. 서비스가 자동백업/PITR·DB 패치를 맡아도 복원 개방/가림/외부 재조회는 DevOps 책임 | 연결·메모리·VACUUM/Job 부하가 1.7GiB에서 성립하고 좁은 예비비로 배포 가능함을 시험해야 함. 최소비만 보고 채택하지 않음 |
| C: 관리형 전용 비교 | PG17 `ENTERPRISE`, general-purpose dedicated `db-custom-1-3840`(1vCPU/3.75GiB), ZONAL/서울 zone a, SSD20GiB. 앱 E2 medium 1대 | **세금 포함 $130.10/$132.60(730/744h)**, 상한보다 **+$30.10/+$32.60**, A보다730h +$34.18(같은 프로젝트별 무료 조건). DB 운영 부담 감소·호스트 장애 분리, zone 자동 failover 없음 | 월 상한 재승인 없이 생성 금지. 줄일 안은 B(730h 세금 포함 −$34.17) 또는 A(−$34.18)이며 각각 DB 자원/운영의 대가를 수용해야 함 |

공식 확인(2026-12-13): [지원 버전](https://docs.cloud.google.com/sql/docs/postgres/db-versions)은 PG17을 지원하고, [설정](https://docs.cloud.google.com/sql/docs/postgres/instance-settings)·[edition](https://docs.cloud.google.com/sql/docs/postgres/editions-intro)은 PG17의 Enterprise 사용을 허용한다. PG17 기본 edition은 Enterprise Plus이므로 **생략 금지**, 엔진도 기본 최신 메이저를 따르지 않고 17 명시. [machine series](https://docs.cloud.google.com/sql/docs/postgres/machine-series-overview)·[머신 설정](https://docs.cloud.google.com/sql/docs/postgres/instance-settings)·[지역](https://docs.cloud.google.com/sql/docs/postgres/locations)·[가격표의 shared-core SLA 제외](https://cloud.google.com/sql/pricing)를 대조했다. exact minor·`db-custom-1-3840` 생성 가능 조합·extension/RLS 호환·zone 가용 용량은 배포 전 read-only 지원 목록/견적으로 다시 확인하며, 실제 생성 성공 증거는 없다.

업무 원본·Job·outbox·임대·멱등 키는 PostgreSQL 하나다. 짧은 `FOR UPDATE SKIP LOCKED`·generation/CAS·RLS/권한 경계는 [DB 3.4·6·10절](DB.md)을 유지하고 Redis/BullMQ·스키마를 추가하지 않는다. 앱 풀 합계20 이하(웹10·worker8·점검2) 제안, 관리/migrate 여유 별도. fencing은 늦은 결과 반영만 막으며 이미 나간 외부 쓰기를 취소하지 못한다. 불명확 쓰기는 해당 계정 격리·실행 정지 확인·판매처 재조회 뒤 재개한다.

### 3-2. 안별 백업과 복구 목표(모두 제안·미실측)

| 항목 | A 자체 운영 | B/C Cloud SQL |
|---|---|---|
| 백업/저장 위치 | **PG 커스텀 이미지 안의 고정 pgBackRest**, 매일 독립 full + 연속 WAL archive(3-4절), archive_timeout60초·업로드 지연 감시. 서울 regional GCS 백업 버킷, VM/PD/단일 zone 밖 복제. 7일 이내 PITR 재료, 최대240GiB 가정 | **standard 자동백업 매일·최대7일**, WAL은 **6일 설정 제안**(일1회 purge 여유, 3-3절)·Cloud Storage 저장 명시. backup location 서울 명시(기본 다중 리전 방치 금지). 백업 사용량40GiB 가정, WAL 디스크 여유는 SSD20GiB 안에서 감시. Cloud Storage WAL에는 별도 인스턴스 요금이 없다는 공식 조건만 적용 |
| 보존/삭제 | **count 후보+expire**와 별도 절대 나이/D+7 검사기를 구분한다(3-5절). time=7·count=7·lifecycle Age6 중 어느 하나도 실제7일 만료 보장이 아니다. 필요한 PITR 사슬을 보존하면서 더 이른 절대 기한을 만족하는지 배포 전 실증 | 성공 백업 개수/기본 보존만 믿지 않고 age·최종/수동/인스턴스 삭제 후 retained backup을 매일 검사. 수동/최종 백업은 기한·관리자 없으면 생성 금지. Cloud SQL의 무기한 on-demand 기본값을 그대로 사용하지 않음 |
| 암호화/권한 | GCS 기본 저장 암호화 + pgBackRest repository 암호화, 복구 암호는 Secret Manager(4절). **같은 VM 신원**이 지정 repository prefix의 get/create/delete와 전용 버킷 list를 갖는 후보(4절). backup.info 덮어쓰기·expire에 삭제 권한이 필요하며 worker/PG 침해 시 백업 삭제 가능. 버킷 자체 삭제/IAM·업무 원장/상태 삭제 권한은 주지 않음 | Google 관리 저장 암호화(초기 CMEK 추가 안 함), 앱의 envelope KEK는 별도. DB backup 삭제/복원 역할과 앱 SQL 역할 분리 |
| RPO 제안 | **5분**: archive_timeout+업로드 지연+복구 최신 WAL을 합쳐 검증. 업로드 실패/누락이면 달성 불가, 경보만으로 충족 아님 | **5분**: 실제 latest recovery time의 지연 포함 검증. 관리형 PITR 지원이 제품 RPO5분 승인 아님 |
| RTO 제안 | **4시간**: 새 VM/PD→백업/PITR→키·원장/보존 재적용→외부 재조회→IP/health 검증을 마치고 **재개 승인 요청이 가능한 시점까지**의 기술 목표. 실제 승인 대기는 별도 | **2시간**: 새 private 인스턴스 PITR·연결 전환·앱/키·원장 대조·외부 재조회 후 **재개 승인 요청 준비까지**. 승인 대기 제외, B의 느린 복원은 시험으로 상향/재검토 |
| 영역별 영향 | VM 고장: PD가 살아도 앱+DB 정지. zone 소실: 다른 서울 zone에 새 VM/PD를 만들고 GCS로 복원. 자동 failover 아님 | 앱 VM 고장: DB 유지 가능·앱 중단. DB 장애/zone 소실: ZONAL DB 재생성/PITR 수동 복구. shared-core/단일 zone을 HA로 표현하지 않음 |
| 복원 시험/담당 | 운영 전 1회 이상·이후 **월1회 제안**, DevOps 실행·DB 작성자 무결성/마이그레이션 검토·API 담당 외부 쓰기 재조정·오너 재개 승인. 격리된 private 시험 VM4h를10절에 계상 | 같은 담당/주기. 새 Cloud SQL+시험 앱 VM4h 비용 계상. [PITR은 새 인스턴스를 만든다](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/pitr)(확인 2026-12-13) |

**RTO 측정(S4):** 위4h/2h는 제안이며 새 서비스 SLO 승인이나 사람의 승인 시간을 보장하지 않는다. 전체 사용자 중단시간은 기술 복구·검증 구간과 **실제 승인 대기시간**을 함께 기록한다. 시작/요청 준비/승인/실제 개방 시각을 분리하고, 당번·승인 대리 규칙은 OPS에서 오너가 정한다. 원장 대조·재파기·사본 검증과 승인 전에는 읽기/쓰기 모두 개방하지 않는다. 승인 대기 동안 남는 시험 VM/clone의 추가 시간도 과금되므로 월4h 훈련 모델을 넘는 자원·시간은 실제 비용에 더한다.

[pgBackRest GCS/복원/암호화](https://pgbackrest.org/user-guide.html#quickstart/configure-repository-encryption), [Cloud SQL backup 옵션/보존](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/backup-options), [retained/최종 백업](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/backups), [WAL 저장/추가비 조건](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/restore)(모두 확인 2026-12-13). 복구 파일·서비스 계정·repository 암호·KMS/옛 키 버전·원장 중 하나라도 없으면 데이터만 있어도 복원되지 않는다. 키 삭제는 데이터 가림의 대체 수단이 아니며 일반 행 삭제를 암호학적 파기로 부르지 않는다.

**리전 장애/프로젝트 삭제/관리자 침해**에 대한 RPO/RTO는 A/B/C 모두 보장 범위 밖이다. 서울 regional GCS와 서울 KMS/Secret Manager에 의존하며, 다른 리전의 DB·파일·키·허용 IP가 없다. 다중 리전 복사·다른 프로젝트의 불변 사본은 비용/개인정보 위치/키/토스 재등록까지 재설계·승인이 필요하다. 같은 리전 내 새 zone VM으로 **예약 IPv4 자원을 유지해 재연결할 수 있으면 토스 재등록 불필요**, IP가 달라지거나 리전을 옮기면 8절 등록/시험/중단 절차가 필요하다.

복구 순서: ① 외부 쓰기/outbox/예약 선점 정지 ② 격리 private DB에 복원 ③ 무결성·계약 판·키 참조 확인 ④ **최신 DB 밖 제어 원장의 회수·가림·파기/만료 재적용**, DB/파일 실제 재파기·이전 credential generation 차단·새 백업까지 원 기한+7일 잔존 검증 ⑤ 미확인 외부 쓰기·판매처 현재 상태 재조회 ⑥ 원장 기준 새 `recovery_epoch`/lease 세대 발급·승인된 키로 읽기 검증 ⑦ 고정 출구·토스 GET·web/worker SHA/health 확인 ⑧ 오너 승인 뒤 쓰기/예약/outbox 재개. **④가 끝나기 전 읽기 트래픽도 개방 금지**다. 복원된 옛 Job을 즉시 실행하지 않는다. 복원 못 한 속도 사용량을 0으로 초기화하지 않고 보류한다.

### 3-3. 유효 파기 기한+7일의 실제 잔존 설계·인수 사례

DB draft.6 §9·9.4·10.4가 원본이다. 대상의 **유효 기한 D**는 정책상 PII/5년 기록 기한과 확정 탈퇴+30일 중 이른 값이며, 실제 늦게 처리한 시각이 아니다. 탈퇴 효력 사건/재가입 귀속은 **GAP-11** 미정으로 별도 유지한다. **R37 담당 경계:** T277-26은 7일 자동 폐기·30일 PII·5년 저장 시계와 제한 primitive의 격리 DB 검증/실행·복구 메모까지이고, T277-27은 공유 참조 분리·증거 종료 계약이다. 둘 다 전체 물리 재작성/pg_repack 도입/클라우드 백업 사슬 잔존 실증을 맡은 것으로 쓰지 않는다. **T277-29(개발 총괄, 선행 T277-20)**는 배포 전 별도 통합 실증의 범위·담당·완료 기준을 배정하는 후속이며 실증 완료가 아니다. 통합 증거가 없으면 실제 배포를 차단하되 이 제안 문서 병합의 선행으로 두지 않는다. 여기서는 schema/DDL·migration·백업 설정을 바꾸지 않는다.

| 경로·공식 동작(확인 2026-12-13) | 설정/실제 소멸 증거를 연결할 계약 |
|---|---|
| GCS [soft delete](https://docs.cloud.google.com/storage/docs/soft-delete)는 기본7일, 기존 soft-deleted 객체에는 변경이 소급되지 않음 | A 백업/민감 버킷은 사전 soft delete0·versioning off·기존 noncurrent/soft-deleted 객체0 확인. **백업7일+soft delete7일=최대14일**인 설정은 거부. DELETE 성공만이 아니라 모든 generation·보존/복구 목록에서 잔존 종료 확인 |
| GCS [lifecycle](https://docs.cloud.google.com/storage/docs/lifecycle)는 비동기, [Bucket Lock](https://docs.cloud.google.com/storage/docs/bucket-lock)은 보존 중 삭제를 막음 | lifecycle은 보조이며 정확 기한의 별도 prune 작업·완료 감시/재시도가 필요. lock/hold는 초기 미사용, 미확인 lock/이미 생성된 사본이 있으면 사용 개방 보류. 복구/이관 사본도 원래 D+7을 manifest에 전달 |
| [Cloud SQL standard backup](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/backup-options)은 retained 개수와 WAL 일수가 다르고 **WAL purge는 일1회**. on-demand는 무기한 기본 | 자동백업 최대7일을 별도 age 검사/삭제로 제한하고 WAL6일 제안으로 purge 여유를 둔다. 유효 PITR 창은 **약6일 이하로 짧아질 수 있어 7일 전체 복원을 보장하지 않음**. 공급자 권고의 백업8개를 임의 적용하지 않는다. 실제 latest/earliest recovery time·실제 로그 purge가 D+7을 충족하는지 시험 실패 시 B/C 배포 차단 |
| [삭제 인스턴스 백업/최종 백업](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/backups)·[삭제 인스턴스 PITR](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/pitr)이 남을 수 있음 | 삭제 인스턴스·retained/final/on-demand·clone/export·복제·시험본 전체 inventory/원 D/완료 시각을 관리. 인스턴스 삭제를 파기 완료로 보지 않음. 생성/복원으로 새 보존 기간 부여 금지 |

**가상 인수 사례(성공 실측 아님, KST):** 초안2026-12-01 10:00 생성→12-08 10:00 유효 자동 폐기→**D=2027-01-07 10:00 PII 파기**, 모든 복원 가능 사본의 종료는 **01-14 10:00 이내**다. A의01-07 09:00 full은 최대01-14 09:00,01-07 09:59 WAL/중간 사본은 최대01-14 09:59까지 실제 소멸해야 한다. 일반 최대7일 삭제보다 **사본에 포함된 가장 이른 D+7이 먼저면 그 값으로 단축**한다. B/C도01-07 09:00 backup·그 뒤 WAL을 포함해 같은 상한을 확인하며, WAL6일의 purge가 늦어져01-14 10:00을 넘으면 설정 실패다. 관리형의 삭제 성공/퍼지 시각을 검증하지 못하면 ‘충족’으로 쓰지 않는다.

파기 작업이01-10로 지연되거나01-10에 옛 시점으로 복원해도 D는01-07, 상한은01-14 그대로다. 복원본은 격리해 최신 파기 원장→DB·객체 실제 재파기→검증 순서로 처리하고, **PII가 남은01-10 새 백업을01-17까지 보관하면 위반**이다. 정리 미완료 source의 정상 백업 완료 표시를 거부하고, 격리 사본/새 백업·WAL/스냅샷의 만료를01-14 이내로 묶거나 파기 후 깨끗한 새 기준본만 생성한다. MVCC 잔여/물리 full·WAL의 복원 가능 범위, 오래된 백업을 기반으로 만든 clone까지 실제 시험해 단순 SQL DELETE/표시만으로 파기를 주장하지 않는다. 원장에는 불필요한 주문 내용/수취인 없이 비민감 대상 참조·유효 기한·정책판·원장 세대·사본/완료 증거만 남기며 원장 자체의 최종 정리도 DB/BE와 수렴한다.

새 기준본과 옛 사본이 잠시 겹치는 비용은 A의 최대240GiB 안에 포함되는지 재산정하고, 추가10GiB×24h/730×.023 ≈ **$0.0076**(요청 별도) 같은 격리 여유도 예비비에서 차감한다. B/C의 추가20GiB clone4h 저장은20×.221×4/730 ≈ **$0.0242**+compute이며10절 복원 훈련과 중복 계상하지 않는다. 실제 정리 지연이 저장/복원 시간을 늘리면10절 원가와 RTO를 다시 계산하고 승인 전 운영을 열지 않는다.

DB 밖 제어 원장은 서울 별도 GCS 버킷에 비민감 대상 ID·세대/기한·가림/삭제 시각·정책 판·복구 epoch만 둔다. 원장 데이터는 DB PITR로 되돌리지 않는다. 현재 [DB 3.5·6절](DB.md)의 epoch 저장/발급 구분을 지키며 schema를 바꾸지 않는다. VM 공유 신원은 원장 제한 prefix의 append/read만 가지며, 백업 prefix의 delete 권한을 원장에 확장하지 않는다. 원장 변경/복원·삭제는 별도 운영 권한이다. 회수/가림 완료는 DB 처리와 내구 원장 기록을 모두 확인한 뒤 알리고, 기록 실패면 접근을 차단한 채 재처리한다. 원장 검증 불가 시 운영을 열지 않는다. 정상 주문 PII는 운영원본 발송처리+30일·백업까지 최대+37일, 다른 파기 시점도 각각+7일 상한(5절)을 유지한다.

### 3-4. PG 안 백업 실행·동시 부하(S1·S3)

PG17과 **pgBackRest 2.60.1**을 포함한 같은 커스텀 이미지/digest를 향후 backup·archive-push·restore·expire에 사용한다. 2.60.1은 [공식 안정 릴리스](https://pgbackrest.org/release.html)(확인 2026-12-13) 기준 후보이며 PG exact minor·의존 라이브러리와 함께 구축 시 고정한다. [PG17 archive_command](https://www.postgresql.org/docs/17/continuous-archiving.html)와 [pgBackRest archive 설정](https://pgbackrest.org/user-guide.html#quickstart/configure-archiving)에 따라 PG 프로세스가 같은 컨테이너 안의 pgBackRest를 호출한다. 호스트 timer는 그 컨테이너의 postgres 사용자로 backup/expire를 시작하고 restore는 같은 이미지의 격리된 일회성 컨테이너에서 수행하는 제안이다. 호스트 전용 바이너리만 설치하고 PG metadata를 막는 이전 경로는 사용하지 않는다. 실제 Dockerfile·timer·클라우드 설정은 이번 범위가 아니다.

일별 full은 기본 업무 창을 고려한 **02~05 KST 후보**, `process-max=1`, `compress-type=gz`·`compress-level=1` 후보로 둔다. [공식 설정](https://pgbackrest.org/configuration.html#section-general/option-compress-level)은 gz의 허용 범위를 −1~9로 설명한다(확인 2026-12-13). 선택 판의 빌드/허용값과 CPU·압축률·소요·IOPS를 핀/실측하고 압축 절감으로 원가를 맞추지 않는다. 판매자가 업무 창을 바꿀 수 있으므로02시가 모두의 업무 밖이라는 보장은 없다. 앱/Job·WAL·full·만료 작업이 겹치는 최악 구간을 시험하며, 백업 지연으로 RPO/사본 만료를 깨지 않는다. 5분 RPO는 실제 archive 지연까지 포함한 제안이다.

### 3-5. pgBackRest expire와 절대 잔존 상한(B2)

[보존 설정](https://pgbackrest.org/configuration.html#section-repository/option-repo-retention-full-type)에서 `time`은 요청 일수만큼 오래된 기준 full을 유지할 수 있어 **time=7이 7일 절대 삭제를 뜻하지 않는다**. 후보는 일별 독립 full·`repo1-retention-full-type=count`·`repo1-retention-full=6`과 성공 백업 후/주기적 `expire`, `repo1-retention-history=0`이다. count는 성공 full 수 기준이므로 누락/실패하면 나이가 늘어난다. [expire 명령](https://pgbackrest.org/command.html#command-expire)은 보존 full과 종속 백업/WAL의 관계를 관리한다(모두 확인 2026-12-13). count6은 안전 여유 후보일 뿐 실제7일 또는 D+7 보장이 아니다. 정상 일별 full6개면 약5~6일의 재료가 남는 후보이고, 7일 전체 PITR을 보장하지 않는다. 누락/지연을 포함한 실제 복원 창을 시험으로 확정한다.

별도 **절대 나이/D+7 검사기**는 백업 시작·포함 대상의 원 D·WAL/clone/snapshot/로컬본·재작성 전 사본·정리 실패·info/history의 만료를 inventory로 대조한다. 운영상 같은 VM/권한에서 도는 논리 작업이며 독립 신원이 아니다. 더 이른 기한 전에 정제 기준본을 확보하고 종속성을 해소해야 한다. 만료 때문에 필수 WAL을 먼저 지워 복구를 깨는 선택도, 복구를 위해 기한을 연장하는 선택도 허용하지 않으며 충족 못 하면 사용/배포를 차단해 재설계한다.

DevOps의 **GCS lifecycle Age6일·backup/archive 본문만·info 제외**는 비동기 보조 후보다. [lifecycle 비동기 동작](https://docs.cloud.google.com/storage/docs/lifecycle)(확인 2026-12-13)상 Age6이7일 내 실제 삭제를 보장하지 않는다. [고정 판 경로 구성](https://github.com/pgbackrest/pgbackrest/blob/release/2.60.1/src/storage/helper.c)과 [backup.info 저장](https://github.com/pgbackrest/pgbackrest/blob/release/2.60.1/src/info/infoBackup.c)을 대조하면 repository 아래 `backup/<stanza>/...`, `archive/<stanza>/...`에 본문과 info가 함께 있고 WAL 이름에는 대문자16진수가 쓰인다. info가 별도 최상위 디렉터리에 있다는 가정이나 소문자 WAL 정규식으로 삭제 규칙을 만들지 않는다. 객체 목록·실제 info/.copy/history·선택 판의 만료/PITR 의존성·GCS가 지원하는 조건을 구축 시 확인하기 전에는 정확 matchesPrefix/suffix 규칙을 확정하지 않는다. 정보 파일 제외가 모든 사본 잔존의 면제도 아니다.

### 3-6. 물리 PII·로컬 사본 실증과 담당(B1·B3)

**배포 전 차단 조건:** SQL DELETE/일반 VACUUM은 삭제 바이트를 즉시 덮어쓰는 파기 증거가 아니다. 그렇다고 모든 VACUUM 뒤 모든 WAL full-page image(FPI)에 잔여가 계속 남는다고 단정하지 않는다. PG17의 [페이지 정리](https://github.com/postgres/postgres/blob/REL_17_STABLE/src/backend/storage/page/bufpage.c)와 [FPI 작성](https://github.com/postgres/postgres/blob/REL_17_STABLE/src/backend/access/transam/xloginsert.c)은 조건에 따라 `pd_lower~pd_upper` 빈 구간을 생략할 수 있다. 삭제 전/중 WAL·삭제된 행의 흔적이 남은 페이지·기존 full/clone이 안전하다는 보장도 아니므로 실제 배포 판의 경로를 시험한다. [full_page_writes](https://www.postgresql.org/docs/17/runtime-config-wal.html#GUC-FULL-PAGE-WRITES)를 끄는 것은 해결책이 아니다(모두 확인 2026-12-13).

현재 스키마의 `order_recipients` 수취인 암호문은 이미 분리돼 있다. `intake_lines.encrypted_recipient`, `intakes.encrypted_original_text`, 파일/사진·TOAST·인덱스·재작성 임시/로그 테이블·복제본도 DB 작성자가 실제 위치와 키 의존성을 평가한다. 새 전담 테이블이 반드시 필요하거나 수취인 테이블 하나만 고치면 충분하다고 확정하지 않는다. 암호문과 복호화 키가 함께 남는 상태도 파기 완료가 아니다.

후보 경로는 **민감 값 제거 → 관련 relation 재작성 또는 정제된 논리 snapshot으로 새 PGDATA 구성 → 오염 잔여를 다시 싣지 않는 독립 full → 원 D+7 안의 구 full/종속 백업·WAL·clone·snapshot/로컬본 종료**다. [VACUUM FULL](https://www.postgresql.org/docs/17/routine-vacuuming.html)과 [pg_repack](https://reorg.github.io/pg_repack/#details)은 잠금·추가 공간·임시본·WAL·실패/재개·RTO/비용이 다르다(확인 2026-12-13). 단일 명령을 해결책으로 승인하지 않는다. pg_repack 공식 추가 공간 예시는 대상+인덱스의 약2배여서 데이터10GiB·PD30GiB 모델은 WAL/임시 여유가 부족할 수 있다. 임시20GiB balanced PD24h는10절 단가로 약$0.0855 세전이지만 충분한 크기/실행 빈도라는 뜻은 아니다. 실제 임시 디스크·백업 중첩·복원 시간/횟수는 통합 실증 설계 뒤 재견적하며, 미확정 비용을0으로 간주하지 않는다.

합성 PII와 그 실행에서 생성한 **실제 암호문**을 추적하고, 정상적으로 압축/암호화를 해제한 물리 자료·복원본에서 원 D/만료/실제 제거 시각을 검사한다. 평문 grep 미검출·재작성 명령 성공만으로 전체 파기/D+7 통과를 선언하지 않는다. 지연/복원/재시도는 원 기한을 초기화하지 않으며 최신 DB 밖 원장 대조·재파기 전 개방을 금지한다. **R35의 불명 공유55000 차단, 증거 종료 미수렴인 5년/탈퇴 전체파기 개방 차단, GAP-11 독립 보류**를 유지한다. 이것은 새 DB 구현/운영 지시가 아니다.

| 담당 | 배포 전 증거의 소유 경계 |
|---|---|
| DB 작성자 | 저장 의미·제약·migration·DB 시험/실행 파일, 실제 PII relation/키 의존 평가 |
| 인프라 | 백업/키·사본 수명·복구/용량/원가 설계 |
| 풀스택 | 암호화/키 사용·사본 생성·스케줄러/DB 밖 원장 연계 |
| DevOps | 승인된 배포 전 백업/복원/실제 제거 통합 증거와 승인된 운영 실행 |
| 개발 총괄 | **T277-29**에서 별도 실행 작업의 범위·담당·완료 기준 배정. T277-26·27의 기존 범위에 전체 물리 실증을 끼워 넣지 않음 |

**로컬 실데이터 전 조건:** PGDATA·파일·내보내기·임시본의 Time Machine/APFS local snapshot·iCloud/타 동기화·외장 백업을 inventory로 확인한다. [Apple의 Time Machine 제외 안내](https://support.apple.com/en-gb/guide/mac-help/-mh15622/mac)는 제외 항목도 local snapshot에 남을 수 있다고 설명하고, [iCloud Desktop/Documents 안내](https://support.apple.com/en-us/109344)는 삭제 후 Recently Deleted30일 경로를 설명한다(확인 2026-12-13). 제외 설정만 믿지 않고 전용 암호화 저장 위치·과거 사본·원 기한+7일 내 실제 만료/복원 불가를 검증한다. FileVault나 명령 한 번으로 과거 snapshot 전체가 제거됐다고 쓰지 않는다. **미충족이면 합성 데이터만** 사용한다. 이번 작업에서 전역 Time Machine/iCloud 설정은 바꾸지 않는다.

## 4. Secret Manager·Cloud KMS·접근·감사

**T277-130 현재 계약 입력:** [병합 DB §21](https://github.com/tom783/sellerOrder/blob/632d34d3535c7b916c83eccc31bfc323201378c5/docs/contracts/DB.md), R195·R200·R202와 R204·R213을 대조했다. 아래 푸시 계약과 10·11절이 앞의 2절 구성도·수량 및 과거 3키/6버전 모델의 웹 푸시 미포함 설명보다 우선한다. R213은 **문서 반영 승인**이며 키 생성·IAM·비용 집행·운영 개방 승인이 아니다.

토스 자격은 업무 행 `credential_ref`, 격리 `credential_secrets`의 **애플리케이션 envelope ciphertext+wrapped DEK+KEK version** 구조를 유지한다. 정상 처리의 평문 DEK는 worker 메모리에서만 사용하고 저장하지 않는다. GCP는 AWS encryption context 대신 **AES-GCM additionalAuthenticatedData에 판매자/연결 ID·용도·형식 판을 정규 직렬화**해 결합한다. AAD는 암호문에 자동 보관되지 않으므로 같은 값을 재현할 판/참조가 복구에 필요하며, 결합이 권한 검사를 대신하지 않는다([envelope encryption](https://docs.cloud.google.com/kms/docs/envelope-encryption), [AAD 복구 조건](https://docs.cloud.google.com/kms/docs/additional-authenticated-data), 확인 2026-12-13).

| 정보/제품 | 리전·수량·권한 설계 | 회전·복구 의존성 |
|---|---|---|
| 토스 Access/Secret Key·Token | Cloud KMS **SOFTWARE 대칭 AES256 KEK 1개**(서울), VM 신원에 해당 키 encrypt/decrypt만. 정상 소비자는 worker이나 PG도 같은 권한을 얻음. web DB 역할은 암호문도 못 읽음. 성공 연결 시험 전 영속 저장 없음·Job/로그 평문 금지 | 활성 새 버전1 + 이전 복호화 버전1까지 예산. 판매처 해제는 generation 회수·암호문 삭제·외부 토큰 회수/키 회전 확인. 옛 백업 필요 기간의 KEK를 먼저 파기하지 않음 |
| 공급처 연락처 | 토스/릴리스와 다른 서울 **SOFTWARE KEK 1개**, `ENCRYPT_DECRYPT`·`GOOGLE_SYMMETRIC_ENCRYPTION`. KEK 원본은 KMS 밖으로 내보내지 않음. 필드별 새 DEK/nonce의 AES-256-GCM envelope만 기존 bytea에 저장, 평문 DEK는 worker 메모리. Secret Manager 추가 슬롯 **0** | 현재 1+이전 1의 과금 2버전 보수 예산. 불변 실제 CryptoKeyVersion·AAD·원자 갱신·90일 검토/승인 수동 회전·이전 버전 종료는 4-1절. 키/자원/비용/실회전/배포는 미승인 |
| 웹 푸시 구독 저장 | 다른 용도와 분리된 서울 **SOFTWARE 대칭 KEK 1개** 제안. 행마다 새 DEK 하나를 감싸 `encrypted_data_key`에 한 번 저장하고 endpoint·p256dh·auth를 암호화한다. 클라우드 Secret Manager 슬롯 증분 0 | 초기 1버전, 정상 회전 겹침 2버전 비용 가정. 생성·IAM·비용 집행은 별도 승인. 10절의 과금·호출과 11절의 검증 선행 |
| 절차/릴리스 서명 | **별도 SOFTWARE 비대칭 서명 키 1개**(서울, 알고리즘은 API/TECH_SPEC 호환 확정 후 핀). release 서비스 계정만 Sign, runtime은 public key/검증만 | 새/이전 검증용 총2버전 가정. Job 런타임 서명에 릴리스 Sign 권한을 빌리지 않음. 옛 공개키·서명된 artifact/신뢰 판 유지 |
| 플랫폼 비밀 | Secret Manager **서울 한 곳 사용자 관리 복제**. 10개 가정: web DB·worker DB·migration DB 자격, VAPID private, 공급사 업체 키 슬롯, 카카오 어드민·앱 키, 동적 Job 서명키, PG backup repository 암호, 세션/내부 인증 비밀. 로컬은 동등 인터페이스의 로컬 비밀 보관 | 각각 현재1, 두 비밀 회전 겹침2를 더해 활성 **12버전**(disabled도 유료)·월 access10,000회 가정. 미선정 업체 슬롯은 생성하지 않으며 예산만 남김. worker 메모리 캐시/짧은 자격 주입, 최신/고정 version 선택·회전은 DevOps 승인 절차 |
| 카카오 어드민·앱 키 | 정상 소비자는 worker이며 실제 비밀 accessor 권한은 PG와 공유하는 VM 신원에 있음. `/v1/webhooks/*`의 `Authorization: KakaoAK` 확인 후 영속 접수. web/Caddy/local에는 키 없음 | 교체/외부 앱 권한은 오너 승인·영향/회수 시험. 헤더 원문 로그 금지 |
| Job 동적 서명키 | 기능상 worker가 쓰는 Secret Manager 비밀(VM 신원은 PG와 공유), 기기/임대/만료/허용 종류 서명. 포맷·rotation·public key pin은 API 원본 | 임의 원격 코드/AI 지시문 승인 키 아님. 비밀 복구와 서버 신뢰 키 판을 함께 검증 |
| Mac 기기 키/판매처 로그인 | 기기 개인키는 Mac Keychain, public key만 서버. **판매처 비밀번호·OTP·쿠키·AI 토큰/폴더는 서버·백업에 없음** | 대표 회수/기기 등록 계약 유지. Mac 프로필과 AI 설정 폴더 진단 수집 금지 |

**웹 푸시 키 접근 경계(T277-110):** VAPID 공개키는 구독에 필요한 공개 설정으로 web을 거쳐 PC·휴대폰 브라우저에 제공한다. private은 위 플랫폼 비밀 예산에 이미 포함된 **서버 worker의 발송 용도**이며 브라우저·web 프로세스·실행기·저장소·로그로 내보내지 않는다. 구독 endpoint와 키 원문은 인증된 등록 및 제한된 worker 전달 경로에서만 다루고 일반 응답·로그에는 남기지 않는다. 실제 후보의 VM 신원은 worker와 PG가 공유하므로 클라우드 IAM만으로 worker 단독 접근을 보장하지 않는다(2-2절); web의 metadata/비밀 접근 차단과 프로세스·주입 경계 및 PG 공유 위험을 배포 전 실증·인수한다. 키 공급·회전·복구는 DevOps 후속이며 실제 키 생성·권한 부여·회전은 별도 승인 전 미실행이다.

**VAPID 판·회전(R195·R202, DB §21.3):** 로컬·격리·운영은 각기 다른 VAPID 키와 저장 KEK를 쓰고 발송 서명과 저장 암호화의 용도를 나눈다. worker는 환경별 허용된 Secret Manager의 고정 개인키 버전에서 공개키를 계산해 메모리에 `공개키 → 버전` 목록을 만든다. web 공개 설정과 새 구독용 개인키의 공개키가 불일치하거나 필요한 키를 읽지 못하면 영향 발송을 중지·경보한다. 등록 시 브라우저가 실제 사용한 공개키를 필수로 받고 새 구독용 허용 목록과 대조한다. 등록된 구독은 행의 공개키에 대응하는 허용 개인키로만 발송한다. 대응 키가 없거나 NULL이면 발송하지 않고 `vapid_key_unavailable` 등 DB 계약의 사유로 처리하며 현재 키로 대체하거나 구독 값을 삭제하지 않는다. NULL인 기존 행은 추정하지 않고 이관 때 종료한다. [RFC 8292 §4.2](https://www.rfc-editor.org/rfc/rfc8292.html#section-4.2). 정상 회전은 신규 구독만 새 키를 쓰고 기존 키를 겹쳐 유지한다. 구키 유효 구독과 진행 중 발송이 모두 0이거나 합의한 기한에 남은 구독을 종료한 뒤 진행 중 발송 0을 확인해 구키 종료를 검토한다. Secret Manager 12버전 가정의 회전 여유를 점유하며 실제 사용과 추가 겹침을 10절에서 재견적한다.

**구독값 암호화·권한(R200·R202, DB §21.5·21.8):** 인증된 web 요청은 제한된 내부 경로로 worker에 전달하고 worker가 저장 직전 대표·세션·동의와 구독을 재확인해 암호화·저장한다. web에는 푸시 KEK·VAPID private과 구독 암호 다섯 열의 읽기·직접 쓰기 권한을 주지 않는다. web DB 로그인은 `sellerorder_delivery`의 직접·간접 구성원이 아니고 상속이나 `SET ROLE`로도 이 권한을 얻지 못해야 한다. web은 자기 구독 해제 함수만 허용하며 worker 등록·발송 상태 변경은 DB §21.8의 역할·함수와 RLS를 따른다. 실제 로그인·IAM·내부 호출 경계는 미구현·미실증이다. worker와 PG가 VM 신원을 공유하므로 PG도 KMS·private에 접근할 수 있는 위험이 남고, web metadata 차단도 실증과 오너 위험 인수 전 가정이다(2-2절).

행마다 새 256비트 DEK 하나와 필드별 별도 nonce를 쓴다. DB §21.5의 암호 다섯 열과 등록 시 `value_digest`를 원자적으로 저장하고, AAD에 판매자·사용자·구독 ID·용도·형식·공개키·불변 참조를 결합하며 필드 AAD는 필드명으로 구분한다. 환경·용도 허용 목록에 없는 참조와 `latest`는 금지한다. [Encrypt](https://docs.cloud.google.com/kms/docs/reference/rest/v1/projects.locations.keyRings.cryptoKeys/encrypt)는 버전을 고정하고 응답 버전을 확인하며 [Decrypt](https://docs.cloud.google.com/kms/docs/reference/rest/v1/projects.locations.keyRings.cryptoKeys/decrypt)는 상위 CryptoKey를 쓴다(2026-12-24 확인). 복호화 성공만으로 참조 일치를 가정하지 않는다. 직렬화·경합은 T277-124에서 시험한다.

정상 저장 키 회전은 새 쓰기를 새 버전에 고정하고 유효 행을 풀어 새 DEK로 재암호화한다. KMS 호출은 transaction 밖, 저장은 옛 참조와 유효 상태를 조건으로 원자 교체하여 해제된 행을 되살리지 않는다. 옛 버전의 쓰기·유효 구독·진행 중 발송이 0이어도 옛 키 없이 격리 복원과 대기 발송 종료 및 진행 작업·되돌리기의 무의존을 실증하기 전에는 옛 버전을 종료하지 않는다. 연락처의 `T_clean+7일` 복호화 유지 규칙을 구독에 그대로 적용하지 않으며 기존 DB·백업 보존·파기 상한은 지킨다. 일시적 KMS·무결성 오류에서는 값을 보존하고 발송 중지·경보한다. 영구 소실이면 발송을 닫고 영향 구독을 끝내 재등록한다. 유출 의심은 아래 9-1절의 단일 사고 경로를 따른다.

서울 지원은 [Secret Manager 위치](https://docs.cloud.google.com/secret-manager/docs/locations)·[Cloud KMS 위치](https://docs.cloud.google.com/kms/docs/locations)(2026-12-24 확인)로 확인했다. **4키·초기 7버전, 회전 겹침 8버전** 및 과금·호출 가정은 10절이 원본이다. 자동 회전은 재암호화나 구버전 종료가 아니다. HSM·EKM·Autokey·서비스 CMEK 추가는 초기안에 없다.

서비스 계정/최소 권한은 **설계만** 한다. runtime은 필요한 Secret Version accessor·해당 KEK encrypt/decrypt·객체 prefix·로그/지표 writer, release는 지정 artifact/배포 버킷+서명 키만, deploy는 대상 VM 관리 경로만, recovery/migration과 업무 원장/상태 정리는 별도 운영 역할이다. **백업 repository의 expire/delete는 VM 공유 신원에 포함**되며 별도 프로세스 신원으로 격리되지 않는다. 짧은 객체 서명 URL은 전용 download signer 서비스 계정의 `iam.serviceAccounts.signBlob` 위임을 VM 신원에 한정하고(정상 소비자 worker·PG도 권한 공유) 공개 범위/TTL/tenant를 검사한다([V4 서명 가이드](https://docs.cloud.google.com/storage/docs/access-control/signing-urls-with-helpers), 확인 2026-12-13). KMS key admin은 평문 사용 권한과 분리하고 runtime에 키 destroy·IAM 변경을 주지 않는다. 비밀값·서비스 계정 JSON 키는 읽거나 기록하지 않았다.

**백업 IAM 최소 후보(S1, 부여 아님):** [GCS 권한 목록](https://docs.cloud.google.com/storage/docs/access-control/iam-permissions)을 대조한다. [pgBackRest GCS auto 인증](https://pgbackrest.org/configuration.html#section-repository/option-repo-gcs-key-type)은 instance 서비스 계정을 사용한다. [GCS objects.insert](https://docs.cloud.google.com/storage/docs/json_api/v1/objects/insert?hl=en)는 같은 이름을 덮어쓸 때 create 외에 delete도 요구한다(확인 2026-12-13). 따라서 backup.info/.copy 갱신·expire가 필요한 repository를 create-only writer로 설명하지 않는다.

| 기능/실제 주체 | 최소 권한·범위 후보 | 공유하지 않을 경계 |
|---|---|---|
| PG 백업·worker / 같은 VM 서비스 계정1개 | 전용 백업 버킷의 지정 repository prefix(예: `repo/`)에 `storage.objects.get/create/delete`, 전용 버킷에 `storage.objects.list`. 실제 pgBackRest check/backup/archive/restore/expire가 필요한 추가 권한은 시험으로 입증 | 버킷 자체 delete·IAM/retention 변경 권한 없음. 다른 업무 파일/원장/상태로 이 delete 범위를 확장하지 않음 |
| 업무 파일·원장 / 같은 VM 신원의 별도 범위 | 업무 파일의 승인된 API 접근, 원장의 제한 append/read는 기존5절 유지. 원장 덮어쓰기/삭제·상태 접근은 거절 | 백업용 delete 허용을 다른 버킷의 범용 삭제로 넓히지 않음. PG도 VM 권한을 공유함은 숨기지 않음 |
| release/deploy/recovery·업무 정리 운영자 | 지정 업무에 필요한 별도 외부 신원/승인. KEK admin과 평문 사용 권한 분리 | runtime에 키 destroy·IAM 변경·release Sign 권한 없음 |

[GCS IAM 조건](https://docs.cloud.google.com/storage/docs/access-control/iam)(확인 2026-12-13)에 따라 uniform bucket-level access와 object `resource.name` prefix 조건을 제안한다. 단, **list는 버킷 권한이라 같은 조건으로 목록을 prefix 일부에 제한할 수 없다**. 백업 전용 버킷에만 list를 주고 실제 요청은 repository prefix를 쓰며, unrelated 데이터는 넣지 않는다. `storage.googleapis.com/objectListPrefix`를 일반 IAM 조건에 잘못 넣지 않는다. 실제 음성 시험에서 다른 버킷/다른 object prefix의 get/create/delete가 거절되고 필요한 info 덮어쓰기·expire가 성공해야 한다. 같은 VM 신원이 악용되어 백업을 삭제할 수 있는 위험의 운영 인수 조건은2-2절을 따른다.

Cloud Audit Logs는 Admin Activity와 KMS/Secret/민감 파일의 필요한 Data Access를 보존한다. **Storage Data Access를 백업 버킷만 직접 on/off하는 설정은 제안하지 않는다.** [감사 구성](https://docs.cloud.google.com/logging/docs/audit/configure-data-access)은 프로젝트/상위 자원과 서비스·권한 유형 단위이며, [Storage 감사](https://docs.cloud.google.com/storage/docs/audit-logging)는 객체 삭제도 Data Access임을 설명한다(확인 2026-12-13).

**저장 경로 후보(S2):** `storage.googleapis.com`의 필요한 Data Access를 생성하되, Log Router의 `_Default` 및 모든 관련 사용자/상위 sink에서 **백업 전용 버킷·확인된 repository prefix에 대한 정상 대량 PUT/GET/metadata 조회/목록 로그**만 저장 제외한다. 목록 로그는 object prefix가 없을 수 있어 실제 bucket/resourceName/method/status 필드를 시험하고, 확인되지 않은 정확 필터를 발명하지 않는다. **삭제·실패·권한 거절, Admin Activity, KMS/Secret/민감 파일 감사는 제외하지 않는다.** 별도의 비민감 backup/expire/파기 결과 요약(세대·건수·기한·완료/실패·시간)은 남긴다. [Log Router](https://docs.cloud.google.com/logging/docs/routing/overview)는 sink별 exclusion을 적용하며 API 수신/호출 quota 자체를 줄이는 기능은 아니다(확인 2026-12-13). 다른 sink에 복제 저장되면 그 비용/보존도 합산한다.

필터·비밀 비노출·원본 PG로그 수집 제외·실제 저장/장기보존 bytes를 배포 전에 검증한다(9-3절). 저장 로그5GiB/월 안에는 위 감사·최소 결과·실패 증거가 모두 포함된다. 개인정보 없는 감사90일·일반14일과 감사30일 초과2GiB 비용을 유지하되 실제 양이 넘으면10절을 재견적한다. 키 비활성/삭제예약 알림·복구 권한·잘못된 tenant AAD 거절도 시험한다. 서울 KMS/비밀·IAM이 복구되지 않으면 데이터가 있어도 복원에 실패한다.

### 4-1. 공급처 연락처 전용 KEK·로컬 참조·회전

**계약판 `CONTACT-KEK-1`(T277-52, 항목318).** 연락처 키 대안 **B**를 설계 입력으로 채택했다. 토스 키 재사용 A·Secret Manager 원본 데이터 키 C와의 비교·공식 근거·R82/R83/R84·입력 SHA256은 [결정 근거](../decisions/SUPPLIER_CONTACTS_KEK.md)에 있다. 이 키 대안의 A/B/C와 3·10절의 실행환경 A/B/C는 별개다.

- 클라우드 참조 예시는 `projects/<PROJECT_ID>/locations/asia-northeast3/keyRings/<KEY_RING>/cryptoKeys/<CONTACT_KEY>/cryptoKeyVersions/<VERSION>`이다. **실제 프로젝트·키 이름·IAM은 미정이며 승인 후 선정할 자리표시자**다. 토스·릴리스와 다른 CryptoKey를 쓴다. `key_reference`는 비밀 아닌 실제 불변 CryptoKeyVersion이며 `latest`·이동 alias·임의 URL로 대체하지 않는다. 환경/provider/용도 allowlist로 검증한 resolver만 허용한다.
- **Encrypt 전에 행 전체의 버전을 고정**하고 각 존재 필드 응답 `name`이 그 버전인지 대조한다. 행 하나의 참조와 모든 존재 필드(이름·휴대폰·등록 email)를 같은 버전으로 같은 transaction에 저장하고 미등록 email의 NULL은 유지한다. KMS 대칭 **Decrypt에는 검증한 상위 CryptoKey**를 넘겨 KMS가 버전을 선택하게 한다. Decrypt 성공만으로 DB 참조 일치는 보장되지 않으므로 행 참조와 각 envelope 버전을 **인증된 메타데이터 또는 동등한 보장**으로 묶는 정확한 형식은 풀스택 후속이다.
- 필드마다 새 256bit DEK·nonce의 AES-256-GCM을 사용한다. 기존 bytea envelope에는 암호문·wrapped DEK·nonce/tag·형식판 등을 저장하고 평문 DEK는 worker 메모리에만 둔다. AAD는 신뢰된 seller/supplier ID·필드·`supplier-contact` 용도·형식판·데이터/DEK wrapping 단계에서 **복호화 전에 같은 바이트로 재현**한다. 이미 고정한 버전 참조를 인증에 결합할 수 있으나 암호문·그 해시·암호화된 연락처·나중 Encrypt 응답을 필요로 하는 순환 정의는 금지한다. 정확한 정규 직렬화/로컬·클라우드 공통 포맷·용량/무결성 시험은 미구현 요구다.
- DB R82의 **main70e8801 DB draft.10 §12.3·SQL**은 추가 DDL 없이 호환이며, 현재 draft.11에서도 해당 절의 의미는 같다. 기존 **root 선잠금/CAS→최신 연락처 재검증→존재 필드 전체+참조의 한 transaction 교체**를 소비한다. 현 SQL이 envelope/AAD/필드별 버전 일치·회전 writer 원자성을 이미 검증한다는 뜻은 아니다. 암호문·참조 변경도 `suppliers.mutation_revision`에 전파되므로 순수 재암호화가 편집 판을 무효화할 수 있다(R83). 무증분/API 판 무변경을 약속하거나 trigger를 우회하지 않는다. 동시 편집/CAS·실패 rollback·재시도 시험은 풀스택/DB 후속이다.
- DB connector 전용 읽기/쓰기·web SELECT 금지, 현재 세션/대표/seller/supplier 재인가 뒤 worker만 복호화·필요 평문만 DTO 조립, 내부/외부 `no-store`·무로그·기존 401/403/404 및 키/버전/무결성/필수 투영 실패의 503을 소비한다. 같은 VM 서비스 계정의 worker·PG/백업·호스트 권한 공유 한계는 2-2절 그대로다. runtime encrypt/decrypt와 키 생성/primary 변경/disable/destroy/IAM 운영 권한을 분리하는 **설계**이며 실제 부여는 없다.
- 로컬은 [LOCAL의 worker SecretStore](../LOCAL.md#로컬-비밀과-실데이터-사전-점검)의 별도 암호화 APFS·저장소/동기화 밖·파일600/디렉터리700·소유자/링크 검사·실데이터 사전 점검을 재사용한다. 연락처 전용 256bit 키의 별도 식별자(예: `SUPPLIER_CONTACTS_KEK_V1`)와 `local-secret://supplier-contacts/kek/v1` 같은 비밀 아닌 불변 참조는 **신규 요구, 현행 구현 완료 아님**이다. 운영 키와 복사/공유하지 않고 환경 이관은 별도 승인 재암호화다. 실제 키값·비밀파일을 찾거나 읽거나 출력하지 않는다.
- **90일 검토·승인 수동 회전 제안:** 새 버전 고정→모든 현재 행/존재 필드 새 DEK·nonce 재암호화→마지막 구 writer 차단+구버전 행0의 `T_clean` 기록→**최소 T_clean+7일과 실제 구버전 복원 의존 사본 종료를 모두 충족**→승인 disable→7일 관찰→별도 승인 destroy 예약·기본30일 유예다. 검증된 복구 의존 종료까지 구버전은 ENABLED 유지한다. old full/WAL/info/history/clone/export/snapshot/로컬·격리복원/새 기준본·진행 작업/롤백 의존0과 DB 밖 최신 원장 대조·복원/재파기를 확인한다. 원 D+7을 늦추거나 시간 경과만으로 expire 성공이라 하지 않는다. disable는 삭제가 아니며 DESTROYED 뒤 Google 생성 키는 복구 불가다. Google 내부 키 백업 제거45일과 앱 사본 삭제는 다르다. **공동 KEK 파기로 공급처별 개별 삭제를 보장하지 않는다.**

구축·writer/resolve 개방·회전·배포는 포맷/인가/실패·경합/복원 시험, 실제 KRW 총액 검증, 오너의 정확한 자원·비용·실행 승인 전까지 차단한다. 위키 결정행도 오너 지출 승인이 아니다.

## 5. Cloud Storage 파일·개인정보·보존

서울 **Standard regional private** 버킷, uniform bucket-level access·public access prevention·목적별 prefix/버킷·임의 객체 ID를 쓴다. 썸네일/검수 사진/업로드/발주서/가린 증거는 파일 버킷, 설치 파일은 별도 배포 버킷이다. 설치 파일도 anonymous 공개 대신 서버/인증 feed가 선택한 짧은 signed URL로 내려받으며, 처음 설치는 승인된 다운로드 경로를 제공한다. 원본 바이너리를 DB·앱 PD에 영구 저장하지 않는다. 로컬 기간에도 같은 권한/수명 추상화로 로컬 파일을 정리한다. 로컬 비밀은 현행 LOCAL의 worker SecretStore·별도 암호화 APFS 볼륨·저장소/동기화 밖·권한/소유자/링크 검사와 실데이터 사전 점검을 소비한다. 연락처 전용 키 식별자·불변 참조는 4-1절의 신규 요구다. 백업은 암호화한 기기 밖 위치를 제안하며 키 복구·7일 절대 파기를 시험하기 전 실데이터 보호 완료로 보고하지 않는다. 이는 판매처 비밀번호 저장을 허용하지 않는다. GCS 저장은 기본 Google 관리 암호화, 민감 열/자격의 envelope 암호화는 별도다([저장 암호화](https://docs.cloud.google.com/storage/docs/encryption/default-keys), 확인 2026-12-13).

- 썸네일: 허용된 HTTPS 원문만 worker가 가져와 검증·재인코딩. 실제 IP/리다이렉트/메타데이터 SSRF 차단, EXIF 제거. 없는 이미지는 기본 표시·미확인 값을 0/성공으로 바꾸지 않음. 썸네일만 최대5분 제안 signed GET, **민감 파일은 매 요청 권한 검사하는 서버 경유 다운로드**, `private/no-store`·URL/토큰 가림. 다운로드된 외부 사본은 회수할 수 없음.
- 업로드 제안 상한 유지: 이미지10MiB/20MP, 송장·주문 등 자료를 가져오는 엑셀10MiB/10,000행/압축 해제100MiB, 작업60초·동시1. 위장 형식·압축 폭탄·손상/악성 파일 검사 후 연결. 아래 거래 검수 사진과 공급처 양식 검사는 별도 기준이며 이 제안값들은 확정 처리량이 아니다.
- **거래 검수 사진 한도(R294·R295):** 검수 이상 회신당 1~10장, 장당 10MiB 이하, 업로드 원본의 가로×세로 25,000,000 이하를 허용하고 25,000,001부터 거부한다. 회전 정보와 무관하게 세며 한 파일에 사진이 여럿이면 대표 사진을 기준으로 한다. 허용 형식은 JPG·PNG·HEIC이며 HEIC은 운영 관문을 통과할 때까지 닫는다. 25,000,000화소 검사 시간·메모리와 기본 24MP JPG 파일 크기는 미측정이다. 감당하기 어렵다면 상한을 임의로 낮추지 않고 실측 결과를 서비스 기획 총괄에 알려 재확인한다.
- **공급처 양식 검사 `inspectSupplierTemplate` 확정(R217·R224, T277-141):** 업로드 파일의 실제 바이트는 10MiB까지 허용하고 초과하면 413, 실제 압축 해제한 크기 합은 100MiB까지 허용하고 초과하면 413이다. ZIP에 적힌 크기나 Content-Length만 믿지 않는다. 선택한 시트를 끝까지 스트리밍으로 지나가되 머리글 다음 줄 아래의 칸은 해석하거나 쌓지 않는다. 행 수 상한은 없다. 검사 동시는 **프로세스마다 1개**이고 이미 처리 중인 요청은 대기열 없이 503이다. 100MiB는 실제 푼 데이터량이지 프로세스 메모리 상한이 아니다.

  **공유 VM 메모리 검토:** 2-1절의 8GiB VM에서 web·worker·PG·백업이 자원을 공유하며 앱 3GiB·PG 3GiB·OS/백업 2GiB는 미실측 예산이다. 파싱·버퍼 비용과 동시 검사 수는 압축 해제 크기와 다르다. T277-141 풀스택은 100MiB 근처의 큰 시트와 공유 문자열 파일 각각에 대해 검사 한 건의 프로세스 최대 RSS·검사 전 RSS·시간·같은 web의 다른 요청 영향과 실패 뒤 정리를 측정한다. 전체를 메모리에 올려야 하는 라이브러리에서 추가 512MiB에 이르면 멈추고 상한 조정을 묻는다(R217). DevOps는 배포 전 §11에서 실제 web 프로세스 수와 worker·PG·백업이 겹친 부하를 실측하고 web 컨테이너 메모리 제한 값을 그 뒤에 정한다.
- 포털은 상품주문 송장반영중부터 해당 행 수정 금지, 차수 마지막 완료 뒤 읽기 전용·+7일 만료. 새 회수 링크는 단일 상품주문·수취인 없음·클레임 종결+7일, 닫힌 발주 링크를 되살리지 않음.
- 운영 수취인은 발송처리+30일/열린 클레임 종결+30일/이행중단+30일 실제 삭제·가림. 사진/가린 증거·잔여 엑셀·파생 이미지도 그 시각까지 삭제. **다중 주문 파일은 가장 이른 가림 시각에 전체 삭제**, 가린 사본 재생성/접근만 차단한 보관 없음. 카톡 공급처 양식의 실행기 임시본은 판매자 발송 확인 직후, 중단/재부팅 잔여도 정리.
- 최신 main **DEC-035·DB draft.6**을 인수한다: 확인 안 된 초안 생성+7일 자동 폐기, 폐기 직접/SNS 주문 구매자 PII 폐기+30일 삭제, 가린 주문 사실(상품·금액·날짜·처리 내역)은 **정책상 가림/PII 파기 기한부터 한국 달력5년 뒤 삭제**, 판매자 확정 탈퇴 효력+30일 전부 삭제, **각 유효 기한의 백업 잔존 최대+7일**. 7/30일은 기준 instant의24시간 단위, 5년은 같은 달력 시각(윤일은 대상 연도 말일)이며 실제 처리/복원으로 재기산하지 않는다. 탈퇴 효력 사건·재가입 귀속은 GAP-11 미정, T277-26의 시계/제한 primitive와 T277-27의 공유 참조/증거 종료 계약 범위는3-3절을 따르며, 전체 물리 통합 실증은 T277-29에서 별도 실행 범위 배정이 필요하다. 인프라는 schema/정책을 바꾸지 않는다([DB §9](DB.md#9-보존-기간가림삭제), [SERVICE_SPEC BR-009](../SERVICE_SPEC.md#BR-009), [DEC-035 PR #4](https://github.com/tom783/sellerOrder/pull/4)).
- **민감 파일/DB 백업 버킷은 Object Versioning 끔, soft delete 보존0(끔)**. GCS는 새 버킷에 soft delete7일이 기본이므로 단순 delete를 실제 파기로 착각하지 않는다. 변경 전 soft-deleted 객체에는 새 정책이 소급되지 않으므로 기존/이관 버킷의 잔존을 별도로 확인한다. 보존 잠금/Bucket Lock은 삭제 기한을 방해할 수 있어 초기 사용 금지([soft delete](https://docs.cloud.google.com/storage/docs/soft-delete), 확인 2026-12-13).
- DB 밖 제어 원장/IaC 상태는 별도 보존 정책·generation 조건부 쓰기로 관리하며 업무 DB와 같이 롤백하지 않는다. 원장에 PII/비밀을 넣지 않는다. runtime에 상태 버킷 접근/원장 범용 덮어쓰기·삭제 권한 없음. 배포물은 현재+직전 복구 가능한 버전·서명 공개키를 보관하고 5GiB 초과 시 릴리스 보존 계획을 검토한다.

기한 정리는 앱/관리 작업이 책임지고 lifecycle만으로 분 단위 파기를 보장하지 않는다. 3절 복원 후 가림/파기 원장 재적용, 5년·탈퇴 파기, backup snapshot/export/복구 시험본·로컬 임시본까지 같은 기한을 검사한다. 비용을 줄이려고 주문 보존을 단축하지 않는다.

## 6. 서버 스케줄러와 실행기 경계

### 6-1. 상주 예약 실행

작업자 내부의 **10초 tick [제안]**이 DB의 도래 시각을 읽는다. 호스팅 cron·웹 요청·판매자 PC를 서버 예약의 시계로 쓰지 않는다. tick은 판매처 API 폴링 주기와 무관하다. 예약 발생분 키 `(판매자, 상품 스케줄, 예정 시각, 작업 종류)`를 유일하게 등록하고 트랜잭션으로 Job/outbox를 함께 남긴다. 재시작·두 프로세스 경합·장애 후 따라잡기를 DB 유일키와 임대로 제어한다.

- 수집은 상품별 발주 스케줄 **45분 전**·지금 수집·판매자가 켠 선택 주기만. 같은 계정의 겹친 수집은 합쳐 처리하고 마지막 성공−겹침(초기 10분 제안)으로 이어받는다. 실패한 읽기에 성공 cursor를 기록하지 않는다. 토스 조회 31일 제한·페이지 끝까지 처리, 열린 주문/클레임 재조회는 API/TECH_SPEC 책임이다.
- 발주 전송·송장 반영 직전 취소/클레임 재조회가 필수다. 결과 불명은 재조회 먼저. API 본문 `TOO_MANY_REQUEST`도 제한으로 처리한다. 토스의 셀러별 읽기/쓰기 한도와 단건 재조회/클레임 목록 주기를 별도로 관리한다. 클레임 목록은 r7의 **15분** 기준과 공식 제한을 대조한다. 정기 목록을 10초 tick마다 부르지 않는다.
- 긴급 시각은 발주−30분·발송 기한 당일 15시·클레임 기한−4시간. 이미 취소되어 클레임 기한이 없는 공급사 무응답도 발송 기한 당일 15시다(TRN-CAN-06). 예외 저장·알림 outbox를 한 원자적 경계로 처리한다.

<a id="6-2-업무-시간-0822시-판정-r7-확정"></a>

### 6-2. 브라우저 업무 시간 08~22시 판정

브라우저 방식과 AI 예약에 관한 이 절의 계약은 다음 버전의 기준이다(DEC-045). 토스 API와 연결 거래의 서버 처리에 관한 행은 1단계에도 적용한다.

DEC-027은 브라우저 방식의 판매자 설정으로 24시간 확장을 허용한다. 다만 현재 두 시각 계약은 이를 표현하지 못하며 시작=끝을 24시간으로 해석하지 않는다. 명시적 표현·창 전환·600회 계산과 이관은 **T277-109**에서 수렴한다(T277-110과 T277-116 병합 후 착수); 여기서는 새 값이나 이관 방식을 정하지 않는다. 아래는 현행 창 계약이다.

시각 저장은 UTC, 판정은 `Asia/Seoul`, 기본 창은 **[08:00, 22:00)**다. 시작 포함·끝 제외이며 판매자가 넓히거나 좁힐 수 있다(BR-016 `1dfd8ea`). 좁혀서 예정 시각이 창 밖이 되면 넓힐 때와 같은 경고를 보이며 그 경고만으로 저장을 막지는 않는다. 자정 넘김을 허용한다. 예: 08:00~다음 날 02:00은 하나의 업무 시간이고 하루 600회도 그 창 단위다. **시작=끝은 입력 검증으로 저장 거부(HTTP 422)**하며 24시간으로 해석하지 않는다(TECH_REVIEW C-01). 업무 시간 변경은 다음 창부터 적용하고 진행 중 창의 600회 사용량은 유지한다(TECH_SPEC 3-2).

| 대상/경계 | 실행 계약 |
|---|---|
| 브라우저 읽기·쓰기·세션 점검 | 설정 경고·예정 Job 생성·실제 외부 동작 직전 서버와 실행기가 모두 판정. PC 시계를 신뢰해 창을 넓히지 않음 |
| 업무 시간 밖 읽기/점검 | 건너뛰고 다음 **기존 예약 수집**이 조회 창을 이어받음. 창이 열린다는 이유만으로 추가 수집 예약 안 만듦 |
| T−60/T−15 점검 | 예약당 최대 2회. **업무 시간 밖에는 점검하지 않음.** T−60이 창 밖이고 작업 시각 T가 창 안이면 창이 열린 뒤 작업 전까지 **한 번만** 점검(T−15가 창 안이면 T−15, 아니면 창 시작 시각). T가 창 밖이면 점검도 없음. 점검을 못 한 읽기는 건너뛰어 다음 기존 예약이 조회 창을 이어받고, 점검을 못 한 쓰기는 판매자 직접 처리 예외. 세션 유지용 접속이나 창 밖을 메우는 추가 접속 없음 |
| 업무 시간 밖 쓰기 | 다음 창 시작이 긴급 기준 시각보다 **앞**이면 그때로 미룸. 아니면 예정 시각에 판매자 직접 처리 예외. 기한/취소 상태 재검증 없이 밀린 쓰기를 일괄 재실행하지 않음 |
| 창 종료 때 진행 중인 쓰기 | 이미 시작한 **한 건의 쓰기 뒤 확인 조회만** `confirmation_until = not_after + 5분` 안에서 허용(6-3절). 새 쓰기는 시작하지 않음. 상한을 넘겨도 확인되지 않으면 **결과확인필요 + 해당 계정 새 쓰기 중지**, 자동 재쓰기·재할당·재개 없음 |
| 토스 API·서버 파일 해석·긴급 알림·가림 | 브라우저 창 제한을 적용하지 않음. 판매처 호출 한도·상품 예약·기한 정책은 따로 준수 |
| 연결 거래의 서버 시스템 처리 | 활성 판매자 간 연결의 게시·확인·송장·회신 등 DB 함수/서버 처리는 브라우저 업무 창을 참조하지 않고 24시간 무인 실행 대상이다(DB §19.13, DEC-027·043). 연결·권한·자동 전송 자격·상품 예약·기한 등 다른 승인 조건은 유지한다. 미가입 거래처는 기본 파일 내려받기만이며 3PL·택배사는 자동화 대상이 아니다 |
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

이 절의 실행기 배포·업데이트 계약은 다음 버전의 기준이다(DEC-045).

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

<a id="9-관측pc-알림공급사-알림"></a>

## 9. 관측·사용자 알림

### 9-1. 사용자 전달 계약

앱 예외함 `exceptions`가 원본이다. `state_events → outbox_events → notifications → notification_deliveries`를 서버 worker가 처리하며 PC·휴대폰 모두 같은 알림 ID를 참조한다([API](API.md), [DB §19.10](DB.md)). 화면 SSE와 재접속 `Last-Event-ID`·저장 목록 cursor는 **앱 화면 동기화**이고, 동의한 PC·휴대폰의 OS 알림은 **Web Push만** 사용한다(DEC-017). 별도 Mac OS 알림 발송 경로를 보장하지 않는다. 화면과 푸시는 같은 ID로 중복 표시를 억제하되 앱 읽음·업무 해결·푸시 공급자 접수·기기 표시는 서로 다른 사실이다. cursor 만료는 저장 목록의 미해결 상태를 다시 읽어 복구한다.

구독은 기존 `desktop_push_subscriptions`를 사용한다. 현행 API 요청은 `deviceType=pc`만 허용하며 휴대폰은 DB의 `mobile` 허용 이관과 소비자·worker 검증 뒤 별도 API PR로 개방한다. 유효 endpoint는 판매자·사용자를 통틀어 하나이며 끝난 행은 되살리지 않는다. 발송 원장은 `client_event_id = notification_id`로 고정해 알림×구독의 중복 의도를 막고, 동의 이전의 알림은 나중에 등록한 기기에 보내지 않는다(DB §21.2·21.8). 발송 직전에 대표 권한·대상 귀속·구독 유효성, 연결이 필요한 경우 원래 거래 연결의 활성 상태를 확인한다. Topic·기기 tag와 동일 ID의 SSE 중복 처리는 DB 유일성과 별개의 책임이다. 수취인 개인정보·증명 토큰 없이 사실과 인증 뒤 화면 링크만 구성한다.

직접 발송 응답의 404 또는 해당 공급자가 만료·삭제된 구독이라고 명시한 410만 해당 구독을 무효로 하고 암호값을 지운다([RFC 8030 §7.3](https://www.rfc-editor.org/rfc/rfc8030.html#section-7.3), [§6.3](https://www.rfc-editor.org/rfc/rfc8030.html#section-6.3)의 410 receipt는 그 근거가 아님). 401·403은 값을 보존하고 먼저 해당 구독에 `send_blocked_at`을 기록해 발송을 중지·경보한다. 다른 구독 여럿에서 발생하거나 서명·시각 오류로 확인되면 해당 키 범위도 중지한다. 여럿의 숫자는 T277-124에서 정한다. 자동 키 중지는 worker 메모리에 두며 재시작하면 발송 시작 전에 `send_blocked_at` 수를 다시 세어 판단한다. 같은 값의 재등록으로 구독 중지를 풀지 않는다. 429는 Retry-After를 고려하되 지금은 최초 1회만 허용하므로 재시도하지 않는다. **5xx와 시간 초과는 접수 후 발생했을 수도 있어 `unknown`으로 종료하고 같은 발송을 재시도하지 않는다.** 나머지 응답 분류는 DB §21.10의 풀스택 후속이다.

권한 거부·브라우저 종료·오프라인에서 OS 표시를 보장하지 않으며 다음 접속 시 원본 목록과 긴급 상태를 복구한다. 발송 전에 시도를 기록하고 HTTP 자동 재시도를 끈다. `max_attempts=1`인 현재 자동 재시도는 모두 닫혀 있다. 불명은 성공으로 해석하지 않고 `unknown`에서 재시작하지 않는다. 나중에 재시도를 열려면 DB §21.7의 별도 migration·시험·승인이 필요하며 불명 재시도는 PC·휴대폰 중복 표시 실증과 기획의 중복 위험 수용도 필요하다. 원장 유일성이나 공급자 접수는 외부 발송 정확히 한 번 또는 OS 표시를 보장하지 않는다. 알림 실패가 예외 생성을 막거나 예외를 해결 처리하지 않는다. 알림톡·SMS·메일을 자동 대안으로 추가하지 않는다. 긴급 알림 1분은 제안이며 실측 결과가 아니다.

**유출 의심의 단일 사고 경로(R204·R213·R221):** 승인 없이 즉시 하는 조치는 해당 환경의 신규 발송과 등록 차단까지다. 사전 승인이 없으면 닫은 채 오너 승인을 기다린다. 진행 중 발송은 결과 또는 시도 기한으로 종료한다. worker·PG·VM 신원 오염을 포함해 유출 경로를 차단하고 확인한 뒤에만 새 키를 주입한다. 등록이 DB에 저장되기 전에도 진행될 수 있으므로 DB 행 수로 진행 중 등록 0을 증명하지 않는다. 등록 차단 설정으로 worker를 재기동하고 이전 프로세스 종료를 확인한 뒤 유효 구독을 일괄 종료한다(T277-121).

승인 뒤 새 VAPID·저장 KMS 버전을 만들고 옛 버전을 비활성화하며, web 공개키와 worker 설정을 함께 반영한다. 옛 VAPID를 새 구독용·기존 구독 전용 목록에서 빼고 Secret Manager 옛 버전도 비활성화한다. 운영 DB의 모든 유효 구독을 끝내고 암호값·감싼 키·참조·비교값과 대기 발송을 종료한다. 재개는 **유출 경로 차단 확인, 진행 중 등록 0, 유효 구독 0, 옛 VAPID 양쪽 목록 제거 및 Secret Manager 비활성화, 대기·진행 발송 0**을 모두 충족한 뒤다. 파기는 별도 승인이다. 업무 원본·알림 목록을 보존하며 개별 구독만 고르는 R202 사고 경로는 두지 않는다.

**운영 스위치:** DB 밖 worker 설정으로 운영자가 재배포 없이 발송만 또는 발송과 등록을 함께 닫는다. 재시작 뒤에도 유지되고 설정이 없거나 읽지 못하면 닫힌다. 닫혀도 진행 발송의 시도 기한 정리는 계속한다. 구현은 T277-124, 운영은 DevOps다. 자동 키 중지의 메모리 동작과 구분한다.

서버는 브라우저 구독을 대신 해지하지 못한다. 판매자의 다음 방문 때 브라우저가 옛 구독을 해지하고 새로 구독해야 한다. **R207 기획 확정:** 알림 허용이 남아 있고 기존에 켠 구독이면 키 종료·유출 의심·키 소실 뒤 자동으로 다시 켠다. “직접 끈 사람은 켜지 않는다.” 다른 계정은 앞 계정 설정을 물려받지 않고 새로 묻는다. 서버 재개 관문을 이 자동 동작이 우회하지 않는다.

옛 개인키와 구독값이 유출되면 브라우저 해지 전까지 외부인이 직접 발송할 위험이 남는다. 이미 시작했거나 공급자에 넘어간 요청도 차단 후 도달할 수 있으며 취소를 보장하지 않는다. T277-121 격리 실증 후 이 위험과 함께 신속 대응의 사전 승인 묶음인 ① 새 VAPID·KMS 버전 생성과 옛 버전 비활성화 ② web 공개키·worker 설정의 공동 운영 반영 ③ 운영 DB 유효 구독 전체 종료·암호값 삭제를 대상별 오너 개방 판단에 올린다. R213은 문서 반영만 승인했다.

**복원:** 발송·등록·outbox를 닫고 복원 환경에 VAPID private을 주입하지 않는다. DB §21.8의 owner transaction으로 복원된 유효 구독을 모두 `restored`로 끝내고 암호값을 삭제하며, `waiting`·`retry_wait`는 `cancelled`, `sending`은 `unknown`으로 종료하고 기존 `unknown`은 보존한다. 유효 구독과 대기·진행 발송이 0인지 확인하며 복원 뒤 허용 키 목록을 옛 판으로 되돌리지 않는다. 복원 뒤 실제 전송 이력과 `cancelled`는 다를 수 있다. 복원 후 재구독은 한 번 묻고 거절·닫기 또는 사용자가 직접 끈 경우 자동으로 켜지 않는다. 기존 보존·복원 관문과 11절 증거를 모두 충족하기 전 개방하지 않는다.

**R207의 나머지 기획 결정:** 로그인 만료 뒤에도 알림은 보낸다. 다른 기기에서 원격 로그아웃하면 해당 구독을 즉시 끝내고 같은 계정의 재로그인 때 다시 켠다. 로그인 만료 상태로 알림을 받는 기기는 목록에서 끌 수 있어야 한다. 푸시 서비스의 보관 시간은 처리 기한까지 최대 24시간이며 기한이 없으면 24시간, 기한이 지났으면 보내지 않는다. 마지막 방문 뒤 설정 기간 동안 미접속이면 종료하고 재방문·로그인 때 자동으로 켠다(초기 90일은 시범 운영 중 변경 가능한 제안값). 알림에는 받는 사람 이름·연락처·주소·금액·구매자 정보를 넣지 않는다.

기획 [PR #153](https://github.com/tom783/sellerOrder/pull/153)은 브라우저 권한·직접 끔·복원 뒤 한 번 묻기를 담았다. R207은 [기획 PR #164](https://github.com/tom783/sellerOrder/pull/164)의 병합판 `65752c7`에 반영됐다. **T277-131의 DB 계약/이관, T277-136 API와 T277-124 구현의 R207 수렴은 공개 전 선행**이다. DB §21.7의 5분 TTL은 이 기획 답 전 제안이며 24시간 정책의 구현 근거로 쓰지 않는다.

### 9-2. Cloud Logging/Monitoring 제안

| 신호 | 수집/경보 제안 | 대응 |
|---|---|---|
| 외부 HTTP health | **10분(`period=600s`)·실제3개 checker locations**, URL1개/구성1개, 2회 실패. 월730×60÷10×3=13,140 executions | 무료 차감 전 세전 $3.942, 전용 프로젝트 무료 적용 후 uptime 청구0(10-2절). 실제 위치 수는 아래 명시 선택으로 한정. 외부 탐지 지연은 약20분 이상 가능해 빠른 내부 지표 부재 경보와 병행 |
| 앱/예약·외부 쓰기 | 1분마다 tick/worker 살아있음, 2분 부재·due Job60초/수집+5분 지연·불명확 쓰기 즉시 | 계정 새 쓰기 중지/재조회·누락 예약·승인된 복구. 가림/파기/백업 경보는 비용 때문에 끄지 않음 |
| 웹 푸시 전달 | 원장 대기·지연, worker 생존, 공급자 접수·실패·무효 구독·결과 불명 건수와 가장 오래된 대기 시간을 낮은 cardinality로 관측. 임계값·당번은 DevOps가 실측 후 정함 | 재시도 폭주·무효 구독·불명 누적을 조사하고 원본 예외는 유지. 구독 endpoint·키·본문·PII는 로그/지표에 넣지 않음 |
| 호스트/PG | 기본 GCE CPU/디스크 I/O, 선택 메모리/디스크/DB 연결·lock·가장 오래된 Job. 연결70%, 디스크70%/85%, 메모리80%10분 | 쿼리·동시성·VACUUM/아카이브 실패 근본 원인 확인. E2는 이전 AWS T계열 CPU credit 과금 신호를 쓰지 않음 |
| 백업/원장/삭제 | full24시간 이상 지연·WAL 업로드/복구 시점5분 초과·기한 파기15분 초과·원장 기록 실패 | 접근/새 쓰기를 안전하게 제한하고 DevOps/DB 담당 조사. 원장 없는 복구 개방 금지 |
| 비용/용량 | 세전89 USD 기준50/80/90/100% 및 예상100%, 세금 포함 총액/환율·월/일 사용량 초과 | 10-3절. 경보가 지출을 강제 차단하지 않음 |

uptime 기능 근거(확인2026-12-13): [REST UptimeCheckConfig](https://docs.cloud.google.com/monitoring/api/ref_v3/rest/v3/projects.uptimeCheckConfigs)는 `period`를 **60s/300s/600s/900s**만 허용하고, `selectedRegions`는 최소3개 locations를 포함해야 한다. [공식 생성 가이드](https://docs.cloud.google.com/monitoring/uptime-checks?hl=en)에 따라 **`selectedRegions=[EUROPE,SOUTH_AMERICA,ASIA_PACIFIC]`**를 제안한다(각1개 checker location, 합계3). region 항목 수와 실제 location 수는 다르며 `USA` 하나도3개 locations를 포함한다. **빈 선택·`REGION_UNSPECIFIED`·콘솔 Global 기본값을 사용하지 않는다.** 구축 전에 [uptimeCheckIps 목록의 region/location](https://docs.cloud.google.com/monitoring/api/ref_v3/rest/v3/uptimeCheckIps/list)과 실제 설정/발생 시계열을 대조해 distinct locations=3·URL/구성=1을 확인한다. IP 개수를 검사 위치 수로 세지 않는다. 위치가 N개로 바뀌면 **h×60÷주기(분)×N locations×대상 URL 수×$0.30/1,000**으로 원가를 다시 수렴하며 현재3배수를 유지한 채 설정을 넓히지 않는다. 실제 생성/검증은 하지 않았다. 이 외부 health 주기는 사용자 긴급 알림1분의 전달 계약과 별개다.

로그5GiB/월(감사 포함), 일반 로그14일, PII 없는 운영 보안 감사1GiB/월·90일(정상상태 3GiB 중30일 초과분2GiB)로 계산한다. Cloud Logging 저장 위치도 서울로 명시하며 불필요한 `_Default`/사용자 버킷 중복 저장·다중 sink를 피한다. 호스트 에이전트 기본 지표를 전부 수집한다고 가정하지 않고 **유료 custom ingestion5MiB/월, 낮은 cardinality 8시계열 수준**으로 선택한다. 청구 byte는 실제 시범 측정으로 확정하며 한도를 지키지 못하면 비용 재설계한다. Monitoring read API 월100,000시계열, Synthetic Monitor/유료 trace/Managed Prometheus/Flow Logs는 초기 미사용이다.

로그 필드: 가명 판매자 ID·request/trace/job/attempt ID·종류·시각·소요·결과 코드·이미지/실행기 판. 토큰·Cookie/Authorization·등록 코드·수취인·서명 URL·AI 원문·화면 원본은 제외한다. Caddy URI 경로 토큰·query는 직렬화 전에 안전한 route 이름으로 치환한다. SDK 재시도/프록시/오류/추적까지 합성 비밀 검출 음성 시험을 한다. 운영 감사90일을 주문 단계 기록5년 삭제의 근거로 사용하지 않는다.

[Observability 단가/무료 구간/alerting 시행일](https://cloud.google.com/products/observability/pricing), [Caddy stream reload](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)(확인 2026-12-13). Alerting 유료화는 공식 페이지상 2027-09-01보다 이르지 않게 예정되어 이번 확인일에는 별도 참조료0으로 계산하며 배포 직전 재확인한다. 연락 채널/당번·수신자는 오너/DevOps OPS에서 확정한다.

### 9-3. PG 오류·애플리케이션 전파의 PII 음성 시험(B3)

[PG17 공식 로그 설정](https://www.postgresql.org/docs/17/runtime-config-logging.html)(확인 2026-12-13)에 근거해 `log_error_verbosity=terse`, `log_parameter_max_length_on_error=0`, `log_parameter_max_length=0`, `log_min_error_statement=panic`, `log_statement=none`, duration 기반 SQL 기록은 미사용을 후보로 둔다. terse는 DETAIL/HINT/QUERY/CONTEXT를 줄이고 panic은 실패 SQL 기록을 높은 수준으로 제한하지만 **설정 하나나 이 묶음만으로 모든 PII가 사라진다고 보장하지 않는다**. 유일키 오류 MESSAGE·extension/audit·서버/클라이언트 오류·바인드/SQL·앱 예외 직렬화·프록시/로그 재시도에 합성 PII/암호문을 넣어 음성 시험한다. 원본 PG stderr/csv/json/파일을 Ops Agent나 Docker 로그 glob으로 그대로 올리지 않고, 로컬 원본·rotation·Docker 로그도 사본 inventory와 원 D+7의 실제 만료/복원 불가 검증 대상에 넣는다. 실데이터 전 음성 시험을 통과해야 하며 비민감 SQLSTATE·종류·시각·건수만 allowlist 수집하는 경계를 검증한다. 오류/파기 실패 자체를 숨기는 수집 제외는 허용하지 않는다.

## 10. 서울 월 원가·예비비·한계

**T277-130 푸시 증분과 현재 판단:** 아래 10-1·10-2의 3키·6버전 표와 A/B/C 총액은 **푸시 저장 KEK를 넣기 전 기준 모델**이다. 현재 제안은 푸시 전용 키 1개를 더해 4키·초기 과금 7버전, 푸시 회전 겹침 시 8버전이다. 아래 증분을 기존 모델에 더하며 과거 표를 새 총액으로 읽지 않는다. 수량은 예산 가정이지 자원 생성 승인이나 버전 상한이 아니다.

2026-12-24 KST에 재확인한 [Cloud KMS 공식 가격](https://cloud.google.com/kms/pricing)은 SOFTWARE 버전 시간당 **$0.000082192**, 암호화 작업 **$0.03/10,000회**다. ENABLED·DISABLED·DESTROY_SCHEDULED의 실제 시간 모두 과금하고 DESTROYED는 과금하지 않으며, 호출량과 시간은 실제 사용량에 비례한다. 수동 푸시 키에 Autokey 무료분을 적용하지 않는다. 기존 Secret Manager의 VAPID 슬롯을 쓰고 저장 DEK용 신규 비밀 슬롯은 0개라는 가정이며, VAPID 회전의 추가 활성 버전·접근 횟수가 기존 12버전·10,000회 가정을 넘으면 [Secret Manager 가격](https://cloud.google.com/secret-manager/pricing)(같은 날 확인)으로 별도 합산한다. 무료량은 계정 공유이므로 확인 전 차감하지 않는다.

| 푸시 KEK 가정 | 730시간 세전 / VAT 10% 포함 | 744시간 세전 / VAT 10% 포함 |
| --- | --- | --- |
| 1버전 증분 | 1×730×0.000082192 = $0.06000016 / $0.066000176 | $0.061150848 / $0.0672659328 |
| 회전 겹침 2버전 증분 | 2×730×0.000082192 = $0.12000032 / $0.132000352 | $0.122301696 / $0.1345318656 |
| 기존 A 추천 모델 + 2버전, 전체 호출이 기존 가정 안이라는 예시 | $95.9154980223 + $0.132000352 = **약 $96.05** | $97.754973327 + $0.1345318656 = **약 $97.89** |

위 A 예시는 기존 무료 조건과 부하·환산 가정을 그대로 둔 비교이며 실제 청구나 상한 충족 판정이 아니다. 기존 표의 744시간 비교는 모든 사용량도 `744/730`배로 늘리는 보수 가정이다. 다른 A/B/C에도 실제 푸시 버전 시간과 초과 호출을 더한다. 사용월마다 10-2절의 **월 첫날 직전 영업일 ECOS 원/미국달러 매매기준율 R, 세금 포함 상한 100×R원**을 고정하고, 실제 한국 청구 계정의 KRW SKU·VAT·환산·수수료·지원료와 프로젝트 전체 청구액을 대조한다. 예산 환율 R은 Google 청구 환율이 아니다. 구축 전에는 계정 KRW SKU·사용월 R·세금 기준 견적으로 판정하고, 개방 전에는 격리 실측 호출량을 넣어 재견적하며, 개방 뒤 첫 달에 실제 청구를 대조한다. 해당 단계의 견적·기준이 미확인이거나 상한을 넘으면 다음 단계를 보류한다. 새 한도를 승인된 것으로 정하지 않는다.

**월 호출 산식(DB §21.5):** 같은 값 등록 확인은 0회, 새 등록·실제 값 교체 각각 Encrypt 1회, 구독값을 읽는 발송 시도마다 Decrypt 1회다. 정상 저장 키 회전은 성공 행 `N`마다 Decrypt 1 + Encrypt 1 = **2N**회다. 복원은 복원된 구독을 풀지 않고 끝내므로 구독 종료 자체는 0회, 유출로 모두 끝내는 처리도 복호화 0회다. 복구 후 새 등록은 행마다 Encrypt 1회, 검증·실패·경합·재시도·중단 후 재실행은 실제 호출을 별도로 더한다. 예를 들어 1만 행 회전은 성공분 2만 회, 기존 호출 예산 밖이면 $0.06 세전·$0.066 VAT 포함이다. 이는 수량 예시이며 실측이 아니다.

`Q = 기존 토스·연락처·릴리스 등 전체 호출 + 푸시 신규/교체 Encrypt + 발송 Decrypt + 회전 Encrypt/Decrypt + 복구 후 등록·검증·실패/경합/재실행`으로 **중복 없이** 합한다. 기존 730시간 Q=100,000 가정을 넘는 증분은 `max(Q−100,000,0) × $0.03/10,000` 세전이다(744시간 비교의 기준 Q는 기존 가정대로 100,000×744/730). 행 수·발송량·중복 실패·유출 후 재등록량·버전별 실과금 시간은 미확인이다. T277-121은 환경과 판을 고정해 전체 Q·Secret 접근·복구비를 실측하며 청구 대조 시점은 위 관문을 따른다. 실증하는 달은 임시 환경·키·비밀·저장·로그까지 합산해 별도 견적한다. 신규 키·IAM·비용과 실행은 오너의 별도 승인 대상이다.

### 10-1. 무료 차감 전·세전 비교 기준과 공식 단가

**기존 자원 단가 확인일 2026-12-13 · 연락처/KMS 재확인 2026-12-14**, USD 공개 온디맨드 단가·월 **730시간** 기준이다. 공식 페이지의 region selector를 **Seoul(asia-northeast3)**로 대조했다. VM/SQL/Storage/PD의 공개 HTML에 포함된 지역별 가격 데이터도 직접 읽어 Iowa 기본 화면값과 구분했다. 이는 견적 모델이고 청구/부하/복구 실측이 아니다. **이 표는 무료 차감 전·세전 비교 기준**이다. 추천 총청구 모델은 10-2절에서 프로젝트별 두 무료분과 한국 VAT10%를 반영한다. 신규 크레딧·CUD/약정·Spot·사후 세액환급으로 상한을 맞추지 않는다.

| 항목 | 공식 단가(USD)·단위·직접 근거(각 확인 2026-12-13) | A 가정·계산 | A 월 USD |
|---|---|---|---:|
| VM | [E2 일반 머신 가격](https://cloud.google.com/products/compute/pricing/general-purpose): e2-standard-2 서울 **0.08596572/h** | 1대×730h | 62.754976 |
| 예약 외부 IPv4 | [네트워크 가격](https://cloud.google.com/vpc/network-pricing#ipaddress): in-use0.005/h, 미연결0.01/h | in-use1×730h | 3.650000 |
| 부팅 PD | [디스크 가격](https://cloud.google.com/compute/disks-image-pricing#disk): 서울 pd-standard **0.052/GiB월** | 20GiB×0.052 | 1.040000 |
| DB PD | [동일 디스크 가격](https://cloud.google.com/compute/disks-image-pricing#disk): 서울 pd-balanced **0.13/GiB월** | 30GiB×0.13. VM 정지 시도 과금 | 3.900000 |
| 자체 PG 엔진 | [PostgreSQL17](https://www.postgresql.org/docs/17/continuous-archiving.html) | 같은 VM 자원, 별도 상용 라이선스/관리형 DB0 | 0 |
| 백업 full/WAL | [Cloud Storage 가격](https://cloud.google.com/storage/pricing#storage-pricing): 서울 Standard **0.023/GiB월** | 1-2절 비압축240GiB×0.023 | 5.520000 |
| 기타 객체 | [동일 Storage 가격](https://cloud.google.com/storage/pricing#storage-pricing) | 파일20+배포5+원장/상태/여유5=30GiB×0.023 | 0.690000 |
| 객체 쓰기/목록·읽기 | [Storage operations](https://cloud.google.com/storage/pricing#operations-pricing): regional flat Standard A0.005/1,000, B0.0004/1,000 | **A 전체5버킷/백업/복원/원장** Class A300,000·B500,000: 300×.005+500×.0004(10-1-1절) | 1.700000 |
| 객체 직접 다운로드 | [Storage 인터넷 전송](https://cloud.google.com/storage/pricing#network-pricing): 한국 포함 아시아(중국 제외) **0.12/GiB** | 썸네일/배포물 등20GiB×0.12. 민감 파일은 VM 경유분에 포함 | 2.400000 |
| VM 인터넷 egress | [Premium 네트워크 가격](https://cloud.google.com/vpc/network-pricing#internet_data_transfer): **서울 출발→한국/북미/유럽0.19/GiB**(첫10TiB), 일반아시아0.19(첫1TiB)·중국0.23(첫10TiB) | API/SSE/WSS·민감 다운로드·외부 요청 합계10GiB를 한국 요금으로 산정. Iowa 기본표의0.12를 서울에 적용하지 않음 | 1.900000 |
| 같은 리전 데이터 이동 | [GCS 전송](https://cloud.google.com/storage/pricing#network-pricing)·[Artifact 전송](https://cloud.google.com/artifact-registry/pricing#data-transfer) | 서울 GCS↔VM·서울 레지스트리→VM은 동일 리전, 별도 과금0. 해외/교차리전/외부 CI pull은 포함 안 함 | 0 |
| 로그/감사 | [Logging 가격](https://cloud.google.com/products/observability/pricing): 유입0.50/GiB, 30일 초과 보존0.01/GiB월 | 5×.50+감사 추가2×.01 | 2.520000 |
| 유료 custom metrics/API | [Monitoring 가격](https://cloud.google.com/products/observability/pricing):0.258/MiB, read0.50/백만 시계열 | 5MiB×.258 +100,000/1,000,000×.50. 기본 GCE 지표 무료 | 1.340000 |
| 외부 uptime | [Monitoring 가격](https://cloud.google.com/products/observability/pricing):0.30/1,000 executions, [REST 기능](https://docs.cloud.google.com/monitoring/api/ref_v3/rest/v3/projects.uptimeCheckConfigs)·9-2절의 실제3 locations | 730h×60÷10분×3 locations×URL1개÷1,000×.30 =13,140 executions | 3.942000 |
| KMS | [Cloud KMS 가격](https://cloud.google.com/kms/pricing)(**재확인 2026-12-14**): SOFTWARE **0.000082192/버전h**, crypto0.03/10,000·관리 API 무료 | **3키·과금 6버전**. 선행 4버전 월환산 .24 + 연락처 2×730×.000082192 + 전체 Q=100,000/10,000×.03(아래 증분·반올림 기준) | **0.66000032 ≈0.66** |
| Secret Manager | [비밀 가격](https://cloud.google.com/secret-manager/pricing): 활성 version/복제위치0.06/월·access0.03/10,000 | 서울1곳·12버전×.06 +10,000/10,000×.03, 자동rotation 알림0회 | 0.750000 |
| 이미지 레지스트리 | [Artifact Registry 가격](https://cloud.google.com/artifact-registry/pricing#storage):0.10/GiB월 | 앱·PG 커스텀 이미지/복구용 고정 판 합계 서울5GiB×.10, SHA 불변. Cloud Build/Artifact Analysis API 미사용, 초과 시 재견적 | 0.500000 |
| 월 복원 훈련 | 위 VM/PD 공식 단가 | 격리 VM1대×4h: .08596572×4 +(20×.052+30×.13)×4/730, 추가 외부IP0·Google API private access/IAP | 0.370931 |
| OS·관리/기타 | [일반 이미지/유료 이미지](https://cloud.google.com/compute/disks-image-pricing), [IAM](https://cloud.google.com/iam/pricing), [IAP](https://cloud.google.com/iap/pricing) | 일반 Ubuntu·PG/Compose/Caddy, IAM/IAP TCP 자체0. **Cloud NAT/LB/CDN/DNS managed zone/GCS Autoclass/별도 snapshot/Cloud SQL/상주staging0개** | 0 |
| **A 합계** | **중간행 반올림 전 합산** | **730시간 모델, 무료 차감 전** | **93.637907 ≈ $93.64** |
| **A 무료 미적용 시 VAT10% 포함** | 한국 청구지 가정, 상한 초과·배포 차단 | 93.637907293×1.10 | **$103.00(초과 $3.00)** |

DB 백업은 pgBackRest full/WAL이고 **별도 PD snapshot은 초기 0개**다. 추가할 때 서울 Standard snapshot **$0.064/GiB월**([공식](https://cloud.google.com/compute/disks-image-pricing#disk), 같은 확인일)·전송·파기 상한을 다시 계산한다. 예시20GiB 상주면 +$1.28지만 백업 중복을 자동 생성하지 않는다. 아카이브/Coldline 최소 저장 기간·retrieval 과금을 피하려고 파일/7일 백업은 Standard다. 공개 배포 artifact 다운로드의 무제한 증가도 전송비다.

**B/C 대체 계산**(동일 로그·키·전송 가정, A의 VM/DB PD/자체 백업/훈련과 자체 PG 요청 예산을 교체):

**연락처 증분은 실행환경 A/B/C 모두 공통**이다. 키 대안 B를 쓰므로 각 실행환경의 선행 세전 합계에 2버전×730h×0.000082192=**0.12000032 USD**를 더했다. 선행 모델의 기존 4버전 월환산 0.24 USD를 보존한 증분 비교다. 기존 4버전도 시간단가로 다시 산정하면 730h에 0.00000064 USD 세전이 더해지고, 6버전 전체+10만회는 0.66000096 USD가 된다. 이 미세 차이는 아래 센트 표시를 바꾸지 않으며 실제 견적에서는 모든 버전-시간을 합산한다. 기존 총호출 10만 회 예산에 연락처까지 포함된다는 실측은 없다.

연락처 읽기/쓰기·회전·복원·검증·실패 재시도를 기존 암복호화/서명과 중복 없이 합친 **전체 Q**가 100,000을 넘으면 **0.03×max(Q−100,000,0)/10,000 USD 세전**을 추가한다(744h 비교는 기존 전체 호출 가정도744/730배). 필드3개 N행을 새 DEK/nonce로 전체 회전하는 예시는 old unwrap3N+new wrap3N=**6N회**이며 미등록 email은 줄어든다. 1만행 6만회가 기존 예산 밖이면 **0.18 USD 세전/0.198 VAT포함** 추가다. 관리자 API 무료가 재암호화 작업료 무료를 뜻하지 않는다. 연락처2버전 증분은744h **0.122301696 USD 세전/0.134531866 VAT포함**이며, ENABLED/DISABLED/DESTROY_SCHEDULED 모두 과금한다. 누적3버전 이상·종료 지연은 재계산/승인 대상이고 Autokey 무료분은 적용하지 않는다. Secret Manager 10개/12버전은 유지한다.

| 변경 항목 | B 공유 코어 | C 전용 코어 | 공식 근거(확인 2026-12-13) |
|---|---:|---:|---|
| 앱 e2-medium | .04298286×730 = **31.377488** | 동일 | [E2 가격](https://cloud.google.com/products/compute/pricing/general-purpose) |
| Cloud SQL compute | db-g1-small .0455×730 = **33.215000** | (1vCPU×.0537 +3.75GiB×.0091)×730 = **64.112250** | [SQL 서울 가격](https://cloud.google.com/sql/pricing#instance-pricing) Enterprise general-purpose/Single zone, Plus/HA 단가와 구분 |
| SSD20GiB | 20×.221 = **4.420000** | 동일 | [SQL storage](https://cloud.google.com/sql/pricing#storage-networking-pricing) |
| managed backup 사용40GiB | 40×.104 = **4.160000** | 동일 | [SQL backup 단가](https://cloud.google.com/sql/pricing#storage-networking-pricing), 증분 실사용은 아직 가정 |
| WAL/PITR | Cloud Storage WAL 추가 인스턴스 비용 **0** 조건 | 동일 | [Cloud SQL restore/WAL](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/restore). 디스크 WAL/DB 증가를 SSD 할당 안에 감시 |
| 월 복원 훈련4h | 앱(.04298286×4+1.04×4/730)+SQL(.0455×4+4.42×4/730) = **0.383849** | 앱 +SQL((.0537+3.75×.0091)×4+4.42×4/730) = **0.553149** | 위 compute/disk단가, private IP만·같은 zone·추가 public IP 없음 |
| 객체 Class A/B 요청 | A의$1.70을 **.70**(Class A10만/B50만)으로 교체 | 동일 | 자체 PG WAL 요청은 managed backup 경로가 아니므로 중복 계상하지 않음. 실제 앱 객체 작업량은 별도 검증 |
| **B/C 무료 차감 전·세전 합계** | **$93.65** | **$124.71** | A에서62.754976+3.90+5.52+.370931+1.70 제외 후 대체 비용/요청.70 추가(반올림 전) |

Cloud SQL은 공개IP0·private IP+PSA만, 앱/DB 같은 zone으로 VM-DB 전송 별도0을 가정한다. [SQL 네트워크 표](https://cloud.google.com/sql/pricing#network-egress-pricing)(확인 2026-12-13)는 같은 리전 Compute Engine 전송 무과금 조건을 제시한다. 다른 zone/region·export·미연결 public IPv4·복제·HA·스토리지 auto-grow는 자동 무료가 아니며 도입 시 재계산한다. 서울 managed DB 전용안은 앱 medium을 small로 줄여도 약$15.69 절감에 그쳐 **무료 차감 전 세전 약$109.03**이고 아래 두 무료분/과세를 반영해도 상한을 초과하며 앱 RAM2GiB/공유0.5CPU 대가가 있어 추천하지 않는다.

### 10-1-1. 백업 요청·감사·물리 정리 비용의 조건(S2)

분당 WAL1개 가정은 30일43,200개, **730h43,800개·744h44,640개**다. A의 기존 Class A10만 회 예산을 **30만 회/730h**로 올린다. 산식은 WAL 정상 생성43,800 +재업로드/재시도·목록·metadata 쓰기를 위한 보수 여유131,400 +full/manifest/info·expire 목록·다른 버킷 작업124,800=300,000이다. 이는 pgBackRest가 세그먼트마다 반드시4회 청구한다는 실측이 아니다. [공식 GCS 과금 분류](https://cloud.google.com/storage/pricing#operations-pricing)(확인 2026-12-13)는 insert/patch/update/list를 Class A, get/metadata 조회를 Class B, delete를 무료로 구분하며 **단일 JSON resumable upload는 HTTP 요청이 여럿이어도 Class A1회**다. 따라서 metadata 읽기를 A로 바꾸거나 업로드 청크 수를 그대로 과금 횟수로 세지 않는다. Class B는50만 회/730h 후보를 유지하고 삭제도 실제 횟수/증거는 측정한다.

이 변경으로 A만 세전 **+$1.00/730h**(20만÷1,000×.005), 무료 적용/VAT 포함 **+$1.10/730h·+$1.1211/744h**다. B/C는 자체 PG WAL을 직접 저장하지 않으므로 기존 앱 객체 요청 예산과 월 합계를 유지한다. 실제 pgBackRest 버전의 WAL/backup.info 갱신·full 파일 수·목록/페이지네이션·보존/재시도·복원 요청을 API/SKU별로 측정하고 전체5버킷의 실제 원가에 합산한다.

감사 로그는4절의 저장 경로가 검증됐을 때만 전체5GiB/월·90일 추가 보존2GiB 가정을 유지한다. 필터 실패·다른 sink 복제·대량 실패/삭제·재작성으로 늘면 유입/상주 bytes를 재산정한다. 물리 재작성/새 PGDATA·백업 중첩·추가 WAL·임시 디스크/실행 횟수의 **통합 비용은 아직 미확정**이며 현재 모델을 최종 운영 청구로 확정하지 않는다. T277-29 이후 별도 실행 범위와 증거/비용이 정해져100달러 안에 들어오는지 확인할 때까지 실제 배포는 차단한다. 압축·감사 누락·보존 완화로 초과를 숨기지 않는다.

### 10-2. 세금 포함100달러·조건부 추천 청구 모델

**상한 확정:** 인프라 항목296 질문e4542에 대한 오너 답e4545(2026-12-13)는 **세금 포함 100 USD**다. R34 시점의 세금 범위 미정을 이 답으로 대체한다. 한국 청구지를 기준 가정으로 삼는다. [Cloud Billing South Korea](https://docs.cloud.google.com/billing/docs/resources/vat-overview)는 한국 사용료에 **VAT10%**, 공개 SKU 가격은 세금 별도임을 명시한다. [한국 청구 안내](https://support.google.com/cloud/answer/9334954?hl=en)는 한국 주소 계정의 **KRW 청구·10% VAT·지역통화 SKU/환산**을 설명한다(모두 확인2026-12-13). 따라서10%는 공식 세율이며, **실제 적용 계정/지역통화 SKU·환산·결제 수수료는 아직 미확인**이다. 아래 USD 모델을 실제 KRW 청구로 검산하고 세금·수수료·지원료를 포함한 총청구액을 아래 사용월별 원화 예산 상한과 배포 전에 비교한다. 사후 환급/할인으로 최초 총청구액 초과를 상쇄하지 않는다. 실제 청구 통화/환산 기준·수수료·무료 적용·세금 포함 총액 검증이 끝날 때까지 실제 배포는 차단한다.

**원화 예산 기준 확정(오너 결정 2026-12-14, item:297 · T277-28 → T277-49 문서 반영):** 세금 포함 월 **100 USD**를 유지한다. **사용월 첫날의 직전 영업일**에 해당하는 [한국은행 ECOS](https://ecos.bok.or.kr/)의 **원/미국달러 매매기준율을 R(원/USD)**로 확인하고, **100×R원**을 그 사용월의 **세금 포함 원화 예산 상한**으로 고정한다. 기준 날짜·출처·환율·산출 상한을 다음 양식에 기록한다. 자료를 확인하지 못하면 임의 환율로 판정하지 않고 **배포를 보류**한다. 이 환율은 **예산 비교 기준**이며 **Google의 원화 청구 단가를 바꾸는 값이 아니다**. 제안 문서 병합은 이 자료 확인과 구분한다.

**배포 전 사용월별 기록 양식:** 현재 실제 사용월·환율 값이 지정되지 않았으므로 모든 입력은 미확인이다. 배포 검토 대상 사용월의 자료를 확인한 뒤 채우며, 자료 미확인 상태에서 자원 생성·배포 가능 판정을 하지 않는다.

| 기록 항목 | 확인값·근거 |
|---|---|
| 사용월(YYYY-MM) | 미확인 |
| 사용월 첫날(YYYY-MM-01) | 미확인 |
| 기준일(월 첫날의 직전 영업일, YYYY-MM-DD) | 미확인 |
| 한국은행 ECOS 통계/자료 식별(통계표명·코드, 원/미국달러 매매기준율 항목명·코드, 주기·단위) | 미확인 |
| 해당 기준일·항목·값을 확인할 수 있는 ECOS 직접 근거 링크 | 미확인 |
| R(원/USD) | 미확인 |
| 세금 포함 원화 예산 상한(100×R원, 세금 추가 가산 없음) | 미산출 — R 미확인 |
| 확인 시각(날짜·시각·시간대) | 미확인 |
| 확인자 | 미확인 |
| 상태·보류 사유 | **배포 보류 — 사용월·기준일·ECOS 자료·R·산출 상한 미확인** |

**조건부 추천 청구 모델:** sellerOrder 전용 GCP 프로젝트1개를 제안하고, [Observability 공식 가격표](https://cloud.google.com/products/observability/pricing)(확인2026-12-13)의 **일반 Logging 유입 최초50GiB/프로젝트·월**, **uptime 최초100만 executions/프로젝트·월**만 차감한다. 프로젝트 전체(운영·감사·시험/복구·모든 sink/구성 포함)의 정상730h 로그5GiB·uptime13,140회, 보수744h 로그5×744/730≈5.096GiB·uptime13,392회가 각각 이 범위 안이라는 전제다. 로그 비용의 **감사30일 초과 보존2GiB×.01=$0.02**는 그대로 남긴다. 무료 대상이 다른 vended network logs는 초기 미사용이며, 일반 로그 무료분으로 덮지 않는다. 기본 무료분은 신규가입 크레딧/약정/Spot이 아니고 계정 공유 무료량과 구분한다.

| 청구 모델(모두 USD) | 730h 계산·합계 | 744h 보수 계산·합계 | 세금 포함100달러 예비비(730/744h) |
|---|---|---|---|
| A 추천·세전 실제 청구 모델 | 93.637907293−로그유입2.50−uptime3.942 = **87.195907293** | 전체730h 모델×744/730 = **88.868157570** | 다음 행 |
| **A +VAT10% 총청구 모델** | 87.195907293×1.10 = **$95.9154980223 ≈95.92** | 반올림 전730h 세전×744/730×1.10 = **$97.754973327 ≈97.75** | **$4.08 / $2.25** |
| B 공유·같은 두 무료분+VAT | (93.648337368−6.442)×1.10 = **$95.93** | (93.648337368−6.442)×744/730×1.10 = **$97.77** | **$4.07 / $2.23** |
| C 전용·같은 두 무료분+VAT | (124.714887368−6.442)×1.10 = **$130.10** | (124.714887368−6.442)×744/730×1.10 = **$132.60** | **초과 $30.10 / $32.60** |
| A 무료 미적용+VAT(채택 불가) | 93.637907293×1.10 = **$103.00** | 93.637907293×744/730×1.10 = **$104.98** | **초과 $3.00 / $4.98** |
| B 무료 미적용+VAT(채택 불가) | 93.648337368×1.10 = **$103.01** | 93.648337368×744/730×1.10 = **$104.99** | **초과 $3.01 / $4.99** |

744h는 VM/IP뿐 아니라 월1회4h 복원 훈련·상주 용량·호출까지 **모든730h 가정을744/730배** 확대하는 보수 비교이며 공급자의 월 단위 청구 규칙을 바꾼 것이 아니다. 프로젝트 무료 차감도744h는(2.50+3.942)×744/730=$6.565545205로 늘되 위 사용량이 무료 상한 이하다. 정상 감시10분/600s·실제3locations·직접 다운로드20GiB/730h(744h20.384GiB)는 유지한다. 무료 조건 적용을 확인하지 못하거나 프로젝트 전체 사용량을 증명하지 못하면 A/B는 상한 초과로 **실제 배포 차단**이다. 전용 프로젝트/무료 적용은 아직 생성·실측하지 않았으며, 첫 달 실제 SKU/무료 차감/세금/환산도 견적과 대조한다. 다른 프로젝트에서 반입하는 로그·복제 sink·기본 전체지역 감시를 자동 추가하지 않는다.

계정 공유형 무료분은 추천 계산에 섞지 않는다. Secret Manager 활성6버전·access10,000회/계정, Artifact Registry0.5GiB/계정, Monitoring custom150MiB/계정·read백만 시계열/계정은 각 공식 가격표상 적용 가능하나 실제 공유량 미확인이므로 **유료 custom/API $1.34·비밀 $0.75·registry $0.50를 그대로 계상**한다. 수동 KEK를 Autokey 무료로 간주하지 않고 서울 VM/PD/GCS에 미국 한정 무료분을 적용하지 않는다.

**무료 미적용 시 절감 대안 검토(추천 아님):** 지원되는15분(`period=900s`)·같은 실제3locations, 객체 직접 다운로드20→14GiB/730h로 줄이면 uptime730×60÷15×3=8,760회×.30/1,000=$2.628, 다운로드14×.12=$1.68다. A는93.637907293−3.942+2.628−(20−14)×.12=**$91.603907293 세전**, VAT10% 포함 **$100.76/730h**다. 744h는 세전×744/730=**$93.36**, VAT 포함 **$102.70**(다운로드14×744/730≈14.27GiB)로 초과하며730h도 상한을 초과하므로 **100달러 충족안으로 채택하지 않는다**. 외부 탐지가 약30분 이상으로 느려지고 파일 허용량이 줄어드는 대가가 있다. 내부 생존/백업 경보는 유지하고 줄인 전송을 VM/다른 유료 경로로 옮겨 맞추지 않는다. 무료 조건 불성립 시 새 크기/용량·운영 대가를 재설계해 오너에게 다시 수렴한다.

- 클라우드 소계 밖: 기존 결정의 문자·알림톡·Apple·도메인 별도 원칙을 유지한다. GitHub Actions/macOS 초과/유료 플랜, 본인 확인/메일, 운영 인건비/온콜, Mac 전력·인터넷/로컬 백업도 외부 서비스 원가로 따로 수렴하며 미확정 단가를0으로 만들지 않는다. 서비스 AI 유료 API는0(판매자 구독은 외부 개인 비용)이다. **GCP 지원료/결제 수수료 등 추가 청구가 발생하면 총액/환율 예비비 안에 넣고 재승인**하며, 포함 의미 미정을 이유로100달러를 넘는 추천을 쓰지 않는다.
- 상주 staging은 현재0이다. 배포 전 필요한 토스 시험 환경을 별도 키/IP로 격리해 **명시된 시간만** 승인한다. 동일 A급 임시 VM+PD+IP8h 예시는(.08596572+.005)×8+(1.04+3.90)×8/730≈**$0.78 세전/$0.86 VAT포함**+실제 객체/전송/로그이며 총액 예비비를 사용한다. IP 미연결은.01/h·디스크도 계속 과금된다. 생산 데이터 복사 금지. 반복 staging/더 긴 복원은 월 총청구를 다시 계산한다.
  운영·임시 staging·복구 DB의 이름 공간 배제와 적용 전 실제 연결 대상 대조는 [2-3절](#2-3-db-이름-공간-분리실제-연결-대상-대조)을 따른다. 상주 staging 0개는 실제 이름·연결 대상 비중첩의 증거가 아니다.

### 10-3. 예산 경보·사용량 통제·재설계

S2 요청 예산 증가를 반영해 기존 세전88 USD 경보 제안을 **89 USD**로 조정한다. Cloud Billing의 sellerOrder 전용 프로젝트 전체(모든 서비스·시험/복구 포함)에 **세전89 USD 상당 KRW alerts-only 월 예산**과50/80/90/100% 실비·예상100% 경보를 설계한다. 과세 전 수학상 한도100/1.10≈**90.91 USD**보다 낮게 두며, 경보의 세금/통화 포함 범위를 실제 계정에서 확인하고 **VAT 포함 총액·KRW 환산 예측을 별도로 대조**한다. 89×1.10=$97.90이며 환율/수수료·사용량 증가 여유도 이 안에서 관리한다. 경보는 결제를 막는 장치가 아니며 지연/누락 가능성이 있다([예산 문서](https://docs.cloud.google.com/billing/docs/how-to/budgets), 확인 2026-12-13). 이번 작업에서 설정하지 않았다. 무제한 사용에도100달러가 보장된다고 쓰지 않는다.

| 예산/용량 정책 제안 | 초과 때 조치·담당 |
|---|---|
| 고정 자원 VM1/IP1, 부팅20/DB30GiB, DB auto-grow/Cloud SQL/유료 API 자동 생성 없음 | DevOps/IaC diff·오너 승인으로만 변경. 런타임 IAM에 자원 생성/크기 변경 없음 |
| DB 실제10GiB·디스크70% 경고/85% 차단 검토, 월 행·인덱스 증가와 **5년 보존 누적** 산정 | DB/개발 총괄이 쿼리/용량·보존 구현을 검토, 기록을 조기 삭제하지 않고 증설/DB 전환과 상한 재설계 |
| 파일20/기타10/백업240GiB, 월 A Class A30만/B50만 요청(B/C는 A10만/B50만), 파일 상한·동시1·tenant quota·인증/다운로드 rate limit | 전체 월 합계+일별 증가 감시, 80%에 새 대용량 업로드/공개 배포 확대를 보류하고 예상 전송량 재계산. 업무 기한/개인정보 삭제/필수 백업을 비용 때문에 임의 중단하지 않음 |
| VM egress10GiB·직접 객체20GiB, 중국 등 더 비싼 목적지는 별도 견적 | 불필요 재다운로드·봇/미인증 요청·큰 응답 근본 원인 수정. 공개 배포물도 제한/서비스 재설계 대상, 공격/급증 비용이 상한을 넘을 위험은 남음 |
| 프로젝트 전체 로그5GiB/730h(744h5.096)·uptime13,140/13,392회, custom5MiB·cardinality/retention 상한, reg5GiB, KMS 전체Q10만 가정(연락처·푸시 포함 여부 미실측)·secret1만 access·KMS 초기 과금7버전/푸시 회전 겹침8버전 가정 | PII/감사/가림 실패 신호를 삭제해 숨기지 않음. 프로젝트별 두 무료분의 실제 적용/전체 사용량을 검증하고, 중복 sink/상세 debug·불필요 샘플·오래된 안전한 이미지부터 줄여 월견적 갱신. Q·과금 버전 누적 또는 예산 조건 변화 시 DevOps가 재견적 |
| A는 세전89달러 예산의80%를 이미 넘으므로 **80%는 정상 예산 경고**다. 예상 세전89 초과/세금·환산 포함 총액98 초과/예비비$2 미만/기준 사용량20% 증가/무료 조건 변경 때 추가 재설계 | DevOps가 당일 개발 총괄/오너에게 비용 원인·줄일 안·운영 대가 보고. 무승인 자동 VM 정지/결제 해제로 업무·삭제를 중단하지 않음 |

기술 RTO4시간·RPO5분 미달, 복구 담당 부재, WAL5분 지연 반복·백업240GiB 초과, 메모리80% 지속·예정 Job p95지연60초/수집+5분 반복, 실제 KRW 월견적/31일·세금 포함 총액이 10-2절의 사용월별 고정 원화 상한 100×R원을 초과하거나 해당 월 기준 자료·무료 적용이 미확인이면 배포/확대를 보류하고 A↔B/C·예산/가용성 목표를 재설계한다. 정상 유지보수도 복구 백업을 줄이는 방식으로 비용을 맞추지 않는다.

## 11. 배포 전 확인할 증거·문서 검증

다음은 **P3/P4/P5 계획**이며 이번 문서 변경으로 실측 완료가 되지 않는다.

1. 1단계 로컬 web/worker/PG17 기능·서버 Job 계약·10초 tick·중복 선점/강제 종료·예약 따라잡기·쓰기 격리. 오너 사용 중 백업/삭제·키 비노출, 로컬 토스 출구 등록/허용 GET과 승인된 쓰기 범위를 별도 기록. Mac 실행기 기능과 실행기의 Job 계약 시험은 다음 버전이다(DEC-045).
2. amd64 이미지의 web/worker/migrate 기동·같은 SHA/계약 판 health, Caddy HTTP/WSS 경로·재연결·drain·OS 패치/재부팅. 기존 ARM CI 녹색으로 GCP amd64 배포 검증을 대신하지 않음.
3. 실제 GCE에서 web/Caddy의 metadata/비밀/KEK 접근 거절, worker·PG의 같은 VM 신원/권한 합집합과 백업 prefix 덮어쓰기/expire 성공·다른 prefix/버킷 거절, 내부 호출 tenant/목적 검증, non-root/공개 포트/SSRF/로그 합성 비밀 검출. WIF는 main 지정 워크플로만 성공·다른 branch/PR/다른 workflow 거절.
4. 1단계 서버 API 작업의 쓰기 결과 불명 시 결과확인필요/계정 격리·자동 재할당/재개 없음을 확인한다. 다음 버전에는 브라우저 작업의 KST 창 경계·시작=끝422·창 밖 점검 없음·T−60 창 밖/T 창 안 한 번, `confirmation_until = not_after + 5분` 초과 후 결과확인필요/계정 격리·자동 재할당/재개 없음·로컬 AI 원격 실행 없음을 확인한다. 기존 정책/API/Job 필드는 유지.
5. DevOps는 배포 전 공급처 양식 검사와 worker·PG·백업 동시 부하를 실측하고 web 컨테이너 메모리 제한 값을 정한다(§5). 대표 부하와 full/expire가 겹친 최악 구간의 메모리/CPU/IOPS·PG 연결·PG17/pgBackRest 고정 판·gz1/process-max1·WAL 생성/업로드·실제 GCS 과금 요청/목록/metadata·필터 후 로그 bytes·파일 상한·수집+5분·긴급 알림1분 실측. 모델10GiB/240GiB·호스트8GiB가 충분하지 않으면 재설계.
6. 격리 복원에서 3절 전 과정과 기술 RTO/승인 대기/전체 중단시간·RPO·비용을 분리 측정. T277-29가 배정할 별도 통합 실증에서 원 D·물리 PII/암호문·새 full/WAL/clone·로컬 사본의 실제 종료를 확인하고, time/count/lifecycle 설정만으로 통과시키지 않음. 원장 미가용 때 개방 거절·옛 generation/서명·속도 예산 보수 처리·가림/DEC-035/다중 파일/백업 잔존 파기·키 복원·외부 중복 쓰기 없음. 실패를 복구 성공으로 쓰지 않음.
7. 로컬 실데이터 전 3-6절 사본/실제 만료·9-3절 합성 PII 음성 시험, 공동 VM 신원의 백업 삭제/KMS 사용 위험에 대한 별도 운영 승인과 OPS 당번/승인 대리 규칙. 미인수이면 독립 신원/추가 비용 재설계. 도메인 확정·소유 확인·DNS/TLS/WSS·유지보수/당번·세금 포함100달러의 실제 KRW 견적/31일 원가/프로젝트별 무료 적용 확정. 토스 테스트 앱·staging/운영 각각 예약 IP 등록·GET/미등록 실패·재배포/정지/재생성 IP 유지·토큰 재사용·외부 판매자 계약. 자원/IAM·실데이터 이관·실호출/배포는 정확한 대상의 오너 승인 후 DevOps 수행.
8. DB 이름 공간의 규칙 원본은 [2-3절의 `T277-53-namespace-1`](#2-3-db-이름-공간-분리실제-연결-대상-대조)이다. DevOps가 **T277-55의 CI_PLAN 기동 전 검사**에서 승인된 실제 DB 이름·연결 대상·환경 및 로컬 gate의 운영 이관 금지 조건을 대조하고, **불일치·미확인·조회 실패면 기동 차단**을 확인한다. 계약상 배제와 실제 적용 증거를 구분하며, T277-55 연결·DevOps 인수·실제 환경 검증은 이번 문서 V1 완료로 간주하지 않는다.
9. 연락처 KEK는 [4-1절 CONTACT-KEK-1](#4-1-공급처-연락처-전용-kek로컬-참조회전)의 명시 Encrypt 버전/응답 대조·Decrypt 상위키·인증된 버전 메타데이터/AAD·필드 바꿔치기/타 seller/supplier/용도/단계 거절·키/버전/무결성 장애503·필수 투영 실패·no-store/무로그·재인가를 시험한다. 기존 root 선잠금/CAS·최신 연락처 재검증·존재 필드 전체/참조 원자 교체·email NULL·중단/재시도/동시 편집과 mutation_revision 영향을 확인한다. 로컬 신규 식별자/공통 포맷·T_clean 이후 실제 사본 종료/복원·재파기·disable 관찰/별도 destroy 승인을 확인하고, **실제 KRW SKU·세금/수수료·무료 적용·전체 Q·과금 버전·물리 파기/복원 통합비용 미확정 또는 자원·비용 승인 부재면 구축·실회전·배포를 차단**한다. 모두 계획이며 문서 V1이나 현재 SQL 검증으로 통과를 주장하지 않는다.

**T277-121 운영 개방 전 조건(문서 V1과 별개):** 이 작업은 보류 상태다. T277-110 선행 완료 외에 T277-131 이관, API 소비판과 T277-124 worker 구현·호환, 승인된 격리 환경이 준비된 뒤 개발 총괄이 연다. 실증 보고에 최종 INFRA·병합 DB 계약, 실제 API·worker artifact/revision과 migration revision·환경·승인·시험 시각을 고정한다. 문서 PR의 성공이나 CI로 런타임 실증을 대신하지 않는다.

1. **로컬 격리 PG17과 가짜 푸시 서버:** 시험 호스트는 운영 허용 목록에 넣지 않는다. 실제 web DB 로그인으로 역할 상속·`SET ROLE`, 암호 다섯 열 읽기/직접 쓰기와 worker 전용 함수가 거절되고 자기 구독 해제는 허용되는지 확인한다. worker는 승인된 등록·암복호화·발송을 수행하고 다른 판매자 접근은 거절되는지 양성·음성 시험한다. 응답별 처리·회전·경합·유출/복원 순서도 이 환경에서 시험한다. 실제 KMS·비밀 접근은 2번에서 검증한다.
2. **승인된 임시 GCP:** web metadata·비밀 차단, worker/PG 공유 신원, KMS 고정 버전·실제 응답 버전과 호출 수를 실증한다. 환경·용도별 키 분리, 공개/개인키 대응·불일치·누락과 KMS 실패 시 발송 차단 및 구독 값 보존, 401·403의 구독 중지, 자동 키 중지 재집계와 운영 스위치 재시작·설정 오류 시 닫힘 및 기한 정리, 404·명시된 410 종료, 5xx·시간 초과 `unknown` 및 재발송 0을 시험한다. 정상 VAPID·저장 키 회전, 등록·해제 경합과 이전 키 없이 복원을 확인한다.
3. 로컬 격리 환경에서 등록 차단 설정으로 worker 재기동·이전 프로세스 종료 뒤 일괄 종료를 확인하고, 유출 경로 차단이 새 키 주입보다 앞서는지 시험한다. 유출의 차단·재개 관문과 복원 시 private 미주입·구독/밀린 발송 0·허용 목록 비복귀를 실증한다(9-1절). PC·휴대폰 실기기에서 알림 허용 상태의 키 종료·유출·소실 뒤 자동 재구독과 직접 끔 유지, 다른 계정은 새로 묻기, 복원 뒤 한 번 묻기·거절/닫기 유지 및 재개 관문 우회 거부를 시험한다.
4. **HTTPS와 실기기:** 실제 공급자 전달·권한 거부·재구독을 확인한다. PC·휴대폰(iOS 16.4 이상 홈 화면 포함 실기기)의 권한 거부·해제·오프라인·재접속, SSE·목록의 같은 알림 ID·중복/동시성·응답 유실, 권한·연결 회수 경합과 연결 거래의 창 밖 처리를 실증한다. R207의 로그인 만료·원격 로그아웃, TTL의 처리 기한/24시간 경계와 기한 없음·경과, 미접속 설정 기간·재로그인, 알림 내용 비노출을 확인한다. iOS 안내, HTTPS 목적지·사설망·요청 제한과 합성 비밀/PII 로그 음성 시험도 유지한다.
5. 낮은 cardinality 지표와 예산, 401·403·발생→공급자 접수 지연, 웹 푸시와 분리된 운영 경보, 발송만 중지하는 스위치와 사고 시 등록까지 닫는 절차를 확인한다. KMS Encrypt·Decrypt와 Secret 접근을 정상·회전·복구·경합에서 실측하고 10절의 총 호출·버전 시간·KRW SKU·VAT·환율·수수료·상한을 대조한다.

DevOps는 위 증거와 남은 위험·운영 담당·키 교체 사전 승인 여부를 개발 총괄에게 넘긴다. 휴대폰은 `mobile` 등록을 여는 별도 API PR이 선행이며 T277-124·131·136의 완료로 개방됐다고 보지 않는다. PC 개방은 휴대폰 증거를 기다리지 않고 각각의 증거와 오너의 대상별 운영 승인으로 판정한다. 자원·실제 키·IAM·이관·배포도 정확한 대상의 별도 승인 전에는 실행하지 않는다. 판매자를 넘는 지표 집계는 상태·사유·현재/이전 키별 건수만 반환하는 전용 DB 함수와 worker EXECUTE로 T277-131 담당이 수렴한다. CI_PLAN의 KEK·VAPID 공급과 기동 시 키 짝 대조는 DevOps 후속이다. 기존 11절의 다른 관문은 유지한다.

**T277-53 문서 V1 확인 결과(2026-12-14):** 승인 입력 `70887965`·T277-49 병합 입력 `2e43d07`과 변경 절의 일관성, 추가 상대 링크/절 앵커 8개, `3f54209` DB 인계의 허용 패턴·DB 이름/OID·기본 차단·운영 이관 금지 조건을 대조했고 `git diff --check`는 오류 없음이다. DB 인계 원문 SHA256은 `9933580e22cd390c71a84eaa35bc1ce676e7a385f0e6af03129866636851f6d9`다. 변경은 2-3절과 10·11절 참조에 한정하고 기존 머리말·비용·키 계약 및 CI_PLAN·TECH_SPEC·위키 결정을 보존했다. 고정 head·CI run/headSha는 이 작업 PR에 기록한다. 실제 DB 접속/생성·dump/restore·기동/가드 시험·앱/CI 구현·클라우드/시크릿 변경은 미실시이며, 문서 모드 CI를 그 실행 시험 결과로 쓰지 않는다. 상품 기준 업무·기록·권한을 유지하고 실제 이름·대조 결과를 미확인으로 표시했다.

**T277-52 문서 V1(기준 main `cac8985`, 2026-12-14 KST):** 허용 문서 diff·입력9파일 SHA256·R82의 §12.3/R83의 API 동일성·추가 상대 링크/앵커·가격/730·744h/전체 A/B/C 수식·3키/과금6버전·신규/미구현/미승인 경계를 대조했다. §2-3 명명 본문과 §10-2 ECOS 규칙/기록 양식은 바이트 동일, 기존 위키 전행 보존·연락처 한 행 추가, 코드/DB/API/LOCAL/TECH_SPEC/CI_PLAN 변경 없음이다. `git diff --check`·`python3 scripts/ci/check-planning.py`·기존 CI와 같은 Redocly2.91.0 minimal 검사는 통과했고 OpenAPI 기존 경고14건은 남는다. 위키 flush는 대기 줄0으로 `wiki/log.md` diff가 없다. 새 포맷/회전/실제 환경 검증은 미실시이며 최종 head/CI7잡과 동결 링크는 실제 PR에 기록한다.

**T277-20/draft-5 검증 이력:** 최초 draft-5의 V1 링크·단가/수식·AWS 잔재·기획/Job 불변 검증은 이전 고정판의 기록이다. 이번 검토 수정은 **R36/R37의 공유 신원/백업 실행·권한/구성도·감사 저장/PG/로컬 PII·보존/물리 실증 담당·RTO/승인 대기·S2 수식/730·744h/원화 미정 문장에 한정한 V1**이며 전수 재검증은 하지 않는다. 새 head의 기존 CI 7잡과 run headSha 일치를 확인한다. **병합 직전 V2 1회**는 개발 총괄이 CI_PLAN G2와 고정 head c140fc8의 R36 판정과 이번 보완 diff/CI·개발 총괄 검수를 확인하며, **TECH_SPEC·CI_PLAN·amd64 CI 수렴은 INFRA 제안판 병합 뒤 T277-22**로 분리한다. 문서 모드 CI 성공은 코드/이미지/DB/복구 시험 통과가 아니다. 결과·run URL/headSha는 PR 본문에 남긴다. 작업자는 병합/자원 생성/P5 실행을 하지 않는다.

## 12. 수렴 이력·후속 소유권·위키 반영

**draft-5의 역사 기록(개발 총괄 R34,2026-12-13):** 당시 INFRA draft-5 **제안판**은 c140fc8의 R36 조건부 검토를 인수하고 이번 보완 diff와 새 head CI7잡 녹색·개발 총괄 검수/V2 확인→개발 총괄이 이 PR 병합→**T277-22에서 TECH_SPEC·CI_PLAN·amd64 CI 수렴**이다. 관련 계약을 먼저 모두 갱신해야 이 제안판을 병합할 수 있다는 순환 선행을 두지 않는다. 최신 오너 답e4545의 세금 포함100달러를 제안에 반영하며 실제 계정 견적/무료 적용 검증은 배포 전 조건이다. 이 제안 문서의 작성·검토·병합은 진행한다. 실제 자원 생성/배포는 로컬 기간 후 후속 수렴·운영 검증·오너의 별도 승인 전까지 금지한다.

### 12-1. draft-5 당시 남의 파일 후속(역사 입력)

아래 표는 T277-20의 인계 기록이며 현재 소비자 구현/수렴 완료를 새로 판정하지 않는다. 이번에 읽은 TECH_SPEC 0.2.1-p2·CI-PLAN-draft-7·DB draft.11·API draft.6은 [동결 입력 표](../decisions/SUPPLIER_CONTACTS_KEK.md#입력-동결과-검토-범위)로 구분한다. 연락처 KEK 신규 후속은 12-5절이 원본이다.

| 파일·담당 | 바꿀 구체 내용 | 해소 시점 |
|---|---|---|
| `TECH_SPEC.md` 5-1·5-2·5-3·5-4 / 개발 총괄 | AWS EIP→GCP 예약 regional IPv4, EC2→E2 amd64, RDS→A PG17/B·C Cloud SQL 선택, S3→GCS·Secrets/KMS→Google 제품, 배포 ECR/SSM→Artifact Registry/WIF/IAP. 이미지 하나/명령 둘·라우팅·PG Job·정책 유지, 원가/복구는 본 문서 링크 | **이 제안판 병합 뒤 T277-22**, 실제 자원/배포 전 |
| `CI_PLAN.md` 2~4·4-1 / DevOps | ARM64만인 운영 build를 amd64 네이티브 또는 검증된 다중아키텍처로 교체, GCP 이미지 게시/배포/WIF attribute 조건·IAP 관리·Google Audit Logs·서비스 계정 권한·음성 시험. AWS audience/ARN/조건 JSON/SSM/IMDS 표현·별도 staging·도메인 시점 갱신, **일반 workflow_ref/재사용 job_workflow_ref** 구분, Free A안의 G1~G6 유지 | **이 제안판 병합 뒤 T277-22**. 워크플로 영향도 DevOps 별도 PR, 실제 자원/배포 전 |
| `DB.md` 10.2~10.4 / DB 작성자·BE·DevOps | **draft.6의 정책 미정 해소/KG-08 해소를 인수 완료**. 과거 AWS 후보는 역사 표시됨. 새 자체 PG/Cloud SQL·RPO5분/RTO A4h B/C2h 제안과 §3-3 최종 잔존 설계를 수렴. T277-26은 시계/제한 primitive·격리 DB 검증, T277-27은 공유 참조/증거 종료 계약. 전체 물리 실증은 T277-29가 별도 실행 범위/담당/기준을 배정, GAP-11은 독립 미정 | 해당 DB 구현/운영 승인 전 |
| `API.md`·`openapi.yaml`의 로컬/파일 provider 표현 / API 작성자 | 제품에 노출되는 AWS 고유 표현이 있으면 provider 중립 의미 또는 GCP 실제 구현과 대조. 파일 DTO·TTL·Job 봉투·불명확 쓰기/외부 API 정책은 유지 | 이 제안판 병합 후 영향 수렴, 해당 API 구현·실제 자원/배포 전 |
| `TECH_REVIEW.md` 인프라 조건 / 개발 총괄 | 이전 AWS draft-4/R24 검토는 역사. 이번 GCP draft-5는 c140fc8의 R36 판정·보완 diff/CI와 개발 총괄 검수를 병합 전에 확인, 연관 계약 갱신/전체 수렴은 후속으로 구분 | **이 제안판 검수는 병합 전**, 다른 계약 갱신·수렴은 T277-22 |
| `wiki/decisions.md`·`wiki/log.md` / 페이지 주인 서비스 기획 총괄·원장 도구 | R34가 이 PR에 명시 허용한 인프라 결정행과 대기 위키줄만 반영(12-3절). 다른 정책/페이지는 수정하지 않음 | 같은 PR. T277-20 원장 종료는 병합 뒤 코디네이터 |

### 12-2. 미확인·검토 필요

- **오너/개발 총괄:** **세금 포함 100 USD는 항목296 오너 답e4545, 원화 기준은 item:297 오너 결정(2026-12-14)으로 확정**. 사용월 첫날의 직전 영업일 한국은행 ECOS 원/미국달러 매매기준율 R(원/USD)로 100×R원을 그 사용월의 세금 포함 원화 상한으로 고정한다(10-2절). 남은 것은 사용월별 기준 날짜·ECOS 출처·R·산출 상한 기록, 실제 한국 계정/KRW SKU·환산·결제 수수료/GCP 지원료의 총청구 반영, 외부 서비스 원가 수렴, 복구/서비스 가용성 목표·유지보수 창/운영 담당이다. 자료를 확인하지 못하면 임의 환율로 판정하지 않고 배포를 보류한다. 전용 프로젝트의 두 무료분을 적용한 A도744h 여유$2.25로 작고 운영 부담이 큰 조건부 추천이다.
- **DevOps/DB:** R36 조건부 구축 가능·R37 물리 실증 보류를 인수했으며, 실제 배포 전 A의 공동 VM 신원 인수/네트워크/pgBackRest 권한·로그·부하·사본 종료 검증·사본별 원 기한+7일 실제 소멸·Cloud SQL 일별 purge·삭제 인스턴스/수동백업·repository 암호/KMS/원장 복원, exact software/minor/digest·CPU/디스크 성능·필요 custom metric bytes·DB/WAL/파일 5년 증가·프로젝트별 두 무료분 적용/전체 사용량·공유계정 무료 미차감·전용 프로젝트 실제 KRW 견적. **KG-08 정책 미정은 draft.6으로 해소**, T277-26·27은 제한된 기존 범위이고 전체 물리 통합 실증은 T277-29의 별도 실행 범위 배정 뒤 배포 전 증거로 남음. B/C 지원 tier/extension/zone 조합은 생성 전 재확인.
- **오너/커넥터:** 로컬 현재 출구 IP 등록 여부/실호출 증거, 토스 테스트 앱/IP 등록 수·변경 반영 시간·통합솔루션 계약, 쓰기 테스트 주문/권한. 최신 로컬 기획은 실호출 의도를 확정했지만 네트워크 성공을 증명하지 않는다.
- **기획/API/DevOps(역사 기록, 현행은 9-1절):** 당시 PR #10으로 로컬 공급사 포털과 카카오톡 공유를 다뤘다. 이후 DEC-041·043이 해당 전제를 대체했다. 판매자 OS 알림의 현재 범위는 9-1절을 따른다. 도메인은 배포 직전 확정한다.
- **개발 총괄:** 이전 협의 R12/R13/R14/R24·TECH_REVIEW C-01·C-10~12는 [draft-4 고정 이력](https://github.com/tom783/sellerOrder/blob/da827fb/docs/contracts/INFRA.md)에 남아 있다. 6·7절 정책/프로토콜은 인수했지만 **고정 head c140fc8에 대한 R36은 문서 병합 차단 없음·조건부 구축 가능**이며 이번 수정은 그 배포 전 조건의 반영이다. DevOps 구축 가능성·DB/API 정합성 교차 검토 연결은 코디네이터 담당이다.

### 12-3. wiki 결정 반영(R34 명시 추가 범위)

`wiki/decisions.md`의 기존 실행 구조(DEC-003·020)·저장소(DEC-028) 행은 유지한다. 검토한 고정판에는 AWS/클라우드·상한·로컬 기간의 대응 행이 없으므로 기존 결정을 지어내지 않고 **Google Cloud·세금 포함 월100 USD·로컬 우선·도메인 배포 직전** 새 결정행 하나를 R34 명시 요청으로 같은 PR에 기록했다. 구체 VM/DB/복구는 제안이고 실제 KRW 환산/수수료·지원료는 배포 전 검증으로 적는다. 근거는 [PR13](https://github.com/tom783/sellerOrder/pull/13)·개발 항목277·R34 및 인프라 항목296 질문e4542/오너 답e4545(2026-12-13)다. 원화 상한 기준은 **item:297 오너 결정(2026-12-14)**에 따라 10-2절의 **사용월 첫날의 직전 영업일 한국은행 ECOS 원/미국달러 매매기준율 R(원/USD)·세금 포함 100×R원 고정·자료 미확인 시 배포 보류**로 교체한다(T277-49, 개발 총괄 명시 위임). 페이지 주인은 서비스 기획 총괄이며 다른 위키 정책은 수정하지 않는다.

`wiki/log.md`는 `/Users/hellground/.orca/work/work project wiki-flush sellerOrder --into /Users/hellground/orca/workspaces/sellerOrder/T277-20-GCP-infra`로만 원장 대기줄을 반영하고 생성 diff가 대기줄인지 확인한다. 수동으로 쓰거나 T277-20/#291을 닫지 않는다. 실행/대기줄/미커밋 결과는 PR 본문과 결과 보고에 남긴다.

### 12-4. 핵심 가치·범위 끝 점검

- [x] 상품→옵션→판매처별 판매의 업무·기록·권한/파일 관계를 유지, 인프라 사정으로 판매처 중심 흐름/새 정책을 만들지 않음.
- [x] 급한 상품 업무·외부 쓰기 불확실성을 숨기지 않으며 PC·휴대폰 웹 푸시/기한/브라우저 속도 계약을 유지한다.
- [x] 미확인 비용/성능/복구/로컬 IP 성공을0·완료·보장으로 표시하지 않음.
- [x] 주문5년/탈퇴·PII·다중 파일·백업 파기를 비용 때문에 완화하지 않음. DB/API schema·Job 계약/승인된 상태 전이를 직접 수정하지 않음.
- [x] 현행 제품/권한/리전/endpoint/단가에 AWS 자원을 남기지 않음. AWS 명칭은 이전 판 출처·폐기/이관 비교 문장에만 표시.

**T277-20/draft-5 완료 판정 이력:** 당시 문서/초안 PR 완료는 제안 계약 재설계 결과다. 실제 GCP 구축·복구/부하 실측·배포/도메인 등록·토스 등록은 완료하지 않았다. 개발 총괄이 새 고정판의 검토·CI/V2 뒤 제안판을 병합하고, 이후 T277-22가 연관 계약/amd64 CI를 수렴한다. 작업자는 병합하지 않으며 원장 T277-20·항목#291 종료도 코디네이터에게 남긴다.

### 12-5. draft-6 연락처 KEK 인계·미승인 조건

T277-51 조사 r3·R82/R83/R84 수렴과 T277-49/53의 실제 병합판을 입력으로 **CONTACT-KEK-1**을 반영했다. R84가 허용한 연락처 위키 결정행 하나만 추가하고 근거는 실제 PR·동결 INFRA로 고정한다. 위키 기록은 `work project wiki-flush sellerOrder --into <이 작업공간>`만 사용하며 도구 대기 줄이 없으면 손으로 만들지 않는다.

| 소유자 | 새 판에서 소비할 요구 | 해소 조건 |
|---|---|---|
| DevOps / CI_PLAN | 연락처 전용 서울 SOFTWARE KEK·로컬 식별자/클라우드 불변 참조·권한 분리·공유 VM 한계·T_clean/복원 사본 종료·3키/과금6버전/전체 Q·실제 KRW 견적/미승인 기동 차단. 2-3절 명명 계약과 T277-55 참조 유지 | 동결 계약을 링크한 후속 수렴과 정확한 자원·비용·실행 승인, 실제 환경 증거 |
| 풀스택 / API·BE·LOCAL 소비 | 인증된 envelope 버전/AAD 정규 포맷·버전 고정/응답 대조·Decrypt 상위키·새 DEK/nonce·전체필드 원자 저장/NULL·기존 root 선잠금/CAS/재검증·편집판 영향·resolve 재인가/no-store/무로그/503 | 포맷/어댑터/쓰기·회전·실패·동시 편집·복원 시험. 현재 구현 완료로 표시하지 않음 |
| DB 작성자 | R82의 추가 DDL 필수 변경 없음·현행 ACL/root/CAS/연락처 재검증·mutation_revision 의미 유지 | BE와 원자성/경합 영향 대조. SQL 합성 bytea 검증을 암호화/회전 검증으로 쓰지 않음 |
| 개발 총괄 / TECH_SPEC·병합 | INFRA-draft-5 소비 이력을 보존하며 새 KEK·원가·재암호화 편집판·미승인을 새 소비판에서 참조 | 최종 head V1/CI7잡·main/충돌 확인 후 문서 병합 판단. 운영 승인과 구분 |

상세 후속과 동결 입력/공식 근거는 [결정 근거](../decisions/SUPPLIER_CONTACTS_KEK.md#반영-범위미실행후속-소유자)에 있다. 항목318·T277-52 완료 판정과 DevOps 새 질문의 최종 답변은 인프라 코디네이터가 담당한다. 실제 자원 생성·키값 조회·IAM/결제·DB/외부 API·실회전·배포·복원/파기는 수행하지 않았다. 문서 채택과 위키 결정은 오너의 지출 승인이 아니다.

### 12-6. T277-110 후속 인계와 V1 범위

- **개발 총괄 / TECH_SPEC T277-120:** 1-1·1-2·2·3·5절의 별도 Mac OS 알림, PC 전용 푸시, 공급사 포털/카카오 공유 및 연결 거래 업무 창 표현을 기획 DEC-017·027·043과 이 문서 6·9절에 수렴한다. 브라우저 24시간 설정 표현은 기존 **T277-109**의 선행 순서를 따른다. TECH_SPEC은 이 PR에서 고치지 않으며 해당 수렴 전 구현 계약 완료를 주장하지 않는다.
- **DevOps:** P2 계약의 구축 가능성·VAPID 주입/회전·공유 VM 신원 및 web 차단·전달 관측/경보·복구 절차를 검토하고, 구현 및 DB/API 이관 후 11절 실증과 오너 승인 조건을 실제 운영 개방 전에 충족한다. DevOps R195는 검토 head `1bc2e03`에 기존 VM·비밀 슬롯으로 조건부 구축 가능을 판정했다. 운영 준비·실증은 **T277-121**, 구독 키 판·암호화·시도 기록 DB 수렴은 **T277-123**, worker 소비·발송 구현은 **T277-124**다. T277-121은 T277-110·124 및 이관/환경 승인 뒤, T277-124는 T277-120·123 및 DB 이관/API 소비판 뒤에 연다. 과거 T277-06·22·30·62는 이전 판 완료 이력이다.
- **검증:** 영향 절·DEC-017/027/043·DB §19.10/19.13·API T277-105·링크·계약 ID의 문서 V1 대조 및 프로젝트 문서 검사는 PR에 기록한다. 실제 PC/휴대폰·공급자·이관·비밀/IAM·관측/복구·창 밖 실행은 시험하지 않은 후속 런타임 실증이다. 같은 PR head의 원격 CI와 검토 결과는 PR에서 확인한다. 핵심 가치: 상품별 예외·긴급 업무와 해결 원본을 유지하고 미확인 전달을 성공이나 0으로 표현하지 않는다.
