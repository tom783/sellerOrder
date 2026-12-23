import { describe, expect, it } from "vitest";
import { readSheet, resolveColumnRanges, resolveSharedStrings, sharedReferenceCounts, type SheetSample } from "./supplier-template-sheet.ts";
import { scanWorkbook } from "./supplier-template-zip.ts";
import { sampleSheet, workbook } from "../test/fixtures/template-workbook.ts";

describe("열 구간 해석", () => {
  it("겹친 구간은 마지막 선언이 우선하고 범위 밖 구간은 무시한다", () => {
    const ranges: SheetSample["columns"] = [
      { min: 1, max: 16384, hidden: false, outline: false, style: 1 },
      { min: 3, max: 8, hidden: true, outline: false, style: 2 },
      { min: 4, max: 5, hidden: false, outline: false, style: 3 },
      { min: 100, max: 200, hidden: false, outline: false, style: 4 },
    ];
    expect(resolveColumnRanges(ranges, 9).slice(1).map(column => column?.style)).toEqual([1, 1, 2, 3, 3, 2, 2, 2, 1]);
  });
  it.each([
    ["머리글", { columnRecords: 10, headerBytes: 2, sampleBytes: 100 }, '<c r="A1" t="inlineStr"><is><t>abc</t></is></c>', '', ''],
    ["표본", { columnRecords: 10, headerBytes: 100, sampleBytes: 2 }, '<c r="A1" t="inlineStr"><is><t>a</t></is></c>', '<c r="A2" t="inlineStr"><is><t>abc</t></is></c>', ''],
    ["열 서식", { columnRecords: 1, headerBytes: 100, sampleBytes: 100 }, '<c r="A1" t="inlineStr"><is><t>a</t></is></c>', '', '<cols><col min="1" max="1"/><col min="2" max="2"/></cols>'],
  ])("낮춘 %s 한도는 객체를 확장하기 전에 중단한다", async (_name, limits, header, sample, cols) => {
    const file = await scanWorkbook(await workbook(sampleSheet({ header, sample, cols })));
    try { await expect(readSheet(file, "xl/worksheets/sheet1.xml", 1, new Set(), limits)).rejects.toMatchObject({ code: _name === "열 서식" ? "VALIDATION_FAILED" : "PAYLOAD_TOO_LARGE" }); }
    finally { file.zip.close(); }
  });
  it("동일 공유 문자열은 한 번 판정하고 표본의 참조 횟수별 바이트를 합산한다", async () => {
    const header = '<c r="A1" t="inlineStr"><is><t>h</t></is></c>', sample = ['A','B','C'].map(column => `<c r="${column}2" t="s"><v>0</v></c>`).join("");
    const shared = '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>ab</t></si></sst>';
    const file = await scanWorkbook(await workbook(sampleSheet({ header, sample }), { "xl/sharedStrings.xml": shared }));
    try {
      const sheet = await readSheet(file, "xl/worksheets/sheet1.xml", 1, new Set(), { columnRecords: 10, headerBytes: 20, sampleBytes: 5 });
      const headerRefs = sharedReferenceCounts(sheet.header.values()), sampleRefs = sharedReferenceCounts(sheet.sample.values());
      expect(sampleRefs.get(0)).toBe(3);
      await expect(resolveSharedStrings(file, new Set(headerRefs.keys()), new Set(sampleRefs.keys()), { header: headerRefs, sample: sampleRefs, headerBudget: sheet.headerBudget, sampleBudget: sheet.sampleBudget })).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
      const result = await resolveSharedStrings(file, new Set(), new Set([0])); expect([...result.nonblank]).toEqual([0]);
    } finally { file.zip.close(); }
  });
  it("낮춘 빈 셀 서식 레코드 한도를 객체 생성 전에 적용한다", async () => {
    const header = '<c r="A1" t="inlineStr"><is><t>h</t></is></c><c r="B1" s="1"/><c r="C1" s="1"/>';
    const file = await scanWorkbook(await workbook(sampleSheet({ header, sample: "" })));
    try { await expect(readSheet(file, "xl/worksheets/sheet1.xml", 1, new Set(), { columnRecords: 10, cellRecords: 2, headerBytes: 20, sampleBytes: 20 })).rejects.toMatchObject({ code: "VALIDATION_FAILED" }); }
    finally { file.zip.close(); }
  });
});
