// 토스쇼핑 읽기 전용 PoC(CONN-0). 응답은 메모리에서만 요약하고 화면에는 칸 이름·형식·건수만 낸다.
// 사용: pnpm toss-poc:init | pnpm toss-poc:check | pnpm toss-poc:mock | pnpm toss-poc:read [--alpha] | pnpm toss-poc:token-check [--alpha]
import { createClient, fetchTransport, PocError, RateLimiter, systemClock, TOKEN_HINTS } from "./client.ts";
import type { Clock, Credentials, Transport } from "./client.ts";
import type { EnvironmentName } from "./endpoints.ts";
import { DEFAULT_KEY_FILE, DISPLAY_KEY_FILE, initKeyFile, readKeyFile } from "./keys.ts";
import { mockTransport } from "./mock.ts";
import { renderReport, runProbes } from "./probes.ts";
import { redact } from "./shape.ts";

const ENV_SECRETS = ["TOSS_ACCESS_KEY", "TOSS_SECRET_KEY"];

/** 시험에서 바꿔 끼우는 입출력. 실제 실행은 기본값(콘솔·고정 키 파일·실제 전송·시스템 시계)만 쓴다. */
export type CliIo = {
  out(line: string): void;
  err(line: string): void;
  env: Record<string, string | undefined>;
  keyFile: string;
  transport: Transport;
  clock: Clock;
};

const defaultIo: CliIo = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  env: process.env,
  keyFile: DEFAULT_KEY_FILE,
  transport: fetchTransport,
  clock: systemClock,
};

async function run(io: CliIo, transport: Transport, credentials: Credentials, environment: EnvironmentName, label: string, keyLine: string, now = io.clock.now()): Promise<string> {
  const limiter = new RateLimiter(5, io.clock);
  const client = createClient({ environment, transport, credentials, limiter });
  const report = await runProbes(client, { clock: io.clock, now });
  const header = [
    `# 토스 읽기 PoC 결과 — ${label}`,
    `- 실행: ${new Date(now).toISOString().slice(0, 10)} · 환경 ${environment} · 읽기만(GET 허용 목록 + 토큰 POST) · 초당 5회 이하`,
    `- P-00 준비: ${keyLine}`,
    "- 저장: 없음(응답·토큰은 메모리에서만, 이 출력에는 칸 이름·형식·건수만)",
  ];
  const values = client.sensitiveValues();
  let resultHits = 0;
  const rendered = renderReport(report, header, (line) => {
    const safe = redact(line, values);
    resultHits += safe.hits;
    return safe.text;
  });
  // 응답값은 결과 부분, 키·토큰은 실행 정보를 포함한 출력 전체에서 검사한다.
  const { text, hits: secretHits } = redact(rendered, { secrets: values.secrets, observed: [] });
  const hits = resultHits + secretHits;
  return hits ? `${text}\n\n가림 그물: 응답 값과 같은 문자열 ${hits}곳을 ■로 가림` : text;
}

/**
 * 토큰 진단(조회 없음, 토스 호출 1~2회). 문서 형식이 invalid_scope 일 때만 scope 를 뺀 요청을 한 번 더 보내
 * "키가 토스쇼핑 scope 를 가졌는지"를 가린다. 출력은 HTTP 상태·오류 코드·scope 포함 여부·개수뿐이다.
 */
async function tokenCheck(io: CliIo, credentials: Credentials, environment: EnvironmentName): Promise<string> {
  const client = createClient({ environment, transport: io.transport, credentials, limiter: new RateLimiter(5, io.clock), maxCalls: 2 });
  const { attempts } = await client.diagnoseToken();
  const lines = [
    `# 토스 토큰 진단 — 환경 ${environment} · 토큰 POST만 · 조회 0회 · 받은 토큰은 쓰지 않고 버림`,
    ...attempts.map((a, index) => `${index + 1}. ${a.form} → HTTP ${a.status} ${a.code}${a.scopeGranted === undefined ? "" : ` · 받은 scope ${a.scopeCount}개, toss-shopping-fep:write ${a.scopeGranted ? "있음" : "없음"}`}${TOKEN_HINTS[a.code] ? ` — ${TOKEN_HINTS[a.code]}` : ""}`),
    `총 호출 ${client.calls}회`,
    "",
    "읽는 법",
    "- 1이 HTTP 200: 문서 형식으로 발급됨 → pnpm toss-poc:read 로 진행",
    "- 1이 invalid_client: 키 값 또는 환경(prod/alpha)이 틀림 → 판매자센터에서 키·환경 확인",
    "- 1이 invalid_scope, 2가 HTTP 200·toss-shopping-fep:write 없음: 키는 맞지만 토스쇼핑 API 키가 아님(다른 키 종류) → Direct API 키로 다시 발급",
    "- 1이 invalid_scope, 2가 HTTP 200·toss-shopping-fep:write 있음: scope 이름은 맞고 요청 모양 문제 → 개발 총괄에게 결과 전달",
    "- 1이 invalid_scope, 2도 실패: 키에 허용된 scope 가 없음 → 토스쇼핑 연동/개발 문의에 키 상태 확인 요청(키 값은 보내지 않음)",
  ];
  const { text, hits } = redact(lines.join("\n"), client.sensitiveValues());
  return hits ? `${text}\n\n가림 그물: 응답 값과 같은 문자열 ${hits}곳을 ■로 가림` : text;
}

