import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(name => /\.(css|tsx)$/.test(name) && name !== "tokens.css").map(name => ({ name, text: readFileSync(root + name, "utf8").replace(/\/\*[\s\S]*?\*\//g, "") }));

test("색은 tokens.css의 역할 토큰으로만 쓴다", () => {
  expect(files.length).toBeGreaterThan(50);
  const found = files.flatMap(({ name, text }) => (name.endsWith(".css") ? text.match(/#[0-9a-f]{3,8}\b(?=[^{}]*[;}])|\b(?:rgba?|hsla?|oklch|color-mix)\([^)]*\)|--primitive-[\w-]+/gi) ?? [] : text.match(/["'`](?:#[0-9a-f]{3,8}|(?:rgba?|hsla?|oklch)\([^)]*\))["'`]/gi) ?? []).map(color => `${name} ${color}`));
  expect(found).toEqual([]);
});

test("버튼·줄·입력 칸·스위치의 가리킴·누름·못 누름 색은 controls.css에만 있다", () => {
  const own = files.filter(({ name }) => name.endsWith(".css") && !name.endsWith("controls/controls.css")).flatMap(({ name, text }) => [...text.matchAll(/var\((--(?:color-(?:action|bg-row)|border-color)-[\w-]*(?:hover|pressed|disabled)[\w-]*)\)/g)].map(match => `${name} ${match[1]}`));
  // 메뉴는 이 판에 들지 않는다. 줄 전체가 링크인 표와, 한 테두리로 보이는 검색 칸의 버튼 쪽만 따로 적는다.
  expect([...new Set(own)].sort()).toEqual(["_shell/home/product-sales.css --color-bg-row-hover", "_shell/home/product-sales.css --color-bg-row-pressed", "_shell/sub-menu.css --color-bg-row-hover", "_shell/sub-menu.css --color-bg-row-pressed", "_shell/work-shell.css --color-bg-row-hover", "_shell/work-shell.css --color-bg-row-pressed", "globals.css --border-color-field-hover"]);
});
