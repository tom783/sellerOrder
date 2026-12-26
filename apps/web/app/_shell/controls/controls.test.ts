import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { expect, test } from "vitest";
import { Button } from "./button.tsx";
import { Switch } from "./switch.tsx";

const root = fileURLToPath(new URL("../../", import.meta.url));
const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(name => /\.(css|tsx)$/.test(name) && name !== "tokens.css").map(name => ({ name, text: readFileSync(root + name, "utf8").replace(/\/\*[\s\S]*?\*\//g, "") }));

/** CSS의 색 이름 전부. transparent와 currentColor는 색을 새로 정하지 않아 뺀다. */
const names = "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen";
/** 값 자리의 색 이름. 하이픈으로 이어진 이름(white-space)이나 함수(tan())는 색이 아니다. */
const name = `(?<![\\w-])(?:${names.replaceAll(" ", "|")})(?![\\w(-])`;
/** 직접 적은 색. CSS는 선언의 값에서, TSX는 따옴표로 묶은 CSS 값에서 찾는다. */
const rawColors = (file: string, text: string) => file.endsWith(".css")
  ? [...text.match(/#[0-9a-f]{3,8}\b(?=[^{}]*[;}])|\b(?:rgba?|hsla?|oklch|color-mix)\([^)]*\)|--primitive-[\w-]+/gi) ?? [], ...[...text.matchAll(/:([^:;{}]*)(?=[;}])/g)].flatMap(([, value]) => value!.replace(/"[^"]*"|url\([^)]*\)/g, "").match(new RegExp(name, "gi")) ?? [])]
  : text.match(new RegExp(`["'\`](?:#[0-9a-f]{3,8}|(?:rgba?|hsla?|oklch)\\([^)]*\\)|(?:[\\w.%-]+ )*${name}(?: [\\w.%-]+)*)["'\`]`, "gi")) ?? [];

test("색은 tokens.css의 역할 토큰으로만 쓴다", () => {
  expect(files.length).toBeGreaterThan(50);
  const found = files.flatMap(({ name, text }) => rawColors(name, text).map(color => `${name} ${color}`));
  expect(found).toEqual([]);
});

test("직접 적은 색은 이름으로 적어도 찾고, 색이 아닌 낱말은 찾지 않는다", () => {
  const css = (value: string) => rawColors("a.css", `.a:hover { ${value} }`), tsx = (value: string) => rawColors("a.tsx", value);
  expect([css("color: white;"), css("background: WhiteSmoke"), css("border: 1px solid red;"), css("box-shadow: 0 0 1px black, 0 0 2px var(--x);"), css("color: var(--x, gray);"), css("color: #fff;")]).toEqual([["white"], ["WhiteSmoke"], ["red"], ["black"], ["gray"], ["#fff"]]);
  expect([css("white-space: nowrap;"), css("color: transparent;"), css("border-color: currentColor;"), css("color: var(--color-red);"), css("width: calc(1px * tan(45deg));"), css('content: "red";'), rawColors("a.css", ".red > .tan:hover { margin: 0; }")].flat()).toEqual([]);
  expect([tsx('style={{ color: "white" }}'), tsx('fill="whitesmoke"'), tsx('border: "1px solid red"')]).toEqual([['"white"'], ['"whitesmoke"'], ['"1px solid red"']]);
  expect([tsx('className="white-space"'), tsx('fill="currentColor"'), tsx("<p>red</p>")].flat()).toEqual([]);
});

test("못 누름은 blocked로만 준다. aria-disabled를 직접 주면 타입 검사가 막는다", () => {
  // 막지 않게 되면 아래의 @ts-expect-error가 쓰이지 않아 pnpm typecheck가 실패한다.
  // @ts-expect-error aria-disabled는 줄 수 없다.
  createElement(Button, { "aria-disabled": true });
  // @ts-expect-error 글로 적어도 같다.
  createElement(Button, { "aria-disabled": "true" });
  // @ts-expect-error 스위치도 같다.
  createElement(Switch, { checked: true, onChange: () => {}, "aria-disabled": true });
  expect(createElement(Button, { blocked: true }).props).toEqual({ blocked: true });
});

test("버튼·줄·입력 칸·스위치의 가리킴·누름·못 누름 색은 controls.css에만 있다", () => {
  const own = files.filter(({ name }) => name.endsWith(".css") && !name.endsWith("controls/controls.css")).flatMap(({ name, text }) => [...text.matchAll(/var\((--(?:color-(?:action|bg-row)|border-color)-[\w-]*(?:hover|pressed|disabled)[\w-]*)\)/g)].map(match => `${name} ${match[1]}`));
  // 메뉴는 이 판에 들지 않는다. 줄 전체가 링크인 표와, 한 테두리로 보이는 검색 칸의 버튼 쪽만 따로 적는다.
  expect([...new Set(own)].sort()).toEqual(["_shell/home/product-sales.css --color-bg-row-hover", "_shell/home/product-sales.css --color-bg-row-pressed", "_shell/sub-menu.css --color-bg-row-hover", "_shell/sub-menu.css --color-bg-row-pressed", "_shell/work-shell.css --color-bg-row-hover", "_shell/work-shell.css --color-bg-row-pressed", "globals.css --border-color-field-hover"]);
});
