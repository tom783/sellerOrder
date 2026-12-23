/** XML 1.0 character production and displayable-content checks shared by writers. */
export function isXmlText(value: string): boolean {
  return Array.from(value).every(character => {
    const cp = character.codePointAt(0)!;
    return cp === 9 || cp === 10 || cp === 13 || (cp >= 32 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0xfffd) || (cp >= 0x10000 && cp <= 0x10ffff);
  });
}
export function hasVisibleText(value: string): boolean {
  return /[^\s\u0085\p{Default_Ignorable_Code_Point}]/u.test(value);
}
