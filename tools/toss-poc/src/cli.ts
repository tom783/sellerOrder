// 토스쇼핑 읽기 전용 PoC(CONN-0). 응답은 메모리에서만 요약하고 화면에는 칸 이름·형식·건수만 낸다.
// 사용: pnpm toss-poc:init | pnpm toss-poc:check | pnpm toss-poc:mock | pnpm toss-poc:read [--alpha]
import { createClient, fetchTransport, PocError, RateLimiter, systemClock } from "./client.ts";
import type { Credentials, Transport } from "./client.ts";
import type { EnvironmentName } from "./endpoints.ts";
import { DEFAULT_KEY_FILE, DISPLAY_KEY_FILE, initKeyFile, readKeyFile } from "./keys.ts";
import { mockTransport } from "./mock.ts";
import { renderReport, runProbes } from "./probes.ts";
import { redact } from "./shape.ts";

const ENV_SECRETS = ["TOSS_ACCESS_KEY", "TOSS_SECRET_KEY"];

async function run(transport: Transport, credentials: Credentials, environment: EnvironmentName, label: string, keyLine: string): Promise<string> {
  const limiter = new RateLimiter(5, systemClock);
  const client = createClient({ environment, transport, credentials, limiter });
  const report = await runProbes(client, { clock: systemClock });
  const header = [
    `# 토스 읽기 PoC 결과 — ${label}`,
    `- 실행: ${new Date().toISOString().slice(0, 10)} · 환경 ${environment} · 읽기만(GET 허용 목록 + 토큰 POST) · 초당 5회 이하`,
    `- P-00 준비: ${keyLine}`,
    "- 저장: 없음(응답·토큰은 메모리에서만, 이 출력에는 칸 이름·형식·건수만)",
  ];
  const { text, hits } = redact(renderReport(report, header), client.sensitiveValues());
  return hits ? `${text}\n\n가림 그물: 응답 값과 같은 문자열 ${hits}곳을 ■로 가림` : text;
}

async function main(argv: string[]): Promise<number> {
  const [command = "help", ...rest] = argv;
  const environment: EnvironmentName = rest.includes("--alpha") ? "alpha" : "prod";
  if (ENV_SECRETS.some((name) => process.env[name])) {
    console.error("[ENV_SECRET] 토스 키를 환경변수에 두지 마세요. 키 파일만 읽습니다.");
    return 1;
  }
  switch (command) {
    case "init": {
      const result = await initKeyFile(DEFAULT_KEY_FILE);
      const { status } = await readKeyFile(DEFAULT_KEY_FILE, { allowEmpty: true });
      console.log(result === "created" ? `빈 키 파일을 만들었습니다: ${DISPLAY_KEY_FILE} (디렉터리 700·파일 600)` : `키 파일이 이미 있어 덮어쓰지 않았습니다: ${DISPLAY_KEY_FILE}`);
      console.log(`채움 여부: TOSS_ACCESS_KEY ${status.filled.TOSS_ACCESS_KEY ? "채움" : "빈칸"} · TOSS_SECRET_KEY ${status.filled.TOSS_SECRET_KEY ? "채움" : "빈칸"}`);
      return 0;
    }
    case "check": {
      const { status } = await readKeyFile(DEFAULT_KEY_FILE, { allowEmpty: true });
      const ready = status.filled.TOSS_ACCESS_KEY && status.filled.TOSS_SECRET_KEY;
      console.log(`${DISPLAY_KEY_FILE}: 권한·소유자·링크 통과 · ${ready ? "두 칸 채움 — 실행 준비됨" : "빈 칸 있음 — 채운 뒤 다시 check"}`);
      return ready ? 0 : 1;
    }
    case "mock": {
      const now = Date.now();
      console.log(await run(mockTransport({ now, environment }), { accessKey: "synthetic-access-key", secretKey: "synthetic-secret-key" }, environment, "모의 응답(합성 fixture)", "모의 — 키 파일 읽지 않음"));
      return 0;
    }
    case "read": {
      const { credentials } = await readKeyFile(DEFAULT_KEY_FILE);
      console.log(await run(fetchTransport, credentials!, environment, "실제 토스 응답", `${DISPLAY_KEY_FILE} 권한 통과·두 칸 채움(값 출력 없음)`));
      return 0;
    }
    default:
      console.log("사용: pnpm toss-poc:init | toss-poc:check | toss-poc:mock | toss-poc:read [--alpha]");
      return command === "help" ? 0 : 1;
  }
}

main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error: unknown) => {
  // 예외 원문(경로·OS 메시지·응답)은 출력하지 않는다. 우리 코드의 고정 문구만 낸다.
  console.error(error instanceof PocError ? error.message : "[INTERNAL] 내부 오류로 멈췄습니다(원문은 출력하지 않음).");
  process.exitCode = 1;
});
