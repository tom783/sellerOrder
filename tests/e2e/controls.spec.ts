import { expect, test, type Locator, type Page } from "@playwright/test";
import { mount } from "./controls-mount.ts";
import { dispatchApi } from "./dispatch-fixture.ts";
import { quietApi } from "./empty-states-data.ts";
import { fixtureProductId, fixtureApi } from "./fixtures.ts";
import { lowStock, shipping, soldOut } from "./task-detail-data.ts";
import { kindApi, noResponse } from "./task-kind-data.ts";
import { listApi } from "./task-list-data.ts";
import { mountServer } from "./vite-mount.ts";

/** 상태 판(1229:50384)의 값. 색은 토큰 이름으로만 적는다. rest가 없으면 면이 투명하다. */
type Look = { rest?: string; hover: string; pressed: string; offset: number };
const looks = {
  primary: { rest: "--color-action-primary-bg", hover: "--color-action-primary-bg-hover", pressed: "--color-action-primary-bg-pressed", offset: 2 },
  outline: { rest: "--color-action-outline-bg", hover: "--color-action-outline-bg-hover", pressed: "--color-action-outline-bg-pressed", offset: 2 },
  text: { hover: "--color-action-quiet-bg-hover", pressed: "--color-action-quiet-bg-pressed", offset: 2 },
  row: { hover: "--color-bg-row-hover", pressed: "--color-bg-row-pressed", offset: -2 },
  line: { hover: "--color-bg-row-hover", pressed: "--color-bg-row-pressed", offset: 2 },
  on: { rest: "--color-action-primary-bg", hover: "--color-action-primary-bg-hover", pressed: "--color-action-primary-bg-pressed", offset: 2 },
  off: { rest: "--color-action-switch-off-bg", hover: "--color-action-switch-off-bg-hover", pressed: "--color-action-switch-off-bg-pressed", offset: 2 },
} satisfies Record<string, Look>;
const token = (page: Page, name?: string) => name ? page.evaluate(role => { const probe = document.body.appendChild(document.createElement("i")); probe.style.color = `var(${role})`; const value = getComputedStyle(probe).color; probe.remove(); return value; }, name) : "rgba(0, 0, 0, 0)";
const css = (target: Locator, name: string) => target.evaluate((element, property) => getComputedStyle(element).getPropertyValue(property), name);
const face = (target: Locator) => css(target, "background-color");
const awayFromAll = (page: Page) => page.mouse.move(0, 0);

/** 마우스로 가리키고 누르고, 키보드로 초점을 옮겨 네 모습을 본다. 누른 채 밖에서 떼어 화면은 넘어가지 않는다. */
async function checkLook(page: Page, target: Locator, look: Look, name: string, rest = look.rest) {
  await target.scrollIntoViewIfNeeded();
  await awayFromAll(page);
  const before = (await target.boundingBox())!, restFace = await token(page, rest);
  expect(await face(target), `${name} 기본`).toBe(restFace);
  await target.hover();
  expect(await face(target), `${name} 가리킴`).toBe(await token(page, look.hover));
  expect(await css(target, "text-decoration-line"), `${name} 가리킴`).toBe("none");
  await page.mouse.down();
  expect(await face(target), `${name} 누름`).toBe(await token(page, look.pressed));
  expect((await target.boundingBox())!, `${name} 자리`).toEqual(before);
  await awayFromAll(page); await page.mouse.up();
  await checkFocus(page, target, look.offset, name);
  expect(await face(target), `${name} 초점`).toBe(restFace);
}
async function checkFocus(page: Page, target: Locator, offset: number, name: string) {
  // 키보드로 옮긴 초점만 선을 보인다. 바로 앞에서 Tab을 눌러 들어온다.
  await target.focus(); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
  await expect(target, name).toBeFocused();
  expect([await css(target, "outline-style"), await css(target, "outline-width"), await css(target, "outline-offset"), await css(target, "outline-color")], `${name} 초점`).toEqual(["solid", "2px", `${offset}px`, await token(page, "--color-border-focus")]);
}

