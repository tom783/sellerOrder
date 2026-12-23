import { ZipFile } from "yazl";
import { Readable } from "node:stream";
import { readPart, scanWorkbook } from "../../src/supplier-template-zip.ts";

const content = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
export const styles = '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy.mm.dd"/></numFmts><fonts count="1"><font><name val="Calibri"/><sz val="11"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="1" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>';
export function sampleSheet(options: { sample?: string; extra?: string; cols?: string; rowAttrs?: string; header?: string } = {}) {
  return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:C4"/><sheetFormatPr defaultRowHeight="15" defaultColWidth="12"/>${options.cols ?? ""}<sheetData><row r="1">${options.header ?? '<c r="A1" t="inlineStr"><is><t>수취인</t></is></c><c r="B1" t="inlineStr"><is><t>발주일자</t></is></c><c r="C1" t="inlineStr"><is><t>보내는 사람</t></is></c>'}</row><row r="2" ${options.rowAttrs ?? ""}>${options.sample ?? '<c r="A2" s="1" t="inlineStr"><is><t>표본 수취인 비밀</t></is></c><c r="B2" s="2"/><c r="C2" t="inlineStr"><is><t>합성 발신인</t></is></c>'}</row><row r="3"><c r="A3" s="0" t="inlineStr"><is><t>뒤쪽 수취인 비밀</t></is></c><c r="B3" s="1"/></row></sheetData>${options.extra ?? '<mergeCells count="1"><mergeCell ref="A4:C4"/></mergeCells>'}</worksheet>`;
}
export async function workbook(sheet = sampleSheet(), extras: Record<string, string | Buffer> = {}): Promise<Buffer> {
  const zip = new ZipFile(), chunks: Buffer[] = [];
  zip.outputStream.on("data", (chunk: Buffer) => chunks.push(chunk));
  const complete = new Promise<Buffer>((resolve, reject) => { zip.outputStream.on("end", () => resolve(Buffer.concat(chunks))); zip.outputStream.on("error", reject); });
  const parts = { "[Content_Types].xml": content,
    "_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml": '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="합성" sheetId="1" r:id="r1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/styles.xml": styles, "xl/worksheets/sheet1.xml": sheet, ...extras };
  for (const [name, text] of Object.entries(parts)) zip.addBuffer(Buffer.from(text), name, { compress: !Buffer.isBuffer(text) });
  zip.end(); return complete;
}
export async function workbookWithInflatedBytes(target: number): Promise<Buffer> {
  const baseline = await scanWorkbook(await workbook()), entries = [...baseline.entries.values()];
  const initial = entries.reduce((sum, entry) => sum + entry.uncompressedSize, 0);
  const parts = await Promise.all(entries.map(async entry => [entry.fileName, await readPart(baseline, entry.fileName)] as const)); baseline.zip.close();
  const archive = new ZipFile(), chunks: Buffer[] = [];
  archive.outputStream.on("data", (chunk: Buffer) => chunks.push(chunk));
  const complete = new Promise<Buffer>((resolve, reject) => { archive.outputStream.on("end", () => resolve(Buffer.concat(chunks))); archive.outputStream.on("error", reject); });
  for (const [name, data] of parts) archive.addBuffer(data, name);
  async function* payload() {
    const start = Buffer.from("<p>"), end = Buffer.from("</p>");
    yield start; let remaining = target - initial - start.length - end.length;
    const block = Buffer.alloc(65536, 32);
    while (remaining > 0) { const size = Math.min(remaining, block.length); yield block.subarray(0, size); remaining -= size; }
    yield end;
  }
  archive.addReadStream(Readable.from(payload()), "docProps/large-synthetic.xml"); archive.end(); return complete;
}
