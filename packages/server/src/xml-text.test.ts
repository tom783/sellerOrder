import { describe, expect, it } from "vitest";
import { hasVisibleText, isXmlText } from "./xml-text.ts";

describe("XML 문자와 표시 내용", () => {
  it.each(["\u0000", "\u001b", "\ud800", "\udc00", "\ufffe", "\uffff"])("XML에서 허용되지 않는 문자를 거절한다", value => {
    expect(isXmlText(value)).toBe(false);
  });
  it("허용 문자를 보존하고 보이지 않는 값만 있을 때 빈 값으로 판정한다", () => {
    expect(isXmlText("한글😀\t\r\n\u0085\u200b")).toBe(true);
    expect(hasVisibleText(" \t\n\u0085\u200b")).toBe(false);
    expect(hasVisibleText("\u200b한글😀")).toBe(true);
  });
});