test.describe("부품", () => {
  let web: Awaited<ReturnType<typeof mountServer>>;
  test.beforeAll(async () => { web = await mountServer("controls", mount); });
  test.afterAll(() => web.close());
  const open = async (page: Page) => { await page.setViewportSize({ width: 1024, height: 1600 }); await page.goto(web.url); await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready); await expect(page.locator("#primary")).toBeVisible(); };
  const pressed = (page: Page) => page.evaluate(() => (window as unknown as { pressed: string[] }).pressed);

  test("버튼·글자 버튼·줄·스위치는 가리킴·누름·초점이 상태 판의 토큰이고 자리가 움직이지 않는다", async ({ page }) => {
    await open(page);
    for (const kind of ["primary", "outline", "text", "row", "line"] as const) await checkLook(page, page.locator(`#${kind}`), looks[kind], kind);
    await checkLook(page, page.locator("#link"), looks.primary, "링크로 된 주 버튼");
    await checkLook(page, page.locator("#switch-on"), looks.on, "켜진 스위치");
    await checkLook(page, page.locator("#switch-off"), looks.off, "꺼진 스위치");
  });

  test("못 누르는 것은 가리키거나 눌러도 그대로이고 눌리지 않는다", async ({ page }) => {
    await open(page);
    const gray = [await token(page, "--color-action-disabled-bg"), await token(page, "--color-action-disabled-fg"), await token(page)];
    const quiet = [await token(page), await token(page, "--color-text-tertiary")];
    const seen = async (target: Locator, border: boolean) => [await face(target), await css(target, "color"), ...border ? [await css(target, "border-top-color")] : []];
    for (const how of ["blocked", "disabled"]) for (const [kind, expected] of [["primary", gray], ["outline", gray], ["text", quiet]] as const) {
      const target = page.locator(`#${kind}-${how}`); await target.scrollIntoViewIfNeeded();
      const box = (await target.boundingBox())!;
      const look = () => seen(target, expected === gray);
      expect(await look(), `${kind} ${how}`).toEqual(expected);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      expect(await look(), `${kind} ${how} 가리킴`).toEqual(expected);
      await page.mouse.down();
      expect(await look(), `${kind} ${how} 누름`).toEqual(expected);
      await page.mouse.up();
    }
    // 저장하는 동안의 스위치는 모습을 그대로 두고 바뀌지 않는다.
    for (const [name, look] of [["switch-on-blocked", looks.on], ["switch-off-blocked", looks.off]] as const) {
      const target = page.locator(`#${name}`), checked = await target.getAttribute("aria-checked");
      await target.hover({ force: true }); expect(await face(target), name).toBe(await token(page, look.rest));
      await page.mouse.down(); expect(await face(target), name).toBe(await token(page, look.rest)); await page.mouse.up();
      await expect(target).toHaveAttribute("aria-checked", checked!);
    }
    // 고른 줄도 가리키거나 눌러서 바뀌지 않는다.
    const current = page.locator("#current"), rest = await face(current);
    await current.hover(); expect(await face(current)).toBe(rest);
    await page.mouse.down(); expect(await face(current)).toBe(rest); await awayFromAll(page); await page.mouse.up();
    expect(await pressed(page)).toEqual([]);
  });

  test("누른 뒤 못 누르게 된 버튼에도 키보드 초점과 초점 선이 남고, 다시 눌러도 눌리지 않는다", async ({ page }) => {
    await open(page);
    const target = page.locator("#blocking");
    await checkFocus(page, target, 2, "저장");
    await page.keyboard.press("Enter");
    await expect(target).toHaveAttribute("aria-disabled", "true");
    await expect(target).toBeFocused();
    expect([await css(target, "outline-style"), await face(target)]).toEqual(["solid", await token(page, "--color-action-disabled-bg")]);
    await page.keyboard.press("Enter"); await page.keyboard.press("Space"); await target.click({ force: true });
    expect(await pressed(page)).toEqual(["blocking"]);
  });

  test("스위치는 44×28에 손잡이 20이고, 누르는 자리는 44이며 마우스와 키보드로 켜고 끈다", async ({ page }) => {
    await open(page);
    const target = page.getByRole("switch", { name: "switch-on", exact: true });
    const knob = () => target.evaluate(element => { const { width, height, left, top } = getComputedStyle(element, "::after"); return [width, height, left, top]; });
    const box = (await target.boundingBox())!;
    expect([box.width, box.height, await knob()]).toEqual([44, 28, ["20px", "20px", "20px", "4px"]]);
    await page.mouse.click(box.x + 22, box.y - 7); await expect(target).not.toBeChecked();
    expect(await knob()).toEqual(["20px", "20px", "4px", "4px"]);
    await page.mouse.click(box.x + 22, box.y + box.height + 7); await expect(target).toBeChecked();
    await page.keyboard.press("Space"); await expect(target).not.toBeChecked();
    await page.keyboard.press("Enter"); await expect(target).toBeChecked();
    await page.mouse.click(box.x + 22, box.y - 10); await expect(target).toBeChecked();
  });

  test("입력 칸과 눌러서 여는 칸은 면을 두고 테두리만 바뀌며, 글을 넣는 동안은 초점의 모양이고 잘못 적은 칸의 테두리는 남는다", async ({ page }) => {
    await open(page);
    const surface = await token(page, "--color-bg-surface"), border = (target: Locator) => css(target, "border-top-color");
    const text = page.getByLabel("우편번호"), carrier = page.getByLabel("택배사"), wrong = page.getByLabel("송장번호");
    for (const target of [text, carrier]) {
      await awayFromAll(page);
      expect([await face(target), await border(target)]).toEqual([surface, await token(page, "--border-color-field")]);
      await target.hover(); expect([await face(target), await border(target)]).toEqual([surface, await token(page, "--border-color-field-hover")]);
    }
    await text.hover(); await page.mouse.down(); expect([await face(text), await border(text)]).toEqual([surface, await token(page, "--border-color-field-hover")]); await page.mouse.up();
    await expect(text).toBeFocused();
    expect([await border(text), await css(text, "outline-style"), await css(text, "outline-color")]).toEqual([await token(page, "--border-color-field"), "solid", await token(page, "--color-border-focus")]);
    await checkFocus(page, carrier, 2, "택배사");
    const urgent = await border(wrong);
    expect(urgent).not.toBe(await token(page, "--border-color-field"));
    await wrong.hover(); expect(await border(wrong)).toBe(urgent); await page.mouse.down(); expect(await border(wrong)).toBe(urgent); await page.mouse.up();
  });

  test("글자 버튼의 면은 글 양옆으로 8, 상세의 줄은 12 넓고 글의 자리는 그대로다", async ({ page }) => {
    await open(page);
    for (const [kind, bleed] of [["text", 8], ["line", 12], ["row", 0]] as const) expect(await page.locator(`#${kind}`).evaluate(element => { const box = element.getBoundingClientRect(), parent = element.parentElement!.getBoundingClientRect(); return parent.left + 24 - box.left; }), kind).toBe(bleed);
    expect(await css(page.locator("#text"), "padding-left")).toBe("8px");
    expect(await css(page.locator("#line"), "padding-left")).toBe("12px");
  });
});