async function main(argv: string[], io: CliIo): Promise<number> {
  const [command = "help", ...rest] = argv;
  const environment: EnvironmentName = rest.includes("--alpha") ? "alpha" : "prod";
  if (ENV_SECRETS.some((name) => io.env[name])) {
    io.err("[ENV_SECRET] 토스 키를 환경변수에 두지 마세요. 키 파일만 읽습니다.");
    return 1;
  }
  switch (command) {
    case "init": {
      const result = await initKeyFile(io.keyFile);
      const { status } = await readKeyFile(io.keyFile, { allowEmpty: true });
      io.out(result === "created" ? `빈 키 파일을 만들었습니다: ${DISPLAY_KEY_FILE} (디렉터리 700·파일 600)` : `키 파일이 이미 있어 덮어쓰지 않았습니다: ${DISPLAY_KEY_FILE}`);
      io.out(`채움 여부: TOSS_ACCESS_KEY ${status.filled.TOSS_ACCESS_KEY ? "채움" : "빈칸"} · TOSS_SECRET_KEY ${status.filled.TOSS_SECRET_KEY ? "채움" : "빈칸"}`);
      return 0;
    }
    case "check": {
      const { status } = await readKeyFile(io.keyFile, { allowEmpty: true });
      const ready = status.filled.TOSS_ACCESS_KEY && status.filled.TOSS_SECRET_KEY;
      io.out(`${DISPLAY_KEY_FILE}: 권한·소유자·링크 통과 · ${ready ? "두 칸 채움 — 실행 준비됨" : "빈 칸 있음 — 채운 뒤 다시 check"}`);
      return ready ? 0 : 1;
    }
    case "mock": {
      const now = io.clock.now();
      io.out(await run(io, mockTransport({ now, environment }), { accessKey: "synthetic-access-key", secretKey: "synthetic-secret-key" }, environment, "모의 응답(합성 fixture)", "모의 — 키 파일 읽지 않음", now));
      return 0;
    }
    case "read": {
      const { credentials } = await readKeyFile(io.keyFile);
      io.out(await run(io, io.transport, credentials!, environment, "실제 토스 응답", `${DISPLAY_KEY_FILE} 권한 통과·두 칸 채움(값 출력 없음)`));
      return 0;
    }
    case "token-check": {
      const { credentials } = await readKeyFile(io.keyFile);
      io.out(await tokenCheck(io, credentials!, environment));
      return 0;
    }
    default:
      io.out("사용: pnpm toss-poc:init | toss-poc:check | toss-poc:mock | toss-poc:read [--alpha] | toss-poc:token-check [--alpha]");
      return command === "help" ? 0 : 1;
  }
}

/** 진입점. 예외 원문(경로·OS 메시지·응답·stack)은 출력하지 않고 우리 코드의 고정 문구만 낸다. */
export async function runCli(argv: string[], overrides: Partial<CliIo> = {}): Promise<number> {
  const io = { ...defaultIo, ...overrides };
  try {
    return await main(argv, io);
  } catch (error: unknown) {
    io.err(error instanceof PocError ? error.message : "[INTERNAL] 내부 오류로 멈췄습니다(원문은 출력하지 않음).");
    return 1;
  }
}

// 직접 실행할 때만 돈다(시험에서 가져올 때는 돌지 않음).
if (import.meta.main) {
  runCli(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
