# macOS에서 로컬로 실행하기

PostgreSQL → 마이그레이션 → web·worker 순서로 한 번에 실행한다. 이 절차는 Docker Desktop과 Node·pnpm이 이미 설치된 Mac용이다. PostgreSQL·psql·dbmate를 시스템에 설치할 필요가 없다.

현재 앱은 개발 골격이다. web·worker의 `/health`를 확인할 수 있고, 판매자 업무 화면·스케줄러·실제 토스 호출은 후속 구현 대상이다. `apps/local` Electron 실행기는 이 명령에서 띄우지 않는다. 기본 외부 모드는 `mock`이며 합성 데이터만 사용한다.

## 새 클론에서 시작

터미널에서 다음 순서로 실행한다. 이미 클론했다면 해당 저장소 루트로 이동한 뒤 2번부터 진행한다.

1. 저장소를 받고 이동한다(비공개 저장소 접근 권한 필요).

   ```sh
   git clone git@github.com:tom783/sellerOrder.git
   cd sellerOrder
   ```

2. Docker Desktop을 켠다. 메뉴 막대에서 Docker가 실행 준비를 마칠 때까지 기다리고 `docker info`가 성공하는지 확인한다.

   ```sh
   open -a Docker
   docker info
   ```

3. `.nvmrc`의 Node와 `package.json`의 pnpm 버전을 사용한다. nvm 사용자라면 다음으로 이미 설치된 버전을 선택한다. `nvm use`가 실패하면 필요한 버전을 준비한 뒤 진행한다. 이 실행 명령이 시스템 소프트웨어를 설치하지는 않는다.

   ```sh
   nvm use
   node --version   # v26.15.0
   pnpm --version   # 12.29.0
   ```

4. 로컬 환경변수 예제를 복사하고, 잠금 파일 그대로 의존성을 설치한다. 이 경로에서는 Electron·브라우저를 실행하지 않으므로 설치 시 바이너리 내려받기를 생략한다.

   ```sh
   cp .env.example .env
   ELECTRON_SKIP_BINARY_DOWNLOAD=1 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm install --frozen-lockfile
   pnpm dev:local
   ```

`로컬 준비 완료`가 나올 때까지 기다린다. 최초 실행에는 PostgreSQL 이미지 내려받기가 필요하다. 이 터미널은 로그를 표시하며 계속 실행된다.

## 실행 확인

다른 터미널에서 같은 저장소 루트로 이동하고 `nvm use` 후 실행한다.

```sh
pnpm local:status
curl -i --fail http://127.0.0.1:17430/health
curl -i --fail http://127.0.0.1:17431/health
```

- `local:status`: 이 체크아웃의 PostgreSQL `healthy` 상태와 dbmate의 적용·대기 마이그레이션 목록을 출력한다.
- web: HTTP 200, `{"status":"ok","service":"web","jobContractVersion":"0.0.0"}`
- worker: HTTP 200, `{"status":"ok","service":"worker","jobContractVersion":"0.0.0"}`

`/health`는 현재 프로세스 생존과 Job 계약 버전만 보여 준다. DB 연결 검사는 기동 시 dbmate 마이그레이션·상태 조회로 별도 수행한다. 첫 스키마가 있는 현재 버전의 새 DB에서는 `20261213133000_initial.sql`을 적용한 `Applied: 1`, `Pending: 0`을 확인한다. 이후 마이그레이션이 추가되면 적용 수는 늘어난다. SQL이 없는 과거 버전은 적용만 생략하고 `Applied: 0`, `Pending: 0` 상태를 확인한다.

## 중지와 데이터 초기화

실행 터미널에서 **Ctrl+C**를 누르면 web·worker와 PostgreSQL 컨테이너·네트워크를 정리하고, DB 데이터 볼륨은 보존한다. 다른 터미널에서도 중지할 수 있다.

```sh
pnpm local:down
```

로컬 DB의 **모든 데이터를 지우고 처음부터** 시작하려는 경우에만 별도 명령을 쓴다.

```sh
pnpm local:reset
pnpm dev:local
```

