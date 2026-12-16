// cli read·check·init 경로 시험. 키 파일은 임시 폴더의 합성 값만 쓰고, 전송은 모의(실제 토스 호출 0).
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clock, Transport } from "./client.ts";
import { runCli } from "./cli.ts";
import type { CliIo } from "./cli.ts";
import { initKeyFile } from "./keys.ts";
import { buildFixture, mockTransport, SYNTHETIC_PII, SYNTHETIC_TOKEN } from "./mock.ts";

const now = Date.parse("2026-12-14T03:00:00Z");
const accessSentinel = ["synthetic", "cli", "access", "sentinel"].join("-");
const secretSentinel = ["synthetic", "cli", "secret", "sentinel"].join("-");
const fakeClock = (start = now): Clock => { let t = start; return { now: () => t, sleep: async (ms) => { t += ms; } }; };

let folder: string;
let file: string;

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), "sellerorder-toss-cli-")));
  file = join(folder, ".sellerorder", "toss-poc-keys.json");
});
afterEach(async () => { vi.useRealTimers(); await rm(folder, { recursive: true, force: true }); });

/** cli 를 임시 키 파일·모의 전송·가짜 시계로 돌리고 화면에 나간 줄을 모은다. */
async function cli(argv: string[], overrides: Partial<CliIo> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(argv, {
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    env: {},
    keyFile: file,
    transport: mockTransport({ now }),
    clock: fakeClock(),
    ...overrides,
  });
  return { code, out, err, all: [...out, ...err].join("\n") };
}

const fill = (document: unknown) => writeFile(file, typeof document === "string" ? document : JSON.stringify(document));

/** 화면에 나간 글에 키·토큰·임시 경로·stack 이 없는지. */
function expectClean(all: string) {
  for (const secret of [accessSentinel, secretSentinel, SYNTHETIC_TOKEN, ...SYNTHETIC_PII, folder]) expect(all).not.toContain(secret);
  expect(all).not.toMatch(/\n\s+at |Error:|\.ts:\d+/);
}

