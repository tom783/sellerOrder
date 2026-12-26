import type { Page } from "@playwright/test";

/**
 * 화면 읽기 프로그램이 저절로 읽는 말을 모은다. role=status나 alert 안의 글이 바뀌거나, 그런 자리가 글을 담은 채 새로 나타나면 그 자리의 글을 한 번 적는다.
 * 실제 프로그램이 아니라 규칙을 흉내 낸 것이라, 무엇이 몇 번 읽힐 자리인지만 본다. 화면을 열기 전에 부른다.
 */
export async function listen(page: Page) {
  await page.addInitScript(() => {
    const live = "[role=status], [role=alert]", spoken: string[] = [];
    Object.assign(window, { spoken });
    new MutationObserver(records => {
      const places = new Set<Element>();
      for (const { type, target, addedNodes } of records) {
        const around = (target instanceof Element ? target : target.parentElement)?.closest(live);
        if (around && (type === "characterData" || addedNodes.length > 0)) places.add(around);
        for (const node of addedNodes) if (node instanceof Element) for (const place of [...node.matches(live) ? [node] : [], ...node.querySelectorAll(live)]) places.add(place);
      }
      for (const place of places) {
        const text = place.isConnected && !place.closest("[aria-hidden=true], [hidden]") && (place as HTMLElement).checkVisibility() ? place.textContent!.replace(/\s+/g, " ").trim() : "";
        if (text) spoken.push(text);
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  const all = () => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken);
  return { all, /** 확인하지 못했다는 말만. */ failures: async () => (await all()).filter(text => /못했어요|확인 못 함/.test(text)), forget: () => page.evaluate(() => { (window as unknown as { spoken: string[] }).spoken.length = 0; }) };
}
