import { describe, expect, it } from "vitest";
import { readFingerprint, readQuery } from "../src/read-request.ts";
import { schemaErrors } from "./fixtures/openapi-schema.ts";

const productId = "abcdefab-cdef-4abc-8def-abcdefabcdef";
const otherProduct = "fedcbafe-dcba-4fed-8cba-fedcbafedcba";
const snapshot = "11111111-1111-4111-8111-111111111111";
const read = (query: string) => readQuery(new Request(`https://seller.invalid/v1/home/tasks?${query}`), "listHomeTasks");

describe("T277-380 상품의 홈 할 일 계약", () => {
  it.each([
    `homeSnapshot=${snapshot}&productId=`,
    `homeSnapshot=${snapshot}&productId=invalid`,
    `homeSnapshot=${snapshot}&productId=${productId}&productId=${productId}`,
    `productId=${productId}`,
    `cursor=${snapshot}&productId=${productId}`,
    `homeSnapshot=${snapshot}&productId=${productId}&scope=unrelated`,
    `homeSnapshot=${snapshot}&productId=${productId}&view=rows`,
  ])("잘못된 상품 조건을 BAD_REQUEST로 거부한다 (%s)", query => {
    expect(() => read(query)).toThrow("BAD_REQUEST");
  });

  it("정규화한 상품만 커서에 결합하고 페이지 크기와 기본값 표기는 허용한다", () => {
    const query = read(`homeSnapshot=${snapshot}&productId=${productId.toUpperCase()}`);
    expect(query).toMatchObject({ snapshot, productId, scope: "all", view: "tasks", filter: "all", limit: 50 });
    const fingerprint = (input: typeof query) => readFingerprint(input, Buffer.alloc(32, 1), snapshot, null, null);
    const scope = `homeSnapshot=${snapshot}&view=tasks&scope=all&limit=100`;
    expect(fingerprint(query)).toEqual(fingerprint(read(`${scope}&productId=${productId}`)));
    expect(fingerprint(query)).not.toEqual(fingerprint(read(`${scope}&productId=${otherProduct}`)));
    expect(fingerprint(query)).not.toEqual(fingerprint(read(scope)));
  });

  it("상품의 확인된 빈 결과와 부분 확인을 구분하고 상품 조건은 전체 scope에만 적용한다", () => {
    const asOf = "2026-12-30T09:00:00.000Z";
    const known = { state: "known", value: 0, asOf, stale: false };
    const unknown = { state: "uncollected", value: null, asOf: null, stale: true };
    const page = { items: [], nextCursor: null, hasMore: false, asOf, snapshot, productId, filter: "all", scope: "all", category: null, coverage: "complete", total: known };
    expect(schemaErrors("HomeTaskPage", page)).toEqual([]);
    expect(schemaErrors("HomeTaskPage", { ...page, coverage: "partial", total: unknown })).toEqual([]);
    expect(schemaErrors("HomeTaskPage", { ...page, coverage: "partial" })).not.toEqual([]);
    expect(schemaErrors("HomeTaskPage", { ...page, scope: "unrelated" })).not.toEqual([]);
  });
});
