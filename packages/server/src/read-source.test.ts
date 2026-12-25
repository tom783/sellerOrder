import { expect, it } from "vitest";
import { sellingSources, sellsOn } from "./read-source.ts";

const source = (id: string, label = id) => ({ id, label });
const names = (value: ReturnType<typeof sellingSources>) => value?.map(channel => channel.name) ?? null;

it("판매중지나 삭제가 확인된 판매 줄만 파는 곳에서 뺀다", () => {
  expect(sellsOn({ sales_source_id: "a", missing_since: null, sale_status_raw: null })).toBe(true);
  expect(sellsOn({ sales_source_id: "a", missing_since: null, sale_status_raw: "뜻을 모르는 값" })).toBe(true);
  expect(sellsOn({ sales_source_id: "a", missing_since: new Date(), sale_status_raw: null })).toBe(false);
});
it("연결이 있으면 못 읽은 판매처도 보이고, 하나도 없을 때만 모름과 없음을 가른다 (R441)", () => {
  const sources = [source("a", "나"), source("b", "가"), source("c", "다")];
  expect(names(sellingSources(["a"], sources, new Set(["a", "b", "c"])))).toEqual(["나"]);
  // 못 읽은 판매처(b)에도 연결이 있으면 "나만"이라고 하지 않는다.
  expect(names(sellingSources(["a", "b", "a"], sources, new Set(["a"])))).toEqual(["가", "나"]);
  // 연결이 없는 못 읽은 판매처(c)는 다른 값을 가리지 않는다.
  expect(names(sellingSources(["a"], sources, new Set(["a", "b"])))).toEqual(["나"]);
  expect(sellingSources([], sources, new Set(["a", "b"]))).toBeNull();
  expect(sellingSources([], sources, new Set(["a", "b", "c"]))).toEqual([]);
  expect(sellingSources([], [], new Set())).toEqual([]);
});
it("계약이 담지 못하는 이름이나 수는 일부만 주지 않고 모름이다", () => {
  expect(sellingSources(["a", "b"], [source("a"), source("b", "긴".repeat(81))], new Set(["a", "b"]))).toBeNull();
  const many = Array.from({ length: 101 }, (_, n) => source(String(n)));
  expect(sellingSources(many.map(value => value.id), many, new Set())).toBeNull();
  expect(sellingSources(many.slice(1).map(value => value.id), many, new Set())).toHaveLength(100);
});