/** 화면에서 실제로 누르는 것. 화면의 CSS가 부품의 모습을 덮지 않는지 본다. rest는 줄무늬처럼 자리가 정한 바탕이다. */
type Spot = { name: string; kind: keyof typeof looks; find: (page: Page) => Locator; rest?: string };
type Screen = { name: string; open: (page: Page) => Promise<unknown>; spots: Spot[] };
const screens: Screen[] = [
  { name: "할 일 목록", open: async page => { await listApi(page); await page.goto("/"); }, spots: [
    { name: "할 일 줄(줄무늬)", kind: "row", find: page => page.locator(".task-group li:nth-child(odd) > .task-row:not([aria-current])").first(), rest: "--color-bg-canvas" },
    { name: "할 일 줄", kind: "row", find: page => page.locator(".task-group li:nth-child(even) > .task-row:not([aria-current])").first() },
    { name: "상품과 무관한 할 일", kind: "row", find: page => page.locator(".task-unrelated"), rest: "--color-bg-canvas" },
    { name: "검색", kind: "outline", find: page => page.getByRole("button", { name: "검색", exact: true }) },
  ] },
  { name: "좁은 상품별 판매 현황", open: async page => { await page.setViewportSize({ width: 480, height: 900 }); await quietApi(page); await page.goto("/"); }, spots: [
    { name: "판매 현황의 상품(줄무늬)", kind: "row", find: page => page.locator(".home-sales li:nth-child(odd) > a").first(), rest: "--color-bg-canvas" },
    { name: "판매 현황의 상품", kind: "row", find: page => page.locator(".home-sales li:nth-child(even) > a").first() },
    { name: "나머지 상품 보기", kind: "row", find: page => page.locator(".sales-more") },
  ] },
  { name: "발주 요약", open: async page => { await dispatchApi(page); await page.goto("/?homeFilter=today_dispatch"); }, spots: [
    { name: "공급처 이름 줄", kind: "line", find: page => page.locator(".dispatch-sheet h4 > button").nth(1) },
    { name: "펼치기", kind: "text", find: page => page.getByRole("button", { name: /펼치기$/ }) },
    { name: "발주 상품 줄", kind: "row", find: page => page.locator(".dispatch-row").nth(1) },
  ] },
  { name: "고른 상품의 발주", open: async page => { await dispatchApi(page); await page.goto(`/?homeFilter=today_dispatch&product=${fixtureProductId(1)}`); }, spots: [
    { name: "발주 요약 보기", kind: "text", find: page => page.getByRole("link", { name: "발주 요약 보기" }) },
  ] },
  { name: "할 일 상세", open: async page => { await kindApi(page, { tasks: [soldOut, shipping, lowStock] }); await page.goto(`/?product=${fixtureProductId(1)}`); }, spots: [
    { name: "접힌 할 일", kind: "line", find: page => page.locator(".work-area h2 > button[aria-expanded=false]").first() },
  ] },
  { name: "한 칸으로 쌓은 할 일 상세", open: async page => { await page.setViewportSize({ width: 900, height: 900 }); await kindApi(page, { tasks: [soldOut, shipping] }); await page.goto(`/?product=${fixtureProductId(1)}`); }, spots: [
    { name: "선택 풀기", kind: "text", find: page => page.getByRole("link", { name: "선택 풀기" }) },
  ] },
  { name: "발주 확인이 없는 할 일", open: async page => { await kindApi(page, { tasks: [{ ...noResponse, products: Array.from({ length: 7 }, (_, index) => ({ ...noResponse.products[0]!, productId: fixtureProductId(index + 1), salesOptionId: `option-${index}` })) }] }); await page.goto(`/?product=${fixtureProductId(1)}`); }, spots: [
    { name: "나머지 상품 보기", kind: "line", find: page => page.getByRole("button", { name: /^나머지 상품/ }) },
  ] },
  { name: "읽지 못한 할 일", open: async page => { await kindApi(page, { tasks: [lowStock], inventory: null }); await page.goto(`/?product=${fixtureProductId(1)}`); }, spots: [
    { name: "값만 다시 확인하기", kind: "text", find: page => page.locator(".work-area").getByRole("button", { name: /다시 확인하기/ }) },
  ] },
  { name: "다 확인하지 못한 할 일", open: async page => { await kindApi(page, { tasks: [lowStock], coverage: "partial" }); await page.goto(`/?product=${fixtureProductId(1)}`); }, spots: [
    { name: "다시 확인하기", kind: "primary", find: page => page.locator(".work-area .task-recheck button") },
  ] },
  { name: "좁은 상품 상세", open: async page => { await page.setViewportSize({ width: 390, height: 844 }); await fixtureApi(page); await page.goto(`/products/${fixtureProductId(1)}`); }, spots: [
    { name: "‹ 상품", kind: "text", find: page => page.getByRole("link", { name: "상품", exact: true }).and(page.locator(".product-back")) },
  ] },
  { name: "상품 화면", open: async page => { await fixtureApi(page); await page.goto("/products"); }, spots: [
    { name: "상품 줄", kind: "row", find: page => page.locator(".product-index-row:not([aria-current])").nth(1) },
  ] },
];
for (const { name, open, spots } of screens) test(`${name}에서 누르는 것이 상태 판의 모습이다`, async ({ page }) => {
  await open(page);
  for (const spot of spots) {
    const target = spot.find(page);
    await expect(target, spot.name).toBeVisible();
    await page.evaluate(() => Promise.allSettled(document.getAnimations().map(item => item.finished)));
    await checkLook(page, target, looks[spot.kind], spot.name, spot.rest ?? (looks[spot.kind] as Look).rest);
  }
  if (!spots.some(({ kind }) => kind === "text")) return;
  // 폭이 바뀌어도 글자 버튼의 면은 글 양옆으로 8만 넓고 담은 칸을 넘지 않는다.
  let seen = 0;
  for (const width of [1440, 1024, 768, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 900 });
    // 폭이 바뀌면 버튼을 새로 그리는 자리가 있어, 찾기와 재기를 한 번에 한다.
    const read = () => page.evaluate(() => [...document.querySelectorAll(".control-text")].filter(item => item.checkVisibility()).map(item => {
      const range = document.createRange(); range.selectNodeContents(item);
      const box = item.getBoundingClientRect(), text = range.getBoundingClientRect(), card = item.closest(".work-surface, .work-main")!.getBoundingClientRect();
      return { name: item.textContent, left: Math.round(text.left - box.left), right: Math.round(box.right - text.right), inside: box.left >= card.left && box.right <= card.right };
    }));
    await expect.poll(async () => (await read()).filter(({ left, right, inside }) => left !== 8 || right !== 8 || !inside), { message: `${width}` }).toEqual([]);
    seen += (await read()).length;
  }
  expect(seen).toBeGreaterThan(0);
});

