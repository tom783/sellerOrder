import { describe, expect, it } from "vitest";
import { createClient, RateLimiter } from "./client.ts";
import type { Clock } from "./client.ts";
import { buildFixture, mockTransport, SYNTHETIC_PII, SYNTHETIC_TOKEN } from "./mock.ts";
import type { MockOptions } from "./mock.ts";
import { kstDateOf, renderReport, runProbes } from "./probes.ts";
import { dateMask, redact } from "./shape.ts";

const now = Date.parse("2026-12-14T03:00:00Z");
const credentials = { accessKey: "synthetic-access-key", secretKey: "synthetic-secret-key" };
const clock = (): Clock => { let t = 0; return { now: () => t, sleep: async (ms) => { t += ms; } }; };

async function mockRun(options: Partial<MockOptions> = {}) {
  const client = createClient({ environment: "prod", transport: mockTransport({ now, ...options }), credentials, limiter: new RateLimiter(5, clock()) });
  const report = await runProbes(client, { clock: clock(), now });
  const raw = renderReport(report, ["# 시험"]);
  return { report, raw, safe: redact(raw, client.sensitiveValues()), client };
}

/** fixture 안의 모든 문자열 값(enum·짧은 값 제외). 출력에 하나도 나오면 안 된다. */
function fixtureValues(): string[] {
  const values = new Set<string>();
  const walk = (value: unknown) => {
    if (typeof value === "string") values.add(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(buildFixture(now));
  return [...values].filter((v) => v.length >= 2 && !/^[A-Z][A-Z0-9_]*$/.test(v) && !/^\d{1,5}$/.test(v));
}

describe("출력에 값·토큰·PII 0", () => {
  it("보고서 원문에 키·토큰·합성 PII·fixture 값이 없다(가림 그물 없이도)", async () => {
    const { raw, safe } = await mockRun();
    for (const secret of [credentials.accessKey, credentials.secretKey, SYNTHETIC_TOKEN, ...SYNTHETIC_PII]) expect(raw).not.toContain(secret);
    for (const value of fixtureValues()) expect(raw, value).not.toContain(value);
    expect(safe.hits).toBe(0);
  });

  it("가림 그물은 비밀을 모양과 관계없이, 응답 값은 enum·짧은 숫자를 빼고 가린다", () => {
    const result = redact("키 ABCDEF123 · 이름 홍길동 · 상태 PAID · 50건", { secrets: ["ABCDEF123"], observed: ["홍길동", "PAID", "50"] });
    expect(result.text).toBe("키 ■ · 이름 ■ · 상태 PAID · 50건");
    expect(result.hits).toBe(2);
  });

  it("날짜는 숫자를 가린 모양과 시간대만 남긴다", () => {
    expect(dateMask("2026-12-14T10:00:00+09:00")).toBe("9999-99-99T99:99:99+09:00");
    expect(dateMask("2026-12-14T01:00:00Z")).toBe("9999-99-99T99:99:99Z");
    expect(dateMask("합성 2026")).toBe("형식 다름");
  });
});

describe("시험 판정(모의)", () => {
  it("P-01·P-02·P-08·GAP-01 을 칸 이름·건수로 기록한다", async () => {
    const { report, raw } = await mockRun();
    const byId = Object.fromEntries(report.sections.map((s) => [s.id, s]));
    expect(byId["P-01"]!.lines.join("\n")).toContain("client_id·client_secret");
    expect(byId["P-02"]!.lines).toContain("productItemId null: 1/5 (20%)");
    expect(byId["P-02"]!.lines.join("\n")).toContain("totalDiscountPrice = originPrice − price: 성립 5/5");
    expect(byId["P-02"]!.lines.join("\n")).toMatch(/results\[\]\.orderedAt: 문자열 · 5건 · null 0 형식 9999-99-99T99:99:99\+09:00/);
    expect(byId["P-08"]!.lines[0]).toBe("productItemId → 옵션 ID 연결: 3/4 (75%) (null 1건 제외)");
    expect(byId["P-08"]!.status).toBe("확인 필요");
    expect(byId["P-06"]!.lines.join("\n")).toContain("CANCEL+REQUESTED: 쪽 2 · 묶음 1 · 같은 조회 안 중복 0 · 빈 쪽인데 hasNext 1");
    expect(byId["P-06"]!.lines.join("\n")).toContain("문서 밖 값 1건");
    expect(report.gap01.map((row) => row[0])).toEqual(["가격·할인 단가·합계(KG-06)", "날짜 필터 기준", "주문 옵션 ID ↔ 상품 옵션 연결", "옵션명 바꿔도 옵션 ID 유지", "교환 원본 참조(fastExchange)", "재조회 확인"]);
    expect(raw).toContain("## GAP-01 읽기 항목 해소 표");
  });

  it("P-03: 주문일 기준 서버면 주문일로, 변경일 기준 서버면 변경일로 판정한다", async () => {
    const ordered = await mockRun({ dateBasis: "ordered" });
    expect(ordered.report.sections.find((s) => s.id === "P-03")!.lines.at(-1)).toContain("주문일(orderedAt) 기준");
    const changed = await mockRun({ dateBasis: "changed" });
    expect(changed.report.sections.find((s) => s.id === "P-03")!.lines.at(-1)).toContain("주문일 기준이 아님");
  });

  it("토큰이 실패하면 API 를 부르지 않는다", async () => {
    const transport = mockTransport({ now });
    const client = createClient({ environment: "prod", transport: async (r) => r.method === "POST" ? { status: 401, body: { error: "invalid_client" } } : transport(r), credentials, limiter: new RateLimiter(5, clock()) });
    const report = await runProbes(client, { clock: clock(), now });
    expect(report.sections[0]!.status).toBe("실패");
    expect(report.sections.slice(1).filter((s) => s.id !== "P-17").every((s) => s.status === "건너뜀")).toBe(true);
    expect(transport.requests.length).toBe(0);
  });

  it("TOKEN_FAILED: 응답이 키를 되돌려줘도 보고서 원문(가림 그물 전)에 비밀값이 0개다", async () => {
    const echo = (request: { body?: string }) => {
      const form = new URLSearchParams(request.body ?? "");
      return `client ${form.get("client_id") ?? form.get("clientId")} secret ${form.get("client_secret") ?? form.get("clientSecret")}`;
    };
    for (const status of [400, 401, 500]) {
      const client = createClient({ environment: "prod", credentials, limiter: new RateLimiter(5, clock()), transport: async (request) => ({ status, body: { error: "invalid_client", error_description: echo(request), errorCode: echo(request), access_token: "" } }) });
      const report = await runProbes(client, { clock: clock(), now });
      const raw = renderReport(report, ["# 시험"]);
      expect(report.stopped).toBe("TOKEN_FAILED");
      expect(raw).toContain("[TOKEN_FAILED]");
      for (const secret of [credentials.accessKey, credentials.secretKey, SYNTHETIC_TOKEN, "error_description"]) expect(raw, `${status} ${secret}`).not.toContain(secret);
      expect(redact(raw, client.sensitiveValues()).hits).toBe(0);
    }
  });

  it("한국 날짜로 바꿔 비교한다", () => {
    expect(kstDateOf("2026-12-13T16:00:00Z")).toBe("2026-12-14");
    expect(kstDateOf("2026-12-14")).toBe("2026-12-14");
    expect(kstDateOf(null)).toBeUndefined();
  });
});