`local:reset`은 이 체크아웃의 앱·컨테이너를 중지한 뒤 이름 있는 PostgreSQL 볼륨까지 삭제한다. 삭제한 로컬 데이터는 복구할 수 없다. 다음 기동 때 새 DB에 마이그레이션을 적용한다. 작업 종료 후 임시 클론을 지우려면 해당 폴더에서 `local:reset`을 먼저 실행한다.

## 포트·환경변수와 격리

| 이름 | 기본값 | 용도 |
| --- | --- | --- |
| `NODE_ENV` | `development` | 로컬 모드만 허용 |
| `WEB_PORT` | `17430` | Next.js 개발 서버, `127.0.0.1`에만 바인딩 |
| `WORKER_PORT` | `17431` | worker HTTP, 로컬 명령이 `WORKER_HOST=127.0.0.1`을 주입 |
| `POSTGRES_PORT` | `17432` | PostgreSQL 호스트 포트, `127.0.0.1`에만 바인딩 |
| `DATABASE_URL` | `.env.example` 참고 | Compose 전용 DB·계정·포트. 로컬 명령에서 다른 접속 주소는 거부 |

루트 `.env`를 읽어 두 앱과 dbmate·Compose에 전달한다. 셸에 이미 같은 변수가 있으면 셸 값이 우선하므로 뜻하지 않은 설정이 있으면 `unset`한다. `.env`는 Git에서 무시하며 예제에는 공개된 로컬 전용 자격만 있다. 모의 실행에는 외부 서비스 키·운영 자격이 필요 없다. 토스 비밀 값은 `.env`·셸 환경변수에 넣지 않는다. web 자식 환경에는 비밀 파일 경로도 전달하지 않는다.

PostgreSQL은 계약·기존 CI와 같은 공식 `postgres:17.7-alpine`을 사용한다. 체크아웃의 실제 경로에서 Compose 프로젝트 이름을 계산하므로 다른 클론·워크트리의 컨테이너·볼륨을 중지하지 않는다. 여러 체크아웃을 동시에 실행하려면 각각 빈 포트를 지정해야 한다. 폴더 이름을 바꾸거나 옮기기 전에는 원래 경로에서 `local:reset`으로 정리한다.