describe("cli read", () => {
  beforeEach(async () => { await initKeyFile(file); });

  it("채운 키로 모의 전체 실행을 돌려도 화면에 키·토큰·경로가 없다", async () => {
    await fill({ TOSS_ACCESS_KEY: accessSentinel, TOSS_SECRET_KEY: secretSentinel });
    const result = await cli(["read"]);
    expect(result.code).toBe(0);
    expect(result.err).toEqual([]);
    expect(result.all).toContain("# 토스 읽기 PoC 결과 — 실제 토스 응답");
    expect(result.all).toContain("총 호출 21회");
    expect(result.all).not.toContain("가림 그물");
    expectClean(result.all);
  });

  it("실행일은 실제 날짜와 달라도 주입 시계의 시작일이며 조회 중 자정이 지나도 바뀌지 않는다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2035-01-01T00:00:00Z"));
    const start = Date.parse("2026-12-14T23:59:59Z");
    const clock = fakeClock(start);
    const transport = mockTransport({ now: start });
    await fill({ TOSS_ACCESS_KEY: accessSentinel, TOSS_SECRET_KEY: secretSentinel });
    const result = await cli(["read"], { clock, transport });
    expect(result.code).toBe(0);
    expect(result.err).toEqual([]);
    expect(clock.now()).toBeGreaterThan(Date.parse("2026-12-15T00:00:00Z"));
    expect(result.all).toContain("- 실행: 2026-12-14 · 환경 prod");
    expect(result.all).toContain("최근 31일(2026-11-15~2026-12-15");
    expect(result.all).not.toContain("2035-01-01");
    expect(result.all).not.toContain("가림 그물");
    expectClean(result.all);
  });

  it("합성 배송일이 실행일과 같아도 실행일·조회 기간은 가리지 않고 응답 날짜는 형식만 낸다", async () => {
    const fixtureNow = now - 2 * 86_400_000;
    const runDate = new Date(now).toISOString().slice(0, 10);
    expect(buildFixture(fixtureNow).orders[0]!.shippingDeadlineAt).toBe(runDate);
    await fill({ TOSS_ACCESS_KEY: accessSentinel, TOSS_SECRET_KEY: secretSentinel });
    const result = await cli(["read"], { transport: mockTransport({ now: fixtureNow }) });
    expect(result.code).toBe(0);
    expect(result.err).toEqual([]);
    expect(result.all).toContain(`- 실행: ${runDate} · 환경 prod`);
    expect(result.all).toContain(`최근 31일(2026-11-14~${runDate}`);
    expect(result.all).toContain(`날짜 기준(최근 7일 2026-12-08~${runDate}`);
    expect(result.all).toContain("shippingDeadlineAt: 문자열 · 5건 · null 0 형식 9999-99-99");
    expect(result.all).toContain("총 호출 21회");
    expect(result.all).not.toContain("가림 그물");
    expectClean(result.all);
  });

  it("응답값이 필드 이름에도 섞이면 결과 본문에서 계속 가린다", async () => {
    const privateValue = "syntheticPrivateName";
    const mock = mockTransport({ now });
    const transport: Transport = async (request) => {
      const response = await mock(request);
      if (request.method === "GET" && new URL(request.url).pathname.endsWith("/orders/v2")) {
        const body = response.body as { success: { results: Record<string, unknown>[] } };
        for (const row of body.success.results) row[privateValue] = privateValue;
      }
      return response;
    };
    await fill({ TOSS_ACCESS_KEY: accessSentinel, TOSS_SECRET_KEY: secretSentinel });
    const result = await cli(["read"], { transport });
    expect(result.code).toBe(0);
    expect(result.all).not.toContain(privateValue);
    expect(result.all).toContain("results[].■: 문자열");
    expect(result.all).toContain("가림 그물");
    expectClean(result.all);
  });

  it.each(["TOSS_ACCESS_KEY", "TOSS_SECRET_KEY", "access_token"])("%s가 실행일과 같으면 실행일도 비밀값으로 가린다", async (field) => {
    const runDate = new Date(now).toISOString().slice(0, 10);
    await fill({ TOSS_ACCESS_KEY: accessSentinel, TOSS_SECRET_KEY: secretSentinel, ...(field !== "access_token" ? { [field]: runDate } : {}) });
    const mock = mockTransport({ now });
    const transport: Transport = async (request) => {
      const response = await mock(field === "access_token" && request.method === "GET"
        ? { ...request, headers: { ...request.headers, Authorization: `Bearer ${SYNTHETIC_TOKEN}` } }
        : request);
      if (field === "access_token" && request.method === "POST") {
        (response.body as Record<string, unknown>).access_token = runDate;
      }
      return response;
    };
    const result = await cli(["read"], { transport });
    expect(result.code).toBe(0);
    expect(result.all).toContain("- 실행: ■ · 환경 prod");
    expect(result.all).not.toContain(runDate);
    expect(result.all).toContain("가림 그물");
    expectClean(result.all);
  });

  it("토큰이 거절되면(TOKEN_FAILED) 응답이 키를 되돌려줘도 화면에 키가 없다", async () => {
    await fill({ TOSS_ACCESS_KEY: accessSentinel, TOSS_SECRET_KEY: secretSentinel });
    const transport: Transport = async (request) => {
      const form = new URLSearchParams(request.body ?? "");
      return { status: 401, body: { error: "invalid_client", error_description: `bad client ${form.get("client_id")} ${form.get("client_secret")}` } };
    };
    const result = await cli(["read"], { transport });
    expect(result.code).toBe(0);
    expect(result.all).toContain("TOKEN_FAILED");
    expect(result.all).not.toContain("가림 그물");
    expectClean(result.all);
  });

  it("read: 2026-12-14 처럼 invalid_scope 면 토큰 POST 1회로 멈추고 상태·코드만 낸다", async () => {
    await fill({ TOSS_ACCESS_KEY: accessSentinel, TOSS_SECRET_KEY: secretSentinel });
    const transport = mockTransport({ now, tokenScopes: ["other-product:read"] });
    const result = await cli(["read"], { transport });
    expect(result.all).toContain("HTTP 400 invalid_scope");
    expect(transport.requests.map((r) => r.method)).toEqual(["POST"]);
    expectClean(result.all);
  });

  it("token-check: invalid_scope 면 scope 생략 1회를 더 보내고 상태·코드·scope 포함 여부만 낸다", async () => {
    await fill({ TOSS_ACCESS_KEY: accessSentinel, TOSS_SECRET_KEY: secretSentinel });
    const transport = mockTransport({ now, tokenScopes: ["other-product:read"] });
    const result = await cli(["token-check"], { transport });
    expect(result.code).toBe(0);
    expect(result.all).toContain("1. 문서 형식 → HTTP 400 invalid_scope");
    expect(result.all).toContain("2. scope 생략 → HTTP 200 - · 받은 scope 1개, toss-shopping-fep:write 없음");
    expect(result.all).toContain("총 호출 2회");
    expect(result.all).not.toContain("other-product");
    expect(transport.requests.every((r) => r.method === "POST")).toBe(true);
    expectClean(result.all);
  });

  it("token-check: 문서 형식이 통과하면 1회로 끝난다", async () => {
    await fill({ TOSS_ACCESS_KEY: accessSentinel, TOSS_SECRET_KEY: secretSentinel });
    const transport = mockTransport({ now });
    const result = await cli(["token-check"], { transport });
    expect(result.all).toContain("1. 문서 형식 → HTTP 200");
    expect(result.all).toContain("총 호출 1회");
    expect(transport.requests.length).toBe(1);
    expectClean(result.all);
  });

  it.each([
    ["JSON 이 아닌 본문", `{"TOSS_ACCESS_KEY": "${accessSentinel}", "TOSS_SECRET_KEY": "${secretSentinel}"`, "JSON 객체"],
    ["배열 본문", JSON.stringify([accessSentinel, secretSentinel]), "JSON 객체"],
    ["비밀 키 빈칸", JSON.stringify({ TOSS_ACCESS_KEY: accessSentinel, TOSS_SECRET_KEY: "" }), "키 칸이 비어 있습니다(TOSS_SECRET_KEY)"],
    ["접근 키가 문자열 아님", JSON.stringify({ TOSS_ACCESS_KEY: 4_242_424_242, TOSS_SECRET_KEY: secretSentinel, note: accessSentinel }), "키 칸이 비어 있습니다(TOSS_ACCESS_KEY)"],
  ])("키 파일 오류(%s): 고정 문구 한 줄만, 파일 본문·값·stack 없음", async (_name, body, message) => {
    await fill(body);
    const result = await cli(["read"]);
    expect(result.code).toBe(1);
    expect(result.out).toEqual([]);
    expect(result.err).toHaveLength(1);
    expect(result.err[0]).toMatch(/^\[KEY_FILE\] /);
    expect(result.err[0]).toContain(message);
    expectClean(result.all);
    expect(result.all).not.toContain("4242424242");
  });
});

