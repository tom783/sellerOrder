import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { countsRemaining, currentSources, documented, onSaleSql, preparationSql, readyProductsSql, remainingSql } from "../src/home-catalog-sql.ts";

// DB.md만 바뀐 PR에서도 도는 계약 시험이다.
it("판매 중, 발주 준비, 상품으로 모으기, 나머지 N의 식은 DB.md의 글자 그대로다", () => {
  const guide = readFileSync(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
  for (const [label, text] of [["on-sale", onSaleSql], ["preparation", preparationSql], ["ready-products", readyProductsSql], ["remaining", remainingSql]] as const) {
    const parts = guide.split(`<!-- sql:${label} -->\n\`\`\`sql\n`);
    expect(parts, label).toHaveLength(2); expect(text, label).toBe(parts[1]!.split("\n```")[0]);
  }
  expect(() => documented(remainingSql, { seller: "s" })).toThrow("snapshot");
});
it("나머지 N은 재고 네 종류와 발주 준비 안 됨을 둘 다 만들 때만 연다", () => {
  expect(countsRemaining(currentSources)).toBe(false);
  for (const [inventory, orderPreparation, open] of [[true, false, false], [false, true, false], [false, false, false], [true, true, true]] as const) expect(countsRemaining({ inventory, orderPreparation })).toBe(open);
});
