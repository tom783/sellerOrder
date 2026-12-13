# sellerOrder

판매자 주문처리 서비스. 기획·계약 문서는 `docs/`, 작업 참고 경로는 [PROJECT.md](PROJECT.md).

## 구조

| 경로 | 내용 |
|---|---|
| `apps/web` | Next.js — 판매자 화면·공급사 포털·대표 HTTP API (`/health`) |
| `apps/worker` | Node 상주 프로세스 — 스케줄러·작업자·실행기 창구·웹훅 (`/health`) |
| `apps/local` | Mac 실행기: Electron 껍데기 + Playwright (지금은 TypeScript 빌드만) |
| `packages/contracts` | web·worker·local이 함께 쓰는 Job 계약(zod) |
| `packages/db` | Kysely 쿼리 계층 + dbmate SQL 마이그레이션 (`migrations/`) |

## 개발 명령

macOS에서 PostgreSQL·web·worker를 한 번에 실행하려면 [로컬 실행 안내](docs/LOCAL.md)를 따른다. Docker Desktop 준비 → `.env` 복사 → 의존성 설치 → `pnpm dev:local` 순서다. 중지는 `pnpm local:down`, 로컬 DB 데이터까지 삭제하는 초기화는 `pnpm local:reset`이다.

Node 버전은 `.nvmrc`(활성 LTS), pnpm 버전은 `package.json`의 `packageManager`를 따른다.

```sh
pnpm install --frozen-lockfile
pnpm lint        # ESLint
pnpm typecheck   # 패키지별 tsc --noEmit
pnpm unit        # 패키지별 vitest run (pnpm test 와 같음)
pnpm build       # web next build, local tsc
```

worker는 Node의 TypeScript 실행으로 바로 띈다: `pnpm --filter @sellerorder/worker start`(포트 `WORKER_PORT`, 기본 8081).
환경변수 예시는 `.env.example`. 실제 값은 커밋하지 않는다.