describe("cli mock", () => {
  it("합성 자료와 보고서·조회 창이 같은 주입 시계를 쓰며 키 파일·외부 전송을 쓰지 않는다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2035-01-01T00:00:00Z"));
    const transport = vi.fn<Transport>(async () => { throw new Error("외부 전송 금지"); });
    const clock: Clock = { now: vi.fn<Clock["now"]>().mockReturnValueOnce(now).mockReturnValue(now + 86_400_000), sleep: async () => {} };
    const result = await cli(["mock"], { transport, clock });
    expect(result.code).toBe(0);
    expect(result.err).toEqual([]);
    expect(transport).not.toHaveBeenCalled();
    expect(result.all).toContain("- 실행: 2026-12-14 · 환경 prod");
    expect(result.all).toContain("모의 — 키 파일 읽지 않음");
    expect(result.all).toContain("최근 31일(2026-11-14~2026-12-14");
    expect(result.all).toContain("쪽 3 · 상품주문 5건");
    expect(result.all).toContain("총 호출 21회");
    expect(result.all).not.toContain("가림 그물");
    expectClean(result.all);
  });
});

describe("cli check", () => {
  it("두 칸을 채우면 준비됨, 화면에 값 없음", async () => {
    await initKeyFile(file);
    await fill({ TOSS_ACCESS_KEY: accessSentinel, TOSS_SECRET_KEY: secretSentinel });
    const result = await cli(["check"]);
    expect(result.code).toBe(0);
    expect(result.out).toEqual(["~/.sellerorder/toss-poc-keys.json: 권한·소유자·링크 통과 · 두 칸 채움 — 실행 준비됨"]);
    expectClean(result.all);
  });

  it("빈 칸이 있으면 1로 끝나고 값 없음", async () => {
    await initKeyFile(file);
    await fill({ TOSS_ACCESS_KEY: accessSentinel, TOSS_SECRET_KEY: " " });
    const result = await cli(["check"]);
    expect(result.code).toBe(1);
    expect(result.out[0]).toContain("빈 칸 있음");
    expectClean(result.all);
  });

  it("JSON 이 깨진 키 파일이면 고정 문구 한 줄만, 본문 없음", async () => {
    await initKeyFile(file);
    await fill(`not json ${accessSentinel} ${secretSentinel}`);
    const result = await cli(["check"]);
    expect(result.code).toBe(1);
    expect(result.err).toEqual(["[KEY_FILE] 키 파일은 TOSS_ACCESS_KEY·TOSS_SECRET_KEY 문자열을 담은 JSON 객체여야 합니다."]);
    expectClean(result.all);
  });

  it("키 파일이 없으면 고정 문구 한 줄, 경로·stack 없음", async () => {
    const result = await cli(["check"]);
    expect(result.code).toBe(1);
    expect(result.err).toEqual(["[KEY_FILE] 키 디렉터리가 없습니다. 먼저 pnpm toss-poc:init 을 실행하세요."]);
    expectClean(result.all);
  });

  it("우리 코드 밖 예외(OS·Node 원문)는 경로·stack 없이 INTERNAL 한 줄만", async () => {
    // NUL 이 든 경로는 Node 가 원문에 경로를 담은 TypeError 를 낸다.
    const result = await cli(["check"], { keyFile: join(folder, `bad\0${accessSentinel}`, "toss-poc-keys.json") });
    expect(result.code).toBe(1);
    expect(result.err).toEqual(["[INTERNAL] 내부 오류로 멈췄습니다(원문은 출력하지 않음)."]);
    expectClean(result.all);
  });

  it("환경변수에 키가 있으면 키 파일을 열지 않고 멈춘다", async () => {
    const result = await cli(["check"], { env: { TOSS_SECRET_KEY: secretSentinel }, keyFile: join(folder, "없는", "keys.json") });
    expect(result.code).toBe(1);
    expect(result.err).toEqual(["[ENV_SECRET] 토스 키를 환경변수에 두지 마세요. 키 파일만 읽습니다."]);
    expectClean(result.all);
  });
});

describe("cli init", () => {
  it("빈 키 파일을 만들고 홈 표기만 보여 준다(실제 경로 없음)", async () => {
    const result = await cli(["init"]);
    expect(result.code).toBe(0);
    expect(result.out).toEqual(["빈 키 파일을 만들었습니다: ~/.sellerorder/toss-poc-keys.json (디렉터리 700·파일 600)", "채움 여부: TOSS_ACCESS_KEY 빈칸 · TOSS_SECRET_KEY 빈칸"]);
    expectClean(result.all);
  });
});
