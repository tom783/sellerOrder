import type { SaxesTagPlain } from "saxes";
import type { Draft } from "./supplier-template.ts";
import { parseXml } from "./supplier-template-workbook.ts";
import { invalidWorkbook, type WorkbookZip } from "./supplier-template-zip.ts";
import { inspectionLimits, RecordBudget } from "./supplier-template-budget.ts";

type CellStyle = Draft["columns"][number]["style"]["header"];
type Color = { rgb?: string; theme?: number; indexed?: number; tint?: number; auto?: boolean } | null;
type Font = { name?: string; sizePt?: number; bold: boolean; italic: boolean; strike: boolean; underline: CellStyle["font"]["underline"]; color: Color; unsupported: boolean };
type Fill = { pattern: CellStyle["fill"]["pattern"]; foreground: Color; background: Color; unsupported: boolean };
type BorderSide = { line: CellStyle["border"]["left"]["line"]; color: Color };
type Border = { left: BorderSide; right: BorderSide; top: BorderSide; bottom: BorderSide; unsupported: boolean };
type Alignment = CellStyle["alignment"];
type Xf = { fontId?: number; fillId?: number; borderId?: number; numFmtId?: number; xfId?: number; applyFont?: boolean; applyFill?: boolean; applyBorder?: boolean; applyAlignment?: boolean; alignment?: Alignment; unsupported: boolean };
const styleFailure = () => invalidWorkbook("TEMPLATE_STYLE_UNSUPPORTED");
const defaults: Alignment = { horizontal: "general", vertical: "bottom", wrapText: false, shrinkToFit: false, justifyLastLine: false, indent: 0, textRotation: 0, readingOrder: 0 };
const indexedDefault = ["000000", "FFFFFF", "FF0000", "00FF00", "0000FF", "FFFF00", "FF00FF", "00FFFF", "000000", "FFFFFF", "FF0000", "00FF00", "0000FF", "FFFF00", "FF00FF", "00FFFF", "800000", "008000", "000080", "808000", "800080", "008080", "C0C0C0", "808080", "9999FF", "993366", "FFFFCC", "CCFFFF", "660066", "FF8080", "0066CC", "CCCCFF", "000080", "FF00FF", "FFFF00", "00FFFF", "800080", "800000", "008080", "0000FF", "00CCFF", "CCFFFF", "CCFFCC", "FFFF99", "99CCFF", "FF99CC", "FFCC99", "FFCC00", "3366FF", "33CCCC", "99CC00", "FFCC00", "FF9900", "FF6600", "666699", "969696", "003366", "339966", "003300", "333300", "993300", "993366", "333399", "333333"].map(v => `FF${v}`);
const defaultTheme = ["FFFFFF", "000000", "E7E6E6", "44546A", "4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47", "0563C1", "954F72"];
const num = (tag: SaxesTagPlain, key: string): number | undefined => {
  const value = tag.attributes[key]; if (value === undefined) return undefined;
  const result = Number(value); if (!Number.isFinite(result)) throw styleFailure(); return result;
};
const flag = (value: string | undefined) => value === undefined || (value !== "0" && value !== "false");
function color(tag: SaxesTagPlain): Color {
  return { ...(tag.attributes.rgb === undefined ? {} : { rgb: tag.attributes.rgb }), ...(tag.attributes.theme === undefined ? {} : { theme: num(tag, "theme") }),
    ...(tag.attributes.indexed === undefined ? {} : { indexed: num(tag, "indexed") }), ...(tag.attributes.tint === undefined ? {} : { tint: num(tag, "tint") }), ...(tag.attributes.auto === undefined ? {} : { auto: flag(tag.attributes.auto) }) };
}
function tinted(rgb: string, tint: number): string {
  if (!tint) return rgb;
  if (tint < -1 || tint > 1) throw styleFailure();
  const values = [0, 2, 4].map(i => parseInt(rgb.slice(i, i + 2), 16) / 255), max = Math.max(...values), min = Math.min(...values), delta = max - min;
  let hue = 0, lightness = (max + min) / 2;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  if (delta !== 0) {
    if (max === values[0]) hue = ((values[1]! - values[2]!) / delta) % 6;
    else if (max === values[1]) hue = (values[2]! - values[0]!) / delta + 2;
    else hue = (values[0]! - values[1]!) / delta + 4;
  }
  lightness = tint < 0 ? lightness * (1 + tint) : lightness * (1 - tint) + tint;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation, x = chroma * (1 - Math.abs(((hue + 6) % 6) % 2 - 1)), offset = lightness - chroma / 2;
  const h = (hue + 6) % 6;
  const next = h < 1 ? [chroma, x, 0] : h < 2 ? [x, chroma, 0] : h < 3 ? [0, chroma, x] : h < 4 ? [0, x, chroma] : h < 5 ? [x, 0, chroma] : [chroma, 0, x];
  return next.map(v => Math.round((v + offset) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}
function resolved(c: Color, theme: string[], indexed: string[]): string | null {
  if (!c || c.auto || c.indexed === 64 || c.indexed === 65) return null;
  let argb = c.rgb?.toUpperCase() ?? (c.theme === undefined ? undefined : `FF${theme[c.theme]}`) ?? (c.indexed === undefined ? undefined : indexed[c.indexed]);
  if (!argb || !/^[0-9A-F]{8}$/.test(argb)) throw styleFailure();
  if (c.tint) argb = `${argb.slice(0, 2)}${tinted(argb.slice(2), c.tint)}`;
  return argb;
}
export interface WorkbookStyles { style(index: number): CellStyle; numFormat(index: number): string | undefined }
export async function readStyles(workbook: WorkbookZip): Promise<WorkbookStyles> {
  const theme = [...defaultTheme], indexed = [...indexedDefault];
  if (workbook.entries.has("xl/theme/theme1.xml")) {
    const order = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
    await parseXml(workbook, "xl/theme/theme1.xml", (tag, path) => {
      const parent = path[path.length - 2]?.split(":").at(-1), name = tag.name.split(":").at(-1), index = order.indexOf(parent ?? "");
      if (index < 0 || !["srgbClr", "sysClr"].includes(name ?? "")) return;
      const value = name === "sysClr" ? tag.attributes.lastClr : tag.attributes.val;
      if (typeof value !== "string" || !/^[0-9a-f]{6}$/i.test(value)) throw styleFailure();
      theme[index] = value.toUpperCase();
    });
  }
  if (!workbook.entries.has("xl/styles.xml")) throw styleFailure();
  const fonts: Font[] = [], fills: Fill[] = [], borders: Border[] = [], bases: Xf[] = [], xfs: Xf[] = [];
  const formats = new Map<number, string>();
  const recordBudgets = new Map(["numFmt", "rgbColor", "font", "fill", "border", "cellXfs", "cellStyleXfs"].map(key => [key, new RecordBudget(inspectionLimits.styleRecords)]));
  let font: Font | undefined, fill: Fill | undefined, border: Border | undefined, xf: Xf | undefined;
  let side: keyof Pick<Border, "left" | "right" | "top" | "bottom"> | undefined, paletteIndex = 0;
  const inPath = (path: string[], name: string) => path.includes(name);
  await parseXml(workbook, "xl/styles.xml", (tag, path) => {
    const name = tag.name;
    if (["numFmt", "rgbColor", "font", "fill", "border"].includes(name)) recordBudgets.get(name)!.take();
    if (name === "xf") { const group = inPath(path, "cellXfs") ? "cellXfs" : inPath(path, "cellStyleXfs") ? "cellStyleXfs" : undefined; if (group) recordBudgets.get(group)!.take(); }
    if (name === "numFmt" && inPath(path, "numFmts")) { const id = num(tag, "numFmtId"), format = tag.attributes.formatCode; if (id === undefined || typeof format !== "string") throw styleFailure(); formats.set(id, format); }
    if (name === "rgbColor" && inPath(path, "indexedColors")) { const rgb = tag.attributes.rgb; if (typeof rgb !== "string" || !/^[0-9a-f]{8}$/i.test(rgb)) throw styleFailure(); indexed[paletteIndex++] = rgb.toUpperCase(); }
    if (name === "font" && inPath(path, "fonts")) font = { bold: false, italic: false, strike: false, underline: "none", color: null, unsupported: false };
    else if (font) {
      if (name === "name") font.name = tag.attributes.val || undefined;
      else if (name === "sz") font.sizePt = num(tag, "val");
      else if (name === "b") font.bold = flag(tag.attributes.val);
      else if (name === "i") font.italic = flag(tag.attributes.val);
      else if (name === "strike") font.strike = flag(tag.attributes.val);
      else if (name === "u") font.underline = (tag.attributes.val ?? "single") as Font["underline"];
      else if (name === "color") font.color = color(tag);
      else if (name === "vertAlign") { if (!(["baseline", "0"].includes(tag.attributes.val ?? ""))) font.unsupported = true; }
      else if (["outline", "shadow", "condense", "extend"].includes(name) && flag(tag.attributes.val)) font.unsupported = true;
    }
    if (name === "fill" && inPath(path, "fills")) fill = { pattern: "none", foreground: null, background: null, unsupported: false };
    else if (fill) {
      if (name === "gradientFill") fill.unsupported = true;
      else if (name === "patternFill") fill.pattern = (tag.attributes.patternType ?? "none") as Fill["pattern"];
      else if (name === "fgColor") fill.foreground = color(tag);
      else if (name === "bgColor") fill.background = color(tag);
    }
    if (name === "border" && inPath(path, "borders")) border = { left: { line: "none", color: null }, right: { line: "none", color: null }, top: { line: "none", color: null }, bottom: { line: "none", color: null }, unsupported: flag(tag.attributes.diagonalUp ?? "0") || flag(tag.attributes.diagonalDown ?? "0") };
    else if (border) {
      if (["left", "right", "top", "bottom"].includes(name)) { side = name as typeof side; border[side!] = { line: (tag.attributes.style ?? "none") as BorderSide["line"], color: null }; }
      else if (name === "diagonal" && tag.attributes.style) border.unsupported = true;
      else if (["start", "end", "vertical", "horizontal"].includes(name) && tag.attributes.style) border.unsupported = true;
      else if (name === "color" && side) border[side].color = color(tag);
    }
    if (name === "xf" && (inPath(path, "cellXfs") || inPath(path, "cellStyleXfs"))) xf = { fontId: num(tag, "fontId"), fillId: num(tag, "fillId"), borderId: num(tag, "borderId"), numFmtId: num(tag, "numFmtId"), xfId: num(tag, "xfId"), applyFont: tag.attributes.applyFont === undefined ? undefined : flag(tag.attributes.applyFont), applyFill: tag.attributes.applyFill === undefined ? undefined : flag(tag.attributes.applyFill), applyBorder: tag.attributes.applyBorder === undefined ? undefined : flag(tag.attributes.applyBorder), applyAlignment: tag.attributes.applyAlignment === undefined ? undefined : flag(tag.attributes.applyAlignment), unsupported: false };
    else if (xf && name === "alignment") xf.alignment = { horizontal: (tag.attributes.horizontal ?? "general") as Alignment["horizontal"], vertical: (tag.attributes.vertical ?? "bottom") as Alignment["vertical"], wrapText: flag(tag.attributes.wrapText ?? "0"), shrinkToFit: flag(tag.attributes.shrinkToFit ?? "0"), justifyLastLine: flag(tag.attributes.justifyLastLine ?? "0"), indent: num(tag, "indent") ?? 0, textRotation: num(tag, "textRotation") ?? 0, readingOrder: num(tag, "readingOrder") ?? 0 };
  }, undefined, (tag, path) => {
    if (tag.name === "font" && font) { fonts.push(font); font = undefined; }
    if (tag.name === "fill" && fill) { fills.push(fill); fill = undefined; }
    if (tag.name === "border" && border) { borders.push(border); border = undefined; }
    if (["left", "right", "top", "bottom", "diagonal"].includes(tag.name)) side = undefined;
    if (tag.name === "xf" && xf) { (path.includes("cellXfs") ? xfs : bases).push(xf); xf = undefined; }
  });
  const style = (index: number): CellStyle => {
    const x = xfs[index]; if (!x) throw styleFailure();
    const base = bases[x.xfId ?? 0], f = fonts[(x.applyFont === false ? base?.fontId : x.fontId ?? base?.fontId) ?? 0], fill = fills[(x.applyFill === false ? base?.fillId : x.fillId ?? base?.fillId) ?? 0], border = borders[(x.applyBorder === false ? base?.borderId : x.borderId ?? base?.borderId) ?? 0];
    if (!f || !fill || !border || f.unsupported || fill.unsupported || border.unsupported || x.unsupported) throw styleFailure();
    const output: CellStyle = {
      font: { name: f.name ?? fonts[0]?.name ?? "Calibri", sizePt: f.sizePt ?? fonts[0]?.sizePt ?? 11, bold: f.bold, italic: f.italic, strike: f.strike, underline: f.underline, colorArgb: resolved(f.color, theme, indexed) },
      fill: { pattern: fill.pattern, foregroundArgb: fill.pattern === "none" ? null : resolved(fill.foreground, theme, indexed), backgroundArgb: ["none", "solid"].includes(fill.pattern) ? null : resolved(fill.background, theme, indexed) },
      border: Object.fromEntries((["left", "right", "top", "bottom"] as const).map(key => [key, { line: border[key].line, colorArgb: border[key].line === "none" ? null : resolved(border[key].color, theme, indexed) }])) as CellStyle["border"],
      alignment: (x.applyAlignment === false ? base?.alignment : x.alignment ?? base?.alignment) ?? defaults,
    };
    return output;
  };
  return { style, numFormat: index => { const x = xfs[index]; if (!x) throw styleFailure(); return formats.get(x.numFmtId ?? 0); } };
}
