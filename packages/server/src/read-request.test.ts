import { describe, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { kstPeriod, readFingerprint, readQuery, scalarCompare } from "./read-request.ts";
import { orderedProducts, type ProductFact } from "./read-model.ts";

const request = (query = "") => new Request(`https://seller.invalid/v1/products${query}`);
describe("승인 조회 요청·지문 경계", () => {
  it("검색을 Unicode 기본 소문자/NFC로 정규화하며 limit는 지문에 넣지 않는다", () => {
    const a = readQuery(request("?q=%20가%20&limit=1"), "listProducts"), b = readQuery(request("?q=가&limit=100"), "listProducts");
    expect(a.q).toBe("가");
    const salt = randomBytes(32), scope = randomUUID(), period = kstPeriod("2026-12-18T15:00:00Z");
    expect(readFingerprint(a, salt, scope, period, "registered")).toEqual(readFingerprint(b, salt, scope, period, "registered"));
    expect(readFingerprint(a, randomBytes(32), scope, period, "registered")).not.toEqual(readFingerprint(a, salt, scope, period, "registered"));
    expect(readFingerprint({ ...a, q: "다른 검색" }, salt, scope, period, "registered")).not.toEqual(readFingerprint(a, salt, scope, period, "registered"));
  });
  it.each(["?q=", "?q=%20%20", "?limit=0", "?limit=101", "?limit=1.5", "?sort=money", "?q=가&q=나", "?from=2026-12-01T00:00:00Z", "?from=2026-02-30T00:00:00Z&to=2026-04-01T00:00:00Z", "?request_digest=stored", "?q=" + "가".repeat(201)])("잘못된 문법·미지원 hash 입력을400으로 거부한다: %s", query => {
    expect(() => readQuery(request(query), "listProducts")).toThrow("BAD_REQUEST");
  });
  it("잘못된 UUID와 원문 검색이 들어 있는 cursor를400으로 거부한다", () => {
    expect(() => readQuery(request("?cursor=검색원문"), "listProducts")).toThrow("INVALID_CURSOR");
  });
  it("상품 homeSnapshot은 승인된 homeFilter와 함께만 받는다", () => {
    expect(() => readQuery(request(`?homeSnapshot=${randomUUID()}`), "listProducts")).toThrow("BAD_REQUEST");
  });
  it("KST 자정 앞뒤의 고정30일 기간을 구분한다", () => {
    expect(kstPeriod("2026-12-18T14:59:59Z").to).toBe("2026-12-18T15:00:00.000Z");
    expect(kstPeriod("2026-12-18T15:00:00Z")).toMatchObject({ from: "2026-11-19T15:00:00.000Z", to: "2026-12-19T15:00:00.000Z" });
  });
  it("DB 인수 판2 codec의14칸 JSON과 prefix/NUL/raw salt를 고정 벡터로 대조한다", () => {
    // Independently computed with Python hashlib + compact UTF-8 json.dumps.
    const query = readQuery(request("?q=%20가%20"), "listProducts");
    expect(readFingerprint(query, Buffer.from(Array.from({ length: 32 }, (_, i) => i)), "11111111-1111-1111-1111-111111111111",
      kstPeriod("2026-12-18T15:00:00Z"), "registered").toString("hex")).toBe("6bb77e962df48e2518a5d921858c51b59245a222001f37d524def7b80eebbd5a");
  });
  it("T277-94 작성자의 독립 codec 벡터와 같은 바이트를 만든다", () => {
    const vector = JSON.parse(readFileSync(new URL("../../../docs/db/evidence/T277-94-codec-vector.json", import.meta.url), "utf8"));
    const query = readQuery(request("?q=사과&from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z&sort=work_priority&homeFilter=urgent"), "listProducts");
    expect(readFingerprint(query, Buffer.from(vector.saltHex, "hex"), "00000000-0000-4000-8000-000000000001", { from: query.from!, to: query.to! }, query.sort!).toString("hex")).toBe(vector.requestDigestHex);
  });
  it("표시줄 요청은 승인된 17칸 고정값을 쓰고 처리 줄은 기존 지문을 유지한다", () => {
    const salt = Buffer.from(Array.from({ length: 32 }, (_, i) => i));
    const token = "11111111-1111-1111-1111-111111111111";
    const tasks = readQuery(request(), "listHomeTasks");
    const rows = { ...tasks, view: "rows" as const, scope: undefined };
    const fingerprint = (query: typeof tasks) => readFingerprint(query, salt, token, null, null).toString("hex");
    expect(fingerprint(tasks)).toBe("6d8c4406a747a4e6e378000a2a638c1efcde08892b317a4ae72246f46a46dd0d");
    expect(fingerprint(rows)).toBe("dacfa8e2a89f527c3011533a331343a4d9a46e43b19aa5b1ef04bbed4b66cdcb");
    expect(fingerprint({ ...rows, filter: "urgent", q: "상품", expandDispatch: true, selectedBatchId: "22222222-2222-4222-8222-222222222222" }))
      .toBe("be1cfb319e8b8da06d547943e94c3aa38fb5b0f18630d7e8e74308610f8c2ca0");
    expect(fingerprint(tasks)).toBe(fingerprint({ ...tasks, view: "tasks" }));
    expect(fingerprint(rows)).toBe(fingerprint({ ...rows, expandDispatch: false }));
    expect(fingerprint(rows)).not.toBe(fingerprint(tasks));
    for (const change of [{ filter: "urgent" as const }, { q: "상품" }, { expandDispatch: true }, { selectedBatchId: "22222222-2222-4222-8222-222222222222" }]) {
      expect(fingerprint({ ...rows, ...change })).not.toBe(fingerprint(rows));
    }
    const upperId = "ABCDEFAB-CDEF-4ABC-8DEF-ABCDEFABCDEF";
    expect(fingerprint({ ...rows, selectedBatchId: upperId })).toBe(fingerprint({ ...rows, selectedBatchId: upperId.toLowerCase() }));
  });
});
describe("Q01 정렬의 고정 순서", () => {
  it("locale/UTF16와 다른 Unicode scalar 동률을 지킨다", () => { expect(scalarCompare("\u{10000}", "\uE000")).toBeGreaterThan(0); });
  it("긴급·할 일·부분 확인 금액·전액 미상·NFC/ID를 구분한다", () => {
    const fact = (id: string, name: string, amount: number | null, todoCount = 1, urgentCount = 0): ProductFact => ({ id, name, todoCount, urgentCount,
      revision: 1, createdAt: "2026-12-18T00:00:00Z", lastCheckedAt: null, optionCount: 0, channels: [], supplierId: null, scheduleTimes: [],
      workRevenue: { period: kstPeriod("2026-12-18T00:00:00Z"), salesAmount: amount === null ? null : { amount, currency: "KRW" }, supplyCostAmount: null, salesLessSupplyCost: null,
        asOf: "2026-12-18T00:00:00Z", stale: false, unknownAmountCount: 1, missingCostSaleCount: 0, cancelCount: 0, returnCount: 0 } });
    const rows = [fact("a", "가", 100000), fact("b", "나", 80000), fact("c", "모름", null), fact("urgent", "긴급", null, 1, 1), fact("rest", "할 일 없음", 9999999, 0), fact("d", "가", 0), fact("e", "가", 0)];
    expect(orderedProducts(rows, "work_priority").map(p => p.id)).toEqual(["urgent", "a", "b", "d", "e", "c", "rest"]);
  });
});
