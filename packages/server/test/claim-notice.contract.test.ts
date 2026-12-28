import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { resumeNotice, type NoticeFacts } from "../src/manual-delivery.ts";

// 서버가 만든 글을 계약의 글과 견준다.
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const api = parse(read("docs/contracts/openapi.yaml"));
const guide = read("docs/contracts/API.md"), rules = guide.slice(guide.indexOf("- **세 문구의 이름과 문장.**"), guide.indexOf("- **문구를 주는 때와"));
const description = api.paths["/claims/{claimId}/manual-message"].get.description as string;
const template = (api["x-claim-followup-contract"].tasks as { kind: string; message?: { template: string } }[]).find(task => task.kind === "shipment_resume_notice")!.message!.template;
const facts: NoticeFacts = { businessName: "귤상점", orderNumber: "A-1", quantity: 2, productName: "감귤", optionName: "5kg", marketplaceProductName: "판매처 감귤", supplierItemName: null, quantityMultiplier: null };
const fill = (text: string) => text.replace("{상점명}", "귤상점").replace("{주문번호}", "A-1").replace("{상품}", "감귤").replace("{판매 옵션}", "5kg").replace("{n}", "2").replace("{공급처 품목명}", "귤 x 2");

describe("공급처에 전할 글의 계약", () => {
  it("다시 보내 달라는 글이 계약의 글과 글자까지 같다", () => {
    expect(resumeNotice(facts)).toBe(fill(template));
  });
  it("openapi와 API.md가 같은 규칙 일곱을 적는다", () => {
    const lines = rules.split("\n").filter(line => line.startsWith("  - ")).map(line => line.slice(4));
    expect(lines).toHaveLength(7);
    lines.forEach((line, index) => expect(description).toContain(`${"①②③④⑤⑥⑦"[index]} ${line}`));
  });
});
