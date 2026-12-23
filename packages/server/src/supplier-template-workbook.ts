import { posix } from "node:path";
import { SaxesParser, type SaxesTagNS, type SaxesTagPlain } from "saxes";
import { ApiError } from "./problem.ts";
import { invalidWorkbook, partStream, type WorkbookZip } from "./supplier-template-zip.ts";

function field(path: string, code: string) { return new ApiError("VALIDATION_FAILED", { errors: [{ path, code, message: "양식 파일을 확인해 주세요." }] }); }
export function dateCandidate(formatCode: string | undefined): "yyyy-MM-dd" | "yyyy.MM.dd" | "yyyyMMdd" | "yyyy/MM/dd" {
  if (formatCode === undefined) return "yyyy-MM-dd";
  const normalized = formatCode.replace(/^\[\$-(?:412|409|ko-KR|en-US)\]/i, "").replace(/;@$/i, "").replace(/\\(.)/gs, "$1").replace(/"([^"]*)"/g, "$1").toLowerCase();
  return ({ "yyyy-mm-dd": "yyyy-MM-dd", "yyyy.mm.dd": "yyyy.MM.dd", "yyyymmdd": "yyyyMMdd", "yyyy/mm/dd": "yyyy/MM/dd" } as const)[normalized as "yyyy-mm-dd"] ?? "yyyy-MM-dd";
}
export async function parseXml(workbook: WorkbookZip, part: string, open: (tag: SaxesTagPlain, path: string[]) => void, text?: (value: string, path: string[]) => void, close?: (tag: SaxesTagPlain, path: string[]) => void): Promise<void> {
  const input = await partStream(workbook, part), parser = new SaxesParser({ xmlns: true }), path: string[] = [];
  const plain = (tag: SaxesTagNS): SaxesTagPlain => {
    const attributes: Record<string, string> = {};
    for (const attribute of Object.values(tag.attributes)) {
      if (attribute.prefix === "xmlns" || attribute.name === "xmlns") continue;
      const key = attribute.uri.endsWith("/relationships") && attribute.local === "id" ? "r:id" : attribute.prefix ? attribute.name : attribute.local;
      attributes[key] = attribute.value;
    }
    return { name: tag.local, attributes, isSelfClosing: tag.isSelfClosing };
  };
  parser.on("doctype", () => { throw invalidWorkbook(); });
  parser.on("opentag", tag => { const node = plain(tag); path.push(node.name); open(node, path); });
  parser.on("text", value => text?.(value, path));
  parser.on("cdata", value => text?.(value, path));
  parser.on("closetag", tag => { close?.(plain(tag), path); path.pop(); });
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try { for await (const chunk of input as AsyncIterable<Buffer>) parser.write(decoder.decode(chunk, { stream: true })); parser.write(decoder.decode()).close(); }
  catch (error) { if (error instanceof ApiError) throw error; throw invalidWorkbook(); }
}
export async function selectedWorksheet(workbook: WorkbookZip, index: number): Promise<string> {
  const tabs: { id: string; hidden: boolean }[] = [];
  await parseXml(workbook, "xl/workbook.xml", tag => {
    if (tag.name === "sheet") {
      const id = tag.attributes["r:id"];
      if (typeof id !== "string") throw invalidWorkbook();
      tabs.push({ id, hidden: tag.attributes.state === "hidden" || tag.attributes.state === "veryHidden" });
    }
  });
  const selected = tabs.filter(tab => !tab.hidden)[index - 1];
  if (!selected) throw field("/sheetIndex", "SHEET_NOT_FOUND");
  let target: string | undefined, type: string | undefined;
  await parseXml(workbook, "xl/_rels/workbook.xml.rels", tag => {
    if (tag.name !== "Relationship" || tag.attributes.Id !== selected.id) return;
    if (target !== undefined || tag.attributes.TargetMode === "External" || typeof tag.attributes.Target !== "string" || typeof tag.attributes.Type !== "string") throw invalidWorkbook();
    target = tag.attributes.Target; type = tag.attributes.Type;
  });
  if (!target || !type) throw invalidWorkbook();
  if (!type.endsWith("/worksheet")) throw field("/sheetIndex", "SHEET_NOT_WORKSHEET");
  const normalized = posix.normalize(target.startsWith("/") ? target.slice(1) : posix.join("xl", target));
  if (!normalized.startsWith("xl/") || !workbook.entries.has(normalized)) throw invalidWorkbook();
  return normalized;
}