dbmate는 `packages/db`에 잠긴 npm 의존성이다. 로컬 실행에서는 `--strict --migration-lock --no-dump-schema`로 적용한다. 로컬 기동 중 `schema.sql`을 다시 쓰지 않고 `pg_dump` 설치도 요구하지 않는다. 스키마 원본·마이그레이션 내용은 DB 작성자가 관리한다([DB 패키지](../packages/db/README.md)). [dbmate 옵션](https://github.com/amacneil/dbmate#command-line-options), [Compose healthy 대기](https://docs.docker.com/reference/cli/docker/compose/up/)를 따른다.

첫 스키마의 역할 사전 조건을 지키기 위해 DB 이름은 `sellerorder_verify_local`이다. Compose가 만든 빈 DB에서만 DB 작성자의 `db:prepare:isolated`를 `DB_VERIFY_ISOLATED=1`로 실행해 NOLOGIN·NOSUPERUSER·NOBYPASSRLS 그룹 6개와 DB 소유자를 준비한다. 업무 테이블이 있으면 이 준비를 반복하지 않고 기존 `db:migrate`로 대기 마이그레이션만 적용한다. 준비 스크립트의 격리 검사·DB 역할·마이그레이션 내용은 변경하지 않는다. 과거 로컬 실행판의 `.env`를 쓰고 있다면 `.env.example`과 DB 이름을 맞춘다. 과거 볼륨이 필요 없을 때만 `pnpm local:reset` 후 재기동하며, 데이터가 필요하면 초기화하지 말고 DB 작성자에게 이관을 요청한다.

## 시험용 로그인 웹의 제한 DB 접속(prepare-auth)

시험용 로그인(`LOCAL_TEST_LOGIN_ENABLED=true`)으로 기동할 때 web은 Compose 관리자 계정이 아니라 제한 로그인 `sellerorder_local_web`으로 DB에 접속한다. 이 로그인은 한 번 명시적으로 준비한다. mock 합성 데이터에서만 쓴다.

```sh
EXTERNAL_SERVICES_MODE=mock node scripts/local.mjs prepare-auth
```

이 명령은 DB 접속 준비만 한다. 합성 약관 준비와 실제 AUTH 기동은 아래 순서를 따른다.

- `prepare-auth`는 이 체크아웃의 Compose DB가 꺼져 있으면 켜서 마이그레이션과 역할 준비·검증을 하고 다시 끈다. 데이터 볼륨은 보존한다. 다시 실행해도 같은 자격 파일·역할을 검증만 한다.
- `LOCAL_TEST_LOGIN_ENABLED`는 빈 값·`true`·`false`만 받는다. 앱은 정확히 `true`만 켬으로 보므로 `TRUE`·`1`·`yes` 같은 값은 기동 전에 `[LOCAL_AUTH_FLAG]`로 거부한다.
- 자격 파일: `~/.sellerorder-local-auth/sellerorder-local-<체크아웃 실제 경로 SHA-256 앞 12자리>.json`. 디렉터리 0700·파일 0600, 저장소 밖이다. 정확한 파일 이름은 `[LOCAL_AUTH_RECORD_MISSING]` 메시지나 `ls ~/.sellerorder-local-auth/`로 확인한다. 파일 내용(난수 비밀번호)을 출력·복사·공유하지 않는다.
- 같은 macOS 사용자로 실행되는 다른 프로그램은 web 프로세스 환경변수(`DATABASE_URL`)에서 제한 비밀번호를 볼 수 있다. 로컬 합성 DB 전용 자격이라 허용하는 범위이며, 같은 사용자 권한까지 막는 격리는 아니다.
- DB 오류는 자격·SQL 본문 없이 `[LOCAL_AUTH_DATABASE] ... (SQLSTATE 28P01)`처럼 코드만 표시한다.

## 새 워크트리에서 시험용 로그인까지

새 워크트리는 자체 `.env`·Compose DB·제한 접속 자격을 준비한다. 아래 순서에서는 합성 시험 계정과 합성 데이터만 사용한다. 카카오 실제 로그인과 redirect URI 등록은 배포 전 별도 작업이다.

1. Orca에서 새 작업 공간을 열고 그 저장소 루트의 터미널을 연다. Git으로 직접 준비한다면 기존 체크아웃에서 다음과 같이 새 브랜치를 만든다. 이미 쓰는 브랜치·폴더 이름이면 새 이름을 고른다.

   ```sh
   git fetch origin
   git worktree add -b local/auth-test ../sellerOrder-auth-test origin/main
   cd ../sellerOrder-auth-test
   nvm use
   cp .env.example .env
   ELECTRON_SKIP_BINARY_DOWNLOAD=1 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm install --frozen-lockfile
   ```

2. `.env`에서 `NODE_ENV=development`, `EXTERNAL_SERVICES_MODE=mock`을 설정한다. `LOCAL_TEST_LOGIN_ENABLED`는 비워 두거나 `false`로 둔다. 다른 작업 공간이 기본 포트를 사용 중이면 `WEB_PORT`·`WORKER_PORT`·`POSTGRES_PORT`를 빈 포트로 바꾸고 `DATABASE_URL`의 포트도 맞춘다. 첫 터미널에서 일반 mock DB와 앱을 켠다.

   ```sh
   pnpm dev:local
   ```

   `로컬 준비 완료`와 마이그레이션 `Pending: 0`을 확인한다. 이 일반 기동은 합성 약관·로컬 신원 gate를 활성화하지 않으며 시험 로그인 URL은 404다.

3. 두 번째 터미널을 **같은 워크트리 루트**에서 열고 제한 DB 접속과 합성 약관을 차례로 명시 준비한다. 첫 터미널의 일반 mock 기동은 그대로 둔다.

   ```sh
   nvm use
   EXTERNAL_SERVICES_MODE=mock node scripts/local.mjs prepare-auth
   LOCAL_TEST_LOGIN_ENABLED=true pnpm local:prepare-consents
   ```

   `prepare-consents`는 실제 Compose 프로젝트·워크트리·볼륨·loopback 포트와 접속 대상이 일치할 때만 동작한다. 합성 문서 snapshot과 DB의 로컬 신원 gate를 한 트랜잭션으로 준비한다. 같은 시험판을 다시 준비해도 중복 생성하지 않는다. 비시험 신원이나 약관판이 있으면 보존하고 거절하므로 DB 담당자에게 확인한다. 자격 파일 내용은 출력하지 않는다.

4. 준비를 마친 **두 번째 터미널**에서 아래 명령으로 이 워크트리의 일반 mock 기동을 종료한다. 이 명령은 첫 번째 터미널에서 실행 중인 앱·DB를 함께 중지한다.

   ```sh
   pnpm local:down
   ```

   **첫 번째 터미널**에 셸 입력 프롬프트가 돌아온 것을 확인하고, 같은 워크트리 루트에서 AUTH 모드로 다시 기동한다.

   ```sh
   LOCAL_TEST_LOGIN_ENABLED=true pnpm dev:local
   ```

   AUTH 모드만 개발 전용 `dev:auth`를 사용하며 web에 제한 `DATABASE_URL`을 전달한다. 시작할 때는 준비한 동의판을 읽기 확인만 한다. 플래그는 미설정·빈 값·`false`이면 꺼지고, 정확한 `true`만 켜진다. 나머지 값은 기동 전에 거절한다. 명시 `mock`·`development`·실제 loopback 바인딩을 모두 만족해야 한다.

5. 브라우저에서 `http://127.0.0.1:17430/v1/auth/local-test/login`을 연다. `WEB_PORT`를 바꿨다면 그 포트를 사용한다. **시험 계정 이름**은 기본 `seller`를 쓰거나 영문 소문자·숫자·`_`·`-`로 1~32자를 입력하고 **시험 계정으로 로그인**을 누른다. 같은 이름은 같은 시험 계정으로 돌아온다.

   ![로컬 시험용 로그인 폼. 합성 계정 이름을 입력하고 시험 계정으로 로그인한다.](verification/evidence/T277-64/22db909-login.png)

6. 처음이면 **가입 동의**에 합성 문서 세 개가 표시된다. 이용약관과 개인정보 처리방침을 읽고 필수 두 항목을 체크한다. 새 기능 소식은 선택이다. **동의하고 시작**을 누르면 **대표 세션**이 표시된다. **세션 확인**으로 대표 역할과 서버 시각을 확인한다. 상품 업무 화면은 해당 기능 개발에서 이어진다.

   ![새 합성 계정의 첫 가입 동의 화면. 필수 이용약관·개인정보 처리방침과 선택 소식을 구분한다.](verification/evidence/T277-64/22db909-signup-consents.png)

7. **로그아웃**을 누르면 `로그아웃되었습니다`가 표시되고 대표 세션이 사라진다. 다시 같은 시험 계정 이름으로 로그인하면 기존 계정을 사용한다. 필수 문서판이 바뀐 경우에는 새 로그인에서 **필수 문서 재동의**를 거친다.

8. 시험을 마치면 `Ctrl+C` 또는 `pnpm local:down`으로 이 워크트리의 앱·DB를 종료한다. 데이터 볼륨은 보존된다. 다음 일반 기동은 플래그를 생략하거나 `false`로 실행한다.

   ```sh
   LOCAL_TEST_LOGIN_ENABLED=false pnpm dev:local
   ```

운영 standalone 빌드는 활성 플래그가 들어가도 시험 로그인 경로가 404이며 쿠키를 발급하지 않는다. `pnpm ci:web-build-smoke`는 빌드된 웹에서 동일 Origin의 GET/POST로 이 차단을 검사한다. 위 화면은 기능 시험용이며 시각 디자인 완료를 뜻하지 않는다.

캡처 출처: PR #67 병합판(`22db909`), 2026-12-15의 이 작업 전용 mock DB·빈 loopback 포트에서 새 합성 계정으로 관찰했다. [관찰 기록](verification/evidence/T277-64/browser.json)에 정상 흐름과 출처를 남겼으며 캡처에는 쿠키·토큰·개인정보·환경값을 넣지 않았다.

개발자 메모: 같은 시험 계정 이름으로 재로그인할 때 이전 대표 세션을 회수할지는 카카오 어댑터 구현 시 결정할 후속 항목이다. 현재 로컬 재로그인의 새 쿠키 발급·다른 종류 쿠키 만료를 이전 서버 세션 회수 정책으로 해석하지 않는다.

### 자격 파일 복구

| 메시지 | 상황 | 복구 |
| --- | --- | --- |
| `[LOCAL_AUTH_PREPARE]` | 준비한 적 없음(또는 파일을 잃음) | `prepare-auth` 실행. 역할이 이미 있으면 아래 `RECORD_MISSING`으로 넘어간다 |
| `[LOCAL_AUTH_RECORD_MISSING]` | DB에 웹 역할은 있는데 자격 파일이 없음. 새 비밀번호 파일을 만들지 않고 멈춘다 | 아래 역할 삭제 후 `prepare-auth`. 로컬 데이터를 버려도 되면 `pnpm local:reset` 후 `prepare-auth`도 된다 |
| `[LOCAL_AUTH_RECORD_STALE]` | 파일이 초기화 전 DB에 속함(`local:reset`·볼륨 재생성 뒤) | 메시지의 Compose 프로젝트·포트가 이 체크아웃인지 확인 → 그 파일 하나만 `rm` → `prepare-auth` |

`RECORD_MISSING`에서 역할만 지우는 방법이다. 메시지에 나온 Compose 프로젝트 이름(`sellerorder-local-…`)을 넣는다. 웹 역할은 다른 객체를 소유하지 않으므로 DB 연결 권한만 회수하고 지운다. 업무 데이터는 그대로다.

```sh
P=sellerorder-local-<메시지의 12자리>
docker compose --project-name "$P" --env-file .env -f compose.local.yaml up --detach --wait
docker compose --project-name "$P" --env-file .env -f compose.local.yaml exec -T postgres \
  psql -X -v ON_ERROR_STOP=1 -U sellerorder -d sellerorder_verify_local \
  -c "REVOKE CONNECT ON DATABASE sellerorder_verify_local FROM sellerorder_local_web" -c "DROP ROLE sellerorder_local_web"
docker compose --project-name "$P" --env-file .env -f compose.local.yaml down
EXTERNAL_SERVICES_MODE=mock node scripts/local.mjs prepare-auth
```

`[LOCAL_AUTH_ROLE]`(역할 속성·멤버십이 제한 계약과 다름)은 자동 보정하지 않는다. 누가 바꿨는지 조사한 뒤 위 역할 삭제로 다시 준비한다.

## 로컬 비밀과 실데이터 사전 점검

기준은 [INFRA 3-6·4절](contracts/INFRA.md#3-6-물리-pii로컬-사본-실증과-담당b1b3)이다. 실제 토스 키 입력·호출은 별도 승인된 PoC에서만 한다. 첫 읽기 PoC(CONN-0)는 오너 결정(2026-12-14)으로 이 사전 점검 없이 응답을 메모리에서만 다루는 단독 도구 `pnpm toss-poc:*`로 한다. 키 파일은 `~/.sellerorder/toss-poc-keys.json`(이 절의 worker 비밀 파일과 별개), 절차는 [TOSS_POC_READ](research/TOSS_POC_READ.md) 5절. 아래 준비와 거부 시험에는 빈 값·합성 값만 사용한다. 이 기능 자체는 토스에 접속하지 않는다.

worker 전용 `SecretStore.getSecret(name): Promise<string>`와 로컬 JSON 구현은 `apps/worker/src/secrets.ts`에 있다. 운영에서는 같은 인터페이스를 구현하는 Secret Manager 어댑터로 교체한다. 비밀은 읽은 worker 메모리에만 반환하며 환경변수·Job·로그로 복사하지 않는다. worker 패키지는 외부 export를 제공하지 않고 ESLint가 다른 앱·공유 코드의 worker import/re-export·동적 우회를 차단한다. 같은 macOS 사용자 권한을 가진 임의 프로그램까지 차단하는 OS 샌드박스는 아니다.

### 1. 저장 위치 준비

저장소·Desktop/Documents·iCloud·Dropbox·OneDrive·Google Drive 등 동기화 폴더 밖의 **별도 마운트한 암호화 APFS 볼륨**을 준비한다. 시스템 볼륨의 FileVault만 켜진 상태는 통과하지 않는다. 기존 데이터가 없는 전용 볼륨을 권장한다. 새 볼륨이 필요하면 디스크 유틸리티에서 APFS 컨테이너에 **APFS(암호화) 볼륨 추가**를 사용한다. 기존 디스크를 지우거나 전역 Time Machine/iCloud 설정을 바꾸는 절차는 이 작업에 포함하지 않는다.

아래 경로는 사용자가 준비한 볼륨으로 바꾼다. 볼륨 암호를 명령줄 인자에 적지 않는다.

```sh
export LOCAL_DATA_ROOT=/Volumes/sellerorder-local/sellerorder
mkdir -m 700 "$LOCAL_DATA_ROOT"
mkdir -m 700 "$LOCAL_DATA_ROOT/pgdata" "$LOCAL_DATA_ROOT/files" "$LOCAL_DATA_ROOT/exports" "$LOCAL_DATA_ROOT/temporary"
```

`pgdata`는 실제 PostgreSQL 저장 위치, `files`·`exports`는 향후 업무 파일·내보내기 위치, `temporary`는 앱의 `TMPDIR`이다. 후속 파일 기능도 이 경로 계약을 사용해야 하며 다른 곳에 사본을 만들면 점검 범위를 다시 확인한다. 기존 모의 DB를 복사하지 않는다. 실데이터 Compose는 [별도 override](../compose.real-data.yaml)로 이름 볼륨을 bind mount로 교체한다([Docker Compose 2.24.4 이상](https://docs.docker.com/reference/compose-file/merge/#replace-value)). `create_host_path: false`로 오타 경로를 자동 생성하지 않는다.

### 2. 백업·동기화·과거 사본 확인

시스템 설정 → 일반 → Time Machine → 옵션의 제외 목록에서 전용 볼륨과 데이터 경로의 제외를 확인한다. [제외 항목도 로컬 스냅샷에 남을 수 있으므로](https://support.apple.com/en-gb/guide/mac-help/-mh15622/mac) 이것만으로 완료하지 않는다. 다음은 읽기 전용 관측이다.

```sh
diskutil info -plist "$LOCAL_DATA_ROOT"
tmutil isexcluded -X "$LOCAL_DATA_ROOT" "$LOCAL_DATA_ROOT/pgdata" "$LOCAL_DATA_ROOT/files" "$LOCAL_DATA_ROOT/exports" "$LOCAL_DATA_ROOT/temporary"
diskutil apfs listSnapshots -plist /Volumes/sellerorder-local
tmutil listlocalsnapshots /Volumes/sellerorder-local
```

스크립트는 볼륨 자체 암호화·실제 경로·권한·모든 경로의 Time Machine 제외·APFS와 Time Machine 스냅샷 0개를 검사한다. 명령 실패·권한 부족·알 수 없는 출력도 실패다. 이 작업은 스냅샷을 삭제하지 않는다.

iCloud의 최근 삭제 항목, 다른 동기화 제품의 휴지통·버전 기록, 외장 백업, 과거 PGDATA·내보내기·임시본·복사본은 자동으로 전수 발견할 수 없다. 사용자가 해당 제품·기기의 실제 사본 목록과 복원 불가 여부를 확인하고 비밀·수취인 정보가 없는 근거 파일에 남겨야 한다. 과거 사본이 있으면 원 기한·실제 제거·복원 불가 확인 시각을 기록한다. 원 기한+7일을 넘겼거나 확인하지 못했으면 실데이터를 켜지 않는다. 설정·볼륨·사본 생성 경로가 바뀌면 기록을 갱신한다. 빈 목록이나 `true`를 근거 없이 채우지 않는다.

### 3. 저장소 밖 비밀·inventory 작성

전용 저장 루트에 다음 세 파일을 **로컬 편집기**로 만들고 파일 권한을 600으로 설정한다. 세 파일 모두 `.gitignore`로도 방어하지만, 실제 구현은 저장소 안 경로·심볼릭 링크·하드링크·다른 소유자·넓은 권한을 거부한다. 명령 인자·셸 히스토리·PR·스크린샷에는 비밀을 넣지 않는다.

`sellerorder-local-secrets.json`의 이름 명세는 다음과 같다. 빈 값은 의도적으로 점검에 실패한다. 실제 키를 이 문서나 `.env`에 쓰지 않는다.

```json
{
  "TOSS_ACCESS_KEY": "",
  "TOSS_SECRET_KEY": ""
}
```

`sellerorder-local-evidence.md`에는 확인자·확인 시각, 전용 볼륨의 이력, 동기화 제품과 외장 백업의 포함 여부, 과거 사본의 제거·복원 불가 근거를 적는다. 키·토큰·수취인 데이터는 적지 않는다.

`sellerorder-local-inventory.json`은 다음 구조다. 경로·`volumeUUID`는 실제 `diskutil info` 결과와 맞추고, 검증을 마친 항목만 `true`로 바꾼다. `reviewedAt`은 ISO 8601 시각이다. `pastCopies: []`는 실제 과거 사본이 없음을 근거 파일에서 확인한 경우에만 쓴다.

```json
{
  "version": 1,
  "storageRoot": "/Volumes/sellerorder-local/sellerorder",
  "volumeUUID": "",
  "paths": {
    "pgdata": "/Volumes/sellerorder-local/sellerorder/pgdata",
    "files": "/Volumes/sellerorder-local/sellerorder/files",
    "exports": "/Volumes/sellerorder-local/sellerorder/exports",
    "temporary": "/Volumes/sellerorder-local/sellerorder/temporary"
  },
  "review": {
    "reviewer": "",
    "reviewedAt": "",
    "syncExcluded": false,
    "externalBackupsExcluded": false,
    "pastCopiesUnrestorable": false,
    "evidenceFile": "/Volumes/sellerorder-local/sellerorder/sellerorder-local-evidence.md"
  },
  "pastCopies": []
}
```

과거 사본 한 건의 형태는 `{"originalDeadline":"","removedAt":"","restoreImpossibleVerifiedAt":""}`이며 실제 ISO 8601 시각을 넣는다. 이 기록 대조는 자동 물리 파기 실증이 아니다. INFRA의 전체 물리 실증·운영 전 조건은 별도 작업으로 남는다.

```sh
chmod 600 "$LOCAL_DATA_ROOT/sellerorder-local-secrets.json" "$LOCAL_DATA_ROOT/sellerorder-local-inventory.json" "$LOCAL_DATA_ROOT/sellerorder-local-evidence.md"
```

### 4. 점검하고 모드 선택

루트 `.env`에는 다음 **설정 이름에 경로만** 넣는다. 키 이름은 `.env.example` 주석에만 있으며 비밀 값의 환경변수 전달은 거부한다.

| 이름 | 용도 |
| --- | --- |
| `LOCAL_DATA_ROOT` | 위에서 준비한 실제 전용 저장 루트 |
| `LOCAL_SECRET_FILE` | `sellerorder-local-secrets.json` 절대 경로 |
| `LOCAL_DATA_INVENTORY` | `sellerorder-local-inventory.json` 절대 경로 |
| `EXTERNAL_SERVICES_MODE` | 빈칸 또는 `mock`은 합성 데이터, `real`은 사전 점검 필수 |

```sh
WORKER_HOST=127.0.0.1 pnpm local:preflight
```

각 항목에 `통과`·`실패`와 이유가 나온다. 하나라도 실패하면 종료 코드 1과 `[LOCAL_REAL_DATA_REFUSED] 실데이터 모드 시작을 거부합니다.`가 표시된다. 파일 내용·키 값·원문 OS 오류는 출력하지 않는다. 이 독립 점검은 DB를 띄우지 않는다.

승인된 실제 PoC에서만 `.env`의 `EXTERNAL_SERVICES_MODE=real`을 설정하고 `pnpm dev:local`을 실행한다. 로컬 명령은 **DB·앱 시작 전** 점검하며, worker도 **HTTP 포트를 열기 전** 재점검하고 실행 중 PostgreSQL의 실제 bind mount·loopback 포트가 이 체크아웃 설정과 일치하는지 확인한다. worker를 직접 실행할 때에도 이 검사를 우회할 수 없다. 관측 명령은 10초에 종료하며 실패로 처리한다. 모의 실행으로 돌아가려면 먼저 중지한 뒤 `mock`으로 바꾼다. 데이터 볼륨 경로·모드는 실행 중 바꾸지 않는다.

`local:reset`은 모의 이름 볼륨을 삭제하는 기존 명령이다. 실데이터 bind 경로의 파일을 삭제하거나 파기 완료를 보장하지 않는다. 실데이터 정리·이관은 별도 승인된 절차로 진행한다.

### 5. 실제 키 없이 거부 시험

저장소 루트에서 다음을 실행한다. 실제 키·DB·토스 네트워크 호출은 필요 없다.

```sh
EXTERNAL_SERVICES_MODE=real NODE_ENV=development WORKER_HOST=127.0.0.1 LOCAL_DATA_ROOT= LOCAL_SECRET_FILE= LOCAL_DATA_INVENTORY= node apps/worker/src/main.ts
```

`[LOCAL_REAL_DATA_REFUSED]`와 누락 항목을 출력한 뒤 종료 코드 1로 끝나며 `worker started`는 나오지 않아야 한다. 자동 시험은 합성 파일·OS 관측으로 성공 조건을 대조하고 권한·심볼릭 링크·Time Machine 포함·스냅샷 잔존·명령 실패·Docker 이름 볼륨·포트 불일치·수동 근거 누락·D+7 초과·web import를 거부하는지 검사한다. 실제 macOS 볼륨의 성공 검증을 했다는 의미는 아니다. 기존 CI `static`의 gitleaks 검사는 비밀 탐지 시 값을 가리고 실패한다.

## 자주 나는 문제

| 증상 | 해결 순서 |
| --- | --- |
| Docker에 연결할 수 없음 | `open -a Docker` → 실행 준비 대기 → `docker info` 성공 확인 → `pnpm dev:local` |
| 포트가 사용 중 | `lsof -nP -iTCP:17430 -sTCP:LISTEN`처럼 해당 포트 소유 프로세스와 폴더 확인 → 다른 프로젝트는 종료하지 않음 → `.env`를 빈 포트로 변경. `POSTGRES_PORT`를 바꾸면 `DATABASE_URL`의 포트도 함께 변경 |
| 이미 실행 중·제어 소켓이 남음 | 같은 체크아웃에서 `pnpm local:down` → 재실행. 강제 종료 후 남은 소켓·컨테이너도 이 명령으로 정리 |
| DATABASE_URL 검증 실패 | 운영 URL·셸의 기존 값이 섞였는지 확인 → `.env.example`의 로컬 주소와 비교 → `POSTGRES_PORT`와 일치시킴 |
| pnpm 실행 오류·지원하지 않는 Node | 저장소 루트에서 `nvm use` → Node·pnpm 버전을 위의 값과 대조 → 설치·기동 재시도 |
| 마이그레이션 실패 | 앱은 기동하지 않고 이 실행의 PostgreSQL을 중지함. DB 데이터는 보존됨. 출력된 SQL 오류를 DB 작성자에게 전달하고 임의로 적용 이력·마이그레이션을 수정하지 않음 |
| web 준비 시간 초과 | 실행 로그에서 첫 오류 확인. 자동으로 두 앱·컨테이너를 정리함. 포트·의존성·Node 버전 수정 후 재실행 |

기동 전 세 포트가 모두 비었는지 확인하며, 실행 중 한 앱이 종료되면 나머지 앱도 정리한다. 다른 프로젝트 프로세스를 강제로 종료하거나 다른 프로젝트의 Docker 자원을 정리하는 명령은 사용하지 않는다.
