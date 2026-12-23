import { Readable } from "node:stream";
import { ZipFile } from "yazl";
import { describe, expect, it } from "vitest";
import { scanWorkbook, validateEntryPrefix, validateZipEntry } from "./supplier-template-zip.ts";
import { templateUploadLimits } from "./supplier-template-upload.ts";
const parts = {
  "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  "_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  "xl/workbook.xml": '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="합성" sheetId="1" r:id="r1"/></sheets></workbook>',
  "xl/_rels/workbook.xml.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
};
const start = Buffer.from('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>발주 날짜</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>합성</t></is></c></row></sheetData>');
const end = Buffer.from("</worksheet>");
async function synthetic(size: number) {
  const archive = new ZipFile(), chunks: Buffer[] = [];
  archive.outputStream.on("data", (chunk: Buffer) => chunks.push(chunk));
  const result = new Promise<Buffer>((resolve, reject) => { archive.outputStream.on("end", () => resolve(Buffer.concat(chunks))); archive.outputStream.on("error", reject); });
  for (const [name, value] of Object.entries(parts)) archive.addBuffer(Buffer.from(value), name);
  const overhead = Object.values(parts).reduce((sum, value) => sum + Buffer.byteLength(value), 0) + start.length + end.length;
  async function* sheet() {
    yield start;
    let remaining = size - overhead;
    const chunk = Buffer.alloc(64 * 1024, 32);
    while (remaining > 0) { const length = Math.min(remaining, chunk.length); remaining -= length; yield chunk.subarray(0, length); }
    yield end;
  }
  archive.addReadStream(Readable.from(sheet()), "xl/worksheets/sheet1.xml"); archive.end(); return result;
}
describe("실제 ZIP 압축 해제 바이트 경계", () => {
  it("검증기에 합성 메타데이터를 넣어 중복과 중첩을 거절한다", () => {
    expect(() => validateZipEntry("xl/workbook.xml", 0, 8, new Set(["xl/workbook.xml"]))).toThrowError(expect.objectContaining({ code: "VALIDATION_FAILED" }));
    expect(() => validateEntryPrefix(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toThrowError(expect.objectContaining({ code: "VALIDATION_FAILED" }));
    expect(() => validateZipEntry("xl/workbook.xml", 0, 8, new Set())).not.toThrow();
  });
  it("실제 압축 해제량이 100MiB 이하면 통과하고 1바이트 초과는 413이다", async () => {
    const before = await synthetic(templateUploadLimits.uncompressedBytes);
    expect(before.length).toBeLessThan(templateUploadLimits.fileBytes);
    const workbook = await scanWorkbook(before); workbook.zip.close();
    await expect(scanWorkbook(await synthetic(templateUploadLimits.uncompressedBytes + 1))).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
  }, 60000);
  it("중앙 디렉터리의 선언 크기를 조작한 파일을 거절한다", async () => {
    const bytes = await synthetic(4096), corrupt = Buffer.from(bytes);
    const central = corrupt.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    expect(central).toBeGreaterThan(0);
    corrupt.writeUInt32LE(corrupt.readUInt32LE(central + 24) + 1, central + 24);
    await expect(scanWorkbook(corrupt)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