test("상품별 판매 현황의 표는 줄 어디를 가리키거나 눌러도 그 줄 전체가 바뀌고 초점 선이 줄을 두른다", async ({ page }) => {
  await quietApi(page); await page.goto("/");
  const rows = page.locator(".home-sales tbody tr");
  await expect(rows.first()).toBeVisible();
  for (const [index, rest] of [[0, "--color-bg-canvas"], [1, undefined]] as const) {
    const cells = () => rows.nth(index).locator("> *").evaluateAll(items => [...new Set(items.map(item => getComputedStyle(item).backgroundColor))]), before = await token(page, rest);
    await awayFromAll(page); expect(await cells()).toEqual([before]);
    const box = (await rows.nth(index).locator("td").nth(1).boundingBox())!; await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); expect(await cells()).toEqual([await token(page, looks.row.hover)]);
    await page.mouse.down(); expect(await cells()).toEqual([await token(page, looks.row.pressed)]);
    await awayFromAll(page); await page.mouse.up(); expect(await cells()).toEqual([before]);
  }
  const link = rows.nth(1).getByRole("link");
  await link.focus(); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); await expect(link).toBeFocused();
  expect(await link.evaluate(element => { const { outlineStyle, outlineWidth, outlineOffset, outlineColor } = getComputedStyle(element, "::after"); return [outlineStyle, outlineWidth, outlineOffset, outlineColor]; })).toEqual(["solid", "2px", "-2px", await token(page, "--color-border-focus")]);
});

