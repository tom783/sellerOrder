# macOS에서 로컬로 실행하기

PostgreSQL → 마이그레이션 → web·worker 순서로 한 번에 실행한다. 이 절차는 Docker Desktop과 Node·pnpm이 이미 설치된 Mac용이다. PostgreSQL·psql·dbmate를 시스템에 설치할 필요가 없다.

현재 앱은 개발 골격이다. web·worker의 `/health`를 확인할 수 있고, 판매자 업무 화면·스케줄러는 후속 구현 대상이다. `apps/local` Electron 실행기는 이 명령에서 띄우지 않는다.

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

루트 `.env`를 읽어 두 앱과 dbmate·Compose에 전달한다. 셸에 이미 같은 변수가 있으면 셸 값이 우선하므로 뜻하지 않은 설정이 있으면 `unset`한다. `.env`는 Git에서 무시하며 예제에는 공개된 로컬 전용 자격만 있다. 외부 서비스 키·운영 자격은 필요 없다.

PostgreSQL은 계약·기존 CI와 같은 공식 `postgres:17.7-alpine`을 사용한다. 체크아웃의 실제 경로에서 Compose 프로젝트 이름을 계산하므로 다른 클론·워크트리의 컨테이너·볼륨을 중지하지 않는다. 여러 체크아웃을 동시에 실행하려면 각각 빈 포트를 지정해야 한다. 폴더 이름을 바꾸거나 옮기기 전에는 원래 경로에서 `local:reset`으로 정리한다.

dbmate는 `packages/db`에 잠긴 npm 의존성이다. 로컬 실행에서는 `--strict --migration-lock --no-dump-schema`로 적용한다. 로컬 기동 중 `schema.sql`을 다시 쓰지 않고 `pg_dump` 설치도 요구하지 않는다. 스키마 원본·마이그레이션 내용은 DB 작성자가 관리한다([DB 패키지](../packages/db/README.md)). [dbmate 옵션](https://github.com/amacneil/dbmate#command-line-options), [Compose healthy 대기](https://docs.docker.com/reference/cli/docker/compose/up/)를 따른다.

첫 스키마의 역할 사전 조건을 지키기 위해 DB 이름은 `sellerorder_verify_local`이다. Compose가 만든 빈 DB에서만 DB 작성자의 `db:prepare:isolated`를 `DB_VERIFY_ISOLATED=1`로 실행해 NOLOGIN·NOSUPERUSER·NOBYPASSRLS 그룹 6개와 DB 소유자를 준비한다. 업무 테이블이 있으면 이 준비를 반복하지 않고 기존 `db:migrate`로 대기 마이그레이션만 적용한다. 준비 스크립트의 격리 검사·DB 역할·마이그레이션 내용은 변경하지 않는다. 과거 로컬 실행판의 `.env`를 쓰고 있다면 `.env.example`과 DB 이름을 맞춘다. 과거 볼륨이 필요 없을 때만 `pnpm local:reset` 후 재기동하며, 데이터가 필요하면 초기화하지 말고 DB 작성자에게 이관을 요청한다.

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
