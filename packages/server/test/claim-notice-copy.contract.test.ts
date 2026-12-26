import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { collectionNotice, resumeNotice, stopNotice, type NoticeFacts } from "../src/manual-delivery.ts";

// 글의 원본인 COPY.md를 그대로 읽어 견준다. 옮겨 적은 사본과 비교하지 않는다.
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const rows = read("docs/COPY.md").split("\n").map(line => line.split("|").map(cell => cell.trim()));
function copy(name: string, contains: string): { template: string; rules: string } {
  const found = rows.filter(row => row[1] === name && row[3]?.startsWith("{상점명}입니다.") && row[3].includes(contains));
  expect(found, `${name} ${contains}`).toHaveLength(1);
  const [template, ...rules] = found[0]![3]!.split(" · ");
  return { template: template!, rules: rules.join(" · ") };
}
const pick = (text: string, pattern: RegExp) => { const found = pattern.exec(text); expect(found, String(pattern)).not.toBeNull(); return found!.slice(1) as string[]; };
const swap = (text: string, from: string, to: string) => { expect(text.split(from), from).toHaveLength(2); return text.replace(from, to); };

const stop = copy("위의 보낼 문구", "취소 요청이 왔습니다"), collect = copy("위의 보낼 문구", "반품 요청이 왔습니다"), resume = copy("위의 복사할 문구", "취소가 없어졌습니다");
const [asked, ended] = pick(stop.rules, /“([^”]+)” 대신: (.+?)\(/) as [string, string];
const [itemSentence] = pick(stop.rules, /공급처 품목명이 있고 위의 이름과 다르면 첫 “주문 \{주문번호\}” 문장 뒤에: (.+?입니다\.)/) as [string];
const [quantity] = pick(stop.rules, /(?:^| · )\{n\}개는 (.+?) · /) as [string];
const [greeting] = pick(stop.rules, /사업자명을 아직 넣지 않았으면 첫 문장 “([^”]+)”를 뺌/) as [string];
// 옵션을 적지 않는 두 경우와, 이 규칙이 세 문구에 모두 걸린다는 글.
for (const rule of ["세 문구(취소 요청, 회수 안내, 다시 보내 달라고 알리기)에 모두: {상품}과 {판매 옵션}은 판매자가 정한 지금 이름, 상품이 연결되지 않은 주문이면 판매처의 상품명만", "판매 옵션이 상품명과 같은 말이면 적지 않음"]) expect(stop.rules).toContain(rule);
for (const other of [collect, resume]) expect(other.rules).toContain("이름을 쓰는 법은 취소 요청의 보낼 문구와 같음");
// 사유와 회수 송장은 저장할 자리가 없어(KG-06) 언제나 모른다.
expect(collect.rules).toContain("사유나 회수 송장을 모르면 그 문장은 뺌");
const returned = swap(swap(collect.template, "사유는 {사유}입니다. ", ""), "회수 송장은 {택배사} {송장번호}입니다. ", "");

const base: NoticeFacts = { businessName: "귤상점", orderNumber: "A-1", quantity: 2, productName: "감귤", optionName: "5kg", marketplaceProductName: "판매처 감귤", supplierItemName: null, quantityMultiplier: null };
function expected(template: string, facts: NoticeFacts, { option = true, item = false } = {}): string {
  let text = template;
  if (item) text = text.replace(/(주문 \{주문번호\}.+?\. )/, `$1${itemSentence} `);
  if (facts.businessName === null) text = swap(text, `${greeting} `, "");
  if (!option) text = swap(text, "{판매 옵션} ", "");
  return text.replace("{상점명}", facts.businessName ?? "").replace("{주문번호}", facts.orderNumber).replace("{상품}", facts.productName ?? facts.marketplaceProductName).replace("{판매 옵션}", facts.optionName ?? "").replace("{n}", String(facts.quantity * (facts.quantityMultiplier ?? 1))).replace("{공급처 품목명}", facts.supplierItemName ?? "");
}

describe("공급처에 전할 글과 COPY.md", () => {
  it.each<[string, Partial<NoticeFacts>, { option?: boolean; item?: boolean }]>([
    ["그대로", {}, {}],
    ["배수 2", { quantityMultiplier: 2 }, {}],
    ["상품 연결 없이 배수 없음", { productName: null, optionName: null, quantity: 3 }, { option: false }],
    ["상점명 없음", { businessName: null }, {}],
    ["옵션이 상품명과 같은 말", { optionName: "감귤" }, { option: false }],
    ["상품 연결 없음", { productName: null, optionName: null }, { option: false }],
    ["품목명이 다름", { supplierItemName: "귤 x 2" }, { item: true }],
    ["품목명이 같음", { supplierItemName: "감귤 5kg" }, {}],
    ["상점명 없이 품목명이 다름", { businessName: null, supplierItemName: "귤 x 2" }, { item: true }],
  ])("%s", (_name, change, how) => {
    const facts = { ...base, ...change };
    expect(stopNotice(facts, false)).toBe(expected(stop.template, facts, how));
    expect(stopNotice(facts, true)).toBe(expected(swap(stop.template, asked, ended), facts, how));
    expect(collectionNotice(facts, "return")).toBe(expected(returned, facts, how));
    expect(collectionNotice(facts, "exchange")).toBe(expected(swap(returned, "반품", "교환"), facts, how));
    expect(resumeNotice(facts)).toBe(expected(resume.template, facts, how));
  });
  it("계약의 글이 COPY와 글자까지 같다", () => {
    const api = parse(read("docs/contracts/openapi.yaml"));
    const task = (api["x-claim-followup-contract"].tasks as { kind: string; message?: { template: string } }[]).find(row => row.kind === "shipment_resume_notice")!;
    expect(task.message!.template).toBe(resume.template);
    expect(read("docs/contracts/API.md")).toContain(`"${resume.template}"`);
    for (const text of [api.paths["/claims/{claimId}/manual-message"].get.description as string, read("docs/contracts/API.md")]) for (const part of [asked, ended, itemSentence, greeting]) expect(text).toContain(`"${part}"`);
    expect(quantity).toBe("내 판매 옵션 수량(판매처 주문 수량 × 상품 연결의 수량 배수), 연결되지 않은 주문이면 판매처 주문 수량");
    for (const text of [api.paths["/claims/{claimId}/manual-message"].get.description as string, read("docs/contracts/API.md")]) expect(text).toContain(`{n}개는 ${quantity}이다`);
  });
});
