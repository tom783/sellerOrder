import { parseXml } from "./supplier-template-workbook.ts";
import { invalidWorkbook, type WorkbookZip } from "./supplier-template-zip.ts";
import { ByteBudget, inspectionLimits, RecordBudget } from "./supplier-template-budget.ts";
import { hasVisibleText } from "./xml-text.ts";

type Cell = { column: number; style?: number; kind: string; value: string; hasValue: boolean; formula: boolean; rich: boolean };
type Column = { min: number; max: number; width?: number; hidden: boolean; style?: number; outline: boolean };
export interface SheetSample { header: Map<number, Cell>; sample: Map<number, Cell>; columns: Column[]; drawings: string[]; legacyDrawings: string[]; headerBudget: ByteBudget; sampleBudget: ByteBudget; blockedFrom: number; headerHeight: number; sampleHeight: number; defaultWidth: number; headerRowStyle?: number; sampleRowStyle?: number }
/** A column is assigned once, in reverse declaration order, preserving last-wins semantics. */
export function resolveColumnRanges(columns: SheetSample["columns"], lastColumn: number): (Column | undefined)[] {
  const result: (Column | undefined)[] = Array(lastColumn + 1);
  const next = Array.from({ length: lastColumn + 2 }, (_, i) => i);
  const find = (index: number): number => {
    let root = index;
    while (next[root] !== root) root = next[root]!;
    while (index !== root) { const parent = next[index]!; next[index] = root; index = parent; }
    return root;
  };
  for (let i = columns.length - 1; i >= 0; i--) {
    const column = columns[i]!;
    if (column.min > lastColumn) continue;
    for (let position = find(column.min); position <= Math.min(column.max, lastColumn); position = find(position)) {
      result[position] = column; next[position] = find(position + 1);
    }
  }
  return result;
}
const unsupported = () => invalidWorkbook("TEMPLATE_STYLE_UNSUPPORTED");
const integer = (value: string | undefined, fallback?: number) => {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw invalidWorkbook();
  return Number(value);
};
const positive = (value: string | undefined, fallback: number) => { if (value === undefined) return fallback; const n = Number(value); if (!Number.isFinite(n) || n <= 0) throw unsupported(); return n; };
const bool = (value: string | undefined) => value !== undefined && value !== "0" && value !== "false";
function columnNumber(value: string) {
  let number = 0;
  for (const character of value.toUpperCase()) { const n = character.charCodeAt(0) - 64; if (n < 1 || n > 26) throw invalidWorkbook(); number = number * 26 + n; }
  if (number < 1 || number > 16384) throw invalidWorkbook();
  return number;
}
function coordinate(value: string): { column: number; row: number } {
  const match = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/i.exec(value);
  if (!match || Number(match[2]) > 1048576) throw invalidWorkbook();
  return { column: columnNumber(match[1]!), row: Number(match[2]) };
}
function blockedColumn(ref: string | undefined, first: number, second: number) {
  if (!ref) throw invalidWorkbook();
  let earliest = Number.POSITIVE_INFINITY, found = false;
  for (const match of ref.matchAll(/\S+/gu)) {
    found = true; const range = match[0];
    const parts = range.split(":"); if (parts.length > 2) throw invalidWorkbook();
    const [left, right = left] = parts;
    if (!left || !right) throw invalidWorkbook();
    // Full-column ranges apply to both rows.
    if (/^\$?[A-Z]{1,3}$/i.test(left) && /^\$?[A-Z]{1,3}$/i.test(right)) { earliest = Math.min(earliest, columnNumber(left.replace("$", "")), columnNumber(right.replace("$", ""))); continue; }
    const a = coordinate(left), b = coordinate(right);
    const lo = Math.min(a.row, b.row), hi = Math.max(a.row, b.row);
    if ((lo <= first && first <= hi) || (lo <= second && second <= hi)) earliest = Math.min(earliest, a.column, b.column);
  }
  if (!found) throw invalidWorkbook();
  return earliest;
}
export async function readSheet(workbook: WorkbookZip, part: string, headerRow: number, senderColumns: ReadonlySet<number> = new Set(), limits: { columnRecords: number; headerBytes: number; sampleBytes: number; cellRecords?: number } = inspectionLimits): Promise<SheetSample> {
  if (headerRow >= 1048576) throw invalidWorkbook();
  const header = new Map<number, Cell>(), sample = new Map<number, Cell>(), columns: Column[] = [];
  const columnBudget = new RecordBudget(limits.columnRecords), headerBudget = new ByteBudget(limits.headerBytes), sampleBudget = new ByteBudget(limits.sampleBytes);
  const headerCells = new RecordBudget(limits.cellRecords ?? inspectionLimits.columnRecords), sampleCells = new RecordBudget(limits.cellRecords ?? inspectionLimits.columnRecords);
  const drawingBudget = new RecordBudget(inspectionLimits.drawingRecords);
  const drawings: string[] = [], legacyDrawings: string[] = [];
  let blockedFrom = Number.POSITIVE_INFINITY;
  let currentRow = 0, nextRow = 1, currentCell: Cell | undefined, lastColumn = 0, headerSeen = false;
  let defaultHeight = 15, defaultWidth = 8.43, headerHeight = 15, sampleHeight = 15, headerRowStyle: number | undefined, sampleRowStyle: number | undefined;
  let textTag = false, skipValue = false, extendedConditional = false, extendedSqref = false, extendedRef = "";
  let sparkline = false, sparklineSqref = false, sparklineRef = "";
  const second = headerRow + 1;
  await parseXml(workbook, part, (tag, path) => {
    const name = tag.name;
    if (name === "sheetFormatPr") { defaultHeight = positive(tag.attributes.defaultRowHeight, 15); defaultWidth = tag.attributes.defaultColWidth === undefined ? 8.43 : Number(tag.attributes.defaultColWidth); if (!Number.isFinite(defaultWidth) || defaultWidth < 0) throw unsupported(); headerHeight = defaultHeight; sampleHeight = defaultHeight; }
    if (name === "col" && path.includes("cols")) {
      columnBudget.take();
      const min = integer(tag.attributes.min), max = integer(tag.attributes.max); if (!min || !max || min > max || max > 16384) throw invalidWorkbook();
      const width = tag.attributes.width === undefined ? undefined : Number(tag.attributes.width); if (width !== undefined && (!Number.isFinite(width) || width < 0)) throw unsupported();
      columns.push({ min, max, width, hidden: bool(tag.attributes.hidden), style: integer(tag.attributes.style), outline: (integer(tag.attributes.outlineLevel, 0) ?? 0) > 0 || bool(tag.attributes.collapsed) });
    }
    if (name === "row" && path.includes("sheetData")) {
      currentRow = integer(tag.attributes.r, nextRow) ?? nextRow; if (currentRow < nextRow || currentRow > 1048576) throw invalidWorkbook(); nextRow = currentRow + 1; lastColumn = 0;
      if (currentRow === headerRow || currentRow === second) {
        if ((integer(tag.attributes.outlineLevel, 0) ?? 0) > 0 || bool(tag.attributes.collapsed)) throw unsupported();
        if (currentRow === headerRow) { headerSeen = true; headerHeight = positive(tag.attributes.ht, defaultHeight); if (bool(tag.attributes.customFormat)) headerRowStyle = integer(tag.attributes.s); }
        else { sampleHeight = positive(tag.attributes.ht, defaultHeight); if (bool(tag.attributes.customFormat)) sampleRowStyle = integer(tag.attributes.s); }
      }
    }
    if (name === "c" && (currentRow === headerRow || currentRow === second) && path.includes("sheetData")) {
      (currentRow === headerRow ? headerCells : sampleCells).take();
      const ref = tag.attributes.r ? coordinate(tag.attributes.r) : { row: currentRow, column: lastColumn + 1 };
      if (ref.row !== currentRow || ref.column <= lastColumn) throw invalidWorkbook();
      lastColumn = ref.column;
      currentCell = { column: ref.column, style: integer(tag.attributes.s), kind: tag.attributes.t ?? "n", value: "", hasValue: false, formula: false, rich: false };
      // Shared-string indexes are structure, not the referenced cell value; they
      // let us reject rich text in the sample without retaining recipient text.
      skipValue = currentRow === second && !senderColumns.has(ref.column) && currentCell.kind !== "s";
    }
    if (currentCell && ["v", "t"].includes(name)) textTag = true;
    if (currentCell && name === "f") { currentCell.formula = true; currentCell.hasValue = true; }
    if (currentCell && name === "r" && path.includes("is")) currentCell.rich = true;
    if (name === "mergeCell") blockedFrom = Math.min(blockedFrom, blockedColumn(tag.attributes.ref, headerRow, second));
    if (name === "conditionalFormatting") {
      if (tag.attributes.sqref !== undefined) blockedFrom = Math.min(blockedFrom, blockedColumn(tag.attributes.sqref, headerRow, second));
      else { if (extendedConditional) throw invalidWorkbook(); extendedConditional = true; extendedRef = ""; }
    }
    if (extendedConditional && name === "sqref") extendedSqref = true;
    if (name === "sparkline") { if (sparkline) throw invalidWorkbook(); sparkline = true; sparklineRef = ""; }
    if (sparkline && name === "sqref") sparklineSqref = true;
    if (name === "drawing") { drawingBudget.take(); const id = tag.attributes["r:id"]; if (!id) throw invalidWorkbook(); drawings.push(id); }
    if (name === "legacyDrawing") { drawingBudget.take(); const id = tag.attributes["r:id"]; if (!id) throw invalidWorkbook(); legacyDrawings.push(id); }
    if (["picture", "tablePart", "oleObject", "control"].includes(name)) throw unsupported();
  }, value => {
    if (extendedSqref) { extendedRef += value; if (extendedRef.length > inspectionLimits.xmlTagChars) throw invalidWorkbook(); }
    if (sparklineSqref) { sparklineRef += value; if (sparklineRef.length > inspectionLimits.xmlTagChars) throw invalidWorkbook(); }
    if (currentCell && textTag && !currentCell.formula && currentCell.kind !== "s") (currentRow === headerRow ? headerBudget : sampleBudget).take(Buffer.byteLength(value, "utf8"));
    if (currentCell && textTag && hasVisibleText(value)) currentCell.hasValue = true;
    if (currentCell && textTag && !skipValue) {
      currentCell.value += value;
      if (currentCell.value.length > 32767) throw invalidWorkbook();
    }
  }, (tag) => {
    if (["v", "t"].includes(tag.name)) textTag = false;
    if (tag.name === "c" && currentCell) {
      (currentRow === headerRow ? header : sample).set(currentCell.column, currentCell); currentCell = undefined;
    }
    if (tag.name === "row") currentRow = 0;
    if (tag.name === "sqref") extendedSqref = false;
    if (tag.name === "sqref") sparklineSqref = false;
    if (tag.name === "sparkline") { if (Number.isFinite(blockedColumn(sparklineRef, headerRow, second))) throw unsupported(); sparkline = false; }
    if (tag.name === "conditionalFormatting" && extendedConditional) { blockedFrom = Math.min(blockedFrom, blockedColumn(extendedRef, headerRow, second)); extendedConditional = false; }
  });
  if (!headerSeen) throw invalidWorkbook("HEADER_REQUIRED");
  return { header, sample, columns, drawings, legacyDrawings, headerBudget, sampleBudget, blockedFrom, headerHeight, sampleHeight, defaultWidth, headerRowStyle, sampleRowStyle };
}
export interface SharedValues { text: Map<number, string>; nonblank: Set<number>; rich: Set<number> }
export async function resolveSharedStrings(workbook: WorkbookZip, ids: Set<number>, checkedIds = new Set<number>(), weights?: { header: Map<number, number>; sample: Map<number, number>; headerBudget: ByteBudget; sampleBudget: ByteBudget }): Promise<SharedValues> {
  const found = new Map<number, string>(), nonblank = new Set<number>(), richIds = new Set<number>();
  const checked = new Set([...ids, ...checkedIds]), seen = new Set<number>();
  if (!checked.size) return { text: found, nonblank, rich: richIds };
  if (!workbook.entries.has("xl/sharedStrings.xml")) throw invalidWorkbook();
  let index = -1, textTag = false, rich = false, value = "";
  await parseXml(workbook, "xl/sharedStrings.xml", (tag, path) => {
    if (tag.name === "si") { index++; value = ""; rich = false; }
    if (checked.has(index) && tag.name === "r" && path.includes("si")) rich = true;
    if (checked.has(index) && tag.name === "t" && path.includes("si")) textTag = true;
  }, text => { if (textTag && checked.has(index)) {
    if (weights) { const bytes = Buffer.byteLength(text, "utf8"); weights.headerBudget.take(bytes * (weights.header.get(index) ?? 0)); weights.sampleBudget.take(bytes * (weights.sample.get(index) ?? 0)); }
    if (hasVisibleText(text)) nonblank.add(index); if (ids.has(index)) { value += text; if (value.length > 32767) throw invalidWorkbook(); }
  } }, tag => {
    if (tag.name === "t") textTag = false;
    if (tag.name === "si" && checked.has(index)) { if (rich) richIds.add(index); seen.add(index); if (ids.has(index)) found.set(index, value); }
  });
  if (seen.size !== checked.size) throw invalidWorkbook();
  return { text: found, nonblank, rich: richIds };
}
export function textValue(cell: Cell | undefined, strings: Map<number, string>): string {
  if (!cell || cell.formula) return "";
  if (cell.kind === "s") { const id = integer(cell.value); if (id === undefined || !strings.has(id)) throw invalidWorkbook(); return strings.get(id)!; }
  if (["inlineStr", "str", "n", "b", "d", "e"].includes(cell.kind)) return cell.kind === "b" ? (cell.value === "1" ? "TRUE" : cell.value === "0" ? "FALSE" : cell.value) : cell.value;
  if (cell.kind === "n" && cell.value === "") return "";
  throw invalidWorkbook();
}
export function cellHasValue(cell: Cell, shared: SharedValues): boolean {
  if (cell.formula) return true;
  if (cell.kind === "s") { const id = integer(cell.value); return id !== undefined && shared.nonblank.has(id); }
  return cell.hasValue;
}
export function validateSheetRange(sheet: SheetSample, lastColumn: number, shared: SharedValues): void {
  if (sheet.columns.some(column => column.outline && column.min <= lastColumn) || sheet.blockedFrom <= lastColumn) throw unsupported();
  for (const cell of [...sheet.header.values(), ...sheet.sample.values()]) {
    if (cell.column > lastColumn) continue;
    const id = cell.kind === "s" && !cell.formula ? integer(cell.value) : undefined;
    if (cell.rich || (id !== undefined && shared.rich.has(id))) throw unsupported();
  }
}
export function sharedIds(cells: Iterable<Cell>): Set<number> {
  const ids = new Set<number>();
  for (const cell of cells) if (cell.kind === "s" && !cell.formula && cell.value !== "") { const id = integer(cell.value); if (id === undefined) throw invalidWorkbook(); ids.add(id); }
  return ids;
}
export function sharedReferenceCounts(cells: Iterable<Cell>): Map<number, number> {
  const counts = new Map<number, number>();
  for (const cell of cells) if (cell.kind === "s" && !cell.formula && cell.value !== "") {
    const id = integer(cell.value); if (id === undefined) throw invalidWorkbook();
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}
