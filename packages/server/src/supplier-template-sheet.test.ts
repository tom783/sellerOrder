import { describe, expect, it } from "vitest";
import { resolveColumnRanges, type SheetSample } from "./supplier-template-sheet.ts";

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
});