test("홈의 검색 칸은 가리키면 붙어 있는 검색 버튼까지 한 테두리로 짙어진다", async ({ page }) => {
  await listApi(page); await page.goto("/");
  const input = page.getByRole("searchbox"), button = page.getByRole("button", { name: "검색", exact: true });
  const borders = async () => [await css(input, "border-top-color"), await css(button, "border-top-color")];
  const rest = await token(page, "--border-color-field"), hover = await token(page, "--border-color-field-hover");
  await expect(input).toBeVisible();
  expect(await borders()).toEqual([rest, rest]);
  await input.hover(); expect(await borders()).toEqual([hover, hover]);
  await input.click(); expect(await borders()).toEqual([rest, rest]);
  expect(await css(input, "outline-style")).toBe("solid");
});

test("검색 칸의 초점 선은 붙어 있는 검색 버튼 위로 온다", async ({ page, context }) => {
  await listApi(page); await page.goto("/");
  const input = page.getByRole("searchbox");
  await expect(input).toBeVisible(); await input.click();
  // 선은 칸 밖 2에서 두께 2로 그려져 오른쪽 변이 버튼 위에 온다. 가려졌는지는 그려진 색으로만 알 수 있다.
  const box = (await input.boundingBox())!, shot = await page.screenshot({ clip: { x: Math.floor(box.x + box.width), y: Math.round(box.y + box.height / 2), width: 6, height: 1 } });
  const canvas = await context.newPage();
  const colors = await canvas.evaluate(async data => {
    const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
    const drawing = Object.assign(document.createElement("canvas"), { width: image.width, height: 1 }).getContext("2d")!; drawing.drawImage(image, 0, 0);
    return Array.from({ length: image.width }, (_, x) => `rgb(${[...drawing.getImageData(x, 0, 1, 1).data.slice(0, 3)].join(", ")})`);
  }, shot.toString("base64"));
  expect(colors).toContain(await token(page, "--color-border-focus"));
});

