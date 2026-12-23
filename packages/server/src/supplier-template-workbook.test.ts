import { describe, expect, it } from "vitest";
import { ZipFile } from "yazl";
import { dateCandidate, selectedWorksheet } from "./supplier-template-workbook.ts";
import { scanWorkbook } from "./supplier-template-zip.ts";

async function zip(parts: Record<string, string | Buffer>): Promise<Buffer> {
  const archive = new ZipFile(), chunks: Buffer[] = [];
  archive.outputStream.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => { archive.outputStream.once("end", () => resolve(Buffer.concat(chunks))); archive.outputStream.once("error", reject); });
  for (const [name, value] of Object.entries(parts)) archive.addBuffer(Buffer.from(value), name);
  archive.end(); return done;
}
async function workbook() {
  return scanWorkbook(await zip({
    "[Content_Types].xml": "<Types/>",
    "xl/workbook.xml": '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="숨김1" r:id="r1" state="hidden"/><sheet name="보임1" r:id="r2"/><sheet name="숨김2" r:id="r3" state="veryHidden"/><sheet name="보임2" r:id="r4"/><sheet name="차트" r:id="r5"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="r2" Type="urn/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="r4" Type="urn/worksheet" Target="worksheets/sheet4.xml"/><Relationship Id="r5" Type="urn/chartsheet" Target="chartsheets/sheet5.xml"/></Relationships>',
    "xl/worksheets/sheet2.xml": "<worksheet/>", "xl/worksheets/sheet4.xml": "<worksheet/>", "xl/chartsheets/sheet5.xml": "<chartsheet/>",
  }));
}
describe("R219 양식 시트·날짜 후보", () => {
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
