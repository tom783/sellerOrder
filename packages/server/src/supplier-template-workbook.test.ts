import { describe, expect, it } from "vitest";
import { ZipFile } from "yazl";
import { dateCandidate, guardXmlBuffers, parseXml, selectedWorksheet } from "./supplier-template-workbook.ts";
import { scanWorkbook } from "./supplier-template-zip.ts";

async function zip(parts: Record<string, string | Buffer>): Promise<Buffer> {
  const archive = new ZipFile(), chunks: Buffer[] = [];
  archive.outputStream.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => { archive.outputStream.once("end", () => resolve(Buffer.concat(chunks))); archive.outputStream.once("error", reject); });
  for (const [name, value] of Object.entries(parts)) archive.addBuffer(Buffer.from(value), name);
  archive.end(); return done;
}
async function workbook(testXml = "<root/>", relations?: string) {
  return scanWorkbook(await zip({
    "[Content_Types].xml": "<Types/>",
    "xl/workbook.xml": '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="숨김1" r:id="r1" state="hidden"/><sheet name="보임1" r:id="r2"/><sheet name="숨김2" r:id="r3" state="veryHidden"/><sheet name="보임2" r:id="r4"/><sheet name="차트" r:id="r5"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": relations ?? '<Relationships><Relationship Id="r2" Type="urn/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="r4" Type="urn/worksheet" Target="worksheets/sheet4.xml"/><Relationship Id="r5" Type="urn/chartsheet" Target="chartsheets/sheet5.xml"/></Relationships>',
    "xl/worksheets/sheet2.xml": "<worksheet/>", "xl/worksheets/sheet4.xml": "<worksheet/>", "xl/chartsheets/sheet5.xml": "<chartsheet/>", "xl/test.xml": testXml,
  }));
}
describe("R219 양식 시트·날짜 후보", () => {
  it.each(["name", "text", "entity", "piTarget", "openWakaBang"])("%s 누적 버퍼에 초과 값을 저장하기 전에 중단한다", key => {
    const buffers: Record<string, string> = { name: "", text: "", entity: "", piTarget: "", openWakaBang: "" };
    guardXmlBuffers(buffers, { xmlTagChars: 3, xmlTextChars: 3 }, () => false);
    buffers[key] = "abc"; expect(() => { buffers[key] = "abcd"; }).toThrowError(expect.objectContaining({ code: "VALIDATION_FAILED" }));
    expect(buffers[key]).toBe("abc");
  });
  it("속성 안의 텍스트에도 태그 한도를 적용한다", () => {
    const buffers = { name: "", text: "", entity: "", piTarget: "", openWakaBang: "" };
    guardXmlBuffers(buffers, { xmlTagChars: 3, xmlTextChars: 9 }, () => true);
    expect(() => { buffers.text = "abcd"; }).toThrowError(expect.objectContaining({ code: "VALIDATION_FAILED" }));
  });
  it("실제 parseXml이 엔티티 누적 가드를 사용하고 정상 한도에서는 파싱한다", async () => {
    const file = await workbook('<root>&#000000065;</root>');
    try {
      await expect(parseXml(file, "xl/test.xml", () => {}, undefined, undefined, { xmlDepth: 10, xmlTagChars: 8, xmlAttributes: 10, chunkBytes: 2 })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
      let text = "";
      await parseXml(file, "xl/test.xml", () => {}, value => { text += value; }, undefined, { xmlDepth: 10, xmlTagChars: 64, xmlAttributes: 10 });
      expect(text).toBe("A");
    } finally { file.zip.close(); }
  });
  it.each([
    ['<root><a><b/></a></root>', { xmlDepth: 2, xmlTagChars: 100, xmlAttributes: 10 }],
    ['<root a="1" b="2"/>', { xmlDepth: 10, xmlTagChars: 100, xmlAttributes: 1 }],
    ['<root a="123456789"/>', { xmlDepth: 10, xmlTagChars: 8, xmlAttributes: 10 }],
  ])("낮춘 XML 구조 제한은 작고 정상 형식인 입력에서 중단한다", async (xml, limits) => {
    const file = await workbook(xml);
    try { await expect(parseXml(file, "xl/test.xml", () => {}, undefined, undefined, limits)).rejects.toMatchObject({ code: "VALIDATION_FAILED" }); }
    finally { file.zip.close(); }
  });
  it("DTD는 파서 경계에서 거부한다", async () => {
    const file = await workbook('<!DOCTYPE root><root/>');
    try { await expect(parseXml(file, "xl/test.xml", () => {})).rejects.toMatchObject({ code: "VALIDATION_FAILED" }); }
    finally { file.zip.close(); }
  });
  it("외부 워크시트 관계는 해석하지 않고 거부한다", async () => {
    const file = await workbook("<root/>", '<Relationships><Relationship Id="r2" Type="urn/worksheet" Target="https://example.invalid/sheet.xml" TargetMode="External"/></Relationships>');
    try { await expect(selectedWorksheet(file, 1)).rejects.toMatchObject({ code: "VALIDATION_FAILED" }); }
    finally { file.zip.close(); }
  });
  it("만료된 검사 시간은 파싱을 503으로 중단하고 다음 검사는 정상 수행한다", async () => {
    const file = await workbook('<root><a/></root>');
    try {
      file.deadline = performance.now() - 1;
      await expect(parseXml(file, "xl/test.xml", () => {})).rejects.toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
      file.deadline = performance.now() + 1000;
      await expect(parseXml(file, "xl/test.xml", () => {})).resolves.toBeUndefined();
    } finally { file.zip.close(); }
  });
  it("정상 XML을 읽는 동안 다른 이벤트가 실행된다", async () => {
    const file = await workbook(`<root>${"<item/>".repeat(3000)}</root>`);
    try {
      let otherRequestRan = false, sawOther = false;
      setImmediate(() => { otherRequestRan = true; });
      await parseXml(file, "xl/test.xml", () => { if (otherRequestRan) sawOther = true; });
      expect(sawOther).toBe(true);
    } finally { file.zip.close(); }
  });
  it("숨긴 시트를 제외한 보이는 탭 순서와 차트·범위 오류를 구분한다", async () => {
    const file = await workbook();
    try {
      expect(await selectedWorksheet(file, 1)).toBe("xl/worksheets/sheet2.xml");
      expect(await selectedWorksheet(file, 2)).toBe("xl/worksheets/sheet4.xml");
      await expect(selectedWorksheet(file, 3)).rejects.toMatchObject({ code: "VALIDATION_FAILED", options: { errors: [expect.objectContaining({ path: "/sheetIndex", code: "SHEET_NOT_WORKSHEET" })] } });
      await expect(selectedWorksheet(file, 4)).rejects.toMatchObject({ code: "VALIDATION_FAILED", options: { errors: [expect.objectContaining({ path: "/sheetIndex", code: "SHEET_NOT_FOUND" })] } });
    } finally { file.zip.close(); }
  });
  it.each([["[$-412]YYYY\\-MM\\-DD;@", "yyyy-MM-dd"], ['[$-ko-KR]"yyyy".mm.dd', "yyyy.MM.dd"], ["YYYYMMDD", "yyyyMMdd"], ["[$-en-US]yyyy/mm/dd", "yyyy/MM/dd"], [undefined, "yyyy-MM-dd"], ["yyyy-mm-dd hh:mm", "yyyy-MM-dd"], ["yy/m/d", "yyyy-MM-dd"]])("날짜 서식 %s를 정해진 후보로 읽는다", (format, expected) => {
    expect(dateCandidate(format)).toBe(expected);
  });
});