test("터치에서는 누르는 동안에만 누름이 보이고, 가리킴은 걸려도 보이지 않는다", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage(), client = await context.newCDPSession(page);
  await client.send("DOM.enable"); await client.send("CSS.enable");
  // 리눅스의 Chromium은 만들어 낸 터치에 :active를 켜지 않는다. 터치 기기의 규칙이 맞는지만 보면 되므로 상태를 직접 건다.
  const force = async (target: Locator, forcedPseudoClasses: string[]) => {
    await target.evaluate(element => element.setAttribute("data-forced", ""));
    const { root } = await client.send("DOM.getDocument"), { nodeId } = await client.send("DOM.querySelector", { nodeId: root.nodeId, selector: "[data-forced]" });
    await client.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses });
    await target.evaluate(element => element.removeAttribute("data-forced"));
  };
  const press = async (target: Locator, look: Look, name: string, rest: string | undefined) => {
    await expect(target, name).toBeVisible();
    const before = await token(page, rest);
    expect(await face(target), `${name} 기본`).toBe(before);
    // 손을 뗀 뒤에 브라우저가 가리킴을 남겨 두어도 보이지 않는다.
    for (const [states, shown] of [[["active"], await token(page, look.pressed)], [["hover", "active"], await token(page, look.pressed)], [["hover"], before], [[], before]] as const) {
      await force(target, [...states]); await expect.poll(() => face(target), { message: `${name} ${states.join()}` }).toBe(shown);
    }
  };
  try {
    await listApi(page); await page.goto("/");
    expect(await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches)).toBe(false);
    await press(page.locator(".task-group li:nth-child(even) > .task-row").first(), looks.row, "할 일 줄", undefined);
    const search = page.getByRole("button", { name: "검색", exact: true });
    await press(search, looks.outline, "검색", looks.outline.rest);
    // 눌러서 떼도 가리킴이 남지 않는다.
    await search.tap(); await expect.poll(() => face(search)).toBe(await token(page, looks.outline.rest));
    const input = page.getByRole("searchbox"); await input.tap(); await search.focus();
    await expect.poll(() => css(input, "border-top-color")).toBe(await token(page, "--border-color-field"));
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await dispatchApi(page); await page.goto("/?homeFilter=today_dispatch");
    const unfold = page.getByRole("button", { name: /^오늘 보낸 발주.*펼치기$/ });
    await press(unfold, looks.text, "펼치기", undefined);
    await unfold.tap(); const fold = page.getByRole("button", { name: /^오늘 보낸 발주.*접기$/ });
    await expect.poll(() => face(fold)).toBe("rgba(0, 0, 0, 0)");
  } finally { await context.close(); }
});
